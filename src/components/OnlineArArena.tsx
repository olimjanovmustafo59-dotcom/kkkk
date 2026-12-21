import { Camera, CameraOff, Crosshair, LogOut, Maximize2, Minimize2, Shield, Snowflake, Sparkles, Volume2, VolumeX, Zap } from 'lucide-react';
import { useFullscreen } from '../game/fullscreen';
import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../game/audio';
import {
  GAME_ASSETS,
  GADGETS,
  VISOR_THEMES,
  WEAPON_LIST,
  getEffectiveWeaponStats,
} from '../game/config';
import {
  onlineClient,
  type CombatShotEvent,
  type OnlineRoomState,
} from '../game/onlineClient';
import type { ArenaBackdrop, GadgetId, PlayerProfile, WeaponId } from '../game/types';
import { BlasterOverlay } from './BlasterOverlay';

interface OnlineArArenaProps {
  profile: PlayerProfile;
  backdrop: ArenaBackdrop;
  room: OnlineRoomState;
  clientId: string;
  onConsumeGadget: (gadgetId: GadgetId) => boolean;
  onSwitchWeapon: (weaponId: WeaponId) => void;
  onToggleSound: () => void;
  onLeave: () => void;
}

interface BeamTracer {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
  width: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  isCrit: boolean;
}

export function OnlineArArena({
  profile,
  backdrop,
  room,
  clientId,
  onConsumeGadget,
  onSwitchWeapon,
  onToggleSound,
  onLeave,
}: OnlineArArenaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const backdropDivRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [activeBackdrop, setActiveBackdrop] = useState<ArenaBackdrop>(backdrop);
  const [cameraErrorMsg, setCameraErrorMsg] = useState<string | null>(null);
  const [flashOverlayKey, setFlashOverlayKey] = useState(0);
  const [damageOverlayKey, setDamageOverlayKey] = useState(0);
  const { isFullscreen, supported: fsSupported, toggle: toggleFullscreen } = useFullscreen();

  const roomRef = useRef(room);
  roomRef.current = room;

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const smoothPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());

  const localRef = useRef({
    aimX: 0.5,
    aimY: 0.45,
    parallaxX: 0,
    parallaxY: 0,
    isFiring: false,
    lastFireMs: 0,
    lastMoveSentMs: 0,
    heat: 0,
    overheated: false,
    rapidCoolTimer: 0,
    recoil: 0,
    hitMarkerTimer: 0,
    hitMarkerCrit: false,
    gadgetCd: { cooldown: 0, flashbang: 0, shield: 0 } as Record<GadgetId, number>,
    beams: [] as BeamTracer[],
    particles: [] as Particle[],
    texts: [] as FloatingText[],
  });

  const [hud, setHud] = useState({
    heat: 0,
    overheated: false,
    gadgetCd: { cooldown: 0, flashbang: 0, shield: 0 } as Record<GadgetId, number>,
  });

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    setCameraErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraErrorMsg("Brauzer kamerani qo'llab-quvvatlamaydi. Simulyatsiya arenasi faol.");
      setActiveBackdrop('indoor');
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setActiveBackdrop('camera');
    } catch {
      setCameraErrorMsg("Kamera ruxsati berilmadi. Simulyatsiya arenasi faol.");
      setActiveBackdrop('indoor');
    }
  }, [stopCamera]);

  const switchBackdrop = useCallback(
    (next: ArenaBackdrop) => {
      if (next === 'camera') {
        startCamera();
      } else {
        stopCamera();
        setCameraErrorMsg(null);
        setActiveBackdrop(next);
      }
    },
    [startCamera, stopCamera]
  );

  useEffect(() => {
    if (backdrop === 'camera') startCamera();
    return () => stopCamera();
  }, [backdrop, startCamera, stopCamera]);

  // Listen to real-time combat events from server
  useEffect(() => {
    const unsub = onlineClient.subscribe({
      onCombatShot: (ev: CombatShotEvent) => {
        const local = localRef.current;
        const r = roomRef.current;
        const shooter = r.participants.find((p) => p.id === ev.shooterId);
        const isMe = ev.shooterId === clientId;

        if (!isMe) {
          const pos = shooter ? smoothPosRef.current.get(shooter.id) ?? { x: shooter.x, y: shooter.y } : { x: 0.5, y: 0.2 };
          local.beams.push({
            x1: pos.x,
            y1: pos.y,
            x2: ev.x,
            y2: ev.y,
            color: ev.color,
            life: 0.14,
            maxLife: 0.14,
            width: 2.8,
          });
        }

        for (const hit of ev.hits) {
          if (hit.targetId === clientId) {
            if (!hit.blocked) {
              setDamageOverlayKey((k) => k + 1);
              soundEngine.playPlayerHit();
            } else {
              local.texts.push({
                x: 0.5,
                y: 0.68,
                text: 'QAYTARILDI',
                color: '#10b981',
                life: 0.55,
                maxLife: 0.55,
                isCrit: false,
              });
            }
          }

          if (isMe) {
            local.hitMarkerTimer = 0.16;
            local.hitMarkerCrit = hit.isCrit;
            if (hit.killed) soundEngine.playElimination();
            else soundEngine.playHit(hit.isCrit);
          }

          local.texts.push({
            x: hit.x + (Math.random() - 0.5) * 0.03,
            y: hit.y - 0.06,
            text: hit.blocked ? 'QALQON' : hit.killed ? 'YO\'Q QILINDI' : hit.isCrit ? `${hit.dmg}!` : `${hit.dmg}`,
            color: hit.blocked ? '#10b981' : hit.killed ? '#38bdf8' : hit.isCrit ? '#fbbf24' : '#ffffff',
            life: hit.killed ? 0.95 : 0.62,
            maxLife: hit.killed ? 0.95 : 0.62,
            isCrit: hit.isCrit || hit.killed,
          });

          const count = hit.killed ? 20 : 6;
          for (let k = 0; k < count; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.09 + Math.random() * (hit.killed ? 0.34 : 0.18);
            local.particles.push({
              x: hit.x,
              y: hit.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              color: hit.isCrit ? '#fbbf24' : hit.blocked ? '#10b981' : ev.color,
              size: hit.killed ? 4 : 2.8,
              life: 0.45,
              maxLife: 0.45,
            });
          }
        }
      },
      onCombatGadget: (playerId, gadget) => {
        if (gadget === 'flashbang') {
          if (playerId !== clientId) {
            setFlashOverlayKey((k) => k + 1);
            soundEngine.playFlashbang();
          }
        }
      },
    });
    return unsub;
  }, [clientId]);

  const fireWeapon = useCallback(() => {
    const local = localRef.current;
    const me = roomRef.current.participants.find((p) => p.id === clientId);
    if (!me || !me.alive || me.stunned) return;
    if (local.overheated) return;

    const currentProfile = profileRef.current;
    const weapon = getEffectiveWeaponStats(
      currentProfile.selectedWeapon,
      currentProfile.weaponLevels[currentProfile.selectedWeapon]
    );
    const now = performance.now();
    if (now - local.lastFireMs < weapon.fireIntervalMs) return;

    local.lastFireMs = now;
    local.recoil = Math.min(1, local.recoil + (weapon.id === 'rail' ? 0.85 : 0.4));
    local.heat = Math.min(100, local.heat + weapon.heatPerShot * (local.rapidCoolTimer > 0 ? 0.45 : 1));
    if (local.heat >= 100) {
      local.overheated = true;
      soundEngine.playOverheat();
    } else {
      soundEngine.playShoot(weapon.id);
    }

    const visorHex = VISOR_THEMES[currentProfile.visorColor].hex;
    local.beams.push({
      x1: Math.random() > 0.5 ? 0.78 : 0.22,
      y1: 0.98,
      x2: local.aimX,
      y2: local.aimY,
      color: weapon.id === 'pulse' ? visorHex : weapon.beamColor,
      life: weapon.id === 'rail' ? 0.2 : 0.11,
      maxLife: weapon.id === 'rail' ? 0.2 : 0.11,
      width: weapon.id === 'rail' ? 5.2 : 3,
    });

    onlineClient.sendShoot(local.aimX, local.aimY);
  }, [clientId]);

  const activateGadget = useCallback(
    (gadgetId: GadgetId) => {
      const local = localRef.current;
      if (local.gadgetCd[gadgetId] > 0) return;
      if (!onConsumeGadget(gadgetId)) return;

      local.gadgetCd[gadgetId] = GADGETS[gadgetId].cooldownMs / 1000;
      if (gadgetId === 'cooldown') {
        local.heat = 0;
        local.overheated = false;
        local.rapidCoolTimer = 3.2;
        soundEngine.playCooldown();
      } else if (gadgetId === 'flashbang') {
        setFlashOverlayKey((k) => k + 1);
        soundEngine.playFlashbang();
        onlineClient.sendGadget('flashbang');
      } else if (gadgetId === 'shield') {
        soundEngine.playShield();
        onlineClient.sendGadget('shield');
      }
    },
    [onConsumeGadget]
  );

  // Keyboard bindings
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        localRef.current.isFiring = true;
        fireWeapon();
      } else if (e.key === '1' || e.key.toLowerCase() === 'r') activateGadget('cooldown');
      else if (e.key === '2') activateGadget('flashbang');
      else if (e.key === '3') activateGadget('shield');
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') localRef.current.isFiring = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [activateGadget, fireWeapon]);

  // 60fps Canvas Render Loop
  useEffect(() => {
    let rafId = 0;
    let last = performance.now();
    let lastHud = 0;

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      const local = localRef.current;
      const r = roomRef.current;
      const currentProfile = profileRef.current;
      const weapon = getEffectiveWeaponStats(
        currentProfile.selectedWeapon,
        currentProfile.weaponLevels[currentProfile.selectedWeapon]
      );
      const visorHex = VISOR_THEMES[currentProfile.visorColor].hex;

      if (local.isFiring) fireWeapon();

      const coolMul = local.rapidCoolTimer > 0 ? 2.4 : local.overheated ? 1.25 : 1;
      local.heat = Math.max(0, local.heat - weapon.cooldownRate * coolMul * dt);
      if (local.overheated && local.heat <= 18) local.overheated = false;
      local.rapidCoolTimer = Math.max(0, local.rapidCoolTimer - dt);
      local.recoil = Math.max(0, local.recoil - dt * 4.5);
      local.hitMarkerTimer = Math.max(0, local.hitMarkerTimer - dt);
      (['cooldown', 'flashbang', 'shield'] as GadgetId[]).forEach((g) => {
        local.gadgetCd[g] = Math.max(0, local.gadgetCd[g] - dt);
      });

      // Stream player reticle position gently so opponents see movement
      if (now - local.lastMoveSentMs > 65) {
        local.lastMoveSentMs = now;
        onlineClient.sendMove(local.aimX, Math.max(0.22, Math.min(0.62, local.aimY)));
      }

      ctx.clearRect(0, 0, w, h);

      // Draw all other participants (friends + server bots)
      const me = r.participants.find((p) => p.id === clientId);
      for (const p of r.participants) {
        if (p.id === clientId || !p.alive) continue;
        const prev = smoothPosRef.current.get(p.id) ?? { x: p.x, y: p.y };
        const lerp = Math.min(1, dt * 11);
        const sx = prev.x + (p.x - prev.x) * lerp;
        const sy = prev.y + (p.y - prev.y) * lerp;
        smoothPosRef.current.set(p.id, { x: sx, y: sy });

        const cx = sx * w;
        const cy = sy * h;
        const rad = 0.068 * Math.min(w, h) * 1.1;
        const isFriendly = r.mode === 'team' && me && p.team === me.team;

        ctx.save();
        ctx.translate(cx, cy);

        const accent = isFriendly ? '#38bdf8' : '#fb7185';
        // Outer target ring
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.96, 0, Math.PI * 2);
        ctx.strokeStyle = p.shielded ? '#10b981' : accent;
        ctx.globalAlpha = p.shielded ? 0.9 : 0.55;
        ctx.lineWidth = (p.shielded ? 3.5 : 2) * dpr;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // AR vest silhouette
        ctx.fillStyle = isFriendly ? 'rgba(56,189,248,0.2)' : 'rgba(251,113,133,0.22)';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.2 * dpr;
        ctx.beginPath();
        ctx.moveTo(0, -rad * 0.72);
        ctx.lineTo(rad * 0.52, -rad * 0.34);
        ctx.lineTo(rad * 0.42, rad * 0.66);
        ctx.lineTo(-rad * 0.42, rad * 0.66);
        ctx.lineTo(-rad * 0.52, -rad * 0.34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Critical center optical eye
        if (!isFriendly) {
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.14, 0, Math.PI * 2);
          ctx.fillStyle = p.stunned ? '#fef08a' : '#f43f5e';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.28, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(251,191,36,0.8)';
          ctx.lineWidth = 1.4 * dpr;
          ctx.stroke();
        }

        // HP bar
        const bw = rad * 1.45;
        const bh = 5 * dpr;
        ctx.fillStyle = 'rgba(15,23,42,0.88)';
        ctx.fillRect(-bw / 2, -rad - 12 * dpr, bw, bh);
        ctx.fillStyle = isFriendly ? '#38bdf8' : '#fb7185';
        ctx.fillRect(-bw / 2, -rad - 12 * dpr, bw * Math.max(0, p.hp / p.maxHp), bh);

        // Nameplate
        ctx.font = `600 ${Math.round(11 * dpr)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = isFriendly ? '#bae6fd' : '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(p.isBot ? `${p.name} · Bot` : p.name, 0, rad + 16 * dpr);

        if (p.stunned) {
          ctx.font = `700 ${Math.round(10 * dpr)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = '#fef08a';
          ctx.fillText('KARAXT', 0, -rad - 20 * dpr);
        }

        ctx.restore();
      }

      // Beams
      for (let i = local.beams.length - 1; i >= 0; i--) {
        const b = local.beams[i];
        b.life -= dt;
        if (b.life <= 0) {
          local.beams.splice(i, 1);
          continue;
        }
        const alpha = b.life / b.maxLife;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = alpha * 0.65;
        ctx.lineWidth = b.width * 2.4 * dpr;
        ctx.beginPath();
        ctx.moveTo(b.x1 * w, b.y1 * h);
        ctx.lineTo(b.x2 * w, b.y2 * h);
        ctx.stroke();
        ctx.strokeStyle = '#fff';
        ctx.globalAlpha = alpha;
        ctx.lineWidth = b.width * 0.7 * dpr;
        ctx.beginPath();
        ctx.moveTo(b.x1 * w, b.y1 * h);
        ctx.lineTo(b.x2 * w, b.y2 * h);
        ctx.stroke();
        ctx.restore();
      }

      // Particles
      for (let i = local.particles.length - 1; i >= 0; i--) {
        const pt = local.particles[i];
        pt.life -= dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 0.25 * dt;
        if (pt.life <= 0) {
          local.particles.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = pt.life / pt.maxLife;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x * w, pt.y * h, pt.size * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating texts
      for (let i = local.texts.length - 1; i >= 0; i--) {
        const t = local.texts[i];
        t.life -= dt;
        t.y -= 0.055 * dt;
        if (t.life <= 0) {
          local.texts.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = t.life / t.maxLife;
        ctx.font = `${t.isCrit ? '800' : '700'} ${Math.round((t.isCrit ? 19 : 14) * dpr)}px "Barlow Condensed", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#020617';
        ctx.fillText(t.text, t.x * w + dpr, t.y * h + dpr);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x * w, t.y * h);
        ctx.restore();
      }

      // Reticle with heat arc
      const rx = local.aimX * w;
      const ry = local.aimY * h;
      const rr = (22 + local.recoil * 12) * dpr;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(226,232,240,0.25)';
      ctx.lineWidth = 2.5 * dpr;
      ctx.stroke();

      const hf = Math.min(1, local.heat / 100);
      if (hf > 0.01) {
        ctx.beginPath();
        ctx.arc(0, 0, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hf);
        ctx.strokeStyle = local.overheated ? '#ef4444' : hf > 0.7 ? '#f59e0b' : visorHex;
        ctx.lineWidth = 3.2 * dpr;
        ctx.stroke();
      }

      ctx.strokeStyle = local.overheated ? '#f87171' : '#f8fafc';
      ctx.lineWidth = 1.6 * dpr;
      const g = 8 * dpr;
      const l = 7 * dpr;
      ctx.beginPath();
      ctx.moveTo(0, -g);
      ctx.lineTo(0, -g - l);
      ctx.moveTo(0, g);
      ctx.lineTo(0, g + l);
      ctx.moveTo(-g, 0);
      ctx.lineTo(-g - l, 0);
      ctx.moveTo(g, 0);
      ctx.lineTo(g + l, 0);
      ctx.stroke();

      if (local.hitMarkerTimer > 0) {
        ctx.strokeStyle = local.hitMarkerCrit ? '#fbbf24' : '#ffffff';
        ctx.lineWidth = (local.hitMarkerCrit ? 3 : 2.2) * dpr;
        const h1 = 6 * dpr;
        const h2 = (local.hitMarkerCrit ? 18 : 14) * dpr;
        ctx.beginPath();
        ctx.moveTo(-h1, -h1);
        ctx.lineTo(-h2, -h2);
        ctx.moveTo(h1, -h1);
        ctx.lineTo(h2, -h2);
        ctx.moveTo(-h1, h1);
        ctx.lineTo(-h2, h2);
        ctx.moveTo(h1, h1);
        ctx.lineTo(h2, h2);
        ctx.stroke();
      }
      ctx.restore();

      if (me?.shielded) {
        ctx.strokeStyle = 'rgba(16,185,129,0.55)';
        ctx.lineWidth = 10 * dpr;
        ctx.strokeRect(5 * dpr, 5 * dpr, w - 10 * dpr, h - 10 * dpr);
      }

      if (backdropDivRef.current) {
        backdropDivRef.current.style.transform = `translate3d(${(-local.parallaxX * 14).toFixed(
          1
        )}px, ${(-local.parallaxY * 10).toFixed(1)}px, 0) scale(1.06)`;
      }

      if (now - lastHud > 75) {
        lastHud = now;
        setHud({
          heat: Math.round(local.heat),
          overheated: local.overheated,
          gadgetCd: { ...local.gadgetCd },
        });
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [clientId, fireWeapon]);

  const me = room.participants.find((p) => p.id === clientId);
  const myHp = me?.hp ?? 100;
  const myMaxHp = me?.maxHp ?? 100;
  const bgImage = activeBackdrop === 'courtyard' ? GAME_ASSETS.arenaCourtyard : GAME_ASSETS.arenaIndoor;
  const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#060B11] select-none touch-none">
      {activeBackdrop === 'camera' && (
        <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      )}
      {activeBackdrop !== 'camera' && (
        <div
          ref={backdropDivRef}
          aria-hidden="true"
          className="absolute -inset-6 bg-cover bg-center will-change-transform"
          style={{ backgroundImage: `url(${bgImage})`, transform: 'translate3d(0px, 0px, 0) scale(1.06)' }}
        />
      )}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-950/25 to-slate-950/75"
      />

      <canvas
        ref={canvasRef}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = (e.clientX - rect.left) / rect.width;
          const y = (e.clientY - rect.top) / rect.height;
          localRef.current.aimX = Math.max(0.02, Math.min(0.98, x));
          localRef.current.aimY = Math.max(0.02, Math.min(0.98, y));
          localRef.current.parallaxX = (x - 0.5) * 1.4;
          localRef.current.parallaxY = (y - 0.5) * 1.4;
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          localRef.current.isFiring = true;
          fireWeapon();
        }}
        onPointerUp={() => {
          localRef.current.isFiring = false;
        }}
        onPointerCancel={() => {
          localRef.current.isFiring = false;
        }}
        className="absolute inset-0 h-full w-full cursor-crosshair"
      />

      {flashOverlayKey > 0 && (
        <div key={`flash-${flashOverlayKey}`} className="pointer-events-none absolute inset-0 bg-white animate-flash-fade" />
      )}
      {damageOverlayKey > 0 && (
        <div key={`dmg-${damageOverlayKey}`} className="pointer-events-none absolute inset-0 bg-rose-600/35 animate-damage-pulse" />
      )}

      {/* Respawn overlay */}
      {me && !me.alive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/55">
          <div className="text-center">
            <p className="font-display text-4xl font-extrabold text-rose-400">Nishonga olindingiz</p>
            <p className="mt-1 font-mono text-lg text-white tabular-nums">
              {me.respawnIn}s ichida qayta tirilasiz
            </p>
          </div>
        </div>
      )}

      {/* Top HUD */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 p-3 sm:p-5">
        <div className="rounded-lg border border-white/15 bg-slate-950/82 px-3.5 py-2 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span>HP</span>
            <span className="font-mono font-bold text-white tabular-nums">
              {myHp}/{myMaxHp}
            </span>
            <span className="text-sky-300 font-mono">{room.code}</span>
          </div>
          <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-150 ${
                myHp > 50 ? 'bg-emerald-400' : myHp > 25 ? 'bg-amber-400' : 'bg-rose-500'
              }`}
              style={{ width: `${Math.max(0, (myHp / myMaxHp) * 100)}%` }}
            />
          </div>
        </div>

        <div className="flex items-center gap-4 rounded-lg border border-white/15 bg-slate-950/82 px-4 py-2 backdrop-blur-md">
          {room.mode === 'team' ? (
            <div className="flex items-center gap-2 font-display text-2xl font-extrabold tabular-nums">
              <span className="text-sky-400">{room.blueScore}</span>
              <span className="text-slate-500 text-base">-</span>
              <span className="text-rose-400">{room.redScore}</span>
            </div>
          ) : (
            <div className="font-display text-2xl font-extrabold text-white tabular-nums">
              {me?.kills ?? 0} zarba
            </div>
          )}
          <span className="h-5 w-px bg-white/15" aria-hidden="true" />
          <span className="font-mono text-base font-bold text-amber-300 tabular-nums">
            {formatTime(room.timeLeft)}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => switchBackdrop(activeBackdrop === 'camera' ? 'indoor' : 'camera')}
            className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/80 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800 backdrop-blur-md cursor-pointer"
          >
            {activeBackdrop === 'camera' ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            <span className="hidden sm:inline">{activeBackdrop === 'camera' ? 'Arena' : 'Kamera'}</span>
          </button>
          {fsSupported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
              className={`flex h-10 w-10 items-center justify-center rounded-lg border backdrop-blur-md cursor-pointer ${
                isFullscreen
                  ? 'border-sky-400/70 bg-sky-400/20 text-sky-300'
                  : 'border-white/15 bg-slate-950/80 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-slate-950/80 text-slate-200 hover:bg-slate-800 backdrop-blur-md cursor-pointer"
          >
            {profile.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onLeave();
            }}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-slate-950/80 text-rose-300 hover:bg-rose-500/20 backdrop-blur-md cursor-pointer"
            title="Xonadan chiqish"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {cameraErrorMsg && (
        <div className="pointer-events-none absolute inset-x-0 top-20 flex justify-center px-4">
          <div className="rounded-md border border-amber-400/40 bg-slate-950/90 px-3 py-1.5 text-xs text-amber-200">
            {cameraErrorMsg}
          </div>
        </div>
      )}

      {/* First-person optical AR blaster barrel */}
      <BlasterOverlay
        weaponId={profile.selectedWeapon}
        accentHex={VISOR_THEMES[profile.visorColor].hex}
        heat={hud.heat}
        overheated={hud.overheated}
        recoil={localRef.current.recoil}
      />

      {/* Bottom HUD */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
        <div className="pointer-events-auto flex flex-col gap-2 rounded-lg border border-white/15 bg-slate-950/82 p-2.5 backdrop-blur-md">
          <div className="flex items-center gap-1.5">
            {WEAPON_LIST.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  onSwitchWeapon(w.id);
                  onlineClient.switchWeapon(w.id);
                }}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  profile.selectedWeapon === w.id
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {w.name.split(' ')[0]}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 px-0.5 text-[11px] text-slate-300">
            <span>{hud.overheated ? 'Qizib ketdi!' : 'Onlayn jang'}</span>
            <span className={`font-mono font-bold tabular-nums ${hud.overheated ? 'text-rose-400' : 'text-sky-300'}`}>
              {hud.heat}%
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {(
            [
              { id: 'cooldown' as GadgetId, Icon: Snowflake, accent: 'text-sky-300' },
              { id: 'flashbang' as GadgetId, Icon: Sparkles, accent: 'text-amber-300' },
              { id: 'shield' as GadgetId, Icon: Shield, accent: 'text-emerald-300' },
            ] as const
          ).map(({ id, Icon, accent }) => {
            const spec = GADGETS[id];
            const charges = profile.gadgetCharges[id];
            const cd = hud.gadgetCd[id];
            const disabled = charges <= 0 || cd > 0;
            return (
              <button
                key={id}
                type="button"
                disabled={disabled}
                onClick={() => activateGadget(id)}
                className={`flex h-14 min-w-[74px] flex-col items-center justify-center rounded-lg border px-2 backdrop-blur-md ${
                  disabled
                    ? 'border-white/10 bg-slate-950/60 text-slate-500 cursor-not-allowed'
                    : 'border-white/20 bg-slate-950/85 text-white hover:border-sky-400/60 cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-1">
                  <Icon className={`h-4 w-4 ${disabled ? 'text-slate-600' : accent}`} />
                  <span className="font-mono text-xs font-bold tabular-nums">
                    {cd > 0 ? `${Math.ceil(cd)}s` : `×${charges}`}
                  </span>
                </div>
                <span className="mt-0.5 text-[11px] font-medium">{spec.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              localRef.current.isFiring = true;
              fireWeapon();
            }}
            onPointerUp={() => {
              localRef.current.isFiring = false;
            }}
            className={`flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 font-display text-xs font-extrabold tracking-wide shadow-xl active:scale-90 transition-transform cursor-pointer sm:hidden ${
              hud.overheated
                ? 'border-rose-400 bg-rose-500/30 text-rose-100'
                : 'border-white/50 bg-sky-400 text-slate-950'
            }`}
          >
            <Zap className="h-5 w-5" />
            <span>OTISH</span>
          </button>
        </div>
      </div>

      <div className="pointer-events-none hidden sm:flex absolute bottom-20 right-5 items-center gap-2 text-[11px] text-slate-300/75">
        <Crosshair className="h-3.5 w-3.5" />
        <span>Onlayn jonli sync · 1-2-3 Qurilmalar</span>
      </div>
    </div>
  );
}

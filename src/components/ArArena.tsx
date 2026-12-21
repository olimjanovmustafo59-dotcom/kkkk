import { Camera, CameraOff, Crosshair, Maximize2, Minimize2, Pause, Play, Shield, Snowflake, Sparkles, Volume2, VolumeX, Zap } from 'lucide-react';
import { useFullscreen } from '../game/fullscreen';
import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../game/audio';
import {
  DEFAULT_RIVAL_NAMES,
  DIFFICULTY_META,
  GAME_ASSETS,
  GADGETS,
  MODE_META,
  VISOR_THEMES,
  WEAPON_LIST,
  getEffectiveWeaponStats,
} from '../game/config';
import { BlasterOverlay } from './BlasterOverlay';
import type {
  ArenaBackdrop,
  GadgetId,
  MatchConfig,
  MatchResult,
  PlayerProfile,
  StandingRow,
  WeaponId,
} from '../game/types';

interface ArArenaProps {
  profile: PlayerProfile;
  config: MatchConfig;
  isPaused: boolean;
  onTogglePause: () => void;
  onExit: () => void;
  onMatchEnd: (result: MatchResult) => void;
  onConsumeGadget: (gadgetId: GadgetId) => boolean;
  onSwitchWeapon: (weaponId: WeaponId) => void;
  onToggleSound: () => void;
}

type EntityKind = 'scout' | 'striker' | 'boss' | 'rival' | 'teammate';

interface TargetEntity {
  id: number;
  kind: EntityKind;
  name: string;
  team: 'red' | 'blue' | 'solo';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vx: number;
  vy: number;
  scale: number; // 0.65..1.4
  radius: number; // normalized hit radius at scale=1
  hp: number;
  maxHp: number;
  fireTimer: number;
  chargeProgress: number; // 0..1 telegraph before shooting
  hitFlash: number;
  stunTimer: number;
  bobPhase: number;
  respawnTimer: number; // 0 when active
  kills: number;
  score: number;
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

interface IncomingBolt {
  x: number;
  y: number;
  startX: number;
  startY: number;
  progress: number; // 0..1
  speed: number;
  damage: number;
  color: string;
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

interface HudSnapshot {
  hp: number;
  maxHp: number;
  heat: number;
  overheated: boolean;
  timeLeft: number;
  score: number;
  blueScore: number;
  redScore: number;
  kills: number;
  deaths: number;
  streak: number;
  wave: number;
  shieldActive: number;
  rapidCoolActive: number;
  flashActive: number;
  gadgetCooldowns: Record<GadgetId, number>;
  waveBanner: string | null;
  cameraState: 'idle' | 'live' | 'denied';
  activeBackdrop: ArenaBackdrop;
}

const TARGET_SCORE_TEAM = 18;
const TARGET_SCORE_FFA = 15;

export function ArArena({
  profile,
  config,
  isPaused,
  onTogglePause,
  onExit,
  onMatchEnd,
  onConsumeGadget,
  onSwitchWeapon,
  onToggleSound,
}: ArArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const backdropDivRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const droneImgRef = useRef<HTMLImageElement | null>(null);
  const { isFullscreen, supported: fsSupported, toggle: toggleFullscreen } = useFullscreen();

  const [hud, setHud] = useState<HudSnapshot>({
    hp: 100,
    maxHp: 100,
    heat: 0,
    overheated: false,
    timeLeft: config.durationSec,
    score: 0,
    blueScore: 0,
    redScore: 0,
    kills: 0,
    deaths: 0,
    streak: 0,
    wave: 1,
    shieldActive: 0,
    rapidCoolActive: 0,
    flashActive: 0,
    gadgetCooldowns: { cooldown: 0, flashbang: 0, shield: 0 },
    waveBanner: config.mode === 'solo' ? "1-to'lqin" : MODE_META[config.mode].name,
    cameraState: 'idle',
    activeBackdrop: config.backdrop,
  });

  const [flashOverlayKey, setFlashOverlayKey] = useState(0);
  const [damageOverlayKey, setDamageOverlayKey] = useState(0);
  const [cameraErrorMsg, setCameraErrorMsg] = useState<string | null>(null);

  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const backdropRef = useRef<ArenaBackdrop>(config.backdrop);

  const simRef = useRef({
    finished: false,
    hp: 100,
    maxHp: 100,
    heat: 0,
    overheated: false,
    lastFireMs: 0,
    isFiring: false,
    aimX: 0.5,
    aimY: 0.45,
    parallaxX: 0,
    parallaxY: 0,
    gyroBaseBeta: null as number | null,
    gyroBaseGamma: null as number | null,
    timeLeft: config.durationSec,
    score: 0,
    blueScore: 0,
    redScore: 0,
    kills: 0,
    deaths: 0,
    streak: 0,
    bestStreak: 0,
    shotsFired: 0,
    shotsHit: 0,
    crits: 0,
    wave: 1,
    waveBannerTimer: 1.8,
    waveBanner: config.mode === 'solo' ? "1-to'lqin" : MODE_META[config.mode].name,
    hitMarkerTimer: 0,
    hitMarkerCrit: false,
    recoil: 0,
    screenShake: 0,
    shieldTimer: 0,
    rapidCoolTimer: 0,
    flashTimer: 0,
    gadgetCd: { cooldown: 0, flashbang: 0, shield: 0 } as Record<GadgetId, number>,
    nextId: 1,
    entities: [] as TargetEntity[],
    beams: [] as BeamTracer[],
    bolts: [] as IncomingBolt[],
    particles: [] as Particle[],
    texts: [] as FloatingText[],
    lastHudSync: 0,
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
      setCameraErrorMsg("Brauzer kamerani qo'llab-quvvatlamaydi. Simulyatsiya arenasi yoqildi.");
      backdropRef.current = 'indoor';
      setHud((h) => ({ ...h, cameraState: 'denied', activeBackdrop: 'indoor' }));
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
      backdropRef.current = 'camera';
      setHud((h) => ({ ...h, cameraState: 'live', activeBackdrop: 'camera' }));
    } catch {
      setCameraErrorMsg("Kamera ruxsati berilmadi. Simulyatsiya arenasi faol.");
      backdropRef.current = 'indoor';
      setHud((h) => ({ ...h, cameraState: 'denied', activeBackdrop: 'indoor' }));
    }
  }, [stopCamera]);

  const switchBackdrop = useCallback(
    (next: ArenaBackdrop) => {
      if (next === 'camera') {
        startCamera();
      } else {
        stopCamera();
        setCameraErrorMsg(null);
        backdropRef.current = next;
        setHud((h) => ({ ...h, activeBackdrop: next, cameraState: 'idle' }));
      }
    },
    [startCamera, stopCamera]
  );

  // Spawn helpers
  const spawnSoloWave = useCallback(
    (wave: number) => {
      const sim = simRef.current;
      const diff = DIFFICULTY_META[config.difficulty];
      const entities: TargetEntity[] = [];
      const isBossWave = wave % 3 === 0;
      const count = isBossWave ? 3 : Math.min(3 + wave, 6);

      for (let i = 0; i < count; i++) {
        const isStriker = wave >= 2 && i % 2 === 1;
        const hp = Math.round((isStriker ? 95 : 70) * diff.enemyHpMul * (1 + (wave - 1) * 0.14));
        entities.push({
          id: sim.nextId++,
          kind: isStriker ? 'striker' : 'scout',
          name: isStriker ? 'Hujumchi Dron' : 'Razvedka Dron',
          team: 'solo',
          x: 0.16 + ((i + 0.5) / count) * 0.68,
          y: 0.28 + Math.random() * 0.28,
          vx: (Math.random() > 0.5 ? 1 : -1) * (isStriker ? 0.14 : 0.095),
          vy: (Math.random() > 0.5 ? 1 : -1) * 0.04,
          scale: isStriker ? 0.96 : 0.9,
          radius: isStriker ? 0.068 : 0.062,
          hp,
          maxHp: hp,
          fireTimer: 1.6 + Math.random() * 2.1,
          chargeProgress: 0,
          hitFlash: 0,
          stunTimer: 0,
          bobPhase: Math.random() * Math.PI * 2,
          respawnTimer: 0,
          kills: 0,
          score: 0,
        });
      }

      if (isBossWave) {
        const bossHp = Math.round(340 * diff.enemyHpMul * (1 + (wave / 3 - 1) * 0.25));
        entities.push({
          id: sim.nextId++,
          kind: 'boss',
          name: `Boss Yadro ${wave / 3}`,
          team: 'solo',
          x: 0.5,
          y: 0.34,
          vx: 0.085,
          vy: 0.028,
          scale: 1.32,
          radius: 0.085,
          hp: bossHp,
          maxHp: bossHp,
          fireTimer: 1.8,
          chargeProgress: 0,
          hitFlash: 0,
          stunTimer: 0,
          bobPhase: 0,
          respawnTimer: 0,
          kills: 0,
          score: 0,
        });
      }

      sim.entities = entities;
      sim.waveBanner = isBossWave ? `${wave}-to'lqin · Boss!` : `${wave}-to'lqin`;
      sim.waveBannerTimer = 1.9;
    },
    [config.difficulty]
  );

  const spawnPartyMatch = useCallback(() => {
    const sim = simRef.current;
    const diff = DIFFICULTY_META[config.difficulty];
    const rivals = config.customRivals.length >= 3 ? config.customRivals : DEFAULT_RIVAL_NAMES;
    const entities: TargetEntity[] = [];

    if (config.mode === 'ffa') {
      for (let i = 0; i < 3; i++) {
        const hp = Math.round(105 * diff.enemyHpMul);
        entities.push({
          id: sim.nextId++,
          kind: 'rival',
          name: rivals[i] ?? `Raqib ${i + 1}`,
          team: 'red',
          x: 0.22 + i * 0.28,
          y: 0.34 + (i % 2) * 0.14,
          vx: (i % 2 === 0 ? 1 : -1) * (0.11 + i * 0.015),
          vy: (Math.random() > 0.5 ? 1 : -1) * 0.035,
          scale: 1,
          radius: 0.064,
          hp,
          maxHp: hp,
          fireTimer: 1.5 + Math.random() * 1.6,
          chargeProgress: 0,
          hitFlash: 0,
          stunTimer: 0,
          bobPhase: i * 1.7,
          respawnTimer: 0,
          kills: 0,
          score: 0,
        });
      }
    } else if (config.mode === 'team') {
      // 3 Red opponents
      for (let i = 0; i < 3; i++) {
        const hp = Math.round(110 * diff.enemyHpMul);
        entities.push({
          id: sim.nextId++,
          kind: 'rival',
          name: rivals[i] ?? `Qizil ${i + 1}`,
          team: 'red',
          x: 0.2 + i * 0.3,
          y: 0.33 + (i === 1 ? -0.05 : 0.08),
          vx: (i % 2 === 0 ? 1 : -1) * 0.115,
          vy: 0.03,
          scale: 0.98,
          radius: 0.064,
          hp,
          maxHp: hp,
          fireTimer: 1.6 + Math.random() * 1.5,
          chargeProgress: 0,
          hitFlash: 0,
          stunTimer: 0,
          bobPhase: i * 1.4,
          respawnTimer: 0,
          kills: 0,
          score: 0,
        });
      }
      // 2 Blue teammates (AI allies providing visual cover & scoring points!)
      for (let i = 0; i < 2; i++) {
        entities.push({
          id: sim.nextId++,
          kind: 'teammate',
          name: rivals[i + 3] ?? `Jamoadosh ${i + 1}`,
          team: 'blue',
          x: i === 0 ? 0.16 : 0.84,
          y: 0.56,
          vx: i === 0 ? 0.04 : -0.04,
          vy: 0.015,
          scale: 0.84,
          radius: 0.055,
          hp: 100,
          maxHp: 100,
          fireTimer: 2.8 + i * 1.1,
          chargeProgress: 0,
          hitFlash: 0,
          stunTimer: 0,
          bobPhase: i * 2.2,
          respawnTimer: 0,
          kills: 0,
          score: 0,
        });
      }
    }

    sim.entities = entities;
  }, [config.customRivals, config.difficulty, config.mode]);

  const finishMatch = useCallback(
    (victory: boolean) => {
      const sim = simRef.current;
      if (sim.finished) return;
      sim.finished = true;
      sim.isFiring = false;
      stopCamera();

      if (victory) soundEngine.playVictory();
      else soundEngine.playDefeat();

      const diff = DIFFICULTY_META[config.difficulty];
      const baseScore = sim.score + sim.kills * 120 + sim.crits * 35 + sim.bestStreak * 60;
      const accuracy = sim.shotsFired > 0 ? sim.shotsHit / sim.shotsFired : 0;
      const xpEarned = Math.round(
        (75 + sim.kills * 22 + (victory ? 85 : 25) + accuracy * 40) * diff.rewardMul
      );
      const coinsEarned = Math.round(
        (55 + sim.kills * 16 + (victory ? 95 : 20)) * diff.rewardMul
      );

      let crateEarned: MatchResult['crateEarned'] = null;
      const roll = Math.random();
      if (victory) {
        if (roll > 0.9) crateEarned = 'legendary';
        else if (roll > 0.62) crateEarned = 'epic';
        else if (roll > 0.25) crateEarned = 'rare';
        else crateEarned = 'common';
      } else if (sim.kills >= 3 && roll > 0.45) {
        crateEarned = 'common';
      }

      const playerTeam: StandingRow['team'] = config.mode === 'solo' ? 'solo' : 'blue';
      const standings: StandingRow[] = [
        {
          name: profileRef.current.callsign,
          team: playerTeam,
          kills: sim.kills,
          score: baseScore,
          isPlayer: true,
        },
        ...sim.entities
          .filter((e) => e.kind === 'rival' || e.kind === 'teammate')
          .map((e) => ({
            name: e.name,
            team: e.team as StandingRow['team'],
            kills: e.kills,
            score: e.score,
            isPlayer: false,
          })),
      ].sort((a, b) => b.score - a.score || b.kills - a.kills);

      onMatchEnd({
        mode: config.mode,
        victory,
        score: baseScore,
        blueScore: sim.blueScore,
        redScore: sim.redScore,
        kills: sim.kills,
        deaths: sim.deaths,
        waveReached: sim.wave,
        shotsFired: sim.shotsFired,
        shotsHit: sim.shotsHit,
        crits: sim.crits,
        bestStreak: sim.bestStreak,
        xpEarned,
        coinsEarned,
        crateEarned,
        standings,
        playedAt: new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' }),
      });
    },
    [config.difficulty, config.mode, onMatchEnd, stopCamera]
  );

  // Trigger tactical gadget
  const activateGadget = useCallback(
    (gadgetId: GadgetId) => {
      const sim = simRef.current;
      if (sim.finished || pausedRef.current) return;
      if (sim.gadgetCd[gadgetId] > 0) return;

      const consumed = onConsumeGadget(gadgetId);
      if (!consumed) return;

      sim.gadgetCd[gadgetId] = GADGETS[gadgetId].cooldownMs / 1000;

      if (gadgetId === 'cooldown') {
        sim.heat = 0;
        sim.overheated = false;
        sim.rapidCoolTimer = 3.2;
        soundEngine.playCooldown();
        sim.texts.push({
          x: 0.5,
          y: 0.62,
          text: 'Sovutildi!',
          color: '#38bdf8',
          life: 0.9,
          maxLife: 0.9,
          isCrit: true,
        });
      } else if (gadgetId === 'flashbang') {
        sim.flashTimer = 3.5;
        sim.bolts = [];
        sim.entities.forEach((e) => {
          if (e.team !== 'blue' && e.respawnTimer <= 0) {
            e.stunTimer = 3.5;
            e.chargeProgress = 0;
          }
        });
        setFlashOverlayKey((k) => k + 1);
        soundEngine.playFlashbang();
      } else if (gadgetId === 'shield') {
        sim.shieldTimer = 4.2;
        soundEngine.playShield();
        sim.texts.push({
          x: 0.5,
          y: 0.62,
          text: 'Qalqon faol',
          color: '#10b981',
          life: 0.9,
          maxLife: 0.9,
          isCrit: false,
        });
      }
    },
    [onConsumeGadget]
  );

  // Shooting logic
  const fireWeapon = useCallback(() => {
    const sim = simRef.current;
    if (sim.finished || pausedRef.current) return;
    if (sim.overheated) return;

    const currentProfile = profileRef.current;
    const weapon = getEffectiveWeaponStats(
      currentProfile.selectedWeapon,
      currentProfile.weaponLevels[currentProfile.selectedWeapon]
    );
    const now = performance.now();
    if (now - sim.lastFireMs < weapon.fireIntervalMs) return;

    sim.lastFireMs = now;
    sim.recoil = Math.min(1, sim.recoil + (weapon.id === 'rail' ? 0.9 : weapon.id === 'scatter' ? 0.72 : 0.34));
    sim.heat = Math.min(100, sim.heat + weapon.heatPerShot * (sim.rapidCoolTimer > 0 ? 0.45 : 1));
    if (sim.heat >= 100) {
      sim.overheated = true;
      soundEngine.playOverheat();
    } else {
      soundEngine.playShoot(weapon.id);
    }

    const visorHex = VISOR_THEMES[currentProfile.visorColor].hex;
    const beamColor = weapon.id === 'pulse' ? visorHex : weapon.beamColor;
    let landedAny = false;
    let landedCrit = false;

    for (let p = 0; p < weapon.pellets; p++) {
      sim.shotsFired += 1;
      const spreadX = (Math.random() - 0.5) * weapon.spread * (p === 0 ? 0.25 : 1.4);
      const spreadY = (Math.random() - 0.5) * weapon.spread * (p === 0 ? 0.25 : 1.4);
      const tx = Math.max(0.02, Math.min(0.98, sim.aimX + spreadX));
      const ty = Math.max(0.02, Math.min(0.98, sim.aimY + spreadY));

      // Beam originates alternately from left/right lower corners like dual-axis AR blaster
      const fromRight = (sim.shotsFired + p) % 2 === 0;
      sim.beams.push({
        x1: fromRight ? 0.78 : 0.22,
        y1: 0.98,
        x2: tx,
        y2: ty,
        color: beamColor,
        life: weapon.id === 'rail' ? 0.22 : 0.12,
        maxLife: weapon.id === 'rail' ? 0.22 : 0.12,
        width: weapon.id === 'rail' ? 5.5 : weapon.id === 'scatter' ? 2.6 : 3.2,
      });

      // Check closest active enemy target under hit point
      let hitTarget: TargetEntity | null = null;
      let isCrit = false;

      for (let i = sim.entities.length - 1; i >= 0; i--) {
        const e = sim.entities[i];
        if (e.respawnTimer > 0 || e.team === 'blue') continue;
        const dx = tx - e.x;
        const dy = (ty - e.y) * 0.85; // slightly forgiving vertical ratio for 16:9
        const dist = Math.hypot(dx, dy);
        const hitR = e.radius * e.scale;
        if (dist <= hitR) {
          hitTarget = e;
          isCrit = dist <= hitR * 0.36;
          break;
        }
      }

      if (hitTarget) {
        landedAny = true;
        if (isCrit) landedCrit = true;
        sim.shotsHit += 1;
        if (isCrit) sim.crits += 1;

        const dmg = Math.round(weapon.damage * (isCrit ? weapon.critMultiplier : 1));
        hitTarget.hp -= dmg;
        hitTarget.hitFlash = 0.16;

        // Impact particles
        for (let k = 0; k < (isCrit ? 10 : 5); k++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.08 + Math.random() * 0.24;
          sim.particles.push({
            x: tx,
            y: ty,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: isCrit ? '#fbbf24' : beamColor,
            size: isCrit ? 4.2 : 2.8,
            life: 0.32 + Math.random() * 0.18,
            maxLife: 0.5,
          });
        }

        sim.texts.push({
          x: hitTarget.x + (Math.random() - 0.5) * 0.04,
          y: hitTarget.y - 0.05,
          text: isCrit ? `${dmg}!` : `${dmg}`,
          color: isCrit ? '#fbbf24' : '#f8fafc',
          life: 0.65,
          maxLife: 0.65,
          isCrit,
        });

        if (hitTarget.hp <= 0) {
          soundEngine.playElimination();
          sim.kills += 1;
          sim.streak += 1;
          if (sim.streak > sim.bestStreak) sim.bestStreak = sim.streak;
          sim.blueScore += 1;
          sim.score += hitTarget.kind === 'boss' ? 450 : hitTarget.kind === 'striker' ? 160 : 120;
          sim.screenShake = Math.min(1, sim.screenShake + (hitTarget.kind === 'boss' ? 0.9 : 0.35));

          // Burst particles
          for (let k = 0; k < (hitTarget.kind === 'boss' ? 32 : 18); k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.1 + Math.random() * 0.38;
            sim.particles.push({
              x: hitTarget.x,
              y: hitTarget.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              color: k % 3 === 0 ? '#fbbf24' : k % 2 === 0 ? '#fb7185' : '#38bdf8',
              size: 3 + Math.random() * 4.5,
              life: 0.5 + Math.random() * 0.32,
              maxLife: 0.82,
            });
          }

          sim.texts.push({
            x: hitTarget.x,
            y: hitTarget.y - 0.09,
            text: hitTarget.kind === 'boss' ? 'BOSS YO\'Q QILINDI' : sim.streak >= 3 ? `SERIYA x${sim.streak}` : '+1 BALL',
            color: '#38bdf8',
            life: 0.95,
            maxLife: 0.95,
            isCrit: true,
          });

          if (config.mode === 'solo') {
            hitTarget.respawnTimer = 9999; // cleared in wave check
          } else {
            const diff = DIFFICULTY_META[config.difficulty];
            hitTarget.respawnTimer = 2.6;
            hitTarget.hp = Math.round(108 * diff.enemyHpMul);
            hitTarget.maxHp = hitTarget.hp;
            hitTarget.chargeProgress = 0;
            hitTarget.stunTimer = 0;
          }

          // Instant score victory check
          if (config.mode === 'team' && sim.blueScore >= TARGET_SCORE_TEAM) {
            finishMatch(true);
            return;
          }
          if (config.mode === 'ffa' && sim.kills >= TARGET_SCORE_FFA) {
            finishMatch(true);
            return;
          }
        }
      }
    }

    if (landedAny) {
      sim.hitMarkerTimer = 0.16;
      sim.hitMarkerCrit = landedCrit;
      soundEngine.playHit(landedCrit);
    }
  }, [config.difficulty, config.mode, finishMatch]);

  // Initialize match on mount
  useEffect(() => {
    const img = new Image();
    img.src = GAME_ASSETS.droneScout;
    droneImgRef.current = img;

    if (config.mode === 'solo') {
      spawnSoloWave(1);
    } else {
      spawnPartyMatch();
    }

    if (config.backdrop === 'camera') {
      startCamera();
    }

    return () => {
      stopCamera();
    };
  }, [config.backdrop, config.mode, spawnPartyMatch, spawnSoloWave, startCamera, stopCamera]);

  // Keyboard & Gyro listeners
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        simRef.current.isFiring = true;
        fireWeapon();
      } else if (e.key === '1' || e.key.toLowerCase() === 'r') {
        activateGadget('cooldown');
      } else if (e.key === '2') {
        activateGadget('flashbang');
      } else if (e.key === '3') {
        activateGadget('shield');
      } else if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        onTogglePause();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        simRef.current.isFiring = false;
      }
    };

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      const sim = simRef.current;
      if (sim.gyroBaseBeta === null) {
        sim.gyroBaseBeta = e.beta;
        sim.gyroBaseGamma = e.gamma;
      }
      const dx = Math.max(-1, Math.min(1, (e.gamma - (sim.gyroBaseGamma ?? 0)) / 24));
      const dy = Math.max(-1, Math.min(1, (e.beta - (sim.gyroBaseBeta ?? 0)) / 24));
      sim.parallaxX = dx * 0.6;
      sim.parallaxY = dy * 0.6;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, [activateGadget, fireWeapon, onTogglePause]);

  // Main 60fps canvas simulation & rendering loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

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

      const sim = simRef.current;
      const currentProfile = profileRef.current;
      const weaponStats = getEffectiveWeaponStats(
        currentProfile.selectedWeapon,
        currentProfile.weaponLevels[currentProfile.selectedWeapon]
      );
      const diff = DIFFICULTY_META[config.difficulty];
      const visorHex = VISOR_THEMES[currentProfile.visorColor].hex;

      // Update simulation when active
      if (!pausedRef.current && !sim.finished) {
        // Hold-to-fire support
        if (sim.isFiring) {
          fireWeapon();
        }

        // Timer
        sim.timeLeft = Math.max(0, sim.timeLeft - dt);
        if (sim.timeLeft <= 0) {
          const won =
            config.mode === 'solo'
              ? sim.kills >= 4
              : config.mode === 'team'
              ? sim.blueScore >= sim.redScore
              : sim.blueScore >= Math.max(0, ...sim.entities.map((e) => e.kills));
          finishMatch(won);
        }

        // Heat & cooldown
        const coolMul = sim.rapidCoolTimer > 0 ? 2.4 : sim.overheated ? 1.25 : 1;
        sim.heat = Math.max(0, sim.heat - weaponStats.cooldownRate * coolMul * dt);
        if (sim.overheated && sim.heat <= 18) {
          sim.overheated = false;
        }

        // Timers
        sim.hitMarkerTimer = Math.max(0, sim.hitMarkerTimer - dt);
        sim.recoil = Math.max(0, sim.recoil - dt * 4.5);
        sim.screenShake = Math.max(0, sim.screenShake - dt * 3.8);
        sim.shieldTimer = Math.max(0, sim.shieldTimer - dt);
        sim.rapidCoolTimer = Math.max(0, sim.rapidCoolTimer - dt);
        sim.flashTimer = Math.max(0, sim.flashTimer - dt);
        if (sim.waveBannerTimer > 0) {
          sim.waveBannerTimer = Math.max(0, sim.waveBannerTimer - dt);
          if (sim.waveBannerTimer === 0) sim.waveBanner = '';
        }
        (['cooldown', 'flashbang', 'shield'] as GadgetId[]).forEach((g) => {
          sim.gadgetCd[g] = Math.max(0, sim.gadgetCd[g] - dt);
        });

        // Entities update
        let activeEnemies = 0;
        for (const e of sim.entities) {
          if (e.respawnTimer > 0) {
            if (config.mode !== 'solo') {
              e.respawnTimer = Math.max(0, e.respawnTimer - dt);
              if (e.respawnTimer === 0) {
                e.x = 0.16 + Math.random() * 0.68;
                e.y = 0.28 + Math.random() * 0.28;
              }
            }
            continue;
          }

          if (e.team !== 'blue') activeEnemies += 1;
          e.hitFlash = Math.max(0, e.hitFlash - dt);
          e.bobPhase += dt * (e.kind === 'striker' ? 3.2 : 2.1);

          if (e.stunTimer > 0) {
            e.stunTimer = Math.max(0, e.stunTimer - dt);
            continue;
          }

          // Smooth strafing & bounds bounce
          e.x += e.vx * dt;
          e.y += e.vy * dt + Math.sin(e.bobPhase) * 0.018 * dt;
          if (e.x < 0.11) {
            e.x = 0.11;
            e.vx = Math.abs(e.vx);
          } else if (e.x > 0.89) {
            e.x = 0.89;
            e.vx = -Math.abs(e.vx);
          }
          if (e.y < 0.2) {
            e.y = 0.2;
            e.vy = Math.abs(e.vy);
          } else if (e.y > 0.62) {
            e.y = 0.62;
            e.vy = -Math.abs(e.vy);
          }

          // Enemy/Teammate AI shooting
          if (e.team === 'blue') {
            e.fireTimer -= dt;
            if (e.fireTimer <= 0) {
              e.fireTimer = 3.2 + Math.random() * 2.2;
              const target = sim.entities.find((o) => o.team === 'red' && o.respawnTimer <= 0);
              if (target) {
                sim.beams.push({
                  x1: e.x,
                  y1: e.y,
                  x2: target.x,
                  y2: target.y,
                  color: '#38bdf8',
                  life: 0.16,
                  maxLife: 0.16,
                  width: 2.2,
                });
                target.hp -= 24;
                target.hitFlash = 0.1;
                if (target.hp <= 0) {
                  e.kills += 1;
                  e.score += 110;
                  sim.blueScore += 1;
                  target.respawnTimer = 2.6;
                  target.hp = Math.round(108 * diff.enemyHpMul);
                  if (config.mode === 'team' && sim.blueScore >= TARGET_SCORE_TEAM) {
                    finishMatch(true);
                  }
                }
              }
            }
          } else {
            e.fireTimer -= dt * diff.fireRateMul;
            if (e.fireTimer <= 0.75 && e.fireTimer > 0) {
              e.chargeProgress = 1 - e.fireTimer / 0.75;
            } else if (e.fireTimer <= 0) {
              e.chargeProgress = 0;
              e.fireTimer = (e.kind === 'boss' ? 1.8 : 2.6) + Math.random() * 1.8;

              if (config.mode === 'team' && Math.random() < 0.28) {
                // Red bot occasionally scores against a teammate
                e.kills += 1;
                e.score += 110;
                sim.redScore += 1;
                if (sim.redScore >= TARGET_SCORE_TEAM) {
                  finishMatch(false);
                }
              } else if (config.mode === 'ffa' && Math.random() < 0.22) {
                e.kills += 1;
                e.score += 110;
                if (e.kills >= TARGET_SCORE_FFA) {
                  finishMatch(false);
                }
              } else {
                const dmg = Math.round((e.kind === 'boss' ? 18 : e.kind === 'striker' ? 13 : 9) * diff.enemyDmgMul);
                sim.bolts.push({
                  x: e.x,
                  y: e.y,
                  startX: e.x,
                  startY: e.y,
                  progress: 0,
                  speed: e.kind === 'boss' ? 1.05 : 1.35,
                  damage: dmg,
                  color: e.kind === 'boss' ? '#f59e0b' : '#fb7185',
                });
              }
            }
          }
        }

        // Solo wave cleared?
        if (config.mode === 'solo' && activeEnemies === 0) {
          sim.wave += 1;
          sim.hp = Math.min(sim.maxHp, sim.hp + 25);
          spawnSoloWave(sim.wave);
          soundEngine.playCooldown();
        }

        // Incoming bolts update
        for (let i = sim.bolts.length - 1; i >= 0; i--) {
          const b = sim.bolts[i];
          b.progress += b.speed * dt;
          b.x = b.startX + (0.5 - b.startX) * b.progress;
          b.y = b.startY + (0.94 - b.startY) * b.progress;
          if (b.progress >= 1) {
            sim.bolts.splice(i, 1);
            if (sim.shieldTimer > 0) {
              sim.texts.push({
                x: 0.5,
                y: 0.72,
                text: 'QAYTARILDI',
                color: '#10b981',
                life: 0.55,
                maxLife: 0.55,
                isCrit: false,
              });
            } else {
              sim.hp -= b.damage;
              sim.screenShake = Math.min(1, sim.screenShake + 0.45);
              setDamageOverlayKey((k) => k + 1);
              soundEngine.playPlayerHit();
              if (sim.hp <= 0) {
                sim.deaths += 1;
                sim.streak = 0;
                if (config.mode === 'solo') {
                  finishMatch(false);
                } else {
                  sim.hp = sim.maxHp;
                  sim.redScore += config.mode === 'team' ? 1 : 0;
                  sim.texts.push({
                    x: 0.5,
                    y: 0.55,
                    text: 'QAYTA TIRILDI',
                    color: '#fb7185',
                    life: 1.0,
                    maxLife: 1.0,
                    isCrit: false,
                  });
                  if (config.mode === 'team' && sim.redScore >= TARGET_SCORE_TEAM) {
                    finishMatch(false);
                  }
                }
              }
            }
          }
        }

        // Beams, particles, floating texts
        for (let i = sim.beams.length - 1; i >= 0; i--) {
          sim.beams[i].life -= dt;
          if (sim.beams[i].life <= 0) sim.beams.splice(i, 1);
        }
        for (let i = sim.particles.length - 1; i >= 0; i--) {
          const p = sim.particles[i];
          p.life -= dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 0.25 * dt;
          if (p.life <= 0) sim.particles.splice(i, 1);
        }
        for (let i = sim.texts.length - 1; i >= 0; i--) {
          const t = sim.texts[i];
          t.life -= dt;
          t.y -= 0.055 * dt;
          if (t.life <= 0) sim.texts.splice(i, 1);
        }
      }

      // ---- RENDER ----
      ctx.save();
      ctx.clearRect(0, 0, w, h);

      // Subtle screen shake
      if (sim.screenShake > 0.01) {
        const mag = sim.screenShake * 7 * dpr;
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }

      // Subtle tactical AR corner guide marks
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1.5 * dpr;
      const m = 24 * dpr;
      const cl = 26 * dpr;
      ctx.beginPath();
      // top-left
      ctx.moveTo(m, m + cl);
      ctx.lineTo(m, m);
      ctx.lineTo(m + cl, m);
      // top-right
      ctx.moveTo(w - m - cl, m);
      ctx.lineTo(w - m, m);
      ctx.lineTo(w - m, m + cl);
      // bottom-left
      ctx.moveTo(m, h - m - cl);
      ctx.lineTo(m, h - m);
      ctx.lineTo(m + cl, h - m);
      // bottom-right
      ctx.moveTo(w - m - cl, h - m);
      ctx.lineTo(w - m, h - m);
      ctx.lineTo(w - m, h - m - cl);
      ctx.stroke();

      // Entities
      for (const e of sim.entities) {
        if (e.respawnTimer > 0) continue;
        const cx = e.x * w;
        const cy = e.y * h;
        const r = e.radius * e.scale * Math.min(w, h) * 1.1;

        ctx.save();
        ctx.translate(cx, cy);

        // Telegraph glow ring when charging attack
        if (e.chargeProgress > 0 && e.stunTimer <= 0) {
          ctx.beginPath();
          ctx.arc(0, 0, r * (1.15 - e.chargeProgress * 0.25), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(244, 63, 94, ${0.4 + e.chargeProgress * 0.55})`;
          ctx.lineWidth = 3 * dpr;
          ctx.stroke();
        }

        // Ground/AR lock ring
        const ringColor =
          e.team === 'blue' ? '#38bdf8' : e.kind === 'boss' ? '#f59e0b' : '#fb7185';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
        ctx.strokeStyle = e.hitFlash > 0 ? '#ffffff' : ringColor;
        ctx.globalAlpha = e.hitFlash > 0 ? 0.95 : 0.45;
        ctx.lineWidth = (e.kind === 'boss' ? 3 : 2) * dpr;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Draw drone sprite for solo enemies or clean holographic armor silhouette for party rivals
        if (e.kind === 'scout' || e.kind === 'striker' || e.kind === 'boss') {
          const img = droneImgRef.current;
          if (img && img.complete && img.naturalWidth > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
            ctx.clip();
            ctx.globalCompositeOperation = 'screen';
            ctx.drawImage(img, -r, -r, r * 2, r * 2);
            ctx.restore();
          } else {
            ctx.beginPath();
            ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
            ctx.fillStyle = '#1e293b';
            ctx.fill();
            ctx.strokeStyle = ringColor;
            ctx.lineWidth = 2 * dpr;
            ctx.stroke();
          }

          // Boss outer armor notches
          if (e.kind === 'boss') {
            ctx.save();
            ctx.rotate(now * 0.0012);
            for (let n = 0; n < 4; n++) {
              ctx.rotate(Math.PI / 2);
              ctx.beginPath();
              ctx.arc(0, 0, r * 1.04, -0.35, 0.35);
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = 4 * dpr;
              ctx.stroke();
            }
            ctx.restore();
          }
        } else {
          // Tactical AR Laser Tag Vest silhouette for players/bots
          const fill = e.hitFlash > 0 ? '#ffffff' : e.team === 'blue' ? '#0ea5e9' : '#e11d48';
          ctx.fillStyle = e.hitFlash > 0 ? 'rgba(255,255,255,0.9)' : e.team === 'blue' ? 'rgba(14,165,233,0.22)' : 'rgba(244,63,94,0.22)';
          ctx.strokeStyle = fill;
          ctx.lineWidth = 2.2 * dpr;
          // Shoulders/vest hex
          ctx.beginPath();
          ctx.moveTo(0, -r * 0.72);
          ctx.lineTo(r * 0.52, -r * 0.34);
          ctx.lineTo(r * 0.42, r * 0.66);
          ctx.lineTo(-r * 0.42, r * 0.66);
          ctx.lineTo(-r * 0.52, -r * 0.34);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Chest sensor diamond
          ctx.beginPath();
          ctx.arc(0, -r * 0.08, r * 0.24, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.globalAlpha = 0.85;
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        // Critical optical weak spot dot
        if (e.team !== 'blue') {
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
          ctx.fillStyle = e.hitFlash > 0 ? '#fde047' : e.stunTimer > 0 ? '#e2e8f0' : '#f43f5e';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
          ctx.strokeStyle = e.stunTimer > 0 ? '#e2e8f0' : 'rgba(251, 191, 36, 0.8)';
          ctx.lineWidth = 1.4 * dpr;
          ctx.stroke();
        }

        // Stun indicator
        if (e.stunTimer > 0) {
          ctx.font = `700 ${Math.round(11 * dpr)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = '#fef08a';
          ctx.textAlign = 'center';
          ctx.fillText('KARAXT', 0, -r - 22 * dpr);
        }

        // Health bar + callsign
        if (e.team !== 'blue') {
          const bw = r * 1.45;
          const bh = 5 * dpr;
          const bx = -bw / 2;
          const by = -r - 12 * dpr;
          const pct = Math.max(0, Math.min(1, e.hp / e.maxHp));
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fillRect(bx, by, bw, bh);
          ctx.fillStyle = e.kind === 'boss' ? '#f59e0b' : pct > 0.4 ? '#fb7185' : '#ef4444';
          ctx.fillRect(bx, by, bw * pct, bh);
        }

        ctx.font = `600 ${Math.round(11 * dpr)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = e.team === 'blue' ? '#bae6fd' : '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.fillText(e.name, 0, r + 16 * dpr);

        ctx.restore();
      }

      // Incoming bolts
      for (const b of sim.bolts) {
        const bx = b.x * w;
        const by = b.y * h;
        const sz = (5 + b.progress * 15) * dpr;
        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, sz, 0, Math.PI * 2);
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bx, by, sz * 0.48, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();
      }

      // Laser beam tracers
      for (const tr of sim.beams) {
        const alpha = Math.max(0, tr.life / tr.maxLife);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = tr.color;
        ctx.globalAlpha = alpha * 0.65;
        ctx.lineWidth = tr.width * 2.5 * dpr;
        ctx.beginPath();
        ctx.moveTo(tr.x1 * w, tr.y1 * h);
        ctx.lineTo(tr.x2 * w, tr.y2 * h);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = alpha;
        ctx.lineWidth = tr.width * 0.8 * dpr;
        ctx.beginPath();
        ctx.moveTo(tr.x1 * w, tr.y1 * h);
        ctx.lineTo(tr.x2 * w, tr.y2 * h);
        ctx.stroke();
        ctx.restore();
      }

      // Particles
      for (const p of sim.particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.size * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating damage/score texts
      for (const t of sim.texts) {
        const alpha = Math.max(0, t.life / t.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `${t.isCrit ? '800' : '700'} ${Math.round((t.isCrit ? 19 : 14) * dpr)}px "Barlow Condensed", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#020617';
        ctx.fillText(t.text, t.x * w + dpr, t.y * h + dpr);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x * w, t.y * h);
        ctx.restore();
      }

      // Tactical AR aiming reticle with integrated heat arc
      const rx = sim.aimX * w;
      const ry = sim.aimY * h;
      const rr = (22 + sim.recoil * 12) * dpr;
      ctx.save();
      ctx.translate(rx, ry);

      // Heat background ring
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = 2.5 * dpr;
      ctx.stroke();

      // Heat fill arc
      const heatFrac = Math.min(1, sim.heat / 100);
      if (heatFrac > 0.01) {
        ctx.beginPath();
        ctx.arc(0, 0, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * heatFrac);
        ctx.strokeStyle = sim.overheated ? '#ef4444' : heatFrac > 0.7 ? '#f59e0b' : visorHex;
        ctx.lineWidth = 3.2 * dpr;
        ctx.stroke();
      }

      // Cross ticks
      ctx.strokeStyle = sim.overheated ? '#f87171' : '#f8fafc';
      ctx.lineWidth = 1.6 * dpr;
      const gap = 8 * dpr;
      const len = 7 * dpr;
      ctx.beginPath();
      ctx.moveTo(0, -gap);
      ctx.lineTo(0, -gap - len);
      ctx.moveTo(0, gap);
      ctx.lineTo(0, gap + len);
      ctx.moveTo(-gap, 0);
      ctx.lineTo(-gap - len, 0);
      ctx.moveTo(gap, 0);
      ctx.lineTo(gap + len, 0);
      ctx.stroke();

      // Center dot
      ctx.beginPath();
      ctx.arc(0, 0, 2.2 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = visorHex;
      ctx.fill();

      // Hitmarker X flash
      if (sim.hitMarkerTimer > 0) {
        ctx.strokeStyle = sim.hitMarkerCrit ? '#fbbf24' : '#ffffff';
        ctx.lineWidth = (sim.hitMarkerCrit ? 3 : 2.2) * dpr;
        const h1 = 6 * dpr;
        const h2 = (sim.hitMarkerCrit ? 18 : 14) * dpr;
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

      // Energy shield perimeter tint when active
      if (sim.shieldTimer > 0) {
        ctx.strokeStyle = `rgba(16, 185, 129, ${0.4 + Math.sin(now * 0.01) * 0.15})`;
        ctx.lineWidth = 10 * dpr;
        ctx.strokeRect(5 * dpr, 5 * dpr, w - 10 * dpr, h - 10 * dpr);
      }

      ctx.restore();

      // Subtle parallax background update at 60fps
      if (backdropDivRef.current) {
        backdropDivRef.current.style.transform = `translate3d(${(-sim.parallaxX * 14).toFixed(
          1
        )}px, ${(-sim.parallaxY * 10).toFixed(1)}px, 0) scale(1.06)`;
      }

      // Throttled HUD state sync (~16 Hz)
      if (now - sim.lastHudSync > 60) {
        sim.lastHudSync = now;
        setHud((prev) => ({
          ...prev,
          hp: Math.max(0, Math.round(sim.hp)),
          maxHp: sim.maxHp,
          heat: Math.round(sim.heat),
          overheated: sim.overheated,
          timeLeft: Math.ceil(sim.timeLeft),
          score: sim.score,
          blueScore: sim.blueScore,
          redScore: sim.redScore,
          kills: sim.kills,
          deaths: sim.deaths,
          streak: sim.streak,
          wave: sim.wave,
          shieldActive: sim.shieldTimer,
          rapidCoolActive: sim.rapidCoolTimer,
          flashActive: sim.flashTimer,
          gadgetCooldowns: { ...sim.gadgetCd },
          waveBanner: sim.waveBanner || null,
        }));
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [config.difficulty, config.mode, finishMatch, fireWeapon, spawnSoloWave]);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    simRef.current.aimX = Math.max(0.02, Math.min(0.98, x));
    simRef.current.aimY = Math.max(0.02, Math.min(0.98, y));
    simRef.current.parallaxX = (x - 0.5) * 1.4;
    simRef.current.parallaxY = (y - 0.5) * 1.4;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    handlePointerMove(e);
    simRef.current.isFiring = true;
    fireWeapon();
  };

  const handlePointerUp = () => {
    simRef.current.isFiring = false;
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const activeWeapon = getEffectiveWeaponStats(
    profile.selectedWeapon,
    profile.weaponLevels[profile.selectedWeapon]
  );

  const bgImage =
    hud.activeBackdrop === 'courtyard' ? GAME_ASSETS.arenaCourtyard : GAME_ASSETS.arenaIndoor;

  return (
    <div
      ref={containerRef}
      className="relative h-[100dvh] w-full overflow-hidden bg-[#060B11] select-none touch-none"
    >
      {/* AR Backdrop Layer: Live camera OR parallax photographic arena */}
      {hud.activeBackdrop === 'camera' && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {hud.activeBackdrop !== 'camera' && (
        <div
          ref={backdropDivRef}
          aria-hidden="true"
          className="absolute -inset-6 bg-cover bg-center will-change-transform"
          style={{
            backgroundImage: `url(${bgImage})`,
            transform: 'translate3d(0px, 0px, 0) scale(1.06)',
          }}
        />
      )}

      {/* Optical contrast scrim for clear AR target legibility */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-950/25 to-slate-950/75"
      />

      {/* Interactive Laser Tag Canvas */}
      <canvas
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute inset-0 h-full w-full cursor-crosshair"
      />

      {/* Flashbang / Damage overlays */}
      {flashOverlayKey > 0 && (
        <div
          key={`flash-${flashOverlayKey}`}
          className="pointer-events-none absolute inset-0 bg-white animate-flash-fade"
        />
      )}
      {damageOverlayKey > 0 && (
        <div
          key={`dmg-${damageOverlayKey}`}
          className="pointer-events-none absolute inset-0 bg-rose-600/35 animate-damage-pulse"
        />
      )}

      {/* Top HUD Bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 p-3 sm:p-5">
        {/* Left: HP & Mode */}
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-white/15 bg-slate-950/80 px-3.5 py-2 backdrop-blur-md">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span>HP</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {hud.hp}/{hud.maxHp}
              </span>
              {hud.shieldActive > 0 && (
                <span className="text-emerald-400 font-medium">· Qalqon</span>
              )}
            </div>
            <div className="mt-1 h-1.5 w-24 sm:w-32 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-150 ${
                  hud.hp > 50 ? 'bg-emerald-400' : hud.hp > 25 ? 'bg-amber-400' : 'bg-rose-500'
                }`}
                style={{ width: `${Math.max(0, (hud.hp / hud.maxHp) * 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Center: Score & Timer */}
        <div className="flex items-center gap-4 rounded-lg border border-white/15 bg-slate-950/82 px-4 py-2 backdrop-blur-md">
          {config.mode === 'team' ? (
            <div className="flex items-center gap-2 font-display text-2xl font-extrabold tabular-nums">
              <span className="text-sky-400">{hud.blueScore}</span>
              <span className="text-slate-500 text-base">-</span>
              <span className="text-rose-400">{hud.redScore}</span>
            </div>
          ) : (
            <div className="font-display text-2xl font-extrabold text-white tabular-nums">
              {config.mode === 'solo' ? `${hud.wave}-to'lqin` : `${hud.kills} zarba`}
            </div>
          )}
          <span className="h-5 w-px bg-white/15" aria-hidden="true" />
          <span className="font-mono text-base font-bold text-amber-300 tabular-nums">
            {formatTime(hud.timeLeft)}
          </span>
          <span className="hidden sm:inline h-5 w-px bg-white/15" aria-hidden="true" />
          <span className="hidden sm:inline font-mono text-sm text-slate-300 tabular-nums">
            {hud.score} ball
          </span>
        </div>

        {/* Right: Camera toggle, Sound, Pause */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => switchBackdrop(hud.activeBackdrop === 'camera' ? 'indoor' : 'camera')}
            title={hud.activeBackdrop === 'camera' ? 'Arenaga qaytish' : 'AR kamerani yoqish'}
            className={`flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              hud.activeBackdrop === 'camera'
                ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                : 'border-white/15 bg-slate-950/80 text-slate-200 hover:bg-slate-800/90'
            }`}
          >
            {hud.activeBackdrop === 'camera' ? (
              <>
                <CameraOff className="h-4 w-4" />
                <span className="hidden sm:inline">Arena</span>
              </>
            ) : (
              <>
                <Camera className="h-4 w-4" />
                <span className="hidden sm:inline">AR Kamera</span>
              </>
            )}
          </button>

          {fsSupported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
              className={`flex h-10 w-10 items-center justify-center rounded-lg border backdrop-blur-md cursor-pointer ${
                isFullscreen
                  ? 'border-sky-400/70 bg-sky-400/20 text-sky-300'
                  : 'border-white/15 bg-slate-950/80 text-slate-200 hover:bg-slate-800/90'
              }`}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleSound}
            aria-label={profile.soundEnabled ? "Ovozni o'chirish" : 'Ovozni yoqish'}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-slate-950/80 text-slate-200 hover:bg-slate-800/90 backdrop-blur-md cursor-pointer"
          >
            {profile.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            aria-label="Pauza"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-slate-950/80 text-slate-200 hover:bg-slate-800/90 backdrop-blur-md cursor-pointer"
          >
            {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Camera error hint */}
      {cameraErrorMsg && (
        <div className="pointer-events-none absolute inset-x-0 top-20 flex justify-center px-4">
          <div className="rounded-md border border-amber-400/40 bg-slate-950/90 px-3 py-1.5 text-xs text-amber-200 backdrop-blur-md">
            {cameraErrorMsg}
          </div>
        </div>
      )}

      {/* Wave / Mode transition banner */}
      {hud.waveBanner && !isPaused && (
        <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center">
          <div className="font-display text-3xl sm:text-4xl font-extrabold tracking-wide text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] animate-fade-in-up">
            {hud.waveBanner}
          </div>
        </div>
      )}

      {/* First-person optical AR blaster barrel */}
      <BlasterOverlay
        weaponId={profile.selectedWeapon}
        accentHex={VISOR_THEMES[profile.visorColor].hex}
        heat={hud.heat}
        overheated={hud.overheated}
        recoil={simRef.current.recoil}
      />

      {/* Bottom Tactical HUD */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
        {/* Left: Weapon switcher + heat readout */}
        <div className="pointer-events-auto flex flex-col gap-2 rounded-lg border border-white/15 bg-slate-950/82 p-2.5 backdrop-blur-md">
          <div className="flex items-center gap-1.5">
            {WEAPON_LIST.map((w) => {
              const active = profile.selectedWeapon === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onSwitchWeapon(w.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {w.name.split(' ')[0]}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3 px-0.5 text-[11px] text-slate-300">
            <span>{hud.overheated ? 'Qizib ketdi!' : activeWeapon.name}</span>
            <span
              className={`font-mono font-bold tabular-nums ${
                hud.overheated ? 'text-rose-400' : hud.heat > 70 ? 'text-amber-300' : 'text-sky-300'
              }`}
            >
              {hud.heat}%
            </span>
          </div>
        </div>

        {/* Center/Right: Tactical Gadgets */}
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
            const cd = hud.gadgetCooldowns[id];
            const disabled = charges <= 0 || cd > 0;
            return (
              <button
                key={id}
                type="button"
                disabled={disabled}
                onClick={() => activateGadget(id)}
                className={`relative flex h-14 min-w-[78px] flex-col items-center justify-center rounded-lg border px-2.5 backdrop-blur-md transition-all cursor-pointer ${
                  disabled
                    ? 'border-white/10 bg-slate-950/60 text-slate-500 cursor-not-allowed'
                    : 'border-white/20 bg-slate-950/85 text-white hover:border-sky-400/60 hover:bg-slate-900/90 active:scale-95'
                }`}
              >
                <div className="flex items-center gap-1">
                  <Icon className={`h-4 w-4 ${disabled ? 'text-slate-600' : accent}`} />
                  <span className="font-mono text-xs font-bold tabular-nums">
                    {cd > 0 ? `${Math.ceil(cd)}s` : `×${charges}`}
                  </span>
                </div>
                <span className="mt-0.5 text-[11px] font-medium whitespace-nowrap">
                  {spec.shortLabel}
                </span>
              </button>
            );
          })}

          {/* Ergonomic circular thumb Fire button for mobile AR blaster feel */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              simRef.current.isFiring = true;
              fireWeapon();
            }}
            onPointerUp={() => {
              simRef.current.isFiring = false;
            }}
            onPointerLeave={() => {
              simRef.current.isFiring = false;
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

      {/* Desktop quick hint */}
      <div className="pointer-events-none hidden sm:flex absolute bottom-20 right-5 items-center gap-2 text-[11px] text-slate-300/75">
        <Crosshair className="h-3.5 w-3.5" />
        <span>Sichqoncha / Bosib otish · 1-2-3 Qurilmalar · Esc Pauza</span>
      </div>

      {/* Pause Overlay */}
      {isPaused && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-xl border border-white/15 bg-[#101923] p-6 text-center shadow-2xl">
            <h2 className="font-display text-3xl font-extrabold text-white">Pauza</h2>
            <p className="mt-1 text-sm text-slate-400">
              {MODE_META[config.mode].name} · {formatTime(hud.timeLeft)} qoldi
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onTogglePause}
                className="w-full rounded-md bg-sky-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-300 transition-colors cursor-pointer"
              >
                Davom etish
              </button>
              <button
                type="button"
                onClick={() => switchBackdrop(hud.activeBackdrop === 'courtyard' ? 'indoor' : 'courtyard')}
                className="w-full rounded-md border border-white/15 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Arenani almashtirish ({hud.activeBackdrop === 'courtyard' ? 'Ichki arena' : 'Hovli'})
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onExit();
                }}
                className="w-full rounded-md border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                Bosh menyuga chiqish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

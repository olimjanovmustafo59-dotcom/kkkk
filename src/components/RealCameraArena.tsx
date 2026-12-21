import {
  Camera,
  Check,
  Crosshair,
  EyeOff,
  Flashlight,
  Lock,
  LogOut,
  Maximize2,
  Minimize2,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  Snowflake,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../game/audio';
import {
  detectConnectedTargetInFrame,
  hexToRgb,
  rgbToHsv,
  type CalibratedTarget,
  type VisionLockResult,
} from '../game/cameraVision';
import { GADGETS, VISOR_THEMES, WEAPON_LIST, getEffectiveWeaponStats } from '../game/config';
import { useFullscreen } from '../game/fullscreen';
import { onlineClient, type CameraHitEvent, type OnlineRoomState } from '../game/onlineClient';
import type { GadgetId, PlayerProfile, WeaponId } from '../game/types';
import { BlasterOverlay } from './BlasterOverlay';

interface RealCameraArenaProps {
  profile: PlayerProfile;
  room: OnlineRoomState;
  clientId: string;
  onConsumeGadget: (gadgetId: GadgetId) => boolean;
  onSwitchWeapon: (weaponId: WeaponId) => void;
  onToggleSound: () => void;
  onLeave: () => void;
}

interface KillFeedItem {
  id: string;
  text: string;
  tone: 'hit' | 'kill' | 'block' | 'miss';
  expiresAt: number;
}

function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Device does not support vibration
  }
}

export function RealCameraArena({
  profile,
  room,
  clientId,
  onConsumeGadget,
  onSwitchWeapon,
  onToggleSound,
  onLeave,
}: RealCameraArenaProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraStatus, setCameraStatus] = useState<'prompt' | 'loading' | 'live' | 'error'>('prompt');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);

  // Per-room multi-sample calibrated colors (up to 3 samples per player: front, back, shadow)
  const [customColorMap, setCustomColorMap] = useState<Record<string, string[]>>({});
  const [tolerance, setTolerance] = useState<number>(0.72); // 0.35 strict .. 1.0 wide
  const [showCalibrator, setShowCalibrator] = useState(false);
  const [showMyMarker, setShowMyMarker] = useState(false);
  const [selectedCalibPlayer, setSelectedCalibPlayer] = useState<string>('');
  const [calibSavedFlash, setCalibSavedFlash] = useState<string | null>(null);

  const [stealthMode, setStealthMode] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const { isFullscreen, supported: fsSupported, toggle: toggleFullscreen } = useFullscreen();
  const [zoom, setZoom] = useState<1 | 1.5 | 2>(1);
  // Enabled by default so budget, noisy, or slightly blurry phone cameras lock accurately right away
  const [blurryMode, setBlurryMode] = useState(true);

  const [vision, setVision] = useState<VisionLockResult>({
    target: null,
    confidence: 0,
    isCrit: false,
    spotted: null,
    sampledHex: '#1e293b',
    sampledRgb: { r: 30, g: 41, b: 59 },
    sampledHsv: { h: 217, s: 0.49, v: 0.23 },
    matchX: 0.5,
    matchY: 0.5,
  });

  const [heat, setHeat] = useState(0);
  const [overheated, setOverheated] = useState(false);
  const [recoil, setRecoil] = useState(0);
  const [muzzleFlashKey, setMuzzleFlashKey] = useState(0);
  const [hitMarkerState, setHitMarkerState] = useState<{ key: number; crit: boolean } | null>(null);
  const [flashOverlayKey, setFlashOverlayKey] = useState(0);
  const [damageOverlayKey, setDamageOverlayKey] = useState(0);
  const [killFeed, setKillFeed] = useState<KillFeedItem[]>([]);
  const [gadgetCd, setGadgetCd] = useState<Record<GadgetId, number>>({
    cooldown: 0,
    flashbang: 0,
    shield: 0,
  });

  const lastFireMsRef = useRef(0);
  const rapidCoolUntilRef = useRef(0);
  const prevLockIdRef = useRef<string | null>(null);
  const prevSpotIdRef = useRef<string | null>(null);
  const lastValidLockRef = useRef<{ result: VisionLockResult; atMs: number } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const blurryModeRef = useRef(blurryMode);
  blurryModeRef.current = blurryMode;
  const cameraStatusRef = useRef(cameraStatus);
  cameraStatusRef.current = cameraStatus;
  const stealthModeRef = useRef(stealthMode);
  stealthModeRef.current = stealthMode;
  const visionRef = useRef(vision);
  visionRef.current = vision;
  const heatRef = useRef(heat);
  heatRef.current = heat;
  const overheatedRef = useRef(overheated);
  overheatedRef.current = overheated;
  const roomRef = useRef(room);
  roomRef.current = room;
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const me = room.participants.find((p) => p.id === clientId);
  const connectedEnemies = useMemo(
    () => room.participants.filter((p) => p.id !== clientId && !p.isBot),
    [room.participants, clientId]
  );

  // Build live calibrated targets list ONLY from alive connected phones in this room
  // Supports up to 3 samples per player (front / back / shadow) for accurate 360-degree shots!
  const calibratedTargets: CalibratedTarget[] = useMemo(() => {
    return connectedEnemies
      .filter((p) => p.alive)
      .map((p) => {
        const saved = customColorMap[p.id];
        const hexList = saved && saved.length > 0 ? saved : [p.vestColorHex ?? '#F43F5E'];
        const primaryHex = hexList[0];
        const primaryRgb = hexToRgb(primaryHex);
        return {
          playerId: p.id,
          name: p.name,
          team: p.team,
          colorHex: primaryHex,
          rgb: primaryRgb,
          hsv: rgbToHsv(primaryRgb),
          samples: hexList.map((h) => hexToRgb(h)),
          isFriendly: room.mode === 'team' && me?.team === p.team,
        };
      });
  }, [connectedEnemies, customColorMap, room.mode, me?.team]);

  const targetsRef = useRef(calibratedTargets);
  targetsRef.current = calibratedTargets;

  useEffect(() => {
    if (!selectedCalibPlayer && connectedEnemies.length > 0) {
      setSelectedCalibPlayer(connectedEnemies[0].id);
    }
  }, [connectedEnemies, selectedCalibPlayer]);

  const pushFeed = useCallback((text: string, tone: KillFeedItem['tone']) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setKillFeed((prev) => [{ id, text, tone, expiresAt: Date.now() + 3400 }, ...prev].slice(0, 4));
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }, [torchOn]);

  const startCamera = useCallback(async () => {
    setCameraStatus('loading');
    setCameraError(null);
    setPermissionDenied(false);

    if (!window.isSecureContext) {
      setCameraStatus('error');
      setCameraError(
        "Kamera faqat HTTPS (xavfsiz ulanish) orqali ishlaydi. Saytni HTTPS manzilda oching."
      );
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('error');
      setCameraError(
        "Bu brauzer kamerani qo'llab-quvvatlamaydi. Chrome yoki Safari orqali oching."
      );
      return;
    }

    stopCamera();

    const constraintAttempts: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 960, max: 1280 },
          height: { ideal: 540, max: 720 },
        },
        audio: false,
      },
      {
        video: { facingMode: 'environment' },
        audio: false,
      },
      {
        video: true,
        audio: false,
      },
    ];

    let stream: MediaStream | null = null;
    let lastErrorName = '';

    for (const constraints of constraintAttempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        lastErrorName = name;
        // Stop immediately on permission denial or hardware busy — do NOT re-prompt 3 times
        if (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'SecurityError' ||
          name === 'NotReadableError' ||
          name === 'TrackStartError'
        ) {
          break;
        }
      }
    }

    if (!stream) {
      setCameraStatus('error');
      if (
        lastErrorName === 'NotAllowedError' ||
        lastErrorName === 'PermissionDeniedError' ||
        lastErrorName === 'SecurityError'
      ) {
        setPermissionDenied(true);
        setCameraError(
          "Kameraga ruxsat bloklangan. Manzil satridagi qulf/sozlamalar belgisini bosing, «Kamera» uchun «Ruxsat berish» ni tanlang va sahifani yangilang."
        );
      } else if (lastErrorName === 'NotFoundError' || lastErrorName === 'DevicesNotFoundError') {
        setCameraError("Telefoningizda kamera topilmadi.");
      } else if (lastErrorName === 'NotReadableError' || lastErrorName === 'TrackStartError') {
        setCameraError("Kamera boshqa ilovada band. Uni yopib qayta urinib ko'ring.");
      } else {
        setCameraError(
          "Kamerani ochib bo'lmadi. Ruxsatni tekshirib qayta urinib ko'ring."
        );
      }
      return;
    }

    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function') {
      const caps = track.getCapabilities() as { torch?: boolean };
      setTorchSupported(Boolean(caps.torch));
    }
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => {});
    }
    setCameraStatus('live');
  }, [stopCamera]);

  useEffect(() => {
    let cancelled = false;

    // Auto-start ONLY if camera permission was already granted; otherwise wait for user tap so browser shows permission dialog reliably
    const checkPermission = async () => {
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (cancelled) return;
          if (status.state === 'granted') {
            void startCamera();
            return;
          }
          if (status.state === 'denied') {
            setPermissionDenied(true);
            setCameraStatus('error');
            setCameraError(
              "Kameraga ruxsat bloklangan. Manzil satridagi qulf/sozlamalar belgisini bosing, «Kamera» uchun «Ruxsat berish» ni tanlang va qayta urining."
            );
            return;
          }
        }
      } catch {
        // Safari/older browsers do not support permissions.query('camera') — show tap button
      }
      if (!cancelled) {
        setCameraStatus('prompt');
      }
    };

    void checkPermission();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  // Keep phone screen awake while hiding/ambushing in another room
  useEffect(() => {
    let wakeSentinel: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    const requestWake = async () => {
      try {
        if (nav.wakeLock) {
          wakeSentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake lock not granted or unsupported
      }
    };
    requestWake();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestWake();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      wakeSentinel?.release().catch(() => {});
    };
  }, []);

  // Fullscreen handled by shared useFullscreen() hook

  // Real-time computer vision loop sampling live camera crosshair & doorway spotter
  useEffect(() => {
    const intervalMs = blurryMode ? 80 : 68;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = samplerCanvasRef.current;
      if (!video || !canvas) return;
      const minConf = blurryMode ? 42 : 52;
      const result = detectConnectedTargetInFrame(
        video,
        canvas,
        targetsRef.current,
        tolerance,
        minConf,
        zoomRef.current,
        blurryMode
      );
      setVision(result);

      if (result.target && !result.target.isFriendly) {
        lastValidLockRef.current = { result, atMs: Date.now() };
      }

      const newId = result.target?.playerId ?? null;
      if (newId && newId !== prevLockIdRef.current) {
        if (!stealthModeRef.current) {
          soundEngine.playHit(false);
        }
        vibrate(22);
      }
      prevLockIdRef.current = newId;

      const spotId = result.spotted?.target.playerId ?? null;
      if (!newId && spotId && spotId !== prevSpotIdRef.current) {
        vibrate(12);
      }
      prevSpotIdRef.current = spotId;
    }, intervalMs);
    return () => clearInterval(timer);
  }, [tolerance, blurryMode]);

  // Heat cooldown & kill feed pruning loop
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      const p = profileRef.current;
      const w = getEffectiveWeaponStats(p.selectedWeapon, p.weaponLevels[p.selectedWeapon]);
      const coolMul = now < rapidCoolUntilRef.current ? 2.4 : overheatedRef.current ? 1.25 : 1;
      setHeat((h) => {
        const next = Math.max(0, h - w.cooldownRate * coolMul * 0.1);
        if (overheatedRef.current && next <= 18) setOverheated(false);
        return next;
      });
      setRecoil((r) => Math.max(0, r - 0.35));
      setGadgetCd((prev) => ({
        cooldown: Math.max(0, +(prev.cooldown - 0.1).toFixed(1)),
        flashbang: Math.max(0, +(prev.flashbang - 0.1).toFixed(1)),
        shield: Math.max(0, +(prev.shield - 0.1).toFixed(1)),
      }));
      setKillFeed((prev) => prev.filter((item) => item.expiresAt > now));
    }, 100);
    return () => clearInterval(timer);
  }, []);

  // Listen for real-time hit/kill/flashbang events from other connected phones
  useEffect(() => {
    const unsub = onlineClient.subscribe({
      onCameraEvent: (ev: CameraHitEvent) => {
        const isMeVictim = ev.targetId === clientId;
        const isMeShooter = ev.shooterId === clientId;

        if (isMeVictim) {
          if (ev.blocked) {
            soundEngine.playShield();
            pushFeed(`${ev.shooterName} zarbasi qalqon bilan qaytarildi`, 'block');
          } else {
            setDamageOverlayKey((k) => k + 1);
            soundEngine.playPlayerHit();
            vibrate(ev.killed ? [220, 60, 220, 60, 260] : [120, 40, 120]);
            pushFeed(
              ev.killed
                ? `${ev.shooterName} sizni chiqardi!`
                : `${ev.shooterName} tegdi (-${ev.dmg} HP)`,
              ev.killed ? 'kill' : 'hit'
            );
          }
        } else if (isMeShooter) {
          if (ev.blocked) {
            pushFeed(`${ev.targetName} qalqon yoqgan!`, 'block');
          } else {
            setHitMarkerState({ key: Date.now(), crit: ev.isCrit });
            if (ev.killed) {
              soundEngine.playElimination();
              vibrate([80, 30, 120]);
              pushFeed(`Siz ${ev.targetName} ni chiqardingiz!`, 'kill');
            } else {
              soundEngine.playHit(ev.isCrit);
              pushFeed(
                `${ev.targetName}: -${ev.dmg} HP${ev.isCrit ? ' (Kritik)' : ''}`,
                'hit'
              );
            }
          }
        } else if (ev.killed) {
          pushFeed(`${ev.shooterName} → ${ev.targetName}`, 'kill');
        }
      },
      onCombatGadget: (playerId, gadget) => {
        if (gadget === 'flashbang' && playerId !== clientId) {
          setFlashOverlayKey((k) => k + 1);
          soundEngine.playFlashbang();
          vibrate([250, 80, 180]);
          pushFeed("Yorug'lik granatasi tashlandi!", 'hit');
        }
      },
    });
    return unsub;
  }, [clientId, pushFeed]);

  // STRICT Sight-Lock Fire Safety — weapon ONLY fires when camera is live AND a connected alive opponent is locked in the reticle!
  const handleFire = useCallback(() => {
    const meNow = roomRef.current.participants.find((p) => p.id === clientId);
    if (!meNow || !meNow.alive || meNow.stunned) return;
    if (overheatedRef.current) return;

    if (cameraStatusRef.current !== 'live') {
      vibrate(10);
      pushFeed("Avval kamerani yoqing", 'miss');
      return;
    }

    // Use live lock OR sticky lock buffer (420ms for blurry/hunting lenses, 280ms crisp)
    const nowMs = Date.now();
    const holdMs = blurryModeRef.current ? 420 : 280;
    const recentLock =
      lastValidLockRef.current && nowMs - lastValidLockRef.current.atMs <= holdMs
        ? lastValidLockRef.current.result
        : null;
    const locked =
      visionRef.current.target && !visionRef.current.target.isFriendly
        ? visionRef.current
        : recentLock;

    if (!locked || !locked.target || locked.target.isFriendly) {
      vibrate(10);
      if (visionRef.current.spotted) {
        pushFeed(`${visionRef.current.spotted.target.name} chetda — nishon markaziga oling`, 'miss');
      } else {
        pushFeed("Raqib ko'rinmayapti — otish qulflangan", 'miss');
      }
      return;
    }

    const p = profileRef.current;
    const weapon = getEffectiveWeaponStats(p.selectedWeapon, p.weaponLevels[p.selectedWeapon]);
    const now = performance.now();
    if (now - lastFireMsRef.current < weapon.fireIntervalMs) return;
    lastFireMsRef.current = now;

    setRecoil(weapon.id === 'rail' ? 1 : weapon.id === 'scatter' ? 0.8 : 0.45);
    setMuzzleFlashKey((k) => k + 1);

    const rapid = Date.now() < rapidCoolUntilRef.current;
    const nextHeat = Math.min(100, heatRef.current + weapon.heatPerShot * (rapid ? 0.45 : 1));
    setHeat(nextHeat);
    if (nextHeat >= 100) {
      setOverheated(true);
      soundEngine.playOverheat();
    } else {
      soundEngine.playShoot(weapon.id);
    }

    vibrate(38);
    onlineClient.sendCameraHit(locked.target.playerId, locked.confidence, locked.isCrit);
  }, [clientId, pushFeed]);

  const handleGadget = useCallback(
    (gadgetId: GadgetId) => {
      if (gadgetCd[gadgetId] > 0) return;
      if (!onConsumeGadget(gadgetId)) return;

      setGadgetCd((prev) => ({
        ...prev,
        [gadgetId]: Math.ceil(GADGETS[gadgetId].cooldownMs / 1000),
      }));

      if (gadgetId === 'cooldown') {
        setHeat(0);
        setOverheated(false);
        rapidCoolUntilRef.current = Date.now() + 3200;
        soundEngine.playCooldown();
        pushFeed('Qurol sovutildi!', 'block');
      } else if (gadgetId === 'flashbang') {
        setFlashOverlayKey((k) => k + 1);
        soundEngine.playFlashbang();
        onlineClient.sendGadget('flashbang');
        pushFeed("Chaqnash granatasi yuborildi", 'hit');
      } else if (gadgetId === 'shield') {
        soundEngine.playShield();
        onlineClient.sendGadget('shield');
        pushFeed('Energiya qalqoni faol (4s)', 'block');
      }
    },
    [gadgetCd, onConsumeGadget, pushFeed]
  );

  const handleSaveCalibratedColor = () => {
    if (!selectedCalibPlayer) return;
    const hex = vision.sampledHex.toUpperCase();
    setCustomColorMap((prev) => {
      const existing = prev[selectedCalibPlayer] ?? [];
      if (existing.includes(hex)) return prev;
      const next = [...existing, hex].slice(-3); // Keep up to 3 samples (front / back / shadow)
      return { ...prev, [selectedCalibPlayer]: next };
    });
    const targetName = connectedEnemies.find((p) => p.id === selectedCalibPlayer)?.name ?? "Do'st";
    setCalibSavedFlash(`${targetName} uchun rang qo'shildi (${hex})`);
    soundEngine.playCooldown();
    window.setTimeout(() => setCalibSavedFlash(null), 2200);
  };

  const handleRemoveCalibratedColor = (playerId: string, hex: string) => {
    setCustomColorMap((prev) => {
      const list = (prev[playerId] ?? []).filter((c) => c !== hex);
      if (list.length === 0) {
        const copy = { ...prev };
        delete copy[playerId];
        return copy;
      }
      return { ...prev, [playerId]: list };
    });
  };

  const cycleZoom = () => {
    setZoom((z) => (z === 1 ? 1.5 : z === 1.5 ? 2 : 1));
  };

  const myHp = me?.hp ?? 100;
  const myMaxHp = me?.maxHp ?? 100;
  const isLocked = Boolean(vision.target && !vision.target.isFriendly);
  const lockColor = isLocked ? vision.target!.colorHex : '#f8fafc';
  const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const visorHex = VISOR_THEMES[profile.visorColor].hex;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#060B11] select-none touch-none">
      {/* Offscreen canvas for real-time HSV pixel sampling */}
      <canvas ref={samplerCanvasRef} className="hidden" aria-hidden="true" />

      {/* Live Rear Camera Feed (with synchronized digital precision zoom) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        onClick={handleFire}
        className="absolute inset-0 h-full w-full object-cover transition-transform duration-150 origin-center"
        style={{ transform: zoom > 1 ? `scale(${zoom})` : 'scale(1)' }}
      />

      {/* Camera permission prompt / loading / error state */}
      {cameraStatus !== 'live' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#081018] p-6 text-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-sky-400/15 text-sky-400">
            <Camera className="h-10 w-10" />
          </div>
          <h2 className="mt-5 font-display text-3xl font-extrabold text-white">
            {cameraStatus === 'prompt'
              ? 'Kameraga ruxsat bering'
              : cameraStatus === 'loading'
              ? 'Kamera ochilmoqda...'
              : permissionDenied
              ? 'Kamera ruxsati yopiq'
              : 'Kamera ochilmadi'}
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-400">
            {cameraStatus === 'prompt'
              ? "Tugmani bosing — brauzer sizdan kamera ruxsatini so'raydi. Raqibni ko'rish va otish uchun ruxsat bering."
              : cameraStatus === 'loading'
              ? "Brauzer oynasida «Ruxsat berish» tugmasini bosing."
              : cameraError ??
                "Haqiqiy uyda/ofisda ulangan do'stlaringizni ko'rish va otish uchun kamera ruxsatini tasdiqlang."}
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-center gap-3 w-full max-w-xs">
            <button
              type="button"
              disabled={cameraStatus === 'loading'}
              onClick={() => void startCamera()}
              className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-sky-400 px-6 text-sm font-bold text-slate-950 hover:bg-sky-300 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              {cameraStatus === 'loading' ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Kutilmoqda...</span>
                </>
              ) : cameraStatus === 'prompt' ? (
                <>
                  <Camera className="h-4 w-4" />
                  <span>Ruxsat so'rash va yoqish</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4" />
                  <span>Qayta so'rash</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onLeave();
              }}
              className="h-12 w-full sm:w-auto rounded-2xl border border-white/15 px-5 text-sm font-medium text-slate-200 hover:bg-white/5 cursor-pointer"
            >
              Chiqish
            </button>
          </div>
          {permissionDenied && (
            <p className="mt-4 max-w-xs text-xs text-slate-500">
              Agar ruxsat oynasi chiqmasa: brauzer manzil satridagi qulf belgisidan Kamera ruxsatini yoqing yoki sahifani Chrome/Safari'da oching.
            </p>
          )}
        </div>
      )}

      {/* Subtle tactical edge scrim (darker in Pistirma stealth mode) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
          stealthMode
            ? 'bg-slate-950/35'
            : 'bg-gradient-to-b from-slate-950/55 via-transparent to-slate-950/75'
        }`}
      />

      {/* Peripheral Ambush Spotter Marker (when opponent peeks into camera frame from doorway) */}
      {cameraStatus === 'live' && !vision.target && vision.spotted && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 transition-all duration-100"
          style={{
            left: `${vision.spotted.screenX * 100}%`,
            top: `${vision.spotted.screenY * 100}%`,
          }}
        >
          <div className="flex flex-col items-center">
            <div
              className="h-7 w-7 rotate-45 rounded-sm border-2 bg-slate-950/50 shadow-lg"
              style={{ borderColor: vision.spotted.target.colorHex }}
            />
            <span
              className="mt-2 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold text-white bg-slate-950/85 border border-white/20"
            >
              {vision.spotted.target.name}
            </span>
          </div>
        </div>
      )}

      {/* Shield border tint */}
      {me?.shielded && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border-[6px] border-emerald-400/75"
        />
      )}

      {/* Muzzle flash / Flashbang / Damage overlays */}
      {muzzleFlashKey > 0 && (
        <div
          key={`mz-${muzzleFlashKey}`}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-sky-400/35 to-transparent animate-damage-pulse"
        />
      )}
      {flashOverlayKey > 0 && (
        <div
          key={`fl-${flashOverlayKey}`}
          className="pointer-events-none absolute inset-0 bg-white animate-flash-fade z-30"
        />
      )}
      {damageOverlayKey > 0 && (
        <div
          key={`dm-${damageOverlayKey}`}
          className="pointer-events-none absolute inset-0 bg-rose-600/45 animate-damage-pulse z-20"
        />
      )}

      {/* Elimination / Stun overlays */}
      {me && !me.alive && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm">
          <div className="text-center px-4">
            <p className="font-display text-5xl font-extrabold text-rose-400">Chiqdingiz!</p>
            <p className="mt-2 font-mono text-xl text-white tabular-nums">
              {me.respawnIn} soniyada o'yinga qaytasiz
            </p>
          </div>
        </div>
      )}
      {me && me.alive && me.stunned && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-white/35 backdrop-blur-[3px]">
          <p className="font-display text-4xl font-extrabold text-slate-950 bg-amber-300/95 px-6 py-2 rounded-xl">
            KARAXT!
          </p>
        </div>
      )}

      {/* Center Live Camera Lock-On Reticle */}
      <div
        onClick={handleFire}
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
      >
        <div className="relative flex h-44 w-44 items-center justify-center">
          {/* Corner brackets that tighten & color-match when locked on a connected phone! */}
          <span
            className="absolute top-2 left-2 h-8 w-8 border-t-4 border-l-4 transition-all duration-100 rounded-tl-sm"
            style={{
              borderColor: lockColor,
              transform: isLocked ? 'translate3d(10px, 10px, 0)' : 'translate3d(0, 0, 0)',
            }}
          />
          <span
            className="absolute top-2 right-2 h-8 w-8 border-t-4 border-r-4 transition-all duration-100 rounded-tr-sm"
            style={{
              borderColor: lockColor,
              transform: isLocked ? 'translate3d(-10px, 10px, 0)' : 'translate3d(0, 0, 0)',
            }}
          />
          <span
            className="absolute bottom-2 left-2 h-8 w-8 border-b-4 border-l-4 transition-all duration-100 rounded-bl-sm"
            style={{
              borderColor: lockColor,
              transform: isLocked ? 'translate3d(10px, -10px, 0)' : 'translate3d(0, 0, 0)',
            }}
          />
          <span
            className="absolute bottom-2 right-2 h-8 w-8 border-b-4 border-r-4 transition-all duration-100 rounded-br-sm"
            style={{
              borderColor: lockColor,
              transform: isLocked ? 'translate3d(-10px, -10px, 0)' : 'translate3d(0, 0, 0)',
            }}
          />

          {/* Center dot & live color ring */}
          <div
            className="flex h-12 w-12 items-center justify-center rounded-full border-2 transition-transform duration-100"
            style={{
              borderColor: isLocked ? lockColor : 'rgba(248,250,252,0.75)',
              transform: isLocked ? 'scale(1.15)' : 'scale(1)',
            }}
          >
            <div
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: isLocked ? lockColor : '#f8fafc' }}
            />
          </div>

          {/* Hitmarker flash */}
          {hitMarkerState && (
            <div
              key={hitMarkerState.key}
              className="absolute inset-0 flex items-center justify-center animate-damage-pulse"
            >
              <Crosshair
                className={`h-16 w-16 rotate-45 ${
                  hitMarkerState.crit ? 'text-amber-300' : 'text-white'
                }`}
                strokeWidth={3}
              />
            </div>
          )}
        </div>

        {/* Live Target Lock Caption */}
        <div
          className={`mt-2 rounded-lg px-3.5 py-1.5 text-center backdrop-blur-md border transition-colors ${
            isLocked
              ? 'border-white/50 bg-slate-950/90 text-white'
              : vision.spotted
              ? 'border-amber-300/60 bg-slate-950/85 text-amber-200'
              : 'border-white/10 bg-slate-950/65 text-slate-300'
          }`}
        >
          {isLocked ? (
            <div className="flex items-center gap-2 text-xs font-bold">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: vision.target!.colorHex }}
              />
              <span>{vision.target!.name}</span>
              <span className="font-mono text-amber-300 tabular-nums">
                {vision.confidence}%{vision.isCrit ? ' · KRITIK' : ''}
              </span>
            </div>
          ) : connectedEnemies.length === 0 ? (
            <span className="text-xs text-amber-200">
              Xonaga hali do'stingiz ulanmagan ({room.code})
            </span>
          ) : connectedEnemies.every((e) => !e.alive) ? (
            <span className="text-xs text-emerald-300">
              Barcha raqiblar qaytmoqda...
            </span>
          ) : vision.spotted ? (
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: vision.spotted.target.colorHex }}
              />
              <span>{vision.spotted.target.name} ko'rindi — markazga oling</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-xs">
              <Lock className="h-3 w-3 text-slate-400" />
              <span>Raqib ko'rinmayapti — otish qulflangan</span>
            </span>
          )}
        </div>
      </div>

      {/* Top Tactical Bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 sm:p-5 z-10">
        {/* Left: HP + Kill Feed */}
        <div className="space-y-2 max-w-[52vw]">
          <div className="rounded-xl border border-white/15 bg-slate-950/82 px-3 py-2 backdrop-blur-md">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span>HP</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {myHp}/{myMaxHp}
              </span>
              <span className="text-sky-300 font-mono">{room.code}</span>
            </div>
            <div className="mt-1 h-2 w-28 sm:w-36 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-150 ${
                  myHp > 50 ? 'bg-emerald-400' : myHp > 25 ? 'bg-amber-400' : 'bg-rose-500'
                }`}
                style={{ width: `${Math.max(0, (myHp / myMaxHp) * 100)}%` }}
              />
            </div>
          </div>

          {/* Live Connected Enemies Color Strip */}
          {connectedEnemies.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {connectedEnemies.map((enemy) => {
                const hex = customColorMap[enemy.id]?.[0] ?? enemy.vestColorHex;
                return (
                  <div
                    key={enemy.id}
                    className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${
                      enemy.alive
                        ? 'border-white/15 bg-slate-950/75 text-slate-100'
                        : 'border-white/10 bg-slate-950/50 text-slate-500 line-through'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: hex, opacity: enemy.alive ? 1 : 0.35 }}
                    />
                    <span className="max-w-[70px] truncate">{enemy.name}</span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {enemy.alive ? enemy.hp : `${enemy.respawnIn}s`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Live Kill Feed */}
          {killFeed.length > 0 && (
            <div className="space-y-1">
              {killFeed.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md ${
                    item.tone === 'kill'
                      ? 'bg-rose-500/80 text-white'
                      : item.tone === 'block'
                      ? 'bg-emerald-600/80 text-white'
                      : item.tone === 'miss'
                      ? 'bg-slate-900/75 text-slate-300'
                      : 'bg-sky-500/80 text-slate-950'
                  }`}
                >
                  {item.text}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Center: Kills & Timer */}
        <div className="hidden sm:flex items-center gap-4 rounded-xl border border-white/15 bg-slate-950/82 px-4 py-2 backdrop-blur-md">
          <span className="font-display text-2xl font-extrabold text-white tabular-nums">
            {me?.kills ?? 0} zarba
          </span>
          <span className="h-5 w-px bg-white/15" aria-hidden="true" />
          <span className="font-mono text-base font-bold text-amber-300 tabular-nums">
            {formatTime(room.timeLeft)}
          </span>
          <span className="h-5 w-px bg-white/15" aria-hidden="true" />
          <span className="text-xs text-slate-300 tabular-nums">
            {connectedEnemies.length + 1} telefon
          </span>
        </div>

        {/* Right: Fullscreen, Stealth Ambush, Torch, Calibrate, My Marker, Sound, Leave */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {fsSupported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
              className={`flex h-10 items-center gap-1 rounded-xl border px-2.5 backdrop-blur-md cursor-pointer ${
                isFullscreen
                  ? 'border-sky-400/70 bg-sky-400/20 text-sky-300'
                  : 'border-white/15 bg-slate-950/82 text-slate-100'
              }`}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              <span className="hidden md:inline text-xs font-semibold">
                {isFullscreen ? 'Kichik' : "To'liq"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setStealthMode((s) => !s)}
            title="Pistirma (jim/yashirin) rejimi"
            className={`flex h-10 w-10 items-center justify-center rounded-xl border backdrop-blur-md cursor-pointer ${
              stealthMode
                ? 'border-amber-400/70 bg-amber-400/20 text-amber-300'
                : 'border-white/15 bg-slate-950/82 text-slate-200'
            }`}
          >
            <EyeOff className="h-4 w-4" />
          </button>

          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              title="Qorong'i xona uchun fonar"
              className={`flex h-10 w-10 items-center justify-center rounded-xl border backdrop-blur-md cursor-pointer ${
                torchOn
                  ? 'border-amber-300 bg-amber-300/25 text-amber-200'
                  : 'border-white/15 bg-slate-950/82 text-slate-200'
              }`}
            >
              <Flashlight className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCalibrator(true)}
            title="Do'st kiyimini kalibrlash (oldi/orqa)"
            className="flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/82 px-2.5 sm:px-3 text-xs font-semibold text-white backdrop-blur-md cursor-pointer"
          >
            <Palette className="h-4 w-4 text-amber-300" />
            <span className="hidden sm:inline">Kalibrlash</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMyMarker(true)}
            title="Mening rangli nishonim"
            className="flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/82 px-2.5 sm:px-3 text-xs font-semibold text-white backdrop-blur-md cursor-pointer"
          >
            <Target className="h-4 w-4" style={{ color: me?.vestColorHex ?? '#38bdf8' }} />
            <span className="hidden sm:inline">Nishonim</span>
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className="hidden sm:flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/82 text-slate-200 backdrop-blur-md cursor-pointer"
          >
            {profile.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onLeave();
            }}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/82 text-rose-300 backdrop-blur-md cursor-pointer"
            title="Xonadan chiqish"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* First-person optical AR blaster */}
      <BlasterOverlay
        weaponId={profile.selectedWeapon}
        accentHex={isLocked ? lockColor : visorHex}
        heat={heat}
        overheated={overheated}
        recoil={recoil}
      />

      {/* Bottom Thumb-Zone Controls */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
        {/* Left: Weapon Switcher + Timer on mobile */}
        <div className="pointer-events-auto flex flex-col gap-1.5 rounded-xl border border-white/15 bg-slate-950/84 p-2 backdrop-blur-md">
          <div className="flex items-center gap-1">
            {WEAPON_LIST.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  onSwitchWeapon(w.id);
                  onlineClient.switchWeapon(w.id);
                }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  profile.selectedWeapon === w.id
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {w.name.split(' ')[0]}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-mono tabular-nums">
            <span className="text-amber-300 sm:hidden">{formatTime(room.timeLeft)}</span>
            <span className="hidden sm:inline text-slate-400">
              {overheated ? 'Qizib ketdi' : `${me?.kills ?? 0} zarba`}
            </span>
            <span className={overheated ? 'text-rose-400 font-bold' : 'text-sky-300 font-bold'}>
              {Math.round(heat)}%
            </span>
          </div>
        </div>

        {/* Right: Gadgets + Big Circular Thumb OTISH Trigger */}
        <div className="pointer-events-auto flex items-end gap-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'cooldown' as GadgetId, Icon: Snowflake, accent: 'text-sky-300' },
                { id: 'flashbang' as GadgetId, Icon: Sparkles, accent: 'text-amber-300' },
                { id: 'shield' as GadgetId, Icon: Shield, accent: 'text-emerald-300' },
              ] as const
            ).map(({ id, Icon, accent }) => {
              const charges = profile.gadgetCharges[id];
              const cd = gadgetCd[id];
              const disabled = charges <= 0 || cd > 0;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleGadget(id)}
                  className={`flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border backdrop-blur-md cursor-pointer ${
                    disabled
                      ? 'border-white/10 bg-slate-950/60 text-slate-600 cursor-not-allowed'
                      : 'border-white/20 bg-slate-950/85 text-white'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${disabled ? 'text-slate-600' : accent}`} />
                  <span className="font-mono text-[10px] font-bold tabular-nums">
                    {cd > 0 ? `${Math.ceil(cd)}s` : `×${charges}`}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-end gap-2">
            {/* Precision zoom toggle for long-room / back-shot aiming */}
            <button
              type="button"
              onClick={cycleZoom}
              title="Yaqinlashtirish (aniq nishon)"
              className={`flex h-9 items-center gap-1 rounded-full border px-3 font-mono text-xs font-bold backdrop-blur-md cursor-pointer ${
                zoom > 1
                  ? 'border-sky-400 bg-sky-400/25 text-sky-200'
                  : 'border-white/20 bg-slate-950/80 text-slate-200'
              }`}
            >
              <ZoomIn className="h-3.5 w-3.5" />
              <span>{zoom}×</span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                handleFire();
              }}
              className={`flex h-20 w-20 flex-col items-center justify-center rounded-full border-4 font-display text-sm font-extrabold tracking-wide shadow-2xl transition-all cursor-pointer ${
                overheated
                  ? 'border-rose-400 bg-rose-500/35 text-rose-100'
                  : isLocked && cameraStatus === 'live'
                  ? 'border-white bg-rose-500 text-white active:scale-90'
                  : 'border-white/20 bg-slate-950/80 text-slate-400 active:scale-95'
              }`}
            >
              {isLocked && cameraStatus === 'live' && !overheated ? (
                <>
                  <Zap className="h-5 w-5" />
                  <span>OTISH</span>
                </>
              ) : (
                <>
                  <Lock className="h-5 w-5" />
                  <span>{overheated ? 'QIZIDI' : 'QULF'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Shirt / Vest Color Calibration Modal */}
      {showCalibrator && (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#101923] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-extrabold text-white">
                Do'st kiyimini kalibrlash
              </h2>
              <button
                type="button"
                onClick={() => setShowCalibrator(false)}
                className="p-2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-400">
              Do'stingizning <span className="text-slate-200 font-semibold">oldi, orqasi (kurtka/ko'ylak)</span> yoki soyadagi qismidan 1–3 ta rang qo'shing — raqib orqaga qarab turgan bo'lsa ham, orqadan kelib otganingizda ham kamera uni aniq taniydi.
            </p>

            {/* Live sampled color preview */}
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950 p-3">
              <div className="flex items-center gap-3">
                <div
                  className="h-10 w-10 rounded-lg border border-white/25"
                  style={{ backgroundColor: vision.sampledHex }}
                />
                <div>
                  <p className="text-xs text-slate-400">Kameradagi hozirgi rang</p>
                  <p className="font-mono text-sm font-bold text-white">
                    {vision.sampledHex.toUpperCase()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={!selectedCalibPlayer}
                onClick={handleSaveCalibratedColor}
                className="flex items-center gap-1 rounded-lg bg-sky-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-40 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Qo'shish</span>
              </button>
            </div>

            {calibSavedFlash && (
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <Check className="h-4 w-4" />
                <span>{calibSavedFlash}</span>
              </div>
            )}

            {/* Connected players selector with up to 3 color samples each */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-400">
                Ulangan o'yinchilar (har biriga 3 tagacha rang: oldi / orqa / soya)
              </p>
              {connectedEnemies.length === 0 ? (
                <p className="text-xs text-amber-200">
                  Hozircha xonada boshqa ulangan telefon yo'q. Kodni yuboring: {room.code}
                </p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {connectedEnemies.map((p) => {
                    const samples = customColorMap[p.id] ?? [];
                    const active = selectedCalibPlayer === p.id;
                    return (
                      <div
                        key={p.id}
                        onClick={() => setSelectedCalibPlayer(p.id)}
                        className={`rounded-xl border px-3 py-2.5 text-sm cursor-pointer ${
                          active
                            ? 'border-sky-400 bg-sky-400/10 text-white'
                            : 'border-white/10 bg-slate-950/60 text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{p.name}</span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {samples.length > 0 ? `${samples.length}/3 rang` : p.vestColorName}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {samples.length === 0 ? (
                            <span
                              className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-slate-900 px-2 py-0.5 text-[10px] font-mono"
                            >
                              <span
                                className="h-3 w-3 rounded-full border border-white/25"
                                style={{ backgroundColor: p.vestColorHex }}
                              />
                              <span>Standart</span>
                            </span>
                          ) : (
                            samples.map((hex, i) => (
                              <button
                                key={`${p.id}-${hex}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveCalibratedColor(p.id, hex);
                                }}
                                title="Rangni o'chirish"
                                className="inline-flex items-center gap-1 rounded-md border border-white/20 bg-slate-900 px-2 py-0.5 text-[10px] font-mono text-slate-200 hover:border-rose-400 cursor-pointer"
                              >
                                <span
                                  className="h-3 w-3 rounded-full border border-white/25"
                                  style={{ backgroundColor: hex }}
                                />
                                <span>{i === 0 ? 'Oldi' : i === 1 ? 'Orqa' : 'Soya'}</span>
                                <X className="h-2.5 w-2.5 text-slate-400" />
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Blurry / budget camera mode toggle */}
            <label className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950 px-3.5 py-2.5 text-xs cursor-pointer">
              <div>
                <p className="font-semibold text-white">Xira / oddiy kamera rejimi</p>
                <p className="text-[11px] text-slate-400">
                  Kamera xira, shovqinli yoki qorong'i bo'lsa ham nishonni barqaror ushlaydi
                </p>
              </div>
              <input
                type="checkbox"
                checked={blurryMode}
                onChange={(e) => setBlurryMode(e.target.checked)}
                className="h-4 w-4 accent-sky-400 shrink-0"
              />
            </label>

            {/* Tolerance slider for indoor/office lighting */}
            <div>
              <div className="flex justify-between text-xs text-slate-400">
                <span>Yorug'lik sezgirligi</span>
                <span className="font-mono text-white tabular-nums">
                  {tolerance < 0.52 ? 'Aniq' : tolerance < 0.8 ? "O'rtacha" : 'Keng'}
                </span>
              </div>
              <input
                type="range"
                min={0.35}
                max={1}
                step={0.05}
                value={tolerance}
                onChange={(e) => setTolerance(Number(e.target.value))}
                className="mt-2 w-full accent-sky-400"
              />
            </div>
          </div>
        </div>
      )}

      {/* High-Contrast Chest Target Marker Display ("Nishonim") */}
      {showMyMarker && me && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center"
          style={{ backgroundColor: me.vestColorHex }}
        >
          <div className="flex h-64 w-64 items-center justify-center rounded-full border-[14px] border-white bg-black/15">
            <div className="h-32 w-32 rotate-45 border-[12px] border-white bg-white/20" />
          </div>
          <h2 className="mt-6 font-display text-5xl font-extrabold text-white drop-shadow">
            {me.name}
          </h2>
          <p className="mt-2 text-base font-semibold text-white/95">
            {me.vestColorName} nishon · Xona {room.code}
          </p>
          <button
            type="button"
            onClick={() => setShowMyMarker(false)}
            className="mt-8 rounded-xl bg-slate-950/90 px-6 py-3 text-sm font-bold text-white cursor-pointer"
          >
            O'yinga qaytish
          </button>
        </div>
      )}
    </div>
  );
}

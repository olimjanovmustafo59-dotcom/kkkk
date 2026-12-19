import type { WeaponId } from '../game/types';

interface BlasterOverlayProps {
  weaponId: WeaponId;
  accentHex: string;
  heat: number;
  overheated: boolean;
  recoil: number; // 0..1
}

export function BlasterOverlay({
  weaponId,
  accentHex,
  heat,
  overheated,
  recoil,
}: BlasterOverlayProps) {
  const heatColor = overheated ? '#ef4444' : heat > 70 ? '#f59e0b' : accentHex;
  const kickY = recoil * 18;
  const kickScale = 1 + recoil * 0.04;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center overflow-hidden"
    >
      <div
        className="w-[240px] sm:w-[320px] transition-transform duration-75 ease-out will-change-transform"
        style={{
          transform: `translate3d(0, ${kickY.toFixed(1)}px, 0) scale(${kickScale.toFixed(3)})`,
        }}
      >
        <svg viewBox="0 0 320 120" className="w-full h-auto drop-shadow-[0_0_24px_rgba(14,165,233,0.22)]">
          <defs>
            <linearGradient id="blasterShell" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#090f16" />
            </linearGradient>
            <linearGradient id="blasterCore" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={heatColor} stopOpacity="0.25" />
              <stop offset="50%" stopColor={heatColor} stopOpacity="0.95" />
              <stop offset="100%" stopColor={heatColor} stopOpacity="0.25" />
            </linearGradient>
          </defs>

          {/* Outer matte tactical chassis */}
          <path
            d={
              weaponId === 'rail'
                ? 'M122 18 L198 18 L224 62 L248 120 L72 120 L96 62 Z'
                : weaponId === 'scatter'
                ? 'M96 34 L224 34 L250 76 L266 120 L54 120 L70 76 Z'
                : 'M110 28 L210 28 L238 70 L256 120 L64 120 L82 70 Z'
            }
            fill="url(#blasterShell)"
            stroke="rgba(148,163,184,0.3)"
            strokeWidth="1.5"
          />

          {/* Top emitter slit / energy rail */}
          <rect
            x={weaponId === 'rail' ? 142 : 128}
            y={weaponId === 'rail' ? 24 : 38}
            width={weaponId === 'rail' ? 36 : 64}
            height="7"
            rx="3.5"
            fill="url(#blasterCore)"
          />

          {/* Integrated heat gauge LED bar */}
          <rect x="108" y="64" width="104" height="8" rx="4" fill="#0f172a" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
          <rect
            x="110"
            y="66"
            width={Math.max(0, Math.min(100, heat))}
            height="4"
            rx="2"
            fill={heatColor}
          />

          {/* Side cooling fins */}
          <line x1="92" y1="86" x2="118" y2="86" stroke={heatColor} strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="202" y1="86" x2="228" y2="86" stroke={heatColor} strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="86" y1="98" x2="114" y2="98" stroke="rgba(148,163,184,0.35)" strokeWidth="2" strokeLinecap="round" />
          <line x1="206" y1="98" x2="234" y2="98" stroke="rgba(148,163,184,0.35)" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}

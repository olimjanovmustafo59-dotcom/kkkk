export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HsvColor {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

export interface CalibratedTarget {
  playerId: string;
  name: string;
  team: 'blue' | 'red' | 'solo';
  colorHex: string;
  rgb: RgbColor;
  hsv: HsvColor;
  isFriendly: boolean;
}

export interface SpottedTarget {
  target: CalibratedTarget;
  confidence: number;
  screenX: number; // normalized 0..1 mapped to object-cover viewport
  screenY: number; // normalized 0..1 mapped to object-cover viewport
}

export interface VisionLockResult {
  target: CalibratedTarget | null;
  confidence: number; // 0..100
  isCrit: boolean; // tight center match
  spotted: SpottedTarget | null; // opponent spotted anywhere in camera frame (even before centering)
  sampledHex: string;
  sampledRgb: RgbColor;
  sampledHsv: HsvColor;
  matchX: number; // normalized 0..1
  matchY: number; // normalized 0..1
}

export function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g)
    .toString(16)
    .padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

export function rgbToHsv({ r, g, b }: RgbColor): HsvColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

/**
 * Perceptual color similarity score (0..100) tailored for real indoor/office lighting.
 * Handles shadows/brightness shifts gracefully via HSV hue priority while still
 * supporting dark/white/gray shirts when saturation is low.
 */
export function computeColorMatchScore(sampled: RgbColor, target: RgbColor, tolerance: number): number {
  const sh = rgbToHsv(sampled);
  const th = rgbToHsv(target);

  // If both are near-achromatic (white, gray, black shirt calibrated directly)
  if (th.s < 0.2) {
    const rgbDist = Math.hypot(sampled.r - target.r, sampled.g - target.g, sampled.b - target.b);
    const satPenalty = sh.s * 140;
    const maxAllowed = 65 + tolerance * 58;
    const total = rgbDist + satPenalty;
    if (total >= maxAllowed) return 0;
    return Math.max(0, Math.min(100, Math.round((1 - total / maxAllowed) * 100)));
  }

  // Chromatic color match (vest/marker or colored shirt/jacket)
  let hueDiff = Math.abs(sh.h - th.h);
  if (hueDiff > 180) hueDiff = 360 - hueDiff;

  const maxHue = 22 + tolerance * 24;
  if (hueDiff > maxHue) return 0;

  const satDiff = Math.abs(sh.s - th.s);
  const valDiff = Math.abs(sh.v - th.v);

  // Require at least modest saturation when hunting a colored target
  if (sh.s < 0.16 && th.s > 0.35) return 0;

  const hueScore = 1 - hueDiff / maxHue;
  const satScore = Math.max(0, 1 - satDiff * 1.15);
  const valScore = Math.max(0, 1 - valDiff * 0.8);

  const combined = hueScore * 0.6 + satScore * 0.24 + valScore * 0.16;
  return Math.max(0, Math.min(100, Math.round(combined * 100)));
}

/**
 * Samples the average RGB color of a rectangular patch from an offscreen canvas.
 */
function samplePatch(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfSize: number,
  width: number,
  height: number
): RgbColor {
  const x0 = Math.max(0, Math.floor(cx - halfSize));
  const y0 = Math.max(0, Math.floor(cy - halfSize));
  const w = Math.max(1, Math.min(width - x0, halfSize * 2));
  const h = Math.max(1, Math.min(height - y0, halfSize * 2));
  const data = ctx.getImageData(x0, y0, w, h).data;
  let r = 0;
  let g = 0;
  let b = 0;
  const count = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  if (count === 0) return { r: 0, g: 0, b: 0 };
  return { r: r / count, g: g / count, b: b / count };
}

/**
 * Maps a normalized coordinate in the raw video frame (0..1) into normalized
 * screen coordinates (0..1) matching CSS `object-cover` rendering on portrait/landscape phones.
 */
function mapVideoToScreen(
  nx: number,
  ny: number,
  videoW: number,
  videoH: number,
  viewW: number,
  viewH: number
): { sx: number; sy: number; visible: boolean } {
  if (videoW <= 0 || videoH <= 0 || viewW <= 0 || viewH <= 0) {
    return { sx: nx, sy: ny, visible: true };
  }
  const videoAspect = videoW / videoH;
  const viewAspect = viewW / viewH;
  let sx = nx;
  let sy = ny;

  if (videoAspect > viewAspect) {
    // Video is wider than viewport: left/right edges are cropped
    const scale = viewAspect / videoAspect;
    const cropStart = (1 - scale) * 0.5;
    sx = (nx - cropStart) / scale;
  } else {
    // Video is taller than viewport: top/bottom edges are cropped
    const scale = videoAspect / viewAspect;
    const cropStart = (1 - scale) * 0.5;
    sy = (ny - cropStart) / scale;
  }

  const visible = sx >= 0.04 && sx <= 0.96 && sy >= 0.08 && sy <= 0.92;
  return {
    sx: Math.max(0.06, Math.min(0.94, sx)),
    sy: Math.max(0.12, Math.min(0.86, sy)),
    visible,
  };
}

/**
 * Samples the live camera frame centered around the crosshair AND performs a
 * lightweight peripheral scan so ambushing players spot connected opponents
 * entering doorways/corners before centering the crosshair to unlock fire.
 */
export function detectConnectedTargetInFrame(
  video: HTMLVideoElement,
  samplerCanvas: HTMLCanvasElement,
  targets: CalibratedTarget[],
  tolerance: number, // 0.35 strict .. 1.0 forgiving
  minConfidence = 54
): VisionLockResult {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const viewW = video.clientWidth || vw;
  const viewH = video.clientHeight || vh;
  const fallbackRgb: RgbColor = { r: 0, g: 0, b: 0 };
  const empty: VisionLockResult = {
    target: null,
    confidence: 0,
    isCrit: false,
    spotted: null,
    sampledHex: '#000000',
    sampledRgb: fallbackRgb,
    sampledHsv: { h: 0, s: 0, v: 0 },
    matchX: 0.5,
    matchY: 0.5,
  };

  if (vw <= 0 || vh <= 0 || video.readyState < 2) return empty;

  const sw = 128;
  const sh = 96;
  if (samplerCanvas.width !== sw || samplerCanvas.height !== sh) {
    samplerCanvas.width = sw;
    samplerCanvas.height = sh;
  }

  const ctx = samplerCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return empty;

  ctx.drawImage(video, 0, 0, sw, sh);

  // Sample exact crosshair center first (tight crit patch)
  const centerRgb = samplePatch(ctx, sw * 0.5, sh * 0.5, 5, sw, sh);
  const centerHsv = rgbToHsv(centerRgb);
  const sampledHex = rgbToHex(centerRgb);

  const enemyTargets = targets.filter((t) => !t.isFriendly);
  if (enemyTargets.length === 0) {
    return {
      ...empty,
      sampledHex,
      sampledRgb: centerRgb,
      sampledHsv: centerHsv,
    };
  }

  // 1) Firing reticle check (exact center + tight 3x3 ring)
  const offsets: [number, number, boolean][] = [
    [0, 0, true],
    [-9, 0, false],
    [9, 0, false],
    [0, -8, false],
    [0, 8, false],
    [-7, -6, false],
    [7, -6, false],
    [-7, 6, false],
    [7, 6, false],
  ];

  let bestTarget: CalibratedTarget | null = null;
  let bestScore = 0;
  let bestCrit = false;
  let bestX = 0.5;
  let bestY = 0.5;

  for (const [ox, oy, isCenter] of offsets) {
    const px = sw * 0.5 + ox;
    const py = sh * 0.5 + oy;
    const patchRgb = isCenter ? centerRgb : samplePatch(ctx, px, py, 4, sw, sh);

    for (const target of enemyTargets) {
      const score = computeColorMatchScore(patchRgb, target.rgb, tolerance);
      const weighted = isCenter ? score : score - 4;
      if (weighted > bestScore) {
        bestScore = weighted;
        bestTarget = target;
        bestCrit = isCenter && score >= Math.max(70, minConfidence + 14);
        bestX = px / sw;
        bestY = py / sh;
      }
    }
  }

  if (bestTarget && bestScore >= minConfidence) {
    return {
      target: bestTarget,
      confidence: bestScore,
      isCrit: bestCrit,
      spotted: null,
      sampledHex,
      sampledRgb: centerRgb,
      sampledHsv: centerHsv,
      matchX: bestX,
      matchY: bestY,
    };
  }

  // 2) Peripheral doorway/room spotter scan (only runs when center reticle is NOT locked)
  // Stricter threshold so walls/furniture don't false-spot; alerts player to turn camera!
  let spotted: SpottedTarget | null = null;
  let spotBestScore = Math.max(66, minConfidence + 12);
  const cols = 7;
  const rows = 5;

  for (let r = 0; r < rows; r++) {
    const ny = 0.16 + (r / (rows - 1)) * 0.68;
    for (let c = 0; c < cols; c++) {
      const nx = 0.12 + (c / (cols - 1)) * 0.76;
      const mapped = mapVideoToScreen(nx, ny, vw, vh, viewW, viewH);
      if (!mapped.visible) continue;
      // Skip exact center already checked above
      if (Math.abs(mapped.sx - 0.5) < 0.14 && Math.abs(mapped.sy - 0.5) < 0.14) continue;

      const patchRgb = samplePatch(ctx, nx * sw, ny * sh, 4, sw, sh);
      for (const target of enemyTargets) {
        const score = computeColorMatchScore(patchRgb, target.rgb, tolerance * 0.85);
        if (score >= spotBestScore) {
          spotBestScore = score;
          spotted = {
            target,
            confidence: score,
            screenX: mapped.sx,
            screenY: mapped.sy,
          };
        }
      }
    }
  }

  return {
    ...empty,
    spotted,
    sampledHex,
    sampledRgb: centerRgb,
    sampledHsv: centerHsv,
  };
}

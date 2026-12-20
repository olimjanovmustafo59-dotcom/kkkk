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
  samples?: RgbColor[]; // up to 3 samples: front, back, shadow for 360-degree recognition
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
export function computeColorMatchScore(
  sampled: RgbColor,
  target: RgbColor,
  tolerance: number,
  blurryMode = false
): number {
  const sh = rgbToHsv(sampled);
  const th = rgbToHsv(target);
  const effTol = blurryMode ? Math.min(1.25, tolerance + 0.22) : tolerance;

  // If both are near-achromatic (white, gray, black shirt calibrated directly)
  if (th.s < (blurryMode ? 0.26 : 0.2)) {
    const rgbDist = Math.hypot(sampled.r - target.r, sampled.g - target.g, sampled.b - target.b);
    const satPenalty = sh.s * (blurryMode ? 95 : 140);
    const maxAllowed = (blurryMode ? 82 : 65) + effTol * 58;
    const total = rgbDist + satPenalty;
    if (total >= maxAllowed) return 0;
    return Math.max(0, Math.min(100, Math.round((1 - total / maxAllowed) * 100)));
  }

  // Chromatic color match (vest/marker or colored shirt/jacket front & back)
  let hueDiff = Math.abs(sh.h - th.h);
  if (hueDiff > 180) hueDiff = 360 - hueDiff;

  const maxHue = (blurryMode ? 28 : 22) + effTol * 24;
  if (hueDiff > maxHue) return 0;

  const satDiff = Math.abs(sh.s - th.s);
  const valDiff = Math.abs(sh.v - th.v);

  // Relax saturation & brightness floors for blurry, washed-out, or noisy lenses
  if (sh.v < (blurryMode ? 0.05 : 0.08) && th.v > 0.25) return 0;
  if (sh.s < (blurryMode ? 0.08 : 0.14) && th.s > 0.35) return 0;

  const hueScore = 1 - hueDiff / maxHue;
  const satScore = Math.max(0, 1 - satDiff * (blurryMode ? 0.72 : 1.05));
  const valScore = Math.max(0, 1 - valDiff * (blurryMode ? 0.26 : 0.42));

  const combined = blurryMode
    ? hueScore * 0.68 + satScore * 0.2 + valScore * 0.12
    : hueScore * 0.62 + satScore * 0.24 + valScore * 0.14;
  return Math.max(0, Math.min(100, Math.round(combined * 100)));
}

function computeBestTargetScore(
  sampled: RgbColor,
  target: CalibratedTarget,
  tolerance: number,
  blurryMode = false
): number {
  const list = target.samples && target.samples.length > 0 ? target.samples : [target.rgb];
  let best = 0;
  for (const s of list) {
    const score = computeColorMatchScore(sampled, s, tolerance, blurryMode);
    if (score > best) best = score;
  }
  return best;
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
  minConfidence = 52,
  zoomFactor = 1,
  blurryMode = false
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

  // Match CSS digital zoom by sampling the zoomed center crop of the video frame
  const z = Math.max(1, Math.min(3, zoomFactor));
  if (z > 1.01) {
    const cropW = vw / z;
    const cropH = vh / z;
    const sx = (vw - cropW) * 0.5;
    const sy = (vh - cropH) * 0.5;
    ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, sw, sh);
  } else {
    ctx.drawImage(video, 0, 0, sw, sh);
  }

  // Sample exact crosshair center (larger patch averages out noise on blurry/budget cameras)
  const centerHalf = blurryMode ? 7 : 5;
  const ringHalf = blurryMode ? 5 : 4;
  const centerRgb = samplePatch(ctx, sw * 0.5, sh * 0.5, centerHalf, sw, sh);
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
    const patchRgb = isCenter ? centerRgb : samplePatch(ctx, px, py, ringHalf, sw, sh);

    for (const target of enemyTargets) {
      const score = computeBestTargetScore(patchRgb, target, tolerance, blurryMode);
      const weighted = isCenter ? score : score - (blurryMode ? 2 : 4);
      if (weighted > bestScore) {
        bestScore = weighted;
        bestTarget = target;
        bestCrit = isCenter && score >= Math.max(blurryMode ? 60 : 68, minConfidence + 14);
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

      const patchRgb = samplePatch(ctx, nx * sw, ny * sh, ringHalf, sw, sh);
      for (const target of enemyTargets) {
        const score = computeBestTargetScore(patchRgb, target, tolerance * 0.88, blurryMode);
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

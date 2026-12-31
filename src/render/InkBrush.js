// ============================================================================
// Calligraphic Ink Brush & Traditional Cartography Vector Primitives
// ----------------------------------------------------------------------------
// Inspired by LingDong-/shan-shui-inf variable-width normal-extruded strokes,
// Jonathon Roberts / Curtis ink-on-paper absorption typography, and traditional
// East Asian woodblock carving (Dongguk Daejido / Daedongyeojido) + cinnabar
// seal stamps (낙관/주인).
// ============================================================================

const _INK_GRAND_STACK = '"ChosunGs", "YiSunShin", "Noto Serif KR", "Gowun Batang", Georgia, serif';
const _INK_BRUSH_STACK = '"YiSunShin", "ChosunGs", "Gowun Batang", "Noto Serif KR", Georgia, serif';
const _INK_SERIF_STACK = _INK_BRUSH_STACK;

function _inkFontStack(fontRole) {
  return fontRole === 'grand' ? _INK_GRAND_STACK : _INK_BRUSH_STACK;
}

export function makeRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17; s >>>= 0;
    s ^= s << 5; s >>>= 0;
    return (s >>> 0) / 4294967296;
  };
}

export function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth Catmull-Rom interpolation along screen points
export function catmullRomScreen(pts, stepsPerSeg = 10, closed = false) {
  const n = pts.length;
  if (n < 2) return pts;
  const out = [];
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const a0 = closed ? p0 : pts[Math.max(0, i - 1)];
    const a3 = closed ? p3 : pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      const t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * ((2 * p1[0]) + (-a0[0] + p2[0]) * t + (2 * a0[0] - 5 * p1[0] + 4 * p2[0] - a3[0]) * t2 + (-a0[0] + 3 * p1[0] - 3 * p2[0] + a3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-a0[1] + p2[1]) * t + (2 * a0[1] - 5 * p1[1] + 4 * p2[1] - a3[1]) * t2 + (-a0[1] + 3 * p1[1] - 3 * p2[1] + a3[1]) * t3),
      ]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

// Extract solid RGB color + numeric alpha from rgba(...) / rgb(...) / #hex
function _inkParseBreathColor(cssColor, night) {
  const fallbackRgb = night ? 'rgb(15, 22, 25)' : 'rgb(243, 236, 220)';
  const fallbackAlpha = night ? 0.50 : 0.52;
  if (!cssColor || typeof cssColor !== 'string') {
    return { solid: fallbackRgb, alpha: fallbackAlpha };
  }
  const rgbaMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(cssColor.trim());
  if (rgbaMatch) {
    const r = Math.round(Number(rgbaMatch[1]));
    const g = Math.round(Number(rgbaMatch[2]));
    const b = Math.round(Number(rgbaMatch[3]));
    const a = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 0.56;
    // Keep feathered paper breath soft & organic — zero hard sticker outline!
    const clampedA = night
      ? Math.max(0.42, Math.min(0.60, a * 0.85))
      : Math.max(0.46, Math.min(0.62, a * 0.96));
    return { solid: `rgb(${r}, ${g}, ${b})`, alpha: clampedA };
  }
  return { solid: cssColor, alpha: fallbackAlpha };
}

// Subdivide a 2-point segment so short brush strokes still get organic taper & wobble
function _inkSubdividePoints(pts, closed) {
  const n = pts.length;
  if (n < 2) return pts;
  if (n === 2 && !closed) {
    const [x0, y0] = pts[0];
    const [x1, y1] = pts[1];
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(4, Math.min(10, Math.round(dist / 6) + 2));
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
    return out;
  }
  const stepsPerSeg = n > 28 ? 4 : (n > 12 ? 6 : 8);
  return catmullRomScreen(pts, stepsPerSeg, closed);
}

// Organic brush-wobbled stroke along screen points (avoids mechanical CAD lines!)
export function strokeHandInked(ctx, pts, {
  width = 1.6,
  color = 'rgba(34,30,26,0.75)',
  dash = null,
  wobble = 0.85,
  closed = false,
  seed = 17,
  multiply = false,
  alpha = 1,
  night = false,
} = {}) {
  if (!pts || pts.length < 2 || alpha <= 0.005) return;
  const smooth = catmullRomScreen(pts, 7, closed);
  ctx.save();
  if (multiply && !night) ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  for (let i = 0; i < smooth.length; i++) {
    const [x, y] = smooth[i];
    const wx = wobble > 0 ? (hash2(i * 13, seed, 1) - 0.5) * wobble : 0;
    const wy = wobble > 0 ? (hash2(i * 13, seed, 2) - 0.5) * wobble : 0;
    if (i === 0) ctx.moveTo(x + wx, y + wy);
    else ctx.lineTo(x + wx, y + wy);
  }
  if (closed) ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// Organic pressure-tapered calligraphy brush stroke (multiply ink-into-paper blend!)
export function strokeBrushLine(ctx, pts, {
  width = 1.4,
  color = 'rgba(34,29,24,0.8)',
  wobble = 0.7,
  taper = true,
  closed = false,
  seed = 17,
  multiply = true,
  alpha = 1,
  night = false,
  dash = null,
} = {}) {
  if (!pts || pts.length < 2 || alpha <= 0.005 || width <= 0.05) return;

  const smooth = _inkSubdividePoints(pts, closed);
  const m = smooth.length;
  if (m < 2) return;

  ctx.save();
  ctx.globalCompositeOperation = (multiply && !night) ? 'multiply' : 'source-over';
  ctx.globalAlpha *= alpha;

  // Dashed or closed or ultra-fine hairline strokes use wobbled round-cap stroking
  // so sub-pixel hairlines remain crisp and closed contours have zero seam artifacts.
  if (dash || closed || !taper || width < 0.85) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (dash) ctx.setLineDash(dash);

    if (taper && !closed && !dash && m >= 5) {
      // Hairline micro-taper: subtle thinned entry & exit tips for delicate woodblock lines
      const iStart = Math.max(1, Math.floor(m * 0.16));
      const iEnd = Math.min(m - 2, Math.ceil(m * 0.84));
      const wobbled = new Array(m);
      for (let i = 0; i < m; i++) {
        const u = i / (m - 1);
        const endMask = Math.sin(Math.min(1, Math.max(0, u)) * Math.PI);
        const jx = wobble > 0 ? (hash2(i * 11, seed, 3) - 0.5) * wobble * (0.25 + 0.75 * endMask) : 0;
        const jy = wobble > 0 ? (hash2(i * 11, seed, 4) - 0.5) * wobble * (0.25 + 0.75 * endMask) : 0;
        wobbled[i] = [smooth[i][0] + jx, smooth[i][1] + jy];
      }
      // Body
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        if (i === iStart) ctx.moveTo(wobbled[i][0], wobbled[i][1]);
        else ctx.lineTo(wobbled[i][0], wobbled[i][1]);
      }
      ctx.stroke();
      // Tapered entry & exit tips
      ctx.lineWidth = Math.max(0.35, width * 0.62);
      ctx.beginPath();
      for (let i = 0; i <= iStart; i++) {
        if (i === 0) ctx.moveTo(wobbled[i][0], wobbled[i][1]);
        else ctx.lineTo(wobbled[i][0], wobbled[i][1]);
      }
      ctx.stroke();
      ctx.beginPath();
      for (let i = iEnd; i < m; i++) {
        if (i === iEnd) ctx.moveTo(wobbled[i][0], wobbled[i][1]);
        else ctx.lineTo(wobbled[i][0], wobbled[i][1]);
      }
      ctx.stroke();
    } else {
      ctx.beginPath();
      for (let i = 0; i < m; i++) {
        const [x, y] = smooth[i];
        const u = m > 1 ? i / (m - 1) : 0.5;
        const env = closed ? 1.0 : (0.25 + 0.75 * Math.sin(u * Math.PI));
        const wx = wobble > 0 ? (hash2(i * 11, seed, 1) - 0.5) * wobble * env : 0;
        const wy = wobble > 0 ? (hash2(i * 11, seed, 2) - 0.5) * wobble * env : 0;
        if (i === 0) ctx.moveTo(x + wx, y + wy);
        else ctx.lineTo(x + wx, y + wy);
      }
      if (closed) ctx.closePath();
      ctx.stroke();
    }
    if (dash) ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  // Variable-width normal-extruded calligraphy brush ribbon (입필 -> 중봉 -> 출필)
  const cum = new Float64Array(m);
  for (let i = 1; i < m; i++) {
    cum[i] = cum[i - 1] + Math.hypot(smooth[i][0] - smooth[i - 1][0], smooth[i][1] - smooth[i - 1][1]);
  }
  const totalLen = cum[m - 1];
  if (totalLen < 0.25) {
    ctx.restore();
    return;
  }

  const leftX = new Float64Array(m);
  const leftY = new Float64Array(m);
  const rightX = new Float64Array(m);
  const rightY = new Float64Array(m);

  const freq = 1.9 + (Math.abs(seed | 0) % 3) * 0.75;
  const phase = (seed * 0.6180339) % (Math.PI * 2);

  for (let i = 0; i < m; i++) {
    const pPrev = smooth[Math.max(0, i - 1)];
    const pCurr = smooth[i];
    const pNext = smooth[Math.min(m - 1, i + 1)];

    let tx = pNext[0] - pPrev[0];
    let ty = pNext[1] - pPrev[1];
    let tLen = Math.hypot(tx, ty);
    if (tLen < 1e-4) {
      tx = 1;
      ty = 0;
      tLen = 1;
    }
    const nx = -ty / tLen;
    const ny = tx / tLen;

    const u = cum[i] / totalLen;
    // Organic brush wobble along normal (kept gentle near anchors)
    const endDamp = Math.sin(u * Math.PI);
    const lowWave = Math.sin(u * Math.PI * freq + phase) * 0.45;
    const grain = (hash2(i * 13, seed, 5) - 0.5) * 0.85;
    const nOff = wobble > 0 ? (lowWave + grain) * wobble * (0.2 + 0.8 * endDamp) : 0;

    // Pressure taper: slightly thinner at tips, organic ink swell through body
    const entry = Math.min(1, u / 0.16);
    const exit = Math.min(1, (1 - u) / 0.20);
    const tipProfile = (0.24 + 0.76 * Math.pow(entry, 0.62)) * (0.20 + 0.80 * Math.pow(exit, 0.70));
    const swell = 0.88 + 0.24 * (0.5 + 0.5 * Math.sin(u * Math.PI * (freq + 0.6) + phase * 1.3));
    const micro = 0.92 + 0.16 * hash2(i * 7, seed, 9);

    let halfW = Math.max(0.28, width * 0.5 * tipProfile * swell * micro);
    // Prevent ribbon self-intersection on tiny tight segments
    const localSeg = Math.max(
      i > 0 ? Math.hypot(pCurr[0] - pPrev[0], pCurr[1] - pPrev[1]) : totalLen,
      i < m - 1 ? Math.hypot(pNext[0] - pCurr[0], pNext[1] - pCurr[1]) : totalLen
    );
    if (localSeg > 0.1 && halfW > localSeg * 1.45) {
      halfW = localSeg * 1.45;
    }

    const cx = pCurr[0] + nx * nOff;
    const cy = pCurr[1] + ny * nOff;
    leftX[i] = cx + nx * halfW;
    leftY[i] = cy + ny * halfW;
    rightX[i] = cx - nx * halfW;
    rightY[i] = cy - ny * halfW;
  }

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(leftX[0], leftY[0]);
  for (let i = 1; i < m; i++) ctx.lineTo(leftX[i], leftY[i]);
  for (let i = m - 1; i >= 0; i--) ctx.lineTo(rightX[i], rightY[i]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Traditional square Cinnabar Seal Stamp (주인 / 낙관) with organic weathered edges!
export function drawCinnabarSeal(ctx, x, y, text, size = 24, night = false, seed = 42) {
  const half = size * 0.5;
  ctx.save();
  ctx.translate(x, y);
  // Subtle organic tilt (-1.5 to +1.5 deg) like hand-stamped stone seal!
  const tilt = (hash2(seed, 7, 1) - 0.5) * 0.05;
  ctx.rotate(tilt);
  if (!night) ctx.globalCompositeOperation = 'multiply';

  const sealRed = night ? 'rgba(206, 78, 62, 0.88)' : 'rgba(168, 44, 34, 0.84)';
  const sealBg  = night ? 'rgba(170, 52, 40, 0.16)' : 'rgba(168, 44, 34, 0.09)';

  ctx.fillStyle = sealBg;
  ctx.strokeStyle = sealRed;
  ctx.lineWidth = Math.max(1.3, size * 0.075);

  // Rounded-corner hand-carved square stamp
  const r = Math.max(2, size * 0.1);
  ctx.beginPath();
  ctx.roundRect(-half, -half, size, size, r);
  ctx.fill();
  ctx.stroke();

  // Inner thin carving hairline
  const pad = Math.max(2.2, size * 0.11);
  ctx.lineWidth = Math.max(0.7, size * 0.032);
  ctx.globalAlpha *= 0.72;
  ctx.beginPath();
  ctx.roundRect(-half + pad, -half + pad, size - pad * 2, size - pad * 2, Math.max(1, r - 1));
  ctx.stroke();

  ctx.globalAlpha = Math.min(1, ctx.globalAlpha / 0.72 * 0.94);
  ctx.fillStyle = sealRed;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = Array.from(text || '');
  if (chars.length === 4) {
    // Classic 2x2 seal layout (top-right -> bottom-right -> top-left -> bottom-left)
    const fs = Math.round(size * 0.34);
    ctx.font = `700 ${fs}px ${_INK_GRAND_STACK}`;
    const off = size * 0.19;
    ctx.fillText(chars[0],  off, -off * 0.95);
    ctx.fillText(chars[1],  off,  off * 1.05);
    ctx.fillText(chars[2], -off, -off * 0.95);
    ctx.fillText(chars[3], -off,  off * 1.05);
  } else if (chars.length === 2) {
    // Vertical 2-char seal
    const fs = Math.round(size * 0.38);
    ctx.font = `700 ${fs}px ${_INK_GRAND_STACK}`;
    ctx.fillText(chars[0], 0, -size * 0.19);
    ctx.fillText(chars[1], 0,  size * 0.21);
  } else {
    const fs = Math.round(size * 0.42);
    ctx.font = `700 ${fs}px ${_INK_GRAND_STACK}`;
    ctx.fillText(chars.slice(0, 2).join(''), 0, 1);
  }
  ctx.restore();
}

// ============================================================================
// AUTHENTIC HAND-BRUSHED KOREAN CALLIGRAPHY ENGINE (조선궁서체 + 이순신체)
// ----------------------------------------------------------------------------
// Eliminates sterile "typed text" uniformity via 4 classical brush physics:
//   1. Per-glyph 입필/중봉/출필 scale & wrist tilt variation (deterministic)
//   2. Natural baseline/lateral breath & kerning rhythm (non-mechanical spacing)
//   3. Wet-to-dry ink depletion cycle (re-dips every 4..6 glyphs)
//   4. LRU-cached 2x supersampled Hanji capillary micro-bleed & dry-brush
//      (feibai 飛白) paper-tooth grain stamps for 60fps organic ink texture!
// ============================================================================

const _INK_STAMP_CACHE = new Map();
const _INK_STAMP_MAX = 340;
let _inkFeibaiCanvas = null;

export function clearInkTextCache() {
  _INK_STAMP_CACHE.clear();
}

function _inkTextHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h & 0x7fffffff) || 17;
}

// Pre-baked 128x128 Hanji mulberry-fibre dry-brush (feibai 飛白) erosion tile
function _inkGetFeibaiTile() {
  if (_inkFeibaiCanvas) return _inkFeibaiCanvas;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const rng = makeRng(44927);
  g.clearRect(0, 0, 128, 128);
  // Microscopic horizontal & diagonal mulberry paper tooth specks
  for (let i = 0; i < 640; i++) {
    const x = rng() * 128;
    const y = rng() * 128;
    const len = 1.2 + rng() * 5.2;
    const ang = (rng() - 0.5) * 0.65;
    const a = 0.08 + rng() * 0.24;
    g.strokeStyle = `rgba(0,0,0,${a.toFixed(3)})`;
    g.lineWidth = 0.55 + rng() * 0.9;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    g.stroke();
  }
  // Fine paper pores (tiny tooth pits where brush skips ink)
  for (let i = 0; i < 420; i++) {
    const x = rng() * 128;
    const y = rng() * 128;
    const r = 0.35 + rng() * 0.85;
    g.fillStyle = `rgba(0,0,0,${(0.10 + rng() * 0.26).toFixed(3)})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  _inkFeibaiCanvas = c;
  return c;
}

// Deterministic per-glyph hand-brushed calligraphy kinetics
function _inkGlyphKinetics(ch, idx, textSeed, isGrand, brushIndex) {
  const code = ch.charCodeAt(0) || 1;
  const h1 = hash2(idx * 17 + code, textSeed, 11);
  const h2 = hash2(idx * 23 + code, textSeed, 29);
  const h3 = hash2(idx * 31 + code, textSeed, 47);
  const h4 = hash2(idx * 41 + code, textSeed, 71);
  const h5 = hash2(idx * 53 + code, textSeed, 97);

  // First stroke 입필 slightly commanding (+4.5%); organic ±4.2% size breath thereafter
  const entryBoost = brushIndex === 0 ? 1.045 : 1.0;
  const scaleVar = isGrand ? 0.068 : 0.092;
  const scale = entryBoost * (1.0 + (h1 - 0.5) * scaleVar);

  // Subtle natural brush wrist tilt (±1.45° grand 궁서체, ±2.15° flowing 이순신체)
  const tiltRange = isGrand ? 0.050 : 0.075;
  const tilt = (h2 - 0.5) * tiltRange;

  // Vertical baseline sway & horizontal hand breath (normalized to fontSize)
  const dyRatio = (h3 - 0.5) * (isGrand ? 0.056 : 0.076);
  const dxRatio = (h4 - 0.5) * (isGrand ? 0.024 : 0.036);
  const kernRatio = (h5 - 0.5) * (isGrand ? 0.044 : 0.062);

  // Wet-to-dry ink depletion cycle (brush dips fresh every 5 glyphs!)
  const dipPeriod = 5 + (textSeed % 2);
  const phase = brushIndex % dipPeriod;
  const dipCurve = phase === 0 ? 1.00 : (phase === 1 ? 0.94 : (phase === 2 ? 0.89 : (phase === 3 ? 0.84 : (phase === 4 ? 0.81 : 0.96))));
  const inkLoad = Math.max(0.76, Math.min(1.0, dipCurve + (h1 - 0.5) * 0.05));

  return { scale, tilt, dxRatio, dyRatio, kernRatio, inkLoad };
}

// Build or fetch a 2x supersampled Hanji hand-brushed calligraphy sprite
function _inkGetBrushedSprite(text, renderFs, fontWeight, fontRole, inkColor, letterSpacing, night) {
  const qFs = renderFs < 24 ? Math.round(renderFs * 2) / 2 : Math.round(renderFs);
  const qLs = Math.round((letterSpacing || 0) * 4) / 4;
  const key = `${text}|${qFs}|${fontWeight}|${fontRole}|${inkColor}|${qLs}|${night ? 1 : 0}`;
  const hit = _INK_STAMP_CACHE.get(key);
  if (hit) {
    // Refresh LRU recency
    _INK_STAMP_CACHE.delete(key);
    _INK_STAMP_CACHE.set(key, hit);
    return hit;
  }

  if (typeof document === 'undefined') return null;
  const isGrand = fontRole === 'grand';
  const stack = _inkFontStack(fontRole);
  const chars = Array.from(text);
  const textSeed = _inkTextHash(text);

  // Supersampling ratio for silky edge bleed & dry-brush tooth
  const ss = qFs <= 40 ? 2 : 1.5;
  const pad = Math.ceil(qFs * 0.42) + 4;

  // Measure per-glyph layout
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = `${fontWeight} ${qFs}px ${stack}`;
  const layout = [];
  let cursorX = 0;
  let brushIdx = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const baseW = probe.measureText(ch).width;
    if (ch === ' ') {
      cursorX += baseW + qLs * 0.72;
      continue;
    }
    const kin = _inkGlyphKinetics(ch, i, textSeed, isGrand, brushIdx++);
    const adv = baseW * (0.96 + 0.04 * kin.scale) + qLs + kin.kernRatio * qFs;
    layout.push({
      ch,
      cx: cursorX + baseW * 0.5 + kin.dxRatio * qFs,
      cy: kin.dyRatio * qFs,
      kin,
    });
    cursorX += adv;
  }
  const totalW = Math.max(4, cursorX - (chars.length > 0 ? qLs : 0));
  const logicalW = Math.ceil(totalW + pad * 2);
  const logicalH = Math.ceil(qFs * 1.55 + pad * 2);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(logicalW * ss));
  canvas.height = Math.max(2, Math.round(logicalH * ss));
  const g = canvas.getContext('2d');
  g.scale(ss, ss);
  g.font = `${fontWeight} ${qFs}px ${stack}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const originX = pad;
  const originY = logicalH * 0.5;

  // 1. Subtle Hanji capillary wet-ink micro-bleed (softens razor-sharp vector glyph outlines!)
  const bleedR = Math.max(0.24, Math.min(0.68, qFs * 0.024));
  const bleedOffsets = [
    [-bleedR, 0],
    [bleedR, 0],
    [0, bleedR * 0.82],
  ];
  g.fillStyle = inkColor;
  for (let b = 0; b < bleedOffsets.length; b++) {
    const [bx, by] = bleedOffsets[b];
    for (let i = 0; i < layout.length; i++) {
      const it = layout[i];
      g.save();
      g.globalAlpha = 0.14 * it.kin.inkLoad;
      g.translate(originX + it.cx + bx, originY + it.cy + by);
      g.rotate(it.kin.tilt);
      g.scale(it.kin.scale, it.kin.scale);
      g.fillText(it.ch, 0, 0);
      g.restore();
    }
  }

  // 2. Primary hand-brushed glyph strokes with ink-depletion cadence
  for (let i = 0; i < layout.length; i++) {
    const it = layout[i];
    g.save();
    g.globalAlpha = it.kin.inkLoad;
    g.translate(originX + it.cx, originY + it.cy);
    g.rotate(it.kin.tilt);
    g.scale(it.kin.scale, it.kin.scale);
    g.fillText(it.ch, 0, 0);
    g.restore();
  }

  // 3. Dry-brush (feibai 飛白) Xuan-paper mulberry tooth breakthrough (skip tiny micro text < 9px)
  const tile = qFs >= 9 ? _inkGetFeibaiTile() : null;
  if (tile) {
    const pat = g.createPattern(tile, 'repeat');
    if (pat) {
      g.save();
      g.globalCompositeOperation = 'destination-out';
      g.globalAlpha = night ? 0.11 : (isGrand ? 0.14 : 0.18);
      g.translate(-(textSeed % 97), -((textSeed * 7) % 89));
      g.fillStyle = pat;
      g.fillRect(textSeed % 97, (textSeed * 7) % 89, logicalW, logicalH);
      g.restore();
    }
  }

  const entry = {
    canvas,
    logicalW,
    logicalH,
    totalW,
    pad,
    renderFs: qFs,
    centerY: originY,
  };
  _INK_STAMP_CACHE.set(key, entry);
  if (_INK_STAMP_CACHE.size > _INK_STAMP_MAX) {
    const oldest = _INK_STAMP_CACHE.keys().next().value;
    _INK_STAMP_CACHE.delete(oldest);
  }
  return entry;
}

// Helper: draw brushed horizontal text directly (used for soft paper-breath halo pass)
function _inkFillTextSpaced(ctx, text, x, y, align, letterSpacing, fontSize = 14, isGrand = false) {
  const chars = Array.from(text);
  const n = chars.length;
  if (n === 0) return;
  if (n === 1) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const textSeed = _inkTextHash(text);
  const widths = new Float64Array(n);
  let totalW = 0;
  let brushIdx = 0;
  const kins = new Array(n);
  for (let i = 0; i < n; i++) {
    const w = ctx.measureText(chars[i]).width;
    widths[i] = w;
    if (chars[i] !== ' ') {
      kins[i] = _inkGlyphKinetics(chars[i], i, textSeed, isGrand, brushIdx++);
      totalW += w * (0.96 + 0.04 * kins[i].scale) + letterSpacing + kins[i].kernRatio * fontSize;
    } else {
      totalW += w + letterSpacing * 0.72;
    }
  }
  totalW -= letterSpacing;

  let cursor = x;
  if (align === 'center') cursor = x - totalW * 0.5;
  else if (align === 'right' || align === 'end') cursor = x - totalW;

  ctx.textAlign = 'center';
  for (let i = 0; i < n; i++) {
    const w = widths[i];
    if (chars[i] !== ' ') {
      const k = kins[i];
      ctx.save();
      ctx.translate(cursor + w * 0.5 + k.dxRatio * fontSize, y + k.dyRatio * fontSize);
      ctx.rotate(k.tilt);
      ctx.scale(k.scale, k.scale);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
      cursor += w * (0.96 + 0.04 * k.scale) + letterSpacing + k.kernRatio * fontSize;
    } else {
      cursor += w + letterSpacing * 0.72;
    }
  }
}

// 2-Pass Hand-Brushed Hanji Ink-Absorption Calligraphy (ChosunGs / YiSunShin)
// Pass 1: Soft feathered paper breath lifting dark mountain hachures underneath (ZERO strokeText!)
// Pass 2: Cached 2x supersampled organic brush + capillary bleed + feibai sprite soaked into Xuan paper!
export function drawPaperInkText(ctx, text, x, y, {
  fontSize = 14,
  fontWeight = '700',
  fontRole = 'brush',
  color,
  paperTone,
  alpha = 1,
  night = false,
  align = 'center',
  baseline = 'middle',
  softClear = true,
  letterSpacing = 0,
} = {}) {
  if (!text || alpha <= 0.005 || fontSize < 1) return;

  const inkColor = color ?? (night ? 'rgba(224, 234, 230, 0.92)' : 'rgba(24, 20, 15, 0.92)');
  const rawPaperTone = paperTone ?? (night ? 'rgba(15, 22, 25, 0.58)' : 'rgba(243, 236, 220, 0.58)');
  const isGrand = fontRole === 'grand';
  const stack = _inkFontStack(fontRole);
  // ChosunGs & YiSunShin are single-weight authentic calligraphy faces; normalize to 400 to avoid fake browser faux-bold bloat!
  const cleanWeight = (fontRole === 'grand' || fontRole === 'brush') ? '400' : fontWeight;

  ctx.save();
  const baseAlpha = ctx.globalAlpha * alpha;
  ctx.font = `${cleanWeight} ${fontSize}px ${stack}`;
  ctx.textBaseline = baseline;

  // Compute middle-aligned anchor Y for sprite placement
  let midY = y;
  if (baseline === 'bottom' || baseline === 'alphabetic') midY = y - fontSize * 0.50;
  else if (baseline === 'top' || baseline === 'hanging') midY = y + fontSize * 0.50;

  // Pass 1: Soft feathered paper breath lifting dark mountain hatching underneath (ZERO strokeText!)
  if (softClear) {
    const breath = _inkParseBreathColor(rawPaperTone, night);
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = breath.solid;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = breath.solid;

    ctx.shadowBlur = Math.max(4, fontSize * 0.56);
    ctx.globalAlpha = baseAlpha * Math.min(0.68, breath.alpha * 1.20);
    ctx.textBaseline = 'middle';
    _inkFillTextSpaced(ctx, text, x, midY, align, letterSpacing, fontSize, isGrand);

    if (fontSize >= 7.5) {
      ctx.shadowBlur = Math.max(2.4, fontSize * 0.28);
      ctx.globalAlpha = baseAlpha * Math.min(0.62, breath.alpha * 0.86);
      _inkFillTextSpaced(ctx, text, x, midY, align, letterSpacing, fontSize, isGrand);
    }
  }

  // Pass 2: Hand-brushed capillary-bleed & feibai calligraphy stamp soaked into Xuan paper!
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = night ? 'source-over' : 'multiply';
  ctx.globalAlpha = baseAlpha;

  // Cap cached sprite render size at 88px & scale smoothly above 88px for 60fps zoom!
  const renderFs = Math.min(88, fontSize);
  const scaleFactor = fontSize / renderFs;
  const scaledLs = letterSpacing / scaleFactor;
  const sprite = _inkGetBrushedSprite(text, renderFs, cleanWeight, fontRole, inkColor, scaledLs, night);

  if (sprite) {
    const drawScale = fontSize / sprite.renderFs;
    const drawW = sprite.logicalW * drawScale;
    const drawH = sprite.logicalH * drawScale;
    const textDrawW = sprite.totalW * drawScale;
    const padDraw = sprite.pad * drawScale;

    let leftX = x - padDraw;
    if (align === 'center') leftX = x - textDrawW * 0.5 - padDraw;
    else if (align === 'right' || align === 'end') leftX = x - textDrawW - padDraw;

    const topY = midY - sprite.centerY * drawScale;
    ctx.drawImage(sprite.canvas, leftX, topY, drawW, drawH);
  } else {
    ctx.fillStyle = inkColor;
    ctx.textBaseline = 'middle';
    _inkFillTextSpaced(ctx, text, x, midY, align, letterSpacing, fontSize, isGrand);
  }

  ctx.restore();
}

// Curved & Vertical East Asian Hand-Brushed Topography Calligraphy Label
// Authentic traditional 세로쓰기 & curved mountain/river calligraphy with per-glyph
// wrist tilt, 입필 scale, organic column breath, ink-depletion cadence, and wet micro-bleed!
export function drawCurvedCalligraphyLabel(ctx, screenPts, text, {
  fontSize = 15,
  fontWeight = '400',
  fontRole = 'grand',
  color,
  paperTone,
  halo,
  alpha = 1,
  night = false,
  letterSpacing = 6,
  vertical = false,
  softClear = true,
} = {}) {
  if (!text || !screenPts || screenPts.length === 0 || alpha <= 0.005 || fontSize < 1) return;

  const inkColor = color ?? (night ? 'rgba(220, 230, 226, 0.90)' : 'rgba(28, 24, 19, 0.88)');
  const rawPaperTone = paperTone ?? halo ?? (night ? 'rgba(15, 22, 25, 0.58)' : 'rgba(243, 236, 220, 0.58)');
  const isGrand = fontRole === 'grand';
  const stack = _inkFontStack(fontRole);
  const cleanWeight = (fontRole === 'grand' || fontRole === 'brush') ? '400' : fontWeight;
  const chars = Array.from(text);
  const textSeed = _inkTextHash(text);

  ctx.save();
  const baseAlpha = ctx.globalAlpha * alpha;
  ctx.font = `${cleanWeight} ${fontSize}px ${stack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Compute glyph positions [{ ch, x, y, ang, kin }]
  const glyphs = [];

  if (vertical || screenPts.length === 1) {
    // Traditional upright East Asian vertical calligraphy column (세로쓰기)
    const step = fontSize * 1.06 + letterSpacing * 0.36;
    const weights = chars.map((ch) => (ch === ' ' ? step * 0.42 : step));
    const span = weights.reduce((a, b) => a + b, 0) - step;

    if (screenPts.length === 1) {
      const [cx, cy] = screenPts[0];
      let cursor = cy - span * 0.5;
      let bIdx = 0;
      for (let i = 0; i < chars.length; i++) {
        if (chars[i] !== ' ') {
          const kin = _inkGlyphKinetics(chars[i], i, textSeed, isGrand, bIdx++);
          glyphs.push({
            ch: chars[i],
            x: cx + kin.dxRatio * fontSize * 1.35,
            y: cursor + kin.dyRatio * fontSize * 0.85,
            ang: kin.tilt,
            kin,
          });
        }
        cursor += weights[i];
      }
    } else {
      const curve = catmullRomScreen(screenPts, 14, false);
      // Ensure top-to-bottom reading direction
      if (curve[curve.length - 1][1] < curve[0][1]) curve.reverse();
      const cum = new Float64Array(curve.length);
      for (let i = 1; i < curve.length; i++) {
        cum[i] = cum[i - 1] + Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]);
      }
      const totalLen = cum[curve.length - 1];
      const sampleXY = (d) => {
        if (totalLen < 1e-3) return curve[0];
        if (d <= 0) {
          const dx = curve[1][0] - curve[0][0];
          const dy = curve[1][1] - curve[0][1];
          const sl = Math.max(1e-4, Math.hypot(dx, dy));
          return [curve[0][0] + (dx / sl) * d, curve[0][1] + (dy / sl) * d];
        }
        if (d >= totalLen) {
          const k = curve.length - 1;
          const dx = curve[k][0] - curve[k - 1][0];
          const dy = curve[k][1] - curve[k - 1][1];
          const sl = Math.max(1e-4, Math.hypot(dx, dy));
          const extra = d - totalLen;
          return [curve[k][0] + (dx / sl) * extra, curve[k][1] + (dy / sl) * extra];
        }
        let lo = 0, hi = curve.length - 1;
        while (lo < hi - 1) {
          const mid = (lo + hi) >> 1;
          if (cum[mid] <= d) lo = mid; else hi = mid;
        }
        const segLen = Math.max(1e-4, cum[hi] - cum[lo]);
        const t = (d - cum[lo]) / segLen;
        return [
          curve[lo][0] + (curve[hi][0] - curve[lo][0]) * t,
          curve[lo][1] + (curve[hi][1] - curve[lo][1]) * t,
        ];
      };

      const scaleStep = totalLen > 20 && span > totalLen * 1.15 ? (totalLen * 1.15) / span : 1.0;
      let distCursor = (totalLen - span * scaleStep) * 0.5;
      let bIdx = 0;
      for (let i = 0; i < chars.length; i++) {
        if (chars[i] !== ' ') {
          const [gx, gy] = sampleXY(distCursor);
          const kin = _inkGlyphKinetics(chars[i], i, textSeed, isGrand, bIdx++);
          glyphs.push({
            ch: chars[i],
            x: gx + kin.dxRatio * fontSize * 1.35,
            y: gy + kin.dyRatio * fontSize * 0.75,
            ang: kin.tilt,
            kin,
          });
        }
        distCursor += weights[i] * scaleStep;
      }
    }
  } else {
    // Smooth curve sampling for curved river / mountain-range calligraphy
    const curve = catmullRomScreen(screenPts, 14, false);
    // Ensure left-to-right readability so text is never upside down!
    if (curve[curve.length - 1][0] < curve[0][0]) curve.reverse();

    const cum = new Float64Array(curve.length);
    for (let i = 1; i < curve.length; i++) {
      cum[i] = cum[i - 1] + Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]);
    }
    const totalLen = cum[curve.length - 1];
    if (totalLen < 12) {
      ctx.restore();
      drawPaperInkText(ctx, text, curve[0][0], curve[0][1], {
        fontSize,
        fontWeight: cleanWeight,
        fontRole,
        color: inkColor,
        paperTone: rawPaperTone,
        alpha,
        night,
        align: 'center',
        baseline: 'middle',
        softClear,
        letterSpacing: Math.max(0, letterSpacing * 0.35),
      });
      return;
    }

    const charWidths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
    const textLen = charWidths.reduce((a, b) => a + b, 0) - letterSpacing;
    const scaleStep = textLen > totalLen * 0.94 ? (totalLen * 0.94) / textLen : 1.0;
    let distCursor = (totalLen - textLen * scaleStep) * 0.5;

    const samplePoint = (d) => {
      const cd = Math.max(0, Math.min(totalLen, d));
      let lo = 0, hi = curve.length - 1;
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= cd) lo = mid; else hi = mid;
      }
      const segLen = Math.max(1e-4, cum[hi] - cum[lo]);
      const t = (cd - cum[lo]) / segLen;
      return [
        curve[lo][0] + (curve[hi][0] - curve[lo][0]) * t,
        curve[lo][1] + (curve[hi][1] - curve[lo][1]) * t,
      ];
    };

    const tanSpan = Math.min(fontSize * 0.48, totalLen * 0.08);
    let bIdx = 0;
    for (let i = 0; i < chars.length; i++) {
      const cw = charWidths[i] * scaleStep;
      const mid = distCursor + cw * 0.5;
      if (chars[i] !== ' ') {
        const [px, py] = samplePoint(mid);
        const [ax, ay] = samplePoint(mid - tanSpan);
        const [bx, by] = samplePoint(mid + tanSpan);
        const rawAng = Math.atan2(by - ay, bx - ax);
        const clampedAng = Math.max(-0.92, Math.min(0.92, rawAng));
        const kin = _inkGlyphKinetics(chars[i], i, textSeed, isGrand, bIdx++);
        const nx = -Math.sin(clampedAng);
        const ny = Math.cos(clampedAng);
        glyphs.push({
          ch: chars[i],
          x: px + nx * (kin.dyRatio * fontSize),
          y: py + ny * (kin.dyRatio * fontSize),
          ang: clampedAng + kin.tilt,
          kin,
        });
      }
      distCursor += cw;
    }
  }

  const drawGlyphPass = (useInkLoad, ox = 0, oy = 0, alphaMul = 1.0) => {
    const startA = ctx.globalAlpha;
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      ctx.save();
      ctx.globalAlpha = startA * alphaMul * (useInkLoad ? g.kin.inkLoad : 1.0);
      ctx.translate(g.x + ox, g.y + oy);
      if (Math.abs(g.ang) > 1e-4) ctx.rotate(g.ang);
      ctx.scale(g.kin.scale, g.kin.scale);
      ctx.fillText(g.ch, 0, 0);
      ctx.restore();
    }
  };

  // Pass 1: Soft feathered paper breath behind ALL glyphs first
  if (softClear) {
    const breath = _inkParseBreathColor(rawPaperTone, night);
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = breath.solid;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = breath.solid;

    ctx.shadowBlur = Math.max(4, fontSize * 0.56);
    ctx.globalAlpha = baseAlpha * Math.min(0.68, breath.alpha * 1.20);
    drawGlyphPass(false);

    if (fontSize >= 8) {
      ctx.shadowBlur = Math.max(2.4, fontSize * 0.28);
      ctx.globalAlpha = baseAlpha * Math.min(0.62, breath.alpha * 0.86);
      drawGlyphPass(false);
    }
  }

  // Pass 2: Hanji capillary wet-ink micro-bleed + organic ink-depleted calligraphy soak!
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = night ? 'source-over' : 'multiply';
  ctx.globalAlpha = baseAlpha;
  ctx.fillStyle = inkColor;

  const bleed = Math.max(0.24, Math.min(0.65, fontSize * 0.022));
  drawGlyphPass(true, -bleed, 0, 0.16);
  drawGlyphPass(true, bleed, bleed * 0.65, 0.16);
  drawGlyphPass(true, 0, 0, 0.96);

  ctx.restore();
}


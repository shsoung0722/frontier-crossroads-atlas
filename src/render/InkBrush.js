// ============================================================================
// Calligraphic Ink Brush & Traditional Cartography Vector Primitives
// ----------------------------------------------------------------------------
// Inspired by LingDong-/shan-shui-inf variable-width normal-extruded strokes,
// Jonathon Roberts / Curtis ink-on-paper absorption typography, and traditional
// East Asian woodblock carving (Dongguk Daejido / Daedongyeojido) + cinnabar
// seal stamps (낙관/주인).
// ============================================================================

const _INK_SERIF_STACK = '"Noto Serif KR", "Gowun Batang", "AppleMyungjo", "Batang", Georgia, serif';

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
    ctx.font = `700 ${fs}px ${_INK_SERIF_STACK}`;
    const off = size * 0.19;
    ctx.fillText(chars[0],  off, -off * 0.95);
    ctx.fillText(chars[1],  off,  off * 1.05);
    ctx.fillText(chars[2], -off, -off * 0.95);
    ctx.fillText(chars[3], -off,  off * 1.05);
  } else if (chars.length === 2) {
    // Vertical 2-char seal
    const fs = Math.round(size * 0.38);
    ctx.font = `700 ${fs}px ${_INK_SERIF_STACK}`;
    ctx.fillText(chars[0], 0, -size * 0.19);
    ctx.fillText(chars[1], 0,  size * 0.21);
  } else {
    const fs = Math.round(size * 0.42);
    ctx.font = `700 ${fs}px ${_INK_SERIF_STACK}`;
    ctx.fillText(chars.slice(0, 2).join(''), 0, 1);
  }
  ctx.restore();
}

// Helper: draw a single text string (with optional custom letterSpacing) using current ctx fill/shadow state
function _inkFillTextSpaced(ctx, text, x, y, align, letterSpacing) {
  if (!letterSpacing || letterSpacing <= 0.05) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const chars = Array.from(text);
  const n = chars.length;
  if (n <= 1) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const widths = new Float64Array(n);
  let totalW = 0;
  for (let i = 0; i < n; i++) {
    const w = ctx.measureText(chars[i]).width;
    widths[i] = w;
    totalW += w;
  }
  totalW += letterSpacing * (n - 1);

  let cursor = x;
  if (align === 'center') cursor = x - totalW * 0.5;
  else if (align === 'right' || align === 'end') cursor = x - totalW;

  ctx.textAlign = 'center';
  for (let i = 0; i < n; i++) {
    const w = widths[i];
    if (chars[i] !== ' ') {
      ctx.fillText(chars[i], cursor + w * 0.5, y);
    }
    cursor += w + letterSpacing;
  }
}

// 2-Pass Jonathon Roberts / Curtis Woodblock Ink-Absorption Typography
// ZERO hard digital strokeText sticker outlines — paper grain breathes through ink!
export function drawPaperInkText(ctx, text, x, y, {
  fontSize = 14,
  fontWeight = '700',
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

  ctx.save();
  const baseAlpha = ctx.globalAlpha * alpha;
  ctx.font = `${fontWeight} ${fontSize}px ${_INK_SERIF_STACK}`;
  ctx.textBaseline = baseline;

  // Pass 1: Soft feathered paper breath lifting dark mountain hatching underneath (ZERO strokeText!)
  if (softClear) {
    const breath = _inkParseBreathColor(rawPaperTone, night);
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = breath.solid;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = breath.solid;

    // Wide cloud-soft paper breath
    ctx.shadowBlur = Math.max(4, fontSize * 0.58);
    ctx.globalAlpha = baseAlpha * Math.min(0.68, breath.alpha * 1.22);
    _inkFillTextSpaced(ctx, text, x, y, align, letterSpacing);

    // Subtle closer feathered breath to lift dense black mountain crevices right behind strokes
    if (fontSize >= 7.5) {
      ctx.shadowBlur = Math.max(2.4, fontSize * 0.28);
      ctx.globalAlpha = baseAlpha * Math.min(0.62, breath.alpha * 0.88);
      _inkFillTextSpaced(ctx, text, x, y, align, letterSpacing);
    }
  }

  // Pass 2: Sumi-e woodblock ink soaked into Xuan paper (multiply in light modes)
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = night ? 'source-over' : 'multiply';
  ctx.globalAlpha = baseAlpha;
  ctx.fillStyle = inkColor;
  _inkFillTextSpaced(ctx, text, x, y, align, letterSpacing);

  ctx.restore();
}

// Curved & Vertical East Asian Woodblock Topography Calligraphy Label
// Uses the same 2-pass feathered paper breath + multiply ink soak (no sticker halo!)
export function drawCurvedCalligraphyLabel(ctx, screenPts, text, {
  fontSize = 15,
  fontWeight = '700',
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
  const chars = Array.from(text);

  ctx.save();
  const baseAlpha = ctx.globalAlpha * alpha;
  ctx.font = `${fontWeight} ${fontSize}px ${_INK_SERIF_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Compute glyph positions [{ ch, x, y, ang }]
  const glyphs = [];

  if (vertical || screenPts.length === 1) {
    // Traditional upright East Asian vertical column (세로쓰기)
    const step = fontSize + letterSpacing * 0.42;
    const weights = chars.map((ch) => (ch === ' ' ? step * 0.45 : step));
    const span = weights.reduce((a, b) => a + b, 0) - step;

    if (screenPts.length === 1) {
      const [cx, cy] = screenPts[0];
      let cursor = cy - span * 0.5;
      for (let i = 0; i < chars.length; i++) {
        if (chars[i] !== ' ') {
          glyphs.push({ ch: chars[i], x: cx, y: cursor, ang: 0 });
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
      for (let i = 0; i < chars.length; i++) {
        if (chars[i] !== ' ') {
          const [gx, gy] = sampleXY(distCursor);
          glyphs.push({ ch: chars[i], x: gx, y: gy, ang: 0 });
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
        fontWeight,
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
    for (let i = 0; i < chars.length; i++) {
      const cw = charWidths[i] * scaleStep;
      const mid = distCursor + cw * 0.5;
      if (chars[i] !== ' ') {
        const [px, py] = samplePoint(mid);
        const [ax, ay] = samplePoint(mid - tanSpan);
        const [bx, by] = samplePoint(mid + tanSpan);
        const rawAng = Math.atan2(by - ay, bx - ax);
        const ang = Math.max(-0.92, Math.min(0.92, rawAng));
        glyphs.push({ ch: chars[i], x: px, y: py, ang });
      }
      distCursor += cw;
    }
  }

  const drawGlyphPass = () => {
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      if (Math.abs(g.ang) < 1e-3) {
        ctx.fillText(g.ch, g.x, g.y);
      } else {
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(g.ang);
        ctx.fillText(g.ch, 0, 0);
        ctx.restore();
      }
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

    ctx.shadowBlur = Math.max(4, fontSize * 0.58);
    ctx.globalAlpha = baseAlpha * Math.min(0.68, breath.alpha * 1.22);
    drawGlyphPass();

    if (fontSize >= 8) {
      ctx.shadowBlur = Math.max(2.4, fontSize * 0.28);
      ctx.globalAlpha = baseAlpha * Math.min(0.62, breath.alpha * 0.88);
      drawGlyphPass();
    }
  }

  // Pass 2: Sumi-e woodblock ink soaked into Xuan paper
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = night ? 'source-over' : 'multiply';
  ctx.globalAlpha = baseAlpha;
  ctx.fillStyle = inkColor;
  drawGlyphPass();

  ctx.restore();
}


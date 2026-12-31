// ============================================================================
// Calligraphic Ink Brush & Traditional Cartography Vector Primitives
// ----------------------------------------------------------------------------
// Inspired by LingDong-/shan-shui-inf variable-width normal-extruded strokes,
// Here Dragons Abound path labels, and traditional East Asian cinnabar seal
// stamps (낙관/주인) + brushed territorial borders.
// ============================================================================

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

// Organic brush-wobbled stroke along screen points (avoids mechanical CAD lines!)
export function strokeHandInked(ctx, pts, {
  width = 1.6,
  color = 'rgba(34,30,26,0.75)',
  dash = null,
  wobble = 0.85,
  closed = false,
  seed = 17,
} = {}) {
  if (!pts || pts.length < 2) return;
  const smooth = catmullRomScreen(pts, 7, closed);
  ctx.save();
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

// Traditional square Cinnabar Seal Stamp (주인 / 낙관) with organic weathered edges!
export function drawCinnabarSeal(ctx, x, y, text, size = 24, night = false, seed = 42) {
  const half = size * 0.5;
  ctx.save();
  ctx.translate(x, y);
  // Subtle organic tilt (-1.5 to +1.5 deg) like hand-stamped stone seal!
  const tilt = (hash2(seed, 7, 1) - 0.5) * 0.05;
  ctx.rotate(tilt);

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
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  ctx.roundRect(-half + pad, -half + pad, size - pad * 2, size - pad * 2, Math.max(1, r - 1));
  ctx.stroke();

  ctx.globalAlpha = 0.94;
  ctx.fillStyle = sealRed;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = Array.from(text || '');
  if (chars.length === 4) {
    // Classic 2x2 seal layout (top-right -> bottom-right -> top-left -> bottom-left)
    const fs = Math.round(size * 0.34);
    ctx.font = `700 ${fs}px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
    const off = size * 0.19;
    ctx.fillText(chars[0],  off, -off * 0.95);
    ctx.fillText(chars[1],  off,  off * 1.05);
    ctx.fillText(chars[2], -off, -off * 0.95);
    ctx.fillText(chars[3], -off,  off * 1.05);
  } else if (chars.length === 2) {
    // Vertical 2-char seal
    const fs = Math.round(size * 0.38);
    ctx.font = `700 ${fs}px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
    ctx.fillText(chars[0], 0, -size * 0.19);
    ctx.fillText(chars[1], 0,  size * 0.21);
  } else {
    const fs = Math.round(size * 0.42);
    ctx.font = `700 ${fs}px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
    ctx.fillText(chars.slice(0, 2).join(''), 0, 1);
  }
  ctx.restore();
}

// Curved calligraphy path label (Here Dragons Abound path-label method!)
export function drawCurvedCalligraphyLabel(ctx, screenPts, text, {
  fontSize = 15,
  fontWeight = '600',
  color = 'rgba(38,34,29,0.82)',
  halo = 'rgba(242,233,214,0.78)',
  letterSpacing = 6,
  vertical = false,
} = {}) {
  if (!text || !screenPts || screenPts.length === 0) return;
  const chars = Array.from(text);
  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px "Noto Serif KR", "Gowun Batang", "AppleMyungjo", "Batang", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3.2, fontSize * 0.24);
  ctx.strokeStyle = halo;
  ctx.fillStyle = color;

  if (vertical || screenPts.length === 1) {
    // Traditional vertical East Asian topographic column (세로쓰기)
    const [cx, cy] = screenPts.length === 1
      ? screenPts[0]
      : screenPts[Math.floor(screenPts.length / 2)];
    const step = fontSize + letterSpacing * 0.45;
    const startY = cy - ((chars.length - 1) * step) * 0.5;
    chars.forEach((ch, idx) => {
      const y = startY + idx * step;
      ctx.strokeText(ch, cx, y);
      ctx.fillText(ch, cx, y);
    });
    ctx.restore();
    return;
  }

  // Smooth curve sampling for curved river / mountain-range calligraphy
  const curve = catmullRomScreen(screenPts, 14, false);
  // Ensure left-to-right readability so text is never upside down!
  if (curve[curve.length - 1][0] < curve[0][0]) curve.reverse();

  const cum = [0];
  for (let i = 1; i < curve.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]));
  }
  const totalLen = cum[cum.length - 1];
  if (totalLen < 12) {
    ctx.strokeText(text, curve[0][0], curve[0][1]);
    ctx.fillText(text, curve[0][0], curve[0][1]);
    ctx.restore();
    return;
  }

  const charWidths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
  const textLen = charWidths.reduce((a, b) => a + b, 0) - letterSpacing;
  const scaleStep = textLen > totalLen * 0.92 ? (totalLen * 0.92) / textLen : 1.0;
  let distCursor = (totalLen - textLen * scaleStep) * 0.5;

  const sampleAt = (d) => {
    const cd = Math.max(0, Math.min(totalLen, d));
    let lo = 0, hi = cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= cd) lo = mid; else hi = mid;
    }
    const segLen = Math.max(1e-4, cum[hi] - cum[lo]);
    const t = (cd - cum[lo]) / segLen;
    const x = curve[lo][0] + (curve[hi][0] - curve[lo][0]) * t;
    const y = curve[lo][1] + (curve[hi][1] - curve[lo][1]) * t;
    const ang = Math.atan2(curve[hi][1] - curve[lo][1], curve[hi][0] - curve[lo][0]);
    return { x, y, ang };
  };

  for (let i = 0; i < chars.length; i++) {
    const cw = charWidths[i] * scaleStep;
    const mid = distCursor + cw * 0.5;
    const pt = sampleAt(mid);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    // Keep slight subtle tangent rotation (clamped to readable angles)
    const ang = Math.max(-0.95, Math.min(0.95, pt.ang));
    ctx.rotate(ang);
    ctx.strokeText(chars[i], 0, 0);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
    distCursor += cw;
  }
  ctx.restore();
}

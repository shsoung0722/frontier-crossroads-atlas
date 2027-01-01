// ============================================================================
// Dongguk Daejido / Daedongyeojido Pictorial Woodblock Settlement Vignettes
// ----------------------------------------------------------------------------
// Renders all 16 settlement, bridge, and topographic landmark archetypes as
// authentic hand-brushed East Asian woodblock architectural miniatures scaled
// strictly in world-space km units (ZERO digital boxes, circles, or diamonds!).
// ============================================================================

import { makeRng, hash2, strokeBrushLine } from './InkBrush.js';

const _WV_VALID_TYPES = new Set([
  'capital', 'garrison', 'citadel', 'mountain', 'gate', 'confluence',
  'market', 'town', 'relay', 'port', 'village', 'dunjeon', 'nomad', 'mine',
  'bridge_stone', 'bridge_wood', 'pass', 'sacred',
]);

function _wvHashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || 'place');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

function _wvResolveType(place) {
  if (!place) return 'village';
  const name = String(place.name || '');
  const kind = String(place.kindLabel || '');
  const raw = typeof place.vignette === 'string' ? place.vignette.trim().toLowerCase() : '';
  if ((name.includes('역참') || kind.includes('역참')) && raw !== 'garrison') return 'relay';
  if (_WV_VALID_TYPES.has(raw)) return raw;

  const cat = String(place.cat || '').toLowerCase();
  const pt = String(place.planType || '').toLowerCase();

  if (cat === 'bridge') {
    if ((name.includes('목교') || name.includes('부교')) && !name.includes('석교')) {
      return 'bridge_wood';
    }
    return 'bridge_stone';
  }
  if (cat === 'terrain' || cat === 'landmark') return 'pass';

  if (pt === 'capital') return 'capital';
  if (pt === 'garrison' || pt === 'riverfort') return 'garrison';
  if (pt === 'citadel' || pt === 'satellite' || pt === 'fort') return 'citadel';
  if (pt === 'mountain' || pt === 'mountainfort') return 'mountain';
  if (pt === 'gate') return 'gate';
  if (pt === 'confluence') return 'confluence';
  if (pt === 'market') return 'market';
  if (pt === 'port' || pt === 'saltport') return 'port';
  if (pt === 'mine') return 'mine';
  if (pt === 'exile') return 'village';
  if (pt === 'camp') {
    if (place.zone === 'Z' || name.includes('초원') || name.includes('유목')) return 'nomad';
    return 'town';
  }
  if (pt === 'village') {
    if (name.includes('둔전')) return 'dunjeon';
    return 'village';
  }

  if (cat === 'fortress') return 'garrison';
  if (cat === 'city') return 'citadel';
  if (cat === 'town') {
    if (name.includes('둔전')) return 'dunjeon';
    if (name.includes('포구') || name.includes('나루')) return 'port';
    if (name.includes('장시') || name.includes('마시')) return 'market';
    if (name.includes('관문') || name.includes('관소')) return 'gate';
    return 'town';
  }
  return 'village';
}

function _wvPalette({ night = false, pureInk = false, freeze = false }) {
  if (night) {
    return {
      ink: 'rgba(218, 229, 225, 0.90)',
      inkMid: 'rgba(172, 192, 188, 0.68)',
      inkSoft: 'rgba(142, 166, 164, 0.44)',
      roofWash: 'rgba(156, 184, 182, 0.24)',
      warmWash: 'rgba(202, 182, 140, 0.22)',
      wallWash: 'rgba(164, 180, 178, 0.16)',
      cinnabar: 'rgba(220, 96, 78, 0.90)',
      cinnabarSoft: 'rgba(220, 96, 78, 0.16)',
      waterInk: 'rgba(132, 190, 206, 0.56)',
      foliage: 'rgba(148, 188, 168, 0.56)',
      snowCap: 'rgba(232, 240, 244, 0.34)',
      night: true,
      pureInk,
      freeze,
    };
  }
  if (pureInk) {
    return {
      ink: 'rgba(30, 26, 22, 0.88)',
      inkMid: 'rgba(56, 50, 42, 0.68)',
      inkSoft: 'rgba(78, 70, 60, 0.42)',
      roofWash: 'rgba(58, 53, 46, 0.28)',
      warmWash: 'rgba(84, 76, 66, 0.18)',
      wallWash: 'rgba(76, 70, 62, 0.15)',
      cinnabar: 'rgba(168, 44, 34, 0.80)',
      cinnabarSoft: 'rgba(168, 44, 34, 0.10)',
      waterInk: 'rgba(64, 58, 50, 0.46)',
      foliage: 'rgba(44, 40, 34, 0.58)',
      snowCap: 'rgba(246, 243, 236, 0.28)',
      night: false,
      pureInk: true,
      freeze,
    };
  }
  // Damchae (수묵담채): warm sumi ink + restrained mineral slate/ochre/pine washes
  return {
    ink: 'rgba(32, 27, 22, 0.88)',
    inkMid: 'rgba(60, 52, 42, 0.68)',
    inkSoft: 'rgba(84, 74, 62, 0.42)',
    roofWash: freeze ? 'rgba(92, 108, 118, 0.24)' : 'rgba(52, 68, 72, 0.32)',
    warmWash: freeze ? 'rgba(136, 122, 102, 0.20)' : 'rgba(150, 114, 68, 0.28)',
    wallWash: freeze ? 'rgba(124, 124, 120, 0.18)' : 'rgba(122, 108, 88, 0.20)',
    cinnabar: 'rgba(168, 46, 36, 0.82)',
    cinnabarSoft: 'rgba(168, 46, 36, 0.10)',
    waterInk: freeze ? 'rgba(84, 114, 128, 0.46)' : 'rgba(44, 90, 106, 0.52)',
    foliage: freeze ? 'rgba(68, 84, 78, 0.46)' : 'rgba(46, 76, 56, 0.56)',
    snowCap: 'rgba(248, 247, 242, 0.38)',
    night: false,
    pureInk: false,
    freeze,
  };
}

// ---- Reusable Pictorial Brush Mini-Primitives ----

// Sweeping curved East Asian hip-and-gable tile roof (팔작지붕) with upturned eaves (처마)
function _wvCurvedTileRoof(ctx, cx, cy, w, h, pal, lw, lwFine, seed, {
  doubleTier = false,
  vermilionRidge = false,
  pillars = true,
} = {}) {
  const hw = w * 0.5;
  const ridgeW = w * 0.28;
  const topY = cy - h * 0.55;
  const eaveY = cy + h * 0.22;
  const baseY = cy + h * 0.62;
  const upturn = h * 0.16;

  // Lower timber walls / shadowed facade under eaves
  if (pillars) {
    ctx.fillStyle = pal.wallWash;
    ctx.fillRect(cx - hw * 0.68, eaveY - h * 0.06, w * 0.68, baseY - eaveY + h * 0.06);

    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lwFine;
    ctx.lineCap = 'round';
    ctx.beginPath();
    // Outer posts & subtle base plinth
    ctx.moveTo(cx - hw * 0.64, eaveY);
    ctx.lineTo(cx - hw * 0.64, baseY);
    ctx.moveTo(cx + hw * 0.64, eaveY);
    ctx.lineTo(cx + hw * 0.64, baseY);
    ctx.moveTo(cx - hw * 0.74, baseY);
    ctx.lineTo(cx + hw * 0.74, baseY);
    ctx.stroke();

    // Central arched doorway / timber opening when legible
    if (w >= 9) {
      const dw = w * 0.16;
      const dh = Math.max(1.5, (baseY - eaveY) * 0.72);
      ctx.fillStyle = pal.inkMid;
      ctx.beginPath();
      ctx.moveTo(cx - dw, baseY);
      ctx.lineTo(cx - dw, baseY - dh * 0.55);
      ctx.quadraticCurveTo(cx, baseY - dh * 1.15, cx + dw, baseY - dh * 0.55);
      ctx.lineTo(cx + dw, baseY);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Sweeping concave roof silhouette (팔작 처마 반전)
  const drawTier = (tx, ty, tw, th, isUpper) => {
    const thw = tw * 0.5;
    const rw = tw * (isUpper ? 0.32 : 0.28);
    const rTop = ty - th * 0.52;
    const rEave = ty + th * 0.28;
    const rTip = rEave - th * 0.18;

    ctx.beginPath();
    ctx.moveTo(tx - rw, rTop);
    ctx.lineTo(tx + rw, rTop);
    // Right concave eave sweep
    ctx.quadraticCurveTo(tx + thw * 0.58, rTop + th * 0.62, tx + thw, rTip);
    // Underside eave curve
    ctx.quadraticCurveTo(tx, rEave + th * 0.14, tx - thw, rTip);
    // Left concave eave sweep
    ctx.quadraticCurveTo(tx - thw * 0.58, rTop + th * 0.62, tx - rw, rTop);
    ctx.closePath();
    ctx.fillStyle = pal.roofWash;
    ctx.fill();

    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Vertical tile-rib hairlines (기와골) when zoomed enough
    if (tw >= 14) {
      ctx.strokeStyle = pal.inkSoft;
      ctx.lineWidth = Math.max(0.4, lwFine * 0.8);
      const ribs = tw >= 26 ? 5 : 3;
      ctx.beginPath();
      for (let i = 1; i <= ribs; i++) {
        const f = i / (ribs + 1) - 0.5;
        ctx.moveTo(tx + f * rw * 1.8, rTop + th * 0.12);
        ctx.lineTo(tx + f * tw * 0.84, rEave);
      }
      ctx.stroke();
    }

    // Main roof ridge beam (용마루) with slight upturned finials (치미)
    ctx.strokeStyle = (vermilionRidge && isUpper) ? pal.cinnabar : pal.ink;
    ctx.lineWidth = lw * 1.15;
    ctx.beginPath();
    ctx.moveTo(tx - rw - th * 0.10, rTop - th * 0.08);
    ctx.quadraticCurveTo(tx, rTop + th * 0.06, tx + rw + th * 0.10, rTop - th * 0.08);
    ctx.stroke();

    // Subtle snow frosting on upper ridge in winter damchae mode
    if (pal.freeze && !pal.night && tw >= 10) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = pal.snowCap;
      ctx.lineWidth = Math.max(0.7, lwFine);
      ctx.beginPath();
      ctx.moveTo(tx - rw * 0.9, rTop - th * 0.04);
      ctx.lineTo(tx + rw * 0.9, rTop - th * 0.04);
      ctx.stroke();
      ctx.restore();
    }
  };

  if (doubleTier) {
    // Lower broader overhanging tier + upper grand pavilion tier (이층 성루)
    drawTier(cx, cy + h * 0.06, w, h * 0.62, false);
    // Upper recessed timber clerestory
    ctx.fillStyle = pal.wallWash;
    ctx.fillRect(cx - hw * 0.44, topY - h * 0.22, w * 0.44, h * 0.34);
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lwFine;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.42, topY - h * 0.16);
    ctx.lineTo(cx - hw * 0.42, topY + h * 0.12);
    ctx.moveTo(cx + hw * 0.42, topY - h * 0.16);
    ctx.lineTo(cx + hw * 0.42, topY + h * 0.12);
    ctx.stroke();
    drawTier(cx, topY - h * 0.34, w * 0.72, h * 0.56, true);
  } else {
    drawTier(cx, cy - h * 0.04, w, h * 0.78, true);
  }

  // Ground shadow brush stroke under base
  if (pillars) {
    const wob = (hash2(seed, 3, 1) - 0.5) * lw;
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = lwFine;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.85, baseY + lw * 0.45 + wob * 0.2);
    ctx.quadraticCurveTo(cx, baseY + lw * 0.75, cx + hw * 0.85, baseY + lw * 0.4);
    ctx.stroke();
  }
}

// Traditional Korean thatched cottage (초가집 — graceful flared thatch + straw ribs + veranda shadow)
function _wvThatchedCottage(ctx, cx, cy, w, h, pal, lw, lwFine, seed) {
  const hw = w * 0.5;
  const eaveY = cy + h * 0.14;
  const baseY = cy + h * 0.56;
  const topY = cy - h * 0.46;

  // Clay wall body + shadowed under-eave band (처마 그늘)
  ctx.fillStyle = pal.wallWash;
  ctx.fillRect(cx - hw * 0.68, eaveY - h * 0.04, w * 0.68, baseY - eaveY + h * 0.04);
  ctx.fillStyle = pal.inkSoft;
  ctx.fillRect(cx - hw * 0.68, eaveY - h * 0.02, w * 0.68, Math.max(0.8, (baseY - eaveY) * 0.24));

  // Corner timber posts & earthen plinth line
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lwFine;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - hw * 0.66, eaveY); ctx.lineTo(cx - hw * 0.66, baseY);
  ctx.moveTo(cx + hw * 0.66, eaveY); ctx.lineTo(cx + hw * 0.66, baseY);
  ctx.moveTo(cx - hw * 0.80, baseY); ctx.lineTo(cx + hw * 0.80, baseY);
  if (w >= 11) {
    ctx.moveTo(cx - hw * 0.22, eaveY); ctx.lineTo(cx - hw * 0.22, baseY);
    ctx.moveTo(cx + hw * 0.22, eaveY); ctx.lineTo(cx + hw * 0.22, baseY);
  }
  ctx.stroke();

  // Recessed doorway / lattice window
  if (w >= 7) {
    ctx.fillStyle = pal.inkMid;
    ctx.fillRect(cx - w * 0.08, eaveY + (baseY - eaveY) * 0.26, w * 0.16, (baseY - eaveY) * 0.72);
  }

  // Graceful hipped Korean straw thatch silhouette (부드러운 곡선 초가 지붕 — not a balloon semicircle!)
  const rw = w * 0.24;
  ctx.beginPath();
  ctx.moveTo(cx - rw, topY);
  ctx.quadraticCurveTo(cx, topY - h * 0.06, cx + rw, topY);
  ctx.bezierCurveTo(cx + hw * 0.68, topY + h * 0.08, cx + hw * 0.94, topY + h * 0.44, cx + hw, eaveY);
  ctx.quadraticCurveTo(cx, eaveY + h * 0.11, cx - hw, eaveY);
  ctx.bezierCurveTo(cx - hw * 0.94, topY + h * 0.44, cx - hw * 0.68, topY + h * 0.08, cx - rw, topY);
  ctx.closePath();
  ctx.fillStyle = pal.warmWash;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Delicate diagonal straw-thatch hatch ticks (이엉 결) when legible
  if (w >= 10) {
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = Math.max(0.4, lwFine * 0.78);
    const ribs = w >= 18 ? 5 : 3;
    ctx.beginPath();
    for (let i = 1; i <= ribs; i++) {
      const f = i / (ribs + 1) - 0.5;
      ctx.moveTo(cx + f * rw * 1.6, topY + h * 0.12);
      ctx.lineTo(cx + f * w * 0.82, eaveY - h * 0.02);
    }
    ctx.stroke();
  }

  // Braided straw ridge rope (용마름)
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lwFine * 1.05;
  const wob = (hash2(seed, 5, 2) - 0.5) * h * 0.05;
  ctx.beginPath();
  ctx.moveTo(cx - rw * 1.08, topY + h * 0.08 + wob);
  ctx.quadraticCurveTo(cx, topY - h * 0.02, cx + rw * 1.08, topY + h * 0.08 - wob);
  ctx.stroke();
}

// Domed nomadic felt yurt / ger (천막 / 게르)
function _wvYurtDome(ctx, cx, cy, r, pal, lw, lwFine, seed) {
  const baseY = cy + r * 0.42;
  const waistY = cy - r * 0.04;
  const topY = cy - r * 0.82;

  ctx.beginPath();
  ctx.moveTo(cx - r, baseY);
  ctx.lineTo(cx - r * 0.96, waistY);
  ctx.quadraticCurveTo(cx - r * 0.65, topY, cx, topY - r * 0.08);
  ctx.quadraticCurveTo(cx + r * 0.65, topY, cx + r * 0.96, waistY);
  ctx.lineTo(cx + r, baseY);
  ctx.quadraticCurveTo(cx, baseY + r * 0.16, cx - r, baseY);
  ctx.closePath();
  ctx.fillStyle = pal.warmWash;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw;
  ctx.stroke();

  // Crown smoke-hole ring (투노) & horizontal felt binding rope
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lwFine;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.24, topY + r * 0.02);
  ctx.quadraticCurveTo(cx, topY - r * 0.10, cx + r * 0.24, topY + r * 0.02);
  ctx.moveTo(cx - r * 0.94, waistY + r * 0.06);
  ctx.quadraticCurveTo(cx, waistY + r * 0.22, cx + r * 0.94, waistY + r * 0.06);
  ctx.stroke();

  // Felt doorway flap
  if (r >= 3.2) {
    const dw = r * 0.24;
    ctx.fillStyle = pal.inkMid;
    ctx.beginPath();
    ctx.moveTo(cx - dw, baseY + r * 0.04);
    ctx.lineTo(cx - dw * 0.85, waistY + r * 0.16);
    ctx.lineTo(cx + dw * 0.85, waistY + r * 0.16);
    ctx.lineTo(cx + dw, baseY + r * 0.04);
    ctx.closePath();
    ctx.fill();
  }
}

// Delicate asymmetric sumi-e shan-shui pine (미점준 굽은 소나무 — organic multi-dab canopy!)
function _wvMiniPine(ctx, cx, cy, s, pal, lwFine, seed) {
  const lean = (hash2(seed, 11, 1) - 0.5) * s * 0.68;
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = Math.max(0.55, lwFine * 0.92);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.48);
  ctx.quadraticCurveTo(cx + lean * 0.35, cy + s * 0.05, cx + lean, cy - s * 0.58);
  // Small side bough twig
  ctx.moveTo(cx + lean * 0.55, cy - s * 0.18);
  ctx.lineTo(cx + lean * 0.55 - (lean >= 0 ? s * 0.34 : -s * 0.34), cy - s * 0.36);
  ctx.stroke();

  // Organic clustered pine needle ink-dabs (미점준 — asymmetrical horizontal brush puffs)
  ctx.fillStyle = pal.foliage;
  const tiers = [
    { ox: -0.22, oy: -0.34, rx: 0.48, ry: 0.17 },
    { ox: 0.26, oy: -0.44, rx: 0.44, ry: 0.16 },
    { ox: 0.02, oy: -0.68, rx: 0.54, ry: 0.18 },
    { ox: -0.14, oy: -0.84, rx: 0.34, ry: 0.14 },
  ];
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const jx = (hash2(seed, i, 4) - 0.5) * s * 0.18;
    const jy = (hash2(seed, i, 7) - 0.5) * s * 0.10;
    const fx = cx + lean * (0.55 + i * 0.16) + t.ox * s + jx;
    const fy = cy + t.oy * s + jy;
    ctx.beginPath();
    ctx.ellipse(fx, fy, Math.max(0.75, t.rx * s), Math.max(0.42, t.ry * s), (hash2(seed, i, 9) - 0.5) * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Crescent moored wooden river skiff / sampan (나룻배)
function _wvMiniSampan(ctx, cx, cy, len, ang, pal, lw, lwFine) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  const hl = len * 0.5;
  const hw = len * 0.18;

  // Crescent hull
  ctx.beginPath();
  ctx.moveTo(-hl, -hw * 0.35);
  ctx.quadraticCurveTo(0, hw * 1.15, hl, -hw * 0.35);
  ctx.quadraticCurveTo(0, hw * 0.22, -hl, -hw * 0.35);
  ctx.closePath();
  ctx.fillStyle = pal.warmWash;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = Math.max(0.6, lw * 0.85);
  ctx.stroke();

  // Tiny arched bamboo awning (거룻배 덮개)
  if (len >= 6.5) {
    ctx.beginPath();
    ctx.arc(0, -hw * 0.05, len * 0.16, Math.PI, 0);
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lwFine;
    ctx.stroke();
  }

  // Water ripple stroke beneath hull
  ctx.strokeStyle = pal.waterInk;
  ctx.lineWidth = Math.max(0.45, lwFine * 0.85);
  ctx.beginPath();
  ctx.moveTo(-hl * 0.9, hw * 1.25);
  ctx.quadraticCurveTo(0, hw * 1.6, hl * 0.9, hw * 1.2);
  ctx.stroke();

  ctx.restore();
}

// Brushed water ripple arcs
function _wvWaterRipples(ctx, cx, cy, span, pal, lwFine, count = 3) {
  ctx.strokeStyle = pal.waterInk;
  ctx.lineWidth = Math.max(0.5, lwFine * 0.9);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const oy = cy + i * (span * 0.16);
    const ox = cx + (i % 2 === 0 ? -span * 0.08 : span * 0.10);
    const hw = span * (0.48 - i * 0.08);
    ctx.beginPath();
    ctx.moveTo(ox - hw, oy);
    ctx.quadraticCurveTo(ox - hw * 0.3, oy - span * 0.05, ox, oy);
    ctx.quadraticCurveTo(ox + hw * 0.3, oy + span * 0.05, ox + hw, oy);
    ctx.stroke();
  }
}

// Organic hand-brushed cinnabar Enso circle (주사 원상) for selection / hover
function _wvEnsoRing(ctx, cx, cy, radius, pal, lw, seed, isSelected) {
  const steps = 28;
  const startAng = -Math.PI * 0.72 + (hash2(seed, 31, 1) - 0.5) * 0.4;
  const sweep = isSelected ? Math.PI * 1.94 : Math.PI * 1.78;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startAng + t * sweep;
    const radJitter = 1 + (Math.sin(t * Math.PI * 3 + seed) * 0.035) + (hash2(i, seed, 8) - 0.5) * 0.035;
    pts.push([cx + Math.cos(a) * radius * radJitter, cy + Math.sin(a) * radius * radJitter]);
  }

  if (isSelected) {
    ctx.save();
    ctx.fillStyle = pal.cinnabarSoft;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.94, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  strokeBrushLine(ctx, pts, {
    width: Math.max(1.3, lw * (isSelected ? 1.85 : 1.25)),
    color: pal.cinnabar,
    wobble: Math.max(0.35, radius * 0.045),
    taper: true,
    closed: false,
    seed: seed + 101,
    multiply: !pal.night,
    alpha: isSelected ? 0.90 : 0.54,
    night: pal.night,
  });
}

// Subtle brushed stone battlements along a polyline of control points
function _wvCrenellatedWall(ctx, pts, pal, lw, lwFine, u, seed, { closed = true, fill = true } = {}) {
  const n = pts.length;
  if (n < 2) return;

  if (fill && closed) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = pal.wallWash;
    ctx.fill();
  }

  strokeBrushLine(ctx, pts, {
    width: lw * 1.15,
    color: pal.ink,
    wobble: Math.min(1.2, u * 0.35),
    taper: !closed,
    closed,
    seed,
    multiply: !pal.night,
    night: pal.night,
  });

  // Stepped battlements (여장) when legible
  if (u >= 0.55) {
    const merlonH = Math.max(1.0, Math.min(3.2, u * 0.95));
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = Math.max(0.55, lwFine * 0.95);
    ctx.lineCap = 'butt';
    const segCount = closed ? n : n - 1;
    ctx.beginPath();
    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const count = Math.floor(len / Math.max(3.2, u * 2.4));
      if (count < 1) continue;
      for (let k = 1; k <= count; k++) {
        const t = k / (count + 1);
        const mx = a[0] + (b[0] - a[0]) * t;
        const my = a[1] + (b[1] - a[1]) * t;
        ctx.moveTo(mx, my);
        ctx.lineTo(mx, my - merlonH);
      }
    }
    ctx.stroke();
  }
}

// Tiny fluttering pennant / military banner (군기 / 장시 깃발)
function _wvPennant(ctx, x, y, h, pal, lwFine) {
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = Math.max(0.55, lwFine);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - h);
  ctx.stroke();

  ctx.fillStyle = pal.cinnabar;
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.quadraticCurveTo(x + h * 0.45, y - h * 0.92, x + h * 0.72, y - h * 0.76);
  ctx.quadraticCurveTo(x + h * 0.36, y - h * 0.68, x, y - h * 0.60);
  ctx.closePath();
  ctx.fill();
}

// ---- Individual Architectural Vignette Renderers (All 16 Archetypes) ----

function _wvDrawCapital(ctx, u, pal, lw, lwFine, seed) {
  // Outer curved-corner East Asian imperial city wall (외성)
  const outer = [
    [-12.4 * u, -4.4 * u],
    [-8.6 * u, -7.8 * u],
    [0, -8.6 * u],
    [8.6 * u, -7.8 * u],
    [12.4 * u, -4.4 * u],
    [12.8 * u, 3.8 * u],
    [7.4 * u, 6.8 * u],
    [-7.4 * u, 6.8 * u],
    [-12.8 * u, 3.8 * u],
  ];
  _wvCrenellatedWall(ctx, outer, pal, lw, lwFine, u, seed + 1, { closed: true, fill: true });

  // Inner palace enclosure wall (내성)
  const inner = [
    [-8.4 * u, -3.0 * u],
    [-5.6 * u, -5.4 * u],
    [5.6 * u, -5.4 * u],
    [8.4 * u, -3.0 * u],
    [8.4 * u, 2.8 * u],
    [-8.4 * u, 2.8 * u],
  ];
  strokeBrushLine(ctx, inner, {
    width: lwFine * 1.15,
    color: pal.inkMid,
    wobble: Math.min(0.9, u * 0.28),
    taper: false,
    closed: true,
    seed: seed + 7,
    multiply: !pal.night,
    night: pal.night,
  });

  // Flanking side palace pavilion roofs inside walls
  _wvCurvedTileRoof(ctx, -6.2 * u, -0.6 * u, 5.8 * u, 3.6 * u, pal, lw * 0.82, lwFine, seed + 11, { pillars: false });
  _wvCurvedTileRoof(ctx, 6.2 * u, -0.6 * u, 5.8 * u, 3.6 * u, pal, lw * 0.82, lwFine, seed + 13, { pillars: false });

  // Grand centerpiece 2-tier palace gatehouse (이층 성루)
  _wvCurvedTileRoof(ctx, 0, 1.2 * u, 11.4 * u, 7.6 * u, pal, lw * 1.05, lwFine, seed + 19, {
    doubleTier: true,
    vermilionRidge: !pal.pureInk,
    pillars: true,
  });

  // Subtle cinnabar imperial seal dot in north palace courtyard (damchae & pureInk woodblock touch)
  ctx.fillStyle = pal.cinnabar;
  ctx.beginPath();
  ctx.arc(0, -7.0 * u, Math.max(1.0, Math.min(2.6, u * 0.92)), 0, Math.PI * 2);
  ctx.fill();

  // Flanking guardian courtyard pines
  _wvMiniPine(ctx, -10.4 * u, 5.0 * u, 2.6 * u, pal, lwFine, seed + 23);
  _wvMiniPine(ctx, 10.4 * u, 5.0 * u, 2.6 * u, pal, lwFine, seed + 29);
}

function _wvDrawGarrison(ctx, u, pal, lw, lwFine, seed) {
  // Crenellated military fortress enclosure
  const wall = [
    [-9.6 * u, -3.4 * u],
    [-6.6 * u, -6.0 * u],
    [6.6 * u, -6.0 * u],
    [9.6 * u, -3.4 * u],
    [9.8 * u, 4.4 * u],
    [-9.8 * u, 4.4 * u],
  ];
  _wvCrenellatedWall(ctx, wall, pal, lw, lwFine, u, seed + 3, { closed: true, fill: true });

  // Arched front fort gateway
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, 4.4 * u, Math.max(1.4, 1.6 * u), Math.PI, 0);
  ctx.fill();

  // Central watchtower pavilion (망루)
  _wvCurvedTileRoof(ctx, 0, -1.6 * u, 9.2 * u, 6.2 * u, pal, lw, lwFine, seed + 9, {
    doubleTier: u >= 1.2,
    pillars: true,
  });

  // Small fluttering war banner
  _wvPennant(ctx, 5.8 * u, -3.4 * u, 4.8 * u, pal, lwFine);
}

function _wvDrawCitadel(ctx, u, pal, lw, lwFine, seed) {
  // Stout stone river/border bastion
  const wall = [
    [-7.8 * u, -2.2 * u],
    [-5.0 * u, -5.0 * u],
    [5.0 * u, -5.0 * u],
    [7.8 * u, -2.2 * u],
    [7.6 * u, 3.8 * u],
    [-7.6 * u, 3.8 * u],
  ];
  _wvCrenellatedWall(ctx, wall, pal, lw, lwFine, u, seed + 5, { closed: true, fill: true });

  // Command hall tile roof
  _wvCurvedTileRoof(ctx, -0.8 * u, -0.6 * u, 8.2 * u, 5.0 * u, pal, lw * 0.95, lwFine, seed + 13, { pillars: true });

  // Corner watch turret
  _wvCurvedTileRoof(ctx, 5.6 * u, -3.6 * u, 4.2 * u, 2.8 * u, pal, lw * 0.78, lwFine, seed + 17, { pillars: false });
}

function _wvDrawMountainFort(ctx, u, pal, lw, lwFine, seed) {
  // Broad overlapping classic shan-shui mountain shoulders flanking the fortress
  const leftPeak = [
    [-12.6 * u, 5.2 * u],
    [-8.8 * u, -0.4 * u],
    [-5.6 * u, -4.4 * u],
    [-2.4 * u, -1.6 * u],
  ];
  const rightPeak = [
    [-2.2 * u, -0.8 * u],
    [1.6 * u, -3.4 * u],
    [5.8 * u, -5.6 * u],
    [9.4 * u, -0.8 * u],
    [12.6 * u, 5.0 * u],
  ];
  // Soft sumi-e mountain silhouette wash
  ctx.beginPath();
  ctx.moveTo(-12.6 * u, 5.2 * u);
  ctx.lineTo(-5.6 * u, -4.4 * u);
  ctx.lineTo(-1.2 * u, -1.2 * u);
  ctx.lineTo(5.8 * u, -5.6 * u);
  ctx.lineTo(12.6 * u, 5.0 * u);
  ctx.closePath();
  ctx.fillStyle = pal.wallWash;
  ctx.fill();

  strokeBrushLine(ctx, leftPeak, {
    width: lw * 0.95,
    color: pal.inkMid,
    wobble: Math.min(0.9, u * 0.30),
    taper: true,
    seed: seed + 1,
    multiply: !pal.night,
    night: pal.night,
  });
  strokeBrushLine(ctx, rightPeak, {
    width: lw * 1.05,
    color: pal.ink,
    wobble: Math.min(0.9, u * 0.30),
    taper: true,
    seed: seed + 2,
    multiply: !pal.night,
    night: pal.night,
  });

  // Dry-brush slope hatching strokes (준법)
  ctx.strokeStyle = pal.inkSoft;
  ctx.lineWidth = lwFine;
  ctx.beginPath();
  ctx.moveTo(-5.6 * u, -2.4 * u); ctx.lineTo(-9.0 * u, 3.8 * u);
  ctx.moveTo(-4.4 * u, -1.2 * u); ctx.lineTo(-6.6 * u, 3.6 * u);
  ctx.moveTo(5.6 * u, -3.4 * u); ctx.lineTo(9.2 * u, 3.8 * u);
  ctx.moveTo(4.0 * u, -2.0 * u); ctx.lineTo(6.6 * u, 3.6 * u);
  ctx.stroke();

  // Sinuous mountain fortress stone wall embracing the ridge saddle (산성 성벽)
  const ridgeWall = [
    [-9.0 * u, 3.4 * u],
    [-5.0 * u, 0.2 * u],
    [0.0, 1.4 * u],
    [5.2 * u, -0.4 * u],
    [9.2 * u, 3.4 * u],
  ];
  _wvCrenellatedWall(ctx, ridgeWall, pal, lw * 1.05, lwFine, u, seed + 8, { closed: false, fill: false });

  // Perched lookout pavilion on saddle crest (산성 망루)
  _wvCurvedTileRoof(ctx, 0.0, -1.8 * u, 7.6 * u, 4.6 * u, pal, lw * 0.95, lwFine, seed + 15, { pillars: true });

  // Gnarled cliff pines
  _wvMiniPine(ctx, -8.4 * u, 4.4 * u, 2.2 * u, pal, lwFine, seed + 21);
  _wvMiniPine(ctx, 8.6 * u, 4.2 * u, 2.2 * u, pal, lwFine, seed + 22);
}

function _wvDrawGate(ctx, u, pal, lw, lwFine, seed) {
  // Twin dramatic cliff buttresses pinching the canyon pass (협곡 절벽)
  const leftCliff = [
    [-11.8 * u, 5.2 * u],
    [-10.2 * u, -4.4 * u],
    [-6.2 * u, -5.8 * u],
    [-4.6 * u, 3.8 * u],
  ];
  const rightCliff = [
    [4.6 * u, 3.8 * u],
    [6.2 * u, -5.8 * u],
    [10.2 * u, -4.4 * u],
    [11.8 * u, 5.2 * u],
  ];
  for (const [idx, cliff] of [leftCliff, rightCliff].entries()) {
    ctx.beginPath();
    cliff.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = pal.wallWash;
    ctx.fill();
    strokeBrushLine(ctx, cliff, {
      width: lw * 1.1,
      color: pal.ink,
      wobble: Math.min(1.0, u * 0.35),
      taper: true,
      seed: seed + 4 + idx,
      multiply: !pal.night,
      night: pal.night,
    });
  }

  // Heavy hand-brushed stone masonry gate wall bridging the pass
  const gateWall = [
    [-5.0 * u, 4.6 * u],
    [-5.0 * u, -0.6 * u],
    [5.0 * u, -0.6 * u],
    [5.0 * u, 4.6 * u],
  ];
  ctx.beginPath();
  gateWall.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = pal.wallWash;
  ctx.fill();
  strokeBrushLine(ctx, gateWall, {
    width: lw,
    color: pal.ink,
    wobble: Math.min(0.65, u * 0.22),
    taper: false,
    closed: true,
    seed: seed + 12,
    multiply: !pal.night,
    night: pal.night,
  });

  // Dark arched gate portal (홍예 관문)
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.moveTo(-2.1 * u, 4.6 * u);
  ctx.lineTo(-2.1 * u, 1.8 * u);
  ctx.arc(0, 1.8 * u, 2.1 * u, Math.PI, 0);
  ctx.lineTo(2.1 * u, 4.6 * u);
  ctx.closePath();
  ctx.fill();

  // Overhanging gatehouse roof straddling the cliffs
  _wvCurvedTileRoof(ctx, 0, -2.4 * u, 11.2 * u, 5.6 * u, pal, lw, lwFine, seed + 19, { pillars: false });

  // Faint winding road dash threading through the archway
  ctx.strokeStyle = pal.inkSoft;
  ctx.lineWidth = lwFine;
  ctx.beginPath();
  ctx.moveTo(0, 4.6 * u);
  ctx.quadraticCurveTo(0.8 * u, 6.4 * u, -0.6 * u, 8.0 * u);
  ctx.stroke();
}

function _wvDrawConfluence(ctx, u, pal, lw, lwFine, seed) {
  // Curved riverbank ink edge
  strokeBrushLine(ctx, [
    [-11.2 * u, 2.0 * u],
    [-4.0 * u, 1.2 * u],
    [3.8 * u, 2.2 * u],
    [11.0 * u, 1.0 * u],
  ], {
    width: lw * 0.9,
    color: pal.inkMid,
    wobble: Math.min(0.8, u * 0.28),
    taper: true,
    seed: seed + 2,
    multiply: !pal.night,
    night: pal.night,
  });

  // 4 stepped riverside merchant tile houses (합수 나루 상가)
  _wvCurvedTileRoof(ctx, -6.2 * u, -2.4 * u, 6.2 * u, 3.8 * u, pal, lw * 0.88, lwFine, seed + 5, { pillars: true });
  _wvCurvedTileRoof(ctx, -0.2 * u, -3.6 * u, 7.6 * u, 4.6 * u, pal, lw, lwFine, seed + 6, { pillars: true });
  _wvCurvedTileRoof(ctx, 6.0 * u, -2.0 * u, 6.0 * u, 3.6 * u, pal, lw * 0.85, lwFine, seed + 7, { pillars: true });
  _wvCurvedTileRoof(ctx, 2.4 * u, 0.2 * u, 5.2 * u, 3.0 * u, pal, lw * 0.82, lwFine, seed + 8, { pillars: false });

  // Timber waterfront jetty (나루터 잔교)
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.moveTo(-2.8 * u, 1.8 * u); ctx.lineTo(-2.8 * u, 6.2 * u);
  ctx.moveTo(-0.4 * u, 1.8 * u); ctx.lineTo(-0.4 * u, 6.2 * u);
  for (let i = 0; i < 4; i++) {
    const py = (2.6 + i * 1.1) * u;
    ctx.moveTo(-3.2 * u, py); ctx.lineTo(0.0, py);
  }
  ctx.stroke();

  // 2 moored crescent wooden sampans (나룻배)
  _wvMiniSampan(ctx, -7.2 * u, 5.4 * u, 6.6 * u, -0.14, pal, lw, lwFine);
  _wvMiniSampan(ctx, 5.8 * u, 5.8 * u, 6.2 * u, 0.12, pal, lw, lwFine);

  // Flowing river ripples
  _wvWaterRipples(ctx, 0.8 * u, 7.6 * u, 11 * u, pal, lwFine, 2);
}

function _wvDrawMarket(ctx, u, pal, lw, lwFine, seed) {
  // Organic wooden palisade ring (목책) with open south market entrance
  const palisade = [
    [-2.4 * u, 5.2 * u],
    [-8.6 * u, 4.2 * u],
    [-10.2 * u, -0.8 * u],
    [-6.6 * u, -5.6 * u],
    [0, -6.4 * u],
    [6.6 * u, -5.6 * u],
    [10.2 * u, -0.8 * u],
    [8.6 * u, 4.2 * u],
    [2.4 * u, 5.2 * u],
  ];
  strokeBrushLine(ctx, palisade, {
    width: lw * 1.05,
    color: pal.ink,
    wobble: Math.min(1.0, u * 0.35),
    taper: false,
    closed: false,
    seed: seed + 4,
    multiply: !pal.night,
    night: pal.night,
  });

  // Sharpened wooden palisade stake ticks
  if (u >= 0.55) {
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lwFine;
    ctx.beginPath();
    for (let i = 0; i < palisade.length - 1; i++) {
      const a = palisade[i], b = palisade[i + 1];
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      ctx.moveTo(mx, my + 0.4 * u);
      ctx.lineTo(mx, my - 1.6 * u);
    }
    ctx.stroke();
  }

  // Bustling varied gabled market roofs & trading halls
  _wvCurvedTileRoof(ctx, -4.6 * u, -2.0 * u, 5.6 * u, 3.4 * u, pal, lw * 0.85, lwFine, seed + 10, { pillars: true });
  _wvCurvedTileRoof(ctx, 4.4 * u, -2.2 * u, 5.8 * u, 3.4 * u, pal, lw * 0.85, lwFine, seed + 11, { pillars: true });
  _wvCurvedTileRoof(ctx, 0.2 * u, -3.6 * u, 6.8 * u, 4.2 * u, pal, lw * 0.95, lwFine, seed + 12, { pillars: true });
  _wvThatchedCottage(ctx, -3.6 * u, 1.8 * u, 4.8 * u, 3.0 * u, pal, lw * 0.78, lwFine, seed + 13);
  _wvThatchedCottage(ctx, 3.8 * u, 1.6 * u, 4.8 * u, 3.0 * u, pal, lw * 0.78, lwFine, seed + 14);

  // Fluttering market pennant above gate
  _wvPennant(ctx, 0, -5.0 * u, 4.4 * u, pal, lwFine);
}

function _wvDrawTown(ctx, u, pal, lw, lwFine, seed) {
  // Subtle low broken compound wall behind roofs
  strokeBrushLine(ctx, [
    [-7.8 * u, 1.8 * u],
    [-7.2 * u, -4.2 * u],
    [0, -5.2 * u],
    [7.2 * u, -4.2 * u],
    [7.8 * u, 1.8 * u],
  ], {
    width: lwFine * 1.15,
    color: pal.inkMid,
    wobble: Math.min(0.8, u * 0.28),
    taper: true,
    seed: seed + 2,
    multiply: !pal.night,
    night: pal.night,
  });

  // 3–4 compact traditional tile houses (기와집)
  _wvCurvedTileRoof(ctx, -0.4 * u, -2.4 * u, 7.6 * u, 4.6 * u, pal, lw, lwFine, seed + 5, { pillars: true });
  _wvCurvedTileRoof(ctx, -4.8 * u, 1.2 * u, 5.6 * u, 3.4 * u, pal, lw * 0.85, lwFine, seed + 6, { pillars: true });
  _wvCurvedTileRoof(ctx, 4.6 * u, 1.0 * u, 5.8 * u, 3.5 * u, pal, lw * 0.85, lwFine, seed + 7, { pillars: true });

  // Village pines
  _wvMiniPine(ctx, -8.2 * u, 2.8 * u, 2.3 * u, pal, lwFine, seed + 15);
  _wvMiniPine(ctx, 8.0 * u, -1.6 * u, 2.0 * u, pal, lwFine, seed + 16);
}

// Traditional Imperial Relay Station (역참 — post road, stone compound wall, tiled 역관, stable & pennant)
function _wvDrawRelay(ctx, u, pal, lw, lwFine, seed) {
  // Sweeping imperial post-road brushstroke along front (관도)
  strokeBrushLine(ctx, [
    [-10.2 * u, 3.6 * u],
    [-3.2 * u, 3.1 * u],
    [3.8 * u, 3.5 * u],
    [10.2 * u, 3.0 * u],
  ], {
    width: lwFine * 1.15,
    color: pal.inkSoft,
    wobble: Math.min(0.6, u * 0.2),
    taper: true,
    seed: seed + 1,
    multiply: !pal.night,
    night: pal.night,
  });

  // Low stone relay station wall & wooden corral rail (석담 + 마구간 목책)
  strokeBrushLine(ctx, [
    [-8.2 * u, 1.8 * u],
    [-7.8 * u, -3.6 * u],
    [-0.4 * u, -4.6 * u],
    [7.4 * u, -3.2 * u],
    [8.0 * u, 1.6 * u],
  ], {
    width: lwFine * 1.1,
    color: pal.inkMid,
    wobble: Math.min(0.7, u * 0.24),
    taper: false,
    seed: seed + 2,
    multiply: !pal.night,
    night: pal.night,
  });

  // Central tiled Official Relay Hall (역관·객사)
  _wvCurvedTileRoof(ctx, -2.0 * u, -1.6 * u, 7.2 * u, 4.4 * u, pal, lw * 0.96, lwFine, seed + 5, { pillars: true });
  // Long low thatched horse stable / inn roof beside it (마구간·주막)
  _wvThatchedCottage(ctx, 4.8 * u, -0.4 * u, 5.4 * u, 3.1 * u, pal, lw * 0.85, lwFine, seed + 6);
  // Relay gatehouse arch astride post road
  _wvCurvedTileRoof(ctx, -6.2 * u, 1.8 * u, 4.6 * u, 2.8 * u, pal, lw * 0.82, lwFine, seed + 7, { pillars: true });

  // Relay dispatch banner & guardian pine
  _wvPennant(ctx, -2.0 * u, -3.8 * u, 3.6 * u, pal, lwFine);
  _wvMiniPine(ctx, 8.2 * u, 1.6 * u, 2.2 * u, pal, lwFine, seed + 14);
}

function _wvDrawPort(ctx, u, pal, lw, lwFine, seed) {
  // Shoreline ink curve
  strokeBrushLine(ctx, [
    [-9.4 * u, 1.4 * u],
    [-2.4 * u, 0.8 * u],
    [4.4 * u, 2.0 * u],
    [9.6 * u, 1.2 * u],
  ], {
    width: lw * 0.9,
    color: pal.inkMid,
    wobble: Math.min(0.7, u * 0.25),
    taper: true,
    seed: seed + 3,
    multiply: !pal.night,
    night: pal.night,
  });

  // 2 waterside warehouse roofs (포구 창고)
  _wvCurvedTileRoof(ctx, -4.0 * u, -2.4 * u, 6.8 * u, 4.0 * u, pal, lw * 0.95, lwFine, seed + 6, { pillars: true });
  _wvCurvedTileRoof(ctx, 3.4 * u, -1.8 * u, 5.6 * u, 3.4 * u, pal, lw * 0.85, lwFine, seed + 7, { pillars: true });

  // Wooden pier jutting into water (선착장 잔교)
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.moveTo(-1.2 * u, 1.2 * u); ctx.lineTo(-1.2 * u, 5.8 * u);
  ctx.moveTo(1.2 * u, 1.2 * u); ctx.lineTo(1.2 * u, 5.8 * u);
  for (let i = 0; i < 4; i++) {
    const py = (2.0 + i * 1.1) * u;
    ctx.moveTo(-1.6 * u, py); ctx.lineTo(1.6 * u, py);
  }
  ctx.stroke();

  // Moored boat + gentle water ripples
  _wvMiniSampan(ctx, 5.4 * u, 4.8 * u, 6.0 * u, 0.10, pal, lw, lwFine);
  _wvWaterRipples(ctx, -4.6 * u, 4.8 * u, 7.6 * u, pal, lwFine, 2);
}

function _wvDrawVillage(ctx, u, pal, lw, lwFine, seed) {
  // Subtle low broken stone-and-earth courtyard wall arc & winding country footpath
  strokeBrushLine(ctx, [
    [-7.0 * u, 2.2 * u],
    [-4.8 * u, -3.4 * u],
    [1.4 * u, -4.0 * u],
    [6.6 * u, -2.0 * u],
  ], {
    width: lwFine * 0.95,
    color: pal.inkSoft,
    wobble: Math.min(0.65, u * 0.22),
    taper: true,
    seed: seed + 1,
    multiply: !pal.night,
    night: pal.night,
  });

  // 3 staggered Korean thatched cottages + subtle small annex
  _wvThatchedCottage(ctx, -3.2 * u, -1.6 * u, 5.6 * u, 3.5 * u, pal, lw * 0.90, lwFine, seed + 3);
  _wvThatchedCottage(ctx, 3.0 * u, -0.8 * u, 5.0 * u, 3.2 * u, pal, lw * 0.85, lwFine, seed + 4);
  _wvThatchedCottage(ctx, -0.2 * u, 2.1 * u, 4.6 * u, 2.9 * u, pal, lw * 0.82, lwFine, seed + 5);

  // Delicate curved country lane below cottages
  ctx.strokeStyle = pal.inkSoft;
  ctx.lineWidth = lwFine * 0.85;
  ctx.beginPath();
  ctx.moveTo(-7.2 * u, 4.0 * u);
  ctx.quadraticCurveTo(0, 3.2 * u, 7.4 * u, 4.1 * u);
  ctx.stroke();

  // Asymmetric guardian village pines
  _wvMiniPine(ctx, -6.8 * u, 1.4 * u, 2.3 * u, pal, lwFine, seed + 12);
  _wvMiniPine(ctx, 6.8 * u, -1.2 * u, 2.1 * u, pal, lwFine, seed + 13);
}

function _wvDrawDunjeon(ctx, u, pal, lw, lwFine, seed) {
  // 2 compact garrison farm barracks / cottages
  _wvThatchedCottage(ctx, -4.0 * u, -2.0 * u, 5.4 * u, 3.4 * u, pal, lw * 0.88, lwFine, seed + 2);
  _wvCurvedTileRoof(ctx, 2.4 * u, -2.4 * u, 5.4 * u, 3.2 * u, pal, lw * 0.85, lwFine, seed + 3, { pillars: true });

  // Hand-brushed rectilinear furrowed military field strips beside cottages (둔전 논밭)
  ctx.save();
  const tilt = (hash2(seed, 19, 2) - 0.5) * 0.14;
  ctx.rotate(tilt);

  const strips = [
    { x: -6.4 * u, y: 1.2 * u, w: 6.0 * u, h: 3.4 * u },
    { x: 0.6 * u, y: 1.4 * u, w: 6.2 * u, h: 3.2 * u },
  ];
  for (let si = 0; si < strips.length; si++) {
    const st = strips[si];
    const poly = [
      [st.x, st.y],
      [st.x + st.w, st.y + 0.15 * u],
      [st.x + st.w - 0.15 * u, st.y + st.h],
      [st.x + 0.1 * u, st.y + st.h - 0.1 * u],
    ];
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = pal.warmWash;
    ctx.fill();

    strokeBrushLine(ctx, poly, {
      width: lwFine,
      color: pal.inkMid,
      wobble: Math.min(0.45, u * 0.16),
      taper: false,
      closed: true,
      seed: seed + 30 + si,
      multiply: !pal.night,
      night: pal.night,
    });

    // Delicate parallel furrow strokes
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = Math.max(0.4, lwFine * 0.8);
    ctx.beginPath();
    for (let k = 1; k <= 3; k++) {
      const fy = st.y + (st.h * k) / 4;
      ctx.moveTo(st.x + 0.45 * u, fy);
      ctx.lineTo(st.x + st.w - 0.45 * u, fy + 0.08 * u);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Miniature windbreak pine
  _wvMiniPine(ctx, 7.6 * u, -0.4 * u, 2.0 * u, pal, lwFine, seed + 11);
}

function _wvDrawNomad(ctx, u, pal, lw, lwFine, seed) {
  // Faint curved livestock corral arc behind yurts
  strokeBrushLine(ctx, [
    [-8.2 * u, 1.8 * u],
    [-6.6 * u, -3.4 * u],
    [0, -5.0 * u],
    [6.6 * u, -3.4 * u],
    [8.2 * u, 1.8 * u],
  ], {
    width: lwFine * 1.05,
    color: pal.inkSoft,
    wobble: Math.min(0.8, u * 0.28),
    taper: true,
    seed: seed + 2,
    multiply: !pal.night,
    night: pal.night,
  });

  // 3 rounded nomadic felt yurt domes (천막 / 게르)
  _wvYurtDome(ctx, 0.2 * u, -1.6 * u, 3.6 * u, pal, lw * 0.95, lwFine, seed + 5);
  _wvYurtDome(ctx, -4.8 * u, 1.4 * u, 2.9 * u, pal, lw * 0.86, lwFine, seed + 6);
  _wvYurtDome(ctx, 5.0 * u, 1.2 * u, 2.8 * u, pal, lw * 0.86, lwFine, seed + 7);

  // Wind-bent steppe grass wisps
  ctx.strokeStyle = pal.foliage;
  ctx.lineWidth = lwFine;
  ctx.beginPath();
  for (const gx of [-7.6 * u, 0.4 * u, 7.8 * u]) {
    ctx.moveTo(gx, 4.4 * u);
    ctx.quadraticCurveTo(gx + 0.8 * u, 3.0 * u, gx + 1.8 * u, 2.4 * u);
    ctx.moveTo(gx + 0.8 * u, 4.6 * u);
    ctx.quadraticCurveTo(gx + 1.6 * u, 3.4 * u, gx + 2.4 * u, 3.0 * u);
  }
  ctx.stroke();
}

function _wvDrawMine(ctx, u, pal, lw, lwFine, seed) {
  // Craggy hillside ridge behind mine portal
  strokeBrushLine(ctx, [
    [-9.2 * u, 3.6 * u],
    [-5.8 * u, -4.2 * u],
    [-0.4 * u, -5.8 * u],
    [5.8 * u, -3.2 * u],
    [8.8 * u, 2.8 * u],
  ], {
    width: lw * 1.15,
    color: pal.ink,
    wobble: Math.min(1.0, u * 0.35),
    taper: true,
    seed: seed + 1,
    multiply: !pal.night,
    night: pal.night,
  });

  // Dark arched mine-adit portal with timber support posts & beam (갱도 입구)
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.moveTo(-4.8 * u, 2.6 * u);
  ctx.lineTo(-4.8 * u, -0.4 * u);
  ctx.arc(-2.6 * u, -0.4 * u, 2.2 * u, Math.PI, 0);
  ctx.lineTo(-0.4 * u, 2.6 * u);
  ctx.closePath();
  ctx.fill();

  // Timber lintel frame around portal
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lw * 0.95;
  ctx.beginPath();
  ctx.moveTo(-5.3 * u, 2.6 * u);
  ctx.lineTo(-5.3 * u, -2.6 * u);
  ctx.lineTo(0.1 * u, -2.6 * u);
  ctx.lineTo(0.1 * u, 2.6 * u);
  ctx.stroke();

  // Rocky scree / ore mound stipples spilling out
  const rng = makeRng(seed + 19);
  ctx.fillStyle = pal.inkMid;
  for (let i = 0; i < 8; i++) {
    const rx = (-6.2 + rng() * 6.5) * u;
    const ry = (3.0 + rng() * 2.4) * u;
    ctx.beginPath();
    ctx.arc(rx, ry, Math.max(0.55, (0.4 + rng() * 0.5) * u), 0, Math.PI * 2);
    ctx.fill();
  }

  // Smelter / ore hut beside mine
  _wvThatchedCottage(ctx, 4.4 * u, 1.4 * u, 5.2 * u, 3.4 * u, pal, lw * 0.85, lwFine, seed + 9);
}

// Normalize bridge crossing angle into (-PI/2, PI/2] so arches never flip upside down
function _wvNormalizeBridgeAngle(angle) {
  let a = Number.isFinite(angle) ? angle : 0;
  while (a > Math.PI * 0.5) a -= Math.PI;
  while (a <= -Math.PI * 0.5) a += Math.PI;
  return a;
}

function _wvDrawBridgeStone(ctx, u, pal, lw, lwFine, seed, angle) {
  ctx.save();
  ctx.rotate(_wvNormalizeBridgeAngle(angle));
  const hl = 10.2 * u;
  const deckH = 2.8 * u;

  // Flowing water ripples gliding beneath the stone arches
  _wvWaterRipples(ctx, 0, deckH * 1.15, hl * 1.15, pal, lwFine, 2);

  // Graceful cambered multi-arch rainbow stone bridge silhouette (무지개 석교)
  ctx.beginPath();
  // Upper slightly arched bridge deck
  ctx.moveTo(-hl, -deckH * 0.35);
  ctx.quadraticCurveTo(0, -deckH * 1.15, hl, -deckH * 0.35);
  ctx.lineTo(hl, deckH * 0.85);
  // 3 masonry arches carved from underside
  const aSpan = (hl * 1.72) / 3;
  const startX = hl * 0.86;
  ctx.lineTo(startX, deckH * 0.85);
  for (let i = 0; i < 3; i++) {
    const xRight = startX - i * aSpan;
    const xLeft = xRight - aSpan;
    const xm = (xRight + xLeft) * 0.5;
    const archPeak = i === 1 ? -deckH * 0.36 : -deckH * 0.14;
    ctx.quadraticCurveTo(xm, archPeak, xLeft + aSpan * 0.10, deckH * 0.85);
    if (i < 2) {
      // Triangular cutwater stone pier foot
      ctx.lineTo(xLeft, deckH * 1.15);
      ctx.lineTo(xLeft - aSpan * 0.08, deckH * 0.85);
    }
  }
  ctx.lineTo(-hl, deckH * 0.85);
  ctx.closePath();
  ctx.fillStyle = pal.wallWash;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw * 1.05;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Hand-brushed upper stone parapet rail + baluster posts
  strokeBrushLine(ctx, [
    [-hl * 1.04, -deckH * 0.55],
    [0, -deckH * 1.35],
    [hl * 1.04, -deckH * 0.55],
  ], {
    width: lw * 0.9,
    color: pal.ink,
    wobble: Math.min(0.5, u * 0.18),
    taper: true,
    seed: seed + 11,
    multiply: !pal.night,
    night: pal.night,
  });

  if (u >= 0.7) {
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lwFine;
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) {
      const px = i * (hl * 0.38);
      const py = -deckH * (0.96 - Math.abs(i) * 0.16);
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - deckH * 0.38);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function _wvDrawBridgeWood(ctx, u, pal, lw, lwFine, seed, angle) {
  ctx.save();
  ctx.rotate(_wvNormalizeBridgeAngle(angle));
  const hl = 9.6 * u;
  const hw = 2.4 * u;

  // Water ripple wakes beneath timber pilings
  _wvWaterRipples(ctx, 0, hw * 1.25, hl * 1.05, pal, lwFine, 2);

  // Submerged timber support pilings / pontoon boat hulls beneath deck
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lw * 0.95;
  ctx.beginPath();
  for (const px of [-hl * 0.56, 0, hl * 0.56]) {
    ctx.moveTo(px - 0.8 * u, hw * 0.7);
    ctx.lineTo(px - 0.8 * u, hw * 1.55);
    ctx.moveTo(px + 0.8 * u, hw * 0.7);
    ctx.lineTo(px + 0.8 * u, hw * 1.55);
  }
  ctx.stroke();

  // Warm timber deck wash
  ctx.fillStyle = pal.warmWash;
  ctx.fillRect(-hl, -hw * 0.65, hl * 2, hw * 1.35);

  // Twin hand-brushed longitudinal log rails
  strokeBrushLine(ctx, [[-hl * 1.04, -hw * 0.72], [0, -hw * 0.86], [hl * 1.04, -hw * 0.72]], {
    width: lw,
    color: pal.ink,
    wobble: Math.min(0.55, u * 0.2),
    taper: true,
    seed: seed + 4,
    multiply: !pal.night,
    night: pal.night,
  });
  strokeBrushLine(ctx, [[-hl * 1.04, hw * 0.72], [0, hw * 0.62], [hl * 1.04, hw * 0.72]], {
    width: lw,
    color: pal.ink,
    wobble: Math.min(0.55, u * 0.2),
    taper: true,
    seed: seed + 5,
    multiply: !pal.night,
    night: pal.night,
  });

  // Transverse deck plank brush strokes (목교 널빤지)
  const plankCount = Math.max(5, Math.min(11, Math.round(hl * 0.75)));
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lwFine;
  ctx.beginPath();
  for (let i = 1; i < plankCount; i++) {
    const px = -hl + (2 * hl * i) / plankCount;
    ctx.moveTo(px, -hw * 0.65);
    ctx.lineTo(px, hw * 0.65);
  }
  ctx.stroke();

  ctx.restore();
}

function _wvDrawPass(ctx, u, pal, lw, lwFine, seed) {
  // Twin opposing rocky shan-shui cliff shoulders framing a mountain pass saddle
  const leftShoulder = [
    [-11.2 * u, 4.4 * u],
    [-7.8 * u, -1.6 * u],
    [-4.2 * u, -4.6 * u],
    [-2.0 * u, 1.8 * u],
  ];
  const rightShoulder = [
    [2.0 * u, 1.8 * u],
    [4.4 * u, -4.8 * u],
    [8.2 * u, -1.4 * u],
    [11.2 * u, 4.4 * u],
  ];

  // Subtle rocky shoulder washes
  ctx.fillStyle = pal.wallWash;
  for (const sh of [leftShoulder, rightShoulder]) {
    ctx.beginPath();
    sh.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }

  strokeBrushLine(ctx, leftShoulder, {
    width: lw * 1.05,
    color: pal.ink,
    wobble: Math.min(0.85, u * 0.28),
    taper: true,
    seed: seed + 2,
    multiply: !pal.night,
    night: pal.night,
  });
  strokeBrushLine(ctx, rightShoulder, {
    width: lw * 1.05,
    color: pal.ink,
    wobble: Math.min(0.85, u * 0.28),
    taper: true,
    seed: seed + 3,
    multiply: !pal.night,
    night: pal.night,
  });

  // Cliff strata ink hatch ticks
  ctx.strokeStyle = pal.inkSoft;
  ctx.lineWidth = lwFine;
  ctx.beginPath();
  ctx.moveTo(-5.2 * u, -2.2 * u); ctx.lineTo(-7.8 * u, 3.0 * u);
  ctx.moveTo(-3.8 * u, -1.4 * u); ctx.lineTo(-5.6 * u, 2.8 * u);
  ctx.moveTo(5.2 * u, -2.2 * u); ctx.lineTo(8.0 * u, 3.0 * u);
  ctx.moveTo(3.8 * u, -1.4 * u); ctx.lineTo(5.6 * u, 2.8 * u);
  ctx.stroke();

  // Carved stone pass milepost / cairn marker (이정석 / 성황당)
  ctx.fillStyle = pal.wallWash;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.moveTo(-1.1 * u, 3.4 * u);
  ctx.lineTo(-0.8 * u, -0.2 * u);
  ctx.quadraticCurveTo(0, -1.0 * u, 0.8 * u, -0.2 * u);
  ctx.lineTo(1.1 * u, 3.4 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Winding mountain trail stroke threading through the pass gap
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lwFine;
  ctx.setLineDash([Math.max(1.5, 1.6 * u), Math.max(1.5, 1.4 * u)]);
  ctx.beginPath();
  ctx.moveTo(0, 5.4 * u);
  ctx.quadraticCurveTo(0.8 * u, 2.6 * u, -0.2 * u, -2.4 * u);
  ctx.stroke();
  ctx.setLineDash([]);

  // Gnarled cliff pine
  _wvMiniPine(ctx, 6.8 * u, -2.8 * u, 2.2 * u, pal, lwFine, seed + 14);
}

// ---- Public API ----

export function getPlaceHitRadiusPx(place, pxPerKm, isTouch = false) {
  const type = _wvResolveType(place);
  let rKm = 9.0;
  if (type === 'sacred') rKm = 24.0;
  else if (type === 'capital') rKm = 15.5;
  else if (type === 'garrison' || type === 'mountain' || type === 'gate' || type === 'confluence' || type === 'market') rKm = 12.5;
  else if (type === 'citadel' || type === 'town' || type === 'relay' || type === 'port' || type === 'mine' || type === 'nomad' || type === 'bridge_stone' || type === 'bridge_wood' || type === 'pass') rKm = 10.5;
  else if (place?.tier === 1) rKm = 12.5;
  else if (place?.tier === 2) rKm = 10.5;
  else rKm = 8.5;

  const minPx = isTouch ? 24 : 14;
  const maxPx = isTouch ? 92 : 78;
  return Math.max(minPx, Math.min(maxPx, rKm * Math.max(0.32, pxPerKm) * 1.15));
}

export function drawPlaceVignette(ctx, place, sx, sy, pxPerKm, {
  alpha = 1,
  night = false,
  pureInk = false,
  freeze = false,
  selected = false,
  hovered = false,
} = {}) {
  if (!place || alpha <= 0.005) return;

  const type = _wvResolveType(place);
  const seed = _wvHashString(place.id || place.name);
  // World-space architectural scale + Praun et al. (SIGGRAPH 2001) non-linear stroke compensation
  // (position/geometry grows 1:1 with zoom while carved ink line-weight scales gently ~u^0.56)
  const u = Math.max(0.32, pxPerKm);
  const lw = Math.max(0.72, Math.min(2.35, 0.92 * Math.pow(u, 0.56)));
  const lwFine = Math.max(0.42, Math.min(1.28, 0.50 * Math.pow(u, 0.54)));
  const pal = _wvPalette({ night, pureInk, freeze });

  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha *= alpha;
  ctx.globalCompositeOperation = night ? 'source-over' : 'multiply';

  // Selection / hover hand-brushed cinnabar Enso circle (주사 원상)
  if (selected || hovered) {
    const ringKm = type === 'sacred' ? 24.5 : (type === 'capital' ? 16.5 : (place.tier === 1 ? 13.8 : (place.tier === 2 ? 11.4 : 9.6)));
    const ringR = Math.max(11, ringKm * u);
    _wvEnsoRing(ctx, 0, 0, ringR, pal, lw, seed, selected);
  }

  switch (type) {
    case 'sacred': {
      // Keep the 4K baked turquoise 천호 crater lake & crown peaks 100% unobstructed!
      // Only whisper a tiny weathered stone sky-altar (천제단) on the southern caldera lip when zoomed in.
      if (u >= 1.35) {
        const ay = 22.5 * u;
        ctx.strokeStyle = pal.cinnabar;
        ctx.lineWidth = lwFine * 1.1;
        ctx.globalAlpha *= Math.min(0.78, (u - 1.35) * 0.45);
        ctx.beginPath();
        ctx.moveTo(-2.6 * u, ay + 1.4 * u);
        ctx.lineTo(2.6 * u, ay + 1.4 * u);
        ctx.moveTo(-1.8 * u, ay + 0.2 * u);
        ctx.lineTo(1.8 * u, ay + 0.2 * u);
        ctx.moveTo(0, ay - 1.6 * u);
        ctx.lineTo(0, ay + 1.4 * u);
        ctx.stroke();
      }
      break;
    }
    case 'capital':
      _wvDrawCapital(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'garrison':
      _wvDrawGarrison(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'citadel':
      _wvDrawCitadel(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'mountain':
      _wvDrawMountainFort(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'gate':
      _wvDrawGate(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'confluence':
      _wvDrawConfluence(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'market':
      _wvDrawMarket(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'town':
      _wvDrawTown(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'relay':
      _wvDrawRelay(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'port':
      _wvDrawPort(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'dunjeon':
      _wvDrawDunjeon(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'nomad':
      _wvDrawNomad(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'mine':
      _wvDrawMine(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'bridge_stone':
      _wvDrawBridgeStone(ctx, u, pal, lw, lwFine, seed, place.angle || 0);
      break;
    case 'bridge_wood':
      _wvDrawBridgeWood(ctx, u, pal, lw, lwFine, seed, place.angle || 0);
      break;
    case 'pass':
      _wvDrawPass(ctx, u, pal, lw, lwFine, seed);
      break;
    case 'village':
    default:
      _wvDrawVillage(ctx, u, pal, lw, lwFine, seed);
      break;
  }

  ctx.restore();
}

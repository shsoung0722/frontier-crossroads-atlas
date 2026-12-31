// ============================================================================
// 60fps Progressive Blue-Noise Spatial-Hash Regional Hamlet Engine
// ----------------------------------------------------------------------------
// Mathematical foundation:
//   - Töpfer's Radical Law + Been et al. Active Ranges (smoothstep bloom &
//     clean fade-out across zoom 6.2 -> 10.0 so 20x city plans stay spotless!)
//   - Deterministic 34 x 34 km Spatial Hash Grid (only loops visible viewport cells)
//   - Jittered stratified 3 x 2 blue-noise sampling with organic 여백 pockets
//   - Live DEM terrain/water/slope rejection + generous named-place clearance
//   - 6 SSOT biome vocabularies with 5 diverse non-repeating hand-brushed
//     variants each (zero rubber-stamped boxy trays or pyramid repeats!).
// ============================================================================

import { makeRng, hash2 } from './InkBrush.js';

const _RH_CELL_KM = 34;
const _RH_CACHE = new Map();
let _rhCacheKey = '';

function _rhSmoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function _rhPalette({ night = false, pureInk = false, freeze = false }) {
  if (night) {
    return {
      ink: 'rgba(186, 206, 202, 0.74)',
      inkMid: 'rgba(150, 174, 172, 0.52)',
      inkSoft: 'rgba(124, 150, 150, 0.32)',
      paddyWash: 'rgba(146, 178, 158, 0.12)',
      warmWash: 'rgba(190, 172, 134, 0.16)',
      foliage: 'rgba(142, 184, 164, 0.50)',
      waterInk: 'rgba(126, 186, 202, 0.44)',
      pathInk: 'rgba(156, 174, 170, 0.30)',
      night: true,
    };
  }
  if (pureInk) {
    return {
      ink: 'rgba(38, 34, 28, 0.72)',
      inkMid: 'rgba(64, 58, 50, 0.50)',
      inkSoft: 'rgba(86, 78, 68, 0.30)',
      paddyWash: 'rgba(82, 76, 68, 0.08)',
      warmWash: 'rgba(78, 72, 64, 0.13)',
      foliage: 'rgba(48, 44, 38, 0.48)',
      waterInk: 'rgba(68, 62, 54, 0.38)',
      pathInk: 'rgba(76, 68, 58, 0.28)',
      night: false,
    };
  }
  // Damchae (수묵담채): whisper-delicate mineral olive-ochre, warm sumi & willow green
  return {
    ink: 'rgba(40, 34, 27, 0.72)',
    inkMid: 'rgba(70, 60, 48, 0.50)',
    inkSoft: 'rgba(94, 82, 68, 0.30)',
    paddyWash: freeze ? 'rgba(124, 130, 126, 0.09)' : 'rgba(116, 128, 86, 0.13)',
    warmWash: freeze ? 'rgba(134, 124, 108, 0.14)' : 'rgba(150, 118, 76, 0.19)',
    foliage: freeze ? 'rgba(74, 88, 82, 0.40)' : 'rgba(54, 84, 62, 0.48)',
    waterInk: freeze ? 'rgba(84, 112, 126, 0.38)' : 'rgba(48, 92, 108, 0.42)',
    pathInk: freeze ? 'rgba(94, 88, 80, 0.26)' : 'rgba(104, 86, 62, 0.30)',
    night: false,
  };
}

function _rhGetBiome(wx, wy, elevM, slope) {
  // SW Estuary: salt pans, reeds, shoreline skiffs
  if (wx < 680 && wy > 1060) return 'estuary';
  // Z NW Steppe: nomadic yurt clusters & wind-bent grass
  if (wx <= 890 && wy <= 540) return 'steppe';
  // D Northern Basin: thatched farmsteads, open curved paddy ridges, willows
  if (wx >= 920 && wx <= 1740 && wy >= 290 && wy <= 760) return 'basin';
  // A Frontier Plain: open dunjeon furrows, pine windbreaks, timber watch-posts
  if (wx >= 415 && wx <= 965 && wy >= 550 && wy <= 1110) return 'frontier';
  // B NE Taiga & East: log-cabin clearings, stacked timber, conifers
  if (wy < 360 || wx > 1760) return 'taiga';
  // C Southern Mountain Border: pocket valley terraces, mountain huts & cliff pines
  if (wx >= 940 && wx <= 2150 && wy >= 790 && wy <= 1180) return 'mountain_border';
  // Y Fertile South (below C mountains): basin-style farmsteads & willows
  if (wy > 1180 && wx >= 680) return 'basin';
  // X West (west of A cliff): frontier dry-field farmsteads & windbreaks
  if (slope > 0.14 || elevM > 980) return 'mountain_border';
  return 'frontier';
}

function _rhComputeCacheKey(places, demSampler) {
  const n = places ? places.length : 0;
  let acc = n * 131;
  if (places) {
    for (let i = 0; i < n; i++) {
      const p = places[i];
      acc = (acc + Math.round((p.x || 0) * 3) + Math.round((p.y || 0) * 7) + (p.hasPlan ? 17 : 0)) | 0;
    }
  }
  let demLive = 0;
  if (demSampler) {
    const s1 = demSampler(1230, 655);
    const s2 = demSampler(150, 1280);
    if (s1 && (s1.elevM !== 0 || s1.slope !== 0 || s1.isWater)) demLive = 1;
    else if (s2 && (s2.elevM !== 0 || s2.isWater)) demLive = 1;
  }
  return `${n}_${acc}_${demLive}`;
}

function _rhTooCloseToNamedPlace(wx, wy, places) {
  if (!places) return false;
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    const dx = wx - p.x;
    const dy = wy - p.y;
    // Fast AABB reject before hypot (covers max 26 km capital clearance)
    if (Math.abs(dx) > 27 || Math.abs(dy) > 27) continue;
    let minR = 13.5;
    if (p.hasPlan) {
      minR = p.planType === 'capital' ? 26.0 : 21.0;
    } else if (p.tier === 1) {
      minR = 18.0;
    } else if (p.tier === 2) {
      minR = 15.5;
    }
    if (dx * dx + dy * dy < minR * minR) return true;
  }
  return false;
}

// Build deterministic jittered blue-noise micro-sites for a single 34 x 34 km cell
function _rhBuildCell(gx, gy, worldW, worldH, demSampler, places) {
  const cellSeed = ((Math.imul(gx + 31, 73856093) ^ Math.imul(gy + 17, 19349663) ^ 0x5bf03635) >>> 0) || 1;
  const rng = makeRng(cellSeed);

  // Breathable East Asian negative space (여백): ~22% of cells stay quiet open terrain
  const macroOpen = hash2(gx >> 1, gy >> 1, 911);
  const localOpen = hash2(gx, gy, 307);
  if (macroOpen * 0.55 + localOpen * 0.45 < 0.24) {
    return { sites: [], pathPair: null };
  }

  // Restrained 1..3 candidates per 34 x 34 km cell (~55% sparser than 25 km x 3..6)
  const count = 1 + Math.floor(rng() * 3);
  const slots = [0, 1, 2, 3, 4, 5];
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = slots[i];
    slots[i] = slots[j];
    slots[j] = tmp;
  }

  const ranks = new Array(count);
  for (let i = 0; i < count; i++) ranks[i] = i;
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = ranks[i];
    ranks[i] = ranks[j];
    ranks[j] = tmp;
  }

  const clusterBias = (macroOpen * 0.65 + localOpen * 0.35 - 0.5) * 0.34;
  const cellX0 = gx * _RH_CELL_KM;
  const cellY0 = gy * _RH_CELL_KM;
  const pad = 3.0;
  const innerW = _RH_CELL_KM - pad * 2;
  const innerH = _RH_CELL_KM - pad * 2;

  const sites = [];

  for (let k = 0; k < count; k++) {
    const slot = slots[k];
    const col = slot % 3;
    const row = (slot / 3) | 0;
    const wx = cellX0 + pad + ((col + 0.14 + rng() * 0.72) / 3) * innerW;
    const wy = cellY0 + pad + ((row + 0.14 + rng() * 0.72) / 2) * innerH;

    if (wx < 24 || wx > worldW - 24 || wy < 24 || wy > worldH - 24) continue;

    let elevM = 400;
    let slope = 0.04;
    let nearWaterDir = -1;
    if (demSampler) {
      const sample = demSampler(wx, wy);
      if (!sample || sample.isWater) continue;
      elevM = sample.elevM || 0;
      slope = sample.slope || 0;
      if (slope > 0.28 || elevM > 1450) continue;

      const isEstuaryZone = wx < 680 && wy > 1060;
      const dirs = [[4.5, 0], [0, 4.5], [-4.5, 0], [0, -4.5]];
      let waterHits = 0;
      for (let d = 0; d < 4; d++) {
        const ns = demSampler(wx + dirs[d][0], wy + dirs[d][1]);
        if (ns && ns.isWater) {
          waterHits++;
          if (nearWaterDir < 0) nearWaterDir = d;
        }
      }
      if (!isEstuaryZone && waterHits > 0) continue;
      if (isEstuaryZone && waterHits >= 3) continue;
    }

    if (_rhTooCloseToNamedPlace(wx, wy, places)) continue;

    const biome = _rhGetBiome(wx, wy, elevM, slope);
    const rawR = (ranks[k] + 0.08 + rng() * 0.80) / count + clusterBias;
    const r = Math.max(0.0, Math.min(0.99, rawR));
    const revealZoom = 1.95 + r * 3.8;
    const variant = rng();
    const flipX = rng() < 0.5 ? 1 : -1;
    const rot = (rng() - 0.5) * 0.48;
    // Delicate ~30% smaller world scale (0.58..0.86) to harmonize with baker brushwork
    const scale = 0.58 + rng() * 0.28;
    const seed = ((cellSeed + Math.imul(k + 1, 2654435761)) >>> 0) || 7;

    sites.push({
      wx, wy, r, revealZoom, biome, variant, flipX, rot, scale, seed, elevM, slope, nearWaterDir,
    });
  }

  sites.sort((a, b) => a.wy - b.wy);

  // Occasional subtle country lane connecting 2 basin/frontier sites in the same cell
  let pathPair = null;
  if (sites.length >= 2) {
    let a = null, b = null;
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (s.biome !== 'basin' && s.biome !== 'frontier') continue;
      if (!a || s.revealZoom < a.revealZoom) {
        b = a;
        a = s;
      } else if (!b || s.revealZoom < b.revealZoom) {
        b = s;
      }
    }
    if (a && b) {
      const mx = (a.wx + b.wx) * 0.5;
      const my = (a.wy + b.wy) * 0.5;
      const midOk = !demSampler || !demSampler(mx, my)?.isWater;
      const dist = Math.hypot(b.wx - a.wx, b.wy - a.wy);
      if (midOk && dist >= 8 && dist <= 28) {
        pathPair = [a, b];
      }
    }
  }

  return { sites, pathPair };
}

// ---- Miniature World-Space Woodblock Micro-Primitives ----

function _rhMiniHut(ctx, x, y, w, h, pal, lw, thatched) {
  const hw = w * 0.5;
  const eaveY = y + h * 0.14;
  const baseY = y + h * 0.55;
  const topY = y - h * 0.50;

  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lw * 0.8;
  ctx.beginPath();
  ctx.moveTo(x - hw * 0.58, eaveY); ctx.lineTo(x - hw * 0.58, baseY);
  ctx.lineTo(x + hw * 0.58, baseY); ctx.lineTo(x + hw * 0.58, eaveY);
  ctx.stroke();

  ctx.beginPath();
  if (thatched) {
    ctx.moveTo(x - hw, eaveY);
    ctx.bezierCurveTo(x - hw * 0.78, topY, x + hw * 0.78, topY, x + hw, eaveY);
    ctx.quadraticCurveTo(x, eaveY + h * 0.12, x - hw, eaveY);
  } else {
    const rw = w * 0.25;
    ctx.moveTo(x - rw, topY);
    ctx.lineTo(x + rw, topY);
    ctx.quadraticCurveTo(x + hw * 0.60, topY + h * 0.50, x + hw, eaveY - h * 0.08);
    ctx.quadraticCurveTo(x, eaveY + h * 0.10, x - hw, eaveY - h * 0.08);
    ctx.quadraticCurveTo(x - hw * 0.60, topY + h * 0.50, x - rw, topY);
  }
  ctx.closePath();
  ctx.fillStyle = pal.warmWash;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function _rhWillowTuft(ctx, x, y, s, pal, lw, seed) {
  const lean = (hash2(seed, 3, 1) - 0.5) * s * 0.50;
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lw * 0.82;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.45);
  ctx.quadraticCurveTo(x + lean * 0.5, y, x + lean, y - s * 0.55);
  ctx.stroke();

  ctx.strokeStyle = pal.foliage;
  ctx.lineWidth = lw * 0.86;
  ctx.beginPath();
  for (let i = -2; i <= 2; i++) {
    const fx = x + lean + i * s * 0.22;
    const fy = y - s * (0.50 - Math.abs(i) * 0.06);
    ctx.moveTo(x + lean, y - s * 0.55);
    ctx.quadraticCurveTo(fx + i * s * 0.12, fy + s * 0.18, fx + i * s * 0.18, y + s * 0.18);
  }
  ctx.stroke();
}

function _rhBushDabs(ctx, x, y, s, pal, seed) {
  ctx.fillStyle = pal.foliage;
  for (let i = 0; i < 3; i++) {
    const ox = (i - 1) * s * 0.55 + (hash2(seed, i, 2) - 0.5) * s * 0.25;
    const oy = (hash2(seed, i, 3) - 0.5) * s * 0.28;
    ctx.beginPath();
    ctx.ellipse(x + ox, y + oy, Math.max(0.6, s * 0.44), Math.max(0.4, s * 0.22), 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function _rhConiferTree(ctx, x, y, s, pal, lw, seed) {
  const lean = (hash2(seed, 5, 2) - 0.5) * s * 0.24;
  ctx.strokeStyle = pal.inkMid;
  ctx.lineWidth = lw * 0.78;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.5);
  ctx.lineTo(x + lean, y - s * 0.85);
  ctx.stroke();

  ctx.strokeStyle = pal.foliage;
  ctx.lineWidth = lw * 0.90;
  ctx.beginPath();
  for (let t = 0; t < 3; t++) {
    const ty = y - s * (0.12 + t * 0.27);
    const tx = x + lean * (0.35 + t * 0.3);
    const bw = s * (0.50 - t * 0.13);
    ctx.moveTo(tx - bw, ty + s * 0.12);
    ctx.lineTo(tx, ty - s * 0.10);
    ctx.lineTo(tx + bw, ty + s * 0.12);
  }
  ctx.stroke();
}

function _rhMiniYurt(ctx, x, y, r, pal, lw) {
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.38);
  ctx.lineTo(x - r * 0.92, y - r * 0.04);
  ctx.quadraticCurveTo(x, y - r * 0.96, x + r * 0.92, y - r * 0.04);
  ctx.lineTo(x + r, y + r * 0.38);
  ctx.quadraticCurveTo(x, y + r * 0.52, x - r, y + r * 0.38);
  ctx.closePath();
  ctx.fillStyle = pal.warmWash;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lw;
  ctx.stroke();

  ctx.strokeStyle = pal.inkSoft;
  ctx.lineWidth = lw * 0.70;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.88, y + r * 0.02);
  ctx.quadraticCurveTo(x, y + r * 0.16, x + r * 0.88, y + r * 0.02);
  ctx.stroke();
}

// ---- Biome-Specific Micro-Hamlet Drawers (5 diverse non-repeating variants each!) ----

// D Northern Basin (& Y Fertile South): airy cottages (NO boxy trays!), open curved paddy ridges, willows, stone paths
function _rhDrawBasin(ctx, s, u, pal, lw) {
  const sc = u * s.scale;
  const fx = s.flipX;
  const v = s.variant;

  if (v < 0.24) {
    // Variant 1: Bare organic farmstead (2 staggered cottages + bush dabs + faint earth shadow, NO tray!)
    _rhMiniHut(ctx, -1.6 * sc * fx, -0.5 * sc, 3.0 * sc, 1.9 * sc, pal, lw, true);
    _rhMiniHut(ctx, 1.7 * sc * fx, 0.3 * sc, 2.3 * sc, 1.5 * sc, pal, lw * 0.9, true);
    _rhBushDabs(ctx, -3.4 * sc * fx, 0.9 * sc, 1.15 * sc, pal, s.seed + 2);
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = lw * 0.68;
    ctx.beginPath();
    ctx.moveTo(-2.6 * sc * fx, 1.5 * sc);
    ctx.quadraticCurveTo(0, 1.8 * sc, 2.8 * sc * fx, 1.3 * sc);
    ctx.stroke();
  } else if (v < 0.44) {
    // Variant 2: Open flowing curved paddy ridges (논두렁 — open organic curves, zero boxy rectangle!) + 1 tiny hut
    ctx.save();
    ctx.rotate(s.rot * 0.6);
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lw * 0.72;
    ctx.beginPath();
    for (let t = 0; t < 3; t++) {
      const ty = (-0.6 + t * 1.15) * sc;
      const hw = (3.4 + (t === 1 ? 0.8 : -0.3)) * sc;
      ctx.moveTo(-hw, ty);
      ctx.quadraticCurveTo(-hw * 0.2, ty - 0.55 * sc, hw, ty + 0.18 * sc);
    }
    ctx.stroke();
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = lw * 0.52;
    ctx.beginPath();
    for (let t = 0; t < 2; t++) {
      const ty = (0.0 + t * 1.15) * sc;
      ctx.moveTo(-2.4 * sc, ty);
      ctx.quadraticCurveTo(0, ty - 0.35 * sc, 2.4 * sc, ty + 0.10 * sc);
    }
    ctx.stroke();
    ctx.restore();
    _rhMiniHut(ctx, -2.5 * sc * fx, -1.6 * sc, 2.2 * sc, 1.45 * sc, pal, lw * 0.9, true);
  } else if (v < 0.64) {
    // Variant 3: Willow grove & stone lane (버들숲과 돌길 — pure landscape vignette, zero roofs!)
    _rhWillowTuft(ctx, -1.8 * sc * fx, -0.2 * sc, 2.0 * sc, pal, lw, s.seed + 1);
    _rhWillowTuft(ctx, 1.0 * sc * fx, -0.7 * sc, 1.75 * sc, pal, lw * 0.92, s.seed + 2);
    _rhBushDabs(ctx, 2.8 * sc * fx, 0.4 * sc, 1.1 * sc, pal, s.seed + 3);
    ctx.strokeStyle = pal.pathInk;
    ctx.lineWidth = lw * 0.72;
    ctx.setLineDash([Math.max(1.4, 1.1 * sc), Math.max(1.6, 1.2 * sc)]);
    ctx.beginPath();
    ctx.moveTo(-3.8 * sc * fx, 1.4 * sc);
    ctx.quadraticCurveTo(0, 0.5 * sc, 3.8 * sc * fx, 1.2 * sc);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (v < 0.82) {
    // Variant 4: Gentle low hill arc + lone tucked cottage + willow (구릉 아래 외딴 농가)
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lw * 0.88;
    ctx.beginPath();
    ctx.moveTo(-4.4 * sc * fx, 0.6 * sc);
    ctx.quadraticCurveTo(-0.4 * sc * fx, -2.2 * sc, 4.2 * sc * fx, 0.5 * sc);
    ctx.stroke();
    _rhMiniHut(ctx, 1.6 * sc * fx, 0.9 * sc, 2.5 * sc, 1.65 * sc, pal, lw * 0.92, true);
    _rhWillowTuft(ctx, -2.1 * sc * fx, 0.9 * sc, 1.65 * sc, pal, lw * 0.9, s.seed + 7);
  } else {
    // Variant 5: Small gabled country house + thatch shed + tall willow (기와·초가 작은 집)
    _rhMiniHut(ctx, -1.2 * sc * fx, -0.4 * sc, 3.0 * sc, 1.9 * sc, pal, lw, false);
    _rhMiniHut(ctx, 2.0 * sc * fx, 0.3 * sc, 2.1 * sc, 1.35 * sc, pal, lw * 0.88, true);
    _rhWillowTuft(ctx, -3.5 * sc * fx, 0.1 * sc, 1.85 * sc, pal, lw * 0.9, s.seed + 11);
  }
}

// A Frontier Plain (& X West): open dunjeon furrows, pine windbreaks, bare farmsteads, slim timber posts
function _rhDrawFrontier(ctx, s, u, pal, lw) {
  const sc = u * s.scale;
  const fx = s.flipX;
  const v = s.variant;

  if (v < 0.25) {
    // Variant 1: Open dunjeon furrow lines (no boxy tray!) + 1 small garrison barracks hut
    ctx.save();
    ctx.rotate(s.rot * 0.32);
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = lw * 0.65;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const fy = (0.3 + k * 0.68) * sc;
      ctx.moveTo(-3.2 * sc, fy);
      ctx.lineTo(3.2 * sc, fy + 0.08 * sc);
    }
    ctx.stroke();
    ctx.restore();
    _rhMiniHut(ctx, -1.2 * sc * fx, -1.0 * sc, 2.8 * sc, 1.75 * sc, pal, lw, false);
    _rhConiferTree(ctx, 2.4 * sc * fx, -0.7 * sc, 1.45 * sc, pal, lw * 0.88, s.seed + 2);
  } else if (v < 0.48) {
    // Variant 2: Linear pine windbreak strip (방풍림 — pure vegetation strip, zero pyramids!)
    const nTrees = 4 + (s.seed & 1);
    for (let i = 0; i < nTrees; i++) {
      const tx = (-3.4 + i * 1.85) * sc * fx;
      const ty = (hash2(s.seed, i, 4) - 0.5) * 0.7 * sc;
      const th = (1.15 + hash2(s.seed, i, 5) * 0.55) * sc;
      _rhConiferTree(ctx, tx, ty, th, pal, lw * 0.88, s.seed + i * 5);
    }
  } else if (v < 0.70) {
    // Variant 3: Quiet frontier farmstead + low broken earthen fence arc
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = lw * 0.72;
    ctx.beginPath();
    ctx.moveTo(-3.2 * sc * fx, 0.8 * sc);
    ctx.quadraticCurveTo(0, -1.8 * sc, 3.2 * sc * fx, 0.6 * sc);
    ctx.stroke();
    _rhMiniHut(ctx, -1.1 * sc * fx, 0.1 * sc, 2.6 * sc, 1.65 * sc, pal, lw * 0.94, true);
    _rhMiniHut(ctx, 1.7 * sc * fx, 0.5 * sc, 2.1 * sc, 1.35 * sc, pal, lw * 0.88, true);
  } else if (v < 0.86) {
    // Variant 4: Airy open timber watch-post on stilts (목조 망대 — light, NOT a heavy pyramid!) + 2 pines
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-1.0 * sc, 1.6 * sc); ctx.lineTo(-0.7 * sc, -0.5 * sc);
    ctx.moveTo(1.0 * sc, 1.6 * sc); ctx.lineTo(0.7 * sc, -0.5 * sc);
    ctx.moveTo(-0.85 * sc, 0.6 * sc); ctx.lineTo(0.85 * sc, 0.6 * sc);
    ctx.stroke();
    _rhMiniHut(ctx, 0, -1.2 * sc, 2.6 * sc, 1.45 * sc, pal, lw * 0.92, false);
    _rhConiferTree(ctx, -2.8 * sc * fx, 0.8 * sc, 1.5 * sc, pal, lw * 0.86, s.seed + 9);
    _rhConiferTree(ctx, 2.8 * sc * fx, 0.9 * sc, 1.3 * sc, pal, lw * 0.86, s.seed + 10);
  } else {
    // Variant 5: Loess hummock grass wisps & quiet country lane
    ctx.strokeStyle = pal.foliage;
    ctx.lineWidth = lw * 0.80;
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) {
      const gx = i * 1.4 * sc;
      const gy = (i % 2) * 0.55 * sc;
      ctx.moveTo(gx, gy + 0.6 * sc);
      ctx.quadraticCurveTo(gx + 0.5 * sc, gy - 0.3 * sc, gx + 1.2 * sc, gy - 0.6 * sc);
    }
    ctx.stroke();
    _rhBushDabs(ctx, 0, 0.8 * sc, 1.2 * sc, pal, s.seed + 14);
  }
}

// Z NW Steppe: nomadic yurt clusters (2-3 tiny domes + fence arc), dry grass wisps
function _rhDrawSteppe(ctx, s, u, pal, lw) {
  const sc = u * s.scale;
  const v = s.variant;

  if (v < 0.48) {
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = lw * 0.75;
    ctx.beginPath();
    ctx.arc(0, 0.2 * sc, 3.6 * sc, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();

    _rhMiniYurt(ctx, 0, -0.5 * sc, 1.5 * sc, pal, lw);
    _rhMiniYurt(ctx, -2.2 * sc * s.flipX, 0.8 * sc, 1.2 * sc, pal, lw * 0.9);
    if (hash2(s.seed, 4, 3) > 0.40) {
      _rhMiniYurt(ctx, 2.2 * sc * s.flipX, 0.7 * sc, 1.15 * sc, pal, lw * 0.9);
    }
  } else {
    ctx.strokeStyle = pal.foliage;
    ctx.lineWidth = lw * 0.82;
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) {
      const gx = i * 1.45 * sc;
      const gy = (i % 2) * 0.75 * sc;
      ctx.moveTo(gx, gy + 0.75 * sc);
      ctx.quadraticCurveTo(gx + 0.55 * sc, gy - 0.28 * sc, gx + 1.4 * sc, gy - 0.65 * sc);
      ctx.moveTo(gx + 0.45 * sc, gy + 0.85 * sc);
      ctx.quadraticCurveTo(gx + 1.0 * sc, gy - 0.1 * sc, gx + 1.8 * sc, gy - 0.35 * sc);
    }
    ctx.stroke();

    if (v < 0.74) {
      _rhMiniYurt(ctx, -0.6 * sc * s.flipX, -0.7 * sc, 1.28 * sc, pal, lw * 0.9);
    } else {
      ctx.fillStyle = pal.inkMid;
      ctx.beginPath();
      ctx.arc(-0.48 * sc, 0.1 * sc, 0.60 * sc, 0, Math.PI * 2);
      ctx.arc(0.42 * sc, 0.18 * sc, 0.52 * sc, 0, Math.PI * 2);
      ctx.arc(0, -0.42 * sc, 0.44 * sc, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// B NE Taiga & East: tiny log-cabin clearings, stacked timber marks, layered conifer ink clusters
function _rhDrawTaiga(ctx, s, u, pal, lw) {
  const sc = u * s.scale;
  const v = s.variant;

  if (v < 0.46) {
    _rhConiferTree(ctx, -3.0 * sc * s.flipX, -0.7 * sc, 1.65 * sc, pal, lw, s.seed + 1);
    _rhConiferTree(ctx, 2.8 * sc * s.flipX, -0.9 * sc, 1.55 * sc, pal, lw, s.seed + 2);
    _rhMiniHut(ctx, -0.4 * sc * s.flipX, -0.2 * sc, 2.6 * sc, 1.7 * sc, pal, lw, false);

    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lw * 0.82;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const ly = (1.25 + k * 0.44) * sc;
      ctx.moveTo(0.8 * sc * s.flipX, ly);
      ctx.lineTo(3.0 * sc * s.flipX, ly);
    }
    ctx.stroke();
  } else {
    _rhConiferTree(ctx, -2.3 * sc, 0.4 * sc, 1.55 * sc, pal, lw, s.seed + 3);
    _rhConiferTree(ctx, -0.4 * sc, -0.6 * sc, 1.9 * sc, pal, lw, s.seed + 4);
    _rhConiferTree(ctx, 1.6 * sc, 0.2 * sc, 1.65 * sc, pal, lw, s.seed + 5);
    _rhConiferTree(ctx, 3.0 * sc, 0.8 * sc, 1.3 * sc, pal, lw * 0.88, s.seed + 6);
  }
}

// C Southern Mountain Border: pocket valley terraces, tiny mountain huts & cliff pines
function _rhDrawMountainBorder(ctx, s, u, pal, lw) {
  const sc = u * s.scale;
  const v = s.variant;

  if (v < 0.54) {
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lw * 0.80;
    ctx.beginPath();
    for (let t = 0; t < 3; t++) {
      const ty = (0.35 + t * 0.90) * sc;
      const hw = (3.2 - t * 0.50) * sc;
      ctx.moveTo(-hw, ty);
      ctx.quadraticCurveTo(0, ty + 0.58 * sc, hw, ty);
    }
    ctx.stroke();
    _rhMiniHut(ctx, -0.6 * sc * s.flipX, -0.9 * sc, 2.4 * sc, 1.55 * sc, pal, lw, true);
    _rhConiferTree(ctx, 2.4 * sc * s.flipX, -0.7 * sc, 1.55 * sc, pal, lw, s.seed + 3);
  } else {
    _rhConiferTree(ctx, -1.7 * sc, -0.2 * sc, 1.7 * sc, pal, lw, s.seed + 7);
    _rhConiferTree(ctx, 0.4 * sc, -0.8 * sc, 1.9 * sc, pal, lw, s.seed + 8);
    _rhConiferTree(ctx, 2.3 * sc, 0.2 * sc, 1.45 * sc, pal, lw, s.seed + 9);
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = lw * 0.74;
    ctx.beginPath();
    ctx.moveTo(-2.5 * sc, 1.4 * sc);
    ctx.quadraticCurveTo(0, 1.8 * sc, 2.5 * sc, 1.35 * sc);
    ctx.stroke();
  }
}

// SW Estuary: salt drying sheds, reed clumps, tiny skiffs along shore
function _rhDrawEstuary(ctx, s, u, pal, lw) {
  const sc = u * s.scale;
  const v = s.variant;

  if (s.nearWaterDir >= 0 && v < 0.55) {
    _rhMiniHut(ctx, -1.3 * sc, -0.7 * sc, 2.5 * sc, 1.6 * sc, pal, lw, false);

    const ang = s.nearWaterDir * Math.PI * 0.5;
    const bx = Math.cos(ang) * 2.4 * sc;
    const by = Math.sin(ang) * 2.4 * sc;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(ang + Math.PI * 0.5);
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = lw * 0.88;
    ctx.beginPath();
    ctx.moveTo(-1.7 * sc, -0.3 * sc);
    ctx.quadraticCurveTo(0, 0.8 * sc, 1.7 * sc, -0.3 * sc);
    ctx.stroke();
    ctx.strokeStyle = pal.waterInk;
    ctx.lineWidth = lw * 0.68;
    ctx.beginPath();
    ctx.moveTo(-1.4 * sc, 0.95 * sc);
    ctx.quadraticCurveTo(0, 1.25 * sc, 1.4 * sc, 0.95 * sc);
    ctx.stroke();
    ctx.restore();
  } else if (v < 0.74) {
    ctx.beginPath();
    ctx.moveTo(-2.8 * sc, 0.45 * sc);
    ctx.lineTo(2.6 * sc, 0.52 * sc);
    ctx.lineTo(2.55 * sc, 2.5 * sc);
    ctx.lineTo(-2.76 * sc, 2.45 * sc);
    ctx.closePath();
    ctx.fillStyle = pal.paddyWash;
    ctx.fill();
    ctx.strokeStyle = pal.inkMid;
    ctx.lineWidth = lw * 0.74;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-0.1 * sc, 0.45 * sc); ctx.lineTo(-0.1 * sc, 2.5 * sc);
    ctx.moveTo(-2.8 * sc, 1.48 * sc); ctx.lineTo(2.6 * sc, 1.48 * sc);
    ctx.stroke();

    _rhMiniHut(ctx, -1.1 * sc, -0.95 * sc, 2.5 * sc, 1.55 * sc, pal, lw, false);
  } else {
    ctx.strokeStyle = pal.foliage;
    ctx.lineWidth = lw * 0.82;
    ctx.beginPath();
    for (let i = -3; i <= 3; i++) {
      const rx = i * 0.82 * sc;
      const rh = (1.5 + (hash2(s.seed, i + 5, 2) * 1.05)) * sc;
      ctx.moveTo(rx, 0.85 * sc);
      ctx.quadraticCurveTo(rx + 0.32 * sc, 0.85 * sc - rh * 0.6, rx + 0.65 * sc, 0.85 * sc - rh);
    }
    ctx.stroke();
    ctx.strokeStyle = pal.waterInk;
    ctx.lineWidth = lw * 0.68;
    ctx.beginPath();
    ctx.moveTo(-3.0 * sc, 1.15 * sc);
    ctx.quadraticCurveTo(0, 1.42 * sc, 3.0 * sc, 1.10 * sc);
    ctx.stroke();
  }
}

// ---- Public API ----

export function drawRegionalHamlets(ctx, {
  viewW,
  viewH,
  w2s,
  s2w,
  pxPerKm,
  zoom,
  demSampler,
  worldData,
  night = false,
  pureInk = false,
  freeze = false,
} = {}) {
  // Zero cost at continental overview (< 1.80x) AND deep city-interior scale (>= 10.1x)!
  if (zoom < 1.80 || zoom >= 10.1 || !w2s || !s2w || !pxPerKm || pxPerKm <= 0) return;

  // Smooth fade-out across zoom 6.2 -> 10.0 so CityInkPlan blueprints stay spotless at 10x..20x!
  const highZoomFade = 1.0 - _rhSmoothstep(6.2, 10.0, zoom);
  if (highZoomFade <= 0.01) return;

  const worldW = worldData?.meta?.widthKm || 2200;
  const worldH = worldData?.meta?.heightKm || 1400;
  const places = worldData?.places || [];

  const nextKey = _rhComputeCacheKey(places, demSampler);
  if (nextKey !== _rhCacheKey) {
    _RH_CACHE.clear();
    _rhCacheKey = nextKey;
  }

  const [wx0, wy0] = s2w(0, 0);
  const [wx1, wy1] = s2w(viewW, viewH);
  const wxMin = Math.max(0, Math.min(wx0, wx1) - _RH_CELL_KM);
  const wxMax = Math.min(worldW, Math.max(wx0, wx1) + _RH_CELL_KM);
  const wyMin = Math.max(0, Math.min(wy0, wy1) - _RH_CELL_KM);
  const wyMax = Math.min(worldH, Math.max(wy0, wy1) + _RH_CELL_KM);

  const gx0 = Math.max(0, Math.floor(wxMin / _RH_CELL_KM));
  const gx1 = Math.min(Math.floor(worldW / _RH_CELL_KM), Math.floor(wxMax / _RH_CELL_KM));
  const gy0 = Math.max(0, Math.floor(wyMin / _RH_CELL_KM));
  const gy1 = Math.min(Math.floor(worldH / _RH_CELL_KM), Math.floor(wyMax / _RH_CELL_KM));

  const u = pxPerKm;
  const lw = Math.max(0.46, Math.min(1.55, u * 0.25));
  const pal = _rhPalette({ night, pureInk, freeze });

  ctx.save();
  const outerAlpha = ctx.globalAlpha;
  ctx.globalCompositeOperation = night ? 'source-over' : 'multiply';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let gy = gy0; gy <= gy1; gy++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const cellKey = gy * 1024 + gx;
      let cell = _RH_CACHE.get(cellKey);
      if (!cell) {
        if (_RH_CACHE.size > 3200) _RH_CACHE.clear();
        cell = _rhBuildCell(gx, gy, worldW, worldH, demSampler, places);
        _RH_CACHE.set(cellKey, cell);
      }

      // Subtle country footpath between 2 early basin/frontier sites
      if (cell.pathPair) {
        const [a, b] = cell.pathPair;
        const maxRev = Math.max(a.revealZoom, b.revealZoom);
        if (zoom > maxRev) {
          const pathAlpha = _rhSmoothstep(maxRev, maxRev * 1.55, zoom) * 0.40 * highZoomFade;
          if (pathAlpha > 0.02) {
            const [ax, ay] = w2s(a.wx, a.wy);
            const [bx, by] = w2s(b.wx, b.wy);
            const mx = (ax + bx) * 0.5 + (hash2(gx, gy, 41) - 0.5) * 4.5 * u;
            const my = (ay + by) * 0.5 + (hash2(gx, gy, 42) - 0.5) * 4.5 * u;
            ctx.globalAlpha = outerAlpha * pathAlpha;
            ctx.strokeStyle = pal.pathInk;
            ctx.lineWidth = Math.max(0.45, Math.min(1.1, u * 0.20));
            ctx.setLineDash([Math.max(1.8, 1.4 * u), Math.max(2.0, 1.6 * u)]);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.quadraticCurveTo(mx, my, bx, by);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }

      const sites = cell.sites;
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        if (zoom <= s.revealZoom) continue;

        const bloom = _rhSmoothstep(s.revealZoom, s.revealZoom * 1.55, zoom);
        if (bloom <= 0.015) continue;

        const [sx, sy] = w2s(s.wx, s.wy);
        if (sx < -48 || sx > viewW + 48 || sy < -48 || sy > viewH + 48) continue;

        // Soft woodblock engraving opacity (0.42..0.58) harmonizing with baked terrain
        const siteAlpha = bloom * (0.42 + 0.16 * hash2(s.seed, 1, 7)) * highZoomFade;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.globalAlpha = outerAlpha * siteAlpha;

        switch (s.biome) {
          case 'basin':
            _rhDrawBasin(ctx, s, u, pal, lw);
            break;
          case 'frontier':
            _rhDrawFrontier(ctx, s, u, pal, lw);
            break;
          case 'steppe':
            _rhDrawSteppe(ctx, s, u, pal, lw);
            break;
          case 'taiga':
            _rhDrawTaiga(ctx, s, u, pal, lw);
            break;
          case 'mountain_border':
            _rhDrawMountainBorder(ctx, s, u, pal, lw);
            break;
          case 'estuary':
            _rhDrawEstuary(ctx, s, u, pal, lw);
            break;
          default:
            _rhDrawBasin(ctx, s, u, pal, lw);
            break;
        }
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

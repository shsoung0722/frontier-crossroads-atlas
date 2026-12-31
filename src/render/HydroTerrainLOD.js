// ============================================================================
// Multi-Scale Progressive Hydrology (Strahler 1..4) & Topographic LOD Renderer
// ----------------------------------------------------------------------------
// Renders DEM-derived Barnes Priority-Flood / D8 / Strahler Stream Order (1..4)
// tributaries progressively as the camera zooms in (zero popping via Been et al.
// smoothstep ranges!), plus zoom-progressive topographic relief details (basalt
// scree ticks, sandbar grain, wetland reed ticks) and optional DEM-measured
// Summit Spot Elevations (▲ 2,950m) when the Contours & Elevations layer is ON.
// ============================================================================

import { drawPaperInkText, hash2 } from './InkBrush.js';

function htlSmoothstep(e0, e1, x) {
  if (e0 === e1) return x < e0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// Fast spatial-bucket index (100x100 km cells) for 60fps culling of 1,000+ reaches
const _HTL_CELL = 100;
const _HTL_COLS = 22;
const _HTL_ROWS = 14;
let _htlIndexedSrc = null;
let _htlBuckets = null;

function _htlEnsureIndex(hydroData) {
  if (!hydroData || !hydroData.streams) return null;
  if (_htlIndexedSrc === hydroData && _htlBuckets) return _htlBuckets;

  const buckets = new Array(_HTL_COLS * _HTL_ROWS);
  for (let i = 0; i < buckets.length; i++) buckets[i] = [];

  const streams = hydroData.streams;
  for (let i = 0; i < streams.length; i++) {
    const s = streams[i];
    const pts = s.p;
    if (!pts || pts.length < 2) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let j = 0; j < pts.length; j++) {
      const x = pts[j][0], y = pts[j][1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    s._bb = [minX, minY, maxX, maxY];
    s._id = i;

    const c0 = Math.max(0, Math.min(_HTL_COLS - 1, Math.floor(minX / _HTL_CELL)));
    const c1 = Math.max(0, Math.min(_HTL_COLS - 1, Math.floor(maxX / _HTL_CELL)));
    const r0 = Math.max(0, Math.min(_HTL_ROWS - 1, Math.floor(minY / _HTL_CELL)));
    const r1 = Math.max(0, Math.min(_HTL_ROWS - 1, Math.floor(maxY / _HTL_CELL)));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        buckets[r * _HTL_COLS + c].push(s);
      }
    }
  }

  _htlIndexedSrc = hydroData;
  _htlBuckets = buckets;
  return buckets;
}

// Compute smooth progressive alpha for each Strahler stream order
// Order 4 & 3 emerge gently at regional zoom; Order 2 & 1 bloom seamlessly as whisper-fine capillaries!
function _htlOrderAlpha(order, zoom) {
  if (order >= 4) {
    return 0.22 + 0.54 * htlSmoothstep(1.20, 2.8, zoom);
  }
  if (order === 3) {
    return 0.10 + 0.62 * htlSmoothstep(1.50, 3.2, zoom);
  }
  if (order === 2) {
    return htlSmoothstep(2.40, 5.0, zoom) * 0.66;
  }
  // Order 1: fine dendritic mountain rills & upland brooks
  return htlSmoothstep(4.5, 9.0, zoom) * 0.56;
}

// Helper: stroke a smooth quadratic polyline across screen points
function _htlTraceSmoothPath(ctx, pts, w2s) {
  const n = pts.length;
  ctx.beginPath();
  const [sx0, sy0] = w2s(pts[0][0], pts[0][1]);
  ctx.moveTo(sx0, sy0);
  if (n === 2) {
    const [sx1, sy1] = w2s(pts[1][0], pts[1][1]);
    ctx.lineTo(sx1, sy1);
  } else {
    for (let j = 1; j < n - 1; j++) {
      const [px, py] = w2s(pts[j][0], pts[j][1]);
      const [nx, ny] = w2s(pts[j + 1][0], pts[j + 1][1]);
      ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
    }
    const [lx, ly] = w2s(pts[n - 1][0], pts[n - 1][1]);
    ctx.lineTo(lx, ly);
  }
}

// Helper: draw organically tapered watercolor creek (fine headwater tip -> smooth downstream swell!)
// Avoids thick uniform tubes and blunt round-cap junction dots!
function _htlStrokeTaperedStream(ctx, pts, w2s, endWidthPx, color, alpha) {
  const n = pts.length;
  if (n < 2 || alpha <= 0.01) return;
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;

  // For fine hairlines (<= 1.6px) a single smooth quadratic stroke is razor-clean & fast
  if (endWidthPx <= 1.65 || n <= 3) {
    ctx.lineWidth = endWidthPx;
    _htlTraceSmoothPath(ctx, pts, w2s);
    ctx.stroke();
    return;
  }

  // Split into 3 overlapping tapered sub-reaches (upstream tip 0.48x -> mid 0.78x -> mouth 1.00x)
  const i1 = Math.max(1, Math.floor((n - 1) * 0.36));
  const i2 = Math.max(i1 + 1, Math.floor((n - 1) * 0.70));
  const tiers = [
    [0, i1, endWidthPx * 0.52, alpha * 0.84],
    [i1, i2, endWidthPx * 0.80, alpha * 0.94],
    [i2, n - 1, endWidthPx * 1.00, alpha],
  ];
  for (let t = 0; t < tiers.length; t++) {
    const [a, b, lw, al] = tiers[t];
    if (b <= a) continue;
    ctx.lineWidth = lw;
    ctx.globalAlpha = al;
    const sub = pts.slice(a, b + 1);
    _htlTraceSmoothPath(ctx, sub, w2s);
    ctx.stroke();
  }
}

export function drawHydrologyLOD(ctx, {
  viewW,
  viewH,
  w2s,
  s2w,
  pxPerKm,
  zoom,
  hydroData,
  worldData,
  night,
  pureInk,
  freeze,
}) {
  if (!hydroData || !hydroData.streams || hydroData.streams.length === 0) return;
  const buckets = _htlEnsureIndex(hydroData);
  if (!buckets) return;

  // Viewport bounds in world km (with modest margin)
  const [wx0, wy0] = s2w(-30, -30);
  const [wx1, wy1] = s2w(viewW + 30, viewH + 30);
  const minX = Math.min(wx0, wx1), maxX = Math.max(wx0, wx1);
  const minY = Math.min(wy0, wy1), maxY = Math.max(wy0, wy1);

  const c0 = Math.max(0, Math.min(_HTL_COLS - 1, Math.floor(minX / _HTL_CELL)));
  const c1 = Math.max(0, Math.min(_HTL_COLS - 1, Math.floor(maxX / _HTL_CELL)));
  const r0 = Math.max(0, Math.min(_HTL_ROWS - 1, Math.floor(minY / _HTL_CELL)));
  const r1 = Math.max(0, Math.min(_HTL_ROWS - 1, Math.floor(maxY / _HTL_CELL)));

  // Active nearby settlement footprints at deep zoom (6x+) so village interior plans remain 100% clean!
  const closeZoomFade = 1 - htlSmoothstep(9.5, 14.5, zoom);
  if (closeZoomFade <= 0.01) return;

  const activePlaces = [];
  if (zoom >= 5.8 && worldData?.places) {
    for (let pi = 0; pi < worldData.places.length; pi++) {
      const p = worldData.places[pi];
      if (!p || p.vignette === 'sacred') continue;
      if (p.x + 34 < minX || p.x - 34 > maxX || p.y + 34 < minY || p.y - 34 > maxY) continue;
      activePlaces.push(p);
    }
  }
  const planYield = htlSmoothstep(5.8, 9.2, zoom);

  // Collect deduplicated visible reaches with precomputed widths & village-yield alphas
  const seen = new Set();
  const visible = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const cell = buckets[r * _HTL_COLS + c];
      for (let i = 0; i < cell.length; i++) {
        const s = cell[i];
        if (seen.has(s._id)) continue;
        seen.add(s._id);
        const bb = s._bb;
        if (bb[2] < minX || bb[0] > maxX || bb[3] < minY || bb[1] > maxY) continue;
        let oa = _htlOrderAlpha(s.o, zoom);
        if (oa <= 0.015) continue;

        // Complete yield inside unfolded settlement blueprints (checks bounding box against place footprint!)
        if (activePlaces.length > 0 && planYield > 0.01) {
          let inVillage = false;
          for (let pi = 0; pi < activePlaces.length; pi++) {
            const p = activePlaces[pi];
            const rad = p.tier === 1 ? 30 : 24;
            if (bb[2] >= p.x - rad && bb[0] <= p.x + rad && bb[3] >= p.y - rad && bb[1] <= p.y + rad) {
              // Confirm at least one vertex is within radius
              for (let k = 0; k < s.p.length; k++) {
                const dx = s.p[k][0] - p.x, dy = s.p[k][1] - p.y;
                if (dx * dx + dy * dy < rad * rad) {
                  inVillage = true;
                  break;
                }
              }
              if (inVillage) break;
            }
          }
          if (inVillage) {
            oa *= (1 - planYield);
            if (oa <= 0.015) continue;
          }
        }

        // Delicate cartographic watercolor thickness (never thick digital hoses!)
        const orderScale = s.o >= 4 ? 0.42 : (s.o === 3 ? 0.34 : (s.o === 2 ? 0.27 : 0.22));
        const widthPx = Math.max(0.55, Math.min(3.8, s.w * pxPerKm * orderScale));
        visible.push({ s, alpha: oa, widthPx });
      }
    }
  }
  if (visible.length === 0) return;

  // Harmonized translucent Hwacheong (화청) watercolor palette matching the baked 4K rivers!
  // Uses 2 GLOBAL passes (Pass 1: soft feathered ink edge wash; Pass 2: luminous pale water core)
  // so junctions merge seamlessly with ZERO dark cap dots across confluences!
  const washCol = night
    ? (freeze ? 'rgba(136, 176, 192, 1)' : 'rgba(84, 142, 166, 1)')
    : (freeze
      ? 'rgba(154, 182, 196, 1)'
      : (pureInk ? 'rgba(84, 82, 78, 1)' : 'rgba(104, 144, 158, 1)'));
  const coreCol = night
    ? (freeze ? 'rgba(174, 210, 224, 1)' : 'rgba(116, 176, 198, 1)')
    : (freeze
      ? 'rgba(218, 232, 238, 1)'
      : (pureInk ? 'rgba(158, 156, 150, 1)' : 'rgba(164, 198, 206, 1)'));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Global Pass 1: Soft translucent watercolor bank wash (feathers gently into Xuan paper)
  ctx.globalCompositeOperation = (!night && !freeze) ? 'multiply' : 'source-over';
  for (let i = 0; i < visible.length; i++) {
    const { s, alpha, widthPx } = visible[i];
    _htlStrokeTaperedStream(ctx, s.p, w2s, widthPx * 1.28, washCol, alpha * (pureInk ? 0.44 : 0.48));
  }

  // Global Pass 2: Luminous pale Hwacheong water core on top (seamless across ALL junctions!)
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < visible.length; i++) {
    const { s, alpha, widthPx } = visible[i];
    if (widthPx < 0.85) continue;
    _htlStrokeTaperedStream(ctx, s.p, w2s, Math.max(0.55, widthPx * 0.72), coreCol, alpha * (freeze ? 0.74 : 0.68));
  }

  ctx.restore();
}

// Progressive micro-topographic details (zoom >= 2.8x): basalt rim facets, wetland tufts & reeds
export function drawTerrainMicroLOD(ctx, {
  viewW,
  viewH,
  w2s,
  s2w,
  pxPerKm,
  zoom,
  terrainData,
  night,
  pureInk,
  freeze,
}) {
  if (zoom < 2.8 || !terrainData) return;
  const microAlpha = htlSmoothstep(2.8, 6.2, zoom) * (1 - htlSmoothstep(18.0, 32.0, zoom) * 0.35);
  if (microAlpha <= 0.01) return;

  const [wx0, wy0] = s2w(-40, -40);
  const [wx1, wy1] = s2w(viewW + 40, viewH + 40);
  const minX = Math.min(wx0, wx1), maxX = Math.max(wx0, wx1);
  const minY = Math.min(wy0, wy1), maxY = Math.max(wy0, wy1);

  const inkStroke = night ? 'rgba(186, 206, 204, 1)' : (pureInk ? 'rgba(46, 42, 36, 1)' : 'rgba(54, 62, 58, 1)');
  const reedStroke = night ? 'rgba(148, 184, 174, 1)' : (freeze ? 'rgba(104, 114, 118, 1)' : 'rgba(62, 84, 66, 1)');

  ctx.save();
  if (!night) ctx.globalCompositeOperation = 'multiply';
  ctx.lineCap = 'round';

  for (const lk of (terrainData.lakes || [])) {
    if (lk.x + lk.rx * 2 < minX || lk.x - lk.rx * 2 > maxX || lk.y + lk.ry * 2 < minY || lk.y - lk.ry * 2 > maxY) continue;
    const count = lk.kind === 'wetland' ? 22 : (lk.kind === 'caldera' ? 14 : 10);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + hash2(i, Math.round(lk.x), 31) * 0.4;
      const rMul = lk.kind === 'wetland' ? (0.35 + hash2(i, Math.round(lk.y), 47) * 0.85) : (0.94 + hash2(i, 19, 53) * 0.18);
      const wx = lk.x + Math.cos(a) * lk.rx * rMul;
      const wy = lk.y + Math.sin(a) * lk.ry * rMul;
      const [sx, sy] = w2s(wx, wy);
      if (sx < -20 || sx > viewW + 20 || sy < -20 || sy > viewH + 20) continue;

      if (lk.kind === 'caldera') {
        const len = Math.max(2.2, 2.6 * pxPerKm);
        ctx.globalAlpha = microAlpha * 0.30;
        ctx.strokeStyle = inkStroke;
        ctx.lineWidth = Math.max(0.6, 0.32 * pxPerKm);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
        ctx.stroke();
      } else {
        const len = Math.max(2.0, 2.2 * pxPerKm);
        ctx.globalAlpha = microAlpha * 0.32;
        ctx.strokeStyle = reedStroke;
        ctx.lineWidth = Math.max(0.55, 0.26 * pxPerKm);
        ctx.beginPath();
        ctx.moveTo(sx - len, sy);
        ctx.lineTo(sx + len, sy);
        ctx.stroke();
        if (lk.kind === 'wetland' || lk.kind === 'oxbow') {
          ctx.beginPath();
          ctx.moveTo(sx - len * 0.35, sy);
          ctx.lineTo(sx - len * 0.55, sy - len * 0.85);
          ctx.moveTo(sx + len * 0.15, sy);
          ctx.lineTo(sx + len * 0.35, sy - len * 0.95);
          ctx.stroke();
        }
      }
    }
  }

  ctx.restore();
}

// Optional Layer Toggle (Default OFF): DEM-Measured Summit Spot Elevations (▲ 3,060m)
// Paired with real-time Tanaka Illuminated Contours in PaperInkRenderer WebGL2 shader!
export function drawSummitSpotElevations(ctx, {
  viewW,
  viewH,
  w2s,
  pxPerKm,
  zoom,
  terrainData,
  night,
  pureInk,
}) {
  if (!terrainData || !terrainData.summits || terrainData.summits.length === 0) return;
  if (zoom > 16.0) return;

  const layerAlpha = 1 - htlSmoothstep(10.5, 16.0, zoom);
  if (layerAlpha <= 0.01) return;

  const triColor = night ? 'rgba(232, 238, 232, 0.92)' : 'rgba(54, 34, 20, 0.92)';
  const sacredTri = night ? 'rgba(236, 118, 96, 0.96)' : 'rgba(168, 42, 32, 0.96)';
  const textCol = night ? 'rgba(226, 234, 228, 0.94)' : 'rgba(48, 30, 18, 0.92)';
  const paperTone = night ? 'rgba(15, 22, 25, 0.78)' : 'rgba(246, 239, 224, 0.78)';

  ctx.save();
  for (let i = 0; i < terrainData.summits.length; i++) {
    const s = terrainData.summits[i];
    // Show 대영산 + top 14 major summits from 1x; secondary peaks reveal progressively 1.4x -> 3.2x!
    const rankAlpha = (s.sacred || i < 14)
      ? 1.0
      : (i < 28 ? htlSmoothstep(1.30, 2.30, zoom) : htlSmoothstep(2.1, 3.6, zoom));
    const a = layerAlpha * rankAlpha;
    if (a <= 0.02) continue;

    // Keep 대영산 trig marker perched cleanly on the NE rim crest so its label NEVER touches 천호 lake!
    const sxWorld = s.sacred ? Math.max(s.x, 1952) : s.x;
    const syWorld = s.sacred ? Math.min(s.y, 568) : s.y;
    const [sx, sy] = w2s(sxWorld, syWorld);
    if (sx < -60 || sx > viewW + 60 || sy < -40 || sy > viewH + 40) continue;

    const triR = Math.max(s.sacred ? 4.8 : 3.2, Math.min(s.sacred ? 9.5 : 6.4, (s.sacred ? 4.8 : 3.2) * Math.sqrt(zoom)));
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = s.sacred ? sacredTri : triColor;
    ctx.beginPath();
    ctx.moveTo(sx, sy - triR);
    ctx.lineTo(sx + triR * 0.90, sy + triR * 0.74);
    ctx.lineTo(sx - triR * 0.90, sy + triR * 0.74);
    ctx.closePath();
    ctx.fill();
    if (s.sacred) {
      ctx.fillStyle = night ? '#121a1d' : '#f6eedc';
      ctx.beginPath();
      ctx.arc(sx, sy + triR * 0.14, triR * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const fs = Math.max(9.5, Math.min(s.sacred ? 15.5 : 13.0, (s.sacred ? 12.2 : 9.6) * Math.pow(zoom, 0.26)));
    const label = s.sacred
      ? `${s.m.toLocaleString()}m`
      : `${s.m.toLocaleString()}m`;
    drawPaperInkText(ctx, label, sx, sy - triR - 2.5, {
      fontSize: fs,
      fontWeight: '400',
      fontRole: s.sacred ? 'grand' : 'brush',
      color: s.sacred ? sacredTri : textCol,
      paperTone,
      alpha: a,
      night,
      align: 'center',
      baseline: 'bottom',
      softClear: true,
    });
  }
  ctx.restore();
}

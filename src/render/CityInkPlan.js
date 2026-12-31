// ============================================================================
// Watabou-Inspired East Asian Ink-Scroll Urban Plan Renderer (Semantic Zoom)
// ----------------------------------------------------------------------------
// Renders all 12 major hubs as authentic traditional East Asian ink-drawn
// architectural plans when zooming past 5.5x..45x:
//   - Outer terraced farmlands, winding approach roads, canals & moats
//   - Plan-type-specific fortifications (double walls, barbican gates 옹성,
//     corner watchtowers 각루, mountain ridge ramparts, wooden palisades 목책)
//   - 160-320 procedurally packed East Asian courtyard & hipped-roof compounds
//     (기옥/중정 가옥) filling organic wards around avenues & clickable districts
//   - Interactive district highlighting & hit-testing on the canvas
// ============================================================================

import { makeRng, strokeHandInked, drawPaperInkText } from './InkBrush.js';

const PLAN_CACHE = new Map();

function citySmoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Deterministically generate organic urban blocks & roof compounds per city
function getCityLayout(place) {
  const cacheKey = `${place.id}_${place.planSeed || 1}_${(place.districts || []).length}`;
  if (PLAN_CACHE.has(cacheKey)) return PLAN_CACHE.get(cacheKey);

  const rng = makeRng(place.planSeed || 104729);
  const pt = place.planType || 'satellite';
  const isWalled = ['capital', 'garrison', 'satellite', 'riverfort', 'mountain', 'citadel'].includes(pt);
  const isGate = pt === 'gate';
  const isPalisade = ['market', 'mine', 'saltport'].includes(pt);
  const isOpen = ['confluence', 'exile'].includes(pt);

  // Blueprint extents in local "city units" (-halfW..+halfW, -halfH..+halfH)
  const halfW = pt === 'capital' ? 6.8 : (pt === 'garrison' ? 6.0 : (isGate ? 5.6 : 5.4));
  const halfH = pt === 'capital' ? 6.4 : (pt === 'garrison' ? 5.6 : (isGate ? 6.2 : 4.8));

  const districts = place.districts || [];
  const overlapsDistrict = (x, y, w, h, pad = 0.25) => {
    for (const d of districts) {
      if (Math.abs(x - d.rx) < (w + d.rw) * 0.5 + pad && Math.abs(y - d.ry) < (h + d.rh) * 0.5 + pad) {
        return true;
      }
    }
    return false;
  };

  // Generate 160-280 packed traditional East Asian tiled courtyard buildings (기옥/초가)
  const houses = [];
  const targetCount = pt === 'capital' ? 280 : (pt === 'garrison' || pt === 'confluence' ? 190 : 125);
  const cell = 0.58;
  for (let gx = -halfW + 0.55; gx <= halfW - 0.55; gx += cell) {
    for (let gy = -halfH + 0.55; gy <= halfH - 0.55; gy += cell) {
      if (houses.length >= targetCount) break;
      const x = gx + (rng() - 0.5) * 0.26;
      const y = gy + (rng() - 0.5) * 0.26;

      // Keep axial main boulevards & canal corridors clean!
      if (Math.abs(x) < 0.42 || Math.abs(y) < 0.42) continue;
      if (pt === 'capital' && Math.abs(x - 2.35) < 0.62) continue; // inner canal
      if (isGate && Math.abs(x) < 1.15) continue; // canyon wall zone

      // Radial shape mask for organic / mountain / open towns
      const rn = Math.hypot(x / halfW, y / halfH);
      if (isOpen && rn > 0.88 + rng() * 0.22) continue;
      if ((pt === 'mountain' || pt === 'citadel') && rn > 0.90) continue;
      if (isWalled && (Math.abs(x) > halfW - 0.52 || Math.abs(y) > halfH - 0.52)) continue;
      if (overlapsDistrict(x, y, 0.48, 0.42, 0.22)) continue;
      if (rng() < (isOpen ? 0.34 : 0.20)) continue;

      const horizontal = rng() < 0.56;
      const w = horizontal ? 0.32 + rng() * 0.30 : 0.20 + rng() * 0.16;
      const h = horizontal ? 0.20 + rng() * 0.16 : 0.32 + rng() * 0.30;
      const courtyard = rng() < (pt === 'capital' ? 0.34 : 0.18);
      const rot = (isWalled || isPalisade) ? (rng() - 0.5) * 0.06 : (rng() - 0.5) * 0.42;
      houses.push({ x, y, w, h, rot, courtyard, shade: 0.72 + rng() * 0.28 });
    }
  }

  // Outer suburban terraced farm plots & approach lanes
  const farms = [];
  const farmCount = pt === 'mine' || pt === 'citadel' ? 8 : 26;
  for (let i = 0; i < farmCount; i++) {
    const ang = (i / farmCount) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    const dist = Math.max(halfW, halfH) + 1.3 + rng() * 3.4;
    const fx = Math.cos(ang) * dist;
    const fy = Math.sin(ang) * dist * 0.88;
    const fw = 1.4 + rng() * 1.9;
    const fh = 0.9 + rng() * 1.25;
    const rot = ang + (rng() - 0.5) * 0.5;
    farms.push({ x: fx, y: fy, w: fw, h: fh, rot, stripes: 3 + Math.floor(rng() * 4) });
  }

  // Outer scattered pine/cypress clusters around walls & hills
  const trees = [];
  for (let i = 0; i < 42; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = Math.max(halfW, halfH) + 0.7 + rng() * 4.5;
    trees.push({
      x: Math.cos(ang) * dist,
      y: Math.sin(ang) * dist * 0.92,
      r: 0.22 + rng() * 0.24,
      dark: 0.5 + rng() * 0.4,
    });
  }

  // Riverboat junks for port / confluence / riverfort hubs
  const boats = [];
  if (['confluence', 'riverfort', 'saltport', 'capital'].includes(pt)) {
    const bxBase = pt === 'capital' ? 2.35 : (pt === 'saltport' ? 0 : 0.4);
    const byBase = pt === 'capital' ? 3.5 : (pt === 'riverfort' ? 4.3 : 3.2);
    for (let i = 0; i < 6; i++) {
      boats.push({
        x: bxBase + (i - 2.5) * (pt === 'capital' ? 0.14 : 1.05) + (rng() - 0.5) * 0.25,
        y: byBase + (pt === 'capital' ? (i - 2.5) * 0.75 : (rng() - 0.5) * 0.45),
        ang: pt === 'capital' ? Math.PI * 0.5 + (rng() - 0.5) * 0.15 : (rng() - 0.5) * 0.25,
        len: 0.55 + rng() * 0.30,
      });
    }
  }

  const layout = { halfW, halfH, isWalled, isGate, isPalisade, isOpen, houses, farms, trees, boats };
  PLAN_CACHE.set(cacheKey, layout);
  return layout;
}

// Unit scale in world km so city blueprints unfold generously at 12x..38x zoom
export function getCityUnitKm(place) {
  return place.tier === 1 ? 2.55 : 2.05;
}

// Draw one traditional East Asian hipped-gable tile roof (기와지붕) in ink!
function drawInkRoof(ctx, x, y, w, h, rot, inkCol, roofFill, highlightCol, courtyard = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  // Soft ink ground shadow (SE)
  ctx.fillStyle = 'rgba(28, 25, 21, 0.16)';
  ctx.fillRect(-w * 0.5 + 1.5, -h * 0.5 + 1.8, w, h);

  ctx.fillStyle = roofFill;
  ctx.strokeStyle = inkCol;
  ctx.lineWidth = Math.max(0.7, Math.min(1.4, w * 0.08));

  if (courtyard && w > 8 && h > 8) {
    // Traditional ㅁ-shaped courtyard house (중정 기옥)
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
    ctx.fillStyle = highlightCol;
    ctx.fillRect(-w * 0.22, -h * 0.22, w * 0.44, h * 0.44);
    ctx.strokeRect(-w * 0.22, -h * 0.22, w * 0.44, h * 0.44);
  } else {
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
    // Roof ridge line (용마루) catching subtle light
    ctx.strokeStyle = highlightCol;
    ctx.lineWidth = Math.max(0.6, Math.min(1.1, Math.min(w, h) * 0.10));
    ctx.beginPath();
    if (w >= h) {
      ctx.moveTo(-w * 0.36, 0); ctx.lineTo(w * 0.36, 0);
    } else {
      ctx.moveTo(0, -h * 0.36); ctx.lineTo(0, h * 0.36);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawCityInkPlan(ctx, place, worldToScreen, pxPerKm, opts = {}) {
  const {
    alpha = 1,
    night = false,
    pureInk = false,
    freeze = false,
    selectedDistrictId = null,
    hoveredDistrictId = null,
  } = opts;
  if (alpha <= 0.01) return;

  const layout = getCityLayout(place);
  const unitKm = getCityUnitKm(place);
  const u = unitKm * pxPerKm; // screen px per local city unit!
  if (u < 4) return;

  const [cx, cy] = worldToScreen(place.x, place.y);
  const toS = (rx, ry) => [cx + rx * u, cy + ry * u];

  // Authentic Sumi-e / Xuan-paper urban palette
  const P = night ? {
    paperBg: 'rgba(18, 26, 29, 0.84)',
    ink: 'rgba(218, 228, 226, 0.88)',
    inkSoft: 'rgba(176, 194, 192, 0.45)',
    wallFill: 'rgba(42, 56, 60, 0.92)',
    wallStroke: 'rgba(220, 232, 228, 0.86)',
    road: 'rgba(195, 182, 152, 0.18)',
    roof: 'rgba(54, 72, 76, 0.86)',
    roofHi: 'rgba(175, 195, 192, 0.38)',
    water: freeze ? 'rgba(165, 198, 210, 0.46)' : 'rgba(48, 92, 108, 0.62)',
    farm: 'rgba(72, 92, 74, 0.22)',
    seal: 'rgba(212, 86, 70, 0.85)',
    distFill: 'rgba(34, 48, 52, 0.82)',
    distPalace: 'rgba(116, 48, 42, 0.45)',
    distMarket: 'rgba(128, 96, 50, 0.38)',
    distHi: 'rgba(216, 94, 76, 0.34)',
    labelHalo: 'rgba(16, 24, 27, 0.88)',
  } : {
    paperBg: 'rgba(241, 233, 215, 0.78)',
    ink: 'rgba(34, 31, 27, 0.88)',
    inkSoft: 'rgba(66, 60, 52, 0.42)',
    wallFill: 'rgba(68, 63, 56, 0.85)',
    wallStroke: 'rgba(30, 27, 23, 0.92)',
    road: 'rgba(155, 134, 98, 0.22)',
    roof: pureInk ? 'rgba(78, 75, 70, 0.56)' : 'rgba(74, 82, 84, 0.58)',
    roofHi: 'rgba(242, 235, 218, 0.68)',
    water: freeze
      ? 'rgba(224, 234, 238, 0.78)'
      : (pureInk ? 'rgba(154, 152, 145, 0.52)' : 'rgba(128, 166, 178, 0.62)'),
    farm: pureInk ? 'rgba(115, 110, 98, 0.14)' : 'rgba(122, 142, 102, 0.18)',
    seal: 'rgba(168, 44, 34, 0.86)',
    distFill: 'rgba(235, 225, 202, 0.82)',
    distPalace: pureInk ? 'rgba(164, 52, 42, 0.16)' : 'rgba(164, 56, 44, 0.18)',
    distMarket: pureInk ? 'rgba(92, 84, 70, 0.14)' : 'rgba(170, 126, 58, 0.18)',
    distHi: 'rgba(178, 48, 36, 0.24)',
    labelHalo: 'rgba(244, 237, 221, 0.92)',
  };

  ctx.save();
  ctx.globalAlpha = alpha;

  const hw = layout.halfW * u;
  const hh = layout.halfH * u;

  // 1. Soft hanji clearing halo so the city architectural plan breathes crisply over underlying relief
  const radBg = Math.max(hw, hh) * 1.48;
  const bgGrad = ctx.createRadialGradient(cx, cy, radBg * 0.45, cx, cy, radBg);
  bgGrad.addColorStop(0, P.paperBg);
  bgGrad.addColorStop(1, 'rgba(241,233,215,0)');
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radBg, 0, Math.PI * 2);
  ctx.fill();

  // 2. Outer suburban terraced farmlands (성외 둔전/계단식 논밭)
  ctx.save();
  ctx.globalAlpha = alpha * 0.56;
  for (const fm of layout.farms) {
    const [fx, fy] = toS(fm.x, fm.y);
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(fm.rot);
    const fw = fm.w * u, fh = fm.h * u;
    ctx.fillStyle = P.farm;
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.55, u * 0.03);
    ctx.fillRect(-fw * 0.5, -fh * 0.5, fw, fh);
    ctx.strokeRect(-fw * 0.5, -fh * 0.5, fw, fh);
    // Furrow lines
    ctx.beginPath();
    for (let s = 1; s < fm.stripes; s++) {
      const sy = -fh * 0.5 + (fh * s) / fm.stripes;
      ctx.moveTo(-fw * 0.48, sy); ctx.lineTo(fw * 0.48, sy);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // 3. Surrounding ink-dot pine clusters
  for (const tr of layout.trees) {
    const [tx, ty] = toS(tr.x, tr.y);
    const r = tr.r * u;
    ctx.fillStyle = pureInk || night ? P.inkSoft : 'rgba(66, 86, 66, 0.34)';
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // 4. Outer moat & inner urban canal (해자 / 분지 내천)
  if (place.planType === 'capital' || place.planType === 'garrison' || place.planType === 'satellite') {
    const moatPad = u * 0.62;
    ctx.strokeStyle = P.water;
    ctx.lineWidth = u * 0.55;
    ctx.strokeRect(cx - hw - moatPad, cy - hh - moatPad, (hw + moatPad) * 2, (hh + moatPad) * 2);
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = 0.85;
    ctx.strokeRect(cx - hw - moatPad - u * 0.27, cy - hh - moatPad - u * 0.27, (hw + moatPad + u * 0.27) * 2, (hh + moatPad + u * 0.27) * 2);
  }
  if (place.planType === 'capital') {
    // Flowing inner canal (분지 내천) with 3 stone arch bridges!
    const canalX = cx + 2.35 * u;
    ctx.fillStyle = P.water;
    ctx.fillRect(canalX - u * 0.34, cy - hh - u * 1.4, u * 0.68, hh * 2 + u * 2.8);
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(canalX - u * 0.34, cy - hh - u * 1.4); ctx.lineTo(canalX - u * 0.34, cy + hh + u * 1.4);
    ctx.moveTo(canalX + u * 0.34, cy - hh - u * 1.4); ctx.lineTo(canalX + u * 0.34, cy + hh + u * 1.4);
    ctx.stroke();
    // 3 stone canal bridges (내천 삼교)
    [-2.4, 0, 2.7].forEach((by) => {
      const sy = cy + by * u;
      ctx.fillStyle = P.paperBg;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = 1.2;
      ctx.fillRect(canalX - u * 0.48, sy - u * 0.22, u * 0.96, u * 0.44);
      ctx.strokeRect(canalX - u * 0.48, sy - u * 0.22, u * 0.96, u * 0.44);
    });
  }

  // 5. Axial grand avenues & organic urban road grid (방리 가로망)
  ctx.fillStyle = P.road;
  ctx.fillRect(cx - hw - u * 1.2, cy - u * 0.28, hw * 2 + u * 2.4, u * 0.56);
  ctx.fillRect(cx - u * 0.28, cy - hh - u * 1.2, u * 0.56, hh * 2 + u * 2.4);

  // Secondary ward lanes
  ctx.strokeStyle = P.inkSoft;
  ctx.lineWidth = Math.max(0.6, u * 0.045);
  for (let gx = -Math.floor(layout.halfW - 1); gx <= Math.floor(layout.halfW - 1); gx += 1.6) {
    if (Math.abs(gx) < 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(cx + gx * u, cy - hh * 0.92);
    ctx.lineTo(cx + gx * u, cy + hh * 0.92);
    ctx.stroke();
  }
  for (let gy = -Math.floor(layout.halfH - 1); gy <= Math.floor(layout.halfH - 1); gy += 1.6) {
    if (Math.abs(gy) < 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.92, cy + gy * u);
    ctx.lineTo(cx + hw * 0.92, cy + gy * u);
    ctx.stroke();
  }

  // 6. Hundreds of procedurally packed East Asian tile-roof compounds (기와지붕 방리 블록!)
  for (const h of layout.houses) {
    const [hx, hy] = toS(h.x, h.y);
    drawInkRoof(ctx, hx, hy, h.w * u, h.h * u, h.rot, P.inkSoft, P.roof, P.roofHi, h.courtyard);
  }

  // 7. Fortification Ramparts, Corner Watchtowers (각루) & Curved Barbicans (옹성)!
  if (layout.isWalled) {
    const wallW = Math.max(2.6, u * 0.28);
    ctx.strokeStyle = P.wallFill;
    ctx.lineWidth = wallW;
    ctx.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2);

    // Crisp hand-inked double rampart outline
    ctx.strokeStyle = P.wallStroke;
    ctx.lineWidth = Math.max(1.0, u * 0.06);
    ctx.strokeRect(cx - hw - wallW * 0.45, cy - hh - wallW * 0.45, hw * 2 + wallW * 0.9, hh * 2 + wallW * 0.9);
    ctx.strokeRect(cx - hw + wallW * 0.45, cy - hh + wallW * 0.45, hw * 2 - wallW * 0.9, hh * 2 - wallW * 0.9);

    // 4 Corner Watchtowers (각루)
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      const tx = cx + sx * hw, ty = cy + sy * hh;
      const tr = u * 0.36;
      ctx.fillStyle = P.wallFill;
      ctx.strokeStyle = P.wallStroke;
      ctx.lineWidth = 1.2;
      ctx.fillRect(tx - tr, ty - tr, tr * 2, tr * 2);
      ctx.strokeRect(tx - tr, ty - tr, tr * 2, tr * 2);
    });

    // 4 Semicircular Barbican Gates (옹성) opening onto main avenues!
    const gates = [
      { x: cx, y: cy - hh, start: Math.PI, end: 0 },       // North gate
      { x: cx, y: cy + hh, start: 0, end: Math.PI },       // South gate
      { x: cx - hw, y: cy, start: Math.PI * 0.5, end: Math.PI * 1.5 }, // West gate
      { x: cx + hw, y: cy, start: -Math.PI * 0.5, end: Math.PI * 0.5 }, // East gate
    ];
    gates.forEach((g) => {
      ctx.beginPath();
      ctx.arc(g.x, g.y, u * 0.68, g.start, g.end);
      ctx.strokeStyle = P.wallStroke;
      ctx.lineWidth = Math.max(2.0, u * 0.16);
      ctx.stroke();
      // Gatehouse roof pavilion (문루)
      drawInkRoof(ctx, g.x, g.y, u * 0.72, u * 0.44, (g.y === cy) ? Math.PI * 0.5 : 0, P.wallStroke, P.seal, P.roofHi, false);
    });
  } else if (layout.isGate) {
    // 서부 대관문: Triple nested canyon-blocking walls (삼중 옹성 관문!)
    [-1.1, 0, 1.1].forEach((ox, idx) => {
      const gx = cx + ox * u;
      ctx.strokeStyle = P.wallStroke;
      ctx.lineWidth = idx === 1 ? Math.max(3.2, u * 0.34) : Math.max(2.0, u * 0.22);
      ctx.beginPath();
      ctx.moveTo(gx, cy - hh);
      ctx.lineTo(gx, cy - u * 0.45);
      ctx.moveTo(gx, cy + u * 0.45);
      ctx.lineTo(gx, cy + hh);
      ctx.stroke();
      // Gate arch pavilion
      drawInkRoof(ctx, gx, cy, u * 0.52, u * 0.85, 0, P.wallStroke, P.seal, P.roofHi, false);
    });
  } else if (layout.isPalisade) {
    // Timber palisade perimeter (목책)
    const pts = [
      [cx - hw, cy - hh * 0.88], [cx + hw, cy - hh * 0.88],
      [cx + hw, cy + hh * 0.88], [cx - hw, cy + hh * 0.88],
    ];
    strokeHandInked(ctx, pts, { width: Math.max(1.8, u * 0.14), color: P.wallStroke, dash: [4, 2.5], closed: true, seed: place.planSeed || 9 });
  }

  // 8. Moored wooden river junks / cargo boats (강배/나루터)
  for (const b of layout.boats) {
    const [bx, by] = toS(b.x, b.y);
    const bl = b.len * u, bw = bl * 0.32;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(b.ang);
    ctx.fillStyle = P.paperBg;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-bl * 0.5, 0);
    ctx.quadraticCurveTo(0, -bw, bl * 0.5, 0);
    ctx.quadraticCurveTo(0, bw, -bl * 0.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 9. Named Interactive Districts (with distinct traditional architectural icons + hover/click highlight!)
  const districts = place.districts || [];
  for (const d of districts) {
    const [dx, dy] = toS(d.rx, d.ry);
    const dw = d.rw * u;
    const dh = d.rh * u;
    const isSel = d.id === selectedDistrictId;
    const isHov = d.id === hoveredDistrictId;

    let fill = P.distFill;
    if (isSel || isHov) fill = P.distHi;
    else if (d.kind === 'palace') fill = P.distPalace;
    else if (d.kind === 'market') fill = P.distMarket;

    ctx.save();
    // Compound enclosure wall
    ctx.fillStyle = fill;
    ctx.strokeStyle = (isSel || isHov) ? P.seal : P.ink;
    ctx.lineWidth = (isSel || isHov) ? 2.2 : (d.kind === 'palace' ? 1.8 : 1.15);
    ctx.beginPath();
    ctx.roundRect(dx - dw * 0.5, dy - dh * 0.5, dw, dh, Math.max(2, u * 0.08));
    ctx.fill();
    ctx.stroke();

    // Inner double wall for palace / command HQ (내성/관아)
    if (d.kind === 'palace') {
      const p = Math.max(3, u * 0.14);
      ctx.lineWidth = 0.9;
      ctx.strokeRect(dx - dw * 0.5 + p, dy - dh * 0.5 + p, dw - p * 2, dh - p * 2);
      // Grand tiered roof inside compound
      drawInkRoof(ctx, dx, dy - dh * 0.12, dw * 0.42, dh * 0.24, 0, P.ink, P.seal, P.roofHi, false);
    } else if (d.kind === 'warehouse') {
      // Twin long granary/salt storehouses positioned cleanly above district label
      drawInkRoof(ctx, dx - dw * 0.22, dy - dh * 0.17, dw * 0.24, dh * 0.30, 0, P.inkSoft, P.roof, P.roofHi, false);
      drawInkRoof(ctx, dx + dw * 0.22, dy - dh * 0.17, dw * 0.24, dh * 0.30, 0, P.inkSoft, P.roof, P.roofHi, false);
    }

    // Paper-soaked woodblock district label (multiply ink + soft feathered paper breath)
    const paperTone = night ? 'rgba(18, 26, 29, 0.58)' : 'rgba(243, 236, 220, 0.58)';
    const maxFitFs = (dw * 0.86) / Math.max(2, (d.name || '').length);
    const fontSize = Math.min(20, u * 0.38, maxFitFs);
    if (fontSize >= 6.0 && d.name) {
      const lblFade = citySmoothstep(6.0, 9.0, fontSize);
      const labelY = (d.kind === 'palace' || d.kind === 'warehouse') ? dy + dh * 0.21 : dy;
      ctx.save();
      ctx.globalAlpha = 1;
      drawPaperInkText(ctx, d.name, dx, labelY, {
        fontSize,
        fontWeight: (isSel || d.kind === 'palace') ? '700' : '600',
        color: (isSel || isHov) ? P.seal : P.ink,
        paperTone,
        alpha: alpha * lblFade,
        night,
        align: 'center',
        baseline: 'middle',
        softClear: true,
        letterSpacing: fontSize >= 11 ? fontSize * 0.04 : 0,
      });
      ctx.restore();
    }
    ctx.restore();
  }

  // 10. Paper-soaked Woodblock City Blueprint Cartouche above the North Wall
  const titlePaperTone = night ? 'rgba(18, 26, 29, 0.58)' : 'rgba(243, 236, 220, 0.58)';
  const titleSize = Math.min(34, u * 0.65);
  if (titleSize >= 8.0) {
    const titleText = `${place.name} 도성도`;
    const ty = cy - hh - u * 1.15;
    ctx.save();
    ctx.globalAlpha = 1;
    drawPaperInkText(ctx, titleText, cx, ty, {
      fontSize: titleSize,
      fontWeight: '700',
      color: P.ink,
      paperTone: titlePaperTone,
      alpha: alpha * citySmoothstep(8.0, 12.0, titleSize),
      night,
      align: 'center',
      baseline: 'bottom',
      softClear: true,
      letterSpacing: titleSize * 0.07,
    });
    ctx.restore();
  }

  ctx.restore();
}

export function hitTestCityDistrict(place, wx, wy) {
  if (!place || !place.hasPlan || !place.districts) return null;
  const unitKm = getCityUnitKm(place);
  const lx = (wx - place.x) / unitKm;
  const ly = (wy - place.y) / unitKm;
  for (const d of place.districts) {
    if (Math.abs(lx - d.rx) <= d.rw * 0.5 && Math.abs(ly - d.ry) <= d.rh * 0.5) {
      return d;
    }
  }
  return null;
}

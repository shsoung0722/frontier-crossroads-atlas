// ============================================================================
// High-DPI Woodblock & Sumi-e World-Space Cartographic Overlay Renderer
// ----------------------------------------------------------------------------
// Renders all cartographic layers strictly in world-space (km * pxPerKm) atop
// the WebGL2 Xuan-paper terrain canvas, unified in traditional East Asian
// woodblock/sumi-e craft:
//   - Optional political/strategic overlays (factions, trade/salt routes,
//     smuggling trails, beacon chains, metric grid — OFF by default)
//   - Subtle antique brushed old roads (layers.oldRoads — ON by default)
//   - Progressive blue-noise regional hamlets (layers.hamlets — ON by default)
//   - World-space curved calligraphic terrain labels (softClear + multiply)
//   - Semantic-zoom Watabou-style East Asian city ink plans (6x -> 9x crossfade)
//   - Painter-sorted pictorial Dongguk Daejido settlement vignettes & world-space
//     woodblock labels with zero popping (Been et al. smoothstep ranges)
//   - World-space antique scroll title cartouche & cinnabar imperial seal
//   - Live Editor vertex/spline handles & Ink Compass distance ruler
// ============================================================================

import {
  catmullRomScreen,
  strokeHandInked,
  strokeBrushLine,
  drawCinnabarSeal,
  drawPaperInkText,
  drawCurvedCalligraphyLabel,
} from './InkBrush.js';
import { drawPlaceVignette } from './WoodblockVignette.js';
import { drawRegionalHamlets } from './RegionalHamlets.js';
import { drawCityInkPlan, hasDetailedPlan } from './CityInkPlan.js';
import {
  drawHydrologyLOD,
  drawTerrainMicroLOD,
  drawSummitSpotElevations,
} from './HydroTerrainLOD.js';

function ovHexToRgba(hex, a) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#2e5d56');
  if (!m) return `rgba(46,93,86,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}

function ovSmoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// World-space vertical label clearance above each vignette center (in km),
// matched tightly to WoodblockVignette.js top roof/wall/pennant/bridge extents
function ovGetLabelOffsetKm(place) {
  const v = place.vignette || '';
  const cat = place.cat || '';
  const name = String(place.name || '');
  if (v === 'sacred') return 26.0;
  if (v === 'capital' || place.planType === 'capital') return 11.8;
  if (v === 'market') return 11.0;
  if (v === 'garrison') return 10.6;
  if (v === 'bridge_stone' || v === 'bridge_wood' || cat === 'bridge') {
    const a = Number.isFinite(place.angle) ? place.angle : 0;
    const halfSpan = v === 'bridge_wood' ? 9.6 : 10.2;
    const halfThick = v === 'bridge_wood' ? 3.2 : 4.0;
    return Math.abs(Math.sin(a)) * halfSpan + Math.abs(Math.cos(a)) * halfThick + 2.2;
  }
  if (v === 'gate') return 8.4;
  if (v === 'citadel' || v === 'mountain' || v === 'mine') return 8.2;
  if (v === 'confluence') return 8.0;
  if (v === 'relay' || name.includes('역참')) return 8.4;
  if (v === 'town') return 7.6;
  if (v === 'nomad') return 7.4;
  if (v === 'pass' || cat === 'terrain' || cat === 'landmark') return 7.2;
  if (v === 'port') return 6.8;
  if (v === 'dunjeon') return 6.2;
  if (v === 'village') return 5.8;
  if (place.tier === 1) return 10.2;
  if (place.tier === 2) return 7.6;
  return 6.0;
}

function ovPointToPolylineDistKm(px, py, pts) {
  if (!pts || pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(px - pts[0][0], py - pts[0][1]);
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 1e-6) {
      t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    }
    const d = Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
    if (d < best) best = d;
  }
  return best;
}

export class OverlayRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  render(viewW, viewH, dpr, worldData, viewState, editorState = null) {
    const pw = Math.max(1, Math.round(viewW * dpr));
    const ph = Math.max(1, Math.round(viewH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, viewW, viewH);

    const {
      cx,
      cy,
      pxPerKm,
      zoom,
      styleMode,
      season,
      layers,
      demSampler = null,
      hydroData = null,
      terrainData = null,
      selectedPlaceId,
      hoveredPlaceId,
      selectedDistrictId,
      hoveredDistrictId,
      measurePts,
    } = viewState;
    const night = styleMode === 2;
    const pureInk = styleMode === 1;
    const freeze = season === 'freeze';

    const w2s = (wx, wy) => [
      viewW * 0.5 + (wx - cx) * pxPerKm,
      viewH * 0.5 + (wy - cy) * pxPerKm,
    ];
    const s2w = (sx, sy) => [
      cx + (sx - viewW * 0.5) / pxPerKm,
      cy + (sy - viewH * 0.5) / pxPerKm,
    ];

    const ink = night ? 'rgba(224, 234, 231, 0.92)' : 'rgba(24, 19, 14, 0.93)';
    const inkSoft = night ? 'rgba(182, 200, 198, 0.78)' : 'rgba(46, 38, 29, 0.85)';
    const inkMinor = night ? 'rgba(196, 212, 210, 0.84)' : 'rgba(36, 29, 22, 0.87)';
    const paperTone = night
      ? 'rgba(15, 22, 25, 0.58)'
      : (freeze ? 'rgba(182, 189, 199, 0.52)' : (pureInk ? 'rgba(189, 177, 149, 0.52)' : 'rgba(192, 173, 136, 0.52)'));
    const halo = night
      ? 'rgba(15, 22, 25, 0.88)'
      : (freeze ? 'rgba(182, 189, 199, 0.82)' : (pureInk ? 'rgba(189, 177, 149, 0.82)' : 'rgba(192, 173, 136, 0.82)'));
    const cinnabar = night ? 'rgba(220, 94, 76, 0.92)' : 'rgba(166, 42, 32, 0.92)';

    // Clip gracefully to the 2200x1400 map scroll bounds
    const [mx0, my0] = w2s(0, 0);
    const [mx1, my1] = w2s(worldData.meta.widthKm, worldData.meta.heightKm);
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx0, my0, mx1 - mx0, my1 - my0);
    ctx.clip();

    // --- LAYER 1: EDITABLE FACTION TERRITORIAL WASHES & HAND-INKED BORDERS (OFF by default) ---
    if (layers.borders) {
      const borderFade = Math.max(0.22, Math.min(1, 1.35 - zoom * 0.08));
      const editingFactionId = editorState?.active && editorState.selectedType === 'faction' ? editorState.selectedId : null;

      for (const fac of (worldData.factions || [])) {
        if (!fac.polygon || fac.polygon.length < 3) continue;
        const sPts = fac.polygon.map(([px, py]) => w2s(px, py));
        const isEditingThis = fac.id === editingFactionId;
        const smooth = catmullRomScreen(sPts, 6, true);

        ctx.save();
        ctx.globalAlpha = borderFade * (isEditingThis ? 1.0 : 0.88);
        ctx.beginPath();
        smooth.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();

        if (!pureInk) {
          ctx.fillStyle = ovHexToRgba(fac.color, isEditingThis ? 0.14 : (night ? 0.10 : 0.065));
          ctx.fill();
        }
        // Soft inner watercolor bleed along border edge (classic antique atlas hand-tinting)
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = pureInk
          ? (fac.borderStyle === 'cinnabar-double' ? 'rgba(168, 44, 34, 0.17)' : 'rgba(54, 48, 40, 0.13)')
          : ovHexToRgba(fac.color, night ? 0.28 : 0.20);
        ctx.lineWidth = Math.max(6, Math.min(18, pxPerKm * 12));
        ctx.stroke();
        ctx.restore();

        // Calligraphic border line itself
        const bCol = fac.borderStyle === 'cinnabar-double'
          ? cinnabar
          : (pureInk ? inkSoft : ovHexToRgba(fac.color, night ? 0.82 : 0.72));
        const dash = fac.borderStyle === 'ink-dashed' ? [9, 6] : null;
        strokeHandInked(ctx, sPts, {
          width: isEditingThis ? 2.8 : (fac.borderStyle === 'cinnabar-double' ? 2.1 : 1.5),
          color: bCol,
          dash,
          wobble: 0.7,
          closed: true,
          seed: fac.id.charCodeAt(0) * 31,
        });
        ctx.restore();
      }
    }

    // --- LAYER 2: METRIC CARTOGRAPHIC GRID (OFF by default) ---
    if (layers.grid) {
      const step = zoom < 2.2 ? 500 : (zoom < 5.5 ? 250 : (zoom < 12 ? 100 : 50));
      ctx.save();
      ctx.strokeStyle = night ? 'rgba(180,200,200,0.10)' : 'rgba(62,54,42,0.10)';
      ctx.lineWidth = 0.85;
      for (let gx = step; gx < worldData.meta.widthKm; gx += step) {
        const [sx] = w2s(gx, 0);
        if (sx < 0 || sx > viewW) continue;
        ctx.beginPath(); ctx.moveTo(sx, Math.max(0, my0)); ctx.lineTo(sx, Math.min(viewH, my1)); ctx.stroke();
      }
      for (let gy = step; gy < worldData.meta.heightKm; gy += step) {
        const [, sy] = w2s(0, gy);
        if (sy < 0 || sy > viewH) continue;
        ctx.beginPath(); ctx.moveTo(Math.max(0, mx0), sy); ctx.lineTo(Math.min(viewW, mx1), sy); ctx.stroke();
      }
      ctx.restore();
    }

    // --- LAYER 2.5: MULTI-SCALE PROGRESSIVE HYDROLOGY (Strahler 4 -> 3 -> 2 -> 1) & MICRO-TERRAIN LOD ---
    if (hydroData) {
      drawHydrologyLOD(ctx, {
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
      });
    }
    if (terrainData) {
      drawTerrainMicroLOD(ctx, {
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
      });
    }

    // --- LAYER 3: SUBTLE ANTIQUE BRUSHED OLD ROADS (ON by default) ---
    if (layers.oldRoads) {
      const cityFade = 1 - ovSmoothstep(5.5, 8.2, zoom);
      if (cityFade > 0.01) {
        const oldRoads = (worldData.routes?.oldRoads && worldData.routes.oldRoads.length > 0)
          ? worldData.routes.oldRoads
          : (worldData.routes?.official || []);
        const routesTone = layers.routes ? 0.68 : 1.0;
        const localReveal = 0.82 + 0.18 * ovSmoothstep(0.95, 1.85, zoom);
        const roadColor = night
          ? 'rgba(184, 198, 194, 1)'
          : (pureInk ? 'rgba(46, 41, 35, 1)' : 'rgba(64, 52, 38, 1)');

        for (let idx = 0; idx < oldRoads.length; idx++) {
          const rt = oldRoads[idx];
          if (!rt.pts || rt.pts.length < 2) continue;
          const sPts = rt.pts.map(([x, y]) => w2s(x, y));

          // Fast viewport bounding-box cull
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const [x, y] of sPts) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
          if (maxX < -40 || minX > viewW + 40 || maxY < -40 || minY > viewH + 40) continue;

          const isMain = rt.kind === 'main' || rt.kind === 'imperial';
          const wKm = isMain ? 1.3 : 0.85;
          const widthPx = Math.max(isMain ? 0.65 : 0.45, Math.min(8.5, wKm * pxPerKm));
          const baseAlpha = isMain ? 0.44 : (0.35 * localReveal);
          const alpha = baseAlpha * cityFade * routesTone;
          if (alpha <= 0.02) continue;

          ctx.save();
          ctx.globalAlpha = 1;
          strokeBrushLine(ctx, sPts, {
            width: widthPx,
            color: roadColor,
            wobble: isMain ? 0.65 : 0.50,
            taper: true,
            closed: false,
            seed: (idx + 1) * 37 + (rt.id ? rt.id.length * 13 : 7),
            multiply: !night,
            alpha,
            night,
          });
          ctx.restore();
        }
      }
    }

    // --- LAYER 4: TRADE, SALT & SUPPLY ROUTE OVERLAYS (OFF by default) ---
    if (layers.routes) {
      const rFade = Math.max(0.28, Math.min(1, 1.3 - (zoom - 8) * 0.08));
      ctx.save();
      ctx.globalAlpha = rFade;
      for (const rt of (worldData.routes?.official || [])) {
        if (!rt.pts || rt.pts.length < 2) continue;
        const sPts = rt.pts.map(([x, y]) => w2s(x, y));
        let col = night ? 'rgba(202, 162, 108, 0.76)' : 'rgba(132, 84, 42, 0.78)';
        let dash = [8, 5];
        let w = Math.max(1.2, Math.min(3.4, pxPerKm * 1.45));
        if (rt.kind === 'imperial') {
          col = pureInk ? ink : (night ? 'rgba(218, 174, 112, 0.84)' : 'rgba(146, 82, 34, 0.84)');
          w = Math.max(1.7, Math.min(4.0, pxPerKm * 1.95));
          dash = [11, 4];
        } else if (rt.kind === 'salt') {
          col = pureInk ? inkSoft : (night ? 'rgba(128, 194, 206, 0.84)' : 'rgba(54, 112, 128, 0.84)');
          dash = [6, 4];
        } else if (rt.kind === 'fur') {
          col = pureInk ? inkSoft : (night ? 'rgba(148, 186, 134, 0.74)' : 'rgba(72, 102, 64, 0.76)');
          dash = [5, 5];
        }
        strokeHandInked(ctx, sPts, { width: w, color: col, dash, wobble: 0.65, seed: (rt.id || 'rt').length * 17 });
      }
      ctx.restore();
    }

    // --- LAYER 5: SMUGGLING & WINTER ICE TRAILS (OFF by default) ---
    if (layers.smuggle) {
      ctx.save();
      const sCol = night ? 'rgba(218, 108, 96, 0.84)' : 'rgba(154, 46, 46, 0.78)';
      for (const rt of (worldData.routes?.smuggle || [])) {
        if (!rt.pts || rt.pts.length < 2) continue;
        const sPts = rt.pts.map(([x, y]) => w2s(x, y));
        strokeHandInked(ctx, sPts, {
          width: freeze ? 2.4 : 1.5,
          color: sCol,
          dash: [3, 5],
          wobble: 0.9,
          seed: 77,
        });
      }
      ctx.restore();
    }

    // --- LAYER 6: MILITARY BEACON CHAINS (OFF by default) ---
    if (layers.military) {
      ctx.save();
      const bCol = night ? 'rgba(224, 118, 86, 0.74)' : 'rgba(162, 54, 38, 0.66)';
      for (const ch of (worldData.routes?.beacons || [])) {
        if (!ch.pts || ch.pts.length < 2) continue;
        const sPts = ch.pts.map(([x, y]) => w2s(x, y));
        strokeHandInked(ctx, sPts, { width: 1.15, color: bCol, dash: [2, 6], wobble: 0.4, seed: 91 });
        if (zoom >= 1.5) {
          const r = Math.max(3.2, Math.min(8, 3.0 * pxPerKm));
          for (const [sx, sy] of sPts) {
            ctx.fillStyle = bCol;
            ctx.beginPath();
            ctx.moveTo(sx, sy - r * 1.15);
            ctx.lineTo(sx + r * 0.95, sy + r * 0.72);
            ctx.lineTo(sx - r * 0.95, sy + r * 0.72);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // --- LAYER 7: PROGRESSIVE REGIONAL HAMLETS (ON by default, beneath major hubs) ---
    if (layers.hamlets) {
      ctx.save();
      ctx.globalAlpha = 1;
      drawRegionalHamlets(ctx, {
        viewW,
        viewH,
        w2s,
        s2w,
        pxPerKm,
        zoom,
        demSampler,
        worldData,
        night,
        pureInk,
        freeze,
      });
      ctx.restore();
    }

    // --- LAYER 8: WORLD-SPACE CURVED CALLIGRAPHIC TERRAIN LABELS (ON by default) ---
    if (layers.terrainLabels && zoom < 13.6) {
      const tAlpha = 1 - ovSmoothstep(8.5, 13.5, zoom);
      if (tAlpha > 0.01) {
        for (const tl of (worldData.terrainLabels || [])) {
          if (!tl.pts || tl.pts.length === 0) continue;
          const worldKmSize = (tl.size || 15) * 1.38;
          const fs = worldKmSize * pxPerKm;
          if (fs < 5.5) continue;
          const sizeAlpha = ovSmoothstep(5.5, 8.5, fs);

          const sPts = tl.pts.map(([x, y]) => w2s(x, y));
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const [x, y] of sPts) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
          const pad = fs * 3.5 + 80;
          if (maxX < -pad || minX > viewW + pad || maxY < -pad || minY > viewH + pad) continue;

          const isSelTL = editorState?.active && editorState.selectedType === 'terrainLabel' && editorState.selectedId === tl.id;
          let col = inkSoft;
          if (tl.kind === 'river' || tl.kind === 'water') {
            col = pureInk
              ? (night ? 'rgba(186, 204, 202, 0.84)' : 'rgba(54, 49, 43, 0.80)')
              : (night ? 'rgba(148, 202, 216, 0.88)' : 'rgba(38, 82, 98, 0.86)');
          } else if (tl.kind === 'mountain' || tl.kind === 'cliff') {
            col = night ? 'rgba(214, 222, 218, 0.86)' : 'rgba(38, 33, 27, 0.84)';
          } else if (tl.kind === 'region' || tl.kind === 'plain') {
            col = night ? 'rgba(188, 202, 198, 0.72)' : 'rgba(66, 58, 47, 0.72)';
          }
          if (isSelTL) col = cinnabar;

          const letterSpacing = fs * (tl.kind === 'region' ? 0.52 : (tl.kind === 'plain' ? 0.34 : 0.26));
          const isGrandLabel = tl.kind === 'mountain' || tl.kind === 'cliff' || tl.kind === 'region' || tl.kind === 'water' || (tl.size || 12) >= 13.5;
          ctx.save();
          ctx.globalAlpha = 1;
          drawCurvedCalligraphyLabel(ctx, sPts, tl.name, {
            fontSize: fs,
            fontWeight: '400',
            fontRole: isGrandLabel ? 'grand' : 'brush',
            color: col,
            paperTone,
            alpha: tAlpha * sizeAlpha,
            night,
            letterSpacing,
            vertical: !!tl.vertical,
            softClear: true,
          });
          ctx.restore();
        }
      }
    }

    // --- LAYER 8.5: DEM-MEASURED SUMMIT SPOT ELEVATIONS (▲ 3,060m — paired with Tanaka Contours toggle, OFF by default) ---
    if (layers.contours && terrainData) {
      drawSummitSpotElevations(ctx, {
        viewW,
        viewH,
        w2s,
        pxPerKm,
        zoom,
        terrainData,
        night,
        pureInk,
      });
    }

    // --- LAYER 9: CONTINUOUS SEMANTIC-ZOOM SETTLEMENT & CITY INK PLANS (all 82 Combination Y plates, crossfades IN 6.0x -> 9.0x) ---
    if (zoom >= 6.0) {
      const bpAlpha = ovSmoothstep(6.0, 9.0, zoom);
      if (bpAlpha > 0.005) {
        for (const p of (worldData.places || [])) {
          if (!hasDetailedPlan(p)) continue;
          const [sx, sy] = w2s(p.x, p.y);
          const cullR = Math.max(680, 64 * pxPerKm);
          if (sx < -cullR || sx > viewW + cullR || sy < -cullR || sy > viewH + cullR) continue;
          drawCityInkPlan(ctx, p, w2s, pxPerKm, {
            alpha: bpAlpha,
            night,
            pureInk,
            freeze,
            selectedDistrictId: p.id === selectedPlaceId ? selectedDistrictId : null,
            hoveredDistrictId: p.id === hoveredPlaceId ? hoveredDistrictId : null,
            worldData,
          });
        }
      }
    }

    // --- LAYER 10: WORLD-SPACE SETTLEMENT VIGNETTES & WOODBLOCK LABELS ---
    const isEdit = !!editorState?.active;
    const placeCullMargin = Math.max(96, 48 * pxPerKm);
    const visiblePlaces = [];

    for (const p of (worldData.places || [])) {
      const isSel = p.id === selectedPlaceId;
      const isHov = p.id === hoveredPlaceId;
      const planFadeOut = (hasDetailedPlan(p) && !isEdit) ? (1 - ovSmoothstep(6.0, 9.0, zoom)) : 1.0;
      if (planFadeOut <= 0.005) continue;

      let vigAlpha = 1.0;
      let lblAlpha = 1.0;
      if (p.tier === 1) {
        vigAlpha = ovSmoothstep(0.35, 0.50, zoom);
        lblAlpha = vigAlpha;
      } else if (p.tier === 2) {
        vigAlpha = 0.72 + 0.28 * ovSmoothstep(0.85, 1.55, zoom);
        lblAlpha = ovSmoothstep(0.95, 1.65, zoom);
      } else {
        vigAlpha = ovSmoothstep(1.45, 2.40, zoom);
        lblAlpha = ovSmoothstep(1.85, 2.95, zoom);
      }

      if (isEdit) {
        vigAlpha = Math.max(vigAlpha, 0.78);
        lblAlpha = Math.max(lblAlpha, 0.75);
      }
      if (isSel || isHov) {
        vigAlpha = 1.0;
        lblAlpha = 1.0;
      }

      vigAlpha *= planFadeOut;
      lblAlpha *= planFadeOut;
      if (vigAlpha <= 0.01 && lblAlpha <= 0.01) continue;

      const [sx, sy] = w2s(p.x, p.y);
      if (sx < -placeCullMargin || sx > viewW + placeCullMargin || sy < -placeCullMargin || sy > viewH + placeCullMargin) {
        continue;
      }
      visiblePlaces.push({ p, sx, sy, vigAlpha, lblAlpha, isSel, isHov });
    }

    // Pass 10a: Pictorial Woodblock Vignettes sorted back-to-front by p.y (Painter's algorithm)
    visiblePlaces.sort((a, b) => (a.p.y - b.p.y) || (a.p.x - b.p.x));
    for (const item of visiblePlaces) {
      if (item.vigAlpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = 1;
      drawPlaceVignette(ctx, item.p, item.sx, item.sy, pxPerKm, {
        alpha: item.vigAlpha,
        night,
        pureInk,
        freeze,
        selected: item.isSel,
        hovered: item.isHov,
      });
      ctx.restore();
    }

    // Pass 10b: 100% World-Space Hand-Brushed Settlement Labels (Tier 3 -> Tier 2 -> Tier 1, selected on top)
    const labelOrder = visiblePlaces.slice().sort((a, b) => {
      const aHot = a.isSel ? 2 : (a.isHov ? 1 : 0);
      const bHot = b.isSel ? 2 : (b.isHov ? 1 : 0);
      if (aHot !== bHot) return aHot - bHot;
      const tierDiff = (b.p.tier || 3) - (a.p.tier || 3);
      if (tierDiff !== 0) return tierDiff;
      return a.p.y - b.p.y;
    });

    const terrainLabels = worldData.terrainLabels || [];
    const suppressDupTerrainLabels = !!layers.terrainLabels && !isEdit && zoom < 8.5;

    for (const item of labelOrder) {
      const { p, sx, sy, lblAlpha, isSel, isHov } = item;
      if (lblAlpha <= 0.01 || !p.name) continue;

      if (suppressDupTerrainLabels && !isSel && !isHov) {
        const pName = p.name.trim();
        let dupTerrain = false;
        for (let ti = 0; ti < terrainLabels.length; ti++) {
          const tl = terrainLabels[ti];
          if (!tl.name || tl.name.trim() !== pName || !tl.pts || !tl.pts.length) continue;
          const tlFs = (tl.size || 15) * 1.38 * pxPerKm;
          if (tlFs >= 5.5 && ovPointToPolylineDistKm(p.x, p.y, tl.pts) <= 65) {
            dupTerrain = true;
            break;
          }
        }
        if (dupTerrain) continue;
      }

      const isTier1 = p.tier === 1;
      const worldKmFont = isTier1 ? 16.8 : (p.tier === 2 ? 11.4 : 8.0);
      const fontSize = worldKmFont * pxPerKm;
      const minFs = isTier1 ? 4.5 : 5.5;
      if (fontSize < minFs) continue;

      const fsAlpha = isTier1
        ? ovSmoothstep(4.5, 6.2, fontSize)
        : ovSmoothstep(5.5, 8.5, fontSize);
      const finalAlpha = lblAlpha * fsAlpha;
      if (finalAlpha <= 0.01) continue;

      const ly = sy - ovGetLabelOffsetKm(p) * Math.max(0.32, pxPerKm);
      const col = isSel ? cinnabar : (p.tier === 3 ? inkMinor : ink);

      ctx.save();
      ctx.globalAlpha = 1;
      drawPaperInkText(ctx, p.name, sx, ly, {
        fontSize,
        fontWeight: '400',
        fontRole: isTier1 ? 'grand' : 'brush',
        color: col,
        paperTone,
        alpha: finalAlpha,
        night,
        align: 'center',
        baseline: 'bottom',
        softClear: true,
        letterSpacing: isTier1 ? fontSize * 0.06 : fontSize * 0.025,
      });
      ctx.restore();
    }

    // --- LAYER 11: FACTION NAMES & CINNABAR SEAL STAMPS (OFF by default, world-space) ---
    if (layers.borders && zoom < 5.6) {
      const fAlpha = 1 - ovSmoothstep(3.8, 5.5, zoom);
      const titleFs = 19.5 * pxPerKm;
      const subFs = 11.8 * pxPerKm;
      const sealSize = 24.0 * pxPerKm;

      if (fAlpha > 0.01 && titleFs >= 6.0) {
        const sizeFade = ovSmoothstep(6.0, 9.0, titleFs);
        for (const fac of (worldData.factions || [])) {
          if (!fac.labelPos) continue;
          const [sx, sy] = w2s(fac.labelPos[0], fac.labelPos[1]);
          if (sx < -240 || sx > viewW + 240 || sy < -120 || sy > viewH + 120) continue;
          const isSelFac = editorState?.active && editorState.selectedType === 'faction' && editorState.selectedId === fac.id;
          const displayTitle = fac.code ? `${fac.code} · ${fac.name}` : fac.name;

          if (fac.seal && sealSize >= 11) {
            ctx.save();
            ctx.globalAlpha = fAlpha * sizeFade;
            drawCinnabarSeal(
              ctx,
              sx - (displayTitle.length * titleFs * 0.45 + sealSize * 0.8),
              sy - 1 * pxPerKm,
              fac.seal,
              sealSize,
              night,
              fac.id.charCodeAt(0) * 19
            );
            ctx.restore();
          }

          ctx.save();
          ctx.globalAlpha = 1;
          drawPaperInkText(ctx, displayTitle, sx, sy, {
            fontSize: titleFs,
            fontWeight: '400',
            fontRole: 'grand',
            color: isSelFac ? cinnabar : ink,
            paperTone,
            alpha: fAlpha * sizeFade,
            night,
            align: 'center',
            baseline: 'middle',
            softClear: true,
            letterSpacing: titleFs * 0.06,
          });
          if (fac.subtitle && subFs >= 6.0) {
            drawPaperInkText(ctx, fac.subtitle, sx, sy + 20 * pxPerKm, {
              fontSize: subFs,
              fontWeight: '400',
              fontRole: 'brush',
              color: inkSoft,
              paperTone,
              alpha: fAlpha * ovSmoothstep(6.0, 8.8, subFs),
              night,
              align: 'center',
              baseline: 'middle',
              softClear: true,
              letterSpacing: subFs * 0.02,
            });
          }
          ctx.restore();
        }
      }
    }

    // --- LAYER 12: WORLD-SPACE ANTIQUE SCROLL TITLE CARTOUCHE & IMPERIAL SEAL ---
    if (zoom < 5.6) {
      const cAlpha = (1 - ovSmoothstep(3.5, 5.5, zoom)) * 0.94;
      const titleFs = 22.0 * pxPerKm;
      const subFs = 11.5 * pxPerKm;
      const sealSize = 40.0 * pxPerKm;

      if (cAlpha > 0.01 && titleFs >= 6.0) {
        const [tx, ty] = w2s(58, 108);
        if (tx < viewW + 40 && tx + 340 * pxPerKm > -40 && ty < viewH + 40 && ty + 80 * pxPerKm > -40) {
          ctx.save();
          ctx.globalAlpha = cAlpha;
          drawCinnabarSeal(
            ctx,
            tx + 20 * pxPerKm,
            ty + 22 * pxPerKm,
            worldData.meta.sealText || '邊境輿圖',
            sealSize,
            night,
            2026
          );
          ctx.restore();

          ctx.save();
          ctx.globalAlpha = 1;
          drawPaperInkText(ctx, worldData.meta.title || '변경 교차로 여지도', tx + 50 * pxPerKm, ty + 2 * pxPerKm, {
            fontSize: titleFs,
            fontWeight: '400',
            fontRole: 'grand',
            color: ink,
            paperTone,
            alpha: cAlpha * ovSmoothstep(6.0, 9.0, titleFs),
            night,
            align: 'left',
            baseline: 'top',
            softClear: true,
            letterSpacing: titleFs * 0.06,
          });
          if (subFs >= 5.5) {
            drawPaperInkText(
              ctx,
              `축척 2,200 × 1,400 km · ${freeze ? '결빙기(冬)' : '해빙기(春夏)'}`,
              tx + 50 * pxPerKm,
              ty + 29 * pxPerKm,
              {
                fontSize: subFs,
                fontWeight: '400',
                fontRole: 'brush',
                color: inkSoft,
                paperTone,
                alpha: cAlpha * ovSmoothstep(5.5, 8.0, subFs),
                night,
                align: 'left',
                baseline: 'top',
                softClear: true,
                letterSpacing: subFs * 0.025,
              }
            );
          }
          ctx.restore();
        }
      }
    }

    // --- LAYER 13: LIVE EDITOR HANDLES (Vertices, Edge Inserts, Terrain Curves) ---
    if (editorState?.active) {
      ctx.save();
      if (editorState.selectedType === 'faction') {
        const fac = (worldData.factions || []).find((f) => f.id === editorState.selectedId);
        if (fac && fac.polygon) {
          const sPts = fac.polygon.map(([x, y]) => w2s(x, y));
          for (let i = 0; i < sPts.length; i++) {
            const a = sPts[i], b = sPts[(i + 1) % sPts.length];
            const mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5;
            ctx.fillStyle = halo;
            ctx.strokeStyle = cinnabar;
            ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc(mx, my, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(mx - 2.5, my); ctx.lineTo(mx + 2.5, my); ctx.moveTo(mx, my - 2.5); ctx.lineTo(mx, my + 2.5); ctx.stroke();
          }
          sPts.forEach(([vx, vy], idx) => {
            const isHot = editorState.dragVertexIdx === idx || editorState.hoverVertexIdx === idx;
            ctx.fillStyle = isHot ? cinnabar : halo;
            ctx.strokeStyle = cinnabar;
            ctx.lineWidth = 2.0;
            ctx.beginPath(); ctx.arc(vx, vy, isHot ? 7.5 : 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          });
          if (fac.labelPos) {
            const [lx, ly] = w2s(fac.labelPos[0], fac.labelPos[1]);
            const bw = Math.max(96, 120 * pxPerKm);
            const bh = Math.max(32, 34 * pxPerKm);
            ctx.strokeStyle = cinnabar;
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(lx - bw * 0.5, ly - bh * 0.5, bw, bh);
            ctx.setLineDash([]);
          }
        }
      }
      if (editorState.selectedType === 'terrainLabel') {
        const tl = (worldData.terrainLabels || []).find((t) => t.id === editorState.selectedId);
        if (tl && tl.pts) {
          const sPts = tl.pts.map(([x, y]) => w2s(x, y));
          ctx.strokeStyle = cinnabar;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          sPts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.stroke();
          ctx.setLineDash([]);
          sPts.forEach(([x, y]) => {
            ctx.fillStyle = halo;
            ctx.strokeStyle = cinnabar;
            ctx.lineWidth = 2.0;
            ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          });
        }
      }
      ctx.restore();
    }

    // --- LAYER 14: INK COMPASS DISTANCE RULER ---
    if (measurePts && measurePts.length > 0) {
      ctx.save();
      ctx.strokeStyle = cinnabar;
      ctx.fillStyle = cinnabar;
      if (measurePts.length === 2) {
        const [a, b] = measurePts;
        const [ax, ay] = w2s(a[0], a[1]);
        const [bx, by] = w2s(b[0], b[1]);
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        ctx.setLineDash([]);

        const distKm = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]));
        const cartDays = Math.max(0.5, distKm / 25).toFixed(1);
        const fastDays = Math.max(0.2, distKm / (freeze ? 60 : 40)).toFixed(1);
        const courierDays = Math.max(0.1, distKm / 130).toFixed(1);
        const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5 - 12;
        const txt = `${distKm.toLocaleString()} km · 수레 ${cartDays}일 · ${freeze ? '빙상' : '상단'} ${fastDays}일 · 파발 ${courierDays}일`;
        ctx.font = '700 12.5px "Noto Serif KR", "Gowun Batang", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4.2;
        ctx.strokeStyle = halo;
        ctx.strokeText(txt, mx, my);
        ctx.fillText(txt, mx, my);
      }
      measurePts.forEach(([px, py], i) => {
        const [sx, sy] = w2s(px, py);
        ctx.beginPath(); ctx.arc(sx, sy, 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = halo;
        ctx.font = '700 10px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), sx, sy + 0.5);
        ctx.fillStyle = cinnabar;
      });
      ctx.restore();
    }

    ctx.restore(); // clip
    ctx.restore(); // dpr
  }
}

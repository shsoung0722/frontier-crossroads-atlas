// ============================================================================
// High-DPI Interactive Vector, Border, Route, Settlement & Calligraphic Overlay
// ----------------------------------------------------------------------------
// Renders all live-editable cartographic layers cleanly atop the WebGL2
// Xuan-paper terrain canvas, including:
//   - Editable Faction territories & hand-brushed borders + cinnabar seals
//   - Curved calligraphy terrain labels (산맥/강/절벽/협곡/평야)
//   - Trade, Salt, Fur, Smuggling routes & Beacon chains + structural bridges
//   - Traditional East Asian settlement emblems & Watabou-style CityInkPlan LOD
//   - Live Editor vertex handles & drag previews
//   - Hand-inked distance measurement compass line
// ============================================================================

import {
  catmullRomScreen,
  strokeHandInked,
  drawCinnabarSeal,
  drawCurvedCalligraphyLabel,
} from './InkBrush.js';
import { drawCityInkPlan } from './CityInkPlan.js';

function hexToRgba(hex, a) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#2e5d56');
  if (!m) return `rgba(46,93,86,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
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

    const { cx, cy, pxPerKm, zoom, styleMode, season, layers, selectedPlaceId, hoveredPlaceId, selectedDistrictId, hoveredDistrictId, measurePts } = viewState;
    const night = styleMode === 2;
    const pureInk = styleMode === 1;
    const freeze = season === 'freeze';

    const w2s = (wx, wy) => [
      viewW * 0.5 + (wx - cx) * pxPerKm,
      viewH * 0.5 + (wy - cy) * pxPerKm,
    ];

    const ink = night ? 'rgba(222, 232, 230, 0.90)' : 'rgba(34, 30, 25, 0.88)';
    const inkSoft = night ? 'rgba(176, 194, 192, 0.62)' : 'rgba(72, 65, 55, 0.68)';
    const halo = night ? 'rgba(15, 22, 25, 0.88)' : 'rgba(242, 233, 214, 0.86)';
    const cinnabar = night ? 'rgba(218, 92, 74, 0.92)' : 'rgba(168, 44, 34, 0.88)';

    // Clip gracefully to the 2200x1400 map scroll bounds
    const [mx0, my0] = w2s(0, 0);
    const [mx1, my1] = w2s(worldData.meta.widthKm, worldData.meta.heightKm);
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx0, my0, mx1 - mx0, my1 - my0);
    ctx.clip();

    // --- LAYER 1: EDITABLE FACTION TERRITORIAL WASHES & HAND-INKED BORDERS ---
    if (layers.borders) {
      const borderFade = Math.max(0.22, Math.min(1, 1.35 - zoom * 0.08));
      const editingFactionId = editorState?.active && editorState.selectedType === 'faction' ? editorState.selectedId : null;

      for (const fac of worldData.factions) {
        if (!fac.polygon || fac.polygon.length < 3) continue;
        const sPts = fac.polygon.map(([px, py]) => w2s(px, py));
        const isEditingThis = fac.id === editingFactionId;
        const smooth = catmullRomScreen(sPts, 6, true);

        // Subtle traditional mineral edge-band wash (instead of muddy solid fill!)
        ctx.save();
        ctx.globalAlpha = borderFade * (isEditingThis ? 1.0 : 0.88);
        ctx.beginPath();
        smooth.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();

        if (!pureInk) {
          ctx.fillStyle = hexToRgba(fac.color, isEditingThis ? 0.14 : (night ? 0.10 : 0.065));
          ctx.fill();
        }
        // Soft inner watercolor bleed along border edge (classic antique atlas hand-tinting!)
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = pureInk
          ? (fac.borderStyle === 'cinnabar-double' ? 'rgba(168, 44, 34, 0.17)' : 'rgba(54, 48, 40, 0.13)')
          : hexToRgba(fac.color, night ? 0.28 : 0.20);
        ctx.lineWidth = Math.max(6, Math.min(18, pxPerKm * 12));
        ctx.stroke();
        ctx.restore();

        // Calligraphic border line itself
        const bCol = fac.borderStyle === 'cinnabar-double'
          ? cinnabar
          : (pureInk ? inkSoft : hexToRgba(fac.color, night ? 0.82 : 0.72));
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

    // --- LAYER 2: METRIC CARTOGRAPHIC GRID (subtle antique hairline) ---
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

    // --- LAYER 3: TRADE, SALT & SUPPLY ROUTES (hand-inked cartographic roads) ---
    if (layers.routes) {
      const rFade = Math.max(0.28, Math.min(1, 1.3 - (zoom - 8) * 0.08));
      ctx.save();
      ctx.globalAlpha = rFade;
      for (const rt of (worldData.routes.official || [])) {
        const sPts = rt.pts.map(([x, y]) => w2s(x, y));
        let col = night ? 'rgba(202, 162, 108, 0.72)' : 'rgba(132, 84, 42, 0.74)';
        let dash = [8, 5];
        let w = Math.max(1.2, Math.min(2.6, pxPerKm * 1.4));
        if (rt.kind === 'imperial') {
          col = pureInk ? ink : (night ? 'rgba(218, 174, 112, 0.82)' : 'rgba(146, 82, 34, 0.82)');
          w = Math.max(1.7, Math.min(3.2, pxPerKm * 1.9));
          dash = [11, 4];
        } else if (rt.kind === 'salt') {
          col = pureInk ? inkSoft : (night ? 'rgba(128, 194, 206, 0.82)' : 'rgba(54, 112, 128, 0.82)');
          dash = [6, 4];
        } else if (rt.kind === 'fur') {
          col = pureInk ? inkSoft : (night ? 'rgba(148, 186, 134, 0.72)' : 'rgba(72, 102, 64, 0.74)');
          dash = [5, 5];
        }
        strokeHandInked(ctx, sPts, { width: w, color: col, dash, wobble: 0.65, seed: rt.id.length * 17 });
      }
      ctx.restore();
    }

    // --- LAYER 4: SMUGGLING & WINTER ICE TRAILS ---
    if (layers.smuggle) {
      ctx.save();
      const sCol = night ? 'rgba(218, 108, 96, 0.84)' : 'rgba(154, 46, 46, 0.78)';
      for (const rt of (worldData.routes.smuggle || [])) {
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

    // --- LAYER 5: MILITARY BEACON CHAINS (봉수망) ---
    if (layers.military) {
      ctx.save();
      const bCol = night ? 'rgba(224, 118, 86, 0.72)' : 'rgba(162, 54, 38, 0.64)';
      for (const ch of (worldData.routes.beacons || [])) {
        const sPts = ch.pts.map(([x, y]) => w2s(x, y));
        strokeHandInked(ctx, sPts, { width: 1.1, color: bCol, dash: [2, 6], wobble: 0.4, seed: 91 });
        if (zoom >= 1.6) {
          for (const [sx, sy] of sPts) {
            ctx.fillStyle = bCol;
            ctx.beginPath();
            ctx.moveTo(sx, sy - 4.5); ctx.lineTo(sx + 3.8, sy + 2.8); ctx.lineTo(sx - 3.8, sy + 2.8);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // --- LAYER 6: STRUCTURAL BRIDGES ACROSS RIVERS (z >= 1.8x) ---
    if (zoom >= 1.8) {
      for (const p of worldData.places) {
        if (p.cat !== 'bridge') continue;
        const [sx, sy] = w2s(p.x, p.y);
        if (sx < -60 || sx > viewW + 60 || sy < -60 || sy > viewH + 60) continue;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(p.angle || 0);
        const len = Math.max(16, Math.min(48, pxPerKm * 18));
        const wid = Math.max(5, Math.min(13, pxPerKm * 4.8));
        ctx.fillStyle = night ? '#594635' : '#cbb48a';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.3;
        ctx.fillRect(-len * 0.5, -wid * 0.5, len, wid);
        ctx.strokeRect(-len * 0.5, -wid * 0.5, len, wid);
        // Stone piers & deck planks
        ctx.fillStyle = ink;
        ctx.fillRect(-len * 0.30, -wid * 0.72, 2.8, wid * 1.44);
        ctx.fillRect(len * 0.30 - 2.8, -wid * 0.72, 2.8, wid * 1.44);
        ctx.restore();
      }
    }

    // --- LAYER 7: CURVED CALLIGRAPHIC TOPOGRAPHICAL LABELS (산맥·강·절벽·협곡·평야) ---
    const isSmallScale = pxPerKm < 0.62;
    if (layers.terrainLabels && zoom < 7.5) {
      const tAlpha = Math.max(0, Math.min(1, (7.5 - zoom) / 3.0));
      const compactMobile = (viewW < 560 || isSmallScale) && zoom < 1.35;
      ctx.save();
      ctx.globalAlpha = tAlpha;
      for (const tl of (worldData.terrainLabels || [])) {
        if (compactMobile && tl.size < 15) continue;
        const sPts = tl.pts.map(([x, y]) => w2s(x, y));
        const isSelTL = editorState?.active && editorState.selectedType === 'terrainLabel' && editorState.selectedId === tl.id;
        let col = inkSoft;
        if (tl.kind === 'river' || tl.kind === 'water') {
          col = pureInk ? inkSoft : (night ? 'rgba(148, 200, 214, 0.88)' : 'rgba(42, 86, 102, 0.86)');
        } else if (tl.kind === 'mountain' || tl.kind === 'cliff') {
          col = night ? 'rgba(210, 218, 214, 0.84)' : 'rgba(44, 39, 33, 0.82)';
        }
        if (isSelTL) col = cinnabar;
        const fs = Math.max(9.5, Math.min(22, tl.size * Math.min(1.22, 0.78 + zoom * 0.16) * (compactMobile ? 0.72 : 1)));
        drawCurvedCalligraphyLabel(ctx, sPts, tl.name, {
          fontSize: fs,
          fontWeight: (tl.kind === 'mountain' || tl.kind === 'water') ? '700' : '600',
          color: col,
          halo,
          letterSpacing: compactMobile ? 3 : (tl.kind === 'region' ? 9 : 5),
          vertical: !!tl.vertical,
        });
      }
      ctx.restore();
    }

    // --- LAYER 8: FACTION NAMES & CINNABAR SEAL STAMPS (세력명 + 낙관) ---
    if (layers.borders && zoom < 4.6) {
      const fAlpha = Math.max(0, Math.min(1, (4.6 - zoom) / 2.2));
      const compactMobile = (viewW < 560 || isSmallScale) && zoom < 1.35;
      ctx.save();
      ctx.globalAlpha = fAlpha;
      for (const fac of worldData.factions) {
        if (!fac.labelPos) continue;
        const [sx, sy] = w2s(fac.labelPos[0], fac.labelPos[1]);
        const isSelFac = editorState?.active && editorState.selectedType === 'faction' && editorState.selectedId === fac.id;
        const titleFs = compactMobile ? 11.5 : 16;

        // Cinnabar 2-char seal stamp beside faction title!
        if (!compactMobile && fac.seal) {
          drawCinnabarSeal(ctx, sx - (fac.name.length * titleFs * 0.45 + 18), sy - 2, fac.seal, 22, night, fac.id.charCodeAt(0) * 19);
        }

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.font = `700 ${titleFs}px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
        ctx.lineWidth = compactMobile ? 3.4 : 4.6;
        ctx.strokeStyle = halo;
        ctx.fillStyle = isSelFac ? cinnabar : ink;
        const displayTitle = fac.code ? `${fac.code} · ${fac.name}` : fac.name;
        ctx.strokeText(displayTitle, sx, sy);
        ctx.fillText(displayTitle, sx, sy);

        if (!compactMobile && fac.subtitle) {
          ctx.font = `500 11.5px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
          ctx.lineWidth = 3.6;
          ctx.strokeText(fac.subtitle, sx, sy + 18);
          ctx.fillStyle = inkSoft;
          ctx.fillText(fac.subtitle, sx, sy + 18);
        }
      }
      ctx.restore();
    }

    // --- LAYER 9: CONTINUOUS SEMANTIC-ZOOM EAST ASIAN CITY PLANS (zoom >= 5.2x) ---
    if (zoom >= 5.2) {
      const bpAlpha = Math.max(0, Math.min(1, (zoom - 5.2) / 3.2));
      for (const p of worldData.places) {
        if (!p.hasPlan) continue;
        const [sx, sy] = w2s(p.x, p.y);
        if (sx < -420 || sx > viewW + 420 || sy < -420 || sy > viewH + 420) continue;
        drawCityInkPlan(ctx, p, w2s, pxPerKm, {
          alpha: bpAlpha,
          night,
          pureInk,
          freeze,
          selectedDistrictId: p.id === selectedPlaceId ? selectedDistrictId : null,
          hoveredDistrictId: p.id === hoveredPlaceId ? hoveredDistrictId : null,
        });
      }
    }

    // --- LAYER 10: TRADITIONAL CARTOGRAPHIC SETTLEMENT & LANDMARK SYMBOLS ---
    const compactMobile = (viewW < 560 || isSmallScale) && zoom < 1.35;
    for (const p of worldData.places) {
      const isSel = p.id === selectedPlaceId;
      const isHov = p.id === hoveredPlaceId;
      if (zoom < 1.55 && p.tier === 3 && !isSel && !isHov && !editorState?.active) continue;
      if (p.hasPlan && zoom >= 8.2 && !editorState?.active) continue;

      const [sx, sy] = w2s(p.x, p.y);
      if (sx < -60 || sx > viewW + 60 || sy < -60 || sy > viewH + 60) continue;

      const fadeForPlan = (p.hasPlan && zoom > 5.4 && !editorState?.active) ? Math.max(0, 1 - (zoom - 5.4) / 2.6) : 1;
      ctx.save();
      ctx.globalAlpha = fadeForPlan;

      // Selection / hover ink halo
      if (isSel || isHov) {
        ctx.beginPath();
        ctx.arc(sx, sy, isSel ? 17 : 14, 0, Math.PI * 2);
        ctx.fillStyle = isSel ? 'rgba(176, 48, 36, 0.16)' : 'rgba(176, 48, 36, 0.09)';
        ctx.fill();
        ctx.strokeStyle = cinnabar;
        ctx.lineWidth = isSel ? 2.1 : 1.4;
        ctx.stroke();
      }

      // Traditional Daedongyeojido-inspired settlement glyphs!
      if (p.cat === 'city' && p.planType === 'capital') {
        const r = compactMobile ? 6.5 : 9.5;
        ctx.fillStyle = halo;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.0;
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
        ctx.lineWidth = 1.1;
        ctx.strokeRect(sx - r + 3.2, sy - r + 3.2, (r - 3.2) * 2, (r - 3.2) * 2);
        ctx.fillStyle = cinnabar;
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
      } else if (p.cat === 'city' || p.cat === 'fortress') {
        const r = compactMobile ? 5.0 : (p.tier === 1 ? 7.8 : 6.2);
        ctx.fillStyle = halo;
        ctx.strokeStyle = p.tier === 1 ? ink : inkSoft;
        ctx.lineWidth = p.tier === 1 ? 2.0 : 1.5;
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
        ctx.fillStyle = p.tier === 1 ? cinnabar : ink;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.cat === 'bridge') {
        ctx.strokeStyle = cinnabar;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(sx - 8, sy + 2.5); ctx.quadraticCurveTo(sx, sy - 6.5, sx + 8, sy + 2.5);
        ctx.moveTo(sx - 9, sy - 2.5); ctx.lineTo(sx + 9, sy - 2.5);
        ctx.stroke();
      } else if (p.cat === 'terrain' || p.cat === 'landmark') {
        const r = compactMobile ? 4.5 : 6.2;
        ctx.fillStyle = halo;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx, sy - r); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r); ctx.lineTo(sx - r, sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        const r = compactMobile ? 3.8 : (p.hasPlan ? 6.0 : 4.5);
        ctx.fillStyle = halo;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (p.hasPlan) {
          ctx.fillStyle = cinnabar;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Settlement Calligraphic Label
      const showLabel = compactMobile
        ? (isSel || isHov || p.id === 'd_capital' || p.id === 'a_garrison' || p.id === 'c_market' || p.id === 'confluence' || p.id === 'a_gate')
        : (isSel || isHov || p.tier === 1 || zoom >= 1.75 || editorState?.active);
      if (showLabel) {
        const fs = compactMobile ? 10.5 : (p.tier === 1 || isSel ? 13 : 11.5);
        ctx.font = `${(p.tier === 1 || isSel) ? '700' : '600'} ${fs}px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineJoin = 'round';
        ctx.lineWidth = compactMobile ? 3.2 : 3.8;
        ctx.strokeStyle = halo;
        const ly = sy - (p.tier === 1 ? (compactMobile ? 9 : 12) : 9);
        ctx.strokeText(p.name, sx, ly);
        ctx.fillStyle = isSel ? cinnabar : ink;
        ctx.fillText(p.name, sx, ly);
      }
      ctx.restore();
    }

    // --- LAYER 11: ANTIQUE SCROLL TITLE CARTOUCHE & IMPERIAL SEAL (printed on scroll corner!) ---
    if (zoom < 2.35 && !compactMobile) {
      const cAlpha = Math.max(0, Math.min(1, (2.35 - zoom) / 0.5));
      const [tx, ty] = w2s(58, 108);
      ctx.save();
      ctx.globalAlpha = cAlpha * 0.92;
      drawCinnabarSeal(ctx, tx + 18, ty + 20, worldData.meta.sealText || '邊境輿圖', 36, night, 2026);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `700 20px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
      ctx.lineWidth = 4.4;
      ctx.strokeStyle = halo;
      ctx.fillStyle = ink;
      ctx.strokeText(worldData.meta.title || '변경 교차로 여지도', tx + 46, ty + 2);
      ctx.fillText(worldData.meta.title || '변경 교차로 여지도', tx + 46, ty + 2);
      ctx.font = `500 11px "Noto Serif KR", "Gowun Batang", "Batang", Georgia, serif`;
      ctx.lineWidth = 3.0;
      ctx.strokeText(`축척 2,200 × 1,400 km · ${freeze ? '결빙기(冬)' : '해빙기(春夏)'}`, tx + 46, ty + 27);
      ctx.fillStyle = inkSoft;
      ctx.fillText(`축척 2,200 × 1,400 km · ${freeze ? '결빙기(冬)' : '해빙기(春夏)'}`, tx + 46, ty + 27);
      ctx.restore();
    }

    // --- LAYER 12: LIVE EDITOR HANDLES (Vertices, Edge Inserts, Terrain Curves) ---
    if (editorState?.active) {
      ctx.save();
      // Faction Border Polygon Vertex Editor
      if (editorState.selectedType === 'faction') {
        const fac = worldData.factions.find((f) => f.id === editorState.selectedId);
        if (fac && fac.polygon) {
          const sPts = fac.polygon.map(([x, y]) => w2s(x, y));
          // Midpoint '+' insertion dots
          for (let i = 0; i < sPts.length; i++) {
            const a = sPts[i], b = sPts[(i + 1) % sPts.length];
            const mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5;
            ctx.fillStyle = halo;
            ctx.strokeStyle = cinnabar;
            ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc(mx, my, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(mx - 2.5, my); ctx.lineTo(mx + 2.5, my); ctx.moveTo(mx, my - 2.5); ctx.lineTo(mx, my + 2.5); ctx.stroke();
          }
          // Draggable Vertex Handles
          sPts.forEach(([vx, vy], idx) => {
            const isHot = editorState.dragVertexIdx === idx || editorState.hoverVertexIdx === idx;
            ctx.fillStyle = isHot ? cinnabar : halo;
            ctx.strokeStyle = cinnabar;
            ctx.lineWidth = 2.0;
            ctx.beginPath(); ctx.arc(vx, vy, isHot ? 7.5 : 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          });
          // Draggable Faction Label Anchor
          if (fac.labelPos) {
            const [lx, ly] = w2s(fac.labelPos[0], fac.labelPos[1]);
            ctx.strokeStyle = cinnabar;
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(lx - 48, ly - 16, 96, 32);
            ctx.setLineDash([]);
          }
        }
      }
      // Terrain Label Spline Control Points Editor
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

    // --- LAYER 13: INK COMPASS DISTANCE RULER ---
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
        const cartDays = Math.max(0.5, distKm / (freeze ? 25 : 25)).toFixed(1);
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

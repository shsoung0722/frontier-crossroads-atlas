// ============================================================================
// Dedicated On-Demand Museum Settlement Scroll Viewer (v10)
// ----------------------------------------------------------------------------
// Opens ONLY on explicit click ("화폭 펼치기") or double-click on a settlement
// vignette — 0 KB settlement plate loading during continent zoom/pan!
// Features:
//   - Independent pan & cursor/pinch zoom (45% .. 380%) with exact rotated
//     coordinate support for mobile Force-90° landscape mode
//   - 0ms synced style & season filters (수묵담채/순수수묵/야경 × 해빙/결빙)
//     while independent carved cinnabar seals stay authentically vermilion
//   - Live ChosunGs colophon title + clickable 황지 제첨 district slips +
//     oblique 4-corner cinnabar brackets (⌈ ⌉ ⌋ ⌊) synced 0ms with LiveEditor
//   - Instant return (← 대륙 여지도 / ESC) to exact continent camera position
// ============================================================================

import {
  getEffectiveDistricts,
  getPlanTitle,
  hasDetailedPlan,
  drawCityInkPlan,
} from '../render/CityInkPlan.js';

function _svEsc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _svBuildObliqueBracketPath(poly, W, H) {
  if (!Array.isArray(poly) || poly.length < 4) return '';
  const pts = poly.map(([nx, ny]) => [nx * W, ny * H]);
  const frac = 0.22;
  let d = '';
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];
    const pA = [curr[0] + (prev[0] - curr[0]) * frac, curr[1] + (prev[1] - curr[1]) * frac];
    const pB = [curr[0] + (next[0] - curr[0]) * frac, curr[1] + (next[1] - curr[1]) * frac];
    d += `M${pA[0].toFixed(1)},${pA[1].toFixed(1)} L${curr[0].toFixed(1)},${curr[1].toFixed(1)} L${pB[0].toFixed(1)},${pB[1].toFixed(1)} `;
  }
  return d;
}

function _svFormatSealChars(text) {
  const chars = Array.from(String(text || '').trim());
  if (chars.length <= 2) return chars.map(_svEsc).join('<br>');
  const half = Math.ceil(chars.length / 2);
  return chars.slice(0, half).map(_svEsc).join('') + '<br>' + chars.slice(half).map(_svEsc).join('');
}

export class ScrollViewer {
  constructor(opts) {
    this.opts = opts; // { getState, getManifest, clientToStage, setStyle, setSeason, openDrawer, closeDrawer, toggleEditMode, onSelectDistrict, onClose }
    this.isOpen = false;
    this.placeId = null;
    this.selectedDistrictId = null;
    this.hoveredDistrictId = null;
    this.plateW = 1920;
    this.plateH = 1200;
    this.scale = 1.0;
    this.tx = 0;
    this.ty = 0;
    this.loadedSrc = null;
    this.plateReady = false;
    this._readyResolve = null;
    this._readyPromise = Promise.resolve(false);

    // Pointer pan/pinch tracking
    this._pointers = new Map();
    this._dragging = false;
    this._dragStart = null;
    this._pinchStart = null;

    this._cacheEls();
    this._bindEvents();
  }

  _cacheEls() {
    const q = (id) => document.getElementById(id);
    this.el = {
      root: q('scroll-viewer'),
      viewport: q('sv-viewport'),
      stage: q('sv-stage'),
      modeLayer: q('sv-mode-layer'),
      img: q('sv-img'),
      fallbackCanvas: q('sv-fallback-canvas'),
      inscriptions: q('sv-inscriptions'),
      districtSvg: q('sv-district-svg'),
      seals: q('sv-seals'),
      loading: q('sv-loading'),
      backBtn: q('sv-btn-back'),
      titleChip: q('sv-bar-title'),
      sealChip: q('sv-bar-seal'),
      styleDam: q('sv-style-dam'),
      stylePure: q('sv-style-pure'),
      styleNight: q('sv-style-night'),
      seasonThaw: q('sv-season-thaw'),
      seasonFreeze: q('sv-season-freeze'),
      zoomOut: q('sv-zoom-out'),
      zoomReadout: q('sv-zoom-readout'),
      zoomIn: q('sv-zoom-in'),
      zoomFit: q('sv-zoom-fit'),
      dossierBtn: q('sv-btn-dossier'),
      editBtn: q('sv-btn-edit'),
      districtDock: q('sv-district-dock'),
    };
  }

  _bindEvents() {
    const { el } = this;
    if (!el.root) return;

    el.backBtn?.addEventListener('click', () => this.close());
    el.styleDam?.addEventListener('click', () => { this.opts.setStyle(0); this.syncMode(); });
    el.stylePure?.addEventListener('click', () => { this.opts.setStyle(1); this.syncMode(); });
    el.styleNight?.addEventListener('click', () => { this.opts.setStyle(2); this.syncMode(); });
    el.seasonThaw?.addEventListener('click', () => { this.opts.setSeason('thaw'); this.syncMode(); });
    el.seasonFreeze?.addEventListener('click', () => { this.opts.setSeason('freeze'); this.syncMode(); });
    el.zoomOut?.addEventListener('click', () => this.zoomAround(1 / 1.3));
    el.zoomIn?.addEventListener('click', () => this.zoomAround(1.3));
    el.zoomFit?.addEventListener('click', () => this.fitToViewport());
    el.dossierBtn?.addEventListener('click', () => this.opts.openDrawer('detail'));
    el.editBtn?.addEventListener('click', () => this.opts.toggleEditMode());

    const vp = el.viewport;
    if (!vp) return;

    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.target.closest('.sv-cartouche')) return;
      vp.setPointerCapture(e.pointerId);
      const [sx, sy] = this.opts.clientToStage(e.clientX, e.clientY);
      this._pointers.set(e.pointerId, { sx, sy });

      if (this._pointers.size === 2) {
        this._dragging = false;
        vp.classList.remove('is-dragging');
        const pts = [...this._pointers.values()];
        const dist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy) || 1;
        const midX = (pts[0].sx + pts[1].sx) * 0.5;
        const midY = (pts[0].sy + pts[1].sy) * 0.5;
        this._pinchStart = {
          dist,
          scale: this.scale,
          imgX: (midX - this.tx) / this.scale,
          imgY: (midY - this.ty) / this.scale,
        };
        return;
      }

      if (e.button === 0 || e.pointerType === 'touch') {
        this._dragging = true;
        this._dragStart = { sx, sy, tx: this.tx, ty: this.ty };
        vp.classList.add('is-dragging');
      }
    });

    vp.addEventListener('pointermove', (e) => {
      if (!this._pointers.has(e.pointerId)) return;
      const [sx, sy] = this.opts.clientToStage(e.clientX, e.clientY);
      this._pointers.set(e.pointerId, { sx, sy });

      if (this._pointers.size === 2 && this._pinchStart) {
        const pts = [...this._pointers.values()];
        const dist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy) || 1;
        const midX = (pts[0].sx + pts[1].sx) * 0.5;
        const midY = (pts[0].sy + pts[1].sy) * 0.5;
        const nextScale = Math.max(0.35, Math.min(3.8, this._pinchStart.scale * (dist / this._pinchStart.dist)));
        this.scale = nextScale;
        this.tx = midX - this._pinchStart.imgX * nextScale;
        this.ty = midY - this._pinchStart.imgY * nextScale;
        this._applyTransform();
        return;
      }

      if (this._dragging && this._dragStart) {
        this.tx = this._dragStart.tx + (sx - this._dragStart.sx);
        this.ty = this._dragStart.ty + (sy - this._dragStart.sy);
        this._applyTransform();
      }
    });

    const endPtr = (e) => {
      this._pointers.delete(e.pointerId);
      if (this._pointers.size < 2) this._pinchStart = null;
      if (this._pointers.size === 0) {
        this._dragging = false;
        vp.classList.remove('is-dragging');
      }
    };
    vp.addEventListener('pointerup', endPtr);
    vp.addEventListener('pointercancel', endPtr);

    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [sx, sy] = this.opts.clientToStage(e.clientX, e.clientY);
      const factor = Math.exp(-e.deltaY * 0.0014);
      this.zoomAround(factor, sx, sy);
    }, { passive: false });

    vp.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      const [sx, sy] = this.opts.clientToStage(e.clientX, e.clientY);
      this.zoomAround(this.scale < 1.5 ? 1.85 : 1 / 1.85, sx, sy);
    });
  }

  _getCurrentPlace() {
    const { worldData } = this.opts.getState();
    return worldData?.places?.find((p) => p.id === this.placeId) || null;
  }

  _getManifestEntry(placeId) {
    const man = this.opts.getManifest?.();
    return man?.places?.[placeId] || null;
  }

  _resolveDistrictCoords(entry, d) {
    const cd = entry?.customDistricts?.[d.id];
    if (cd) return cd;
    const nx = Math.max(0.12, Math.min(0.88, 0.5 + (Number(d.rx) || 0) / 22.4));
    const ny = Math.max(0.16, Math.min(0.86, 0.5 + (Number(d.ry) || 0) / 14.0));
    const hw = Math.max(0.05, Math.min(0.14, ((Number(d.rw) || 2.2) / 22.4) * 0.5));
    const hh = Math.max(0.04, Math.min(0.12, ((Number(d.rh) || 1.6) / 14.0) * 0.5));
    return {
      nx,
      ny,
      rect_norm: [nx - hw, ny - hh, nx + hw, ny + hh],
      poly_norm: [[nx - hw, ny - hh], [nx + hw, ny - hh], [nx + hw, ny + hh], [nx - hw, ny + hh]],
    };
  }

  open(placeId, districtId = null) {
    const { worldData } = this.opts.getState();
    const place = worldData?.places?.find((p) => p.id === placeId);
    if (!place || !hasDetailedPlan(place)) return false;

    this.isOpen = true;
    this.placeId = placeId;
    this.selectedDistrictId = districtId || null;
    this.hoveredDistrictId = null;
    this.plateReady = false;

    document.body.classList.add('scroll-viewer-open');
    this.el.root.classList.remove('is-hidden');
    this.el.root.setAttribute('aria-hidden', 'false');

    const entry = this._getManifestEntry(placeId);
    this.plateW = entry?.width || 1920;
    this.plateH = entry?.height || 1200;
    this.el.stage.style.width = `${this.plateW}px`;
    this.el.stage.style.height = `${this.plateH}px`;

    this._readyPromise = new Promise((resolve) => { this._readyResolve = resolve; });

    this.syncMode();
    this.renderOverlays();
    this.fitToViewport();

    if (entry && entry.file) {
      const targetSrc = `./baked/places/${entry.file}?v=10`;
      this.el.fallbackCanvas.style.display = 'none';
      this.el.img.style.display = 'block';

      if (this.loadedSrc === targetSrc && this.el.img.complete && this.el.img.naturalWidth > 0) {
        this.plateReady = true;
        this.el.loading.classList.add('is-done');
        this._readyResolve(true);
      } else {
        this.el.loading.classList.remove('is-done');
        this.el.img.onload = () => {
          this.loadedSrc = targetSrc;
          this.plateReady = true;
          this.el.loading.classList.add('is-done');
          if (this._readyResolve) this._readyResolve(true);
        };
        this.el.img.onerror = () => {
          this._renderOfflineFallback(place);
          this.plateReady = true;
          this.el.loading.classList.add('is-done');
          if (this._readyResolve) this._readyResolve(true);
        };
        this.el.img.src = targetSrc;
      }
    } else {
      // Offline portable HTML without external baked/places WebPs
      this._renderOfflineFallback(place);
      this.plateReady = true;
      this.el.loading.classList.add('is-done');
      this._readyResolve(true);
    }

    if (districtId) {
      this.focusDistrict(districtId, false);
    }
    return true;
  }

  _renderOfflineFallback(place) {
    const c = this.el.fallbackCanvas;
    c.width = this.plateW;
    c.height = this.plateH;
    c.style.display = 'block';
    this.el.img.style.display = 'none';
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c9b58c';
    ctx.fillRect(0, 0, this.plateW, this.plateH);
    const pxPerKm = this.plateW / 54;
    const w2s = (wx, wy) => [this.plateW * 0.5 + (wx - place.x) * pxPerKm, this.plateH * 0.5 + (wy - place.y) * pxPerKm];
    drawCityInkPlan(ctx, place, w2s, pxPerKm, { alpha: 1.0, night: false, pureInk: false, freeze: false });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    document.body.classList.remove('scroll-viewer-open');
    this.el.root.classList.add('is-hidden');
    this.el.root.setAttribute('aria-hidden', 'true');
    this.opts.onClose?.();
  }

  waitForReady() {
    return this._readyPromise;
  }

  fitToViewport() {
    if (!this.isOpen) return;
    const st = this.opts.getState();
    const vw = st.viewW || window.innerWidth;
    const vh = st.viewH || window.innerHeight;
    const isTight = vh <= 540 || vw <= 680;
    const padX = isTight ? 14 : 36;
    const padTop = isTight ? 50 : 68;
    const padBot = isTight ? 46 : 64;
    const availW = Math.max(180, vw - padX * 2);
    const availH = Math.max(160, vh - padTop - padBot);
    const s = Math.min(availW / this.plateW, availH / this.plateH);
    this.scale = Math.max(0.28, Math.min(2.2, s));
    this.tx = (vw - this.plateW * this.scale) * 0.5;
    this.ty = padTop + (availH - this.plateH * this.scale) * 0.5;
    this._applyTransform();
  }

  zoomAround(factor, cx = null, cy = null) {
    const st = this.opts.getState();
    const vx = cx ?? (st.viewW || window.innerWidth) * 0.5;
    const vy = cy ?? (st.viewH || window.innerHeight) * 0.5;
    const next = Math.max(0.32, Math.min(3.8, this.scale * factor));
    const ratio = next / this.scale;
    this.tx = vx - (vx - this.tx) * ratio;
    this.ty = vy - (vy - this.ty) * ratio;
    this.scale = next;
    this._applyTransform();
  }

  _applyTransform() {
    this.el.stage.style.transform = `translate3d(${this.tx.toFixed(1)}px, ${this.ty.toFixed(1)}px, 0) scale(${this.scale.toFixed(4)})`;
    if (this.el.zoomReadout) {
      this.el.zoomReadout.textContent = `${Math.round(this.scale * 100)}%`;
    }
  }

  syncMode() {
    if (!this.el.root) return;
    const { styleMode, season, editor } = this.opts.getState();
    const mode = styleMode === 2
      ? 'night'
      : (styleMode === 1 ? (season === 'freeze' ? 'pure_freeze' : 'pure') : (season === 'freeze' ? 'freeze' : 'thaw'));
    this.el.modeLayer.dataset.mode = mode;
    this.el.root.dataset.mode = mode;

    this.el.styleDam?.classList.toggle('is-active', styleMode === 0);
    this.el.stylePure?.classList.toggle('is-active', styleMode === 1);
    this.el.styleNight?.classList.toggle('is-active', styleMode === 2);
    this.el.seasonThaw?.classList.toggle('is-active', season === 'thaw');
    this.el.seasonFreeze?.classList.toggle('is-active', season === 'freeze');
    this.el.editBtn?.classList.toggle('is-active', !!editor?.active);
  }

  selectDistrict(did, openDossier = true) {
    this.selectedDistrictId = did;
    this._updateDistrictHighlight();
    this.opts.onSelectDistrict?.(this.placeId, did, openDossier);
  }

  focusDistrict(did, openDossier = false) {
    const place = this._getCurrentPlace();
    if (!place) return;
    const entry = this._getManifestEntry(place.id);
    const d = getEffectiveDistricts(place).find((x) => x.id === did);
    this.selectDistrict(did, openDossier);
    if (!d) return;
    const cd = this._resolveDistrictCoords(entry, d);
    const st = this.opts.getState();
    const vw = st.viewW || window.innerWidth;
    const vh = st.viewH || window.innerHeight;
    const targetScale = Math.max(this.scale, Math.min(1.65, (Math.min(vw, vh) / 760)));
    this.scale = targetScale;
    this.tx = vw * 0.5 - cd.nx * this.plateW * this.scale;
    this.ty = vh * 0.5 - cd.ny * this.plateH * this.scale;
    this._applyTransform();
  }

  renderOverlays() {
    if (!this.isOpen) return;
    const place = this._getCurrentPlace();
    if (!place) return;
    const { worldData } = this.opts.getState();
    const entry = this._getManifestEntry(place.id);
    const W = this.plateW;
    const H = this.plateH;

    const titleText = getPlanTitle(place);
    const subText = String(place.kindLabel || '').trim();
    const fac = worldData?.factions?.find((f) => f.id === (place.zone || place.factionId));
    const sealTop = place.id === 'a_garrison' ? '寧朔' : (place.seal || fac?.seal || String(place.name || '').slice(0, 2));
    const sealBot = place.id === 'a_garrison' ? '鎭撫' : (fac?.seal && fac.seal !== sealTop ? fac.seal : '輿圖');

    if (this.el.titleChip) this.el.titleChip.textContent = titleText;
    if (this.el.sealChip) this.el.sealChip.textContent = Array.from(sealTop)[0] || '圖';

    // 1. Live silk-absorbed ChosunGs colophon title + subtitle
    const titlePt = Math.round(W * 0.026);
    const subPt = Math.round(W * 0.0096);
    const tx = W * 0.896;
    const ty = H * 0.056;

    this.el.inscriptions.innerHTML = '';
    const colophon = document.createElement('div');
    colophon.className = 'sv-colophon';
    colophon.style.left = `${tx.toFixed(1)}px`;
    colophon.style.top = `${ty.toFixed(1)}px`;
    colophon.innerHTML = `
      <div class="sv-colophon-title" style="font-size:${titlePt}px">${_svEsc(titleText)}</div>
      ${subText ? `<div class="sv-colophon-sub" style="font-size:${subPt}px">${_svEsc(subText)}</div>` : ''}
    `;
    this.el.inscriptions.appendChild(colophon);

    // 2. Independent Carved Cinnabar Seal Stack (stays vermilion in ALL modes!)
    const s1 = Math.round(titlePt * 0.86);
    const s2 = Math.round(titlePt * 0.62);
    this.el.seals.innerHTML = '';
    const stack = document.createElement('div');
    stack.className = 'sv-seal-stack';
    stack.style.left = `${Math.min(W - s1 - 16, tx + 16).toFixed(1)}px`;
    stack.style.top = `${(ty + 4).toFixed(1)}px`;
    stack.innerHTML = `
      <div class="sv-seal-intaglio" style="width:${s1}px;height:${s1}px;font-size:${Math.round(s1 * 0.42)}px">${_svFormatSealChars(sealTop)}</div>
      <div class="sv-seal-relief" style="width:${s2}px;height:${s2}px;font-size:${Math.round(s2 * 0.40)}px">${_svFormatSealChars(sealBot)}</div>
    `;
    this.el.seals.appendChild(stack);

    // 3. Interactive 황지 제첨 district slips + oblique 4-corner cinnabar brackets SVG
    const svg = this.el.districtSvg;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = '';
    this.el.districtDock.innerHTML = '';

    const districts = getEffectiveDistricts(place);
    const cartPt = Math.max(12, Math.round(W * 0.0082));

    districts.forEach((d) => {
      const cd = this._resolveDistrictCoords(entry, d);
      const ptsStr = (cd.poly_norm || []).map(([nx, ny]) => `${(nx * W).toFixed(1)},${(ny * H).toFixed(1)}`).join(' ');

      const ns = 'http://www.w3.org/2000/svg';
      const fillPoly = document.createElementNS(ns, 'polygon');
      fillPoly.setAttribute('points', ptsStr);
      fillPoly.setAttribute('class', 'sv-district-fill');
      fillPoly.dataset.did = d.id;

      const brk = document.createElementNS(ns, 'path');
      brk.setAttribute('d', _svBuildObliqueBracketPath(cd.poly_norm, W, H));
      brk.setAttribute('class', 'sv-district-bracket');
      brk.dataset.did = d.id;

      const hit = document.createElementNS(ns, 'polygon');
      hit.setAttribute('points', ptsStr);
      hit.setAttribute('class', 'sv-district-hit');
      hit.dataset.did = d.id;
      hit.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectDistrict(d.id, true);
      });
      hit.addEventListener('pointerenter', () => {
        this.hoveredDistrictId = d.id;
        this._updateDistrictHighlight();
      });
      hit.addEventListener('pointerleave', () => {
        if (this.hoveredDistrictId === d.id) {
          this.hoveredDistrictId = null;
          this._updateDistrictHighlight();
        }
      });

      svg.appendChild(fillPoly);
      svg.appendChild(brk);
      svg.appendChild(hit);

      // Translucent clickable 황지 제첨 cartouche slip
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sv-cartouche';
      btn.dataset.did = d.id;
      btn.style.left = `${(cd.nx * W).toFixed(1)}px`;
      btn.style.top = `${(cd.ny * H).toFixed(1)}px`;
      btn.style.fontSize = `${cartPt}px`;
      btn.textContent = d.name;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectDistrict(d.id, true);
      });
      btn.addEventListener('pointerenter', () => {
        this.hoveredDistrictId = d.id;
        this._updateDistrictHighlight();
      });
      btn.addEventListener('pointerleave', () => {
        if (this.hoveredDistrictId === d.id) {
          this.hoveredDistrictId = null;
          this._updateDistrictHighlight();
        }
      });
      this.el.inscriptions.appendChild(btn);

      // Quick district chip in bottom-left dock
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'sv-dock-chip';
      chip.dataset.did = d.id;
      chip.textContent = d.name;
      chip.addEventListener('click', () => this.focusDistrict(d.id, true));
      this.el.districtDock.appendChild(chip);
    });

    this._updateDistrictHighlight();
  }

  _updateDistrictHighlight() {
    if (!this.el.root) return;
    const sel = this.selectedDistrictId;
    const hov = this.hoveredDistrictId;

    this.el.districtSvg.querySelectorAll('.sv-district-bracket').forEach((n) => {
      const id = n.dataset.did;
      n.classList.toggle('is-active', id === sel);
      n.classList.toggle('is-hover', id === hov && id !== sel);
    });
    this.el.districtSvg.querySelectorAll('.sv-district-fill').forEach((n) => {
      n.classList.toggle('is-active', n.dataset.did === sel);
    });
    this.el.inscriptions.querySelectorAll('.sv-cartouche').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.did === sel));
      b.classList.toggle('is-hover', b.dataset.did === hov);
    });
    this.el.districtDock.querySelectorAll('.sv-dock-chip').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.did === sel));
    });
  }
}

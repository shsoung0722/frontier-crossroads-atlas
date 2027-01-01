// ============================================================================
// Floating Xuan-Paper UI & Inline Worldbuilding Editor Controller
// ----------------------------------------------------------------------------
// Drives the minimalist floating controls, origin-aware layers popover,
// quiet bottom-left metric scale/elevation HUD, and collapsible translucent
// hanji scroll drawer (Dossier + Live Inline Editor + Gazetteer + Factions +
// Topographical Labels).
// ============================================================================

import {
  hasDetailedPlan,
  getEffectiveDistricts,
  getZoomCtaLabel,
  getPlanTitleSuffix,
  getIdealPlanZoom,
} from '../render/CityInkPlan.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CAT_LABELS = {
  all: '전체',
  city: '도시',
  fortress: '요새·관문',
  town: '마을·장시',
  bridge: '다리',
  terrain: '지형·고개',
};

const PLAN_LABELS = {
  capital: '도성 (이중 성곽·운하)',
  garrison: '군사 주둔도시',
  satellite: '외곽 위성 성읍',
  gate: '협곡 3중 관문',
  confluence: '합수 나루·교역진',
  market: '국경 장시 (목책)',
  riverfort: '강안 수비 보루',
  mountain: '산성 요새',
  citadel: '전선 요새',
  mine: '은광 채굴촌',
  saltport: '염전·해안 포구',
  exile: '유배·산간 마을',
};

const TERRAIN_KINDS = {
  mountain: '산맥',
  river: '강·하천',
  water: '바다·하구',
  cliff: '절벽·단애',
  canyon: '협곡·고개',
  plain: '평야·분지',
  forest: '삼림·밀림',
  region: '광역 지대',
};

export class FloatingUI {
  constructor(actions) {
    this.actions = actions;
    this.drawerOpen = false;
    this.activeTab = 'detail'; // 'detail' | 'list' | 'factions' | 'terrain'
    this.gazQuery = '';
    this.gazCat = 'all';
    this.toastTimer = null;
    this._undoArmedForInput = null;

    this.el = {
      bootVeil: document.getElementById('boot-veil'),
      topDock: document.getElementById('top-dock'),
      btnRotate: document.getElementById('btn-rotate'),
      btnEdit: document.getElementById('btn-edit'),
      btnGaz: document.getElementById('btn-gaz'),
      btnLayers: document.getElementById('btn-layers'),
      btnHideUi: document.getElementById('btn-hide-ui'),
      unhideBtn: document.getElementById('unhide-btn'),

      editBar: document.getElementById('edit-bar'),
      toolSelect: document.getElementById('tool-select'),
      toolAddPlace: document.getElementById('tool-add-place'),
      toolAddLabel: document.getElementById('tool-add-label'),
      toolAddFaction: document.getElementById('tool-add-faction'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnSaveJson: document.getElementById('btn-save-json'),
      btnLoadJson: document.getElementById('btn-load-json'),
      btnExportPng: document.getElementById('btn-export-png'),
      fileImportJson: document.getElementById('file-import-json'),

      layersPop: document.getElementById('layers-popover'),
      chkContours: document.getElementById('chk-contours'),
      chkBorders: document.getElementById('chk-borders'),
      chkTerrainLabels: document.getElementById('chk-terrainLabels'),
      chkOldRoads: document.getElementById('chk-oldRoads'),
      chkHamlets: document.getElementById('chk-hamlets'),
      chkRoutes: document.getElementById('chk-routes'),
      chkMilitary: document.getElementById('chk-military'),
      chkSmuggle: document.getElementById('chk-smuggle'),
      chkMist: document.getElementById('chk-mist'),
      chkGrid: document.getElementById('chk-grid'),
      btnPopPng: document.getElementById('btn-pop-png'),
      btnPopReset: document.getElementById('btn-pop-reset'),

      scaleKm: document.getElementById('scale-km'),
      scaleDays: document.getElementById('scale-days'),
      scaleTrack: document.getElementById('scale-track'),
      hudTelemetry: document.getElementById('hud-telemetry'),
      scaleCityNote: document.getElementById('scale-city-note'),

      styleDamchae: document.getElementById('style-damchae'),
      stylePure: document.getElementById('style-pure'),
      styleNight: document.getElementById('style-night'),
      seasonThaw: document.getElementById('season-thaw'),
      seasonFreeze: document.getElementById('season-freeze'),
      btnMeasure: document.getElementById('btn-measure'),
      btnZoomOut: document.getElementById('btn-zoom-out'),
      zoomReadout: document.getElementById('zoom-readout'),
      btnZoomIn: document.getElementById('btn-zoom-in'),
      btnFitContinent: document.getElementById('btn-fit-continent'),
      btnFitCity: document.getElementById('btn-fit-city'),

      drawer: document.getElementById('scroll-drawer'),
      drawerBody: document.getElementById('drawer-body'),
      btnCloseDrawer: document.getElementById('btn-close-drawer'),
      dtabDetail: document.getElementById('dtab-detail'),
      dtabList: document.getElementById('dtab-list'),
      dtabFactions: document.getElementById('dtab-factions'),
      dtabTerrain: document.getElementById('dtab-terrain'),

      toast: document.getElementById('toast'),
      themeMeta: document.querySelector('meta[name="theme-color"]'),
    };

    this._bindStaticControls();
  }

  _bindStaticControls() {
    const { el, actions } = this;

    // Top-right dock
    el.btnRotate?.addEventListener('click', () => {
      actions.toggleRotateMode();
    });
    el.btnEdit.addEventListener('click', () => {
      actions.toggleEditMode();
    });
    el.btnGaz.addEventListener('click', () => {
      if (this.drawerOpen && this.activeTab === 'list') {
        this.closeDrawer();
      } else {
        this.openDrawer('list');
      }
    });
    el.btnLayers.addEventListener('click', (e) => {
      e.stopPropagation();
      const hidden = el.layersPop.classList.toggle('is-hidden');
      el.btnLayers.setAttribute('aria-pressed', String(!hidden));
    });
    document.addEventListener('click', (e) => {
      if (!el.layersPop.classList.contains('is-hidden') &&
          !el.layersPop.contains(e.target) &&
          e.target !== el.btnLayers) {
        el.layersPop.classList.add('is-hidden');
        el.btnLayers.setAttribute('aria-pressed', 'false');
      }
    });

    el.btnHideUi.addEventListener('click', () => actions.toggleHideUI(true));
    el.unhideBtn.addEventListener('click', () => actions.toggleHideUI(false));

    // Edit bar tools
    el.toolSelect.addEventListener('click', () => actions.setEditTool('select'));
    el.toolAddPlace.addEventListener('click', () => actions.setEditTool('add-place'));
    el.toolAddLabel.addEventListener('click', () => actions.setEditTool('add-label'));
    el.toolAddFaction.addEventListener('click', () => actions.addFactionAtCenter());
    el.btnUndo.addEventListener('click', () => actions.undo());
    el.btnRedo.addEventListener('click', () => actions.redo());
    el.btnSaveJson.addEventListener('click', () => actions.saveJson());
    el.btnLoadJson.addEventListener('click', () => el.fileImportJson.click());
    el.btnExportPng.addEventListener('click', () => actions.export4KPng());
    el.btnPopPng.addEventListener('click', () => {
      el.layersPop.classList.add('is-hidden');
      el.btnLayers.setAttribute('aria-pressed', 'false');
      actions.export4KPng();
    });
    el.btnPopReset.addEventListener('click', () => {
      if (window.confirm('로컬에 저장된 수정본을 초기화하고 원본 SSOT 데이터로 되돌릴까요?')) {
        actions.resetLocalEdits();
      }
    });
    el.fileImportJson.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const text = await f.text();
        actions.importJsonText(text);
      } catch (err) {
        this.showToast('불러오기 실패: ' + err.message);
      }
      e.target.value = '';
    });

    // Layers checkboxes
    const bindLayer = (input, key) => {
      if (!input) return;
      input.addEventListener('change', () => actions.setLayer(key, input.checked));
    };
    bindLayer(el.chkContours, 'contours');
    bindLayer(el.chkBorders, 'borders');
    bindLayer(el.chkTerrainLabels, 'terrainLabels');
    bindLayer(el.chkOldRoads, 'oldRoads');
    bindLayer(el.chkHamlets, 'hamlets');
    bindLayer(el.chkRoutes, 'routes');
    bindLayer(el.chkMilitary, 'military');
    bindLayer(el.chkSmuggle, 'smuggle');
    bindLayer(el.chkMist, 'mist');
    bindLayer(el.chkGrid, 'grid');

    // Bottom dock: styles, season, measure, zoom, quick views
    el.styleDamchae.addEventListener('click', () => actions.setStyle(0));
    el.stylePure.addEventListener('click', () => actions.setStyle(1));
    el.styleNight.addEventListener('click', () => actions.setStyle(2));
    el.seasonThaw.addEventListener('click', () => actions.setSeason('thaw'));
    el.seasonFreeze.addEventListener('click', () => actions.setSeason('freeze'));
    el.btnMeasure.addEventListener('click', () => actions.toggleMeasure());
    el.btnZoomOut.addEventListener('click', () => actions.zoomBy(1 / 1.45));
    el.btnZoomIn.addEventListener('click', () => actions.zoomBy(1.45));
    el.btnFitContinent.addEventListener('click', () => actions.fitContinent());
    el.btnFitCity.addEventListener('click', () => actions.flyToActiveCityPlan());

    // Drawer tabs & close
    el.btnCloseDrawer.addEventListener('click', () => this.closeDrawer());
    el.dtabDetail.addEventListener('click', () => this.setTab('detail'));
    el.dtabList.addEventListener('click', () => this.setTab('list'));
    el.dtabFactions.addEventListener('click', () => this.setTab('factions'));
    el.dtabTerrain.addEventListener('click', () => this.setTab('terrain'));
  }

  hideBootVeil() {
    if (this.el.bootVeil) {
      this.el.bootVeil.classList.add('is-done');
    }
  }

  showToast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('is-show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('is-show'), 2600);
  }

  openDrawer(tab) {
    if (tab) this.activeTab = tab;
    if (this.activeTab === 'factions' && this.actions.getState().editor.active) {
      this.actions.ensureBordersVisible?.();
    }
    this.drawerOpen = true;
    this.el.drawer.classList.remove('is-closed');
    this.syncToolbar();
    this.renderDrawer();
  }

  closeDrawer() {
    this.drawerOpen = false;
    this.el.drawer.classList.add('is-closed');
    this.syncToolbar();
  }

  setTab(tab) {
    this.activeTab = tab;
    if (tab === 'factions' && this.actions.getState().editor.active) {
      this.actions.ensureBordersVisible?.();
    }
    this.syncToolbar();
    this.renderDrawer();
  }

  syncToolbar() {
    const { el, actions } = this;
    const state = actions.getState();
    const editor = state.editor;

    if (el.btnRotate) {
      const isForced = !!state.forceLandscape;
      const isFs = !!document.fullscreenElement;
      const isPortrait = window.innerHeight > window.innerWidth;
      el.btnRotate.setAttribute('aria-pressed', String(isForced || isFs));
      if (isForced) {
        el.btnRotate.textContent = '세로복귀';
      } else if (isFs) {
        el.btnRotate.textContent = '창모드';
      } else if (isPortrait) {
        el.btnRotate.textContent = '가로보기';
      } else {
        el.btnRotate.textContent = '전체화면';
      }
    }

    el.btnEdit.setAttribute('aria-pressed', String(editor.active));
    el.btnGaz.setAttribute('aria-pressed', String(this.drawerOpen && this.activeTab === 'list'));
    el.editBar.classList.toggle('is-hidden', !editor.active);

    el.toolSelect.classList.toggle('is-active', editor.tool === 'select');
    el.toolAddPlace.classList.toggle('is-active', editor.tool === 'add-place');
    el.toolAddLabel.classList.toggle('is-active', editor.tool === 'add-label');

    el.btnUndo.disabled = editor.undoStack.length === 0;
    el.btnRedo.disabled = editor.redoStack.length === 0;
    el.btnUndo.style.opacity = editor.undoStack.length ? '1' : '0.42';
    el.btnRedo.style.opacity = editor.redoStack.length ? '1' : '0.42';

    el.styleDamchae.classList.toggle('is-active', state.styleMode === 0);
    el.stylePure.classList.toggle('is-active', state.styleMode === 1);
    el.styleNight.classList.toggle('is-active', state.styleMode === 2);
    document.documentElement.classList.toggle('night', state.styleMode === 2);
    if (el.themeMeta) {
      el.themeMeta.setAttribute('content', state.styleMode === 2 ? '#141d20' : '#c5b28c');
    }

    el.seasonThaw.classList.toggle('is-active', state.season === 'thaw');
    el.seasonFreeze.classList.toggle('is-active', state.season === 'freeze');

    el.btnMeasure.setAttribute('aria-pressed', String(state.measureMode));

    el.dtabDetail.classList.toggle('is-active', this.activeTab === 'detail');
    el.dtabList.classList.toggle('is-active', this.activeTab === 'list');
    el.dtabFactions.classList.toggle('is-active', this.activeTab === 'factions');
    el.dtabTerrain.classList.toggle('is-active', this.activeTab === 'terrain');

    if (el.chkContours) el.chkContours.checked = !!state.layers.contours;
    if (el.chkBorders) el.chkBorders.checked = !!state.layers.borders;
    if (el.chkTerrainLabels) el.chkTerrainLabels.checked = !!state.layers.terrainLabels;
    if (el.chkOldRoads) el.chkOldRoads.checked = !!state.layers.oldRoads;
    if (el.chkHamlets) el.chkHamlets.checked = !!state.layers.hamlets;
    if (el.chkRoutes) el.chkRoutes.checked = !!state.layers.routes;
    if (el.chkMilitary) el.chkMilitary.checked = !!state.layers.military;
    if (el.chkSmuggle) el.chkSmuggle.checked = !!state.layers.smuggle;
    if (el.chkMist) el.chkMist.checked = !!state.layers.mist;
    if (el.chkGrid) el.chkGrid.checked = !!state.layers.grid;
  }

  updateHud(cam, cursorWorld, terrainSample) {
    const { el } = this;
    el.zoomReadout.textContent = `${cam.zoom.toFixed(cam.zoom >= 10 ? 0 : 1)}×`;

    // Pick a clean cartographic bar step targeting ~95..145 CSS pixels
    const steps = [500, 250, 100, 50, 25, 10, 5, 2, 1];
    let bestKm = 250;
    for (const s of steps) {
      const px = s * cam.pxPerKm;
      if (px >= 68 && px <= 155) { bestKm = s; break; }
      if (px > 155) bestKm = s;
    }
    const barPx = Math.max(46, Math.min(165, Math.round(bestKm * cam.pxPerKm)));
    el.scaleTrack.style.width = `${barPx}px`;
    el.scaleKm.textContent = `${bestKm.toLocaleString()} km`;

    const cartD = bestKm / 25;
    const courierD = bestKm / 130;
    const fmtD = (d) => (d >= 1 ? `${Math.round(d)}일` : `${Math.max(1, Math.round(d * 24))}시간`);
    el.scaleDays.textContent = `수레 ~${fmtD(cartD)} · 파발 ~${fmtD(courierD)}`;

    if (cursorWorld && terrainSample) {
      const ex = Math.max(0, Math.min(2200, Math.round(cursorWorld.wx)));
      const ny = Math.max(0, Math.min(1400, Math.round(cursorWorld.wy)));
      const elevStr = terrainSample.isWater
        ? '수면 · 해안'
        : `해발 ${Math.max(0, terrainSample.elevM).toLocaleString()} m`;
      el.hudTelemetry.textContent = `E ${ex.toLocaleString()} · N ${ny.toLocaleString()} km · ${elevStr}`;
    }

    if (el.scaleCityNote) el.scaleCityNote.style.display = 'none';
  }

  // Helper: arm 1 undo snapshot per input field edit session so typing is smooth
  _armUndoOnce(fieldKey, editor) {
    if (this._undoArmedForInput !== fieldKey) {
      editor.pushUndo('field-' + fieldKey);
      this._undoArmedForInput = fieldKey;
    }
  }

  renderDrawer() {
    if (!this.drawerOpen) return;
    this._undoArmedForInput = null;
    const body = this.el.drawerBody;
    const state = this.actions.getState();
    const { worldData, editor } = state;

    if (this.activeTab === 'list') {
      this._renderGazetteer(body, worldData, state);
    } else if (this.activeTab === 'factions') {
      this._renderFactionsTab(body, worldData, state);
    } else if (this.activeTab === 'terrain') {
      this._renderTerrainTab(body, worldData, state);
    } else {
      if (editor.active) {
        this._renderEditDetail(body, worldData, state);
      } else {
        this._renderViewDetail(body, worldData, state);
      }
    }
  }

  // --- VIEW MODE DOSSIER ---
  _renderViewDetail(body, worldData, state) {
    const { selectedPlaceId, selectedDistrictId, season, editor } = state;
    const place = selectedPlaceId ? worldData.places.find((p) => p.id === selectedPlaceId) : null;

    if (place) {
      const fac = worldData.factions.find((f) => f.id === (place.zone || place.factionId));
      const linksHtml = (place.links || []).map((lid) => {
        const lp = worldData.places.find((x) => x.id === lid);
        if (!lp) return '';
        const km = Math.round(Math.hypot(lp.x - place.x, lp.y - place.y));
        return `<button type="button" class="link-chip" data-jump-place="${esc(lp.id)}">${esc(lp.name)} (${km}km)</button>`;
      }).join('');

      const effDistricts = getEffectiveDistricts(place);
      const distsHtml = effDistricts.map((d) => `
        <li>
          <button type="button" class="district-btn ${d.id === selectedDistrictId ? 'is-active' : ''}" data-select-district="${esc(d.id)}">
            <strong>${esc(d.name)}</strong>
            <span>${esc(d.desc)}</span>
          </button>
        </li>
      `).join('');
      const planSuffix = getPlanTitleSuffix(place);
      const zoomCta = getZoomCtaLabel(place);
      const targetInteriorZoom = getIdealPlanZoom(place, state.viewW, state.viewH);

      const localFacs = Array.isArray(place.localFactions) ? place.localFactions : [];
      const findOwnerFactionId = (lfName) => {
        const clean = String(lfName || '').split('(')[0].trim();
        for (const f of worldData.factions) {
          if ((f.subFactions || []).some((sf) => sf.name.startsWith(clean))) return f.id;
        }
        return fac ? fac.id : '';
      };
      const localFacsHtml = localFacs.length
        ? `<div class="faction-tags" aria-label="관련 세력">${localFacs.map((lf) => {
            const fid = findOwnerFactionId(lf);
            return `<button type="button" class="faction-tag" data-jump-faction="${esc(fid)}" title="해당 세력권 상세 보기">${esc(lf)}</button>`;
          }).join('')}</div>`
        : '';

      body.innerHTML = `
        <div class="dossier-cat">${fac ? `${esc(fac.name)} · ` : ''}${esc(place.kindLabel || CAT_LABELS[place.cat] || '거점')} · E ${place.x}, N ${place.y} km</div>
        <h3 class="dossier-title">
          ${fac ? `<span class="seal-chip">${esc(fac.seal || fac.code)}</span>` : ''}
          <span>${esc(place.name)}</span>
        </h3>
        ${localFacsHtml}
        <div class="dossier-actions">
          ${hasDetailedPlan(place)
            ? `<button type="button" class="ink-btn is-active" id="btn-do-cityzoom">${esc(zoomCta)}</button>`
            : `<button type="button" class="ink-btn subtle" id="btn-do-nearzoom">주변 지형 확대 (5×)</button>`}
          <button type="button" class="ink-btn subtle" id="btn-do-editplace">이 거점 편집</button>
        </div>
        <dl class="dossier-dl">
          ${place.meta ? `<div><dt>규모 · 성격</dt><dd>${esc(place.meta)}</dd></div>` : ''}
          ${place.terrain ? `<div><dt>지형 입지</dt><dd>${esc(place.terrain)}</dd></div>` : ''}
          ${place.economy ? `<div><dt>경제 · 교역 · 물류</dt><dd>${esc(place.economy)}</dd></div>` : ''}
          ${place.thaw ? `<div><dt>${season === 'thaw' ? '● 해빙기 (현재 계절)' : '해빙기'}</dt><dd>${esc(place.thaw)}</dd></div>` : ''}
          ${place.freeze ? `<div><dt>${season === 'freeze' ? '● 결빙기 (현재 계절)' : '결빙기'}</dt><dd>${esc(place.freeze)}</dd></div>` : ''}
          ${place.tension ? `<div><dt>현장 긴장 · 쟁점</dt><dd>${esc(place.tension)}</dd></div>` : ''}
        </dl>
        ${distsHtml ? `
          <div style="margin-top:14px;">
            <div class="dossier-cat" style="font-weight:700;">내부 주요 구역 (클릭 시 ${esc(planSuffix)} 집중)</div>
            <ul class="district-list">${distsHtml}</ul>
          </div>` : ''}
        ${linksHtml ? `
          <div style="margin-top:14px;">
            <div class="dossier-cat" style="font-weight:700;">인접 연결 거점</div>
            <div class="link-chips">${linksHtml}</div>
          </div>` : ''}
      `;

      body.querySelector('#btn-do-cityzoom')?.addEventListener('click', () => {
        this.actions.openScrollViewer(place.id);
      });
      body.querySelector('#btn-do-nearzoom')?.addEventListener('click', () => {
        this.actions.flyTo(place.x, place.y, 5.2);
      });
      body.querySelector('#btn-do-editplace')?.addEventListener('click', () => {
        editor.select('place', place.id);
        this.actions.toggleEditMode(true);
      });
      body.querySelectorAll('[data-jump-faction]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const fid = btn.getAttribute('data-jump-faction');
          if (fid) this.actions.selectFaction(fid);
        });
      });
      body.querySelectorAll('[data-select-district]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const did = btn.getAttribute('data-select-district');
          this.actions.focusDistrict(place.id, did);
        });
      });
      body.querySelectorAll('[data-jump-place]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pid = btn.getAttribute('data-jump-place');
          this.actions.selectPlace(pid, true);
        });
      });
      return;
    }

    // If a faction was inspected
    if (editor.selectedType === 'faction' && editor.selectedId) {
      const fac = worldData.factions.find((f) => f.id === editor.selectedId);
      if (fac) {
        const members = worldData.places.filter((p) => (p.zone || p.factionId) === fac.id);
        const subFactions = Array.isArray(fac.subFactions) ? fac.subFactions : [];
        const subFacHtml = subFactions.length ? `
          <div class="dossier-cat" style="font-weight:700;margin-top:6px;">권역 내 핵심 세력 · 파벌 · 부족 (${subFactions.length})</div>
          <ul class="subfaction-list">
            ${subFactions.map((sf) => `
              <li class="subfaction-card" style="border-left-color:${esc(fac.color)};">
                <div class="subfaction-head">
                  <strong>${esc(sf.name)}</strong>
                  ${sf.base ? `<span class="subfaction-base">${esc(sf.base)}</span>` : ''}
                </div>
                <p class="subfaction-desc">${esc(sf.desc)}</p>
              </li>
            `).join('')}
          </ul>
        ` : '';
        const cluster = (worldData.hamletClusters || []).find((hc) => hc.zone === fac.id);
        const clusterHtml = cluster ? `
          <div class="dossier-cat" style="font-weight:700;margin-bottom:5px;">지방 촌락 군락 특색</div>
          <div class="cluster-card">
            <strong>${esc(cluster.name)}</strong><span class="cluster-suffix">${esc(cluster.suffixes)}</span>
            <div style="margin-top:3px;">${esc(cluster.desc)}</div>
          </div>
        ` : '';
        body.innerHTML = `
          <div class="dossier-cat">세력권 · 국경</div>
          <h3 class="dossier-title">
            <span class="seal-chip" style="border-color:${esc(fac.color)};color:${esc(fac.color)}">${esc(fac.seal || fac.code)}</span>
            <span>${esc(fac.code ? `${fac.code} · ${fac.name}` : fac.name)}</span>
          </h3>
          ${fac.royalHouse ? `<div class="royal-banner" style="border-left-color:${esc(fac.color)};">${esc(fac.royalHouse)}</div>` : ''}
          <div style="font-size:12px;color:var(--ink-muted);margin-bottom:8px;">${esc(fac.subtitle)}</div>
          <div class="dossier-actions">
            <button type="button" class="ink-btn is-active" id="btn-edit-this-fac">국경선·세력명 편집</button>
          </div>
          <p style="margin:0 0 12px;">${esc(fac.summary)}</p>
          ${subFacHtml}
          ${clusterHtml}
          <div class="dossier-cat" style="font-weight:700;">권역 내 주요 거점 (${members.length})</div>
          <div class="link-chips">
            ${members.map((m) => `<button type="button" class="link-chip" data-jump-place="${esc(m.id)}">${esc(m.name)}</button>`).join('')}
          </div>
        `;
        body.querySelector('#btn-edit-this-fac')?.addEventListener('click', () => {
          this.actions.toggleEditMode(true);
        });
        body.querySelectorAll('[data-jump-place]').forEach((btn) => {
          btn.addEventListener('click', () => this.actions.selectPlace(btn.getAttribute('data-jump-place'), true));
        });
        return;
      }
    }

    // Default orientation card
    const quickIds = ['d_capital', 'sacred_peak', 'a_garrison', 'confluence', 'c_market'];
    const quickHtml = quickIds.map((id) => {
      const p = worldData.places.find((x) => x.id === id);
      return p ? `<button type="button" class="link-chip" data-jump-place="${esc(p.id)}">${esc(p.name)}</button>` : '';
    }).join('');

    body.innerHTML = `
      <div class="dossier-cat">${esc(worldData.meta.subtitle || '화선지 수묵 풀스크린 여지도')}</div>
      <h3 class="dossier-title">
        <span class="seal-chip">${esc(worldData.meta.sealText || '邊境輿圖')}</span>
        <span>${esc(worldData.meta.title || '변경 교차로 여지도')}</span>
      </h3>
      <p style="margin:8px 0 12px;color:var(--ink-muted);">
        <strong>1×~14× 대륙 여지도</strong>를 자유롭게 확대해 지형과 거점을 살펴보고, 도시·마을을 <strong>클릭(화폭 펼치기)</strong>하거나 <strong>더블클릭</strong>하면 고밀도 상세 수묵 화첩이 펼쳐집니다.
      </p>
      <div class="dossier-cat" style="font-weight:700;">핵심 거점 바로가기</div>
      <div class="link-chips" style="margin-bottom:14px;">${quickHtml}</div>
      <div class="dossier-actions">
        <button type="button" class="ink-btn is-active" id="btn-start-edit">지명·국경 직접 편집 시작 (E)</button>
      </div>
    `;
    body.querySelectorAll('[data-jump-place]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.selectPlace(btn.getAttribute('data-jump-place'), true));
    });
    body.querySelector('#btn-start-edit')?.addEventListener('click', () => {
      this.actions.toggleEditMode(true);
    });
  }

  // --- LIVE EDIT MODE INLINE FORMS ---
  _renderEditDetail(body, worldData, state) {
    const { editor } = state;

    // 1. Editing a Place
    if (editor.selectedType === 'place' && editor.selectedId) {
      const p = worldData.places.find((x) => x.id === editor.selectedId);
      if (p) {
        const factionOpts = worldData.factions.map((f) =>
          `<option value="${esc(f.id)}" ${(p.zone || p.factionId) === f.id ? 'selected' : ''}>${esc(f.code ? `${f.code} · ${f.name}` : f.name)}</option>`
        ).join('');
        const planOpts = Object.entries(PLAN_LABELS).map(([k, v]) =>
          `<option value="${k}" ${(p.planType || 'satellite') === k ? 'selected' : ''}>${esc(v)}</option>`
        ).join('');
        const catOpts = Object.entries(CAT_LABELS).filter(([k]) => k !== 'all').map(([k, v]) =>
          `<option value="${k}" ${p.cat === k ? 'selected' : ''}>${esc(v)}</option>`
        ).join('');

        const distRows = (p.districts || []).map((d, idx) => `
          <div style="border:1px solid var(--ink-border);border-radius:6px;padding:8px;display:grid;gap:6px;background:var(--paper-elev);">
            <div style="display:flex;gap:6px;align-items:center;">
              <input type="text" data-dist-name="${idx}" value="${esc(d.name)}" placeholder="구역명" style="flex:1;padding:5px 7px;border:1px solid var(--ink-border-strong);border-radius:4px;background:var(--paper-solid);color:var(--ink);font-family:var(--font-serif);font-size:12px;" />
              <button type="button" class="ink-btn danger" data-del-dist="${idx}" style="padding:4px 7px;">삭제</button>
            </div>
            <textarea data-dist-desc="${idx}" placeholder="구역 설명" style="min-height:42px;padding:5px 7px;border:1px solid var(--ink-border-strong);border-radius:4px;background:var(--paper-solid);color:var(--ink);font-family:var(--font-serif);font-size:11.5px;">${esc(d.desc)}</textarea>
          </div>
        `).join('');

        body.innerHTML = `
          <div class="edit-tip" style="margin-bottom:10px;">
            지도 위에서 이 거점 아이콘을 드래그해 위치를 바꿀 수 있습니다. 수정 내용은 즉시 반영됩니다.
          </div>
          <div class="form-stack">
            <div class="field">
              <label>거점 명칭</label>
              <input type="text" id="ed-p-name" value="${esc(p.name)}" />
            </div>
            <div class="field-row">
              <div class="field">
                <label>분류</label>
                <select id="ed-p-cat">${catOpts}</select>
              </div>
              <div class="field">
                <label>소속 세력</label>
                <select id="ed-p-zone">${factionOpts}</select>
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label>세부 유형 라벨</label>
                <input type="text" id="ed-p-kind" value="${esc(p.kindLabel || '')}" />
              </div>
              <div class="field">
                <label>위계 (1=대거점, 3=세부)</label>
                <select id="ed-p-tier">
                  <option value="1" ${p.tier === 1 ? 'selected' : ''}>1급 핵심</option>
                  <option value="2" ${p.tier === 2 ? 'selected' : ''}>2급 주요</option>
                  <option value="3" ${p.tier === 3 ? 'selected' : ''}>3급 국지</option>
                </select>
              </div>
            </div>
            <div class="field-row">
              <div class="field"><label>동경 X (km)</label><input type="number" id="ed-p-x" value="${p.x}" min="0" max="2200" /></div>
              <div class="field"><label>북위 Y (km)</label><input type="number" id="ed-p-y" value="${p.y}" min="0" max="1400" /></div>
            </div>
            <div class="field-row" style="align-items:end;">
              <label class="layer-row" style="padding:7px 4px;">
                <span>도성 내부 평면도 표시</span>
                <input type="checkbox" id="ed-p-hasplan" ${p.hasPlan ? 'checked' : ''} />
              </label>
              <div class="field">
                <label>도성 건축 양식</label>
                <select id="ed-p-plantype">${planOpts}</select>
              </div>
            </div>
            <div class="field"><label>규모 · 요약</label><input type="text" id="ed-p-meta" value="${esc(p.meta || '')}" /></div>
            <div class="field"><label>지형 입지</label><textarea id="ed-p-terrain">${esc(p.terrain || '')}</textarea></div>
            <div class="field"><label>경제 · 교역</label><textarea id="ed-p-economy">${esc(p.economy || '')}</textarea></div>
            <div class="field"><label>해빙기 상황</label><textarea id="ed-p-thaw">${esc(p.thaw || '')}</textarea></div>
            <div class="field"><label>결빙기 상황</label><textarea id="ed-p-freeze">${esc(p.freeze || '')}</textarea></div>
            <div class="field"><label>현장 긴장 · 쟁점</label><textarea id="ed-p-tension">${esc(p.tension || '')}</textarea></div>

            <div class="field">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <label>도시 내부 구역 (${(p.districts || []).length})</label>
                <button type="button" class="ink-btn subtle" id="btn-add-dist" style="padding:4px 8px;font-size:11px;">+ 구역 추가</button>
              </div>
              <div style="display:grid;gap:6px;margin-top:4px;">${distRows}</div>
            </div>

            <div style="display:flex;gap:8px;padding-top:6px;border-top:1px solid var(--ink-border);">
              <button type="button" class="ink-btn subtle" id="btn-ed-cityzoom" style="flex:1;justify-content:center;">내부 평면도 보기</button>
              <button type="button" class="ink-btn danger" id="btn-del-place">거점 삭제</button>
            </div>
          </div>
        `;

        const bindText = (sel, key, transform = (v) => v) => {
          const inp = body.querySelector(sel);
          if (!inp) return;
          inp.addEventListener('input', () => {
            this._armUndoOnce(`p_${p.id}_${key}`, editor);
            p[key] = transform(inp.value);
            if (key === 'zone') p.factionId = p.zone;
            editor._persistLocal();
            this.actions.redraw(true);
          });
        };
        bindText('#ed-p-name', 'name');
        bindText('#ed-p-cat', 'cat');
        bindText('#ed-p-zone', 'zone');
        bindText('#ed-p-kind', 'kindLabel');
        bindText('#ed-p-tier', 'tier', (v) => Number(v));
        bindText('#ed-p-x', 'x', (v) => Math.max(0, Math.min(2200, Number(v) || 0)));
        bindText('#ed-p-y', 'y', (v) => Math.max(0, Math.min(1400, Number(v) || 0)));
        bindText('#ed-p-plantype', 'planType');
        bindText('#ed-p-meta', 'meta');
        bindText('#ed-p-terrain', 'terrain');
        bindText('#ed-p-economy', 'economy');
        bindText('#ed-p-thaw', 'thaw');
        bindText('#ed-p-freeze', 'freeze');
        bindText('#ed-p-tension', 'tension');

        body.querySelector('#ed-p-hasplan')?.addEventListener('change', (e) => {
          editor.pushUndo('toggle-hasplan');
          p.hasPlan = e.target.checked;
          if (!p.planSeed) p.planSeed = Math.floor(Math.random() * 900000) + 10000;
          editor._persistLocal();
          this.actions.redraw(false);
        });

        body.querySelectorAll('[data-dist-name]').forEach((inp) => {
          const idx = Number(inp.getAttribute('data-dist-name'));
          inp.addEventListener('input', () => {
            this._armUndoOnce(`pdn_${p.id}_${idx}`, editor);
            p.districts[idx].name = inp.value;
            editor._persistLocal();
            this.actions.redraw(true);
          });
        });
        body.querySelectorAll('[data-dist-desc]').forEach((inp) => {
          const idx = Number(inp.getAttribute('data-dist-desc'));
          inp.addEventListener('input', () => {
            this._armUndoOnce(`pdd_${p.id}_${idx}`, editor);
            p.districts[idx].desc = inp.value;
            editor._persistLocal();
          });
        });
        body.querySelectorAll('[data-del-dist]').forEach((btn) => {
          const idx = Number(btn.getAttribute('data-del-dist'));
          btn.addEventListener('click', () => {
            editor.pushUndo('del-dist');
            p.districts.splice(idx, 1);
            editor._persistLocal();
            this.actions.redraw(false);
          });
        });
        body.querySelector('#btn-add-dist')?.addEventListener('click', () => {
          editor.pushUndo('add-dist');
          if (!p.districts) p.districts = [];
          p.districts.push({
            id: 'd_' + Date.now().toString(36),
            name: '새 구역',
            rx: ((p.districts.length % 3) - 1) * 2.4,
            ry: (Math.floor(p.districts.length / 3) - 1) * 2.2,
            rw: 2.6,
            rh: 2.1,
            desc: '구역 설명을 입력하세요.',
            kind: 'ward',
          });
          p.hasPlan = true;
          editor._persistLocal();
          this.actions.redraw(false);
        });
        body.querySelector('#btn-ed-cityzoom')?.addEventListener('click', () => this.actions.flyTo(p.x, p.y, 22));
        body.querySelector('#btn-del-place')?.addEventListener('click', () => {
          if (window.confirm(`"${p.name}" 거점을 삭제할까요?`)) editor.deletePlace(p.id);
        });
        return;
      }
    }

    // 2. Editing a Faction & Border Polygon
    if (editor.selectedType === 'faction' && editor.selectedId) {
      const fac = worldData.factions.find((f) => f.id === editor.selectedId);
      if (fac) {
        body.innerHTML = `
          <div class="edit-tip" style="margin-bottom:10px;">
            <strong>국경선 직접 편집:</strong> 지도 위 붉은 꼭짓점을 드래그해 이동하고, 변 중앙의 <strong>(+)</strong>를 클릭해 꼭짓점을 추가하며, 꼭짓점을 <strong>우클릭</strong>해 삭제할 수 있습니다. 세력명 점선 박스를 드래그해 위치도 옮길 수 있습니다.
          </div>
          <div class="form-stack">
            <div class="field-row">
              <div class="field"><label>권역 부호 (비우면 숨김)</label><input type="text" id="ed-f-code" value="${esc(fac.code || '')}" /></div>
              <div class="field"><label>낙관 인장 (2자 권장)</label><input type="text" id="ed-f-seal" value="${esc(fac.seal || '')}" maxlength="4" /></div>
            </div>
            <div class="field"><label>국가 · 세력 명칭</label><input type="text" id="ed-f-name" value="${esc(fac.name)}" /></div>
            <div class="field"><label>부제 (지도 표시)</label><input type="text" id="ed-f-sub" value="${esc(fac.subtitle || '')}" /></div>
            <div class="field-row">
              <div class="field">
                <label>세력 담채 색상</label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input type="color" id="ed-f-color" value="${esc(fac.color || '#2e5d56')}" style="width:42px;height:32px;border:1px solid var(--ink-border-strong);border-radius:4px;background:none;cursor:pointer;" />
                  <span id="ed-f-color-hex" style="font-family:var(--font-mono);font-size:11.5px;color:var(--ink-muted);">${esc(fac.color)}</span>
                </div>
              </div>
              <div class="field">
                <label>국경선 양식</label>
                <select id="ed-f-bstyle">
                  <option value="cinnabar-double" ${fac.borderStyle === 'cinnabar-double' ? 'selected' : ''}>주사(朱砂) 강조선</option>
                  <option value="ink-solid" ${fac.borderStyle === 'ink-solid' ? 'selected' : ''}>먹 실선</option>
                  <option value="ink-dashed" ${fac.borderStyle === 'ink-dashed' ? 'selected' : ''}>먹 점선 (간접·변방)</option>
                </select>
              </div>
            </div>
            <div class="field"><label>세력 설명</label><textarea id="ed-f-summary">${esc(fac.summary || '')}</textarea></div>
            <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;border-top:1px solid var(--ink-border);">
              <span class="gaz-sub">국경 꼭짓점 ${(fac.polygon || []).length}개</span>
              <button type="button" class="ink-btn danger" id="btn-del-fac">세력권 삭제</button>
            </div>
          </div>
        `;
        const bind = (sel, key) => {
          const inp = body.querySelector(sel);
          inp?.addEventListener('input', () => {
            this._armUndoOnce(`f_${fac.id}_${key}`, editor);
            fac[key] = inp.value;
            if (key === 'color') {
              const hx = body.querySelector('#ed-f-color-hex');
              if (hx) hx.textContent = inp.value;
            }
            editor._persistLocal();
            this.actions.redraw(true);
          });
        };
        bind('#ed-f-code', 'code');
        bind('#ed-f-seal', 'seal');
        bind('#ed-f-name', 'name');
        bind('#ed-f-sub', 'subtitle');
        bind('#ed-f-color', 'color');
        bind('#ed-f-bstyle', 'borderStyle');
        bind('#ed-f-summary', 'summary');

        body.querySelector('#btn-del-fac')?.addEventListener('click', () => {
          if (window.confirm(`"${fac.name}" 세력권을 삭제할까요?`)) editor.deleteFaction(fac.id);
        });
        return;
      }
    }

    // 3. Editing a Curved Terrain Label
    if (editor.selectedType === 'terrainLabel' && editor.selectedId) {
      const tl = (worldData.terrainLabels || []).find((t) => t.id === editor.selectedId);
      if (tl) {
        const kindOpts = Object.entries(TERRAIN_KINDS).map(([k, v]) =>
          `<option value="${k}" ${tl.kind === k ? 'selected' : ''}>${esc(v)}</option>`
        ).join('');
        body.innerHTML = `
          <div class="edit-tip" style="margin-bottom:10px;">
            지도 위 붉은 곡선 제어점을 드래그하면 산맥·강·협곡 지형명이 곡선을 따라 자연스럽게 휘어집니다.
          </div>
          <div class="form-stack">
            <div class="field"><label>지형지물 명칭</label><input type="text" id="ed-tl-name" value="${esc(tl.name)}" /></div>
            <div class="field-row">
              <div class="field"><label>지형 종류</label><select id="ed-tl-kind">${kindOpts}</select></div>
              <div class="field"><label>글자 크기 (${tl.size || 15}px)</label><input type="number" id="ed-tl-size" value="${tl.size || 15}" min="10" max="24" /></div>
            </div>
            <label class="layer-row">
              <span>동양 고지도 세로쓰기</span>
              <input type="checkbox" id="ed-tl-vert" ${tl.vertical ? 'checked' : ''} />
            </label>
            <div class="field"><label>지형 메모</label><textarea id="ed-tl-notes">${esc(tl.notes || '')}</textarea></div>
            <div style="display:flex;justify-content:flex-end;padding-top:6px;border-top:1px solid var(--ink-border);">
              <button type="button" class="ink-btn danger" id="btn-del-tl">지형명 삭제</button>
            </div>
          </div>
        `;
        const bind = (sel, key, xf = (v) => v) => {
          const inp = body.querySelector(sel);
          inp?.addEventListener('input', () => {
            this._armUndoOnce(`tl_${tl.id}_${key}`, editor);
            tl[key] = xf(inp.value);
            editor._persistLocal();
            this.actions.redraw(true);
          });
        };
        bind('#ed-tl-name', 'name');
        bind('#ed-tl-kind', 'kind');
        bind('#ed-tl-size', 'size', (v) => Math.max(10, Math.min(24, Number(v) || 14)));
        bind('#ed-tl-notes', 'notes');
        body.querySelector('#ed-tl-vert')?.addEventListener('change', (e) => {
          editor.pushUndo('tl-vert');
          tl.vertical = e.target.checked;
          editor._persistLocal();
          this.actions.redraw(true);
        });
        body.querySelector('#btn-del-tl')?.addEventListener('click', () => {
          if (window.confirm(`"${tl.name}" 지형명을 삭제할까요?`)) editor.deleteTerrainLabel(tl.id);
        });
        return;
      }
    }

    // 4. Default Edit Mode Panel: Map Scroll Title & Seal Metadata + Quick Picks
    body.innerHTML = `
      <div class="edit-tip" style="margin-bottom:10px;">
        <strong>라이브 편집 모드 활성:</strong> 지도 위의 거점·세력명·지형명을 클릭하거나 상단 <strong>+ 거점 / + 지형명 / + 세력권</strong> 도구로 자유롭게 추가·수정하세요.
      </div>
      <div class="form-stack">
        <div class="field"><label>여지도 제호 (좌상단 제목)</label><input type="text" id="ed-m-title" value="${esc(worldData.meta.title || '')}" /></div>
        <div class="field"><label>좌상단 주사 낙관 (4자 권장)</label><input type="text" id="ed-m-seal" value="${esc(worldData.meta.sealText || '邊境輿圖')}" maxlength="4" /></div>
        <div class="field"><label>지도 부제</label><input type="text" id="ed-m-sub" value="${esc(worldData.meta.subtitle || '')}" /></div>
      </div>
      <div style="margin-top:14px;display:flex;flex-wrap:wrap;gap:6px;">
        <button type="button" class="ink-btn subtle" id="ed-go-factions">세력·국경 목록 →</button>
        <button type="button" class="ink-btn subtle" id="ed-go-terrain">지형지물명 목록 →</button>
        <button type="button" class="ink-btn subtle" id="ed-go-list">거점 목록 →</button>
      </div>
    `;
    const bindMeta = (sel, key) => {
      const inp = body.querySelector(sel);
      inp?.addEventListener('input', () => {
        this._armUndoOnce(`meta_${key}`, editor);
        worldData.meta[key] = inp.value;
        editor._persistLocal();
        this.actions.redraw(true);
      });
    };
    bindMeta('#ed-m-title', 'title');
    bindMeta('#ed-m-seal', 'sealText');
    bindMeta('#ed-m-sub', 'subtitle');
    body.querySelector('#ed-go-factions')?.addEventListener('click', () => this.setTab('factions'));
    body.querySelector('#ed-go-terrain')?.addEventListener('click', () => this.setTab('terrain'));
    body.querySelector('#ed-go-list')?.addEventListener('click', () => this.setTab('list'));
  }

  // --- GAZETTEER TAB ---
  _renderGazetteer(body, worldData, state) {
    const q = this.gazQuery.trim().toLowerCase();
    const facMap = new Map(worldData.factions.map((f) => [f.id, f]));
    const filtered = worldData.places.filter((p) => {
      if (this.gazCat !== 'all') {
        if (this.gazCat === 'city' && p.cat !== 'city' && p.cat !== 'fortress') return false;
        if (this.gazCat !== 'city' && p.cat !== this.gazCat) return false;
      }
      if (!q) return true;
      const fac = facMap.get(p.zone || p.factionId);
      const localFacStr = Array.isArray(p.localFactions) ? p.localFactions.join(' ').toLowerCase() : '';
      return (p.name || '').toLowerCase().includes(q) ||
        (p.kindLabel || '').toLowerCase().includes(q) ||
        (p.meta || '').toLowerCase().includes(q) ||
        (fac?.name || '').toLowerCase().includes(q) ||
        localFacStr.includes(q);
    });

    const cats = [
      ['all', '전체'],
      ['city', '도시·요새'],
      ['town', '마을·장시'],
      ['bridge', '다리'],
      ['terrain', '지형'],
    ];

    body.innerHTML = `
      <div class="field">
        <input type="search" id="gaz-search" value="${esc(this.gazQuery)}" placeholder="도시·요새·마을·세력·파벌 검색..." />
      </div>
      <div class="link-chips" style="margin-top:8px;">
        ${cats.map(([k, lbl]) =>
          `<button type="button" class="link-chip ${this.gazCat === k ? 'is-active' : ''}" data-gaz-cat="${k}" style="${this.gazCat === k ? 'border-color:var(--seal);color:var(--seal);font-weight:700;' : ''}">${lbl}</button>`
        ).join('')}
      </div>
      <div class="gaz-sub" style="margin-top:8px;">총 ${filtered.length}개 거점 (클릭 시 이동)</div>
      <ul class="gaz-list">
        ${filtered.map((p) => {
          const fac = facMap.get(p.zone || p.factionId);
          return `
          <li>
            <button type="button" class="gaz-item ${p.id === state.selectedPlaceId ? 'is-selected' : ''}" data-gaz-id="${esc(p.id)}">
              <div>
                <div style="font-weight:700;font-size:13px;">${esc(p.name)}${p.hasPlan ? ' <span class="seal-chip" style="font-size:9.5px;margin-left:3px;">도성도</span>' : ''}</div>
                <div class="gaz-sub">${esc(p.kindLabel || '')}</div>
              </div>
              <span class="gaz-sub" style="white-space:nowrap;">${esc(fac ? fac.name : '')}</span>
            </button>
          </li>
        `;
        }).join('')}
      </ul>
    `;

    const searchInp = body.querySelector('#gaz-search');
    searchInp?.addEventListener('input', () => {
      this.gazQuery = searchInp.value;
      const pos = searchInp.selectionStart;
      this._renderGazetteer(body, worldData, state);
      const nextInp = body.querySelector('#gaz-search');
      if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(pos, pos); }
    });
    body.querySelectorAll('[data-gaz-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.gazCat = btn.getAttribute('data-gaz-cat');
        this._renderGazetteer(body, worldData, state);
      });
    });
    body.querySelectorAll('[data-gaz-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-gaz-id');
        this.actions.selectPlace(pid, true);
        this.setTab('detail');
      });
    });
  }

  // --- FACTIONS & BORDERS TAB ---
  _renderFactionsTab(body, worldData, state) {
    const { editor } = state;
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span class="gaz-sub">세력을 선택해 내부 파벌·국경·낙관을 확인·편집합니다</span>
        <button type="button" class="ink-btn subtle" id="btn-tab-add-fac" style="padding:5px 8px;font-size:11.5px;">+ 세력 추가</button>
      </div>
      <ul class="gaz-list">
        ${worldData.factions.map((f) => {
          const sfCount = Array.isArray(f.subFactions) ? f.subFactions.length : 0;
          return `
          <li>
            <button type="button" class="gaz-item ${editor.selectedType === 'faction' && editor.selectedId === f.id ? 'is-selected' : ''}" data-fac-id="${esc(f.id)}">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="width:12px;height:12px;border-radius:3px;background:${esc(f.color)};border:1px solid var(--ink-border-strong);flex-shrink:0;"></span>
                <div>
                  <div style="font-weight:700;font-size:13px;">${esc(f.code ? `${f.code} · ${f.name}` : f.name)}</div>
                  <div class="gaz-sub">${esc(f.subtitle || '')}${sfCount ? ` · 내부 세력 ${sfCount}` : ''}</div>
                </div>
              </div>
              <span class="seal-chip">${esc(f.seal || f.code)}</span>
            </button>
          </li>
        `;
        }).join('')}
      </ul>
    `;

    body.querySelector('#btn-tab-add-fac')?.addEventListener('click', () => {
      this.actions.addFactionAtCenter();
      this.setTab('detail');
    });
    body.querySelectorAll('[data-fac-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.getAttribute('data-fac-id');
        this.actions.selectFaction(fid);
        this.setTab('detail');
      });
    });
  }

  // --- CURVED TERRAIN LABELS TAB ---
  _renderTerrainTab(body, worldData, state) {
    const { editor } = state;
    const labels = worldData.terrainLabels || [];
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span class="gaz-sub">산맥·강·절벽·평야 지형명 (${labels.length})</span>
        <button type="button" class="ink-btn subtle" id="btn-tab-add-tl" style="padding:5px 8px;font-size:11.5px;">+ 지형명 추가</button>
      </div>
      <ul class="gaz-list">
        ${labels.map((tl) => `
          <li>
            <button type="button" class="gaz-item ${editor.selectedType === 'terrainLabel' && editor.selectedId === tl.id ? 'is-selected' : ''}" data-tl-id="${esc(tl.id)}">
              <div>
                <div style="font-weight:700;font-size:13px;">${esc(tl.name)}</div>
                <div class="gaz-sub">${esc(TERRAIN_KINDS[tl.kind] || tl.kind)}${tl.vertical ? ' · 세로쓰기' : ''}</div>
              </div>
              <span class="gaz-sub">${tl.size || 15}px</span>
            </button>
          </li>
        `).join('')}
      </ul>
    `;

    body.querySelector('#btn-tab-add-tl')?.addEventListener('click', () => {
      this.actions.addTerrainLabelAtCenter();
      this.setTab('detail');
    });
    body.querySelectorAll('[data-tl-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = btn.getAttribute('data-tl-id');
        this.actions.selectTerrainLabel(tid);
        this.setTab('detail');
      });
    });
  }
}

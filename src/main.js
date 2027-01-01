// ============================================================================
// Full-Screen Xuan-Paper & Sumi-e Cartographic Atlas — Application Entry
// ----------------------------------------------------------------------------
// Orchestrates:
//   - WebGL2 Xuan-Paper terrain shader (PaperInkRenderer) with progressive
//     lazy loading and MAX_TEXTURE_SIZE mobile GPU safety guard
//   - High-DPI vector/border/calligraphy/Watabou-city overlay (OverlayRenderer)
//   - Non-destructive live worldbuilding editor (LiveEditor) with touch support
//   - Responsive desktop, mobile portrait bottom sheet, mobile landscape, and
//     Force-90° Virtual Landscape rotation with exact rotated pointer math
//   - True 2-finger pinch-midpoint zoom, flick momentum inertia, cursor DEM
//     elevation readout, and 4400x2800 PNG poster export
// ============================================================================

import { PaperInkRenderer } from './gl/PaperInkRenderer.js';
import { OverlayRenderer } from './render/OverlayRenderer.js';
import { clearInkTextCache } from './render/InkBrush.js';
import {
  hasDetailedPlan,
  getEffectiveDistricts,
  setPlacesManifest,
} from './render/CityInkPlan.js';
import { getPlaceHitRadiusPx } from './render/WoodblockVignette.js';
import { LiveEditor } from './editor/LiveEditor.js';
import { ScrollViewer } from './ui/ScrollViewer.js';
import { FloatingUI } from './ui/FloatingUI.js';

const WORLD_W = 2200;
const WORLD_H = 1400;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

async function loadInitialData() {
  if (window.__EMBEDDED_WORLD_DATA__) {
    return clone(window.__EMBEDDED_WORLD_DATA__);
  }
  const res = await fetch('./world_map_data.json?v=10', { cache: 'no-cache' });
  if (res.ok) return await res.json();
  const res2 = await fetch('/api/world-data', { cache: 'no-store' });
  return await res2.json();
}

async function loadOptionalJson(embeddedKey, url) {
  if (window[embeddedKey]) return window[embeddedKey];
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.ok) return await res.json();
  } catch (_) {}
  return null;
}

function getAssetUrls() {
  if (window.__EMBEDDED_ASSETS__) return window.__EMBEDDED_ASSETS__;
  return {
    thaw: './baked/terrain_damchae_thaw.webp?v=10',
    freeze: './baked/terrain_damchae_freeze.webp?v=10',
    pure: './baked/terrain_pureink_thaw.webp?v=10',
    paperAlbedo: './baked/paper_albedo.webp?v=10',
    paperNormal: './baked/paper_normal.webp?v=10',
    demPacked: './baked/dem_packed.webp?v=10',
  };
}

function getPhysicalViewport() {
  const vv = window.visualViewport;
  return {
    w: Math.max(1, Math.round(vv ? vv.width : window.innerWidth)),
    h: Math.max(1, Math.round(vv ? vv.height : window.innerHeight)),
  };
}

async function bootstrap() {
  const stage = document.getElementById('stage');
  const glCanvas = document.getElementById('gl-canvas');
  const ovCanvas = document.getElementById('overlay-canvas');

  const glRenderer = new PaperInkRenderer(glCanvas);
  const ovRenderer = new OverlayRenderer(ovCanvas);
  const demSampler = (wx, wy) => glRenderer.sampleTerrainAt(wx, wy);

  const [baseWorldData, hydroData, terrainData, placesManifest] = await Promise.all([
    loadInitialData(),
    loadOptionalJson('__EMBEDDED_HYDRO_DATA__', './baked/hydrology_lod.json?v=10'),
    loadOptionalJson('__EMBEDDED_TERRAIN_DATA__', './baked/terrain_lod.json?v=10'),
    loadOptionalJson('__EMBEDDED_PLACES_MANIFEST__', './baked/places/manifest.json?v=10'),
  ]);
  let worldData = clone(baseWorldData);

  const phys0 = getPhysicalViewport();

  // Camera & View State (Pure Antique Woodblock Atlas defaults)
  const state = {
    viewW: phys0.w,
    viewH: phys0.h,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    forceLandscape: false,
    cx: WORLD_W * 0.5,
    cy: WORLD_H * 0.5,
    zoom: 1.0,
    styleMode: 0, // 0=damchae, 1=pure ink, 2=night ink
    season: 'thaw',
    seasonMix: 0.0,
    targetSeasonMix: 0.0,
    layers: {
      contours: false,
      borders: false,
      terrainLabels: true,
      oldRoads: true,
      hamlets: true,
      routes: false,
      military: false,
      smuggle: false,
      mist: true,
      grid: false,
    },
    selectedPlaceId: null,
    hoveredPlaceId: null,
    selectedDistrictId: null,
    hoveredDistrictId: null,
    measureMode: false,
    measurePts: [],
    cursorWorld: { wx: WORLD_W * 0.5, wy: WORLD_H * 0.5 },
    anim: null,
    velX: 0, // flick momentum in world km/ms
    velY: 0,
  };

  function getBasePxPerKm() {
    // Full-bleed edge-to-edge unfurled scroll on desktop, mobile portrait & landscape
    return Math.max(state.viewW / WORLD_W, state.viewH / WORLD_H);
  }

  function getMinZoom() {
    const fitPx = Math.min(state.viewW / WORLD_W, state.viewH / WORLD_H);
    return Math.min(0.86, (fitPx / getBasePxPerKm()) * 0.94);
  }

  function getPxPerKm() {
    return getBasePxPerKm() * state.zoom;
  }

  // Maps physical browser clientX/clientY into local stage coordinates (exact even in +90deg force-landscape!)
  function clientToStage(clientX, clientY) {
    if (!state.forceLandscape) {
      const rect = stage.getBoundingClientRect();
      return [clientX - rect.left, clientY - rect.top];
    }
    const phys = getPhysicalViewport();
    // #app-shell rotated +90deg CW around viewport center -> inverse is (clientY, phys.w - clientX)
    return [clientY, phys.w - clientX];
  }

  function w2s(wx, wy) {
    const ppk = getPxPerKm();
    return [
      state.viewW * 0.5 + (wx - state.cx) * ppk,
      state.viewH * 0.5 + (wy - state.cy) * ppk,
    ];
  }

  function s2w(sx, sy) {
    const ppk = getPxPerKm();
    return [
      state.cx + (sx - state.viewW * 0.5) / ppk,
      state.cy + (sy - state.viewH * 0.5) / ppk,
    ];
  }

  function clampCamera() {
    const minZ = getMinZoom();
    // Macro continent zoom capped cleanly at 14.0x where 4K silk & woodblock logos stay sharpest;
    // detailed interiors open on-demand inside the dedicated ScrollViewer!
    state.zoom = Math.max(minZ, Math.min(14.0, state.zoom));
    const padX = WORLD_W * 0.14;
    const padY = WORLD_H * 0.14;
    state.cx = Math.max(-padX, Math.min(WORLD_W + padX, state.cx));
    state.cy = Math.max(-padY, Math.min(WORLD_H + padY, state.cy));
  }

  let ui = null;
  let scrollViewer = null;
  let dirtyOverlay = true;
  if (placesManifest) {
    setPlacesManifest(placesManifest, () => {
      dirtyOverlay = true;
    });
  }

  function syncViewportDims(preserveFocus = true) {
    const prevPpk = getPxPerKm();
    const phys = getPhysicalViewport();
    // If user physically rotated device into landscape, release virtual 90deg fallback cleanly!
    if (state.forceLandscape && phys.w > phys.h) {
      state.forceLandscape = false;
      document.body.classList.remove('force-landscape');
    }
    state.viewW = state.forceLandscape ? phys.h : phys.w;
    state.viewH = state.forceLandscape ? phys.w : phys.h;
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (preserveFocus && state.zoom > 1.25) {
      const nextBase = getBasePxPerKm();
      state.zoom = prevPpk / nextBase;
    }
    clampCamera();
    dirtyOverlay = true;
    if (ui) ui.syncToolbar();
    if (scrollViewer && scrollViewer.isOpen) scrollViewer.fitToViewport();
  }

  function setForceLandscape(enable) {
    state.forceLandscape = !!enable;
    document.body.classList.toggle('force-landscape', state.forceLandscape);
    syncViewportDims(true);
  }

  async function toggleRotateMode() {
    const phys = getPhysicalViewport();

    // 1. Exiting virtual 90deg force-landscape
    if (state.forceLandscape) {
      setForceLandscape(false);
      try { window.screen?.orientation?.unlock?.(); } catch (_) {}
      if (document.fullscreenElement) {
        try { await document.exitFullscreen(); } catch (_) {}
      }
      ui.showToast('세로 화면으로 돌아왔습니다');
      return;
    }

    // 2. Exiting native fullscreen
    if (document.fullscreenElement) {
      try { window.screen?.orientation?.unlock?.(); } catch (_) {}
      try { await document.exitFullscreen(); } catch (_) {}
      syncViewportDims(true);
      ui.showToast('전체화면을 종료했습니다');
      return;
    }

    // 3. Portrait device -> try OS landscape lock first, fall back seamlessly to virtual 90deg shell!
    if (phys.h > phys.w) {
      let lockedByOS = false;
      if (document.documentElement.requestFullscreen && window.screen?.orientation?.lock) {
        try {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
          await window.screen.orientation.lock('landscape');
          lockedByOS = true;
        } catch (_) {
          // OS/browser refused orientation lock (e.g. iOS Safari or desktop portrait) -> exit half-fullscreen
          if (document.fullscreenElement) {
            try { await document.exitFullscreen(); } catch (_) {}
          }
        }
      }
      if (!lockedByOS) {
        setForceLandscape(true);
        ui.showToast('가로보기 모드 — 폰을 가로로 쥐고 감상하세요 (다시 누르면 복귀)');
      } else {
        syncViewportDims(true);
        ui.showToast('가로 전체화면으로 전환했습니다');
      }
      return;
    }

    // 4. Already landscape (PC monitor or rotated phone) -> toggle native Fullscreen
    if (document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        syncViewportDims(true);
        ui.showToast('전체화면 모드 (ESC로 종료)');
        return;
      } catch (_) {}
    }
    // Fallback on iOS Safari landscape where Fullscreen API is unavailable -> pure artwork UI hide
    document.body.classList.toggle('ui-hidden');
  }

  const editor = new LiveEditor(
    () => worldData,
    (next) => { worldData = next; },
    (isFastDrag) => {
      dirtyOverlay = true;
      if (ui) {
        ui.syncToolbar();
        if (!isFastDrag) ui.renderDrawer();
      }
      if (scrollViewer && scrollViewer.isOpen) {
        scrollViewer.renderOverlays();
        scrollViewer.syncMode();
      }
    },
    (msg) => ui && ui.showToast(msg)
  );

  if (!window.__IGNORE_LOCAL_STORAGE__) {
    const saved = editor.loadSavedLocal();
    if (saved) worldData = saved;
  }

  function flyTo(wx, wy, targetZoom, durationMs = 520) {
    state.velX = 0;
    state.velY = 0;
    state.anim = {
      t0: performance.now(),
      dur: durationMs,
      sx: state.cx,
      sy: state.cy,
      sz: state.zoom,
      tx: wx,
      ty: wy,
      tz: Math.max(getMinZoom(), Math.min(14, targetZoom)),
    };
    dirtyOverlay = true;
  }

  function openScrollViewer(placeId, districtId = null, keepDrawerOpen = false) {
    const p = worldData.places.find((x) => x.id === placeId);
    if (!p || !hasDetailedPlan(p) || !scrollViewer) return false;
    state.selectedPlaceId = placeId;
    state.selectedDistrictId = districtId || null;
    editor.selectedType = 'place';
    editor.selectedId = placeId;
    if (!keepDrawerOpen && ui && ui.drawerOpen) {
      ui.closeDrawer();
    }
    const ok = scrollViewer.open(placeId, districtId);
    dirtyOverlay = true;
    return ok;
  }

  function selectPlace(pid, shouldFly = false) {
    const p = worldData.places.find((x) => x.id === pid);
    if (!p) return;
    if (scrollViewer && scrollViewer.isOpen) {
      scrollViewer.close();
    }
    state.selectedPlaceId = pid;
    state.selectedDistrictId = null;
    editor.selectedType = 'place';
    editor.selectedId = pid;
    if (shouldFly) {
      const tz = Math.max(state.zoom, p.hasPlan ? 4.5 : 3.2);
      flyTo(p.x, p.y, tz);
    }
    dirtyOverlay = true;
    ui.openDrawer('detail');
  }

  function ensureBordersVisibleForEdit() {
    if (!state.layers.borders) {
      state.layers.borders = true;
      dirtyOverlay = true;
      if (ui) {
        ui.syncToolbar();
        ui.showToast('세력·국경 레이어를 표시했습니다');
      }
    }
  }

  function focusDistrict(placeId, districtId) {
    const p = worldData.places.find((x) => x.id === placeId);
    if (!p) return;
    state.selectedPlaceId = placeId;
    state.selectedDistrictId = districtId;
    editor.selectedType = 'place';
    editor.selectedId = placeId;
    if (scrollViewer) {
      if (!scrollViewer.isOpen || scrollViewer.placeId !== placeId) {
        scrollViewer.open(placeId, districtId);
      } else {
        scrollViewer.focusDistrict(districtId, false);
      }
    }
    dirtyOverlay = true;
    if (ui) ui.renderDrawer();
  }

  function selectFaction(fid) {
    const fac = worldData.factions.find((f) => f.id === fid);
    if (!fac) return;
    state.selectedPlaceId = null;
    state.selectedDistrictId = null;
    editor.select('faction', fid);
    if (editor.active) {
      ensureBordersVisibleForEdit();
    }
    if (fac.labelPos) {
      flyTo(fac.labelPos[0], fac.labelPos[1], Math.min(state.zoom, 1.8));
    }
    ui.openDrawer('detail');
  }

  function selectTerrainLabel(tid) {
    const tl = (worldData.terrainLabels || []).find((t) => t.id === tid);
    if (!tl) return;
    state.selectedPlaceId = null;
    editor.select('terrainLabel', tid);
    if (tl.pts && tl.pts.length) {
      const mid = tl.pts[Math.floor(tl.pts.length / 2)];
      flyTo(mid[0], mid[1], Math.max(1.5, Math.min(state.zoom, 3.0)));
    }
    ui.openDrawer('detail');
  }

  // Export crisp 4400 x 2800 museum-grade PNG poster compositing baked terrain + vector overlay
  function build4KExportCanvas() {
    const EW = 4400;
    const EH = 2800;
    const out = document.createElement('canvas');
    out.width = EW;
    out.height = EH;
    const octx = out.getContext('2d');

    const imgBase = state.season === 'freeze'
      ? glRenderer.images.freeze
      : (state.styleMode === 1 ? glRenderer.images.pure : glRenderer.images.thaw);
    if (imgBase) {
      octx.drawImage(imgBase, 0, 0, EW, EH);
    } else {
      octx.fillStyle = '#c5b28c';
      octx.fillRect(0, 0, EW, EH);
    }

    if (state.styleMode === 2) {
      const idata = octx.getImageData(0, 0, EW, EH);
      const d = idata.data;
      for (let i = 0; i < d.length; i += 4) {
        const luma = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        const ink = Math.pow(Math.max(0, 1 - luma), 0.78) * 0.86;
        d[i] = Math.round((0.085 * (1 - ink) + 0.68 * ink) * 255);
        d[i + 1] = Math.round((0.115 * (1 - ink) + 0.76 * ink) * 255);
        d[i + 2] = Math.round((0.130 * (1 - ink) + 0.74 * ink) * 255);
      }
      octx.putImageData(idata, 0, 0);
    }

    const ovTmp = document.createElement('canvas');
    const ovExport = new OverlayRenderer(ovTmp);
    ovExport.render(WORLD_W, WORLD_H, 2, worldData, {
      cx: WORLD_W * 0.5,
      cy: WORLD_H * 0.5,
      pxPerKm: 1.0,
      zoom: 1.95,
      styleMode: state.styleMode,
      season: state.season,
      layers: state.layers,
      demSampler,
      hydroData,
      terrainData,
      selectedPlaceId: null,
      hoveredPlaceId: null,
      selectedDistrictId: null,
      hoveredDistrictId: null,
      measurePts: [],
    }, null);
    octx.drawImage(ovTmp, 0, 0, EW, EH);
    return out;
  }

  async function export4KPng() {
    ui.showToast('4K (4400×2800) 여지도 포스터를 합성하는 중...');
    await glRenderer.waitForAllAssets();
    await new Promise((r) => setTimeout(r, 40));
    const out = build4KExportCanvas();
    out.toBlob((blob) => {
      if (!blob) return ui.showToast('PNG 내보내기 실패');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const modeTag = state.styleMode === 1 ? 'pureink' : (state.styleMode === 2 ? 'night' : 'damchae');
      a.download = `world_atlas_${modeTag}_${state.season}_4k.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      ui.showToast('4K 고해상도 PNG 저장 완료 (4400×2800)');
    }, 'image/png');
  }

  // Instantiate Floating UI
  ui = new FloatingUI({
    getState: () => ({
      ...state,
      worldData,
      editor,
    }),
    redraw: (fast) => {
      dirtyOverlay = true;
      ui.syncToolbar();
      if (!fast) ui.renderDrawer();
    },
    ensureBordersVisible: ensureBordersVisibleForEdit,
    toggleRotateMode,
    toggleEditMode: (force) => {
      editor.toggle(force);
      if (editor.active) {
        state.measureMode = false;
        state.measurePts = [];
        ui.openDrawer('detail');
        if (editor.selectedType === 'faction' || ui.activeTab === 'factions') {
          ensureBordersVisibleForEdit();
        } else {
          ui.showToast('라이브 편집 모드 — 지명·국경·거점을 클릭하거나 드래그해 수정하세요');
        }
      } else {
        ui.showToast('탐색 모드로 돌아왔습니다');
      }
      updateCursorClass();
      dirtyOverlay = true;
      ui.syncToolbar();
      ui.renderDrawer();
    },
    setEditTool: (tool) => {
      editor.tool = tool;
      updateCursorClass();
      ui.syncToolbar();
      if (tool === 'add-place') ui.showToast('지도를 클릭해 새 거점을 배치하세요');
      else if (tool === 'add-label') ui.showToast('지도를 클릭해 새 곡선 지형명을 배치하세요');
    },
    addFactionAtCenter: () => {
      if (!editor.active) editor.toggle(true);
      editor.addFaction(state.cx, state.cy);
      ensureBordersVisibleForEdit();
      ui.openDrawer('detail');
    },
    addTerrainLabelAtCenter: () => {
      if (!editor.active) editor.toggle(true);
      editor.addTerrainLabelAt(state.cx, state.cy);
      ui.openDrawer('detail');
    },
    undo: () => editor.undo(),
    redo: () => editor.redo(),
    saveJson: () => editor.saveToServerOrDownload(),
    importJsonText: (txt) => editor.importJSONText(txt),
    resetLocalEdits: () => {
      editor.clearSavedLocal();
      editor.pushUndo('reset');
      worldData = clone(baseWorldData);
      state.selectedPlaceId = null;
      editor.selectedType = null;
      editor.selectedId = null;
      dirtyOverlay = true;
      ui.syncToolbar();
      ui.renderDrawer();
      ui.showToast('원본 SSOT 여지도 데이터로 초기화했습니다');
    },
    export4KPng,
    setLayer: (key, val) => {
      state.layers[key] = val;
      dirtyOverlay = true;
      ui.syncToolbar();
    },
    setStyle: (mode) => {
      state.styleMode = mode;
      dirtyOverlay = true;
      ui.syncToolbar();
      if (scrollViewer) scrollViewer.syncMode();
    },
    setSeason: (season) => {
      state.season = season;
      state.targetSeasonMix = season === 'freeze' ? 1.0 : 0.0;
      dirtyOverlay = true;
      ui.syncToolbar();
      if (ui.drawerOpen && ui.activeTab === 'detail') ui.renderDrawer();
      if (scrollViewer) scrollViewer.syncMode();
    },
    toggleMeasure: () => {
      state.measureMode = !state.measureMode;
      state.measurePts = [];
      if (state.measureMode && editor.active) editor.toggle(false);
      updateCursorClass();
      dirtyOverlay = true;
      ui.syncToolbar();
      if (state.measureMode) ui.showToast('지도 위 두 지점을 클릭해 실제 거리와 이동 일수를 측정하세요');
    },
    zoomBy: (factor) => {
      if (scrollViewer && scrollViewer.isOpen) {
        scrollViewer.zoomAround(factor);
        return;
      }
      flyTo(state.cx, state.cy, state.zoom * factor, 240);
    },
    fitContinent: () => {
      if (scrollViewer && scrollViewer.isOpen) scrollViewer.close();
      flyTo(WORLD_W * 0.5, WORLD_H * 0.5, 1.0, 480);
    },
    flyToActiveCityPlan: () => {
      const sel = worldData.places.find((p) => p.id === state.selectedPlaceId && hasDetailedPlan(p));
      const target = sel || worldData.places.find((p) => p.id === 'a_garrison') || worldData.places.find((p) => p.id === 'd_capital') || worldData.places.find((p) => hasDetailedPlan(p));
      if (target) {
        openScrollViewer(target.id, null, false);
      }
    },
    openScrollViewer,
    toggleHideUI: (hide) => {
      const next = typeof hide === 'boolean' ? hide : !document.body.classList.contains('ui-hidden');
      document.body.classList.toggle('ui-hidden', next);
    },
    flyTo,
    selectPlace,
    focusDistrict,
    selectFaction,
    selectTerrainLabel,
  });

  // Dedicated On-Demand Museum Settlement Scroll Viewer
  scrollViewer = new ScrollViewer({
    getState: () => ({ ...state, worldData, editor }),
    getManifest: () => placesManifest,
    clientToStage,
    setStyle: (m) => ui.actions.setStyle(m),
    setSeason: (s) => ui.actions.setSeason(s),
    openDrawer: (tab) => ui.openDrawer(tab),
    closeDrawer: () => ui.closeDrawer(),
    toggleEditMode: (f) => {
      ui.actions.toggleEditMode(f);
      scrollViewer.syncMode();
    },
    onSelectDistrict: (pid, did, openDossier) => {
      state.selectedPlaceId = pid;
      state.selectedDistrictId = did;
      editor.selectedType = 'place';
      editor.selectedId = pid;
      dirtyOverlay = true;
      if (openDossier) ui.openDrawer('detail');
      else ui.renderDrawer();
    },
    onClose: () => {
      dirtyOverlay = true;
      ui.syncToolbar();
    },
  });

  function updateCursorClass() {
    stage.classList.toggle('is-crosshair', state.measureMode || (editor.active && editor.tool !== 'select'));
  }

  // --- POINTER, DRAG, WHEEL, PINCH-MIDPOINT & FLICK INERTIA INTERACTIONS ---
  const pointers = new Map();
  let isPanning = false;
  let panStartSx = 0, panStartSy = 0;
  let panStartCx = 0, panStartCy = 0;
  let lastPanTime = 0, lastPanCx = 0, lastPanCy = 0;
  let movedPx = 0;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let pinchWorldMid = [WORLD_W * 0.5, WORLD_H * 0.5];
  let wasPinching = false;

  stage.addEventListener('contextmenu', (e) => {
    if (editor.active) e.preventDefault();
  });

  stage.addEventListener('pointerdown', (e) => {
    if (e.target !== glCanvas && e.target !== stage) return;
    state.anim = null;
    state.velX = 0;
    state.velY = 0;
    stage.setPointerCapture(e.pointerId);

    const [sx, sy] = clientToStage(e.clientX, e.clientY);
    const [wx, wy] = s2w(sx, sy);
    const isTouch = e.pointerType === 'touch';

    pointers.set(e.pointerId, { sx, sy });

    // 2-Finger Pinch-Midpoint Zoom + Simultaneous Pan Setup
    if (pointers.size === 2) {
      isPanning = false;
      wasPinching = true;
      stage.classList.remove('is-dragging');
      const pts = [...pointers.values()];
      pinchStartDist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy) || 1;
      pinchStartZoom = state.zoom;
      const midSx = (pts[0].sx + pts[1].sx) * 0.5;
      const midSy = (pts[0].sy + pts[1].sy) * 0.5;
      pinchWorldMid = s2w(midSx, midSy);
      return;
    }

    wasPinching = false;

    // Live Editor intercept first (with enlarged touch radii for fingers!)
    if (editor.active && editor.onPointerDown(sx, sy, wx, wy, e.button, w2s, isTouch)) {
      dirtyOverlay = true;
      return;
    }

    if (e.button === 0 || isTouch) {
      isPanning = true;
      panStartSx = sx;
      panStartSy = sy;
      panStartCx = state.cx;
      panStartCy = state.cy;
      lastPanCx = state.cx;
      lastPanCy = state.cy;
      lastPanTime = performance.now();
      movedPx = 0;
      stage.classList.add('is-dragging');
    }
  });

  stage.addEventListener('pointermove', (e) => {
    const [sx, sy] = clientToStage(e.clientX, e.clientY);
    const [wx, wy] = s2w(sx, sy);
    state.cursorWorld = { wx, wy };

    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { sx, sy });
    }

    // 2-finger pinch zoom anchored tightly around exact finger midpoint!
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy) || 1;
      const midSx = (pts[0].sx + pts[1].sx) * 0.5;
      const midSy = (pts[0].sy + pts[1].sy) * 0.5;
      state.zoom = pinchStartZoom * (dist / pinchStartDist);
      clampCamera();
      const ppkAfter = getPxPerKm();
      state.cx = pinchWorldMid[0] - (midSx - state.viewW * 0.5) / ppkAfter;
      state.cy = pinchWorldMid[1] - (midSy - state.viewH * 0.5) / ppkAfter;
      clampCamera();
      dirtyOverlay = true;
      return;
    }

    if (editor.active && editor.onPointerMove(sx, sy, wx, wy, w2s)) {
      dirtyOverlay = true;
      return;
    }

    if (isPanning) {
      const dx = sx - panStartSx;
      const dy = sy - panStartSy;
      movedPx = Math.max(movedPx, Math.hypot(dx, dy));
      const ppk = getPxPerKm();
      const nextCx = panStartCx - dx / ppk;
      const nextCy = panStartCy - dy / ppk;

      const now = performance.now();
      const dt = Math.max(4, now - lastPanTime);
      state.velX = state.velX * 0.45 + ((nextCx - lastPanCx) / dt) * 0.55;
      state.velY = state.velY * 0.45 + ((nextCy - lastPanCy) / dt) * 0.55;
      lastPanCx = nextCx;
      lastPanCy = nextCy;
      lastPanTime = now;

      state.cx = nextCx;
      state.cy = nextCy;
      clampCamera();
      dirtyOverlay = true;
      return;
    }

    // Mouse hover feedback (skip hover churn for touch)
    if (e.pointerType === 'touch') return;
    const ppkHover = getPxPerKm();
    let nextHovPlace = null;
    let bestDist = Infinity;
    for (const p of worldData.places) {
      if (state.zoom < 1.55 && p.tier === 3 && p.id !== state.selectedPlaceId && !editor.active) continue;
      const [px, py] = w2s(p.x, p.y);
      const hitR = getPlaceHitRadiusPx(p, ppkHover, false);
      const dist = Math.hypot(sx - px, sy - py);
      if (dist <= hitR && dist < bestDist) { bestDist = dist; nextHovPlace = p.id; }
    }
    if (nextHovPlace !== state.hoveredPlaceId || state.hoveredDistrictId !== null) {
      state.hoveredPlaceId = nextHovPlace;
      state.hoveredDistrictId = null;
      stage.classList.toggle('is-pointer', !!nextHovPlace);
      dirtyOverlay = true;
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (editor.active && editor.onPointerUp()) {
      dirtyOverlay = true;
      return;
    }
    if (wasPinching) {
      if (pointers.size === 0) wasPinching = false;
      isPanning = false;
      state.velX = 0;
      state.velY = 0;
      return;
    }
    if (!isPanning) return;
    isPanning = false;
    stage.classList.remove('is-dragging');

    // Stale velocity check (if finger paused before lifting, don't flick)
    if (performance.now() - lastPanTime > 85) {
      state.velX = 0;
      state.velY = 0;
    }

    // Clean click / tap (did not drag)
    if (movedPx < 8) {
      state.velX = 0;
      state.velY = 0;
      const [sx, sy] = clientToStage(e.clientX, e.clientY);
      const [wx, wy] = s2w(sx, sy);
      const isTouch = e.pointerType === 'touch';
      const ppkClick = getPxPerKm();

      // Measure tool click
      if (state.measureMode) {
        if (state.measurePts.length >= 2) state.measurePts = [];
        state.measurePts.push([Math.round(wx), Math.round(wy)]);
        dirtyOverlay = true;
        return;
      }

      // Settlement vignette tap / click using world-space hit radius (works cleanly 1x..14x!)
      let bestPlace = null;
      let bestDist = Infinity;
      for (const p of worldData.places) {
        if (state.zoom < 1.55 && p.tier === 3 && p.id !== state.selectedPlaceId && !editor.active) continue;
        const [px, py] = w2s(p.x, p.y);
        const hitR = getPlaceHitRadiusPx(p, ppkClick, isTouch);
        const dist = Math.hypot(sx - px, sy - py);
        if (dist <= hitR && dist < bestDist) { bestDist = dist; bestPlace = p; }
      }
      if (bestPlace) {
        selectPlace(bestPlace.id, false);
        return;
      }

      // Faction seal/title click (when borders overlay is visible)
      if (state.layers.borders && state.zoom < 5.6) {
        const halfW = Math.max(isTouch ? 74 : 64, 86 * ppkClick);
        const halfH = Math.max(isTouch ? 28 : 22, 24 * ppkClick);
        for (const fac of worldData.factions) {
          if (!fac.labelPos) continue;
          const [fx, fy] = w2s(fac.labelPos[0], fac.labelPos[1]);
          if (Math.abs(sx - fx) <= halfW && Math.abs(sy - fy) <= halfH) {
            selectFaction(fac.id);
            return;
          }
        }
      }
    }
  }

  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);

  // Double-click on a settlement vignette opens its dedicated high-detail ScrollViewer directly;
  // double-clicking open terrain smoothly zooms the continent map!
  stage.addEventListener('dblclick', (e) => {
    if (e.target !== glCanvas && e.target !== stage) return;
    if (editor.active || state.measureMode) return;
    const [sx, sy] = clientToStage(e.clientX, e.clientY);
    const ppkClick = getPxPerKm();
    let bestPlace = null;
    let bestDist = Infinity;
    for (const p of worldData.places) {
      if (state.zoom < 1.55 && p.tier === 3 && p.id !== state.selectedPlaceId) continue;
      if (!hasDetailedPlan(p)) continue;
      const [px, py] = w2s(p.x, p.y);
      const hitR = getPlaceHitRadiusPx(p, ppkClick, false);
      const dist = Math.hypot(sx - px, sy - py);
      if (dist <= hitR && dist < bestDist) { bestDist = dist; bestPlace = p; }
    }
    if (bestPlace) {
      openScrollViewer(bestPlace.id, null, false);
      return;
    }
    const [wx, wy] = s2w(sx, sy);
    flyTo(wx, wy, state.zoom * 2.0, 340);
  });

  // Smooth wheel zoom toward exact cursor position (works in rotated mode too!)
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.anim = null;
    state.velX = 0;
    state.velY = 0;
    const [sx, sy] = clientToStage(e.clientX, e.clientY);
    const [wxBefore, wyBefore] = s2w(sx, sy);

    const factor = Math.exp(-e.deltaY * 0.00145);
    state.zoom *= factor;
    clampCamera();

    const ppkAfter = getPxPerKm();
    state.cx = wxBefore - (sx - state.viewW * 0.5) / ppkAfter;
    state.cy = wyBefore - (sy - state.viewH * 0.5) / ppkAfter;
    clampCamera();
    dirtyOverlay = true;
  }, { passive: false });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      if (e.shiftKey) editor.redo();
      else editor.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) {
      e.preventDefault();
      editor.redo();
      return;
    }
    if (typing) return;

    const k = e.key.toLowerCase();
    if (k === 'h') {
      document.body.classList.toggle('ui-hidden');
    } else if (k === 'r') {
      toggleRotateMode();
    } else if (k === 'e') {
      ui.actions.toggleEditMode();
    } else if (k === 'm') {
      ui.actions.toggleMeasure();
    } else if (k === 'escape') {
      if (scrollViewer && scrollViewer.isOpen) scrollViewer.close();
      else if (state.forceLandscape) setForceLandscape(false);
      else if (state.measureMode) ui.actions.toggleMeasure();
      else if (ui.drawerOpen) ui.closeDrawer();
    } else if (k === '=' || k === '+') {
      ui.actions.zoomBy(1.35);
    } else if (k === '-') {
      ui.actions.zoomBy(1 / 1.35);
    } else if (k === '0') {
      if (scrollViewer && scrollViewer.isOpen) scrollViewer.fitToViewport();
      else ui.actions.fitContinent();
    }
  });

  // Listen to resize, visualViewport (mobile address bar hide/show!), orientation & fullscreen changes
  window.addEventListener('resize', () => syncViewportDims(true));
  window.addEventListener('orientationchange', () => setTimeout(() => syncViewportDims(true), 80));
  window.visualViewport?.addEventListener('resize', () => syncViewportDims(true));
  document.addEventListener('fullscreenchange', () => syncViewportDims(true));

  // Load critical 4K plate + Hanji paper + packed DEM immediately, lazy-load freeze & pure in background!
  // Also pre-load self-hosted Korean calligraphy fonts (ChosunGs & YiSunShin) so frame 1 renders brushed ink!
  const fontReadyPromise = (async () => {
    if (!document.fonts) return;
    try {
      await Promise.race([
        Promise.all([
          document.fonts.load('400 20px "ChosunGs"'),
          document.fonts.load('400 16px "YiSunShin"'),
          document.fonts.ready,
        ]),
        new Promise((r) => setTimeout(r, 1600)),
      ]);
    } catch (_) {}
    clearInkTextCache();
  })();
  document.fonts?.addEventListener?.('loadingdone', () => {
    clearInkTextCache();
    dirtyOverlay = true;
  });

  await Promise.all([
    glRenderer.loadAssets(getAssetUrls(), () => {
      dirtyOverlay = true;
    }),
    fontReadyPromise,
  ]);
  syncViewportDims(false);
  ui.hideBootVeil();

  // Render Loop
  const tStart = performance.now();
  let lastFrameTime = tStart;
  let lastHudTime = 0;

  function tick(now) {
    const dt = Math.min(48, Math.max(1, now - lastFrameTime));
    lastFrameTime = now;

    // 1. Camera flyTo easing
    if (state.anim) {
      const u = Math.min(1, (now - state.anim.t0) / state.anim.dur);
      const ease = 1 - Math.pow(1 - u, 3);
      state.cx = state.anim.sx + (state.anim.tx - state.anim.sx) * ease;
      state.cy = state.anim.sy + (state.anim.ty - state.anim.sy) * ease;
      state.zoom = state.anim.sz * Math.pow(state.anim.tz / state.anim.sz, ease);
      clampCamera();
      dirtyOverlay = true;
      if (u >= 1) state.anim = null;
    } else if (!isPanning && (Math.abs(state.velX) > 0.004 || Math.abs(state.velY) > 0.004)) {
      // Smooth flick momentum glide on mobile & trackpad
      state.cx += state.velX * dt;
      state.cy += state.velY * dt;
      const damp = Math.pow(0.89, dt / 16.67);
      state.velX *= damp;
      state.velY *= damp;
      clampCamera();
      dirtyOverlay = true;
    }

    // 2. Smooth season morph (thaw <-> freeze)
    const sDiff = state.targetSeasonMix - state.seasonMix;
    if (Math.abs(sDiff) > 0.002) {
      state.seasonMix += sDiff * 0.14;
    } else {
      state.seasonMix = state.targetSeasonMix;
    }

    const ppk = getPxPerKm();

    // 3. WebGL2 full-screen Xuan-paper & sumi-e terrain shader (with optional Tanaka illuminated contours!)
    glRenderer.render(state.viewW, state.viewH, state.dpr, {
      cx: state.cx,
      cy: state.cy,
      pxPerKm: ppk,
      zoom: state.zoom,
      seasonMix: state.seasonMix,
      styleMode: state.styleMode,
      mistAmt: state.layers.mist ? 1.0 : 0.0,
      contourMix: state.layers.contours ? 1.0 : 0.0,
      time: (now - tStart) * 0.001,
    });

    // 4. High-DPI Interactive Overlay
    if (dirtyOverlay) {
      dirtyOverlay = false;
      ovRenderer.render(state.viewW, state.viewH, state.dpr, worldData, {
        cx: state.cx,
        cy: state.cy,
        pxPerKm: ppk,
        zoom: state.zoom,
        styleMode: state.styleMode,
        season: state.season,
        layers: state.layers,
        demSampler,
        hydroData,
        terrainData,
        selectedPlaceId: state.selectedPlaceId,
        hoveredPlaceId: state.hoveredPlaceId,
        selectedDistrictId: state.selectedDistrictId,
        hoveredDistrictId: state.hoveredDistrictId,
        measurePts: state.measurePts,
      }, editor);
    }

    // 5. Throttled HUD telemetry
    if (now - lastHudTime > 60) {
      lastHudTime = now;
      const sample = glRenderer.sampleTerrainAt(state.cursorWorld.wx, state.cursorWorld.wy);
      ui.updateHud({ zoom: state.zoom, pxPerKm: ppk }, state.cursorWorld, sample);
    }

    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Clean programmatic API for automated verification & 4K export
  window.__atlasAPI = {
    isReady: () => glRenderer.ready,
    isAllReady: () => glRenderer.ready && glRenderer.secondaryReady,
    waitForAllAssets: () => glRenderer.waitForAllAssets(),
    getPlacesManifestCount: () => (placesManifest?.places ? Object.keys(placesManifest.places).length : 0),
    getPlaceScreenPos: (pid) => {
      const p = worldData.places.find((x) => x.id === pid);
      return p ? w2s(p.x, p.y) : null;
    },
    openScrollViewer: (pid, did = null, keepDrawerOpen = false) => openScrollViewer(pid, did, keepDrawerOpen),
    closeScrollViewer: () => scrollViewer && scrollViewer.close(),
    waitForScrollViewerReady: () => (scrollViewer ? scrollViewer.waitForReady() : Promise.resolve(false)),
    getScrollViewerState: () => (scrollViewer ? {
      isOpen: scrollViewer.isOpen,
      placeId: scrollViewer.placeId,
      selectedDistrictId: scrollViewer.selectedDistrictId,
      plateReady: scrollViewer.plateReady,
      plateW: scrollViewer.plateW,
      plateH: scrollViewer.plateH,
      scale: scrollViewer.scale,
      tx: scrollViewer.tx,
      ty: scrollViewer.ty,
    } : null),
    setCameraInstant(cx, cy, zoom) {
      state.anim = null;
      state.velX = 0;
      state.velY = 0;
      state.cx = cx;
      state.cy = cy;
      state.zoom = zoom;
      clampCamera();
      dirtyOverlay = true;
    },
    setForceLandscape(en) { setForceLandscape(en); },
    toggleRotateMode() { return toggleRotateMode(); },
    clientToStage(x, y) { return clientToStage(x, y); },
    setStyle(m) { ui.actions.setStyle(m); },
    setSeason(s) {
      ui.actions.setSeason(s);
      state.seasonMix = s === 'freeze' ? 1.0 : 0.0;
    },
    setLayer(k, v) { ui.actions.setLayer(k, v); },
    selectPlace(pid, fly = false) { selectPlace(pid, fly); },
    selectFaction(fid) { selectFaction(fid); },
    focusDistrict(pid, did) { focusDistrict(pid, did); },
    selectDistrictInstant(pid, did) {
      state.selectedPlaceId = pid;
      state.selectedDistrictId = did;
      editor.selectedType = 'place';
      editor.selectedId = pid;
      dirtyOverlay = true;
      if (scrollViewer && scrollViewer.isOpen && scrollViewer.placeId === pid) {
        scrollViewer.selectedDistrictId = did;
        scrollViewer._updateDistrictHighlight();
      }
      ui.renderDrawer();
    },
    forceRedraw() {
      dirtyOverlay = true;
      ui.renderDrawer();
      if (scrollViewer && scrollViewer.isOpen) {
        scrollViewer.renderOverlays();
        scrollViewer.syncMode();
      }
    },
    toggleEdit(f) { ui.actions.toggleEditMode(f); },
    toggleHideUI(h) { ui.actions.toggleHideUI(h); },
    closeDrawer() { ui.closeDrawer(); },
    openDrawer(tab) { ui.openDrawer(tab); },
    getData: () => worldData,
    getState: () => ({
      zoom: state.zoom,
      pxPerKm: getPxPerKm(),
      cx: state.cx,
      cy: state.cy,
      viewW: state.viewW,
      viewH: state.viewH,
      forceLandscape: state.forceLandscape,
      styleMode: state.styleMode,
      season: state.season,
      layers: { ...state.layers },
      selectedPlaceId: state.selectedPlaceId,
      selectedDistrictId: state.selectedDistrictId,
      scrollViewerOpen: !!(scrollViewer && scrollViewer.isOpen),
      scrollViewerPlaceId: scrollViewer?.placeId || null,
      editActive: editor.active,
      undoDepth: editor.undoStack.length,
      webgl2: !!glRenderer.gl,
    }),
    export4KDataUrl() {
      return build4KExportCanvas().toDataURL('image/png');
    },
  };
}

bootstrap().catch((err) => {
  console.error('[Atlas Studio Bootstrap Error]', err);
  const veil = document.getElementById('boot-veil');
  if (veil) veil.classList.add('is-done');
  const el = document.getElementById('toast');
  if (el) {
    el.textContent = '초기화 오류: ' + err.message;
    el.classList.add('is-show');
  }
});

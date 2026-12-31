// ============================================================================
// Live World Atlas Editor Engine
// ----------------------------------------------------------------------------
// Handles non-destructive Undo/Redo history, hit-testing & dragging for:
//   - Faction border polygon vertices (+ edge insert, right-click delete)
//   - Faction label anchors & metadata (name, code, seal, color, borderStyle)
//   - Cities / Fortresses / Villages / Bridges (drag move, add, delete, edit)
//   - Curved Topographical Labels (drag spline control points, add, delete, edit)
//   - Inner-city district names & lore descriptions
//   - Auto-save to localStorage + direct PUT /api/world-data disk sync + JSON IO
// ============================================================================

const STORAGE_KEY = 'world_atlas_ink_ssot_v2';

export class LiveEditor {
  constructor(getData, setData, onChange, onStatus) {
    this.getData = getData;
    this.setData = setData;
    this.onChange = onChange;
    this.onStatus = onStatus || (() => {});

    this.active = false;
    this.tool = 'select'; // 'select' | 'add-place' | 'add-label'
    this.selectedType = null; // 'place' | 'faction' | 'terrainLabel' | 'meta'
    this.selectedId = null;

    this.undoStack = [];
    this.redoStack = [];

    // Active drag state
    this.dragKind = null; // 'faction-vertex' | 'faction-label' | 'place' | 'terrain-pt'
    this.dragVertexIdx = -1;
    this.hoverVertexIdx = -1;
    this.dirtyDuringDrag = false;
  }

  _snapshot() {
    return JSON.stringify(this.getData());
  }

  pushUndo(label = 'edit') {
    this.undoStack.push(this._snapshot());
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this._snapshot());
    const prev = JSON.parse(this.undoStack.pop());
    this.setData(prev);
    this._persistLocal();
    this.onChange();
    this.onStatus('실행 취소 (Undo)');
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this._snapshot());
    const next = JSON.parse(this.redoStack.pop());
    this.setData(next);
    this._persistLocal();
    this.onChange();
    this.onStatus('다시 실행 (Redo)');
    return true;
  }

  toggle(force) {
    this.active = typeof force === 'boolean' ? force : !this.active;
    if (!this.active) {
      this.tool = 'select';
      this.dragKind = null;
      this.dragVertexIdx = -1;
    }
    this.onChange();
  }

  select(type, id) {
    this.selectedType = type;
    this.selectedId = id;
    this.onChange();
  }

  _persistLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.getData()));
    } catch (_) { /* storage quota / sandboxed iframe */ }
  }

  loadSavedLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.places) && Array.isArray(parsed.factions)) return parsed;
    } catch (_) {}
    return null;
  }

  clearSavedLocal() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
  }

  async saveToServerOrDownload() {
    const data = this.getData();
    this._persistLocal();
    // Direct SSOT disk sync only when running inside local Atlas Studio server
    const isLocalStudio = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLocalStudio && window.location.protocol.startsWith('http')) {
      try {
        const res = await fetch('/api/world-data', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        if (res.ok) {
          this.onStatus('SSOT JSON 파일에 바로 저장되었습니다');
          return true;
        }
      } catch (_) {}
    }
    this.exportJSON();
    return false;
  }

  exportJSON() {
    const blob = new Blob([JSON.stringify(this.getData(), null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'world_map_data.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.onStatus('world_map_data.json 다운로드 완료');
  }

  importJSONText(text) {
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.places) || !Array.isArray(parsed.factions)) {
      throw new Error('올바른 world_map_data.json 형식이 아닙니다.');
    }
    this.pushUndo('import');
    this.setData(parsed);
    this._persistLocal();
    this.onChange();
    this.onStatus('JSON 데이터를 불러왔습니다');
  }

  // --- CRUD Operations ---
  addPlaceAt(wx, wy) {
    this.pushUndo('add-place');
    const data = this.getData();
    const id = 'pl_' + Date.now().toString(36);
    const newPlace = {
      id,
      name: '새 거점',
      tag: '가칭',
      cat: 'town',
      kindLabel: '마을·거점',
      zone: 'A',
      factionId: 'A',
      x: Math.round(wx),
      y: Math.round(wy),
      tier: 2,
      hasPlan: false,
      planType: 'satellite',
      planSeed: Math.floor(Math.random() * 900000) + 10000,
      meta: '신규 추가 거점',
      terrain: '지형 특징을 입력하세요.',
      economy: '경제·물류 역할을 입력하세요.',
      thaw: '해빙기 상황을 입력하세요.',
      freeze: '결빙기 상황을 입력하세요.',
      tension: '현장 긴장·쟁점을 입력하세요.',
      links: [],
      districts: [],
    };
    data.places.push(newPlace);
    this.selectedType = 'place';
    this.selectedId = id;
    this.tool = 'select';
    this._persistLocal();
    this.onChange();
    this.onStatus(`새 거점 추가 (E ${newPlace.x}, N ${newPlace.y} km)`);
    return newPlace;
  }

  deletePlace(id) {
    this.pushUndo('delete-place');
    const data = this.getData();
    data.places = data.places.filter((p) => p.id !== id);
    if (this.selectedType === 'place' && this.selectedId === id) {
      this.selectedType = null;
      this.selectedId = null;
    }
    this._persistLocal();
    this.onChange();
    this.onStatus('거점을 삭제했습니다');
  }

  addTerrainLabelAt(wx, wy) {
    this.pushUndo('add-label');
    const data = this.getData();
    const id = 'tl_' + Date.now().toString(36);
    const tl = {
      id,
      name: '새 지형명',
      kind: 'mountain',
      vertical: false,
      size: 15,
      pts: [[Math.round(wx - 70), Math.round(wy)], [Math.round(wx), Math.round(wy - 12)], [Math.round(wx + 70), Math.round(wy)]],
      notes: '지형 설명을 입력하세요.',
    };
    data.terrainLabels.push(tl);
    this.selectedType = 'terrainLabel';
    this.selectedId = id;
    this.tool = 'select';
    this._persistLocal();
    this.onChange();
    this.onStatus('새 지형지물 라벨 추가');
    return tl;
  }

  deleteTerrainLabel(id) {
    this.pushUndo('delete-label');
    const data = this.getData();
    data.terrainLabels = data.terrainLabels.filter((t) => t.id !== id);
    if (this.selectedType === 'terrainLabel' && this.selectedId === id) {
      this.selectedType = null;
      this.selectedId = null;
    }
    this._persistLocal();
    this.onChange();
    this.onStatus('지형 라벨을 삭제했습니다');
  }

  addFaction(cx, cy) {
    this.pushUndo('add-faction');
    const data = this.getData();
    const id = 'F' + (data.factions.length + 1);
    const r = 130;
    const fac = {
      id,
      code: id,
      name: '새 세력',
      seal: '新邦',
      subtitle: '신규 세력권',
      color: '#6b5344',
      borderStyle: 'ink-solid',
      labelPos: [Math.round(cx), Math.round(cy)],
      summary: '세력 설명을 입력하세요.',
      polygon: [
        [Math.round(cx - r), Math.round(cy - r * 0.7)],
        [Math.round(cx + r), Math.round(cy - r * 0.7)],
        [Math.round(cx + r), Math.round(cy + r * 0.7)],
        [Math.round(cx - r), Math.round(cy + r * 0.7)],
      ],
    };
    data.factions.push(fac);
    this.selectedType = 'faction';
    this.selectedId = id;
    this._persistLocal();
    this.onChange();
    this.onStatus(`새 세력(${id}) 추가 — 꼭짓점을 드래그해 국경선을 조형하세요`);
    return fac;
  }

  deleteFaction(id) {
    this.pushUndo('delete-faction');
    const data = this.getData();
    data.factions = data.factions.filter((f) => f.id !== id);
    if (this.selectedType === 'faction' && this.selectedId === id) {
      this.selectedType = null;
      this.selectedId = null;
    }
    this._persistLocal();
    this.onChange();
    this.onStatus('세력권을 삭제했습니다');
  }

  // --- Direct Canvas Pointer Interactions in Edit Mode ---
  onPointerDown(sx, sy, wx, wy, button, w2s, isTouch = false) {
    if (!this.active) return false;
    const data = this.getData();
    const vRad = isTouch ? 24 : 11;
    const mRad = isTouch ? 20 : 9;
    const pRad = isTouch ? 28 : 16;

    if (button === 0 && this.tool === 'add-place') {
      this.addPlaceAt(wx, wy);
      return true;
    }
    if (button === 0 && this.tool === 'add-label') {
      this.addTerrainLabelAt(wx, wy);
      return true;
    }

    // 1. Check active Faction polygon vertex / midpoint insert / right-click delete / label anchor
    if (this.selectedType === 'faction') {
      const fac = data.factions.find((f) => f.id === this.selectedId);
      if (fac && fac.polygon) {
        const sPts = fac.polygon.map(([px, py]) => w2s(px, py));
        for (let i = 0; i < sPts.length; i++) {
          if (Math.hypot(sx - sPts[i][0], sy - sPts[i][1]) <= vRad) {
            if (button === 2) {
              if (fac.polygon.length > 3) {
                this.pushUndo('del-vertex');
                fac.polygon.splice(i, 1);
                this._persistLocal();
                this.onChange();
                this.onStatus('국경 꼭짓점 삭제');
              }
              return true;
            }
            this.pushUndo('move-vertex');
            this.dragKind = 'faction-vertex';
            this.dragVertexIdx = i;
            this.dirtyDuringDrag = false;
            return true;
          }
        }
        // Check midpoint '+' insert handles (left click)
        if (button === 0) {
          for (let i = 0; i < sPts.length; i++) {
            const a = sPts[i], b = sPts[(i + 1) % sPts.length];
            const mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5;
            if (Math.hypot(sx - mx, sy - my) <= mRad) {
              this.pushUndo('insert-vertex');
              const pa = fac.polygon[i], pb = fac.polygon[(i + 1) % fac.polygon.length];
              fac.polygon.splice(i + 1, 0, [Math.round((pa[0] + pb[0]) * 0.5), Math.round((pa[1] + pb[1]) * 0.5)]);
              this.dragKind = 'faction-vertex';
              this.dragVertexIdx = i + 1;
              this._persistLocal();
              this.onChange();
              this.onStatus('국경 꼭짓점 추가 (드래그해 조정)');
              return true;
            }
          }
          // Check faction label box drag
          if (fac.labelPos) {
            const [lx, ly] = w2s(fac.labelPos[0], fac.labelPos[1]);
            if (Math.abs(sx - lx) <= (isTouch ? 64 : 52) && Math.abs(sy - ly) <= (isTouch ? 28 : 20)) {
              this.pushUndo('move-faction-label');
              this.dragKind = 'faction-label';
              return true;
            }
          }
        }
      }
    }

    // 2. Check active Terrain Label spline points
    if (this.selectedType === 'terrainLabel' && button === 0) {
      const tl = (data.terrainLabels || []).find((t) => t.id === this.selectedId);
      if (tl && tl.pts) {
        for (let i = 0; i < tl.pts.length; i++) {
          const [px, py] = w2s(tl.pts[i][0], tl.pts[i][1]);
          if (Math.hypot(sx - px, sy - py) <= vRad) {
            this.pushUndo('move-tl-pt');
            this.dragKind = 'terrain-pt';
            this.dragVertexIdx = i;
            return true;
          }
        }
      }
    }

    // 3. Check Place drag in edit mode
    if (button === 0) {
      for (const p of data.places) {
        const [px, py] = w2s(p.x, p.y);
        if (Math.hypot(sx - px, sy - py) <= pRad) {
          this.select('place', p.id);
          this.pushUndo('move-place');
          this.dragKind = 'place';
          this.dirtyDuringDrag = false;
          return true;
        }
      }
      // 4. Check clicking any Terrain Label center to select it
      for (const tl of (data.terrainLabels || [])) {
        if (!tl.pts || !tl.pts.length) continue;
        const mid = tl.pts[Math.floor(tl.pts.length / 2)];
        const [tx, ty] = w2s(mid[0], mid[1]);
        if (Math.hypot(sx - tx, sy - ty) <= (isTouch ? 34 : 26)) {
          this.select('terrainLabel', tl.id);
          return true;
        }
      }
      // 5. Check clicking any Faction label to select its border for editing
      for (const fac of data.factions) {
        if (!fac.labelPos) continue;
        const [fx, fy] = w2s(fac.labelPos[0], fac.labelPos[1]);
        if (Math.abs(sx - fx) <= (isTouch ? 76 : 68) && Math.abs(sy - fy) <= (isTouch ? 28 : 22)) {
          this.select('faction', fac.id);
          return true;
        }
      }
    }
    return false;
  }

  onPointerMove(sx, sy, wx, wy, w2s) {
    if (!this.active) return false;
    const data = this.getData();
    const cx = Math.max(0, Math.min(data.meta.widthKm, Math.round(wx)));
    const cy = Math.max(0, Math.min(data.meta.heightKm, Math.round(wy)));

    if (this.dragKind === 'faction-vertex') {
      const fac = data.factions.find((f) => f.id === this.selectedId);
      if (fac && fac.polygon && fac.polygon[this.dragVertexIdx]) {
        fac.polygon[this.dragVertexIdx] = [cx, cy];
        this.dirtyDuringDrag = true;
        this.onChange(true);
        return true;
      }
    } else if (this.dragKind === 'faction-label') {
      const fac = data.factions.find((f) => f.id === this.selectedId);
      if (fac) {
        fac.labelPos = [cx, cy];
        this.dirtyDuringDrag = true;
        this.onChange(true);
        return true;
      }
    } else if (this.dragKind === 'place') {
      const p = data.places.find((x) => x.id === this.selectedId);
      if (p) {
        p.x = cx;
        p.y = cy;
        this.dirtyDuringDrag = true;
        this.onChange(true);
        return true;
      }
    } else if (this.dragKind === 'terrain-pt') {
      const tl = (data.terrainLabels || []).find((t) => t.id === this.selectedId);
      if (tl && tl.pts && tl.pts[this.dragVertexIdx]) {
        tl.pts[this.dragVertexIdx] = [cx, cy];
        this.dirtyDuringDrag = true;
        this.onChange(true);
        return true;
      }
    }

    // Hover feedback for border vertices
    let newHover = -1;
    if (this.selectedType === 'faction') {
      const fac = data.factions.find((f) => f.id === this.selectedId);
      if (fac && fac.polygon) {
        for (let i = 0; i < fac.polygon.length; i++) {
          const [vx, vy] = w2s(fac.polygon[i][0], fac.polygon[i][1]);
          if (Math.hypot(sx - vx, sy - vy) <= 11) { newHover = i; break; }
        }
      }
    }
    if (newHover !== this.hoverVertexIdx) {
      this.hoverVertexIdx = newHover;
      this.onChange(true);
    }
    return false;
  }

  onPointerUp() {
    if (!this.dragKind) return false;
    if (!this.dirtyDuringDrag && this.undoStack.length) {
      // Nothing moved — pop unused snapshot
      this.undoStack.pop();
    } else if (this.dirtyDuringDrag) {
      this._persistLocal();
      this.onChange(false);
    }
    this.dragKind = null;
    this.dragVertexIdx = -1;
    this.dirtyDuringDrag = false;
    return true;
  }
}

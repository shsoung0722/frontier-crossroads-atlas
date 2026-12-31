// ============================================================================
// East Asian Oblique Ink-Scroll Settlement & City Renderer (v6 · 6x..45x)
// ----------------------------------------------------------------------------
// Reimagines ALL 83 settlements, citadels, mountain fortresses, river forts,
// canyon gates, post relays, ports, markets, taiga stockades, steppe ordos,
// bridges, passes & rural villages in authentic Joseon Doseongdo / Eupseongdo
// 2.5D oblique semi-aerial sumi-e & light mineral wash (수묵담채):
//   - Zero CAD rectangles, zero opaque UI boxes, zero neon accents
//   - Multiply ink-into-Xuan-paper compositing over live high-zoom Hanji grain
//   - Painter's Algorithm (North -> South Y-sorted) oblique hip-and-gable tile
//     roofs (팔작/맞배), notched log cabins (귀틀집), straw-dome thatched huts
//     (초가), domed felt yurts (게르), and hand-inked pines / willows / conifers
//   - Terrain- & culture-specific perimeters:
//       * Plain citadels & dual-walled capital (손맛 방형/이중 석성 + 여장 + 문루)
//       * Organic ridge-hugging mountain fortresses (비정형 포곡식 산성 + 준법)
//       * Semicircular river-cliff citadels & stone quays (강안 반원 성곽)
//       * Triple-barbican canyon cliff gates (절벽 협곡 삼중 관문)
//       * Sharpened vertical-log taiga stockades & open steppe/rural villages
//   - Zero-box district scene vignettes (actual palaces, drill yards, granaries,
//     irrigation canals, merchant inns, shipyards, kilns & adits) + subtle
//     cinnabar corner brush brackets (⌜ ⌝ ⌞ ⌟) ONLY on hover/selection
//   - Traditional shan-shui cloud mist bands (운무) & distant pine ink framing
// ============================================================================

import { makeRng, hash2, strokeHandInked, strokeBrushLine, drawPaperInkText, drawCinnabarSeal } from './InkBrush.js';

const _CP_LAYOUT_CACHE = new Map();
const _CP_DISTRICT_CACHE = new Map();

// --- Combination Y (v9) High-Res Antique-Silk 무자본 Plate Cache ---
let _CP_PLACES_MANIFEST = null;
let _CP_ON_PLATE_READY = null;
const _CP_RAW_PLATES = new Map();          // placeId -> { status, img, entry, promise }
const _CP_MODE_CANVAS_CACHE = new Map();   // `${placeId}|${modeKey}` -> offscreen feathered Canvas (LRU max 16)
const _CP_FEATHER_MASKS = new Map();       // `${w}x${h}` -> Uint8Array(w * h) organic silk-cloud alpha mask
const _CP_MODE_CACHE_MAX = 16;

function _cpSmoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function _cpHashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || 'place');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 104729;
}

function _cpSeed(place) {
  return (place && Number.isFinite(place.planSeed) && place.planSeed > 0)
    ? (place.planSeed >>> 0)
    : _cpHashStr(place?.id || place?.name);
}

function _cpSubdividePoly(pts, closed = false, segsPerEdge = 5) {
  const out = [];
  const n = pts.length;
  const edgeCount = closed ? n : n - 1;
  for (let i = 0; i < edgeCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let s = 0; s < segsPerEdge; s++) {
      const t = s / segsPerEdge;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  if (!closed && n > 0) out.push(pts[n - 1]);
  return out;
}

// ============================================================================
// Public Settlement Archetype, Title & Effective Districts API
// ============================================================================

export function resolveSettlementArchetype(place) {
  if (!place) return 'village_rural';
  const name = String(place.name || '');
  const kind = String(place.kindLabel || '');
  const v = String(place.vignette || '').toLowerCase();
  const pt = String(place.planType || '').toLowerCase();
  const cat = String(place.cat || '').toLowerCase();

  if (place.hasPlan) {
    if (pt === 'capital') return 'capital';
    if (pt === 'gate') return 'gate';
    if (pt === 'confluence') return 'confluence';
    if (pt === 'market') return 'market';
    if (pt === 'riverfort') return 'riverfort';
    if (pt === 'mountainfort' || pt === 'mountain') return 'mountain';
    if (pt === 'mine') return 'mine';
    if (pt === 'exile') return 'exile';
    if (pt === 'port' || pt === 'saltport') return 'port';
    if (pt === 'garrison' || v === 'garrison') return 'garrison';
    if (pt === 'citadel' || pt === 'satellite') return 'citadel';
  }

  if (v === 'bridge_stone' || (cat === 'bridge' && !name.includes('목교'))) return 'bridge_stone';
  if (v === 'bridge_wood' || cat === 'bridge') return 'bridge_wood';
  if (v === 'pass' || cat === 'terrain' || cat === 'landmark') return 'pass';

  const txt = `${name} ${kind}`;
  if (txt.includes('역참')) return 'relay';
  if (v === 'dunjeon' || txt.includes('둔전')) return 'dunjeon';

  if (v === 'nomad' || (place.zone === 'Z' && (txt.includes('유목') || txt.includes('초원') || txt.includes('목초') || txt.includes('우물') || txt.includes('오아시스') || txt.includes('건천')))) {
    if (v === 'market' || txt.includes('대마시')) return 'market';
    return 'nomad';
  }

  if (v === 'market' || txt.includes('장시') || txt.includes('마시') || txt.includes('집산')) return 'market';
  if (v === 'port' || txt.includes('포구') || txt.includes('나루') || txt.includes('도선') || txt.includes('염전항')) return 'port';
  if (v === 'mine' || txt.includes('광산') || txt.includes('철광') || txt.includes('야철')) return 'mine';

  if (v === 'gate' || txt.includes('관소') || txt.includes('관문')) return 'gate';
  if (v === 'mountain') return 'mountain';
  if (v === 'garrison') return 'garrison';
  if (v === 'citadel' || txt.includes('보루') || txt.includes('목책') || txt.includes('초소') || txt.includes('보급창') || txt.includes('병참창')) return 'fort_post';

  if (v === 'town' || txt.includes('현성') || txt.includes('읍') || txt.includes('수렵진') || txt.includes('수렵 본영')) return 'town';

  if (txt.includes('수차')) return 'village_watermill';
  if (txt.includes('가마') || txt.includes('채석') || txt.includes('염가마') || txt.includes('자염')) return 'village_kiln';
  return 'village_rural';
}

export function hasDetailedPlan(place) {
  return !!(place && Number.isFinite(place.x) && Number.isFinite(place.y) && place.vignette !== 'sacred');
}

export function getCityUnitKm(place) {
  const arch = resolveSettlementArchetype(place);
  if (arch === 'capital') return 2.55;
  if (place?.tier === 1) return 2.30;
  if (arch === 'bridge_stone' || arch === 'bridge_wood' || arch === 'pass') return 1.80;
  if (place?.tier === 2) return 2.10;
  return 1.92;
}

export function getPlanTitleSuffix(place) {
  const arch = resolveSettlementArchetype(place);
  const name = String(place?.name || '');
  const kind = String(place?.kindLabel || '');
  const txt = `${name} ${kind}`;
  switch (arch) {
    case 'capital': return '도성도';
    case 'gate': return txt.includes('관소') ? '관소도' : '관문도';
    case 'mountain': return '산성도';
    case 'garrison':
    case 'riverfort':
    case 'citadel': return '성곽도';
    case 'fort_post': return (txt.includes('보급창') || txt.includes('병참창')) ? '병참도' : (txt.includes('목책') ? '목책도' : '보루도');
    case 'relay': return '역참도';
    case 'town': return txt.includes('수렵') ? '본영도' : '읍성도';
    case 'dunjeon': return '영채도';
    case 'port':
    case 'confluence': return (txt.includes('나루') || txt.includes('도선')) ? '나루도' : '포구도';
    case 'market': return '장시도';
    case 'nomad': return '영지도';
    case 'mine': return '광산도';
    case 'bridge_stone':
    case 'bridge_wood': return '교량도';
    case 'pass': return '협로도';
    default: return '마을도';
  }
}

export function getPlanTitle(place) {
  const name = String(place?.name || '').trim();
  const suffix = getPlanTitleSuffix(place);
  const stem = suffix.endsWith('도') ? suffix.slice(0, -1) : suffix;

  const directEndings = [
    '도성', '역참', '나루', '포구', '협로', '협곡', '절벽', '고개', '령',
    '관문', '관소', '산성', '강성', '주둔성', '부속성', '현성', '읍성',
    '석교', '목교', '부교', '홍교', '장시', '대마시', '본영', '영지', '목책',
    '보루', '초소', '보급창', '도선장', '도선진', '여울진', '광산진', '나루진', '교역진', '수렵진', '감시진', '관방진', '집산소',
  ];
  for (const end of directEndings) {
    if (name.endsWith(end)) return `${name}도`;
  }
  if (stem && name.endsWith(stem)) return `${name}도`;
  if (name.endsWith('읍')) return `${name} 읍성도`;
  return `${name} ${suffix}`;
}

export function getZoomCtaLabel(place) {
  const arch = resolveSettlementArchetype(place);
  if (arch === 'capital' || arch === 'garrison' || arch === 'citadel' || arch === 'riverfort' || arch === 'mountain') {
    return '도성 내부 화폭 펼치기';
  }
  if (arch === 'relay') return '역참 내부 화폭 펼치기';
  if (arch === 'port' || arch === 'confluence') return '포구 내부 화폭 펼치기';
  if (arch === 'nomad') return '영지 내부 화폭 펼치기';
  if (arch === 'bridge_stone' || arch === 'bridge_wood') return '교량 상세 화폭 펼치기';
  if (arch === 'pass') return '협로 지형 화폭 펼치기';
  if (arch === 'dunjeon') return '둔전 내부 화폭 펼치기';
  if (arch === 'town') return '읍성 내부 화폭 펼치기';
  if (arch === 'market') return '장시 내부 화폭 펼치기';
  if (arch === 'mine') return '광산 내부 화폭 펼치기';
  if (arch === 'fort_post' || arch === 'gate') return '관방 내부 화폭 펼치기';
  return '마을 내부 화폭 펼치기';
}

export function getEffectiveDistricts(place) {
  if (!place) return [];
  if (Array.isArray(place.districts) && place.districts.length > 0) return place.districts;

  const arch = resolveSettlementArchetype(place);
  const key = `${place.id}_${arch}_${place.name}`;
  if (_CP_DISTRICT_CACHE.has(key)) return _CP_DISTRICT_CACHE.get(key);

  const name = String(place.name || '');
  const kind = String(place.kindLabel || '');
  const txt = `${name} ${kind}`;
  let list = [];

  if (arch === 'relay') {
    const isCav = txt.includes('마구') || txt.includes('기병');
    list = [
      { id: 'auto_hall', name: isCav ? '기병 역관' : '역관·객사', kind: 'palace', rx: -0.65, ry: -1.78, rw: 2.85, rh: 1.72,
        desc: '파발 공문 접수와 관원·사절 숙박을 맡는 역참의 중심 기와 중정.' },
      { id: 'auto_stable', name: isCav ? '군마 방목장' : '대마구간', kind: 'paddock', rx: 2.48, ry: -1.72, rw: 2.65, rh: 1.88,
        desc: '교체용 파발마와 상단 역마를 쉬게 하고 여물을 대는 목책 마사와 방목장.' },
      { id: 'auto_inn', name: '주막·객주 거리', kind: 'ward', rx: 1.15, ry: 1.88, rw: 3.3, rh: 1.75,
        desc: '길손과 대상단이 여독을 풀고 소문을 주고받는 역참 남측 객주와 주막 골목.' },
      { id: 'auto_cart', name: isCav ? '기병 망루' : '수레·대장간', kind: 'warehouse', rx: -2.65, ry: 1.75, rw: 2.45, rh: 1.55,
        desc: isCav ? '북방 초원 지평선을 살피는 목조 망루와 봉수 신호대.' : '부러진 수레바퀴와 말편자를 손보는 역참 서측 정비 마당.' },
    ];
  } else if (arch === 'town') {
    const isKiln = txt.includes('도기');
    const isHunt = txt.includes('수렵');
    list = [
      { id: 'auto_yamen', name: isHunt ? '부족 본영' : '현아·관아', kind: 'palace', rx: 0, ry: -2.2, rw: 3.0, rh: 1.8,
        desc: isHunt ? '동부 삼림 수렵 부족들이 물자와 사냥 권역을 조율하는 목조 본영.' : '고을의 조세·치안·호적을 관장하는 읍성 중심 기와 관아.' },
      { id: 'auto_store', name: isKiln ? '도기 가마터' : (isHunt ? '모피 집하장' : '사창·곡창'), kind: isKiln ? 'kiln' : 'warehouse', rx: -2.55, ry: 0.35, rw: 2.35, rh: 1.65,
        desc: isKiln ? '도기와 생활 그릇을 구워내는 경사면 등요와 점토 건조장.' : (isHunt ? '가죽·약초·목재를 갈무리해 내륙으로 보내는 집하 창고.' : '주변 농촌에서 거둔 곡식을 저장하는 환곡·비축 창고.') },
      { id: 'auto_mkt', name: '읍내 장터', kind: 'market', rx: 2.35, ry: 1.35, rw: 2.65, rh: 1.68,
        desc: '인근 촌락민과 행상이 곡물·소금·철기를 거래하는 십자로 장터.' },
      { id: 'auto_gate', name: '남문 안길', kind: 'ward', rx: -0.95, ry: 2.45, rw: 2.6, rh: 1.45,
        desc: '초가와 기와집이 어우러져 늘어선 읍성 남쪽 생활 골목.' },
    ];
  } else if (arch === 'village_watermill') {
    list = [
      { id: 'auto_mill', name: '물레방앗간', kind: 'watermill', rx: 1.95, ry: -1.0, rw: 2.55, rh: 1.75,
        desc: '성천의 급한 물살로 곡식을 찧고 기름을 짜는 대형 수차 방앗간.' },
      { id: 'auto_tree', name: '당산·우물터', kind: 'plaza', rx: -0.7, ry: -0.45, rw: 2.25, rh: 1.55,
        desc: '마을 한가운데 큰 느티나무 그늘과 공동 우물이 자리한 쉼터.' },
      { id: 'auto_lane', name: '초가 안길', kind: 'ward', rx: -2.05, ry: 1.75, rw: 2.9, rh: 1.65,
        desc: '텃밭 울타리와 헛간이 맞붙은 농가의 구불구불한 흙길 골목.' },
    ];
  } else if (arch === 'village_kiln') {
    const isQuarry = txt.includes('채석');
    const isSalt = txt.includes('염가마') || txt.includes('자염');
    const isChar = txt.includes('숯');
    list = [
      { id: 'auto_kiln', name: isQuarry ? '단애 채석장' : (isSalt ? '자염 가마' : (isChar ? '숯가마터' : '기와 등요')), kind: 'kiln', rx: -1.85, ry: -1.55, rw: 2.75, rh: 1.75,
        desc: isQuarry ? '성벽과 석교용 화강암을 깎아내는 계단식 채석 절벽.' : (isSalt ? '바닷물을 가마솥에 끓여 소금을 굽는 연기가 피어오르는 염막.' : '경사면을 따라 지은 전통 가마와 연기가 오르는 굴뚝 군락.') },
      { id: 'auto_yard', name: isQuarry ? '치석 마당' : '장작·건조장', kind: 'warehouse', rx: 2.0, ry: -1.25, rw: 2.4, rh: 1.6,
        desc: isQuarry ? '캐낸 돌을 다듬고 수레에 싣는 작업장.' : '땔감 장작과 성형된 반제품을 말리는 넓은 공터.' },
      { id: 'auto_cott', name: '장인 초가길', kind: 'ward', rx: 0.15, ry: 1.85, rw: 3.2, rh: 1.7,
        desc: '도공·석공·인부들이 모여 사는 울타리 초가 취락과 우물터.' },
    ];
  } else if (arch === 'village_rural') {
    const isForest = place.zone === 'B' || txt.includes('삼림') || txt.includes('수렵') || txt.includes('사냥') || txt.includes('설림');
    const isOrchard = txt.includes('과수') || txt.includes('약초');
    const isReed = txt.includes('갈대');
    list = [
      { id: 'auto_plaza', name: isForest ? '부족 모닥불터' : '당산·우물터', kind: 'plaza', rx: -0.35, ry: -0.45, rw: 2.35, rh: 1.55,
        desc: isForest ? '사냥감을 나누고 겨울 땔감을 쌓아 두는 삼림 촌락의 중심 공터.' : '수백 년 된 당산나무와 돌우물 둘레로 길손과 마을 사람이 모이는 마당.' },
      { id: 'auto_ward', name: isForest ? '귀틀 촌락' : '초가·텃밭길', kind: 'ward', rx: -2.1, ry: 1.65, rw: 2.9, rh: 1.65,
        desc: isForest ? '침엽수 숲 개간지에 낮게 자리 잡은 사냥꾼과 화전민의 통나무 귀틀집 거처.' : '초가 본채와 ㄱ자 헛간, 채소 텃밭이 어우러진 고즈넉한 마을 골목.' },
      { id: 'auto_work', name: isForest ? '모피 건조장' : (isOrchard ? '과수·약초터' : (isReed ? '갈대 나루' : '공동 타작마당')), kind: isReed ? 'port' : 'warehouse', rx: 2.2, ry: 1.25, rw: 2.5, rh: 1.55,
        desc: isForest ? '잡아 온 짐승 가죽과 건육을 손질하는 목조 건조대.' : (isOrchard ? '산록 과실과 채취한 약초를 말려 묶어 두는 채반 마당.' : (isReed ? '강변 갈대숲 사이에 댄 작은 나룻배와 어구 보관처.' : '수확한 벼와 잡곡을 털고 쌓아 두는 햇볕 바른 공동 타작터.')) },
    ];
  } else if (arch === 'dunjeon') {
    const isHQ = txt.includes('본영');
    list = [
      { id: 'auto_cmd', name: isHQ ? '둔전 본영' : '둔전 감관소', kind: 'palace', rx: 0, ry: -1.85, rw: 2.85, rh: 1.65,
        desc: '군농(軍農) 둔전의 종자 배분·수확량·경계 근무를 지휘하는 목책 내 관사.' },
      { id: 'auto_drill', name: '병영·연병장', kind: 'military', rx: -2.25, ry: 0.45, rw: 2.35, rh: 1.55,
        desc: '농한기와 비상시 무장 훈련을 치르는 단단히 다진 흙 연병장과 병사 숙소.' },
      { id: 'auto_gran', name: '군량·농기구고', kind: 'warehouse', rx: 2.3, ry: 0.45, rw: 2.35, rh: 1.55,
        desc: '영삭성으로 보낼 군량미와 철제 보습·병기를 함께 보관하는 창고.' },
      { id: 'auto_fld', name: '군농 둔전촌', kind: 'ward', rx: 0.1, ry: 2.55, rw: 3.1, rh: 1.25,
        desc: '관개 수로 남쪽으로 늘어선 둔전병 가족들의 초가 살림집과 작업 마당.' },
    ];
  } else if (arch === 'port') {
    const isSalt = txt.includes('염전');
    const isTimber = txt.includes('벌목');
    list = [
      { id: 'auto_pier', name: isTimber ? '유벌 선착장' : '선착장·부두', kind: 'port', rx: 0.15, ry: 2.35, rw: 3.1, rh: 1.45,
        desc: isTimber ? '상류에서 띄워 보낸 통나무 뗏목을 묶어 올리는 목조 잔교.' : '강배와 조운선이 짐을 싣고 내리는 석축 부두와 목조 잔교.' },
      { id: 'auto_wh', name: isSalt ? '천일염 염전' : (isTimber ? '원목 적치장' : '객주·창고'), kind: isSalt ? 'saltpan' : 'warehouse', rx: -2.3, ry: -0.4, rw: 2.55, rh: 1.65,
        desc: isSalt ? '바닷물을 가둬 소금을 채취하는 바둑판 염전과 건염 창고.' : '수운으로 오가는 곡물·목재·소금을 임시 보관하고 통행세를 정산하는 객주.' },
      { id: 'auto_inn', name: '나루 주막길', kind: 'ward', rx: 2.25, ry: -0.65, rw: 2.8, rh: 1.7,
        desc: '물때와 도선을 기다리는 상인과 뱃사공들이 북적이는 강안 주막 골목.' },
    ];
  } else if (arch === 'market') {
    const isHorse = txt.includes('마시');
    const isFur = txt.includes('모피') || txt.includes('삼림');
    list = [
      { id: 'auto_sq', name: '노천 장터', kind: 'market', rx: 0, ry: 0.15, rw: 3.3, rh: 1.85,
        desc: '차일을 친 수십 개의 목조 좌판이 줄지어 선 교역 거점의 중심 광장.' },
      { id: 'auto_tax', name: '칭량·관세소', kind: 'palace', rx: 0, ry: -2.35, rw: 2.75, rh: 1.55,
        desc: '저울로 은과 물자를 달아 거래를 보증하고 장세를 징수하는 관사.' },
      { id: 'auto_pen', name: isHorse ? '초원 군마 우리' : (isFur ? '모피 건조장' : '상단 물자 우리'), kind: 'paddock', rx: -2.65, ry: 2.15, rw: 2.5, rh: 1.5,
        desc: isHorse ? '각 부족에서 몰고 온 말 떼를 분류하고 매매하는 넓은 목책 우리.' : '산림 물자와 가죽 꾸러미를 검수해 쌓아 두는 교역 창고 마당.' },
      { id: 'auto_inn', name: '객주 거리', kind: 'ward', rx: 2.55, ry: 2.1, rw: 2.65, rh: 1.55,
        desc: '장날 전후로 원거리 대상단이 묵어가는 숙박 객주와 마방 골목.' },
    ];
  } else if (arch === 'nomad') {
    const hasWater = txt.includes('오아시스') || txt.includes('우물') || txt.includes('건천');
    list = [
      { id: 'auto_chief', name: '수령 대천막', kind: 'palace', rx: 0, ry: -1.05, rw: 2.5, rh: 1.65,
        desc: '말꼬리 군기(둑기)가 나부끼는 부족장 대천막과 부족 회의 마당.' },
      { id: 'auto_spring', name: hasWater ? '초원 샘터' : '교역 마당', kind: hasWater ? 'oasis' : 'market', rx: 2.45, ry: 0.72, rw: 2.4, rh: 1.6,
        desc: hasWater ? '초원 유목민과 가축 떼의 생명줄이 되는 맑은 샘터와 급수터.' : '외지 상단과 말·가죽·곡물을 맞바꾸는 임시 목책 교역 마당.' },
      { id: 'auto_corral', name: '군마 방목 우리', kind: 'paddock', rx: -2.45, ry: 1.25, rw: 2.5, rh: 1.65,
        desc: '밤이면 가축과 군마를 몰아넣고 파수를 세우는 둥근 목책 우리.' },
    ];
  } else if (arch === 'mine') {
    list = [
      { id: 'auto_adit', name: '채광 갱구', kind: 'mine', rx: -2.05, ry: -1.7, rw: 2.65, rh: 1.7,
        desc: '통나무 동발을 받쳐 산허리를 파고든 채광 갱도와 광석 반출로.' },
      { id: 'auto_smelt', name: '제련로·풀무간', kind: 'kiln', rx: 2.05, ry: -0.95, rw: 2.55, rh: 1.65,
        desc: '숯불과 풀무로 철광석을 녹여 쇠덩이를 뽑아내는 연기와 불꽃의 작업장.' },
      { id: 'auto_camp', name: '광부 취락', kind: 'ward', rx: 0.1, ry: 1.9, rw: 3.1, rh: 1.65,
        desc: '갱부와 대장장이, 경비 인력이 함께 기거하는 산간 숙소 군락.' },
    ];
  } else if (arch === 'fort_post' || arch === 'gate' || arch === 'mountain' || arch === 'garrison' || arch === 'citadel') {
    const isDepot = txt.includes('보급창') || txt.includes('병참창');
    list = [
      { id: 'auto_hq', name: isDepot ? '병참 감관청' : '지휘소·망루', kind: 'palace', rx: 0, ry: -1.75, rw: 2.75, rh: 1.6,
        desc: isDepot ? '전선으로 보낼 군량·피복·병기를 출납하는 후방 병참 지휘청.' : '주변 요충지와 국경선을 한눈에 내려다보는 성루 지휘소.' },
      { id: 'auto_store', name: isDepot ? '군량·병기고' : '군량·무기고', kind: 'warehouse', rx: -2.25, ry: 1.0, rw: 2.35, rh: 1.55,
        desc: '결빙기 보급이 끊겨도 버틸 수 있게 비축한 곡식과 화살·무구 창고.' },
      { id: 'auto_bks', name: '병영·봉수대', kind: 'military', rx: 2.25, ry: 1.0, rw: 2.35, rh: 1.55,
        desc: '상주 수비대 막사와 위급 시 연기를 피워 올리는 봉수 화덕.' },
    ];
  } else if (arch === 'bridge_stone' || arch === 'bridge_wood') {
    list = [
      { id: 'auto_span', name: arch === 'bridge_stone' ? '석교 본체' : '목교·부교', kind: 'bridge', rx: 0, ry: 0, rw: 3.1, rh: 1.3,
        desc: '강물 흐름을 거슬러 버티는 교각과 수레·행렬이 지나는 도하로 본체.' },
      { id: 'auto_chk', name: '양안 검문초소', kind: 'palace', rx: -2.75, ry: -1.25, rw: 2.35, rh: 1.45,
        desc: '다리를 건너는 상단과 행인의 통행패를 확인하는 교두보 초소.' },
      { id: 'auto_wait', name: '교두보 주막촌', kind: 'ward', rx: 2.85, ry: 1.35, rw: 2.65, rh: 1.55,
        desc: '도하 차례를 기다리는 우마차와 길손들이 쉬어가는 강변 주막터.' },
    ];
  } else if (arch === 'pass') {
    list = [
      { id: 'auto_road', name: '협로 고갯길', kind: 'pass', rx: 0, ry: 0.1, rw: 2.45, rh: 1.45,
        desc: '깎아지른 절벽과 산령 사이를 굽이쳐 오르는 유일한 횡단 산길.' },
      { id: 'auto_bcn', name: '능선 봉수대', kind: 'military', rx: -2.25, ry: -1.65, rw: 2.25, rh: 1.45,
        desc: '고개를 넘는 적정과 상단을 가장 먼저 포착해 신호를 보내는 돌초소.' },
      { id: 'auto_shrine', name: '고개 주막·서낭당', kind: 'ward', rx: 2.25, ry: 1.65, rw: 2.55, rh: 1.5,
        desc: '험준한 고개를 넘기 전 숨을 고르고 무사를 비는 돌무더기 서낭당과 주막.' },
    ];
  }

  _CP_DISTRICT_CACHE.set(key, list);
  return list;
}

// ============================================================================
// Unified Exterior Sumi-e & Light Mineral Wash Palette (100% Matched to 4K Map)
// ============================================================================

function _cpPalette({ night = false, pureInk = false, freeze = false }) {
  if (night) {
    return {
      night: true, pureInk, freeze,
      ink: 'rgba(220, 232, 228, 0.88)',
      inkMid: 'rgba(176, 198, 194, 0.62)',
      inkSoft: 'rgba(146, 172, 168, 0.34)',
      inkFaint: 'rgba(130, 158, 156, 0.18)',
      shadow: 'rgba(6, 11, 13, 0.34)',
      roofWash: 'rgba(92, 116, 122, 0.42)',
      roofDark: 'rgba(128, 154, 156, 0.48)',
      roofHi: 'rgba(214, 228, 224, 0.42)',
      wallStone: 'rgba(110, 132, 130, 0.34)',
      wallFace: 'rgba(64, 82, 84, 0.56)',
      thatchWash: 'rgba(156, 138, 102, 0.36)',
      woodWash: 'rgba(132, 112, 84, 0.40)',
      earthWash: 'rgba(138, 126, 98, 0.18)',
      waterWash: freeze ? 'rgba(158, 192, 206, 0.32)' : 'rgba(54, 102, 118, 0.44)',
      waterEdge: 'rgba(144, 196, 212, 0.46)',
      pineWash: 'rgba(72, 114, 96, 0.42)',
      pineDark: 'rgba(52, 88, 72, 0.54)',
      willowWash: 'rgba(98, 140, 118, 0.38)',
      farmWash: 'rgba(76, 104, 82, 0.20)',
      mistCol: 'rgba(16, 24, 28, 0.54)',
      hillWash: 'rgba(104, 128, 126, 0.16)',
      snowCap: 'rgba(226, 238, 242, 0.42)',
      seal: 'rgba(214, 92, 76, 0.84)',
      sealSoft: 'rgba(214, 92, 76, 0.16)',
      paperBreath: 'rgba(16, 23, 27, 0.72)',
    };
  }
  if (pureInk) {
    return {
      night: false, pureInk: true, freeze,
      ink: 'rgba(34, 30, 25, 0.86)',
      inkMid: 'rgba(62, 56, 48, 0.58)',
      inkSoft: 'rgba(84, 78, 68, 0.30)',
      inkFaint: 'rgba(96, 90, 80, 0.14)',
      shadow: 'rgba(34, 30, 24, 0.13)',
      roofWash: 'rgba(74, 70, 64, 0.32)',
      roofDark: 'rgba(52, 48, 44, 0.44)',
      roofHi: 'rgba(244, 239, 228, 0.54)',
      wallStone: 'rgba(98, 92, 84, 0.24)',
      wallFace: 'rgba(82, 76, 68, 0.34)',
      thatchWash: 'rgba(116, 110, 98, 0.26)',
      woodWash: 'rgba(102, 94, 82, 0.26)',
      earthWash: 'rgba(120, 114, 102, 0.13)',
      waterWash: 'rgba(118, 116, 110, 0.24)',
      waterEdge: 'rgba(68, 64, 58, 0.42)',
      pineWash: 'rgba(62, 58, 52, 0.32)',
      pineDark: 'rgba(42, 38, 34, 0.44)',
      willowWash: 'rgba(78, 74, 66, 0.28)',
      farmWash: 'rgba(108, 104, 94, 0.12)',
      mistCol: 'rgba(242, 236, 224, 0.62)',
      hillWash: 'rgba(74, 70, 62, 0.12)',
      snowCap: 'rgba(248, 246, 240, 0.48)',
      seal: 'rgba(162, 46, 36, 0.80)',
      sealSoft: 'rgba(162, 46, 36, 0.11)',
      paperBreath: 'rgba(242, 236, 224, 0.68)',
    };
  }
  // Damchae (수묵담채 — exact twin of 4K Xuan-paper map: ink + muted Hwacheong + ochre + antique pine!)
  return {
    night: false, pureInk: false, freeze,
    ink: 'rgba(34, 29, 24, 0.86)',
    inkMid: 'rgba(60, 52, 42, 0.60)',
    inkSoft: 'rgba(84, 73, 58, 0.32)',
    inkFaint: 'rgba(98, 86, 68, 0.15)',
    shadow: 'rgba(32, 26, 19, 0.13)',
    roofWash: freeze ? 'rgba(68, 78, 82, 0.34)' : 'rgba(62, 74, 76, 0.36)',
    roofDark: freeze ? 'rgba(48, 56, 60, 0.46)' : 'rgba(44, 52, 54, 0.48)',
    roofHi: 'rgba(246, 240, 226, 0.56)',
    wallStone: freeze ? 'rgba(96, 94, 88, 0.24)' : 'rgba(102, 92, 78, 0.26)',
    wallFace: freeze ? 'rgba(82, 80, 76, 0.34)' : 'rgba(88, 78, 66, 0.36)',
    thatchWash: freeze ? 'rgba(136, 126, 108, 0.32)' : 'rgba(154, 124, 80, 0.34)',
    woodWash: freeze ? 'rgba(112, 96, 76, 0.30)' : 'rgba(124, 96, 64, 0.32)',
    earthWash: freeze ? 'rgba(142, 134, 118, 0.15)' : 'rgba(160, 134, 94, 0.19)',
    waterWash: freeze ? 'rgba(176, 196, 206, 0.36)' : 'rgba(92, 140, 148, 0.34)',
    waterEdge: freeze ? 'rgba(82, 108, 120, 0.40)' : 'rgba(46, 88, 100, 0.46)',
    pineWash: freeze ? 'rgba(64, 82, 76, 0.34)' : 'rgba(48, 76, 56, 0.38)',
    pineDark: freeze ? 'rgba(46, 62, 56, 0.46)' : 'rgba(34, 58, 42, 0.48)',
    willowWash: freeze ? 'rgba(82, 98, 92, 0.30)' : 'rgba(72, 104, 72, 0.34)',
    farmWash: freeze ? 'rgba(124, 126, 116, 0.12)' : 'rgba(112, 132, 86, 0.15)',
    mistCol: freeze ? 'rgba(238, 240, 238, 0.62)' : 'rgba(243, 235, 218, 0.60)',
    hillWash: freeze ? 'rgba(78, 86, 88, 0.12)' : 'rgba(84, 88, 78, 0.13)',
    snowCap: 'rgba(248, 248, 244, 0.50)',
    seal: 'rgba(168, 46, 36, 0.84)',
    sealSoft: 'rgba(168, 46, 36, 0.12)',
    paperBreath: freeze ? 'rgba(238, 240, 238, 0.70)' : 'rgba(243, 235, 218, 0.70)',
  };
}

// ============================================================================
// Hand-Brushed Organic Geometry Helpers (Zero CAD Lines!)
// ============================================================================

function _cpJitterPts(pts, amp, seed, closed = false) {
  const n = pts.length;
  return pts.map(([x, y], i) => {
    const endFade = closed ? 1 : Math.sin((i / Math.max(1, n - 1)) * Math.PI);
    const k = closed ? 1 : (0.35 + 0.65 * endFade);
    const dx = (hash2(i * 19, seed, 3) - 0.5) * 2 * amp * k;
    const dy = (hash2(i * 19, seed, 7) - 0.5) * 2 * amp * k;
    return [x + dx, y + dy];
  });
}

// Soft layered watercolor wash polygon (soaks into Xuan paper via multiply!)
function _cpWashPoly(ctx, pts, color, P, { wobble = 0, seed = 11 } = {}) {
  if (!pts || pts.length < 3) return;
  const p = wobble > 0 ? _cpJitterPts(pts, wobble, seed, true) : pts;
  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < p.length; i++) {
    const [x, y] = p[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Soft oval watercolor wash dab (for courtyards, earth clearings, shadows)
function _cpWashBlob(ctx, cx, cy, rx, ry, color, P, seed = 17, rot = 0) {
  const pts = [];
  const N = 16;
  const cosR = Math.cos(rot), sinR = Math.sin(rot);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const jitter = 0.86 + hash2(i * 7, seed, 11) * 0.28;
    const lx = Math.cos(a) * rx * jitter;
    const ly = Math.sin(a) * ry * jitter;
    pts.push([cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]);
  }
  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % N];
    const mx = (curr[0] + next[0]) * 0.5;
    const my = (curr[1] + next[1]) * 0.5;
    if (i === 0) {
      const prev = pts[N - 1];
      ctx.moveTo((prev[0] + curr[0]) * 0.5, (prev[1] + curr[1]) * 0.5);
    }
    ctx.quadraticCurveTo(curr[0], curr[1], mx, my);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Layered Hwacheong watercolor stream / moat / canal (3-pass bleed + ink ripple lines)
function _cpWatercolorStream(ctx, pts, width, P, { closed = false, seed = 23, ripples = true } = {}) {
  if (!pts || pts.length < 2) return;
  const sub = _cpSubdividePoly(pts, closed, closed ? 4 : 5);
  const jPts = _cpJitterPts(sub, Math.min(3.5, width * 0.14), seed, closed);

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const trace = (arr) => {
    ctx.beginPath();
    for (let i = 0; i < arr.length; i++) {
      if (i === 0) ctx.moveTo(arr[i][0], arr[i][1]);
      else ctx.lineTo(arr[i][0], arr[i][1]);
    }
    if (closed) ctx.closePath();
  };

  // Pass 1: wide faint bleed halo
  ctx.save();
  ctx.globalAlpha *= 0.42;
  ctx.strokeStyle = P.waterWash;
  ctx.lineWidth = width * 1.24;
  trace(jPts);
  ctx.stroke();
  ctx.restore();

  // Pass 2: core Hwacheong pigment wash
  ctx.save();
  ctx.globalAlpha *= 0.88;
  ctx.strokeStyle = P.waterWash;
  ctx.lineWidth = width * 0.88;
  trace(jPts);
  ctx.stroke();
  ctx.restore();

  // Pass 3: subtle mineral bank ink edge + fine flowing water wave strokes (수파문)
  if (ripples && width >= 4) {
    ctx.save();
    ctx.strokeStyle = P.waterEdge;
    ctx.lineWidth = Math.max(0.55, width * 0.055);
    ctx.globalAlpha *= 0.62;
    const step = Math.max(2, Math.floor(jPts.length / 18));
    ctx.beginPath();
    for (let i = 1; i < jPts.length - 1; i += step) {
      const a = jPts[i - 1], b = jPts[i], c = jPts[i + 1];
      const tx = c[0] - a[0], ty = c[1] - a[1];
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len, ny = tx / len;
      const off = (hash2(i, seed, 5) - 0.5) * width * 0.34;
      const rl = Math.min(width * 0.85, len * 0.55);
      const sx = b[0] + nx * off - (tx / len) * rl * 0.5;
      const sy = b[1] + ny * off - (ty / len) * rl * 0.5;
      const ex = b[0] + nx * off + (tx / len) * rl * 0.5;
      const ey = b[1] + ny * off + (ty / len) * rl * 0.5;
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(b[0] + nx * (off + 1.1), b[1] + ny * (off + 1.1), ex, ey);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// ============================================================================
// 2.5D Oblique East Asian Architectural Primitives (Doseongdo / Donggwoldo)
// ============================================================================

// Oblique sweeping hip-and-gable roof building (팔작/맞배 기와집 — semi-aerial!)
function _cpObliqueTileBuilding(ctx, x, y, w, h, P, {
  doubleTier = false,
  darkRoof = false,
  gable = false,
  plinth = false,
  seed = 1,
} = {}) {
  const hw = w * 0.5;
  const wallH = Math.max(2.2, h * (doubleTier ? 0.42 : 0.40));
  const roofH = Math.max(3.0, h * (doubleTier ? 0.62 : 0.64));
  const baseY = y + h * 0.38;
  const eaveY = baseY - wallH;
  const lw = Math.max(0.62, Math.min(1.32, w * 0.042));
  const lwFine = Math.max(0.42, lw * 0.68);
  const j = (k) => (hash2(seed, k, 13) - 0.5) * Math.min(1.2, w * 0.025);

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';

  // Soft cast shadow on Xuan paper (SE direction, matching 315° NW map light)
  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.08, baseY + wallH * 0.14, hw * 0.96, Math.max(2.0, wallH * 0.46), 0.06, 0, Math.PI * 2);
  ctx.fill();

  // Optional stone foundation plinth (기단 / 월대)
  if (plinth) {
    const pw = hw * 0.92;
    const ph = Math.max(2.0, wallH * 0.38);
    ctx.fillStyle = P.wallStone;
    ctx.beginPath();
    ctx.moveTo(x - pw, baseY);
    ctx.lineTo(x + pw, baseY);
    ctx.lineTo(x + pw * 1.04, baseY + ph);
    ctx.lineTo(x - pw * 1.04, baseY + ph);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = lwFine;
    ctx.stroke();
  }

  // Oblique timber facade & shaded recessed wall under eaves
  const fw = hw * 0.78;
  ctx.fillStyle = P.woodWash;
  ctx.beginPath();
  ctx.moveTo(x - fw + j(1), eaveY);
  ctx.lineTo(x + fw + j(2), eaveY);
  ctx.lineTo(x + fw + j(3), baseY);
  ctx.lineTo(x - fw + j(4), baseY);
  ctx.closePath();
  ctx.fill();

  // Hand-inked wooden columns & foundation sill
  ctx.strokeStyle = P.inkMid;
  ctx.lineWidth = lwFine;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const cols = w >= 28 ? 4 : (w >= 14 ? 3 : 2);
  for (let c = 0; c < cols; c++) {
    const cxCol = x - fw * 0.92 + (fw * 1.84 * c) / Math.max(1, cols - 1);
    ctx.moveTo(cxCol, eaveY + 0.5);
    ctx.lineTo(cxCol + j(10 + c) * 0.4, baseY);
  }
  ctx.moveTo(x - fw * 1.02, baseY);
  ctx.lineTo(x + fw * 1.02, baseY);
  ctx.stroke();

  // Dark central doorway / gate opening when readable
  if (w >= 10) {
    const dw = Math.max(1.5, w * 0.12);
    const dh = Math.max(2.0, wallH * 0.68);
    ctx.fillStyle = P.inkMid;
    ctx.beginPath();
    ctx.moveTo(x - dw, baseY);
    ctx.lineTo(x - dw, baseY - dh * 0.65);
    ctx.quadraticCurveTo(x, baseY - dh * 1.05, x + dw, baseY - dh * 0.65);
    ctx.lineTo(x + dw, baseY);
    ctx.closePath();
    ctx.fill();
  }

  // Sweeping concave roof tier (팔작/맞배 처마 반전)
  const drawTier = (tx, tEaveY, tw, th, isUpper) => {
    const thw = tw * 0.52;
    const ridgeW = tw * (gable ? 0.44 : (isUpper ? 0.30 : 0.33));
    const rTop = tEaveY - th;
    const tipY = tEaveY - th * 0.14;

    ctx.beginPath();
    ctx.moveTo(tx - ridgeW + j(20), rTop);
    ctx.lineTo(tx + ridgeW + j(21), rTop);
    // Concave right eave sweep
    ctx.quadraticCurveTo(tx + thw * 0.64, rTop + th * 0.56, tx + thw, tipY);
    // Gentle hanging lower eave curve
    ctx.quadraticCurveTo(tx, tEaveY + th * 0.14, tx - thw, tipY);
    // Concave left eave sweep
    ctx.quadraticCurveTo(tx - thw * 0.64, rTop + th * 0.56, tx - ridgeW + j(20), rTop);
    ctx.closePath();

    ctx.fillStyle = darkRoof ? P.roofDark : P.roofWash;
    ctx.fill();

    // Subtle upper-slope darker ink band (creates unmistakable 2.5D volume!)
    ctx.save();
    ctx.globalAlpha *= 0.38;
    ctx.fillStyle = P.inkMid;
    ctx.beginPath();
    ctx.moveTo(tx - ridgeW, rTop);
    ctx.lineTo(tx + ridgeW, rTop);
    ctx.lineTo(tx + thw * 0.72, rTop + th * 0.36);
    ctx.lineTo(tx - thw * 0.72, rTop + th * 0.36);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = P.ink;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Fine vertical tile ribs (기와골)
    if (tw >= 13) {
      ctx.strokeStyle = P.inkSoft;
      ctx.lineWidth = Math.max(0.38, lwFine * 0.78);
      const ribs = Math.min(8, Math.max(3, Math.floor(tw / 5.2)));
      ctx.beginPath();
      for (let i = 1; i <= ribs; i++) {
        const f = i / (ribs + 1) - 0.5;
        ctx.moveTo(tx + f * ridgeW * 1.85, rTop + th * 0.12);
        ctx.lineTo(tx + f * tw * 0.90, tEaveY + th * 0.04);
      }
      ctx.stroke();
    }

    // Main roof ridge beam (용마루) with delicate upturned finials (치미)
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = lw * 1.18;
    ctx.beginPath();
    ctx.moveTo(tx - ridgeW - th * 0.09, rTop - th * 0.07);
    ctx.quadraticCurveTo(tx, rTop + th * 0.05, tx + ridgeW + th * 0.09, rTop - th * 0.07);
    ctx.stroke();

    // Crisp winter snow dusting on upper ridge in freeze mode
    if (P.freeze && !P.night && tw >= 10) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = P.snowCap;
      ctx.lineWidth = Math.max(0.8, lwFine * 1.1);
      ctx.beginPath();
      ctx.moveTo(tx - ridgeW * 0.9, rTop - th * 0.02);
      ctx.quadraticCurveTo(tx, rTop + th * 0.06, tx + ridgeW * 0.9, rTop - th * 0.02);
      ctx.stroke();
      ctx.restore();
    }
  };

  if (doubleTier) {
    drawTier(x, eaveY + roofH * 0.10, w, roofH * 0.62, false);
    // Upper recessed clerestory timber story
    const uw = hw * 0.54;
    const uBase = eaveY - roofH * 0.34;
    const uTop = uBase - wallH * 0.68;
    ctx.fillStyle = P.woodWash;
    ctx.fillRect(x - uw, uTop, uw * 2, uBase - uTop);
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = lwFine;
    ctx.beginPath();
    ctx.moveTo(x - uw, uTop); ctx.lineTo(x - uw, uBase);
    ctx.moveTo(x + uw, uTop); ctx.lineTo(x + uw, uBase);
    ctx.stroke();
    drawTier(x, uTop + roofH * 0.06, w * 0.72, roofH * 0.56, true);
  } else {
    drawTier(x, eaveY + roofH * 0.10, w, roofH, true);
  }

  ctx.restore();
}

// Oblique traditional compound (ㅁ/ㄷ/ㄱ courtyard 한옥 / 사합원)
function _cpObliqueCourtyard(ctx, x, y, w, h, P, { shape = 'courtyard', hasTree = false, seed = 1 } = {}) {
  if (w < 11 || h < 9) {
    _cpObliqueTileBuilding(ctx, x, y, w, h * 0.85, P, { seed });
    return;
  }
  const hw = w * 0.5;
  const hh = h * 0.5;
  // Soft swept-earth inner courtyard wash
  _cpWashBlob(ctx, x, y + hh * 0.06, hw * 0.76, hh * 0.64, P.earthWash, P, seed + 2);

  // Subtle low compound ink fence/wall enclosing the yard
  const pts = [
    [x - hw * 0.82, y - hh * 0.45],
    [x + hw * 0.82, y - hh * 0.45],
    [x + hw * 0.82, y + hh * 0.64],
    [x - hw * 0.82, y + hh * 0.64],
  ];
  strokeHandInked(ctx, pts, { width: Math.max(0.55, w * 0.025), color: P.inkSoft, wobble: 0.45, closed: true, seed: seed + 5, multiply: !P.night, night: P.night });

  // Painter's order (North -> Mid -> South):
  // 1. North Main Hall (안채)
  _cpObliqueTileBuilding(ctx, x, y - hh * 0.40, w * 0.88, h * 0.44, P, { seed: seed + 11 });
  // 2. Wing halls (행랑채)
  if (shape === 'courtyard' || shape === 'U') {
    _cpObliqueTileBuilding(ctx, x - hw * 0.54, y + hh * 0.08, w * 0.36, h * 0.36, P, { gable: true, seed: seed + 13 });
    _cpObliqueTileBuilding(ctx, x + hw * 0.54, y + hh * 0.08, w * 0.36, h * 0.36, P, { gable: true, seed: seed + 17 });
  } else if (shape === 'L') {
    _cpObliqueTileBuilding(ctx, x - hw * 0.44, y + hh * 0.14, w * 0.44, h * 0.36, P, { gable: true, seed: seed + 19 });
  }
  // 3. Optional courtyard ink pine
  if (hasTree && w >= 18) {
    _cpObliqueInkTree(ctx, x + hw * 0.08, y + hh * 0.18, Math.min(w, h) * 0.19, P, 'pine', seed + 23);
  }
  // 4. South gatehouse (대문채) on full ㅁ courtyard
  if (shape === 'courtyard') {
    _cpObliqueTileBuilding(ctx, x, y + hh * 0.54, w * 0.62, h * 0.32, P, { gable: true, seed: seed + 29 });
  }
}

// Oblique rounded straw-dome thatched cottage (초가집 + 싸리울타리 — zero brown pills!)
function _cpObliqueThatchHouse(ctx, x, y, w, h, P, { shape = 'rect', yard = false, seed = 1 } = {}) {
  const hw = w * 0.5;
  const wallH = Math.max(2.0, h * 0.36);
  const roofH = Math.max(2.8, h * 0.62);
  const baseY = y + h * 0.35;
  const eaveY = baseY - wallH;
  const lw = Math.max(0.58, Math.min(1.15, w * 0.044));

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';

  // Optional courtyard & brushwood fence (싸리울타리)
  if (yard && w >= 10) {
    _cpWashBlob(ctx, x, baseY + wallH * 0.52, hw * 1.05, h * 0.46, P.earthWash, P, seed + 4);
    const fPts = [
      [x - hw * 1.02, baseY - wallH * 0.1],
      [x - hw * 0.96, baseY + h * 0.62],
      [x + hw * 0.96, baseY + h * 0.62],
      [x + hw * 1.02, baseY - wallH * 0.1],
    ];
    strokeHandInked(ctx, fPts, { width: Math.max(0.45, lw * 0.65), color: P.inkSoft, wobble: 0.6, seed: seed + 9, multiply: !P.night, night: P.night });
  }

  // Soft paper shadow
  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.07, baseY + wallH * 0.12, hw * 0.94, Math.max(1.8, wallH * 0.42), 0, 0, Math.PI * 2);
  ctx.fill();

  const drawSingle = (cx, cBaseY, cw, ch) => {
    const chw = cw * 0.5;
    const cWallH = Math.max(1.8, ch * 0.36);
    const cRoofH = Math.max(2.6, ch * 0.64);
    const cEaveY = cBaseY - cWallH;

    // Mud-plaster wall
    ctx.fillStyle = P.earthWash;
    ctx.beginPath();
    ctx.rect(cx - chw * 0.72, cEaveY, chw * 1.44, cWallH);
    ctx.fill();
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = Math.max(0.45, lw * 0.72);
    ctx.beginPath();
    ctx.moveTo(cx - chw * 0.72, cEaveY); ctx.lineTo(cx - chw * 0.72, cBaseY);
    ctx.lineTo(cx + chw * 0.72, cBaseY); ctx.lineTo(cx + chw * 0.72, cEaveY);
    ctx.stroke();

    // Dark wooden door
    if (cw >= 8) {
      ctx.fillStyle = P.inkMid;
      ctx.fillRect(cx - cw * 0.09, cBaseY - cWallH * 0.70, cw * 0.18, cWallH * 0.70);
    }

    // Soft puffy dome-like Korean straw thatch roof (초가지붕)
    ctx.beginPath();
    ctx.moveTo(cx - chw * 1.04, cEaveY + cRoofH * 0.08);
    ctx.quadraticCurveTo(cx - chw * 0.85, cEaveY - cRoofH * 0.98, cx, cEaveY - cRoofH);
    ctx.quadraticCurveTo(cx + chw * 0.85, cEaveY - cRoofH * 0.98, cx + chw * 1.04, cEaveY + cRoofH * 0.08);
    ctx.quadraticCurveTo(cx, cEaveY + cRoofH * 0.24, cx - chw * 1.04, cEaveY + cRoofH * 0.08);
    ctx.closePath();
    ctx.fillStyle = P.thatchWash;
    ctx.fill();
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = lw;
    ctx.stroke();

    // Delicate straw weave hatch ticks + braided ridge (용마름)
    if (cw >= 10) {
      ctx.strokeStyle = P.inkSoft;
      ctx.lineWidth = Math.max(0.36, lw * 0.56);
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const sx = cx + i * chw * 0.30;
        ctx.moveTo(sx * 0.85 + cx * 0.15, cEaveY - cRoofH * 0.65);
        ctx.lineTo(sx, cEaveY + cRoofH * 0.08);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = lw * 0.95;
    ctx.beginPath();
    ctx.moveTo(cx - chw * 0.38, cEaveY - cRoofH * 0.90);
    ctx.quadraticCurveTo(cx, cEaveY - cRoofH * 1.02, cx + chw * 0.38, cEaveY - cRoofH * 0.90);
    ctx.stroke();
  };

  drawSingle(x, baseY, w, h);
  if (shape === 'L' && w >= 10) {
    drawSingle(x - hw * 0.42, baseY + wallH * 0.55, w * 0.58, h * 0.68);
  }
  ctx.restore();
}

// Oblique Taiga Notched-Log Cabin (올라 임부 통나무 귀틀집!)
function _cpObliqueLogCabin(ctx, x, y, w, h, P, seed = 1) {
  const hw = w * 0.5;
  const wallH = Math.max(2.4, h * 0.44);
  const roofH = Math.max(3.0, h * 0.56);
  const baseY = y + h * 0.36;
  const eaveY = baseY - wallH;
  const lw = Math.max(0.60, Math.min(1.2, w * 0.044));

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';

  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.07, baseY + wallH * 0.12, hw * 0.94, Math.max(1.8, wallH * 0.4), 0, 0, Math.PI * 2);
  ctx.fill();

  // Horizontal stacked timber logs with crossed corner ends (귀틀 맞춤)
  ctx.fillStyle = P.woodWash;
  ctx.fillRect(x - hw * 0.78, eaveY, hw * 1.56, wallH);
  ctx.strokeStyle = P.inkMid;
  ctx.lineWidth = Math.max(0.45, lw * 0.75);
  const logs = Math.max(3, Math.min(5, Math.round(wallH / 2.2)));
  ctx.beginPath();
  for (let i = 0; i <= logs; i++) {
    const ly = eaveY + (wallH * i) / logs;
    ctx.moveTo(x - hw * 0.88, ly);
    ctx.lineTo(x + hw * 0.88, ly);
  }
  ctx.moveTo(x - hw * 0.78, eaveY); ctx.lineTo(x - hw * 0.78, baseY);
  ctx.moveTo(x + hw * 0.78, eaveY); ctx.lineTo(x + hw * 0.78, baseY);
  ctx.stroke();

  // Steep bark/plank gable roof (너와지붕)
  ctx.beginPath();
  ctx.moveTo(x - hw * 1.05, eaveY + roofH * 0.10);
  ctx.lineTo(x - hw * 0.56, eaveY - roofH);
  ctx.lineTo(x + hw * 0.56, eaveY - roofH);
  ctx.lineTo(x + hw * 1.05, eaveY + roofH * 0.10);
  ctx.closePath();
  ctx.fillStyle = P.wallFace;
  ctx.fill();
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = lw;
  ctx.stroke();

  // Rising thin chimney woodsmoke wisp
  if (w >= 11 && hash2(seed, 5, 2) > 0.42) {
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.5, lw * 0.65);
    ctx.beginPath();
    ctx.moveTo(x + hw * 0.32, eaveY - roofH * 0.92);
    ctx.bezierCurveTo(x + hw * 0.52, eaveY - roofH * 1.55, x + hw * 0.10, eaveY - roofH * 2.1, x + hw * 0.42, eaveY - roofH * 2.65);
    ctx.stroke();
  }
  ctx.restore();
}

// Oblique 2.5D Domed Steppe Felt Yurt (사르탄 제부 게르 + 말꼬리 둑기!)
function _cpObliqueYurt(ctx, x, y, r, P, chief = false, seed = 1) {
  const rx = r * 1.08;
  const wallH = Math.max(2.0, r * 0.54);
  const domeH = Math.max(2.6, r * 0.74);
  const baseY = y + r * 0.35;
  const eaveY = baseY - wallH;
  const lw = Math.max(0.58, Math.min(1.25, r * 0.10));

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';

  // Soft shadow
  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.14, baseY + r * 0.10, rx * 1.02, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cylindrical felt wall body (oblique elevation)
  ctx.fillStyle = P.earthWash;
  ctx.beginPath();
  ctx.moveTo(x - rx, eaveY);
  ctx.lineTo(x - rx, baseY);
  ctx.quadraticCurveTo(x, baseY + r * 0.30, x + rx, baseY);
  ctx.lineTo(x + rx, eaveY);
  ctx.closePath();
  ctx.fill();

  // Conical-domed felt roof
  ctx.beginPath();
  ctx.moveTo(x - rx * 1.04, eaveY + r * 0.04);
  ctx.quadraticCurveTo(x - rx * 0.46, eaveY - domeH * 0.92, x, eaveY - domeH);
  ctx.quadraticCurveTo(x + rx * 0.46, eaveY - domeH * 0.92, x + rx * 1.04, eaveY + r * 0.04);
  ctx.quadraticCurveTo(x, eaveY + r * 0.24, x - rx * 1.04, eaveY + r * 0.04);
  ctx.closePath();
  ctx.fillStyle = chief ? P.wallStone : P.thatchWash;
  ctx.fill();

  // Hand-inked outline & woven felt bands
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - rx, eaveY); ctx.lineTo(x - rx, baseY);
  ctx.quadraticCurveTo(x, baseY + r * 0.30, x + rx, baseY);
  ctx.lineTo(x + rx, eaveY);
  ctx.stroke();

  // Doorway flap
  ctx.fillStyle = P.inkMid;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.20, baseY + r * 0.14);
  ctx.lineTo(x - r * 0.20, baseY - wallH * 0.62);
  ctx.quadraticCurveTo(x, baseY - wallH * 0.88, x + r * 0.20, baseY - wallH * 0.62);
  ctx.lineTo(x + r * 0.20, baseY + r * 0.14);
  ctx.closePath();
  ctx.fill();

  // Top smoke crown (토노) + wisp
  ctx.fillStyle = P.ink;
  ctx.beginPath();
  ctx.ellipse(x, eaveY - domeH * 0.94, Math.max(1.0, r * 0.20), Math.max(0.6, r * 0.09), 0, 0, Math.PI * 2);
  ctx.fill();
  if (chief || (r >= 6 && hash2(seed, 3, 7) > 0.55)) {
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.45, lw * 0.6);
    ctx.beginPath();
    ctx.moveTo(x, eaveY - domeH);
    ctx.bezierCurveTo(x + r * 0.35, eaveY - domeH * 1.6, x - r * 0.25, eaveY - domeH * 2.1, x + r * 0.25, eaveY - domeH * 2.7);
    ctx.stroke();
  }

  // Chief's Horse-tail Standard (말꼬리 둑기)
  if (chief && r >= 6) {
    const px = x + rx * 1.18;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.9, lw * 1.15);
    ctx.beginPath();
    ctx.moveTo(px, baseY);
    ctx.lineTo(px, eaveY - domeH * 1.45);
    ctx.stroke();
    // Flowing ink banner + subtle horse-tail tuft
    ctx.fillStyle = P.inkMid;
    ctx.beginPath();
    ctx.moveTo(px, eaveY - domeH * 1.42);
    ctx.quadraticCurveTo(px + r * 0.62, eaveY - domeH * 1.32, px + r * 0.98, eaveY - domeH * 1.18);
    ctx.quadraticCurveTo(px + r * 0.52, eaveY - domeH * 1.05, px, eaveY - domeH * 1.06);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ============================================================================
// Authentic Sumi-e Ink Trees (ZERO Green Frog-Egg Circles!)
// ============================================================================

function _cpObliqueInkTree(ctx, x, y, r, P, kind = 'pine', seed = 1) {
  if (r < 1.3) return;
  const lean = (hash2(seed, 1, 5) - 0.5) * 0.45;
  const h = r * (kind === 'conifer' ? 2.45 : (kind === 'guardian' ? 2.1 : 1.95));
  const lw = Math.max(0.55, Math.min(1.5, r * 0.14));

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';

  // Soft ink ground shadow
  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.18, y + r * 0.10, r * 0.72, r * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  if (kind === 'conifer') {
    // Tall Taiga spruce / Korean fir (침엽수 — stacked downward-sweeping brush needles!)
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.65, lw * 0.92);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * r * 0.5, y - h * 0.5, x + lean * r * 0.4, y - h);
    ctx.stroke();

    const tiers = r >= 5 ? 5 : 4;
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const ty = y - h * (0.24 + f * 0.70);
      const tx = x + lean * r * 0.4 * f;
      const span = r * (1.02 - f * 0.68);
      ctx.fillStyle = t % 2 === 0 ? P.pineWash : P.pineDark;
      ctx.beginPath();
      ctx.moveTo(tx, ty - h * 0.16);
      ctx.quadraticCurveTo(tx + span * 0.55, ty, tx + span, ty + h * 0.08);
      ctx.quadraticCurveTo(tx, ty + h * 0.03, tx - span, ty + h * 0.08);
      ctx.quadraticCurveTo(tx - span * 0.55, ty, tx, ty - h * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = P.inkMid;
      ctx.lineWidth = Math.max(0.42, lw * 0.55);
      ctx.stroke();
    }
  } else if (kind === 'willow') {
    // Weeping willow (수양버들 — leaning ink trunk + cascading drooping brush strands!)
    const topX = x + lean * r * 1.1;
    const topY = y - h * 0.74;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.75, lw * 1.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * r * 0.8, y - h * 0.42, topX, topY);
    ctx.stroke();

    // Soft pale-olive foliage mist wash
    _cpWashBlob(ctx, topX, topY + r * 0.10, r * 0.96, r * 0.56, P.willowWash, P, seed + 3);

    // Drooping willow tendrils (먹선 수양가지)
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = Math.max(0.40, lw * 0.46);
    const strands = r >= 5 ? 7 : 5;
    ctx.beginPath();
    for (let i = 0; i < strands; i++) {
      const f = (i / Math.max(1, strands - 1)) - 0.5;
      const sx = topX + f * r * 1.45;
      const sy = topY - Math.abs(f) * r * 0.25;
      const drop = r * (0.95 + hash2(seed, i, 9) * 0.55);
      ctx.moveTo(topX, topY - r * 0.15);
      ctx.quadraticCurveTo(sx, sy - r * 0.18, sx + lean * r * 0.25, sy + drop);
    }
    ctx.stroke();
  } else {
    // Classic East Asian Gnarled Ink Pine / Guardian Tree (산수화 소나무 · 태점!)
    const topX = x + lean * r * 0.95;
    const topY = y - h * 0.80;
    const isGuard = kind === 'guardian';
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.75, lw * (isGuard ? 1.35 : 1.05));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - (isGuard ? r * 0.16 : 0), y);
    ctx.bezierCurveTo(
      x - lean * r * 0.55, y - h * 0.34,
      x + lean * r * 1.15, y - h * 0.58,
      topX, topY
    );
    ctx.stroke();

    // Branch arms
    const pads = isGuard ? 5 : 3;
    for (let i = 0; i < pads; i++) {
      const side = i === 0 ? 0 : (i % 2 === 1 ? -1 : 1);
      const px = topX + side * r * (0.48 + hash2(seed, i, 2) * 0.36) * (isGuard ? 1.25 : 1.0);
      const py = topY + (i === 0 ? -r * 0.15 : (0.14 + i * 0.15) * r);
      const pw = r * (isGuard ? 0.78 : 0.62) * (0.85 + hash2(seed, i, 4) * 0.30);
      const ph = pw * 0.40;

      // Branch twig
      if (i > 0) {
        ctx.strokeStyle = P.inkMid;
        ctx.lineWidth = Math.max(0.45, lw * 0.65);
        ctx.beginPath();
        ctx.moveTo(x + (topX - x) * (0.65 - i * 0.08), y - h * (0.58 - i * 0.06));
        ctx.quadraticCurveTo((x + px) * 0.5, py + ph * 0.4, px, py);
        ctx.stroke();
      }

      // Layered flat pine-needle fan pad (소나무 솔잎 뭉치 wash)
      ctx.fillStyle = i % 2 === 0 ? P.pineWash : P.pineDark;
      ctx.beginPath();
      ctx.ellipse(px, py, pw, ph, side * 0.12, 0, Math.PI * 2);
      ctx.fill();

      // Radiating brush pine-needle dashes (솔잎 태점)
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = Math.max(0.42, lw * 0.52);
      ctx.beginPath();
      const needles = isGuard ? 7 : 5;
      for (let n = 0; n < needles; n++) {
        const a = -Math.PI + (n / Math.max(1, needles - 1)) * Math.PI;
        ctx.moveTo(px, py + ph * 0.25);
        ctx.lineTo(px + Math.cos(a) * pw * 1.08, py + Math.sin(a) * ph * 1.25);
      }
      ctx.stroke();

      // Subtle snow frost on upper pine pads in freeze mode
      if (P.freeze && !P.night) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = P.snowCap;
        ctx.lineWidth = Math.max(0.7, lw * 0.72);
        ctx.beginPath();
        ctx.moveTo(px - pw * 0.62, py - ph * 0.42);
        ctx.quadraticCurveTo(px, py - ph * 0.85, px + pw * 0.62, py - ph * 0.42);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

// ============================================================================
// Hand-Brushed Oblique Stone Fortress Walls, Battlements (여장) & Mountain Junbeop
// ============================================================================

// Draw an oblique stone curtain wall with inclined masonry face & ragged battlements (여장)
// Supports layerFilter ('all' | 'rear' | 'front') around splitY for true 2.5D Painter's depth!
function _cpDrawObliqueWallPoly(ctx, pts, u, P, {
  closed = true,
  wallHeight = 0.46,
  seed = 19,
  battlements = true,
  cliffSlopes = false,
  layerFilter = 'all',
  splitY = 0,
} = {}) {
  const wh = Math.max(3.0, u * wallHeight);
  const sub = _cpSubdividePoly(pts, closed, 5);
  const topPts = _cpJitterPts(sub, Math.min(2.2, u * 0.08), seed, closed);
  const botPts = topPts.map(([px, py]) => [px, py + wh]);
  const segCount = closed ? topPts.length : topPts.length - 1;

  const segPass = (i) => {
    if (layerFilter === 'all') return true;
    const a = topPts[i];
    const b = topPts[(i + 1) % topPts.length];
    const midY = (a[1] + b[1]) * 0.5;
    return layerFilter === 'rear' ? (midY <= splitY) : (midY > splitY);
  };

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';

  // Optional mountain-fortress cliff Junbeop strokes (피마준/부벽준) descending below the outer stone wall
  if (cliffSlopes) {
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.65, u * 0.048);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < segCount; i += 2) {
      if (!segPass(i)) continue;
      const [bx, by] = botPts[i];
      const next = botPts[(i + 1) % botPts.length];
      const tx = next[0] - bx, ty = next[1] - by;
      const len = Math.hypot(tx, ty) || 1;
      const nx = ty / len, ny = -tx / len;
      const drop = u * (0.55 + hash2(i, seed, 31) * 0.72);
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(
        bx + nx * drop * 0.55,
        by + Math.max(0.15, ny * 0.55 + 0.45) * drop,
        bx + nx * drop * 0.92,
        by + Math.max(0.28, ny * 0.65 + 0.62) * drop
      );
    }
    ctx.stroke();
  }

  for (let i = 0; i < segCount; i++) {
    if (!segPass(i)) continue;
    const a = topPts[i];
    const b = topPts[(i + 1) % topPts.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.25) continue;

    // For nearly vertical East/West wall segments, extrude oblique side thickness horizontally
    // so side curtain walls & canyon gates look like solid stone ramparts rather than thin dark wires!
    const isVert = Math.abs(dx) < Math.abs(dy) * 0.42;
    const sideDir = dy >= 0 ? -1 : 1; // CW polygon: right side goes down (extrude inward-left), left side goes up (extrude inward-right)
    const ox = isVert ? sideDir * wh * 0.56 : 0;
    const oy = isVert ? wh * 0.22 : wh;
    const aBot = [a[0] + ox, a[1] + oy];
    const bBot = [b[0] + ox, b[1] + oy];

    ctx.fillStyle = (dx > 0 || (isVert && dy > 0)) ? P.wallFace : P.wallStone;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(bBot[0], bBot[1]);
    ctx.lineTo(aBot[0], aBot[1]);
    ctx.closePath();
    ctx.fill();

    // Stone masonry courses & vertical joints (성돌 결)
    if (segLen >= 7 && u >= 5.5) {
      ctx.strokeStyle = P.inkSoft;
      ctx.lineWidth = Math.max(0.42, u * 0.028);
      ctx.beginPath();
      ctx.moveTo((a[0] + aBot[0]) * 0.5, (a[1] + aBot[1]) * 0.5);
      ctx.lineTo((b[0] + bBot[0]) * 0.5, (b[1] + bBot[1]) * 0.5);
      const stones = Math.max(2, Math.floor(segLen / Math.max(5.5, u * 0.34)));
      for (let s = 1; s < stones; s++) {
        const f = s / stones;
        const sx = a[0] + dx * f;
        const sy = a[1] + dy * f;
        const stOff = (s % 2 === 0) ? 0 : 0.45;
        ctx.moveTo(sx + ox * stOff, sy + oy * stOff);
        ctx.lineTo(sx + ox * (stOff + 0.48), sy + oy * (stOff + 0.48));
      }
      ctx.stroke();
    }

    // Crisp hand-brushed upper parapet & base sill per segment
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(1.0, u * 0.068);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    ctx.stroke();

    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = Math.max(0.75, u * 0.048);
    ctx.beginPath();
    ctx.moveTo(aBot[0], aBot[1]); ctx.lineTo(bBot[0], bBot[1]);
    ctx.stroke();

    // Ragged East Asian merlons / battlements (여장 · 성가퀴) along horizontal/angled ramparts
    if (battlements && u >= 4.5 && !isVert) {
      const merlonH = Math.max(1.4, wh * 0.30);
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = Math.max(0.65, u * 0.045);
      const count = Math.max(1, Math.floor(segLen / Math.max(4.8, u * 0.30)));
      ctx.beginPath();
      for (let m = 0; m < count; m++) {
        const f0 = (m + 0.16) / count;
        const f1 = (m + 0.66) / count;
        const x0 = a[0] + dx * f0, y0 = a[1] + dy * f0;
        const x1 = a[0] + dx * f1, y1 = a[1] + dy * f1;
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0, y0 - merlonH);
        ctx.lineTo(x1, y1 - merlonH);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Draw oblique vertical sharpened-log timber palisade (목책 — authentic taiga/frontier fort!)
function _cpDrawObliquePalisade(ctx, pts, u, P, { closed = true, seed = 41 } = {}) {
  const sub = _cpSubdividePoly(pts, closed, 4);
  const jPts = _cpJitterPts(sub, Math.min(2.4, u * 0.09), seed, closed);
  const logH = Math.max(3.2, u * 0.42);
  const segCount = closed ? jPts.length : jPts.length - 1;

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  ctx.lineCap = 'round';

  // Soft ground shadow band
  ctx.strokeStyle = P.shadow;
  ctx.lineWidth = Math.max(2.2, u * 0.24);
  ctx.beginPath();
  jPts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px + 1, py + 1.5) : ctx.lineTo(px + 1, py + 1.5)));
  if (closed) ctx.closePath();
  ctx.stroke();

  // Individual sharpened timber stakes along the perimeter
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = Math.max(0.85, u * 0.056);
  ctx.beginPath();
  for (let i = 0; i < segCount; i++) {
    const a = jPts[i];
    const b = jPts[(i + 1) % jPts.length];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const stakes = Math.max(2, Math.floor(segLen / Math.max(3.0, u * 0.19)));
    for (let s = 0; s < stakes; s++) {
      const f = s / stakes;
      const sx = a[0] + (b[0] - a[0]) * f;
      const sy = a[1] + (b[1] - a[1]) * f;
      const hVar = logH * (0.86 + hash2(i * 17 + s, seed, 2) * 0.28);
      ctx.moveTo(sx, sy + logH * 0.18);
      ctx.lineTo(sx + (hash2(i * 17 + s, seed, 5) - 0.5) * 0.7, sy - hVar);
    }
  }
  ctx.stroke();

  // Horizontal lashing rail tying the logs together
  strokeHandInked(ctx, jPts.map(([px, py]) => [px, py - logH * 0.42]), {
    width: Math.max(0.7, u * 0.045), color: P.woodWash, wobble: 0.35, closed, seed: seed + 11, multiply: !P.night, night: P.night,
  });
  ctx.restore();
}

// ============================================================================
// Traditional Shan-Shui Mist-Base Ink Hills (훈염 원산) & Cloud Bands (운무)
// ============================================================================

function _cpDrawMistHill(ctx, rx, ry, rw, rh, u, P, seed) {
  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  // Multi-humped organic ridge crest fading smoothly into Xuan paper at the base (ZERO flat triangle edge!)
  const grad = ctx.createLinearGradient(rx, ry - rh, rx, ry + rh * 0.45);
  grad.addColorStop(0, P.hillWash);
  grad.addColorStop(0.55, P.hillWash.replace(/[\d.]+\)$/, '0.07)'));
  grad.addColorStop(1, 'rgba(84,88,78,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(rx - rw, ry + rh * 0.42);
  ctx.quadraticCurveTo(rx - rw * 0.55, ry - rh * 0.45, rx - rw * 0.18, ry - rh * 0.92);
  ctx.quadraticCurveTo(rx + rw * 0.06, ry - rh * 0.60, rx + rw * 0.30, ry - rh * 0.76);
  ctx.quadraticCurveTo(rx + rw * 0.68, ry - rh * 0.25, rx + rw, ry + rh * 0.42);
  ctx.closePath();
  ctx.fill();

  // Expressive dry-brush ridge crest stroke + subtle interior Pimajun (피마준) slope strokes
  strokeBrushLine(ctx, [
    [rx - rw * 0.84, ry + rh * 0.12],
    [rx - rw * 0.44, ry - rh * 0.36],
    [rx - rw * 0.18, ry - rh * 0.88],
    [rx + rw * 0.08, ry - rh * 0.60],
    [rx + rw * 0.30, ry - rh * 0.72],
    [rx + rw * 0.82, ry + rh * 0.12],
  ], { width: Math.max(0.8, u * 0.062), color: P.inkSoft, wobble: 0.65, taper: true, seed: seed + 3, multiply: !P.night, night: P.night });

  ctx.strokeStyle = P.inkFaint;
  ctx.lineWidth = Math.max(0.55, u * 0.036);
  ctx.beginPath();
  for (let s = -2; s <= 2; s++) {
    const sx = rx + s * rw * 0.22;
    const sy = ry - rh * (0.58 - Math.abs(s) * 0.16);
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + s * rw * 0.08, sy + rh * 0.35, sx + s * rw * 0.16, sy + rh * 0.62);
  }
  ctx.stroke();
  ctx.restore();
}

function _cpDrawScrollMistFrame(ctx, cx, cy, hw, hh, u, P, seed, { isMountain = false, isNomad = false, isPort = false } = {}) {
  const rng = makeRng(seed + 909);

  // 1. Mist-faded distant mountain ink ridges framing the settlement (ZERO flat bottoms!)
  const ridgeCount = isMountain ? 5 : (isNomad ? 2 : 3);
  for (let i = 0; i < ridgeCount; i++) {
    const ang = isMountain
      ? (i / ridgeCount) * Math.PI * 2 + 0.35
      : (-Math.PI * 0.85 + i * Math.PI * 0.42 + (rng() - 0.5) * 0.18);
    if (isPort && Math.sin(ang) > 0.12) continue;
    const dist = Math.max(hw, hh) * (1.36 + rng() * 0.26);
    const rx = cx + Math.cos(ang) * dist;
    const ry = cy + Math.sin(ang) * dist * 0.86;
    const rw = u * (2.8 + rng() * 2.1);
    const rh = u * (isMountain ? (1.15 + rng() * 0.85) : (0.62 + rng() * 0.46));
    _cpDrawMistHill(ctx, rx, ry, rw, rh, u, P, seed + i * 17);
  }

  // 2. Feathery horizontal shan-shui cloud wisps (전통 산수화 운무 띠) framing the outer edges
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  const mistBands = [
    { x: cx - hw * 1.18, y: cy - hh * 1.05, w: hw * 1.12, h: u * 1.18 },
    { x: cx + hw * 1.12, y: cy - hh * 0.94, w: hw * 1.08, h: u * 1.08 },
    { x: cx - hw * 1.20, y: cy + hh * 1.08, w: hw * 1.16, h: u * 1.12 },
    { x: cx + hw * 1.14, y: cy + hh * 1.04, w: hw * 1.12, h: u * 1.16 },
  ];
  for (let i = 0; i < mistBands.length; i++) {
    const m = mistBands[i];
    if (isPort && m.y > cy + hh * 0.45) continue;
    const grad = ctx.createRadialGradient(m.x, m.y, m.h * 0.12, m.x, m.y, m.w * 0.84);
    grad.addColorStop(0, P.mistCol);
    grad.addColorStop(0.55, P.mistCol.replace(/[\d.]+\)$/, '0.22)'));
    grad.addColorStop(1, 'rgba(243,235,218,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(m.x, m.y, m.w * 0.86, m.h * 0.74, (i % 2 === 0 ? -0.05 : 0.05), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ============================================================================
// Zero-Box Living District Scene Vignettes (Actual Palaces, Drill Yards, Canals!)
// ============================================================================

function _cpClassifyDistrictScene(d, layout) {
  const k = String(d.kind || '').toLowerCase();
  const nm = String(d.name || '');
  if (layout.isNomad && k === 'palace') return 'nomad_chief';
  if (nm.includes('수로') || nm.includes('둔전') || nm.includes('내천') || nm.includes('삼교')) return 'canal_dunjeon';
  if (nm.includes('조선소') || nm.includes('부두') || nm.includes('선착장') || k === 'port') return 'wharf_shipyard';
  if (nm.includes('염전') || k === 'saltpan') return 'saltpan';
  if (nm.includes('갱도') || nm.includes('갱구') || k === 'mine') return 'mine_adit';
  if (nm.includes('가마') || nm.includes('제련') || nm.includes('공방') || nm.includes('채석') || k === 'kiln' || k === 'craft') return 'craft_kiln';
  if (nm.includes('물레방아') || k === 'watermill') return 'watermill';
  if (nm.includes('연병장') || nm.includes('병영') || nm.includes('봉수') || nm.includes('검문') || nm.includes('옹성') || nm.includes('목책') || k === 'military' || k === 'barracks') return 'military_drill';
  if (nm.includes('마구') || nm.includes('방목') || nm.includes('우리') || k === 'paddock') return 'paddock_stable';
  if (nm.includes('군량') || nm.includes('창고') || nm.includes('은고') || nm.includes('곡창') || nm.includes('집하') || nm.includes('무기고') || nm.includes('건조') || nm.includes('타작') || k === 'warehouse') return 'granary_depot';
  if (nm.includes('장시') || nm.includes('시전') || nm.includes('장터') || nm.includes('상단') || nm.includes('객주') || k === 'market') return 'market_guild';
  if (k === 'palace' || nm.includes('관아') || nm.includes('총병부') || nm.includes('황궁') || nm.includes('도독부') || nm.includes('감찰청') || nm.includes('지휘부') || nm.includes('본영')) return 'palace_hq';
  if (k === 'diplomacy' || nm.includes('사절관') || nm.includes('서당')) return 'courtyard_hall';
  if (k === 'oasis' || nm.includes('샘터')) return 'oasis_spring';
  if (k === 'plaza' || nm.includes('우물') || nm.includes('당산')) return 'village_plaza';
  return 'open_ward';
}

// Draw authentic living architecture & landscape INSIDE a district footprint — ZERO rectangular box!
function _cpDrawDistrictScene(ctx, d, toS, u, P, layout, place, seed) {
  const [dx, dy] = toS(d.rx, d.ry);
  const dw = d.rw * u;
  const dh = d.rh * u;
  const scene = _cpClassifyDistrictScene(d, layout);
  const isTaiga = place.zone === 'B';

  if (scene === 'nomad_chief') {
    _cpWashBlob(ctx, dx, dy + dh * 0.05, dw * 0.48, dh * 0.42, P.earthWash, P, seed + 1);
    return;
  }

  if (scene === 'palace_hq') {
    // Traditional yamen / palace precinct (shifted gently north so label rests cleanly in front courtyard!)
    _cpWashBlob(ctx, dx, dy - dh * 0.04, dw * 0.46, dh * 0.38, P.earthWash, P, seed + 2);
    // Crisp hand-inked stone compound wall (담장) with open south gate approach (NOT a squiggly loop!)
    const px = dw * 0.44, pyTop = dy - dh * 0.42, pyBot = dy + dh * 0.22;
    const gap = dw * 0.16;
    const wallSegs = [
      [[dx - gap, pyBot], [dx - px, pyBot], [dx - px, pyTop], [dx + px, pyTop], [dx + px, pyBot], [dx + gap, pyBot]],
    ];
    for (const seg of wallSegs) {
      strokeHandInked(ctx, _cpSubdividePoly(seg, false, 6), {
        width: Math.max(0.75, u * 0.048), color: P.inkMid, wobble: 0.24, closed: false, seed: seed + 5, multiply: !P.night, night: P.night,
      });
    }
    // Painter's order North -> South (compact vertical composition leaving bottom 28% clean for calligraphy!)
    if (isTaiga) {
      _cpObliqueLogCabin(ctx, dx, dy - dh * 0.18, dw * 0.48, dh * 0.38, P, seed + 7);
    } else {
      _cpObliqueTileBuilding(ctx, dx, dy - dh * 0.22, dw * 0.50, dh * 0.40, P, { doubleTier: true, darkRoof: true, plinth: true, seed: seed + 7 });
      _cpObliqueTileBuilding(ctx, dx - dw * 0.29, dy - dh * 0.02, dw * 0.22, dh * 0.22, P, { gable: true, seed: seed + 11 });
      _cpObliqueTileBuilding(ctx, dx + dw * 0.29, dy - dh * 0.02, dw * 0.22, dh * 0.22, P, { gable: true, seed: seed + 13 });
    }
    // Twin courtyard pines
    _cpObliqueInkTree(ctx, dx - dw * 0.30, dy - dh * 0.24, Math.max(3.0, u * 0.20), P, isTaiga ? 'conifer' : 'pine', seed + 17);
    _cpObliqueInkTree(ctx, dx + dw * 0.30, dy - dh * 0.24, Math.max(3.0, u * 0.20), P, isTaiga ? 'conifer' : 'pine', seed + 19);
    // Front ceremonial gatehouse (삼문) cleanly above the label band
    _cpObliqueTileBuilding(ctx, dx, dy + dh * 0.18, dw * 0.28, dh * 0.20, P, { darkRoof: true, seed: seed + 23 });
  } else if (scene === 'courtyard_hall') {
    _cpWashBlob(ctx, dx, dy - dh * 0.04, dw * 0.44, dh * 0.38, P.earthWash, P, seed + 3);
    _cpObliqueCourtyard(ctx, dx, dy - dh * 0.10, dw * 0.64, dh * 0.56, P, { shape: 'U', hasTree: true, seed: seed + 9 });
    _cpObliqueInkTree(ctx, dx + dw * 0.32, dy + dh * 0.06, Math.max(3.2, u * 0.22), P, 'willow', seed + 15);
  } else if (scene === 'granary_depot') {
    // Open stone-plinth granary / silver vault / salt storehouse precinct (ZERO surrounding box!)
    _cpWashBlob(ctx, dx, dy - dh * 0.02, dw * 0.46, dh * 0.38, P.earthWash, P, seed + 4);
    // Short stone rear retaining wall only (open front loading yard!)
    strokeHandInked(ctx, _cpSubdividePoly([[dx - dw * 0.42, dy - dh * 0.36], [dx + dw * 0.42, dy - dh * 0.36]], false, 5), {
      width: Math.max(0.65, u * 0.042), color: P.inkSoft, wobble: 0.25, closed: false, seed: seed + 6, multiply: !P.night, night: P.night,
    });
    _cpObliqueTileBuilding(ctx, dx - dw * 0.21, dy - dh * 0.18, dw * 0.36, dh * 0.34, P, { darkRoof: true, plinth: true, seed: seed + 11 });
    _cpObliqueTileBuilding(ctx, dx + dw * 0.21, dy - dh * 0.18, dw * 0.36, dh * 0.34, P, { darkRoof: true, plinth: true, seed: seed + 15 });
    // Stacked grain-sack / salt-bale ink dabs in the front loading yard
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = P.thatchWash;
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = Math.max(0.45, u * 0.032);
    for (let i = 0; i < 4; i++) {
      const sx = dx - dw * 0.24 + i * dw * 0.16;
      const sy = dy + dh * 0.10 + (i % 2) * dh * 0.05;
      ctx.beginPath();
      ctx.ellipse(sx, sy, Math.max(2.0, u * 0.11), Math.max(1.2, u * 0.065), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  } else if (scene === 'military_drill') {
    // Open packed-earth drill ground (연병장): ochre earth wash, wooden command pavilion (장대),
    // fluttering military banners, flanking barracks & wooden archery butts!
    _cpWashBlob(ctx, dx, dy - dh * 0.02, dw * 0.48, dh * 0.40, P.earthWash, P, seed + 8);
    // Northern command stand (장대) + flanking barracks
    _cpObliqueTileBuilding(ctx, dx, dy - dh * 0.26, dw * 0.28, dh * 0.28, P, { darkRoof: true, plinth: true, seed: seed + 12 });
    _cpObliqueTileBuilding(ctx, dx - dw * 0.32, dy - dh * 0.18, dw * 0.21, dh * 0.22, P, { gable: true, seed: seed + 14 });
    _cpObliqueTileBuilding(ctx, dx + dw * 0.32, dy - dh * 0.18, dw * 0.21, dh * 0.22, P, { gable: true, seed: seed + 16 });

    // Tall banner poles & wooden archery butts/stakes (군기 · 과녁 말뚝)
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    const poleH = Math.max(5.5, u * 0.42);
    for (const fx of [-0.26, 0.26]) {
      const bx = dx + dw * fx;
      const by = dy + dh * 0.04;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = Math.max(0.7, u * 0.045);
      ctx.beginPath();
      ctx.moveTo(bx, by); ctx.lineTo(bx, by - poleH);
      ctx.stroke();
      ctx.fillStyle = P.inkMid;
      ctx.beginPath();
      ctx.moveTo(bx, by - poleH);
      ctx.lineTo(bx + poleH * 0.56, by - poleH * 0.80);
      ctx.lineTo(bx, by - poleH * 0.60);
      ctx.closePath();
      ctx.fill();
    }
    // Delicate vertical wooden training butts (과녁판) along earth yard
    ctx.strokeStyle = P.inkMid;
    ctx.fillStyle = P.woodWash;
    ctx.lineWidth = Math.max(0.5, u * 0.032);
    const bh = Math.max(2.6, u * 0.16), bw = Math.max(1.8, u * 0.11);
    for (let t = -2; t <= 2; t++) {
      const tx = dx + t * dw * 0.13;
      const ty = dy + dh * 0.16;
      ctx.fillRect(tx - bw * 0.5, ty - bh, bw, bh * 0.72);
      ctx.strokeRect(tx - bw * 0.5, ty - bh, bw, bh * 0.72);
      ctx.beginPath();
      ctx.moveTo(tx, ty - bh * 0.28); ctx.lineTo(tx, ty + bh * 0.18);
      ctx.stroke();
    }
    ctx.restore();
  } else if (scene === 'market_guild') {
    // Bustling merchant guild & market square: 객주 halls + rows of pitched cloth awnings (차일)
    _cpWashBlob(ctx, dx, dy - dh * 0.02, dw * 0.48, dh * 0.40, P.earthWash, P, seed + 10);
    _cpObliqueTileBuilding(ctx, dx - dw * 0.22, dy - dh * 0.25, dw * 0.34, dh * 0.28, P, { seed: seed + 18 });
    _cpObliqueTileBuilding(ctx, dx + dw * 0.22, dy - dh * 0.25, dw * 0.34, dh * 0.28, P, { seed: seed + 22 });

    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    const cols = Math.max(3, Math.min(6, Math.round(dw / Math.max(12, u * 0.68))));
    for (let r = 0; r < 2; r++) {
      const sy = dy + dh * (-0.06 + r * 0.18);
      for (let c = 0; c < cols; c++) {
        const sx = dx - dw * 0.36 + (dw * 0.72 * (c + 0.5)) / cols;
        const sw = (dw * 0.58) / cols;
        const sh = Math.max(3.2, u * 0.19);
        ctx.strokeStyle = P.inkSoft;
        ctx.lineWidth = Math.max(0.45, u * 0.03);
        ctx.beginPath();
        ctx.moveTo(sx - sw * 0.42, sy); ctx.lineTo(sx - sw * 0.42, sy + sh * 0.65);
        ctx.moveTo(sx + sw * 0.42, sy); ctx.lineTo(sx + sw * 0.42, sy + sh * 0.65);
        ctx.stroke();
        ctx.fillStyle = (c + r) % 2 === 0 ? P.thatchWash : P.wallStone;
        ctx.strokeStyle = P.ink;
        ctx.lineWidth = Math.max(0.55, u * 0.036);
        ctx.beginPath();
        ctx.moveTo(sx - sw * 0.52, sy + sh * 0.12);
        ctx.lineTo(sx - sw * 0.38, sy - sh * 0.52);
        ctx.lineTo(sx + sw * 0.38, sy - sh * 0.52);
        ctx.lineTo(sx + sw * 0.52, sy + sh * 0.12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  } else if (scene === 'canal_dunjeon') {
    // Living irrigation canal & terraced rice ridges (둔전 수로 / 내천 나루)!
    const streamPts = [
      [dx - dw * 0.52, dy - dh * 0.34],
      [dx - dw * 0.16, dy - dh * 0.06],
      [dx + dw * 0.18, dy + dh * 0.10],
      [dx + dw * 0.52, dy + dh * 0.32],
    ];
    _cpWatercolorStream(ctx, streamPts, Math.max(4.5, u * 0.42), P, { seed: seed + 31 });

    // Curved hand-inked dunjeon paddy terraces flanking the canal (논이랑)
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = P.farmWash;
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.45, u * 0.03);
    for (const [fx, fy] of [[-0.26, 0.18], [0.24, -0.18]]) {
      const cx0 = dx + dw * fx, cy0 = dy + dh * fy;
      const rw = dw * 0.34, rh = dh * 0.24;
      ctx.beginPath();
      ctx.moveTo(cx0 - rw * 0.5, cy0 - rh * 0.4);
      ctx.quadraticCurveTo(cx0, cy0 - rh * 0.6, cx0 + rw * 0.5, cy0 - rh * 0.35);
      ctx.lineTo(cx0 + rw * 0.48, cy0 + rh * 0.42);
      ctx.quadraticCurveTo(cx0, cy0 + rh * 0.25, cx0 - rw * 0.48, cy0 + rh * 0.40);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx0 - rw * 0.45, cy0); ctx.quadraticCurveTo(cx0, cy0 - rh * 0.15, cx0 + rw * 0.45, cy0);
      ctx.stroke();
    }
    ctx.restore();

    // Small arched wooden footbridge over the irrigation channel + field hut
    const bx = dx, by = dy + dh * 0.02;
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.9, u * 0.065);
    ctx.beginPath();
    ctx.moveTo(bx - u * 0.26, by + u * 0.18);
    ctx.quadraticCurveTo(bx, by - u * 0.16, bx + u * 0.26, by - u * 0.18);
    ctx.stroke();
    ctx.restore();
    _cpObliqueThatchHouse(ctx, dx - dw * 0.28, dy - dh * 0.22, Math.max(9, u * 0.62), Math.max(7, u * 0.46), P, { seed: seed + 37 });
    _cpObliqueInkTree(ctx, dx + dw * 0.32, dy + dh * 0.16, Math.max(3.4, u * 0.24), P, 'willow', seed + 39);
  } else if (scene === 'wharf_shipyard') {
    // Stone riverfront embankment, wooden jetties & moored hull silhouettes
    strokeHandInked(ctx, [
      [dx - dw * 0.48, dy - dh * 0.10],
      [dx, dy - dh * 0.04],
      [dx + dw * 0.48, dy - dh * 0.12],
    ], { width: Math.max(1.4, u * 0.10), color: P.ink, wobble: 0.45, seed: seed + 41, multiply: !P.night, night: P.night });
    _cpObliqueTileBuilding(ctx, dx - dw * 0.24, dy - dh * 0.28, dw * 0.32, dh * 0.30, P, { gable: true, seed: seed + 43 });
    _cpObliqueTileBuilding(ctx, dx + dw * 0.24, dy - dh * 0.28, dw * 0.30, dh * 0.28, P, { gable: true, seed: seed + 47 });
    // Timber jetties extending into water
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = P.woodWash;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.65, u * 0.045);
    for (const jx of [-0.26, 0.24]) {
      const px = dx + dw * jx;
      ctx.fillRect(px - u * 0.14, dy - dh * 0.06, u * 0.28, dh * 0.42);
      ctx.strokeRect(px - u * 0.14, dy - dh * 0.06, u * 0.28, dh * 0.42);
    }
    ctx.restore();
  } else if (scene === 'paddock_stable') {
    _cpWashBlob(ctx, dx, dy + dh * 0.05, dw * 0.46, dh * 0.40, P.earthWash, P, seed + 51);
    const fencePts = [
      [dx - dw * 0.42, dy - dh * 0.32], [dx + dw * 0.42, dy - dh * 0.32],
      [dx + dw * 0.42, dy + dh * 0.34], [dx - dw * 0.42, dy + dh * 0.34],
    ];
    strokeHandInked(ctx, _cpSubdividePoly(fencePts, true, 3), {
      width: Math.max(0.75, u * 0.05), color: P.inkMid, wobble: 0.55, closed: true, seed: seed + 53, multiply: !P.night, night: P.night,
    });
    _cpObliqueTileBuilding(ctx, dx, dy - dh * 0.24, dw * 0.62, dh * 0.28, P, { gable: true, seed: seed + 55 });
    // Grazing horses ink dabs
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = P.inkMid;
    const rng = makeRng(seed + 59);
    for (let i = 0; i < 6; i++) {
      const hx = dx + (rng() - 0.5) * dw * 0.56;
      const hy = dy + dh * (0.04 + rng() * 0.22);
      ctx.beginPath();
      ctx.ellipse(hx, hy, Math.max(1.2, u * 0.085), Math.max(0.65, u * 0.045), (rng() - 0.5) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (scene === 'craft_kiln' || scene === 'mine_adit') {
    _cpWashBlob(ctx, dx, dy, dw * 0.44, dh * 0.40, P.earthWash, P, seed + 61);
    if (scene === 'mine_adit') {
      // Rocky cliff brow & timber-framed mine adit portal
      strokeBrushLine(ctx, [
        [dx - dw * 0.46, dy - dh * 0.14],
        [dx - dw * 0.12, dy - dh * 0.38],
        [dx + dw * 0.22, dy - dh * 0.32],
        [dx + dw * 0.48, dy - dh * 0.10],
      ], { width: Math.max(1.4, u * 0.11), color: P.ink, wobble: 0.75, taper: true, seed: seed + 63, multiply: !P.night, night: P.night });
      ctx.save();
      if (!P.night) ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = P.ink;
      ctx.beginPath();
      ctx.arc(dx, dy - dh * 0.06, Math.max(3.4, u * 0.26), Math.PI, 0);
      ctx.lineTo(dx + Math.max(3.4, u * 0.26), dy + dh * 0.08);
      ctx.lineTo(dx - Math.max(3.4, u * 0.26), dy + dh * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      // Climbing kiln dome (등요) / forge pavilion with curling ink smoke wisps
      _cpObliqueTileBuilding(ctx, dx - dw * 0.16, dy - dh * 0.08, dw * 0.38, dh * 0.34, P, { gable: true, darkRoof: true, seed: seed + 67 });
      ctx.save();
      if (!P.night) ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = P.wallFace;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = Math.max(0.75, u * 0.05);
      ctx.beginPath();
      ctx.ellipse(dx + dw * 0.20, dy - dh * 0.06, dw * 0.18, dh * 0.16, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Rising delicate smoke curls
      ctx.strokeStyle = P.inkSoft;
      ctx.lineWidth = Math.max(0.6, u * 0.045);
      for (const ox of [-0.14, 0.22]) {
        const sx = dx + dw * ox;
        const sy = dy - dh * 0.22;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(sx + u * 0.25, sy - u * 0.36, sx - u * 0.15, sy - u * 0.62, sx + u * 0.28, sy - u * 0.92);
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (scene === 'watermill') {
    _cpObliqueThatchHouse(ctx, dx - dw * 0.10, dy - dh * 0.06, dw * 0.44, dh * 0.38, P, { seed: seed + 71 });
    // Rotating timber waterwheel beside the hut
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    const wr = Math.max(3.5, u * 0.30);
    const wx = dx + dw * 0.22, wy = dy + dh * 0.04;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.85, u * 0.06);
    ctx.beginPath();
    ctx.arc(wx, wy, wr, 0, Math.PI * 2);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + Math.cos(a) * wr * 1.15, wy + Math.sin(a) * wr * 1.15);
    }
    ctx.stroke();
    ctx.restore();
  } else if (scene === 'saltpan') {
    // Hand-inked terraced sea-salt evaporation pans (천일염전)
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    const cols = 4, rows = 3;
    const cellW = (dw * 0.82) / cols, cellH = (dh * 0.66) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = dx - dw * 0.41 + c * cellW;
        const py = dy - dh * 0.33 + r * cellH;
        ctx.fillStyle = (r + c) % 2 === 0 ? P.waterWash : P.earthWash;
        ctx.fillRect(px + 1, py + 1, cellW - 2, cellH - 2);
        ctx.strokeStyle = P.inkSoft;
        ctx.lineWidth = Math.max(0.45, u * 0.032);
        ctx.strokeRect(px + 1, py + 1, cellW - 2, cellH - 2);
      }
    }
    ctx.restore();
  } else if (scene === 'oasis_spring') {
    _cpWashBlob(ctx, dx, dy - dh * 0.04, dw * 0.36, dh * 0.28, P.waterWash, P, seed + 77);
    _cpObliqueInkTree(ctx, dx - dw * 0.24, dy - dh * 0.14, Math.max(3.4, u * 0.26), P, 'willow', seed + 79);
  } else if (scene === 'village_plaza') {
    _cpWashBlob(ctx, dx, dy, dw * 0.40, dh * 0.34, P.earthWash, P, seed + 81);
    _cpObliqueInkTree(ctx, dx - dw * 0.14, dy - dh * 0.06, Math.max(4.5, u * 0.34), P, 'guardian', seed + 83);
    // Stone village well
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    const wr = Math.max(2.2, u * 0.14);
    ctx.fillStyle = P.waterWash;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.75, u * 0.05);
    ctx.beginPath();
    ctx.ellipse(dx + dw * 0.18, dy + dh * 0.06, wr, wr * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

// ============================================================================
// Deterministic Architectural & Perimeter Layout Synthesizer
// ============================================================================

function _cpMakePerimeterPoly(arch, halfW, halfH, rng) {
  if (arch === 'mountain') {
    // Generous organic ridge-hugging mountain fortress (비정형 포곡식 석성 — encloses all districts!)
    const pts = [];
    const N = 12;
    for (let i = 0; i < N; i++) {
      const a = -Math.PI * 0.5 + (i / N) * Math.PI * 2;
      const lobe = 0.98 + 0.14 * Math.sin(a * 3 + 0.5) + (rng() - 0.5) * 0.10;
      pts.push([Math.cos(a) * halfW * lobe, Math.sin(a) * halfH * lobe]);
    }
    return pts;
  }
  if (arch === 'riverfort') {
    // Semicircular / bow-shaped river-cliff fortress opening onto south quay!
    const pts = [];
    const arcN = 8;
    for (let i = 0; i <= arcN; i++) {
      const a = Math.PI + (i / arcN) * Math.PI; // West -> North -> East
      const rMod = 1.04 + (rng() - 0.5) * 0.06;
      pts.push([Math.cos(a) * halfW * rMod, Math.sin(a) * halfH * rMod + halfH * 0.28]);
    }
    pts.push([halfW * 1.02, halfH * 0.44]);
    pts.push([-halfW * 1.02, halfH * 0.44]);
    return pts;
  }
  // Gently hand-organicized classic East Asian walled rectangle (never rigid CAD!)
  const w = halfW, h = halfH;
  const k = 0.036;
  return [
    [-w * (1 + (rng() - 0.5) * k), -h * (1 + (rng() - 0.5) * k)],
    [0, -h * (1.012 + (rng() - 0.5) * k)],
    [w * (1 + (rng() - 0.5) * k), -h * (1 + (rng() - 0.5) * k)],
    [w * (1.010 + (rng() - 0.5) * k), 0],
    [w * (1 + (rng() - 0.5) * k), h * (1 + (rng() - 0.5) * k)],
    [0, h * (1.012 + (rng() - 0.5) * k)],
    [-w * (1 + (rng() - 0.5) * k), h * (1 + (rng() - 0.5) * k)],
    [-w * (1.010 + (rng() - 0.5) * k), 0],
  ];
}

function _cpPointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const inter = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi);
    if (inter) inside = !inside;
  }
  return inside;
}

function _cpGetLayout(place) {
  const arch = resolveSettlementArchetype(place);
  const districts = getEffectiveDistricts(place);
  const seed = _cpSeed(place);
  const cacheKey = `v6b_${place.id}_${arch}_${seed}_${districts.length}_${place.angle ?? 'n'}`;
  if (_CP_LAYOUT_CACHE.has(cacheKey)) return _CP_LAYOUT_CACHE.get(cacheKey);

  const rng = makeRng(seed);
  const name = String(place.name || '');
  const kind = String(place.kindLabel || '');
  const txt = `${name} ${kind}`;
  const isTaiga = place.zone === 'B';

  const isWalled = ['capital', 'garrison', 'citadel', 'riverfort', 'mountain', 'fort_post'].includes(arch)
    || (arch === 'town' && (txt.includes('현성') || txt.includes('읍')));
  const isGate = arch === 'gate';
  const isPalisade = ['market', 'mine', 'dunjeon'].includes(arch)
    || (arch === 'town' && !isWalled)
    || (arch === 'fort_post' && txt.includes('목책'))
    || (arch === 'relay' && txt.includes('목책'));
  const isBridge = arch === 'bridge_stone' || arch === 'bridge_wood';
  const isPass = arch === 'pass';
  const isNomad = arch === 'nomad';
  const isPort = arch === 'port' || arch === 'confluence';
  const isRelay = arch === 'relay';
  const isVillage = arch === 'village_rural' || arch === 'village_watermill' || arch === 'village_kiln' || arch === 'exile';

  let halfW = 5.2, halfH = 4.5;
  if (arch === 'capital') { halfW = 6.9; halfH = 6.4; }
  else if (arch === 'garrison' || arch === 'confluence') { halfW = 6.0; halfH = 5.4; }
  else if (arch === 'mountain') { halfW = 5.9; halfH = 5.1; }
  else if (arch === 'riverfort') { halfW = 5.8; halfH = 4.9; }
  else if (isGate) { halfW = 5.8; halfH = 6.0; }
  else if (arch === 'town' || arch === 'market') { halfW = 5.2; halfH = 4.6; }
  else if (isRelay) { halfW = 5.2; halfH = 4.2; }
  else if (arch === 'dunjeon') { halfW = 5.0; halfH = 4.4; }
  else if (isPort) { halfW = 5.2; halfH = 4.2; }
  else if (isNomad) { halfW = 5.0; halfH = 4.5; }
  else if (isBridge) { halfW = 5.4; halfH = 3.6; }
  else if (isPass) { halfW = 5.0; halfH = 4.6; }
  else if (isVillage) { halfW = 4.9; halfH = 4.2; }

  const wallPoly = (isWalled || isPalisade) ? _cpMakePerimeterPoly(arch, halfW, halfH, rng) : null;

  // Keep ambient houses out of bespoke landmark vignettes (so palaces/drill yards/canals breathe!)
  const overlapsBespokeDistrict = (x, y, w, h, pad = 0.24) => {
    for (const d of districts) {
      const sc = _cpClassifyDistrictScene(d, { isNomad });
      if (sc === 'open_ward') continue;
      if (Math.abs(x - d.rx) < (w + d.rw) * 0.5 + pad && Math.abs(y - d.ry) < (h + d.rh) * 0.5 + pad) {
        return true;
      }
    }
    return false;
  };

  const houses = [];
  const yurts = [];
  const farms = [];
  const trees = [];
  const boats = [];

  // --- 1. Populate Buildings / Yurts ---
  if (isNomad) {
    yurts.push({ x: 0, y: -1.05, r: 0.72, chief: true, seed: seed + 1 });
    const ringCounts = [8, 14, 18];
    const ringRadii = [1.82, 3.05, 4.25];
    for (let ri = 0; ri < ringCounts.length; ri++) {
      for (let i = 0; i < ringCounts[ri]; i++) {
        const ang = (i / ringCounts[ri]) * Math.PI * 2 + (rng() - 0.5) * 0.26 + ri * 0.35;
        const rad = ringRadii[ri] + (rng() - 0.5) * 0.40;
        const x = Math.cos(ang) * rad;
        const y = Math.sin(ang) * rad * 0.86;
        if (overlapsBespokeDistrict(x, y, 0.65, 0.65, 0.14)) continue;
        if (rng() < 0.16) continue;
        yurts.push({ x, y, r: 0.30 + rng() * 0.18, chief: false, seed: seed + ri * 40 + i });
      }
    }
  } else if (isBridge) {
    const bankXs = [-4.5, -3.7, -2.85, 2.85, 3.7, 4.5];
    for (const bx of bankXs) {
      for (let gy = -2.75; gy <= 2.75; gy += 0.74) {
        if (Math.abs(gy) < 0.72) continue;
        const x = bx + (rng() - 0.5) * 0.32;
        const y = gy + (rng() - 0.5) * 0.28;
        if (overlapsBespokeDistrict(x, y, 0.56, 0.44, 0.14)) continue;
        if (rng() < 0.32) continue;
        houses.push({
          x, y, w: 0.52 + rng() * 0.26, h: 0.38 + rng() * 0.18,
          style: isTaiga ? 'log' : (rng() < 0.62 ? 'thatch' : 'tile'),
          shape: rng() < 0.32 ? 'L' : 'rect',
          yard: rng() < 0.42,
          seed: seed + houses.length * 13,
        });
      }
    }
    for (let i = 0; i < 4; i++) {
      boats.push({
        x: (rng() - 0.5) * 0.90,
        y: (i < 2 ? -1.85 - i * 0.76 : 1.85 + (i - 2) * 0.76),
        ang: Math.PI * 0.5 + (rng() - 0.5) * 0.18,
        len: 0.72 + rng() * 0.24,
      });
    }
  } else if (isPass) {
    const spots = [
      [2.15, 1.45], [2.95, 1.85], [1.75, 2.25], [2.60, 2.50],
      [-1.90, -2.35], [-2.85, -1.10], [2.80, 0.95],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [sx, sy] = spots[i];
      if (overlapsBespokeDistrict(sx, sy, 0.54, 0.42, 0.12)) continue;
      houses.push({
        x: sx, y: sy, w: 0.54 + rng() * 0.24, h: 0.40 + rng() * 0.18,
        style: isTaiga ? 'log' : (i >= 4 ? 'tile' : 'thatch'),
        shape: i === 0 ? 'L' : 'rect',
        yard: i < 4,
        seed: seed + i * 29,
      });
    }
  } else {
    const denseUrban = ['capital', 'garrison', 'citadel', 'riverfort', 'confluence', 'town', 'market'].includes(arch);
    const cell = denseUrban ? 0.72 : (isRelay || arch === 'dunjeon' || isPort ? 0.76 : 0.80);
    const targetCount = arch === 'capital' ? 165
      : (arch === 'garrison' || arch === 'confluence' ? 115
      : (arch === 'town' || arch === 'market' ? 84
      : (isRelay || isPort || arch === 'dunjeon' ? 62 : 48)));

    const thatchProb = isTaiga ? 0.0
      : (arch === 'capital' ? 0.10
      : (arch === 'garrison' || arch === 'citadel' || arch === 'riverfort' ? 0.20
      : (arch === 'town' || arch === 'confluence' ? 0.38
      : (isRelay || isPort || arch === 'market' ? 0.52
      : (arch === 'dunjeon' ? 0.65 : 0.82)))));

    for (let gx = -halfW + 0.68; gx <= halfW - 0.68; gx += cell) {
      for (let gy = -halfH + 0.68; gy <= halfH - 0.68; gy += cell) {
        if (houses.length >= targetCount) break;
        const jit = denseUrban ? 0.24 : 0.32;
        const x = gx + (rng() - 0.5) * jit;
        const y = gy + (rng() - 0.5) * jit;

        if (isRelay) {
          if (Math.abs(y) < 0.68) continue;
          if (Math.abs(x) < 0.42 && Math.abs(y) < 2.1) continue;
        } else if (isPort || arch === 'riverfort') {
          if (y > (arch === 'riverfort' ? 1.55 : 1.32)) continue;
          if (Math.abs(x) < 0.44) continue;
        } else if (arch === 'village_watermill') {
          const dBrook = Math.abs(y - (-0.36 * x + 0.22 + Math.sin(x * 0.48) * 0.22));
          if (dBrook < 0.66) continue;
        } else if (isVillage) {
          const dLane = Math.abs(y - Math.sin(x * 0.55) * 0.45);
          if (dLane < 0.48) continue;
        } else {
          if (Math.abs(x) < 0.48 || Math.abs(y) < 0.48) continue;
          if (arch === 'capital' && Math.abs(x - 2.35) < 0.72) continue;
          if (isGate && (Math.abs(x) < 1.55 || Math.abs(y) > 3.65)) continue;
        }

        if (wallPoly) {
          if (!_cpPointInPoly(x * 1.12, y * 1.12, wallPoly)) continue;
        } else {
          const rn = Math.hypot(x / halfW, y / halfH);
          if (rn > 0.94 + rng() * 0.12) continue;
        }
        if (overlapsBespokeDistrict(x, y, 0.58, 0.48, 0.20)) continue;
        if (rng() < (denseUrban ? 0.20 : 0.28)) continue;

        const style = isTaiga
          ? (rng() < 0.78 ? 'log' : 'tile')
          : (rng() < thatchProb ? 'thatch' : 'tile');

        const w = (0.48 + rng() * 0.36) * (isVillage || isRelay ? 1.08 : 1.0);
        const h = (0.36 + rng() * 0.24) * (isVillage || isRelay ? 1.08 : 1.0);
        let shape = 'rect';
        if (style === 'tile') {
          const rSh = rng();
          if (rSh < (arch === 'capital' ? 0.28 : 0.18)) shape = 'courtyard';
          else if (rSh < 0.42) shape = 'U';
          else if (rSh < 0.60) shape = 'L';
        } else if (style === 'thatch' && rng() < 0.32) {
          shape = 'L';
        }

        houses.push({
          x, y, w, h, style, shape,
          yard: style === 'thatch' && rng() < 0.48,
          hasTree: style === 'tile' && shape === 'courtyard' && rng() < 0.55,
          seed: seed + houses.length * 17,
        });
      }
    }
  }

  // --- 2. Clustered Suburban Terraced Farmlands (STRICTLY OUTSIDE moat & walls!) ---
  const hasMoat = ['capital', 'garrison', 'citadel'].includes(arch) && place.hasPlan;
  if (!isNomad && !isPass && arch !== 'mountain' && !isGate) {
    const clusterCount = (arch === 'mine' || arch === 'citadel' || arch === 'fort_post') ? 2 : (arch === 'dunjeon' ? 5 : 4);
    for (let c = 0; c < clusterCount; c++) {
      const baseAng = (c / clusterCount) * Math.PI * 2 + (rng() - 0.5) * 0.42 + 0.35;
      if ((isPort || arch === 'riverfort') && Math.sin(baseAng) > 0.08) continue;
      if (isRelay && Math.abs(Math.sin(baseAng)) < 0.32) continue;
      if (isBridge && Math.abs(Math.cos(baseAng)) < 0.52) continue;
      const plotsInCluster = 2 + Math.floor(rng() * 3);
      const moatClear = hasMoat ? 1.28 : 1.08;
      const baseDist = Math.max(halfW, halfH) * moatClear + 1.15 + rng() * 0.95;
      const cx0 = Math.cos(baseAng) * baseDist;
      const cy0 = Math.sin(baseAng) * baseDist * 0.88;
      const baseRot = arch === 'dunjeon' ? (rng() - 0.5) * 0.12 : (baseAng + Math.PI * 0.5 + (rng() - 0.5) * 0.28);
      const cosA = Math.cos(baseRot), sinA = Math.sin(baseRot);
      for (let pIdx = 0; pIdx < plotsInCluster; pIdx++) {
        const fw = 1.25 + rng() * 1.05;
        const fh = 0.78 + rng() * 0.62;
        const offU = (pIdx - (plotsInCluster - 1) * 0.5) * 1.42;
        const offV = ((pIdx % 2) - 0.5) * 0.72;
        const fx = cx0 + offU * cosA - offV * sinA;
        const fy = cy0 + offU * sinA + offV * cosA;
        // Never allow any farm plot inside or crossing the city wall or moat!
        if (wallPoly && _cpPointInPoly(fx / (hasMoat ? 1.28 : 1.12), fy / (hasMoat ? 1.28 : 1.12), wallPoly)) continue;
        if (Math.abs(fx) < 3.4 && fy < -halfH - 0.2 && fy > -halfH - 3.0) continue;
        farms.push({
          x: fx, y: fy, w: fw, h: fh,
          rot: baseRot + (rng() - 0.5) * 0.12,
          stripes: 3 + Math.floor(rng() * 3),
          curved: arch !== 'dunjeon',
          seed: seed + 300 + c * 11 + pIdx,
        });
      }
    }
  }

  // --- 3. Authentic Regional Sumi-e Trees (Clear of North Title Cartouche & Moat!) ---
  const treeCount = isNomad ? 7 : (isPass ? 20 : (isTaiga ? 38 : (isVillage || isRelay ? 26 : 28)));
  for (let i = 0; i < treeCount; i++) {
    const ang = rng() * Math.PI * 2;
    const minOuter = hasMoat ? Math.max(halfW, halfH) * 1.26 + 0.55 : Math.max(halfW, halfH) + 0.72;
    const dist = minOuter + rng() * 2.55;
    const tx = Math.cos(ang) * dist;
    const ty = Math.sin(ang) * dist * 0.88;
    if ((isPort || arch === 'riverfort') && ty > 1.40) continue;
    if (isRelay && Math.abs(ty) < 0.85) continue;
    if (isBridge && Math.abs(tx) < 1.9) continue;
    if (isPass && Math.abs(tx) < 1.5) continue;
    // Keep North Title Cartouche ("영삭성 성곽도" / "상원경 도성도") 100% crisp and tree-free!
    if (Math.abs(tx) < 3.3 && ty < -halfH - 0.2 && ty > -halfH - 3.4) continue;
    // Keep trees out of moat band
    if (wallPoly && hasMoat && _cpPointInPoly(tx / 1.22, ty / 1.22, wallPoly)) continue;
    const isWillow = !isTaiga && (isPort || arch === 'village_watermill' || arch === 'capital' || arch === 'confluence' || arch === 'riverfort' || isBridge || txt.includes('버들') || txt.includes('갈대')) && rng() < 0.45;
    trees.push({
      x: tx, y: ty,
      r: 0.24 + rng() * 0.20,
      kind: isTaiga ? 'conifer' : (isWillow ? 'willow' : 'pine'),
      seed: seed + 500 + i * 7,
    });
  }
  // A few tasteful interior courtyard/street ink pines inside walled cities
  if (isWalled) {
    for (let i = 0; i < 7; i++) {
      const tx = (rng() - 0.5) * halfW * 1.45;
      const ty = (rng() - 0.5) * halfH * 1.40;
      if (wallPoly && !_cpPointInPoly(tx * 1.16, ty * 1.16, wallPoly)) continue;
      if (Math.abs(tx) < 0.65 || Math.abs(ty) < 0.65) continue;
      if (overlapsBespokeDistrict(tx, ty, 0.5, 0.5, 0.25)) continue;
      trees.push({ x: tx, y: ty, r: 0.20 + rng() * 0.14, kind: isTaiga ? 'conifer' : 'pine', seed: seed + 700 + i * 11 });
    }
  }

  // --- 4. Moored Wooden Junks / Sampans / Log Rafts ---
  if (isPort || arch === 'capital' || arch === 'riverfort') {
    const isTimber = txt.includes('벌목');
    const bxBase = arch === 'capital' ? 2.35 : 0;
    const byBase = arch === 'capital' ? 3.4 : (arch === 'riverfort' ? 3.6 : 2.75);
    const nBoats = isPort ? 6 : 5;
    for (let i = 0; i < nBoats; i++) {
      boats.push({
        x: bxBase + (i - (nBoats - 1) * 0.5) * (arch === 'capital' ? 0.16 : 1.25) + (rng() - 0.5) * 0.30,
        y: byBase + (arch === 'capital' ? (i - 2.2) * 0.76 : (rng() - 0.5) * 0.55),
        ang: arch === 'capital' ? Math.PI * 0.5 + (rng() - 0.5) * 0.14 : (rng() - 0.5) * 0.22,
        len: 0.66 + rng() * 0.30,
        raft: isTimber && i % 2 === 0,
      });
    }
  }

  const layout = {
    arch, halfW, halfH, wallPoly, isTaiga,
    isWalled, isGate, isPalisade, isBridge, isPass, isNomad, isPort, isRelay, isVillage,
    houses, yurts, farms, trees, boats, districts,
  };
  _CP_LAYOUT_CACHE.set(cacheKey, layout);
  return layout;
}

// ============================================================================
// Organic Hand-Inked Farmland & Boat Helpers
// ============================================================================

function _cpDrawOrganicField(ctx, fm, toS, u, P) {
  const [fx, fy] = toS(fm.x, fm.y);
  const fw = fm.w * u;
  const fh = fm.h * u;
  const bow = fm.curved ? fh * 0.18 : 0;

  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  ctx.translate(fx, fy);
  ctx.rotate(fm.rot);

  ctx.fillStyle = P.farmWash;
  ctx.strokeStyle = P.inkSoft;
  ctx.lineWidth = Math.max(0.45, u * 0.028);

  ctx.beginPath();
  ctx.moveTo(-fw * 0.5, -fh * 0.45);
  ctx.quadraticCurveTo(0, -fh * 0.52 - bow, fw * 0.5, -fh * 0.45);
  ctx.lineTo(fw * 0.48, fh * 0.46);
  ctx.quadraticCurveTo(0, fh * 0.52 - bow * 0.6, -fw * 0.48, fh * 0.46);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  for (let s = 1; s < fm.stripes; s++) {
    const t = s / fm.stripes;
    const sy = -fh * 0.46 + fh * 0.92 * t;
    ctx.moveTo(-fw * 0.46, sy);
    ctx.quadraticCurveTo(0, sy - bow * (1 - t * 0.4), fw * 0.46, sy);
  }
  ctx.stroke();
  ctx.restore();
}

function _cpDrawInkBoat(ctx, bx, by, bl, ang, raft, P) {
  const bw = bl * 0.30;
  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  ctx.translate(bx, by);
  ctx.rotate(ang);
  if (raft) {
    ctx.fillStyle = P.woodWash;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 0.78;
    ctx.fillRect(-bl * 0.5, -bw * 0.65, bl, bw * 1.3);
    ctx.strokeRect(-bl * 0.5, -bw * 0.65, bl, bw * 1.3);
    ctx.beginPath();
    ctx.moveTo(-bl * 0.5, 0); ctx.lineTo(bl * 0.5, 0);
    ctx.moveTo(-bl * 0.2, -bw * 0.65); ctx.lineTo(-bl * 0.2, bw * 0.65);
    ctx.moveTo(bl * 0.2, -bw * 0.65); ctx.lineTo(bl * 0.2, bw * 0.65);
    ctx.stroke();
  } else {
    ctx.fillStyle = P.woodWash;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.75, bl * 0.055);
    ctx.beginPath();
    ctx.moveTo(-bl * 0.52, 0);
    ctx.quadraticCurveTo(0, -bw * 0.95, bl * 0.52, 0);
    ctx.quadraticCurveTo(0, bw * 0.95, -bl * 0.52, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Tiny bamboo canopy
    if (bl >= 10) {
      ctx.fillStyle = P.thatchWash;
      ctx.fillRect(-bl * 0.16, -bw * 0.42, bl * 0.32, bw * 0.84);
      ctx.strokeRect(-bl * 0.16, -bw * 0.42, bl * 0.32, bw * 0.84);
    }
    // Fine water wake ripple
    ctx.strokeStyle = P.waterEdge;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(-bl * 0.65, bw * 0.92);
    ctx.quadraticCurveTo(0, bw * 1.35, bl * 0.65, bw * 0.92);
    ctx.stroke();
  }
  ctx.restore();
}

// ============================================================================
// Subtle Cinnabar Corner Brush Brackets (⌜ ⌝ ⌞ ⌟) — ONLY on Hover / Select!
// ============================================================================

function _cpDrawDistrictSelectionBrackets(ctx, dx, dy, dw, dh, P, isSel) {
  const hw = dw * 0.50, hh = dh * 0.48;
  const arm = Math.min(hw, hh) * 0.34;
  ctx.save();
  if (!P.night) ctx.globalCompositeOperation = 'multiply';
  if (isSel) {
    _cpWashBlob(ctx, dx, dy, hw * 0.95, hh * 0.88, P.sealSoft, P, 99);
  }
  ctx.strokeStyle = P.seal;
  ctx.lineWidth = isSel ? 1.85 : 1.30;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  // Top-left ⌜
  ctx.moveTo(dx - hw, dy - hh + arm); ctx.lineTo(dx - hw, dy - hh); ctx.lineTo(dx - hw + arm, dy - hh);
  // Top-right ⌝
  ctx.moveTo(dx + hw - arm, dy - hh); ctx.lineTo(dx + hw, dy - hh); ctx.lineTo(dx + hw, dy - hh + arm);
  // Bottom-right ⌟
  ctx.moveTo(dx + hw, dy + hh - arm); ctx.lineTo(dx + hw, dy + hh); ctx.lineTo(dx + hw - arm, dy + hh);
  // Bottom-left ⌞
  ctx.moveTo(dx - hw + arm, dy + hh); ctx.lineTo(dx - hw, dy + hh); ctx.lineTo(dx - hw, dy + hh - arm);
  ctx.stroke();
  ctx.restore();
}

// ============================================================================
// Combination Y (v9) High-Res Antique-Silk 무자본 Plate + Real-Time A2 Overlay
// ----------------------------------------------------------------------------
// - Lazy-loads per-place Combination Y WebP plate from ./baked/places/<file>
// - Applies organic cloud-mist perimeter feathering so edges melt invisibly
//   into the calibrated A4 WebGL2 antique-silk canvas (zero rectangular seam!)
// - Applies 0ms cached mode transforms (thaw / freeze / pure / pure_freeze /
//   night) matching Stage 1 optical matrices while keeping cinnabar seals vivid
// - Draws live ChosunGs calligraphy colophon, carved cinnabar seals, clickable
//   황지 제첨 district slips, and oblique 4-corner cinnabar brackets (⌈ ⌉ ⌋ ⌊)
//   directly from live worldData (0ms LiveEditor sync!)
// ============================================================================

export function setPlacesManifest(manifest, onPlateReady = null) {
  _CP_PLACES_MANIFEST = manifest || null;
  _CP_ON_PLATE_READY = typeof onPlateReady === 'function' ? onPlateReady : null;
  _CP_MODE_CANVAS_CACHE.clear();
}

export function getComboYPlateBoundsKm(place) {
  const unitKm = getCityUnitKm(place);
  const halfW = 11.2 * unitKm;
  const halfH = 7.0 * unitKm;
  return {
    x0: place.x - halfW,
    y0: place.y - halfH,
    w: halfW * 2,
    h: halfH * 2,
    halfW,
    halfH,
  };
}

export function getIdealPlanZoom(place, viewW = 1440, viewH = 900) {
  if (!place) return 28;
  const { w, h } = getComboYPlateBoundsKm(place);
  const basePpk = Math.max(viewW / 2200, viewH / 1400);
  if (basePpk <= 1e-6) return 28;
  const isPortrait = viewH > viewW;
  const targetPpk = isPortrait
    ? Math.min((viewW * 1.04) / w, (viewH * 0.56) / h)
    : Math.min((viewW * 0.86) / w, (viewH * 0.84) / h);
  return Math.max(isPortrait ? 12.0 : 18, Math.min(44, targetPpk / basePpk));
}

function _cpGetManifestEntry(place) {
  if (!place || !_CP_PLACES_MANIFEST || !_CP_PLACES_MANIFEST.places) return null;
  return _CP_PLACES_MANIFEST.places[place.id] || null;
}

function _cpRequestPlate(placeId, entry) {
  const existing = _CP_RAW_PLATES.get(placeId);
  if (existing) return existing;
  if (typeof Image === 'undefined') return null;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';

  let resolveWait = null;
  const promise = new Promise((res) => { resolveWait = res; });
  const rec = { status: 'loading', img, entry, promise };
  _CP_RAW_PLATES.set(placeId, rec);

  img.onload = () => {
    rec.status = 'ready';
    if (resolveWait) resolveWait(true);
    if (_CP_ON_PLATE_READY) _CP_ON_PLATE_READY(placeId);
  };
  img.onerror = () => {
    rec.status = 'error';
    if (resolveWait) resolveWait(false);
  };
  img.src = `./baked/places/${entry.file}?v=9`;
  return rec;
}

export function waitForPlacePlate(placeId) {
  const entry = _CP_PLACES_MANIFEST?.places?.[placeId];
  if (!entry) return Promise.resolve(false);
  const rec = _cpRequestPlate(placeId, entry);
  if (!rec) return Promise.resolve(false);
  if (rec.status === 'ready') return Promise.resolve(true);
  if (rec.status === 'error') return Promise.resolve(false);
  return rec.promise;
}

function _cpGetFeatherMask(w, h) {
  const key = `${w}x${h}`;
  const cached = _CP_FEATHER_MASKS.get(key);
  if (cached) return cached;

  const mask = new Uint8Array(w * h);
  const invW = 1 / Math.max(1, w - 1);
  const invH = 1 / Math.max(1, h - 1);
  const p = 4.4;
  const invP = 1 / p;

  for (let y = 0; y < h; y++) {
    const v = y * invH;
    const dy = Math.abs(v - 0.5) * 2.0;
    const dyP = Math.pow(dy, p);
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const u = x * invW;
      const dx = Math.abs(u - 0.5) * 2.0;
      const d = Math.pow(Math.pow(dx, p) + dyP, invP);
      if (d <= 0.72) {
        mask[rowOff + x] = 255;
      } else if (d >= 1.03) {
        mask[rowOff + x] = 0;
      } else {
        const wob =
          0.022 * Math.sin(u * 13.7 + v * 9.1) +
          0.014 * Math.cos(u * 23.3 - v * 17.7) +
          0.009 * Math.sin((u + v) * 31.0);
        const a = 1.0 - _cpSmoothstep(0.76, 0.985, d + wob);
        mask[rowOff + x] = Math.max(0, Math.min(255, Math.round(a * 255)));
      }
    }
  }
  _CP_FEATHER_MASKS.set(key, mask);
  return mask;
}

function _cpGetFilteredPlateCanvas(placeId, img, modeKey) {
  const cacheKey = `${placeId}|${modeKey}`;
  const hit = _CP_MODE_CANVAS_CACHE.get(cacheKey);
  if (hit) {
    // Refresh LRU recency
    _CP_MODE_CANVAS_CACHE.delete(cacheKey);
    _CP_MODE_CANVAS_CACHE.set(cacheKey, hit);
    return hit;
  }

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);

  const idata = g.getImageData(0, 0, w, h);
  const d = idata.data;
  const mask = _cpGetFeatherMask(w, h);
  const n = w * h;

  const clamp255 = (v) => (v <= 0 ? 0 : (v >= 1 ? 255 : Math.round(v * 255)));

  if (modeKey === 'thaw') {
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      d[p + 3] = mask[i];
    }
  } else if (modeKey === 'freeze') {
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const m = mask[i];
      d[p + 3] = m;
      if (m === 0) continue;
      const r = d[p] / 255, gr = d[p + 1] / 255, b = d[p + 2] / 255;
      d[p]     = clamp255((0.74 * r + 0.14 * gr + 0.04 * b + 0.04) * 1.03 - 0.02);
      d[p + 1] = clamp255((0.08 * r + 0.84 * gr + 0.10 * b + 0.05) * 1.04 - 0.01);
      d[p + 2] = clamp255((0.04 * r + 0.18 * gr + 0.96 * b + 0.09) * 1.07 + 0.01);
    }
  } else if (modeKey === 'pure') {
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const m = mask[i];
      d[p + 3] = m;
      if (m === 0) continue;
      const r = d[p] / 255, gr = d[p + 1] / 255, b = d[p + 2] / 255;
      d[p]     = clamp255((0.34 * r + 0.54 * gr + 0.14 * b + 0.02) * 1.14 - 0.07);
      d[p + 1] = clamp255((0.32 * r + 0.52 * gr + 0.13 * b + 0.01) * 1.14 - 0.07);
      d[p + 2] = clamp255((0.27 * r + 0.45 * gr + 0.11 * b + 0.00) * 1.12 - 0.06);
    }
  } else if (modeKey === 'pure_freeze') {
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const m = mask[i];
      d[p + 3] = m;
      if (m === 0) continue;
      const r = d[p] / 255, gr = d[p + 1] / 255, b = d[p + 2] / 255;
      const pr = (0.34 * r + 0.54 * gr + 0.14 * b + 0.02) * 1.14 - 0.07;
      const pg = (0.32 * r + 0.52 * gr + 0.13 * b + 0.01) * 1.14 - 0.07;
      const pb = (0.27 * r + 0.45 * gr + 0.11 * b + 0.00) * 1.12 - 0.06;
      const fr = (0.74 * r + 0.14 * gr + 0.04 * b + 0.04) * 1.03 - 0.02;
      const fg = (0.08 * r + 0.84 * gr + 0.10 * b + 0.05) * 1.04 - 0.01;
      const fb = (0.04 * r + 0.18 * gr + 0.96 * b + 0.09) * 1.07 + 0.01;
      d[p]     = clamp255(pr * 0.62 + fr * 0.38);
      d[p + 1] = clamp255(pg * 0.62 + fg * 0.38);
      d[p + 2] = clamp255(pb * 0.62 + fb * 0.38);
    }
  } else if (modeKey === 'night') {
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const m = mask[i];
      d[p + 3] = m;
      if (m === 0) continue;
      const r = d[p] / 255, gr = d[p + 1] / 255, b = d[p + 2] / 255;
      const luma = 0.299 * r + 0.587 * gr + 0.114 * b;
      const rawInk = Math.max(0, Math.min(1, (0.74 - luma) / 0.66));
      const ink = Math.pow(rawInk, 0.84) * 0.86;
      const waterHint = Math.max(0, Math.min(1, (b - r * 0.92) * 3.0)) * (1 - ink);
      d[p]     = clamp255(0.085 * (1 - ink) + 0.70 * ink + 0.025 * waterHint);
      d[p + 1] = clamp255(0.115 * (1 - ink) + 0.78 * ink + 0.095 * waterHint);
      d[p + 2] = clamp255(0.130 * (1 - ink) + 0.75 * ink + 0.140 * waterHint);
    }
  }

  g.putImageData(idata, 0, 0);

  if (_CP_MODE_CANVAS_CACHE.size >= _CP_MODE_CACHE_MAX) {
    const oldest = _CP_MODE_CANVAS_CACHE.keys().next().value;
    if (oldest !== undefined) _CP_MODE_CANVAS_CACHE.delete(oldest);
  }
  _CP_MODE_CANVAS_CACHE.set(cacheKey, c);
  return c;
}

function _cpComboPointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function _cpResolveCustomDistrict(place, entry, dist) {
  const map = entry?.customDistricts;
  if (map && map[dist.id]) return map[dist.id];
  // Graceful fallback for newly added custom districts in LiveEditor
  const nx = Math.max(0.12, Math.min(0.88, 0.5 + (Number(dist.rx) || 0) / 22.4));
  const ny = Math.max(0.16, Math.min(0.86, 0.5 + (Number(dist.ry) || 0) / 14.0));
  const hw = Math.max(0.05, Math.min(0.14, ((Number(dist.rw) || 2.2) / 22.4) * 0.5));
  const hh = Math.max(0.04, Math.min(0.12, ((Number(dist.rh) || 1.6) / 14.0) * 0.5));
  return {
    nx,
    ny,
    rect_norm: [nx - hw, ny - hh, nx + hw, ny + hh],
    poly_norm: [[nx - hw, ny - hh], [nx + hw, ny - hh], [nx + hw, ny + hh], [nx - hw, ny + hh]],
  };
}

function _cpDrawObliqueCinnabarBrackets(ctx, polyNorm, sx0, sy0, pw, ph, { isSel, night, alpha }) {
  if (!Array.isArray(polyNorm) || polyNorm.length < 4) return;
  const pts = polyNorm.map(([nx, ny]) => [sx0 + nx * pw, sy0 + ny * ph]);
  const cinnabar = night ? 'rgba(222, 92, 74, 0.94)' : 'rgba(168, 46, 35, 0.92)';
  const washFill = night
    ? (isSel ? 'rgba(222, 92, 74, 0.14)' : 'rgba(222, 92, 74, 0.08)')
    : (isSel ? 'rgba(168, 46, 35, 0.085)' : 'rgba(168, 46, 35, 0.045)');

  ctx.save();
  ctx.globalAlpha = alpha;
  if (!night) ctx.globalCompositeOperation = 'multiply';

  // Soft oblique area highlight
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = washFill;
  ctx.fill();
  if (isSel) {
    ctx.strokeStyle = night ? 'rgba(222, 92, 74, 0.42)' : 'rgba(168, 46, 35, 0.34)';
    ctx.lineWidth = Math.max(0.9, pw * 0.0010);
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 4 antique cinnabar corner brackets (⌈ ⌉ ⌋ ⌊) hugging the true oblique parallelogram edges!
  ctx.strokeStyle = cinnabar;
  ctx.lineWidth = Math.max(isSel ? 2.0 : 1.4, pw * (isSel ? 0.0022 : 0.0016));
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  const frac = 0.22;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];
    ctx.moveTo(curr[0] + (prev[0] - curr[0]) * frac, curr[1] + (prev[1] - curr[1]) * frac);
    ctx.lineTo(curr[0], curr[1]);
    ctx.lineTo(curr[0] + (next[0] - curr[0]) * frac, curr[1] + (next[1] - curr[1]) * frac);
  }
  ctx.stroke();
  ctx.restore();
}

function _cpDrawDistrictCartoucheSlip(ctx, label, x, y, pw, { isSel, isHov, night, freeze, pureInk, alpha }) {
  if (!label || alpha <= 0.01) return;
  const fs = Math.max(9.0, Math.min(16.0, pw * 0.0108));
  const padX = Math.max(6, fs * 0.58);
  const padY = Math.max(3.5, fs * 0.34);

  ctx.save();
  ctx.font = `400 ${fs.toFixed(1)}px "ChosunGs", "Noto Serif KR", serif`;
  const textW = ctx.measureText(label).width;
  const boxW = textW + padX * 2;
  const boxH = fs * 1.15 + padY * 2;
  const bx = x - boxW * 0.5;
  const by = y - boxH * 0.5;

  const active = isSel || isHov;
  ctx.globalAlpha = alpha;

  if (!night) {
    ctx.shadowColor = isSel ? 'rgba(28, 16, 10, 0.28)' : 'rgba(34, 24, 14, 0.14)';
    ctx.shadowBlur = isSel ? 10 : 4;
    ctx.shadowOffsetY = isSel ? 2 : 1;
    const bgFill = isSel
      ? 'rgba(241, 228, 196, 0.96)'
      : (freeze
        ? 'rgba(222, 230, 236, 0.88)'
        : (pureInk ? 'rgba(230, 222, 204, 0.88)' : 'rgba(232, 218, 185, 0.88)'));
    ctx.fillStyle = bgFill;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.shadowColor = 'transparent';

    // Outer antique border
    ctx.strokeStyle = active ? '#A42E23' : 'rgba(86, 68, 48, 0.78)';
    ctx.lineWidth = isSel ? 1.35 : 0.9;
    ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

    // Classic double-ruled inner cartouche hairline
    ctx.strokeStyle = active ? 'rgba(164, 46, 35, 0.48)' : 'rgba(116, 94, 70, 0.40)';
    ctx.lineWidth = 0.6;
    ctx.strokeRect(bx + 2.6, by + 2.6, boxW - 5.2, boxH - 5.2);

    ctx.fillStyle = isSel ? '#6E1912' : '#241B13';
  } else {
    ctx.fillStyle = isSel ? 'rgba(32, 22, 20, 0.92)' : 'rgba(16, 25, 29, 0.84)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = active ? '#DC5E4C' : 'rgba(182, 200, 196, 0.45)';
    ctx.lineWidth = isSel ? 1.35 : 0.85;
    ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);
    ctx.strokeStyle = active ? 'rgba(220, 94, 76, 0.42)' : 'rgba(182, 200, 196, 0.22)';
    ctx.lineWidth = 0.55;
    ctx.strokeRect(bx + 2.6, by + 2.6, boxW - 5.2, boxH - 5.2);
    ctx.fillStyle = isSel ? '#FBECE2' : '#E2ECE9';
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + fs * 0.03);
  ctx.restore();
}

function _cpDrawComboYPlateAndOverlay(ctx, place, entry, img, worldToScreen, {
  alpha = 1.0,
  night = false,
  pureInk = false,
  freeze = false,
  selectedDistrictId = null,
  hoveredDistrictId = null,
  worldData = null,
}) {
  const bounds = getComboYPlateBoundsKm(place);
  const [sx0, sy0] = worldToScreen(bounds.x0, bounds.y0);
  const [sx1, sy1] = worldToScreen(bounds.x0 + bounds.w, bounds.y0 + bounds.h);
  const pw = sx1 - sx0;
  const ph = sy1 - sy0;
  if (pw < 20 || ph < 12) return;

  const modeKey = night
    ? 'night'
    : (pureInk ? (freeze ? 'pure_freeze' : 'pure') : (freeze ? 'freeze' : 'thaw'));

  const plateCanvas = _cpGetFilteredPlateCanvas(place.id, img, modeKey);

  // 1. Draw the feathered Combination Y silk plate (melts invisibly into WebGL2 antique silk!)
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(plateCanvas, sx0, sy0, pw, ph);
  ctx.restore();

  // 2. Interactive Oblique Cinnabar Brackets (drawn under 황지 제첨 slips)
  const districts = getEffectiveDistricts(place);
  const slipFade = _cpSmoothstep(230, 390, pw);
  if (slipFade > 0.01) {
    for (const d of districts) {
      const isSel = d.id === selectedDistrictId;
      const isHov = d.id === hoveredDistrictId;
      if (!isSel && !isHov) continue;
      const cd = _cpResolveCustomDistrict(place, entry, d);
      _cpDrawObliqueCinnabarBrackets(ctx, cd.poly_norm, sx0, sy0, pw, ph, {
        isSel,
        night,
        alpha: alpha * slipFade,
      });
    }

    // 3. Real-Time Clickable 황지 제첨 District Slips (live from worldData!)
    for (const d of districts) {
      const cd = _cpResolveCustomDistrict(place, entry, d);
      const lx = sx0 + cd.nx * pw;
      const ly = sy0 + cd.ny * ph;
      _cpDrawDistrictCartoucheSlip(ctx, d.name, lx, ly, pw, {
        isSel: d.id === selectedDistrictId,
        isHov: d.id === hoveredDistrictId,
        night,
        freeze,
        pureInk,
        alpha: alpha * slipFade,
      });
    }
  }

  // 4. Real-Time Top-Right Museum Colophon Title + Subtitle + Independent Carved Cinnabar Seal
  const titleFs = Math.min(44, pw * 0.0255);
  if (titleFs >= 8.5) {
    const titleFade = alpha * _cpSmoothstep(8.5, 13.0, titleFs);
    const titleText = getPlanTitle(place);
    const subText = String(place.kindLabel || '').trim();
    const tx = sx0 + pw * 0.888;
    const ty = sy0 + ph * 0.064;

    const inkCol = night ? 'rgba(228, 236, 232, 0.94)' : 'rgba(34, 25, 18, 0.92)';
    const subCol = night ? 'rgba(182, 200, 196, 0.82)' : 'rgba(60, 47, 34, 0.86)';
    const paperCol = night
      ? 'rgba(16, 24, 28, 0.65)'
      : (freeze ? 'rgba(182, 189, 199, 0.45)' : 'rgba(192, 173, 136, 0.45)');

    ctx.save();
    ctx.globalAlpha = 1;
    drawPaperInkText(ctx, titleText, tx, ty, {
      fontSize: titleFs,
      fontWeight: '400',
      fontRole: 'grand',
      color: inkCol,
      paperTone: paperCol,
      alpha: titleFade,
      night,
      align: 'right',
      baseline: 'top',
      softClear: true,
      letterSpacing: titleFs * 0.08,
    });

    const subFs = Math.min(16, pw * 0.0096);
    if (subText && subFs >= 7.5) {
      drawPaperInkText(ctx, subText, tx, ty + titleFs * 1.18, {
        fontSize: subFs,
        fontWeight: '400',
        fontRole: 'brush',
        color: subCol,
        paperTone: paperCol,
        alpha: titleFade * _cpSmoothstep(7.5, 10.5, subFs),
        night,
        align: 'right',
        baseline: 'top',
        softClear: true,
        letterSpacing: subFs * 0.05,
      });
    }

    // Carved Cinnabar Seal (낙관 — stays authentically vermilion across ALL 4 modes!)
    const sealSize = Math.min(38, titleFs * 0.88);
    if (sealSize >= 12) {
      const fac = worldData?.factions?.find((f) => f.id === (place.zone || place.factionId));
      const sealGlyph = (place.id === 'a_garrison')
        ? '寧朔'
        : (place.seal || fac?.seal || String(place.name || '').slice(0, 2));
      const sealX = Math.min(sx1 - sealSize * 0.72, tx + sealSize * 0.78);
      const sealY = ty + titleFs * 0.56;
      ctx.globalAlpha = titleFade * 0.90;
      drawCinnabarSeal(ctx, sealX, sealY, sealGlyph, sealSize, night, _cpSeed(place) + 7);
    }
    ctx.restore();
  }
}

// ============================================================================
// Main Universal Oblique Ink-Scroll Settlement Renderer (6x..64x)
// ============================================================================

export function drawCityInkPlan(ctx, place, worldToScreen, pxPerKm, {
  alpha = 1.0,
  night = false,
  pureInk = false,
  freeze = false,
  selectedDistrictId = null,
  hoveredDistrictId = null,
  worldData = null,
} = {}) {
  if (!hasDetailedPlan(place) || alpha <= 0.01) return;

  // Combination Y (v9) Baked Antique-Silk Plate path (lazy-loaded on zoom >= 6x)
  const manifestEntry = _cpGetManifestEntry(place);
  if (manifestEntry) {
    const rec = _cpRequestPlate(place.id, manifestEntry);
    if (rec && rec.status === 'ready' && rec.img && rec.img.naturalWidth > 0) {
      _cpDrawComboYPlateAndOverlay(ctx, place, manifestEntry, rec.img, worldToScreen, {
        alpha,
        night,
        pureInk,
        freeze,
        selectedDistrictId,
        hoveredDistrictId,
        worldData,
      });
      return;
    }
  }

  const layout = _cpGetLayout(place);
  const unitKm = getCityUnitKm(place);
  const u = unitKm * pxPerKm;
  if (u < 1.6) return;

  const [cx, cy] = worldToScreen(place.x, place.y);

  let rotWorld = 0;
  if (layout.isBridge && Number.isFinite(place.angle)) {
    rotWorld = place.angle;
    if (rotWorld > Math.PI * 0.5) rotWorld -= Math.PI;
    if (rotWorld <= -Math.PI * 0.5) rotWorld += Math.PI;
  }
  const cosR = Math.cos(rotWorld);
  const sinR = Math.sin(rotWorld);
  const toS = (lx, ly) => [
    cx + (lx * cosR - ly * sinR) * u,
    cy + (lx * sinR + ly * cosR) * u,
  ];

  const P = _cpPalette({ night, pureInk, freeze });
  const seed = _cpSeed(place);
  const hw = layout.halfW * u;
  const hh = layout.halfH * u;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Subtle Shan-Shui Cloud Mist Bands (운무) & Distant Ridge Frame (NO opaque circle over city!)
  _cpDrawScrollMistFrame(ctx, cx, cy, hw, hh, u, P, seed, {
    isMountain: layout.arch === 'mountain' || layout.isPass || layout.isGate,
    isNomad: layout.isNomad,
    isPort: layout.isPort || layout.arch === 'riverfort',
  });

  // 2. Clustered Suburban Terraced Farmlands (hand-brushed 논이랑)
  if (layout.farms.length > 0) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.72;
    for (const fm of layout.farms) {
      _cpDrawOrganicField(ctx, fm, toS, u, P);
    }
    ctx.restore();
  }

  // 3. Watercolor Moats, Inner Rivers, Brooks & Canals (100% Hwacheong watercolor — ZERO straight blue pipes!)
  if (['capital', 'garrison', 'citadel'].includes(layout.arch) && place.hasPlan && layout.wallPoly) {
    const moatScale = 1.13;
    const moatPts = layout.wallPoly.map(([wx, wy]) => toS(wx * moatScale, wy * moatScale));
    _cpWatercolorStream(ctx, moatPts, Math.max(5.5, u * 0.58), P, { closed: true, seed: seed + 13 });
  }

  if (layout.arch === 'capital') {
    const canalPts = [
      toS(2.18, -layout.halfH - 1.5),
      toS(2.42, -2.5),
      toS(2.26, 0.2),
      toS(2.46, 2.8),
      toS(2.24, layout.halfH + 1.5),
    ];
    _cpWatercolorStream(ctx, canalPts, Math.max(6.0, u * 0.66), P, { closed: false, seed: seed + 17 });
    // Three arched stone bridges (내천 삼교)
    [-2.4, 0.1, 2.7].forEach((by, bi) => {
      const [bx, bsy] = toS(2.34, by);
      ctx.save();
      if (!P.night) ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = P.wallStone;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = Math.max(0.95, u * 0.072);
      ctx.beginPath();
      ctx.moveTo(bx - u * 0.48, bsy + u * 0.16);
      ctx.quadraticCurveTo(bx, bsy - u * 0.22, bx + u * 0.48, bsy + u * 0.16);
      ctx.lineTo(bx + u * 0.48, bsy + u * 0.34);
      ctx.quadraticCurveTo(bx, bsy - u * 0.02, bx - u * 0.48, bsy + u * 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });
  } else if (layout.isPort || layout.arch === 'riverfort') {
    // Hand-inked curved stone river embankment + flowing Hwacheong river ripples over live river water
    const qy = layout.arch === 'riverfort' ? 1.85 : 1.62;
    strokeHandInked(ctx, [
      toS(-layout.halfW * 1.04, qy + 0.05),
      toS(-layout.halfW * 0.36, qy - 0.12),
      toS(layout.halfW * 0.34, qy + 0.08),
      toS(layout.halfW * 1.04, qy - 0.04),
    ], { width: Math.max(1.6, u * 0.13), color: P.ink, wobble: 0.45, seed: seed + 4, multiply: !P.night, night: P.night });
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = P.waterEdge;
    ctx.lineWidth = Math.max(0.55, u * 0.042);
    ctx.beginPath();
    for (let r = 0; r < 4; r++) {
      const [rx0, ry0] = toS(-layout.halfW * (0.86 - r * 0.10), qy + 0.55 + r * 0.50);
      const [rx1, ry1] = toS(layout.halfW * (0.86 - r * 0.10), qy + 0.55 + r * 0.50);
      ctx.moveTo(rx0, ry0);
      ctx.quadraticCurveTo(cx, ry0 + u * 0.14 * (r % 2 === 0 ? 1 : -1), rx1, ry1);
    }
    ctx.stroke();
    ctx.restore();
  } else if (layout.arch === 'village_watermill') {
    const brookPts = [];
    for (let x = -5.6; x <= 5.6; x += 1.4) {
      brookPts.push(toS(x, -0.36 * x + 0.22 + Math.sin(x * 0.48) * 0.22));
    }
    _cpWatercolorStream(ctx, brookPts, Math.max(4.5, u * 0.54), P, { closed: false, seed: seed + 25 });
  } else if (layout.arch === 'dunjeon') {
    _cpWatercolorStream(ctx, [
      toS(-layout.halfW * 1.15, layout.halfH * 0.38),
      toS(-1.5, layout.halfH * 0.32),
      toS(1.8, layout.halfH * 0.42),
      toS(layout.halfW * 1.15, layout.halfH * 0.36),
    ], Math.max(3.6, u * 0.34), P, { closed: false, seed: seed + 29 });
  } else if (layout.isBridge) {
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = P.waterEdge;
    ctx.lineWidth = Math.max(0.60, u * 0.046);
    ctx.beginPath();
    for (const rx of [-1.05, -0.35, 0.40, 1.05]) {
      const [x0, y0] = toS(rx, -2.9);
      const [xm, ym] = toS(rx + 0.16, 0);
      const [x1, y1] = toS(rx, 2.9);
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(xm, ym, x1, y1);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 4. Organic Hand-Brushed Earth Roads, Post-Roads & Alleys (NO straight ruler fillRects!)
  const drawRoadWash = (pts, rw, rSeed) => {
    const sub = _cpSubdividePoly(pts, false, 4);
    const jPts = _cpJitterPts(sub, Math.min(2.6, rw * 0.16), rSeed, false);
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = P.earthWash;
    ctx.lineWidth = rw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    jPts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();
    ctx.restore();
    // Delicate broken brush wheel-rut / roadside edge hints
    strokeHandInked(ctx, jPts, { width: Math.max(0.48, u * 0.032), color: P.inkFaint, wobble: 0.55, seed: rSeed + 5, multiply: !P.night, night: P.night });
  };

  if (layout.isRelay) {
    drawRoadWash([toS(-layout.halfW * 1.45, 0.06), toS(-1.8, -0.05), toS(1.8, 0.05), toS(layout.halfW * 1.45, -0.04)], Math.max(6.0, u * 0.84), seed + 61);
    drawRoadWash([toS(0, -layout.halfH * 0.82), toS(0.06, layout.halfH * 0.86)], Math.max(3.8, u * 0.46), seed + 63);
  } else if (layout.isVillage) {
    const lanePts = [];
    for (let x = -layout.halfW * 1.18; x <= layout.halfW * 1.18; x += 1.0) {
      lanePts.push(toS(x, Math.sin(x * 0.55) * 0.45));
    }
    drawRoadWash(lanePts, Math.max(4.0, u * 0.48), seed + 65);
    drawRoadWash([toS(-0.4, -layout.halfH * 1.05), toS(-0.55, -0.35), toS(-0.18, 1.35), toS(0.35, layout.halfH * 1.05)], Math.max(3.0, u * 0.34), seed + 67);
  } else if (layout.isNomad) {
    for (const ang of [Math.PI * 0.48, Math.PI * 1.12, -Math.PI * 0.15]) {
      drawRoadWash([
        [cx, cy],
        [cx + Math.cos(ang + 0.12) * hw * 0.65, cy + Math.sin(ang + 0.12) * hh * 0.65],
        [cx + Math.cos(ang) * hw * 1.22, cy + Math.sin(ang) * hh * 1.22],
      ], Math.max(2.8, u * 0.34), seed + Math.round(ang * 10));
    }
    // Dry steppe grass wisps (초원 억새 붓선)
    const sRng = makeRng(seed + 801);
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.50, u * 0.036);
    ctx.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = sRng() * Math.PI * 2;
      const d = (4.4 + sRng() * 2.4) * u;
      const gx = cx + Math.cos(a) * d;
      const gy = cy + Math.sin(a) * d * 0.86;
      ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + u * 0.15, gy - u * 0.22, gx + u * 0.32, gy - u * 0.28);
      ctx.moveTo(gx + u * 0.10, gy + u * 0.04); ctx.quadraticCurveTo(gx + u * 0.25, gy - u * 0.15, gx + u * 0.42, gy - u * 0.18);
    }
    ctx.stroke();
    ctx.restore();
  } else if (layout.isBridge) {
    drawRoadWash([toS(-layout.halfW * 1.22, 0), toS(layout.halfW * 1.22, 0)], Math.max(5.0, u * 0.68), seed + 69);
  } else if (layout.isPass) {
    // Dramatic sheer mountain cliff escarpments flanking the winding pass trail
    const leftCliff = [toS(-5.4, -4.2), toS(-2.2, -3.0), toS(-1.35, -0.4), toS(-2.1, 2.4), toS(-5.0, 4.2)];
    const rightCliff = [toS(5.4, -4.2), toS(2.1, -2.7), toS(1.35, 0.3), toS(2.3, 2.8), toS(5.0, 4.2)];
    for (const cliff of [leftCliff, rightCliff]) {
      strokeBrushLine(ctx, cliff, { width: Math.max(2.0, u * 0.17), color: P.ink, wobble: 0.9, taper: true, seed: seed + 33, multiply: !P.night, night: P.night });
    }
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.65, u * 0.045);
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const ly = -3.4 + i * 1.15;
      const [lx0, ly0] = toS(-1.8, ly); const [lx1, ly1] = toS(-4.6, ly + 0.55);
      ctx.moveTo(lx0, ly0); ctx.lineTo(lx1, ly1);
      const [rx0, ry0] = toS(1.8, ly); const [rx1, ry1] = toS(4.6, ly + 0.55);
      ctx.moveTo(rx0, ry0); ctx.lineTo(rx1, ry1);
    }
    ctx.stroke();
    ctx.restore();
    drawRoadWash([toS(0.3, -4.8), toS(-0.55, -2.4), toS(0.50, -0.2), toS(-0.42, 2.1), toS(0.35, 4.8)], Math.max(4.0, u * 0.50), seed + 71);
  } else if (layout.arch === 'mountain') {
    // Winding mountain fortress approach trail entering strictly through South gate (ZERO piercing E-W crossbars!)
    drawRoadWash([toS(0.08, -2.5), toS(-0.22, -0.3), toS(0.18, 2.2), toS(0.0, layout.halfH + 1.5)], Math.max(3.8, u * 0.44), seed + 72);
  } else if (layout.arch === 'riverfort') {
    // North gate road leading down to south waterfront quay (ZERO piercing E-W crossbars!)
    drawRoadWash([toS(0.0, -layout.halfH - 0.9), toS(0.06, -0.5), toS(-0.04, 1.85)], Math.max(4.2, u * 0.48), seed + 74);
  } else if (layout.isGate) {
    // Single East-West imperial pass road running cleanly through the triple canyon gates!
    drawRoadWash([toS(-layout.halfW - 1.35, 0.04), toS(-1.8, -0.04), toS(1.8, 0.04), toS(layout.halfW + 1.35, -0.02)], Math.max(5.2, u * 0.62), seed + 76);
  } else {
    // Organic East Asian axial avenues (십자 관도)
    const maxY = layout.isPort ? 1.55 : layout.halfH + 1.05;
    drawRoadWash([toS(-layout.halfW - 1.05, 0.04), toS(-1.5, -0.04), toS(1.6, 0.04), toS(layout.halfW + 1.05, -0.02)], Math.max(4.8, u * 0.56), seed + 73);
    drawRoadWash([toS(-0.04, -layout.halfH - 1.05), toS(0.05, 0), toS(-0.03, maxY)], Math.max(4.8, u * 0.56), seed + 75);
    const alleyCoords = [-2.1, 2.1];
    for (const ax of alleyCoords) {
      if (Math.abs(ax) >= layout.halfW - 0.8) continue;
      strokeHandInked(ctx, [toS(ax, -layout.halfH * 0.80), toS(ax + 0.08, layout.isPort ? 1.30 : layout.halfH * 0.80)], {
        width: Math.max(0.45, u * 0.030), color: P.inkFaint, wobble: 0.5, seed: seed + Math.round(ax * 13), multiply: !P.night, night: P.night,
      });
    }
  }

  // 5. Rear (North/Side) Fortification Wall Pass — drawn BEFORE interior buildings!
  const wallScreenPts = layout.wallPoly ? layout.wallPoly.map(([wx, wy]) => toS(wx, wy)) : null;
  const wallSplitY = cy + hh * 0.55;
  if (layout.isWalled && wallScreenPts) {
    _cpDrawObliqueWallPoly(ctx, wallScreenPts, u, P, {
      closed: true,
      wallHeight: place.tier === 1 ? 0.50 : 0.42,
      seed: seed + 101,
      battlements: true,
      cliffSlopes: layout.arch === 'mountain',
      layerFilter: 'rear',
      splitY: wallSplitY,
    });
    // Inner Palace Wall (내성) for dual-walled capital 상원경!
    if (layout.arch === 'capital') {
      const innerPts = [
        toS(-2.55, -4.55), toS(2.05, -4.55), toS(2.05, -1.25), toS(-2.55, -1.25),
      ];
      _cpDrawObliqueWallPoly(ctx, innerPts, u, P, {
        closed: true, wallHeight: 0.36, seed: seed + 113, battlements: true,
      });
    }
  } else if (layout.isPalisade && wallScreenPts) {
    _cpDrawObliquePalisade(ctx, wallScreenPts, u, P, { closed: true, seed: seed + 107 });
  } else if (layout.isGate) {
    // Authentic layered mist-base mountain escarpments flanking the canyon pass (North & South)
    const [ncx, ncy] = toS(0, -4.75);
    const [scx, scy] = toS(0, 4.95);
    _cpDrawMistHill(ctx, ncx - u * 2.2, ncy, u * 3.6, u * 1.45, u, P, seed + 121);
    _cpDrawMistHill(ctx, ncx + u * 2.0, ncy + u * 0.15, u * 3.4, u * 1.35, u, P, seed + 123);
    _cpDrawMistHill(ctx, scx - u * 2.1, scy, u * 3.6, u * 1.35, u, P, seed + 125);
    _cpDrawMistHill(ctx, scx + u * 2.1, scy + u * 0.1, u * 3.4, u * 1.30, u, P, seed + 127);
    // Triple solid stone curtain walls spanning the canyon throat
    for (const gx of [-1.25, 0, 1.25]) {
      _cpDrawObliqueWallPoly(ctx, [toS(gx, -4.15), toS(gx, -0.68)], u, P, { closed: false, wallHeight: 0.44, seed: seed + Math.round(gx * 20) + 130, battlements: false });
      _cpDrawObliqueWallPoly(ctx, [toS(gx, 0.68), toS(gx, 4.15)], u, P, { closed: false, wallHeight: 0.44, seed: seed + Math.round(gx * 20) + 135, battlements: false });
    }
  } else if (layout.isRelay) {
    const relayWall = [
      toS(-layout.halfW * 0.90, -0.52),
      toS(-layout.halfW * 0.90, -layout.halfH * 0.84),
      toS(layout.halfW * 0.90, -layout.halfH * 0.84),
      toS(layout.halfW * 0.90, -0.52),
    ];
    _cpDrawObliqueWallPoly(ctx, relayWall, u, P, { closed: false, wallHeight: 0.30, seed: seed + 141, battlements: false });
  }

  // 6. Moored Wooden River Boats (drawn in water before waterfront quays/buildings)
  for (const b of layout.boats) {
    const [bx, by] = toS(b.x, b.y);
    _cpDrawInkBoat(ctx, bx, by, b.len * u, b.ang + rotWorld, b.raft, P);
  }

  // 7. Architectural Bridge Deck Span (hand-inked arched stone/wooden bridge)
  if (layout.isBridge) {
    ctx.save();
    if (!P.night) ctx.globalCompositeOperation = 'multiply';
    ctx.translate(cx, cy);
    ctx.rotate(rotWorld);
    const spanW = u * 4.4;
    const deckH = u * 0.92;
    ctx.fillStyle = P.wallFace;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.95, u * 0.072);
    for (const px of [-u * 1.15, 0, u * 1.15]) {
      ctx.beginPath();
      ctx.moveTo(px - u * 0.17, -deckH * 0.48);
      ctx.lineTo(px, -deckH * 0.94);
      ctx.lineTo(px + u * 0.17, -deckH * 0.48);
      ctx.lineTo(px + u * 0.17, deckH * 0.50);
      ctx.lineTo(px, deckH * 0.90);
      ctx.lineTo(px - u * 0.17, deckH * 0.50);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = layout.arch === 'bridge_stone' ? P.wallStone : P.woodWash;
    ctx.beginPath();
    ctx.moveTo(-spanW * 0.5, -deckH * 0.42);
    ctx.quadraticCurveTo(0, -deckH * 0.62, spanW * 0.5, -deckH * 0.42);
    ctx.lineTo(spanW * 0.5, deckH * 0.48);
    ctx.quadraticCurveTo(0, deckH * 0.30, -spanW * 0.5, deckH * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = 0.62;
    const segs = layout.arch === 'bridge_stone' ? 10 : 16;
    ctx.beginPath();
    for (let i = 1; i < segs; i++) {
      const lx = -spanW * 0.5 + (spanW * i) / segs;
      ctx.moveTo(lx, -deckH * 0.46); ctx.lineTo(lx, deckH * 0.42);
    }
    ctx.stroke();
    ctx.restore();
    const [bpx, bpy] = toS(-2.35, -0.15);
    _cpObliqueTileBuilding(ctx, bpx, bpy, u * 0.96, u * 0.72, P, { darkRoof: true, seed: seed + 161 });
  }

  // 8. Unified Painter's Algorithm (North -> South Y-Sorted Draw Queue!)
  const drawItems = [];

  for (const d of layout.districts) {
    const [, sy] = toS(d.rx, d.ry);
    drawItems.push({
      sortY: sy,
      draw: () => _cpDrawDistrictScene(ctx, d, toS, u, P, layout, place, seed + _cpHashStr(d.id)),
    });
  }

  for (const h of layout.houses) {
    const [hx, hy] = toS(h.x, h.y);
    drawItems.push({
      sortY: hy,
      draw: () => {
        const pw = h.w * u, ph = h.h * u;
        if (h.style === 'log') {
          _cpObliqueLogCabin(ctx, hx, hy, pw, ph, P, h.seed);
        } else if (h.style === 'thatch') {
          _cpObliqueThatchHouse(ctx, hx, hy, pw, ph, P, { shape: h.shape, yard: h.yard, seed: h.seed });
        } else if (h.shape === 'courtyard' || h.shape === 'U' || h.shape === 'L') {
          _cpObliqueCourtyard(ctx, hx, hy, pw * 1.18, ph * 1.18, P, { shape: h.shape, hasTree: h.hasTree, seed: h.seed });
        } else {
          _cpObliqueTileBuilding(ctx, hx, hy, pw, ph, P, { seed: h.seed });
        }
      },
    });
  }

  for (const yrt of layout.yurts) {
    const [yx, yy] = toS(yrt.x, yrt.y);
    drawItems.push({
      sortY: yy,
      draw: () => _cpObliqueYurt(ctx, yx, yy, yrt.r * u, P, yrt.chief, yrt.seed),
    });
  }

  for (const tr of layout.trees) {
    const [tx, ty] = toS(tr.x, tr.y);
    drawItems.push({
      sortY: ty,
      draw: () => _cpObliqueInkTree(ctx, tx, ty, tr.r * u, P, tr.kind, tr.seed),
    });
  }

  // Front (South) Fortification Wall Pass — sits cleanly in front of interior buildings, behind South Gatehouse!
  if (layout.isWalled && wallScreenPts) {
    drawItems.push({
      sortY: cy + hh - 0.5,
      draw: () => _cpDrawObliqueWallPoly(ctx, wallScreenPts, u, P, {
        closed: true,
        wallHeight: place.tier === 1 ? 0.50 : 0.42,
        seed: seed + 101,
        battlements: true,
        cliffSlopes: layout.arch === 'mountain',
        layerFilter: 'front',
        splitY: wallSplitY,
      }),
    });
  }

  // Oblique Gatehouse Pavilions (2-tier 문루) + Delicate Stone Crescent Barbicans (옹성) + Corner Watchtowers (각루)
  if (layout.isWalled && wallScreenPts) {
    if (layout.arch === 'mountain') {
      const sGate = wallScreenPts[Math.floor(wallScreenPts.length * 0.5)];
      const nTower = wallScreenPts[0];
      drawItems.push({
        sortY: nTower[1],
        draw: () => _cpObliqueTileBuilding(ctx, nTower[0], nTower[1], u * 0.96, u * 0.82, P, { doubleTier: true, darkRoof: true, seed: seed + 201 }),
      });
      drawItems.push({
        sortY: sGate[1] + 2,
        draw: () => _cpObliqueTileBuilding(ctx, sGate[0], sGate[1], u * 1.12, u * 0.88, P, { doubleTier: true, darkRoof: true, seed: seed + 203 }),
      });
    } else if (layout.arch === 'riverfort') {
      const nGate = wallScreenPts[4];
      drawItems.push({
        sortY: nGate[1],
        draw: () => _cpObliqueTileBuilding(ctx, nGate[0], nGate[1], u * 1.12, u * 0.88, P, { doubleTier: true, darkRoof: true, seed: seed + 205 }),
      });
      for (const idx of [0, 8]) {
        const pt = wallScreenPts[idx];
        drawItems.push({
          sortY: pt[1],
          draw: () => _cpObliqueTileBuilding(ctx, pt[0], pt[1], u * 0.82, u * 0.68, P, { darkRoof: true, seed: seed + 207 + idx }),
        });
      }
    } else {
      for (const ci of [0, 2, 4, 6]) {
        const [tx, ty] = wallScreenPts[ci];
        drawItems.push({
          sortY: ty,
          draw: () => _cpObliqueTileBuilding(ctx, tx, ty, u * (place.tier === 1 ? 0.88 : 0.72), u * (place.tier === 1 ? 0.72 : 0.60), P, { darkRoof: true, seed: seed + 210 + ci }),
        });
      }
      const gateSpecs = [
        { pt: wallScreenPts[1], ox: 0, oy: -u * 0.14, start: Math.PI, end: 0, outer: 'north' },
        { pt: wallScreenPts[5], ox: 0, oy: u * 0.24, start: 0, end: Math.PI, outer: 'south' },
        { pt: wallScreenPts[7], ox: -u * 0.14, oy: 0, start: Math.PI * 0.5, end: Math.PI * 1.5, outer: 'west' },
        { pt: wallScreenPts[3], ox: u * 0.14, oy: 0, start: -Math.PI * 0.5, end: Math.PI * 0.5, outer: 'east' },
      ];
      gateSpecs.forEach((g, gi) => {
        const [gx, gy] = g.pt;
        drawItems.push({
          sortY: gy + 1,
          draw: () => {
            // Delicate oblique crescent stone barbican (옹성 — low stone curve, NEVER thick black wire!)
            const rad = u * (place.tier === 1 ? 0.72 : 0.56);
            const bx = gx + g.ox, by = gy + g.oy;
            const arcPts = [];
            for (let s = 0; s <= 8; s++) {
              const a = g.start + (g.end - g.start) * (s / 8);
              arcPts.push([bx + Math.cos(a) * rad, by + Math.sin(a) * rad * 0.62]);
            }
            if (g.outer === 'north') {
              _cpDrawObliqueWallPoly(ctx, arcPts, u, P, { closed: false, wallHeight: 0.22, seed: seed + 220 + gi, battlements: false });
              _cpObliqueTileBuilding(ctx, gx, gy, u * (place.tier === 1 ? 1.18 : 0.96), u * (place.tier === 1 ? 0.94 : 0.78), P, { doubleTier: place.tier === 1, darkRoof: true, seed: seed + 230 + gi });
            } else {
              _cpObliqueTileBuilding(ctx, gx, gy, u * (place.tier === 1 ? 1.18 : 0.96), u * (place.tier === 1 ? 0.94 : 0.78), P, { doubleTier: place.tier === 1, darkRoof: true, seed: seed + 230 + gi });
              _cpDrawObliqueWallPoly(ctx, arcPts, u, P, { closed: false, wallHeight: 0.22, seed: seed + 220 + gi, battlements: false });
            }
          },
        });
      });
    }
  } else if (layout.isGate) {
    for (const gx of [-1.25, 0, 1.25]) {
      const [px, py] = toS(gx, 0);
      drawItems.push({
        sortY: py,
        draw: () => _cpObliqueTileBuilding(ctx, px, py, u * (gx === 0 ? 1.24 : 0.96), u * (gx === 0 ? 1.02 : 0.80), P, { doubleTier: gx === 0, darkRoof: true, seed: seed + 240 + Math.round(gx * 10) }),
      });
    }
  } else if (layout.isPalisade && wallScreenPts) {
    const [gx, gy] = wallScreenPts[5] || [cx, cy + hh * 0.92];
    drawItems.push({
      sortY: gy + 1,
      draw: () => _cpObliqueTileBuilding(ctx, gx, gy, u * 0.92, u * 0.74, P, { darkRoof: true, seed: seed + 251 }),
    });
  } else if (layout.isRelay) {
    for (const sx of [-layout.halfW * 0.92, layout.halfW * 0.92]) {
      const [px, py] = toS(sx, 0);
      drawItems.push({
        sortY: py,
        draw: () => _cpObliqueTileBuilding(ctx, px, py, u * 0.90, u * 0.78, P, { darkRoof: true, seed: seed + 260 + Math.round(sx) }),
      });
    }
  }

  // Sort strictly North -> South for authentic 2.5D overlapping depth!
  drawItems.sort((a, b) => a.sortY - b.sortY);
  for (let i = 0; i < drawItems.length; i++) {
    drawItems[i].draw();
  }

  // 9. Paper-Soaked Hand-Brushed District Labels (+ Cinnabar Brush Brackets ONLY on Hover/Select!)
  for (const d of layout.districts) {
    const [dx, dy] = toS(d.rx, d.ry);
    const dw = d.rw * u;
    const dh = d.rh * u;
    const isSel = d.id === selectedDistrictId;
    const isHov = d.id === hoveredDistrictId;

    if (isSel || isHov) {
      _cpDrawDistrictSelectionBrackets(ctx, dx, dy, dw, dh, P, isSel);
    }

    const maxFitFs = (dw * 1.18) / Math.max(2.2, (d.name || '').length * 0.90);
    const fontSize = Math.min(18, Math.max(u * 0.34, 0), maxFitFs);
    if (fontSize >= 5.0 && d.name) {
      const lblFade = _cpSmoothstep(5.0, 7.2, fontSize);
      const labelY = dy + dh * 0.42;
      ctx.save();
      ctx.globalAlpha = 1;
      drawPaperInkText(ctx, d.name, dx, labelY, {
        fontSize,
        fontWeight: (isSel || d.kind === 'palace') ? '700' : '600',
        color: (isSel || isHov) ? P.seal : P.ink,
        paperTone: P.paperBreath,
        alpha: alpha * lblFade,
        night,
        align: 'center',
        baseline: 'middle',
        softClear: true,
        letterSpacing: fontSize >= 10 ? fontSize * 0.04 : 0,
      });
      ctx.restore();
    }
  }

  // 10. Hand-Brushed Calligraphy Title Cartouche above North Perimeter
  const titleSize = Math.min(34, u * (place.tier === 1 ? 0.68 : 0.64));
  if (titleSize >= 6.0) {
    const titleText = getPlanTitle(place);
    const ty = cy - hh - u * (layout.isWalled ? 1.38 : 1.02);
    ctx.save();
    ctx.globalAlpha = 1;
    drawPaperInkText(ctx, titleText, cx, ty, {
      fontSize: titleSize,
      fontWeight: '700',
      color: P.ink,
      paperTone: P.paperBreath,
      alpha: alpha * _cpSmoothstep(6.0, 8.8, titleSize),
      night,
      align: 'center',
      baseline: 'bottom',
      softClear: true,
      letterSpacing: titleSize * 0.07,
      fontRole: 'grand',
    });
    ctx.restore();
  }

  ctx.restore();
}

// Returns world-km center of a settlement's district (uses Combination Y customDistricts when active)
export function getDistrictWorldCenter(place, dist) {
  if (!place || !dist) return [place?.x || 0, place?.y || 0];
  const entry = _cpGetManifestEntry(place);
  if (entry) {
    const cd = _cpResolveCustomDistrict(place, entry, dist);
    const bounds = getComboYPlateBoundsKm(place);
    return [bounds.x0 + cd.nx * bounds.w, bounds.y0 + cd.ny * bounds.h];
  }
  const unitKm = getCityUnitKm(place);
  let dx = (Number(dist.rx) || 0) * unitKm;
  let dy = (Number(dist.ry) || 0) * unitKm;
  const arch = resolveSettlementArchetype(place);
  if ((arch === 'bridge_stone' || arch === 'bridge_wood') && Number.isFinite(place.angle)) {
    let a = place.angle;
    if (a > Math.PI * 0.5) a -= Math.PI;
    if (a <= -Math.PI * 0.5) a += Math.PI;
    const c = Math.cos(a), s = Math.sin(a);
    return [place.x + dx * c - dy * s, place.y + dx * s + dy * c];
  }
  return [place.x + dx, place.y + dy];
}

// Hit-test clickable interior landmarks for ALL 82 detailed settlements
export function hitTestCityDistrict(place, wx, wy) {
  if (!hasDetailedPlan(place)) return null;
  const districts = getEffectiveDistricts(place);
  if (!districts || !districts.length) return null;

  // Combination Y oblique polygon & 황지 제첨 cartouche hit-testing
  const entry = _cpGetManifestEntry(place);
  if (entry) {
    const bounds = getComboYPlateBoundsKm(place);
    const u = (wx - bounds.x0) / bounds.w;
    const v = (wy - bounds.y0) / bounds.h;
    if (u < -0.04 || u > 1.04 || v < -0.04 || v > 1.04) return null;

    // 1. Direct click on a 황지 제첨 slip takes top priority
    let bestSlip = null;
    let bestSlipDist = Infinity;
    for (const d of districts) {
      const cd = _cpResolveCustomDistrict(place, entry, d);
      const du = Math.abs(u - cd.nx);
      const dv = Math.abs(v - cd.ny);
      if (du <= 0.056 && dv <= 0.028) {
        const dist = du * du + dv * dv;
        if (dist < bestSlipDist) {
          bestSlipDist = dist;
          bestSlip = d;
        }
      }
    }
    if (bestSlip) return bestSlip;

    // 2. Oblique parallelogram polygon hit-test (poly_norm), then rect_norm fallback
    for (const d of districts) {
      const cd = _cpResolveCustomDistrict(place, entry, d);
      if (Array.isArray(cd.poly_norm) && cd.poly_norm.length >= 3) {
        if (_cpComboPointInPoly(u, v, cd.poly_norm)) return d;
      } else if (Array.isArray(cd.rect_norm) && cd.rect_norm.length === 4) {
        const [x0, y0, x1, y1] = cd.rect_norm;
        if (u >= x0 && u <= x1 && v >= y0 && v <= y1) return d;
      }
    }
    return null;
  }

  // Fallback for offline portable HTML without baked places manifest
  const unitKm = getCityUnitKm(place);
  const dx = (wx - place.x) / unitKm;
  const dy = (wy - place.y) / unitKm;

  const arch = resolveSettlementArchetype(place);
  const isBridge = arch === 'bridge_stone' || arch === 'bridge_wood';
  let lx = dx, ly = dy;
  if (isBridge && Number.isFinite(place.angle)) {
    let a = place.angle;
    if (a > Math.PI * 0.5) a -= Math.PI;
    if (a <= -Math.PI * 0.5) a += Math.PI;
    const c = Math.cos(-a), s = Math.sin(-a);
    lx = dx * c - dy * s;
    ly = dx * s + dy * c;
  }

  for (const d of districts) {
    if (Math.abs(lx - d.rx) <= d.rw * 0.5 && Math.abs(ly - d.ry) <= d.rh * 0.5) {
      return d;
    }
  }
  return null;
}

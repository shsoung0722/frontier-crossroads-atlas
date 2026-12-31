// ============================================================================
// Universal East Asian Ink-Scroll Settlement Interior Plan Renderer (6x..45x)
// ----------------------------------------------------------------------------
// Unfolds ALL 82 settlements, forts, relays, towns, villages, dunjeon camps,
// river/sea ports, markets, nomad camps, mines, bridges & mountain passes into
// authentic hand-brushed East Asian ink-and-wash architectural plans:
//   - Curved-eave tile roofs (팔작/우진각), ㅁ/ㄷ/ㄱ courtyard compounds (중정),
//     top-down straw-hatched thatched cottages (초가+헛간+텃밭), felt yurts
//   - Dense residential wards & inn alleys populating naturally around plazas,
//     seamlessly blended onto real baked 4K rivers/terrain (zero opaque water
//     boxes or floating field tickets!)
//   - Contextual facilities: post-roads & horse paddocks (역참), walled 읍성,
//     curved watermill brooks (수차촌), climbing kilns (가마촌), stout timber
//     stockades (둔전), stone quays & moored junks (포구/나루), awning stalls
//     (장시), circular clan ordo yurts & springs (초원), adits & smelters (광산),
//     oriented bridge spans on real rivers (교량), hachured cliff passes (협로)
//   - Clickable interior districts for every place (canonical or auto-synthesized)
// ============================================================================

import { makeRng, hash2, strokeHandInked, strokeBrushLine, drawPaperInkText } from './InkBrush.js';

const _CP_LAYOUT_CACHE = new Map();
const _CP_DISTRICT_CACHE = new Map();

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

// Subdivide a polyline so hand-inked Catmull-Rom walls keep crisp architectural corners (never ballooning!)
function _cpSubdividePoly(pts, closed = false, segsPerEdge = 4) {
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

// Resolve rich architectural archetype for ANY of the 82 places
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

// Physical blueprint scale in world km per local unit (generous detail at 15x..30x, zero inter-place collisions!)
export function getCityUnitKm(place) {
  const arch = resolveSettlementArchetype(place);
  if (arch === 'capital') return 2.55;
  if (place?.tier === 1) return 2.30;
  if (arch === 'bridge_stone' || arch === 'bridge_wood' || arch === 'pass') return 1.80;
  if (place?.tier === 2) return 2.10;
  return 1.92;
}

// Contextual Korean cartographic suffix (used in drawer UI)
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

// Deduplicated authentic Korean map title (never stutters "역참 역참도" or "도성 도성도"!)
export function getPlanTitle(place) {
  const name = String(place?.name || '').trim();
  const suffix = getPlanTitleSuffix(place);
  const stem = suffix.endsWith('도') ? suffix.slice(0, -1) : suffix;

  // Natural compound endings that take direct "도" (e.g. 설벽산성도, 삼합 부석교도, 현령 고개도, 사르탄 대마시도)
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
    return '도성 내부 확대 (22×)';
  }
  if (arch === 'relay') return '역참 내부 확대 (18×)';
  if (arch === 'port' || arch === 'confluence') return '포구 내부 확대 (18×)';
  if (arch === 'nomad') return '영지 내부 확대 (18×)';
  if (arch === 'bridge_stone' || arch === 'bridge_wood') return '교량 상세 확대 (18×)';
  if (arch === 'pass') return '협로 지형 확대 (18×)';
  if (arch === 'dunjeon') return '둔전 내부 확대 (18×)';
  if (arch === 'town') return '읍성 내부 확대 (20×)';
  if (arch === 'market') return '장시 내부 확대 (18×)';
  if (arch === 'mine') return '광산 내부 확대 (18×)';
  if (arch === 'fort_post' || arch === 'gate') return '관방 내부 확대 (18×)';
  return '마을 내부 확대 (18×)';
}

// Synthesize concise, crisp, clickable interior landmarks for every place without hand-authored districts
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
      { id: 'auto_ward', name: isForest ? '통나무 촌락' : '초가·텃밭길', kind: 'ward', rx: -2.1, ry: 1.65, rw: 2.9, rh: 1.65,
        desc: isForest ? '침엽수 숲 개간지에 낮게 자리 잡은 사냥꾼과 화전민의 거처.' : '초가 본채와 ㄱ자 헛간, 채소 텃밭이 어우러진 고즈넉한 마을 골목.' },
      { id: 'auto_work', name: isForest ? '모피 건조장' : (isOrchard ? '과수·약초터' : (isReed ? '갈대 나루' : '공동 타작마당')), kind: isReed ? 'port' : 'warehouse', rx: 2.2, ry: 1.25, rw: 2.5, rh: 1.55,
        desc: isForest ? '잡아 온 짐승 가죽과 건육을 손질하는 목조 건조대.' : (isOrchard ? '산록 과실과 채취한 약초를 말려 묶어 두는 채반 마당.' : (isReed ? '강변 갈대숲 사이에 댄 작은 나룻배와 어구 보관처.' : '수확한 벼와 잡곡을 털고 쌓아 두는 햇볕 바른 공동 타작터.')) },
    ];
  } else if (arch === 'dunjeon') {
    const isHQ = txt.includes('본영');
    list = [
      { id: 'auto_cmd', name: isHQ ? '둔전 본영' : '둔전 감관소', kind: 'palace', rx: 0, ry: -1.85, rw: 2.85, rh: 1.65,
        desc: '군농(軍農) 둔전의 종자 배분·수확량·경계 근무를 지휘하는 목책 내 관사.' },
      { id: 'auto_drill', name: '병영·연병장', kind: 'paddock', rx: -2.25, ry: 0.45, rw: 2.35, rh: 1.55,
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
      { id: 'auto_bks', name: '병영·봉수대', kind: 'barracks', rx: 2.25, ry: 1.0, rw: 2.35, rh: 1.55,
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
      { id: 'auto_bcn', name: '능선 봉수대', kind: 'barracks', rx: -2.25, ry: -1.65, rw: 2.25, rh: 1.45,
        desc: '고개를 넘는 적정과 상단을 가장 먼저 포착해 신호를 보내는 돌초소.' },
      { id: 'auto_shrine', name: '고개 주막·서낭당', kind: 'ward', rx: 2.25, ry: 1.65, rw: 2.55, rh: 1.5,
        desc: '험준한 고개를 넘기 전 숨을 고르고 무사를 비는 돌무더기 서낭당과 주막.' },
    ];
  }

  _CP_DISTRICT_CACHE.set(key, list);
  return list;
}

// ---- Deterministic Architectural Blueprint Layout Synthesizer ----

function _cpGetLayout(place) {
  const arch = resolveSettlementArchetype(place);
  const districts = getEffectiveDistricts(place);
  const seed = _cpSeed(place);
  const cacheKey = `${place.id}_${arch}_${seed}_${districts.length}_${place.angle ?? 'n'}`;
  if (_CP_LAYOUT_CACHE.has(cacheKey)) return _CP_LAYOUT_CACHE.get(cacheKey);

  const rng = makeRng(seed);
  const name = String(place.name || '');

  const isWalled = ['capital', 'garrison', 'citadel', 'riverfort', 'mountain', 'fort_post'].includes(arch)
    || (arch === 'town' && (name.includes('현성') || name.includes('읍')));
  const isGate = arch === 'gate';
  const isPalisade = ['market', 'mine', 'dunjeon'].includes(arch)
    || (arch === 'town' && !isWalled)
    || (arch === 'fort_post' && name.includes('목책'))
    || (arch === 'relay' && name.includes('목책'));
  const isBridge = arch === 'bridge_stone' || arch === 'bridge_wood';
  const isPass = arch === 'pass';
  const isNomad = arch === 'nomad';
  const isPort = arch === 'port' || arch === 'confluence';
  const isRelay = arch === 'relay';
  const isVillage = arch === 'village_rural' || arch === 'village_watermill' || arch === 'village_kiln' || arch === 'exile';

  let halfW = 5.2, halfH = 4.5;
  if (arch === 'capital') { halfW = 6.9; halfH = 6.4; }
  else if (arch === 'garrison' || arch === 'confluence') { halfW = 6.0; halfH = 5.4; }
  else if (isGate) { halfW = 5.6; halfH = 6.0; }
  else if (arch === 'town' || arch === 'market') { halfW = 5.2; halfH = 4.6; }
  else if (isRelay) { halfW = 5.2; halfH = 4.2; }
  else if (arch === 'dunjeon') { halfW = 5.0; halfH = 4.4; }
  else if (isPort) { halfW = 5.2; halfH = 4.2; }
  else if (isNomad) { halfW = 5.0; halfH = 4.5; }
  else if (isBridge) { halfW = 5.4; halfH = 3.6; }
  else if (isPass) { halfW = 5.0; halfH = 4.6; }
  else if (isVillage) { halfW = 4.9; halfH = 4.2; }

  // Residential ward districts ('ward') ALLOW authentic houses right inside them so village alleys teem with life!
  const overlapsSolidDistrict = (x, y, w, h, pad = 0.22) => {
    for (const d of districts) {
      if (d.kind === 'ward' && String(d.id || '').startsWith('auto_')) continue;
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
  const props = [];

  // --- 1. Populate Buildings / Yurts ---
  if (isNomad) {
    // Bustling circular clan rings of 34-42 felt yurts (게르) around the chief's grand ordo!
    yurts.push({ x: 0, y: -1.05, r: 0.72, chief: true, seed: seed + 1 });
    const ringCounts = [9, 16, 20];
    const ringRadii = [1.75, 2.95, 4.15];
    for (let ri = 0; ri < ringCounts.length; ri++) {
      const cnt = ringCounts[ri];
      const baseR = ringRadii[ri];
      for (let i = 0; i < cnt; i++) {
        const ang = (i / cnt) * Math.PI * 2 + (rng() - 0.5) * 0.24 + ri * 0.35;
        const rad = baseR + (rng() - 0.5) * 0.42;
        const x = Math.cos(ang) * rad;
        const y = Math.sin(ang) * rad * 0.88;
        if (overlapsSolidDistrict(x, y, 0.65, 0.65, 0.12)) continue;
        if (rng() < 0.14) continue;
        yurts.push({ x, y, r: 0.28 + rng() * 0.17, chief: false, seed: seed + ri * 40 + i });
      }
    }
    props.push({ type: 'paddock', x: -2.45, y: 1.25, w: 2.35, h: 1.5, rot: -0.10, hasStable: false, seed: seed + 71 });
    if (name.includes('오아시스') || name.includes('우물') || name.includes('건천')) {
      props.push({ type: 'oasis_pool', x: 2.45, y: 0.72, rx: 1.05, ry: 0.68, seed: seed + 88 });
    } else {
      props.push({ type: 'stalls', x: 2.45, y: 0.72, w: 1.9, h: 1.1, rows: 2, seed: seed + 89 });
    }
  } else if (isBridge) {
    // Bustling bridgehead cottages, taverns & waiting cart yards on BOTH riverbanks!
    const bankXs = [-4.6, -3.9, -3.2, -2.55, 2.55, 3.25, 3.95, 4.65];
    for (const bx of bankXs) {
      for (let gy = -2.85; gy <= 2.85; gy += 0.66) {
        if (Math.abs(gy) < 0.64) continue;
        const x = bx + (rng() - 0.5) * 0.28;
        const y = gy + (rng() - 0.5) * 0.24;
        if (overlapsSolidDistrict(x, y, 0.50, 0.40, 0.14)) continue;
        if (rng() < 0.30) continue;
        const thatched = rng() < 0.62;
        houses.push({
          x, y,
          w: 0.44 + rng() * 0.26,
          h: 0.28 + rng() * 0.16,
          rot: (rng() - 0.5) * 0.22,
          thatched,
          shape: (!thatched && rng() < 0.38) ? 'L' : (thatched && rng() < 0.32 ? 'L' : 'rect'),
          yard: thatched && rng() < 0.50,
          seed: seed + houses.length * 13,
        });
      }
    }
    for (let i = 0; i < 4; i++) {
      boats.push({
        x: (rng() - 0.5) * 0.95,
        y: (i < 2 ? -1.85 - i * 0.78 : 1.85 + (i - 2) * 0.78),
        ang: Math.PI * 0.5 + (rng() - 0.5) * 0.20,
        len: 0.72 + rng() * 0.24,
      });
    }
  } else if (isPass) {
    props.push({ type: 'beacon', x: -2.25, y: -1.65, r: 0.58, seed: seed + 12 });
    props.push({ type: 'cairn', x: 1.38, y: 0.85, r: 0.40, seed: seed + 19 });
    const spots = [
      [2.15, 1.45], [2.85, 1.85], [1.75, 2.20], [2.55, 2.45],
      [1.95, 0.85], [-1.75, -2.35], [-2.85, -1.05], [-2.45, -2.55], [2.75, 0.95],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [sx, sy] = spots[i];
      if (overlapsSolidDistrict(sx, sy, 0.48, 0.36, 0.10)) continue;
      houses.push({
        x: sx, y: sy,
        w: 0.48 + rng() * 0.26, h: 0.32 + rng() * 0.16,
        rot: (rng() - 0.5) * 0.32,
        thatched: i !== 5 && i !== 6,
        shape: i === 0 || i === 5 ? 'L' : 'rect',
        yard: i < 4,
        seed: seed + i * 29,
      });
    }
  } else {
    const denseUrban = ['capital', 'garrison', 'citadel', 'riverfort', 'confluence', 'town', 'market'].includes(arch);
    const cell = denseUrban ? 0.56 : (isRelay || arch === 'dunjeon' || isPort ? 0.58 : 0.62);
    const targetCount = arch === 'capital' ? 285
      : (arch === 'garrison' || arch === 'confluence' ? 195
      : (arch === 'town' || arch === 'market' ? 130
      : (isRelay || isPort || arch === 'dunjeon' ? 88 : 68)));

    const thatchProb = arch === 'capital' ? 0.08
      : (arch === 'garrison' || arch === 'citadel' || arch === 'riverfort' ? 0.18
      : (arch === 'town' || arch === 'confluence' ? 0.40
      : (isRelay || isPort || arch === 'market' ? 0.54
      : (arch === 'dunjeon' ? 0.66 : 0.82))));

    for (let gx = -halfW + 0.52; gx <= halfW - 0.52; gx += cell) {
      for (let gy = -halfH + 0.52; gy <= halfH - 0.52; gy += cell) {
        if (houses.length >= targetCount) break;
        const jit = denseUrban ? 0.20 : 0.28;
        const x = gx + (rng() - 0.5) * jit;
        const y = gy + (rng() - 0.5) * jit;

        if (isRelay) {
          if (Math.abs(y) < 0.58) continue; // Wide imperial post road
          if (Math.abs(x) < 0.36 && Math.abs(y) < 2.2) continue;
        } else if (isPort) {
          if (y > 1.38) continue; // Stone quay & waterfront channel
          if (Math.abs(x) < 0.38) continue;
        } else if (arch === 'village_watermill') {
          const dBrook = Math.abs(y - (-0.36 * x + 0.22 + Math.sin(x * 0.48) * 0.22));
          if (dBrook < 0.60) continue;
          if (Math.hypot(x + 0.7, y + 0.45) < 1.05) continue;
        } else if (isVillage) {
          const dLane = Math.abs(y - Math.sin(x * 0.55) * 0.45);
          if (dLane < 0.42) continue;
          if (Math.hypot(x + 0.35, y + 0.45) < 1.02) continue;
        } else {
          if (Math.abs(x) < 0.40 || Math.abs(y) < 0.40) continue;
          if (arch === 'capital' && Math.abs(x - 2.35) < 0.64) continue;
          if (isGate && Math.abs(x) < 1.15) continue;
        }

        const rn = Math.hypot(x / halfW, y / halfH);
        if (isWalled && (Math.abs(x) > halfW - 0.48 || Math.abs(y) > halfH - 0.48)) continue;
        if (isPalisade && (Math.abs(x) > halfW - 0.44 || Math.abs(y) > halfH - 0.44)) continue;
        if (!isWalled && !isPalisade && rn > 0.94 + rng() * 0.14) continue;
        if ((arch === 'mountain' || arch === 'citadel' || arch === 'fort_post') && rn > 0.92) continue;
        if (overlapsSolidDistrict(x, y, 0.50, 0.40, 0.18)) continue;

        const skipProb = denseUrban ? 0.16 : (isVillage ? 0.26 : 0.20);
        if (rng() < skipProb) continue;

        const thatched = rng() < thatchProb;
        const horizontal = rng() < 0.58;
        const scaleBoost = isVillage || isRelay ? 1.10 : 1.0;
        const w = (horizontal ? (0.36 + rng() * 0.28) : (0.24 + rng() * 0.16)) * scaleBoost;
        const h = (horizontal ? (0.24 + rng() * 0.16) : (0.36 + rng() * 0.28)) * scaleBoost;

        let shape = 'rect';
        if (!thatched) {
          const rSh = rng();
          if (rSh < (arch === 'capital' ? 0.34 : 0.22)) shape = 'courtyard';
          else if (rSh < 0.46) shape = 'U';
          else if (rSh < 0.66) shape = 'L';
        } else if (rng() < 0.38) {
          shape = 'L';
        }

        const rot = (isWalled || isPalisade || isRelay)
          ? (rng() - 0.5) * 0.08
          : (rng() - 0.5) * 0.36;

        houses.push({
          x, y, w, h, rot, thatched, shape,
          yard: thatched && rng() < 0.55,
          hasTree: !thatched && shape === 'courtyard' && rng() < 0.5,
          seed: seed + houses.length * 17,
        });
      }
    }

    // --- 2. Contextual Special Architectural Props ---
    if (isRelay) {
      props.push({ type: 'paddock', x: 2.48, y: -1.72, w: 2.45, h: 1.72, rot: 0, hasStable: true, seed: seed + 101 });
      props.push({ type: 'well', x: -0.58, y: 0.56, r: 0.24, seed: seed + 102 });
      props.push({ type: 'guardian_tree', x: -0.96, y: 0.42, r: 0.48, seed: seed + 103 });
      props.push({ type: 'stalls', x: 1.05, y: 0.92, w: 2.2, h: 0.52, rows: 1, seed: seed + 104 });
    } else if (arch === 'town') {
      props.push({ type: 'stalls', x: 2.35, y: 1.35, w: 2.05, h: 1.15, rows: 2, seed: seed + 111 });
      props.push({ type: 'well', x: -0.75, y: 0.72, r: 0.24, seed: seed + 112 });
      props.push({ type: 'guardian_tree', x: -1.12, y: 0.78, r: 0.48, seed: seed + 113 });
      if (name.includes('도기')) {
        props.push({ type: 'kiln', x: -2.55, y: 0.35, w: 1.85, h: 1.05, seed: seed + 114 });
      }
    } else if (arch === 'village_watermill') {
      props.push({ type: 'watermill', x: 1.95, y: -1.0, r: 0.65, seed: seed + 121 });
      props.push({ type: 'guardian_tree', x: -0.85, y: -0.52, r: 0.58, seed: seed + 122 });
      props.push({ type: 'well', x: -0.35, y: -0.32, r: 0.25, seed: seed + 123 });
    } else if (arch === 'village_kiln') {
      props.push({ type: 'kiln', x: -1.85, y: -1.55, w: 2.3, h: 1.2, seed: seed + 131 });
      props.push({ type: 'well', x: 0.52, y: 0.52, r: 0.24, seed: seed + 132 });
      props.push({ type: 'guardian_tree', x: 0.94, y: 0.42, r: 0.50, seed: seed + 133 });
    } else if (arch === 'village_rural' || arch === 'exile') {
      props.push({ type: 'guardian_tree', x: -0.58, y: -0.48, r: 0.58, seed: seed + 141 });
      props.push({ type: 'well', x: -0.08, y: -0.30, r: 0.24, seed: seed + 142 });
    } else if (arch === 'dunjeon') {
      props.push({ type: 'well', x: 0.55, y: 0.22, r: 0.23, seed: seed + 151 });
      props.push({ type: 'paddock', x: -2.25, y: 0.45, w: 2.0, h: 1.2, rot: 0, hasStable: false, seed: seed + 152 });
    } else if (arch === 'market') {
      props.push({ type: 'stalls', x: 0, y: 0.15, w: 3.0, h: 1.5, rows: 3, seed: seed + 161 });
      props.push({ type: 'paddock', x: -2.65, y: 2.15, w: 2.15, h: 1.2, rot: 0, hasStable: false, seed: seed + 162 });
    } else if (arch === 'mine') {
      props.push({ type: 'adit', x: -2.05, y: -1.7, w: 2.15, h: 1.15, seed: seed + 171 });
      props.push({ type: 'kiln', x: 2.05, y: -0.95, w: 1.85, h: 1.05, seed: seed + 172 });
    } else if (arch === 'fort_post' || arch === 'mountain') {
      props.push({ type: 'beacon', x: 2.25, y: 1.0, r: 0.46, seed: seed + 181 });
    }

    if (isPort) {
      props.push({ type: 'jetty', x: -1.15, y: 1.62, len: 1.48, w: 0.46, seed: seed + 191 });
      props.push({ type: 'jetty', x: 1.42, y: 1.68, len: 1.32, w: 0.42, seed: seed + 192 });
      if (name.includes('염전')) {
        props.push({ type: 'saltpan', x: -2.3, y: -0.4, w: 2.25, h: 1.4, seed: seed + 193 });
      }
    }
  }

  // --- 3. Clustered Organic Suburban Terraced Farmlands (ZERO fields in nomad steppe or sheer cliff passes!) ---
  if (!isNomad && !isPass) {
    const clusterCount = (arch === 'mine' || arch === 'citadel' || arch === 'fort_post')
      ? 2
      : (arch === 'dunjeon' ? 6 : 5);
    for (let c = 0; c < clusterCount; c++) {
      const baseAng = (c / clusterCount) * Math.PI * 2 + (rng() - 0.5) * 0.45 + 0.35;
      if (isPort && Math.sin(baseAng) > 0.15) continue;
      if (isRelay && Math.abs(Math.sin(baseAng)) < 0.28) continue;
      if (isBridge && Math.abs(Math.cos(baseAng)) < 0.46) continue;
      const plotsInCluster = 2 + Math.floor(rng() * 3);
      const baseDist = Math.max(halfW, halfH) + 0.65 + rng() * 1.15;
      const cx0 = Math.cos(baseAng) * baseDist;
      const cy0 = Math.sin(baseAng) * baseDist * 0.85;
      const baseRot = arch === 'dunjeon' ? (rng() - 0.5) * 0.12 : (baseAng + Math.PI * 0.5 + (rng() - 0.5) * 0.3);
      const cosA = Math.cos(baseRot), sinA = Math.sin(baseRot);
      for (let pIdx = 0; pIdx < plotsInCluster; pIdx++) {
        const fw = 1.25 + rng() * 1.15;
        const fh = 0.82 + rng() * 0.72;
        const offU = (pIdx - (plotsInCluster - 1) * 0.5) * 1.38;
        const offV = ((pIdx % 2) - 0.5) * 0.72;
        farms.push({
          x: cx0 + offU * cosA - offV * sinA,
          y: cy0 + offU * sinA + offV * cosA,
          w: fw, h: fh,
          rot: baseRot + (rng() - 0.5) * 0.12,
          stripes: 3 + Math.floor(rng() * 3),
          curved: arch !== 'dunjeon',
          seed: seed + 300 + c * 11 + pIdx,
        });
      }
    }
  }

  // --- 4. Organic Ink-Wash Pines & Weeping Willows ---
  const treeCount = isNomad ? 10 : (isPass ? 22 : (isVillage || isRelay ? 32 : 38));
  for (let i = 0; i < treeCount; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = Math.max(halfW, halfH) + 0.45 + rng() * 3.1;
    const tx = Math.cos(ang) * dist;
    const ty = Math.sin(ang) * dist * 0.86;
    if (isPort && ty > 1.55) continue;
    if (isRelay && Math.abs(ty) < 0.85) continue;
    if (isBridge && Math.abs(tx) < 1.8) continue;
    if (isPass && Math.abs(tx) < 1.5) continue;
    const isWillow = (isPort || arch === 'village_watermill' || arch === 'capital' || arch === 'confluence' || isBridge || name.includes('버들') || name.includes('갈대')) && rng() < 0.48;
    trees.push({
      x: tx, y: ty,
      r: 0.25 + rng() * 0.24,
      kind: isWillow ? 'willow' : 'pine',
      seed: seed + 500 + i * 7,
    });
  }

  // --- 5. Moored Wooden Junks / Sampans / Log Rafts ---
  if (isPort || arch === 'capital' || arch === 'riverfort') {
    const isTimber = name.includes('벌목');
    const bxBase = arch === 'capital' ? 2.35 : 0;
    const byBase = arch === 'capital' ? 3.4 : (arch === 'riverfort' ? 4.2 : 2.85);
    const nBoats = isPort ? 7 : 6;
    for (let i = 0; i < nBoats; i++) {
      boats.push({
        x: bxBase + (i - (nBoats - 1) * 0.5) * (arch === 'capital' ? 0.16 : 1.15) + (rng() - 0.5) * 0.32,
        y: byBase + (arch === 'capital' ? (i - 2.5) * 0.72 : (rng() - 0.5) * 0.65),
        ang: arch === 'capital' ? Math.PI * 0.5 + (rng() - 0.5) * 0.14 : (rng() - 0.5) * 0.24,
        len: 0.64 + rng() * 0.32,
        raft: isTimber && i % 2 === 0,
      });
    }
  }

  const layout = {
    arch, halfW, halfH,
    isWalled, isGate, isPalisade, isBridge, isPass, isNomad, isPort, isRelay, isVillage,
    houses, yurts, farms, trees, boats, props,
    districts,
  };
  _CP_LAYOUT_CACHE.set(cacheKey, layout);
  return layout;
}

// ---- High-Craft East Asian Architectural Drawing Primitives ----

function _cpDrawTileBlock(ctx, x, y, w, h, P, fill, ridgeCol) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const flare = Math.min(w, h) * 0.08;

  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ctx.roundRect(x - hw + 1.5, y - hh + 1.8, w, h, Math.max(0.8, flare * 0.4));
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x - hw - flare * 0.35, y - hh - flare * 0.2);
  ctx.quadraticCurveTo(x, y - hh + flare * 0.45, x + hw + flare * 0.35, y - hh - flare * 0.2);
  ctx.quadraticCurveTo(x + hw - flare * 0.35, y, x + hw + flare * 0.35, y + hh + flare * 0.2);
  ctx.quadraticCurveTo(x, y + hh - flare * 0.45, x - hw - flare * 0.35, y + hh + flare * 0.2);
  ctx.quadraticCurveTo(x - hw + flare * 0.35, y, x - hw - flare * 0.35, y - hh - flare * 0.2);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = Math.max(0.65, Math.min(1.35, Math.min(w, h) * 0.085));
  ctx.lineJoin = 'round';
  ctx.stroke();

  const longSide = Math.max(w, h);
  const shortSide = Math.min(w, h);
  if (longSide >= 12 && shortSide >= 6) {
    ctx.strokeStyle = P.tileRib;
    ctx.lineWidth = Math.max(0.42, shortSide * 0.04);
    const ribs = Math.min(7, Math.max(3, Math.floor(longSide / 4.2)));
    ctx.beginPath();
    if (w >= h) {
      for (let i = 1; i < ribs; i++) {
        const rx = x - hw + (w * i) / ribs;
        ctx.moveTo(rx, y - hh * 0.86); ctx.lineTo(rx, y + hh * 0.86);
      }
    } else {
      for (let i = 1; i < ribs; i++) {
        const ry = y - hh + (h * i) / ribs;
        ctx.moveTo(x - hw * 0.86, ry); ctx.lineTo(x + hw * 0.86, ry);
      }
    }
    ctx.stroke();
  }

  ctx.strokeStyle = ridgeCol || P.roofHi;
  ctx.lineWidth = Math.max(0.65, Math.min(1.25, shortSide * 0.11));
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (w >= h) {
    const rHalf = Math.max(0, hw - hh * 0.45);
    ctx.moveTo(x - rHalf, y); ctx.lineTo(x + rHalf, y);
    if (shortSide >= 7) {
      ctx.moveTo(x - rHalf, y); ctx.lineTo(x - hw * 0.92, y - hh * 0.92);
      ctx.moveTo(x - rHalf, y); ctx.lineTo(x - hw * 0.92, y + hh * 0.92);
      ctx.moveTo(x + rHalf, y); ctx.lineTo(x + hw * 0.92, y - hh * 0.92);
      ctx.moveTo(x + rHalf, y); ctx.lineTo(x + hw * 0.92, y + hh * 0.92);
    }
  } else {
    const rHalf = Math.max(0, hh - hw * 0.45);
    ctx.moveTo(x, y - rHalf); ctx.lineTo(x, y + rHalf);
    if (shortSide >= 7) {
      ctx.moveTo(x, y - rHalf); ctx.lineTo(x - hw * 0.92, y - hh * 0.92);
      ctx.moveTo(x, y - rHalf); ctx.lineTo(x + hw * 0.92, y - hh * 0.92);
      ctx.moveTo(x, y + rHalf); ctx.lineTo(x - hw * 0.92, y + hh * 0.92);
      ctx.moveTo(x, y + rHalf); ctx.lineTo(x + hw * 0.92, y + hh * 0.92);
    }
  }
  ctx.stroke();
}

function _cpDrawTileRoof(ctx, x, y, w, h, rot, P, {
  shape = 'rect',
  fill = null,
  ridgeCol = null,
  hasTree = false,
  seed = 1,
} = {}) {
  const roofFill = fill || P.roof;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  if (shape === 'courtyard' && w >= 9 && h >= 9) {
    const t = Math.max(2.4, Math.min(w, h) * 0.27);
    ctx.fillStyle = P.yard;
    ctx.fillRect(-w * 0.46, -h * 0.46, w * 0.92, h * 0.92);
    _cpDrawTileBlock(ctx, 0, -h * 0.5 + t * 0.5, w, t, P, roofFill, ridgeCol);
    _cpDrawTileBlock(ctx, 0, h * 0.5 - t * 0.5, w, t, P, roofFill, ridgeCol);
    _cpDrawTileBlock(ctx, -w * 0.5 + t * 0.5, 0, t, h - t * 1.4, P, roofFill, ridgeCol);
    _cpDrawTileBlock(ctx, w * 0.5 - t * 0.5, 0, t, h - t * 1.4, P, roofFill, ridgeCol);
    if (hasTree && w >= 14) {
      _cpDrawInkTree(ctx, w * 0.08, -h * 0.04, Math.min(w, h) * 0.14, P, 'pine', seed + 3);
    }
  } else if (shape === 'U' && w >= 8 && h >= 7) {
    const t = Math.max(2.2, Math.min(w, h) * 0.30);
    ctx.fillStyle = P.yard;
    ctx.fillRect(-w * 0.46, -h * 0.42, w * 0.92, h * 0.86);
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.6, t * 0.22);
    ctx.beginPath();
    ctx.moveTo(-w * 0.48, h * 0.45); ctx.lineTo(-w * 0.14, h * 0.45);
    ctx.moveTo(w * 0.14, h * 0.45); ctx.lineTo(w * 0.48, h * 0.45);
    ctx.stroke();
    _cpDrawTileBlock(ctx, 0, -h * 0.5 + t * 0.5, w, t, P, roofFill, ridgeCol);
    _cpDrawTileBlock(ctx, -w * 0.5 + t * 0.5, 0.08 * h, t, h * 0.72, P, roofFill, ridgeCol);
    _cpDrawTileBlock(ctx, w * 0.5 - t * 0.5, 0.08 * h, t, h * 0.72, P, roofFill, ridgeCol);
  } else if (shape === 'L' && w >= 7 && h >= 6) {
    const t = Math.max(2.2, Math.min(w, h) * 0.38);
    ctx.fillStyle = P.yard;
    ctx.fillRect(-w * 0.42, -h * 0.38, w * 0.84, h * 0.80);
    _cpDrawTileBlock(ctx, 0, -h * 0.5 + t * 0.5, w, t, P, roofFill, ridgeCol);
    _cpDrawTileBlock(ctx, -w * 0.5 + t * 0.5, h * 0.12, t, h * 0.72, P, roofFill, ridgeCol);
  } else {
    _cpDrawTileBlock(ctx, 0, 0, w, h, P, roofFill, ridgeCol);
  }
  ctx.restore();
}

function _cpDrawThatchedHouse(ctx, x, y, w, h, rot, P, {
  shape = 'rect',
  yard = false,
} = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  if (yard && Math.max(w, h) >= 8) {
    const yw = w * 1.15;
    const yh = h * 0.90;
    const yy = h * 0.26;
    ctx.fillStyle = P.yard;
    ctx.beginPath();
    ctx.roundRect(-yw * 0.5, yy - yh * 0.2, yw, yh, Math.max(1.5, h * 0.18));
    ctx.fill();
    ctx.strokeStyle = P.fence;
    ctx.lineWidth = Math.max(0.55, h * 0.06);
    ctx.setLineDash([Math.max(1.5, w * 0.14), Math.max(1.0, w * 0.08)]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (yw >= 11) {
      ctx.strokeStyle = P.farmLine;
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let r = 1; r <= 2; r++) {
        const gy = yy + yh * (0.28 + r * 0.22);
        ctx.moveTo(-yw * 0.34, gy); ctx.lineTo(yw * 0.34, gy);
      }
      ctx.stroke();
    }
  }

  const drawOvalThatch = (ox, oy, ow, oh) => {
    const rad = Math.min(ow, oh) * 0.44;
    ctx.fillStyle = P.shadow;
    ctx.beginPath();
    ctx.roundRect(ox - ow * 0.5 + 1.3, oy - oh * 0.5 + 1.6, ow, oh, rad);
    ctx.fill();

    ctx.fillStyle = P.thatch;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.65, Math.min(1.2, Math.min(ow, oh) * 0.09));
    ctx.beginPath();
    ctx.roundRect(ox - ow * 0.5, oy - oh * 0.5, ow, oh, rad);
    ctx.fill();
    ctx.stroke();

    if (Math.max(ow, oh) >= 10) {
      ctx.strokeStyle = P.thatchLine;
      ctx.lineWidth = 0.52;
      const ticks = Math.min(6, Math.max(3, Math.floor(Math.max(ow, oh) / 3.5)));
      ctx.beginPath();
      if (ow >= oh) {
        for (let i = 1; i < ticks; i++) {
          const tx = ox - ow * 0.4 + (ow * 0.8 * i) / ticks;
          ctx.moveTo(tx, oy - oh * 0.42); ctx.lineTo(tx, oy - oh * 0.14);
          ctx.moveTo(tx, oy + oh * 0.14); ctx.lineTo(tx, oy + oh * 0.42);
        }
      } else {
        for (let i = 1; i < ticks; i++) {
          const ty = oy - oh * 0.4 + (oh * 0.8 * i) / ticks;
          ctx.moveTo(ox - ow * 0.42, ty); ctx.lineTo(ox - ow * 0.14, ty);
          ctx.moveTo(ox + ow * 0.14, ty); ctx.lineTo(ox + ow * 0.42, ty);
        }
      }
      ctx.stroke();
    }

    ctx.strokeStyle = P.thatchRidge;
    ctx.lineWidth = Math.max(0.75, Math.min(1.4, Math.min(ow, oh) * 0.13));
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (ow >= oh) {
      ctx.moveTo(ox - ow * 0.28, oy); ctx.lineTo(ox + ow * 0.28, oy);
    } else {
      ctx.moveTo(ox, oy - oh * 0.28); ctx.lineTo(ox, oy + oh * 0.28);
    }
    ctx.stroke();
  };

  if (shape === 'L' && Math.max(w, h) >= 7) {
    drawOvalThatch(0, -h * 0.16, w, h * 0.68);
    drawOvalThatch(-w * 0.30, h * 0.26, w * 0.46, h * 0.52);
  } else {
    drawOvalThatch(0, 0, w, h);
  }
  ctx.restore();
}

function _cpDrawYurtTopDown(ctx, x, y, r, P, chief = false, seed = 1) {
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ctx.arc(1.4, 1.8, r * 1.02, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = chief ? P.distPalace : P.yurt;
  ctx.strokeStyle = chief ? P.seal : P.ink;
  ctx.lineWidth = Math.max(0.75, r * (chief ? 0.14 : 0.11));
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (r >= 4.5) {
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = 0.5;
    const spokes = chief ? 12 : 8;
    ctx.beginPath();
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2 + (seed % 7) * 0.1;
      ctx.moveTo(Math.cos(a) * r * 0.26, Math.sin(a) * r * 0.26);
      ctx.lineTo(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94);
    }
    ctx.stroke();
  }

  ctx.fillStyle = P.ink;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.0, r * 0.22), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = P.ink;
  ctx.lineWidth = Math.max(1.0, r * 0.18);
  ctx.beginPath();
  ctx.moveTo(-r * 0.18, r * 0.95);
  ctx.lineTo(r * 0.18, r * 0.95);
  ctx.stroke();

  if (chief && r >= 6) {
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(r * 0.9, -r * 0.3);
    ctx.lineTo(r * 0.9, -r * 1.45);
    ctx.stroke();
    ctx.fillStyle = P.seal;
    ctx.beginPath();
    ctx.moveTo(r * 0.9, -r * 1.45);
    ctx.lineTo(r * 1.65, -r * 1.18);
    ctx.lineTo(r * 0.9, -r * 0.92);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function _cpDrawInkTree(ctx, x, y, r, P, kind = 'pine', seed = 1) {
  if (r < 1.1) return;
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = P.shadowSoft;
  ctx.beginPath();
  ctx.ellipse(r * 0.24, r * 0.30, r * 0.95, r * 0.72, 0.2, 0, Math.PI * 2);
  ctx.fill();

  if (kind === 'willow') {
    ctx.fillStyle = P.willow;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + (seed % 5) * 0.4;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.26, r * 0.62, r * 0.48, a * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = P.foliageInk;
    ctx.lineWidth = Math.max(0.45, r * 0.08);
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.5, Math.cos(a) * r * 1.05, Math.sin(a) * r * 0.95 + r * 0.25);
    }
    ctx.stroke();
  } else {
    const lobes = kind === 'guardian' ? 6 : 4;
    ctx.fillStyle = kind === 'guardian' ? P.guardian : P.foliage;
    for (let i = 0; i < lobes; i++) {
      const a = (i / lobes) * Math.PI * 2 + hash2(seed, i, 2) * 0.7;
      const dist = r * (0.28 + hash2(seed, i, 5) * 0.24);
      const lr = r * (0.50 + hash2(seed, i, 9) * 0.24);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * dist, Math.sin(a) * dist, lr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = P.foliageInk;
    ctx.lineWidth = Math.max(0.55, r * 0.09);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + (seed % 7) * 0.3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22, r * 0.68, a - 0.85, a + 0.75);
      ctx.stroke();
    }
    ctx.fillStyle = P.ink;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.8, r * 0.14), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function _cpDrawOrganicField(ctx, fm, toS, u, P) {
  const [fx, fy] = toS(fm.x, fm.y);
  const fw = fm.w * u;
  const fh = fm.h * u;
  const bow = fm.curved ? fh * 0.18 : 0;

  ctx.save();
  ctx.translate(fx, fy);
  ctx.rotate(fm.rot);

  ctx.fillStyle = P.farm;
  ctx.strokeStyle = P.farmLine;
  ctx.lineWidth = Math.max(0.5, u * 0.028);

  ctx.beginPath();
  ctx.moveTo(-fw * 0.5, -fh * 0.45);
  ctx.quadraticCurveTo(0, -fh * 0.5 - bow, fw * 0.5, -fh * 0.45);
  ctx.lineTo(fw * 0.48, fh * 0.46);
  ctx.quadraticCurveTo(0, fh * 0.5 - bow * 0.6, -fw * 0.48, fh * 0.46);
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

function _cpDrawSpecialProp(ctx, prop, toS, u, P) {
  const [px, py] = toS(prop.x, prop.y);
  ctx.save();
  ctx.translate(px, py);
  if (prop.rot) ctx.rotate(prop.rot);

  if (prop.type === 'paddock') {
    const pw = prop.w * u;
    const ph = prop.h * u;
    ctx.fillStyle = P.yard;
    ctx.beginPath();
    ctx.roundRect(-pw * 0.5, -ph * 0.5, pw, ph, Math.max(3, u * 0.14));
    ctx.fill();
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = Math.max(0.85, u * 0.062);
    ctx.stroke();

    if (u >= 5) {
      ctx.fillStyle = P.ink;
      const nx = Math.max(4, Math.round(pw / Math.max(6, u * 0.36)));
      const ny = Math.max(3, Math.round(ph / Math.max(6, u * 0.36)));
      const pr = Math.max(0.8, u * 0.045);
      for (let i = 0; i <= nx; i++) {
        const fx = -pw * 0.5 + (pw * i) / nx;
        ctx.beginPath();
        ctx.arc(fx, -ph * 0.5, pr, 0, Math.PI * 2);
        ctx.arc(fx, ph * 0.5, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let j = 1; j < ny; j++) {
        const fy = -ph * 0.5 + (ph * j) / ny;
        ctx.beginPath();
        ctx.arc(-pw * 0.5, fy, pr, 0, Math.PI * 2);
        ctx.arc(pw * 0.5, fy, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (prop.hasStable) {
      _cpDrawTileBlock(ctx, 0, -ph * 0.30, pw * 0.84, ph * 0.28, P, P.roof, P.roofHi);
      ctx.fillStyle = P.water;
      ctx.strokeStyle = P.inkSoft;
      ctx.lineWidth = 0.7;
      ctx.fillRect(-pw * 0.32, ph * 0.12, pw * 0.24, ph * 0.12);
      ctx.strokeRect(-pw * 0.32, ph * 0.12, pw * 0.24, ph * 0.12);
      ctx.fillStyle = P.thatch;
      ctx.strokeStyle = P.inkMid;
      for (const hx of [pw * 0.26, pw * 0.38]) {
        ctx.beginPath();
        ctx.arc(hx, ph * 0.18, Math.max(1.8, u * 0.15), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    const rng = makeRng(prop.seed || 77);
    ctx.fillStyle = P.inkMid;
    for (let i = 0; i < 6; i++) {
      const hx = (rng() - 0.5) * pw * 0.62;
      const hy = (prop.hasStable ? 0.04 : -0.18) * ph + rng() * ph * 0.30;
      ctx.beginPath();
      ctx.ellipse(hx, hy, Math.max(1.0, u * 0.085), Math.max(0.6, u * 0.045), rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (prop.type === 'well') {
    const r = Math.max(2.2, prop.r * u);
    ctx.fillStyle = P.yard;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = P.wallFill;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.8, r * 0.22);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = P.water;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.type === 'guardian_tree') {
    _cpDrawInkTree(ctx, 0, 0, Math.max(4.5, prop.r * u), P, 'guardian', prop.seed || 9);
  } else if (prop.type === 'stalls') {
    const sw = prop.w * u;
    const sh = prop.h * u;
    const rows = prop.rows || 2;
    const cols = Math.max(4, Math.round(prop.w * 2.5));
    const cellW = sw / cols;
    const cellH = sh / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const sx = -sw * 0.5 + (c + 0.5) * cellW;
        const sy = -sh * 0.5 + (r + 0.5) * cellH;
        const aw = cellW * 0.72;
        const ah = cellH * 0.56;
        ctx.fillStyle = (c + r) % 2 === 0 ? P.thatch : P.distMarket;
        ctx.strokeStyle = P.inkMid;
        ctx.lineWidth = 0.65;
        ctx.fillRect(sx - aw * 0.5, sy - ah * 0.5, aw, ah);
        ctx.strokeRect(sx - aw * 0.5, sy - ah * 0.5, aw, ah);
      }
    }
  } else if (prop.type === 'watermill') {
    const r = prop.r * u;
    _cpDrawTileBlock(ctx, -r * 0.35, -r * 0.15, r * 1.45, r * 0.95, P, P.roof, P.roofHi);
    const wx = r * 0.62, wy = r * 0.25, wr = Math.max(3.5, r * 0.54);
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.9, u * 0.08);
    ctx.beginPath();
    ctx.arc(wx, wy, wr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + Math.cos(a) * wr * 1.15, wy + Math.sin(a) * wr * 1.15);
    }
    ctx.stroke();
    ctx.strokeStyle = P.waterInk;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(wx, wy + wr * 0.8, wr * 0.65, 0.2, Math.PI - 0.2);
    ctx.stroke();
  } else if (prop.type === 'kiln') {
    const kw = prop.w * u;
    const kh = prop.h * u;
    const chambers = 4;
    for (let i = 0; i < chambers; i++) {
      const cx = -kw * 0.38 + (kw * 0.76 * i) / (chambers - 1);
      const cy = kh * 0.16 - (kh * 0.32 * i) / (chambers - 1);
      const cr = Math.max(2.6, kh * (0.24 + i * 0.02));
      ctx.fillStyle = P.wallFill;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cr * 1.1, cr * 0.85, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (i === chambers - 1) {
        ctx.fillStyle = P.seal;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.2, cr * 0.32), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = Math.max(0.7, u * 0.055);
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const ly = kh * 0.30 + k * Math.max(1.5, kh * 0.09);
      ctx.moveTo(-kw * 0.15, ly); ctx.lineTo(kw * 0.38, ly);
    }
    ctx.stroke();
  } else if (prop.type === 'jetty') {
    const jl = prop.len * u;
    const jw = prop.w * u;
    ctx.fillStyle = P.thatch;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.85, u * 0.065);
    ctx.fillRect(-jw * 0.5, 0, jw, jl);
    ctx.strokeRect(-jw * 0.5, 0, jw, jl);
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = 0.55;
    const planks = Math.max(4, Math.round(jl / Math.max(3, u * 0.18)));
    ctx.beginPath();
    for (let i = 1; i < planks; i++) {
      const py = (jl * i) / planks;
      ctx.moveTo(-jw * 0.5, py); ctx.lineTo(jw * 0.5, py);
    }
    ctx.stroke();
  } else if (prop.type === 'saltpan') {
    const sw = prop.w * u;
    const sh = prop.h * u;
    ctx.fillStyle = P.water;
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = 0.75;
    ctx.fillRect(-sw * 0.5, -sh * 0.5, sw, sh);
    ctx.strokeRect(-sw * 0.5, -sh * 0.5, sw, sh);
    ctx.beginPath();
    for (let c = 1; c < 4; c++) {
      const x = -sw * 0.5 + (sw * c) / 4;
      ctx.moveTo(x, -sh * 0.5); ctx.lineTo(x, sh * 0.5);
    }
    for (let r = 1; r < 3; r++) {
      const y = -sh * 0.5 + (sh * r) / 3;
      ctx.moveTo(-sw * 0.5, y); ctx.lineTo(sw * 0.5, y);
    }
    ctx.stroke();
  } else if (prop.type === 'adit') {
    const aw = prop.w * u;
    const ah = prop.h * u;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(1.1, u * 0.09);
    ctx.beginPath();
    ctx.moveTo(-aw * 0.5, ah * 0.1);
    ctx.quadraticCurveTo(0, -ah * 0.55, aw * 0.5, ah * 0.15);
    ctx.stroke();
    for (const ox of [-aw * 0.22, aw * 0.20]) {
      const mr = Math.max(2.5, u * 0.24);
      ctx.fillStyle = P.ink;
      ctx.beginPath();
      ctx.arc(ox, 0, mr, Math.PI, 0);
      ctx.lineTo(ox + mr, mr * 0.7);
      ctx.lineTo(ox - mr, mr * 0.7);
      ctx.closePath();
      ctx.fill();
    }
  } else if (prop.type === 'beacon') {
    const r = Math.max(3.2, prop.r * u);
    ctx.fillStyle = P.wallFill;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(0.9, r * 0.18);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = P.seal;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.type === 'oasis_pool') {
    const rx = prop.rx * u;
    const ry = prop.ry * u;
    ctx.fillStyle = P.water;
    ctx.strokeStyle = P.waterInk;
    ctx.lineWidth = Math.max(0.8, u * 0.06);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = P.roofHi;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.58, ry * 0.54, -0.18, 0.3, Math.PI * 1.4);
    ctx.stroke();
    _cpDrawInkTree(ctx, -rx * 0.95, -ry * 0.55, Math.max(3.5, u * 0.34), P, 'willow', prop.seed + 1);
    _cpDrawInkTree(ctx, rx * 0.92, ry * 0.42, Math.max(3.2, u * 0.30), P, 'willow', prop.seed + 2);
  } else if (prop.type === 'cairn') {
    const r = Math.max(2.6, prop.r * u);
    ctx.fillStyle = P.wallFill;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(-r * 0.3, r * 0.2, r * 0.55, 0, Math.PI * 2);
    ctx.arc(r * 0.3, r * 0.25, r * 0.48, 0, Math.PI * 2);
    ctx.arc(0, -r * 0.28, r * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

// ---- Main Universal Settlement Ink Plan Renderer ----

export function drawCityInkPlan(ctx, place, worldToScreen, pxPerKm, opts = {}) {
  const {
    alpha = 1,
    night = false,
    pureInk = false,
    freeze = false,
    selectedDistrictId = null,
    hoveredDistrictId = null,
  } = opts;
  if (alpha <= 0.01 || !place) return;

  const layout = _cpGetLayout(place);
  const unitKm = getCityUnitKm(place);
  const u = unitKm * pxPerKm;
  if (u < 3.6) return;

  const [cx, cy] = worldToScreen(place.x, place.y);
  const rotWorld = layout.isBridge && Number.isFinite(place.angle)
    ? ((place.angle > Math.PI * 0.5) ? place.angle - Math.PI : (place.angle <= -Math.PI * 0.5 ? place.angle + Math.PI : place.angle))
    : 0;
  const cosR = Math.cos(rotWorld);
  const sinR = Math.sin(rotWorld);
  const toS = (rx, ry) => [
    cx + (rx * cosR - ry * sinR) * u,
    cy + (rx * sinR + ry * cosR) * u,
  ];

  const P = night ? {
    paperBg: 'rgba(18, 26, 29, 0.80)',
    paperBgFade: 'rgba(18, 26, 29, 0)',
    ink: 'rgba(218, 228, 226, 0.88)',
    inkMid: 'rgba(184, 200, 198, 0.64)',
    inkSoft: 'rgba(166, 186, 184, 0.44)',
    shadow: 'rgba(6, 10, 12, 0.34)',
    shadowSoft: 'rgba(6, 10, 12, 0.20)',
    wallFill: 'rgba(42, 56, 60, 0.92)',
    wallStroke: 'rgba(220, 232, 228, 0.88)',
    road: 'rgba(184, 172, 142, 0.20)',
    roadEdge: 'rgba(176, 194, 192, 0.34)',
    yard: 'rgba(46, 56, 54, 0.48)',
    fence: 'rgba(168, 186, 180, 0.48)',
    roof: 'rgba(58, 78, 84, 0.88)',
    roofHi: 'rgba(185, 206, 202, 0.48)',
    tileRib: 'rgba(16, 24, 26, 0.36)',
    thatch: 'rgba(136, 118, 84, 0.66)',
    thatchLine: 'rgba(46, 40, 30, 0.42)',
    thatchRidge: 'rgba(218, 204, 170, 0.62)',
    yurt: 'rgba(176, 168, 148, 0.68)',
    foliage: 'rgba(68, 108, 92, 0.56)',
    guardian: 'rgba(56, 98, 78, 0.68)',
    willow: 'rgba(92, 134, 112, 0.50)',
    foliageInk: 'rgba(164, 198, 182, 0.46)',
    water: freeze ? 'rgba(165, 198, 210, 0.46)' : 'rgba(48, 92, 108, 0.64)',
    waterInk: 'rgba(142, 196, 212, 0.58)',
    farm: 'rgba(72, 92, 74, 0.20)',
    farmLine: 'rgba(146, 170, 152, 0.30)',
    seal: 'rgba(216, 90, 74, 0.88)',
    distFill: 'rgba(30, 44, 48, 0.72)',
    distPalace: 'rgba(122, 52, 46, 0.46)',
    distMarket: 'rgba(136, 102, 54, 0.34)',
    distHi: 'rgba(218, 96, 78, 0.36)',
  } : {
    paperBg: 'rgba(241, 233, 215, 0.72)',
    paperBgFade: 'rgba(241, 233, 215, 0)',
    ink: 'rgba(32, 28, 23, 0.88)',
    inkMid: 'rgba(58, 50, 42, 0.66)',
    inkSoft: 'rgba(74, 65, 54, 0.44)',
    shadow: 'rgba(28, 24, 19, 0.16)',
    shadowSoft: 'rgba(28, 24, 19, 0.09)',
    wallFill: 'rgba(74, 68, 60, 0.82)',
    wallStroke: 'rgba(28, 24, 20, 0.92)',
    road: pureInk ? 'rgba(126, 118, 104, 0.18)' : 'rgba(164, 140, 102, 0.24)',
    roadEdge: 'rgba(78, 66, 52, 0.34)',
    yard: pureInk ? 'rgba(228, 222, 208, 0.52)' : 'rgba(228, 216, 190, 0.56)',
    fence: 'rgba(84, 70, 54, 0.48)',
    roof: pureInk ? 'rgba(82, 78, 72, 0.62)' : 'rgba(66, 78, 82, 0.64)',
    roofHi: 'rgba(244, 238, 224, 0.72)',
    tileRib: 'rgba(30, 26, 22, 0.24)',
    thatch: pureInk ? 'rgba(128, 120, 108, 0.48)' : (freeze ? 'rgba(154, 140, 118, 0.54)' : 'rgba(176, 142, 92, 0.56)'),
    thatchLine: 'rgba(64, 50, 34, 0.30)',
    thatchRidge: 'rgba(244, 235, 214, 0.72)',
    yurt: pureInk ? 'rgba(226, 220, 208, 0.84)' : 'rgba(236, 224, 198, 0.86)',
    foliage: pureInk ? 'rgba(64, 60, 54, 0.34)' : (freeze ? 'rgba(72, 88, 80, 0.36)' : 'rgba(58, 88, 62, 0.42)'),
    guardian: pureInk ? 'rgba(48, 44, 38, 0.44)' : (freeze ? 'rgba(58, 78, 68, 0.46)' : 'rgba(44, 78, 50, 0.52)'),
    willow: pureInk ? 'rgba(84, 80, 72, 0.32)' : (freeze ? 'rgba(88, 106, 98, 0.34)' : 'rgba(84, 118, 82, 0.38)'),
    foliageInk: 'rgba(38, 46, 36, 0.44)',
    water: freeze
      ? 'rgba(218, 230, 236, 0.78)'
      : (pureInk ? 'rgba(148, 146, 138, 0.52)' : 'rgba(118, 158, 172, 0.58)'),
    waterInk: pureInk ? 'rgba(68, 64, 58, 0.48)' : 'rgba(46, 88, 104, 0.54)',
    farm: pureInk ? 'rgba(115, 110, 98, 0.12)' : (freeze ? 'rgba(130, 132, 122, 0.13)' : 'rgba(124, 144, 98, 0.17)'),
    farmLine: 'rgba(74, 66, 54, 0.30)',
    seal: 'rgba(168, 44, 34, 0.88)',
    distFill: 'rgba(235, 225, 202, 0.54)',
    distPalace: pureInk ? 'rgba(164, 52, 42, 0.15)' : 'rgba(164, 56, 44, 0.18)',
    distMarket: pureInk ? 'rgba(92, 84, 70, 0.12)' : 'rgba(176, 132, 62, 0.17)',
    distHi: 'rgba(178, 48, 36, 0.26)',
  };

  ctx.save();
  ctx.globalAlpha = alpha;

  const hw = layout.halfW * u;
  const hh = layout.halfH * u;

  // 1. Soft hanji clearing halo (skips covering the real baked river on bridges & ports!)
  const radBg = Math.max(hw, hh) * (layout.isBridge || layout.isPort ? 1.15 : 1.42);
  const bgCenterY = layout.isPort ? cy - u * 1.15 : cy;
  const bgGrad = ctx.createRadialGradient(cx, bgCenterY, radBg * 0.32, cx, bgCenterY, radBg);
  bgGrad.addColorStop(0, layout.isBridge ? (night ? 'rgba(18,26,29,0.28)' : 'rgba(241,233,215,0.28)') : P.paperBg);
  bgGrad.addColorStop(1, P.paperBgFade);
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.arc(cx, bgCenterY, radBg, 0, Math.PI * 2);
  ctx.fill();

  // 2. Clustered Organic Terraced Farmlands
  if (layout.farms.length > 0) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.52;
    for (const fm of layout.farms) {
      _cpDrawOrganicField(ctx, fm, toS, u, P);
    }
    ctx.restore();
  }

  // 3. Water Features (seamlessly integrated with underlying 4K baked rivers — ZERO rectangular blue patches!)
  if (['capital', 'garrison', 'citadel'].includes(layout.arch) && place.hasPlan) {
    const moatPad = u * 0.62;
    ctx.strokeStyle = P.water;
    ctx.lineWidth = u * 0.54;
    ctx.strokeRect(cx - hw - moatPad, cy - hh - moatPad, (hw + moatPad) * 2, (hh + moatPad) * 2);
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = 0.85;
    ctx.strokeRect(cx - hw - moatPad - u * 0.27, cy - hh - moatPad - u * 0.27, (hw + moatPad + u * 0.27) * 2, (hh + moatPad + u * 0.27) * 2);
  }

  if (layout.arch === 'capital') {
    const canalX = cx + 2.35 * u;
    ctx.fillStyle = P.water;
    ctx.fillRect(canalX - u * 0.34, cy - hh - u * 1.4, u * 0.68, hh * 2 + u * 2.8);
    ctx.strokeStyle = P.waterInk;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(canalX - u * 0.34, cy - hh - u * 1.4); ctx.lineTo(canalX - u * 0.34, cy + hh + u * 1.4);
    ctx.moveTo(canalX + u * 0.34, cy - hh - u * 1.4); ctx.lineTo(canalX + u * 0.34, cy + hh + u * 1.4);
    ctx.stroke();
    [-2.4, 0, 2.7].forEach((by) => {
      const sy = cy + by * u;
      ctx.fillStyle = P.paperBg;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = 1.2;
      ctx.fillRect(canalX - u * 0.48, sy - u * 0.22, u * 0.96, u * 0.44);
      ctx.strokeRect(canalX - u * 0.48, sy - u * 0.22, u * 0.96, u * 0.44);
    });
  } else if (layout.isPort) {
    // Organic stone quay embankment + feathered ink water ripple strokes over the REAL baked river!
    strokeHandInked(ctx, [
      [cx - hw * 1.05, cy + u * 1.65],
      [cx - hw * 0.38, cy + u * 1.50],
      [cx + hw * 0.34, cy + u * 1.72],
      [cx + hw * 1.05, cy + u * 1.58],
    ], { width: Math.max(1.7, u * 0.15), color: P.ink, wobble: 0.35, seed: _cpSeed(place) + 4 });
    // Subtle hand-brushed river ripple lines below the quay
    ctx.strokeStyle = P.waterInk;
    ctx.lineWidth = Math.max(0.6, u * 0.045);
    ctx.beginPath();
    for (let r = 0; r < 4; r++) {
      const ry = cy + u * (2.15 + r * 0.52);
      const rx0 = cx - hw * (0.88 - r * 0.12);
      const rx1 = cx + hw * (0.86 - r * 0.10);
      ctx.moveTo(rx0, ry);
      ctx.quadraticCurveTo(cx, ry + u * 0.14 * (r % 2 === 0 ? 1 : -1), rx1, ry);
    }
    ctx.stroke();
  } else if (layout.arch === 'village_watermill') {
    // Gently curving feathered millrace brook (fades seamlessly into paper at both ends!)
    const brookPts = [];
    for (let x = -5.6; x <= 5.6; x += 1.4) {
      brookPts.push(toS(x, -0.36 * x + 0.22 + Math.sin(x * 0.48) * 0.22));
    }
    const p0 = brookPts[0], pN = brookPts[brookPts.length - 1];
    const grad = ctx.createLinearGradient(p0[0], p0[1], pN[0], pN[1]);
    grad.addColorStop(0, 'rgba(118,158,172,0)');
    grad.addColorStop(0.16, P.water);
    grad.addColorStop(0.84, P.water);
    grad.addColorStop(1, 'rgba(118,158,172,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(3.6, u * 0.58);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    brookPts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    // Delicate wooden footbridge crossing the brook
    const [bx, by] = toS(-0.28, 0.32);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-0.36);
    ctx.fillStyle = P.thatch;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 0.9;
    ctx.fillRect(-u * 0.24, -u * 0.42, u * 0.48, u * 0.84);
    ctx.strokeRect(-u * 0.24, -u * 0.42, u * 0.48, u * 0.84);
    ctx.restore();
  } else if (layout.isBridge) {
    // Delicate ink water ripple wakes flowing cleanly on top of the REAL baked 4K river!
    ctx.strokeStyle = P.waterInk;
    ctx.lineWidth = Math.max(0.65, u * 0.048);
    ctx.beginPath();
    for (const rx of [-1.05, -0.35, 0.40, 1.05]) {
      const [x0, y0] = toS(rx, -2.9);
      const [xm, ym] = toS(rx + 0.14, 0);
      const [x1, y1] = toS(rx, 2.9);
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(xm, ym, x1, y1);
    }
    ctx.stroke();
  } else if (layout.arch === 'dunjeon') {
    ctx.fillStyle = P.water;
    ctx.fillRect(cx - hw * 1.12, cy + hh * 0.36, hw * 2.24, u * 0.30);
    ctx.strokeStyle = P.waterInk;
    ctx.lineWidth = 0.72;
    ctx.strokeRect(cx - hw * 1.12, cy + hh * 0.36, hw * 2.24, u * 0.30);
  }

  // 4. Approach Roads, Imperial Post-Roads (관도), Village Alleys (안길) & Plazas
  if (layout.isRelay) {
    const roadY = cy;
    // Feathered imperial post road extending gracefully east & west
    const rGrad = ctx.createLinearGradient(cx - hw * 1.55, roadY, cx + hw * 1.55, roadY);
    rGrad.addColorStop(0, 'rgba(164,140,102,0)');
    rGrad.addColorStop(0.14, P.road);
    rGrad.addColorStop(0.86, P.road);
    rGrad.addColorStop(1, 'rgba(164,140,102,0)');
    ctx.fillStyle = rGrad;
    ctx.fillRect(cx - hw * 1.55, roadY - u * 0.46, hw * 3.1, u * 0.92);
    strokeHandInked(ctx, _cpSubdividePoly([[cx - hw * 1.32, roadY - u * 0.46], [cx + hw * 1.32, roadY - u * 0.46]], false, 5), { width: Math.max(0.75, u * 0.045), color: P.roadEdge, wobble: 0.32, seed: _cpSeed(place) + 21 });
    strokeHandInked(ctx, _cpSubdividePoly([[cx - hw * 1.32, roadY + u * 0.46], [cx + hw * 1.32, roadY + u * 0.46]], false, 5), { width: Math.max(0.75, u * 0.045), color: P.roadEdge, wobble: 0.32, seed: _cpSeed(place) + 22 });
    // Cross lane connecting 역관 (north) & 주막 거리 (south)
    ctx.fillStyle = P.road;
    ctx.fillRect(cx - u * 0.26, cy - hh * 0.80, u * 0.52, hh * 1.66);
    ctx.fillStyle = P.yard;
    ctx.beginPath();
    ctx.ellipse(cx - u * 0.45, cy + u * 0.12, u * 1.0, u * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (layout.isVillage) {
    const lanePts = [];
    for (let x = -layout.halfW * 1.18; x <= layout.halfW * 1.18; x += 1.0) {
      lanePts.push(toS(x, Math.sin(x * 0.55) * 0.45));
    }
    ctx.strokeStyle = P.road;
    ctx.lineWidth = Math.max(3.8, u * 0.52);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    lanePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    const lane2 = [toS(-0.4, -layout.halfH * 1.08), toS(-0.55, -0.35), toS(-0.2, 1.35), toS(0.35, layout.halfH * 1.08)];
    ctx.lineWidth = Math.max(2.8, u * 0.36);
    ctx.beginPath();
    lane2.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    const [plx, ply] = toS(-0.38, -0.38);
    ctx.fillStyle = P.yard;
    ctx.beginPath();
    ctx.ellipse(plx, ply, u * 0.98, u * 0.74, 0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (layout.isNomad) {
    ctx.strokeStyle = P.road;
    ctx.lineWidth = Math.max(2.8, u * 0.40);
    ctx.lineCap = 'round';
    for (const ang of [Math.PI * 0.48, Math.PI * 1.12, -Math.PI * 0.15]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(
        cx + Math.cos(ang + 0.12) * hw * 0.65,
        cy + Math.sin(ang + 0.12) * hh * 0.65,
        cx + Math.cos(ang) * hw * 1.25,
        cy + Math.sin(ang) * hh * 1.25
      );
      ctx.stroke();
    }
    // Dry steppe grass wisps scattered around the nomad ordo
    const sRng = makeRng(_cpSeed(place) + 801);
    ctx.strokeStyle = P.foliageInk;
    ctx.lineWidth = Math.max(0.55, u * 0.04);
    ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const a = sRng() * Math.PI * 2;
      const d = (4.6 + sRng() * 2.2) * u;
      const gx = cx + Math.cos(a) * d;
      const gy = cy + Math.sin(a) * d * 0.88;
      ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + u * 0.15, gy - u * 0.22, gx + u * 0.32, gy - u * 0.28);
      ctx.moveTo(gx + u * 0.12, gy + u * 0.04); ctx.quadraticCurveTo(gx + u * 0.26, gy - u * 0.14, gx + u * 0.42, gy - u * 0.18);
    }
    ctx.stroke();
  } else if (layout.isBridge) {
    const [ax0, ay0] = toS(-layout.halfW * 1.22, 0);
    const [ax1, ay1] = toS(layout.halfW * 1.22, 0);
    ctx.strokeStyle = P.road;
    ctx.lineWidth = Math.max(4.8, u * 0.72);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax0, ay0); ctx.lineTo(ax1, ay1);
    ctx.stroke();
  } else if (layout.isPass) {
    const leftCliff = [toS(-5.4, -4.2), toS(-2.2, -3.0), toS(-1.3, -0.4), toS(-2.1, 2.4), toS(-5.0, 4.2)];
    const rightCliff = [toS(5.4, -4.2), toS(2.1, -2.7), toS(1.3, 0.3), toS(2.3, 2.8), toS(5.0, 4.2)];
    for (const cliff of [leftCliff, rightCliff]) {
      strokeBrushLine(ctx, cliff, { width: Math.max(2.0, u * 0.18), color: P.wallStroke, wobble: 0.9, taper: true, seed: _cpSeed(place) + 33, multiply: !night, night });
    }
    ctx.strokeStyle = P.inkSoft;
    ctx.lineWidth = Math.max(0.7, u * 0.05);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ly = -3.4 + i * 1.35;
      const [lx0, ly0] = toS(-1.8, ly);
      const [lx1, ly1] = toS(-4.6, ly + 0.55);
      ctx.moveTo(lx0, ly0); ctx.lineTo(lx1, ly1);
      const [rx0, ry0] = toS(1.8, ly);
      const [rx1, ry1] = toS(4.6, ly + 0.55);
      ctx.moveTo(rx0, ry0); ctx.lineTo(rx1, ry1);
    }
    ctx.stroke();
    const trail = [toS(0.3, -4.8), toS(-0.55, -2.4), toS(0.50, -0.2), toS(-0.42, 2.1), toS(0.35, 4.8)];
    ctx.strokeStyle = P.road;
    ctx.lineWidth = Math.max(4.2, u * 0.58);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    trail.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    strokeHandInked(ctx, trail, { width: Math.max(0.9, u * 0.06), color: P.inkMid, dash: [5, 4], seed: _cpSeed(place) + 39 });
  } else {
    // Classic East Asian axial avenues & ward grid (stopping cleanly at the quay for ports!)
    const maxRoadY = layout.isPort ? u * 1.55 : hh + u * 1.05;
    ctx.fillStyle = P.road;
    ctx.fillRect(cx - hw - u * 1.05, cy - u * 0.28, hw * 2 + u * 2.1, u * 0.56);
    ctx.fillRect(cx - u * 0.28, cy - hh - u * 1.05, u * 0.56, hh + u * 1.05 + maxRoadY);

    ctx.strokeStyle = P.roadEdge;
    ctx.lineWidth = Math.max(0.55, u * 0.04);
    for (let gx = -Math.floor(layout.halfW - 1); gx <= Math.floor(layout.halfW - 1); gx += 1.65) {
      if (Math.abs(gx) < 0.5) continue;
      ctx.beginPath();
      ctx.moveTo(cx + gx * u, cy - hh * 0.90);
      ctx.lineTo(cx + gx * u, cy + (layout.isPort ? u * 1.48 : hh * 0.90));
      ctx.stroke();
    }
    for (let gy = -Math.floor(layout.halfH - 1); gy <= Math.floor(layout.halfH - 1); gy += 1.65) {
      if (Math.abs(gy) < 0.5 || (layout.isPort && gy > 1.35)) continue;
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.90, cy + gy * u);
      ctx.lineTo(cx + hw * 0.90, cy + gy * u);
      ctx.stroke();
    }
  }

  // 5. Contextual Special Props (under roofs/trees)
  for (const prop of layout.props) {
    if (prop.type === 'guardian_tree') continue;
    _cpDrawSpecialProp(ctx, prop, toS, u, P);
  }

  // 6. Dense Traditional Tile-Roof Courtyard Compounds, Thatched Cottages & Felt Yurts
  for (const h of layout.houses) {
    const [hx, hy] = toS(h.x, h.y);
    if (h.thatched) {
      _cpDrawThatchedHouse(ctx, hx, hy, h.w * u, h.h * u, h.rot + rotWorld, P, {
        shape: h.shape,
        yard: h.yard,
      });
    } else {
      _cpDrawTileRoof(ctx, hx, hy, h.w * u, h.h * u, h.rot + rotWorld, P, {
        shape: h.shape,
        hasTree: h.hasTree,
        seed: h.seed,
      });
    }
  }

  for (const yrt of layout.yurts) {
    const [yx, yy] = toS(yrt.x, yrt.y);
    _cpDrawYurtTopDown(ctx, yx, yy, yrt.r * u, P, yrt.chief, yrt.seed);
  }

  // 7. Architectural Bridge Deck Span
  if (layout.isBridge) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotWorld);
    const spanW = u * 4.3;
    const deckH = u * 0.96;
    ctx.fillStyle = P.wallFill;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = Math.max(1.0, u * 0.08);
    for (const px of [-u * 1.12, 0, u * 1.12]) {
      ctx.beginPath();
      ctx.moveTo(px - u * 0.18, -deckH * 0.5);
      ctx.lineTo(px, -deckH * 0.95);
      ctx.lineTo(px + u * 0.18, -deckH * 0.5);
      ctx.lineTo(px + u * 0.18, deckH * 0.5);
      ctx.lineTo(px, deckH * 0.92);
      ctx.lineTo(px - u * 0.18, deckH * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = layout.arch === 'bridge_stone' ? P.yard : P.thatch;
    ctx.strokeStyle = P.wallStroke;
    ctx.lineWidth = Math.max(1.6, u * 0.13);
    ctx.fillRect(-spanW * 0.5, -deckH * 0.5, spanW, deckH);
    ctx.strokeRect(-spanW * 0.5, -deckH * 0.5, spanW, deckH);
    ctx.strokeStyle = P.inkMid;
    ctx.lineWidth = 0.7;
    const segs = layout.arch === 'bridge_stone' ? 10 : 16;
    ctx.beginPath();
    for (let i = 1; i < segs; i++) {
      const lx = -spanW * 0.5 + (spanW * i) / segs;
      ctx.moveTo(lx, -deckH * 0.48); ctx.lineTo(lx, deckH * 0.48);
    }
    ctx.stroke();
    _cpDrawTileBlock(ctx, -spanW * 0.54, 0, u * 0.62, deckH * 1.35, P, P.seal, P.roofHi);
    ctx.restore();
  }

  // 8. Fortification Ramparts, Barbicans, Crisp Timber Palisades (목책), or Stone Relay Walls (역관 석담)
  if (layout.isWalled) {
    const wallW = Math.max(2.2, u * (place.tier === 1 ? 0.28 : 0.22));
    ctx.strokeStyle = P.wallFill;
    ctx.lineWidth = wallW;
    ctx.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2);

    ctx.strokeStyle = P.wallStroke;
    ctx.lineWidth = Math.max(0.95, u * 0.058);
    ctx.strokeRect(cx - hw - wallW * 0.45, cy - hh - wallW * 0.45, hw * 2 + wallW * 0.9, hh * 2 + wallW * 0.9);
    ctx.strokeRect(cx - hw + wallW * 0.45, cy - hh + wallW * 0.45, hw * 2 - wallW * 0.9, hh * 2 - wallW * 0.9);

    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      const tx = cx + sx * hw, ty = cy + sy * hh;
      const tr = u * (place.tier === 1 ? 0.36 : 0.28);
      _cpDrawTileBlock(ctx, tx, ty, tr * 2, tr * 2, P, P.wallFill, P.roofHi);
    });

    const gates = [
      { x: cx, y: cy - hh, start: Math.PI, end: 0, rot: 0 },
      { x: cx, y: cy + hh, start: 0, end: Math.PI, rot: 0 },
      { x: cx - hw, y: cy, start: Math.PI * 0.5, end: Math.PI * 1.5, rot: Math.PI * 0.5 },
      { x: cx + hw, y: cy, start: -Math.PI * 0.5, end: Math.PI * 0.5, rot: Math.PI * 0.5 },
    ];
    gates.forEach((g) => {
      ctx.beginPath();
      ctx.arc(g.x, g.y, u * (place.tier === 1 ? 0.68 : 0.52), g.start, g.end);
      ctx.strokeStyle = P.wallStroke;
      ctx.lineWidth = Math.max(1.8, u * 0.14);
      ctx.stroke();
      _cpDrawTileRoof(ctx, g.x, g.y, u * 0.72, u * 0.44, g.rot, P, { fill: P.seal, ridgeCol: P.roofHi });
    });
  } else if (layout.isGate) {
    [-1.1, 0, 1.1].forEach((ox, idx) => {
      const gx = cx + ox * u;
      ctx.strokeStyle = P.wallStroke;
      ctx.lineWidth = idx === 1 ? Math.max(3.0, u * 0.32) : Math.max(1.9, u * 0.20);
      ctx.beginPath();
      ctx.moveTo(gx, cy - hh); ctx.lineTo(gx, cy - u * 0.45);
      ctx.moveTo(gx, cy + u * 0.45); ctx.lineTo(gx, cy + hh);
      ctx.stroke();
      _cpDrawTileRoof(ctx, gx, cy, u * 0.54, u * 0.88, 0, P, { fill: P.seal, ridgeCol: P.roofHi });
    });
  } else if (layout.isPalisade) {
    // Crisp subdivided timber palisade rectangle (no oval ballooning!) with corner watch-posts
    const corners = [
      [cx - hw, cy - hh * 0.90], [cx + hw, cy - hh * 0.90],
      [cx + hw, cy + hh * 0.90], [cx - hw, cy + hh * 0.90],
    ];
    const pts = _cpSubdividePoly(corners, true, 5);
    strokeHandInked(ctx, pts, { width: Math.max(1.8, u * 0.14), color: P.wallStroke, dash: [4.5, 2.2], wobble: 0.35, closed: true, seed: _cpSeed(place) + 9 });
    corners.forEach(([tx, ty]) => {
      _cpDrawTileBlock(ctx, tx, ty, u * 0.42, u * 0.42, P, P.wallFill, P.roofHi);
    });
    _cpDrawTileRoof(ctx, cx, cy + hh * 0.90, u * 0.68, u * 0.40, 0, P, { fill: P.seal, ridgeCol: P.roofHi });
    if (layout.arch === 'dunjeon' || layout.arch === 'market') {
      _cpDrawTileRoof(ctx, cx, cy - hh * 0.90, u * 0.64, u * 0.38, 0, P, { fill: P.roof, ridgeCol: P.roofHi });
    }
  } else if (layout.isRelay) {
    // Crisp subdivided stone compound wall (역관 석담) wrapping the northern official quarter + corner stone posts
    const corners = [
      [cx - hw * 0.92, cy - u * 0.48],
      [cx - hw * 0.92, cy - hh * 0.86],
      [cx + hw * 0.92, cy - hh * 0.86],
      [cx + hw * 0.92, cy - u * 0.48],
    ];
    const wallPts = _cpSubdividePoly(corners, false, 5);
    strokeHandInked(ctx, wallPts, { width: Math.max(1.6, u * 0.13), color: P.wallStroke, wobble: 0.32, closed: false, seed: _cpSeed(place) + 17 });
    // Tiny corner watch turrets on the north relay wall
    _cpDrawTileBlock(ctx, cx - hw * 0.92, cy - hh * 0.86, u * 0.38, u * 0.38, P, P.wallFill, P.roofHi);
    _cpDrawTileBlock(ctx, cx + hw * 0.92, cy - hh * 0.86, u * 0.38, u * 0.38, P, P.wallFill, P.roofHi);
    // West & East Relay Gatehouse Pavilions straddling the Imperial Post Road (관도 역문)
    _cpDrawTileRoof(ctx, cx - hw * 0.96, cy, u * 0.56, u * 1.18, 0, P, { fill: P.seal, ridgeCol: P.roofHi });
    _cpDrawTileRoof(ctx, cx + hw * 0.96, cy, u * 0.56, u * 1.18, 0, P, { fill: P.seal, ridgeCol: P.roofHi });
  }

  // 9. Organic Brushed Trees & Village Guardian Trees
  for (const tr of layout.trees) {
    const [tx, ty] = toS(tr.x, tr.y);
    _cpDrawInkTree(ctx, tx, ty, tr.r * u, P, tr.kind, tr.seed);
  }
  for (const prop of layout.props) {
    if (prop.type === 'guardian_tree') {
      _cpDrawSpecialProp(ctx, prop, toS, u, P);
    }
  }

  // 10. Moored Wooden River Junks, Sampans & Log Rafts
  for (const b of layout.boats) {
    const [bx, by] = toS(b.x, b.y);
    const bl = b.len * u, bw = bl * 0.32;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(b.ang + rotWorld);
    if (b.raft) {
      ctx.fillStyle = P.thatch;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = 0.85;
      ctx.fillRect(-bl * 0.5, -bw * 0.7, bl, bw * 1.4);
      ctx.strokeRect(-bl * 0.5, -bw * 0.7, bl, bw * 1.4);
      ctx.beginPath();
      ctx.moveTo(-bl * 0.5, 0); ctx.lineTo(bl * 0.5, 0);
      ctx.moveTo(-bl * 0.2, -bw * 0.7); ctx.lineTo(-bl * 0.2, bw * 0.7);
      ctx.moveTo(bl * 0.2, -bw * 0.7); ctx.lineTo(bl * 0.2, bw * 0.7);
      ctx.stroke();
    } else {
      ctx.fillStyle = P.yurt;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = Math.max(0.8, u * 0.065);
      ctx.beginPath();
      ctx.moveTo(-bl * 0.5, 0);
      ctx.quadraticCurveTo(0, -bw, bl * 0.5, 0);
      ctx.quadraticCurveTo(0, bw, -bl * 0.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (bl >= 9) {
        ctx.fillStyle = P.roof;
        ctx.fillRect(-bl * 0.16, -bw * 0.42, bl * 0.32, bw * 0.84);
      }
      ctx.strokeStyle = P.waterInk;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(-bl * 0.65, bw * 0.9);
      ctx.quadraticCurveTo(0, bw * 1.35, bl * 0.65, bw * 0.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 11. Named Interactive Interior Districts / Landmarks (canonical OR auto-synthesized!)
  const districts = layout.districts;
  for (const d of districts) {
    const [dx, dy] = toS(d.rx, d.ry);
    const dw = d.rw * u;
    const dh = d.rh * u;
    const isSel = d.id === selectedDistrictId;
    const isHov = d.id === hoveredDistrictId;
    const isAuto = String(d.id || '').startsWith('auto_');
    const isAutoSoft = isAuto && !['palace', 'warehouse'].includes(d.kind);
    const isNomadChief = layout.isNomad && d.kind === 'palace';

    let fill = isAutoSoft ? 'rgba(0,0,0,0)' : P.distFill;
    if (isSel || isHov) fill = P.distHi;
    else if (d.kind === 'palace' && !isNomadChief) fill = P.distPalace;
    else if (d.kind === 'market' && !isAuto) fill = P.distMarket;

    ctx.save();
    if (isNomadChief) {
      // Circular clan ceremonial perimeter around nomad chief yurt (never a square box!)
      const cr = Math.max(dw, dh) * 0.44;
      if (isSel || isHov) {
        ctx.fillStyle = P.distHi;
        ctx.beginPath(); ctx.arc(dx, dy, cr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = (isSel || isHov) ? P.seal : P.inkSoft;
      ctx.lineWidth = (isSel || isHov) ? 2.0 : 0.95;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.arc(dx, dy, cr, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    } else if (!isAutoSoft || isSel || isHov) {
      ctx.fillStyle = fill;
      ctx.strokeStyle = (isSel || isHov) ? P.seal : P.ink;
      ctx.lineWidth = (isSel || isHov) ? 2.1 : (d.kind === 'palace' ? 1.65 : 1.1);
      ctx.beginPath();
      ctx.roundRect(dx - dw * 0.5, dy - dh * 0.5, dw, dh, Math.max(2.5, u * 0.09));
      if (fill !== 'rgba(0,0,0,0)') ctx.fill();
      ctx.stroke();
    } else {
      // Subtle bracket-only whisper outline on open wards/plazas so roofs & props shine!
      ctx.strokeStyle = P.inkSoft;
      ctx.lineWidth = 0.72;
      ctx.setLineDash([3.5, 3.5]);
      ctx.beginPath();
      ctx.roundRect(dx - dw * 0.5, dy - dh * 0.5, dw, dh, Math.max(3, u * 0.12));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (d.kind === 'palace' && !isNomadChief) {
      const pad = Math.max(2.5, u * 0.12);
      ctx.strokeStyle = P.inkSoft;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(dx - dw * 0.5 + pad, dy - dh * 0.5 + pad, dw - pad * 2, dh - pad * 2);
      _cpDrawTileRoof(ctx, dx, dy - dh * 0.14, dw * 0.46, dh * 0.30, 0, P, {
        shape: dw >= 26 ? 'U' : 'rect',
        fill: P.seal,
        ridgeCol: P.roofHi,
      });
    } else if (d.kind === 'warehouse') {
      _cpDrawTileBlock(ctx, dx - dw * 0.22, dy - dh * 0.16, dw * 0.26, dh * 0.32, P, P.roof, P.roofHi);
      _cpDrawTileBlock(ctx, dx + dw * 0.22, dy - dh * 0.16, dw * 0.26, dh * 0.32, P, P.roof, P.roofHi);
    }

    // Crisp, legible paper-soaked woodblock interior landmark label
    const paperTone = night
      ? (isAutoSoft ? 'rgba(18, 26, 29, 0.88)' : 'rgba(18, 26, 29, 0.76)')
      : (isAutoSoft ? 'rgba(243, 236, 220, 0.90)' : 'rgba(243, 236, 220, 0.76)');
    const maxFitFs = (dw * 1.15) / Math.max(2.2, (d.name || '').length * 0.90);
    const fontSize = Math.min(18, Math.max(u * 0.34, 0), maxFitFs);
    if (fontSize >= 5.0 && d.name) {
      const lblFade = _cpSmoothstep(5.0, 7.0, fontSize);
      let labelY = dy;
      if (d.kind === 'palace' && !isNomadChief) labelY = dy + dh * 0.24;
      else if (d.kind === 'warehouse') labelY = dy + dh * 0.24;
      else if (isNomadChief) labelY = dy + dh * 0.48;
      else if (d.kind === 'bridge') labelY = dy + dh * 0.56;
      else if (isAutoSoft) labelY = dy + dh * 0.34;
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
        letterSpacing: fontSize >= 10 ? fontSize * 0.03 : 0,
      });
      ctx.restore();
    }
    ctx.restore();
  }

  // 12. Crisp Paper-soaked Woodblock Blueprint Title Cartouche above North Perimeter
  const titlePaperTone = night ? 'rgba(18, 26, 29, 0.66)' : 'rgba(243, 236, 220, 0.66)';
  const titleSize = Math.min(34, u * (place.tier === 1 ? 0.68 : 0.64));
  if (titleSize >= 6.0) {
    const titleText = getPlanTitle(place);
    const ty = cy - hh - u * (layout.isWalled ? 1.25 : 0.92);
    ctx.save();
    ctx.globalAlpha = 1;
    drawPaperInkText(ctx, titleText, cx, ty, {
      fontSize: titleSize,
      fontWeight: '700',
      color: P.ink,
      paperTone: titlePaperTone,
      alpha: alpha * _cpSmoothstep(6.0, 8.8, titleSize),
      night,
      align: 'center',
      baseline: 'bottom',
      softClear: true,
      letterSpacing: titleSize * 0.065,
    });
    ctx.restore();
  }

  ctx.restore();
}

// Hit-test clickable interior landmarks for ALL 82 places
export function hitTestCityDistrict(place, wx, wy) {
  if (!hasDetailedPlan(place)) return null;
  const districts = getEffectiveDistricts(place);
  if (!districts || !districts.length) return null;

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

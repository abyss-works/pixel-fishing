// 옷장 콘텐츠 — 옷 색 팔레트, 조합 프리셋, 의상 목록, 모자 목록.
// 외형(Look)은 팔레트 번호·의상 id·모자 id로 표현한다. 색 코드와 의상 생김새는 그림을 그리는 쪽이 정한다.
// 상대 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 직접 불러온다.

/** 캐릭터 외형 — 웃옷·바지 팔레트 번호, 입은 의상 id, 쓴 모자 id(없으면 null), 전신 코스튬 id(없으면 null), 배 스킨 id(없으면 null) */
export interface Look {
  shirt: number;
  pants: number;
  hat: string | null;
  outfit: string;
  costume: string | null;
  boatSkin: string | null;
}

export const SHIRT_COLORS: readonly string[] = [
  '#3f6d4e', '#c62828', '#ef6c00', '#f9a825', '#2e7d32', '#00838f',
  '#1565c0', '#4527a0', '#6a1b9a', '#ad1457', '#eceff1', '#37474f',
];

export const PANTS_COLORS: readonly string[] = [
  '#31427a', '#212121', '#5d4037', '#455a64', '#1b5e20', '#0d47a1',
  '#4e342e', '#263238', '#6d4c41', '#3e2723', '#90a4ae', '#283593',
];

/** 기본 외형 — 기본 의상, 웃옷 0번, 바지 0번, 모자·코스튬·배 스킨 없음 */
export const DEFAULT_LOOK: Look = { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null };

/** 웃옷과 바지 조합 프리셋 */
export const LOOK_PRESETS: readonly { name: string; shirt: number; pants: number }[] = [
  { name: '기본', shirt: 0, pants: 0 },
  { name: '어부', shirt: 6, pants: 1 },
  { name: '노을', shirt: 2, pants: 7 },
  { name: '해군', shirt: 10, pants: 5 },
  { name: '숲', shirt: 4, pants: 2 },
  { name: '밤바다', shirt: 7, pants: 3 },
];

export type OutfitSource = 'starter' | 'gold';

export interface Outfit {
  id: string;
  name: string;
  /** starter = 처음부터 입을 수 있다. gold = 골드로 산다 */
  source: OutfitSource;
  /** 골드로 사는 가격. 골드 의상이 아니면 0 */
  price: number;
}

/** 의상 목록 — 기본 1종, 골드 5종 */
export const OUTFITS: readonly Outfit[] = [
  { id: 'base', name: '기본', source: 'starter', price: 0 },
  { id: 'raincoat', name: '우비', source: 'gold', price: 50_000 },
  { id: 'vest', name: '노을 조끼', source: 'gold', price: 100_000 },
  { id: 'uniform', name: '해군 제복', source: 'gold', price: 200_000 },
  { id: 'coat', name: '숲 코트', source: 'gold', price: 300_000 },
  { id: 'hood', name: '밤바다 두건', source: 'gold', price: 500_000 },
];

export type CostumeSource = 'event';

/** 전신 코스튬 — 옷·모자·색을 표시에서만 덮는다 */
export interface Costume {
  id: string;
  name: string;
  /** event = 이벤트 보상으로 보유 목록에 들어간다. 골드 코스튬이 생기면 'gold'를 더한다 */
  source: CostumeSource;
  /** 미보유 상태에서 옷장 목록에서 숨길지 여부 */
  hiddenWhenLocked?: boolean;
}

export const COSTUMES: readonly Costume[] = [
  { id: 'snowman', name: '눈사람', source: 'event' },
  { id: 'angler-champion', name: '강태공 세트', source: 'event', hiddenWhenLocked: true },
];

export function costumeById(id: unknown): Costume | undefined {
  return typeof id === 'string' ? COSTUMES.find(c => c.id === id) : undefined;
}

export type BoatSkinSource = 'event';

/** 배 스킨 — 보유 배의 성능은 유지하고 외형만 바꾼다 */
export interface BoatSkin {
  readonly id: string;
  readonly name: string;
  readonly source: BoatSkinSource;
  readonly hiddenWhenLocked?: boolean;
}

export const BOAT_SKINS: readonly BoatSkin[] = [
  { id: 'angler-raft', name: '강태공 뗏목', source: 'event', hiddenWhenLocked: true },
];

export function boatSkinById(id: unknown): BoatSkin | undefined {
  return typeof id === 'string' ? BOAT_SKINS.find(s => s.id === id) : undefined;
}

export type RetiredCatalogKind = 'hat' | 'outfit' | 'costume' | 'boatSkin';

export interface RetiredCatalogItem {
  readonly kind: RetiredCatalogKind;
  readonly name: string;
  readonly replacedByCostume?: string;
  /** 미수령 우편 정규화 시 대상 코스튬으로 승격할지 여부 — 눈사람 파츠처럼 전신 코스튬 전환 대상에만 지정한다 */
  readonly promoteToCostumeOnClaim?: string;
}

/** 통합 은퇴 카탈로그 사전 — 과거 우편·기록 표시와 대체 코스튬 중복 정리·승격에 쓴다 */
export const RETIRED_CATALOG_ITEMS: Readonly<Record<string, RetiredCatalogItem>> = {
  'snowman-head': { kind: 'hat', name: '눈사람 머리', replacedByCostume: 'snowman', promoteToCostumeOnClaim: 'snowman' },
  'snowman-body': { kind: 'outfit', name: '눈사람 몸', replacedByCostume: 'snowman', promoteToCostumeOnClaim: 'snowman' },
  'event-hat-angler-champion': { kind: 'hat', name: '강태공 모자', replacedByCostume: 'angler-champion' },
  'angler-champion-vest': { kind: 'outfit', name: '강태공 조끼', replacedByCostume: 'angler-champion' },
};

/** 하위 호환 별칭 — 기존 눈사람 세트 세이브·우편 이관 호출부용 */
export const LEGACY_SNOWMAN_ITEMS: Readonly<Record<string, { name: string; costume: string }>> = {
  'snowman-head': { name: '눈사람 머리', costume: 'snowman' },
  'snowman-body': { name: '눈사람 몸', costume: 'snowman' },
};

export interface StoredMailCosmeticsInput {
  readonly hats: readonly string[];
  readonly outfits: readonly string[];
  readonly costumes: readonly string[];
  readonly boatSkins: readonly string[];
  readonly claimed: boolean;
}

export interface NormalizedMailCosmetics {
  hats: string[];
  outfits: string[];
  costumes: string[];
  boatSkins: string[];
}

function dedupeCatalogIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function isSupersededByCostume(id: string, costumeSet: ReadonlySet<string>): boolean {
  if (!Object.hasOwn(RETIRED_CATALOG_ITEMS, id)) return false;
  const replaced = RETIRED_CATALOG_ITEMS[id].replacedByCostume;
  return replaced !== undefined && costumeSet.has(replaced);
}

/** 저장된 우편의 외형 첨부를 읽기 시점에 정규화한다.
 *  - 미수령(claimed=false)이고 hats·outfits에 promoteToCostumeOnClaim이 지정된 은퇴 항목이 있으면 대상 코스튬을 중복 없이 승격 추가한다.
 *  - replacedByCostume가 costumes에 함께 있으면 수령 여부와 무관하게 중복 은퇴 모자·의상을 제거한다.
 *  - 미수령(claimed=false)이면 현재 활성 카탈로그에 등록된 지급 가능 ID만 남기고 중복 제거한다.
 *  - 수령 완료(claimed=true)이면 대체 중복 제거 후 단독 과거 기록을 중복 없이 보존한다. */
export function normalizeStoredMailCosmetics(input: StoredMailCosmeticsInput): NormalizedMailCosmetics {
  const rawCostumes = dedupeCatalogIds(input.costumes);
  const costumes = input.claimed
    ? rawCostumes
    : rawCostumes.filter(id => costumeById(id) !== undefined);
  const costumeSet = new Set(costumes);

  const dedupedHats = dedupeCatalogIds(input.hats);
  const dedupedOutfits = dedupeCatalogIds(input.outfits);
  const rawBoatSkins = dedupeCatalogIds(input.boatSkins);

  if (!input.claimed) {
    for (const id of [...dedupedHats, ...dedupedOutfits]) {
      if (!Object.hasOwn(RETIRED_CATALOG_ITEMS, id)) continue;
      const promoted = RETIRED_CATALOG_ITEMS[id].promoteToCostumeOnClaim;
      if (promoted !== undefined && costumeById(promoted) !== undefined && !costumeSet.has(promoted)) {
        costumeSet.add(promoted);
        costumes.push(promoted);
      }
    }
  }

  const rawHats = dedupedHats.filter(id => !isSupersededByCostume(id, costumeSet));
  const rawOutfits = dedupedOutfits.filter(id => !isSupersededByCostume(id, costumeSet));

  if (!input.claimed) {
    return {
      hats: rawHats.filter(id => hatById(id) !== undefined),
      outfits: rawOutfits.filter(id => {
        const outfit = outfitById(id);
        return outfit !== undefined && outfit.source !== 'starter';
      }),
      costumes,
      boatSkins: rawBoatSkins.filter(id => boatSkinById(id) !== undefined),
    };
  }

  return {
    hats: rawHats,
    outfits: rawOutfits,
    costumes,
    boatSkins: rawBoatSkins,
  };
}

export function outfitById(id: unknown): Outfit | undefined {
  return typeof id === 'string' ? OUTFITS.find(o => o.id === id) : undefined;
}

export function isStarterOutfit(id: string): boolean {
  return OUTFITS.some(o => o.id === id && o.source === 'starter');
}

/** 팔레트 번호가 그 팔레트 안인가 */
export function inPalette(n: unknown, palette: readonly string[]): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < palette.length;
}

export type HatSource = 'gold' | 'achievement' | 'event';

export interface Hat {
  id: string;
  name: string;
  color: string;
  accentColor?: string;
  price: number;
  source: HatSource;
  achievementId?: string;
}

/** 모자 목록 — 골드 모자 5종, 업적 보상 모자 52종, 이벤트 한정 모자 3종을 둔다 */
export const HATS: readonly Hat[] = [
  { id: 'cap-red', name: '빨간 모자', color: '#c62828', price: 50_000, source: 'gold' },
  { id: 'cap-blue', name: '파란 모자', color: '#1565c0', price: 50_000, source: 'gold' },
  { id: 'cap-yellow', name: '노란 모자', color: '#f9a825', price: 100_000, source: 'gold' },
  { id: 'cap-green', name: '초록 모자', color: '#2e7d32', price: 200_000, source: 'gold' },
  { id: 'cap-black', name: '검은 모자', color: '#212121', price: 500_000, source: 'gold' },
  { id: 'straw-hat', name: '밀짚모자', color: '#d9b45a', price: 0, source: 'achievement', achievementId: 'variant-village' },
  { id: 'sou-wester', name: '방수모', color: '#4f7a90', price: 0, source: 'achievement', achievementId: 'variant-pacific' },
  { id: 'coral-bandana', name: '산호빛 두건', color: '#e0705a', price: 0, source: 'achievement', achievementId: 'variant-seasia' },
  { id: 'saffron-turban', name: '사프란 터번', color: '#e08a1e', price: 0, source: 'achievement', achievementId: 'variant-indian' },
  { id: 'worn-tricorn', name: '낡은 삼각모', color: '#5e4632', price: 0, source: 'achievement', achievementId: 'variant-madagascar' },
  { id: 'fog-beanie', name: '안개빛 털모자', color: '#98a4aa', price: 0, source: 'achievement', achievementId: 'variant-southatlantic' },
  { id: 'braid-captain-cap', name: '금몰 선장모', color: '#eceff1', accentColor: '#d4af37', price: 0, source: 'achievement', achievementId: 'variant-all' },
  { id: 'anchor-beret', name: '닻핀 베레모', color: '#243b6b', accentColor: '#d4af37', price: 0, source: 'achievement', achievementId: 'grade-legendary' },
  { id: 'watch-sailor-cap', name: '당직 선원모', color: '#23304f', price: 0, source: 'achievement', achievementId: 'night-normal' },
  { id: 'earflap-cap', name: '귀덮개 모자', color: '#1c2430', price: 0, source: 'achievement', achievementId: 'night-variant' },
  { id: 'crescent-hood', name: '초승달 뱃두건', color: '#2a445e', accentColor: '#ffd54f', price: 0, source: 'achievement', achievementId: 'night-seasia-normal' },
  { id: 'ink-hood', name: '먹빛 뱃두건', color: '#182230', accentColor: '#4fc3f7', price: 0, source: 'achievement', achievementId: 'night-seasia-variant' },
  { id: 'polar-beret', name: '별빛 몬순 베레모', color: '#2d4a62', accentColor: '#80deea', price: 0, source: 'achievement', achievementId: 'night-indian-normal' },
  { id: 'polar-knit-cap', name: '밤안개 향신료 두건', color: '#1b2938', accentColor: '#b39ddb', price: 0, source: 'achievement', achievementId: 'night-indian-variant' },
  { id: 'strait-night-cap', name: '해협 야간 챙모자', color: '#354856', accentColor: '#cfd8dc', price: 0, source: 'achievement', achievementId: 'night-madagascar-normal' },
  { id: 'inkglass-beanie', name: '먹물 유리 비니', color: '#1a252c', accentColor: '#80cbc4', price: 0, source: 'achievement', achievementId: 'night-madagascar-variant' },
  { id: 'lookout-storm-hat', name: '야간 망루 방풍모', color: '#34424d', accentColor: '#ffd54f', price: 0, source: 'achievement', achievementId: 'night-southatlantic-normal' },
  { id: 'pitch-lookout-cap', name: '칠흑 망루 모자', color: '#141c28', accentColor: '#ba68c8', price: 0, source: 'achievement', achievementId: 'night-southatlantic-variant' },
  { id: 'measure-band-cap', name: '눈금 띠 챙모자', color: '#796a4e', accentColor: '#eceff1', price: 0, source: 'achievement', achievementId: 'big-10' },
  { id: 'iron-hook-hat', name: '쇠바늘 낚시 모자', color: '#4e5d6b', accentColor: '#cfd8dc', price: 0, source: 'achievement', achievementId: 'big-25' },
  { id: 'lure-bucket-hat', name: '털바늘 낚시 모자', color: '#6b7a3a', accentColor: '#e0705a', price: 0, source: 'achievement', achievementId: 'big-50' },
  { id: 'gold-hook-hat', name: '금바늘 대어 모자', color: '#3b4d63', accentColor: '#ffd54f', price: 0, source: 'achievement', achievementId: 'big-100-hat' },
  { id: 'harpooner-pillbox', name: '작살잡이 가죽 모자', color: '#4e342e', price: 0, source: 'achievement', achievementId: 'named-all' },
  { id: 'shipowner-bowler', name: '선주 중절모', color: '#44403a', accentColor: '#1f1d1a', price: 0, source: 'achievement', achievementId: 'artifact-all' },
  { id: 'salt-fisher-cap', name: '소금 얼룩 어부 모자', color: '#3d5a73', accentColor: '#dfe6ea', price: 0, source: 'achievement', achievementId: 'catch-100000' },
  { id: 'megalodon-work-cap', name: '짙은 물빛 작업모', color: '#3e5060', price: 0, source: 'achievement', achievementId: 'named-megalodon-1' },
  { id: 'megalodon-fin-cap', name: '등지느러미 어부 캡', color: '#5c6f7e', accentColor: '#9fb4c7', price: 0, source: 'achievement', achievementId: 'named-megalodon-5' },
  { id: 'megalodon-silver-visor', name: '은비늘 상어 챙모자', color: '#7a8a99', accentColor: '#dfe6ea', price: 0, source: 'achievement', achievementId: 'named-megalodon-10' },
  { id: 'leviathan-dive-hood', name: '군도 잠수 두건', color: '#33536e', price: 0, source: 'achievement', achievementId: 'named-leviathan-1' },
  { id: 'leviathan-bell-cap', name: '침선 종지기 모자', color: '#4a647a', accentColor: '#d4af37', price: 0, source: 'achievement', achievementId: 'named-leviathan-5' },
  { id: 'leviathan-serpent-hat', name: '청비늘 뱀무늬 모자', color: '#2f4f75', accentColor: '#81d4fa', price: 0, source: 'achievement', achievementId: 'named-leviathan-10' },
  { id: 'ananta-lantern-hood', name: '사원 등잔 두건', color: '#3a4b5c', accentColor: '#ffb74d', price: 0, source: 'achievement', achievementId: 'named-ananta-1' },
  { id: 'ananta-rope-cap', name: '짧은 밧줄 선원모', color: '#4e5d6b', accentColor: '#d7ccc8', price: 0, source: 'achievement', achievementId: 'named-ananta-5' },
  { id: 'ananta-astrolabe-hat', name: '별시계 항해사 모자', color: '#243b6b', accentColor: '#ffd54f', price: 0, source: 'achievement', achievementId: 'named-ananta-10' },
  { id: 'dunkleos-trawl-hat', name: '저인망 뱃사람 모자', color: '#48545c', price: 0, source: 'achievement', achievementId: 'named-elder-sixgill-1' },
  { id: 'dunkleos-rivet-leather', name: '무쇠 리벳 가죽 모자', color: '#4e3f37', accentColor: '#b0bec5', price: 0, source: 'achievement', achievementId: 'named-elder-sixgill-5' },
  { id: 'dunkleos-jaw-helm', name: '강철 턱뼈 투구모', color: '#3b4a52', accentColor: '#cfd8dc', price: 0, source: 'achievement', achievementId: 'named-elder-sixgill-10' },
  { id: 'adamastor-pier-cap', name: '찬바람 부두 모자', color: '#47525e', price: 0, source: 'achievement', achievementId: 'named-adamastor-1' },
  { id: 'adamastor-storm-hood', name: '폭풍곶 방풍모', color: '#384452', accentColor: '#90a4ae', price: 0, source: 'achievement', achievementId: 'named-adamastor-5' },
  { id: 'adamastor-lantern-hood', name: '초롱불 돌기 방풍모', color: '#2f3b49', accentColor: '#ffd54f', price: 0, source: 'achievement', achievementId: 'named-adamastor-10' },
  { id: 'jasconius-island-cap', name: '화산섬 뱃사람 모자', color: '#4a5568', accentColor: '#ff8a65', price: 0, source: 'achievement', achievementId: 'named-jasconius-1' },
  { id: 'jasconius-ember-visor', name: '모닥불 재 챙모자', color: '#5d5450', accentColor: '#ff7043', price: 0, source: 'achievement', achievementId: 'named-jasconius-5' },
  { id: 'jasconius-rockback-hat', name: '바위등 거대어 모자', color: '#5f7078', accentColor: '#a1887f', price: 0, source: 'achievement', achievementId: 'named-jasconius-10' },
  { id: 'ridge-compass-cap', name: '어긋난 나침반 모자', color: '#2b3d4f', accentColor: '#cfd8dc', price: 0, source: 'achievement', achievementId: 'variant-northatlantic' },
  { id: 'ridge-lantern-cap', name: '해령 등불 선원모', color: '#1f2e3d', accentColor: '#80deea', price: 0, source: 'achievement', achievementId: 'night-northatlantic-normal' },
  { id: 'vanishing-hood', name: '극야의 흑모자', color: '#111824', accentColor: '#ba68c8', price: 0, source: 'achievement', achievementId: 'night-northatlantic-variant' },
  { id: 'gloucester-fog-cap', name: '안개 뱃고동 작업모', color: '#3c545c', price: 0, source: 'achievement', achievementId: 'named-gloucester-serpent-1' },
  { id: 'gloucester-vertebra-visor', name: '소금 등마디 챙모자', color: '#4f6973', accentColor: '#dfe6ea', price: 0, source: 'achievement', achievementId: 'named-gloucester-serpent-5' },
  { id: 'gloucester-crest-hat', name: '바다뱀 혹 비니', color: '#2f454d', accentColor: '#80cbc4', price: 0, source: 'achievement', achievementId: 'named-gloucester-serpent-10' },
  { id: 'guabancex-sargasso-hood', name: '모자반 매듭 두건', color: '#3a4b66', accentColor: '#8fa3bf', price: 0, source: 'achievement', achievementId: 'named-guabancex-1' },
  { id: 'guabancex-eye-hat', name: '폭풍눈 방수모', color: '#2c3a54', accentColor: '#81d4fa', price: 0, source: 'achievement', achievementId: 'named-guabancex-5' },
  { id: 'guabancex-fin-crown', name: '소용돌이 지느러미 모자', color: '#232f47', accentColor: '#ffd54f', price: 0, source: 'achievement', achievementId: 'named-guabancex-10' },
  { id: 'event-hat-basin-conical', name: '천지 강태공 삿갓', color: '#d9b45a', accentColor: '#4fc3f7', price: 0, source: 'event' },
  { id: 'event-hat-abyss-crown', name: '천년 비늘 왕관', color: '#ffd54f', accentColor: '#f472b6', price: 0, source: 'event' },
  { id: 'santa-hat', name: '산타모자', color: '#c62828', accentColor: '#eceff1', price: 0, source: 'event' },
];

export const isAchievementHat = (hat: Hat): boolean => hat.source === 'achievement';
export const isEventHat = (hat: Hat): boolean => hat.source === 'event';

export function hatById(id: unknown): Hat | undefined {
  return typeof id === 'string' ? HATS.find(h => h.id === id) : undefined;
}

/** 지금 배포된 세이브 셰이프의 옛 의상 id → 프리셋 색. 이름과 색 조합은 프리셋으로만 남는다 */
const LEGACY_OUTFIT_COLORS: Readonly<Record<string, { shirt: number; pants: number }>> = {
  default: { shirt: 0, pants: 0 },
  fisher: { shirt: 6, pants: 1 },
  sunset: { shirt: 2, pants: 7 },
  navy: { shirt: 10, pants: 5 },
  forest: { shirt: 4, pants: 2 },
  nightsea: { shirt: 7, pants: 3 },
};

/** 옛 의상 이름 — 색만 남기고 기본 의상으로 읽는다 */
const LEGACY_OUTFIT_NAMES: Readonly<Record<string, true>> = {
  default: true, fisher: true, sunset: true, navy: true, forest: true, nightsea: true,
};

/** 신뢰할 수 없는 값을 외형으로 읽는다.
 *  - 새 셰이프: 팔레트 번호를 그대로 쓰고, 모르는 의상 id는 기본 의상이다.
 *  - 옛 `{shirt,pants,hat}` 셰이프: 색 번호를 보존하고 의상은 기본이다.
 *  - 지금 배포된 `{outfit,hat}` 셰이프: 옛 의상 id의 프리셋 색을 채우고 의상은 기본이다.
 *  모르는 모자·코스튬·배 스킨 id는 없음이다 */
export function safeLook(raw: unknown): Look {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_LOOK;
  const rec = raw as Record<string, unknown>;
  const legacy = typeof rec.outfit === 'string' && Object.hasOwn(LEGACY_OUTFIT_COLORS, rec.outfit)
    ? LEGACY_OUTFIT_COLORS[rec.outfit]
    : null;
  const shirt = inPalette(rec.shirt, SHIRT_COLORS)
    ? rec.shirt
    : legacy && rec.shirt === undefined ? legacy.shirt : DEFAULT_LOOK.shirt;
  const pants = inPalette(rec.pants, PANTS_COLORS)
    ? rec.pants
    : legacy && rec.pants === undefined ? legacy.pants : DEFAULT_LOOK.pants;
  const named = outfitById(rec.outfit);
  const outfit = named && LEGACY_OUTFIT_NAMES[named.id] !== true ? named.id : DEFAULT_LOOK.outfit;
  const hat = hatById(rec.hat)?.id ?? null;
  const costume = costumeById(rec.costume)?.id ?? null;
  const boatSkin = boatSkinById(rec.boatSkin)?.id ?? null;
  return { shirt, pants, hat, outfit, costume, boatSkin };
}

/** 보유 의상 목록 위생 — 현행 카탈로그의 골드 의상만, 중복 없이 남긴다(base는 넣지 않는다) */
export function safeOutfits(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    const outfit = outfitById(value);
    if (outfit && outfit.source !== 'starter' && !out.includes(outfit.id)) out.push(outfit.id);
  }
  return out;
}

/** 보유 코스튬 목록 위생 — 현행 카탈로그의 코스튬만, 처음 나온 순서로 한 번씩 남긴다 */
export function safeCostumes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    const costume = costumeById(value);
    if (costume && !out.includes(costume.id)) out.push(costume.id);
  }
  return out;
}

/** 보유 배 스킨 목록 위생 — 현행 카탈로그의 배 스킨만, 처음 나온 순서로 한 번씩 남긴다 */
export function safeBoatSkins(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    const skin = boatSkinById(value);
    if (skin && !out.includes(skin.id)) out.push(skin.id);
  }
  return out;
}

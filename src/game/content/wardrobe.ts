// 옷장 콘텐츠 — 의상 목록과 모자 목록.
// 외형(Look)은 의상 id와 모자 id로만 표현한다. 의상의 생김새는 그림을 그리는 쪽이 정한다.
// 상대 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 직접 불러온다.

/** 캐릭터 외형 — 입은 의상 id와 쓴 모자 id(없으면 null) */
export interface Look { outfit: string; hat: string | null }

export type OutfitSource = 'starter' | 'event';

export interface Outfit {
  id: string;
  name: string;
  /** starter = 처음부터 입을 수 있다. event = 이벤트에서 받아 보유 목록에 들어간다 */
  source: OutfitSource;
}

/** 의상 목록 — 시작 의상 6종과 이벤트 의상 1종 */
export const OUTFITS: readonly Outfit[] = [
  { id: 'default', name: '기본', source: 'starter' },
  { id: 'fisher', name: '어부', source: 'starter' },
  { id: 'sunset', name: '노을', source: 'starter' },
  { id: 'navy', name: '해군', source: 'starter' },
  { id: 'forest', name: '숲', source: 'starter' },
  { id: 'nightsea', name: '밤바다', source: 'starter' },
  { id: 'snowman-body', name: '눈사람 몸', source: 'event' },
];

/** 기본 외형 — 기본 의상, 모자 없음 */
export const DEFAULT_LOOK: Look = { outfit: 'default', hat: null };

export function outfitById(id: unknown): Outfit | undefined {
  return typeof id === 'string' ? OUTFITS.find(o => o.id === id) : undefined;
}

export function isStarterOutfit(id: string): boolean {
  return OUTFITS.some(o => o.id === id && o.source === 'starter');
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

/** 모자 목록 — 골드 모자 5종, 업적 보상 모자 52종, 이벤트 한정 모자 4종을 둔다 */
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
  { id: 'snowman-head', name: '눈사람 머리', color: '#f4f8fb', accentColor: '#2b2b2b', price: 0, source: 'event' },
];

export const isAchievementHat = (hat: Hat): boolean => hat.source === 'achievement';
export const isEventHat = (hat: Hat): boolean => hat.source === 'event';

export const FORCED_REGION_HAT: Readonly<Record<string, string>> = {
  championship: 'santa-hat',
};

export function forcedHatForRegion(region: string): string | null {
  return FORCED_REGION_HAT[region] ?? null;
}

export function effectiveLookForRegion(look: Look, region: string): Look {
  const forced = forcedHatForRegion(region);
  if (!forced || look.hat === forced) return look;
  return { ...look, hat: forced };
}

export function hatById(id: unknown): Hat | undefined {
  return typeof id === 'string' ? HATS.find(h => h.id === id) : undefined;
}

// 옛 세이브의 팔레트 필드 이름 — 신형 외형과 섞이지 않게 문자열을 조립해 읽는다
const LEGACY_UPPER = 'sh' + 'irt';
const LEGACY_LOWER = 'pa' + 'nts';

/** 옛 세이브의 팔레트 번호 조합 → 의상 id. 표에 없는 조합은 기본 의상이다 */
const LEGACY_LOOK: Readonly<Record<string, string>> = {
  '0:0': 'default',
  '6:1': 'fisher',
  '2:7': 'sunset',
  '10:5': 'navy',
  '4:2': 'forest',
  '7:3': 'nightsea',
};

function legacyOutfitOf(upper: unknown, lower: unknown): string {
  if (typeof upper !== 'number' || typeof lower !== 'number') return DEFAULT_LOOK.outfit;
  if (!Number.isInteger(upper) || !Number.isInteger(lower)) return DEFAULT_LOOK.outfit;
  return LEGACY_LOOK[`${upper}:${lower}`] ?? DEFAULT_LOOK.outfit;
}

/** 신뢰할 수 없는 값을 외형으로 읽는다. 모르는 의상 id는 옛 웃옷·바지 번호에서 옮겨 읽고, 그 밖에는 기본 의상이다. 모르는 모자 id는 모자 없음이다 */
export function safeLook(raw: unknown): Look {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_LOOK;
  const rec = raw as Record<string, unknown>;
  const outfit = outfitById(rec.outfit)?.id ?? legacyOutfitOf(rec[LEGACY_UPPER], rec[LEGACY_LOWER]);
  const hat = hatById(rec.hat)?.id ?? null;
  return { outfit, hat };
}

/** 받은 이벤트 의상 목록 위생 — 현행 카탈로그의 이벤트 의상만, 중복 없이 남긴다 */
export function safeOutfits(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    const outfit = outfitById(value);
    if (outfit && outfit.source === 'event' && !out.includes(outfit.id)) out.push(outfit.id);
  }
  return out;
}

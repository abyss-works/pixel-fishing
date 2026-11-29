// 적용 중인 효과 카드·슬롯 모델 — 도시락/미끼 슬롯, 활성 비약, 오늘의 운세의 지금 효과, 남은 시간 표기와 막대 비율, 카드 표시 조건과 잠금 문안.
// 효과가 걸리는 범위와 끝나는 시점은 게임 규칙(해금, 슬롯 상태, 운세/물약)이 정하고, 이 모듈은 그것을 화면용 값으로 옮긴다.
// 효과를 읽는 요리·물약 값은 콘텐츠 표에서 오고 여기서 다시 적지 않는다.
import { COOKING_UNLOCK_BOAT, recipeById } from '../../../game/content/cooking';
import type { CookKind, Recipe } from '../../../game/content/cooking';
import type { Potion } from '../../../game/content/potions';
import { cookingUnlocked, isActiveSlot, maxBaitSlots, slotDurationMs } from '../../../game/rules/cooking';
import { activePotionsOf, fortuneOf } from '../../../game/rules/fortune';
import type { FortuneTarget } from '../../../game/rules/fortune';
import type { GameState } from '../../../game/rules/logic';
import { fmtEffectDuration } from '../../../shared/lib/effectDuration';
import { UNVERIFIED_LOCK_TEXT, facilityGuestAllowed, facilityProgress, menuLock, progressNote } from '../../display/model/menuLock';
import type { AccountLockState } from '../../display/model/menuLock';
import {
  FORTUNE_TARGET_BONUS_LABEL,
  formatLuckMult,
  fortuneEffectRows,
  fortuneName,
} from '../../fortune/model/fortune';
import { SLOT_SCOPE, recipeEffectLines, recipeEffectNote, recipeEffectText, recipeLabel, recipeTitle, titleLabel } from './recipes';
import type { RecipeEffectLine, RecipeTitle } from './recipes';

const MIN_MS = 60_000;

export const SUB_MINUTE_POLL_MS = 1_000;
export const DEFAULT_POLL_MS = 5_000;

/** 1분 미만 활성 슬롯이 하나라도 있으면 1초, 없으면 5초 갱신 주기를 돌려준다 */
export function slotPollIntervalMs(game: Pick<GameState, 'slots'>, now: string): number {
  for (const key of ALL_SLOT_KEYS) {
    const slot = activeSlot(game, key, now);
    if (slot && slot.remainingMs < MIN_MS) return SUB_MINUTE_POLL_MS;
  }
  return DEFAULT_POLL_MS;
}

/** 슬롯 키 — 슬롯 종류와 그 슬롯에 넣는 요리 종류가 같은 이름이다 */
export type SlotKey = CookKind;

/** 저장 슬롯 키 — 다중 미끼 슬롯(bait2)을 포함한 실제 슬롯 키 */
export type SlotInstanceKey = 'lunch' | 'bait' | 'bait2';

/** 활성 슬롯을 확인하는 순서 — 도시락, 첫 번째 미끼, 두 번째 미끼 */
export const ALL_SLOT_KEYS: readonly SlotInstanceKey[] = ['lunch', 'bait', 'bait2'];

/** 툴팁 목록의 남은 시간 표기 - 1분 이상은 분까지만, 1분 미만은 초만 쓴다 */
export function fmtSlotTimeLeft(remainingMs: number): string {
  return fmtEffectDuration(remainingMs / MIN_MS);
}

/** 효과가 든 슬롯 하나 */
export interface ActiveSlot {
  key: SlotKey;
  /** 실제 저장 슬롯 키('lunch' | 'bait' | 'bait2') */
  slotKey: SlotInstanceKey;
  recipe: Recipe;
  /** 화면에 쓰는 요리 이름 */
  label: string;
  /** 이름과 표시 등급 — 괄호만 등급색으로 칠하는 화면용 */
  title: RecipeTitle;
  /** 남은 시간(ms) — 0보다 크다 */
  remainingMs: number;
  /** 툴팁에 쓰는 남은 시간("8시간 12분") */
  timeLeft: string;
  /** 효과 줄 */
  effects: RecipeEffectLine[];
  /** 툴팁 목록 - 효과 줄 뒤에 남은 시간 줄을 붙인다 */
  rows: RecipeEffectLine[];
  /** 그 슬롯 종류의 적용 낚시와 지속 안내 */
  note: string;
}

/** 지금 효과가 든 슬롯. 비었거나 끝났거나 콘텐츠에 없는 요리면 null이다 */
export function activeSlot(game: Pick<GameState, 'slots'>, slotKey: SlotInstanceKey, now: string): ActiveSlot | null {
  const key: SlotKey = slotKey === 'lunch' ? 'lunch' : 'bait';
  const slot = game.slots[slotKey];
  if (!isActiveSlot(slot, key, now)) return null;
  const recipe = recipeById(slot.id)!;
  const remainingMs = Date.parse(slot.endsAt) - Date.parse(now);
  const timeLeft = fmtSlotTimeLeft(remainingMs);
  const effects = recipeEffectLines(recipe);
  return {
    key, slotKey, recipe, label: recipeLabel(recipe), title: recipeTitle(recipe), remainingMs, timeLeft,
    effects, rows: [...effects, { label: '남은 시간', value: timeLeft }], note: recipeEffectNote(recipe.kind),
  };
}

export type EffectCardKind = 'lunch' | 'bait' | 'potion' | 'fortune';

/** 적용 중인 효과 카드의 자리 하나 - 아이콘 한 칸과 막대 하나다 */
export interface EffectCardItem {
  /** 자리 키 - 도시락, 미끼, 비약, 운세 */
  id: EffectCardKind;
  kind: EffectCardKind;
  /** 접근성 이름에 쓰는 효과 이름. 꺼진 자리는 자리 이름이다 */
  name: string;
  /** 효과가 켜져 있는가 */
  on: boolean;
  /** 막대 비율(0~1). 도시락과 미끼는 남은 시간 비율, 비약과 운세는 켜져 있으면 1이고 꺼져 있으면 0이다 */
  ratio: number;
}

/** 네 자리는 항상 도시락, 미끼, 비약, 운세 순서로 모두 담긴다 */
export type EffectCard =
  | { state: 'locked'; lines: string[]; items: EffectCardItem[] }
  | { state: 'empty' | 'active'; items: EffectCardItem[] };

const POTION_TARGETS: readonly FortuneTarget[] = ['rarity', 'sell', 'named'];

const potionLuckEntries = (potion: Potion): readonly (readonly [FortuneTarget, number])[] => {
  const luck = potion.effects.luck as Partial<Record<FortuneTarget, number>> | undefined;
  return POTION_TARGETS
    .map(target => [target, luck?.[target]] as const)
    .filter((entry): entry is readonly [FortuneTarget, number] => typeof entry[1] === 'number' && entry[1] > 0);
};

const SEAT_NAME: Record<EffectCardKind, string> = { lunch: '도시락', bait: '미끼', potion: '비약', fortune: '운세' };

/**
 * 오른쪽 아래 열의 적용 중인 효과 카드.
 * 도시락, 미끼, 비약, 운세 네 자리를 항상 이 순서로 낸다. 도시락과 미끼의 막대 비율은 남은 시간을 규칙의 전체 지속 시간으로
 * 나눠 0~1로 자른다(먹은 뒤 지속 보정이 바뀌어 남은 시간이 더 길어도 가득 찬 막대). 미끼 자리는 켜진 미끼 슬롯이 둘이면 남은 시간이 더 짧은 슬롯을, 하나면 그 슬롯을 보인다.
 * 요리가 열리기 전이나 게스트 상태에서 적용 중인 효과도 없으면 잠금(locked), 열린 뒤 적용 중인 효과가 없으면 비어 있음(empty)이다.
 */
export function selectEffectCard(game: GameState, now: string, account: AccountLockState): EffectCard {
  const slotSeat = (kind: 'lunch' | 'bait', keys: readonly SlotInstanceKey[]): EffectCardItem => {
    const slot = keys.map(key => activeSlot(game, key, now)).filter(s => s !== null)
      .reduce<ActiveSlot | undefined>((a, b) => (a && a.remainingMs <= b.remainingMs ? a : b), undefined);
    if (!slot) return { id: kind, kind, name: SEAT_NAME[kind], on: false, ratio: 0 };
    const ratio = Math.min(1, Math.max(0, slot.remainingMs / slotDurationMs(slot.recipe, game)));
    return { id: kind, kind, name: slot.label, on: true, ratio };
  };
  const [potion] = activePotionsOf(game.potions, now);
  const fortune = fortuneOf(game, now);
  const items: EffectCardItem[] = [
    slotSeat('lunch', ['lunch']),
    slotSeat('bait', ['bait', 'bait2']),
    { id: 'potion', kind: 'potion', name: potion?.name ?? SEAT_NAME.potion, on: !!potion, ratio: potion ? 1 : 0 },
    { id: 'fortune', kind: 'fortune', name: fortune ? fortuneName(fortune) : SEAT_NAME.fortune, on: !!fortune, ratio: fortune ? 1 : 0 },
  ];
  if (items.some(item => item.on)) return { state: 'active', items };

  const progress = facilityProgress('kitchen', game.boat);
  const locked = !cookingUnlocked(game.boat) || (account !== 'account' && !facilityGuestAllowed('kitchen'));
  if (locked) {
    const lock = menuLock({ account, guestAllowed: facilityGuestAllowed('kitchen'), feature: '적용 중인 효과', progress });
    if (lock.kind === 'progress') {
      return { state: 'locked', lines: progressNote(COOKING_UNLOCK_BOAT, '부엌에서 도시락과 미끼를 만들 수 있어요.'), items };
    }
    if (lock.kind !== 'none') {
      return { state: 'locked', lines: lock.lines, items };
    }
  }

  return { state: 'empty', items };
}

export interface ActiveEffectEntry {
  id: string;
  title: RecipeTitle;
  durationText: string;
  stats: readonly RecipeEffectLine[];
  description?: string;
}

export interface ActiveEffectsView {
  hasAny: boolean;
  lunch: ActiveEffectEntry[];
  bait: {
    slots: ActiveEffectEntry[];
    maxSlots: number;
  };
  potions: ActiveEffectEntry[];
  fortune: ActiveEffectEntry | null;
}

function potionEffectMultiplierRows(potion: Potion): RecipeEffectLine[] {
  const entries = potionLuckEntries(potion);
  if (entries.length === 0) return [{ text: potion.description }];
  if (entries.length === POTION_TARGETS.length && entries.every(([, v]) => v === entries[0][1])) {
    return [{ label: '모든 행운 효과', value: formatLuckMult(1 + entries[0][1]) }];
  }
  return entries.map(([target, v]) => ({ label: FORTUNE_TARGET_BONUS_LABEL[target], value: formatLuckMult(1 + v) }));
}

/** 적용 중인 효과 창 모델 — 도시락(방치)·미끼(수동)·비약·오늘의 운세 4개 구획 */
export function selectActiveEffectsView(game: GameState, now: string): ActiveEffectsView {
  const lunchSlot = activeSlot(game, 'lunch', now);
  const lunch: ActiveEffectEntry[] = lunchSlot ? [{
    id: lunchSlot.slotKey,
    title: lunchSlot.title,
    durationText: `${lunchSlot.timeLeft} 남음`,
    stats: lunchSlot.effects,
    description: `${SLOT_SCOPE.lunch} 효과가 있어요.`,
  }] : [];

  const baitSlots: ActiveEffectEntry[] = (['bait', 'bait2'] as const).flatMap((key): ActiveEffectEntry[] => {
    const slot = activeSlot(game, key, now);
    if (!slot) return [];
    return [{
      id: slot.slotKey,
      title: slot.title,
      durationText: `${slot.timeLeft} 남음`,
      stats: slot.effects,
    }];
  });

  const potions: ActiveEffectEntry[] = activePotionsOf(game.potions, now).map(potion => ({
    id: `potion:${potion.id}`,
    title: { name: potion.name, grade: potion.grade },
    durationText: '하루 동안',
    stats: potionEffectMultiplierRows(potion),
  }));

  const dailyFortune = fortuneOf(game, now);
  const fortune: ActiveEffectEntry | null = dailyFortune ? {
    id: 'fortune',
    title: { name: fortuneName(dailyFortune), grade: null },
    durationText: '하루 동안',
    stats: fortuneEffectRows(dailyFortune).map(r => ({ label: r.label, value: r.value })),
  } : null;

  return {
    hasAny: lunch.length > 0 || baitSlots.length > 0 || potions.length > 0 || fortune !== null,
    lunch,
    bait: { slots: baitSlots, maxSlots: maxBaitSlots(game) },
    potions,
    fortune,
  };
}

const OFF_HINT: Record<EffectCardKind, string> = {
  lunch: '부엌에서 만든 도시락을 가방에서 사용하면 켜져요.',
  bait: '부엌에서 만든 미끼를 가방에서 사용하면 켜져요.',
  potion: '가방에서 비약을 사용하면 하루 동안 켜져요.',
  fortune: '물고기를 낚으면 오늘의 운세가 정해져요.',
};

/** 카드 툴팁의 켜진 항목 - 효과 창의 한 칸과 같은 값에 접근성 이름용 이름 글자와 툴팁에 그릴 줄 목록(효과 줄 뒤에 설명 줄)을 더한다 */
export interface EffectCardDetailEntry extends ActiveEffectEntry {
  label: string;
  lines: RecipeEffectLine[];
}

/** 카드 툴팁의 한 자리. 항목이 없으면 꺼진 자리이고 offText가 켜는 방법이다(켜는 방법을 알릴 수 없으면 null) */
export interface EffectCardDetailSeat {
  kind: EffectCardKind;
  seatName: string;
  entries: EffectCardDetailEntry[];
  offText: string | null;
}

export interface EffectCardDetail {
  seats: EffectCardDetailSeat[];
  /** 요리 해금 전 한 번만 보이는 안내 */
  cookingNote: string | null;
  ariaLabel: string;
}

/** 적용 중인 효과 카드의 툴팁 묶음과 접근성 이름. 켜진 자리의 내용은 효과 창 모델(selectActiveEffectsView)을 그대로 쓴다 */
export function selectEffectCardDetail(game: GameState, now: string, account: AccountLockState): EffectCardDetail {
  const view = selectActiveEffectsView(game, now);
  const withLabel = (list: readonly ActiveEffectEntry[]): EffectCardDetailEntry[] =>
    list.map(e => ({ ...e, label: titleLabel(e.title), lines: [...e.stats, ...(e.description ? [{ text: e.description }] : [])] }));
  const entries: Record<EffectCardKind, EffectCardDetailEntry[]> = {
    lunch: withLabel(view.lunch),
    bait: withLabel(view.bait.slots),
    potion: withLabel(view.potions),
    fortune: withLabel(view.fortune ? [view.fortune] : []),
  };
  const kitchenUnverified = menuLock({ account, guestAllowed: facilityGuestAllowed('kitchen'), feature: '적용 중인 효과' }).kind === 'unverified';
  const kinds: EffectCardKind[] = ['lunch', 'bait', 'potion', 'fortune'];
  const seats = kinds.map((kind): EffectCardDetailSeat => ({
    kind, seatName: SEAT_NAME[kind], entries: entries[kind],
    offText: entries[kind].length > 0 ? null : kitchenUnverified && (kind === 'lunch' || kind === 'bait') ? UNVERIFIED_LOCK_TEXT : OFF_HINT[kind],
  }));
  const sentence = (t: string): string => (t.endsWith('.') ? t : `${t}.`);
  const text = seats.flatMap(s => s.entries.length === 0
    ? [`${s.seatName} 없음.`, ...(s.offText ? [s.offText] : [])]
    : [
      `${s.seatName} ${s.entries.map(e => `${e.label} ${e.durationText}`).join(', ')}.`,
      ...s.entries.flatMap(e => [...(e.stats.length === 0 ? [] : [sentence(e.stats.map(recipeEffectText).join(', '))]), ...(e.description ? [e.description] : [])]),
    ]);
  const cookingNote = cookingUnlocked(game.boat) ? null : progressNote(COOKING_UNLOCK_BOAT, '부엌에서 도시락과 미끼를 만들 수 있어요.')[0];
  return {
    seats,
    cookingNote,
    ariaLabel: ['적용 중인 효과.', ...text, ...(cookingNote ? [cookingNote] : [])].join(' '),
  };
}

import {
  COSTUMES, DEFAULT_LOOK, HATS, LEGACY_SNOWMAN_ITEMS, LOOK_PRESETS, OUTFITS, costumeById,
  hatById, isAchievementHat, isEventHat, outfitById,
} from '../../../game/content/wardrobe';
import type { Costume, Hat, HatSource, Look, Outfit } from '../../../game/content/wardrobe';
import { achievementForHatId, namedSpoilerPlace } from '../../../game/content/achievements';
import { achievementProgress } from '../../../game/rules/achievements';
import { REJECT_TEXT, canBuyHat, canBuyOutfit } from '../../../game/rules/rules';
import type { GameState } from '../../../game/rules/logic';

// 옷장 창의 파생 모델 — 판정은 게임 규칙(canBuyHat·canBuyOutfit)을 그대로 쓰고, 여기서는 화면이 읽을 값으로 묶는다.

const EVENT_HAT_UNOWNED_HINT: Readonly<Record<string, string>> = {
  'santa-hat': '겨울 이벤트 기간에 접속하면 우편함으로 받을 수 있어요.',
};
const EVENT_HAT_OWNED_HINT: Readonly<Record<string, string>> = {
  'santa-hat': '겨울 이벤트 접속 선물',
  'event-hat-angler-champion': '강태공 선수권 대회 1위 보상',
};
const DEFAULT_EVENT_HAT_UNOWNED_HINT = '이벤트에서 얻을 수 있는 한정 모자예요.';
const EVENT_OUTFIT_OWNED_HINT: Readonly<Record<string, string>> = {
  'angler-champion-vest': '강태공 선수권 대회 1위 보상',
};
const DEFAULT_EVENT_OUTFIT_OWNED_HINT = '강태공 선수권 대회 1위 보상';

export interface HatDisplayInfo {
  id: string;
  name: string;
  look: Look | null;
}

/** 모자 id를 이름과 머리 미리보기용 외형으로 풀어낸다. 미등록 id는 외형이 null이다 */
export function resolveHatDisplay(id: string): HatDisplayInfo {
  const hat = hatById(id);
  // 카탈로그에서 은퇴한 눈사람 세트는 과거 우편·기록에서 이름만 유지한다
  return {
    id,
    name: hat?.name ?? LEGACY_SNOWMAN_ITEMS[id]?.name ?? id,
    look: hat ? { ...DEFAULT_LOOK, hat: hat.id } : null,
  };
}

/** 고른 색이 지금 입은 색과 다른가 — [입기]·[되돌리기] 활성 기준 */
export function clothesChanged(worn: Look, pick: { shirt: number; pants: number }): boolean {
  return worn.shirt !== pick.shirt || worn.pants !== pick.pants;
}

/** 색 조합 이름 — 프리셋과 같으면 프리셋 이름, 아니면 직접 고른 색 */
export function colorsName(pick: { shirt: number; pants: number }): string {
  const preset = LOOK_PRESETS.find(p => p.shirt === pick.shirt && p.pants === pick.pants);
  return preset ? preset.name : '직접 고른 색';
}

/** 의상 이름 — 모르는 id는 기본 의상 */
export function outfitName(id: string): string {
  return outfitById(id)?.name ?? '기본';
}

/** 옷 탭 의상 격자 — 기본과 유료 5종, 6칸 */
export const OUTFIT_GRID: readonly Outfit[] = OUTFITS;

/** 옷장 의상 목록에 보이는 의상 — 보유하지 않은 이벤트 한정 의상은 목록에서 뺀다 */
export function visibleOutfits(
  game: Pick<GameState, 'outfits'>,
  outfits: readonly Outfit[] = OUTFITS,
): readonly Outfit[] {
  return outfits.filter(o => o.source === 'starter' || o.source === 'gold' || game.outfits.includes(o.id));
}

export type OutfitActionKind = 'wear' | 'buy';

export interface OutfitDetail {
  name: string;
  source: Outfit['source'];
  price: number;
  /** 지금 입고 있는가 */
  worn: boolean;
  /** 가지거나 처음부터 입을 수 있는가 */
  owned: boolean;
  action: OutfitActionKind;
  /** 사기를 막는 이유 문구. 살 수 있거나 사기 버튼이 아니면 null */
  buyBlock: string | null;
  /** 이벤트 의상의 획득 출처 안내. 기본·골드 의상이면 null */
  eventHint: string | null;
}

/** 의상 카드의 이름·가격·버튼 판정 */
export function outfitDetail(
  game: GameState,
  id: string,
  outfits: readonly Outfit[] = OUTFITS,
): OutfitDetail {
  const outfit = (outfits === OUTFITS ? outfitById(id) : outfits.find(o => o.id === id)) ?? outfits[0] ?? OUTFITS[0];
  const isEventOutfit = outfit.source !== 'starter' && outfit.source !== 'gold';
  const owned = outfit.source === 'starter' || game.outfits.includes(outfit.id);
  const worn = game.look.outfit === outfit.id;
  const eventHint = isEventOutfit
    ? (EVENT_OUTFIT_OWNED_HINT[outfit.id] ?? DEFAULT_EVENT_OUTFIT_OWNED_HINT)
    : null;
  if (owned) {
    return {
      name: outfit.name,
      source: outfit.source,
      price: isEventOutfit ? 0 : outfit.price,
      owned,
      worn,
      action: 'wear',
      buyBlock: null,
      eventHint,
    };
  }
  const check = canBuyOutfit(game, outfit.id);
  return {
    name: outfit.name,
    source: outfit.source,
    price: outfit.price,
    owned,
    worn,
    action: 'buy',
    buyBlock: check.ok ? null : REJECT_TEXT[check.reason],
    eventHint,
  };
}

/** 코스튬 id의 표시 이름 — 은퇴한 눈사람 세트 id는 과거 기록용 이름으로 푼다 */
export function costumeName(id: string): string {
  return costumeById(id)?.name ?? LEGACY_SNOWMAN_ITEMS[id]?.name ?? id;
}

/** 옷 탭 코스튬 격자 — 지금은 이벤트 보상 1종, 늘면 같은 줄에 붙는다 */
export const COSTUME_GRID: readonly Costume[] = COSTUMES;

export type CostumeActionKind = 'wear' | 'unwear' | 'locked';

export interface CostumeDetail {
  name: string;
  owned: boolean;
  worn: boolean;
  action: CostumeActionKind;
  /** 미보유 코스튬의 획득 안내. 보유했으면 null */
  hint: string | null;
}

/** 코스튬 카드의 보유·착용·버튼 판정 */
export function costumeDetail(game: GameState, id: string): CostumeDetail {
  const costume = costumeById(id) ?? COSTUMES[0];
  const owned = game.costumes.includes(costume.id);
  const worn = game.look.costume === costume.id;
  return {
    name: costume.name,
    owned,
    worn,
    action: worn ? 'unwear' : owned ? 'wear' : 'locked',
    hint: owned ? null : '이벤트에서 받을 수 있어요.',
  };
}

/** 미리보기 모드 — stored = 저장 외형(코스튬 포함), underlying = 코스튬을 벗긴 편집 초안, candidate = 고른 코스튬을 적용한 외형 */
export type PreviewMode = 'stored' | 'underlying' | 'candidate';

/** 옷장 미리보기 외형 — 모드에 따라 저장값·밑모습·고른 코스튬 외형을 고른다 */
export function previewLook(game: GameState, pick: Partial<Look>, mode: PreviewMode): Look {
  if (mode === 'stored') return game.look;
  const base: Look = { ...game.look, ...pick };
  if (mode === 'underlying') return { ...base, costume: null };
  return { ...base, costume: pick.costume ?? game.look.costume };
}

/** 옷장 모자 목록에 보이는 모자 — 보유하지 않은 이벤트 한정 모자는 목록과 전체 수에서 뺀다 */
export function visibleHats(game: Pick<GameState, 'hats'>): readonly Hat[] {
  return HATS.filter(h => !isEventHat(h) || game.hats.includes(h.id));
}

/** 모자 탭 라벨의 가진 수/전체 */
export function hatCountText(game: GameState): string {
  const hats = visibleHats(game);
  const owned = hats.filter(h => game.hats.includes(h.id)).length;
  return `${owned}/${hats.length}`;
}

export type HatActionKind = 'wear' | 'unwear' | 'buy' | 'achievement' | 'event';

export interface HatDetail {
  name: string;
  price: number;
  source: HatSource;
  owned: boolean;
  worn: boolean;
  action: HatActionKind;
  /** 사기를 막는 이유 문구. 살 수 있거나 사기 버튼이 아니면 null */
  buyBlock: string | null;
  /** 업적 모자의 해금 업적과 진척. 골드·이벤트 모자면 null */
  unlock: { achievementName: string; condition: string; current: number; target: number } | null;
  /** 이벤트 모자의 획득 안내 문구. 골드·업적 모자면 null */
  eventHint: string | null;
}

function resolveHatUnlock(game: GameState, hat: Hat): HatDetail['unlock'] {
  const ach = achievementForHatId(hat.id);
  if (!ach) return null;
  const p = achievementProgress(game, ach.id);
  const hideNamed = Boolean(
    ach.namedId && ach.namedQuestId && !game.clearedNamed.includes(ach.namedQuestId),
  );
  const place = hideNamed && ach.namedId ? namedSpoilerPlace(ach.namedId) : null;
  return {
    achievementName: place ? `${place} 네임드 토벌 ${p.target}회` : ach.name,
    condition: place ? `${place}의 네임드를 ${p.target}회 토벌해요.` : ach.desc,
    current: p.current,
    target: p.target,
  };
}

/** 모자 상세 칸의 이름·가격·버튼 판정 */
export function hatDetail(
  game: GameState,
  hatId: string,
  catalog?: readonly Hat[],
): HatDetail {
  const hat = (catalog ? catalog.find(h => h.id === hatId) : hatById(hatId))!;
  const owned = game.hats.includes(hat.id);
  const worn = game.look.hat === hat.id;
  const unlock = isAchievementHat(hat) ? resolveHatUnlock(game, hat) : null;
  const eventHint = isEventHat(hat)
    ? (owned ? (EVENT_HAT_OWNED_HINT[hat.id] ?? null) : (EVENT_HAT_UNOWNED_HINT[hat.id] ?? DEFAULT_EVENT_HAT_UNOWNED_HINT))
    : null;
  if (!owned) {
    if (isAchievementHat(hat)) {
      return {
        name: hat.name, price: hat.price, source: hat.source, owned, worn, action: 'achievement',
        buyBlock: REJECT_TEXT['achievement-hat-only'],
        unlock,
        eventHint: null,
      };
    }
    if (isEventHat(hat)) {
      return {
        name: hat.name, price: hat.price, source: hat.source, owned, worn, action: 'event',
        buyBlock: eventHint ?? DEFAULT_EVENT_HAT_UNOWNED_HINT,
        unlock: null,
        eventHint,
      };
    }
    const check = canBuyHat(game, hat.id);
    return {
      name: hat.name, price: hat.price, source: hat.source, owned, worn, action: 'buy',
      buyBlock: check.ok ? null : REJECT_TEXT[check.reason], unlock: null, eventHint: null,
    };
  }
  return {
    name: hat.name, price: hat.price, source: hat.source, owned, worn,
    action: worn ? 'unwear' : 'wear', buyBlock: null, unlock, eventHint,
  };
}

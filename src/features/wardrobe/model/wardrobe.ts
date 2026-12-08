import {
  BOAT_SKINS, COSTUMES, DEFAULT_LOOK, HATS, LOOK_PRESETS, OUTFITS,
  boatSkinById, costumeById, hatById, isAchievementHat, isEventHat, outfitById,
} from '../../../game/content/wardrobe';
import type { BoatSkin, Costume, Hat, HatSource, Look, Outfit } from '../../../game/content/wardrobe';
import {
  boatSkinLabelOrFallback,
  costumeLabelOrFallback,
  hatLabelOrFallback,
  outfitLabelOrFallback,
} from '../../../game/content/catalogLabels';
import { boatNameOf } from '../../../game/content/boats';
import { achievementForHatId, namedSpoilerPlace } from '../../../game/content/achievements';
import { achievementProgress } from '../../../game/rules/achievements';
import { REJECT_TEXT, canBuyHat, canBuyOutfit, canWearBoatSkin } from '../../../game/rules/rules';
import type { GameState } from '../../../game/rules/logic';

// 옷장 창의 파생 모델 — 판정은 게임 규칙(canBuyHat·canBuyOutfit·canWearBoatSkin)을 그대로 쓰고, 여기서는 화면이 읽을 값으로 묶는다.

export type Screen = 'clothes' | 'hats' | 'boatSkins';

const EVENT_HAT_UNOWNED_HINT: Readonly<Record<string, string>> = {
  'santa-hat': '겨울 이벤트 기간에 접속하면 우편함으로 받을 수 있어요.',
};
const EVENT_HAT_OWNED_HINT: Readonly<Record<string, string>> = {
  'santa-hat': '겨울 이벤트 접속 선물',
};
const DEFAULT_EVENT_HAT_UNOWNED_HINT = '이벤트에서 얻을 수 있는 한정 모자예요.';
const BOAT_SKIN_DESCRIPTION: Readonly<Record<string, string>> = {
  'angler-raft': '강태공 선수권 대회 1위 맞춤 보상',
};
const DEFAULT_BOAT_SKIN_DESCRIPTION = '이벤트에서 받은 배 스킨이에요.';

export interface HatDisplayInfo {
  id: string;
  name: string;
  look: Look | null;
}

/** 모자 id를 이름과 머리 미리보기용 외형으로 풀어낸다. 미등록·은퇴 id는 외형이 null이며 안전 한글 이름을 돌려준다 */
export function resolveHatDisplay(id: string): HatDisplayInfo {
  const hat = hatById(id);
  return {
    id,
    name: hatLabelOrFallback(id),
    look: hat ? { ...DEFAULT_LOOK, hat: hat.id } : null,
  };
}

export interface OutfitDisplayInfo {
  id: string;
  name: string;
  look: Look | null;
}

/** 의상 id를 안전 한글 이름과 미리보기 외형으로 풀어낸다. 미등록·은퇴 id는 외형이 null이다 */
export function resolveOutfitDisplay(id: string): OutfitDisplayInfo {
  const outfit = outfitById(id);
  return {
    id,
    name: outfitLabelOrFallback(id),
    look: outfit ? { ...DEFAULT_LOOK, outfit: outfit.id } : null,
  };
}

export interface CostumeDisplayInfo {
  id: string;
  name: string;
  look: Look | null;
}

/** 코스튬 id를 안전 한글 이름과 미리보기 외형으로 풀어낸다. 미등록 id는 외형이 null이다 */
export function resolveCostumeDisplay(id: string): CostumeDisplayInfo {
  const costume = costumeById(id);
  return {
    id,
    name: costumeLabelOrFallback(id),
    look: costume ? { ...DEFAULT_LOOK, costume: costume.id } : null,
  };
}

export interface BoatSkinDisplayInfo {
  id: string;
  name: string;
  registered: boolean;
}

/** 배 스킨 id를 안전 한글 이름과 카탈로그 등록 여부로 풀어낸다 */
export function resolveBoatSkinDisplay(id: string): BoatSkinDisplayInfo {
  return {
    id,
    name: boatSkinLabelOrFallback(id),
    registered: boatSkinById(id) !== undefined,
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
}

/** 의상 카드의 이름·가격·버튼 판정 */
export function outfitDetail(
  game: GameState,
  id: string,
  outfits: readonly Outfit[] = OUTFITS,
): OutfitDetail {
  const outfit = (outfits === OUTFITS ? outfitById(id) : outfits.find(o => o.id === id)) ?? outfits[0] ?? OUTFITS[0];
  const owned = outfit.source === 'starter' || game.outfits.includes(outfit.id);
  const worn = game.look.outfit === outfit.id;
  if (owned) {
    return {
      name: outfit.name,
      source: outfit.source,
      price: outfit.price,
      owned,
      worn,
      action: 'wear',
      buyBlock: null,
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
  };
}

/** 코스튬 id의 안전 한글 표시 이름 */
export function costumeName(id: string): string {
  return costumeLabelOrFallback(id);
}

/** 옷 탭 코스튬 카탈로그 전체 */
export const COSTUME_GRID: readonly Costume[] = COSTUMES;

/** 옷 탭에 보이는 코스튬 목록 — 미보유 숨김 코스튬은 보유 시에만 노출한다 */
export function visibleCostumes(game: Pick<GameState, 'costumes'>): readonly Costume[] {
  return COSTUMES.filter(c => !c.hiddenWhenLocked || game.costumes.includes(c.id));
}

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

/** 옷장 배 스킨 탭에 보이는 배 스킨 목록 — 미보유 숨김 스킨은 보유 시에만 노출한다 */
export function visibleBoatSkins(game: Pick<GameState, 'boatSkins'>): readonly BoatSkin[] {
  return BOAT_SKINS.filter(s => !s.hiddenWhenLocked || game.boatSkins.includes(s.id));
}

/** 배 스킨 id의 표시 이름 — null이면 원래 배 모습, 그 외는 안전 한글 이름을 돌려준다 */
export function boatSkinName(id: string | null): string {
  return id === null ? '원래 배 모습' : boatSkinLabelOrFallback(id);
}

/** 옷장 미리보기 보조 줄에 표시할 현재 배 이름 */
export function currentBoatName(tier: number): string {
  return boatNameOf(tier);
}

export interface BoatSkinAction {
  disabled: boolean;
  label: string;
  hint: string;
}

export interface BoatSkinDetail {
  id: string | null;
  name: string;
  hasBoat: boolean;
  owned: boolean;
  equipped: boolean;
  statusLabel: string;
  description: string;
  action: BoatSkinAction;
}

/** 배 스킨 카드와 하단 액션 줄의 상태·문구·버튼 판정 */
export function boatSkinDetail(game: GameState, id: string | null): BoatSkinDetail {
  const hasBoat = game.boat >= 1;
  const owned = id === null ? true : game.boatSkins.includes(id);
  const equipped = hasBoat && game.look.boatSkin === id;
  const name = boatSkinName(id);
  const statusLabel = id === null
    ? (!hasBoat ? '배 없음' : equipped ? '적용 중' : '기본')
    : (!hasBoat ? '보유 (배 필요)' : equipped ? '적용 중' : owned ? '보유 중' : '미보유');
  const description = id === null
    ? '스킨을 적용하지 않고 지금 가진 배가 그대로 보여요.'
    : (BOAT_SKIN_DESCRIPTION[id] ?? DEFAULT_BOAT_SKIN_DESCRIPTION);

  let action: BoatSkinAction;
  if (!hasBoat) {
    action = {
      disabled: true,
      label: '적용 불가',
      hint: '조각배(1단계)를 먼저 구매해야 배 스킨을 적용할 수 있어요.',
    };
  } else {
    const check = canWearBoatSkin(game, id);
    if (!check.ok) {
      action = {
        disabled: true,
        label: '적용 불가',
        hint: REJECT_TEXT[check.reason],
      };
    } else if (equipped) {
      action = {
        disabled: true,
        label: '적용 중',
        hint: `지금 바다에 적용 중인 모습이에요. (${game.boat}단계 성능 유지)`,
      };
    } else {
      action = {
        disabled: false,
        label: '적용',
        hint: `적용을 누르면 외형만 바뀌고 ${game.boat}단계 성능은 그대로 유지돼요.`,
      };
    }
  }

  return { id, name, hasBoat, owned, equipped, statusLabel, description, action };
}

/** 미리보기 모드 — stored = 저장 외형(코스튬 포함), underlying = 코스튬을 벗긴 편집 초안, candidate = 고른 코스튬·배 스킨을 적용한 외형, boatSkin = 배 스킨 초안만 반영한 외형 */
export type PreviewMode = 'stored' | 'underlying' | 'candidate' | 'boatSkin';

/** 옷장 미리보기 외형 — 모드에 따라 저장값·밑모습·고른 코스튬·배 스킨 외형을 고른다 */
export function previewLook(game: GameState, pick: Partial<Look>, mode: PreviewMode): Look {
  if (mode === 'stored') return game.look;
  const nextBoatSkin = game.boat < 1
    ? null
    : ('boatSkin' in pick ? (pick.boatSkin ?? null) : game.look.boatSkin);
  if (mode === 'boatSkin') return { ...game.look, boatSkin: nextBoatSkin };
  const base: Look = { ...game.look, ...pick, boatSkin: nextBoatSkin };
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

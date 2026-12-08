// 스택 아이템 표시·첨부 모델 — 게임 카탈로그와 상한 규칙을 클라이언트 표현 계층에 맞게 감싼다.
import {
  STACKABLE_ITEMS,
  findStackableItem,
  itemStorageAmount,
  type StackableItem,
  type StackableItemKind,
} from '../../../game/content/itemCatalog';
import { ARTIFACTS } from '../../../game/content/artifacts';
import { stackableItemNameOrFallback } from '../../../game/content/catalogLabels';
import { recipeById } from '../../../game/content/cooking';
import { POTIONS } from '../../../game/content/potions';
import type { DisplayGradeId } from '../../../game/content/rarity';
import { slotDurationMs } from '../../../game/rules/cooking';
import { ITEM_CAP } from '../../../game/rules/logic';
import { GAME_DAY_RESET_TEXT } from '../../../game/rules/time';
import type { ItemSpriteKind } from '../../../game/content/sprites/itemSprites';
import { energyDetailNote, materialDetailNote, potionEffectLines } from '../../kitchen/model/bagItems';
import { recipeEffectLines, recipeEffectNote, type RecipeEffectLine } from '../../kitchen/model/recipes';

export { STACKABLE_ITEMS, findStackableItem, itemStorageAmount, ITEM_CAP };
export type { StackableItem, StackableItemKind };

export const STACKABLE_ITEM_KIND_LABEL: Record<StackableItemKind, string> = {
  potion: '비약',
  energy: '생명의 기운',
  dish: '도시락',
  bait: '미끼',
  material: '교환 재료',
};

const SPRITE_KIND: Record<StackableItemKind, ItemSpriteKind | null> = {
  potion: 'potion',
  energy: 'energy',
  dish: 'lunch',
  bait: 'bait',
  material: 'material',
};

export interface ItemDisplayInfo {
  id: string;
  kind: StackableItemKind;
  name: string;
  spriteKind: ItemSpriteKind | null;
  kindLabel: string;
  description?: string;
}

/** 스택 아이템 id를 표현용 이름과 스프라이트 종류로 풀어낸다. 미등록 id는 null */
export function resolveItemDisplay(id: string): ItemDisplayInfo | null {
  const item = findStackableItem(id);
  if (!item) return null;
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    spriteKind: SPRITE_KIND[item.kind],
    kindLabel: STACKABLE_ITEM_KIND_LABEL[item.kind],
    description: item.description,
  };
}

export interface ItemDetailInfo extends ItemDisplayInfo {
  grade: DisplayGradeId | null;
  effects: RecipeEffectLine[];
  durationMinutes: number | null;
  durationLabel: string | null;
  note: string | null;
}

/** 스택 아이템 id의 상세 설명(등급, 효과, 지속 시간, 안내 문구)을 풀어낸다. */
export function resolveItemDetail(id: string): ItemDetailInfo | null {
  const base = resolveItemDisplay(id);
  const item = findStackableItem(id);
  if (!base || !item) return null;

  if (item.kind === 'dish' || item.kind === 'bait') {
    const recipe = recipeById(id);
    return {
      ...base,
      grade: item.grade ?? null,
      effects: recipe ? recipeEffectLines(recipe) : [],
      durationMinutes: recipe ? Math.round(slotDurationMs(recipe) / 60_000) : null,
      durationLabel: null,
      note: recipe ? recipeEffectNote(recipe.kind) : null,
    };
  }
  if (item.kind === 'potion') {
    const potion = POTIONS.find(p => p.id === id);
    return {
      ...base,
      grade: item.grade ?? null,
      effects: potion ? potionEffectLines(potion) : [],
      durationMinutes: null,
      durationLabel: '하루 동안',
      note: `하루 동안 이어져요. 하루는 ${GAME_DAY_RESET_TEXT}에 새로 시작해요.`,
    };
  }
  if (item.kind === 'energy') {
    if (!item.rarity) return null;
    return {
      ...base,
      grade: item.grade ?? null,
      effects: [],
      durationMinutes: null,
      durationLabel: null,
      note: energyDetailNote(item.rarity),
    };
  }
  const artifact = ARTIFACTS.find(a => a.materialId === id);
  if (!artifact) return null;
  return {
    ...base,
    grade: item.grade ?? null,
    effects: [],
    durationMinutes: null,
    durationLabel: null,
    note: materialDetailNote(artifact),
  };
}

/** 우편 첨부 등 수량 상한(표시 단위 기준) */
export function maxAttachableQty(id: string): number {
  const item = findStackableItem(id);
  if (!item) return 0;
  return Math.floor(ITEM_CAP / item.unitSize);
}

/** 스택 아이템 id의 안전 한글 표시 이름 */
export function itemNameOrFallback(id: string): string {
  return stackableItemNameOrFallback(id);
}

/** 아이템 이름과 수량을 문장으로 포맷한다 (예: '작은 바다 영약 2개') */
export function formatItemQtyText(id: string, qty: number): string {
  const name = stackableItemNameOrFallback(id);
  return `${name} ${qty.toLocaleString('ko-KR')}개`;
}

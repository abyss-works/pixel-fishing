// 카탈로그 안전 한글 폴백 헬퍼 — 미등록·은퇴 식별자를 화면·알림·위젯에 원시 영문 ID로 노출하지 않는다.
// 상대 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 직접 불러온다.
import { eventFishById } from './eventFish.js';
import { fishById } from './fish.js';
import type { FormId } from './fish.js';
import { findStackableItem } from './itemCatalog.js';
import { namedById } from './named.js';
import { spotById } from './spots.js';
import type { SpotId } from './spots.js';
import {
  RETIRED_CATALOG_ITEMS,
  boatSkinById,
  costumeById,
  hatById,
  outfitById,
} from './wardrobe.js';
import type { RetiredCatalogItem, RetiredCatalogKind } from './wardrobe.js';
import { zoneById } from './zones.js';
import type { ZoneId } from './zones.js';

function retiredNameOf(id: unknown, kind: RetiredCatalogKind): string | undefined {
  if (typeof id !== 'string' || !Object.hasOwn(RETIRED_CATALOG_ITEMS, id)) return undefined;
  const entry: RetiredCatalogItem = RETIRED_CATALOG_ITEMS[id];
  return entry.kind === kind ? entry.name : undefined;
}

/** 모자 표시명 — 활성 카탈로그 → 은퇴 사전 → 한글 기본명 순으로 반환한다 */
export function hatLabelOrFallback(id: unknown): string {
  return hatById(id)?.name ?? retiredNameOf(id, 'hat') ?? '알 수 없는 모자';
}

/** 의상 표시명 — 활성 카탈로그 → 은퇴 사전 → 한글 기본명 순으로 반환한다 */
export function outfitLabelOrFallback(id: unknown): string {
  return outfitById(id)?.name ?? retiredNameOf(id, 'outfit') ?? '알 수 없는 의상';
}

/** 코스튬 표시명 — 활성 카탈로그 → 은퇴 사전 → 한글 기본명 순으로 반환한다 */
export function costumeLabelOrFallback(id: unknown): string {
  return costumeById(id)?.name ?? retiredNameOf(id, 'costume') ?? '알 수 없는 코스튬';
}

/** 배 스킨 표시명 — 활성 카탈로그 → 은퇴 사전 → 한글 기본명 순으로 반환한다 */
export function boatSkinLabelOrFallback(id: unknown): string {
  return boatSkinById(id)?.name ?? retiredNameOf(id, 'boatSkin') ?? '알 수 없는 배 스킨';
}

/** 구역 약칭 — 등록 구역의 shortName 또는 한글 기본명을 반환한다 */
export function zoneShortNameOrFallback(zone: unknown): string {
  return typeof zone === 'string'
    ? zoneById(zone as ZoneId)?.shortName ?? '알 수 없는 구역'
    : '알 수 없는 구역';
}

/** 해역 전체명 — 등록 구역의 name 또는 한글 기본명을 반환한다 */
export function zoneNameOrFallback(zone: unknown): string {
  return typeof zone === 'string'
    ? zoneById(zone as ZoneId)?.name ?? '알 수 없는 해역'
    : '알 수 없는 해역';
}

/** 수역명 — 등록 수역의 name 또는 한글 기본명을 반환한다 */
export function spotNameOrFallback(spot: unknown): string {
  return typeof spot === 'string'
    ? spotById(spot as SpotId)?.name ?? '알 수 없는 수역'
    : '알 수 없는 수역';
}

/** 네임드 표시명 — 등록 네임드의 name 또는 한글 기본명을 반환한다 */
export function namedNameOrFallback(id: unknown): string {
  return typeof id === 'string'
    ? namedById(id)?.name ?? '알 수 없는 네임드'
    : '알 수 없는 네임드';
}

/** 어종 표시명 — 상시·이벤트 어종의 일반/돌연변이 이름 또는 한글 기본명을 반환한다 */
export function fishNameOrFallback(id: unknown, form: FormId = 'normal'): string {
  const fish = fishById(id) ?? eventFishById(id);
  if (!fish) return '알 수 없는 물고기';
  return form === 'variant' ? fish.variant.name : fish.name;
}

/** 스택 아이템 표시명 — 등록 스택 아이템의 name 또는 한글 기본명을 반환한다 */
export function stackableItemNameOrFallback(id: unknown): string {
  return findStackableItem(id)?.name ?? '알 수 없는 아이템';
}

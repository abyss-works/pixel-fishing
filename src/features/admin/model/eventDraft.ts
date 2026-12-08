// 관리자 이벤트 작성, 수정, 추첨 보상 초안 모델 및 검증 유틸.
import { EVENT1_TRIO_TARGETS, type EventTrioTarget } from '../../../game/content/eventFish';
import { fishNameOrFallback, spotNameOrFallback } from '../../../game/content/catalogLabels';
import { FISH, type Fish, type FormId } from '../../../game/content/fish';
import type { RarityId } from '../../../game/content/rarity';
import { formatFishHabitat } from '../../events/model/events';
import { ITEM_CAP } from '../../inventory/model/items';
import {
  BOAT_SKIN_SOURCE_LABEL,
  COSTUME_SOURCE_LABEL,
  HAT_SOURCE_LABEL,
  MAIL_GOLD_MAX,
  STACKABLE_ITEM_KIND_LABEL,
  boatSkinDisplayName,
  costumeDisplayName,
  findStackableItem,
  formatItemQtyText,
  resolveHatDisplay,
  searchAttachableBoatSkins,
  searchAttachableCostumes,
  searchAttachableHats,
  searchAttachableItems,
} from './mailDraft';
import type {
  AdminLiveEventRequest,
  AdminLiveEventRow,
  EventDrawRewardKind,
  LiveEventKind,
} from './types';

export {
  BOAT_SKIN_SOURCE_LABEL,
  COSTUME_SOURCE_LABEL,
  HAT_SOURCE_LABEL,
  ITEM_CAP,
  MAIL_GOLD_MAX,
  STACKABLE_ITEM_KIND_LABEL,
  boatSkinDisplayName,
  costumeDisplayName,
  findStackableItem,
  fishNameOrFallback,
  resolveHatDisplay,
  searchAttachableBoatSkins,
  searchAttachableCostumes,
  searchAttachableHats,
  searchAttachableItems,
};
export type { EventTrioTarget };

export const EVENT_ID_MAX = 64;
export const EVENT_TITLE_MAX = 100;
export const EVENT_DESC_MAX = 2000;
export const TRIO_TARGET_MIN = 1;
export const TRIO_TARGET_MAX = 5;

const EVENT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const KST_OFFSET_MS = 9 * 3_600_000;
const LOCAL_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/;
const FISH_SEARCH_LIMIT = 12;

export const EVENT_KIND_LABEL: Record<LiveEventKind, string> = {
  trio: '삼총사',
  championship: '강태공',
  draw: '행운왕',
};

export const EVENT_KIND_OPTION_LABEL: Record<LiveEventKind, string> = {
  trio: '삼총사 (목표 어종 포획)',
  championship: '강태공 (선수권 대회)',
  draw: '행운왕 (운세 순위)',
};

export const EVENT_DRAW_REWARD_KINDS: readonly EventDrawRewardKind[] = [
  'none',
  'gold',
  'item',
  'hat',
  'costume',
  'boatSkin',
];

export const EVENT_DRAW_REWARD_KIND_LABEL: Record<EventDrawRewardKind, string> = {
  none: '없음 (당첨 안내 우편만)',
  gold: '골드',
  item: '아이템',
  hat: '모자',
  costume: '코스튬',
  boatSkin: '배 스킨',
};

export interface EventFormDraft {
  readonly mode: 'create' | 'edit';
  readonly lockedScheduleAndConfig: boolean;
  readonly id: string;
  readonly kind: LiveEventKind;
  readonly title: string;
  readonly description: string;
  readonly startsAtLocal: string;
  readonly endsAtLocal: string;
  readonly active: boolean;
  readonly trioTargets: readonly EventTrioTarget[];
  readonly existingConfig?: Record<string, unknown>;
  readonly originalStartsAt?: string;
  readonly originalEndsAt?: string;
}

export interface TrioTargetFishOption {
  readonly id: string;
  readonly name: string;
  readonly variantName: string;
  readonly rarity: RarityId;
  readonly spotName: string;
  readonly habitatLabel: string;
  readonly fish: Fish;
}

export type EventDraftValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

export type EventWritePayloadResult =
  | { readonly ok: true; readonly request: Extract<AdminLiveEventRequest, { op: 'create' | 'update' }> }
  | { readonly ok: false; readonly error: string };

const REGULAR_FISH_OPTIONS: readonly TrioTargetFishOption[] = FISH.map(fish => {
  const spotName = spotNameOrFallback(fish.spot);
  return {
    id: fish.id,
    name: fish.name,
    variantName: fish.variant.name,
    rarity: fish.rarity,
    spotName,
    habitatLabel: formatFishHabitat(fish) || spotName,
    fish,
  };
});

const REGULAR_FISH_OPTION_BY_ID: ReadonlyMap<string, TrioTargetFishOption> = new Map(
  REGULAR_FISH_OPTIONS.map(option => [option.id, option]),
);

const DEFAULT_TRIO_TARGETS: readonly EventTrioTarget[] = EVENT1_TRIO_TARGETS.map(t => ({
  fishId: t.fishId,
  form: t.form,
}));

/** 시각(ms)을 KST datetime-local 문자열('YYYY-MM-DDTHH:mm')로 바꾼다 */
export function msToKstInput(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 16);
}

/** UTC ISO 문자열을 KST datetime-local 문자열('YYYY-MM-DDTHH:mm')로 바꾼다 */
export function isoToKstInput(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? msToKstInput(ms) : '';
}

/** KST datetime-local 문자열(또는 타임존이 포함된 ISO 문자열)을 UTC ISO 문자열로 바꾼다 */
export function kstInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (LOCAL_DATETIME_RE.test(trimmed)) {
    const ms = Date.parse(`${trimmed}+09:00`);
    if (!Number.isFinite(ms)) return null;
    // 2026-02-30 같은 달력상 없는 날짜가 다음 달로 이월되는 것을 차단한다
    if (msToKstInput(ms) !== trimmed.slice(0, 16)) return null;
    return new Date(ms).toISOString();
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** UTC ISO 문자열을 KST 표기('YYYY-MM-DD HH:mm')로 바꾼다 */
export function fmtKstDateTime(iso: string | null): string {
  if (!iso) return '--';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '--';
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
}

/** 이벤트 config에서 포획형 목표 어종 목록을 읽는다 */
export function parseTrioTargetsFromConfig(
  config: Record<string, unknown> | null | undefined,
): EventTrioTarget[] {
  const raw = config?.targets;
  if (Array.isArray(raw)) {
    const parsed: EventTrioTarget[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const fishId = typeof rec.fishId === 'string' ? rec.fishId.trim() : '';
      const form: FormId = rec.form === 'variant' ? 'variant' : 'normal';
      if (fishId) parsed.push({ fishId, form });
    }
    if (parsed.length > 0) return parsed;
  }
  return DEFAULT_TRIO_TARGETS.map(t => ({ ...t }));
}

/** 신규 이벤트 작성 초안을 기본값으로 초기화한다 */
export function createEmptyEventDraft(nowMs: number): EventFormDraft {
  return {
    mode: 'create',
    lockedScheduleAndConfig: false,
    id: '',
    kind: 'trio',
    title: '',
    description: '',
    startsAtLocal: msToKstInput(nowMs),
    endsAtLocal: msToKstInput(nowMs + 7 * 86_400_000),
    active: true,
    trioTargets: DEFAULT_TRIO_TARGETS.map(t => ({ ...t })),
  };
}

/** 기존 이벤트 행으로부터 수정 초안을 만든다 */
export function createEditEventDraft(
  ev: AdminLiveEventRow,
  lockedScheduleAndConfig: boolean,
): EventFormDraft {
  return {
    mode: 'edit',
    lockedScheduleAndConfig,
    id: ev.id,
    kind: ev.kind,
    title: ev.title,
    description: ev.description,
    startsAtLocal: isoToKstInput(ev.startsAt),
    endsAtLocal: isoToKstInput(ev.endsAt),
    active: ev.active,
    trioTargets: ev.kind === 'trio' ? parseTrioTargetsFromConfig(ev.config) : [],
    existingConfig: ev.config,
    originalStartsAt: ev.startsAt,
    originalEndsAt: ev.endsAt,
  };
}

/** 슬롯 추가 시 기존 슬롯과 겹치지 않는 기본 일반 해역 어종을 고른다 */
export function pickNextDefaultTrioTarget(existing: readonly EventTrioTarget[]): EventTrioTarget {
  const used = new Set(existing.map(t => `${t.fishId}:${t.form}`));
  for (const preset of DEFAULT_TRIO_TARGETS) {
    if (!used.has(`${preset.fishId}:${preset.form}`)) return { ...preset };
  }
  for (const option of REGULAR_FISH_OPTIONS) {
    if (!used.has(`${option.id}:normal`)) return { fishId: option.id, form: 'normal' };
  }
  return { fishId: REGULAR_FISH_OPTIONS[0]?.id ?? 'salmon', form: 'normal' };
}

/** 포획형 목표 어종 목록에서 중복된 (fishId, form) 슬롯 인덱스를 모두 찾는다 */
export function findDuplicateTrioTargetIndices(targets: readonly EventTrioTarget[]): ReadonlySet<number> {
  const firstIndexByKey = new Map<string, number>();
  const duplicates = new Set<number>();
  targets.forEach((target, idx) => {
    const key = `${target.fishId.trim()}:${target.form}`;
    const first = firstIndexByKey.get(key);
    if (first !== undefined) {
      duplicates.add(first);
      duplicates.add(idx);
    } else {
      firstIndexByKey.set(key, idx);
    }
  });
  return duplicates;
}

/** 일반 해역 어종(이벤트 전용 어종 제외) 단건 표시 정보를 반환한다 */
export function trioTargetFishById(fishId: string): TrioTargetFishOption | null {
  return REGULAR_FISH_OPTION_BY_ID.get(fishId) ?? null;
}

/** 일반 해역 어종을 이름, 변이 이름, ID, 서식지로 검색한다 (이벤트 전용 어종 제외) */
export function searchTrioTargetFish(query: string): TrioTargetFishOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return REGULAR_FISH_OPTIONS.filter(option => (
    option.name.toLowerCase().includes(needle)
    || option.variantName.toLowerCase().includes(needle)
    || option.id.toLowerCase().includes(needle)
    || option.spotName.toLowerCase().includes(needle)
    || option.habitatLabel.toLowerCase().includes(needle)
  )).slice(0, FISH_SEARCH_LIMIT);
}

/** 활성 선수권 대회와 진행 기간이 겹치는 기존 대회를 찾는다 */
export function findOverlappingChampionship(
  events: readonly AdminLiveEventRow[],
  startsAtIso: string | null,
  endsAtIso: string | null,
  excludeId?: string,
): AdminLiveEventRow | null {
  if (!startsAtIso || !endsAtIso) return null;
  const startMs = Date.parse(startsAtIso);
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;

  for (const ev of events) {
    if (ev.kind !== 'championship' || !ev.active) continue;
    if (excludeId && ev.id === excludeId) continue;
    const evStart = Date.parse(ev.startsAt);
    const evEnd = Date.parse(ev.endsAt);
    if (!Number.isFinite(evStart) || !Number.isFinite(evEnd)) continue;
    if (startMs < evEnd && endMs > evStart) return ev;
  }
  return null;
}

/** 이벤트 초안 입력을 검증한다 */
export function validateEventDraft(draft: EventFormDraft): EventDraftValidation {
  if (draft.mode === 'create') {
    const id = draft.id.trim();
    if (!EVENT_ID_RE.test(id)) {
      return {
        ok: false,
        error: `이벤트 ID는 영문, 숫자, 하이픈(-), 밑줄(_)만 1~${EVENT_ID_MAX}자로 입력해 주세요.`,
      };
    }
  }

  const title = draft.title.trim();
  if (title.length < 1 || title.length > EVENT_TITLE_MAX) {
    return {
      ok: false,
      error: `제목은 1자 이상 ${EVENT_TITLE_MAX}자 이하로 입력해 주세요.`,
    };
  }

  const description = draft.description.trim();
  if (description.length > EVENT_DESC_MAX) {
    return {
      ok: false,
      error: `설명은 ${EVENT_DESC_MAX.toLocaleString('ko-KR')}자 이하로 입력해 주세요.`,
    };
  }

  if (!draft.lockedScheduleAndConfig) {
    const startsAt = kstInputToIso(draft.startsAtLocal);
    const endsAt = kstInputToIso(draft.endsAtLocal);
    if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) {
      return {
        ok: false,
        error: '시작 시각과 종료 시각을 확인해 주세요. 종료 시각은 시작 시각보다 뒤여야 해요.',
      };
    }

    if (draft.kind === 'trio') {
      if (draft.trioTargets.length < TRIO_TARGET_MIN || draft.trioTargets.length > TRIO_TARGET_MAX) {
        return {
          ok: false,
          error: `목표 어종은 최소 ${TRIO_TARGET_MIN}개에서 최대 ${TRIO_TARGET_MAX}개까지 설정할 수 있어요.`,
        };
      }
      for (const target of draft.trioTargets) {
        if (!REGULAR_FISH_OPTION_BY_ID.has(target.fishId)) {
          return {
            ok: false,
            error: '목표 어종은 일반 해역 어종에서만 고를 수 있어요.',
          };
        }
        if (target.form !== 'normal' && target.form !== 'variant') {
          return {
            ok: false,
            error: '목표 어종 형태는 일반 또는 돌연변이여야 해요.',
          };
        }
      }
      if (findDuplicateTrioTargetIndices(draft.trioTargets).size > 0) {
        return {
          ok: false,
          error: '같은 어종과 형태 조합을 중복해서 넣을 수 없어요.',
        };
      }
    }
  }

  return { ok: true };
}

/** 검증을 통과한 이벤트 초안을 서버 요청 본문으로 조립한다 */
export function buildEventWritePayload(draft: EventFormDraft): EventWritePayloadResult {
  const checked = validateEventDraft(draft);
  if (!checked.ok) return checked;

  const id = draft.id.trim();
  const title = draft.title.trim();
  const description = draft.description.trim();

  if (draft.mode === 'create') {
    const startsAt = kstInputToIso(draft.startsAtLocal)!;
    const endsAt = kstInputToIso(draft.endsAtLocal)!;
    const config: Record<string, unknown> = draft.kind === 'trio'
      ? { targets: draft.trioTargets.map(t => ({ fishId: t.fishId, form: t.form })) }
      : {};
    return {
      ok: true,
      request: {
        op: 'create',
        id,
        kind: draft.kind,
        title,
        description,
        startsAt,
        endsAt,
        active: draft.active,
        config,
      },
    };
  }

  if (draft.lockedScheduleAndConfig) {
    const startsAt = draft.originalStartsAt ?? kstInputToIso(draft.startsAtLocal) ?? '';
    const endsAt = draft.originalEndsAt ?? kstInputToIso(draft.endsAtLocal) ?? '';
    return {
      ok: true,
      request: {
        op: 'update',
        id,
        title,
        description,
        startsAt,
        endsAt,
        active: draft.active,
        config: draft.existingConfig ?? {},
      },
    };
  }

  const startsAt = kstInputToIso(draft.startsAtLocal)!;
  const endsAt = kstInputToIso(draft.endsAtLocal)!;
  const baseConfig = draft.existingConfig ?? {};
  const config: Record<string, unknown> = draft.kind === 'trio'
    ? { ...baseConfig, targets: draft.trioTargets.map(t => ({ fishId: t.fishId, form: t.form })) }
    : { ...baseConfig };

  return {
    ok: true,
    request: {
      op: 'update',
      id,
      title,
      description,
      startsAt,
      endsAt,
      active: draft.active,
      config,
    },
  };
}

/** 추첨 보상 6종을 한글 표시 문구로 변환한다 */
export function formatEventDrawReward(
  kind: EventDrawRewardKind,
  id: string | null,
  qty: number,
  gold: number,
): string {
  const goldText = gold > 0 ? `골드 ${gold.toLocaleString('ko-KR')}G` : '';
  let main = '';
  if (kind === 'none') {
    return goldText ? `없음 (${goldText})` : EVENT_DRAW_REWARD_KIND_LABEL.none;
  }
  if (kind === 'gold') {
    return goldText || EVENT_DRAW_REWARD_KIND_LABEL.gold;
  }
  if (kind === 'item') {
    main = id ? formatItemQtyText(id, Math.max(1, qty || 1)) : EVENT_DRAW_REWARD_KIND_LABEL.item;
  } else if (kind === 'hat') {
    main = id ? `모자 ${resolveHatDisplay(id).name}` : EVENT_DRAW_REWARD_KIND_LABEL.hat;
  } else if (kind === 'costume') {
    main = id ? `코스튬 ${costumeDisplayName(id)}` : EVENT_DRAW_REWARD_KIND_LABEL.costume;
  } else if (kind === 'boatSkin') {
    main = id ? `배 스킨 ${boatSkinDisplayName(id)}` : EVENT_DRAW_REWARD_KIND_LABEL.boatSkin;
  }
  return goldText ? `${main}, ${goldText}` : main;
}

const EVENT_ADMIN_ERROR_MAP: readonly { readonly code: string; readonly text: string }[] = [
  {
    code: 'duplicate-event',
    text: '이미 같은 ID의 이벤트가 등록돼 있어요. 다른 ID를 입력해 주세요.',
  },
  {
    code: 'championship-overlap',
    text: '진행 기간이 겹치는 강태공 선수권 대회가 이미 있어요. 기간을 조정해 주세요.',
  },
  {
    code: 'already-drawn',
    text: '이미 추첨이 완료된 이벤트예요. 기간과 목표 설정은 바꿀 수 없고 중복 추첨도 할 수 없어요.',
  },
  {
    code: 'event-still-active',
    text: '아직 진행 중인 이벤트는 추첨을 실행할 수 없어요. 먼저 조기 종료하거나 종료 시각 이후에 시도해 주세요.',
  },
  {
    code: 'bad-event',
    text: '입력한 이벤트 정보를 확인해 주세요. 기간이나 목표 설정 값이 올바르지 않아요.',
  },
];

/** 이벤트 관리 API 오류 코드를 일상 한국어 안내 문구로 변환한다 */
export function formatEventAdminError(err: unknown): string {
  const code = typeof (err as { code?: unknown } | null)?.code === 'string'
    ? (err as { code: string }).code
    : '';
  const rawMessage = err instanceof Error
    ? err.message
    : typeof (err as { message?: unknown } | null)?.message === 'string'
      ? (err as { message: string }).message
      : String(err ?? '');
  const haystack = `${code} ${rawMessage}`.trim();

  for (const entry of EVENT_ADMIN_ERROR_MAP) {
    if (haystack.includes(entry.code)) return entry.text;
  }
  return rawMessage || '이벤트 요청을 처리하지 못했어요.';
}

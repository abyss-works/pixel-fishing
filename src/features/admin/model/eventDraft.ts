// 관리자 이벤트 작성, 수정, 추첨 당첨 인원 설정 초안 모델 및 배출 현황 판정 유틸.
import { EVENT1_TRIO_TARGETS, type EventTrioTarget } from '../../../game/content/eventFish';
import { fishNameOrFallback, spotNameOrFallback } from '../../../game/content/catalogLabels';
import { FISH, type Fish, type FormId } from '../../../game/content/fish';
import type { RarityId } from '../../../game/content/rarity';
import { formatFishHabitat } from '../../events/model/events';
import type {
  AdminLiveEventCreateRequest,
  AdminLiveEventEmissionSummary,
  AdminLiveEventRow,
  AdminLiveEventUpdateRequest,
  LiveEventDrawPoolConfig,
  LiveEventKind,
} from './types';

export { fishNameOrFallback };
export type { EventTrioTarget };

export const EVENT_ID_MAX = 64;
export const EVENT_TITLE_MAX = 100;
export const EVENT_DESC_MAX = 2000;
export const TRIO_TARGET_MIN = 1;
export const TRIO_TARGET_MAX = 5;
export const DRAW_POOL_WINNER_MIN = 1;
export const DRAW_POOL_WINNER_MAX = 100;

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

export type AdminEventStatus = '진행 중' | '예정' | '종료' | '비활성';

export type AdminEmissionBadgeState =
  | '진행 중'
  | '배출 대기'
  | '배출 진행 중'
  | '배출 완료'
  | '기간 만료 소멸'
  | '당첨 인원 미설정'
  | '1위 자동 확정'
  | '자동 확정 예정'
  | '단독 1위 확정'
  | '공동 1위 추첨';

export type AdminEmissionBadgeTone = 'gold' | 'accent' | 'orange' | 'danger' | 'dim';

export interface AdminEventEmissionView {
  readonly countText: string | null;
  readonly stateLabel: AdminEmissionBadgeState;
  readonly stateTone: AdminEmissionBadgeTone;
  readonly canConfigureReward: boolean;
  readonly isChampionshipEnded: boolean;
  readonly isDecidedEnded: boolean;
  readonly actionLabel: '입상 내역' | '추첨 현황' | '배출 현황' | null;
  readonly emissionStarted: boolean;
}

export interface EventDrawPoolDraft {
  readonly winnerCount: string;
}

export interface EventFormDraft {
  readonly mode: 'create' | 'edit';
  readonly intent: 'create' | 'edit' | 'reward';
  readonly lockedScheduleAndConfig: boolean;
  readonly id: string;
  readonly kind: LiveEventKind;
  readonly title: string;
  readonly description: string;
  readonly startsAtLocal: string;
  readonly endsAtLocal: string;
  readonly active: boolean;
  readonly trioTargets: readonly EventTrioTarget[];
  readonly drawPool: EventDrawPoolDraft;
  readonly existingConfig?: Record<string, unknown>;
  readonly originalStartsAt?: string;
  readonly originalEndsAt?: string;
  readonly originalDrawPool?: LiveEventDrawPoolConfig | null;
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
  | { readonly ok: true; readonly request: AdminLiveEventCreateRequest | AdminLiveEventUpdateRequest }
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

/** 이벤트 종류별 직접 뽑기 기본 당첨 인원(삼총사 3명, 행운왕 1명)을 돌려준다 */
export function defaultWinnerCountForKind(kind: LiveEventKind): number {
  return kind === 'trio' ? 3 : 1;
}

/** 직접 뽑기 당첨 인원 기본 초안을 만든다 */
export function createDefaultDrawPoolDraft(kind: LiveEventKind): EventDrawPoolDraft {
  return {
    winnerCount: String(defaultWinnerCountForKind(kind)),
  };
}

function normalizeDrawPoolRecord(raw: unknown): LiveEventDrawPoolConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const winnerCount = typeof rec.winnerCount === 'number' && Number.isSafeInteger(rec.winnerCount)
    ? rec.winnerCount
    : 0;
  if (winnerCount < DRAW_POOL_WINNER_MIN || winnerCount > DRAW_POOL_WINNER_MAX) return null;
  return { winnerCount };
}

/** 이벤트 행 또는 config에서 직접 뽑기 당첨 정원 설정을 파싱한다 */
export function parseDrawPoolFromEvent(
  ev: Pick<AdminLiveEventRow, 'drawPool' | 'config'>,
): LiveEventDrawPoolConfig | null {
  if (ev.drawPool) {
    const parsed = normalizeDrawPoolRecord(ev.drawPool);
    if (parsed) return parsed;
  }
  return normalizeDrawPoolRecord(ev.config?.drawPool);
}

/** 저장된 당첨 정원 설정을 편집 폼 초안으로 변환한다 */
export function drawPoolConfigToDraft(
  pool: LiveEventDrawPoolConfig | null,
  kind: LiveEventKind,
): EventDrawPoolDraft {
  if (!pool) return createDefaultDrawPoolDraft(kind);
  const clamped = Math.min(DRAW_POOL_WINNER_MAX, Math.max(DRAW_POOL_WINNER_MIN, pool.winnerCount));
  return { winnerCount: String(clamped) };
}

/** 개봉 또는 당첨 배출이 1건 이상 시작되어 설정 잠금이 필요한지 판정한다 */
export function isEventEmissionStarted(
  emission: Pick<AdminLiveEventEmissionSummary, 'revealedCount' | 'emittedCount'> | null | undefined,
  drawsCount = 0,
): boolean {
  if (emission && (emission.revealedCount > 0 || emission.emittedCount > 0)) return true;
  return drawsCount > 0;
}

/** 현재 시각 기준 이벤트 진행 상태를 판정한다 */
export function eventStatusOf(
  ev: Pick<AdminLiveEventRow, 'active' | 'startsAt' | 'endsAt'>,
  nowMs: number,
): AdminEventStatus {
  if (!ev.active) return '비활성';
  const startMs = Date.parse(ev.startsAt);
  const endMs = Date.parse(ev.endsAt);
  if (Number.isFinite(endMs) && nowMs >= endMs) return '종료';
  if (Number.isFinite(startMs) && nowMs < startMs) return '예정';
  return '진행 중';
}

/** 목록 표의 배출 현황 열 문구, 배지 톤, 사후 당첨 인원 설정 가능 여부를 계산한다 */
export function selectEventEmissionView(
  ev: AdminLiveEventRow,
  nowMs: number,
): AdminEventEmissionView {
  const status = eventStatusOf(ev, nowMs);
  const endMs = Date.parse(ev.endsAt);
  const ended = Number.isFinite(endMs) && nowMs >= endMs;
  const emissionStarted = isEventEmissionStarted(ev.emission);

  if (ev.kind === 'championship') {
    if (ended) {
      return {
        countText: null,
        stateLabel: '1위 자동 확정',
        stateTone: 'gold',
        canConfigureReward: false,
        isChampionshipEnded: true,
        isDecidedEnded: true,
        actionLabel: '입상 내역',
        emissionStarted,
      };
    }
    return {
      countText: null,
      stateLabel: status === '진행 중' ? '진행 중' : '자동 확정 예정',
      stateTone: status === '진행 중' ? 'accent' : 'dim',
      canConfigureReward: false,
      isChampionshipEnded: false,
      isDecidedEnded: false,
      actionLabel: null,
      emissionStarted,
    };
  }

  const drawPool = parseDrawPoolFromEvent(ev);
  const emittedCount = ev.emission?.emittedCount ?? 0;
  const expired = ev.emission?.expired ?? false;

  if (ev.kind === 'draw') {
    const drawTarget = ev.emission?.targetCount ?? drawPool?.winnerCount ?? 1;
    if (!ended) {
      return {
        countText: `${emittedCount} / ${drawTarget}명 배출`,
        stateLabel: status === '진행 중' ? '진행 중' : '배출 대기',
        stateTone: status === '진행 중' ? 'accent' : 'dim',
        canConfigureReward: false,
        isChampionshipEnded: false,
        isDecidedEnded: false,
        actionLabel: '추첨 현황',
        emissionStarted,
      };
    }

    const isTieDraw = ev.emission?.isTieDraw === true
      || (ev.emission?.isTieDraw === undefined && (ev.emission?.tieCount ?? 0) > 1);
    if (!isTieDraw) {
      return {
        countText: null,
        stateLabel: '단독 1위 확정',
        stateTone: 'gold',
        canConfigureReward: false,
        isChampionshipEnded: false,
        isDecidedEnded: true,
        actionLabel: '입상 내역',
        emissionStarted,
      };
    }

    const countText = `${emittedCount} / ${drawTarget}명 배출`;
    if (emittedCount >= drawTarget) {
      return {
        countText,
        stateLabel: '배출 완료',
        stateTone: 'gold',
        canConfigureReward: false,
        isChampionshipEnded: false,
        isDecidedEnded: false,
        actionLabel: '추첨 현황',
        emissionStarted,
      };
    }
    if (expired) {
      return {
        countText,
        stateLabel: '기간 만료 소멸',
        stateTone: 'danger',
        canConfigureReward: false,
        isChampionshipEnded: false,
        isDecidedEnded: false,
        actionLabel: '추첨 현황',
        emissionStarted,
      };
    }
    return {
      countText,
      stateLabel: '공동 1위 추첨',
      stateTone: 'gold',
      canConfigureReward: false,
      isChampionshipEnded: false,
      isDecidedEnded: false,
      actionLabel: '추첨 현황',
      emissionStarted,
    };
  }

  const targetCount = ev.emission?.targetCount ?? drawPool?.winnerCount ?? null;

  if (targetCount === null) {
    return {
      countText: null,
      stateLabel: '당첨 인원 미설정',
      stateTone: ended ? 'orange' : 'dim',
      canConfigureReward: ended && !emissionStarted,
      isChampionshipEnded: false,
      isDecidedEnded: false,
      actionLabel: '배출 현황',
      emissionStarted,
    };
  }

  const countText = `${emittedCount} / ${targetCount}명 배출`;
  if (!ended) {
    return {
      countText,
      stateLabel: status === '진행 중' ? '진행 중' : '배출 대기',
      stateTone: status === '진행 중' ? 'accent' : 'dim',
      canConfigureReward: false,
      isChampionshipEnded: false,
      isDecidedEnded: false,
      actionLabel: '배출 현황',
      emissionStarted,
    };
  }

  if (emittedCount >= targetCount) {
    return {
      countText,
      stateLabel: '배출 완료',
      stateTone: 'gold',
      canConfigureReward: false,
      isChampionshipEnded: false,
      isDecidedEnded: false,
      actionLabel: '배출 현황',
      emissionStarted,
    };
  }

  if (expired) {
    return {
      countText,
      stateLabel: '기간 만료 소멸',
      stateTone: 'danger',
      canConfigureReward: false,
      isChampionshipEnded: false,
      isDecidedEnded: false,
      actionLabel: '배출 현황',
      emissionStarted,
    };
  }

  if (emittedCount > 0) {
    return {
      countText,
      stateLabel: '배출 진행 중',
      stateTone: 'gold',
      canConfigureReward: false,
      isChampionshipEnded: false,
      isDecidedEnded: false,
      actionLabel: '배출 현황',
      emissionStarted,
    };
  }

  return {
    countText,
    stateLabel: '배출 대기',
    stateTone: 'accent',
    canConfigureReward: false,
    isChampionshipEnded: false,
    isDecidedEnded: false,
    actionLabel: '배출 현황',
    emissionStarted,
  };
}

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
export function createEmptyEventDraft(nowMs: number, kind: LiveEventKind = 'trio'): EventFormDraft {
  return {
    mode: 'create',
    intent: 'create',
    lockedScheduleAndConfig: false,
    id: '',
    kind,
    title: '',
    description: '',
    startsAtLocal: msToKstInput(nowMs),
    endsAtLocal: msToKstInput(nowMs + 7 * 86_400_000),
    active: true,
    trioTargets: kind === 'trio' ? DEFAULT_TRIO_TARGETS.map(t => ({ ...t })) : [],
    drawPool: createDefaultDrawPoolDraft(kind),
  };
}

/** 기존 이벤트 행으로부터 수정 또는 사후 당첨 인원 설정 초안을 만든다 */
export function createEditEventDraft(
  ev: AdminLiveEventRow,
  lockedScheduleAndConfig: boolean,
  intent: 'edit' | 'reward' = 'edit',
): EventFormDraft {
  const parsedPool = parseDrawPoolFromEvent(ev);
  return {
    mode: 'edit',
    intent,
    lockedScheduleAndConfig,
    id: ev.id,
    kind: ev.kind,
    title: ev.title,
    description: ev.description,
    startsAtLocal: isoToKstInput(ev.startsAt),
    endsAtLocal: isoToKstInput(ev.endsAt),
    active: ev.active,
    trioTargets: ev.kind === 'trio' ? parseTrioTargetsFromConfig(ev.config) : [],
    drawPool: drawPoolConfigToDraft(parsedPool, ev.kind),
    existingConfig: ev.config,
    originalStartsAt: ev.startsAt,
    originalEndsAt: ev.endsAt,
    originalDrawPool: parsedPool,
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

function validateAndBuildDrawPool(
  dp: EventDrawPoolDraft,
): { readonly ok: true; readonly drawPool: LiveEventDrawPoolConfig } | { readonly ok: false; readonly error: string } {
  const trimmed = dp.winnerCount.trim();
  const parsed = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < DRAW_POOL_WINNER_MIN || parsed > DRAW_POOL_WINNER_MAX) {
    return {
      ok: false,
      error: `당첨 인원은 ${DRAW_POOL_WINNER_MIN}명 이상 ${DRAW_POOL_WINNER_MAX}명 이하 정수여야 해요.`,
    };
  }
  return {
    ok: true,
    drawPool: { winnerCount: parsed },
  };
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

    if (draft.kind === 'trio' || draft.kind === 'draw') {
      const checkedPool = validateAndBuildDrawPool(draft.drawPool);
      if (!checkedPool.ok) return checkedPool;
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
  const supportsDrawPool = draft.kind === 'trio' || draft.kind === 'draw';

  if (draft.mode === 'create') {
    const startsAt = kstInputToIso(draft.startsAtLocal)!;
    const endsAt = kstInputToIso(draft.endsAtLocal)!;
    const config: Record<string, unknown> = draft.kind === 'trio'
      ? { targets: draft.trioTargets.map(t => ({ fishId: t.fishId, form: t.form })) }
      : {};
    const builtPool = supportsDrawPool ? validateAndBuildDrawPool(draft.drawPool) : null;
    const drawPool = builtPool && builtPool.ok ? builtPool.drawPool : undefined;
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
        ...(drawPool ? { drawPool } : {}),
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
        ...(supportsDrawPool && draft.originalDrawPool !== undefined
          ? { drawPool: draft.originalDrawPool }
          : {}),
      },
    };
  }

  const startsAt = kstInputToIso(draft.startsAtLocal)!;
  const endsAt = kstInputToIso(draft.endsAtLocal)!;
  const rawBase = draft.existingConfig ?? {};
  const baseConfig: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawBase)) {
    if (supportsDrawPool && k === 'drawPool') continue;
    baseConfig[k] = v;
  }
  const config: Record<string, unknown> = draft.kind === 'trio'
    ? { ...baseConfig, targets: draft.trioTargets.map(t => ({ fishId: t.fishId, form: t.form })) }
    : baseConfig;
  const builtPool = supportsDrawPool ? validateAndBuildDrawPool(draft.drawPool) : null;
  const drawPool = builtPool && builtPool.ok ? builtPool.drawPool : undefined;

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
      ...(drawPool ? { drawPool } : {}),
    },
  };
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
    text: '이미 개봉 또는 당첨 배출이 시작되어 기간과 목표 및 당첨 인원이 잠겨 있어요.',
  },
  {
    code: 'event-config-locked',
    text: '이미 개봉 또는 당첨 배출이 시작되어 기간과 목표 및 당첨 인원이 잠겨 있어요.',
  },
  {
    code: 'already-revealed',
    text: '이미 개봉 또는 당첨 배출이 시작되어 기간과 목표 및 당첨 인원이 잠겨 있어요.',
  },
  {
    code: 'bad-event',
    text: '입력한 이벤트 정보를 확인해 주세요. 기간이나 목표 또는 당첨 인원 값이 올바르지 않아요.',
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

import { boatNameOf } from '../../../game/content/boats';
import {
  EVENT1_TRIO_TARGETS,
  EVENT2_SETTLEMENT_RATES,
  EVENT2_STANDARD_SPEC,
  EVENT_FISH,
  EVENT_HAT_IDS,
  eventFishById,
  type EventFish,
} from '../../../game/content/eventFish';
import { fishById, type Fish, type FormId } from '../../../game/content/fish';
import { findStackableItem } from '../../../game/content/itemCatalog';
import type { RarityId } from '../../../game/content/rarity';
import { spotById, type Spot, type SpotId } from '../../../game/content/spots';
import {
  DEFAULT_LOOK,
  boatSkinById,
  costumeById,
  hatById,
  type Look,
} from '../../../game/content/wardrobe';
import { topZoneOfSpot, zoneById } from '../../../game/content/zones';
import type { GameState } from '../../../game/rules/logic';
import type { FortuneKind } from '../../../game/rules/fortune';
import { gameDayOf } from '../../../game/rules/time';
import type {
  EventDrawState,
  EventLeaderboardRow,
  EventLuckDayStamp,
  EventMyDrawReward,
  EventPublicWinner,
  EventsSnapshot,
  LiveEventKind,
  LiveEventSummary,
  MailImageAttachment,
} from '../../../platform/api';
export type { EventPublicWinner, MailImageAttachment };
import type { AccountLockState } from '../../display/model/menuLock';
import { UNVERIFIED_LOCK_TEXT } from '../../display/model/menuLock';
import { fortuneName, fortuneShortName } from '../../fortune/model/fortune';

export interface EventBadgeView {
  label: string;
  tone: 'gold' | 'accent' | 'dim';
}

export type EventListGroup = 'live' | 'past';

export interface EventListItemView {
  id: string;
  kind: LiveEventKind;
  group: EventListGroup;
  title: string;
  summary: string;
  remainingText: string;
  badges: readonly EventBadgeView[];
  hasAlert: boolean;
  unrevealedResult: boolean;
  glyph: 'trophy' | 'fish' | 'clover';
}

export interface EventListPartition {
  readonly live: readonly EventListItemView[];
  readonly past: readonly EventListItemView[];
  readonly liveHasAlert: boolean;
  readonly pastHasAlert: boolean;
  readonly defaultTab: EventListGroup;
}

export interface EventTrioSlotView {
  fishId: string;
  fish: Fish | null;
  name: string;
  rarity: RarityId;
  form: FormId;
  formLabel: string;
  habitatLabel: string;
  completed: boolean;
  completedAt: string | null;
}

export interface EventWinnerView extends EventPublicWinner {
  me: boolean;
}

export type EventResultStageMode = 'multi-winner' | 'single-winner' | 'podium';

export interface EventPullCatch {
  readonly rank?: number;
  readonly nickname: string;
  readonly look: Look;
  readonly badge: string;
  readonly subtext: string;
  readonly me: boolean;
}

export interface EventResultMetric {
  readonly label: string;
  readonly value: string;
}

export interface EventMyOutcomeView {
  readonly kind: 'won' | 'participated' | 'spectator';
  readonly title: string;
  readonly body: string;
  readonly metrics: readonly EventResultMetric[];
  readonly inGameRewardLabel: string | null;
  readonly pinReward: {
    readonly pin: string;
    readonly expiresAt: string | null;
    readonly expiryText: string | null;
  } | null;
  readonly imageAttachment?: MailImageAttachment | null;
  readonly extraHint?: string | null;
}

export interface EventResultStageModel {
  readonly eventId: string;
  readonly mode: EventResultStageMode;
  readonly pullPrompt: string;
  readonly stageTitle: string;
  readonly participantSummary: string;
  readonly note?: string | null;
  readonly tieBadge?: string | null;
  readonly scoreIcon?: 'none' | 'clover';
  readonly catches: readonly EventPullCatch[];
  readonly podium?: readonly EventPodiumSlot[];
  readonly myOutcome: EventMyOutcomeView;
}

export interface EventTrioView {
  eventId: string;
  status: 'active' | 'ended';
  title: string;
  summary: string;
  remainingText: string;
  statusLabel: string;
  statusTone: 'gold' | 'accent' | 'dim';
  doneCount: number;
  totalCount: number;
  slots: readonly EventTrioSlotView[];
  completed: boolean;
  won: boolean;
  rewardPin: string | null;
  expiryText: string | null;
  imageAttachment: MailImageAttachment | null;
  eligibleCount: number;
  drawn: boolean;
  drawnAt: string | null;
  winners: readonly EventWinnerView[];
  resultStage: EventResultStageModel | null;
}

export interface EventPodiumEntry {
  place: 1 | 2 | 3;
  nickname: string;
  score: number;
  look: Look;
  me: boolean;
}

export interface EventPodiumSlot {
  place: 1 | 2 | 3;
  entry: EventPodiumEntry | null;
}

export interface EventRankRowView {
  rank: number;
  nickname: string;
  score: number;
  me: boolean;
}

export interface EventRankMeView {
  rank: number;
  nickname: string;
  score: number;
}

export interface EventHatBannerItem {
  id: string;
  name: string;
  form: FormId;
  owned: boolean;
  count: number;
  total: number;
}

export interface EventDexEntryView {
  id: string;
  rarity: RarityId;
  fish: Fish;
  normalName: string;
  variantName: string;
  normalScore: number;
  variantScore: number;
  normalLore: string;
  variantLore: string;
  normalCount: number;
  variantCount: number;
  normalCaught: boolean;
  variantCaught: boolean;
}

export interface EventChampionshipView {
  eventId: string;
  status: 'active' | 'ended';
  statusLabel: string | null;
  title: string;
  summary: string;
  remainingText: string;
  inEventZone: boolean;
  rank: number | null;
  score: number;
  catches: number;
  participantCount: number;
  pendingGold: number;
  pendingFame: number;
  canSettle: boolean;
  boatTier: number;
  boatName: string;
  idleRate: number;
  manualRate: number;
  fameRate: number;
  podium: readonly EventPodiumSlot[];
  rows: readonly EventRankRowView[];
  myRow: EventRankMeView | null;
  normalHat: EventHatBannerItem;
  variantHat: EventHatBannerItem;
  dex: readonly EventDexEntryView[];
  resultStage: EventResultStageModel | null;
}

export type EventDrawDayStatus = 'attended' | 'missed' | 'upcoming';

export interface EventDrawDayView {
  day: string;
  label: string;
  fortuneName: string | null;
  fortuneShort: string | null;
  kind: NonNullable<EventDrawState['days'][number]['kind']> | null;
  index: 3 | 5 | null;
  score: number | null;
  attended: boolean;
  status: EventDrawDayStatus;
}

export interface EventDrawDayBoardRowView {
  rank: number;
  nickname: string;
  score: number;
  look: Look;
  kind: FortuneKind;
  index: 3 | 5;
  me: boolean;
}

export interface EventDrawDayBoardMyView {
  rank: number;
  nickname: string;
  score: number;
  kind: FortuneKind;
  index: 3 | 5;
}

export interface EventDrawDayBoardView {
  day: string;
  label: string;
  attendedCount: number;
  upcoming: boolean;
  rows: readonly EventDrawDayBoardRowView[];
  my: EventDrawDayBoardMyView | null;
}

export interface EventDrawView {
  eventId: string;
  status: 'active' | 'ended';
  statusLabel: string | null;
  statusTone: 'gold' | 'accent' | 'dim';
  title: string;
  summary: string;
  remainingText: string;
  totalScore: number;
  attendedDays: number;
  rank: number | null;
  won: boolean;
  eligibleCount: number;
  drawn: boolean;
  drawnAt: string | null;
  tieCount: number;
  winners: readonly EventWinnerView[];
  rewardPin: string | null;
  rewardExpiresAt: string | null;
  expiryText: string | null;
  imageAttachment: MailImageAttachment | null;
  claimedAt: string | null;
  /** 게임 날짜(KST 06:00 경계) 기준 오늘, 기간 밖이면 null */
  todayDay: string | null;
  podium: readonly EventPodiumSlot[];
  rows: readonly EventRankRowView[];
  myRow: EventRankMeView | null;
  days: readonly EventDrawDayView[];
  dayBoards: readonly EventDrawDayBoardView[];
  resultStage: EventResultStageModel | null;
}

export const EVENT2_STANDARD_SPEC_VIEW = {
  rodLevel: EVENT2_STANDARD_SPEC.rodLevel,
  power: EVENT2_STANDARD_SPEC.power,
  biteRangeText: `${EVENT2_STANDARD_SPEC.biteMinSec}~${EVENT2_STANDARD_SPEC.biteMaxSec}초`,
  idleBoost: EVENT2_STANDARD_SPEC.idleBoost,
  variantEv: EVENT2_STANDARD_SPEC.variantEv,
} as const;

export const EVENT_SCORE_TIERS: readonly { rarity: RarityId; score: number }[] = [
  { rarity: 'common', score: 10 },
  { rarity: 'rare', score: 30 },
  { rarity: 'epic', score: 100 },
  { rarity: 'legendary', score: 400 },
];

export const EVENTS_GATE_COPY = {
  guestTitle: '계정 연결 필요',
  guestDesc: '구글 계정을 연결하면 이벤트에 참여할 수 있어요.',
  guestAction: '구글 계정 연결',
  unverifiedDesc: UNVERIFIED_LOCK_TEXT,
} as const;

export const EVENT2_UPGRADE_TIP =
  '보상은 현재 배 단계에 따라 결정돼요. 골드가 쌓이는 대로 틈틈이 배를 업그레이드해 주세요.';

const OUTCOME_COPY = {
  won: {
    title: '축하해요, 기쁜 결과를 낚았어요!',
    body: '이번 회차 최종 발표에 이름을 올렸어요.',
  },
  participated: {
    title: '아쉽게도 이번엔 인연이 닿지 않았어요',
    body: '이번에 남긴 기록은 그대로 간직하고 다음 이벤트에서 반가운 입질을 기다려 보세요.',
  },
  spectator: {
    title: '참여 기록 없음',
    body: '이번 이벤트에는 참여 기록이 없어 발표된 결과만 볼 수 있어요.',
  },
} as const;

function formatCount(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString('ko-KR');
}

/** 추첨 보상 객체를 한글 표시 문구로 변환한다 */
export function formatDrawRewardLabel(reward: EventMyDrawReward | null | undefined): string | null {
  if (!reward) return null;
  const parts: string[] = [];
  const gold = Math.floor(reward.gold);
  if (reward.kind === 'gold') {
    if (gold > 0) parts.push(`${formatCount(gold)}G`);
  } else if (reward.kind === 'item') {
    const name = findStackableItem(reward.id)?.name ?? reward.id ?? '아이템';
    const qty = Math.max(1, Math.floor(reward.qty || 1));
    parts.push(qty > 1 ? `${name} ${formatCount(qty)}개` : name);
  } else if (reward.kind === 'hat') {
    const name = hatById(reward.id)?.name ?? reward.id ?? '';
    if (name) parts.push(`모자 ${name}`);
  } else if (reward.kind === 'costume') {
    const name = costumeById(reward.id)?.name ?? reward.id ?? '';
    if (name) parts.push(`코스튬 ${name}`);
  } else if (reward.kind === 'boatSkin') {
    const name = boatSkinById(reward.id)?.name ?? reward.id ?? '';
    if (name) parts.push(`배 스킨 ${name}`);
  }
  if (reward.kind !== 'gold' && gold > 0) {
    parts.push(`${formatCount(gold)}G`);
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

export function toEventFishSpriteSubject(ef: EventFish): Fish {
  return {
    id: ef.id,
    name: ef.name,
    spot: 'championship' as SpotId,
    rarity: ef.rarity,
    price: ef.score,
    color: ef.color,
    shape: ef.shape,
    lore: ef.lore,
    variant: {
      name: ef.variant.name,
      color: ef.variant.color,
      lore: ef.variant.lore,
    },
  };
}

const EVENT_FISH_SUBJECTS: readonly { raw: EventFish; sprite: Fish }[] = EVENT_FISH.map(raw => ({
  raw,
  sprite: toEventFishSpriteSubject(raw),
}));

export function eventSpotById(id: SpotId): Spot | undefined {
  return spotById(id);
}

export function eventFishSubjectById(id: string): Fish | undefined {
  const ef = eventFishById(id);
  return ef ? toEventFishSpriteSubject(ef) : undefined;
}

/** KST 기준 남은 일수를 계산한다 */
export function remainingDaysText(endsAt: string, now: string): string {
  const endMs = Date.parse(endsAt);
  const nowMs = Date.parse(now);
  if (Number.isNaN(endMs) || Number.isNaN(nowMs)) return '';
  const diff = endMs - nowMs;
  if (diff <= 0) return '오늘 마감';
  const days = Math.ceil(diff / 86_400_000);
  return `${days}일 남음`;
}

/** ISO 시각을 한국 날짜 문구로 바꾼다 (예: 2026년 12월 31일까지) */
export function formatEventExpiryText(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const kst = new Date(ms + 9 * 3_600_000);
  return `${kst.getUTCFullYear()}년 ${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일까지`;
}

function formatShortDay(day: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return `${Number(m[1])}/${Number(m[2])}`;
}

export type EventLifecycleStatus = 'active' | 'upcoming' | 'ended';

/** 이벤트 활성 여부와 시작, 종료 시각 구간을 함께 판정한다 */
export function eventLifecycleStatus(
  ev: Pick<LiveEventSummary, 'active' | 'startsAt' | 'endsAt'>,
  nowMs: number = Date.now(),
): EventLifecycleStatus {
  if (!ev.active) return 'ended';
  const startMs = Date.parse(ev.startsAt);
  const endMs = Date.parse(ev.endsAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'ended';
  if (nowMs < startMs) return 'upcoming';
  if (nowMs >= endMs) return 'ended';
  return 'active';
}

export function isEventLiveNow(
  ev: Pick<LiveEventSummary, 'active' | 'startsAt' | 'endsAt'>,
  nowMs: number = Date.now(),
): boolean {
  return eventLifecycleStatus(ev, nowMs) === 'active';
}

function resolveNowMs(snap: Pick<EventsSnapshot, 'now'> | null | undefined, nowMs?: number): number {
  if (nowMs !== undefined) return nowMs;
  const parsed = snap?.now ? Date.parse(snap.now) : Number.NaN;
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export function hasActiveEvents(snap: EventsSnapshot | null, nowMs?: number): boolean {
  if (!snap) return false;
  const resolved = resolveNowMs(snap, nowMs);
  return snap.events.some(ev => isEventLiveNow(ev, resolved));
}

function upcomingStartsText(startsAt: string, nowMs: number): string {
  const startMs = Date.parse(startsAt);
  if (Number.isNaN(startMs) || startMs <= nowMs) return '시작 전';
  const days = Math.ceil((startMs - nowMs) / 86_400_000);
  return `${days}일 후 시작`;
}

/** HUD 이벤트 버튼 알림 점 표시 여부 (미개봉 참여 결과, 미수령 당첨 교환권, 미정산 보상 포함) */
export function hasEventsAlert(
  snap: EventsSnapshot | null,
  account: AccountLockState,
  nowMs?: number,
): boolean {
  if (account !== 'account' || !snap) return false;
  return selectEventList(snap, account, nowMs).some(item => item.hasAlert);
}

const KIND_GLYPH: Record<LiveEventKind, EventListItemView['glyph']> = {
  trio: 'trophy',
  championship: 'fish',
  draw: 'clover',
};

const KIND_DEFAULT_SUMMARY: Record<LiveEventKind, string> = {
  trio: '목표 어종을 모두 낚으면 상품권 추첨에 자동 응모돼요.',
  championship: '분지 호수에서 전용 어종을 낚아 순위와 정산 보상을 노려 보세요.',
  draw: '매일의 운세 점수를 쌓아 행운왕 순위에 도전하세요.',
};

export function selectEventList(
  snap: EventsSnapshot,
  account: AccountLockState,
  nowMs?: number,
): EventListItemView[] {
  const resolvedNow = resolveNowMs(snap, nowMs);
  const nowIso = new Date(resolvedNow).toISOString();
  return snap.events.map(ev => {
    const status = eventLifecycleStatus(ev, resolvedNow);
    const badges: EventBadgeView[] = [];
    let hasAlert = false;
    let unrevealedResult = false;
    let remainingText = '';
    const revealed = isEventResultRevealed(ev.id);

    if (status === 'upcoming') {
      badges.push({ label: '진행 예정', tone: 'dim' });
      remainingText = upcomingStartsText(ev.startsAt, resolvedNow);
    } else if (status === 'ended') {
      badges.push({ label: '종료', tone: 'dim' });
      remainingText = '';
      if (ev.kind === 'trio') {
        const raw = snap.trioById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const resultReady = Boolean(s?.drawn);
        const participated = Boolean(s && (s.slots.some(slot => slot.completed) || s.completedAt));
        unrevealedResult = resultReady && participated && !revealed;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (resultReady) {
          const meWon = Boolean(s?.won);
          if (meWon) {
            badges.push({ label: '당첨 확정', tone: 'gold' });
            hasAlert = account === 'account' && Boolean(meWon && !s?.claimedAt);
          } else {
            badges.push({ label: '결과 발표', tone: 'gold' });
          }
        } else if (s?.won && (s.rewardPin || s.imageAttachment)) {
          badges.push({ label: '당첨 확정', tone: 'gold' });
          hasAlert = account === 'account' && !s.claimedAt;
        } else if (s?.completedAt) {
          badges.push({ label: '응모 완료', tone: 'accent' });
        }
      } else if (ev.kind === 'championship') {
        const raw = snap.championshipById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const participated = Boolean(s && (s.catches >= 1 || s.score > 0));
        unrevealedResult = participated && !revealed;
        const hasPendingSettle = (s?.pendingGold ?? 0) > 0 || (s?.pendingFame ?? 0) > 0;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (s) {
          if (s.rank !== null && s.rank >= 1 && s.rank <= 3) {
            badges.push({ label: `${s.rank}위`, tone: 'gold' });
          } else {
            badges.push({ label: '최종 순위', tone: 'accent' });
          }
        }
        if (hasPendingSettle) {
          badges.push({ label: '정산 가능', tone: 'gold' });
          hasAlert = account === 'account';
        }
      } else {
        const raw = snap.drawById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const resultReady = Boolean(s?.drawn);
        const participated = Boolean(s && (s.attendedDays >= 1 || s.totalScore > 0));
        unrevealedResult = resultReady && participated && !revealed;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (resultReady) {
          if (s?.won) {
            badges.push({ label: '당첨 확정', tone: 'gold' });
            hasAlert = account === 'account' && !s.claimedAt;
          } else {
            badges.push({ label: '결과 발표', tone: 'gold' });
          }
        } else if (s?.won) {
          badges.push({ label: '당첨 확정', tone: 'gold' });
          hasAlert = account === 'account' && !s.claimedAt;
        } else if (s?.rank) {
          badges.push({ label: `${s.rank}위`, tone: 'accent' });
        }
      }
    } else {
      remainingText = remainingDaysText(ev.endsAt, nowIso);
      if (ev.kind === 'trio') {
        const raw = snap.trioById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const resultReady = Boolean(s?.drawn);
        const participated = Boolean(s && (s.slots.some(slot => slot.completed) || s.completedAt));
        unrevealedResult = resultReady && participated && !revealed;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (s?.won && (s.rewardPin || s.imageAttachment)) {
          badges.push({ label: '당첨 확정', tone: 'gold' });
          hasAlert = account === 'account' && !s.claimedAt;
        } else if (resultReady) {
          const meWon = Boolean(s?.won);
          if (meWon) {
            badges.push({ label: '당첨 확정', tone: 'gold' });
            hasAlert = account === 'account' && Boolean(meWon && !s?.claimedAt);
          } else {
            badges.push({ label: '결과 발표', tone: 'gold' });
          }
        } else if (s?.completedAt) {
          badges.push({ label: '응모 완료', tone: 'accent' });
        } else {
          const done = s ? s.slots.filter(slot => slot.completed).length : 0;
          const total = s && s.slots.length > 0 ? s.slots.length : EVENT1_TRIO_TARGETS.length;
          badges.push({ label: `${done} / ${total}`, tone: 'gold' });
          badges.push({ label: '진행 중', tone: 'accent' });
        }
      } else if (ev.kind === 'championship') {
        const raw = snap.championshipById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        badges.push({ label: s?.rank ? `${s.rank}위` : '진행 중', tone: 'accent' });
        if ((s?.pendingGold ?? 0) > 0 || (s?.pendingFame ?? 0) > 0) {
          badges.push({ label: '정산 가능', tone: 'gold' });
          hasAlert = account === 'account';
        }
      } else {
        const raw = snap.drawById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const resultReady = Boolean(s?.drawn);
        const participated = Boolean(s && (s.attendedDays >= 1 || s.totalScore > 0));
        unrevealedResult = resultReady && participated && !revealed;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (s?.won) {
          badges.push({ label: '당첨 확정', tone: 'gold' });
          hasAlert = account === 'account' && !s.claimedAt;
        } else if (resultReady) {
          badges.push({ label: '결과 발표', tone: 'gold' });
        } else {
          badges.push({ label: s?.rank ? `${s.rank}위` : '진행 중', tone: 'accent' });
        }
        if (s && s.attendedDays > 0 && !unrevealedResult) {
          badges.push({ label: `${s.attendedDays}일 출석`, tone: 'gold' });
        }
      }
    }

    return {
      id: ev.id,
      kind: ev.kind,
      group: status === 'ended' ? 'past' : 'live',
      title: ev.title,
      summary: ev.description || KIND_DEFAULT_SUMMARY[ev.kind],
      remainingText,
      badges,
      hasAlert,
      unrevealedResult,
      glyph: KIND_GLYPH[ev.kind],
    };
  });
}

/** 이벤트 목록을 진행 중과 지난 이벤트로 나누고 탭 알림 여부와 기본 탭을 계산한다 */
export function partitionEventList(items: readonly EventListItemView[]): EventListPartition {
  const live: EventListItemView[] = [];
  const past: EventListItemView[] = [];
  let liveHasAlert = false;
  let pastHasAlert = false;
  for (const item of items) {
    if (item.group === 'past') {
      past.push(item);
      if (item.hasAlert) pastHasAlert = true;
    } else {
      live.push(item);
      if (item.hasAlert) liveHasAlert = true;
    }
  }
  const defaultTab: EventListGroup = live.length > 0 ? 'live' : (past.length > 0 ? 'past' : 'live');
  return { live, past, liveHasAlert, pastHasAlert, defaultTab };
}

/** 어종의 출현 구역과 수역, 밤 조건을 UI 문구 형식으로 조합한다 */
export function formatFishHabitat(fish: Fish | null): string {
  if (!fish) return '';
  const spotName = spotById(fish.spot)?.name;
  if (!spotName) return '';
  const topZoneId = topZoneOfSpot(fish.spot);
  const zoneShort = topZoneId ? zoneById(topZoneId)?.shortName : undefined;
  const needsPrefix =
    Boolean(zoneShort)
    && !spotName.includes(zoneShort!)
    && !(topZoneId === 'village' && spotName.startsWith('마을'));
  if (needsPrefix) {
    return fish.night ? `${zoneShort} (${spotName}, 밤)` : `${zoneShort} (${spotName})`;
  }
  return fish.night ? `${spotName} (밤)` : spotName;
}

function resolveDetailStatus(
  ev: Pick<LiveEventSummary, 'active' | 'startsAt' | 'endsAt'>,
  nowMs: number,
): 'active' | 'ended' {
  const lifecycle = eventLifecycleStatus(ev, nowMs);
  return lifecycle === 'ended' ? 'ended' : 'active';
}

function normalizeWinner(w: EventPublicWinner): EventWinnerView {
  return {
    ...w,
    nickname: w.nickname || '이름 없음',
    me: Boolean(w.me),
    look: w.look
      ? {
          shirt: w.look.shirt,
          pants: w.look.pants,
          hat: w.look.hat,
          outfit: w.look.outfit,
          costume: w.look.costume ?? null,
          boatSkin: w.look.boatSkin ?? null,
        }
      : DEFAULT_LOOK,
  };
}

export function selectEventTrioView(
  snap: EventsSnapshot,
  eventId: string,
  nowMs?: number,
): EventTrioView | null {
  const ev = snap.events.find(e => e.id === eventId && e.kind === 'trio');
  if (!ev) return null;
  const resolvedNow = resolveNowMs(snap, nowMs);
  const nowIso = new Date(resolvedNow).toISOString();
  const raw = snap.trioById[ev.id] ?? null;
  const matched = raw && raw.eventId === ev.id ? raw : null;
  const status = resolveDetailStatus(ev, resolvedNow);
  const rawSlots = matched?.slots.length ? matched.slots : EVENT1_TRIO_TARGETS.map(t => ({
    fishId: t.fishId,
    form: t.form,
    completed: false,
    completedAt: null,
  }));
  const slots: EventTrioSlotView[] = rawSlots.map(slot => {
    const fish = fishById(slot.fishId) ?? null;
    const form: FormId = slot.form === 'variant' ? 'variant' : 'normal';
    const name = fish ? (form === 'variant' ? fish.variant.name : fish.name) : slot.fishId;
    return {
      fishId: slot.fishId,
      fish,
      name,
      rarity: fish?.rarity ?? 'common',
      form,
      formLabel: form === 'variant' ? '돌연변이' : '일반',
      habitatLabel: formatFishHabitat(fish),
      completed: slot.completed,
      completedAt: slot.completedAt,
    };
  });
  const doneCount = slots.filter(s => s.completed).length;
  const totalCount = slots.length;
  const won = Boolean(matched?.won);
  const completed = Boolean(matched?.completedAt) || (totalCount > 0 && doneCount === totalCount);
  const drawn = Boolean(matched?.drawn);
  const eligibleCount = matched?.eligibleCount ?? 0;
  const rewardPin = matched?.rewardPin ?? null;
  const rewardExpiresAt = matched?.rewardExpiresAt ?? null;
  const expiryText = formatEventExpiryText(rewardExpiresAt);
  const imageAttachment = matched?.imageAttachment ?? null;
  const winners = (matched?.winners ?? []).map(normalizeWinner);

  const statusLabel = status === 'ended'
    ? (drawn ? '결과 발표' : '집계 마감')
    : won
      ? '당첨 확정'
      : completed
        ? '응모 완료'
        : `${doneCount} / ${totalCount}`;
  const statusTone: 'gold' | 'accent' | 'dim' = status === 'ended'
    ? (drawn ? 'gold' : 'dim')
    : (won || !completed ? 'gold' : 'accent');

  let resultStage: EventResultStageModel | null = null;
  if (drawn) {
    const participated = doneCount >= 1 || completed;
    const outcomeKind: EventMyOutcomeView['kind'] = won
      ? 'won'
      : participated
        ? 'participated'
        : 'spectator';
    const metrics: EventResultMetric[] = outcomeKind === 'spectator'
      ? []
      : [
          {
            label: '목표 어종 달성',
            value: completed ? `${totalCount} / ${totalCount} 완주` : `${doneCount} / ${totalCount}`,
          },
          {
            label: '추첨 응모',
            value: completed ? '응모 완료' : '미완주',
          },
        ];
    resultStage = {
      eventId: ev.id,
      mode: 'multi-winner',
      pullPrompt: '추첨 결과가 도착했으니 지금 챔질해 당첨자를 낚아 올려 보세요.',
      stageTitle: '당첨자 발표',
      participantSummary: eligibleCount > 0 ? `총 ${formatCount(eligibleCount)}명 응모` : '응모 집계 완료',
      note: null,
      catches: winners.map(w => ({
        rank: w.rank,
        nickname: w.nickname,
        look: w.look,
        badge: '당첨',
        subtext: `${totalCount}종 완주`,
        me: w.me,
      })),
      myOutcome: {
        kind: outcomeKind,
        title: OUTCOME_COPY[outcomeKind].title,
        body: OUTCOME_COPY[outcomeKind].body,
        metrics,
        inGameRewardLabel: won ? formatDrawRewardLabel(matched?.myDrawReward) : null,
        pinReward: won && rewardPin
          ? { pin: rewardPin, expiresAt: rewardExpiresAt, expiryText }
          : null,
        imageAttachment: won ? imageAttachment : null,
        extraHint: won
          ? (rewardPin || imageAttachment
            ? '당첨 내역은 이벤트 종료 후 14일 동안 표시되며 우편함에서는 기간 제한 없이 다시 열람할 수 있어요.'
            : '보상은 우편함에서 확인해 주세요.')
          : null,
      },
    };
  }

  return {
    eventId: ev.id,
    status,
    title: ev.title,
    summary: ev.description || KIND_DEFAULT_SUMMARY.trio,
    remainingText: status === 'ended' ? '' : remainingDaysText(ev.endsAt, nowIso),
    statusLabel,
    statusTone,
    doneCount,
    totalCount,
    slots,
    completed,
    won,
    rewardPin,
    expiryText,
    imageAttachment,
    eligibleCount,
    drawn,
    drawnAt: matched?.drawnAt ?? null,
    winners,
    resultStage,
  };
}

function buildLeaderboardSections(
  top: readonly EventLeaderboardRow[],
  myRank: number | null,
  myScore: number,
  myNickname: string | null,
): {
  podium: EventPodiumSlot[];
  rows: EventRankRowView[];
  myRow: EventRankMeView | null;
} {
  const sorted = [...top].sort((a, b) => a.rank - b.rank);
  const byPlace = new Map<number, EventLeaderboardRow>();
  for (const r of sorted) {
    if (r.rank >= 1 && r.rank <= 3 && !byPlace.has(r.rank)) byPlace.set(r.rank, r);
  }
  // 시상대는 2위 - 1위 - 3위 순서로 가운데 1위가 가장 높게 서며, 빈 자리는 명시적 null 슬롯으로 둔다
  const order: (2 | 1 | 3)[] = [2, 1, 3];
  const podium: EventPodiumSlot[] = order.map(place => {
    const row = byPlace.get(place);
    return {
      place,
      entry: row
        ? {
            place,
            nickname: row.nickname ?? '이름 없음',
            score: row.score,
            look: row.look
              ? {
                  shirt: row.look.shirt,
                  pants: row.look.pants,
                  hat: row.look.hat,
                  outfit: row.look.outfit,
                  costume: row.look.costume ?? null,
                  boatSkin: row.look.boatSkin ?? null,
                }
              : DEFAULT_LOOK,
            me: row.me,
          }
        : null,
    };
  });
  const rows: EventRankRowView[] = sorted
    .filter(r => r.rank > 3)
    .map(r => ({
      rank: r.rank,
      nickname: r.nickname ?? '이름 없음',
      score: r.score,
      me: r.me,
    }));
  const meFromTop = sorted.find(r => r.me);
  const resolvedRank = meFromTop?.rank ?? myRank;
  const resolvedScore = meFromTop?.score ?? myScore;
  const resolvedNick = meFromTop?.nickname ?? myNickname ?? '나';
  const myRow = resolvedRank !== null
    ? { rank: resolvedRank, nickname: resolvedNick, score: resolvedScore }
    : null;
  return { podium, rows, myRow };
}

export function selectEventChampionshipView(
  snap: EventsSnapshot,
  eventId: string,
  game: Pick<GameState, 'boat' | 'hats' | 'location'>,
  nowMs?: number,
  myNickname: string | null = null,
): EventChampionshipView | null {
  const ev = snap.events.find(e => e.id === eventId && e.kind === 'championship');
  if (!ev) return null;
  const resolvedNow = resolveNowMs(snap, nowMs);
  const nowIso = new Date(resolvedNow).toISOString();
  const raw = snap.championshipById[ev.id] ?? null;
  const matched = raw && raw.eventId === ev.id ? raw : null;
  const status = resolveDetailStatus(ev, resolvedNow);
  const tier = Math.max(0, Math.min(EVENT2_SETTLEMENT_RATES.idle.length - 1, game.boat));
  const pendingGold = matched?.pendingGold ?? 0;
  const pendingFame = matched?.pendingFame ?? 0;
  const score = matched?.score ?? 0;
  const catches = matched?.catches ?? 0;
  const participantCount = matched?.participantCount ?? matched?.top.length ?? 0;
  const board = buildLeaderboardSections(matched?.top ?? [], matched?.rank ?? null, score, myNickname);
  const canSettle = pendingGold > 0 || pendingFame > 0;
  const resolvedRank = board.myRow?.rank ?? null;

  const ownedHats = new Set([...game.hats, ...(matched?.hatsGranted ?? [])]);
  const dexMap = matched?.dex ?? {};
  const dex: EventDexEntryView[] = EVENT_FISH_SUBJECTS.map(({ raw: fishRaw, sprite }) => {
    const rec = dexMap[fishRaw.id];
    const normalCount = rec?.normal ?? 0;
    const variantCount = rec?.variant ?? 0;
    return {
      id: fishRaw.id,
      rarity: fishRaw.rarity,
      fish: sprite,
      normalName: fishRaw.name,
      variantName: fishRaw.variant.name,
      normalScore: fishRaw.score,
      variantScore: fishRaw.variant.score,
      normalLore: fishRaw.lore,
      variantLore: fishRaw.variant.lore,
      normalCount,
      variantCount,
      normalCaught: normalCount > 0,
      variantCaught: variantCount > 0,
    };
  });

  const normalDone = dex.filter(d => d.normalCaught).length;
  const variantDone = dex.filter(d => d.variantCaught).length;
  const normalHatMeta = hatById(EVENT_HAT_IDS.normal);
  const variantHatMeta = hatById(EVENT_HAT_IDS.variant);

  let resultStage: EventResultStageModel | null = null;
  if (status === 'ended') {
    const podiumCatches: EventPullCatch[] = ([1, 2, 3] as const)
      .map(place => board.podium.find(slot => slot.place === place)?.entry ?? null)
      .filter((entry): entry is EventPodiumEntry => entry !== null)
      .map(entry => ({
        rank: entry.place,
        nickname: entry.nickname,
        look: entry.look,
        badge: `${entry.place}위`,
        subtext: `${formatCount(entry.score)}점`,
        me: entry.me,
      }));
    const participated = catches >= 1 || score > 0;
    const isPodiumWinner = resolvedRank !== null && resolvedRank >= 1 && resolvedRank <= 3;
    const outcomeKind: EventMyOutcomeView['kind'] = isPodiumWinner
      ? 'won'
      : participated
        ? 'participated'
        : 'spectator';
    const bestFishName = matched?.bestFishId ? (eventFishById(matched.bestFishId)?.name ?? null) : null;
    const metrics: EventResultMetric[] = outcomeKind === 'spectator'
      ? []
      : [
          ...(resolvedRank !== null ? [{ label: '최종 순위', value: `${resolvedRank}위` }] : []),
          { label: '총점', value: `${formatCount(score)}점` },
          { label: '포획 수', value: `${formatCount(catches)}마리` },
          ...(bestFishName
            ? [{ label: '최고 기록 어종', value: `${bestFishName} (${formatCount(matched?.bestFishScore ?? 0)}점)` }]
            : []),
        ];
    resultStage = {
      eventId: ev.id,
      mode: 'podium',
      pullPrompt: '대회 순위가 확정됐으니 지금 챔질해 결과를 낚아 올려 보세요.',
      stageTitle: '최종 시상대',
      participantSummary: participantCount > 0 ? `총 ${formatCount(participantCount)}명 참가` : '참가 집계 완료',
      note: canSettle
        ? '최종 순위가 확정됐고, 남은 보상은 정산 탭에서 받을 수 있어요.'
        : '이번 회차 최종 순위가 확정됐어요.',
      scoreIcon: 'none',
      catches: podiumCatches,
      podium: board.podium,
      myOutcome: {
        kind: outcomeKind,
        title: OUTCOME_COPY[outcomeKind].title,
        body: OUTCOME_COPY[outcomeKind].body,
        metrics,
        inGameRewardLabel: null,
        pinReward: null,
        extraHint: canSettle ? '미정산 골드와 명성은 정산 탭에서 받을 수 있어요.' : null,
      },
    };
  }

  return {
    eventId: ev.id,
    status,
    statusLabel: status === 'ended' ? '대회 종료' : null,
    title: ev.title,
    summary: ev.description || KIND_DEFAULT_SUMMARY.championship,
    remainingText: status === 'ended' ? '' : remainingDaysText(ev.endsAt, nowIso),
    inEventZone: game.location.kind === 'region' && game.location.id === 'championship',
    rank: resolvedRank,
    score,
    catches,
    participantCount,
    pendingGold,
    pendingFame,
    canSettle,
    boatTier: tier,
    boatName: boatNameOf(tier),
    idleRate: EVENT2_SETTLEMENT_RATES.idle[tier],
    manualRate: EVENT2_SETTLEMENT_RATES.manual[tier],
    fameRate: EVENT2_SETTLEMENT_RATES.fame,
    podium: board.podium,
    rows: board.rows,
    myRow: board.myRow,
    normalHat: {
      id: EVENT_HAT_IDS.normal,
      name: normalHatMeta?.name ?? '천지 강태공 삿갓',
      form: 'normal',
      owned: ownedHats.has(EVENT_HAT_IDS.normal),
      count: normalDone,
      total: dex.length,
    },
    variantHat: {
      id: EVENT_HAT_IDS.variant,
      name: variantHatMeta?.name ?? '천년 비늘 왕관',
      form: 'variant',
      owned: ownedHats.has(EVENT_HAT_IDS.variant),
      count: variantDone,
      total: dex.length,
    },
    dex,
    resultStage,
  };
}

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function configEventDays(config?: Record<string, unknown> | null): string[] | null {
  const rawDays = config?.days;
  if (Array.isArray(rawDays) && rawDays.length > 0 && rawDays.every(d => typeof d === 'string' && DATE_RE.test(d))) {
    return [...new Set(rawDays)].sort();
  }
  return null;
}

function enumerateEventDays(startsAt: string, endsAt: string): string[] | null {
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return null;
  const startDay = gameDayOf(new Date(startMs).toISOString());
  const lastDay = gameDayOf(new Date(endMs - 1).toISOString());
  let cursorMs = Date.parse(`${startDay}T00:00:00.000Z`);
  const lastMs = Date.parse(`${lastDay}T00:00:00.000Z`);
  if (Number.isNaN(cursorMs) || Number.isNaN(lastMs) || cursorMs > lastMs) return null;
  const out: string[] = [];
  while (cursorMs <= lastMs && out.length < 366) {
    out.push(new Date(cursorMs).toISOString().slice(0, 10));
    cursorMs += DAY_MS;
  }
  return out;
}

export function selectEventDrawView(
  snap: EventsSnapshot,
  eventId: string,
  nowMs?: number,
  myNickname: string | null = null,
): EventDrawView | null {
  const ev = snap.events.find(e => e.id === eventId && e.kind === 'draw');
  if (!ev) return null;
  const resolvedNow = resolveNowMs(snap, nowMs);
  const nowIso = new Date(resolvedNow).toISOString();
  const raw = snap.drawById[ev.id] ?? null;
  const matched = raw && raw.eventId === ev.id ? raw : null;
  const status = resolveDetailStatus(ev, resolvedNow);
  const drawn = Boolean(matched?.drawn);
  const totalScore = matched?.totalScore ?? 0;
  const attendedDays = matched?.attendedDays ?? 0;
  const board = buildLeaderboardSections(matched?.top ?? [], matched?.rank ?? null, totalScore, myNickname);
  const resolvedRank = board.myRow?.rank ?? null;
  const stateDays = matched?.days ?? [];
  const dayMap = new Map<string, EventLuckDayStamp>();
  for (const d of stateDays) dayMap.set(d.day, d);
  const enumeratedDays = configEventDays(ev.config) ?? enumerateEventDays(ev.startsAt, ev.endsAt);
  const mergedDays: readonly EventLuckDayStamp[] = enumeratedDays
    ? enumeratedDays.map(day => dayMap.get(day) ?? { day, kind: null, index: null, score: null })
    : stateDays;
  const currentDay = gameDayOf(nowIso);
  const days: EventDrawDayView[] = mergedDays.map(d => {
    const hasFortune = d.kind !== null && d.index !== null;
    const f = hasFortune ? { day: d.day, kind: d.kind!, index: d.index! } : null;
    const statusOfDay: EventDrawDayStatus =
      d.score !== null
        ? 'attended'
        : d.day > currentDay
          ? 'upcoming'
          : 'missed';
    return {
      day: d.day,
      label: formatShortDay(d.day),
      fortuneName: f ? fortuneName(f) : null,
      fortuneShort: f ? fortuneShortName(f) : null,
      kind: d.kind,
      index: d.index,
      score: d.score,
      attended: statusOfDay === 'attended',
      status: statusOfDay,
    };
  });
  const dayBoards: EventDrawDayBoardView[] = (matched?.dayBoards ?? []).map(b => ({
    day: b.day,
    label: formatShortDay(b.day),
    attendedCount: b.attendedCount,
    upcoming: b.upcoming,
    rows: b.rows.map(row => ({
      rank: row.rank,
      nickname: row.nickname ?? '이름 없음',
      score: row.score,
      look: row.look
        ? {
            shirt: row.look.shirt,
            pants: row.look.pants,
            hat: row.look.hat,
            outfit: row.look.outfit,
            costume: row.look.costume ?? null,
            boatSkin: row.look.boatSkin ?? null,
          }
        : DEFAULT_LOOK,
      kind: row.kind,
      index: row.index,
      me: row.me,
    })),
    my: b.my
      ? { rank: b.my.rank, nickname: b.my.nickname ?? '나', score: b.my.score, kind: b.my.kind, index: b.my.index }
      : null,
  }));

  const won = Boolean(matched?.won);
  const eligibleCount = matched?.eligibleCount ?? matched?.top.length ?? 0;
  const tieCount = matched?.tieCount ?? 0;
  const winners = (matched?.winners ?? []).map(normalizeWinner);
  const rewardPin = matched?.rewardPin ?? null;
  const rewardExpiresAt = matched?.rewardExpiresAt ?? null;
  const expiryText = formatEventExpiryText(rewardExpiresAt);
  const imageAttachment = matched?.imageAttachment ?? null;
  const statusLabel = status === 'ended' ? (drawn ? '결과 발표' : '집계 마감') : null;
  const statusTone: 'gold' | 'accent' | 'dim' = status === 'ended' ? (drawn ? 'gold' : 'dim') : 'accent';

  let resultStage: EventResultStageModel | null = null;
  if (drawn) {
    const isSingle = winners.length === 1;
    const participated = attendedDays >= 1 || totalScore > 0;
    const outcomeKind: EventMyOutcomeView['kind'] = won
      ? 'won'
      : participated
        ? 'participated'
        : 'spectator';
    const metrics: EventResultMetric[] = outcomeKind === 'spectator'
      ? []
      : [
          { label: '출석 일수', value: `${formatCount(attendedDays)}일` },
          { label: '행운 점수', value: `${formatCount(totalScore)}점` },
          ...(resolvedRank !== null ? [{ label: '최종 순위', value: `${resolvedRank}위` }] : []),
        ];
    resultStage = {
      eventId: ev.id,
      mode: isSingle ? 'single-winner' : 'multi-winner',
      pullPrompt: '1위 집계가 끝났으니 지금 챔질해 최종 결과를 건져 올려 보세요.',
      stageTitle: isSingle ? '최종 1위 발표' : '당첨자 발표',
      participantSummary: eligibleCount > 0 ? `총 ${formatCount(eligibleCount)}명 참여` : '참여 집계 완료',
      note: tieCount > 1
        ? '공동 1위 후보 가운데 추첨으로 최종 1위가 정해졌어요.'
        : isSingle
          ? '집계 기록으로 이번 회차 단독 1위가 확정됐어요.'
          : '집계 기록으로 이번 회차 최종 당첨자가 확정됐어요.',
      tieBadge: tieCount > 1 ? '동점 추첨 선정' : null,
      scoreIcon: 'clover',
      catches: winners.map(w => ({
        rank: w.rank,
        nickname: w.nickname,
        look: w.look,
        badge: isSingle ? '최종 1위' : `${w.rank}위`,
        subtext: w.score !== undefined ? `${formatCount(w.score)}점` : `${w.rank}위`,
        me: w.me,
      })),
      podium: board.podium,
      myOutcome: {
        kind: outcomeKind,
        title: OUTCOME_COPY[outcomeKind].title,
        body: OUTCOME_COPY[outcomeKind].body,
        metrics,
        inGameRewardLabel: won ? formatDrawRewardLabel(matched?.myDrawReward) : null,
        pinReward: won && rewardPin
          ? { pin: rewardPin, expiresAt: rewardExpiresAt, expiryText }
          : null,
        imageAttachment: won ? imageAttachment : null,
        extraHint: won
          ? (rewardPin || imageAttachment
            ? '당첨 내역은 이벤트 종료 후 14일 동안 표시되며 우편함에서는 기간 제한 없이 다시 열람할 수 있어요.'
            : '보상은 우편함에서 확인해 주세요.')
          : null,
      },
    };
  }

  return {
    eventId: ev.id,
    status,
    statusLabel,
    statusTone,
    title: ev.title,
    summary: ev.description || KIND_DEFAULT_SUMMARY.draw,
    remainingText: status === 'ended' ? '' : remainingDaysText(ev.endsAt, nowIso),
    totalScore,
    attendedDays,
    rank: resolvedRank,
    won,
    eligibleCount,
    drawn,
    drawnAt: matched?.drawnAt ?? null,
    tieCount,
    winners,
    rewardPin,
    rewardExpiresAt,
    expiryText,
    imageAttachment,
    claimedAt: matched?.claimedAt ?? null,
    todayDay: currentDay,
    podium: board.podium,
    rows: board.rows,
    myRow: board.myRow,
    days,
    dayBoards,
    resultStage,
  };
}

const EVENT_REVEALED_STORAGE_KEY = 'pf-event-revealed-v1';

const revealedListeners = new Set<() => void>();
const memoryRevealedIds = new Set<string>();
let memoryRevealedVersion = 0;
let cachedMemoryVersion = 0;
let cachedRevealedRaw: string | null | undefined = undefined;
let cachedRevealedIds: readonly string[] = [];

function safeLocalStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

function readRawRevealed(): string | null {
  const storage = safeLocalStorage();
  if (!storage) return null;
  try {
    return storage.getItem(EVENT_REVEALED_STORAGE_KEY);
  } catch {
    return null;
  }
}

function parseRevealedRaw(raw: string | null): readonly string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function mergeRevealedIds(storageIds: readonly string[]): readonly string[] {
  if (memoryRevealedIds.size === 0) return storageIds;
  const merged = [...storageIds];
  for (const id of memoryRevealedIds) {
    if (!merged.includes(id)) merged.push(id);
  }
  return merged;
}

/** 개봉 완료 이벤트 id 배열 스냅샷을 참조 안정적으로 돌려준다 */
export function getRevealedEventIdsSnapshot(): readonly string[] {
  const raw = readRawRevealed();
  if (raw === cachedRevealedRaw && memoryRevealedVersion === cachedMemoryVersion) {
    return cachedRevealedIds;
  }
  const merged = mergeRevealedIds(parseRevealedRaw(raw));
  cachedRevealedRaw = raw;
  cachedMemoryVersion = memoryRevealedVersion;
  if (!sameStringArray(cachedRevealedIds, merged)) {
    cachedRevealedIds = merged;
  }
  return cachedRevealedIds;
}

/** 이벤트 결과 개봉 상태 변경을 구독한다 */
export function subscribeRevealedEvents(listener: () => void): () => void {
  revealedListeners.add(listener);
  return () => {
    revealedListeners.delete(listener);
  };
}

/** 로컬 저장소에 저장된 이벤트 추첨 결과 개봉 확인 여부를 조회한다 */
export function isEventResultRevealed(eventId: string): boolean {
  if (!eventId) return false;
  return getRevealedEventIdsSnapshot().includes(eventId);
}

/** 이벤트 추첨 결과 개봉 확인을 로컬 저장소에 기록하고 구독자에게 알린다 */
export function markEventResultRevealed(eventId: string): void {
  if (!eventId) return;
  const ids = getRevealedEventIdsSnapshot();
  if (ids.includes(eventId)) return;
  const next = [...ids, eventId];
  const nextRaw = JSON.stringify(next);
  const storage = safeLocalStorage();
  let persisted = false;
  if (storage) {
    try {
      storage.setItem(EVENT_REVEALED_STORAGE_KEY, nextRaw);
      persisted = true;
    } catch {
      // 저장소 쓰기 불가 환경에서는 메모리 폴백으로 개봉 상태를 유지한다
    }
  }
  if (persisted) {
    if (memoryRevealedIds.size > 0) {
      memoryRevealedIds.clear();
      memoryRevealedVersion += 1;
    }
    cachedRevealedRaw = nextRaw;
    cachedMemoryVersion = memoryRevealedVersion;
    cachedRevealedIds = next;
  } else {
    memoryRevealedIds.add(eventId);
    memoryRevealedVersion += 1;
    cachedRevealedRaw = readRawRevealed();
    cachedMemoryVersion = memoryRevealedVersion;
    cachedRevealedIds = next;
  }
  for (const listener of revealedListeners) listener();
}

/** 테스트 격리를 위해 결과 개봉 캐시와 메모리 폴백 상태를 초기화한다 */
export function resetRevealedEventsForTest(): void {
  memoryRevealedIds.clear();
  memoryRevealedVersion = 0;
  cachedMemoryVersion = 0;
  cachedRevealedRaw = undefined;
  cachedRevealedIds = [];
}

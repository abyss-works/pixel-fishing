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
import {
  boatSkinLabelOrFallback,
  costumeLabelOrFallback,
  fishNameOrFallback,
  hatLabelOrFallback,
  stackableItemNameOrFallback,
} from '../../../game/content/catalogLabels';
import { fishById, type Fish, type FormId } from '../../../game/content/fish';
import type { RarityId } from '../../../game/content/rarity';
import { spotById, type Spot, type SpotId } from '../../../game/content/spots';
import {
  DEFAULT_LOOK,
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
  EventPersonalReveal,
  EventsSnapshot,
  LiveEventKind,
  LiveEventSummary,
} from '../../../platform/api';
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

export interface EventResultMetric {
  readonly label: string;
  readonly value: string;
}

export type EventDrawRewardSpec =
  | { kind: 'gold'; amount: number }
  | { kind: 'item'; id: string; qty?: number }
  | { kind: 'hat'; id: string }
  | { kind: 'outfit'; id: string }
  | { kind: 'costume'; id: string }
  | { kind: 'boatSkin'; id: string };

export type EventPersonalTone = 'win' | 'neutral' | 'dim';

export interface EventPersonalPullSummary {
  readonly celebrated: boolean;
  readonly badgeLabel: string;
}

/** 본인 결과 전용 모델 (타인 당첨자 명단과 타인 시상대 인양을 배제한다) */
export interface EventPersonalResultModel {
  readonly eventId: string;
  readonly eventKind: LiveEventKind;
  readonly overlayTitle: string;
  readonly revealed: boolean;
  readonly canReveal: boolean;
  readonly autoOpen: boolean;
  readonly canPull: boolean;
  readonly celebrated: boolean;
  readonly pullBadgeLabel: string;
  readonly tone: EventPersonalTone;
  readonly myLook: Look;
  readonly myNickname: string;
  readonly title: string;
  readonly body: string;
  readonly metrics: readonly EventResultMetric[];
  readonly inGameRewards: readonly EventDrawRewardSpec[];
  readonly noticeLines: readonly string[];
  readonly canSettleChampionship: boolean;
  readonly staticNotice: { readonly title: string; readonly body: string } | null;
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
  eligibleCount: number;
  resultReady: boolean;
  resultStage: EventPersonalResultModel | null;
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
  resultStage: EventPersonalResultModel | null;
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
  resultReady: boolean;
  tieCount: number;
  claimedAt: string | null;
  /** 게임 날짜(KST 06:00 경계) 기준 오늘, 기간 밖이면 null */
  todayDay: string | null;
  podium: readonly EventPodiumSlot[];
  rows: readonly EventRankRowView[];
  myRow: EventRankMeView | null;
  days: readonly EventDrawDayView[];
  dayBoards: readonly EventDrawDayBoardView[];
  resultStage: EventPersonalResultModel | null;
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

const MAIL_INGAME_NOTICE = '인게임 보상은 우편함으로 보내 드렸어요.';
const MAIL_PHYSICAL_NOTICE = '실물 경품은 운영자가 확인한 뒤 우편함으로 보내 드려요.';
const CHAMP_SETTLE_NOTICE = '남은 미정산 골드와 명성은 정산 탭에서 언제든 받을 수 있어요.';

interface RevealContractLike {
  readonly resultReady?: boolean;
  readonly canReveal?: boolean;
  readonly reveal?: EventPersonalReveal | null;
  readonly legacyPreDrawn?: boolean;
  readonly claimedAt?: string | null;
}

function hasServerRevealContract(s: RevealContractLike | null | undefined): boolean {
  return Boolean(s && (s.reveal !== undefined || s.canReveal !== undefined || s.resultReady !== undefined));
}

interface RevealStatus {
  readonly resultReady: boolean;
  readonly revealed: boolean;
  readonly canReveal: boolean;
  readonly unrevealed: boolean;
  readonly expired: boolean;
}

/**
 * 서버 계정 단위 개봉 원장과 레거시 사전 추첨 기개봉 억제를 단일 규칙으로 판정한다.
 * - 신규 직접 뽑기·종료 회차는 서버 reveal !== null과 canReveal을 단일 정본으로 쓴다.
 * - 레거시 사전 추첨 회차(legacyPreDrawn === true)는 localStorage 또는 claimedAt이 있으면 미개봉 알림에서 제외한다.
 * - 미참여자 및 삼총사 미완주자는 eligible=false로 전달해 알림과 자동 오픈 대상에서 제외한다.
 */
function resolveRevealStatus(params: {
  eventId: string;
  ended: boolean;
  eligible: boolean;
  fallbackReady: boolean;
  state: RevealContractLike | null | undefined;
}): RevealStatus {
  const { eventId, ended, eligible, fallbackReady, state } = params;
  if (!ended) {
    return { resultReady: false, revealed: false, canReveal: false, unrevealed: false, expired: false };
  }
  const serverContract = hasServerRevealContract(state);
  const resultReady = state?.resultReady ?? fallbackReady;
  const legacyPreDrawn = Boolean(state?.legacyPreDrawn);
  const serverRevealed = Boolean(state?.reveal);
  const legacySuppressed = legacyPreDrawn && (isEventResultRevealed(eventId) || Boolean(state?.claimedAt));
  const revealed = serverRevealed
    || legacySuppressed
    || (!serverContract && isEventResultRevealed(eventId));

  if (!resultReady || !eligible) {
    return { resultReady, revealed: false, canReveal: false, unrevealed: false, expired: false };
  }

  const rawCanReveal = state?.canReveal !== undefined ? state.canReveal : !revealed;
  const canReveal = rawCanReveal && !revealed;
  const expired = !revealed && !canReveal;
  return {
    resultReady,
    revealed,
    canReveal,
    unrevealed: canReveal,
    expired,
  };
}

/** 개봉 응답에서 캔버스 인양 연출용 축하 여부와 받침대 문구를 파생한다 */
export function summarizePersonalReveal(
  kind: LiveEventKind,
  reveal: EventPersonalReveal,
): EventPersonalPullSummary {
  if (kind === 'trio') {
    const won = reveal.outcome === 'won';
    return {
      celebrated: won,
      badgeLabel: won ? '이벤트 당첨' : '완주 기록 패',
    };
  }
  if (kind === 'championship') {
    const rank = reveal.rank;
    const podium = rank !== null && rank >= 1 && rank <= 3;
    return {
      celebrated: podium,
      badgeLabel: podium ? `선수권 ${rank}위` : '완주 기록 패',
    };
  }
  const won = reveal.outcome === 'won';
  return {
    celebrated: won,
    badgeLabel: won ? '행운왕 1위' : '완주 기록 패',
  };
}

function formatCount(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString('ko-KR');
}

/** 추첨 보상 객체를 구조화된 보상 칩 명세 목록으로 변환한다 */
export function toDrawRewardSpecs(reward: EventMyDrawReward | null | undefined): EventDrawRewardSpec[] {
  if (!reward) return [];
  const specs: EventDrawRewardSpec[] = [];
  const gold = Math.floor(reward.gold);
  if (reward.kind === 'gold') {
    if (gold > 0) specs.push({ kind: 'gold', amount: gold });
  } else if (reward.kind === 'item') {
    if (reward.id) {
      const qty = Math.max(1, Math.floor(reward.qty || 1));
      specs.push({ kind: 'item', id: reward.id, qty });
    }
  } else if (reward.kind === 'hat' && reward.id) {
    specs.push({ kind: 'hat', id: reward.id });
  } else if (reward.kind === 'costume' && reward.id) {
    specs.push({ kind: 'costume', id: reward.id });
  } else if (reward.kind === 'boatSkin' && reward.id) {
    specs.push({ kind: 'boatSkin', id: reward.id });
  }
  if (reward.kind !== 'gold' && gold > 0) {
    specs.push({ kind: 'gold', amount: gold });
  }
  return specs;
}

/** 추첨 보상 객체를 한글 표시 문구로 변환한다 */
export function formatDrawRewardLabel(reward: EventMyDrawReward | null | undefined): string | null {
  if (!reward) return null;
  const parts: string[] = [];
  const gold = Math.floor(reward.gold);
  if (reward.kind === 'gold') {
    if (gold > 0) parts.push(`${formatCount(gold)}G`);
  } else if (reward.kind === 'item') {
    const name = reward.id ? stackableItemNameOrFallback(reward.id) : '아이템';
    const qty = Math.max(1, Math.floor(reward.qty || 1));
    parts.push(qty > 1 ? `${name} ${formatCount(qty)}개` : name);
  } else if (reward.kind === 'hat') {
    if (reward.id) parts.push(`모자 ${hatLabelOrFallback(reward.id)}`);
  } else if (reward.kind === 'costume') {
    if (reward.id) parts.push(`코스튬 ${costumeLabelOrFallback(reward.id)}`);
  } else if (reward.kind === 'boatSkin') {
    if (reward.id) parts.push(`배 스킨 ${boatSkinLabelOrFallback(reward.id)}`);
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

/** 미개봉 종료 이벤트 ID 목록(연속 확인 큐, 최초 접속 유도 단일 출처) */
export function selectUnrevealedEventIds(
  snap: EventsSnapshot | null,
  account: AccountLockState,
  nowMs?: number,
): string[] {
  if (account !== 'account' || !snap) return [];
  return selectEventList(snap, account, nowMs)
    .filter(item => item.group === 'past' && item.unrevealedResult)
    .map(item => item.id);
}

/** 종료된 선수권 대회 중 미정산 저금통이 남아 있는 첫 이벤트 ID를 돌려준다 */
export function selectEndedSettleableChampionshipId(
  snap: EventsSnapshot | null,
  account: AccountLockState,
  nowMs?: number,
): string | null {
  if (account !== 'account' || !snap) return null;
  const resolvedNow = resolveNowMs(snap, nowMs);
  for (const ev of snap.events) {
    if (ev.kind !== 'championship') continue;
    if (eventLifecycleStatus(ev, resolvedNow) !== 'ended') continue;
    const raw = snap.championshipById[ev.id] ?? null;
    const s = raw && raw.eventId === ev.id ? raw : null;
    if (s && (s.pendingGold > 0 || s.pendingFame > 0)) {
      return ev.id;
    }
  }
  return null;
}

/** HUD 이벤트 버튼 알림 점 표시 여부 (미개봉 종료 이벤트 결과, 미정산 보상 포함) */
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

    if (status === 'upcoming') {
      badges.push({ label: '진행 예정', tone: 'dim' });
      remainingText = upcomingStartsText(ev.startsAt, resolvedNow);
    } else if (status === 'ended') {
      remainingText = '';
      if (ev.kind === 'trio') {
        const raw = snap.trioById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const doneCount = s ? s.slots.filter(slot => slot.completed).length : 0;
        const eligible = Boolean(s?.completedAt);
        const rev = resolveRevealStatus({
          eventId: ev.id,
          ended: true,
          eligible,
          fallbackReady: Boolean(s?.drawn),
          state: s,
        });
        unrevealedResult = rev.unrevealed;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (!rev.resultReady) {
          badges.push({ label: '결과 준비 중', tone: 'dim' });
        } else if (!eligible) {
          badges.push({ label: doneCount > 0 ? '응모 미완료' : '미참여', tone: 'dim' });
        } else if (rev.expired) {
          badges.push({ label: '확인 마감', tone: 'dim' });
        } else {
          const meWon = s?.reveal ? s.reveal.outcome === 'won' : Boolean(s?.won);
          badges.push(meWon ? { label: '당첨 확정', tone: 'gold' } : { label: '확인 완료', tone: 'dim' });
        }
      } else if (ev.kind === 'championship') {
        const raw = snap.championshipById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const eligible = Boolean(s && (s.catches >= 1 || s.score > 0));
        const rev = resolveRevealStatus({
          eventId: ev.id,
          ended: true,
          eligible,
          fallbackReady: true,
          state: s,
        });
        unrevealedResult = rev.unrevealed;
        const hasPendingSettle = (s?.pendingGold ?? 0) > 0 || (s?.pendingFame ?? 0) > 0;
        const effectiveRank = s?.reveal?.rank ?? s?.rank ?? null;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (!eligible) {
          badges.push({ label: '미참여', tone: 'dim' });
        } else if (rev.expired) {
          badges.push({ label: '확인 마감', tone: 'dim' });
        } else if (effectiveRank !== null && effectiveRank >= 1 && effectiveRank <= 3) {
          badges.push({ label: `${effectiveRank}위`, tone: 'gold' });
        } else {
          badges.push({ label: '확인 완료', tone: 'dim' });
        }

        if (hasPendingSettle) {
          badges.push({ label: '정산 가능', tone: 'gold' });
          hasAlert = account === 'account';
        }
      } else {
        const raw = snap.drawById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        const eligible = Boolean(s && (s.attendedDays >= 1 || s.totalScore > 0));
        const rev = resolveRevealStatus({
          eventId: ev.id,
          ended: true,
          eligible,
          fallbackReady: Boolean(s?.drawn),
          state: s,
        });
        unrevealedResult = rev.unrevealed;

        if (unrevealedResult) {
          badges.push({ label: '결과 확인', tone: 'gold' });
          hasAlert = account === 'account';
        } else if (!rev.resultReady) {
          badges.push({ label: '결과 준비 중', tone: 'dim' });
        } else if (!eligible) {
          badges.push({ label: '미참여', tone: 'dim' });
        } else if (rev.expired) {
          badges.push({ label: '확인 마감', tone: 'dim' });
        } else {
          const meWon = s?.reveal ? s.reveal.outcome === 'won' : Boolean(s?.won);
          badges.push(meWon ? { label: '당첨 확정', tone: 'gold' } : { label: '확인 완료', tone: 'dim' });
        }
      }
    } else {
      remainingText = remainingDaysText(ev.endsAt, nowIso);
      if (ev.kind === 'trio') {
        const raw = snap.trioById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        if (s?.completedAt) {
          badges.push({ label: '응모 완료', tone: 'accent' });
        } else {
          const done = s ? s.slots.filter(slot => slot.completed).length : 0;
          const total = s && s.slots.length > 0 ? s.slots.length : EVENT1_TRIO_TARGETS.length;
          badges.push({ label: `${done} / ${total}`, tone: 'gold' });
        }
      } else if (ev.kind === 'championship') {
        const raw = snap.championshipById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        if (s?.rank) {
          badges.push({ label: `${s.rank}위`, tone: 'accent' });
        }
        if ((s?.pendingGold ?? 0) > 0 || (s?.pendingFame ?? 0) > 0) {
          badges.push({ label: '정산 가능', tone: 'gold' });
          hasAlert = account === 'account';
        }
      } else {
        const raw = snap.drawById[ev.id] ?? null;
        const s = raw && raw.eventId === ev.id ? raw : null;
        if (s?.rank) {
          badges.push({ label: `${s.rank}위`, tone: 'accent' });
        }
        if (s && s.attendedDays > 0) {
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

export function selectEventTrioView(
  snap: EventsSnapshot,
  eventId: string,
  nowMs?: number,
  myLook: Look = DEFAULT_LOOK,
  myNickname: string | null = null,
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
    const name = fishNameOrFallback(slot.fishId, form);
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
  const completed = Boolean(matched?.completedAt) || (totalCount > 0 && doneCount === totalCount);
  const eligibleCount = matched?.eligibleCount ?? 0;

  const rev = resolveRevealStatus({
    eventId: ev.id,
    ended: status === 'ended',
    eligible: completed,
    fallbackReady: Boolean(matched?.drawn),
    state: matched,
  });

  const effectiveWon = matched?.reveal ? matched.reveal.outcome === 'won' : Boolean(matched?.won);
  const effectiveReward = matched?.reveal?.reward ?? matched?.myDrawReward ?? null;

  const statusLabel = status === 'ended'
    ? !rev.resultReady
      ? '결과 준비 중'
      : rev.expired
        ? '확인 마감'
        : '결과 발표'
    : completed
      ? '응모 완료'
      : `${doneCount} / ${totalCount}`;
  const statusTone: 'gold' | 'accent' | 'dim' = status === 'ended'
    ? (!rev.resultReady || rev.expired ? 'dim' : 'gold')
    : (completed ? 'accent' : 'gold');

  let resultStage: EventPersonalResultModel | null = null;
  if (status === 'ended' && rev.resultReady) {
    const resolvedNick = myNickname || '나';
    const hasEndedSettleableChampionship = selectEndedSettleableChampionshipId(snap, 'account', resolvedNow) !== null;
    if (!completed) {
      const title = doneCount > 0 ? '응모 미완료' : '미참여';
      const body = doneCount > 0
        ? '기간 안에 목표 어종을 다 낚지 못해 응모되지 않았어요.'
        : '이번 이벤트에는 참여한 기록이 없어요.';
      resultStage = {
        eventId: ev.id,
        eventKind: 'trio',
        overlayTitle: `${ev.title} 결과`,
        revealed: true,
        canReveal: false,
        autoOpen: false,
        canPull: false,
        celebrated: false,
        pullBadgeLabel: '완주 기록 패',
        tone: 'dim',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics: doneCount > 0 ? [{ label: '목표 어종 달성', value: `${doneCount} / ${totalCount}` }] : [],
        inGameRewards: [],
        noticeLines: [],
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: { title, body },
      };
    } else if (rev.expired) {
      const title = '확인 마감';
      const body = '결과 확인 기한이 지나 더는 결과를 확인할 수 없어요.';
      resultStage = {
        eventId: ev.id,
        eventKind: 'trio',
        overlayTitle: `${ev.title} 결과`,
        revealed: false,
        canReveal: false,
        autoOpen: false,
        canPull: false,
        celebrated: false,
        pullBadgeLabel: '완주 기록 패',
        tone: 'dim',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics: [{ label: '목표 어종 달성', value: `${totalCount} / ${totalCount} 완주` }],
        inGameRewards: [],
        noticeLines: [],
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: { title, body },
      };
    } else {
      const inGameRewards = effectiveWon ? toDrawRewardSpecs(effectiveReward) : [];
      const noticeLines: string[] = [];
      if (effectiveWon) {
        if (inGameRewards.length > 0) noticeLines.push(MAIL_INGAME_NOTICE);
        noticeLines.push(MAIL_PHYSICAL_NOTICE);
      }
      resultStage = {
        eventId: ev.id,
        eventKind: 'trio',
        overlayTitle: `${ev.title} 결과`,
        revealed: rev.revealed,
        canReveal: rev.canReveal,
        autoOpen: rev.unrevealed,
        canPull: true,
        celebrated: effectiveWon,
        pullBadgeLabel: effectiveWon ? '이벤트 당첨' : '완주 기록 패',
        tone: effectiveWon ? 'win' : 'neutral',
        myLook,
        myNickname: resolvedNick,
        title: effectiveWon ? '이벤트 당첨' : '아쉬운 추첨 결과',
        body: effectiveWon
          ? '목표 어종을 모두 낚아 이번 추첨에 당첨됐어요!'
          : '목표 어종은 모두 채웠지만 이번 추첨에서는 아쉽게 빗나갔어요.',
        metrics: [
          { label: '목표 어종 달성', value: `${totalCount} / ${totalCount} 완주` },
          { label: '추첨 응모', value: '응모 완료' },
        ],
        inGameRewards,
        noticeLines,
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: null,
      };
    }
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
    won: effectiveWon,
    eligibleCount,
    resultReady: rev.resultReady,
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
  game: Pick<GameState, 'boat' | 'hats' | 'location'> & { look?: Look },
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
  const resolvedRank = matched?.reveal?.rank ?? board.myRow?.rank ?? null;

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

  let resultStage: EventPersonalResultModel | null = null;
  if (status === 'ended') {
    const participated = catches >= 1 || score > 0;
    const rev = resolveRevealStatus({
      eventId: ev.id,
      ended: true,
      eligible: participated,
      fallbackReady: true,
      state: matched,
    });
    const myLook = game.look ?? DEFAULT_LOOK;
    const resolvedNick = myNickname || board.myRow?.nickname || '나';
    const hasEndedSettleableChampionship = canSettle || selectEndedSettleableChampionshipId(snap, 'account', resolvedNow) !== null;

    if (!participated) {
      const title = '미참여';
      const body = '이번 이벤트에는 참여한 기록이 없어요.';
      resultStage = {
        eventId: ev.id,
        eventKind: 'championship',
        overlayTitle: `${ev.title} 결과`,
        revealed: true,
        canReveal: false,
        autoOpen: false,
        canPull: false,
        celebrated: false,
        pullBadgeLabel: '완주 기록 패',
        tone: 'dim',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics: [],
        inGameRewards: [],
        noticeLines: [],
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: { title, body },
      };
    } else if (rev.expired) {
      const title = '확인 마감';
      const body = '결과 확인 기한이 지나 더는 결과를 확인할 수 없어요.';
      resultStage = {
        eventId: ev.id,
        eventKind: 'championship',
        overlayTitle: `${ev.title} 결과`,
        revealed: false,
        canReveal: false,
        autoOpen: false,
        canPull: false,
        celebrated: false,
        pullBadgeLabel: '완주 기록 패',
        tone: 'dim',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics: [
          ...(resolvedRank !== null ? [{ label: '최종 순위', value: `${resolvedRank}위` }] : []),
          { label: '누적 점수', value: `${formatCount(score)}점` },
        ],
        inGameRewards: [],
        noticeLines: canSettle ? [CHAMP_SETTLE_NOTICE] : [],
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: { title, body },
      };
    } else {
      const isFirst = resolvedRank === 1;
      const isTopThree = resolvedRank !== null && resolvedRank >= 1 && resolvedRank <= 3;
      const title = isFirst
        ? '선수권 1위'
        : isTopThree
          ? `선수권 ${resolvedRank}위`
          : '선수권 완주';
      const body = isFirst
        ? '가장 높은 점수로 이번 선수권 대회 1위에 올랐어요!'
        : isTopThree
          ? `최종 ${resolvedRank}위로 선수권 대회 입상에 성공했어요!`
          : resolvedRank !== null
            ? `최종 ${resolvedRank}위로 선수권 대회를 끝까지 완주했어요.`
            : '선수권 대회를 끝까지 완주했어요.';
      const bestFishName = matched?.bestFishId ? (eventFishById(matched.bestFishId)?.name ?? null) : null;
      const metrics: EventResultMetric[] = [
        ...(resolvedRank !== null ? [{ label: '최종 순위', value: `${resolvedRank}위` }] : []),
        { label: '누적 점수', value: `${formatCount(score)}점` },
        { label: '포획 수', value: `${formatCount(catches)}마리` },
        ...(bestFishName
          ? [{ label: '최고 기록 어종', value: `${bestFishName} (${formatCount(matched?.bestFishScore ?? 0)}점)` }]
          : []),
      ];
      const inGameRewards = toDrawRewardSpecs(matched?.reveal?.reward);
      const noticeLines: string[] = [];
      if (inGameRewards.length > 0) noticeLines.push(MAIL_INGAME_NOTICE);
      if (canSettle) noticeLines.push(CHAMP_SETTLE_NOTICE);
      resultStage = {
        eventId: ev.id,
        eventKind: 'championship',
        overlayTitle: `${ev.title} 결과`,
        revealed: rev.revealed,
        canReveal: rev.canReveal,
        autoOpen: rev.unrevealed,
        canPull: true,
        celebrated: isTopThree,
        pullBadgeLabel: isTopThree ? `선수권 ${resolvedRank}위` : '완주 기록 패',
        tone: isTopThree ? 'win' : 'neutral',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics,
        inGameRewards,
        noticeLines,
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: null,
      };
    }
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
  myLook: Look = DEFAULT_LOOK,
): EventDrawView | null {
  const ev = snap.events.find(e => e.id === eventId && e.kind === 'draw');
  if (!ev) return null;
  const resolvedNow = resolveNowMs(snap, nowMs);
  const nowIso = new Date(resolvedNow).toISOString();
  const raw = snap.drawById[ev.id] ?? null;
  const matched = raw && raw.eventId === ev.id ? raw : null;
  const status = resolveDetailStatus(ev, resolvedNow);
  const totalScore = matched?.totalScore ?? 0;
  const attendedDays = matched?.attendedDays ?? 0;
  const board = buildLeaderboardSections(matched?.top ?? [], matched?.rank ?? null, totalScore, myNickname);
  const resolvedRank = matched?.reveal?.rank ?? board.myRow?.rank ?? null;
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

  const participated = attendedDays >= 1 || totalScore > 0;
  const rev = resolveRevealStatus({
    eventId: ev.id,
    ended: status === 'ended',
    eligible: participated,
    fallbackReady: Boolean(matched?.drawn),
    state: matched,
  });

  const effectiveWon = matched?.reveal ? matched.reveal.outcome === 'won' : Boolean(matched?.won);
  const effectiveReward = matched?.reveal?.reward ?? matched?.myDrawReward ?? null;
  const eligibleCount = matched?.eligibleCount ?? matched?.top.length ?? 0;
  const tieCount = matched?.tieCount ?? 0;

  const statusLabel = status === 'ended'
    ? !rev.resultReady
      ? '결과 준비 중'
      : rev.expired
        ? '확인 마감'
        : '결과 발표'
    : null;
  const statusTone: 'gold' | 'accent' | 'dim' = status === 'ended'
    ? (!rev.resultReady || rev.expired ? 'dim' : 'gold')
    : 'accent';

  let resultStage: EventPersonalResultModel | null = null;
  if (status === 'ended' && rev.resultReady) {
    const resolvedNick = myNickname || board.myRow?.nickname || '나';
    const hasEndedSettleableChampionship = selectEndedSettleableChampionshipId(snap, 'account', resolvedNow) !== null;
    if (!participated) {
      const title = '미참여';
      const body = '이번 이벤트에는 참여한 기록이 없어요.';
      resultStage = {
        eventId: ev.id,
        eventKind: 'draw',
        overlayTitle: `${ev.title} 결과`,
        revealed: true,
        canReveal: false,
        autoOpen: false,
        canPull: false,
        celebrated: false,
        pullBadgeLabel: '완주 기록 패',
        tone: 'dim',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics: [],
        inGameRewards: [],
        noticeLines: [],
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: { title, body },
      };
    } else if (rev.expired) {
      const title = '확인 마감';
      const body = '결과 확인 기한이 지나 더는 결과를 확인할 수 없어요.';
      resultStage = {
        eventId: ev.id,
        eventKind: 'draw',
        overlayTitle: `${ev.title} 결과`,
        revealed: false,
        canReveal: false,
        autoOpen: false,
        canPull: false,
        celebrated: false,
        pullBadgeLabel: '완주 기록 패',
        tone: 'dim',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics: [
          { label: '출석 일수', value: `${formatCount(attendedDays)}일` },
          { label: '행운 점수', value: `${formatCount(totalScore)}점` },
        ],
        inGameRewards: [],
        noticeLines: [],
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: { title, body },
      };
    } else {
      const isTie = tieCount > 1;
      const isTieWon = isTie && effectiveWon;
      const isSoloFirst = !isTie && (effectiveWon || resolvedRank === 1);
      const isTieMissed = isTie && !effectiveWon && (resolvedRank === 1 || matched?.reveal?.outcome === 'missed');
      const celebrated = isTieWon || isSoloFirst;

      let title: string;
      let body: string;
      let pullBadgeLabel: string;
      if (isTieWon) {
        title = '공동 1위 당첨';
        body = '공동 1위 추첨에서 최종 당첨자로 뽑혔어요!';
        pullBadgeLabel = '공동 1위 당첨';
      } else if (isSoloFirst) {
        title = '행운왕 단독 1위';
        body = '가장 높은 운세 점수를 모아 단독 1위에 올랐어요!';
        pullBadgeLabel = '행운왕 1위';
      } else if (isTieMissed) {
        title = '공동 1위 추첨 미당첨';
        body = '공동 1위까지 올랐지만 추첨에서 아쉽게 빗나갔어요.';
        pullBadgeLabel = '완주 기록 패';
      } else {
        title = '행운왕 완주';
        body = resolvedRank !== null
          ? `최종 ${resolvedRank}위로 행운왕 대회를 마쳤어요.`
          : '행운왕 대회를 마쳤어요.';
        pullBadgeLabel = '완주 기록 패';
      }

      const inGameRewards = celebrated ? toDrawRewardSpecs(effectiveReward) : [];
      const noticeLines: string[] = [];
      if (inGameRewards.length > 0) noticeLines.push(MAIL_INGAME_NOTICE);
      if (isTieWon) noticeLines.push(MAIL_PHYSICAL_NOTICE);

      resultStage = {
        eventId: ev.id,
        eventKind: 'draw',
        overlayTitle: `${ev.title} 결과`,
        revealed: rev.revealed,
        canReveal: rev.canReveal,
        autoOpen: rev.unrevealed,
        canPull: true,
        celebrated,
        pullBadgeLabel,
        tone: celebrated ? 'win' : 'neutral',
        myLook,
        myNickname: resolvedNick,
        title,
        body,
        metrics: [
          ...(resolvedRank !== null ? [{ label: '최종 순위', value: isTie && resolvedRank === 1 ? '공동 1위' : `${resolvedRank}위` }] : []),
          { label: '출석 일수', value: `${formatCount(attendedDays)}일` },
          { label: '행운 점수', value: `${formatCount(totalScore)}점` },
        ],
        inGameRewards,
        noticeLines,
        canSettleChampionship: hasEndedSettleableChampionship,
        staticNotice: null,
      };
    }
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
    won: effectiveWon,
    eligibleCount,
    resultReady: rev.resultReady,
    tieCount,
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

/** 로컬 저장소에 저장된 레거시 이벤트 추첨 결과 개봉 확인 여부를 조회한다 */
export function isEventResultRevealed(eventId: string): boolean {
  if (!eventId) return false;
  return getRevealedEventIdsSnapshot().includes(eventId);
}

/** 이벤트 결과 개봉 확인을 로컬 저장소에 기록하고 구독자에게 알린다 */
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

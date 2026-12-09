// 앱의 데이터 접근 API와 런타임 조립점. 외부 시스템별 구현은 플랫폼 계층에 둔다.
import { isCloud } from '../adapters/auth';
import { clearLegacySave, loadLegacy, saveCode } from '../adapters/storage';
import { createHttpApi } from '../adapters/httpApi';
import { createLocalApi } from '../adapters/localApi';
import { connectLive } from '../adapters/live';
import type { LiveConnection } from '../adapters/live';
import type { ServerMessage } from '../../game/rules/live';
import type { ApiClient, StorageApi } from './types';

// 저장 어댑터는 런타임 API 구현과 독립된 공통 브라우저 기능이다.
const storage: StorageApi = { loadLegacy, clearLegacySave, saveCode };

export function createApi(): ApiClient {
  const impl = isCloud ? createHttpApi() : createLocalApi();
  return { ...impl, storage };
}

// 편의를 위한 싱글톤 (테스트는 createApi()로 격리 생성)
export const api = createApi();

/** 실시간 채널을 쓸 수 있는가. 로컬 모드에는 게임 서버가 없다 */
export const liveAvailable = isCloud;

/** 실시간 채널에 연결한다. 로컬 모드에는 게임 서버가 없어 연결하지 않고 null을 돌려준다 */
export function openLive(onMessage: (msg: ServerMessage) => void): LiveConnection | null {
  return isCloud ? connectLive(onMessage) : null;
}
export type { LiveConnection };

export { when } from '../../shared/lib/when';
export { readBounty, kstDay, gameDay } from '../adapters/bounty';
export { readEvents, revealEventResult } from '../adapters/events';
export { readFortuneHistory } from '../adapters/fortune';
export { readRanking } from '../adapters/ranking';
export { readMails, markMailRead } from '../adapters/mailbox';
export { readBlocks, changeBlock, reportChat } from '../adapters/chat';
export type { BlockedUser, ChatActionError } from '../adapters/chat';
export { readFriends, friendAction } from '../adapters/friends';
export {
  readGuild, readGuildInvite, readGuildInviteKeys, createGuildInviteKey, revokeGuildInviteKey,
  readPublicGuilds, guildAction, takeGuildInviteLanding,
} from '../adapters/guild';
export { readPlayer, searchPlayers } from '../adapters/player';
export { readAwayReport, restoreAwayLeft, watchAway } from '../adapters/away';
export { readLastPosition } from '../adapters/position';
export { ConsentRequiredError, isConsentRequiredError, subscribeConsentRequired } from '../adapters/requestFailure';
export { markWindowClaim } from '../adapters/clientWindow';
export { initClientMetrics, recordCanvasFrame } from '../clientMetrics';
export type { LastPosition } from '../adapters/position';
export type { PublicProfile } from '../adapters/player';
export type {
  ApiClient, AuthApi, StorageApi, AdminApi, AdminRole, AdminCapabilities, AdminAccessResult, DevApi, DevEventManageAction, DevQaRequest, DevQaResponse, PromoteTestResult, ResetDevAccountResult,
  AccountLookup, AuthResult, ConfirmGoogleSwitchResult, ConsentStatus, AcceptConsentError, AcceptConsentResult, GameGateway, GameProfile, MaybePromise, DispatchResult,
  BountySnapshot, BountyProgressRow, BountyTicketRow, FortuneDiscoveredEntry, FortuneHistory,
  RankingBoardId, RankingWindow, RankingRow, RankingBoard, MailItem, MailItemAttachment, MailImageAttachment, FriendItem, FriendOp, FriendOpResult,
  GuildBonusItem, GuildDonorItem, GuildInfo, GuildInvitePreview, GuildInviteKeyView, GuildInviteKeyCreated,
  GuildInviteKeyIssueResult, GuildInviteKeyRevokeResult, GuildJoinRequestItem, GuildLogItem, GuildMemberItem, GuildMyRequest, GuildOp,
  GuildOpResult, GuildState, PublicGuildItem,
  AdminUserRow, AdminUserState, AdminUserAggregates, AdminOverview, AdminRetentionRow, AdminSocialAdoption, AdminEconomyRow, AdminBountyFunnelRow,
  AdminHttpMetricRouteGroup, AdminHttpLatencySummary, AdminHttpLatencyBuckets, AdminHttpRateLimitReasons,
  AdminHttpMetricCounts, AdminHttpMetricDayRow, AdminHttpMetricRouteRow, AdminHttpMetricRawRow, AdminHttpMetrics,
  AdminClientLatencyStat, AdminClientMetricsDayRow, AdminClientMetrics,
  AdminOpsAlertCode, AdminOpsAlert, AdminSlowHttpRequest, AdminWsMetricsCounts, AdminWsMetricsDayRow, AdminOpsHealth,
  AdminConversionTimeBucketId, AdminConversionTimeBucket, AdminOnboardingConversion,
  AdminTutorialStageId, AdminOnboardingTutorialStage, AdminOnboardingTutorials,
  AdminOnboardingStepId, AdminOnboardingStepBasis, AdminOnboardingFunnelStep, AdminOnboardingFunnel,
  AdminLive, AdminLiveConnection, AdminDailyStatsRow, AdminSessionRow, AdminSpamFlagRow, AdminEventRow, AdminLetterRow, AdminChangelogRow, AdminChatReportRow, AdminNoticeRow, AdminNoticeRequest, AdminNoticeMutationResult, BalanceLive,
  AdminSentMailRow, AdminMailRequest, AdminMailPlan,
  SoundSettings,
  LiveEventKind, EventDrawRewardKind, LiveEventDrawPoolConfig, EventRevealOutcome, EventMyDrawReward, EventPersonalReveal, EventRevealResponse, LiveEventSummary, EventPublicWinner, EventTrioSlotStatus, EventTrioState, EventLeaderboardRow, EventChampionshipState, EventLuckDayStamp, EventDrawDayBoard, EventDrawDayBoardRow, EventDrawDayBoardMy, EventDrawState, EventDexAppearance, EventDexSnapshot, EventsSnapshot,
  AdminLiveEventEmissionSummary, AdminChampionshipPodiumWinner, AdminLiveEventRow, AdminLiveEventCreateRequest, AdminLiveEventUpdateRequest, AdminLiveEventRequest, AdminEventDrawRow, AdminLiveEventDrawsResponse, AdminCouponRow, AdminCouponRequest, AdminCouponMutationResult,
  AdminIntegrityStageAccount, AdminIntegrityStageSummary, AdminIntegrityEventRow, AdminIntegrityMetricsCohort, AdminIntegrityMetrics,
} from './types';

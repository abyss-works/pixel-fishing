import { api } from '../../../platform/api';
import type { AdminCouponRequest, AdminLiveEventRequest, AdminMailRequest, AdminNoticeRequest } from '../../../platform/api';
import { lastNDays } from '../model/metrics';

/** 관리자 로그인이 필요한 클라우드 구현인가. 로컬 모드는 판정 없이 골격을 보인다 */
export const adminSignInRequired = api.admin.isConfigured;
export const readAdminAccess = () => api.admin.access();
export const signInAdmin = () => api.admin.signIn();
export const takeAdminSignInReturn = () => api.admin.takeSignInReturn();
export const signOutAdmin = () => api.admin.signOut();
export const readAdminUsers = () => api.admin.users();
export const searchAdminUsers = (term: string, limit = 25) => api.admin.searchAdminUsers(term, limit);
export const readAdminSpamFlags = () => api.admin.spamFlags();
export const readAdminRecentEvents = () => api.admin.recentEvents();
export const readAdminDeployHost = () => api.admin.deployHost();

/** 개요 탭 통합 조회 */
export const readAdminOverview = (days = 30) => api.admin.overview(days);

export const readAdminLive = () => api.admin.live();

/** 오늘(KST)까지 최근 days일의 일별 집계 */
export const readAdminDailyStats = (days: number) => {
  const axis = lastNDays(days);
  return api.admin.dailyStats(axis[0], axis[axis.length - 1]);
};

export const readAdminRetention = () => api.admin.retention();

/** 게스트 제외 전체 계정 기준 길드·친구 가입률 스냅샷 */
export const readAdminSocialAdoption = () => api.admin.socialAdoption();

/** 끝난 접속 세션(최근 순). userId를 주면 그 사람의 기록만 */
export const readAdminSessions = (userId: string | undefined, limit: number) => api.admin.sessions(userId, limit);

/** 골드 유입·유출 원장 (최근 7일 이벤트 보관 한도 기준) */
export const readAdminEconomy = (days: number) => api.admin.economy(days);

export const readAdminLetters = () => api.admin.letters();

export const readAdminNotices = () => api.admin.notices();

/** 기간제 상시 공지 작성·수정·즉시 마감·삭제 */
export const writeAdminNotice = (request: AdminNoticeRequest) => api.admin.writeNotice(request);

/** 동적 쿠폰 목록(최신 생성순) */
export const readAdminCoupons = () => api.admin.coupons();

/** 동적 쿠폰 생성·수정·삭제 */
export const writeAdminCoupon = (request: AdminCouponRequest) => api.admin.writeCoupon(request);

/** 라이브 이벤트 목록(최신 생성순) */
export const readAdminEvents = () => api.admin.events();

/** 특정 라이브 이벤트의 추첨 확정 내역 */
export const readAdminEventDraws = (eventId: string) => api.admin.eventDraws(eventId);

/** 특정 라이브 이벤트의 실시간 당첨 배출 현황과 입상자 내역 */
export const readAdminEventEmission = (eventId: string) => api.admin.eventEmission(eventId);

/** 라이브 이벤트 생성·수정·조기 종료·삭제 */
export const writeAdminEvent = (request: AdminLiveEventRequest) => api.admin.writeEvent(request);

/** 변경 기록(최신 버전부터, 철회된 항목 포함) */
export const readAdminChangelog = () => api.admin.changelog();

export const readAdminChatReports = () => api.admin.chatReports();

export const readAdminMails = () => api.admin.sentMails();

/** 우편 미리보기(쓰지 않음) 또는 보내기 */
export const writeAdminMail = (op: 'preview' | 'send', request: AdminMailRequest) => api.admin.mail(op, request);

/** 우편 기프티콘 이미지 첨부 선업로드 */
export const uploadAdminMailAttachment = (file: Blob, filename: string) =>
  api.admin.uploadMailAttachment(file, filename);

/** 계정 제재(true) 또는 해제(false) */
export const writeAdminRestrict = (userId: string, restricted: boolean) => api.admin.restrict(userId, restricted);

/** 편지 처리 표시 또는 취소 */
export const writeAdminLetterHandled = (letterId: number, handled: boolean) => api.admin.letterHandled(letterId, handled);

/** 대상 계정의 활성 인증 세션 강제 종료 */
export const writeAdminRevokeSessions = (userId: string) => api.admin.revokeSessions(userId);

/** 호출자 본인의 채팅 운영진 배지 노출 설정을 켜거나 끈다 */
export const writeAdminStaffBadge = (show: boolean) => api.admin.setStaffBadge(show);

export const readAdminUserEvents = (uid: string) => api.admin.userEvents(uid, 300);

export const readAdminUserState = (uid: string) => api.admin.userState(uid);

/** 바운티 퍼널 일계 — events 보관(7일) 안의 범위만 의미가 있다 */
export const readAdminBountyFunnel = (days: number) => api.admin.bountyFunnel(days);

/** 온보딩 퍼널(게스트→구글 전환·튜토리얼 4단계·초반 6단계 도달률) */
export const readAdminOnboardingFunnel = () => api.admin.onboardingFunnel();

/** 앱 서버 HTTP 오류율·429 지표 */
export const readAdminHttpMetrics = (days = 30) => api.admin.httpMetrics(days);

/** 클라이언트 체감 성능, RTT, 프레임, 소켓 재연결 지표 */
export const readAdminClientMetrics = (days = 7) => api.admin.clientMetrics(days);

/** 서버 런타임, 소켓, DB 상태 및 임계 경보 */
export const readAdminOpsHealth = (days = 7) => api.admin.opsHealth(days);

/** 밸런스 라이브 지표. 이벤트 지표는 보관 기간(7일) 안의 범위만 의미가 있다 */
export const readAdminBalanceLive = (days?: number) => api.admin.balanceLive(days);

export const readAdminIntegrityStages = () => api.admin.readIntegrityStages();
export const readAdminIntegrityEvents = (userId?: string, limit?: number) => api.admin.readIntegrityEvents(userId, limit);
export const readAdminIntegrityMetrics = (days?: number) => api.admin.readIntegrityMetrics(days);
export const releaseAdminIntegrityStage = (userId: string) => api.admin.releaseIntegrityStage(userId);

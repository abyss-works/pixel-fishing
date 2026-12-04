// 운영 서버 진입점 — 빌드한 SPA와 API 핸들러를 같은 오리진에서 서빙한다.
// 핸들러는 Node 스타일 (req, res) 계약을 그대로 쓰고, 이 파일은 경로 등록과 본문 파싱만 맡는다.
import { randomUUID } from 'node:crypto';
import express from 'express';
import type { Request, Response } from 'express';
import { fileURLToPath } from 'node:url';
import { toNodeHandler } from 'better-auth/node';
import account from '../account.js';
import accountConsents from '../consents.js';
import action from '../action.js';
import admin from '../admin.js';
import awayReport from '../awayReport.js';
import clientMetricsHandler from '../clientMetrics.js';
import devAccount from '../devAccount.js';
import devQa from '../devQa.js';
import events from '../events.js';
import { blocksHandler, chatReportHandler } from '../chat.js';
import mail from '../mail.js';
import {
  adminReadMailAttachmentHandler,
  adminUploadMailAttachmentHandler,
  mailAttachmentRawErrorHandler,
  playerMailAttachmentHandler,
  requireAdminMailAttachmentAuth,
} from '../mailAttachments.js';
import fortune from '../fortune.js';
import friends from '../friends.js';
import { guildRoutes } from '../guilds.js';
import me from '../me.js';
import players from '../players.js';
import position from '../position.js';
import { guildInviteRoutes, readIndexHtml } from '../guildInvites.js';
import { defaultMeta, withMeta } from './ogMeta.js';
import rank from '../rank.js';
import { widgetAuthExchangeHandler, widgetAuthLogoutHandler, widgetAuthStartHandler } from '../widget/auth.js';
import { provideWidgetDisconnect } from '../widget/guard.js';
import widgetStreamHandler from '../widget/stream.js';
import widgetSummaryHandler from '../widget/summary.js';
import archive from '../cron/archive.js';
import integrityZone from '../cron/integrity-zone.js';
import purgeAnon from '../cron/purge-anon.js';
import { adminAuth, appAuth, sessionOf } from '../_auth/session.js';
import { afterResponse, settleAfterResponse } from './afterResponse.js';
import {
  LIVE_MAX_CONNECTIONS_PER_POD, LIVE_MAX_GUEST_CONNECTIONS_PER_POD, LIVE_MAX_IN_FLIGHT_UPGRADES_PER_POD,
} from '../../src/game/rules/live.js';
import { attachLive, embeddedLiveEnabled, parsePositiveIntEnv } from './live.js';
import { liveUserOf } from './liveAuth.js';
import { provideBroadcastCatchFx, provideIsUserOnline, provideNotify, provideNotifyAll, provideNotifyGuild, provideOnline, providePresence, provideSetBoat, provideSetFame, provideSetNick } from './livePresence.js';
import { widgetHub } from './widgetHub.js';
import { database } from '../_db/client.js';
import { blockedIds } from '../_data/blocks.js';
import { recentChat, recentGuildChat, recentLocalChat, saveChat } from '../_data/chat.js';
import { listLiveNotices } from '../_data/notices.js';
import { guildIdOf } from '../_data/guilds.js';
import { recordSession, startSession, touchSession } from '../_data/activity.js';
import { flushClientMetrics } from '../_data/clientMetrics.js';
import { flushHttpMetrics } from '../_data/httpMetrics.js';
import { saveLastPosition } from '../_data/position.js';
import { flushWsMetrics } from '../_data/wsMetrics.js';
import { reportServerIssue } from '../observability.js';
import { applyKeepAlive } from './keepAlive.js';
import { apiVersionGate, assertValidApiVersionConfig, staleClient } from './clientBuild.js';
import { createClientMetrics, provideClientMetricsRecorder } from './clientMetrics.js';
import { consentGate, liveConsentAdmit } from './consentGate.js';
import { createDrainGuard } from './drain.js';
import { createHttpMetrics } from './httpMetrics.js';
import { readIdleSettleMetricsWithTimeout } from './idleQueue.js';
import { legalPages } from './legalPages.js';
import { notFound } from './notFound.js';
import { createOpsAlertDispatcher, evaluateOpsAlerts } from './opsAlerts.js';
import {
  aggregatePodMetrics,
  provideRecentHttpSummary,
  provideRecentPool,
  provideRecentRuntime,
  provideRecentWsSnapshot,
  provideSlowRequests,
} from './opsRuntime.js';
import { PRERENDER_BLOCKED_PATHS, blockPrerender } from './prerender.js';
import { createLiveBus } from './redisBus.js';
import { uniqueOnline } from './realtimeBus.js';
import { securityHeaders } from './securityHeaders.js';
import { checkStageLiveUpgrade, stageGate } from './stageGate.js';
import { stageMockups } from './stageMockups.js';
import { createWsMetrics } from './wsMetrics.js';

type NodeHandler = (req: never, res: never) => Promise<void>;

const staticDir = fileURLToPath(new URL('../dist/', import.meta.url));
const origin = new URL(process.env.BETTER_AUTH_URL as string).origin;
assertValidApiVersionConfig();
const podId = process.env.POD_NAME?.trim() || process.env.HOSTNAME?.trim() || randomUUID();
const embeddedLive = embeddedLiveEnabled();
const embeddedAdmin = process.env.ENABLE_EMBEDDED_ADMIN === 'true';
const bus = createLiveBus();
let live: ReturnType<typeof attachLive> | null = null;
// 초대 링크와 그 미리보기 API는 로그인 없이 열린다
const invites = guildInviteRoutes(origin, readIndexHtml(staticDir));

// 차단 목록이 바뀌면 실시간 채널의 채팅 거르기를 갱신한다(허브는 아래에서 서버를 띄운 뒤 붙는다)
const blocks = blocksHandler((uid, ids) => {
  if (embeddedLive) live?.setBlocked(uid, ids);
  else void bus.setBlocked(uid, ids);
});
// 소속 길드가 바뀌면 실시간 채널의 길드 채팅 방을 바꾼다
const guilds = guildRoutes((uid, guild, name) => {
  if (embeddedLive) live?.setGuild(uid, guild, name);
  else void bus.setGuild(uid, guild, name);
});

const routes: Record<string, NodeHandler> = {
  '/api/account': account,
  '/api/account/consents': accountConsents,
  '/api/action': action,
  ...(embeddedAdmin ? {
    '/api/admin': admin,
    '/api/admin/live': admin,
    '/api/admin/stats/daily': admin,
    '/api/admin/retention': admin,
    '/api/admin/sessions': admin,
  } : {}),
  '/api/away-report': awayReport,
  '/api/client-metrics': clientMetricsHandler,
  '/api/dev/promote-test': devAccount,
  '/api/dev/reset-account': devAccount,
  '/api/dev/qa': devQa,
  '/api/events': events,
  // 차단 목록이 바뀌면 실시간 채널이 그 사용자에게 보내는 채팅을 바로 다시 거른다
  '/api/blocks': blocks,
  '/api/blocks/:uid': blocks,
  '/api/chat/messages/:id/reports': chatReportHandler,
  '/api/mail': mail,
  '/api/mail/attachments/:id': playerMailAttachmentHandler,
  '/api/fortune/history': fortune,
  '/api/friends': friends,
  '/api/friends/:uid': friends,
  ...guilds,
  '/api/guild-invites/:code': invites.api,
  '/api/me': me,
  '/api/me/position': position,
  '/api/players': players,
  '/api/players/:uid': players,
  '/api/rank': rank,
  '/api/widget/auth/start': widgetAuthStartHandler,
  '/api/widget/auth/exchange': widgetAuthExchangeHandler,
  '/api/widget/auth/logout': widgetAuthLogoutHandler,
  '/api/widget/summary': widgetSummaryHandler,
  '/api/widget/stream': widgetStreamHandler,
  '/api/cron/archive': archive,
  '/api/cron/integrity-zone': integrityZone,
  '/api/cron/purge-anon': purgeAnon,
};

const app = express();
app.disable('x-powered-by');
// 앱 서버 통과 HTTP 응답 지표(전체·409·426·429·4xx·5xx·지연 버킷)를 메모리에 모아 주기적·종료 시점에 DB로 플러시한다.
const httpMetrics = createHttpMetrics({
  persist: rows => flushHttpMetrics(database().db, rows),
  onError: e => { void reportServerIssue('HTTP 지표 기록 실패', e); },
});
const wsMetrics = createWsMetrics({
  persist: rows => flushWsMetrics(database().db, rows),
  onError: e => { void reportServerIssue('WS 지표 기록 실패', e); },
});
const clientMetrics = createClientMetrics({
  persist: rows => flushClientMetrics(database().db, rows),
  onError: e => { void reportServerIssue('클라이언트 지표 기록 실패', e); },
});
provideClientMetricsRecorder(beacon => clientMetrics.record(beacon));
const opsAlertDispatcher = createOpsAlertDispatcher({
  reportIssue: reportServerIssue,
  webhookUrl: process.env.OPS_ALERT_WEBHOOK_URL,
  acquireLock: (key, ttlSec) => bus.acquireAlertLock(key, ttlSec),
});
const drain = createDrainGuard();
// 모든 HTTP 응답(API·정적 자산·서버 렌더 HTML)에 기본 보안 헤더를 적용한다.
app.use(securityHeaders({ origin, sentryDsn: [process.env.SENTRY_DSN, process.env.VITE_SENTRY_DSN] }));
app.use(httpMetrics.middleware);
app.use(drain.middleware);
// 스테이징 진입 전용 관리자 OAuth 게이트 — DEPLOY_ENV === 'preview'일 때만 활성화된다.
app.use(stageGate());
// 프리렌더·프리페치 요청이 세션을 발급하거나 액션을 실행해 활성 창을 끊지 못하도록 차단한다.
app.use([...PRERENDER_BLOCKED_PATHS], blockPrerender());
// 인증 경로는 본문을 직접 읽으므로 JSON 파서보다 먼저 등록한다. 필수 환경 변수가 없으면 기동하지 않는다.
app.all('/api/auth/*splat', toNodeHandler(appAuth()));
if (embeddedAdmin) {
  // 관리자 인증은 구글 로그인(시작과 콜백)과 로그아웃만 연다. 나머지 경로는 아래의 404로 간다.
  app.post(['/api/admin/auth/sign-in/social', '/api/admin/auth/sign-out'], toNodeHandler(adminAuth()));
  app.get('/api/admin/auth/callback/google', toNodeHandler(adminAuth()));
  app.post(
    '/api/admin/mail-attachments',
    requireAdminMailAttachmentAuth,
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '2mb' }),
    mailAttachmentRawErrorHandler,
    (req: Request, res: Response) => { void adminUploadMailAttachmentHandler(req as never, res as never); },
  );
  app.get('/api/admin/mail-attachments/:id', (req: Request, res: Response) => {
    void adminReadMailAttachmentHandler(req as never, res as never);
  });
}
// API 계약 버전 호환성 검사 — 제외 경로와 POST /api/action 외의 /api 요청에서 구 계약 버전을 426으로 차단한다.
app.use('/api', apiVersionGate());
// import 액션은 게임 상태 전체를 싣는다.
app.use('/api', express.json({ limit: '5mb' }));
// 수락이 필요한 계정의 게임 요청을 막는다. 열어 두는 경로는 consentGate의 허용 목록이 정한다.
app.use('/api', consentGate());
for (const [path, handler] of Object.entries(routes)) {
  app.all(path, (req: Request, res: Response) => handler(req as never, res as never));
}
app.use('/api', notFound);

// 스테이징 전용 시안 HTML 동적 서빙 — preview 환경과 MOCKUPS_DIR 설정이 모두 있을 때만 게이트 뒤에 등록한다.
if (process.env.DEPLOY_ENV === 'preview' && Boolean(process.env.MOCKUPS_DIR)) {
  app.use(stageMockups());
}

// 해시가 붙은 빌드 산출물만 오래 캐시한다. index.html은 매번 검증해 새 배포를 바로 받는다.
app.use('/assets', express.static(`${staticDir}assets`, { immutable: true, maxAge: '1y' }));
// 첫 화면과 초대 링크는 링크 미리보기 태그를 절대 주소로 채워 낸다. 나머지 정적 파일은 그대로 낸다
app.get('/g/:code', (req: Request, res: Response) => { void invites.page(req as never, res as never); });
app.get(['/', '/index.html'], (_req: Request, res: Response, next) => {
  readIndexHtml(staticDir)().then(html => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(withMeta(html, defaultMeta(origin)));
  }, next);
});
// 공개 문서(소개, 약관, 처리방침, 운영정책)는 로그인 없이 열리고 쿠키를 만들지 않는다
app.use(legalPages());
app.use(express.static(staticDir));
// 어느 경로에도 해당하지 않으면 Express 기본 응답 대신 정돈된 404를 낸다
app.use(notFound);

const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, () => { console.info(`Server listening on port ${port}`); });
applyKeepAlive(server);
const roundMb = (bytes: number): number => Math.round((bytes / 1_048_576) * 10) / 10;
const publishApiPodMetrics = (): Promise<void> => {
  const mem = process.memoryUsage();
  const { pool } = database();
  return bus.publishPodMetrics(podId, {
    podId,
    role: 'api',
    updatedAt: new Date().toISOString(),
    http: httpMetrics.recentWindowSnapshot(),
    slowRequests: httpMetrics.slowRequests(),
    runtime: {
      uptimeSec: Math.floor(process.uptime()),
      rssMb: roundMb(mem.rss),
      heapUsedMb: roundMb(mem.heapUsed),
      heapTotalMb: roundMb(mem.heapTotal),
    },
    pool: {
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
      max: pool.options.max ?? 10,
    },
  });
};

let podMetricsTimer: ReturnType<typeof setInterval> | null = null;

if (embeddedLive) {
  // 인증 인스턴스가 기동 시점에 서비스 주소를 이미 검사했다.
  const embedded = attachLive(server, {
    origin,
    stale: staleClient,
    gate: checkStageLiveUpgrade,
    admit: liveConsentAdmit,
    admitCacheMs: 60_000,
    maxConnectionsPerPod: parsePositiveIntEnv(process.env.LIVE_MAX_CONNECTIONS_PER_POD, LIVE_MAX_CONNECTIONS_PER_POD),
    maxGuestConnectionsPerPod: parsePositiveIntEnv(process.env.LIVE_MAX_GUEST_CONNECTIONS_PER_POD, LIVE_MAX_GUEST_CONNECTIONS_PER_POD),
    maxInFlightUpgradesPerPod: parsePositiveIntEnv(process.env.LIVE_MAX_IN_FLIGHT_UPGRADES_PER_POD, LIVE_MAX_IN_FLIGHT_UPGRADES_PER_POD),
    authenticate: async (req) => {
      const session = await sessionOf(req.headers);
      if (!session) return null;
      return liveUserOf(database().db, session);
    },
    chat: {
      save: (user, text, guild, room, region) => saveChat(database().db, {
        uid: user.uid, nick: user.nick, text, room, region, guildId: guild,
      }),
      recent: (uid, limit, guild) => (
        guild === null
          ? recentChat(database().db, uid, limit)
          : recentGuildChat(database().db, guild, uid, limit)
      ),
      recentLocal: (uid, region, limit) => recentLocalChat(database().db, region, uid, limit),
      blocked: (uid) => blockedIds(database().db, uid),
      guildOf: (uid) => guildIdOf(database().db, uid),
    },
    activeNotices: () => listLiveNotices(database().db),
    startSession: async (uid, startedAt, nowAt) => {
      try {
        return await startSession(database().db, uid, startedAt, nowAt);
      } catch (e) {
        void reportServerIssue('접속 세션 시작 실패', e, { uid, startedAt });
        return startedAt;
      }
    },
    touchSession: (uid, startedAt, nowAt) => {
      afterResponse(touchSession(database().db, uid, startedAt, nowAt).catch(e =>
        reportServerIssue('접속 세션 확인 실패', e, { uid, startedAt })));
    },
    // 종료 신호 때도 남은 기록이 끝날 때까지 기다리도록 응답 뒤 작업으로 추적한다
    recordSession: (uid, startedAt, endedAt) => {
      afterResponse(recordSession(database().db, uid, startedAt, endedAt).catch(e =>
        reportServerIssue('접속 세션 기록 실패', e, { uid, startedAt, endedAt })));
    },
    // 다시 접속하면 이 자리에서 시작한다. 세션 기록과 같이 응답 뒤 작업으로 추적한다
    savePosition: (uid, pos) => {
      afterResponse(saveLastPosition(database().db, uid, pos).catch(e =>
        reportServerIssue('마지막 위치 기록 실패', e, { uid, region: pos.region })));
    },
    onUserDisconnect: (uid) => {
      if (widgetHub().hasSubscribers(uid)) {
        widgetHub().publishStatusChanged(uid, 'idle');
      }
    },
    metrics: {
      onUpgradeOk: () => wsMetrics.onUpgradeOk(),
      onReject: status => wsMetrics.onReject(status),
      onClose: kind => wsMetrics.onClose(kind),
    },
    onError: (label, err) => { void reportServerIssue(label, err); },
  });
  live = embedded;

  providePresence(uid => embedded.presenceOf(uid));
  provideIsUserOnline(uid => embedded.isOnline(uid));
  provideOnline(() => embedded.online());
  provideNotify((uid, msg) => embedded.sendTo(uid, msg));
  provideNotifyGuild((guildId, msg) => embedded.sendToGuild(guildId, msg));
  provideNotifyAll(msg => embedded.sendToAll(msg));
  provideSetNick((uid, nick) => embedded.setNick(uid, nick));
  provideSetFame((uid, fame) => embedded.setFame(uid, fame));
  provideSetBoat((uid, boat) => embedded.setBoat(uid, boat));
  provideBroadcastCatchFx((uid, payload) => embedded.broadcastCatchFx(uid, payload));
  provideSlowRequests(() => httpMetrics.slowRequests());
  provideRecentHttpSummary(() => httpMetrics.recentWindowSummary());
  provideRecentWsSnapshot(() => wsMetrics.recentSnapshot());
} else {
  providePresence(uid => bus.presenceOf(uid));
  provideIsUserOnline(uid => bus.isUserOnline(uid));
  provideOnline(async () => {
    const [entries, presences] = await Promise.all([bus.listOnline(), bus.listPresence()]);
    const presenceByUid = new Map(presences.map(p => [p.uid, p]));
    return uniqueOnline(entries).map(entry => {
      const p = presenceByUid.get(entry.uid);
      return {
        uid: entry.uid,
        nick: p?.nick ?? '낚시꾼',
        region: p?.region ?? null,
        zone: p?.zone ?? null,
        connectedAt: new Date(entry.updatedAtMs).toISOString(),
        guest: entry.guest,
      };
    });
  });
  provideNotify((uid, msg) => { void bus.notifyUser(uid, msg); });
  provideNotifyGuild((guildId, msg) => { void bus.notifyGuild(guildId, msg); });
  provideNotifyAll(msg => { void bus.notifyAll(msg); });
  provideSetNick((uid, nick) => { void bus.setNick(uid, nick); });
  provideSetFame((uid, fame) => { void bus.setFame(uid, fame); });
  provideSetBoat((uid, boat) => { void bus.setBoat(uid, boat); });
  provideBroadcastCatchFx((uid, payload) => { void bus.broadcastCatchFx(uid, payload); });
  provideSlowRequests(async () => aggregatePodMetrics(await bus.listPodMetrics()).slowRequests);
  provideRecentHttpSummary(async () => aggregatePodMetrics(await bus.listPodMetrics()).http);
  provideRecentWsSnapshot(async () => aggregatePodMetrics(await bus.listPodMetrics()).ws);
  provideRecentRuntime(async () => aggregatePodMetrics(await bus.listPodMetrics()).runtime);
  provideRecentPool(async () => aggregatePodMetrics(await bus.listPodMetrics()).pool);

  void publishApiPodMetrics().catch(() => {});
  podMetricsTimer = setInterval(() => {
    void publishApiPodMetrics().catch(() => {});
  }, 15_000);
  podMetricsTimer.unref();
}

const unsubWidgetDisconnect = bus.subscribe(event => {
  if (event.t === 'disconnectWidget') {
    widgetHub().disconnectUser(event.uid);
  }
});
provideWidgetDisconnect(uid => {
  widgetHub().disconnectUser(uid);
  if (!embeddedLive) void bus.disconnectWidget(uid);
});

function startOpsAlertTimer(): ReturnType<typeof setInterval> {
  let opsAlertEvalInFlight = false;
  const timer = setInterval(() => {
    if (opsAlertEvalInFlight) return;
    opsAlertEvalInFlight = true;
    void (async () => {
      try {
        const http = httpMetrics.recentWindowSummary();
        const ws = wsMetrics.recentSnapshot();
        const { pool } = database();
        const idleSettle = await readIdleSettleMetricsWithTimeout();
        const alerts = evaluateOpsAlerts({
          http: {
            total: http.total,
            status5xx: http.status5xx,
            p95Ms: http.latency.p95Ms,
            samples: http.latency.samples,
          },
          pool: {
            total: pool.totalCount,
            idle: pool.idleCount,
            waiting: pool.waitingCount,
            max: pool.options.max ?? 10,
          },
          ws,
          idleSettle,
        });
        if (alerts.length > 0) await opsAlertDispatcher.dispatch(alerts);
      } catch {
        /* 주기 경보 평가 실패는 서버 루프를 중단하지 않는다 */
      } finally {
        opsAlertEvalInFlight = false;
      }
    })();
  }, 30_000);
  timer.unref();
  return timer;
}

const opsAlertTimer = startOpsAlertTimer();

process.on('unhandledRejection', err => { void reportServerIssue('unhandledRejection', err); });
process.on('uncaughtExceptionMonitor', err => { void reportServerIssue('uncaughtException', err); });

process.on('SIGTERM', () => {
  drain.start();
  clearInterval(opsAlertTimer);
  if (podMetricsTimer) clearInterval(podMetricsTimer);
  unsubWidgetDisconnect();
  const liveClose = live?.close().catch(() => {}) ?? Promise.resolve();
  widgetHub().close();
  const busClose = liveClose
    .then(() => (!embeddedLive ? bus.removePodMetrics(podId).catch(() => {}) : Promise.resolve()))
    .then(() => bus.close().catch(() => {}));
  server.close(() => {
    void settleAfterResponse()
      .then(() => Promise.all([httpMetrics.stop(), wsMetrics.stop(), clientMetrics.stop(), busClose]))
      .finally(() => process.exit(0));
  });
});

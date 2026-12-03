// 실시간 채널 — 게임 서버의 HTTP 업그레이드를 받아 WebSocket 연결을 관리한다.
// 채널은 전체 하나이고, 이 프로세스가 가진 연결 상태만 다룬다.
// 게스트(계정을 연결하지 않은 익명 계정)는 다른 접속자와 격리한다. 게스트의 위치와 닉네임은 어떤 연결에도 보내지 않고, 접속 상태 조회에도 내놓지 않는다.
// 표시용 채널이라 게임 상태를 바꾸지 않는다. 채팅은 저장한 뒤 보내고, 수신자가 차단한 사람의 채팅은 그 수신자에게 보내지 않는다.
// 채팅 방은 전체(global)·지역(local)·길드(guild) 세 가지다. 전체 방은 10초 쿨다운(운영진 면제), 모든 방은 10초 25건 합산 창을 강제한다.
// 연결이 끝나면(정상 종료, 무응답 정리, 연결 수 상한 초과, 서버 종료) 그 연결을 접속 세션으로 기록한다.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import {
  CHAT_RATE_WINDOW_MS, CHAT_RECENT, GLOBAL_CHAT_COOLDOWN_MS,
  chatRate, chatText, globalChatCooldown,
  LIVE_BACKPRESSURE_DROP_BYTES, LIVE_BACKPRESSURE_TERMINATE_BYTES,
  LIVE_CLOSE_OUTDATED, LIVE_CLOSE_REPLACED, LIVE_CLOSE_RESTART, LIVE_IDLE_MS,
  LIVE_MAX_CONNECTIONS_PER_ACCOUNT, LIVE_MAX_CONNECTIONS_PER_GUEST,
  LIVE_MAX_CONNECTIONS_PER_POD, LIVE_MAX_GUEST_CONNECTIONS_PER_POD,
  LIVE_MAX_IN_FLIGHT_UPGRADES_PER_POD, LIVE_MAX_PER_SEC, LIVE_PATH, LIVE_PING_MS,
  idleSinceOf, isWithinLiveAoi, parseClientMessage,
} from '../../src/game/rules/live.js';
import type { ChatLine, ChatRoom, NoticeItem, Presence, ServerMessage } from '../../src/game/rules/live.js';
import { DEFAULT_LOOK } from '../../src/game/content/wardrobe.js';
import { isKnownLocation } from '../../src/game/content/places.js';
import type { RegionId } from '../../src/game/content/places.js';
import { topZoneOf, zoneById } from '../../src/game/content/zones.js';
import type { ZoneId } from '../../src/game/content/zones.js';
import { gameDayOf, gameDayStartISO } from '../../src/game/rules/time.js';
import { LIVE_API_VERSION_PARAM } from '../../src/shared/lib/apiVersion.js';
import { assertValidApiVersionConfig } from './clientBuild.js';
import type { CatchFxPayload } from './livePresence.js';
import { isPrerenderRequest } from './prerender.js';
import type { SharedCooldown, SharedRateLimiter } from './rateLimit.js';
import type { BusPresence, ConnSlot, LiveBus, LiveBusEvent } from './realtimeBus.js';

/** 양의 정수 환경 변수를 엄격히 파싱한다. 비어 있거나 형식이 잘못되면 기본값을 쓴다 */
export function parsePositiveIntEnv(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return fallback;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

/** 실시간 서버의 파드 단위 연결·거부·퇴거·팬아웃·백프레셔 계수기 스냅샷 */
export interface LiveStats {
  connectionsTotal: number;
  connectionsGuest: number;
  connectionsMember: number;
  inFlightUpgrades: number;
  connectionsByRegion: Record<string, number>;
  rejectCapPod: number;
  rejectCapGuest: number;
  rejectCapInFlight: number;
  evictAccountCap: number;
  evictGuestCap: number;
  outboundFrames: number;
  outboundMoveFrames: number;
  filteredMoveFrames: number;
  droppedBackpressure: number;
  terminatedSlowConsumer: number;
}

/** 임베디드 실시간 허브를 켤지 — 배포 환경(DEPLOY_ENV)에서는 값이 없으면 끄고, 로컬 개발만 기본으로 켠다 */
export function embeddedLiveEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.ENABLE_EMBEDDED_LIVE?.trim();
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  const deployEnv = env.DEPLOY_ENV?.trim().toLowerCase();
  return !deployEnv || deployEnv === 'local';
}

/** 연결한 사용자 — 표시 이름·배·명성·운영진 여부는 서버가 DB에서 읽는다. 클라이언트가 보낸 값을 믿지 않는다. guest는 이메일이 없는 계정이다 */
export interface LiveUser { uid: string; nick: string; boat: number; fame: number; guest: boolean; staff?: boolean; guild?: string | null }

export type LiveChatSaveResult =
  | { ok: true; line: ChatLine; room: ChatRoom; region: string | null; guild: string | null }
  | { ok: false; code: 'chat-restricted' | 'chat-no-guild' };

/** 채팅 저장소. 전체·지역·길드 3방 저장 및 최근 대화·차단·길드 조회를 맡는다 */
export interface LiveChat {
  /** 메시지를 저장하고 결과(또는 기존 호환 줄)를 돌려준다 */
  save(
    user: LiveUser,
    text: string,
    guild: string | null,
    room?: ChatRoom,
    region?: string | null,
  ): Promise<LiveChatSaveResult | ChatLine | null>;
  /** 연결 직후 보낼 전체(guild=null) 또는 길드 최근 대화(오래된 순). 차단한 사람의 메시지는 뺀다 */
  recent(uid: string, limit: number, guild: string | null): Promise<ChatLine[]>;
  /** 지역 방의 최근 대화(오래된 순). 차단한 사람의 메시지는 뺀다 */
  recentLocal?(uid: string, region: string, limit: number): Promise<ChatLine[]>;
  /** 그 사용자가 차단한 사람의 id */
  blocked(uid: string): Promise<string[]>;
  /** 그 사용자가 지금 속한 길드의 id. 없으면 null */
  guildOf(uid: string): Promise<string | null>;
}

export interface LiveMetricsHooks {
  onUpgradeOk(): void;
  onReject(status: 401 | 403 | 500): void;
  onClose(kind: 'normal' | 'abnormal' | 'idle_timeout'): void;
}

export interface LiveOptions {
  /** 업그레이드 요청의 추가 진입 게이트. 거부 시 상태 코드(401·403)를 돌려주고 통과 시 null이다 */
  gate?: (req: IncomingMessage) => Promise<401 | 403 | null>;
  /** 업그레이드 요청의 로그인 사용자. 세션이 없으면 null을 돌려준다 */
  authenticate: (req: IncomingMessage) => Promise<LiveUser | null>;
  /**
   * 인증된 사용자를 받을지. 접속할 때 한 번, 그리고 상태를 바꾸거나 방송되는 메시지(위치, 정지, 채팅, 입력 중)를 받을 때마다 부른다.
   * 접속 때 받지 않으면 403으로 거부하고, 메시지를 받을 때 받지 않으면 그 메시지를 버리고 연결을 닫는다. 없으면 모두 받는다
   */
  admit?: (user: LiveUser) => Promise<boolean>;
  /** 허용하는 `Origin` 헤더 값(서비스 주소의 origin) */
  origin: string;
  /** 클라이언트 빌드가 서버와 다른지. 연결 주소의 `build`·`version`·`apiVersion` 값을 받는다(보내지 않았으면 undefined) */
  stale: (client: { build: string | undefined; version: string | undefined; apiVersion?: string | undefined }) => boolean;
  /** 서버 ping과 무응답 정리 주기. 기본값은 접속 확인 주기다 */
  sweepMs?: number;
  /** 받은 메시지가 없을 때 연결을 끊기까지의 시간 */
  idleMs?: number;
  chat: LiveChat;
  /** 접속 hello에 실을 마감 전·최근 마감 기간제 공지 목록 조회 */
  activeNotices?: () => Promise<NoticeItem[]>;
  /** 연결이 열릴 때 세션을 시작하고, 이 연결이 이어받은 세션 시작 시각을 돌려준다. 없으면 연결 시작 시각을 쓴다 */
  startSession?: (uid: string, startedAt: string, nowAt: string) => Promise<string> | string;
  /** 연결이 살아 있는 동안 세션의 마지막 확인 시각을 남긴다. 기다리지 않는다 */
  touchSession?: (uid: string, startedAt: string, nowAt: string) => void;
  /** 끝난 연결 하나를 접속 세션으로 기록한다. 기다리지 않으므로 오류와 완료 추적은 호출된 쪽이 맡는다 */
  recordSession: (uid: string, startedAt: string, endedAt: string) => void;
  /**
   * 그 사용자의 마지막 위치를 남긴다. 첫 위치와, 움직이는 동안 positionSaveMs마다 한 번, 그리고 연결이 끝날 때
   * 마지막으로 남긴 뒤 움직였으면 한 번 부른다. 기다리지 않으므로 오류와 완료 추적은 호출된 쪽이 맡는다
   */
  savePosition: (uid: string, pos: { region: string; x: number; y: number }) => void;
  /** 그 계정의 실시간 연결이 모두 끊겨 오프라인이 됐을 때 호출된다(다른 파드가 온라인으로 들고 있을 때와 서버 종료 제외) */
  onUserDisconnect?: (uid: string) => void;
  /** 움직이는 동안 마지막 위치를 남기는 최소 간격. 기본값은 1분이다 */
  positionSaveMs?: number;
  /** 업그레이드·종료 지표 훅 */
  metrics?: LiveMetricsHooks;
  /** 비동기 오류 보고 훅 */
  onError?: (label: string, error: unknown) => void;
  /** 멀티 파드 중계 버스 (미지정 시 단일 프로세스 동작) */
  bus?: LiveBus;
  /** 현재 파드 식별자 */
  podId?: string;
  /** 공유 채팅 슬라이딩 윈도우 리미터 (미지정 시 메모리) */
  chatLimiter?: SharedRateLimiter;
  /** 공유 전체 채팅 쿨다운 리미터 (미지정 시 메모리) */
  globalCooldownLimiter?: SharedCooldown;
  /** 파드 전체 동시 연결 수 상한 */
  maxConnectionsPerPod?: number;
  /** 파드 게스트 동시 연결 수 상한 */
  maxGuestConnectionsPerPod?: number;
  /** 파드 동시 진행 중 업그레이드 수 상한 */
  maxInFlightUpgradesPerPod?: number;
  /** 로그인 계정당 동시 연결 수 상한 */
  maxConnectionsPerAccount?: number;
  /** 게스트 계정당 동시 연결 수 상한 */
  maxConnectionsPerGuest?: number;
  /** 메시지 처리 시 수락 상태(admit) 재조회 생략 캐시 시간(ms). 기본값은 0(매번 조회)이다 */
  admitCacheMs?: number;
  /** 휘발성 송신 프레임 드롭 임계 바이트 */
  backpressureDropBytes?: number;
  /** 느린 소비자 강제 종료 임계 바이트 */
  backpressureTerminateBytes?: number;
}

/** 지금 연결된 사용자 하나. 아직 위치를 보내지 않았으면 region과 zone은 null이다 */
export interface LiveOnline {
  uid: string;
  nick: string;
  region: string | null;
  zone: string | null;
  /** 이 연결이 열린 시각(ISO) */
  connectedAt: string;
  guest: boolean;
}

export interface LiveServer {
  /** 그 사용자의 접속 상태. 연결돼 있지 않거나 아직 위치를 보내지 않았으면 null */
  presenceOf(uid: string): Presence | null;
  /** 그 사용자가 현재 실시간 WebSocket 연결을 가지고 있는지 */
  isOnline(uid: string): boolean;
  /** 지금 연결된 사용자 전부(계정 하나에 한 번, 연결한 순서) */
  online(): LiveOnline[];
  /** 지금 열린 실시간 연결 수 — 여러 연결을 가진 계정은 연결마다 센다 */
  connections(): number;
  /** 이 파드의 실시간 연결·거부·퇴거·팬아웃·백프레셔 지표를 돌려준다 */
  stats(): LiveStats;
  /** 그 사용자의 차단 목록이 바뀌었다. 이후 채팅부터 바뀐 목록으로 거른다 */
  setBlocked(uid: string, ids: readonly string[]): void;
  /** 그 사용자의 소속 길드(id)와 길드 이름이 바뀌었다(null은 길드 없음). 이후 길드 채팅부터 바뀐 길드로 주고받고, 프레즌스의 길드 이름을 갱신해 접속자에게 알린다 */
  setGuild(uid: string, guild: string | null, name: string | null): void;
  /** 그 사용자의 닉네임이 바뀌었다. 활성 연결의 캐시를 즉시 갱신하고 본인 포함 접속자에게 알린다(게스트 제외) */
  setNick(uid: string, nick: string): void;
  /** 그 사용자의 명성이 바뀌었다. 활성 연결의 캐시를 즉시 갱신해 이후 합류·접속 상태에 반영한다 */
  setFame(uid: string, fame: number): void;
  /** 그 사용자의 배 단계가 바뀌었다. 활성 연결의 캐시를 갱신하고 접속자에게 알린다 */
  setBoat(uid: string, boat: number): void;
  /** 서버가 확정한 어획 점프 연출을 같은 지역의 다른 접속자에게 보낸다(게스트 발신 제외) */
  broadcastCatchFx(uid: string, payload: CatchFxPayload): void;
  /** 그 사용자의 연결에만 메시지를 보낸다. 연결돼 있지 않으면 아무것도 하지 않는다 */
  sendTo(uid: string, msg: ServerMessage): void;
  /** 그 길드에 속한 접속자의 연결에만 메시지를 보낸다 */
  sendToGuild(guildId: string, msg: ServerMessage): void;
  /** 게스트를 포함한 모든 열린 연결에 메시지를 보낸다 */
  sendToAll(msg: ServerMessage): void;
  /** 열린 연결을 세션으로 기록하고 재시작 코드로 닫은 뒤, 다른 파드에 떠남을 알리고 정리 주기를 멈춘다 */
  close(): Promise<void>;
}

/** 방치 시간을 세는 중일 때만 싣는 선택 필드 */
const idleField = (since: number | null, at: number): { idleMs?: number } => since === null ? {} : { idleMs: at - since };
const isRegionId = (region: string): region is RegionId => isKnownLocation({ kind: 'region', id: region });

/** 지역·해역 식별자를 최상위 존 id로 정규화한다. 알 수 없는 지역(씬 이름 등)은 원문을 유지한다 */
function normalizeRegion(region: string | null | undefined, zone?: string | null): string | null {
  if (zone && zoneById(zone as ZoneId)) return topZoneOf(zone as ZoneId);
  if (region && zoneById(region as ZoneId)) return topZoneOf(region as ZoneId);
  return region ?? null;
}

interface Conn {
  connId: string;
  user: LiveUser;
  /** 첫 위치를 받기 전에는 null — 다른 사람에게 알리지 않는다 */
  presence: Presence | null;
  /** 지역 채팅 격리 기준이 되는 정규화 지역 id */
  region: string | null;
  /** 이번 던짐의 첫 결과를 알려 온 서버 시각 기준 시작 시각. 세지 않는 동안은 null이다 */
  idleSince: number | null;
  /** 이 사용자가 차단한 사람 — 그 사람의 채팅을 이 연결에 보내지 않는다 */
  blocked: Set<string>;
  /** 지금 속한 길드 — 이 길드의 채팅을 주고받는다 */
  guild: string | null;
  connectedAt: number;
  /** 마지막으로 admit 검사를 통과한 시각(epoch ms) */
  admittedAt: number;
  /** 이 연결에서 비동기 admit 줄에 대기 중인 메시지 수 */
  admitInFlight: number;
  /** 이 연결이 이어받은 세션의 시작 시각(ISO) */
  sessionStartedAt: string;
  lastSeen: number;
  /** 마지막 위치를 마지막으로 남긴 시각. 아직 남기지 않았으면 null */
  positionSavedAt: number | null;
  /** 마지막으로 남긴 뒤 움직였는지 */
  positionDirty: boolean;
  /** 수락 확인을 거쳐 처리할 메시지의 줄. 앞 메시지의 처리가 끝나야 다음을 처리한다 */
  pending: Promise<void>;
  windowStart: number;
  windowCount: number;
}

/** 다른 파드와 공유할 접속 스냅샷 — 방치 시작 시각을 절대값으로 실어, 늦게 접속한 파드도 경과를 계산하게 한다 */
const busPresenceOf = (c: Conn): BusPresence =>
  c.idleSince === null ? c.presence! : { ...c.presence!, idleSince: c.idleSince };

// 움직이는 동안 마지막 위치를 남기는 기본 간격. 서버가 갑자기 내려가도 이 간격 안의 이동만 잃는다
const POSITION_SAVE_MS = 60_000;
// 정책 위반 종료 코드(RFC 6455 1008)
const CLOSE_POLICY = 1008;
const CLOSE_ERROR = 1011;
// 메시지 하나의 최대 바이트. 형식 검사의 길이 상한보다 넉넉하다
const MAX_PAYLOAD = 4096;
const DAY_MS = 86_400_000;

function reject(socket: Duplex, status: 401 | 403 | 500): void {
  const text = { 401: 'Unauthorized', 403: 'Forbidden', 500: 'Internal Server Error' }[status];
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function reject503(socket: Duplex): void {
  if (socket.destroyed || !socket.writable) {
    socket.destroy();
    return;
  }
  socket.end('HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nConnection: close\r\nContent-Length: 0\r\n\r\n', () => {
    socket.destroy();
  });
}

/** HTTP 서버에 실시간 채널을 붙인다 */
export function attachLive(server: Server, opts: LiveOptions): LiveServer {
  assertValidApiVersionConfig();
  const idleMs = opts.idleMs ?? LIVE_IDLE_MS;
  const positionSaveMs = opts.positionSaveMs ?? POSITION_SAVE_MS;
  const maxConnectionsPerPod = opts.maxConnectionsPerPod ?? LIVE_MAX_CONNECTIONS_PER_POD;
  const maxGuestConnectionsPerPod = opts.maxGuestConnectionsPerPod ?? LIVE_MAX_GUEST_CONNECTIONS_PER_POD;
  const maxInFlightUpgradesPerPod = opts.maxInFlightUpgradesPerPod ?? LIVE_MAX_IN_FLIGHT_UPGRADES_PER_POD;
  const maxConnectionsPerAccount = opts.maxConnectionsPerAccount ?? LIVE_MAX_CONNECTIONS_PER_ACCOUNT;
  const maxConnectionsPerGuest = opts.maxConnectionsPerGuest ?? LIVE_MAX_CONNECTIONS_PER_GUEST;
  const admitCacheMs = opts.admitCacheMs ?? 0;
  const backpressureDropBytes = opts.backpressureDropBytes ?? LIVE_BACKPRESSURE_DROP_BYTES;
  const backpressureTerminateBytes = opts.backpressureTerminateBytes ?? LIVE_BACKPRESSURE_TERMINATE_BYTES;

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  const conns = new Map<WebSocket, Conn>();
  let guestCount = 0;
  let inFlightUpgrades = 0;
  let inFlightGuests = 0;
  const counters = {
    rejectCapPod: 0,
    rejectCapGuest: 0,
    rejectCapInFlight: 0,
    evictAccountCap: 0,
    evictGuestCap: 0,
    outboundFrames: 0,
    outboundMoveFrames: 0,
    filteredMoveFrames: 0,
    droppedBackpressure: 0,
    terminatedSlowConsumer: 0,
  };
  const addConn = (ws: WebSocket, conn: Conn) => {
    conns.set(ws, conn);
    if (conn.user.guest) guestCount += 1;
  };
  const removeConn = (ws: WebSocket, conn: Conn): boolean => {
    if (conns.get(ws) !== conn) return false;
    conns.delete(ws);
    if (conn.user.guest) guestCount = Math.max(0, guestCount - 1);
    return true;
  };
  const idleTimedOut = new WeakSet<WebSocket>();
  const closeReported = new WeakSet<WebSocket>();
  const rejectUpgrade = (socket: Duplex, status: 401 | 403 | 500) => {
    opts.metrics?.onReject(status);
    reject(socket, status);
  };
  const reportClose = (ws: WebSocket, code: number) => {
    if (closeReported.has(ws)) return;
    closeReported.add(ws);
    if (idleTimedOut.has(ws)) {
      opts.metrics?.onClose('idle_timeout');
      return;
    }
    if (
      code === 1000
      || code === 1001
      || code === LIVE_CLOSE_OUTDATED
      || code === LIVE_CLOSE_REPLACED
      || code === LIVE_CLOSE_RESTART
    ) {
      opts.metrics?.onClose('normal');
      return;
    }
    opts.metrics?.onClose('abnormal');
  };
  // 계정별 최근 채팅 시각·전체 방 쿨다운 시각. 재연결해도 유지되도록 연결이 아니라 계정에 둔다
  const chatTimes = new Map<string, number[]>();
  const lastGlobalAt = new Map<string, number>();
  const chatQueues = new Map<string, Promise<void>>();

  const bus = opts.bus;
  const podId = opts.podId ?? randomUUID();

  // 업그레이드를 받아 소켓을 연다. 잘못된 프레임 같은 소켓 오류가 서버를 죽이지 않도록 모든 연결에 같은 오류 처리를 단다
  const accept = (req: IncomingMessage, socket: Duplex, head: Buffer, onOpen: (ws: WebSocket) => void) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => { ws.terminate(); });
      onOpen(ws);
    });
  };
  const sendFrame = (ws: WebSocket, payload: string, volatile: boolean): boolean => {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > backpressureTerminateBytes) {
      counters.terminatedSlowConsumer += 1;
      ws.terminate();
      return false;
    }
    if (volatile && ws.bufferedAmount > backpressureDropBytes) {
      counters.droppedBackpressure += 1;
      return false;
    }
    try {
      ws.send(payload, (err) => {
        if (err) ws.terminate();
      });
    } catch {
      ws.terminate();
      return false;
    }
    counters.outboundFrames += 1;
    return true;
  };
  const send = (ws: WebSocket, msg: ServerMessage) => { sendFrame(ws, JSON.stringify(msg), false); };
  const applyLocalSendTo = (uid: string, msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const [ws, c] of conns) if (c.user.uid === uid) sendFrame(ws, data, false);
  };
  const applyLocalSendToGuild = (guildId: string, msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const [ws, c] of conns) if (!c.user.guest && c.guild === guildId) sendFrame(ws, data, false);
  };
  const applyLocalSendToAll = (msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const ws of conns.keys()) sendFrame(ws, data, false);
  };
  const applyLocalSendToNonGuests = (msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const [ws, c] of conns) if (!c.user.guest) sendFrame(ws, data, false);
  };
  const applyLocalBlocked = (uid: string, ids: readonly string[]) => {
    for (const c of conns.values()) if (c.user.uid === uid) c.blocked = new Set(ids);
  };
  const applyLocalGuild = (uid: string, guild: string | null, name: string | null, broadcastAllIfMissing = false) => {
    let found = false;
    let shouldNotify = false;
    for (const c of conns.values()) {
      if (c.user.uid !== uid) continue;
      found = true;
      c.guild = guild;
      c.user.guild = name;
      if (c.presence && !c.user.guest) {
        c.presence.guild = name;
        if (bus) void bus.publishPresence(busPresenceOf(c), podId);
        shouldNotify = true;
      }
    }
    if (shouldNotify || (!found && broadcastAllIfMissing)) {
      applyLocalSendToNonGuests({ t: 'guildName', uid, guild: name });
    }
  };
  // 관심 영역(Plane 2) 수신 판정 — 게스트와 마을·위치 미전송 연결은 제외한다
  const matchesAoi = (
    c: Conn,
    presenceRegion: string | null | undefined,
    senderX: number | undefined,
    senderY: number | undefined,
    senderGuild: string | null | undefined,
  ): boolean => {
    if (c.user.guest) return false;
    if (!presenceRegion || presenceRegion === 'village') return false;
    if (!c.presence || c.presence.region !== presenceRegion) return false;
    if (presenceRegion === 'world') {
      if (senderGuild !== null && senderGuild !== undefined && c.guild === senderGuild) return true;
      if (senderX === undefined || senderY === undefined) return false;
      return isWithinLiveAoi({ x: senderX, y: senderY }, c.presence);
    }
    return true;
  };
  // Plane 1(로스터): join·상태 전환 move·leave처럼 모든 비게스트 접속자에게 전파하는 메시지
  const broadcastRoster = (from: WebSocket, sender: LiveUser, msg: ServerMessage, relay = true) => {
    if (sender.guest) return;
    const data = JSON.stringify(msg);
    const isMove = msg.t === 'move';
    for (const [ws, c] of conns) {
      if (ws === from || c.user.uid === sender.uid || c.user.guest) continue;
      if (sendFrame(ws, data, false) && isMove) counters.outboundMoveFrames += 1;
    }
    if (relay && bus) {
      void bus.relayBroadcast({ sourcePodId: podId, fromUid: sender.uid, msg, plane: 'roster' });
    }
  };
  // Plane 2(관심 영역): 고빈도 move·stop·typing·catchFx처럼 같은 구역 AoI·같은 길드 비게스트에게만 전파하는 메시지
  const broadcastAoi = (
    from: WebSocket,
    sender: { uid: string; guest: boolean; presenceRegion: string; x: number; y: number; guild: string | null },
    msg: ServerMessage,
    volatile: boolean,
    relay = true,
  ) => {
    if (sender.guest || sender.presenceRegion === 'village') return;
    const data = JSON.stringify(msg);
    const isMove = msg.t === 'move';
    for (const [ws, c] of conns) {
      if (ws === from || c.user.uid === sender.uid || c.user.guest) continue;
      if (matchesAoi(c, sender.presenceRegion, sender.x, sender.y, sender.guild)) {
        if (sendFrame(ws, data, volatile) && isMove) counters.outboundMoveFrames += 1;
      } else if (isMove) {
        counters.filteredMoveFrames += 1;
      }
    }
    if (relay && bus) {
      void bus.relayBroadcast({
        sourcePodId: podId,
        fromUid: sender.uid,
        msg,
        plane: 'aoi',
        presenceRegion: sender.presenceRegion,
        senderX: sender.x,
        senderY: sender.y,
        senderGuild: sender.guild,
        ...(msg.t === 'catchFx' ? { region: sender.presenceRegion } : {}),
      });
    }
  };
  const applyLocalNick = (uid: string, nick: string, broadcastAllIfMissing = false) => {
    let sender: { ws: WebSocket; user: LiveUser } | null = null;
    for (const [ws, c] of conns) {
      if (c.user.uid !== uid) continue;
      c.user.nick = nick;
      if (c.presence) {
        c.presence.nick = nick;
        if (!c.user.guest && bus) void bus.publishPresence(busPresenceOf(c), podId);
      }
      sender = { ws, user: c.user };
    }
    if (sender && !sender.user.guest) {
      applyLocalSendToNonGuests({ t: 'nick', uid, nick });
    } else if (!sender && broadcastAllIfMissing) {
      applyLocalSendToNonGuests({ t: 'nick', uid, nick });
    }
  };
  const applyLocalFame = (uid: string, fame: number) => {
    for (const c of conns.values()) {
      if (c.user.uid !== uid) continue;
      c.user.fame = fame;
      if (c.presence) {
        c.presence.fame = fame;
        if (!c.user.guest && bus) void bus.publishPresence(busPresenceOf(c), podId);
      }
    }
  };
  const applyLocalBoat = (uid: string, boat: number, broadcastAllIfMissing = false) => {
    let found = false;
    let guest = false;
    for (const c of conns.values()) {
      if (c.user.uid !== uid) continue;
      found = true;
      guest = c.user.guest;
      c.user.boat = boat;
      if (c.presence) {
        c.presence.boat = boat;
        if (!c.user.guest && bus) void bus.publishPresence(busPresenceOf(c), podId);
      }
    }
    if ((found && !guest) || (!found && broadcastAllIfMissing)) {
      applyLocalSendToNonGuests({ t: 'boat', uid, boat });
    }
  };
  const applyLocalCatchFx = async (uid: string, payload: CatchFxPayload): Promise<void> => {
    let senderWs: WebSocket | null = null;
    let sender: Conn | null = null;
    for (const [ws, c] of conns) {
      if (c.user.uid !== uid) continue;
      // 여러 연결 가운데 위치를 아는 연결을 쓴다. 아직 없으면 마지막으로 본 연결을 둔다
      if (sender === null || (sender.presence === null && c.presence !== null)) {
        senderWs = ws;
        sender = c;
      }
    }
    if (!sender || !senderWs || sender.user.guest || !sender.presence) return;
    const { region, x, y } = sender.presence;
    if (!isRegionId(region) || region === 'village') return;
    const senderGuild = sender.guild;
    const pos = sender.presence.bob ?? { x, y };
    const msg: ServerMessage = {
      t: 'catchFx',
      uid,
      region,
      x: pos.x,
      y: pos.y,
      toX: x,
      toY: y - 6,
      fishId: payload.fishId,
      ...(payload.form ? { form: payload.form } : {}),
    };
    // 같은 계정의 프레즌스가 여러 파드에 있으면 마지막으로 발행한 파드만 연출을 중계한다
    if (bus) {
      const owner = await bus.presenceOwnerOf(uid).catch(() => null);
      if (owner !== null && owner !== podId) return;
    }
    broadcastAoi(senderWs, { uid, guest: false, presenceRegion: region, x, y, guild: senderGuild }, msg, true, true);
  };
  // 방별 중계: global은 전체, local은 같은 정규화 지역(게스트는 village만), guild는 같은 길드원에게 보낸다(수신자 차단 제외)
  const sendChat = (line: ChatLine, room: ChatRoom, region: string | null, guild: string | null) => {
    const msg: ServerMessage = { t: 'chat', line, room };
    const data = JSON.stringify(msg);
    for (const [ws, c] of conns) {
      if (c.blocked.has(line.uid)) continue;
      if (room === 'global') {
        sendFrame(ws, data, false);
      } else if (room === 'guild') {
        if (!c.user.guest && guild !== null && c.guild === guild) sendFrame(ws, data, false);
      } else if (region !== null && c.region === region && !(c.user.guest && region !== 'village')) {
        sendFrame(ws, data, false);
      }
    }
    if (bus) {
      void bus.relayBroadcast({
        sourcePodId: podId,
        fromUid: line.uid,
        msg,
        room,
        region,
        guildId: guild,
      });
    }
  };
  // 채팅 한 줄 — 권한·길이·도배·전체 쿨다운을 판정하고 저장한 뒤 방에 맞게 보낸다
  const runChat = async (ws: WebSocket, conn: Conn, raw: string, rawRoom: ChatRoom | undefined) => {
    const { user } = conn;
    if (user.guest) { send(ws, { t: 'error', code: 'chat-guest' }); return; }
    const room: ChatRoom = rawRoom ?? 'local';
    const guild = room === 'guild' ? conn.guild : null;
    if (room === 'guild' && guild === null) { send(ws, { t: 'error', code: 'chat-no-guild' }); return; }
    const targetRegion = room === 'local' ? conn.region : null;
    if (room === 'local' && targetRegion === null) return;
    const text = chatText(raw);
    if (text === null) { send(ws, { t: 'error', code: 'chat-length' }); return; }
    const now = Date.now();
    if (opts.chatLimiter) {
      const rateRes = await opts.chatLimiter.check(user.uid, now);
      if (!rateRes.allowed) { send(ws, { t: 'error', code: 'chat-rate' }); return; }
    } else {
      const rate = chatRate(chatTimes.get(user.uid) ?? [], now);
      chatTimes.set(user.uid, rate.window);
      if (!rate.ok) { send(ws, { t: 'error', code: 'chat-rate' }); return; }
    }
    let claimToken: string | undefined;
    let keepClaim = false;
    if (room === 'global' && !user.staff) {
      if (opts.globalCooldownLimiter) {
        // 확인과 기록을 원자적으로 해, 같은 계정이 두 파드에 있어도 한 번만 통과시킨다
        const cdRes = await opts.globalCooldownLimiter.claim(user.uid, now);
        if (!cdRes.allowed) {
          send(ws, { t: 'error', code: 'chat-global-cooldown', retryAfterMs: cdRes.retryAfterMs });
          return;
        }
        claimToken = cdRes.token;
      } else {
        const cooldown = globalChatCooldown(lastGlobalAt.get(user.uid), now);
        if (!cooldown.ok) {
          send(ws, { t: 'error', code: 'chat-global-cooldown', retryAfterMs: cooldown.retryAfterMs });
          return;
        }
      }
    }
    try {
      const saved = await opts.chat.save(user, text, guild, room, targetRegion);
      if (!saved) { send(ws, { t: 'error', code: 'chat-restricted' }); return; }
      let line: ChatLine;
      let outRoom: ChatRoom = room;
      let outRegion: string | null = targetRegion;
      let outGuild: string | null = guild;
      if ('ok' in saved) {
        if (!saved.ok) { send(ws, { t: 'error', code: saved.code }); return; }
        line = saved.line;
        outRoom = saved.room;
        outRegion = saved.region;
        outGuild = saved.guild;
      } else {
        line = saved;
      }
      const savedAt = Date.now();
      keepClaim = true;
      if (outRoom === 'global' && !user.staff && !opts.globalCooldownLimiter) {
        lastGlobalAt.set(user.uid, savedAt);
      }
      sendChat(line, outRoom, outRegion, outGuild);
    } finally {
      if (claimToken && !keepClaim && opts.globalCooldownLimiter) {
        await opts.globalCooldownLimiter.release(user.uid, claimToken).catch(() => {});
      }
    }
  };
  const onChat = (ws: WebSocket, conn: Conn, raw: string, rawRoom: ChatRoom | undefined) => {
    const uid = conn.user.uid;
    const prev = chatQueues.get(uid) ?? Promise.resolve();
    const next = prev
      .then(() => runChat(ws, conn, raw, rawRoom))
      .catch((err: unknown) => {
        console.error('[live] chat save failed', err);
        opts.onError?.('live:chat-save', err);
      })
      .finally(() => { if (chatQueues.get(uid) === next) chatQueues.delete(uid); });
    chatQueues.set(uid, next);
  };
  const savePosition = (conn: Conn, at: number) => {
    if (!conn.presence) return;
    const { region, x, y } = conn.presence;
    opts.savePosition(conn.user.uid, { region, x, y });
    conn.positionSavedAt = at;
    conn.positionDirty = false;
  };
  const recordEnd = (conn: Conn) => {
    if (conn.positionDirty) savePosition(conn, Date.now());
    opts.recordSession(conn.user.uid, conn.sessionStartedAt, new Date().toISOString());
  };
  // 떠남을 이 파드의 비게스트 연결과 다른 파드에 보낸다. 서버를 닫는 동안에도 중계가 끝나기를 기다릴 수 있게 Promise를 돌려준다
  const sendLeave = (from: WebSocket, sender: LiveUser, uid: string): Promise<void> => {
    if (sender.guest) return Promise.resolve();
    const data = JSON.stringify({ t: 'leave', uid });
    for (const [ws, c] of conns) if (ws !== from && c.user.uid !== uid && !c.user.guest) sendFrame(ws, data, false);
    return bus ? bus.relayBroadcast({ sourcePodId: podId, fromUid: uid, msg: { t: 'leave', uid }, plane: 'roster' }).catch(() => {}) : Promise.resolve();
  };
  // 그 계정의 연결이 남았는지 확인하고, 마지막이면 떠남을 알리고 명부를 지운다.
  // 이 파드의 온라인 항목을 원자적으로 지운 뒤, 다른 파드가 남아 있으면 명부와 프레즌스를 그대로 둔다
  const releaseIfLast = (ws: WebSocket, conn: Conn, notifyOffline: boolean, clearBus: boolean, notifyDisconnect = notifyOffline): Promise<void> => {
    const finish = (onlineOnOtherPod: boolean): Promise<void> => {
      if (onlineOnOtherPod || !notifyOffline) return Promise.resolve();
      // 마지막 연결이 위치를 보낸 적이 없어도 남은 프레즌스가 있으면 떠남을 알린다
      return sendLeave(ws, conn.user, conn.user.uid).then(() => {
        if (notifyDisconnect) opts.onUserDisconnect?.(conn.user.uid);
        if (clearBus && bus) return bus.removePresence(conn.user.uid).catch(() => {});
        return undefined;
      });
    };
    if (!bus) return finish(false);
    // 같은 파드에 새 연결이 곧 붙는 교체라면 공유 명부를 건드리지 않는다
    if (!clearBus) return Promise.resolve();
    return bus.releaseOnline(conn.user.uid, podId)
      .then((onlineOnOtherPod) => {
        // 기다리는 동안 같은 파드에 새 연결이 붙었으면 그 연결의 명부를 다시 세운다
        const local = [...conns.values()].find(c => c.user.uid === conn.user.uid);
        if (local) {
          void bus.publishOnline({ uid: local.user.uid, guest: local.user.guest, podId, updatedAtMs: Date.now() });
          return;
        }
        return finish(onlineOnOtherPod);
      })
      .catch((err: unknown) => {
        console.error('[live] online release failed', err);
        opts.onError?.('live:online-release', err);
        return finish(false);
      });
  };
  // 연결을 목록에서 빼 세션으로 기록한다. 그 계정의 마지막 연결이면 떠남을 알리고 명부를 지운다
  const drop = (ws: WebSocket, conn: Conn, notifyOffline = true, clearBus = notifyOffline) => {
    if (!removeConn(ws, conn)) return;
    if (bus?.unregisterConn) {
      void bus.unregisterConn(conn.user.uid, conn.connId).catch(() => {});
    }
    recordEnd(conn);
    if ([...conns.values()].some(c => c.user.uid === conn.user.uid)) return;
    void releaseIfLast(ws, conn, notifyOffline, clearBus);
  };
  const closeLocalConnById = (connId: string, clearBusOnLast: boolean) => {
    for (const [ws, c] of conns) {
      if (c.connId !== connId) continue;
      if (c.user.guest) counters.evictGuestCap += 1;
      else counters.evictAccountCap += 1;
      drop(ws, c, false, clearBusOnLast);
      ws.close(LIVE_CLOSE_REPLACED);
      return;
    }
  };
  const applyEvictedSlots = (uid: string, evicted: readonly ConnSlot[]) => {
    for (const slot of evicted) {
      if (slot.podId === podId) {
        closeLocalConnById(slot.connId, true);
      } else {
        void bus?.evictConn?.(uid, slot.connId, slot.podId, podId).catch(() => {});
      }
    }
  };

  const handleRelayBroadcast = (event: Extract<LiveBusEvent, { t: 'relayBroadcast' }>) => {
    const { msg, fromUid, room, region, guildId } = event;
    const data = JSON.stringify(msg);
    if (msg.t === 'chat') {
      for (const [ws, c] of conns) {
        if (c.blocked.has(fromUid)) continue;
        if (room === 'global') {
          sendFrame(ws, data, false);
        } else if (room === 'guild') {
          if (!c.user.guest && guildId !== undefined && guildId !== null && c.guild === guildId) sendFrame(ws, data, false);
        } else if (region !== undefined && region !== null && c.region === region && !(c.user.guest && region !== 'village')) {
          sendFrame(ws, data, false);
        }
      }
      return;
    }
    if (msg.t === 'catchFx') {
      const presenceRegion = event.presenceRegion ?? event.region ?? msg.region;
      if (presenceRegion === 'village') return;
      const sx = event.senderX ?? msg.x;
      const sy = event.senderY ?? msg.y;
      for (const [ws, c] of conns) {
        if (c.user.uid === fromUid || c.user.guest) continue;
        if (matchesAoi(c, presenceRegion, sx, sy, event.senderGuild)) {
          sendFrame(ws, data, true);
        }
      }
      return;
    }
    // 롤링 배포(N-1) 중 plane·presenceRegion 메타가 없는 구버전 파드 중계는 비게스트·비마을 활성 연결로 폴백한다
    const legacyAoiFallback = (
      event.plane === undefined
      && event.presenceRegion === undefined
      && (msg.t === 'move' || msg.t === 'stop' || msg.t === 'typing')
    );
    if (legacyAoiFallback) {
      const isMove = msg.t === 'move';
      const volatile = isMove || msg.t === 'typing';
      for (const [ws, c] of conns) {
        if (c.user.uid === fromUid || c.user.guest) continue;
        if (c.presence !== null && c.presence.region !== 'village') {
          if (sendFrame(ws, data, volatile) && isMove) counters.outboundMoveFrames += 1;
        } else if (isMove) {
          counters.filteredMoveFrames += 1;
        }
      }
      return;
    }
    if (event.plane === 'aoi' || msg.t === 'typing' || msg.t === 'stop') {
      const isMove = msg.t === 'move';
      const volatile = isMove || msg.t === 'typing';
      for (const [ws, c] of conns) {
        if (c.user.uid === fromUid || c.user.guest) continue;
        if (matchesAoi(c, event.presenceRegion, event.senderX, event.senderY, event.senderGuild)) {
          if (sendFrame(ws, data, volatile) && isMove) counters.outboundMoveFrames += 1;
        } else if (isMove) {
          counters.filteredMoveFrames += 1;
        }
      }
      return;
    }
    const isMove = msg.t === 'move';
    for (const [ws, c] of conns) {
      if (c.user.uid === fromUid || c.user.guest) continue;
      if (sendFrame(ws, data, false) && isMove) counters.outboundMoveFrames += 1;
    }
  };

  const unsubBus = bus?.subscribe((event) => {
    if (event.sourcePodId && event.sourcePodId === podId) return;
    switch (event.t) {
      case 'relayBroadcast':
        handleRelayBroadcast(event);
        break;
      case 'evictConn':
        if (event.targetPodId === podId) closeLocalConnById(event.connId, true);
        break;
      case 'notifyUser':
        applyLocalSendTo(event.uid, event.msg);
        break;
      case 'notifyGuild':
        applyLocalSendToGuild(event.guildId, event.msg);
        break;
      case 'notifyAll':
        applyLocalSendToAll(event.msg);
        break;
      case 'setNick':
        applyLocalNick(event.uid, event.nick, true);
        break;
      case 'setFame':
        applyLocalFame(event.uid, event.fame);
        break;
      case 'setBoat':
        applyLocalBoat(event.uid, event.boat, true);
        break;
      case 'setBlocked':
        applyLocalBlocked(event.uid, event.ids);
        break;
      case 'setGuild':
        applyLocalGuild(event.uid, event.guild, event.name, true);
        break;
      case 'broadcastCatchFx':
        void applyLocalCatchFx(event.uid, event.payload);
        break;
    }
  });

  // 저장소가 재연결되면 유지 중인 연결의 슬롯·온라인·프레즌스를 다시 세운다
  const unsubBusReady = bus ? bus.onReady(() => {
    if (!bus) return;
    for (const [ws, c] of conns) {
      if (bus.registerConn) {
        const cap = c.user.guest ? maxConnectionsPerGuest : maxConnectionsPerAccount;
        void bus.registerConn(c.user.uid, { connId: c.connId, podId, connectedAtMs: c.connectedAt, guest: c.user.guest }, cap)
          .then((evicted) => {
            applyEvictedSlots(c.user.uid, evicted);
            if (conns.get(ws) !== c) {
              void bus.unregisterConn?.(c.user.uid, c.connId).catch(() => {});
            }
          })
          .catch(() => {});
      }
      if (c.user.guest) continue;
      void bus.publishOnline({ uid: c.user.uid, guest: c.user.guest, podId, updatedAtMs: Date.now() });
      if (c.presence) void bus.publishPresence(busPresenceOf(c), podId);
    }
  }) : null;

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== LIVE_PATH) { socket.destroy(); return; }
    if (isPrerenderRequest(req.headers)) { rejectUpgrade(socket, 403); return; }
    if (req.headers.origin !== opts.origin) { rejectUpgrade(socket, 403); return; }
    const proceed = () => {
      // 낡은 빌드는 연결을 받지 않는다. 브라우저는 업그레이드 응답의 상태 코드를 읽을 수 없어 연결을 연 뒤 종료 코드로 알린다.
      // 이 연결은 접속 목록, 위치, 세션 기록 어디에도 들어가지 않는다
      const query = new URL(req.url ?? '/', 'http://x').searchParams;
      if (opts.stale({
        build: query.get('build') ?? undefined,
        version: query.get('version') ?? undefined,
        apiVersion: query.get(LIVE_API_VERSION_PARAM) ?? undefined,
      })) {
        accept(req, socket, head, (ws) => { ws.close(LIVE_CLOSE_OUTDATED); });
        return;
      }
      // 인증·DB 조회 전에 파드 총량(진행 중 포함)과 동시 업그레이드 상한을 먼저 차단한다
      if (conns.size + inFlightUpgrades >= maxConnectionsPerPod) {
        counters.rejectCapPod += 1;
        reject503(socket);
        return;
      }
      if (inFlightUpgrades >= maxInFlightUpgradesPerPod) {
        counters.rejectCapInFlight += 1;
        reject503(socket);
        return;
      }
      inFlightUpgrades += 1;
      const rawRegion = query.get('region');
      const initRegion = rawRegion && /^[a-z0-9-]{1,32}$/.test(rawRegion) ? normalizeRegion(rawRegion) : null;
      void (async () => {
        let guestReserved = false;
        try {
          const user = await opts.authenticate(req);
          if (!user) { rejectUpgrade(socket, 401); return; }
          if (socket.destroyed || !socket.writable) return;
          // 게스트 상한은 admit DB 조회 전에 먼저 차단해 불필요한 조회를 막는다
          if (user.guest) {
            if (guestCount + inFlightGuests >= maxGuestConnectionsPerPod) {
              counters.rejectCapGuest += 1;
              reject503(socket);
              return;
            }
            inFlightGuests += 1;
            guestReserved = true;
          }
          if (opts.admit && !await opts.admit(user)) {
            rejectUpgrade(socket, 403);
            return;
          }
          if (socket.destroyed || !socket.writable) return;
          // 수락 확인 직후 DB/버스 조회 전에 파드 총량 상한을 한 번 더 차단한다
          if (conns.size >= maxConnectionsPerPod) {
            counters.rejectCapPod += 1;
            reject503(socket);
            return;
          }
          const effectiveInitRegion = user.guest ? (initRegion === 'village' ? 'village' : null) : initRegion;
          const [recentChat, recentLocalChat, blocked, guild, notices, busPresences] = await Promise.all([
            opts.chat.recent(user.uid, CHAT_RECENT, null),
            effectiveInitRegion !== null && opts.chat.recentLocal
              ? opts.chat.recentLocal(user.uid, effectiveInitRegion, CHAT_RECENT)
              : Promise.resolve(undefined),
            user.guest ? Promise.resolve([] as string[]) : opts.chat.blocked(user.uid),
            user.guest ? Promise.resolve(null as string | null) : opts.chat.guildOf(user.uid),
            opts.activeNotices ? opts.activeNotices() : Promise.resolve(undefined),
            !user.guest && bus ? bus.listPresence() : Promise.resolve([] as BusPresence[]),
          ]);
          const recentGuildChat = user.guest || guild === null ? null : await opts.chat.recent(user.uid, CHAT_RECENT, guild);
          if (socket.destroyed || !socket.writable) return;
          const sessionStartedAt = new Date();
          const sessionStartISO = sessionStartedAt.toISOString();
          const resumedFrom = opts.startSession
            ? await Promise.resolve(opts.startSession(user.uid, sessionStartISO, sessionStartISO)).catch((err: unknown) => {
              opts.onError?.('live:session-start', err);
              return sessionStartISO;
            })
            : sessionStartISO;
          if (socket.destroyed || !socket.writable) return;
          // 비동기 조회 중 상한에 도달한 경합을 수용 직전에 최종 차단한다
          if (conns.size >= maxConnectionsPerPod) {
            counters.rejectCapPod += 1;
            reject503(socket);
            return;
          }
          if (user.guest && guestCount >= maxGuestConnectionsPerPod) {
            counters.rejectCapGuest += 1;
            reject503(socket);
            return;
          }
          accept(req, socket, head, (ws) => {
            const cap = user.guest ? maxConnectionsPerGuest : maxConnectionsPerAccount;
            // 이 파드의 계정·게스트 연결 수 상한 — 넘으면 가장 오래된 연결을 닫고 새 연결을 받는다
            const sameUid = [...conns].filter(([, c]) => c.user.uid === user.uid);
            if (sameUid.length >= cap) {
              sameUid.sort((a, b) => a[1].connectedAt - b[1].connectedAt);
              for (const [oldWs, oldConn] of sameUid.slice(0, sameUid.length - cap + 1)) {
                if (oldConn.user.guest) counters.evictGuestCap += 1;
                else counters.evictAccountCap += 1;
                drop(oldWs, oldConn, false, false);
                oldWs.close(LIVE_CLOSE_REPLACED);
              }
            }
            const now = Date.now();
            const conn: Conn = {
              connId: randomUUID(),
              user, presence: null, region: effectiveInitRegion, idleSince: null, blocked: new Set(blocked), guild,
              connectedAt: now, admittedAt: now, admitInFlight: 0,
              sessionStartedAt: resumedFrom, lastSeen: now, windowStart: now, windowCount: 0,
              positionSavedAt: null, positionDirty: false, pending: Promise.resolve(),
            };
            addConn(ws, conn);
            opts.metrics?.onUpgradeOk();
            if (bus) {
              void bus.publishOnline({ uid: user.uid, guest: user.guest, podId, updatedAtMs: now });
              if (bus.registerConn) {
                void bus.registerConn(user.uid, { connId: conn.connId, podId, connectedAtMs: now, guest: user.guest }, cap)
                  .then((evicted) => {
                    applyEvictedSlots(user.uid, evicted);
                    if (conns.get(ws) !== conn) {
                      void bus.unregisterConn?.(user.uid, conn.connId).catch(() => {});
                    }
                  })
                  .catch(() => {});
              }
            }
            const handle = (msg: NonNullable<ReturnType<typeof parseClientMessage>>, at: number): void => {
              if (msg.t === 'move') {
                if (user.guest) return;
                const { region, x, y, dir, line, bob, look } = msg;
                const zone = msg.zone ?? null;
                conn.region = normalizeRegion(region, zone);
                const prev = conn.presence;
                conn.idleSince = idleSinceOf(prev && { spot: prev, since: conn.idleSince }, { region, x, y }, line, msg.idleMs, at);
                const idle = idleField(conn.idleSince, at);
                const nextLook = look ?? (prev?.look ? undefined : DEFAULT_LOOK);
                const prevLook = prev?.look;
                const lookChanged = nextLook !== undefined && (
                  prevLook === undefined
                  || prevLook.shirt !== nextLook.shirt
                  || prevLook.pants !== nextLook.pants
                  || prevLook.outfit !== nextLook.outfit
                  || prevLook.hat !== nextLook.hat
                  || prevLook.costume !== nextLook.costume
                  || prevLook.boatSkin !== nextLook.boatSkin
                );
                const broadcastLook = nextLook && (look !== undefined || lookChanged) ? nextLook : undefined;
                if (!prev) {
                  conn.presence = {
                    uid: user.uid, nick: user.nick, boat: user.boat, fame: user.fame,
                    region, zone, x, y, dir, line, guild: user.guild ?? null,
                    ...(bob ? { bob } : {}), ...(nextLook ? { look: nextLook } : {}),
                  };
                  broadcastRoster(ws, user, { t: 'join', presence: { ...conn.presence, ...idle } });
                } else {
                  const stayingInVillage = prev.region === 'village' && region === 'village';
                  const isRosterTransition = (
                    prev.region !== region
                    || (prev.zone ?? null) !== zone
                    || lookChanged
                    || Boolean(prev.line) !== Boolean(line)
                  );
                  Object.assign(prev, { region, zone, x, y, dir, line, bob, ...(broadcastLook ? { look: broadcastLook } : {}) });
                  if (!stayingInVillage) {
                    const moveMsg: ServerMessage = {
                      t: 'move', uid: user.uid, region, zone, x, y, dir, line, ...idle,
                      ...(bob ? { bob } : {}), ...(broadcastLook ? { look: broadcastLook } : {}),
                    };
                    if (isRosterTransition) {
                      broadcastRoster(ws, user, moveMsg);
                    } else {
                      broadcastAoi(
                        ws,
                        { uid: user.uid, guest: false, presenceRegion: region, x, y, guild: conn.guild },
                        moveMsg,
                        true,
                      );
                    }
                  }
                }
                if (bus) void bus.publishPresence(busPresenceOf(conn), podId);
                conn.positionDirty = true;
                if (conn.positionSavedAt === null || at - conn.positionSavedAt >= positionSaveMs) savePosition(conn, at);
              } else if (msg.t === 'region') {
                const nextRegion = normalizeRegion(msg.region);
                if (user.guest && nextRegion !== 'village') return;
                conn.region = nextRegion;
                if (nextRegion !== null && opts.chat.recentLocal) {
                  opts.chat.recentLocal(user.uid, nextRegion, CHAT_RECENT).then((lines) => {
                    if (ws.readyState === WebSocket.OPEN && conn.region === nextRegion) {
                      send(ws, { t: 'localHistory', region: nextRegion, lines });
                    }
                  }).catch((err: unknown) => {
                    console.error('[live] local history failed', err);
                    opts.onError?.('live:local-history', err);
                  });
                } else if (nextRegion !== null) {
                  send(ws, { t: 'localHistory', region: nextRegion, lines: [] });
                }
              } else if (msg.t === 'stop') {
                if (user.guest || !conn.presence) return;
                broadcastAoi(
                  ws,
                  { uid: user.uid, guest: false, presenceRegion: conn.presence.region, x: conn.presence.x, y: conn.presence.y, guild: conn.guild },
                  { t: 'stop', uid: user.uid },
                  false,
                );
              } else if (msg.t === 'chat') {
                onChat(ws, conn, msg.text, msg.room);
              } else if (msg.t === 'typing') {
                if (user.guest || !conn.presence) return;
                // 입력 중 표시 — 저장하지 않는다
                broadcastAoi(
                  ws,
                  { uid: user.uid, guest: false, presenceRegion: conn.presence.region, x: conn.presence.x, y: conn.presence.y, guild: conn.guild },
                  { t: 'typing', uid: user.uid, on: msg.on },
                  true,
                );
              }
            };
            ws.on('message', (data, isBinary) => {
              const at = Date.now();
              if (at - conn.windowStart >= 1000) { conn.windowStart = at; conn.windowCount = 0; }
              if (++conn.windowCount > LIVE_MAX_PER_SEC) { ws.close(CLOSE_POLICY); return; }
              conn.lastSeen = at;
              if (isBinary) return;
              const msg = parseClientMessage(data.toString());
              if (!msg || msg.t === 'ping') return;
              if (!opts.admit) { handle(msg, at); return; }
              if (admitCacheMs > 0 && at - conn.admittedAt < admitCacheMs && conn.admitInFlight === 0) {
                handle(msg, at);
                return;
              }
              // 수락 확인은 비동기라 같은 연결의 메시지가 순서를 바꾸지 않도록 한 줄로 잇는다
              conn.admitInFlight += 1;
              conn.pending = conn.pending.then(async () => {
                if (ws.readyState !== WebSocket.OPEN) return;
                const checkAt = Date.now();
                if (!(admitCacheMs > 0 && checkAt - conn.admittedAt < admitCacheMs)) {
                  if (!await opts.admit?.(user)) { ws.close(CLOSE_POLICY, 'consent-required'); return; }
                  conn.admittedAt = checkAt;
                }
                handle(msg, at);
              }).catch((err: unknown) => {
                console.error('[live] message admit failed', err);
                opts.onError?.('live:message-admit', err);
                ws.close(CLOSE_ERROR);
              }).finally(() => {
                conn.admitInFlight = Math.max(0, conn.admitInFlight - 1);
              });
            });
            ws.on('close', (code) => {
              drop(ws, conn);
              reportClose(ws, code);
            });
            const sentAt = Date.now();
            let others: Presence[] = [];
            if (!user.guest) {
              const otherMap = new Map<string, Presence>();
              for (const p of busPresences) {
                if (p.uid === user.uid) continue;
                const { idleSince, ...presence } = p;
                otherMap.set(p.uid, idleSince === undefined ? presence : { ...presence, ...idleField(idleSince, sentAt) });
              }
              for (const c of conns.values()) {
                if (c !== conn && c.user.uid !== user.uid && c.presence && !c.user.guest) {
                  otherMap.set(c.user.uid, { ...c.presence, ...idleField(c.idleSince, sentAt) });
                }
              }
              others = [...otherMap.values()];
            }
            send(ws, {
              t: 'hello',
              you: user.uid,
              others,
              recentChat,
              schoolDay: gameDayOf(new Date(sentAt).toISOString()),
              globalCooldownExempt: Boolean(user.staff),
              ...(recentLocalChat !== undefined ? { recentLocalChat } : {}),
              ...(recentGuildChat ? { recentGuildChat } : {}),
              ...(notices !== undefined ? { notices } : {}),
            });
          });
        } catch (err: unknown) {
          console.error('[live] upgrade authentication or chat load failed', err);
          opts.onError?.('live:upgrade-auth', err);
          rejectUpgrade(socket, 500);
        } finally {
          if (guestReserved) inFlightGuests = Math.max(0, inFlightGuests - 1);
          inFlightUpgrades = Math.max(0, inFlightUpgrades - 1);
        }
      })();
    };
    if (opts.gate) {
      opts.gate(req).then((status) => {
        if (status !== null) { rejectUpgrade(socket, status); return; }
        proceed();
      }).catch((err: unknown) => {
        console.error('[live] upgrade gate failed', err);
        opts.onError?.('live:upgrade-gate', err);
        rejectUpgrade(socket, 500);
      });
      return;
    }
    proceed();
  });

  // 서버 ping은 프록시가 유휴 연결을 끊지 않게 한다. 클라이언트 ping이 끊긴 연결은 정리한다.
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [ws, c] of conns) {
      if (now - c.lastSeen > idleMs) {
        idleTimedOut.add(ws);
        ws.terminate();
      } else {
        ws.ping();
      }
    }
    for (const [uid, times] of chatTimes) if (now - (times.at(-1) ?? 0) >= CHAT_RATE_WINDOW_MS) chatTimes.delete(uid);
    for (const [uid, at] of lastGlobalAt) if (now - at >= GLOBAL_CHAT_COOLDOWN_MS) lastGlobalAt.delete(uid);
  }, opts.sweepMs ?? LIVE_PING_MS);
  timer.unref();
  const sessionTimer = setInterval(() => {
    if (!opts.touchSession && !bus?.touchConnSlots) return;
    const nowISO = new Date().toISOString();
    const seen = new Set<string>();
    for (const c of conns.values()) {
      if (seen.has(c.user.uid)) continue;
      seen.add(c.user.uid);
      opts.touchSession?.(c.user.uid, c.sessionStartedAt, nowISO);
      if (bus?.touchConnSlots) void bus.touchConnSlots(c.user.uid).catch(() => {});
    }
  }, 60_000);
  sessionTimer.unref();
  // 하루 경계(KST 06:00)에 연결된 모든 클라이언트에 새 어군 날짜를 보낸다. 다중 파드는 각자 자기 연결에 보낸다
  let schoolDayTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleSchoolDay = (): void => {
    const now = Date.now();
    const nextBoundary = Date.parse(gameDayStartISO(new Date(now).toISOString())) + DAY_MS;
    schoolDayTimer = setTimeout(() => {
      applyLocalSendToAll({ t: 'schoolDay', day: gameDayOf(new Date().toISOString()) });
      scheduleSchoolDay();
    }, Math.max(0, nextBoundary - now));
    schoolDayTimer.unref();
  };
  scheduleSchoolDay();

  return {
    presenceOf(uid) {
      // 연결이 여럿이면 위치를 보낸 연결의 프레즌스를 돌려준다
      for (const c of conns.values()) {
        if (c.user.uid !== uid) continue;
        if (c.user.guest) return null;
        if (c.presence) return c.presence;
      }
      return null;
    },
    isOnline(uid) {
      for (const c of conns.values()) if (c.user.uid === uid) return true;
      return false;
    },
    online() {
      // 계정 하나에 한 번 — 위치를 보낸 연결을 우선하고, 없으면 가장 최근 연결을 쓴다
      const byUid = new Map<string, Conn>();
      for (const c of conns.values()) {
        const kept = byUid.get(c.user.uid);
        if (!kept) { byUid.set(c.user.uid, c); continue; }
        if (kept.presence === null && c.presence !== null) { byUid.set(c.user.uid, c); continue; }
        if ((kept.presence === null) === (c.presence === null) && c.connectedAt > kept.connectedAt) byUid.set(c.user.uid, c);
      }
      return [...byUid.values()].map(c => ({
        uid: c.user.uid, nick: c.user.nick, region: c.presence?.region ?? null, zone: c.presence?.zone ?? null,
        connectedAt: new Date(c.connectedAt).toISOString(), guest: c.user.guest,
      }));
    },
    connections() {
      return conns.size;
    },
    stats() {
      const connectionsByRegion: Record<string, number> = {};
      for (const c of conns.values()) {
        const key = c.presence?.region ?? c.region ?? 'unknown';
        connectionsByRegion[key] = (connectionsByRegion[key] ?? 0) + 1;
      }
      return {
        connectionsTotal: conns.size,
        connectionsGuest: guestCount,
        connectionsMember: Math.max(0, conns.size - guestCount),
        inFlightUpgrades,
        connectionsByRegion,
        ...counters,
      };
    },
    setBlocked(uid, ids) {
      applyLocalBlocked(uid, ids);
    },
    setGuild(uid, guild, name) {
      applyLocalGuild(uid, guild, name);
    },
    setNick(uid, nick) {
      applyLocalNick(uid, nick);
    },
    setFame(uid, fame) {
      applyLocalFame(uid, fame);
    },
    setBoat(uid, boat) {
      applyLocalBoat(uid, boat);
    },
    broadcastCatchFx(uid, payload) {
      void applyLocalCatchFx(uid, payload);
    },
    sendTo(uid, msg) {
      applyLocalSendTo(uid, msg);
    },
    sendToGuild(guildId, msg) {
      applyLocalSendToGuild(guildId, msg);
    },
    sendToAll(msg) {
      applyLocalSendToAll(msg);
    },
    close() {
      unsubBus?.();
      unsubBusReady?.();
      clearInterval(timer);
      clearInterval(sessionTimer);
      if (schoolDayTimer) clearTimeout(schoolDayTimer);
      // 닫기 응답을 기다리지 않고 지금 기록하고, 계정마다 남은 파드에 떠남을 알린 뒤 정리한다
      const closing = [...conns];
      conns.clear();
      guestCount = 0;
      const releases: Promise<void>[] = [];
      for (const [ws, c] of closing) {
        recordEnd(c);
        ws.close(LIVE_CLOSE_RESTART);
        if (bus?.unregisterConn) {
          releases.push(bus.unregisterConn(c.user.uid, c.connId).catch(() => {}));
        }
      }
      const released = new Set<string>();
      for (const [ws, c] of closing) {
        if (released.has(c.user.uid)) continue;
        released.add(c.user.uid);
        releases.push(releaseIfLast(ws, c, true, true, false));
      }
      return Promise.allSettled(releases).then(() => undefined);
    },
  };
}

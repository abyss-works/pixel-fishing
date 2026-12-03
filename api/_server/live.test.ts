// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { connect as tcpConnect } from 'node:net';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { attachLive, embeddedLiveEnabled, parsePositiveIntEnv } from './live.js';
import type { LiveOptions, LiveServer } from './live.js';
import { evaluateClientCompatibility } from './clientBuild.js';
import { InProcessLiveBus } from './realtimeBus.js';
import { createSharedCooldown, createSharedSlidingRateLimiter } from './rateLimit.js';
import {
  CHAT_RATE_MAX, CHAT_RECENT, GLOBAL_CHAT_COOLDOWN_MS,
  LIVE_CLOSE_OUTDATED, LIVE_CLOSE_REPLACED, LIVE_CLOSE_RESTART,
  LIVE_MAX_CONNECTIONS_PER_ACCOUNT, LIVE_MAX_CONNECTIONS_PER_GUEST, LIVE_MAX_PER_SEC, LIVE_PATH,
  MAX_NOTICES,
} from '../../src/game/rules/live.js';
import type { ChatLine, ChatRoom, NoticeItem, ServerMessage } from '../../src/game/rules/live.js';

const ORIGIN = 'https://game.test';
// 시험 서버가 받아들이는 클라이언트 빌드 식별자
const BUILD = 'test-build';
let cleanup: (() => Promise<void>) | null = null;

afterEach(async () => { await cleanup?.(); cleanup = null; });

// 이 개발 환경(Windows)의 소켓 바인드가 가끔 EFAULT로 실패하고, 실패는 짧게 몰려 온다.
// 그 오류만 간격을 늘려 가며 여섯 번까지 다시 연다
async function listen(server: Server): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 100 * attempt));
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
      });
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EFAULT' || attempt >= 6) throw e;
    }
  }
}

// 쿠키 값을 사용자 id로 쓰는 시험용 인증. 닉네임은 n-<id>, 배는 2다. 쿠키가 guest:로 시작하면 게스트다
// 채팅 저장소는 메모리 대역이다. restricted에 넣은 계정은 제재된 계정, blocks는 계정별 차단 목록이다
// guilds는 계정별 소속 길드, guildLines는 길드별 채팅이다. 메시지 id는 두 방이 함께 센다
interface ChatFake {
  lines: ChatLine[]; localLines: Map<string, ChatLine[]>; restricted: Set<string>; blocks: Map<string, string[]>;
  guilds: Map<string, string>; guildLines: Map<string, ChatLine[]>;
}

/** 기록된 접속 세션 — 시각은 ISO 문자열이다 */
interface SessionRecord { uid: string; startedAt: string; endedAt: string }

async function start(extra: Partial<LiveOptions> = {}): Promise<{ url: string; urlFor: (build: string | null, extraQuery?: Record<string, string>) => string; live: LiveServer; chat: ChatFake; sessions: SessionRecord[] }> {
  const server = createServer();
  const chat: ChatFake = { lines: [], localLines: new Map(), restricted: new Set(), blocks: new Map(), guilds: new Map(), guildLines: new Map() };
  let seq = 0;
  const sessions: SessionRecord[] = [];
  const live = attachLive(server, {
    origin: ORIGIN,
    stale: ({ build }) => build !== BUILD,
    authenticate: async (req) => {
      const cookie = req.headers.cookie;
      if (!cookie) return null;
      const guest = cookie.startsWith('guest:');
      const uid = guest ? cookie.slice('guest:'.length) : cookie;
      return { uid, nick: `n-${uid}`, boat: 2, fame: 100, guest };
    },
    chat: {
      save: async (user, text, guild, room: ChatRoom = 'local', region: string | null = null) => {
        if (chat.restricted.has(user.uid)) return { ok: false, code: 'chat-restricted' };
        if (room === 'guild' && (!guild || chat.guilds.get(user.uid) !== guild)) return { ok: false, code: 'chat-no-guild' };
        const line = { id: ++seq, uid: user.uid, nick: user.nick, text, at: '2030-01-01T00:00:00.000Z' };
        if (room === 'global') chat.lines.push(line);
        else if (room === 'guild' && guild) chat.guildLines.set(guild, [...chat.guildLines.get(guild) ?? [], line]);
        else if (room === 'local' && region) chat.localLines.set(region, [...chat.localLines.get(region) ?? [], line]);
        return { ok: true, line, room, region, guild };
      },
      recent: async (uid, _limit, guild) => (guild === null ? chat.lines : chat.guildLines.get(guild) ?? [])
        .filter(l => !(chat.blocks.get(uid) ?? []).includes(l.uid)).slice(-CHAT_RECENT),
      recentLocal: async (uid, region) => (chat.localLines.get(region) ?? [])
        .filter(l => !(chat.blocks.get(uid) ?? []).includes(l.uid)).slice(-CHAT_RECENT),
      blocked: async (uid) => chat.blocks.get(uid) ?? [],
      guildOf: async (uid) => chat.guilds.get(uid) ?? null,
    },
    recordSession: (uid, startedAt, endedAt) => { sessions.push({ uid, startedAt, endedAt }); },
    savePosition: () => {},
    ...extra,
  });
  await listen(server);
  cleanup = async () => { await live.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); };
  const base = `ws://127.0.0.1:${(server.address() as AddressInfo).port}${LIVE_PATH}`;
  const urlFor = (build: string | null, extraQuery: Record<string, string> = {}) => {
    if (build === null) return base;
    const qs = new URLSearchParams({ build, version: '0.0.0', ...extraQuery });
    return `${base}?${qs}`;
  };
  return { url: urlFor(BUILD), urlFor, live, chat, sessions };
}

interface Client { ws: WebSocket; messages: ServerMessage[]; next: () => Promise<ServerMessage>; closed: Promise<number> }

function connect(url: string, uid: string | null, origin = ORIGIN): Client {
  const ws = new WebSocket(url, { headers: { origin, ...(uid ? { cookie: uid } : {}) } });
  const messages: ServerMessage[] = [];
  const waiters: ((m: ServerMessage) => void)[] = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString()) as ServerMessage;
    const w = waiters.shift();
    if (w) w(m); else messages.push(m);
  });
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
  ws.on('error', () => {});
  const next = () => new Promise<ServerMessage>((resolve) => {
    const m = messages.shift();
    if (m) resolve(m); else waiters.push(resolve);
  });
  return { ws, messages, next, closed };
}

const rejectedWithHeaders = (
  url: string,
  uid: string | null,
  origin = ORIGIN,
  extraHeaders: Record<string, string> = {},
) => new Promise<{ status: number; headers: Record<string, string | string[] | undefined> }>((resolve) => {
  const ws = new WebSocket(url, { headers: { origin, ...(uid ? { cookie: uid } : {}), ...extraHeaders } });
  ws.on('unexpected-response', (_req, res) => {
    resolve({ status: res.statusCode ?? 0, headers: res.headers });
  });
  ws.on('error', () => {});
});

const rejected = (
  url: string,
  uid: string | null,
  origin = ORIGIN,
  extraHeaders: Record<string, string> = {},
) => rejectedWithHeaders(url, uid, origin, extraHeaders).then(r => r.status);

describe('embeddedLiveEnabled', () => {
  it('명시 true만 켜고 배포 환경에서 값이 없으면 끈다', () => {
    expect(embeddedLiveEnabled({ ENABLE_EMBEDDED_LIVE: 'true' })).toBe(true);
    expect(embeddedLiveEnabled({ ENABLE_EMBEDDED_LIVE: 'false' })).toBe(false);
    expect(embeddedLiveEnabled({ DEPLOY_ENV: 'preview' })).toBe(false);
    expect(embeddedLiveEnabled({ DEPLOY_ENV: 'production' })).toBe(false);
    expect(embeddedLiveEnabled({ DEPLOY_ENV: 'local' })).toBe(true);
    expect(embeddedLiveEnabled({})).toBe(true);
  });
});

describe('실시간 채널 서버', () => {
  it('세션이 없으면 401, Origin이 다르면 403으로 거부한다', async () => {
    const { url } = await start();
    expect(await rejected(url, null)).toBe(401);
    expect(await rejected(url, 'u1', 'https://evil.test')).toBe(403);
  });

  it('진입 게이트(gate)가 401·403을 돌려주면 인증 전에 업그레이드를 거부하고, null이면 통과시킨다', async () => {
    const authenticate = vi.fn(async (req) => {
      const uid = req.headers.cookie;
      return uid ? { uid, nick: `n-${uid}`, boat: 2, fame: 100, guest: false } : null;
    });
    const { url, live } = await start({
      authenticate,
      gate: async (req) => {
        if (req.headers.cookie === 'no-admin') return 401;
        if (req.headers.cookie === 'non-admin') return 403;
        return null;
      },
    });
    expect(await rejected(url, 'no-admin')).toBe(401);
    expect(await rejected(url, 'non-admin')).toBe(403);
    expect(authenticate).not.toHaveBeenCalled();

    const ok = connect(url, 'u1');
    await ok.next();
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(live.online().map(o => o.uid)).toEqual(['u1']);
  });

  it('접속을 허용하지 않는 계정은 403으로 거부하고 허용하는 계정은 받는다', async () => {
    const { url, live } = await start({ admit: async (user) => user.uid !== 'held' });
    expect(await rejected(url, 'held')).toBe(403);
    expect(live.online()).toEqual([]);
    const ok = connect(url, 'u1');
    await ok.next();
    expect(live.online().map(o => o.uid)).toEqual(['u1']);
  });

  it('연결한 뒤 접속을 허용하지 않게 된 계정은 쓰기 메시지를 거부당하고 정책 위반 코드로 닫힌다', async () => {
    let held = false;
    const { url, live, chat } = await start({ admit: async () => !held });
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next();
    await b.next();
    a.ws.send(JSON.stringify({ t: 'chat', text: '첫 말', room: 'global' }));
    expect((await b.next()).t).toBe('chat');
    held = true;
    a.ws.send(JSON.stringify({ t: 'chat', text: '막힌 말', room: 'global' }));
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 1, y: 2, dir: 0, line: false }));
    expect(await a.closed).toBe(1008);
    expect(chat.lines.map(l => l.text)).toEqual(['첫 말']);
    // 클라이언트의 닫힘 확인과 서버의 연결 정리는 순서가 정해져 있지 않다 — 정리가 끝나기를 기다린다
    await vi.waitFor(() => expect(live.online().map(o => o.uid)).toEqual(['u2']));
    expect(b.messages.filter(m => m.t === 'chat' || m.t === 'move' || m.t === 'join')).toEqual([]);
  });

  it('클라이언트 빌드가 서버와 다르면 연결을 받지 않고 낡은 빌드 코드로 닫는다', async () => {
    const { urlFor, live, sessions } = await start();
    const ok = connect(urlFor(BUILD), 'u1');
    await ok.next();
    const old = connect(urlFor('old-build'), 'u2');
    expect(await old.closed).toBe(LIVE_CLOSE_OUTDATED);
    // 받지 않았으므로 hello도 접속 목록도 세션 기록도 없고, 다른 연결에는 아무것도 가지 않는다
    expect(old.messages).toEqual([]);
    expect(live.online().map(o => o.uid)).toEqual(['u1']);
    expect(sessions).toEqual([]);
    expect(ok.messages).toEqual([]);
  });

  it('낡은 빌드 연결이 잘못된 프레임을 보내도 서버는 죽지 않고 그 연결만 끊는다', async () => {
    const { url } = await start();
    const { port } = new URL(url);
    const request = ['GET /api/live?build=old HTTP/1.1', 'Host: x', `Origin: ${ORIGIN}`, 'Upgrade: websocket',
      'Connection: Upgrade', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13', '', ''].join('\r\n');
    // RSV1 비트가 켜진 프레임 — 수신기가 프로토콜 오류를 낸다
    const bad = Buffer.from([0xc1, 0x01, 0x41]);
    const ended = new Promise<void>((resolve) => {
      const s = tcpConnect(Number(port), '127.0.0.1', () => { s.write(Buffer.concat([Buffer.from(request), bad])); });
      s.on('data', () => {});
      s.on('error', () => resolve());
      s.on('close', () => resolve());
    });
    await ended;
    // 서버가 살아 있고 새 연결을 받는다
    const ok = connect(url, 'u1');
    expect((await ok.next()).t).toBe('hello');
  });

  it('빌드 식별자를 보내지 않은 연결도 낡은 빌드로 본다', async () => {
    const { urlFor } = await start();
    const old = connect(urlFor(null), 'u1');
    expect(await old.closed).toBe(LIVE_CLOSE_OUTDATED);
    expect(old.messages).toEqual([]);
  });

  it('빌드 검사는 인증보다 먼저다 — 세션이 없는 낡은 빌드도 낡은 빌드 코드로 닫힌다', async () => {
    const { urlFor } = await start();
    const old = connect(urlFor('old-build'), null);
    expect(await old.closed).toBe(LIVE_CLOSE_OUTDATED);
  });

  it('연결하면 hello에 자기 id를 받는다', async () => {
    const { url } = await start();
    const a = connect(url, 'u1');
    expect(await a.next()).toEqual({ t: 'hello', you: 'u1', others: [], recentChat: [], schoolDay: expect.any(String), globalCooldownExempt: false });
  });

  it('hello에 현재 어군 날짜를 싣고, KST 06:00 경계마다 전체 연결에 새 날짜를 보낸다', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2030-03-04T20:59:30.000Z')); // KST 2030-03-05 05:59:30 — 게임 날짜 2030-03-04
      const { url } = await start({ sweepMs: 2 * 86_400_000, idleMs: 2 * 86_400_000 });
      const a = connect(url, 'u1');
      const g = connect(url, 'guest:g1');
      expect(await a.next()).toMatchObject({ t: 'hello', schoolDay: '2030-03-04' });
      expect(await g.next()).toMatchObject({ t: 'hello', schoolDay: '2030-03-04' });

      vi.advanceTimersByTime(30_000);
      expect(await a.next()).toEqual({ t: 'schoolDay', day: '2030-03-05' });
      expect(await g.next()).toEqual({ t: 'schoolDay', day: '2030-03-05' });

      // 다음 경계 타이머를 다시 걸어 하루 뒤에도 보낸다
      vi.advanceTimersByTime(86_400_000);
      expect(await a.next()).toEqual({ t: 'schoolDay', day: '2030-03-06' });

      // 경계 뒤 새 연결은 hello에 새 날짜를 싣는다
      const b = connect(url, 'u2');
      expect(await b.next()).toMatchObject({ t: 'hello', schoolDay: '2030-03-06' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('첫 위치는 join, 이후 위치는 move로 보낸 사람을 뺀 연결에 전달하고, 형식이 틀린 메시지는 무시한다', async () => {
    const { url } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 1, dir: 0, line: false }));
    expect((await a.next()).t).toBe('join');
    a.ws.send('{"t":"move","x":"bad"}');
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 3, y: 4, dir: 1, line: false }));
    expect(await b.next()).toEqual({ t: 'join', presence: { uid: 'u1', nick: 'n-u1', boat: 2, fame: 100, region: 'sea', zone: null, x: 3, y: 4, dir: 1, line: false, look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null }, guild: null } });
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 5, y: 4, dir: 1, line: true }));
    expect(await b.next()).toEqual({ t: 'move', uid: 'u1', region: 'sea', zone: null, x: 5, y: 4, dir: 1, line: true });
    a.ws.send('{"t":"stop"}');
    expect(await b.next()).toEqual({ t: 'stop', uid: 'u1' });
    expect(a.messages).toEqual([]);
  });

  it('방치 시간은 첫 결과 경과가 실린 move부터 센다. 줄을 거두거나 위치가 바뀌면 지우고, join과 hello에도 싣는다', async () => {
    const { url } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 1, dir: 0, line: false }));
    await a.next();
    const at = (x: number, line: boolean, idleMs?: number) =>
      JSON.stringify({ t: 'move', region: 'sea', x, y: 4, dir: 1, line, ...(idleMs === undefined ? {} : { idleMs }) });
    a.ws.send(at(3, false));
    expect(await b.next()).not.toHaveProperty('presence.idleMs');
    a.ws.send(at(3, true)); // 던졌지만 첫 결과 전
    expect(await b.next()).not.toHaveProperty('idleMs');
    a.ws.send(at(3, true, 5000)); // 첫 결과가 5초 전에 나왔다
    const first = await b.next() as { idleMs: number };
    expect(first.idleMs).toBeGreaterThanOrEqual(5000);
    expect(first.idleMs).toBeLessThan(6000);
    await new Promise(r => setTimeout(r, 120));
    a.ws.send(at(3, true, 0)); // 같은 던짐에서 다시 보내도 처음 시각을 유지한다
    const kept = await b.next() as { idleMs: number };
    expect(kept.idleMs).toBeGreaterThanOrEqual(5100);
    const c = connect(url, 'u3');
    const hello = await c.next() as Extract<ServerMessage, { t: 'hello' }>;
    const u1Other = hello.others.find(o => o.uid === 'u1');
    expect(u1Other?.idleMs).toBeGreaterThanOrEqual(5100);
    expect(u1Other?.idleMs).toBeLessThan(7000);
    a.ws.send(at(3, false)); // 줄을 거두면 지운다
    expect(await b.next()).not.toHaveProperty('idleMs');
    a.ws.send(at(3, true)); // 다시 던진 뒤 첫 결과 전에는 세지 않는다
    expect(await b.next()).not.toHaveProperty('idleMs');
    a.ws.send(at(3, true, 1000));
    expect((await b.next() as { idleMs: number }).idleMs).toBeGreaterThanOrEqual(1000);
    a.ws.send(at(4, true)); // 위치가 바뀌면 지운다
    expect(await b.next()).not.toHaveProperty('idleMs');
  });

  it('외형은 검사해 전하고, 외형이 없는 move는 직전 외형을 유지한다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 1, dir: 0, line: false }));
    await a.next();
    const look = { shirt: 2, pants: 7, outfit: 'vest', hat: 'cap-red', costume: null, boatSkin: null };
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 1, dir: 1, line: false, look }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', look } });
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 2, y: 1, dir: 1, line: false }));
    expect(await b.next()).toEqual({ t: 'move', uid: 'u1', region: 'sea', zone: null, x: 2, y: 1, dir: 1, line: false });
    expect(live.presenceOf('u1')?.look).toEqual(look);
    const withBoatSkin = { ...look, boatSkin: 'angler-raft' };
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 2, y: 1, dir: 1, line: false, look: withBoatSkin }));
    expect(await b.next()).toMatchObject({ t: 'move', look: withBoatSkin });
    expect(live.presenceOf('u1')?.look).toEqual(withBoatSkin);
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 2, y: 1, dir: 1, line: false, look: { shirt: 99, pants: 99, outfit: 'nope', hat: 'nope', boatSkin: 'nope' } }));
    expect(await b.next()).toMatchObject({ t: 'move', look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null } });
    expect(live.presenceOf('u1')?.look).toEqual({ shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null });
  });

  it('나중에 연결한 사람은 hello로 위치를 보낸 사람만 받고, 끊기면 leave가 간다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const quiet = connect(url, 'u3');
    await a.next(); await quiet.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'deep', x: 1, y: 2, dir: 0, line: false }));
    expect((await quiet.next()).t).toBe('join');
    expect(live.presenceOf('u1')).toMatchObject({ region: 'deep', x: 1, y: 2 });
    expect(live.presenceOf('u3')).toBeNull();
    const b = connect(url, 'u2');
    expect(await b.next()).toEqual({ t: 'hello', you: 'u2', recentChat: [], schoolDay: expect.any(String), globalCooldownExempt: false,
      others: [{ uid: 'u1', nick: 'n-u1', boat: 2, fame: 100, region: 'deep', zone: null, x: 1, y: 2, dir: 0, line: false, look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null }, guild: null }] });
    a.ws.close();
    expect(await b.next()).toEqual({ t: 'leave', uid: 'u1' });
  });

  it('같은 계정으로 다시 연결해도 이전 연결을 닫지 않고, 접속자 목록에는 계정이 하나만 보인다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 0, y: 0, dir: 0, line: false }));
    expect((await b.next()).t).toBe('join');
    const a2 = connect(url, 'u1');
    await a2.next();
    // 두 연결이 함께 살아 있고, u2는 떠남 알림을 받지 않는다
    expect(a.ws.readyState).toBe(WebSocket.OPEN);
    expect(live.online().map(o => o.uid).sort()).toEqual(['u1', 'u2']);
    // 계정 목록은 하나로 세고, 연결 수는 연결마다 센다
    expect(live.connections()).toBe(3);
    await new Promise(r => setTimeout(r, 30));
    expect(b.messages).toEqual([]);
    // 연결 하나가 끊겨도 남은 연결이 위치를 계속 유지한다
    a.ws.close();
    await new Promise(r => setTimeout(r, 30));
    expect(b.messages).toEqual([]);
    expect(live.online().map(o => o.uid).sort()).toEqual(['u1', 'u2']);
    a2.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 1, dir: 0, line: false }));
    expect((await b.next()).t).toBe('join');
    // 마지막 연결이 끊기면 그때 떠남을 한 번 알린다
    a2.ws.close();
    expect(await b.next()).toEqual({ t: 'leave', uid: 'u1' });
  });

  it('계정당 연결 수 상한을 넘으면 가장 오래된 연결을 교체 코드로 닫고 새 연결을 받는다', async () => {
    const { url, live } = await start();
    const conns: Client[] = [];
    for (let i = 0; i < LIVE_MAX_CONNECTIONS_PER_ACCOUNT; i++) {
      const c = connect(url, 'u1');
      await c.next();
      conns.push(c);
    }
    expect(live.online().map(o => o.uid)).toEqual(['u1']);
    const extra = connect(url, 'u1');
    await extra.next();
    expect(await conns[0].closed).toBe(LIVE_CLOSE_REPLACED);
    // 남은 연결과 새 연결은 그대로 살아 있다
    for (const c of conns.slice(1)) expect(c.ws.readyState).toBe(WebSocket.OPEN);
    expect(live.online().map(o => o.uid)).toEqual(['u1']);
  });

  it('초당 상한을 넘게 보내면 연결을 끊는다', async () => {
    const { url } = await start();
    const a = connect(url, 'u1');
    await a.next();
    // 상한의 세 배를 보낸다 — 부하로 처리가 느려져 1초 창이 넘어가도 한 창 안에서 상한을 넘는다
    for (let i = 0; i < LIVE_MAX_PER_SEC * 3; i++) a.ws.send('{"t":"ping"}');
    expect(await a.closed).toBe(1008);
  });

  it('무응답 시간이 지나면 연결을 정리한다', async () => {
    const { url } = await start({ sweepMs: 20, idleMs: 60 });
    const a = connect(url, 'u1');
    await a.next();
    expect(await a.closed).toBe(1006);
  });

  it('close는 열린 연결을 재시작 코드로 닫는다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    await a.next();
    await live.close();
    expect(await a.closed).toBe(LIVE_CLOSE_RESTART);
  });
});

describe('실시간 채널 접속 목록과 세션 기록', () => {
  const until = async (ok: () => boolean) => { while (!ok()) await new Promise(r => setTimeout(r, 5)); };
  const isoOrdered = (s: SessionRecord) => Date.parse(s.startedAt) <= Date.parse(s.endedAt);

  it('online은 위치를 보내기 전의 연결도 지역·해역 없이 싣고, 위치를 보내면 지역과 해역을 싣는다', async () => {
    const { url, live } = await start();
    const before = Date.now();
    // online은 연결한 순서다. 인증은 비동기라 동시에 열면 순서가 바뀔 수 있어 차례로 연다
    const a = connect(url, 'u1');
    await a.next();
    const g = connect(url, 'guest:g1');
    await g.next();
    expect(live.online()).toEqual([
      { uid: 'u1', nick: 'n-u1', region: null, zone: null, connectedAt: expect.any(String), guest: false },
      { uid: 'g1', nick: 'n-g1', region: null, zone: null, connectedAt: expect.any(String), guest: true },
    ]);
    expect(Date.parse(live.online()[0].connectedAt)).toBeGreaterThanOrEqual(before - 1);
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', zone: 'pacific', x: 3, y: 4, dir: 1, line: false }));
    await until(() => live.online()[0].region !== null);
    expect(live.online()[0]).toMatchObject({ uid: 'u1', region: 'sea', zone: 'pacific' });
    a.ws.close();
    await until(() => live.online().length === 1);
    expect(live.online().map(o => o.uid)).toEqual(['g1']);
  });

  it('연결이 끝나면 연결 시각부터 끝난 시각까지를 세션 하나로 기록한다', async () => {
    const { url, sessions } = await start();
    const a = connect(url, 'u1');
    await a.next();
    expect(sessions).toEqual([]);
    a.ws.close();
    await until(() => sessions.length === 1);
    expect(sessions[0].uid).toBe('u1');
    expect(isoOrdered(sessions[0])).toBe(true);
  });

  it('연결 시작을 세션으로 남기고, 이어받은 세션 시작 시각으로 끝낸다', async () => {
    const starts: string[] = [];
    const ends: { uid: string; startedAt: string; endedAt: string }[] = [];
    const { url } = await start({
      startSession: (uid) => { starts.push(uid); return '2030-01-01T00:00:00.000Z'; },
      recordSession: (uid, startedAt, endedAt) => { ends.push({ uid, startedAt, endedAt }); },
    });
    const a = connect(url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 1, y: 2, dir: 0, line: false }));
    a.ws.close();
    await a.closed;
    expect(starts).toEqual(['u1']);
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ uid: 'u1', startedAt: '2030-01-01T00:00:00.000Z' });
  });

  it('연결 수 상한으로 닫힌 연결과 무응답으로 정리된 연결도 세션으로 기록한다', async () => {
    const { url, sessions } = await start({ sweepMs: 20, idleMs: 60 });
    const oldest = connect(url, 'u1');
    await oldest.next();
    // 상한까지 채워 다음 연결이 가장 오래된 연결을 닫게 한다
    for (let i = 1; i < LIVE_MAX_CONNECTIONS_PER_ACCOUNT; i++) {
      const c = connect(url, 'u1');
      await c.next();
    }
    const extra = connect(url, 'u1');
    await extra.next();
    expect(await oldest.closed).toBe(LIVE_CLOSE_REPLACED);
    await until(() => sessions.some(s => s.uid === 'u1'));
    // 나머지는 무응답으로 정리된다
    await until(() => sessions.length >= LIVE_MAX_CONNECTIONS_PER_ACCOUNT + 1);
    expect(sessions.every(isoOrdered)).toBe(true);
  });

  it('close는 닫기 응답을 기다리지 않고 열린 연결을 모두 바로 세션으로 기록한다', async () => {
    const { url, live, sessions } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    await live.close();
    expect(sessions.map(s => s.uid).sort()).toEqual(['u1', 'u2']);
    expect(live.online()).toEqual([]);
    expect(await a.closed).toBe(LIVE_CLOSE_RESTART);
    expect(sessions).toHaveLength(2);
  });
});

describe('실시간 채널 채팅', () => {
  const chat = (c: Client, text: string, room: ChatRoom = 'global') =>
    c.ws.send(JSON.stringify({ t: 'chat', text, room }));
  const lineOf = (id: number, uid: string, text: string, room: ChatRoom = 'global'): ServerMessage =>
    ({ t: 'chat', room, line: { id, uid, nick: `n-${uid}`, text, at: '2030-01-01T00:00:00.000Z' } });

  it('마지막 위치는 첫 위치에서 쓰고, 간격 안의 이동은 쓰지 않으며, 연결이 끝날 때 마지막 자리를 쓴다', async () => {
    const saved: Array<{ uid: string; region: string; x: number; y: number }> = [];
    const { url } = await start({ savePosition: (uid, pos) => { saved.push({ uid, ...pos }); } });
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 0, y: 0, dir: 0, line: false }));
    await a.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 2, dir: 0, line: false }));
    await b.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 3, y: 4, dir: 0, line: false }));
    await b.next();
    expect(saved.filter(s => s.uid === 'u1')).toEqual([{ uid: 'u1', region: 'sea', x: 1, y: 2 }]);
    a.ws.close();
    await b.next(); // leave
    expect(saved.filter(s => s.uid === 'u1')).toEqual([{ uid: 'u1', region: 'sea', x: 1, y: 2 }, { uid: 'u1', region: 'sea', x: 3, y: 4 }]);
  });

  it('간격이 지나면 움직이는 동안에도 쓰고, 마지막으로 쓴 뒤 움직이지 않았으면 끊길 때 다시 쓰지 않는다', async () => {
    const saved: Array<{ uid: string; x: number }> = [];
    const { url } = await start({ positionSaveMs: 30, savePosition: (uid, pos) => { saved.push({ uid, x: pos.x }); } });
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 0, y: 0, dir: 0, line: false }));
    await a.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 0, dir: 0, line: false }));
    await b.next();
    await new Promise(r => setTimeout(r, 40));
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 2, y: 0, dir: 0, line: false }));
    await b.next();
    expect(saved.filter(s => s.uid === 'u1')).toEqual([{ uid: 'u1', x: 1 }, { uid: 'u1', x: 2 }]);
    a.ws.close();
    await b.next(); // leave
    expect(saved.filter(s => s.uid === 'u1')).toEqual([{ uid: 'u1', x: 1 }, { uid: 'u1', x: 2 }]);
  });

  it('게스트의 위치는 간격이 지나도, 연결이 끊겨도 마지막 위치로 저장하지 않는다', async () => {
    const saved: unknown[] = [];
    const { url, sessions } = await start({ positionSaveMs: 0, savePosition: (_uid, pos) => { saved.push(pos); } });
    const g = connect(url, 'guest:g1');
    await g.next();
    g.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 3, y: 4, dir: 1, line: false }));
    g.ws.send(JSON.stringify({ t: 'chat', text: '안녕' }));
    expect(await g.next()).toEqual({ t: 'error', code: 'chat-guest' });
    expect(saved).toEqual([]);
    g.ws.close();
    await g.closed;
    await vi.waitFor(() => expect(sessions).toHaveLength(1));
    expect(saved).toEqual([]);
  });

  it('위치를 보내지 않은 연결은 끝나도 마지막 위치를 쓰지 않는다', async () => {
    const saved: unknown[] = [];
    const { url, sessions } = await start({ savePosition: (_uid, pos) => { saved.push(pos); } });
    const a = connect(url, 'u1');
    await a.next();
    a.ws.close();
    await a.closed;
    await vi.waitFor(() => expect(sessions).toHaveLength(1));
    expect(saved).toEqual([]);
  });

  it('계정 유저의 채팅은 다듬어 저장한 뒤 보낸 사람을 포함한 모두에게 보낸다', async () => {
    const { url, chat: store } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'guest:u2');
    await a.next(); await b.next();
    chat(a, '  안녕하세요  ');
    expect(await b.next()).toEqual(lineOf(1, 'u1', '안녕하세요'));
    expect(await a.next()).toEqual(lineOf(1, 'u1', '안녕하세요'));
    expect(store.lines).toHaveLength(1);
  });

  it('계정 유저의 입력 중 표시는 같은 구역 AoI 안의 비게스트에게만 가고, 게스트의 입력 중 표시는 보내지 않는다', async () => {
    const { url } = await start();
    const a = connect(url, 'u1');
    const g = connect(url, 'guest:u3');
    const b = connect(url, 'u2');
    await a.next(); await g.next(); await b.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 100, y: 100, dir: 0, line: false }));
    b.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 200, y: 100, dir: 0, line: false }));
    await b.next(); // join u1
    await a.next(); // join u2
    g.ws.send(JSON.stringify({ t: 'typing', on: true }));
    a.ws.send(JSON.stringify({ t: 'typing', on: true }));
    expect(await b.next()).toEqual({ t: 'typing', uid: 'u1', on: true });
    a.ws.send(JSON.stringify({ t: 'typing', on: false }));
    expect(await b.next()).toEqual({ t: 'typing', uid: 'u1', on: false });
    expect(a.messages).toEqual([]);
    expect(g.messages).toEqual([]);
  });

  it('게스트·길이·제재 위반은 보낸 사람에게만 오류를 보내고 저장하지 않는다', async () => {
    const { url, chat: store } = await start();
    store.restricted.add('u3');
    const guest = connect(url, 'guest:g1');
    const a = connect(url, 'u1');
    const banned = connect(url, 'u3');
    const watcher = connect(url, 'u2');
    await guest.next(); await a.next(); await banned.next(); await watcher.next();
    chat(guest, '안녕');
    expect(await guest.next()).toEqual({ t: 'error', code: 'chat-guest' });
    chat(a, '   ');
    expect(await a.next()).toEqual({ t: 'error', code: 'chat-length' });
    chat(a, '가'.repeat(101));
    expect(await a.next()).toEqual({ t: 'error', code: 'chat-length' });
    chat(banned, '도배');
    expect(await banned.next()).toEqual({ t: 'error', code: 'chat-restricted' });
    chat(a, '정상');
    expect(await watcher.next()).toEqual(lineOf(1, 'u1', '정상'));
    expect(store.lines.map(l => l.text)).toEqual(['정상']);
  });

  it('10초 안에 25개를 넘게 보내면 chat-rate로 거부한다', async () => {
    const { url } = await start();
    const a = connect(url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    expect((await a.next()).t).toBe('localHistory');
    // 초당 메시지 상한(15)을 넘지 않게 두 번에 나눠 보낸다(전체 쿨다운이 없는 지역 방으로 전체 합산 창을 검증)
    const first = 13;
    for (let i = 0; i < first; i++) chat(a, `m${i}`, 'local');
    for (let i = 0; i < first; i++) expect((await a.next()).t).toBe('chat');
    await new Promise(r => setTimeout(r, 1100));
    for (let i = first; i <= CHAT_RATE_MAX; i++) chat(a, `m${i}`, 'local');
    // 거부는 저장을 기다리지 않아 저장된 줄보다 먼저 올 수 있다 — 순서 없이 센다
    const rest: ServerMessage[] = [];
    for (let i = first; i <= CHAT_RATE_MAX; i++) rest.push(await a.next());
    expect(rest.filter(m => m.t === 'chat')).toHaveLength(CHAT_RATE_MAX - first);
    expect(rest.filter(m => m.t === 'error')).toEqual([{ t: 'error', code: 'chat-rate' }]);
  });

  it('차단한 사람의 채팅은 그 수신자에게 보내지 않고, setBlocked로 목록이 바뀌면 바로 따른다', async () => {
    const { url, live, chat: store } = await start();
    store.blocks.set('u2', ['u1']);
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    const c = connect(url, 'u3');
    await a.next(); await b.next(); await c.next();
    chat(a, '하나');
    expect(await c.next()).toEqual(lineOf(1, 'u1', '하나'));
    live.setBlocked('u2', []);
    a.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    b.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    c.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    await a.next(); await b.next(); await c.next();
    chat(a, '둘', 'local');
    expect(await c.next()).toEqual(lineOf(2, 'u1', '둘', 'local'));
    expect(await b.next()).toEqual(lineOf(2, 'u1', '둘', 'local'));
    live.setBlocked('u2', ['u1']);
    chat(a, '셋', 'local');
    chat(c, '넷', 'local');
    expect(await b.next()).toEqual(lineOf(4, 'u3', '넷', 'local'));
  });

  it('hello의 recentChat은 최근 대화를 싣고 내가 차단한 사람의 메시지는 뺀다', async () => {
    const { url, chat: store } = await start();
    store.lines.push(
      { id: 1, uid: 'u1', nick: 'n-u1', text: '하나', at: 'x' },
      { id: 2, uid: 'u3', nick: 'n-u3', text: '둘', at: 'x' },
    );
    store.blocks.set('u2', ['u3']);
    const b = connect(url, 'u2');
    expect(await b.next()).toEqual({ t: 'hello', you: 'u2', others: [], recentChat: [store.lines[0]], schoolDay: expect.any(String), globalCooldownExempt: false });
  });
});

describe('실시간 채널 길드 채팅', () => {
  const guildChat = (c: Client, text: string) => c.ws.send(JSON.stringify({ t: 'chat', text, room: 'guild' }));
  const guildLine = (id: number, uid: string, text: string): ServerMessage =>
    ({ t: 'chat', room: 'guild', line: { id, uid, nick: `n-${uid}`, text, at: '2030-01-01T00:00:00.000Z' } });

  it('길드 채팅은 같은 길드의 접속한 길드원에게만 가고, 차단한 사람의 줄은 받지 않으며, 월드 채팅은 그대로 모두에게 간다', async () => {
    const { url, chat: store } = await start();
    store.guilds.set('u1', 'g1').set('u2', 'g1').set('u3', 'g2').set('u5', 'g1');
    store.blocks.set('u5', ['u1']);
    const [a, b, c, d, e] = ['u1', 'u2', 'u3', 'u4', 'u5'].map(uid => connect(url, uid));
    for (const x of [a, b, c, d, e]) await x.next();
    guildChat(a, '  길드 안녕  ');
    expect(await a.next()).toEqual(guildLine(1, 'u1', '길드 안녕'));
    expect(await b.next()).toEqual(guildLine(1, 'u1', '길드 안녕'));
    a.ws.send(JSON.stringify({ t: 'chat', text: '월드', room: 'global' }));
    const world = { t: 'chat', room: 'global', line: { id: 2, uid: 'u1', nick: 'n-u1', text: '월드', at: '2030-01-01T00:00:00.000Z' } };
    expect(await c.next()).toEqual(world);
    expect(await d.next()).toEqual(world);
    expect(await b.next()).toEqual(world);
    guildChat(b, '둘');
    expect(await e.next()).toEqual(guildLine(3, 'u2', '둘'));
    expect(store.guildLines.get('g1')?.map(l => l.text)).toEqual(['길드 안녕', '둘']);
  });

  it('길드가 없으면 chat-no-guild로 거부하고, setGuild로 소속이 바뀌면 바로 따른다', async () => {
    const { url, live, chat: store } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    guildChat(a, '혼자');
    expect(await a.next()).toEqual({ t: 'error', code: 'chat-no-guild' });
    store.guilds.set('u1', 'g1').set('u2', 'g1');
    live.setGuild('u1', 'g1', null);
    live.setGuild('u2', 'g1', null);
    guildChat(a, '이제');
    expect(await b.next()).toEqual(guildLine(1, 'u1', '이제'));
    store.guilds.delete('u2');
    live.setGuild('u2', null, null);
    guildChat(a, '떠남');
    expect(await a.next()).toEqual(guildLine(1, 'u1', '이제'));
    expect(await a.next()).toEqual(guildLine(2, 'u1', '떠남'));
    guildChat(b, '나도');
    expect(await b.next()).toEqual({ t: 'error', code: 'chat-no-guild' });
  });

  it('sendToGuild는 그 길드의 접속한 길드원에게만 보낸다', async () => {
    const { url, live, chat: store } = await start();
    store.guilds.set('u1', 'g1').set('u2', 'g1').set('u3', 'g2');
    const [a, b, c, d] = ['u1', 'u2', 'u3', 'u4'].map(uid => connect(url, uid));
    for (const x of [a, b, c, d]) await x.next();
    const msg: ServerMessage = { t: 'guild', kind: 'updated', guild: '', nick: null };
    live.sendToGuild('g1', msg);
    expect(await a.next()).toEqual(msg);
    expect(await b.next()).toEqual(msg);
    // 다른 연결에 보낸 뒤 확인용 메시지가 먼저 도착하면 앞선 길드 알림은 오지 않은 것이다
    live.sendTo('u3', { t: 'guild', kind: 'approved', guild: 'x', nick: null });
    live.sendTo('u4', { t: 'guild', kind: 'approved', guild: 'x', nick: null });
    expect(await c.next()).toMatchObject({ kind: 'approved' });
    expect(await d.next()).toMatchObject({ kind: 'approved' });
  });

  it('hello는 길드원에게만 그 길드의 최근 대화를 싣고, 내가 차단한 사람의 줄은 뺀다', async () => {
    const { url, chat: store } = await start();
    const line = (id: number, uid: string) => ({ id, uid, nick: `n-${uid}`, text: `줄${id}`, at: 'x' });
    store.guildLines.set('g1', [line(1, 'u1'), line(2, 'u3')]);
    store.guilds.set('u2', 'g1');
    store.blocks.set('u2', ['u3']);
    const b = connect(url, 'u2');
    expect(await b.next()).toEqual({ t: 'hello', you: 'u2', others: [], recentChat: [], recentGuildChat: [line(1, 'u1')], schoolDay: expect.any(String), globalCooldownExempt: false });
    const c = connect(url, 'u4');
    expect(await c.next()).toEqual({ t: 'hello', you: 'u4', others: [], recentChat: [], schoolDay: expect.any(String), globalCooldownExempt: false });
  });

  it('게스트의 위치와 닉네임은 다른 연결에 보내지 않는다 — join, move, stop, leave 모두 없다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 1, y: 1, dir: 1, line: false }));
    const g = connect(url, 'guest:g1');
    await g.next();
    g.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 3, y: 4, dir: 1, line: false }));
    g.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 5, y: 4, dir: 1, line: true }));
    g.ws.send('{"t":"stop"}');
    // 계정 연결의 첫 위치가 도착하는 시점에는 앞선 게스트의 메시지가 이미 처리됐다
    const b = connect(url, 'u2');
    await b.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 1, y: 1, dir: 1, line: false }));
    expect((await a.next()).t).toBe('join');
    expect(a.messages).toEqual([]);
    expect(live.presenceOf('g1')).toBeNull();
    g.ws.close();
    await g.closed;
    b.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 2, y: 1, dir: 1, line: false }));
    expect(await a.next()).toMatchObject({ t: 'move', uid: 'u2' });
    expect(a.messages).toEqual([]);
  });

  it('접속한 게스트는 새로 들어온 연결의 hello others에 들어가지 않는다', async () => {
    const { url } = await start();
    const g = connect(url, 'guest:g1');
    await g.next();
    g.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 3, y: 4, dir: 1, line: false }));
    // 같은 연결의 메시지는 순서대로 처리되므로 채팅 거부 응답이 오면 앞선 move는 처리된 뒤다
    g.ws.send(JSON.stringify({ t: 'chat', text: '안녕' }));
    expect(await g.next()).toEqual({ t: 'error', code: 'chat-guest' });
    const a = connect(url, 'u1');
    const hello = await a.next();
    expect(hello).toMatchObject({ t: 'hello', you: 'u1', others: [] });
  });
});

describe('실시간 닉네임 즉시 동기화', () => {
  it('setNick은 활성 연결의 닉네임·프레즌스·접속자 목록·후속 채팅을 즉시 갱신하고 피어에 nick 메시지를 전파한다', async () => {
    const { url, live, chat: store } = await start();
    store.guilds.set('u1', 'g1').set('u2', 'g1');
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();

    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 10, y: 20, dir: 2, line: false }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', nick: 'n-u1' } });

    live.setNick('u1', '새선장');

    expect(await a.next()).toEqual({ t: 'nick', uid: 'u1', nick: '새선장' });
    expect(await b.next()).toEqual({ t: 'nick', uid: 'u1', nick: '새선장' });
    expect(live.online().find(o => o.uid === 'u1')?.nick).toBe('새선장');
    expect(live.presenceOf('u1')?.nick).toBe('새선장');

    // 재연결 없이 월드·길드 채팅 모두 새 닉네임으로 저장 및 전파된다
    a.ws.send(JSON.stringify({ t: 'chat', text: '바뀐 이름으로 인사', room: 'global' }));
    expect(await a.next()).toEqual({
      t: 'chat',
      room: 'global',
      line: { id: 1, uid: 'u1', nick: '새선장', text: '바뀐 이름으로 인사', at: '2030-01-01T00:00:00.000Z' },
    });
    expect(await b.next()).toEqual({
      t: 'chat',
      room: 'global',
      line: { id: 1, uid: 'u1', nick: '새선장', text: '바뀐 이름으로 인사', at: '2030-01-01T00:00:00.000Z' },
    });

    a.ws.send(JSON.stringify({ t: 'chat', text: '길드에도 인사', room: 'guild' }));
    expect(await a.next()).toEqual({
      t: 'chat',
      room: 'guild',
      line: { id: 2, uid: 'u1', nick: '새선장', text: '길드에도 인사', at: '2030-01-01T00:00:00.000Z' },
    });
    expect(await b.next()).toEqual({
      t: 'chat',
      room: 'guild',
      line: { id: 2, uid: 'u1', nick: '새선장', text: '길드에도 인사', at: '2030-01-01T00:00:00.000Z' },
    });

    // 이후 새로 접속한 피어도 hello.others에서 새 닉네임을 받는다
    const c = connect(url, 'u3');
    const hello = await c.next();
    expect(hello).toMatchObject({
      t: 'hello',
      you: 'u3',
      others: [expect.objectContaining({ uid: 'u1', nick: '새선장' })],
    });
  });

  it('첫 move 전 setNick 호출 뒤 첫 move를 보내도 join에 새 닉네임이 실리고, 게스트는 피어에게 전파하지 않는다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    const g = connect(url, 'guest:g1');
    await a.next(); await b.next(); await g.next();

    live.setNick('u1', '이동전변경');
    expect(await a.next()).toEqual({ t: 'nick', uid: 'u1', nick: '이동전변경' });
    expect(await b.next()).toEqual({ t: 'nick', uid: 'u1', nick: '이동전변경' });

    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 2, dir: 0, line: false }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', nick: '이동전변경' } });
    // 게스트는 다른 플레이어의 nick과 join을 받지 않는다
    await new Promise(r => setTimeout(r, 20));
    expect(g.messages.filter(m => m.t === 'nick' || m.t === 'join')).toEqual([]);

    // 게스트와 미접속 uid는 다른 연결에 nick 메시지를 보내지 않는다
    live.setNick('guest:g1', '게스트변경');
    live.setNick('g1', '게스트변경');
    live.setNick('not-online', '아무개');
    expect(live.online().find(o => o.uid === 'g1')?.nick).toBe('게스트변경');
    expect(a.messages).toEqual([]);
    expect(b.messages).toEqual([]);
  });

  it('setBoat은 활성 연결의 user.boat과 presence.boat을 갱신하고 연결된 클라이언트에 알린다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();

    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 2, dir: 0, line: false }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', boat: 2 } });

    live.setBoat('u1', 5);
    expect(live.presenceOf('u1')?.boat).toBe(5);
    expect(await b.next()).toMatchObject({ t: 'boat', uid: 'u1', boat: 5 });

    const c = connect(url, 'u3');
    expect(await c.next()).toMatchObject({ t: 'hello', others: [expect.objectContaining({ uid: 'u1', boat: 5 })] });

    live.setBoat('not-online', 9);
    expect(b.messages).toEqual([]);
  });

  it('연결할 때 읽은 길드 이름을 프레즌스에 싣고, 길드가 없으면 null이다', async () => {
    const { url } = await start({
      authenticate: async (req) => {
        const uid = req.headers.cookie;
        return uid ? { uid, nick: `n-${uid}`, boat: 2, fame: 100, guest: false, guild: uid === 'u1' ? '바다' : null } : null;
      },
    });
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 2, dir: 0, line: false }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', guild: '바다' } });
    b.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 2, dir: 0, line: false }));
    expect(await a.next()).toMatchObject({ t: 'join', presence: { uid: 'u2', guild: null } });
  });

  it('setGuild에 이름을 주면 프레즌스 캐시를 갱신하고 연결된 클라이언트에 guildName을 알린다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 2, dir: 0, line: false }));
    await b.next();

    live.setGuild('u1', 'g1', '바다');
    expect(live.presenceOf('u1')?.guild).toBe('바다');
    expect(await b.next()).toEqual({ t: 'guildName', uid: 'u1', guild: '바다' });

    const c = connect(url, 'u3');
    expect(await c.next()).toMatchObject({ t: 'hello', others: [expect.objectContaining({ uid: 'u1', guild: '바다' })] });

    live.setGuild('u1', null, null);
    expect(live.presenceOf('u1')?.guild).toBeNull();
    expect(await b.next()).toEqual({ t: 'guildName', uid: 'u1', guild: null });
  });

  it('setFame은 활성 연결의 user.fame과 presence.fame을 갱신해 이후 join과 hello.others에 반영한다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next(); await b.next();

    // 첫 move 전 갱신은 join presence에 실린다
    live.setFame('u1', 550);
    a.ws.send(JSON.stringify({ t: 'move', region: 'sea', x: 1, y: 2, dir: 0, line: false }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', fame: 550 } });
    expect(live.presenceOf('u1')?.fame).toBe(550);

    // 이동 후 갱신은 presenceOf와 이후 접속자의 hello.others에 반영된다
    live.setFame('u1', 770);
    live.setFame('not-online', 999);
    expect(live.presenceOf('u1')?.fame).toBe(770);
    const c = connect(url, 'u3');
    expect(await c.next()).toMatchObject({
      t: 'hello',
      you: 'u3',
      others: [expect.objectContaining({ uid: 'u1', fame: 770 })],
    });
    expect(b.messages).toEqual([]);
  });
});

describe('실시간 채팅 3방·지역 격리·쿨다운·중복 차단·공지 전파', () => {
  it('지역 방은 topZoneOf(zone) ?? region 기준으로 같은 최상위 지역 접속자에게만 중계하고 region 메시지에 localHistory를 보낸다', async () => {
    const { url, chat: store } = await start();
    store.localLines.set('pacific', [
      { id: 10, uid: 'u9', nick: 'n-u9', text: '기존 태평양', at: 'x' },
      { id: 11, uid: 'u4', nick: 'n-u4', text: '차단된 말', at: 'x' },
    ]);
    store.blocks.set('u1', ['u4']);

    const a = connect(url, 'u1'); // deep -> pacific
    const b = connect(url, 'u2'); // pacific
    const c = connect(url, 'u3'); // village
    await a.next(); await b.next(); await c.next();

    // move의 zone 정규화: deep -> pacific
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'deep', x: 1, y: 1, dir: 0, line: false }));
    await b.next(); await c.next(); // join
    b.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    expect(await b.next()).toEqual({
      t: 'localHistory',
      region: 'pacific',
      lines: [
        { id: 10, uid: 'u9', nick: 'n-u9', text: '기존 태평양', at: 'x' },
        { id: 11, uid: 'u4', nick: 'n-u4', text: '차단된 말', at: 'x' },
      ],
    });
    a.ws.send(JSON.stringify({ t: 'region', region: 'deep' }));
    expect(await a.next()).toEqual({
      t: 'localHistory',
      region: 'pacific',
      lines: [{ id: 10, uid: 'u9', nick: 'n-u9', text: '기존 태평양', at: 'x' }],
    });

    c.ws.send(JSON.stringify({ t: 'region', region: 'village' }));
    expect(await c.next()).toEqual({ t: 'localHistory', region: 'village', lines: [] });

    // room 생략 기본값은 local이며 같은 지역(pacific)에만 간다
    a.ws.send(JSON.stringify({ t: 'chat', text: '해구 안녕' }));
    expect(await a.next()).toEqual({
      t: 'chat',
      room: 'local',
      line: { id: 1, uid: 'u1', nick: 'n-u1', text: '해구 안녕', at: '2030-01-01T00:00:00.000Z' },
    });
    expect(await b.next()).toEqual({
      t: 'chat',
      room: 'local',
      line: { id: 1, uid: 'u1', nick: 'n-u1', text: '해구 안녕', at: '2030-01-01T00:00:00.000Z' },
    });
    expect(c.messages).toEqual([]);

    // global은 다른 지역(c)에도 간다
    a.ws.send(JSON.stringify({ t: 'chat', text: '전체 인사', room: 'global' }));
    expect(await c.next()).toEqual({
      t: 'chat',
      room: 'global',
      line: { id: 2, uid: 'u1', nick: 'n-u1', text: '전체 인사', at: '2030-01-01T00:00:00.000Z' },
    });
  });

  it('전체 방은 10초 쿨다운(chat-global-cooldown + retryAfterMs)을 강제하며 대기 중 지역·길드 방은 허용한다', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
      const { url, chat: store } = await start();
      store.guilds.set('u1', 'g1');
      const a = connect(url, 'u1');
      await a.next();
      a.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
      await a.next();

      a.ws.send(JSON.stringify({ t: 'chat', text: '첫 전체', room: 'global' }));
      expect(await a.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '첫 전체' } });

      vi.advanceTimersByTime(2_500);
      a.ws.send(JSON.stringify({ t: 'chat', text: '빠른 전체', room: 'global' }));
      const err = await a.next();
      expect(err).toMatchObject({ t: 'error', code: 'chat-global-cooldown' });
      expect((err as Extract<ServerMessage, { t: 'error' }>).retryAfterMs).toBeGreaterThan(0);
      expect((err as Extract<ServerMessage, { t: 'error' }>).retryAfterMs).toBeLessThanOrEqual(GLOBAL_CHAT_COOLDOWN_MS);

      // 대기 중 지역·길드 방은 막히지 않는다
      a.ws.send(JSON.stringify({ t: 'chat', text: '지역 대체', room: 'local' }));
      expect(await a.next()).toMatchObject({ t: 'chat', room: 'local', line: { text: '지역 대체' } });
      a.ws.send(JSON.stringify({ t: 'chat', text: '길드 대체', room: 'guild' }));
      expect(await a.next()).toMatchObject({ t: 'chat', room: 'guild', line: { text: '길드 대체' } });

      vi.advanceTimersByTime(GLOBAL_CHAT_COOLDOWN_MS);
      a.ws.send(JSON.stringify({ t: 'chat', text: '다시 전체', room: 'global' }));
      expect(await a.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '다시 전체' } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('같은 문구 연속 전송 및 채널 전환 동일 문구 전송이 모두 성공한다', async () => {
    const { url, chat: store } = await start();
    store.guilds.set('u1', 'g1');
    const a = connect(url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    await a.next();

    a.ws.send(JSON.stringify({ t: 'chat', text: '안녕', room: 'local' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'local', line: { text: '안녕' } });

    a.ws.send(JSON.stringify({ t: 'chat', text: '  안녕  ', room: 'local' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'local', line: { text: '안녕' } });

    a.ws.send(JSON.stringify({ t: 'chat', text: '안녕', room: 'guild' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'guild', line: { text: '안녕' } });

    a.ws.send(JSON.stringify({ t: 'chat', text: '안녕', room: 'global' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '안녕' } });
  });

  it('운영진(staff: true)은 hello에 globalCooldownExempt: true를 받고 전체 방 10초 쿨다운 없이 연속 전송하며, 일반 사용자는 chat-global-cooldown으로 차단되고 10초 25건 레이트 리밋은 모두에게 유지된다', async () => {
    const { url } = await start({
      authenticate: async (req) => {
        const uid = req.headers.cookie;
        if (!uid) return null;
        return { uid, nick: `n-${uid}`, boat: 2, fame: 100, guest: false, staff: uid === 'op' };
      },
    });
    const op = connect(url, 'op');
    const user = connect(url, 'u1');
    expect(await op.next()).toMatchObject({ t: 'hello', you: 'op', globalCooldownExempt: true });
    expect(await user.next()).toMatchObject({ t: 'hello', you: 'u1', globalCooldownExempt: false });

    // 일반 사용자는 두 번째 전체 채팅에서 쿨다운에 걸린다
    user.ws.send(JSON.stringify({ t: 'chat', text: '첫 말', room: 'global' }));
    expect(await user.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '첫 말' } });
    expect(await op.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '첫 말' } });

    user.ws.send(JSON.stringify({ t: 'chat', text: '둘째 말', room: 'global' }));
    expect(await user.next()).toMatchObject({ t: 'error', code: 'chat-global-cooldown' });

    // 운영진은 같은 문구를 포함한 전체 채팅을 대기 없이 연속 전송할 수 있다
    for (let i = 0; i < 3; i++) {
      op.ws.send(JSON.stringify({ t: 'chat', text: '공지 안내', room: 'global' }));
    }
    for (let i = 0; i < 3; i++) {
      expect(await op.next()).toMatchObject({ t: 'chat', room: 'global', line: { uid: 'op', text: '공지 안내' } });
      expect(await user.next()).toMatchObject({ t: 'chat', room: 'global', line: { uid: 'op', text: '공지 안내' } });
    }

    // 운영진도 10초 25건 레이트 리밋은 동일하게 적용된다(이미 3건 전송 + 22건 전송 = 25건, 26번째 차단)
    const batch1 = 11;
    for (let i = 0; i < batch1; i++) op.ws.send(JSON.stringify({ t: 'chat', text: `b1-${i}`, room: 'global' }));
    for (let i = 0; i < batch1; i++) expect((await op.next()).t).toBe('chat');
    await new Promise(r => setTimeout(r, 1100));
    const remaining = CHAT_RATE_MAX - 3 - batch1; // 11건 허용 + 1건 초과
    for (let i = 0; i <= remaining; i++) op.ws.send(JSON.stringify({ t: 'chat', text: `b2-${i}`, room: 'global' }));
    const rest: ServerMessage[] = [];
    for (let i = 0; i <= remaining; i++) rest.push(await op.next());
    expect(rest.filter(m => m.t === 'chat')).toHaveLength(remaining);
    expect(rest.filter(m => m.t === 'error')).toEqual([{ t: 'error', code: 'chat-rate' }]);
  });

  it('hello는 activeNotices를 싣고, sendToAll은 게스트 포함 모든 열린 연결에 공지를 보낸다', async () => {
    const sampleNotices: NoticeItem[] = [
      {
        id: 1,
        title: '점검 안내',
        body: '오늘 밤 점검이 있어요.',
        startsAt: '2030-01-01T00:00:00.000Z',
        endsAt: '2030-01-02T00:00:00.000Z',
        createdAt: '2029-12-31T12:00:00.000Z',
      },
    ];
    const { urlFor, live } = await start({ activeNotices: async () => sampleNotices });
    const a = connect(urlFor(BUILD, { region: 'bermuda' }), 'u1');
    const g = connect(urlFor(BUILD), 'guest:g1');

    const helloA = await a.next();
    expect(helloA).toMatchObject({
      t: 'hello',
      you: 'u1',
      recentLocalChat: [],
      notices: sampleNotices,
    });
    const helloG = await g.next();
    expect(helloG).toMatchObject({
      t: 'hello',
      you: 'g1',
      notices: sampleNotices,
    });

    const updated: NoticeItem[] = [
      {
        id: 2,
        title: '새 공지',
        body: '반영 완료',
        startsAt: '2030-01-01T01:00:00.000Z',
        endsAt: '2030-01-03T00:00:00.000Z',
        createdAt: '2030-01-01T01:00:00.000Z',
      },
    ];
    live.sendToAll({ t: 'notices', notices: updated });
    expect(await a.next()).toEqual({ t: 'notices', notices: updated });
    expect(await g.next()).toEqual({ t: 'notices', notices: updated });
  });

  it('hello와 sendToAll은 마감 전(예약+활성)과 최근 마감 공지를 합쳐 최대 MAX_NOTICES(40건)까지 그대로 전달한다', async () => {
    const mixedNotices: NoticeItem[] = Array.from({ length: MAX_NOTICES }, (_, i) => ({
      id: i + 1,
      title: i < 20 ? `진행-예약-${i}` : `마감-${i}`,
      body: `본문-${i}`,
      startsAt: i < 10 ? '2030-05-12T00:00:00.000Z' : '2030-05-01T00:00:00.000Z',
      endsAt: i < 20 ? '2030-05-20T00:00:00.000Z' : '2030-05-05T00:00:00.000Z',
      createdAt: '2030-05-01T00:00:00.000Z',
    }));
    const { url, live } = await start({ activeNotices: async () => mixedNotices });
    const a = connect(url, 'u1');
    const g = connect(url, 'guest:g1');

    expect(await a.next()).toMatchObject({ t: 'hello', notices: mixedNotices });
    expect(await g.next()).toMatchObject({ t: 'hello', notices: mixedNotices });

    const reversed = [...mixedNotices].reverse();
    live.sendToAll({ t: 'notices', notices: reversed });
    expect(await a.next()).toEqual({ t: 'notices', notices: reversed });
    expect(await g.next()).toEqual({ t: 'notices', notices: reversed });
  });

  it('분지 호수 입·퇴장은 외형을 바꾸지 않고 저장 외형을 그대로 전한다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next();
    await b.next();

    const actualLook = { shirt: 2, pants: 7, outfit: 'vest', hat: 'cap-red', costume: null, boatSkin: null };
    a.ws.send(JSON.stringify({ t: 'move', region: 'championship', x: 1, y: 2, dir: 1, line: false, look: actualLook }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', region: 'championship', look: actualLook } });
    expect(live.presenceOf('u1')?.look).toEqual(actualLook);

    const costumed = { shirt: 4, pants: 2, outfit: 'coat', hat: 'cap-red', costume: 'snowman', boatSkin: null };
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 2, y: 2, dir: 1, line: false, look: costumed }));
    expect(await b.next()).toMatchObject({ t: 'move', uid: 'u1', region: 'world', look: costumed });

    // look 없이 분지 호수로 다시 들어가도 직전 외형을 유지한다
    a.ws.send(JSON.stringify({ t: 'move', region: 'championship', x: 3, y: 2, dir: 2, line: false }));
    expect(await b.next()).toMatchObject({ t: 'move', uid: 'u1', region: 'championship' });
    expect(live.presenceOf('u1')?.look).toEqual(costumed);
  });
});

describe('실시간 어획 점프 브로드캐스트(broadcastCatchFx)', () => {
  it('모든 등급과 폼의 어획을 같은 구역 AoI 비게스트에게만 보내고 본인·다른 지역·마을·게스트는 제외하며 bob 좌표를 우선한다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1'); // world (bob 있음)
    const b = connect(url, 'u2'); // world (AoI 안 수신자)
    const c = connect(url, 'u3'); // village (다른 지역)
    const d = connect(url, 'u4'); // 위치 미전송 (presence null)
    const g = connect(url, 'guest:g1'); // guest (수신·발신 모두 격리)
    await a.next(); await b.next(); await c.next(); await d.next(); await g.next();

    // u1: world, 플레이어 (100, 200), bob (140, 260)
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 100, y: 200, dir: 1, line: true, bob: { x: 140, y: 260 } }));
    await b.next(); await c.next(); await d.next(); // join u1

    // u2: world (AoI 안)
    b.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 300, y: 400, dir: 0, line: false }));
    await a.next(); await c.next(); await d.next(); // join u2

    // u3: village
    c.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 10, y: 20, dir: 2, line: false }));
    await a.next(); await b.next(); await d.next(); // join u3

    // g1: 게스트의 move는 무시되고 다른 플레이어의 join/catchFx도 받지 않는다
    g.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 200, y: 220, dir: 0, line: true, bob: { x: 210, y: 230 } }));
    g.ws.send(JSON.stringify({ t: 'chat', text: '동기화' }));
    expect(await g.next()).toEqual({ t: 'error', code: 'chat-guest' });

    // common, uncommon(또는 rare), epic, legendary 및 form(normal/variant/생략) 모두 전파된다
    live.broadcastCatchFx('u1', { fishId: 'anchovy', form: 'normal' });
    live.broadcastCatchFx('u1', { fishId: 'tuna', form: 'variant' });
    live.broadcastCatchFx('u1', { fishId: 'oarfish' });

    expect(await b.next()).toEqual({ t: 'catchFx', uid: 'u1', region: 'world', x: 140, y: 260, toX: 100, toY: 194, fishId: 'anchovy', form: 'normal' });
    expect(await b.next()).toEqual({ t: 'catchFx', uid: 'u1', region: 'world', x: 140, y: 260, toX: 100, toY: 194, fishId: 'tuna', form: 'variant' });
    expect(await b.next()).toEqual({ t: 'catchFx', uid: 'u1', region: 'world', x: 140, y: 260, toX: 100, toY: 194, fishId: 'oarfish' });

    // bob이 없으면 플레이어 x, y를 사용한다
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 155, y: 275, dir: 1, line: false }));
    await b.next(); // move u1 (line 변경 -> Plane 1)
    await c.next(); // move u1
    await d.next(); // move u1

    live.broadcastCatchFx('u1', { fishId: 'mackerel', form: 'normal' });
    expect(await b.next()).toEqual({ t: 'catchFx', uid: 'u1', region: 'world', x: 155, y: 275, toX: 155, toY: 269, fishId: 'mackerel', form: 'normal' });

    // 게스트 발신자·미접속·presence 없는 접속자는 전파하지 않는다
    live.broadcastCatchFx('g1', { fishId: 'crucian', form: 'normal' });
    live.broadcastCatchFx('u4', { fishId: 'crucian', form: 'normal' });
    live.broadcastCatchFx('unknown-uid', { fishId: 'crucian', form: 'normal' });

    // 발신자 본인(a), 다른 지역(c), 위치 미전송(d), 게스트(g)에는 catchFx가 가지 않았다
    expect(a.messages.filter(m => m.t === 'catchFx')).toEqual([]);
    expect(c.messages.filter(m => m.t === 'catchFx')).toEqual([]);
    expect(d.messages.filter(m => m.t === 'catchFx')).toEqual([]);
    expect(b.messages.filter(m => m.t === 'catchFx')).toEqual([]);
    expect(g.messages.filter(m => m.t === 'catchFx' || m.t === 'join' || m.t === 'move')).toEqual([]);

    // village 지역에서는 catchFx를 전파하지 않는다
    a.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 30, y: 40, dir: 0, line: true, bob: { x: 45, y: 55 } }));
    await c.next(); // move u1 (region 변경 -> Plane 1)
    live.broadcastCatchFx('u1', { fishId: 'crucian', form: 'normal' });
    await new Promise(r => setTimeout(r, 30));
    expect(c.messages.filter(m => m.t === 'catchFx')).toEqual([]);
  });

  it('championship 이벤트 구역에서도 같은 구역의 다른 플레이어에게 catchFx를 전송한다', async () => {
    const { url, live } = await start();
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    const c = connect(url, 'u3');
    await a.next(); await b.next(); await c.next();

    a.ws.send(JSON.stringify({ t: 'move', region: 'championship', x: 100, y: 120, dir: 1, line: true, bob: { x: 115, y: 135 } }));
    await b.next(); await c.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'championship', x: 150, y: 120, dir: 0, line: false }));
    await a.next(); await c.next();
    c.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 50, y: 60, dir: 0, line: false }));
    await a.next(); await b.next();

    live.broadcastCatchFx('u1', { fishId: 'salmon', form: 'normal' });
    expect(await b.next()).toEqual({
      t: 'catchFx',
      uid: 'u1',
      region: 'championship',
      x: 115,
      y: 135,
      toX: 100,
      toY: 114,
      fishId: 'salmon',
      form: 'normal',
    });
    expect(a.messages.filter(m => m.t === 'catchFx')).toEqual([]);
    expect(c.messages.filter(m => m.t === 'catchFx')).toEqual([]);
  });
});

describe('실시간 채널 관측 지표 및 오류 훅', () => {
  it('업그레이드 성공·거부(401/403/500)·구버전 제외를 metrics에 보고한다', async () => {
    const events: string[] = [];
    const errors: string[] = [];
    let gateMode: 'allow' | '403' | 'throw' = 'allow';
    let authMode: 'ok' | 'null' | 'throw' = 'ok';
    let admitOk = true;

    const { url, urlFor } = await start({
      gate: async () => {
        if (gateMode === '403') return 403;
        if (gateMode === 'throw') throw new Error('gate-boom');
        return null;
      },
      authenticate: async (req) => {
        if (authMode === 'throw') throw new Error('auth-boom');
        if (authMode === 'null') return null;
        const uid = req.headers.cookie;
        return uid ? { uid, nick: `n-${uid}`, boat: 1, fame: 0, guest: false } : null;
      },
      admit: async () => admitOk,
      metrics: {
        onUpgradeOk: () => { events.push('ok'); },
        onReject: (status) => { events.push(`reject:${status}`); },
        onClose: (kind) => { events.push(`close:${kind}`); },
      },
      onError: (label) => { errors.push(label); },
    });

    // 잘못된 Origin -> 403
    expect(await rejected(url, 'u1', 'https://evil.test')).toBe(403);
    // gate 403
    gateMode = '403';
    expect(await rejected(url, 'u1')).toBe(403);
    // gate 예외 -> 500 + onError
    gateMode = 'throw';
    expect(await rejected(url, 'u1')).toBe(500);
    gateMode = 'allow';

    // auth null -> 401
    authMode = 'null';
    expect(await rejected(url, 'u1')).toBe(401);
    // auth 예외 -> 500 + onError
    authMode = 'throw';
    expect(await rejected(url, 'u1')).toBe(500);
    authMode = 'ok';

    // admit false -> 403
    admitOk = false;
    expect(await rejected(url, 'u1')).toBe(403);
    admitOk = true;

    // 구버전(stale) -> 4001 종료, metrics.onUpgradeOk / onClose 미보고
    const staleClient = connect(urlFor('old-build'), 'u1');
    expect(await staleClient.closed).toBe(LIVE_CLOSE_OUTDATED);

    // 정상 업그레이드 -> onUpgradeOk 1회
    const okClient = connect(url, 'u1');
    expect((await okClient.next()).t).toBe('hello');
    okClient.ws.close(1000);
    expect(await okClient.closed).toBe(1000);
    await new Promise(r => setTimeout(r, 20));

    expect(events).toEqual([
      'reject:403',
      'reject:403',
      'reject:500',
      'reject:401',
      'reject:500',
      'reject:403',
      'ok',
      'close:normal',
    ]);
    expect(errors).toHaveLength(2);
  });

  it('종료 유형(normal/abnormal/idle_timeout)을 연결당 1회씩 분류하고 비동기 오류를 onError로 넘긴다', async () => {
    const closes: string[] = [];
    const errors: string[] = [];
    let admitMsg = true;

    const { url } = await start({
      idleMs: 45,
      sweepMs: 15,
      admit: async () => admitMsg,
      chat: {
        save: async () => { throw new Error('chat-save-fail'); },
        recent: async () => [],
        recentLocal: async () => { throw new Error('local-hist-fail'); },
        blocked: async () => [],
        guildOf: async () => null,
      },
      metrics: {
        onUpgradeOk: () => {},
        onReject: () => {},
        onClose: (kind) => { closes.push(kind); },
      },
      onError: (label) => { errors.push(label); },
    });

    // 1. 유휴 타임아웃 -> idle_timeout 1회
    const idleCli = connect(url, 'u-idle');
    await idleCli.next();
    await idleCli.closed;
    await new Promise(r => setTimeout(r, 20));

    // 2. TCP 강제 종료(ws.terminate -> 1006) -> abnormal 1회
    const dropCli = connect(url, 'u-drop');
    await dropCli.next();
    dropCli.ws.terminate();
    await dropCli.closed;
    await new Promise(r => setTimeout(r, 20));

    // 3. 정책 위반(1008 consent-required) -> abnormal 1회, 채팅/지역대화 오류 -> onError
    const errCli = connect(url, 'u-err');
    await errCli.next();
    errCli.ws.send(JSON.stringify({ t: 'chat', text: '안녕', room: 'global' }));
    errCli.ws.send(JSON.stringify({ t: 'region', region: 'world' }));
    await new Promise(r => setTimeout(r, 30));
    admitMsg = false;
    errCli.ws.send(JSON.stringify({ t: 'stop' }));
    expect(await errCli.closed).toBe(1008);
    await new Promise(r => setTimeout(r, 20));

    // 4. 연결 수 상한 초과 종료(4000) -> normal 1회
    admitMsg = true;
    const reps: Client[] = [];
    for (let i = 0; i < LIVE_MAX_CONNECTIONS_PER_ACCOUNT; i++) {
      const rep = connect(url, 'u-rep');
      await rep.next();
      reps.push(rep);
    }
    const rep5 = connect(url, 'u-rep');
    await rep5.next();
    expect(await reps[0].closed).toBe(LIVE_CLOSE_REPLACED);
    rep5.ws.close(1000);
    await rep5.closed;
    await new Promise(r => setTimeout(r, 20));

    expect(closes).toEqual([
      'idle_timeout',
      'abnormal',
      'abnormal',
      'normal',
      'normal',
    ]);
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });
});

describe('프리렌더 차단 및 같은 계정의 동시 업그레이드', () => {
  it('Sec-Purpose 또는 Purpose 프리렌더·프리페치 업그레이드 요청을 인증 전에 403으로 거부한다', async () => {
    const authenticate = vi.fn(async () => ({ uid: 'u1', nick: 'n-u1', boat: 1, fame: 0, guest: false }));
    const rejectedStatuses: number[] = [];
    const { url } = await start({
      authenticate,
      metrics: {
        onUpgradeOk: () => {},
        onReject: (status) => { rejectedStatuses.push(status); },
        onClose: () => {},
      },
    });

    expect(await rejected(url, 'u1', ORIGIN, { 'Sec-Purpose': 'prefetch;prerender' })).toBe(403);
    expect(await rejected(url, 'u1', ORIGIN, { Purpose: 'prefetch' })).toBe(403);
    expect(authenticate).not.toHaveBeenCalled();
    expect(rejectedStatuses).toEqual([403, 403]);
  });

  it('같은 계정의 선행 업그레이드가 비동기 조회 중 지연되는 동안 후속 업그레이드가 먼저 열려도 두 연결을 모두 받는다', async () => {
    let recentCall = 0;
    let releaseFirstRecent!: (lines: ChatLine[]) => void;
    const firstRecentStarted = new Promise<void>((resolve) => {
      // 첫 번째 recent 호출 시점을 테스트가 관찰할 수 있게 훅을 둔다
      releaseFirstRecent = () => resolve();
    });
    let resolveFirstRecent!: (lines: ChatLine[]) => void;

    const events: string[] = [];
    const { url, live } = await start({
      chat: {
        save: async () => null,
        recent: async (_uid, _limit, guild) => {
          if (guild !== null) return [];
          recentCall += 1;
          if (recentCall === 1) {
            releaseFirstRecent([]);
            return new Promise<ChatLine[]>((resolve) => {
              resolveFirstRecent = resolve;
            });
          }
          return [];
        },
        blocked: async () => [],
        guildOf: async () => null,
      },
      metrics: {
        onUpgradeOk: () => { events.push('ok'); },
        onReject: (status) => { events.push(`reject:${status}`); },
        onClose: (kind) => { events.push(`close:${kind}`); },
      },
    });

    const first = connect(url, 'u1');
    await firstRecentStarted;

    const second = connect(url, 'u1');
    expect(await second.next()).toEqual({ t: 'hello', you: 'u1', others: [], recentChat: [], schoolDay: expect.any(String), globalCooldownExempt: false });
    expect(live.isOnline('u1')).toBe(true);

    // 지연되던 첫 번째 업그레이드를 뒤늦게 완료시킨다 — 두 번째 연결이 열려 있어도 그대로 받는다
    resolveFirstRecent([]);
    expect((await first.next()).t).toBe('hello');
    await new Promise(r => setTimeout(r, 30));

    expect(first.ws.readyState).toBe(WebSocket.OPEN);
    expect(second.ws.readyState).toBe(WebSocket.OPEN);
    expect(live.isOnline('u1')).toBe(true);
    expect(live.online().map(o => o.uid)).toEqual(['u1']);
    expect(events).toEqual(['ok', 'ok']);

    // 두 연결을 모두 정상 종료하고 다시 연결해도 접속 상태는 그대로다
    first.ws.close(1000);
    second.ws.close(1000);
    expect(await first.closed).toBe(1000);
    expect(await second.closed).toBe(1000);
    const third = connect(url, 'u1');
    expect((await third.next()).t).toBe('hello');
    expect(live.isOnline('u1')).toBe(true);
  });

  it('선행 업그레이드의 authenticate가 후속 업그레이드 완료 뒤에 늦게 끝나도 두 연결을 모두 받는다', async () => {
    let authCall = 0;
    let notifyFirstAuth!: () => void;
    const firstAuthStarted = new Promise<void>((resolve) => { notifyFirstAuth = resolve; });
    let resolveFirstAuth!: (u: { uid: string; nick: string; boat: number; fame: number; guest: boolean } | null) => void;

    const { url, live } = await start({
      authenticate: async () => {
        authCall += 1;
        if (authCall === 1) {
          notifyFirstAuth();
          return new Promise((resolve) => { resolveFirstAuth = resolve; });
        }
        return { uid: 'u1', nick: 'n-u1', boat: 2, fame: 100, guest: false };
      },
    });

    const first = connect(url, 'u1');
    await firstAuthStarted;

    const second = connect(url, 'u1');
    expect((await second.next()).t).toBe('hello');
    expect(live.isOnline('u1')).toBe(true);

    resolveFirstAuth({ uid: 'u1', nick: 'n-u1', boat: 2, fame: 100, guest: false });
    expect((await first.next()).t).toBe('hello');
    await new Promise(r => setTimeout(r, 30));

    expect(first.ws.readyState).toBe(WebSocket.OPEN);
    expect(second.ws.readyState).toBe(WebSocket.OPEN);
    expect(live.isOnline('u1')).toBe(true);
    expect(live.online().map(o => o.uid)).toEqual(['u1']);
  });

  it('지역 미동기화 상태의 local 채팅은 저장하거나 에코하지 않고, region 동기화 후 정상 저장·중계한다', async () => {
    const saveCalls: Array<{ room: ChatRoom | undefined; region: string | null | undefined; text: string }> = [];
    const base = await start();
    // start()의 chat.save 호출 기록을 감싸기 위해 새 허브를 연다
    await base.live.close();

    const { url, chat: store } = await start({
      chat: {
        save: async (user, text, guild, room: ChatRoom = 'local', region: string | null = null) => {
          saveCalls.push({ room, region, text });
          if (room === 'local' && region) {
            const line: ChatLine = { id: saveCalls.length, uid: user.uid, nick: user.nick, text, at: '2030-01-01T00:00:00.000Z' };
            return { ok: true, line, room, region, guild };
          }
          return { ok: true, line: { id: saveCalls.length, uid: user.uid, nick: user.nick, text, at: '2030-01-01T00:00:00.000Z' }, room, region, guild };
        },
        recent: async () => [],
        recentLocal: async () => [],
        blocked: async () => [],
        guildOf: async () => null,
      },
    });
    void store;

    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    await a.next();
    await b.next();

    // region/move 전에는 room 생략 및 명시 local 모두 저장·전달되지 않는다
    a.ws.send(JSON.stringify({ t: 'chat', text: '미동기화 생략' }));
    a.ws.send(JSON.stringify({ t: 'chat', text: '미동기화 명시', room: 'local' }));
    await new Promise(r => setTimeout(r, 40));
    expect(saveCalls).toEqual([]);
    expect(a.messages).toEqual([]);
    expect(b.messages).toEqual([]);

    // 두 연결이 같은 지역으로 동기화한 뒤에는 정상 저장·중계된다
    a.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    b.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    await a.next(); // localHistory
    await b.next(); // localHistory

    a.ws.send(JSON.stringify({ t: 'chat', text: '동기화 후' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'local', line: { text: '동기화 후' } });
    expect(await b.next()).toMatchObject({ t: 'chat', room: 'local', line: { text: '동기화 후' } });
    expect(saveCalls).toEqual([{ room: 'local', region: 'pacific', text: '동기화 후' }]);
  });
});

describe('멀티 파드 실시간 중계', () => {
  async function startPod(
    bus: InProcessLiveBus,
    podId: string,
    sharedChat?: ChatFake,
    extra: Partial<LiveOptions> = {},
  ) {
    const server = createServer();
    const chat: ChatFake = sharedChat ?? {
      lines: [], localLines: new Map(), restricted: new Set(), blocks: new Map(), guilds: new Map(), guildLines: new Map(),
    };
    let seq = 0;
    const live = attachLive(server, {
      origin: ORIGIN,
      stale: ({ build }) => build !== BUILD,
      bus,
      podId,
      authenticate: async (req) => {
        const cookie = req.headers.cookie;
        if (!cookie) return null;
        const guest = cookie.startsWith('guest:');
        const uid = guest ? cookie.slice('guest:'.length) : cookie;
        return { uid, nick: `n-${uid}`, boat: 2, fame: 100, guest };
      },
      chat: {
        save: async (user, text, guild, room: ChatRoom = 'local', region: string | null = null) => {
          if (chat.restricted.has(user.uid)) return { ok: false, code: 'chat-restricted' };
          if (room === 'guild' && (!guild || chat.guilds.get(user.uid) !== guild)) return { ok: false, code: 'chat-no-guild' };
          const line = { id: ++seq, uid: user.uid, nick: user.nick, text, at: '2030-01-01T00:00:00.000Z' };
          if (room === 'global') chat.lines.push(line);
          else if (room === 'guild' && guild) chat.guildLines.set(guild, [...chat.guildLines.get(guild) ?? [], line]);
          else if (room === 'local' && region) chat.localLines.set(region, [...chat.localLines.get(region) ?? [], line]);
          return { ok: true, line, room, region, guild };
        },
        recent: async (uid, _limit, guild) => (guild === null ? chat.lines : chat.guildLines.get(guild) ?? [])
          .filter(l => !(chat.blocks.get(uid) ?? []).includes(l.uid)).slice(-CHAT_RECENT),
        recentLocal: async (uid, region) => (chat.localLines.get(region) ?? [])
          .filter(l => !(chat.blocks.get(uid) ?? []).includes(l.uid)).slice(-CHAT_RECENT),
        blocked: async (uid) => chat.blocks.get(uid) ?? [],
        guildOf: async (uid) => chat.guilds.get(uid) ?? null,
      },
      recordSession: () => {},
      savePosition: () => {},
      ...extra,
    });
    await listen(server);
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}${LIVE_PATH}?build=${BUILD}&version=0.0.0`;
    return {
      url,
      live,
      chat,
      stop: async () => {
        await live.close();
        server.closeAllConnections();
        await new Promise((r) => server.close(r));
      },
    };
  }

  // 재연결 준비를 시험에서 직접 일으키는 버스
  class ReadyBus extends InProcessLiveBus {
    private readonly readyHandlers = new Set<() => void>();

    onReady(handler: () => void): () => void {
      this.readyHandlers.add(handler);
      return () => { this.readyHandlers.delete(handler); };
    }

    triggerReady(): void {
      for (const handler of this.readyHandlers) handler();
    }
  }

  it('파드 A와 B 간 이동·정지·입력중·떠남과 hello.others를 교차 중계한다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const a = connect(podA.url, 'u1');
    const b = connect(podB.url, 'u2');
    await a.next(); // hello
    await b.next(); // hello

    b.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 20, y: 24, dir: 1, line: false }));
    await a.next(); // join u2

    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 12, y: 24, dir: 1, line: false }));
    expect(await b.next()).toMatchObject({ t: 'join', presence: { uid: 'u1', region: 'world', x: 12, y: 24 } });

    a.ws.send(JSON.stringify({ t: 'typing', on: true }));
    expect(await b.next()).toEqual({ t: 'typing', uid: 'u1', on: true });

    a.ws.send(JSON.stringify({ t: 'stop' }));
    expect(await b.next()).toEqual({ t: 'stop', uid: 'u1' });

    // 새로 파드 B에 접속하는 u3는 hello.others에 파드 A의 u1과 파드 B의 u2를 중복 없이 포함해 받는다
    const c = connect(podB.url, 'u3');
    const helloC = await c.next();
    expect(helloC).toMatchObject({ t: 'hello', you: 'u3' });
    if (helloC.t === 'hello') {
      expect(helloC.others.map(o => o.uid).sort()).toEqual(['u1', 'u2']);
    }

    a.ws.close();
    await a.closed;
    expect(await b.next()).toEqual({ t: 'leave', uid: 'u1' });
  });

  it('다른 파드에 늦게 접속한 사람도 방치 중인 플레이어의 경과 시간을 hello.others로 받는다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const a = connect(podA.url, 'u1');
    await a.next(); // hello
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 12, y: 24, dir: 1, line: true, idleMs: 5000 }));
    await new Promise(r => setTimeout(r, 20));

    const b = connect(podB.url, 'u2');
    const hello = await b.next();
    expect(hello.t).toBe('hello');
    if (hello.t === 'hello') {
      const u1 = hello.others.find(o => o.uid === 'u1');
      expect(u1?.idleMs).toBeGreaterThanOrEqual(5000);
      expect(u1?.idleMs).toBeLessThan(7000);
    }
  });

  it('파드 A와 B 간 채팅(전체·지역·길드·차단)을 교차 중계한다', async () => {
    const bus = new InProcessLiveBus();
    const sharedChat: ChatFake = {
      lines: [], localLines: new Map(), restricted: new Set(),
      blocks: new Map([['u3', ['u1']]]),
      guilds: new Map([['u1', 'g1'], ['u2', 'g1']]),
      guildLines: new Map(),
    };
    const podA = await startPod(bus, 'pod-a', sharedChat);
    const podB = await startPod(bus, 'pod-b', sharedChat);
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const a = connect(podA.url, 'u1');
    const b = connect(podB.url, 'u2');
    const c = connect(podB.url, 'u3');
    await a.next();
    await b.next();
    await c.next();

    a.ws.send(JSON.stringify({ t: 'region', region: 'village' }));
    b.ws.send(JSON.stringify({ t: 'region', region: 'village' }));
    c.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    await a.next();
    await b.next();
    await c.next();

    // 지역 채팅: 같은 지역 b만 받고, 다른 지역·차단한 c는 받지 못한다
    a.ws.send(JSON.stringify({ t: 'chat', text: '안녕 마을', room: 'local' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'local', line: { text: '안녕 마을' } });
    expect(await b.next()).toMatchObject({ t: 'chat', room: 'local', line: { text: '안녕 마을' } });

    // 길드 채팅: 같은 길드 b만 받는다
    a.ws.send(JSON.stringify({ t: 'chat', text: '길드 인사', room: 'guild' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'guild', line: { text: '길드 인사' } });
    expect(await b.next()).toMatchObject({ t: 'chat', room: 'guild', line: { text: '길드 인사' } });

    // 전체 채팅: b는 받고, u1을 차단한 c는 받지 않는다
    a.ws.send(JSON.stringify({ t: 'chat', text: '전체 인사', room: 'global' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '전체 인사' } });
    expect(await b.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '전체 인사' } });

    await new Promise(r => setTimeout(r, 40));
    expect(c.messages).toEqual([]);
  });

  it('다른 파드에서 같은 계정이 접속해도 구 파드 연결을 닫지 않고, 계정 온라인 명부는 하나로 유지한다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const first = connect(podA.url, 'u1');
    await first.next();
    first.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 5, y: 5, dir: 1, line: false }));
    await new Promise(r => setTimeout(r, 20));
    expect(await bus.isUserOnline('u1')).toBe(true);

    const second = connect(podB.url, 'u1');
    await second.next();
    await new Promise(r => setTimeout(r, 20));
    expect(first.ws.readyState).toBe(WebSocket.OPEN);

    // 두 파드의 연결 중 마지막으로 움직인 연결의 프레즌스가 남는다
    second.ws.send(JSON.stringify({ t: 'move', region: 'pacific', x: 30, y: 40, dir: 1, line: false }));
    await new Promise(r => setTimeout(r, 30));
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.presenceOf('u1')).toMatchObject({ uid: 'u1', region: 'pacific', x: 30, y: 40 });

    // 한 파드의 연결만 끊기면 다른 파드가 들고 있으므로 온라인 명부는 남는다
    first.ws.close();
    await first.closed;
    await new Promise(r => setTimeout(r, 30));
    expect(await bus.isUserOnline('u1')).toBe(true);

    // 마지막 연결이 끊기면 명부를 지운다
    second.ws.close();
    await second.closed;
    await vi.waitFor(async () => expect(await bus.isUserOnline('u1')).toBe(false));
  });

  it('두 파드에 걸친 계정에서 나중에 붙은 파드의 연결이 먼저 끊겨도 온라인이 유지된다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const observer = connect(podA.url, 'watch');
    await observer.next(); // hello
    const first = connect(podA.url, 'u1');
    await first.next();
    first.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 5, y: 5, dir: 1, line: false }));
    expect(await observer.next()).toMatchObject({ t: 'join', presence: { uid: 'u1' } });

    const second = connect(podB.url, 'u1');
    await second.next();
    await new Promise(r => setTimeout(r, 20));

    // 나중에 붙은 파드의 연결만 끊긴다 — 다른 파드 연결이 남아 있으므로 떠남을 알리지 않는다
    second.ws.close();
    await second.closed;
    await new Promise(r => setTimeout(r, 50));
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(observer.messages.some(m => m.t === 'leave' && m.uid === 'u1')).toBe(false);

    // 마지막 연결이 끊기면 한 번 떠남을 알린다
    first.ws.close();
    await first.closed;
    await vi.waitFor(async () => expect(await bus.isUserOnline('u1')).toBe(false));
    await vi.waitFor(() => expect(observer.messages.filter(m => m.t === 'leave' && m.uid === 'u1')).toHaveLength(1));
  });

  it('프레즌스를 남긴 파드가 먼저 끊겨도 마지막 연결이 끊기면 떠남을 알리고 프레즌스를 지운다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const observer = connect(podB.url, 'watch');
    await observer.next(); // hello
    const owner = connect(podA.url, 'u1');
    await owner.next();
    owner.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 5, y: 5, dir: 1, line: true }));
    expect(await observer.next()).toMatchObject({ t: 'join', presence: { uid: 'u1' } });

    // 마지막 연결은 위치를 보낸 적이 없다 — 프레즌스는 앞 파드의 것이 남아 있다
    const last = connect(podB.url, 'u1');
    await last.next();
    await new Promise(r => setTimeout(r, 20));
    expect(await bus.presenceOf('u1')).not.toBeNull();

    // 프레즌스를 남긴 파드가 먼저 끊겨도 다른 파드가 온라인이므로 프레즌스와 온라인을 유지한다
    owner.ws.close();
    await owner.closed;
    await new Promise(r => setTimeout(r, 50));
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.presenceOf('u1')).not.toBeNull();
    expect(observer.messages.some(m => m.t === 'leave' && m.uid === 'u1')).toBe(false);

    // 마지막 연결이 위치를 보낸 적 없어도 떠남을 한 번 알리고 남은 프레즌스를 지운다
    last.ws.close();
    await last.closed;
    await vi.waitFor(async () => expect(await bus.isUserOnline('u1')).toBe(false));
    await vi.waitFor(async () => expect(await bus.presenceOf('u1')).toBeNull());
    await vi.waitFor(() => expect(observer.messages.filter(m => m.t === 'leave' && m.uid === 'u1')).toHaveLength(1));
  });

  it('실시간 서버를 닫으면 다른 파드에 떠남을 알리고 공유 명부를 지운다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podB.stop(); await bus.close(); };

    const observer = connect(podB.url, 'watch');
    await observer.next(); // hello
    const a = connect(podA.url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 5, y: 5, dir: 1, line: true }));
    expect(await observer.next()).toMatchObject({ t: 'join', presence: { uid: 'u1' } });
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.presenceOf('u1')).not.toBeNull();

    await podA.live.close();
    await vi.waitFor(async () => expect(await bus.isUserOnline('u1')).toBe(false));
    await vi.waitFor(async () => expect(await bus.presenceOf('u1')).toBeNull());
    await vi.waitFor(() => expect(observer.messages.filter(m => m.t === 'leave' && m.uid === 'u1')).toHaveLength(1));
  });

  it('저장소 재연결 준비가 되면 접속 중인 연결의 온라인·프레즌스를 다시 등록한다', async () => {
    const bus = new ReadyBus();
    const pod = await startPod(bus, 'pod-a');
    cleanup = async () => { await pod.stop(); await bus.close(); };

    const a = connect(pod.url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 5, y: 5, dir: 1, line: true }));
    await new Promise(r => setTimeout(r, 20));
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.presenceOf('u1')).not.toBeNull();

    // 재시작으로 공유 상태가 사라진 뒤 재연결 준비가 온다
    await bus.removePresence('u1');
    await bus.removeOnline('u1');
    expect(await bus.isUserOnline('u1')).toBe(false);
    expect(await bus.presenceOf('u1')).toBeNull();

    bus.triggerReady();
    await vi.waitFor(async () => expect(await bus.isUserOnline('u1')).toBe(true));
    await vi.waitFor(async () => expect(await bus.presenceOf('u1')).not.toBeNull());
  });

  it('같은 계정이 두 파드에 있어도 포획 연출을 한 번만 보낸다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const observerA = connect(podA.url, 'watch-a');
    const observerB = connect(podB.url, 'watch-b');
    await observerA.next();
    await observerB.next();
    observerA.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 1, y: 1, dir: 1, line: false }));
    observerB.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 2, y: 2, dir: 1, line: false }));

    const a = connect(podA.url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 5, y: 5, dir: 1, line: false }));
    const b = connect(podB.url, 'u1');
    await b.next();
    b.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 15, y: 15, dir: 1, line: false }));
    await new Promise(r => setTimeout(r, 40));

    await bus.broadcastCatchFx('u1', { fishId: 'carp', form: 'normal' });
    await new Promise(r => setTimeout(r, 50));

    expect(observerA.messages.filter(m => m.t === 'catchFx' && m.uid === 'u1')).toHaveLength(1);
    expect(observerB.messages.filter(m => m.t === 'catchFx' && m.uid === 'u1')).toHaveLength(1);
  });

  it('같은 계정이 두 파드에서 동시에 전체 채팅을 보내도 쿨다운을 한 번만 통과시킨다', async () => {
    const store = new Map<string, string>();
    const cooldownClient = {
      status: 'ready',
      async get(key: string) { return store.get(key) ?? null; },
      async psetex(key: string, _ms: number, value: string) { store.set(key, value); return 'OK'; },
      async set(key: string, value: string, _mode: 'PX', _ttl: number, _nx: 'NX') {
        if (store.has(key)) return null;
        store.set(key, value);
        return 'OK';
      },
      async del(key: string) { return store.delete(key) ? 1 : 0; },
    };
    const sharedChat: ChatFake = {
      lines: [], localLines: new Map(), restricted: new Set(), blocks: new Map(), guilds: new Map(), guildLines: new Map(),
    };
    const globalCooldownLimiter = createSharedCooldown({
      prefix: 'ws-global-cd',
      cooldownMs: 10_000,
      env: 'preview',
      client: cooldownClient,
    });
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a', sharedChat, { globalCooldownLimiter });
    const podB = await startPod(bus, 'pod-b', sharedChat, { globalCooldownLimiter });
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const a = connect(podA.url, 'u1');
    const b = connect(podB.url, 'u1');
    await a.next();
    await b.next();

    a.ws.send(JSON.stringify({ t: 'chat', text: '동시 가', room: 'global' }));
    b.ws.send(JSON.stringify({ t: 'chat', text: '동시 나', room: 'global' }));
    await new Promise(r => setTimeout(r, 80));

    // 한 요청만 저장되고 다른 요청은 전체 채팅 쿨다운으로 거부된다
    expect(sharedChat.lines).toHaveLength(1);
    const errors = [...a.messages, ...b.messages].filter(m => m.t === 'error' && m.code === 'chat-global-cooldown');
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('버스 이벤트(notifyUser/broadcastCatchFx/setBlocked/setNick)를 타 파드 연결에 반영한다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const a = connect(podA.url, 'u1');
    const b = connect(podB.url, 'u2');
    await a.next();
    await b.next();

    a.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 10, y: 20, dir: 1, line: false }));
    b.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 15, y: 25, dir: 1, line: false }));
    await b.next(); // join u1
    await a.next(); // join u2

    await bus.notifyUser('u2', { t: 'mail' });
    expect(await b.next()).toEqual({ t: 'mail' });

    await bus.broadcastCatchFx('u1', { fishId: 'carp', form: 'normal' });
    expect(await b.next()).toMatchObject({ t: 'catchFx', uid: 'u1', region: 'world', fishId: 'carp' });

    await bus.setNick('u1', '새닉네임');
    expect(await a.next()).toEqual({ t: 'nick', uid: 'u1', nick: '새닉네임' });
    expect(await b.next()).toEqual({ t: 'nick', uid: 'u1', nick: '새닉네임' });

    await bus.setBlocked('u2', ['u1']);
    a.ws.send(JSON.stringify({ t: 'chat', text: '차단됨', room: 'local' }));
    expect(await a.next()).toMatchObject({ t: 'chat', line: { text: '차단됨' } });
    await new Promise(r => setTimeout(r, 30));
    expect(b.messages).toEqual([]);
  });

  it('공유 레이트리미터로 파드 간 채팅 쿨다운과 25건 제한을 합산한다', async () => {
    const bus = new InProcessLiveBus();
    // 인메모리 mock Redis로 두 파드가 같은 슬라이딩 윈도우·쿨다운 저장소를 공유하는 상황 재현
    const zsets = new Map<string, Array<{ score: number; member: string }>>();
    const kv = new Map<string, string>();
    const sharedClient = {
      status: 'ready',
      async eval(_script: string, _numkeys: number, ...args: (string | number)[]) {
        const key = String(args[0]);
        const cutoff = Number(args[1]);
        const now = Number(args[2]);
        const member = String(args[3]);
        const max = Number(args[4]);
        const windowMs = Number(args[5]);
        const list = (zsets.get(key) ?? []).filter(e => e.score > cutoff);
        if (list.length >= max) {
          zsets.set(key, list);
          const oldest = list[0]?.score ?? now;
          return [0, Math.max(1, oldest + windowMs - now)];
        }
        zsets.set(key, [...list, { score: now, member }]);
        return [1, 0];
      },
      async get(key: string) {
        return kv.get(key) ?? null;
      },
      async psetex(key: string, _ms: number, value: string) {
        kv.set(key, value);
        return 'OK';
      },
      async set(key: string, value: string, _mode: 'PX', _ttl: number, _nx: 'NX') {
        if (kv.has(key)) return null;
        kv.set(key, value);
        return 'OK';
      },
      async del(key: string) { return kv.delete(key) ? 1 : 0; },
    };
    const makeLimiters = () => ({
      chatLimiter: createSharedSlidingRateLimiter({
        prefix: 'ws-chat', windowMs: 10_000, max: CHAT_RATE_MAX, client: sharedClient,
      }),
      globalCooldownLimiter: createSharedCooldown({
        prefix: 'ws-global-cd', cooldownMs: GLOBAL_CHAT_COOLDOWN_MS, client: sharedClient,
      }),
    });

    const podA = await startPod(bus, 'pod-a', undefined, makeLimiters());
    const podB = await startPod(bus, 'pod-b', undefined, makeLimiters());
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const a = connect(podA.url, 'u1');
    await a.next();
    a.ws.send(JSON.stringify({ t: 'chat', text: '첫 전체', room: 'global' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '첫 전체' } });

    // 파드 B로 재접속해도 10초 전체 쿨다운이 공유되어 차단된다
    const b = connect(podB.url, 'u1');
    await b.next();
    b.ws.send(JSON.stringify({ t: 'chat', text: '두번째 전체', room: 'global' }));
    expect(await b.next()).toMatchObject({ t: 'error', code: 'chat-global-cooldown' });
  });

  it('chat.save가 실패하면 공유 전체 채팅 쿨다운을 소모하지 않는다', async () => {
    const bus = new InProcessLiveBus();
    const sharedChat: ChatFake = {
      lines: [], localLines: new Map(), restricted: new Set(['u1']), blocks: new Map(), guilds: new Map(), guildLines: new Map(),
    };
    const kv = new Map<string, string>();
    const sharedClient = {
      status: 'ready',
      async get(key: string) { return kv.get(key) ?? null; },
      async psetex(key: string, _ms: number, value: string) { kv.set(key, value); return 'OK'; },
      async set(key: string, value: string, _mode: 'PX', _ttl: number, _nx: 'NX') {
        if (kv.has(key)) return null;
        kv.set(key, value);
        return 'OK';
      },
      async del(key: string) { return kv.delete(key) ? 1 : 0; },
    };
    const globalCooldownLimiter = createSharedCooldown({
      prefix: 'ws-global-cd', cooldownMs: GLOBAL_CHAT_COOLDOWN_MS, client: sharedClient,
    });

    const podA = await startPod(bus, 'pod-a', sharedChat, { globalCooldownLimiter });
    cleanup = async () => { await podA.stop(); await bus.close(); };

    const a = connect(podA.url, 'u1');
    await a.next();

    // 저장 거부(chat-restricted) 시 쿨다운이 기록되지 않는다
    a.ws.send(JSON.stringify({ t: 'chat', text: '실패 메시지', room: 'global' }));
    expect(await a.next()).toEqual({ t: 'error', code: 'chat-restricted' });
    expect(kv.size).toBe(0);

    // 제한 해제 후 즉시 다시 보내면 쿨다운 없이 전송된다
    sharedChat.restricted.delete('u1');
    a.ws.send(JSON.stringify({ t: 'chat', text: '성공 메시지', room: 'global' }));
    expect(await a.next()).toMatchObject({ t: 'chat', room: 'global', line: { text: '성공 메시지' } });
    expect(kv.size).toBe(1);
  });

  it('다른 파드가 같은 계정을 온라인으로 들고 있으면 떠남을 알리지 않고, 마지막 연결이 끊기면 프레즌스와 명부를 지운다', async () => {
    const bus = new InProcessLiveBus();
    const removePresenceSpy = vi.spyOn(bus, 'removePresence');
    const releaseOnlineSpy = vi.spyOn(bus, 'releaseOnline');
    const onDisconnectA = vi.fn();
    const onDisconnectB = vi.fn();

    const podA = await startPod(bus, 'pod-a', undefined, { onUserDisconnect: onDisconnectA });
    const podB = await startPod(bus, 'pod-b', undefined, { onUserDisconnect: onDisconnectB });
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const watcher = connect(podA.url, 'u9');
    await watcher.next();
    const first = connect(podA.url, 'u1');
    await first.next();
    first.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 5, y: 5, dir: 1, line: false }));
    expect((await watcher.next()).t).toBe('join');

    const second = connect(podB.url, 'u1');
    await second.next();

    // 파드 A에 남은 연결이 없어도 파드 B가 같은 계정을 들고 있으므로 떠남 알림 없이 파드 A 항목만 지운다
    first.ws.close();
    await first.closed;
    await new Promise(r => setTimeout(r, 30));
    expect(onDisconnectA).not.toHaveBeenCalled();
    expect(releaseOnlineSpy).toHaveBeenCalledWith('u1', 'pod-a');
    expect(removePresenceSpy).not.toHaveBeenCalled();
    expect(watcher.messages).toEqual([]);

    // 마지막 연결이 끊기면 프레즌스와 남은 명부를 지우고 떠남을 알린다
    second.ws.close();
    await second.closed;
    await vi.waitFor(() => expect(onDisconnectB).toHaveBeenCalledWith('u1'));
    expect(releaseOnlineSpy).toHaveBeenCalledWith('u1', 'pod-b');
    expect(removePresenceSpy).toHaveBeenCalledWith('u1');
  });

  it('파드 간 계정 상한(4)과 게스트 상한(2)을 넘으면 원격 파드의 가장 오래된 연결을 evictConn(4000)으로 종료한다', async () => {
    const bus = new InProcessLiveBus();
    const podA = await startPod(bus, 'pod-a');
    const podB = await startPod(bus, 'pod-b');
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    // 계정 연결 4개(파드 A 2개, 파드 B 2개) 뒤 파드 B에 5번째 연결 -> 파드 A의 가장 오래된 연결이 4000으로 닫힌다
    const m1 = connect(podA.url, 'u1'); await m1.next();
    await new Promise(r => setTimeout(r, 5));
    const m2 = connect(podA.url, 'u1'); await m2.next();
    await new Promise(r => setTimeout(r, 5));
    const m3 = connect(podB.url, 'u1'); await m3.next();
    await new Promise(r => setTimeout(r, 5));
    const m4 = connect(podB.url, 'u1'); await m4.next();
    await new Promise(r => setTimeout(r, 5));
    expect(LIVE_MAX_CONNECTIONS_PER_ACCOUNT).toBe(4);

    const m5 = connect(podB.url, 'u1'); await m5.next();
    expect(await m1.closed).toBe(LIVE_CLOSE_REPLACED);
    expect(podA.live.stats().evictAccountCap).toBe(1);
    expect(m2.ws.readyState).toBe(WebSocket.OPEN);
    expect(m3.ws.readyState).toBe(WebSocket.OPEN);
    expect(m4.ws.readyState).toBe(WebSocket.OPEN);
    expect(m5.ws.readyState).toBe(WebSocket.OPEN);

    // 게스트 연결 2개(파드 A 1개, 파드 B 1개) 뒤 파드 B에 3번째 연결 -> 파드 A의 게스트 연결이 4000으로 닫힌다
    expect(LIVE_MAX_CONNECTIONS_PER_GUEST).toBe(2);
    const g1 = connect(podA.url, 'guest:g1'); await g1.next();
    await new Promise(r => setTimeout(r, 5));
    const g2 = connect(podB.url, 'guest:g1'); await g2.next();
    await new Promise(r => setTimeout(r, 5));
    const g3 = connect(podB.url, 'guest:g1'); await g3.next();
    expect(await g1.closed).toBe(LIVE_CLOSE_REPLACED);
    expect(podA.live.stats().evictGuestCap).toBe(1);
    expect(g2.ws.readyState).toBe(WebSocket.OPEN);
    expect(g3.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('멀티 파드 중계에서도 world Plane 2 이동은 AoI·같은 길드 비게스트에게만 전달하고 원거리 비길드원은 필터링한다', async () => {
    const bus = new InProcessLiveBus();
    const sharedChat: ChatFake = {
      lines: [], localLines: new Map(), restricted: new Set(), blocks: new Map(),
      guilds: new Map([['u1', 'g1'], ['u-guild', 'g1']]),
      guildLines: new Map(),
    };
    const podA = await startPod(bus, 'pod-a', sharedChat);
    const podB = await startPod(bus, 'pod-b', sharedChat);
    cleanup = async () => { await podA.stop(); await podB.stop(); await bus.close(); };

    const mover = connect(podA.url, 'u1');
    const near = connect(podB.url, 'u-near');
    const far = connect(podB.url, 'u-far');
    const guildFar = connect(podB.url, 'u-guild');
    const guest = connect(podB.url, 'guest:g1');
    await mover.next(); await near.next(); await far.next(); await guildFar.next(); await guest.next();

    near.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 200, y: 200, dir: 0, line: false }));
    far.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 5000, y: 200, dir: 0, line: false }));
    guildFar.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 5500, y: 200, dir: 0, line: false }));
    await new Promise(r => setTimeout(r, 40));

    // 첫 move는 Plane 1(join)이라 비게스트 전원에게 도달
    mover.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 100, y: 200, dir: 1, line: false }));
    await vi.waitFor(() => {
      expect(near.messages.some(m => m.t === 'join' && m.presence.uid === 'u1')).toBe(true);
      expect(far.messages.some(m => m.t === 'join' && m.presence.uid === 'u1')).toBe(true);
      expect(guildFar.messages.some(m => m.t === 'join' && m.presence.uid === 'u1')).toBe(true);
    });
    near.messages.length = 0;
    far.messages.length = 0;
    guildFar.messages.length = 0;

    // 같은 zone/look/line의 Plane 2 move -> near·guildFar만 수신, far는 필터링, guest는 0건
    mover.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 120, y: 200, dir: 1, line: false }));
    await vi.waitFor(() => {
      expect(near.messages.some(m => m.t === 'move' && m.uid === 'u1' && m.x === 120)).toBe(true);
      expect(guildFar.messages.some(m => m.t === 'move' && m.uid === 'u1' && m.x === 120)).toBe(true);
    });
    await new Promise(r => setTimeout(r, 30));
    expect(far.messages.filter(m => m.t === 'move' && m.uid === 'u1')).toEqual([]);
    expect(guest.messages.filter(m => m.t === 'join' || m.t === 'move')).toEqual([]);
    expect(podB.live.stats().filteredMoveFrames).toBeGreaterThanOrEqual(1);
    expect(podB.live.stats().outboundMoveFrames).toBeGreaterThanOrEqual(2);
  });
});

describe('parsePositiveIntEnv', () => {
  it('유효한 양의 정수만 채택하고 그 외 값은 기본값으로 폴백한다', () => {
    expect(parsePositiveIntEnv('500', 100)).toBe(500);
    expect(parsePositiveIntEnv(' 42 ', 100)).toBe(42);
    expect(parsePositiveIntEnv(undefined, 100)).toBe(100);
    expect(parsePositiveIntEnv('', 100)).toBe(100);
    expect(parsePositiveIntEnv('0', 100)).toBe(100);
    expect(parsePositiveIntEnv('-5', 100)).toBe(100);
    expect(parsePositiveIntEnv('12.5', 100)).toBe(100);
    expect(parsePositiveIntEnv('50px', 100)).toBe(100);
  });
});

describe('연결 상한·동시 업그레이드 보호·게스트 격리·2-평면 AoI·백프레셔·DB 부하 절감', () => {
  it('파드 연결 상한에 도달하면 인증·채팅 조회와 500 지표 보고 없이 503 + Retry-After: 5로 거부한다', async () => {
    const authenticate = vi.fn(async (req) => {
      const uid = req.headers.cookie;
      return uid ? { uid, nick: `n-${uid}`, boat: 2, fame: 100, guest: false } : null;
    });
    const recent = vi.fn(async () => []);
    const onReject = vi.fn();
    const { url, live } = await start({
      maxConnectionsPerPod: 2,
      authenticate,
      chat: {
        save: async () => null,
        recent,
        blocked: async () => [],
        guildOf: async () => null,
      },
      metrics: { onUpgradeOk: () => {}, onReject, onClose: () => {} },
    });

    const c1 = connect(url, 'u1'); await c1.next();
    const c2 = connect(url, 'u2'); await c2.next();
    expect(authenticate).toHaveBeenCalledTimes(2);
    expect(recent).toHaveBeenCalledTimes(2);

    const res = await rejectedWithHeaders(url, 'u3');
    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(authenticate).toHaveBeenCalledTimes(2);
    expect(recent).toHaveBeenCalledTimes(2);
    expect(onReject).not.toHaveBeenCalled();
    expect(live.stats().rejectCapPod).toBe(1);
    expect(live.stats().connectionsTotal).toBe(2);
  });

  it('게스트 연결 상한이 차도 로그인 계정은 정상 접속하고, 게스트는 차단·길드·프레즌스 조회를 생략한다', async () => {
    const blocked = vi.fn(async () => []);
    const guildOf = vi.fn(async () => null);
    const bus = new InProcessLiveBus();
    const listPresenceSpy = vi.spyOn(bus, 'listPresence');
    const recent = vi.fn(async () => []);
    const { url, live } = await start({
      bus,
      maxGuestConnectionsPerPod: 2,
      maxConnectionsPerPod: 10,
      chat: { save: async () => null, recent, blocked, guildOf },
    });

    const g1 = connect(url, 'guest:g1'); await g1.next();
    const g2 = connect(url, 'guest:g2'); await g2.next();
    expect(blocked).not.toHaveBeenCalled();
    expect(guildOf).not.toHaveBeenCalled();
    expect(listPresenceSpy).not.toHaveBeenCalled();
    expect(recent).toHaveBeenCalledTimes(2);

    // 3번째 게스트는 503으로 거부되고 채팅 조회도 호출하지 않는다
    const rejectedGuest = await rejectedWithHeaders(url, 'guest:g3');
    expect(rejectedGuest.status).toBe(503);
    expect(rejectedGuest.headers['retry-after']).toBe('5');
    expect(recent).toHaveBeenCalledTimes(2);
    expect(live.stats().rejectCapGuest).toBe(1);
    expect(live.stats().connectionsGuest).toBe(2);

    // 로그인 계정은 게스트 상한과 무관하게 정상 연결된다
    const member = connect(url, 'u1');
    expect((await member.next()).t).toBe('hello');
    expect(live.stats().connectionsMember).toBe(1);
    expect(live.stats().connectionsTotal).toBe(3);
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(guildOf).toHaveBeenCalledTimes(1);
    expect(listPresenceSpy).toHaveBeenCalledTimes(1);
  });

  it('진행 중 업그레이드 상한을 넘으면 503으로 거부하고, 느린 인증 완료·예외 뒤 inFlightUpgrades가 0으로 복구된다', async () => {
    const resolvers: Array<{ resolve: (u: { uid: string; nick: string; boat: number; fame: number; guest: boolean } | null) => void; reject: (err: Error) => void }> = [];
    const { url, live } = await start({
      maxInFlightUpgradesPerPod: 2,
      authenticate: () => new Promise((resolve, reject) => { resolvers.push({ resolve, reject }); }),
    });

    const c1 = connect(url, 'u1');
    const c2 = connect(url, 'u2');
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    expect(live.stats().inFlightUpgrades).toBe(2);

    const r3 = await rejectedWithHeaders(url, 'u3');
    expect(r3.status).toBe(503);
    expect(r3.headers['retry-after']).toBe('5');
    expect(live.stats().rejectCapInFlight).toBe(1);

    // 하나는 성공, 하나는 예외로 종료
    resolvers[0].resolve({ uid: 'u1', nick: 'n-u1', boat: 1, fame: 0, guest: false });
    resolvers[1].reject(new Error('auth-fail'));
    expect((await c1.next()).t).toBe('hello');
    await new Promise(r => setTimeout(r, 30));
    void c2;
    expect(live.stats().inFlightUpgrades).toBe(0);
  });

  it('게스트는 hello.others가 비어 있고 모든 피어 이동·외형·배·길드·연출 메시지를 받지 않으며 전체·마을 채팅과 공지만 수신한다', async () => {
    const { url, live } = await start();
    const u1 = connect(url, 'u1');
    const u2 = connect(url, 'u2');
    await u1.next(); await u2.next();

    u1.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 100, y: 100, dir: 1, line: false }));
    await u2.next(); // join u1

    const g = connect(url, 'guest:g1');
    const gHello = await g.next();
    expect(gHello).toMatchObject({ t: 'hello', you: 'g1', others: [] });

    // 게스트의 region 변경은 village만 허용
    g.ws.send(JSON.stringify({ t: 'region', region: 'pacific' }));
    g.ws.send(JSON.stringify({ t: 'region', region: 'village' }));
    expect(await g.next()).toEqual({ t: 'localHistory', region: 'village', lines: [] });

    // 비게스트 활동: move, stop, typing, nick, boat, guildName, catchFx, leave 모두 게스트에게 가지 않는다
    u1.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 120, y: 100, dir: 1, line: true }));
    u1.ws.send(JSON.stringify({ t: 'typing', on: true }));
    u1.ws.send(JSON.stringify({ t: 'stop' }));
    live.setNick('u1', '새닉');
    live.setBoat('u1', 4);
    live.setGuild('u1', 'guild-1', '바다길드');
    live.broadcastCatchFx('u1', { fishId: 'tuna', form: 'normal' });

    // 게스트는 전체 채팅·마을 지역 채팅·공지만 받는다
    u2.ws.send(JSON.stringify({ t: 'region', region: 'village' }));
    await u2.next(); // localHistory
    u2.ws.send(JSON.stringify({ t: 'chat', text: '마을 인사', room: 'local' }));
    u2.ws.send(JSON.stringify({ t: 'chat', text: '전체 인사', room: 'global' }));
    live.sendToAll({ t: 'notices', notices: [] });
    u1.ws.close();
    await u1.closed;

    const received: ServerMessage[] = [];
    received.push(await g.next());
    received.push(await g.next());
    received.push(await g.next());
    await new Promise(r => setTimeout(r, 30));
    received.push(...g.messages);

    const forbidden = new Set(['join', 'move', 'stop', 'leave', 'typing', 'nick', 'boat', 'guildName', 'catchFx']);
    expect(received.filter(m => forbidden.has(m.t))).toEqual([]);
    expect(received.map(m => m.t).sort()).toEqual(['chat', 'chat', 'notices']);
  });

  it('마을 체류 이동은 브로드캐스트하지 않고, championship은 같은 구역 비게스트에게만 고빈도 이동을 전달한다', async () => {
    const saved: Array<{ uid: string; region: string; x: number; y: number }> = [];
    const { url, live } = await start({
      positionSaveMs: 0,
      savePosition: (uid, pos) => { saved.push({ uid, ...pos }); },
    });
    const a = connect(url, 'u1');
    const b = connect(url, 'u2');
    const c = connect(url, 'u3');
    await a.next(); await b.next(); await c.next();

    // 마을 첫 진입은 join(Plane 1)으로 전달
    a.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 10, y: 10, dir: 0, line: false }));
    expect((await b.next()).t).toBe('join');
    expect((await c.next()).t).toBe('join');

    // 마을 안 연속 이동·stop·typing은 브로드캐스트하지 않지만 presence와 savePosition은 갱신한다
    a.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 20, y: 25, dir: 1, line: true }));
    a.ws.send(JSON.stringify({ t: 'typing', on: true }));
    a.ws.send(JSON.stringify({ t: 'stop' }));
    await vi.waitFor(() => expect(live.presenceOf('u1')).toMatchObject({ region: 'village', x: 20, y: 25, line: true }));
    await new Promise(r => setTimeout(r, 30));
    expect(b.messages).toEqual([]);
    expect(c.messages).toEqual([]);
    expect(saved.some(s => s.uid === 'u1' && s.region === 'village' && s.x === 20)).toBe(true);

    // championship 진입(Plane 1) 후 고빈도 이동은 championship의 b만 받고 world의 c는 받지 않는다
    b.ws.send(JSON.stringify({ t: 'move', region: 'championship', x: 50, y: 50, dir: 0, line: false }));
    c.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 50, y: 50, dir: 0, line: false }));
    await a.next(); await a.next();
    await b.next(); await c.next();

    a.ws.send(JSON.stringify({ t: 'move', region: 'championship', x: 60, y: 50, dir: 1, line: false }));
    expect(await b.next()).toMatchObject({ t: 'move', uid: 'u1', region: 'championship', x: 60 });
    expect(await c.next()).toMatchObject({ t: 'move', uid: 'u1', region: 'championship', x: 60 }); // region 전환은 Plane 1

    a.ws.send(JSON.stringify({ t: 'move', region: 'championship', x: 70, y: 50, dir: 1, line: false }));
    expect(await b.next()).toMatchObject({ t: 'move', uid: 'u1', region: 'championship', x: 70 });
    await new Promise(r => setTimeout(r, 30));
    expect(c.messages).toEqual([]);
  });

  it('world에서 Plane 1 전환(zone·look·line)은 원거리에도 전달하고, Plane 2 이동은 AoI·날짜변경선·같은 길드만 통과시킨다', async () => {
    const { url, live, chat: store } = await start();
    store.guilds.set('u1', 'g1').set('u-guild', 'g1');

    const mover = connect(url, 'u1');
    const near = connect(url, 'u-near');
    const wrapNear = connect(url, 'u-wrap');
    const far = connect(url, 'u-far');
    const guildFar = connect(url, 'u-guild');
    for (const cli of [mover, near, wrapNear, far, guildFar]) await cli.next();

    // 수신자 위치 배치: mover는 x=10, near는 x=1500, wrapNear는 x=11500(거리 30), far는 x=5000, guildFar는 x=6000
    near.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 1500, y: 500, dir: 0, line: false }));
    wrapNear.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 11_500, y: 500, dir: 0, line: false }));
    far.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 5000, y: 500, dir: 0, line: false }));
    guildFar.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 6000, y: 500, dir: 0, line: false }));
    mover.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 10, y: 500, dir: 1, line: false }));

    await vi.waitFor(() => {
      for (const cli of [near, wrapNear, far, guildFar]) {
        expect(cli.messages.filter(m => m.t === 'join')).toHaveLength(4);
      }
    });
    for (const cli of [near, wrapNear, far, guildFar]) cli.messages.length = 0;

    // Plane 2 이동 (같은 zone/look/line): near·wrapNear·guildFar만 수신, far는 필터링
    mover.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 15, y: 500, dir: 1, line: false }));
    expect(await near.next()).toMatchObject({ t: 'move', uid: 'u1', x: 15 });
    expect(await wrapNear.next()).toMatchObject({ t: 'move', uid: 'u1', x: 15 });
    expect(await guildFar.next()).toMatchObject({ t: 'move', uid: 'u1', x: 15 });
    await new Promise(r => setTimeout(r, 30));
    expect(far.messages).toEqual([]);
    expect(live.stats().filteredMoveFrames).toBeGreaterThanOrEqual(1);

    // Plane 1 전환 (line 변경): 원거리 far에게도 전달
    mover.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 15, y: 500, dir: 1, line: true }));
    expect(await far.next()).toMatchObject({ t: 'move', uid: 'u1', line: true });
    expect(await near.next()).toMatchObject({ t: 'move', uid: 'u1', line: true });
    expect(await wrapNear.next()).toMatchObject({ t: 'move', uid: 'u1', line: true });
    expect(await guildFar.next()).toMatchObject({ t: 'move', uid: 'u1', line: true });

    // Plane 1 전환 (zone 변경): 원거리 far에게도 전달
    mover.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'atlantic', x: 15, y: 500, dir: 1, line: true }));
    expect(await far.next()).toMatchObject({ t: 'move', uid: 'u1', zone: 'atlantic' });
  });

  it('송신 백프레셔 임계치(64 KiB)를 넘으면 휘발성 move만 드롭하고, 256 KiB 초과 시 느린 소비자를 종료한다', async () => {
    const { url, live } = await start();
    const sender = connect(url, 'u1');
    const slow = connect(url, 'u2');
    await sender.next(); await slow.next();

    sender.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 100, y: 100, dir: 0, line: false }));
    slow.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 120, y: 100, dir: 0, line: false }));
    await slow.next(); // join u1
    await sender.next(); // join u2

    let simulatedBuffered = 0;
    const bufferedSpy = vi.spyOn(WebSocket.prototype, 'bufferedAmount', 'get').mockImplementation(() => simulatedBuffered);
    try {
      // 64 KiB 초과, 256 KiB 이하: 휘발성 Plane 2 move는 드롭하지만 비휘발성(Plane 1 line 변경)은 전달한다
      simulatedBuffered = 70_000;
      sender.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 105, y: 100, dir: 0, line: false }));
      await vi.waitFor(() => expect(live.stats().droppedBackpressure).toBe(1));
      expect(live.stats().terminatedSlowConsumer).toBe(0);
      expect(slow.ws.readyState).toBe(WebSocket.OPEN);

      sender.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 105, y: 100, dir: 0, line: true }));
      expect(await slow.next()).toMatchObject({ t: 'move', uid: 'u1', line: true });

      // 256 KiB 초과: 느린 소비자 연결을 즉시 종료한다 (후속 leave 수신자는 정상 버퍼)
      simulatedBuffered = 0;
      bufferedSpy.mockReturnValueOnce(300_000);
      sender.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 110, y: 100, dir: 0, line: true }));
      expect(await slow.closed).toBe(1006);
      expect(live.stats().terminatedSlowConsumer).toBe(1);
    } finally {
      bufferedSpy.mockRestore();
    }
  });

  it('ping은 admit을 호출하지 않고 admitCacheMs 동안 재조회를 생략하며 sessionTimer는 uid당 한 번만 touchSession과 touchConnSlots를 부른다', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2030-04-01T00:00:00.000Z'));
      const admit = vi.fn(async () => true);
      const touchSession = vi.fn();
      const bus = new InProcessLiveBus();
      const touchConnSlotsSpy = vi.spyOn(bus, 'touchConnSlots');
      const { url } = await start({
        bus,
        admit,
        admitCacheMs: 60_000,
        touchSession,
        sweepMs: 120_000,
        idleMs: 240_000,
      });

      const a1 = connect(url, 'u1'); await a1.next();
      const a2 = connect(url, 'u1'); await a2.next();
      const b = connect(url, 'u2'); await b.next();
      expect(admit).toHaveBeenCalledTimes(3); // 업그레이드 시 연결당 1회

      // ping과 캐시 기간 안의 메시지는 admit을 추가로 호출하지 않는다
      a1.ws.send(JSON.stringify({ t: 'ping' }));
      a1.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 10, y: 10, dir: 0, line: false }));
      expect((await b.next()).t).toBe('join');
      expect(admit).toHaveBeenCalledTimes(3);

      // 60초 경과 시 sessionTimer가 uid당 1회씩만 touchSession과 touchConnSlots 호출 (u1 2개 연결 -> 1회, u2 -> 1회)
      vi.advanceTimersByTime(60_000);
      expect(touchSession).toHaveBeenCalledTimes(2);
      expect(touchSession.mock.calls.map(c => c[0]).sort()).toEqual(['u1', 'u2']);
      expect(touchConnSlotsSpy).toHaveBeenCalledTimes(2);
      expect(touchConnSlotsSpy.mock.calls.map(c => c[0]).sort()).toEqual(['u1', 'u2']);

      // 캐시 만료 뒤 ping은 여전히 admit을 호출하지 않고, move만 admit을 다시 조회한다
      a1.ws.send(JSON.stringify({ t: 'ping' }));
      a1.ws.send(JSON.stringify({ t: 'move', region: 'world', x: 20, y: 10, dir: 0, line: true }));
      expect((await b.next()).t).toBe('move');
      expect(admit).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('브로드캐스트 중 한 소켓의 ws.send가 동기 예외를 던져도 해당 소켓만 종료하고 나머지 수신자에게 정상 전달한다', async () => {
    const { url, live } = await start();
    const broken = connect(url, 'u1');
    const healthy = connect(url, 'u2');
    await broken.next();
    await healthy.next();

    const beforeFrames = live.stats().outboundFrames;
    const origSend = WebSocket.prototype.send;
    let threwOnce = false;
    const sendSpy = vi.spyOn(WebSocket.prototype, 'send').mockImplementation(function (this: WebSocket, ...args: Parameters<WebSocket['send']>) {
      if (!threwOnce) {
        threwOnce = true;
        throw new Error('simulated-socket-write-error');
      }
      return origSend.apply(this, args);
    });
    try {
      live.sendToAll({ t: 'notices', notices: [] });
      // 예외가 난 송신은 outboundFrames에 세지 않고 정상 송신 1건만 즉시 반영된다
      expect(live.stats().outboundFrames).toBe(beforeFrames + 1);
      expect(await broken.closed).toBe(1006);
      expect(await healthy.next()).toEqual({ t: 'notices', notices: [] });
    } finally {
      sendSpy.mockRestore();
    }
  });

  it('registerConn 대기 중 신규 연결이 닫혀도 반환된 초과 슬롯 퇴거와 bus.online 정리를 누락하지 않는다', async () => {
    const bus = new InProcessLiveBus();
    let releaseRegister!: (evicted: Array<{ connId: string; podId: string; connectedAtMs: number; guest: boolean }>) => void;
    let firstConnId = '';
    let registerCalls = 0;
    const origRegister = bus.registerConn.bind(bus);
    vi.spyOn(bus, 'registerConn').mockImplementation(async (uid, slot, maxConns) => {
      registerCalls += 1;
      if (registerCalls === 1) {
        firstConnId = slot.connId;
        return origRegister(uid, slot, maxConns);
      }
      return new Promise((resolve) => {
        releaseRegister = resolve;
      });
    });
    const unregisterSpy = vi.spyOn(bus, 'unregisterConn');

    const { url } = await start({ bus, podId: 'pod-single', maxConnectionsPerAccount: 2 });
    const c1 = connect(url, 'u1'); await c1.next();
    const c2 = connect(url, 'u1'); await c2.next();

    // c2가 registerConn 응답 전에 닫힌다
    c2.ws.close(1000);
    await c2.closed;

    // 이제 registerConn이 c1 퇴거를 반환하면 c1이 4000으로 닫히고 마지막 연결 정리로 bus.online도 제거된다
    releaseRegister([{ connId: firstConnId, podId: 'pod-single', connectedAtMs: 1, guest: false }]);
    expect(await c1.closed).toBe(LIVE_CLOSE_REPLACED);
    await vi.waitFor(async () => expect(await bus.isUserOnline('u1')).toBe(false));
    expect(unregisterSpy).toHaveBeenCalled();
  });

  it('동일 계정의 다른 탭은 본인이 발생시킨 catchFx를 받지 않는다', async () => {
    const { url, live } = await start();
    const tab1 = connect(url, 'u1');
    const tab2 = connect(url, 'u1');
    const peer = connect(url, 'u2');
    await tab1.next(); await tab2.next(); await peer.next();

    tab1.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 100, y: 100, dir: 0, line: true }));
    tab2.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 110, y: 100, dir: 0, line: false }));
    peer.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 120, y: 100, dir: 0, line: false }));
    await vi.waitFor(() => expect(live.presenceOf('u1')).not.toBeNull());
    await vi.waitFor(() => expect(live.presenceOf('u2')).not.toBeNull());
    await new Promise(r => setTimeout(r, 20));
    tab1.messages.length = 0;
    tab2.messages.length = 0;
    peer.messages.length = 0;

    live.broadcastCatchFx('u1', { fishId: 'tuna', form: 'normal' });
    expect(await peer.next()).toMatchObject({ t: 'catchFx', uid: 'u1', fishId: 'tuna' });
    await new Promise(r => setTimeout(r, 20));
    expect(tab1.messages.filter(m => m.t === 'catchFx')).toEqual([]);
    expect(tab2.messages.filter(m => m.t === 'catchFx')).toEqual([]);
  });

  it('총 연결 상한에 진행 중 업그레이드를 합산해 초과 동시 진입을 인증 전에 차단하고, 게스트 상한은 admit 조회 전에 차단한다', async () => {
    const authResolvers: Array<() => void> = [];
    const authenticate = vi.fn((req: { headers: { cookie?: string } }) => new Promise<{ uid: string; nick: string; boat: number; fame: number; guest: boolean } | null>((resolve) => {
      const cookie = req.headers.cookie ?? '';
      const guest = cookie.startsWith('guest:');
      const uid = guest ? cookie.slice('guest:'.length) : cookie;
      authResolvers.push(() => resolve({ uid, nick: `n-${uid}`, boat: 1, fame: 0, guest }));
    }));
    const admit = vi.fn(async () => true);

    const { url, live } = await start({
      maxConnectionsPerPod: 2,
      maxGuestConnectionsPerPod: 1,
      maxInFlightUpgradesPerPod: 10,
      authenticate,
      admit,
    });

    // 게스트 1명 연결 완료 -> 남은 파드 슬롯 1개, 남은 게스트 슬롯 0개
    const g1 = connect(url, 'guest:g1');
    await vi.waitFor(() => expect(authResolvers).toHaveLength(1));
    authResolvers.shift()!();
    await g1.next();
    expect(admit).toHaveBeenCalledTimes(1);

    // 게스트 상한이 찬 상태에서 추가 게스트는 admit을 호출하지 않고 503으로 거부된다
    const g2Promise = rejectedWithHeaders(url, 'guest:g2');
    await vi.waitFor(() => expect(authResolvers).toHaveLength(1));
    authResolvers.shift()!();
    expect((await g2Promise).status).toBe(503);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(live.stats().rejectCapGuest).toBe(1);

    // 남은 파드 슬롯 1개에 동시 2건 진입 시 1건만 authenticate로 들어가고 2번째는 인증 전에 503으로 차단된다
    const m1 = connect(url, 'u1');
    await vi.waitFor(() => expect(authResolvers).toHaveLength(1));
    const m2Res = await rejectedWithHeaders(url, 'u2');
    expect(m2Res.status).toBe(503);
    expect(authenticate).toHaveBeenCalledTimes(3); // g1, g2, u1만 호출 (u2는 미호출)
    expect(live.stats().rejectCapPod).toBe(1);

    authResolvers.shift()!();
    expect((await m1.next()).t).toBe('hello');
    expect(live.stats().inFlightUpgrades).toBe(0);
  });

  it('롤링 배포 중 plane·presenceRegion 메타가 없는 구버전 파드의 move·stop·typing 중계는 비게스트·비마을 활성 연결에만 전달한다', async () => {
    const bus = new InProcessLiveBus();
    const { url, live } = await start({ bus, podId: 'pod-new' });

    const inWorld = connect(url, 'u-world');
    const inVillage = connect(url, 'u-village');
    const noPresence = connect(url, 'u-none');
    const guest = connect(url, 'guest:g1');
    await inWorld.next(); await inVillage.next(); await noPresence.next(); await guest.next();

    inWorld.ws.send(JSON.stringify({ t: 'move', region: 'world', zone: 'pacific', x: 100, y: 100, dir: 0, line: false }));
    inVillage.ws.send(JSON.stringify({ t: 'move', region: 'village', x: 20, y: 20, dir: 0, line: false }));
    await vi.waitFor(() => {
      expect(live.presenceOf('u-world')).not.toBeNull();
      expect(live.presenceOf('u-village')).not.toBeNull();
    });
    inWorld.messages.length = 0;
    inVillage.messages.length = 0;
    noPresence.messages.length = 0;
    guest.messages.length = 0;

    // 구버전 파드(N-1) 형식의 relayBroadcast (plane/presenceRegion 미포함)
    await bus.relayBroadcast({
      sourcePodId: 'pod-old',
      fromUid: 'remote-u',
      msg: { t: 'move', uid: 'remote-u', region: 'world', zone: 'pacific', x: 5000, y: 500, dir: 1, line: false },
    });
    await bus.relayBroadcast({
      sourcePodId: 'pod-old',
      fromUid: 'remote-u',
      msg: { t: 'typing', uid: 'remote-u', on: true },
    });
    await bus.relayBroadcast({
      sourcePodId: 'pod-old',
      fromUid: 'remote-u',
      msg: { t: 'stop', uid: 'remote-u' },
    });

    expect(await inWorld.next()).toMatchObject({ t: 'move', uid: 'remote-u', x: 5000 });
    expect(await inWorld.next()).toEqual({ t: 'typing', uid: 'remote-u', on: true });
    expect(await inWorld.next()).toEqual({ t: 'stop', uid: 'remote-u' });
    await new Promise(r => setTimeout(r, 20));

    expect(inVillage.messages).toEqual([]);
    expect(noPresence.messages).toEqual([]);
    expect(guest.messages).toEqual([]);
  });

  it('연결 주소의 apiVersion 질의 파라미터를 stale 판정에 전달하고 미지원 버전은 LIVE_CLOSE_OUTDATED(4001)로 닫는다', async () => {
    const received: Array<{ build: string | undefined; version: string | undefined; apiVersion?: string | undefined }> = [];
    const { url } = await start({
      stale: (client) => {
        received.push(client);
        return client.apiVersion !== '2';
      },
    });
    const base = new URL(url);

    const oldUrl = new URL(base);
    oldUrl.searchParams.set('apiVersion', '1');
    const oldClient = connect(oldUrl.toString(), 'u-old');
    expect(await oldClient.closed).toBe(LIVE_CLOSE_OUTDATED);

    const okUrl = new URL(base);
    okUrl.searchParams.set('apiVersion', '2');
    const okClient = connect(okUrl.toString(), 'u-ok');
    expect((await okClient.next()).t).toBe('hello');
    okClient.ws.close(1000);
    await okClient.closed;

    expect(received).toEqual([
      { build: 'test-build', version: '0.0.0', apiVersion: '1' },
      { build: 'test-build', version: '0.0.0', apiVersion: '2' },
    ]);
  });

  it('evaluateClientCompatibility 연동 시 apiVersion 생략·미지원 버전은 계정·게스트 모두 4001로 닫고 지원 버전 재연결은 hello를 받는다', async () => {
    const cutoverEnv = { DEPLOY_ENV: 'production', MIN_SUPPORTED_API_VERSION: '2' };
    const { urlFor } = await start({
      stale: (client) => !evaluateClientCompatibility(client, cutoverEnv, 2).ok,
    });

    // 1) apiVersion 생략(이행기 기본값 1) -> 4001로 닫힌다
    const legacyMember = connect(urlFor(BUILD), 'u-cutover');
    expect(await legacyMember.closed).toBe(LIVE_CLOSE_OUTDATED);
    expect(legacyMember.messages).toEqual([]);

    const legacyGuest = connect(urlFor(BUILD), 'guest:g-cutover');
    expect(await legacyGuest.closed).toBe(LIVE_CLOSE_OUTDATED);
    expect(legacyGuest.messages).toEqual([]);

    // 2) 컷오버 경계: apiVersion=1은 계정·게스트 모두 4001로 닫힌다
    const v1Member = connect(urlFor(BUILD, { apiVersion: '1' }), 'u-cutover');
    expect(await v1Member.closed).toBe(LIVE_CLOSE_OUTDATED);
    expect(v1Member.messages).toEqual([]);

    const v1Guest = connect(urlFor(BUILD, { apiVersion: '1' }), 'guest:g-cutover');
    expect(await v1Guest.closed).toBe(LIVE_CLOSE_OUTDATED);
    expect(v1Guest.messages).toEqual([]);

    // 3) 4001 거부 이후 지원 버전(apiVersion=2)으로 재연결하면 계정·게스트 모두 hello를 받는다
    const v2Member = connect(urlFor(BUILD, { apiVersion: '2' }), 'u-cutover');
    expect(await v2Member.next()).toMatchObject({ t: 'hello', you: 'u-cutover' });
    v2Member.ws.close(1000);
    await v2Member.closed;

    const v2Guest = connect(urlFor(BUILD, { apiVersion: '2' }), 'guest:g-cutover');
    expect(await v2Guest.next()).toMatchObject({ t: 'hello', you: 'g-cutover' });
    v2Guest.ws.close(1000);
    await v2Guest.closed;
  });
});

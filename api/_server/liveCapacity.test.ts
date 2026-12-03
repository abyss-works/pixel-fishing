// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { WebSocket } from 'ws';
import {
  LIVE_MAX_CONNECTIONS_PER_POD,
  LIVE_MAX_GUEST_CONNECTIONS_PER_POD,
  LIVE_MAX_IN_FLIGHT_UPGRADES_PER_POD,
  LIVE_PATH,
} from '../../src/game/rules/live.js';
import type { ServerMessage } from '../../src/game/rules/live.js';
import { attachLive } from './live.js';
import { InProcessLiveBus } from './realtimeBus.js';

const ORIGIN = 'https://game.test';
const BUILD = 'capacity-build';

let cleanup: (() => Promise<void>) | null = null;
afterEach(async () => {
  await cleanup?.();
  cleanup = null;
});

async function listen(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

interface TestClient {
  ws: WebSocket;
  messages: ServerMessage[];
  next: () => Promise<ServerMessage>;
}

function connectWs(url: string, cookie: string): TestClient {
  const ws = new WebSocket(url, { headers: { origin: ORIGIN, cookie } });
  const messages: ServerMessage[] = [];
  const waiters: Array<(msg: ServerMessage) => void> = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    const waiter = waiters.shift();
    if (waiter) waiter(msg);
    else messages.push(msg);
  });
  ws.on('error', () => {});
  const next = () => new Promise<ServerMessage>((resolve) => {
    const queued = messages.shift();
    if (queued) resolve(queued);
    else waiters.push(resolve);
  });
  return { ws, messages, next };
}

function connectRejectedWs(url: string, cookie: string): Promise<{ status: number; retryAfter: string | undefined }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers: { origin: ORIGIN, cookie } });
    ws.on('unexpected-response', (_req, res) => {
      resolve({
        status: res.statusCode ?? 0,
        retryAfter: typeof res.headers['retry-after'] === 'string' ? res.headers['retry-after'] : undefined,
      });
    });
    ws.on('error', () => {});
  });
}

function emitUpgradeRejection(server: Server, path: string, cookie: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = new PassThrough();
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => { chunks.push(chunk); });
    const done = () => { resolve(Buffer.concat(chunks).toString('utf8')); };
    socket.once('finish', done);
    socket.once('close', done);
    const req = {
      url: path,
      headers: { origin: ORIGIN, cookie, host: '127.0.0.1' },
    } as unknown as IncomingMessage;
    server.emit('upgrade', req, socket, Buffer.alloc(0));
  });
}

describe('실시간 서버 연결 상한 및 AoI 팬아웃 용량 검증', () => {
  it('12,000건 게스트 동시 접속 시도에서 상한(100)과 진행 중 상한(20)을 지키고, 로그인 회원과 AoI 필터를 정상 유지한다', async () => {
    const server = createServer();
    const bus = new InProcessLiveBus();
    const listPresenceSpy = vi.spyOn(bus, 'listPresence');

    let recentCalls = 0;
    let blockedCalls = 0;
    let guildOfCalls = 0;
    let yieldAuth = false;

    const live = attachLive(server, {
      origin: ORIGIN,
      stale: ({ build }) => build !== BUILD,
      bus,
      podId: 'capacity-pod',
      admitCacheMs: 60_000,
      maxConnectionsPerPod: LIVE_MAX_CONNECTIONS_PER_POD,
      maxGuestConnectionsPerPod: LIVE_MAX_GUEST_CONNECTIONS_PER_POD,
      maxInFlightUpgradesPerPod: LIVE_MAX_IN_FLIGHT_UPGRADES_PER_POD,
      authenticate: async (req) => {
        if (yieldAuth) await new Promise<void>(resolve => setImmediate(resolve));
        const cookie = req.headers.cookie;
        if (!cookie) return null;
        const guest = cookie.startsWith('guest:');
        const uid = guest ? cookie.slice('guest:'.length) : cookie;
        return { uid, nick: `n-${uid}`, boat: 2, fame: 100, guest };
      },
      chat: {
        save: async () => null,
        recent: async () => {
          recentCalls += 1;
          return [];
        },
        blocked: async () => {
          blockedCalls += 1;
          return [];
        },
        guildOf: async () => {
          guildOfCalls += 1;
          return null;
        },
      },
      recordSession: () => {},
      savePosition: () => {},
    });

    await listen(server);
    const port = (server.address() as AddressInfo).port;
    const path = `${LIVE_PATH}?build=${BUILD}&version=0.0.0`;
    const url = `ws://127.0.0.1:${port}${path}`;

    const openGuests: TestClient[] = [];
    const openMembers: TestClient[] = [];
    cleanup = async () => {
      for (const c of [...openGuests, ...openMembers]) c.ws.terminate();
      await live.close();
      await bus.close();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    };

    // 1. 10개 클라이언트 그룹에서 게스트 상한(100)까지 실제 WebSocket 연결 수립
    const GROUPS = 10;
    const GUESTS_PER_GROUP = LIVE_MAX_GUEST_CONNECTIONS_PER_POD / GROUPS;
    for (let wave = 0; wave < GUESTS_PER_GROUP; wave += 2) {
      const batch: TestClient[] = [];
      for (let g = 0; g < GROUPS; g++) {
        for (let k = 0; k < 2; k++) {
          batch.push(connectWs(url, `guest:g${g}-${wave + k}`));
        }
      }
      const hellos = await Promise.all(batch.map(c => c.next()));
      for (const h of hellos) expect(h).toMatchObject({ t: 'hello', others: [] });
      openGuests.push(...batch);
    }

    expect(live.stats().connectionsGuest).toBe(LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(recentCalls).toBe(LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(blockedCalls).toBe(0);
    expect(guildOfCalls).toBe(0);
    expect(listPresenceSpy).not.toHaveBeenCalled();

    // 1b. 실제 TCP 소켓으로 추가 10건(그룹당 1건) 거부 확인 -> HTTP 503 + Retry-After: 5
    const tcpRejects = await Promise.all(
      Array.from({ length: GROUPS }, (_, g) => connectRejectedWs(url, `guest:tcp-extra-${g}`)),
    );
    for (const r of tcpRejects) {
      expect(r.status).toBe(503);
      expect(r.retryAfter).toBe('5');
    }

    // 1c. 잔여 11,890건(총 12,000건 시도)을 10개 그룹에 걸쳐 동시 버스트(40건씩)로 유입해 상한과 진행 중 상한을 모두 검증
    const TOTAL_GUEST_ATTEMPTS = 12_000;
    const REMAINING_ATTEMPTS = TOTAL_GUEST_ATTEMPTS - LIVE_MAX_GUEST_CONNECTIONS_PER_POD - GROUPS;
    const BATCH_SIZE = 40;
    yieldAuth = true;
    let rejected503Count = tcpRejects.length;
    for (let offset = 0; offset < REMAINING_ATTEMPTS; offset += BATCH_SIZE) {
      const size = Math.min(BATCH_SIZE, REMAINING_ATTEMPTS - offset);
      const responses = await Promise.all(
        Array.from({ length: size }, (_, idx) => {
          const seq = offset + idx;
          const group = seq % GROUPS;
          return emitUpgradeRejection(server, path, `guest:burst-g${group}-${seq}`);
        }),
      );
      for (const raw of responses) {
        expect(raw).toContain('HTTP/1.1 503 Service Unavailable');
        expect(raw).toContain('Retry-After: 5');
        rejected503Count += 1;
      }
    }
    yieldAuth = false;

    const afterFlood = live.stats();
    expect(rejected503Count).toBe(TOTAL_GUEST_ATTEMPTS - LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(afterFlood.connectionsGuest).toBe(LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(afterFlood.rejectCapGuest + afterFlood.rejectCapInFlight).toBe(TOTAL_GUEST_ATTEMPTS - LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(afterFlood.rejectCapGuest).toBeGreaterThan(0);
    expect(afterFlood.rejectCapInFlight).toBeGreaterThan(0);
    expect(afterFlood.inFlightUpgrades).toBe(0);
    // 거부된 11,900건은 DB 채팅·차단·길드·프레즌스 조회를 단 한 번도 호출하지 않는다
    expect(recentCalls).toBe(LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(blockedCalls).toBe(0);
    expect(guildOfCalls).toBe(0);
    expect(listPresenceSpy).not.toHaveBeenCalled();

    // 2. 게스트 100명이 열려 있는 상태에서 로그인 회원 10명이 정상 연결된다
    const MEMBER_COUNT = 10;
    const memberCoords: Array<{ x: number; y: number }> = [
      { x: 100, y: 100 },
      { x: 200, y: 100 }, // m-0과 AoI 인접
      { x: 3000, y: 100 },
      { x: 5500, y: 100 },
      { x: 8000, y: 100 },
      { x: 100, y: 2000 },
      { x: 3000, y: 2000 },
      { x: 5500, y: 2000 },
      { x: 8000, y: 2000 },
      { x: 5500, y: 3500 },
    ];
    for (let i = 0; i < MEMBER_COUNT; i++) {
      const cli = connectWs(url, `member-${i}`);
      expect((await cli.next()).t).toBe('hello');
      openMembers.push(cli);
    }

    const withMembers = live.stats();
    expect(withMembers.connectionsGuest).toBe(LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(withMembers.connectionsMember).toBe(MEMBER_COUNT);
    expect(withMembers.connectionsTotal).toBe(LIVE_MAX_GUEST_CONNECTIONS_PER_POD + MEMBER_COUNT);

    // 3. 회원 10명이 원거리 좌표로 진입한 뒤 각 10회씩(총 100회) 고빈도 이동을 보낸다
    for (let i = 0; i < MEMBER_COUNT; i++) {
      const { x, y } = memberCoords[i];
      openMembers[i].ws.send(JSON.stringify({
        t: 'move', region: 'world', zone: 'pacific', x, y, dir: 1, line: false,
      }));
    }
    await vi.waitFor(() => {
      for (const m of openMembers) {
        expect(m.messages.filter(msg => msg.t === 'join')).toHaveLength(MEMBER_COUNT - 1);
      }
    });

    for (const g of openGuests) g.messages.length = 0;
    for (const m of openMembers) m.messages.length = 0;

    const MOVES_PER_MEMBER = 10;
    for (let step = 1; step <= MOVES_PER_MEMBER; step++) {
      for (let i = 0; i < MEMBER_COUNT; i++) {
        const { x, y } = memberCoords[i];
        openMembers[i].ws.send(JSON.stringify({
          t: 'move', region: 'world', zone: 'pacific', x: x + step * 5, y, dir: 1, line: false,
        }));
      }
    }

    const expectedOutboundMoves = MOVES_PER_MEMBER * 2;
    const expectedFilteredMoves = MEMBER_COUNT * MOVES_PER_MEMBER * (MEMBER_COUNT - 1) - expectedOutboundMoves;
    // 모든 회원의 100회 이동이 서버에서 처리되고 AoI 인접 수신이 끝날 때까지 조건 대기한다
    await vi.waitFor(() => {
      const st = live.stats();
      expect(st.outboundMoveFrames).toBe(expectedOutboundMoves);
      expect(st.filteredMoveFrames).toBe(expectedFilteredMoves);
      expect(openMembers[0].messages.filter(msg => msg.t === 'move' && msg.uid === 'member-1')).toHaveLength(MOVES_PER_MEMBER);
      expect(openMembers[1].messages.filter(msg => msg.t === 'move' && msg.uid === 'member-0')).toHaveLength(MOVES_PER_MEMBER);
    });

    // 모든 게스트는 move·join 프레임을 0건 수신한다
    for (const g of openGuests) {
      expect(g.messages.filter(msg => msg.t === 'move' || msg.t === 'join')).toEqual([]);
    }
    // 원거리 비길드 회원(m-2..m-9)은 AoI 밖 이동 프레임을 0건 수신한다
    for (let i = 2; i < MEMBER_COUNT; i++) {
      expect(openMembers[i].messages.filter(msg => msg.t === 'move')).toEqual([]);
    }

    const finalStats = live.stats();
    expect(finalStats.connectionsGuest).toBe(LIVE_MAX_GUEST_CONNECTIONS_PER_POD);
    expect(finalStats.connectionsMember).toBe(MEMBER_COUNT);
    expect(finalStats.connectionsByRegion.world).toBe(MEMBER_COUNT);
    expect(finalStats.outboundMoveFrames).toBe(expectedOutboundMoves);
    expect(finalStats.filteredMoveFrames).toBe(expectedFilteredMoves);
    expect(finalStats.inFlightUpgrades).toBe(0);
  });
});

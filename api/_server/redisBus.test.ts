import { describe, expect, it, vi } from 'vitest';
import type { Presence } from '../../src/game/rules/live.js';
import { InProcessLiveBus } from './realtimeBus.js';
import type { LiveBusEvent } from './realtimeBus.js';
import { RedisLiveBus } from './redisBus.js';

function createMockRedisPair() {
  const kv = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();

  const client = {
    status: 'ready',
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      const arr = listeners.get(event) ?? [];
      arr.push(fn);
      listeners.set(event, arr);
    }),
    publish: vi.fn(async (channel: string, message: string) => {
      for (const fn of listeners.get('message') ?? []) {
        fn(channel, message);
      }
      return 1;
    }),
    hset: vi.fn(async (key: string, field: string, value: string) => {
      let map = hashes.get(key);
      if (!map) {
        map = new Map();
        hashes.set(key, map);
      }
      map.set(field, value);
      return 1;
    }),
    hdel: vi.fn(async (key: string, ...fields: string[]) => {
      const map = hashes.get(key);
      if (!map) return 0;
      let removed = 0;
      for (const field of fields) {
        if (map.delete(field)) removed += 1;
      }
      return removed;
    }),
    hget: vi.fn(async (key: string, field: string) => {
      return hashes.get(key)?.get(field) ?? null;
    }),
    hgetall: vi.fn(async (key: string) => {
      const map = hashes.get(key);
      if (!map) return {};
      return Object.fromEntries(map.entries());
    }),
    set: vi.fn(async (key: string, value: string, _ex: string, _ttl: number, nx: string) => {
      if (nx === 'NX' && kv.has(key)) return null;
      kv.set(key, value);
      return 'OK';
    }),
    expire: vi.fn(async (_key: string, _seconds: number) => 1),
  };

  const subscriber = {
    status: 'ready',
    subscribe: vi.fn(async () => 1),
    unsubscribe: vi.fn(async () => 1),
    connect: vi.fn(async () => {}),
    quit: vi.fn(async () => 'OK'),
    disconnect: vi.fn(),
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      const arr = listeners.get(event) ?? [];
      arr.push(fn);
      listeners.set(event, arr);
    }),
    off: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      const arr = listeners.get(event) ?? [];
      listeners.set(event, arr.filter(item => item !== fn));
    }),
  };

  return { client, subscriber, hashes, kv, listeners };
}

const samplePresence: Presence = {
  uid: 'u1',
  nick: '강태공',
  boat: 1,
  fame: 120,
  region: 'village',
  x: 10,
  y: 20,
  dir: 1,
  line: false,
};

describe('RedisLiveBus', () => {
  it('Pub/Sub 채널로 이벤트를 직렬화해 발행하고 구독 핸들러로 라우팅한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'preview', client: client as never, subscriber: subscriber as never });
    const received: LiveBusEvent[] = [];
    const unsub = bus.subscribe(ev => received.push(ev));

    await bus.notifyUser('u1', { t: 'mail' });
    await bus.notifyGuild('g1', { t: 'guild', kind: 'updated', guild: 'g1', nick: null });
    await bus.notifyAll({ t: 'notices', notices: [] });
    await bus.setNick('u1', '새닉');
    await bus.setFame('u1', 500);
    await bus.setBoat('u1', 5);
    await bus.setBlocked('u1', ['u2']);
    await bus.setGuild('u1', 'g1', '바다');
    await bus.broadcastCatchFx('u1', { fishId: 'carp', form: 'normal' });
    await bus.disconnectWidget('u1');

    expect(subscriber.subscribe).toHaveBeenCalledWith('pf:preview:bus:events');
    expect(client.publish).toHaveBeenCalledTimes(10);
    expect(client.publish).toHaveBeenCalledWith('pf:preview:bus:events', expect.any(String));
    expect(received.map(e => e.t)).toEqual([
      'notifyUser',
      'notifyGuild',
      'notifyAll',
      'setNick',
      'setFame',
      'setBoat',
      'setBlocked',
      'setGuild',
      'broadcastCatchFx',
      'disconnectWidget',
    ]);

    unsub();
    await bus.notifyUser('u1', { t: 'mail' });
    expect(received).toHaveLength(10);
    await bus.close();
  });

  it('Presence Hash를 저장·조회·제거하고 깨진 JSON 항목은 무시한다', async () => {
    const { client, subscriber, hashes } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });

    await bus.publishPresence(samplePresence);
    hashes.get('pf:production:bus:presence')?.set('broken', '{invalid-json');

    const list = await bus.listPresence();
    expect(list).toEqual([samplePresence]);

    await bus.removePresence('u1');
    expect(await bus.listPresence()).toEqual([]);
    await bus.close();
  });

  it('presence에 실린 방치 시작 시각을 다른 파드 조회에도 보존한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });
    const withIdle = { ...samplePresence, idleSince: 1_700_000_000_000 };

    await bus.publishPresence(withIdle, 'pod-a');
    expect(await bus.listPresence()).toEqual([withIdle]);
    expect(await bus.presenceOf('u1')).toEqual(withIdle);
    await bus.close();
  });

  it('온라인 항목을 계정과 파드 단위로 저장하고 이 파드 항목만 지운다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });
    const podA = { uid: 'u1', guest: false, podId: 'pod-a', updatedAtMs: 1 };
    const podB = { ...podA, podId: 'pod-b' };

    await bus.publishOnline(podA);
    await bus.publishOnline(podB);
    expect(await bus.listOnline()).toHaveLength(2);
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.releaseOnline('u1', 'pod-b')).toBe(true);
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.releaseOnline('u1', 'pod-a')).toBe(false);
    expect(await bus.isUserOnline('u1')).toBe(false);
    await bus.close();
  });

  it('경보 락은 SET NX EX로 상호배제를 보장한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });

    expect(await bus.acquireAlertLock('5xx-surge', 900)).toBe(true);
    expect(await bus.acquireAlertLock('5xx-surge', 900)).toBe(false);
    expect(client.set).toHaveBeenCalledWith('pf:production:bus:alert:5xx-surge', '1', 'EX', 900, 'NX');
    await bus.close();
  });

  it('파드 메트릭 Hash를 기록하고 TTL을 설정하며 조회·제거한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });

    await bus.publishPodMetrics('pod-a', { podId: 'pod-a', updatedAt: '2026-11-27T00:00:00Z', connections: 12 });
    expect(client.expire).toHaveBeenCalledWith('pf:production:bus:pods', 300);

    const metrics = await bus.listPodMetrics();
    expect(metrics).toEqual([{ podId: 'pod-a', updatedAt: '2026-11-27T00:00:00Z', connections: 12 }]);

    await bus.removePodMetrics('pod-a');
    expect(client.hdel).toHaveBeenCalledWith('pf:production:bus:pods', 'pod-a');
    expect(await bus.listPodMetrics()).toEqual([]);
    await bus.close();
  });

  it('Redis 예외 또는 미연결 시 예외를 던지지 않고 인메모리 폴백(Fail-open)으로 동작한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const boom = new Error('ECONNREFUSED');
    client.publish.mockRejectedValue(boom);
    client.hset.mockRejectedValue(boom);
    client.hdel.mockRejectedValue(boom);
    client.hgetall.mockRejectedValue(boom);
    client.set.mockRejectedValue(boom);
    subscriber.subscribe.mockRejectedValue(boom);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = new InProcessLiveBus();
    const bus = new RedisLiveBus({
      env: 'local',
      client: client as never,
      subscriber: subscriber as never,
      fallback,
    });

    const received: LiveBusEvent[] = [];
    bus.subscribe(ev => received.push(ev));

    await expect(bus.notifyUser('u1', { t: 'mail' })).resolves.toBeUndefined();
    expect(received).toEqual([{ t: 'notifyUser', uid: 'u1', msg: { t: 'mail' } }]);

    await expect(bus.publishPresence(samplePresence)).resolves.toBeUndefined();
    expect(await bus.listPresence()).toEqual([samplePresence]);
    await expect(bus.removePresence('u1')).resolves.toBeUndefined();
    expect(await bus.listPresence()).toEqual([]);

    expect(await bus.acquireAlertLock('db-down', 60)).toBe(true);
    expect(await bus.acquireAlertLock('db-down', 60)).toBe(false);

    await expect(bus.publishPodMetrics('pod-1', { podId: 'pod-1', updatedAt: '2026-11-27T00:00:00Z' })).resolves.toBeUndefined();
    expect(await bus.listPodMetrics()).toEqual([{ podId: 'pod-1', updatedAt: '2026-11-27T00:00:00Z' }]);
    await expect(bus.removePodMetrics('pod-1')).resolves.toBeUndefined();
    expect(await bus.listPodMetrics()).toEqual([]);

    await bus.close();
    warnSpy.mockRestore();
  });

  it('Redis 클라이언트가 null이어도 인메모리 폴백으로 정상 동작한다', async () => {
    const bus = new RedisLiveBus({ env: 'local', client: null, subscriber: null });
    const received: LiveBusEvent[] = [];
    bus.subscribe(ev => received.push(ev));

    await bus.notifyAll({ t: 'mail' });
    expect(received).toEqual([{ t: 'notifyAll', msg: { t: 'mail' } }]);
    expect(await bus.acquireAlertLock('k', 10)).toBe(true);
    await bus.close();
  });

  it('subscriber가 재연결되어 ready 이벤트가 다시 발생하면 이벤트 채널을 재구독한다', async () => {
    const { client, subscriber, listeners } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'preview', client: client as never, subscriber: subscriber as never });
    bus.subscribe(() => {});

    // 초기 subscribe 비동기 완료 대기
    await Promise.resolve();
    await Promise.resolve();
    expect(subscriber.subscribe).toHaveBeenCalledTimes(1);

    for (const fn of listeners.get('ready') ?? []) {
      fn();
    }
    await Promise.resolve();
    expect(subscriber.subscribe).toHaveBeenCalledTimes(2);
    expect(subscriber.subscribe).toHaveBeenLastCalledWith('pf:preview:bus:events');
    await bus.close();
  });

  it('초기 구독이 실패해도 재연결 ready에서 다시 구독한다', async () => {
    const { client, subscriber, listeners } = createMockRedisPair();
    subscriber.subscribe.mockRejectedValueOnce(new Error('boom'));
    const bus = new RedisLiveBus({ env: 'preview', client: client as never, subscriber: subscriber as never });
    const received: LiveBusEvent[] = [];
    bus.subscribe(ev => received.push(ev));

    // 첫 구독은 실패하고 subscribed는 거짓으로 남는다
    await Promise.resolve();
    await Promise.resolve();
    expect(subscriber.subscribe).toHaveBeenCalledTimes(1);

    // 재연결 ready에서 다시 구독해야 한다
    for (const fn of listeners.get('ready') ?? []) fn();
    await Promise.resolve();
    await Promise.resolve();
    expect(subscriber.subscribe).toHaveBeenCalledTimes(2);
    expect(subscriber.subscribe).toHaveBeenLastCalledWith('pf:preview:bus:events');

    await bus.notifyUser('u1', { t: 'mail' });
    expect(received).toContainEqual({ t: 'notifyUser', uid: 'u1', msg: { t: 'mail' } });
    await bus.close();
  });

  it('클라이언트가 ready가 되면 onReady 핸들러를 부르고 해제한다', async () => {
    const { client, subscriber, listeners } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'preview', client: client as never, subscriber: subscriber as never });
    const handler = vi.fn();
    const unsub = bus.onReady(handler);

    for (const fn of listeners.get('ready') ?? []) fn();
    expect(handler).toHaveBeenCalledTimes(1);

    unsub();
    for (const fn of listeners.get('ready') ?? []) fn();
    expect(handler).toHaveBeenCalledTimes(1);
    await bus.close();
  });

  it('relayBroadcast 이벤트와 sourcePodId를 발행·구독한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'preview', client: client as never, subscriber: subscriber as never });
    const received: LiveBusEvent[] = [];
    bus.subscribe(ev => received.push(ev));

    await bus.relayBroadcast({
      sourcePodId: 'pod-a',
      fromUid: 'u1',
      msg: { t: 'typing', uid: 'u1', on: true },
    });

    expect(received).toEqual([
      {
        t: 'relayBroadcast',
        sourcePodId: 'pod-a',
        fromUid: 'u1',
        msg: { t: 'typing', uid: 'u1', on: true },
      },
    ]);
    await bus.close();
  });

  it('온라인 명부(publishOnline/listOnline/isUserOnline)와 presenceOf를 조회한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });

    expect(await bus.isUserOnline('u1')).toBe(false);
    expect(await bus.presenceOf('u1')).toBeNull();

    await bus.publishOnline({ uid: 'u1', guest: false, podId: 'pod-a', updatedAtMs: 1000 });
    await bus.publishPresence(samplePresence, 'pod-a');

    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.listOnline()).toEqual([{ uid: 'u1', guest: false, podId: 'pod-a', updatedAtMs: 1000 }]);
    expect(await bus.presenceOf('u1')).toEqual(samplePresence);
    expect(await bus.listPresence()).toEqual([samplePresence]);

    await bus.close();
  });

  it('소유 파드 보호: 다른 podId로 removePresence/removeOnline 호출 시 신 파드의 정보를 지우지 않는다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });

    await bus.publishPresence(samplePresence, 'pod-new');
    await bus.publishOnline({ uid: 'u1', guest: false, podId: 'pod-new', updatedAtMs: 2000 });

    await bus.removePresence('u1', 'pod-old');
    await bus.removeOnline('u1', 'pod-old');
    expect(await bus.presenceOf('u1')).toEqual(samplePresence);
    expect(await bus.isUserOnline('u1')).toBe(true);

    await bus.removePresence('u1', 'pod-new');
    await bus.removeOnline('u1', 'pod-new');
    expect(await bus.presenceOf('u1')).toBeNull();
    expect(await bus.isUserOnline('u1')).toBe(false);
    await bus.close();
  });

  it('InProcessLiveBus도 소유 파드 보호와 온라인 명부·presenceOf를 지원한다', async () => {
    const bus = new InProcessLiveBus();
    await bus.publishPresence(samplePresence, 'pod-2');
    await bus.publishOnline({ uid: 'u1', guest: false, podId: 'pod-2', updatedAtMs: 3000 });

    await bus.removePresence('u1', 'pod-1');
    await bus.removeOnline('u1', 'pod-1');
    expect(await bus.presenceOf('u1')).toEqual(samplePresence);
    expect(await bus.isUserOnline('u1')).toBe(true);

    await bus.removePresence('u1', 'pod-2');
    await bus.removeOnline('u1', 'pod-2');
    expect(await bus.presenceOf('u1')).toBeNull();
    expect(await bus.isUserOnline('u1')).toBe(false);
    await bus.close();
  });

  it('registerConn/unregisterConn/evictConn으로 파드 간 연결 상한과 퇴거 이벤트를 처리하고 TTL을 설정한다', async () => {
    const { client, subscriber, hashes } = createMockRedisPair();
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });
    const received: LiveBusEvent[] = [];
    bus.subscribe(ev => received.push(ev));

    const base = 1_700_000_000_000;
    const key = 'pf:production:bus:conns:u1';
    // 24시간을 넘긴 오래된 항목과 깨진 항목은 정리 대상이다
    hashes.set(key, new Map([
      ['old', JSON.stringify({ connId: 'old', podId: 'pod-dead', connectedAtMs: base - 25 * 60 * 60 * 1000, guest: false })],
      ['broken', '{bad-json'],
    ]));

    expect(await bus.registerConn('u1', { connId: 'c1', podId: 'pod-a', connectedAtMs: base + 10, guest: false }, 2)).toEqual([]);
    expect(client.expire).toHaveBeenCalledWith(key, 86_400);
    expect(hashes.get(key)?.has('old')).toBe(false);
    expect(hashes.get(key)?.has('broken')).toBe(false);

    expect(await bus.registerConn('u1', { connId: 'c2', podId: 'pod-b', connectedAtMs: base + 20, guest: false }, 2)).toEqual([]);
    // 노드 시계 오차로 새 슬롯(c3)이 더 이른 시각이어도 자기 자신 대신 기존 가장 오래된 슬롯(c1)이 퇴거된다
    const evicted = await bus.registerConn('u1', { connId: 'c3', podId: 'pod-c', connectedAtMs: base + 5, guest: false }, 2);
    expect(evicted).toEqual([{ connId: 'c1', podId: 'pod-a', connectedAtMs: base + 10, guest: false }]);
    expect(hashes.get(key)?.has('c1')).toBe(false);
    expect(hashes.get(key)?.has('c3')).toBe(true);

    await bus.touchConnSlots('u1');
    expect(client.expire).toHaveBeenLastCalledWith(key, 86_400);

    await bus.unregisterConn('u1', 'c2');
    expect(hashes.get(key)?.has('c2')).toBe(false);

    await bus.evictConn('u1', 'c1', 'pod-a', 'pod-c');
    expect(received).toContainEqual({
      t: 'evictConn', uid: 'u1', connId: 'c1', targetPodId: 'pod-a', sourcePodId: 'pod-c',
    });
    await bus.close();
  });

  it('client.eval이 제공되면 registerConn은 단일 Lua 스크립트로 원자 실행한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    const evictedSlot = { connId: 'c1', podId: 'pod-a', connectedAtMs: 1000, guest: false };
    const evalMock = vi.fn(async () => [JSON.stringify(evictedSlot)]);
    const evalClient = { ...client, eval: evalMock };
    const bus = new RedisLiveBus({ env: 'production', client: evalClient as never, subscriber: subscriber as never });

    const newSlot = { connId: 'c2', podId: 'pod-b', connectedAtMs: 2000, guest: false };
    const evicted = await bus.registerConn('u1', newSlot, 1);

    expect(evicted).toEqual([evictedSlot]);
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('HSET'"),
      1,
      'pf:production:bus:conns:u1',
      'c2',
      JSON.stringify(newSlot),
      86_400,
      2000,
      86_400_000,
      1,
    );
    expect(client.hset).not.toHaveBeenCalled();
    await bus.close();
  });

  it('registerConn과 touchConnSlots는 Redis 오류 시 예외를 던지지 않고 Fail-open 처리한다', async () => {
    const { client, subscriber } = createMockRedisPair();
    client.hset.mockRejectedValueOnce(new Error('REDIS_DOWN'));
    client.hdel.mockRejectedValueOnce(new Error('REDIS_DOWN'));
    client.expire.mockRejectedValueOnce(new Error('REDIS_DOWN'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bus = new RedisLiveBus({ env: 'production', client: client as never, subscriber: subscriber as never });

    await expect(bus.registerConn('u1', { connId: 'c1', podId: 'pod-a', connectedAtMs: 1000, guest: false }, 4))
      .resolves.toEqual([]);
    await expect(bus.unregisterConn('u1', 'c1')).resolves.toBeUndefined();
    await expect(bus.touchConnSlots('u1')).resolves.toBeUndefined();

    await bus.close();
    warnSpy.mockRestore();
  });
});

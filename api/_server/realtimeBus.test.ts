// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { InProcessLiveBus, onlineField, uniqueOnline } from './realtimeBus.js';
import type { ConnSlot, LiveBusEvent, OnlineEntry } from './realtimeBus.js';

const entry = (uid: string, podId: string): OnlineEntry => ({ uid, guest: false, podId, updatedAtMs: 1 });

describe('InProcessLiveBus 온라인 명부', () => {
  it('같은 계정이 두 파드에 걸쳐 있어도 각 항목을 유지하고, 한 파드만 지우면 남은 파드를 온라인으로 본다', async () => {
    const bus = new InProcessLiveBus();
    await bus.publishOnline(entry('u1', 'pod-a'));
    await bus.publishOnline(entry('u1', 'pod-b'));

    expect(await bus.listOnline()).toHaveLength(2);
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.releaseOnline('u1', 'pod-b')).toBe(true);
    expect(await bus.isUserOnline('u1')).toBe(true);
    expect(await bus.releaseOnline('u1', 'pod-a')).toBe(false);
    expect(await bus.isUserOnline('u1')).toBe(false);
    await bus.close();
  });

  it('온라인 항목의 키는 계정과 파드를 함께 담는다', () => {
    expect(onlineField('u1', 'pod-a')).not.toBe(onlineField('u1', 'pod-b'));
  });
});

describe('uniqueOnline', () => {
  it('같은 계정이 여러 파드에 있어도 한 번만 남긴다', () => {
    expect(uniqueOnline([entry('u1', 'pod-a'), entry('u2', 'pod-a'), entry('u1', 'pod-b')]))
      .toEqual([entry('u1', 'pod-a'), entry('u2', 'pod-a')]);
  });
});

describe('InProcessLiveBus 연결 슬롯·교차 퇴거', () => {
  const slot = (connId: string, podId: string, connectedAtMs: number, guest = false): ConnSlot => ({
    connId, podId, connectedAtMs, guest,
  });

  it('상한을 넘으면 연결 시각 오름차순(동률 시 connId 순)으로 초과 슬롯을 반환·제거하고 24시간 지난 고아 슬롯을 정리한다', async () => {
    const bus = new InProcessLiveBus();
    const base = 1_700_000_000_000;
    expect(await bus.registerConn('u1', slot('stale', 'pod-old', base - 25 * 60 * 60 * 1000), 2)).toEqual([]);
    expect(await bus.registerConn('u1', slot('c-b', 'pod-a', base + 100), 2)).toEqual([]);
    expect(await bus.registerConn('u1', slot('c-a', 'pod-b', base + 100), 2)).toEqual([]);
    // stale은 정리되었고 c-a, c-b 2개가 남아 있으므로 3번째 등록 시 동률 tie-break로 c-a가 퇴거된다
    expect(await bus.registerConn('u1', slot('c-c', 'pod-c', base + 200), 2))
      .toEqual([slot('c-a', 'pod-b', base + 100)]);

    await bus.unregisterConn('u1', 'c-b');
    // 1개(c-c)만 남았으므로 추가 등록해도 퇴거가 없다
    expect(await bus.registerConn('u1', slot('c-d', 'pod-a', base + 300), 2)).toEqual([]);
    await bus.close();
  });

  it('방금 등록한 슬롯은 노드 시계 오차로 시각이 더 이르더라도 자기 자신이 퇴거되지 않는다', async () => {
    const bus = new InProcessLiveBus();
    const base = 1_700_000_000_000;
    expect(await bus.registerConn('u1', slot('c-existing', 'pod-a', base + 5000), 1)).toEqual([]);
    // 새 슬롯(c-new)이 시계 오차로 더 이른 시각을 가져도 기존 슬롯이 퇴거된다
    expect(await bus.registerConn('u1', slot('c-new', 'pod-b', base + 1000), 1))
      .toEqual([slot('c-existing', 'pod-a', base + 5000)]);
    await bus.close();
  });

  it('evictConn은 구독자에게 대상 파드와 연결 식별자를 전달한다', async () => {
    const bus = new InProcessLiveBus();
    const received: LiveBusEvent[] = [];
    bus.subscribe(ev => received.push(ev));

    await bus.evictConn('u1', 'c-1', 'pod-b', 'pod-a');
    expect(received).toEqual([
      { t: 'evictConn', uid: 'u1', connId: 'c-1', targetPodId: 'pod-b', sourcePodId: 'pod-a' },
    ]);
    await bus.close();
  });
});

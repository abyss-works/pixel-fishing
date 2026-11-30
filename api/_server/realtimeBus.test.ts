// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { InProcessLiveBus, onlineField, uniqueOnline } from './realtimeBus.js';
import type { OnlineEntry } from './realtimeBus.js';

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

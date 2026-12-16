import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newState, rodStats, redZoneCenter } from '../rules/logic';
import { powerZones, rodAxes } from '../rules/stats';
import { catchTooSoon } from '../rules/pacing';
import { CAST_RANGE } from '../rules/balance';
import { HARBORS, WORLD, WORLD_LEGEND, WORLD_SPAWN } from '../world/regions/world';
import { V_PORT } from '../world/regions/village';
import { REGION_PACKS } from '../world';
import type { RegionPack } from '../world';
import { compileMap, mapBounds } from '../world/mask';
import { CLOSED_SEA_MSG } from '../content/zones';
import { renderRegion } from '../rendering/canvas/scenes/region.js';
import type { JumpFx } from '../rendering/pixel/sprites/overlays.js';
import { fieldBoatHand, fieldBoatLayout } from '../rendering/pixel/sprites/fieldBoat.js';
import { GameFieldEngine } from './fieldEngine';
import type { FieldEvent } from './fieldEngine';

vi.mock('../rendering/canvas/scenes/region.js', () => ({ renderRegion: vi.fn() }));

const ctx = {} as CanvasRenderingContext2D;
const noop = () => {};
const berth = HARBORS.harbor.berth;
const dockCenter = { x: berth.x + berth.w / 2, y: berth.y + berth.h / 2 };

function setup() {
  const engine = new GameFieldEngine('world', newState(), []);
  const onScene = vi.fn();
  const events: FieldEvent[] = [];
  engine.updateContext(newState(), false, {
    dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
    onEvent: event => { events.push(event); },
    onScene,
  });
  // 프레임 하나를 직접 돌린다
  const frame = (now: number, last: number) =>
    (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, now, last);
  return { engine, onScene, events, frame };
}

describe('GameFieldEngine 이동 잠금', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('잠금 전에는 눌린 키로 위치가 바뀐다', () => {
    const { engine, frame } = setup();
    engine.handleKeyDown('ArrowRight', noop);
    frame(1000, 950);
    expect(engine.getPosition().x).toBeGreaterThan(WORLD_SPAWN.x);
  });

  it('잠금 중에는 키와 패드를 눌러도 위치가 바뀌지 않는다', () => {
    const { engine, frame } = setup();
    engine.setControlLocked(true);
    engine.handleKeyDown('ArrowRight', noop);
    engine.setMoveDirection({ x: 1, y: 0 });
    frame(1000, 950);
    expect(engine.getPosition()).toEqual(WORLD_SPAWN);
  });

  it('잠금을 켜면 이미 눌린 키와 패드 방향이 비워져 해제 뒤에도 움직이지 않는다', () => {
    const { engine, frame } = setup();
    engine.handleKeyDown('ArrowRight', noop);
    engine.setMoveDirection({ x: 1, y: 0 });
    engine.setControlLocked(true);
    engine.setControlLocked(false);
    frame(1000, 950);
    expect(engine.getPosition()).toEqual(WORLD_SPAWN);
  });

  it('잠금 해제 뒤에는 다시 입력대로 움직인다', () => {
    const { engine, frame } = setup();
    engine.setControlLocked(true);
    engine.setControlLocked(false);
    engine.handleKeyDown('ArrowRight', noop);
    frame(1000, 950);
    expect(engine.getPosition().x).toBeGreaterThan(WORLD_SPAWN.x);
  });

  it('잠금 중에는 트리거 안이어도 onScene을 부르지 않고, 해제하면 부른다', () => {
    const { engine, onScene, frame } = setup();
    engine.placePlayer(dockCenter);
    engine.setControlLocked(true);
    expect(frame(1000, 950)).toBe(true);
    expect(onScene).not.toHaveBeenCalled();
    engine.setControlLocked(false);
    frame(1050, 1000);
    expect(onScene).toHaveBeenCalledTimes(1);
  });

  it('잠금 중에는 낚시를 시작하지 않는다', () => {
    const { engine, events } = setup();
    engine.setControlLocked(true);
    engine.action();
    expect(engine.getSnapshot().phase).toBe('idle');
    expect(events).toEqual([]);
  });

  it('캐스팅 시 onWarmup 콜백을 호출하지 않는다', () => {
    const game = { ...newState(), boat: 5, rod: 10 };
    const school = { id: 's', spot: 'pond' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    const onWarmup = vi.fn();
    const events: FieldEvent[] = [];
    engine.updateContext(game, false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: event => { events.push(event); },
      onScene: noop,
      onWarmup,
    });
    engine.action();
    expect(engine.getSnapshot().phase).toBe('wait');
    expect(events).toEqual([{ type: 'cast', spot: 'pond' }]);
    expect(onWarmup).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('잠금 중에도 프레임은 계속 돈다', () => {
    const { engine, frame } = setup();
    engine.setControlLocked(true);
    expect(frame(1000, 950)).toBe(true);
  });
});

describe('GameFieldEngine 위치 재설정', () => {
  it('지정한 좌표로 옮기고 복사본을 반환한다', () => {
    const { engine, frame } = setup();
    const target = { x: WORLD_SPAWN.x + 40, y: WORLD_SPAWN.y + 10 };
    engine.placePlayer(target);
    frame(1000, 950);
    expect(engine.getPosition()).toEqual(target);
    target.x = 0;
    expect(engine.getPosition().x).not.toBe(0);
  });

  it('도착 위치가 접안 트리거 안이면 다음 프레임에 onScene이 불린다', () => {
    const { engine, onScene, frame } = setup();
    engine.placePlayer(dockCenter);
    expect(frame(1000, 950)).toBe(false);
    expect(onScene).toHaveBeenCalledWith({ kind: 'base', id: 'harbor' }, expect.any(String), undefined, undefined);
  });

  it('접안 트리거에 닿으면 들어오기 직전 자리를 되돌아올 자리로 함께 알린다', () => {
    const { engine, onScene, frame } = setup();
    engine.placePlayer({ x: berth.x - 3, y: berth.y + berth.h / 2 });
    frame(1000, 950);
    engine.handleKeyDown('ArrowRight', noop);
    const before: { x: number; y: number }[] = [];
    for (let i = 0; i < 20 && onScene.mock.calls.length === 0; i++) {
      before.push(engine.getPosition());
      frame(1050 + i * 50, 1000 + i * 50);
    }
    expect(onScene).toHaveBeenCalledTimes(1);
    const [, , entry, returnPos] = onScene.mock.calls[0];
    expect(entry).toBeUndefined();
    expect(returnPos).toEqual(before[before.length - 1]);
    expect(returnPos.x).toBeLessThan(berth.x);
  });

  it('이동 없이 트리거 안에 놓인 경우에는 되돌아올 자리를 알리지 않는다', () => {
    const { engine, onScene, frame } = setup();
    engine.placePlayer(dockCenter);
    frame(1000, 950);
    expect(onScene.mock.calls[0][3]).toBeUndefined();
  });

  it('거점 진입 거부로 되돌아온 뒤 이동 키를 유지한 동안에는 같은 거점 진입을 반복하지 않는다', () => {
    const { engine, onScene, frame } = setup();
    engine.placePlayer({ x: berth.x - 3, y: berth.y + berth.h / 2 });
    frame(1000, 950);
    engine.handleKeyDown('ArrowRight', noop);
    let t = 1000;
    for (let i = 0; i < 20 && onScene.mock.calls.length === 0; i++) {
      frame(t + 50, t);
      t += 50;
    }
    expect(onScene).toHaveBeenCalledTimes(1);
    const returnPos = onScene.mock.calls[0][3];
    expect(returnPos).toBeDefined();

    // 거점 진입 거부 후 직전 자리로 복귀 — 이동 키는 계속 눌린 상태
    engine.placePlayer(returnPos);
    for (let i = 0; i < 10; i++) {
      frame(t + 50, t);
      t += 50;
    }
    expect(onScene).toHaveBeenCalledTimes(1);

    // 이동 키를 뗐다가 다시 누르면 정상 재진입한다
    engine.releaseKey('ArrowRight');
    engine.handleKeyDown('ArrowRight', noop);
    for (let i = 0; i < 20 && onScene.mock.calls.length < 2; i++) {
      frame(t + 50, t);
      t += 50;
    }
    expect(onScene).toHaveBeenCalledTimes(2);
  });

  it('거점 진입 거부 뒤 키를 떼지 않고 경계에서 충분히 벗어났다 돌아오면 다시 진입한다', () => {
    const { engine, onScene, frame } = setup();
    engine.placePlayer({ x: berth.x - 3, y: berth.y + berth.h / 2 });
    frame(1000, 950);
    engine.handleKeyDown('ArrowRight', noop);
    let t = 1000;
    for (let i = 0; i < 20 && onScene.mock.calls.length === 0; i++) {
      frame(t + 50, t);
      t += 50;
    }
    expect(onScene).toHaveBeenCalledTimes(1);
    engine.placePlayer(onScene.mock.calls[0][3]);

    // 반대 키를 먼저 눌러 모든 키를 떼지 않은 채 트리거에서 충분히 벗어난다
    engine.handleKeyDown('ArrowLeft', noop);
    engine.releaseKey('ArrowRight');
    for (let i = 0; i < 30; i++) {
      frame(t + 50, t);
      t += 50;
    }
    // 다시 오른쪽으로 돌아온다
    engine.handleKeyDown('ArrowRight', noop);
    engine.releaseKey('ArrowLeft');
    for (let i = 0; i < 40 && onScene.mock.calls.length < 2; i++) {
      frame(t + 50, t);
      t += 50;
    }
    expect(onScene).toHaveBeenCalledTimes(2);
  });

  it('leaveEventZone 트리거 진입 시 onLeaveEventZone을 1회 호출하고 루프를 유지하며 래치 해제 후 재진입 시 다시 발화한다', () => {
    const onLeaveEventZone = vi.fn();
    const game = { ...newState(), boat: 0, rod: 1 };
    const engine = new GameFieldEngine('championship', game, [], { x: 232, y: 86 });
    engine.updateContext(game, false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: noop,
      onScene: noop,
      onLeaveEventZone,
    });
    const frame = (now: number, last: number) =>
      (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, now, last);

    // 북쪽 오두막 문(y: 76..84)으로 위로 이동 진입
    engine.handleKeyDown('ArrowUp', noop);
    let t = 1000;
    let keepLoop = true;
    for (let i = 0; i < 20 && onLeaveEventZone.mock.calls.length === 0; i++) {
      keepLoop = frame(t + 50, t);
      t += 50;
    }
    expect(onLeaveEventZone).toHaveBeenCalledTimes(1);
    expect(keepLoop).toBe(true);

    // 키를 유지한 채 이후 프레임에 연속 발화하지 않는다
    for (let i = 0; i < 10; i++) {
      expect(frame(t + 50, t)).toBe(true);
      t += 50;
    }
    expect(onLeaveEventZone).toHaveBeenCalledTimes(1);

    // 키를 떼지 않고 오른쪽으로 BLOCK_RENEW_DISTANCE 이상 벗어났다가 돌아와 재진입하면 다시 발화한다
    engine.handleKeyDown('ArrowRight', noop);
    engine.releaseKey('ArrowUp');
    for (let i = 0; i < 20; i++) {
      expect(frame(t + 50, t)).toBe(true);
      t += 50;
    }
    engine.handleKeyDown('ArrowLeft', noop);
    engine.releaseKey('ArrowRight');
    for (let i = 0; i < 20; i++) {
      expect(frame(t + 50, t)).toBe(true);
      t += 50;
    }
    engine.handleKeyDown('ArrowUp', noop);
    engine.releaseKey('ArrowLeft');
    for (let i = 0; i < 20 && onLeaveEventZone.mock.calls.length < 2; i++) {
      expect(frame(t + 50, t)).toBe(true);
      t += 50;
    }
    expect(onLeaveEventZone).toHaveBeenCalledTimes(2);

    // 입력을 해제했다가 다시 눌러 재진입해도 다시 발화한다
    engine.releaseKey('ArrowUp');
    expect(frame(t + 50, t)).toBe(true);
    t += 50;
    engine.handleKeyDown('ArrowUp', noop);
    for (let i = 0; i < 20 && onLeaveEventZone.mock.calls.length < 3; i++) {
      expect(frame(t + 50, t)).toBe(true);
      t += 50;
    }
    expect(onLeaveEventZone).toHaveBeenCalledTimes(3);
    engine.dispose();
  });

  it('낚시 중이면 줄을 거두고 대기 상태로 돌아간다', () => {
    const { engine } = setup();
    engine.updateContext(newState(), false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: noop,
      onScene: noop,
    });
    (engine as unknown as { transition(p: string): void }).transition('wait');
    engine.placePlayer({ x: WORLD_SPAWN.x + 5, y: WORLD_SPAWN.y });
    expect(engine.getSnapshot().phase).toBe('idle');
    engine.dispose();
  });
});

describe('GameFieldEngine 어군 교체', () => {
  const game = () => ({ ...newState(), boat: 5, rod: 10 });
  const near = { id: 's', spot: 'pond' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
  const far = { id: 't', spot: 'pond' as const, x: WORLD_SPAWN.x + CAST_RANGE + 100, y: WORLD_SPAWN.y };

  function cast(engine: GameFieldEngine, onIdleStop = vi.fn()) {
    const events: FieldEvent[] = [];
    engine.updateContext(game(), false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: event => { events.push(event); },
      onScene: noop,
      onIdleStop,
    });
    engine.action();
    return { events, onIdleStop };
  }

  it('새 어군 배열에 현재 어군이 없으면 진행 중 낚시를 접고 찌를 지운다', () => {
    const engine = new GameFieldEngine('world', game(), [near], WORLD_SPAWN);
    const { onIdleStop } = cast(engine);
    expect(engine.getSnapshot().phase).toBe('wait');
    expect(engine.getBobber()).toEqual({ x: near.x, y: near.y });
    engine.setSchools([far]);
    expect(engine.getSnapshot().phase).toBe('idle');
    expect(engine.getBobber()).toBeNull();
    expect(onIdleStop).toHaveBeenCalledTimes(1);
    engine.dispose();
  });

  it('새 어군 배열에 현재 어군이 남아 있으면 낚시를 이어 간다', () => {
    const engine = new GameFieldEngine('world', game(), [near], WORLD_SPAWN);
    const { onIdleStop } = cast(engine);
    engine.setSchools([near, far]);
    expect(engine.getSnapshot().phase).toBe('wait');
    expect(engine.getBobber()).toEqual({ x: near.x, y: near.y });
    expect(onIdleStop).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('어군 교체 뒤에는 옛 좌표로 캐스팅하지 않는다', () => {
    const engine = new GameFieldEngine('world', game(), [near], WORLD_SPAWN);
    engine.setSchools([far]);
    const { events } = cast(engine);
    expect(engine.getSnapshot().phase).toBe('idle');
    expect(events).toEqual([{ type: 'cast-denied', reason: 'range' }]);
    engine.dispose();
  });
});

describe('GameFieldEngine 막힘 안내', () => {
  const ORIGIN_LAT = 85.0344827586207;
  const at = (lon: number, lat: number) => ({ x: (lon + 180) * 32, y: (ORIGIN_LAT - lat) * 31.9 });
  const blocked = (events: FieldEvent[]) => events.filter(e => e.type === 'zone-blocked');

  /** 키를 누른 채 프레임을 여러 번 돌린다 */
  function push(code: string, lon: number, lat: number, frames: number) {
    const s = setup();
    s.engine.placePlayer(at(lon, lat));
    s.frame(1000, 950);
    s.engine.handleKeyDown(code, noop);
    for (let i = 0; i < frames; i++) s.frame(1050 + i * 50, 1000 + i * 50);
    return s;
  }

  /** N 셀(미개방 바다)을 포함한 합성 RegionPack으로 엔진을 세운다 */
  function setupClosedSea(startPos = { x: 40, y: 50 }) {
    const rows = [
      ...Array(5).fill('..................................................'),
      ...Array(5).fill('NNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNN'),
    ];
    const map = compileMap(8, 11, WORLD_LEGEND, rows);
    const pack: RegionPack = {
      ...WORLD,
      bounds: mapBounds(map),
      map,
      buildings: [],
      triggers: [],
      spawn: startPos,
    };
    const orig = REGION_PACKS.world;
    REGION_PACKS.world = pack;
    try {
      const s = setup();
      s.engine.placePlayer(startPos);
      return s;
    } finally {
      REGION_PACKS.world = orig;
    }
  }

  it('배 단계가 모자라 구역 게이트에 막혀도 키를 누르고 있는 동안 안내는 한 번이다', () => {
    const { events } = push('ArrowDown', 130, 19.25, 20); // 19N 아래는 동남아(배 3단계)
    expect(blocked(events)).toHaveLength(1);
    const { events: atlEvents } = push('ArrowDown', -30, 0.4, 20); // 0N 아래는 남대서양(배 8단계)
    expect(blocked(atlEvents)).toHaveLength(1);
  });

  it('열지 않은 바다(N 셀)에 닿은 채 키를 눌러도 안내는 한 번이다', () => {
    const { engine, events, frame } = setupClosedSea();
    engine.handleKeyDown('ArrowDown', noop);
    for (let i = 0; i < 20; i++) frame(1050 + i * 50, 1000 + i * 50);
    expect(blocked(events)).toEqual([{ type: 'zone-blocked', message: CLOSED_SEA_MSG }]);
  });

  /** 프레임 간격(ms)이 고르지 않은 입력을 흉내 낸다. 경계까지 남은 거리를 달리해 여러 번 시도한다 */
  function jitteryAnnouncements(code: string, lon: number, lat: number, latStep: number) {
    const counts: number[] = [];
    for (let k = 0; k < 12; k++) {
      const s = setup();
      s.engine.placePlayer(at(lon, lat + (code === 'ArrowUp' ? -1 : 1) * latStep * k));
      s.frame(1000, 950);
      s.engine.handleKeyDown(code, noop);
      let t = 1000;
      for (let i = 0; i < 40; i++) {
        for (const dt of [16.7, 16.7, 16.7, 6]) { s.frame(t + dt, t); t += dt; }
      }
      counts.push(blocked(s.events).length);
    }
    return counts;
  }

  it('프레임 간격이 고르지 않아도 구역 게이트에 막힌 채 누르는 동안 안내는 한 번이다', () => {
    expect(jitteryAnnouncements('ArrowDown', 130, 19.25, 0.01)).toEqual(Array(12).fill(1));
    expect(jitteryAnnouncements('ArrowDown', -30, 0.4, 0.01)).toEqual(Array(12).fill(1));
  });

  it('프레임 간격이 고르지 않아도 열지 않은 바다(N 셀)에 막힌 채 누르는 동안 안내는 한 번이다', () => {
    const counts: number[] = [];
    for (let k = 0; k < 12; k++) {
      const s = setupClosedSea({ x: 40, y: 48 + k * 0.4 });
      s.frame(1000, 950);
      s.engine.handleKeyDown('ArrowDown', noop);
      let t = 1000;
      for (let i = 0; i < 40; i++) {
        for (const dt of [16.7, 16.7, 16.7, 6]) { s.frame(t + dt, t); t += dt; }
      }
      counts.push(blocked(s.events).length);
    }
    expect(counts).toEqual(Array(12).fill(1));
  });

  it('경계를 따라 비스듬히 미끄러지며 입력을 이어 가도 막힌 동안은 안내를 다시 하지 않는다', () => {
    const cs = setupClosedSea({ x: 40, y: 50 });
    cs.frame(1000, 950);
    cs.engine.setMoveDirection({ x: 0.7071, y: 0.7071 });
    const cStart = cs.engine.getPosition();
    for (let i = 0; i < 60; i++) cs.frame(1050 + i * 50, 1000 + i * 50);
    const cEnd = cs.engine.getPosition();
    expect(Math.hypot(cEnd.x - cStart.x, cEnd.y - cStart.y)).toBeGreaterThan(100);
    expect(blocked(cs.events)).toEqual([{ type: 'zone-blocked', message: CLOSED_SEA_MSG }]);
  });

  it('키를 누른 채 낚시를 던졌다가 접혀도 같은 경계의 안내를 다시 하지 않는다', () => {
    const { engine, events, frame } = push('ArrowDown', -30, 0.4, 10);
    const raw = engine as unknown as { transition(p: string): void };
    raw.transition('wait');
    for (let i = 0; i < 5; i++) frame(3000 + i * 50, 2950 + i * 50);
    engine.cancelFishing();
    for (let i = 0; i < 10; i++) frame(4000 + i * 50, 3950 + i * 50);
    expect(blocked(events)).toHaveLength(1);

    const cs = setupClosedSea();
    cs.frame(1000, 950);
    cs.engine.handleKeyDown('ArrowDown', noop);
    for (let i = 0; i < 10; i++) cs.frame(1050 + i * 50, 1000 + i * 50);
    const csRaw = cs.engine as unknown as { transition(p: string): void };
    csRaw.transition('wait');
    for (let i = 0; i < 5; i++) cs.frame(3000 + i * 50, 2950 + i * 50);
    cs.engine.cancelFishing();
    for (let i = 0; i < 10; i++) cs.frame(4000 + i * 50, 3950 + i * 50);
    expect(blocked(cs.events)).toEqual([{ type: 'zone-blocked', message: CLOSED_SEA_MSG }]);
  });

  it('경계에서 충분히 멀어졌다 다시 닿으면 키를 떼지 않아도 안내를 다시 한다', () => {
    const { engine, events, frame } = push('ArrowUp', -8, -0.4, 10);
    engine.handleKeyDown('ArrowDown', noop);
    engine.releaseKey('ArrowUp');
    for (let i = 0; i < 20; i++) frame(3000 + i * 50, 2950 + i * 50);
    engine.releaseKey('ArrowDown');
    engine.handleKeyDown('ArrowUp', noop);
    for (let i = 0; i < 40; i++) frame(5000 + i * 50, 4950 + i * 50);
    expect(blocked(events)).toHaveLength(2);
  });

  it('경계에서 떨어졌다 다시 닿으면 안내를 다시 한다', () => {
    const { engine, events, frame } = push('ArrowUp', -8, -0.4, 10);
    engine.releaseKey('ArrowUp');
    frame(3000, 2950); // 입력이 없는 프레임
    engine.handleKeyDown('ArrowUp', noop);
    for (let i = 0; i < 10; i++) frame(3050 + i * 50, 3000 + i * 50);
    expect(blocked(events)).toHaveLength(2);
  });
});

/** 타이머를 직접 굴리는 시계. 숨은 탭처럼 발화 시각을 다음 1초 경계로 미루는 모드를 가진다 */
function simClock(alignToSecond: boolean) {
  let now = 1_000_000_000_000;
  let seq = 0;
  const timers = new Map<number, { due: number; fn: () => void }>();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  vi.stubGlobal('setTimeout', (fn: () => void, ms = 0) => {
    const target = now + ms;
    const due = alignToSecond ? Math.ceil(target / 1000) * 1000 : target;
    seq += 1;
    timers.set(seq, { due, fn });
    return seq;
  });
  vi.stubGlobal('clearTimeout', (id: number) => { timers.delete(id); });
  const origin = now;
  return {
    origin,
    /** 정렬 없이 정확한 시각에 깨는 타이머 — 네트워크 지연을 흉내 낸다 */
    exactTimer(fn: () => void, ms: number) {
      seq += 1;
      timers.set(seq, { due: now + ms, fn });
    },
    async runUntil(end: number) {
      for (;;) {
        let nextId = -1;
        let nextDue = Infinity;
        for (const [id, t] of timers) if (t.due < nextDue) { nextDue = t.due; nextId = id; }
        if (nextId < 0 || nextDue > end) break;
        const t = timers.get(nextId)!;
        timers.delete(nextId);
        now = nextDue;
        vi.setSystemTime(now);
        t.fn();
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
      }
      now = end;
      vi.setSystemTime(now);
    },
  };
}

describe('GameFieldEngine 방치 사이클 시간', () => {
  const RAND = 0.5;
  const WINDOW_MINUTES = 2;

  /**
   * 요청이 서버에 닿는 시간(업링크)과 응답이 돌아오는 시간을 흉내 내고, 서버 하한(catchTooSoon)을 서버 처리 시각으로 판정한다.
   * spikeMs가 null이면 지연이 없다. 숫자면 세 번에 한 번 업링크가 spikeMs만큼 더 걸린다.
   */
  async function runIdle(rod: number, alignToSecond: boolean, spikeMs: number | null, rand = RAND) {
    vi.spyOn(Math, 'random').mockReturnValue(rand);
    const clock = simClock(alignToSecond);
    const game = { ...newState(), rod };
    const engine = new GameFieldEngine('world', game, []);
    const serverTimes: number[] = [];
    let lastServerAt: string | null = null;
    let rejected = 0;
    let pending = false;
    let overlapped = 0;
    let requestIndex = 0;
    engine.updateContext(game, false, {
      dispatch: () => {
        if (pending) overlapped += 1;
        pending = true;
        const index = requestIndex;
        requestIndex += 1;
        const uplinkMs = spikeMs === null ? 0 : 50 + (index % 3 === 1 ? spikeMs : 0);
        const downlinkMs = spikeMs === null ? 0 : 50;
        return new Promise(resolve => {
          clock.exactTimer(() => {
            const serverAt = new Date(Date.now()).toISOString();
            if (catchTooSoon(game, 'pond', lastServerAt, serverAt)) {
              rejected += 1;
              clock.exactTimer(() => {
                pending = false;
                resolve({ status: 'rejected', error: 'too-fast' } as never);
              }, downlinkMs);
              return;
            }
            lastServerAt = serverAt;
            serverTimes.push(Date.now());
            clock.exactTimer(() => {
              pending = false;
              resolve({
                status: 'ok',
                result: { type: 'catch', fishId: 'carp', uid: 'u', info: { form: 'normal' }, released: [] },
              } as never);
            }, downlinkMs);
          }, uplinkMs);
        });
      },
      onEvent: noop,
      onScene: noop,
    });
    (engine as unknown as { school: unknown }).school = { id: 's', spot: 'pond', x: 0, y: 0 };
    (engine as unknown as { transition(p: string): void }).transition('wait');
    await clock.runUntil(clock.origin + 60_000 * WINDOW_MINUTES);
    engine.dispose();
    const gaps = serverTimes.slice(1).map((t, i) => t - serverTimes[i]);
    return { gaps, rejected, overlapped };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // 입질 대기는 최소와 최대의 중간(RAND 0.5), 그 뒤 바 시간과 획득 표시 시간
  const modelCycleMs = (rod: number) => {
    const { biteMin, biteMax, sweep } = rodStats(rod);
    return ((biteMin + biteMax) / 2 + sweep + 2.0) * 1000;
  };

  for (const rod of [25, 28, 30]) {
    it(`숨은 탭에서도 Lv${rod} 방치 사이클이 모델 시간에 1초 미만만 더해진다`, async () => {
      const { gaps, rejected } = await runIdle(rod, true, null);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      expect(gaps.length).toBeGreaterThan(8);
      expect(rejected).toBe(0);
      // 챔질 요청은 1초 정렬로 늦게 나가고 획득 카운트다운은 결과 도착부터 세므로, 모델보다 1초 미만으로 길 뿐 누적되지 않는다
      expect(mean).toBeGreaterThan(modelCycleMs(rod) - 60);
      expect(mean).toBeLessThan(modelCycleMs(rod) + 1000);
    });

    it(`포그라운드 Lv${rod} 방치 사이클은 모델 시간과 같다`, async () => {
      const { gaps } = await runIdle(rod, false, null);
      for (const gap of gaps) expect(Math.abs(gap - modelCycleMs(rod))).toBeLessThan(5);
    });
  }

  for (const spike of [0, 900, 2000, 2600]) {
    for (const hidden of [false, true]) {
      it(`세 번에 한 번 업링크 +${spike}ms ${hidden ? '숨은 탭' : '포그라운드'}에서 서버 하한 거절이 없고 응답 전에 재캐스트하지 않는다`, async () => {
        const { gaps, rejected, overlapped } = await runIdle(25, hidden, spike, 0);
        expect(gaps.length).toBeGreaterThan(3);
        expect(rejected).toBe(0);
        expect(overlapped).toBe(0);
      });
    }
  }
});

describe('GameFieldEngine 도시락 입질 단축', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const okCatch = { status: 'ok', result: { type: 'catch', fishId: 'carp', uid: 'u', info: { form: 'normal' }, released: [] } } as never;

  /** 첫 캐치를 judgment로 끝낸 뒤 이어지는 대기가 끝나기까지 걸리는 시간(ms)을 잰다 */
  function secondWaitMs(lunch: boolean, judgment: 'auto' | 'normal'): number {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const t0 = Date.parse('2026-11-12T00:00:00.000Z');
    vi.setSystemTime(t0);
    const game = {
      ...newState(), boat: 5, rod: 10,
      slots: { lunch: lunch ? { id: 'cook-lunch-bite', endsAt: new Date(t0 + 9 * 3600_000).toISOString() } : null, bait: null },
    };
    const engine = new GameFieldEngine('world', game, []);
    engine.updateContext(game, false, { dispatch: () => okCatch, onEvent: noop, onScene: noop });
    const raw = engine as unknown as { school: unknown; transition(p: string): void };
    raw.school = { id: 's', spot: 'pond', x: 0, y: 0 };
    raw.transition('wait');
    // 수동이면 입질 중에 눌러 첫 캐치를 수동으로 끝낸다. 방치면 타이머가 auto로 끝낸다
    if (judgment === 'normal') {
      let g = 0;
      while (engine.getSnapshot().phase !== 'bite' && g++ < 2000) vi.advanceTimersByTime(10);
      engine.action();
    }
    let guard = 0;
    while (engine.getSnapshot().phase !== 'catch' && guard++ < 5000) vi.advanceTimersByTime(10);
    guard = 0;
    while (engine.getSnapshot().phase !== 'wait' && guard++ < 5000) vi.advanceTimersByTime(10);
    const start = Date.now();
    guard = 0;
    while (engine.getSnapshot().phase === 'wait' && guard++ < 5000) vi.advanceTimersByTime(10);
    engine.dispose();
    return Date.now() - start;
  }

  it('방치 캐치 뒤의 대기는 도시락 입질 단축만큼 짧아진다', () => {
    const base = secondWaitMs(false, 'auto');
    const cut = secondWaitMs(true, 'auto');
    expect(cut).toBeLessThan(base * 0.95);
    expect(cut).toBeGreaterThan(base * 0.85);
  });
  it('수동 캐치 뒤의 대기에는 도시락 입질 단축을 넣지 않는다', () => {
    expect(secondWaitMs(true, 'normal')).toBe(secondWaitMs(false, 'normal'));
  });
});

describe('GameFieldEngine 게스트의 포구 출항', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  // 포구 트리거 바로 위 부두에서 시작한다
  const aboveHarbor = { x: V_PORT.x + V_PORT.w / 2, y: V_PORT.y - 1 };

  function village({ guest, boat }: { guest: boolean; boat: number }) {
    const game = { ...newState(), boat };
    const engine = new GameFieldEngine('village', game, [], aboveHarbor);
    const onScene = vi.fn();
    const events: FieldEvent[] = [];
    engine.updateContext(game, false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: event => { events.push(event); },
      onScene,
      guest,
    });
    const frame = (now: number, last: number) =>
      (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, now, last);
    return { engine, onScene, events, frame };
  }

  it('배가 있는 게스트는 장소를 바꾸지 않고 포구 앞으로 되밀리며 막혔다고 알린다', () => {
    const { engine, onScene, events, frame } = village({ guest: true, boat: 1 });
    engine.handleKeyDown('ArrowDown', noop);
    frame(1000, 950);
    expect(onScene).not.toHaveBeenCalled();
    expect(engine.getPosition()).toEqual(aboveHarbor);
    expect(events).toEqual([{ type: 'guest-blocked' }]);
  });

  it('막힌 채 계속 밀어도 알림은 한 번이고, 한 번 떨어졌다 다시 닿으면 다시 알린다', () => {
    const { engine, events, frame } = village({ guest: true, boat: 1 });
    engine.handleKeyDown('ArrowDown', noop);
    frame(1000, 950);
    frame(1050, 1000);
    frame(1100, 1050);
    expect(events.filter(event => event.type === 'guest-blocked')).toHaveLength(1);
    engine.releaseKey('ArrowDown');
    engine.handleKeyDown('ArrowUp', noop);
    frame(1150, 1100);
    engine.releaseKey('ArrowUp');
    engine.handleKeyDown('ArrowDown', noop);
    frame(1200, 1150);
    frame(1250, 1200);
    expect(events.filter(event => event.type === 'guest-blocked')).toHaveLength(2);
  });

  it('배가 없는 게스트는 배 없음 안내만 받고 게스트 막힘은 알리지 않는다', () => {
    const { engine, onScene, events, frame } = village({ guest: true, boat: 0 });
    engine.handleKeyDown('ArrowDown', noop);
    frame(1000, 950);
    expect(onScene).not.toHaveBeenCalled();
    expect(events).toEqual([{ type: 'trigger-blocked', message: expect.stringContaining('배가 필요해요') }]);
  });

  it('배가 없어 포구에서 막힌 채 계속 밀어도 배 없음 안내는 한 번이다', () => {
    const { engine, events, frame } = village({ guest: false, boat: 0 });
    engine.handleKeyDown('ArrowDown', noop);
    for (let i = 0; i < 30; i++) frame(1000 + i * 17, 983 + i * 17);
    expect(events.filter(event => event.type === 'trigger-blocked')).toHaveLength(1);
  });

  it('배가 없는 채 키를 뗐다가 다시 밀면 배 없음 안내를 다시 한다', () => {
    const { engine, events, frame } = village({ guest: false, boat: 0 });
    engine.handleKeyDown('ArrowDown', noop);
    frame(1000, 950);
    frame(1050, 1000);
    engine.releaseKey('ArrowDown');
    frame(1100, 1050);
    engine.handleKeyDown('ArrowDown', noop);
    frame(1150, 1100);
    frame(1200, 1150);
    expect(events.filter(event => event.type === 'trigger-blocked')).toHaveLength(2);
  });

  it('게스트가 아니면 막히지 않고 바다로 나간다', () => {
    const { engine, onScene, events, frame } = village({ guest: false, boat: 1 });
    engine.handleKeyDown('ArrowDown', noop);
    frame(1000, 950);
    expect(onScene).toHaveBeenCalledTimes(1);
    expect(onScene.mock.calls[0][0]).toEqual({ kind: 'region', id: 'world' });
    expect(events).toEqual([]);
  });

  it('게스트의 집 출입은 막지 않는다', () => {
    const game = { ...newState(), boat: 1 };
    const engine = new GameFieldEngine('village', game, [], { x: 130, y: 90 });
    const onScene = vi.fn();
    engine.updateContext(game, false, { dispatch: () => ({ status: 'rejected', error: 'bad-request' }), onEvent: noop, onScene, guest: true });
    engine.handleKeyDown('ArrowUp', noop);
    (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, 1000, 950);
    expect(onScene).toHaveBeenCalledTimes(1);
    expect(onScene.mock.calls[0][0]).toEqual({ kind: 'base', id: 'home' });
  });
});

describe('GameFieldEngine 이전 던짐의 응답', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const caught = (fishId: string) => ({
    status: 'ok', result: { type: 'catch', fishId, uid: fishId, info: { form: 'normal' }, released: [] },
  }) as never;

  /** 챔질 요청 A가 대기 중일 때 이동으로 낚시를 접고 다시 던져 챔질 B를 보낸 상태를 만든다 */
  function twoHooks() {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const game = { ...newState(), boat: 5, rod: 10 };
    const engine = new GameFieldEngine('world', game, []);
    const events: FieldEvent[] = [];
    const resolvers: Array<(value: unknown) => void> = [];
    engine.updateContext(game, false, {
      dispatch: () => new Promise(resolve => { resolvers.push(resolve as (value: unknown) => void); }) as never,
      onEvent: event => { events.push(event); },
      onScene: noop,
    });
    const raw = engine as unknown as { school: unknown; transition(p: string): void };
    const hook = () => {
      raw.school = { id: 's', spot: 'pond', x: 0, y: 0 };
      raw.transition('wait');
      raw.transition('bite');
      engine.action();
    };
    hook();
    engine.handleKeyDown('ArrowUp', noop);
    engine.releaseKey('ArrowUp');
    hook();
    return { engine, events, resolvers };
  }

  it('낚시를 접고 다시 던진 뒤 이전 요청의 응답이 와도 새 챔질의 단계에 적용하지 않고 획득 안내만 낸다', async () => {
    const { engine, events, resolvers } = twoHooks();
    expect(resolvers).toHaveLength(2);
    resolvers[0](caught('old'));
    await Promise.resolve();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'catch', fishId: null });
    const announced = () => events.flatMap(event => event.type === 'catch' ? [event.result.fishId] : []);
    expect(announced()).toEqual(['old']);
    resolvers[1](caught('new'));
    await Promise.resolve();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'catch', fishId: 'new' });
    expect(announced()).toEqual(['old', 'new']);
    engine.dispose();
  });

  it('다른 포획이 진행 중일 때 늦게 온 응답은 잡기 홀드를 잡지 않는다', async () => {
    const { engine, events, resolvers } = twoHooks();
    resolvers[0](caught('old'));
    await Promise.resolve();
    resolvers[1](caught('new'));
    await Promise.resolve();
    const holds = events.flatMap(event => event.type === 'catch' ? [[event.result.fishId, event.holdEndsAt] as const] : []);
    expect(holds.map(([id]) => id)).toEqual(['old', 'new']);
    expect(holds[0][1]).toBeLessThanOrEqual(Date.now());
    expect(holds[1][1]).toBeGreaterThan(Date.now());
    engine.dispose();
  });

  it('이전 요청의 거절은 새 챔질을 취소하지 않고 알리지도 않는다', async () => {
    const { engine, events, resolvers } = twoHooks();
    resolvers[0]({ status: 'rejected', error: 'too-fast' });
    await Promise.resolve();
    expect(engine.getSnapshot().phase).toBe('catch');
    expect(events.filter(event => event.type === 'catch-rejected')).toEqual([]);
    engine.dispose();
  });

  it('이동으로 낚시를 접은 뒤 돌아온 응답은 단계를 바꾸지 않고 획득 안내만 낸다', async () => {
    const { engine, events, resolvers } = twoHooks();
    resolvers[1](caught('new'));
    await Promise.resolve();
    engine.cancelFishing();
    resolvers[0](caught('old'));
    await Promise.resolve();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'idle', fishId: null });
    expect(events.filter(event => event.type === 'catch')).toHaveLength(2);
    engine.dispose();
  });
});

describe('GameFieldEngine 이동 취소 후 즉시 재캐스팅 및 429 복구', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('획득 카드를 이동으로 취소하고 바로 다시 던져도 최소 캐치 간격을 채워 catchTooSoon 429가 나지 않는다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const t0 = Date.parse('2026-11-26T00:00:00.000Z');
    vi.setSystemTime(t0);
    const game = { ...newState(), boat: 5, rod: 10 };
    const school = { id: 's', spot: 'pond' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    let lastServerCatchAt: string | null = null;
    const rejectedErrors: string[] = [];
    let catches = 0;
    engine.updateContext(game, false, {
      dispatch: action => {
        const nowIso = new Date(Date.now()).toISOString();
        if (catchTooSoon(game, action.spot, lastServerCatchAt, nowIso)) {
          rejectedErrors.push('too-fast');
          return { status: 'rejected', error: 'too-fast' as never };
        }
        lastServerCatchAt = nowIso;
        catches += 1;
        return {
          status: 'ok',
          result: { type: 'catch', fishId: 'crucian', uid: `u-${catches}`, info: { form: 'normal' }, released: [] },
        } as never;
      },
      onEvent: noop,
      onScene: noop,
    });

    // 1차 캐스팅 → 입질 → 즉시 챔질 → 획득 카드 진입
    engine.action();
    let g = 0;
    while (engine.getSnapshot().phase !== 'bite' && g++ < 2000) vi.advanceTimersByTime(10);
    expect(engine.getSnapshot().phase).toBe('bite');
    engine.action();
    await Promise.resolve();
    expect(engine.getSnapshot().phase).toBe('catch');

    // 획득 카드 2초를 채우지 않고 100ms 만에 이동으로 취소하고 즉시 재캐스팅
    vi.advanceTimersByTime(100);
    engine.handleKeyDown('ArrowLeft', noop);
    engine.releaseKey('ArrowLeft');
    expect(engine.getSnapshot().phase).toBe('idle');

    engine.action();
    expect(engine.getSnapshot().phase).toBe('wait');

    // 최소 입질 대기를 지나 bite가 뜰 때까지 진행 후 즉시 챔질
    g = 0;
    while (engine.getSnapshot().phase !== 'bite' && g++ < 5000) vi.advanceTimersByTime(10);
    expect(engine.getSnapshot().phase).toBe('bite');
    engine.action();
    await Promise.resolve();

    expect(rejectedErrors).toEqual([]);
    expect(catches).toBe(2);
    engine.dispose();
  });

  it('첫 챔질 응답이 오기 전에 이동으로 취소하고 다시 던져도 이전 캐치 확정 뒤 하한을 지킨다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const t0 = Date.parse('2026-11-26T00:00:00.000Z');
    vi.setSystemTime(t0);
    const game = { ...newState(), boat: 5, rod: 10 };
    const school = { id: 's', spot: 'pond' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    let lastServerCatchAt: string | null = null;
    const rejectedErrors: string[] = [];
    let resolveFirst: ((v: unknown) => void) | null = null;
    let callCount = 0;
    engine.updateContext(game, false, {
      dispatch: action => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise(resolve => { resolveFirst = resolve as (v: unknown) => void; }) as never;
        }
        const nowIso = new Date(Date.now()).toISOString();
        if (catchTooSoon(game, action.spot, lastServerCatchAt, nowIso)) {
          rejectedErrors.push('too-fast');
          return { status: 'rejected', error: 'too-fast' as never };
        }
        lastServerCatchAt = nowIso;
        return {
          status: 'ok',
          result: { type: 'catch', fishId: 'crucian', uid: 'u-2', info: { form: 'normal' }, released: [] },
        } as never;
      },
      onEvent: noop,
      onScene: noop,
    });

    engine.action();
    let g = 0;
    while (engine.getSnapshot().phase !== 'bite' && g++ < 2000) vi.advanceTimersByTime(10);
    engine.action();
    expect(engine.getSnapshot().phase).toBe('catch');

    // 응답 전에 취소하고 바로 재캐스팅
    vi.advanceTimersByTime(50);
    engine.handleKeyDown('ArrowLeft', noop);
    engine.releaseKey('ArrowLeft');
    engine.action();
    expect(engine.getSnapshot().phase).toBe('wait');

    // 이제 첫 번째 응답이 뒤늦게 도착해 서버가 last_catch_at을 찍는다
    vi.advanceTimersByTime(100);
    lastServerCatchAt = new Date(Date.now()).toISOString();
    resolveFirst!({
      status: 'ok',
      result: { type: 'catch', fishId: 'crucian', uid: 'u-1', info: { form: 'normal' }, released: [] },
    });
    await Promise.resolve();

    g = 0;
    while (engine.getSnapshot().phase !== 'bite' && g++ < 5000) vi.advanceTimersByTime(10);
    expect(engine.getSnapshot().phase).toBe('bite');
    engine.action();
    await Promise.resolve();

    expect(rejectedErrors).toEqual([]);
    expect(callCount).toBe(2);
    engine.dispose();
  });
});

describe('GameFieldEngine 이벤트 2 표준 스펙 및 사운드 훅', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('이벤트 2 구역에서는 개인 낚싯대·유물·도시락 보정을 무시하고 Lv20 표준 입질 대기와 존(노란 10%, 빨간 0%)을 쓴다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const t0 = Date.parse('2026-11-26T00:00:00.000Z');
    vi.setSystemTime(t0);
    // Lv1 낚싯대(일반 해역이면 power 부족 + 4~8초 대기)라도 이벤트 2에서는 Lv20 표준 2.3~4.3초, 줄 끊어짐 없음
    const lowRodGame = { ...newState(), boat: 0, rod: 1, slots: { lunch: { id: 'cook-lunch-bite', endsAt: '2099-01-01T00:00:00.000Z' }, bait: null } };
    const school = { id: 'ch-1', spot: 'championship' as const, x: 152, y: 140 };
    const engine = new GameFieldEngine('championship', lowRodGame, [school], { x: 152, y: 120 });
    const events: FieldEvent[] = [];
    engine.updateContext(lowRodGame, false, {
      dispatch: () => ({
        status: 'ok',
        result: {
          type: 'catch',
          fishId: 'event-glaaki',
          uid: 'u-ev1',
          info: { form: 'variant', size: 100, percentile: 10, isBig: true, isNew: true },
          released: [],
        },
      } as never),
      onEvent: event => { events.push(event); },
      onScene: noop,
    });

    engine.action();
    // 2.29초에는 아직 wait, 2.30초에는 bite 진입 + bite 이벤트 발화
    vi.advanceTimersByTime(2290);
    expect(engine.getSnapshot().phase).toBe('wait');
    vi.advanceTimersByTime(10);
    expect(engine.getSnapshot().phase).toBe('bite');
    expect(events).toContainEqual({ type: 'bite', spot: 'championship' });
    expect(events.some(e => e.type === 'line-cut')).toBe(false);

    // Lv60 낚싯대라도 이벤트 2에서는 빨간 존이 0%이므로 중앙 챔질도 good까지만 판정된다
    const highRodGame = { ...newState(), boat: 9, rod: 60 };
    engine.updateContext(highRodGame, false, {
      dispatch: () => ({
        status: 'ok',
        result: {
          type: 'catch',
          fishId: 'event-glaaki',
          uid: 'u-ev2',
          info: { form: 'variant', size: 100, percentile: 10, isBig: true, isNew: true },
          released: [],
        },
      } as never),
      onEvent: event => { events.push(event); },
      onScene: noop,
    });
    vi.advanceTimersByTime(700); // sweep 1.4s 중앙(0.5)
    engine.action();
    await Promise.resolve();

    const catchEvent = events.find(e => e.type === 'catch');
    expect(catchEvent).toMatchObject({
      type: 'catch',
      judgment: 'good',
      manual: true,
      rarity: 'legendary',
      variant: true,
      named: false,
      // 점프 좌표는 어군 위치와 배 머리 위, 홀드 종료는 결과 도착 시각에 등급별 홀드 길이를 더한 값이다
      jump: { from: { x: 152, y: 140 }, to: { x: 152, y: 114 } },
      holdEndsAt: t0 + 2290 + 10 + 700 + 2700,
    });
    // 전설 이벤트 어종(글라키)은 전설 획득 홀드 시간(2700ms) 동안 catch 상태를 유지한다
    vi.advanceTimersByTime(2600);
    expect(engine.getSnapshot().phase).toBe('catch');
    vi.advanceTimersByTime(150);
    expect(engine.getSnapshot().phase).toBe('wait');

    engine.dispose();
  });

  it('catch 이벤트가 수동/방치, good/perfect, 등급, 변이, 네임드 상태를 사운드 훅으로 구분해 알린다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const t0 = Date.parse('2026-11-26T00:00:00.000Z');
    vi.setSystemTime(t0);
    const game = { ...newState(), boat: 5, rod: 30 };
    const school = { id: 's', spot: 'pond' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    const events: FieldEvent[] = [];
    let call = 0;
    engine.updateContext(game, false, {
      dispatch: () => {
        call += 1;
        return {
          status: 'ok',
          result: call === 1
            ? { type: 'catch', fishId: 'crucian', uid: 'u1', info: { form: 'normal', size: 20, percentile: 50, isBig: false, isNew: false }, released: [], ticket: 'q-named' }
            : { type: 'catch', fishId: 'carp', uid: 'u2', info: { form: 'variant', size: 40, percentile: 5, isBig: true, isNew: true }, released: [] },
        } as never;
      },
      onEvent: event => { events.push(event); },
      onScene: noop,
    });

    // 1) 수동 perfect + 네임드 티켓
    const raw = engine as unknown as { school: unknown; transition(p: string): void };
    raw.school = school;
    raw.transition('wait');
    raw.transition('bite');
    vi.advanceTimersByTime(700); // exact center -> perfect (rod 30 over pond)
    engine.action();
    await Promise.resolve();

    // 2) 방치(auto) + 변이
    raw.transition('wait');
    raw.transition('bite');
    vi.advanceTimersByTime(1500); // timeout -> auto
    await Promise.resolve();

    const catches = events.filter(e => e.type === 'catch');
    expect(catches).toHaveLength(2);
    expect(catches[0]).toMatchObject({
      type: 'catch',
      judgment: 'perfect',
      manual: true,
      rarity: 'common',
      variant: false,
      named: true,
    });
    expect(catches[1]).toMatchObject({
      type: 'catch',
      judgment: 'auto',
      manual: false,
      variant: true,
      named: false,
    });
    engine.dispose();
  });
});

describe('GameFieldEngine 빨간 존 위치와 챔질 경과', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('캐스트 시드의 빨간 존 중심으로 판정하고 챔질 경과를 요청에 담는다', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.setSystemTime(Date.parse('2026-11-26T00:00:00.000Z'));
    const game = { ...newState(), boat: 5, rod: 20 };
    const school = { id: 's', spot: 'pond' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    const sent: unknown[] = [];
    engine.updateContext(game, false, {
      dispatch: action => {
        sent.push(action);
        return {
          status: 'ok',
          result: { type: 'catch', fishId: 'crucian', uid: 'u', info: { form: 'normal' }, released: [] },
        } as never;
      },
      onEvent: noop,
      onScene: noop,
      seedContext: () => ({ uid: 'user-1', saveVersion: 7 }),
    });

    const zones = powerZones(game, 'pond');
    expect(zones.red).toBeGreaterThan(0);
    const center = redZoneCenter('user-1:7', zones.yellow / 100, zones.red / 100);
    engine.action();
    let guard = 0;
    while (engine.getSnapshot().phase !== 'bite' && guard++ < 2000) vi.advanceTimersByTime(10);
    expect(engine.getSnapshot().phase).toBe('bite');
    const raw = engine as unknown as { biteStart: number };
    const sweepMs = rodAxes(game).sweep.value * 1000;
    const targetAt = raw.biteStart + center * sweepMs;
    vi.advanceTimersByTime(Math.max(0, targetAt - Date.now()));
    engine.action();

    expect(sent).toHaveLength(1);
    const action = sent[0] as { judgment?: string; biteElapsed?: number };
    expect(action.judgment).toBe('perfect');
    expect(action.biteElapsed).toBeCloseTo(center * sweepMs, 0);
    engine.dispose();
  });

  it('renderFrame은 분지 호수에서도 저장 외형을 그대로 renderRegion에 넘기고 모자를 바꾸지 않는다', () => {
    const look = { shirt: 0, pants: 0, outfit: 'sunset', hat: 'cap-red', costume: null, boatSkin: null };
    const game = { ...newState(), look };
    const engine = new GameFieldEngine('world', game, [], WORLD_SPAWN);
    (engine as unknown as { def: RegionPack }).def = { ...WORLD, id: 'championship' as never };
    (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, 1000, 950);

    expect(renderRegion).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ id: 'championship' }),
      expect.objectContaining({ look }),
    );
    // 입장·퇴장 어느 쪽도 세이브 외형을 바꾸지 않는다
    expect(game.look).toEqual(look);
    engine.dispose();
  });
});

describe('GameFieldEngine 효과 출처 주입', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const jump = (over: Partial<JumpFx> = {}): JumpFx =>
    ({ x: 300, y: 400, fishId: 'goldcarp', form: 'variant', t: 0.25, intensity: 'large', ...over });
  const frame = (engine: GameFieldEngine, now: number, last: number) =>
    (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, now, last);

  it('효과 출처가 없으면 렌더 입력의 점프 목록은 비어 있다', () => {
    const engine = new GameFieldEngine('world', newState(), [], WORLD_SPAWN);
    const renderMock = vi.mocked(renderRegion);
    renderMock.mockClear();
    frame(engine, 1000, 950);
    expect(renderMock.mock.calls[0][2].localJumps).toEqual([]);
    expect(renderMock.mock.calls[0][2].peerJumps).toEqual([]);
    engine.dispose();
  });

  it('효과 출처가 프레임마다 벽시계 시각으로 불려 내 점프와 피어 점프를 렌더 입력에 넘긴다', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-26T00:00:00.000Z'));
    const engine = new GameFieldEngine('world', newState(), [], WORLD_SPAWN);
    const local = [jump({ x: 1, y: 2 })];
    const peer = [jump({ x: 3, y: 4 })];
    const source = vi.fn(() => ({ reducedMotion: true, localJumps: local, peerJumps: peer, judgment: null }));
    engine.setFxSource(source);
    const renderMock = vi.mocked(renderRegion);
    renderMock.mockClear();
    frame(engine, 1000, 950);
    expect(source).toHaveBeenCalledWith(Date.now());
    expect(renderMock.mock.calls[0][2].localJumps).toBe(local);
    expect(renderMock.mock.calls[0][2].peerJumps).toBe(peer);
    engine.setFxSource(null);
    renderMock.mockClear();
    frame(engine, 1100, 1050);
    expect(renderMock.mock.calls[0][2].localJumps).toEqual([]);
    engine.dispose();
  });

  it('포획이 확정돼도 엔진은 점프를 직접 쥐지 않고 사건에 좌표만 싣는다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.setSystemTime(Date.parse('2026-11-26T00:00:00.000Z'));
    const game = { ...newState(), boat: 5, rod: 10 };
    const school = { id: 's1', spot: 'pond' as const, x: WORLD_SPAWN.x + 12, y: WORLD_SPAWN.y - 8 };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    const events: FieldEvent[] = [];
    engine.updateContext(game, false, {
      dispatch: () => ({
        status: 'ok',
        result: { type: 'catch', fishId: 'goldfish', uid: 'u-1', info: { form: 'variant' }, released: [] },
      }) as never,
      onEvent: event => { events.push(event); },
      onScene: noop,
    });
    engine.action();
    let g = 0;
    while (engine.getSnapshot().phase !== 'bite' && g++ < 2000) vi.advanceTimersByTime(10);
    engine.action();
    await Promise.resolve();
    expect(events.find(e => e.type === 'catch')).toMatchObject({
      // 바다에서는 배 단계별로 사람이 서는 자리의 손이 목표다
      jump: { from: { x: school.x, y: school.y }, to: fieldBoatHand(fieldBoatLayout(5, WORLD_SPAWN.x, WORLD_SPAWN.y, 0)) },
    });
    engine.dispose();
  });

  it('배 스킨이 적용되면 포획 점프 도착점이 스킨 서는 열의 손 자리를 따른다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const game = {
      ...newState(),
      boat: 8,
      rod: 10,
      boatSkins: ['angler-raft'],
      look: { ...newState().look, boatSkin: 'angler-raft' },
    };
    const school = { id: 's1', spot: 'pond' as const, x: WORLD_SPAWN.x + 12, y: WORLD_SPAWN.y - 8 };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    const events: FieldEvent[] = [];
    engine.updateContext(game, false, {
      dispatch: () => ({
        status: 'ok',
        result: { type: 'catch', fishId: 'goldfish', uid: 'u-1', info: { form: 'normal' }, released: [] },
      }) as never,
      onEvent: event => { events.push(event); },
      onScene: noop,
    });
    engine.action();
    let g = 0;
    while (engine.getSnapshot().phase !== 'bite' && g++ < 2000) vi.advanceTimersByTime(10);
    engine.action();
    await Promise.resolve();
    expect(events.find(e => e.type === 'catch')).toMatchObject({
      jump: { from: { x: school.x, y: school.y }, to: fieldBoatHand(fieldBoatLayout(8, WORLD_SPAWN.x, WORLD_SPAWN.y, 0, 'angler-raft')) },
    });
    engine.dispose();
  });
});

describe('GameFieldEngine 프레임 경과 콜백(onFrame)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setupRaf(initialNow = 100) {
    vi.spyOn(performance, 'now').mockReturnValue(initialNow);
    const queue: FrameRequestCallback[] = [];
    let nextId = 1;
    const raf = vi.fn((cb: FrameRequestCallback) => {
      queue.push(cb);
      return nextId++;
    });
    const caf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
    return { queue, raf, caf, canvas };
  }

  it('rAF 프레임마다 이전 프레임과의 경과 시간(now - last)을 onFrame에 전달한다', () => {
    const { queue, raf, canvas } = setupRaf(100);
    const onFrame = vi.fn();
    const engine = new GameFieldEngine('world', newState(), [], WORLD_SPAWN);
    engine.updateContext(newState(), false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: noop,
      onScene: noop,
      onFrame,
    });

    engine.attachCanvas(canvas);
    expect(raf).toHaveBeenCalledTimes(1);

    queue.shift()!(116.5);
    expect(onFrame).toHaveBeenNthCalledWith(1, 16.5);
    expect(raf).toHaveBeenCalledTimes(2);

    queue.shift()!(149.75);
    expect(onFrame).toHaveBeenNthCalledWith(2, 33.25);
    expect(raf).toHaveBeenCalledTimes(3);

    engine.dispose();
  });

  it('onFrame이 예외를 던져도 다음 프레임 예약과 루프가 멈추지 않는다', () => {
    const { queue, raf, canvas } = setupRaf(100);
    const onFrame = vi.fn((_elapsedMs: number) => {
      if (onFrame.mock.calls.length === 1) throw new Error('observer error');
    });
    const engine = new GameFieldEngine('world', newState(), [], WORLD_SPAWN);
    engine.updateContext(newState(), false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: noop,
      onScene: noop,
      onFrame,
    });

    engine.attachCanvas(canvas);
    expect(() => queue.shift()!(116)).not.toThrow();
    expect(raf).toHaveBeenCalledTimes(2);

    expect(() => queue.shift()!(136)).not.toThrow();
    expect(onFrame).toHaveBeenNthCalledWith(1, 16);
    expect(onFrame).toHaveBeenNthCalledWith(2, 20);
    expect(raf).toHaveBeenCalledTimes(3);

    engine.dispose();
  });

  it('onFrame 안에서 dispose되면 다음 프레임을 예약하지 않는다', () => {
    const { queue, raf, canvas } = setupRaf(100);
    const engine = new GameFieldEngine('world', newState(), [], WORLD_SPAWN);
    const onFrame = vi.fn(() => { engine.dispose(); });
    engine.updateContext(newState(), false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: noop,
      onScene: noop,
      onFrame,
    });

    engine.attachCanvas(canvas);
    expect(raf).toHaveBeenCalledTimes(1);

    queue.shift()!(116);
    expect(onFrame).toHaveBeenCalledWith(16);
    expect(raf).toHaveBeenCalledTimes(1);
  });
});

describe('GameFieldEngine 동서 원통 위치 정규화', () => {
  it('world 팩에서 범위를 넘는 x를 정본 범위 [0, W)로 접는다', () => {
    const { engine } = setup();
    const W = WORLD.bounds.w;
    engine.placePlayer({ x: W + 5, y: WORLD_SPAWN.y });
    expect(engine.getPosition().x).toBe(5);
    engine.placePlayer({ x: -5, y: WORLD_SPAWN.y });
    expect(engine.getPosition().x).toBe(W - 5);
    engine.dispose();
  });
});

describe('GameFieldEngine 생성자 정규화', () => {
  it('world 팩은 initialPos의 x를 처음부터 정본 범위 [0, W)로 접는다', () => {
    const W = WORLD.bounds.w;
    expect(new GameFieldEngine('world', newState(), [], { x: W + 50, y: WORLD_SPAWN.y }).getPosition().x).toBe(50);
    expect(new GameFieldEngine('world', newState(), [], { x: -5, y: WORLD_SPAWN.y }).getPosition().x).toBe(W - 5);
  });
});

describe('GameFieldEngine 경계 래치 거리', () => {
  const W = WORLD.bounds.w;

  const withPack = (key: string, trigger: RegionPack['triggers'][number], run: (id: keyof typeof REGION_PACKS) => void) => {
    const id = key as unknown as keyof typeof REGION_PACKS;
    REGION_PACKS[id] = { ...WORLD, id, triggers: [trigger] };
    try { run(id); } finally { delete (REGION_PACKS as Record<string, RegionPack>)[id]; }
  };

  const engineAt = (id: keyof typeof REGION_PACKS, x: number, callbacks: { onScene: () => void; onLeaveEventZone: () => void }) => {
    const game = newState();
    // y=1500(북위 약 38°)은 어느 구역에도 속하지 않는 열린 물이다 — 북극 q가 전 경도를 덮어도
    // 구역 게이트와 무관하게 경계 래치만 검증한다.
    const engine = new GameFieldEngine(id, game, [], { x, y: 1500 });
    engine.updateContext(game, false, {
      dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
      onEvent: noop,
      onScene: callbacks.onScene,
      onLeaveEventZone: callbacks.onLeaveEventZone,
    });
    const frame = (now: number, last: number) =>
      (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, now, last);
    return { engine, frame };
  };

  it('거점 래치는 경계를 넘은 24px 안 이탈을 해제로 보지 않는다', () => {
    withPack('__cyl_latch_base__', { rect: { x: W - 10, y: 1490, w: 5, h: 20 }, action: 'base', base: 'harbor', msg: 't' }, id => {
      const onScene = vi.fn();
      const { engine, frame } = engineAt(id, W - 11, { onScene, onLeaveEventZone: noop });
      engine.handleKeyDown('ArrowRight', noop);
      let t = 1000;
      for (let i = 0; i < 10 && onScene.mock.calls.length === 0; i++) { frame(t + 50, t); t += 50; }
      expect(onScene).toHaveBeenCalledTimes(1);

      // 입력을 유지한 채 래치 기준점(W-11)에서 wrap 16px 떨어진 5로 — 원통에서는 24px 안
      engine.placePlayer({ x: 5, y: 1500 });
      frame(t + 50, t); t += 50;
      // 트리거 안(W-8)에서 이동 없이(dt=0) 판정 — 래치가 살아 있으면 재발화하지 않는다
      engine.placePlayer({ x: W - 8, y: 1500 });
      frame(t, t);
      expect(onScene).toHaveBeenCalledTimes(1);
      engine.dispose();
    });
  });

  it('이벤트 구역 퇴장 래치도 경계를 넘은 24px 안 이탈을 해제로 보지 않는다', () => {
    withPack('__cyl_latch_leave__', { rect: { x: W - 10, y: 1490, w: 5, h: 20 }, action: 'leaveEventZone' }, id => {
      const onLeaveEventZone = vi.fn();
      const { engine, frame } = engineAt(id, W - 11, { onScene: noop, onLeaveEventZone });
      engine.handleKeyDown('ArrowRight', noop);
      let t = 1000;
      for (let i = 0; i < 10 && onLeaveEventZone.mock.calls.length === 0; i++) { frame(t + 50, t); t += 50; }
      expect(onLeaveEventZone).toHaveBeenCalledTimes(1);

      engine.placePlayer({ x: 5, y: 1500 });
      frame(t + 50, t); t += 50;
      engine.placePlayer({ x: W - 8, y: 1500 });
      frame(t, t);
      expect(onLeaveEventZone).toHaveBeenCalledTimes(1);
      engine.dispose();
    });
  });
});

describe('GameFieldEngine 파워 미달 알림과 스냅샷', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const okCatch = {
    status: 'ok' as const,
    result: { type: 'catch' as const, fishId: 'carp', uid: 'u-p1', info: { form: 'normal' as const }, released: [] },
  };

  it('요구 파워와 총 파워(기본 또는 명성 가산)가 정확히 일치하면 캐스팅과 수동 챔질 모두 line-cut을 발화하지 않고 underpowered가 null이다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const cases = [
      { spot: 'pond' as const, game: { ...newState(), rod: 1, fame: 0 } },
      { spot: 'river' as const, game: { ...newState(), rod: 2, fame: 400_000 } },
    ];

    for (const { spot, game } of cases) {
      const zones = powerZones(game, spot);
      expect(zones.mult).toBe(1);
      expect(zones.yellow).toBe(0);

      const school = { id: `s-${spot}`, spot, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
      const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
      const events: FieldEvent[] = [];
      engine.updateContext(game, false, {
        dispatch: () => okCatch as never,
        onEvent: event => { events.push(event); },
        onScene: noop,
      });

      expect(engine.getSnapshot().underpowered).toBeNull();
      engine.action();
      expect(engine.getSnapshot().phase).toBe('wait');
      expect(engine.getSnapshot().underpowered).toBeNull();
      expect(events.filter(e => e.type === 'line-cut')).toHaveLength(0);

      let guard = 0;
      while (engine.getSnapshot().phase !== 'bite' && guard++ < 2000) vi.advanceTimersByTime(10);
      expect(engine.getSnapshot().phase).toBe('bite');
      expect(engine.getSnapshot().underpowered).toBeNull();

      engine.action();
      await Promise.resolve();
      expect(engine.getSnapshot().phase).toBe('catch');
      expect(engine.getSnapshot().underpowered).toBeNull();
      expect(events.filter(e => e.type === 'line-cut')).toHaveLength(0);

      engine.dispose();
    }
  });

  it('실제 파워 미달 수역에서는 첫 수동 캐스팅 시점에 즉시 1회 line-cut을 발화하고 2초 타이머나 자동 재캐스트에서 반복 발화하지 않는다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);

    // 고레벨 낚싯대(짧은 입질 대기)에서도 첫 캐스팅 즉시 1회 발화해야 한다
    const game = { ...newState(), boat: 8, rod: 45, fame: 0 };
    const school = { id: 's-ben', spot: 'benguela' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
    const engine = new GameFieldEngine('world', game, [school], WORLD_SPAWN);
    const events: FieldEvent[] = [];
    engine.updateContext(game, false, {
      dispatch: () => okCatch as never,
      onEvent: event => { events.push(event); },
      onScene: noop,
    });

    engine.action();
    // 타이머를 진행하지 않아도 cast 직후 즉시 line-cut 1회 발화
    expect(events).toEqual([
      { type: 'cast', spot: 'benguela' },
      { type: 'line-cut' },
    ]);
    expect(engine.getSnapshot().underpowered).toEqual({ power: 230, req: 235 });

    // 방치 어획 후 자동 재캐스트(wait)와 2초 이상 경과에도 추가 line-cut이 발화하지 않는다
    let guard = 0;
    while (engine.getSnapshot().phase !== 'bite' && guard++ < 2000) vi.advanceTimersByTime(10);
    expect(engine.getSnapshot().underpowered).toEqual({ power: 230, req: 235 });
    guard = 0;
    while (engine.getSnapshot().phase !== 'catch' && guard++ < 2000) vi.advanceTimersByTime(10);
    await Promise.resolve();
    expect(engine.getSnapshot().underpowered).toEqual({ power: 230, req: 235 });
    guard = 0;
    while (engine.getSnapshot().phase !== 'wait' && guard++ < 2000) vi.advanceTimersByTime(10);
    vi.advanceTimersByTime(500);
    expect(events.filter(e => e.type === 'line-cut')).toHaveLength(1);

    // 다음 입질에서 수동 챔질하면 실제 미달(mult > 1)이므로 line-cut이 발화한다
    guard = 0;
    while (engine.getSnapshot().phase !== 'bite' && guard++ < 2000) vi.advanceTimersByTime(10);
    engine.action();
    expect(events.filter(e => e.type === 'line-cut')).toHaveLength(2);

    // 낚시 취소 후 idle에서는 underpowered가 null로 돌아간다
    engine.cancelFishing();
    expect(engine.getSnapshot().phase).toBe('idle');
    expect(engine.getSnapshot().underpowered).toBeNull();
    engine.dispose();
  });

  it('이벤트 구역에서는 개인 낚싯대 레벨이 낮아도 underpowered가 null이고 line-cut을 발화하지 않는다', () => {
    vi.useFakeTimers();
    const game = { ...newState(), rod: 1 };
    const school = { id: 'ch-1', spot: 'championship' as const, x: 152, y: 140 };
    const engine = new GameFieldEngine('championship', game, [school], { x: 152, y: 120 });
    const events: FieldEvent[] = [];
    engine.updateContext(game, false, {
      dispatch: () => okCatch as never,
      onEvent: event => { events.push(event); },
      onScene: noop,
    });

    engine.action();
    expect(engine.getSnapshot().phase).toBe('wait');
    expect(engine.getSnapshot().underpowered).toBeNull();
    expect(events.filter(e => e.type === 'line-cut')).toHaveLength(0);
    engine.dispose();
  });

  it('updateContext로 낚싯대 강화나 명성 상승이 반영되면 underpowered 스냅샷이 즉시 갱신되고 구독자에게 알린다', () => {
    vi.useFakeTimers();
    const initial = { ...newState(), rod: 1, fame: 0 };
    const school = { id: 's-riv', spot: 'river' as const, x: WORLD_SPAWN.x, y: WORLD_SPAWN.y };
    const engine = new GameFieldEngine('world', initial, [school], WORLD_SPAWN);
    const callbacks = {
      dispatch: () => okCatch as never,
      onEvent: noop,
      onScene: noop,
    };
    engine.updateContext(initial, false, callbacks);
    engine.action();
    expect(engine.getSnapshot().underpowered).toEqual({ power: 10, req: 20 });

    const listener = vi.fn();
    engine.subscribe(listener);

    // 낚싯대 강화(여전히 미달) -> power 수치가 즉시 갱신됨
    engine.updateContext({ ...initial, rod: 2 }, false, callbacks);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot().underpowered).toEqual({ power: 15, req: 20 });

    // 같은 파워 상태로 컨텍스트만 바뀌면 불필요하게 알리지 않는다
    engine.updateContext({ ...initial, rod: 2, gold: 999 }, true, callbacks);
    expect(listener).toHaveBeenCalledTimes(1);

    // 명성 가산으로 요구 파워 충족(15 + 5 = 20) -> underpowered가 null로 즉시 해제됨
    engine.updateContext({ ...initial, rod: 2, fame: 400_000 }, false, callbacks);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(engine.getSnapshot().underpowered).toBeNull();

    engine.dispose();
  });
});

describe('GameFieldEngine 배 방향·이동·항적·포획 목표', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  const lastRenderView = () => vi.mocked(renderRegion).mock.calls.at(-1)?.[2];

  const withOpenWrapPack = (run: (id: keyof typeof REGION_PACKS, w: number) => void) => {
    const id = '__test_open_wrap__' as unknown as keyof typeof REGION_PACKS;
    const map = compileMap(8, 11, { '.': { water: true } }, Array.from({ length: 24 }, () => '.'.repeat(40)));
    const bounds = mapBounds(map); // w=320, h=264
    REGION_PACKS[id] = {
      ...WORLD,
      id,
      bounds,
      map,
      wrapX: true,
      triggers: [],
      buildings: [],
      decks: [],
      spawn: { x: 160, y: 120 },
    };
    try { run(id, bounds.w); } finally { delete (REGION_PACKS as Record<string, RegionPack>)[id]; }
  };

  const makeEngine = (
    region: keyof typeof REGION_PACKS,
    game = { ...newState(), boat: 5, rod: 10 },
    schools: { id: string; spot: 'pond'; x: number; y: number }[] = [],
    initialPos?: { x: number; y: number },
  ) => {
    const engine = new GameFieldEngine(region, game, schools, initialPos);
    const events: FieldEvent[] = [];
    engine.updateContext(game, false, {
      dispatch: () => ({
        status: 'ok',
        result: {
          type: 'catch',
          uid: 'c1',
          fishId: 'goldfish',
          info: { form: 'normal', isNew: false, cm: 12, kg: 0.2, price: 10 },
          isPersonalBest: false,
        },
      }) as never,
      onEvent: event => { events.push(event); },
      onScene: noop,
    });
    const frame = (now: number, last: number) =>
      (engine as unknown as { updateFrame(c: unknown, n: number, l: number): boolean }).updateFrame(ctx, now, last);
    return { engine, events, frame };
  };

  it('0.05 임계값 이하 이동은 정지로, 초과 이동은 이동 중과 방향으로 판정한다', () => {
    withOpenWrapPack(id => {
      const { engine, frame } = makeEngine(id);
      // 초기 방향은 -1, 정지 상태
      frame(1000, 950);
      expect(lastRenderView()?.boatFacing).toBe(-1);
      expect(lastRenderView()?.boatMoving).toBe(false);

      // 아주 미세한 dt(0.1ms -> ~0.008px <= 0.05)는 정지로 취급하고 기존 방향 유지
      engine.handleKeyDown('ArrowRight', noop);
      frame(1000.1, 1000);
      expect(lastRenderView()?.boatMoving).toBe(false);
      expect(lastRenderView()?.boatFacing).toBe(-1);

      // 충분한 이동(dt=50ms -> >0.05px)은 moving=true, facing=1
      frame(1050.1, 1000.1);
      expect(lastRenderView()?.boatMoving).toBe(true);
      expect(lastRenderView()?.boatFacing).toBe(1);

      // 왼쪽 이동 시 facing=-1
      engine.releaseKey('ArrowRight');
      engine.handleKeyDown('ArrowLeft', noop);
      frame(1100.1, 1050.1);
      expect(lastRenderView()?.boatMoving).toBe(true);
      expect(lastRenderView()?.boatFacing).toBe(-1);

      engine.dispose();
    });
  });

  it('수직 이동(dx === 0, dy !== 0) 중에는 기존 facing을 유지한다', () => {
    withOpenWrapPack(id => {
      const { engine, frame } = makeEngine(id);
      engine.handleKeyDown('ArrowRight', noop);
      frame(1050, 1000);
      expect(lastRenderView()?.boatFacing).toBe(1);

      engine.releaseKey('ArrowRight');
      engine.handleKeyDown('ArrowDown', noop);
      frame(1100, 1050);
      expect(lastRenderView()?.boatMoving).toBe(true);
      expect(lastRenderView()?.boatFacing).toBe(1);

      engine.releaseKey('ArrowDown');
      engine.handleKeyDown('ArrowUp', noop);
      frame(1150, 1100);
      expect(lastRenderView()?.boatMoving).toBe(true);
      expect(lastRenderView()?.boatFacing).toBe(1);

      engine.dispose();
    });
  });

  it('동서 경계(wrapX)를 횡단할 때 래핑된 dx로 올바른 facing을 유지한다', () => {
    withOpenWrapPack((id, W) => {
      // 서쪽 경계(x=1)에서 왼쪽 이동 -> x가 W 근처로 래핑되지만 wrappedDx < 0 이므로 facing=-1
      const west = makeEngine(id, { ...newState(), boat: 5 }, [], { x: 1, y: 120 });
      west.engine.handleKeyDown('ArrowRight', noop);
      west.frame(1050, 1000);
      expect(lastRenderView()?.boatFacing).toBe(1);

      west.engine.placePlayer({ x: 1, y: 120 });
      west.engine.releaseKey('ArrowRight');
      west.engine.handleKeyDown('ArrowLeft', noop);
      west.frame(1100, 1050);
      expect(west.engine.getPosition().x).toBeGreaterThan(W - 40);
      expect(lastRenderView()?.boatMoving).toBe(true);
      expect(lastRenderView()?.boatFacing).toBe(-1);
      west.engine.dispose();

      // 동쪽 경계(x=W-1)에서 오른쪽 이동 -> x가 0 근처로 래핑되지만 wrappedDx > 0 이므로 facing=1
      const east = makeEngine(id, { ...newState(), boat: 5 }, [], { x: W - 1, y: 120 });
      east.engine.handleKeyDown('ArrowRight', noop);
      east.frame(1050, 1000);
      expect(east.engine.getPosition().x).toBeLessThan(40);
      expect(lastRenderView()?.boatMoving).toBe(true);
      expect(lastRenderView()?.boatFacing).toBe(1);
      east.engine.dispose();
    });
  });

  it('이동 중 선미 항적(wakeTrail)을 생성하고 정지 후 수명이 지나면 비워진다', () => {
    withOpenWrapPack(id => {
      const { engine, frame } = makeEngine(id);
      engine.handleKeyDown('ArrowRight', noop);
      let now = 1000;
      for (let i = 0; i < 6; i++) {
        frame(now + 50, now);
        now += 50;
      }
      expect((lastRenderView()?.wakeTrail?.length ?? 0)).toBeGreaterThan(0);

      // 정지 후 1.2초(WAKE_LIFETIME_S=0.9s 초과) 경과 시 항적 비워짐
      engine.releaseKey('ArrowRight');
      for (let i = 0; i < 24; i++) {
        frame(now + 50, now);
        now += 50;
      }
      expect(lastRenderView()?.boatMoving).toBe(false);
      expect(lastRenderView()?.wakeTrail).toEqual([]);
      engine.dispose();
    });
  });

  it('facing(-1 vs 1)에 따라 포획 점프 목표(fieldBoatHand) 좌표가 좌우 반전된다', () => {
    vi.useFakeTimers();
    withOpenWrapPack(id => {
      const game = { ...newState(), boat: 5, rod: 10 };
      const school = { id: 's-1', spot: 'pond' as const, x: 160, y: 120 };
      const { engine, events, frame } = makeEngine(id, game, [school], { x: 160, y: 120 });

      const catchOnce = () => {
        engine.action(); // idle -> wait
        vi.advanceTimersByTime(60_000); // wait -> bite
        if (engine.getSnapshot().phase === 'bite') engine.action(); // bite -> catch
        const ev = [...events].reverse().find(e => e.type === 'catch');
        engine.cancelFishing();
        return ev?.type === 'catch' ? ev.jump.to : null;
      };

      // 기본 facing=-1
      const posLeft = engine.getPosition();
      const toLeft = catchOnce();
      expect(toLeft).toEqual(fieldBoatHand(fieldBoatLayout(game.boat, posLeft.x, posLeft.y, 0, game.look.boatSkin, -1)));

      // 오른쪽 이동으로 facing=1 전환 후 같은 어군 범위에서 포획
      engine.handleKeyDown('ArrowRight', noop);
      frame(1050, 1000);
      engine.releaseKey('ArrowRight');
      expect(lastRenderView()?.boatFacing).toBe(1);

      const posRight = engine.getPosition();
      const toRight = catchOnce();
      expect(toRight).toEqual(fieldBoatHand(fieldBoatLayout(game.boat, posRight.x, posRight.y, 0, game.look.boatSkin, 1)));
      expect(toRight?.x).not.toBe(
        fieldBoatHand(fieldBoatLayout(game.boat, posRight.x, posRight.y, 0, game.look.boatSkin, -1)).x,
      );

      engine.dispose();
    });
    vi.useRealTimers();
  });

  it('setGameHour로 설정한 게임 시각은 이후 gameHour 없는 updateContext 호출에서도 유지된다', () => {
    withOpenWrapPack(id => {
      const { engine, frame } = makeEngine(id);
      engine.setGameHour(20.5);
      frame(1050, 1000);
      expect(lastRenderView()?.gameHour).toBe(20.5);

      engine.updateContext({ ...newState(), gold: 123 }, false, {
        dispatch: () => ({ status: 'rejected', error: 'bad-request' }),
        onEvent: noop,
        onScene: noop,
      });
      frame(1100, 1050);
      expect(lastRenderView()?.gameHour).toBe(20.5);
      engine.dispose();
    });
  });
});

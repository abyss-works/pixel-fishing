import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderRegion, vignette } from './region';
import type { FieldView } from './region';
import { drawBoat, drawOtherPerson, drawOtherShip, drawPerson } from '../../pixel/sprites/actors.js';
import type { RegionPack } from '../../../world/types';
import type { RegionId } from '../../../content/places';
import { JUMP_S } from '../../pixel/sprites/schoolView';
import { drawFishJump, drawFishingGear } from '../../pixel/sprites/overlays.js';
import { CAST_RANGE } from '../../../rules/balance';
import { drawMaskLabels, drawMaskTerrain, drawViewportWaterDetails, usesViewportWater } from '../../pixel/sprites/mask.js';
import { compileMap } from '../../../world/mask';

vi.mock('../../pixel/sprites/mask.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../pixel/sprites/mask.js')>();
  return { ...actual, drawMaskTerrain: vi.fn(), drawMaskLabels: vi.fn(), drawViewportWaterDetails: vi.fn() };
});

vi.mock('../../pixel/sprites/actors.js', () => ({
  drawBoat: vi.fn(),
  drawIdle: vi.fn(),
  drawOtherPerson: vi.fn(),
  drawOtherShip: vi.fn(),
  drawPerson: vi.fn(),
  drawSpeech: vi.fn(),
}));

// 실제 그리기를 그대로 부르되 호출 순서만 기록한다
vi.mock('../../pixel/sprites/overlays.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../pixel/sprites/overlays.js')>();
  return { ...actual, drawFishingGear: vi.fn(actual.drawFishingGear), drawFishJump: vi.fn(actual.drawFishJump) };
});

const stubCtx = () => ({
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
}) as unknown as CanvasRenderingContext2D;

describe('vignette', () => {
  it('같은 ctx에는 1회만 생성한다', () => {
    const ctx = stubCtx();
    vignette(ctx);
    vignette(ctx);
    expect(ctx.createRadialGradient).toHaveBeenCalledTimes(1);
  });

  it('다른 ctx에는 각각 생성한다', () => {
    const a = stubCtx();
    const b = stubCtx();
    vignette(a);
    vignette(b);
    expect(a.createRadialGradient).toHaveBeenCalledTimes(1);
    expect(b.createRadialGradient).toHaveBeenCalledTimes(1);
  });
});

describe('vignette 크기', () => {
  it('캔버스 크기가 바뀌면 다시 생성한다', () => {
    const ctx = stubCtx();
    vignette(ctx, 504, 904);
    vignette(ctx, 504, 904);
    vignette(ctx, 504, 800);
    expect(ctx.createRadialGradient).toHaveBeenCalledTimes(2);
  });
});

describe('vignette 반지름', () => {
  const radii = (w: number, h: number) => {
    const ctx = stubCtx();
    vignette(ctx, w, h);
    const [, , r0, , , r1] = (ctx.createRadialGradient as unknown as { mock: { calls: number[][] } }).mock.calls[0];
    return { r0, r1 };
  };

  it('PC 시야는 안쪽 0.38h, 바깥쪽 0.62w를 유지한다', () => {
    const { r0, r1 } = radii(896, 504);
    expect(r0).toBeCloseTo(504 * 0.38);
    expect(r1).toBeCloseTo(896 * 0.62);
  });

  it('세로로 긴 모바일 시야에서도 바깥 반지름이 안쪽보다 크다', () => {
    for (const [w, h] of [[504, 904], [504, 1100], [504, 416]]) {
      const { r0, r1 } = radii(w, h);
      expect(r1).toBeGreaterThan(r0);
    }
  });
});

describe('renderRegion 구역 강제 모자 덮어쓰기', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  const renderCtx = () => ({
    setTransform: vi.fn(),
    save: vi.fn(),
    translate: vi.fn(),
    restore: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '',
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  }) as unknown as CanvasRenderingContext2D;

  const basePack = (id: string, movement: 'walk' | 'sail'): RegionPack => ({
    id: id as RegionId,
    name: id,
    base: 'home',
    info: { shortName: id, tagline: '', lore: '', tips: [], controls: [] },
    bounds: { x: 0, y: 0, w: 100, h: 100 },
    movement,
    ground: { kind: 'grass', color: '#000', dot: '#000', mapColor: '#000' },
    waveCount: 0,
    terrain: [],
    buildings: [],
    decorations: [],
    spawn: { x: 20, y: 20 },
    triggers: [],
    labels: [],
  });

  it('championship 구역에서도 도보·항해·다른 배의 저장 외형을 그대로 쓰고 입력 객체를 변이하지 않는다', () => {
    const myLook = { shirt: 0, pants: 0, outfit: 'sunset', hat: 'cap-red', costume: null, boatSkin: null };
    const peerLook = { shirt: 0, pants: 0, outfit: 'forest', hat: null, costume: null, boatSkin: null };
    const peer = { x: 30, y: 30, nick: 'p', line: false, stale: false, look: peerLook };

    renderRegion(renderCtx(), basePack('championship', 'sail'), {
      boat: 1,
      schools: [],
      player: { x: 20, y: 20 },
      phase: 'idle',
      school: null,
      biteT: null,
      zone: 0,
      red: 0,
      redCenter: 0.5,
      t: 0,
      look: myLook,
      others: [peer],
    });

    expect(drawBoat).toHaveBeenCalledWith(expect.anything(), 20, 20, 0, myLook, 1, -1, false);
    expect(drawOtherShip).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ look: peerLook }),
      0,
    );
    expect(myLook.hat).toBe('cap-red');
    expect(peerLook.hat).toBeNull();

    renderRegion(renderCtx(), { ...basePack('championship', 'walk'), showOthers: true }, {
      boat: 1,
      schools: [],
      player: { x: 20, y: 20 },
      phase: 'idle',
      school: null,
      biteT: null,
      zone: 0,
      red: 0,
      redCenter: 0.5,
      t: 0,
      look: myLook,
      others: [peer],
    });
    expect(drawPerson).toHaveBeenCalledWith(expect.anything(), 20, 20, myLook);
    expect(drawOtherPerson).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ look: peerLook }),
      0,
    );
  });

  it('동작 축소에서는 내 배와 다른 배를 시간 0으로 그린다', () => {
    const peer = { x: 30, y: 30, nick: 'p', line: false, stale: false };
    const view = (reducedMotion: boolean) => ({
      boat: 1, schools: [], player: { x: 20, y: 20 }, phase: 'idle', school: null, biteT: null,
      zone: 0, red: 0, redCenter: 0.5, t: 3.7, reducedMotion, others: [peer],
    });
    renderRegion(renderCtx(), basePack('world', 'sail'), view(true));
    expect(drawBoat).toHaveBeenLastCalledWith(expect.anything(), 20, 20, 0, expect.anything(), 1, -1, false);
    expect(drawOtherShip).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 0);
    renderRegion(renderCtx(), basePack('world', 'sail'), view(false));
    expect(drawBoat).toHaveBeenLastCalledWith(expect.anything(), 20, 20, 3.7, expect.anything(), 1, -1, false);
  });

  it('동작 축소에서는 어군이 도는 움직임이 시간에 따라 변하지 않는다', () => {
    const draw = (t: number) => {
      const { ctx, calls } = makeRecordingCtx();
      renderRegion(ctx, basePack('world', 'sail'), {
        boat: 5, schools: [{ id: 's', spot: 'pond', x: 50, y: 50 }], player: { x: 20, y: 20 }, phase: 'idle',
        school: null, biteT: null, zone: 0, t, reducedMotion: true,
      });
      return calls;
    };
    expect(draw(0.4)).toEqual(draw(2.9));
  });

  it('일반 구역에서는 look의 모자를 유지한다', () => {
    const myLook = { shirt: 0, pants: 0, outfit: 'navy', hat: 'cap-blue', costume: null, boatSkin: null };
    renderRegion(renderCtx(), basePack('world', 'sail'), {
      boat: 1,
      schools: [],
      player: { x: 20, y: 20 },
      phase: 'idle',
      school: null,
      biteT: null,
      zone: 0,
      red: 0,
      redCenter: 0.5,
      t: 0,
      look: myLook,
    });
    expect(drawBoat).toHaveBeenCalledWith(expect.anything(), 20, 20, 0, myLook, 1, -1, false);
  });

  it('내 배는 내 배 단계의 그림으로 그린다', () => {
    renderRegion(renderCtx(), basePack('world', 'sail'), {
      boat: 6,
      schools: [],
      player: { x: 20, y: 20 },
      phase: 'idle',
      school: null,
      biteT: null,
      zone: 0,
      red: 0,
      redCenter: 0.5,
      t: 0,
    });
    expect(drawBoat).toHaveBeenCalledWith(expect.anything(), 20, 20, 0, expect.anything(), 6, -1, false);
  });

  const sailView = (over: Partial<FieldView> = {}): FieldView => ({
    boat: 3,
    schools: [],
    player: { x: 20, y: 20 },
    phase: 'wait',
    school: { id: 's', spot: 'pond', x: 40, y: 30 } as never,
    biteT: null,
    zone: 0,
    red: 0,
    redCenter: 0.5,
    t: 0,
    localJumps: [{ x: 40, y: 30, toX: 20, toY: 10, fishId: 'goldfish', t: JUMP_S / 2, intensity: 'large' }],
    peerJumps: [],
    others: [{ x: 60, y: 20, nick: 'a', line: false, stale: false }],
    ...over,
  });

  it('바다에서는 배·사람 다음에 낚싯줄, 그 다음에 튀어오르는 물고기 순서로 그린다', () => {
    renderRegion(renderCtx(), basePack('world', 'sail'), sailView());
    const at = (f: unknown) => (f as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];
    expect(at(drawOtherShip)).toBeLessThan(at(drawBoat));
    expect(at(drawBoat)).toBeLessThan(at(drawFishingGear));
    expect(at(drawFishingGear)).toBeLessThan(at(drawFishJump));
  });

  it('배 스킨이 적용된 배는 스킨 서는 열의 손 자리로 낚싯줄을 넘긴다', () => {
    renderRegion(renderCtx(), basePack('world', 'sail'), sailView({
      boat: 8,
      look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: 'angler-raft' },
    }));
    const lastHand = vi.mocked(drawFishingGear).mock.calls.at(-1)?.[2];
    expect(lastHand).toEqual({ x: 20 - 24 + 21, y: 20 - 20 + 18 - 13 });
  });

  it('그림 점을 흐리지 않도록 이미지 보정을 끈다', () => {
    const ctx = renderCtx() as unknown as { imageSmoothingEnabled: boolean };
    ctx.imageSmoothingEnabled = true;
    renderRegion(ctx as unknown as CanvasRenderingContext2D, basePack('world', 'sail'), sailView());
    expect(ctx.imageSmoothingEnabled).toBe(false);
  });
});

function makeRecordingCtx() {
  const calls: string[] = [];
  let fillStyle: unknown = '';
  const ctx = {
    get fillStyle() { return fillStyle; },
    set fillStyle(v: unknown) { fillStyle = v; },
    setTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 20 })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    fillRect(x: number, y: number, w: number, h: number) {
      if (typeof fillStyle === 'string') calls.push(`${fillStyle}@${x},${y},${w},${h}`);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const TEST_PACK: RegionPack = {
  id: 'village',
  name: '테스트',
  base: 'home',
  info: { shortName: '테스트', tagline: '', lore: '', tips: [], controls: [] },
  bounds: { x: 0, y: 0, w: 2000, h: 2000 },
  movement: 'walk',
  ground: { kind: 'grass', color: '#111111', dot: '#222222', mapColor: '#111111' },
  waveCount: 0,
  terrain: [],
  buildings: [],
  decorations: [],
  labels: [],
  triggers: [],
  spawn: { x: 500, y: 500 },
};

function baseFieldView(overrides: Partial<FieldView> = {}): FieldView {
  return {
    player: { x: 500, y: 500 },
    school: null,
    schools: [],
    boat: 1,
    phase: 'idle',
    biteT: null,
    zone: 0,
    t: 0,
    view: { w: 448, h: 252 },
    fishArt: 'v1',
    ...overrides,
  };
}

describe('renderRegion 점프 연출 뷰포트 컬링', () => {
  // player=(500,500), view=(448,252) -> cam=(276, 374)
  // 허용 범위: x in [244, 756], y in [326, 674]
  it('카메라 여백(x ±32, y ±48) 안의 localJumps·peerJumps는 그리고 밖은 컬링한다', () => {
    const inside = makeRecordingCtx();
    renderRegion(inside.ctx, TEST_PACK, baseFieldView({
      localJumps: [{ x: 244, y: 326, fishId: 'goldcarp', form: 'normal', t: JUMP_S / 2, intensity: 'large' }],
      peerJumps: [{ x: 756, y: 674, fishId: 'goldfish', form: 'normal', t: JUMP_S / 2, intensity: 'large' }],
    }));
    expect(inside.calls.some(c => c.startsWith('#ffd54f@'))).toBe(true);
    expect(inside.calls.some(c => c.startsWith('#ba68c8@'))).toBe(true);

    // 시작점(x=200)은 밖이지만 목표점(toX=500)이 카메라 안이면 컬링하지 않고 그린다
    const targetInside = makeRecordingCtx();
    renderRegion(targetInside.ctx, TEST_PACK, baseFieldView({
      localJumps: [{ x: 200, y: 500, toX: 500, toY: 494, fishId: 'goldcarp', form: 'normal', t: JUMP_S / 2, intensity: 'large' }],
    }));
    expect(targetInside.calls.some(c => c.startsWith('#ffd54f@'))).toBe(true);

    // 시작점(x=200)과 목표점(toX=800) 모두 밖이라도 현재 포물선 좌표가 카메라 안이면 그린다
    const midInside = makeRecordingCtx();
    renderRegion(midInside.ctx, TEST_PACK, baseFieldView({
      peerJumps: [{ x: 200, y: 500, toX: 800, toY: 500, fishId: 'goldfish', form: 'normal', t: JUMP_S / 2, intensity: 'large' }],
    }));
    expect(midInside.calls.some(c => c.startsWith('#ba68c8@'))).toBe(true);

    const outside = makeRecordingCtx();
    renderRegion(outside.ctx, TEST_PACK, baseFieldView({
      localJumps: [
        { x: 243, y: 500, fishId: 'goldcarp', form: 'normal', t: JUMP_S / 2, intensity: 'large' },
        { x: 757, y: 500, fishId: 'goldcarp', form: 'normal', t: JUMP_S / 2, intensity: 'large' },
      ],
      peerJumps: [
        { x: 500, y: 325, fishId: 'goldfish', form: 'normal', t: JUMP_S / 2, intensity: 'large' },
        { x: 500, y: 699, fishId: 'goldfish', form: 'normal', t: JUMP_S / 2, intensity: 'large' },
      ],
    }));
    expect(outside.calls.some(c => c.startsWith('#ffd54f@'))).toBe(false);
    expect(outside.calls.some(c => c.startsWith('#ba68c8@'))).toBe(false);
  });
});

describe('renderRegion groundDetail 호출 순서', () => {
  it('rect 지형 바탕·점 80개를 그린 직후, 물·데크·건물·장식·라벨·flavor 전에 groundDetail을 호출한다', () => {
    const rec = makeRecordingCtx();
    const order: string[] = [];
    const origFillRect = rec.ctx.fillRect.bind(rec.ctx);
    rec.ctx.fillRect = ((x: number, y: number, w: number, h: number) => {
      if (rec.ctx.fillStyle === '#111111' && w === 2000 && h === 2000) order.push('ground');
      else if (rec.ctx.fillStyle === '#222222') order.push('dot');
      else if (rec.ctx.fillStyle === '#3a7fc1') order.push('water');
      else if (rec.ctx.fillStyle === '#8d6e63') order.push('deck');
      else if (rec.ctx.fillStyle === '#a1887f') order.push('building');
      else if (rec.ctx.fillStyle === '#2d6a4f') order.push('decoration');
      origFillRect(x, y, w, h);
    }) as typeof rec.ctx.fillRect;
    rec.ctx.fillText = (() => { order.push('label'); }) as typeof rec.ctx.fillText;

    const pack: RegionPack = {
      ...TEST_PACK,
      terrain: [
        { kind: 'water', rect: { x: 10, y: 10, w: 20, h: 20 }, style: 'river' },
        { kind: 'deck', rect: { x: 40, y: 40, w: 16, h: 16 }, style: 'pier' },
      ],
      buildings: [{ rect: { x: 80, y: 80, w: 64, h: 52 }, sprite: 'house' }],
      decorations: [{ kind: 'tree', x: 180, y: 180 }],
      labels: [{ text: '테스트', x: 100, y: 70 }],
      groundDetail: (_ctx, t) => {
        order.push(`groundDetail:${t}`);
        rec.ctx.fillStyle = '#cedee9';
        rec.ctx.fillRect(0, 0, 8, 8);
      },
      flavor: () => { order.push('flavor'); },
    };

    renderRegion(rec.ctx, pack, baseFieldView({ t: 2.5 }));

    const gdIdx = order.indexOf('groundDetail:2.5');
    expect(gdIdx).toBeGreaterThan(-1);
    const dotLastIdx = order.lastIndexOf('dot');
    expect(order.filter(x => x === 'dot')).toHaveLength(80);
    expect(gdIdx).toBeGreaterThan(dotLastIdx);
    expect(gdIdx).toBeLessThan(order.indexOf('water'));
    expect(gdIdx).toBeLessThan(order.indexOf('deck'));
    expect(gdIdx).toBeLessThan(order.indexOf('building'));
    expect(gdIdx).toBeLessThan(order.indexOf('decoration'));
    expect(gdIdx).toBeLessThan(order.indexOf('label'));
    expect(gdIdx).toBeLessThan(order.indexOf('flavor'));
  });
});

describe('renderRegion 동서 원통 사본', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  const ctxOf = () => {
    const translate = vi.fn();
    const createRadialGradient = vi.fn(() => ({ addColorStop: vi.fn() }));
    const ctx = {
      setTransform: vi.fn(), save: vi.fn(), translate, restore: vi.fn(),
      fillRect: vi.fn(), fillStyle: '', beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke: vi.fn(), createRadialGradient,
    } as unknown as CanvasRenderingContext2D;
    return { ctx, translate, createRadialGradient };
  };

  const wrapPack = (w: number): RegionPack => ({
    id: 'world' as RegionId,
    name: '원통',
    base: 'home',
    info: { shortName: '원통', tagline: '', lore: '', tips: [], controls: [] },
    bounds: { x: 0, y: 0, w, h: 400 },
    movement: 'sail',
    wrapX: true,
    ground: { kind: 'grass', color: '#000', dot: '#000', mapColor: '#000' },
    waveCount: 0,
    terrain: [],
    buildings: [],
    decorations: [],
    spawn: { x: 0, y: 0 },
    triggers: [],
    labels: [],
  });

  const viewOf = (player: { x: number; y: number }, extra: Partial<FieldView> = {}): FieldView => ({
    boat: 1, schools: [], player, phase: 'idle', school: null, biteT: null,
    zone: 0, red: 0, redCenter: 0.5, t: 0, view: { w: 448, h: 200 }, ...extra,
  });

  it('경계 카메라에서는 지도 사본 2개를, 경계 밖에서는 1개를 그린다', () => {
    const pack = wrapPack(1000);
    renderRegion(ctxOf().ctx, pack, viewOf({ x: 5, y: 200 }));
    expect(drawBoat).toHaveBeenCalledTimes(2);
    vi.clearAllMocks();
    renderRegion(ctxOf().ctx, pack, viewOf({ x: 500, y: 200 }));
    expect(drawBoat).toHaveBeenCalledTimes(1);
  });

  it('경계 사본 translate는 1px 틈 없이 맞닿고, 비네트는 1회만 만든다', () => {
    const pack = wrapPack(1000); // camX=781 → 사본 0은 -781, 사본 +1은 +219
    const { ctx, translate, createRadialGradient } = ctxOf();
    renderRegion(ctx, pack, viewOf({ x: 5, y: 200 }));
    // 정적 패스 → 동적 패스 순서로 같은 두 사본을 옮긴다
    expect(translate.mock.calls.map(([x]) => x)).toEqual([-781, 219, -781, 219, -781, 219]);
    expect(createRadialGradient).toHaveBeenCalledTimes(1);
  });

  it('경계에서는 데드존 밖 같은 편의 어군과 사거리 안에서 줄을 그린다', () => {
    const pack = wrapPack(1000);
    const school = { id: 's', spot: 'sea' as const, x: 145, y: 200 };
    renderRegion(ctxOf().ctx, pack, viewOf({ x: 105, y: 200 }, { schools: [school], school, phase: 'wait' }));
    const calls = vi.mocked(drawFishingGear).mock.calls;
    expect(calls.length).toBe(2); // 두 사본에서 그리지만 화면에는 한 사본만 보인다
    for (const [, view] of calls) {
      const gear = view as { player: { x: number }; school: { x: number } };
      // 같은 사본 안에서 두 점은 사거리 안 — 세계 폭을 가로지르는 줄이 없다
      expect(Math.abs(gear.school.x - gear.player.x)).toBeLessThanOrEqual(CAST_RANGE);
    }
  });

  it('동쪽 경계(x=W-5)에서도 물결·라벨이 모든 지형 뒤, 동적 그리기 앞이다', () => {
    const seq: string[] = [];
    const push = (tag: string) => { seq.push(tag); };
    let style: unknown = '';
    const ctx = {
      setTransform: () => {}, save: () => {}, restore: () => {}, translate: () => {},
      get fillStyle() { return style; },
      set fillStyle(v: unknown) { style = v; },
      fillRect: () => { push(`fill:${String(style)}`); },
      beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {},
      fillText: () => { push('label'); }, measureText: () => ({ width: 20 }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
    } as unknown as CanvasRenderingContext2D;
    vi.mocked(drawMaskTerrain).mockImplementation(() => { push('terrain'); });
    // 배는 두 사본에서 한 번씩 — mockImplementationOnce로 테스트 뒤 기본 동작으로 돌아간다
    const boat = () => { push('boat'); };
    vi.mocked(drawBoat).mockImplementationOnce(boat).mockImplementationOnce(boat);
    const pack: RegionPack = {
      ...wrapPack(1000),
      map: compileMap(8, 11, { '.': { water: true } }, ['..', '..']),
      waveCount: 3,
      labels: [{ text: '테스트', x: 500, y: 100 }],
    };
    // camX=771, 사본 0이 화면 0..229, 사본 +1이 229..448. 플레이어 x=995는 화면 224, 배 오른쪽은 248.
    renderRegion(ctx, pack, viewOf({ x: 995, y: 200 }));
    const lastTerrain = seq.lastIndexOf('terrain');
    const firstWave = seq.findIndex(tag => tag.startsWith('fill:rgba(255,255,255'));
    const firstLabel = seq.indexOf('label');
    const firstBoat = seq.indexOf('boat');
    expect(lastTerrain).toBeGreaterThan(-1);
    expect(firstWave).toBeGreaterThan(lastTerrain);
    expect(firstLabel).toBeGreaterThan(lastTerrain);
    expect(firstBoat).toBeGreaterThan(firstLabel);
    expect(seq.slice(firstWave).includes('terrain')).toBe(false);
    vi.mocked(drawMaskTerrain).mockReset();
  });

  it('마스크 수역 라벨은 사본 지형이 모두 끝난 뒤 정적 패스에서 한 번씩 그린다', () => {
    const pack: RegionPack = {
      ...wrapPack(1000),
      map: compileMap(8, 11, { '.': { water: true } }, ['..', '..']),
    };
    // camX=771 — 사본 0과 +1이 화면을 나눠 갖는 경계 프레임
    renderRegion(ctxOf().ctx, pack, viewOf({ x: 995, y: 200 }));

    const terrain = vi.mocked(drawMaskTerrain).mock.calls;
    const labels = vi.mocked(drawMaskLabels).mock.calls;
    // 지형 패스는 라벨을 그리지 않는다 — 라벨은 정적 오버레이가 맡는다
    expect(terrain).toHaveLength(2);
    for (const call of terrain) expect(call[6]).toBe(false);
    // 사본마다 한 번씩, 모든 지형 뒤에 그린다 (동쪽 사본 지형이 앞 사본 라벨을 덮지 않는다)
    expect(labels).toHaveLength(2);
    const terrainOrder = vi.mocked(drawMaskTerrain).mock.invocationCallOrder;
    const labelOrder = vi.mocked(drawMaskLabels).mock.invocationCallOrder;
    expect(Math.max(...terrainOrder)).toBeLessThan(Math.min(...labelOrder));
  });

  it('경계 카메라(copies 2개)에서도 대형 마스크 수면 연출은 사본 루프 밖에서 카메라 기준 1회만 호출한다', () => {
    const pack: RegionPack = {
      ...wrapPack(1000),
      map: compileMap(8, 11, { '.': { water: true, style: 'sea' } }, Array.from({ length: 20 }, () => '.'.repeat(125))),
    };
    // player.x=5, view.w=448, W=1000 → camX=781, copies=[0, 1]
    renderRegion(ctxOf().ctx, pack, viewOf({ x: 5, y: 100 }));

    expect(drawMaskTerrain).toHaveBeenCalledTimes(2);
    expect(drawViewportWaterDetails).toHaveBeenCalledTimes(1);
    const waterCall = vi.mocked(drawViewportWaterDetails).mock.calls[0];
    expect(waterCall[2]).toEqual({ x: 781, y: 0, w: 448, h: 200 });
    expect(waterCall[4]).toBe(1000);

    const terrainOrder = vi.mocked(drawMaskTerrain).mock.invocationCallOrder;
    const waterOrder = vi.mocked(drawViewportWaterDetails).mock.invocationCallOrder;
    const labelOrder = vi.mocked(drawMaskLabels).mock.invocationCallOrder;
    const boatOrder = vi.mocked(drawBoat).mock.invocationCallOrder;
    expect(Math.max(...terrainOrder)).toBeLessThan(waterOrder[0]);
    expect(waterOrder[0]).toBeLessThan(Math.min(...labelOrder));
    expect(waterOrder[0]).toBeLessThan(Math.min(...boatOrder));
  });

  it('중간 크기 마스크(view.w < mapW <= view.w*2)에서는 usesViewportWater와 동일하게 뷰포트 수면 연출을 생략한다', () => {
    // 70 cols * 8 = 560: view.w(448)보다 크지만 view.w*2(896) 이하
    const medMap = compileMap(8, 11, { '.': { water: true, style: 'sea' } }, Array.from({ length: 20 }, () => '.'.repeat(70)));
    expect(usesViewportWater(medMap.cols * medMap.cellW, 448)).toBe(false);
    const pack: RegionPack = {
      ...wrapPack(560),
      map: medMap,
    };
    renderRegion(ctxOf().ctx, pack, viewOf({ x: 280, y: 100 }));
    expect(drawViewportWaterDetails).not.toHaveBeenCalled();
  });
});

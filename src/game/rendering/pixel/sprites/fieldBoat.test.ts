import { describe, it, expect } from 'vitest';
import { FIELD_BOAT_DECK_COL, FIELD_BOAT_FEET, FIELD_BOAT_H, FIELD_BOAT_W, FIELD_BOAT_WATERLINE } from '../../../content/sprites/fieldBoatSprites';
import { fieldBoatHand, fieldBoatLayout, nameplateLayout, PERSON_TOP, stepWakeTrail, WAKE_LIFETIME_S, WAKE_MAX_PARTICLES } from './fieldBoat';

describe('fieldBoatLayout 필드 배 배치', () => {
  it('배 그림은 흘수선이 수면(y)에 오고 가운데가 x에 온다', () => {
    const l = fieldBoatLayout(5, 100, 80, 0);
    expect(l.left).toBe(100 - FIELD_BOAT_W / 2);
    expect(l.top).toBe(80 - FIELD_BOAT_WATERLINE);
  });

  it('사람은 단계별 서는 열과 모든 단계에서 같은 서는 높이에 선다', () => {
    const feetY = new Set<number>();
    for (let tier = 1; tier <= 10; tier++) {
      const l = fieldBoatLayout(tier, 100, 80, 0);
      expect(l.footX).toBe(l.left + FIELD_BOAT_DECK_COL[tier]);
      expect(l.footY).toBe(l.top + FIELD_BOAT_FEET);
      feetY.add(l.footY);
    }
    expect(feetY.size).toBe(1);
  });

  it('3단계는 갑판 열 16, 10단계는 갑판 열 10에 선다', () => {
    expect(fieldBoatLayout(3, 100, 80, 0).footX - fieldBoatLayout(3, 100, 80, 0).left).toBe(16);
    expect(FIELD_BOAT_DECK_COL[10]).toBe(10);
    expect(fieldBoatLayout(10, 100, 80, 0).footX - fieldBoatLayout(10, 100, 80, 0).left).toBe(10);
  });

  it('흔들림은 배 그림과 사람이 같은 양으로 따른다', () => {
    const t = Math.PI / 2 / 2.2; // sin(t*2.2)=1
    const rest = fieldBoatLayout(4, 100, 80, 0);
    const rocked = fieldBoatLayout(4, 100, 80, t);
    expect(rocked.top - rest.top).toBe(rocked.footY - rest.footY);
    expect(rocked.top).not.toBe(rest.top);
    expect(rocked.footX).toBe(rest.footX);
  });

  it('손 자리는 사람 발 자리 위 같은 높이이고 단계별 서는 열을 따른다', () => {
    for (const tier of [1, 3, 9, 10]) {
      const l = fieldBoatLayout(tier, 100, 80, 0);
      expect(fieldBoatHand(l)).toEqual({ x: l.footX, y: l.footY - 13 });
    }
  });

  it('이름표 높이는 흔들림과 무관하다', () => {
    const t = Math.PI / 2 / 2.2;
    expect(fieldBoatLayout(6, 100, 80, t).nameY).toBe(fieldBoatLayout(6, 100, 80, 0).nameY);
  });

  it('이름표는 사람 머리 끝과 배 그림 맨 위 중 높은 쪽 위에 놓인다', () => {
    for (let tier = 1; tier <= 10; tier++) {
      const l = fieldBoatLayout(tier, 100, 80, 0);
      expect(l.nameY).toBeLessThan(Math.min(l.footY - PERSON_TOP, l.top + (l.boatTopRow)));
      expect(l.nameY).toBe(Math.min(l.footY - PERSON_TOP, l.top + l.boatTopRow) - 3);
    }
  });

  it('가장 높은 돛 끝이 있는 배도 이름표는 사람 머리 끝 위에 놓인다', () => {
    const sail = fieldBoatLayout(2, 100, 80, 0);
    expect(sail.boatTopRow).toBe(0);
    expect(sail.nameY).toBe(sail.footY - PERSON_TOP - 3);
  });

  it('범위 밖 단계는 가장 가까운 단계 그림을 쓴다', () => {
    expect(fieldBoatLayout(0, 100, 80, 0)).toEqual(fieldBoatLayout(1, 100, 80, 0));
    expect(fieldBoatLayout(12, 100, 80, 0)).toEqual(fieldBoatLayout(10, 100, 80, 0));
    expect(FIELD_BOAT_H).toBe(24);
  });

  it('8단계 트롤선(deckCol=30)에 angler-raft 배 스킨을 적용하면 스킨의 서는 열(21)과 맨 위 행을 쓴다', () => {
    const base = fieldBoatLayout(8, 100, 80, 0);
    const skinned = fieldBoatLayout(8, 100, 80, 0, 'angler-raft');
    expect(base.footX - base.left).toBe(30);
    expect(skinned.footX - skinned.left).toBe(21);
    expect(skinned.boatTopRow).toBe(3);
    expect(skinned.nameY).toBe(Math.min(skinned.footY - PERSON_TOP, skinned.top + 3) - 3);
    // 배가 없는 0단계에는 배 스킨을 적용하지 않는다
    expect(fieldBoatLayout(0, 100, 80, 0, 'angler-raft')).toEqual(fieldBoatLayout(0, 100, 80, 0));
    // 알 수 없는 스킨은 단계 기본 레이아웃으로 떨어진다
    expect(fieldBoatLayout(8, 100, 80, 0, 'nope')).toEqual(base);
  });
});

describe('nameplateLayout 이름표 줄 배치', () => {
  it('길드가 없으면 닉네임이 이름표 자리, 말풍선은 10 위다', () => {
    expect(nameplateLayout(50, false)).toEqual({ nickY: 50, guildY: null, bubbleY: 40 });
  });

  it('길드가 있으면 길드 줄이 이름표 자리, 닉네임은 8 위, 말풍선은 18 위다', () => {
    expect(nameplateLayout(50, true)).toEqual({ nickY: 42, guildY: 50, bubbleY: 32 });
  });
});

describe('배 좌우 방향 대칭과 항적 버퍼', () => {
  it('facing=1일 때 fieldBoatLayout과 fieldBoatHand가 배 중심 X 기준 정확히 좌우 대칭이다', () => {
    const cx = 100;
    for (let tier = 1; tier <= 10; tier++) {
      const left = fieldBoatLayout(tier, cx, 80, 0, null, -1);
      const right = fieldBoatLayout(tier, cx, 80, 0, null, 1);
      const handL = fieldBoatHand(left);
      const handR = fieldBoatHand(right);
      expect(handL.x + handR.x, `tier=${tier}`).toBe(cx * 2);
      expect(handL.y, `tier=${tier}`).toBe(handR.y);
    }
    const skinL = fieldBoatHand(fieldBoatLayout(8, cx, 80, 0, 'angler-raft', -1));
    const skinR = fieldBoatHand(fieldBoatLayout(8, cx, 80, 0, 'angler-raft', 1));
    expect(skinL.x + skinR.x).toBe(cx * 2);
  });

  it('stepWakeTrail은 최대 14개 상한을 유지하고 수명(0.9s)이 지난 입자를 제거한다', () => {
    let trail = [] as ReturnType<typeof stepWakeTrail>['trail'];
    let accum = 0.09;
    // 25회 연속 이동 스텝(각 0.05s = 총 1.25s) — 상한 14개를 넘지 않는다
    for (let i = 0; i < 25; i++) {
      const res = stepWakeTrail(trail, accum, { x: 100 + i * 4, y: 80, facing: 1, moving: true, dt: 0.05 });
      trail = res.trail;
      accum = res.accum;
      expect(trail.length).toBeLessThanOrEqual(WAKE_MAX_PARTICLES);
    }
    expect(trail.length).toBeGreaterThan(0);

    // 정지 상태에서 수명(0.9s)을 넘기면 모든 항적이 만료된다
    const expired = stepWakeTrail(trail, accum, { x: 200, y: 80, facing: 1, moving: false, dt: WAKE_LIFETIME_S + 0.05 });
    expect(expired.trail).toHaveLength(0);
  });
});

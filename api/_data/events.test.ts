// 라이브 이벤트 순수 파서·목표 슬롯 정규화 단위 테스트.
import { describe, expect, it } from 'vitest';
import { EVENT1_TRIO_TARGETS } from '../../src/game/content/eventFish.js';
import {
  parseEventCreateDraft,
  parseEventDrawInput,
  parseEventUpdateDraft,
  resolveEventMailBody,
  trioTargetsOf,
} from './events.js';

const BASE_CREATE = {
  id: 'evt-trio-var',
  kind: 'trio',
  title: '가변 슬롯 포획',
  description: '설명',
  startsAt: '2030-03-01T00:00:00.000Z',
  endsAt: '2030-03-10T00:00:00.000Z',
  active: true,
};

const BASE_UPDATE = {
  id: 'evt-trio-var',
  title: '가변 슬롯 포획',
  description: '설명',
  startsAt: '2030-03-01T00:00:00.000Z',
  endsAt: '2030-03-10T00:00:00.000Z',
  active: true,
};

describe('trioTargetsOf 및 이벤트 생성·수정 목표 슬롯 검증', () => {
  it('trio targets는 1~5개까지 허용하고 미지정 시 기본 3종을 반환한다', () => {
    expect(trioTargetsOf({})).toEqual(EVENT1_TRIO_TARGETS);
    expect(trioTargetsOf(undefined)).toEqual(EVENT1_TRIO_TARGETS);

    const one = [{ fishId: 'crucian', form: 'normal' as const }];
    const five = [
      { fishId: 'crucian', form: 'normal' as const },
      { fishId: 'crucian', form: 'variant' as const },
      { fishId: 'minnow', form: 'normal' as const },
      { fishId: 'loach', form: 'normal' as const },
      { fishId: 'carp', form: 'variant' as const },
    ];
    expect(trioTargetsOf({ targets: one })).toEqual(one);
    expect(trioTargetsOf({ targets: five })).toEqual(five);
    expect(parseEventCreateDraft({ ...BASE_CREATE, config: { targets: one } })).not.toBeNull();
    expect(parseEventCreateDraft({ ...BASE_CREATE, config: { targets: five } })).not.toBeNull();
    expect(parseEventUpdateDraft({ ...BASE_UPDATE, config: { targets: one } })).not.toBeNull();
    expect(parseEventUpdateDraft({ ...BASE_UPDATE, config: { targets: five } })).not.toBeNull();
  });

  it('trio targets가 0개·6개·중복 (fishId, form)·미존재 어종이면 거부하고 trioTargetsOf는 기본 3종으로 폴백한다', () => {
    const empty: unknown[] = [];
    const six = [
      { fishId: 'crucian', form: 'normal' },
      { fishId: 'crucian', form: 'variant' },
      { fishId: 'minnow', form: 'normal' },
      { fishId: 'minnow', form: 'variant' },
      { fishId: 'loach', form: 'normal' },
      { fishId: 'loach', form: 'variant' },
    ];
    const dup = [
      { fishId: 'crucian', form: 'normal' },
      { fishId: 'crucian', form: 'normal' },
    ];
    const dupThree = [
      { fishId: 'crucian', form: 'normal' },
      { fishId: 'crucian', form: 'normal' },
      { fishId: 'minnow', form: 'normal' },
    ];
    const unknown = [{ fishId: 'no-such-fish', form: 'normal' }];

    for (const bad of [empty, six, dup, dupThree, unknown]) {
      expect(trioTargetsOf({ targets: bad })).toEqual(EVENT1_TRIO_TARGETS);
      expect(parseEventCreateDraft({ ...BASE_CREATE, config: { targets: bad } })).toBeNull();
      expect(parseEventUpdateDraft({ ...BASE_UPDATE, config: { targets: bad } })).toBeNull();
    }
  });
});

describe('parseEventDrawInput 추첨 보상 6종 검증', () => {
  it('costume과 boatSkin 보상을 허용하고 rewardQty를 1로 정규화한다', () => {
    expect(parseEventDrawInput({
      id: 'evt-costume',
      count: 2,
      rewardKind: 'costume',
      rewardId: 'angler-champion',
      rewardQty: 5,
    })).toMatchObject({
      eventId: 'evt-costume',
      count: 2,
      rewardKind: 'costume',
      rewardId: 'angler-champion',
      rewardQty: 1,
      gold: 0,
    });

    expect(parseEventDrawInput({
      id: 'evt-boat',
      count: 1,
      rewardKind: 'boatSkin',
      rewardId: 'angler-raft',
      rewardQty: 0,
    })).toMatchObject({
      eventId: 'evt-boat',
      count: 1,
      rewardKind: 'boatSkin',
      rewardId: 'angler-raft',
      rewardQty: 1,
      gold: 0,
    });
  });

  it('존재하지 않거나 누락된 costume·boatSkin rewardId는 거부한다', () => {
    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'costume', rewardId: 'unknown-costume' })).toBeNull();
    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'costume', rewardId: null })).toBeNull();
    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'boatSkin', rewardId: 'unknown-boat' })).toBeNull();
    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'boatSkin', rewardId: null })).toBeNull();
  });

  it('rewardKind가 gold일 때 gold < 1이면 거부하고 gold >= 1과 none + gold 조합은 허용한다', () => {
    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'gold', gold: 0 })).toBeNull();
    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'gold' })).toBeNull();

    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'gold', gold: 1000 })).toMatchObject({
      eventId: 'evt-1',
      rewardKind: 'gold',
      gold: 1000,
    });

    expect(parseEventDrawInput({ id: 'evt-1', rewardKind: 'none', gold: 5000 })).toMatchObject({
      eventId: 'evt-1',
      rewardKind: 'none',
      gold: 5000,
    });
  });

  it('resolveEventMailBody는 인게임 보상 유무별 기본 본문과 커스텀 본문 원본 유지를 처리한다', () => {
    const withReward = resolveEventMailBody({ title: '봄 삼총사' }, undefined, true);
    expect(withReward).toBe(
      '[봄 삼총사] 이벤트 당첨을 축하드립니다.\n우편함에 지급된 당첨 보상을 확인해 주세요.',
    );
    expect(withReward).not.toContain('교환권 번호');

    const withoutReward = resolveEventMailBody({ title: '봄 삼총사' }, undefined, false);
    expect(withoutReward).toBe(
      '[봄 삼총사] 이벤트 당첨을 축하드립니다.\n추가 경품이 있는 이벤트는 운영자가 확인 후 별도 우편으로 보내드려요.',
    );

    const custom = resolveEventMailBody({ title: '봄 삼총사' }, '당첨을 축하해요!', false);
    expect(custom).toBe('당첨을 축하해요!');
  });
});

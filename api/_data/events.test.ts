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

  it('rewardAttachmentIds 경계(당첨 수 미만·당첨 수 초과·20개 초과·대소문자 중복 UUID·비UUID 거부, 빈 배열·정상 1~20개 허용)를 검증한다', () => {
    const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const twenty = Array.from({ length: 20 }, (_, i) => uuid(i + 1));
    const twentyOne = Array.from({ length: 21 }, (_, i) => uuid(i + 1));

    // 당첨 수 미만 → 거부
    expect(parseEventDrawInput({
      id: 'evt-att',
      count: 2,
      rewardKind: 'none',
      rewardAttachmentIds: [uuid(1)],
    })).toBeNull();

    // 당첨 수 초과 → 거부
    expect(parseEventDrawInput({
      id: 'evt-att',
      count: 1,
      rewardKind: 'none',
      rewardAttachmentIds: [uuid(1), uuid(2)],
    })).toBeNull();

    // 20개 초과 → 거부
    expect(parseEventDrawInput({
      id: 'evt-att',
      count: 21,
      rewardKind: 'none',
      rewardAttachmentIds: twentyOne,
    })).toBeNull();
    expect(parseEventDrawInput({
      id: 'evt-att',
      count: 1,
      rewardKind: 'none',
      rewardAttachmentIds: twentyOne,
    })).toBeNull();

    // 대소문자만 다른 중복 UUID → 거부
    expect(parseEventDrawInput({
      id: 'evt-att',
      count: 2,
      rewardKind: 'none',
      rewardAttachmentIds: ['aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE'],
    })).toBeNull();

    // 비UUID 문자열 → 거부
    expect(parseEventDrawInput({
      id: 'evt-att',
      count: 1,
      rewardKind: 'none',
      rewardAttachmentIds: ['not-a-valid-uuid'],
    })).toBeNull();

    // 빈 배열 → 허용하되 rewardAttachmentIds는 생략됨
    const emptyRes = parseEventDrawInput({
      id: 'evt-att',
      count: 2,
      rewardKind: 'none',
      rewardAttachmentIds: [],
    });
    expect(emptyRes).not.toBeNull();
    expect(emptyRes?.rewardAttachmentIds).toBeUndefined();

    // 정상 20개 상한 → 허용
    const maxRes = parseEventDrawInput({
      id: 'evt-att',
      count: 20,
      rewardKind: 'none',
      rewardAttachmentIds: twenty,
    });
    expect(maxRes?.rewardAttachmentIds).toEqual(twenty);
  });

  it('resolveEventMailBody는 사진 첨부 여부와 유효기간, 커스텀 본문을 조합하며 구형 교환권 번호 문구를 넣지 않는다', () => {
    const withPhoto = resolveEventMailBody({ title: '봄 삼총사' }, undefined, true, '2030-12-31');
    expect(withPhoto).toBe(
      '[봄 삼총사] 이벤트 당첨을 축하드립니다.\n유효기간: 2030-12-31\n첨부된 기프티콘 사진을 확인하거나 기기에 저장해 이용해 주세요. 사진이 타인에게 노출되지 않도록 주의해 주세요.',
    );
    expect(withPhoto).not.toContain('교환권 번호');

    const withoutPhoto = resolveEventMailBody({ title: '봄 삼총사' }, undefined, false, null);
    expect(withoutPhoto).toBe(
      '[봄 삼총사] 이벤트 당첨을 축하드립니다.\n우편함에 지급된 당첨 보상을 확인해 주세요.',
    );

    const customWithAppend = resolveEventMailBody({ title: '봄 삼총사' }, '당첨을 축하해요!', true, '2030-12-31');
    expect(customWithAppend).toBe('당첨을 축하해요!\n\n유효기간: 2030-12-31');

    const customInline = resolveEventMailBody({ title: '봄 삼총사' }, '유효기간은 2030-12-31 까지예요.', true, '2030-12-31');
    expect(customInline).toBe('유효기간은 2030-12-31 까지예요.');
  });
});

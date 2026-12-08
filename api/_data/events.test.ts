// 라이브 이벤트 순수 파서·목표 슬롯 정규화·초기하 직접 뽑기 단위 테스트.
import { describe, expect, it } from 'vitest';
import { EVENT1_TRIO_TARGETS } from '../../src/game/content/eventFish.js';
import {
  drawHypergeometric,
  extractDrawPool,
  listAdminEvents,
  loadEventsSnapshot,
  parseDrawPool,
  parseEventCreateDraft,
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

describe('parseDrawPool 및 생성·수정 drawPool 6종 검증', () => {
  it('6종 보상(none·gold·item·hat·costume·boatSkin)을 정규화하고 winnerCount 1~100 범위를 검증한다', () => {
    expect(parseDrawPool({
      winnerCount: 2,
      rewardKind: 'costume',
      rewardId: 'angler-champion',
      rewardQty: 5,
      gold: 0,
    })).toEqual({
      winnerCount: 2,
      rewardKind: 'costume',
      rewardId: 'angler-champion',
      rewardQty: 1,
      gold: 0,
    });

    expect(parseDrawPool({
      winnerCount: 1,
      rewardKind: 'boatSkin',
      rewardId: 'angler-raft',
      rewardQty: 0,
      gold: 250,
    })).toEqual({
      winnerCount: 1,
      rewardKind: 'boatSkin',
      rewardId: 'angler-raft',
      rewardQty: 1,
      gold: 250,
    });

    expect(parseDrawPool({
      winnerCount: 100,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 1000,
      mailTitle: '  당첨 축하  ',
      mailBody: '  보상을 확인해 주세요.  ',
    })).toEqual({
      winnerCount: 100,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 1000,
      mailTitle: '당첨 축하',
      mailBody: '보상을 확인해 주세요.',
    });

    expect(parseDrawPool({
      winnerCount: 3,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 5000,
    })).toEqual({
      winnerCount: 3,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 5000,
    });
  });

  it('잘못된 winnerCount·rewardKind·rewardId·gold 조합은 거부한다', () => {
    expect(parseDrawPool({ winnerCount: 0, rewardKind: 'none', rewardId: null, rewardQty: 0, gold: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 101, rewardKind: 'none', rewardId: null, rewardQty: 0, gold: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 1, rewardKind: 'gold', rewardId: null, rewardQty: 0, gold: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 1, rewardKind: 'costume', rewardId: 'unknown-costume', rewardQty: 1, gold: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 1, rewardKind: 'costume', rewardId: null, rewardQty: 1, gold: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 1, rewardKind: 'boatSkin', rewardId: 'unknown-boat', rewardQty: 1, gold: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 1, rewardKind: 'hat', rewardId: 'unknown-hat', rewardQty: 1, gold: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 1, rewardKind: 'item', rewardId: 'unknown-item', rewardQty: 1, gold: 0 })).toBeNull();
  });

  it('parseEventCreateDraft·parseEventUpdateDraft는 상위 drawPool과 config.drawPool을 정규화·병합하고 null이면 제거한다', () => {
    const created = parseEventCreateDraft({
      ...BASE_CREATE,
      drawPool: {
        winnerCount: 5,
        rewardKind: 'hat',
        rewardId: 'cap-red',
        rewardQty: 9,
        gold: 0,
      },
    });
    expect(created).not.toBeNull();
    expect(extractDrawPool(created!.config)).toEqual({
      winnerCount: 5,
      rewardKind: 'hat',
      rewardId: 'cap-red',
      rewardQty: 1,
      gold: 0,
    });

    const cleared = parseEventUpdateDraft({
      ...BASE_UPDATE,
      config: { drawPool: { winnerCount: 2, rewardKind: 'none', rewardId: null, rewardQty: 0, gold: 0 } },
      drawPool: null,
    });
    expect(cleared).not.toBeNull();
    expect(extractDrawPool(cleared!.config)).toBeNull();
    expect('drawPool' in cleared!.config).toBe(false);

    expect(parseEventCreateDraft({
      ...BASE_CREATE,
      drawPool: { winnerCount: 0, rewardKind: 'none', rewardId: null, rewardQty: 0, gold: 0 },
    })).toBeNull();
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

describe('drawHypergeometric 초기하 분포 판정 불변식', () => {
  it('잔여 당첨이 0이면 항상 미당첨, 잔여 당첨이 잔여 제비 이상이면 항상 당첨이며 시드를 생성한다', () => {
    const zero = drawHypergeometric(0, 5, () => 0);
    expect(zero.won).toBe(false);
    expect(zero.seed).toMatch(/^[0-9a-f]{16,}$/);

    const guaranteed = drawHypergeometric(3, 3, () => 0.999999);
    expect(guaranteed.won).toBe(true);
    expect(guaranteed.seed).toMatch(/^[0-9a-f]{16,}$/);

    const hit = drawHypergeometric(1, 4, () => 0.249999);
    expect(hit.won).toBe(true);
    const miss = drawHypergeometric(1, 4, () => 0.25);
    expect(miss.won).toBe(false);
  });

  it('실제 CSPRNG로 N명 순차 개봉을 시뮬레이션하면 항상 정확히 min(W, N)명만 당첨된다', () => {
    for (let trial = 0; trial < 30; trial++) {
      const nTotal = 20;
      const wTarget = 3;
      let wonCount = 0;
      for (let pulled = 0; pulled < nTotal; pulled++) {
        const res = drawHypergeometric(wTarget - wonCount, nTotal - pulled);
        if (res.won) wonCount++;
      }
      expect(wonCount).toBe(wTarget);
    }
  });
});

describe('event_reveals 미존재(42P01) 롤아웃 레이스 안전 폴백', () => {
  it('event_reveals 읽기에서 42P01 오류가 나면 loadEventsSnapshot과 listAdminEvents가 빈 결과로 안전 폴백한다', async () => {
    const sampleEventRow = {
      id: 'evt-rollout-1',
      kind: 'trio',
      title: '롤아웃 삼총사',
      description: '설명',
      starts_at: '2030-03-01T00:00:00.000Z',
      ends_at: '2030-03-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 2, rewardKind: 'gold', rewardId: null, rewardQty: 0, gold: 500 } },
      created_at: '2030-03-01T00:00:00.000Z',
      updated_at: '2030-03-01T00:00:00.000Z',
    };

    const makeMockDb = () => ({
      async execute(query: { queryChunks?: unknown[] }) {
        const text = JSON.stringify(query);
        if (text.includes('event_reveals')) {
          throw Object.assign(new Error('relation "public.event_reveals" does not exist'), { code: '42P01' });
        }
        if (text.includes('from public.live_events')) {
          return { rows: [sampleEventRow] };
        }
        if (text.includes('from public.saves_current')) {
          return { rows: [{ restricted: false }] };
        }
        if (text.includes('from (select 1) dummy')) {
          return { rows: [{ counts: {}, completed_at: '2030-03-02T00:00:00.000Z', claimed_at: null, updated_at: null, reward_kind: null, reward_id: null, reward_qty: null, gold: null, has_draw: false }] };
        }
        if (text.includes('from public.event_draws')) {
          return { rows: [] };
        }
        if (text.includes('from public.event_trio_progress')) {
          return { rows: [{ event_id: 'evt-rollout-1', count: 3 }] };
        }
        return { rows: [] };
      },
    });

    const mockDb = makeMockDb() as never;
    const snap = await loadEventsSnapshot(mockDb, '00000000-0000-0000-0000-000000000001', false, '2030-03-06T00:00:00.000Z');
    expect(snap.trioById['evt-rollout-1']).toMatchObject({
      resultReady: true,
      canReveal: true,
      reveal: null,
      legacyPreDrawn: false,
      winners: [],
    });

    const adminEvents = await listAdminEvents(mockDb, '2030-03-06T00:00:00.000Z');
    expect(adminEvents).toHaveLength(1);
    expect(adminEvents[0].emission).toEqual({
      emittedCount: 0,
      targetCount: 2,
      revealedCount: 0,
      eligibleCount: 3,
      expired: false,
      legacyPreDrawn: false,
    });
  });
});

// 라이브 이벤트 순수 파서·목표 슬롯 정규화·초기하 직접 뽑기 단위 테스트.
import { describe, expect, it } from 'vitest';
import { EVENT1_TRIO_TARGETS } from '../../src/game/content/eventFish.js';
import {
  drawHypergeometric,
  extractDrawPool,
  isLegacyPreDrawnEvent,
  listAdminEvents,
  listVisibleLiveEvents,
  loadEventsSnapshot,
  parseDrawPool,
  parseEventCreateDraft,
  parseEventUpdateDraft,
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

describe('parseDrawPool 및 생성·수정 drawPool(winnerCount) 검증', () => {
  it('winnerCount 1~100 정수를 정규화하고 기존 레거시 보상 키가 포함된 DB JSON도 안전 정규화한다', () => {
    expect(parseDrawPool({ winnerCount: 1 })).toEqual({ winnerCount: 1 });
    expect(parseDrawPool({ winnerCount: 100 })).toEqual({ winnerCount: 100 });

    // 기존 DB 행의 레거시 보상·우편 키는 오류 없이 { winnerCount }로 정규화한다
    expect(parseDrawPool({
      winnerCount: 2,
      rewardKind: 'costume',
      rewardId: 'angler-champion',
      rewardQty: 5,
      gold: 0,
      mailTitle: '  당첨 축하  ',
      mailBody: '  보상을 확인해 주세요.  ',
    })).toEqual({ winnerCount: 2 });

    expect(parseDrawPool({
      winnerCount: 3,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 5000,
    })).toEqual({ winnerCount: 3 });

    expect(extractDrawPool({
      drawPool: { winnerCount: 4, rewardKind: 'hat', rewardId: 'unknown-legacy', rewardQty: 1, gold: 0 },
    })).toEqual({ winnerCount: 4 });
  });

  it('잘못된 winnerCount와 비객체 입력은 거부한다', () => {
    expect(parseDrawPool(null)).toBeNull();
    expect(parseDrawPool([])).toBeNull();
    expect(parseDrawPool({})).toBeNull();
    expect(parseDrawPool({ winnerCount: 0 })).toBeNull();
    expect(parseDrawPool({ winnerCount: -1 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 101 })).toBeNull();
    expect(parseDrawPool({ winnerCount: 1.5 })).toBeNull();
    expect(parseDrawPool({ winnerCount: '1' })).toBeNull();
  });

  it('parseEventCreateDraft·parseEventUpdateDraft는 상위 drawPool과 config.drawPool을 { winnerCount }로 정규화하고 null이면 제거한다', () => {
    const created = parseEventCreateDraft({
      ...BASE_CREATE,
      drawPool: { winnerCount: 5 },
    });
    expect(created).not.toBeNull();
    expect(extractDrawPool(created!.config)).toEqual({ winnerCount: 5 });
    expect(created!.config.drawPool).toEqual({ winnerCount: 5 });

    const legacyNormalized = parseEventCreateDraft({
      ...BASE_CREATE,
      drawPool: { winnerCount: 2, rewardKind: 'gold', gold: 1000 },
    });
    expect(legacyNormalized).not.toBeNull();
    expect(legacyNormalized!.config.drawPool).toEqual({ winnerCount: 2 });

    const cleared = parseEventUpdateDraft({
      ...BASE_UPDATE,
      config: { drawPool: { winnerCount: 2 } },
      drawPool: null,
    });
    expect(cleared).not.toBeNull();
    expect(extractDrawPool(cleared!.config)).toBeNull();
    expect('drawPool' in cleared!.config).toBe(false);

    expect(parseEventCreateDraft({
      ...BASE_CREATE,
      drawPool: { winnerCount: 0 },
    })).toBeNull();
  });
});

describe('isLegacyPreDrawnEvent 오판 방지 및 예정 이벤트 active 유지', () => {
  it('drawPool 미설정 행운왕에서 신규 직접 뽑기(drawn_by = user_id, reveals 일치)는 legacyPreDrawn으로 오판하지 않는다', () => {
    expect(isLegacyPreDrawnEvent(
      { kind: 'draw', config: {} },
      { emittedCount: 1, drawnAt: '2030-03-06T00:00:00.000Z', hasNonSelfDraw: false },
      1,
    )).toBe(false);

    expect(isLegacyPreDrawnEvent(
      { kind: 'draw', config: {} },
      { emittedCount: 1, drawnAt: '2030-03-06T00:00:00.000Z', hasNonSelfDraw: true },
      1,
    )).toBe(true);

    expect(isLegacyPreDrawnEvent(
      { kind: 'draw', config: {} },
      { emittedCount: 1, drawnAt: '2030-03-06T00:00:00.000Z', hasNonSelfDraw: false },
      0,
    )).toBe(true);

    expect(isLegacyPreDrawnEvent(
      { kind: 'draw', config: { drawPool: { winnerCount: 1 } } },
      { emittedCount: 1, drawnAt: '2030-03-06T00:00:00.000Z', hasNonSelfDraw: false },
      0,
    )).toBe(false);

    expect(isLegacyPreDrawnEvent(
      { kind: 'trio', config: {} },
      { emittedCount: 1, drawnAt: '2030-03-06T00:00:00.000Z', hasNonSelfDraw: true },
      0,
    )).toBe(true);
  });

  it('listVisibleLiveEvents는 시작 전 예정 이벤트(starts_at > now)의 active를 true로 유지하고 종료 이벤트만 false로 내린다', async () => {
    const mockDb = {
      async execute() {
        return {
          rows: [
            {
              id: 'evt-live',
              kind: 'trio',
              title: '진행 중',
              description: '',
              starts_at: '2030-03-01T00:00:00.000Z',
              ends_at: '2030-03-10T00:00:00.000Z',
              active: true,
              config: {},
              created_at: '2030-03-01T00:00:00.000Z',
              updated_at: '2030-03-01T00:00:00.000Z',
            },
            {
              id: 'evt-upcoming',
              kind: 'draw',
              title: '시작 예정',
              description: '',
              starts_at: '2030-03-08T00:00:00.000Z',
              ends_at: '2030-03-12T00:00:00.000Z',
              active: true,
              config: {},
              created_at: '2030-03-01T00:00:00.000Z',
              updated_at: '2030-03-01T00:00:00.000Z',
            },
            {
              id: 'evt-ended',
              kind: 'championship',
              title: '종료됨',
              description: '',
              starts_at: '2030-03-01T00:00:00.000Z',
              ends_at: '2030-03-05T00:00:00.000Z',
              active: true,
              config: {},
              created_at: '2030-03-01T00:00:00.000Z',
              updated_at: '2030-03-01T00:00:00.000Z',
            },
          ],
        };
      },
    } as never;

    const list = await listVisibleLiveEvents(mockDb, '2030-03-06T00:00:00.000Z');
    const byId = new Map(list.map(e => [e.id, e]));
    expect(byId.get('evt-live')?.active).toBe(true);
    expect(byId.get('evt-upcoming')?.active).toBe(true);
    expect(byId.get('evt-ended')?.active).toBe(false);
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

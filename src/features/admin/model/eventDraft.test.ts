import { describe, expect, it } from 'vitest';
import {
  DRAW_POOL_MAIL_BODY_MAX,
  DRAW_POOL_MAIL_TITLE_MAX,
  DRAW_POOL_WINNER_MAX,
  DRAW_POOL_WINNER_MIN,
  EVENT_DRAW_REWARD_KIND_LABEL,
  TRIO_TARGET_MAX,
  TRIO_TARGET_MIN,
  buildEventWritePayload,
  createDefaultDrawPoolDraft,
  createEditEventDraft,
  createEmptyEventDraft,
  defaultWinnerCountForKind,
  eventStatusOf,
  findDuplicateTrioTargetIndices,
  findOverlappingChampionship,
  fmtKstDateTime,
  formatEventAdminError,
  formatEventDrawReward,
  isEventEmissionStarted,
  isoToKstInput,
  kstInputToIso,
  parseDrawPoolFromEvent,
  searchTrioTargetFish,
  selectEventEmissionView,
  trioTargetFishById,
  validateEventDraft,
  type EventDrawPoolDraft,
  type EventFormDraft,
} from './eventDraft';
import type { AdminLiveEventRow, LiveEventDrawPoolConfig } from './types';

const sampleDrawPool = (overrides: Partial<LiveEventDrawPoolConfig> = {}): LiveEventDrawPoolConfig => ({
  winnerCount: 3,
  rewardKind: 'costume',
  rewardId: 'snowman',
  rewardQty: 1,
  gold: 5000,
  mailTitle: '당첨 안내',
  mailBody: '축하해요.',
  ...overrides,
});

const sampleEvent = (overrides: Partial<AdminLiveEventRow> = {}): AdminLiveEventRow => ({
  id: 'ev-trio-1',
  kind: 'trio',
  title: '봄맞이 어종 포획',
  description: '목표 어종을 낚아 응모하세요.',
  startsAt: '2026-12-01T00:00:00.000Z',
  endsAt: '2026-12-06T00:00:00.000Z',
  active: true,
  config: {
    targets: [
      { fishId: 'salmon', form: 'normal' },
      { fishId: 'tuna', form: 'variant' },
    ],
    extraNote: 'keep-me',
  },
  drawPool: sampleDrawPool(),
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
  ...overrides,
});

const baseDrawPoolDraft = (overrides: Partial<EventDrawPoolDraft> = {}): EventDrawPoolDraft => ({
  winnerCount: 3,
  rewardKind: 'none',
  rewardId: '',
  rewardQty: 1,
  goldText: '0',
  mailTitle: '',
  mailBody: '',
  ...overrides,
});

const baseDraft = (overrides: Partial<EventFormDraft> = {}): EventFormDraft => ({
  mode: 'create',
  intent: 'create',
  lockedScheduleAndConfig: false,
  id: 'spring-trio-2026',
  kind: 'trio',
  title: '봄맞이 포획 이벤트',
  description: '지정 어종을 낚으면 자동 응모돼요.',
  startsAtLocal: '2026-12-10T06:00',
  endsAtLocal: '2026-12-15T06:00',
  active: true,
  trioTargets: [
    { fishId: 'salmon', form: 'normal' },
    { fishId: 'yellowtail', form: 'normal' },
    { fishId: 'tuna', form: 'normal' },
  ],
  drawPool: baseDrawPoolDraft(),
  ...overrides,
});

describe('KST 시각 변환', () => {
  it('UTC ISO와 KST datetime-local을 호스트 타임존과 무관하게 왕복 변환한다', () => {
    expect(isoToKstInput('2026-12-09T21:00:00.000Z')).toBe('2026-12-10T06:00');
    expect(kstInputToIso('2026-12-10T06:00')).toBe('2026-12-09T21:00:00.000Z');
    expect(fmtKstDateTime('2026-12-09T21:00:00.000Z')).toBe('2026-12-10 06:00');
    expect(isoToKstInput(null)).toBe('');
    expect(kstInputToIso('')).toBeNull();
    expect(kstInputToIso('2026-02-30T10:00')).toBeNull();
    expect(kstInputToIso('not-a-date')).toBeNull();
  });
});

describe('초안 생성 및 편집 초기화', () => {
  it('신규 초안은 종류별 기본 당첨 인원(trio 3명, draw 1명)과 KST 7일 기간을 채운다', () => {
    const now = Date.parse('2026-12-09T21:00:00.000Z');
    expect(defaultWinnerCountForKind('trio')).toBe(3);
    expect(defaultWinnerCountForKind('draw')).toBe(1);

    const trioDraft = createEmptyEventDraft(now);
    expect(trioDraft.mode).toBe('create');
    expect(trioDraft.lockedScheduleAndConfig).toBe(false);
    expect(trioDraft.kind).toBe('trio');
    expect(trioDraft.startsAtLocal).toBe('2026-12-10T06:00');
    expect(trioDraft.endsAtLocal).toBe('2026-12-17T06:00');
    expect(trioDraft.trioTargets).toHaveLength(3);
    expect(trioDraft.drawPool.winnerCount).toBe(3);
    expect(trioDraft.drawPool.rewardKind).toBe('none');

    const drawDraft = createEmptyEventDraft(now, 'draw');
    expect(drawDraft.drawPool.winnerCount).toBe(1);
    expect(createDefaultDrawPoolDraft('draw').winnerCount).toBe(1);
  });

  it('수정 초안은 기존 이벤트의 기간, 목표 어종, 당첨 설정과 잠금 여부를 반영한다', () => {
    const ev = sampleEvent();
    const draft = createEditEventDraft(ev, true);
    expect(draft.mode).toBe('edit');
    expect(draft.intent).toBe('edit');
    expect(draft.lockedScheduleAndConfig).toBe(true);
    expect(draft.id).toBe('ev-trio-1');
    expect(draft.startsAtLocal).toBe('2026-12-01T09:00');
    expect(draft.endsAtLocal).toBe('2026-12-06T09:00');
    expect(draft.trioTargets).toEqual([
      { fishId: 'salmon', form: 'normal' },
      { fishId: 'tuna', form: 'variant' },
    ]);
    expect(draft.drawPool).toEqual({
      winnerCount: 3,
      rewardKind: 'costume',
      rewardId: 'snowman',
      rewardQty: 1,
      goldText: '5000',
      mailTitle: '당첨 안내',
      mailBody: '축하해요.',
    });

    // config.drawPool 폴백 파싱과 미설정 시 기본값 초기화
    const fromConfigOnly = sampleEvent({
      kind: 'draw',
      drawPool: undefined,
      config: { drawPool: { winnerCount: 2, rewardKind: 'gold', rewardId: null, rewardQty: 0, gold: 10000 } },
    });
    expect(parseDrawPoolFromEvent(fromConfigOnly)).toEqual({
      winnerCount: 2,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 10000,
      mailTitle: null,
      mailBody: null,
    });

    const unconfigured = sampleEvent({ kind: 'draw', drawPool: null, config: {} });
    expect(parseDrawPoolFromEvent(unconfigured)).toBeNull();
    const rewardDraft = createEditEventDraft(unconfigured, false, 'reward');
    expect(rewardDraft.intent).toBe('reward');
    expect(rewardDraft.drawPool.winnerCount).toBe(1);
    expect(rewardDraft.drawPool.rewardKind).toBe('none');
  });
});

describe('개봉·배출 시작 잠금 판정과 목록 배출 현황 상태', () => {
  const nowMs = Date.parse('2026-12-08T00:00:00.000Z');

  it('revealedCount > 0 또는 emittedCount > 0이면 수정 잠금 대상으로 판정한다', () => {
    expect(isEventEmissionStarted(undefined)).toBe(false);
    expect(isEventEmissionStarted({ revealedCount: 0, emittedCount: 0 })).toBe(false);
    expect(isEventEmissionStarted({ revealedCount: 1, emittedCount: 0 })).toBe(true);
    expect(isEventEmissionStarted({ revealedCount: 0, emittedCount: 1 })).toBe(true);
    expect(isEventEmissionStarted({ revealedCount: 0, emittedCount: 0 }, 1)).toBe(true);
  });

  it('trio와 draw 이벤트의 5종 배출 상태와 보상 미설정 상태를 정확히 계산한다', () => {
    // 1. 진행 중 (drawPool 있음)
    const active = sampleEvent({
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2026-12-10T00:00:00.000Z',
      emission: { emittedCount: 0, targetCount: 3, revealedCount: 0, eligibleCount: 5, expired: false, legacyPreDrawn: false },
    });
    expect(eventStatusOf(active, nowMs)).toBe('진행 중');
    expect(selectEventEmissionView(active, nowMs)).toMatchObject({
      countText: '0 / 3명 배출',
      stateLabel: '진행 중',
      canConfigureReward: false,
    });

    // 2. 종료 + 배출 대기 (0/3)
    const waiting = sampleEvent({
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2026-12-06T00:00:00.000Z',
      emission: { emittedCount: 0, targetCount: 3, revealedCount: 2, eligibleCount: 10, expired: false, legacyPreDrawn: false },
    });
    expect(selectEventEmissionView(waiting, nowMs)).toMatchObject({
      countText: '0 / 3명 배출',
      stateLabel: '배출 대기',
      emissionStarted: true,
    });

    // 3. 종료 + 배출 진행 중 (1/3)
    const emitting = sampleEvent({
      endsAt: '2026-12-06T00:00:00.000Z',
      emission: { emittedCount: 1, targetCount: 3, revealedCount: 4, eligibleCount: 10, expired: false, legacyPreDrawn: false },
    });
    expect(selectEventEmissionView(emitting, nowMs)).toMatchObject({
      countText: '1 / 3명 배출',
      stateLabel: '배출 진행 중',
    });

    // 4. 종료 + 배출 완료 (3/3)
    const complete = sampleEvent({
      endsAt: '2026-12-06T00:00:00.000Z',
      emission: { emittedCount: 3, targetCount: 3, revealedCount: 8, eligibleCount: 10, expired: false, legacyPreDrawn: false },
    });
    expect(selectEventEmissionView(complete, nowMs)).toMatchObject({
      countText: '3 / 3명 배출',
      stateLabel: '배출 완료',
    });

    // 5. 종료 + 기간 만료 소멸 (1/3, expired)
    const expired = sampleEvent({
      endsAt: '2026-11-10T00:00:00.000Z',
      emission: { emittedCount: 1, targetCount: 3, revealedCount: 5, eligibleCount: 10, expired: true, legacyPreDrawn: false },
    });
    expect(selectEventEmissionView(expired, nowMs)).toMatchObject({
      countText: '1 / 3명 배출',
      stateLabel: '기간 만료 소멸',
      stateTone: 'danger',
    });

    // 6. 종료 + 보상 미설정 + 미개봉 -> 보상 설정 가능
    const unconfiguredEnded = sampleEvent({
      kind: 'draw',
      endsAt: '2026-12-06T00:00:00.000Z',
      drawPool: null,
      config: {},
      emission: { emittedCount: 0, targetCount: null, revealedCount: 0, eligibleCount: 10, expired: false, legacyPreDrawn: false },
    });
    expect(selectEventEmissionView(unconfiguredEnded, nowMs)).toMatchObject({
      countText: null,
      stateLabel: '보상 미설정',
      canConfigureReward: true,
    });

    // 7. 종료된 선수권 대회 -> 1위 자동 확정 & 입상 내역 대상
    const endedChamp = sampleEvent({
      kind: 'championship',
      endsAt: '2026-12-06T00:00:00.000Z',
      drawPool: null,
      config: {},
    });
    expect(selectEventEmissionView(endedChamp, nowMs)).toMatchObject({
      countText: null,
      stateLabel: '1위 자동 확정',
      isChampionshipEnded: true,
      canConfigureReward: false,
    });
  });
});

describe('validateEventDraft & buildEventWritePayload', () => {
  it('생성 모드에서 ID, 제목, 설명, 기간과 직접 뽑기 당첨 설정을 검증한다', () => {
    expect(DRAW_POOL_WINNER_MIN).toBe(1);
    expect(DRAW_POOL_WINNER_MAX).toBe(100);
    expect(validateEventDraft(baseDraft())).toEqual({ ok: true });
    expect(validateEventDraft(baseDraft({ id: '' })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ id: '한글아이디' })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ id: 'a'.repeat(65) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ title: '   ' })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ title: '가'.repeat(101) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ description: '가'.repeat(2001) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({
      startsAtLocal: '2026-12-15T06:00',
      endsAtLocal: '2026-12-15T06:00',
    })).ok).toBe(false);

    // drawPool 경계 검증
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ winnerCount: 0 }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ winnerCount: 101 }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'gold', goldText: '0' }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'gold', goldText: '5000' }) })).ok).toBe(true);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ goldText: '-100' }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'item', rewardId: '' }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'item', rewardId: 'luck-small', rewardQty: 0 }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'item', rewardId: 'luck-small', rewardQty: 2 }) })).ok).toBe(true);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'hat', rewardId: '' }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'costume', rewardId: '' }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ rewardKind: 'boatSkin', rewardId: '' }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ mailTitle: '가'.repeat(DRAW_POOL_MAIL_TITLE_MAX + 1) }) })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({ drawPool: baseDrawPoolDraft({ mailBody: '가'.repeat(DRAW_POOL_MAIL_BODY_MAX + 1) }) })).ok).toBe(false);
  });

  it('포획형 목표 어종은 1~5개 일반 해역 어종만 허용하고 중복 조합과 이벤트 전용 어종을 차단한다', () => {
    expect(TRIO_TARGET_MIN).toBe(1);
    expect(TRIO_TARGET_MAX).toBe(5);
    expect(validateEventDraft(baseDraft({ trioTargets: [] })).ok).toBe(false);
    expect(validateEventDraft(baseDraft({
      trioTargets: [
        { fishId: 'crucian', form: 'normal' },
        { fishId: 'minnow', form: 'normal' },
        { fishId: 'loach', form: 'normal' },
        { fishId: 'carp', form: 'normal' },
        { fishId: 'goldfish', form: 'normal' },
        { fishId: 'goldcarp', form: 'normal' },
      ],
    })).ok).toBe(false);

    expect(validateEventDraft(baseDraft({
      trioTargets: [{ fishId: 'event-boxfish', form: 'normal' }],
    })).ok).toBe(false);

    expect(validateEventDraft(baseDraft({
      trioTargets: [
        { fishId: 'salmon', form: 'normal' },
        { fishId: 'salmon', form: 'variant' },
      ],
    }))).toEqual({ ok: true });

    const dupTargets = [
      { fishId: 'salmon', form: 'normal' as const },
      { fishId: 'tuna', form: 'normal' as const },
      { fishId: 'salmon', form: 'normal' as const },
    ];
    expect(validateEventDraft(baseDraft({ trioTargets: dupTargets })).ok).toBe(false);
    expect([...findDuplicateTrioTargetIndices(dupTargets)].sort()).toEqual([0, 2]);
  });

  it('생성 요청 페이로드를 종류별로 정확히 조립한다(trio·draw는 drawPool 포함, championship은 제외)', () => {
    const trioBuilt = buildEventWritePayload(baseDraft({
      id: '  trio-2026  ',
      title: '  봄 삼총사  ',
      description: '  설명  ',
      trioTargets: [{ fishId: 'salmon', form: 'variant' }],
      drawPool: baseDrawPoolDraft({
        winnerCount: 5,
        rewardKind: 'costume',
        rewardId: 'snowman',
        goldText: '10000',
        mailTitle: '  당첨 보상  ',
        mailBody: '  축하해요  ',
      }),
    }));
    expect(trioBuilt).toEqual({
      ok: true,
      request: {
        op: 'create',
        id: 'trio-2026',
        kind: 'trio',
        title: '봄 삼총사',
        description: '설명',
        startsAt: '2026-12-09T21:00:00.000Z',
        endsAt: '2026-12-14T21:00:00.000Z',
        active: true,
        config: {
          targets: [{ fishId: 'salmon', form: 'variant' }],
        },
        drawPool: {
          winnerCount: 5,
          rewardKind: 'costume',
          rewardId: 'snowman',
          rewardQty: 1,
          gold: 10000,
          mailTitle: '당첨 보상',
          mailBody: '축하해요',
        },
      },
    });

    const drawBuilt = buildEventWritePayload(baseDraft({
      id: 'draw-2026',
      kind: 'draw',
      trioTargets: [],
      drawPool: baseDrawPoolDraft({ winnerCount: 1, rewardKind: 'gold', goldText: '20000' }),
    }));
    expect(drawBuilt).toEqual({
      ok: true,
      request: {
        op: 'create',
        id: 'draw-2026',
        kind: 'draw',
        title: '봄맞이 포획 이벤트',
        description: '지정 어종을 낚으면 자동 응모돼요.',
        startsAt: '2026-12-09T21:00:00.000Z',
        endsAt: '2026-12-14T21:00:00.000Z',
        active: true,
        config: {},
        drawPool: {
          winnerCount: 1,
          rewardKind: 'gold',
          rewardId: null,
          rewardQty: 0,
          gold: 20000,
          mailTitle: null,
          mailBody: null,
        },
      },
    });

    const champBuilt = buildEventWritePayload(baseDraft({
      id: 'champ-2026',
      kind: 'championship',
      trioTargets: [],
    }));
    expect(champBuilt).toEqual({
      ok: true,
      request: {
        op: 'create',
        id: 'champ-2026',
        kind: 'championship',
        title: '봄맞이 포획 이벤트',
        description: '지정 어종을 낚으면 자동 응모돼요.',
        startsAt: '2026-12-09T21:00:00.000Z',
        endsAt: '2026-12-14T21:00:00.000Z',
        active: true,
        config: {},
      },
    });
  });

  it('수정 모드에서는 미잠금 시 drawPool을 함께 반영하고, 잠금 시 원본 기간·목표·당첨 설정을 보존한다', () => {
    const ev = sampleEvent();
    const unlocked = createEditEventDraft(ev, false);
    const updatedUnlocked = buildEventWritePayload({
      ...unlocked,
      title: '수정된 제목',
      trioTargets: [{ fishId: 'carp', form: 'normal' }],
      drawPool: baseDrawPoolDraft({
        winnerCount: 4,
        rewardKind: 'boatSkin',
        rewardId: 'angler-raft',
        goldText: '0',
      }),
    });
    expect(updatedUnlocked).toEqual({
      ok: true,
      request: {
        op: 'update',
        id: 'ev-trio-1',
        title: '수정된 제목',
        description: ev.description,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
        active: true,
        config: {
          extraNote: 'keep-me',
          targets: [{ fishId: 'carp', form: 'normal' }],
        },
        drawPool: {
          winnerCount: 4,
          rewardKind: 'boatSkin',
          rewardId: 'angler-raft',
          rewardQty: 1,
          gold: 0,
          mailTitle: null,
          mailBody: null,
        },
      },
    });

    const locked = createEditEventDraft(ev, true);
    const updatedLocked = buildEventWritePayload({
      ...locked,
      title: '개봉 후 제목 변경',
      active: false,
      startsAtLocal: '2026-12-20T09:00',
      endsAtLocal: '2026-12-25T09:00',
      trioTargets: [],
      drawPool: baseDrawPoolDraft({ winnerCount: 99, rewardKind: 'gold', goldText: '1' }),
    });
    expect(updatedLocked).toEqual({
      ok: true,
      request: {
        op: 'update',
        id: 'ev-trio-1',
        title: '개봉 후 제목 변경',
        description: ev.description,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
        active: false,
        config: ev.config,
        drawPool: ev.drawPool,
      },
    });
  });
});

describe('어종 검색 및 선수권 기간 중복 탐지', () => {
  it('일반 해역 어종만 이름, ID, 서식지로 검색하고 이벤트 전용 어종은 제외한다', () => {
    expect(searchTrioTargetFish('')).toEqual([]);
    const byName = searchTrioTargetFish('연어');
    expect(byName.some(f => f.id === 'salmon')).toBe(true);
    const byId = searchTrioTargetFish('yellowtail');
    expect(byId.some(f => f.id === 'yellowtail')).toBe(true);
    const bySpot = searchTrioTargetFish('마을 강');
    expect(bySpot.some(f => f.id === 'salmon')).toBe(true);
    expect(searchTrioTargetFish('거북복')).toEqual([]);
    expect(searchTrioTargetFish('event-boxfish')).toEqual([]);
    expect(trioTargetFishById('event-boxfish')).toBeNull();
    expect(trioTargetFishById('salmon')?.name).toBe('연어');
  });

  it('활성 선수권 대회와 기간이 겹치는 기존 대회를 찾는다', () => {
    const existing: AdminLiveEventRow[] = [
      sampleEvent({
        id: 'champ-1',
        kind: 'championship',
        title: '1회 강태공 선수권',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-10T00:00:00.000Z',
        active: true,
      }),
      sampleEvent({
        id: 'champ-off',
        kind: 'championship',
        title: '비활성 대회',
        startsAt: '2026-12-11T00:00:00.000Z',
        endsAt: '2026-12-20T00:00:00.000Z',
        active: false,
      }),
    ];
    expect(findOverlappingChampionship(existing, '2026-12-05T00:00:00.000Z', '2026-12-12T00:00:00.000Z')?.id).toBe('champ-1');
    expect(findOverlappingChampionship(existing, '2026-12-05T00:00:00.000Z', '2026-12-12T00:00:00.000Z', 'champ-1')).toBeNull();
    expect(findOverlappingChampionship(existing, '2026-12-10T00:00:00.000Z', '2026-12-15T00:00:00.000Z')).toBeNull();
  });
});

describe('추첨 보상 6종 포맷과 서버 오류 문구 변환', () => {
  it('6종 보상 라벨과 표시 문자열을 한글 이름으로 변환한다', () => {
    expect(EVENT_DRAW_REWARD_KIND_LABEL).toEqual({
      none: '없음 (당첨 안내 우편만)',
      gold: '골드',
      item: '아이템',
      hat: '모자',
      costume: '코스튬',
      boatSkin: '배 스킨',
    });
    expect(formatEventDrawReward('none', null, 0, 0)).toBe('없음 (당첨 안내 우편만)');
    expect(formatEventDrawReward('gold', null, 0, 5000)).toBe('골드 5,000G');
    expect(formatEventDrawReward('item', 'luck-small', 3, 0)).toContain('작은 바다 영약');
    expect(formatEventDrawReward('item', 'luck-small', 3, 0)).toContain('3');
    expect(formatEventDrawReward('hat', 'santa-hat', 1, 0)).toContain('모자');
    expect(formatEventDrawReward('costume', 'snowman', 1, 0)).toBe('코스튬 눈사람');
    expect(formatEventDrawReward('boatSkin', 'angler-raft', 1, 0)).toBe('배 스킨 강태공 뗏목');
    expect(formatEventDrawReward('costume', 'snowman', 1, 1000)).toBe('코스튬 눈사람, 골드 1,000G');
  });

  it('서버 오류 코드를 금지 문자 없는 일상 한국어 안내로 변환한다', () => {
    const codes = [
      'duplicate-event',
      'championship-overlap',
      'already-drawn',
      'event-config-locked',
      'bad-event',
    ];
    for (const code of codes) {
      const msg = formatEventAdminError(new Error(code));
      expect(msg).not.toBe(code);
      expect(msg).not.toMatch(/[·—–]/);
    }
    expect(formatEventAdminError(new Error('championship-overlap'))).toContain('겹치');
    expect(formatEventAdminError(new Error('already-drawn'))).toContain('잠겨');
    expect(formatEventAdminError(new Error('duplicate-event'))).toContain('ID');
  });
});

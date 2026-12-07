import { describe, expect, it } from 'vitest';
import {
  EVENT_DRAW_REWARD_KIND_LABEL,
  TRIO_TARGET_MAX,
  TRIO_TARGET_MIN,
  buildEventWritePayload,
  createEditEventDraft,
  createEmptyEventDraft,
  findDuplicateTrioTargetIndices,
  findOverlappingChampionship,
  fmtKstDateTime,
  formatEventAdminError,
  formatEventDrawReward,
  isoToKstInput,
  kstInputToIso,
  searchTrioTargetFish,
  trioTargetFishById,
  validateEventDraft,
  type EventFormDraft,
} from './eventDraft';
import type { AdminLiveEventRow } from './types';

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
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
  ...overrides,
});

const baseDraft = (overrides: Partial<EventFormDraft> = {}): EventFormDraft => ({
  mode: 'create',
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
  it('신규 초안은 기본 3슬롯 목표 어종과 KST 7일 기간을 채운다', () => {
    const now = Date.parse('2026-12-09T21:00:00.000Z');
    const draft = createEmptyEventDraft(now);
    expect(draft.mode).toBe('create');
    expect(draft.lockedScheduleAndConfig).toBe(false);
    expect(draft.kind).toBe('trio');
    expect(draft.startsAtLocal).toBe('2026-12-10T06:00');
    expect(draft.endsAtLocal).toBe('2026-12-17T06:00');
    expect(draft.trioTargets).toHaveLength(3);
  });

  it('수정 초안은 기존 이벤트의 기간, 목표 어종, 잠금 여부를 반영한다', () => {
    const ev = sampleEvent();
    const draft = createEditEventDraft(ev, true);
    expect(draft.mode).toBe('edit');
    expect(draft.lockedScheduleAndConfig).toBe(true);
    expect(draft.id).toBe('ev-trio-1');
    expect(draft.startsAtLocal).toBe('2026-12-01T09:00');
    expect(draft.endsAtLocal).toBe('2026-12-06T09:00');
    expect(draft.trioTargets).toEqual([
      { fishId: 'salmon', form: 'normal' },
      { fishId: 'tuna', form: 'variant' },
    ]);
  });
});

describe('validateEventDraft & buildEventWritePayload', () => {
  it('생성 모드에서 ID, 제목, 설명, 기간을 검증한다', () => {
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

    // 이벤트 2 전용 어종 차단
    expect(validateEventDraft(baseDraft({
      trioTargets: [{ fishId: 'event-boxfish', form: 'normal' }],
    })).ok).toBe(false);

    // 같은 어종이라도 형태가 다르면 허용
    expect(validateEventDraft(baseDraft({
      trioTargets: [
        { fishId: 'salmon', form: 'normal' },
        { fishId: 'salmon', form: 'variant' },
      ],
    }))).toEqual({ ok: true });

    // 같은 (fishId, form) 중복 차단
    const dupTargets = [
      { fishId: 'salmon', form: 'normal' as const },
      { fishId: 'tuna', form: 'normal' as const },
      { fishId: 'salmon', form: 'normal' as const },
    ];
    expect(validateEventDraft(baseDraft({ trioTargets: dupTargets })).ok).toBe(false);
    expect([...findDuplicateTrioTargetIndices(dupTargets)].sort()).toEqual([0, 2]);
  });

  it('생성 요청 페이로드를 종류별로 정확히 조립한다', () => {
    const trioBuilt = buildEventWritePayload(baseDraft({
      id: '  trio-2026  ',
      title: '  봄 삼총사  ',
      description: '  설명  ',
      trioTargets: [{ fishId: 'salmon', form: 'variant' }],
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

  it('수정 모드에서는 기존 기타 config 키를 유지하고, 잠금 시 원본 기간과 설정을 그대로 보낸다', () => {
    const ev = sampleEvent();
    const unlocked = createEditEventDraft(ev, false);
    const updatedUnlocked = buildEventWritePayload({
      ...unlocked,
      title: '수정된 제목',
      trioTargets: [{ fishId: 'carp', form: 'normal' }],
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
      },
    });

    const locked = createEditEventDraft(ev, true);
    const updatedLocked = buildEventWritePayload({
      ...locked,
      title: '추첨 후 제목 변경',
      active: false,
      startsAtLocal: '2026-12-20T09:00',
      endsAtLocal: '2026-12-25T09:00',
      trioTargets: [],
    });
    expect(updatedLocked).toEqual({
      ok: true,
      request: {
        op: 'update',
        id: 'ev-trio-1',
        title: '추첨 후 제목 변경',
        description: ev.description,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
        active: false,
        config: ev.config,
      },
    });

    const drawEv = sampleEvent({
      id: 'draw-1',
      kind: 'draw',
      config: { days: ['2026-12-01', '2026-12-02'] },
    });
    const drawBuilt = buildEventWritePayload({
      ...createEditEventDraft(drawEv, false),
      title: '행운왕 수정',
    });
    expect(drawBuilt).toEqual({
      ok: true,
      request: {
        op: 'update',
        id: 'draw-1',
        title: '행운왕 수정',
        description: drawEv.description,
        startsAt: drawEv.startsAt,
        endsAt: drawEv.endsAt,
        active: true,
        config: { days: ['2026-12-01', '2026-12-02'] },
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
    // 이벤트 전용 어종은 검색 및 조회에서 제외된다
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
      none: '없음 (기프티콘 사진 또는 안내만)',
      gold: '골드',
      item: '아이템',
      hat: '모자',
      costume: '코스튬',
      boatSkin: '배 스킨',
    });
    expect(formatEventDrawReward('none', null, 0, 0)).toBe('없음 (기프티콘 사진 또는 안내만)');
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
      'event-still-active',
      'bad-event',
    ];
    for (const code of codes) {
      const msg = formatEventAdminError(new Error(code));
      expect(msg).not.toBe(code);
      expect(msg).not.toMatch(/[·—–]/);
    }
    expect(formatEventAdminError(new Error('championship-overlap'))).toContain('겹치');
    expect(formatEventAdminError(new Error('already-drawn'))).toContain('추첨');
    expect(formatEventAdminError(new Error('duplicate-event'))).toContain('ID');
    expect(formatEventAdminError(new Error('event-still-active'))).toContain('진행 중');
  });
});

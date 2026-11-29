// 슬롯·적용 중인 효과 카드 모델 — 남은 시간 표기, 지금 효과, 카드 표시 조건(잠금·비어 있음·활성)과 순서, 막대 비율.
import { describe, expect, it } from 'vitest';
import { COOKING_UNLOCK_BOAT, recipeById } from '../../../game/content/cooking';
import { slotDurationMs } from '../../../game/rules/cooking';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { gameDayOf } from '../../../game/rules/time';
import { GUEST_LOCK_DEFAULT_LINES, UNVERIFIED_LOCK_TEXT } from '../../display/model/menuLock';
import {
  activeSlot, DEFAULT_POLL_MS, fmtSlotTimeLeft, selectActiveEffectsView, selectEffectCard, selectEffectCardDetail, slotPollIntervalMs, SUB_MINUTE_POLL_MS,
} from './slots';

const T0 = '2026-11-12T00:00:00.000Z';
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (ms: number): string => new Date(Date.parse(T0) + ms).toISOString();
const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), boat: COOKING_UNLOCK_BOAT, ...over });

describe('슬롯 남은 시간 표기', () => {
  it('1분 이상은 분까지만 표시하고 초는 버린다', () => {
    expect(fmtSlotTimeLeft(8 * HOUR + 12 * MIN)).toBe('8시간 12분');
    expect(fmtSlotTimeLeft(8 * HOUR + 12 * MIN + 59_000)).toBe('8시간 12분');
    expect(fmtSlotTimeLeft(9 * HOUR)).toBe('9시간');
    expect(fmtSlotTimeLeft(25 * MIN)).toBe('25분');
    expect(fmtSlotTimeLeft(119_000)).toBe('1분');
  });

  it('1분 미만은 초만 표시하고 0 이하는 0초다', () => {
    expect(fmtSlotTimeLeft(54_000)).toBe('54초');
    expect(fmtSlotTimeLeft(999)).toBe('0초');
    expect(fmtSlotTimeLeft(0)).toBe('0초');
    expect(fmtSlotTimeLeft(-5)).toBe('0초');
  });
});

describe('슬롯의 지금 효과', () => {
  it('끝나는 시각 전의 슬롯은 요리, 남은 시간, 효과 줄을 낸다', () => {
    const game = seed({ slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(8 * HOUR + 12 * MIN) }, bait: null } });
    const s = activeSlot(game, 'lunch', T0)!;
    expect(s.label).toBe('가루디야(일반)');
    expect(s.remainingMs).toBe(8 * HOUR + 12 * MIN);
    expect(s.timeLeft).toBe('8시간 12분');
    expect(s.rows).toEqual([{ label: '입질 대기', value: '−10%' }, { label: '남은 시간', value: '8시간 12분' }]);
    expect(s.effects).toEqual([{ label: '입질 대기', value: '−10%' }]);
  });

  it('끝나는 시각이 지났거나 같은 슬롯은 효과가 없다', () => {
    const slots = { lunch: { id: 'cook-lunch-bite', endsAt: at(0) }, bait: { id: 'cook-bait-mutation', endsAt: at(-1) } };
    expect(activeSlot(seed({ slots }), 'lunch', T0)).toBeNull();
    expect(activeSlot(seed({ slots }), 'bait', T0)).toBeNull();
  });

  it('비어 있거나 모르는 요리가 든 슬롯은 효과가 없다', () => {
    expect(activeSlot(seed(), 'lunch', T0)).toBeNull();
    expect(activeSlot(seed({ slots: { lunch: { id: 'unknown', endsAt: at(HOUR) }, bait: null } }), 'lunch', T0)).toBeNull();
  });

  it('등급 미끼는 이름 뒤 괄호에 등급이 붙는다', () => {
    const game = seed({ slots: { lunch: null, bait: { id: 'cook-bait-rare', endsAt: at(30 * MIN) } } });
    expect(activeSlot(game, 'bait', T0)!.label).toBe('롱페퍼 미끼(희귀)');
  });

  it('달빛 미끼는 비수치 상세 설명 한 줄과 남은 시간을 함께 낸다', () => {
    const game = seed({ slots: { lunch: null, bait: { id: 'cook-bait-night', endsAt: at(30 * MIN) } } });
    const s = activeSlot(game, 'bait', T0)!;
    expect(s.effects).toEqual([{ text: '낮에도 밤 어종이 함께 낚여요.' }]);
    expect(s.rows).toEqual([
      { text: '낮에도 밤 어종이 함께 낚여요.' },
      { label: '남은 시간', value: '30분' },
    ]);
  });
});

describe('적용 중인 효과 카드 표시 조건과 순서', () => {
  const LOCK_LINES = [
    '인도양 항로가 열리면 부엌에서 도시락과 미끼를 만들 수 있어요.',
    '인도양 항로는 증기선(5단계)부터 열려요.',
  ];

  const OFF = (ids: string[]) => ids.map(id => expect.objectContaining({ id, on: false, ratio: 0 }));
  const SEATS = ['lunch', 'bait', 'potion', 'fortune'];

  it('해금 전이고 활성화된 다른 효과가 없으면 꺼진 네 자리를 담은 잠금 카드와 진행 조건 줄을 낸다', () => {
    expect(selectEffectCard(seed({ boat: COOKING_UNLOCK_BOAT - 1 }), T0, 'account'))
      .toEqual({ state: 'locked', lines: LOCK_LINES, items: OFF(SEATS) });
  });

  it('게스트는 해금 전+적용 중인 효과 없음이면 진행 조건 잠금이고, 해금 뒤+적용 중인 효과 없음이면 게스트 잠금이다', () => {
    expect(selectEffectCard(seed({ boat: COOKING_UNLOCK_BOAT - 1 }), T0, 'guest')).toMatchObject({ state: 'locked', lines: LOCK_LINES });
    expect(selectEffectCard(seed({ boat: COOKING_UNLOCK_BOAT }), T0, 'guest')).toMatchObject({ state: 'locked', lines: [...GUEST_LOCK_DEFAULT_LINES] });
  });

  it('확인 실패 상태이고 적용 중인 효과가 없으면 확인 실패 잠금이 먼저다', () => {
    expect(selectEffectCard(seed({ boat: COOKING_UNLOCK_BOAT - 1 }), T0, 'unverified')).toMatchObject({ state: 'locked', lines: [UNVERIFIED_LOCK_TEXT] });
  });

  it('요리가 열리기 전이나 게스트라도 비약이나 오늘의 운세가 켜져 있으면 잠금 없이 활성 카드를 내고 슬롯 자리는 꺼져 있다', () => {
    const day = gameDayOf(T0);
    const card = selectEffectCard(
      seed({ boat: 0, potions: { 'luck-small': day }, fortune: { day, kind: 'fish', index: 5 } }), T0, 'guest',
    );
    expect(card).toEqual({
      state: 'active',
      items: [
        { id: 'lunch', kind: 'lunch', name: '도시락', on: false, ratio: 0 },
        { id: 'bait', kind: 'bait', name: '미끼', on: false, ratio: 0 },
        { id: 'potion', kind: 'potion', name: '작은 바다 영약', on: true, ratio: 1 },
        { id: 'fortune', kind: 'fortune', name: '만선 풍어운', on: true, ratio: 1 },
      ],
    });
  });

  it('요리가 열린 뒤 적용 중인 효과가 하나도 없으면 꺼진 네 자리를 담은 empty를 낸다', () => {
    expect(selectEffectCard(seed(), T0, 'account')).toEqual({ state: 'empty', items: OFF(SEATS) });
  });

  it('끝난 슬롯과 지난 날짜 비약·운세는 꺼진 자리가 된다', () => {
    const game = seed({
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(HOUR) }, bait: null },
      potions: { 'luck-small': '2026-11-11' },
      fortune: { day: '2026-11-11', kind: 'gold', index: 3 },
    });
    expect(selectEffectCard(game, at(HOUR), 'account')).toEqual({ state: 'empty', items: OFF(SEATS) });
  });

  it('자리는 항상 도시락, 미끼, 비약, 운세 순서이고 미끼 슬롯이 둘이면 남은 시간이 짧은 쪽을 보인다', () => {
    const day = gameDayOf(T0);
    const dual = seed({
      artifacts: ['sargasso-net'],
      slots: {
        lunch: { id: 'cook-lunch-bite', endsAt: at(HOUR) },
        bait: { id: 'cook-bait-rare', endsAt: at(2 * MIN) },
        bait2: { id: 'cook-bait-epic', endsAt: at(3 * MIN) },
      },
      potions: { 'luck-small': day },
      fortune: { day, kind: 'shadow', index: 3 },
    });
    const card = selectEffectCard(dual, T0, 'account');
    expect(card.items.map(i => i.id)).toEqual(SEATS);
    expect(card.items.every(i => i.on)).toBe(true);
    const bait = (c: typeof card) => c.items[1].name;
    const afterFirst = selectEffectCard(dual, at(2 * MIN), 'account');
    expect(afterFirst.items.map(i => i.id)).toEqual(SEATS);
    expect(bait(afterFirst)).not.toBe(bait(card));
  });

  it('미끼 자리는 두 슬롯이 모두 켜져 있으면 남은 시간이 더 짧은 슬롯을, 하나만 켜져 있으면 그 슬롯을 보인다', () => {
    const baitSeat = (slots: GameState['slots']) => selectEffectCard(seed({ artifacts: ['sargasso-net'], slots }), T0, 'account').items[1];
    const rare = { id: 'cook-bait-rare', endsAt: at(5 * MIN) };
    const epic = { id: 'cook-bait-epic', endsAt: at(2 * MIN) };
    expect(baitSeat({ lunch: null, bait: rare, bait2: epic }).name).toBe(activeSlot(seed({ slots: { lunch: null, bait: epic } }), 'bait', T0)!.label);
    expect(baitSeat({ lunch: null, bait: epic, bait2: rare }).name).toBe(activeSlot(seed({ slots: { lunch: null, bait: epic } }), 'bait', T0)!.label);
    expect(baitSeat({ lunch: null, bait: null, bait2: rare }).name).toBe(activeSlot(seed({ slots: { lunch: null, bait: rare } }), 'bait', T0)!.label);
    expect(baitSeat({ lunch: null, bait: { id: 'cook-bait-rare', endsAt: at(-1) }, bait2: epic }).name).toBe(activeSlot(seed({ slots: { lunch: null, bait: epic } }), 'bait', T0)!.label);
  });

  it('도시락과 미끼의 막대 비율은 남은 시간을 규칙의 전체 지속 시간으로 나눈 값이고 비약과 운세는 켜져 있으면 1이다', () => {
    const lunchMs = slotDurationMs(recipeById('cook-lunch-bite')!);
    const baitMs = slotDurationMs(recipeById('cook-bait-rare')!);
    const day = gameDayOf(T0);
    const card = selectEffectCard(seed({
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(lunchMs / 2) }, bait: { id: 'cook-bait-rare', endsAt: at(baitMs) } },
      potions: { 'luck-small': day }, fortune: { day, kind: 'fish', index: 5 },
    }), T0, 'account');
    expect(card.items.map(i => i.ratio)).toEqual([0.5, 1, 1, 1]);
  });

  it('남은 시간이 전체 지속 시간보다 길면 비율은 1로 자르고, 유물로 줄어든 미끼 지속을 전체로 쓴다', () => {
    const game = seed({
      artifacts: ['sargasso-net'],
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(100 * HOUR) }, bait: { id: 'cook-bait-rare', endsAt: at(slotDurationMs(recipeById('cook-bait-rare')!, seed({ artifacts: ['sargasso-net'] })) / 2) } },
    });
    const card = selectEffectCard(game, T0, 'account');
    expect(card.items.map(i => i.ratio)).toEqual([1, 0.5, 0, 0]);
  });
});

describe('적용 중인 효과 창 모델', () => {
  it('selectActiveEffectsView는 비어 있는 상태와 4종 적용 중인 효과(비약·운세 곱연산 배수 포함)를 구획별로 돌려준다', () => {
    expect(selectActiveEffectsView(seed(), T0)).toEqual({
      hasAny: false,
      lunch: [],
      bait: { slots: [], maxSlots: 1 },
      potions: [],
      fortune: null,
    });

    const day = gameDayOf(T0);
    const view = selectActiveEffectsView(seed({
      artifacts: ['sargasso-net'],
      slots: {
        lunch: { id: 'cook-lunch-bite', endsAt: at(HOUR + 42 * MIN) },
        bait: { id: 'cook-bait-rare', endsAt: at(2 * MIN) },
        bait2: { id: 'cook-bait-epic', endsAt: at(3 * MIN) },
      },
      potions: { 'luck-small': day },
      fortune: { day, kind: 'gold', index: 3 },
    }), T0);

    expect(view.hasAny).toBe(true);
    expect(view.lunch).toHaveLength(1);
    expect(view.lunch[0].durationText).toBe('1시간 42분 남음');
    expect(view.lunch[0].description).toContain('방치');
    expect(view.bait.maxSlots).toBe(2);
    expect(view.bait.slots).toHaveLength(2);
    expect(view.potions).toEqual([{
      id: 'potion:luck-small',
      title: { name: '작은 바다 영약', grade: 'special' },
      durationText: '하루 동안',
      stats: [{ label: '모든 행운 효과', value: '×1.05' }],
    }]);
    expect(view.fortune).toEqual({
      id: 'fortune',
      title: { name: '잔돈 재물운', grade: null },
      durationText: '하루 동안',
      stats: [{ label: '판매가', value: '×1.05' }],
    });

    const grandView = selectActiveEffectsView(seed({ fortune: { day, kind: 'grand-catch', index: 5 } }), T0);
    expect(grandView.fortune).toEqual({
      id: 'fortune',
      title: { name: '만선 대길', grade: null },
      durationText: '하루 동안',
      stats: [
        { label: '희귀 이상 출현 비중', value: '×1.10' },
        { label: '판매가', value: '×1.10' },
        { label: '네임드 조우 확률', value: '×1.10' },
      ],
    });
  });
});

describe('조건부 슬롯 갱신 주기(slotPollIntervalMs)', () => {
  it('1분 미만 활성 슬롯이 있으면 1초, 없으면 5초를 돌려준다', () => {
    expect(slotPollIntervalMs(seed(), T0)).toBe(DEFAULT_POLL_MS);
    expect(slotPollIntervalMs(seed({ slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(60_000) }, bait: null } }), T0)).toBe(DEFAULT_POLL_MS);
    expect(slotPollIntervalMs(seed({ slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(59_000) }, bait: null } }), T0)).toBe(SUB_MINUTE_POLL_MS);
    expect(slotPollIntervalMs(seed({ slots: { lunch: null, bait: { id: 'cook-bait-rare', endsAt: at(-1) }, bait2: { id: 'cook-bait-epic', endsAt: at(30_000) } } }), T0)).toBe(SUB_MINUTE_POLL_MS);
    expect(slotPollIntervalMs(seed({ slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(-1_000) }, bait: null } }), T0)).toBe(DEFAULT_POLL_MS);
  });
});

describe('효과 카드 툴팁 묶음과 접근성 이름', () => {
  const day = gameDayOf(T0);

  it('모두 꺼져 있으면 네 자리가 자리 순서대로 없음이고 켜는 방법 문장 없이 안내 한 줄만 둔다', () => {
    const d = selectEffectCardDetail(seed(), T0, 'account');
    expect(d.seats.map(s => [s.kind, s.on, s.offValue, s.entries.length])).toEqual([
      ['lunch', false, '없음', 0], ['bait', false, '없음', 0], ['potion', false, '없음', 0], ['fortune', false, '없음', 0],
    ]);
    expect(Object.keys(d.seats[0]).sort()).toEqual(['entries', 'kind', 'offValue', 'on', 'seatName']);
    expect(d.note).toBe('꺼진 자리는 가방에서 사용하면 켜져요.');
    expect(d.ariaLabel).toBe('적용 중인 효과. 도시락 없음. 미끼 없음. 비약 없음. 운세 없음. 꺼진 자리는 가방에서 사용하면 켜져요.');
  });

  it('네 자리가 모두 켜져 있으면 안내 한 줄이 없다', () => {
    const game = seed({
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(HOUR) }, bait: { id: 'cook-bait-rare', endsAt: at(HOUR) } },
      potions: { 'luck-small': day }, fortune: { day, kind: 'fish', index: 5 },
    });
    const d = selectEffectCardDetail(game, T0, 'account');
    expect(d.seats.every(s => s.on && s.offValue === null)).toBe(true);
    expect(d.note).toBeNull();
    expect(d.ariaLabel.endsWith('.')).toBe(true);
  });

  it('켜진 자리는 효과 창과 같은 이름, 남은 시간, 효과 줄을 갖는다', () => {
    const game = seed({
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(8 * HOUR + 12 * MIN) }, bait: null },
      potions: { 'luck-small': day }, fortune: { day, kind: 'fish', index: 5 },
    });
    const view = selectActiveEffectsView(game, T0);
    const d = selectEffectCardDetail(game, T0, 'account');
    expect(d.seats[0].entries).toEqual(view.lunch.map(e => expect.objectContaining({ title: e.title, durationText: e.durationText, stats: e.stats })));
    expect(d.seats[1].offValue).toBe('없음');
    expect(d.seats[2].entries[0]).toMatchObject({ durationText: '하루 동안' });
    expect(d.seats[3].entries[0]).toMatchObject({ durationText: '하루 동안' });
    const lunchLabel = activeSlot(game, 'lunch', T0)!.label;
    const stats = (kind: 'lunch' | 'potion' | 'fortune') => d.seats.find(x => x.kind === kind)!.entries.flatMap(e => e.stats)
      .map(st => ('text' in st ? st.text : `${st.label} ${st.value}`)).join(', ');
    const lunchNote = view.lunch[0].description;
    expect(d.ariaLabel).toBe([
      '적용 중인 효과.',
      `도시락 ${lunchLabel} 8시간 12분 남음. ${stats('lunch')}. ${lunchNote}`,
      '미끼 없음.',
      `비약 작은 바다 영약(특수) 하루 동안. ${stats('potion')}.`,
      `운세 만선 풍어운 하루 동안. ${stats('fortune')}.`,
      '꺼진 자리는 가방에서 사용하면 켜져요.',
    ].join(' '));
  });

  it('카드 툴팁 묶음의 줄 목록은 같은 입력의 효과 창 칸과 같고 설명 줄도 담고 접근성 이름에도 들어간다', () => {
    const game = seed({
      artifacts: ['sargasso-net'],
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(HOUR) }, bait: { id: 'cook-bait-rare', endsAt: at(5 * MIN) }, bait2: { id: 'cook-bait-epic', endsAt: at(2 * MIN) } },
      potions: { 'luck-small': day }, fortune: { day, kind: 'fish', index: 5 },
    });
    const view = selectActiveEffectsView(game, T0);
    const d = selectEffectCardDetail(game, T0, 'account');
    const modalEntries = [view.lunch, view.bait.slots, view.potions, view.fortune ? [view.fortune] : []];
    d.seats.forEach((seat, i) => {
      expect(seat.entries.map(e => e.lines)).toEqual(modalEntries[i].map(e => [...e.stats, ...(e.description ? [{ text: e.description }] : [])]));
    });
    const description = view.lunch[0].description!;
    expect(d.seats[0].entries[0].lines.at(-1)).toEqual({ text: description });
    expect(d.ariaLabel).toContain(description);
  });

  it('미끼가 둘이면 접근성 이름에 쉼표로 이어 두 항목을 적는다', () => {
    const game = seed({
      artifacts: ['sargasso-net'],
      slots: { lunch: null, bait: { id: 'cook-bait-rare', endsAt: at(5 * MIN) }, bait2: { id: 'cook-bait-epic', endsAt: at(2 * MIN) } },
    });
    const a = activeSlot(game, 'bait', T0)!.label;
    const b = activeSlot(game, 'bait2', T0)!.label;
    const d = selectEffectCardDetail(game, T0, 'account');
    expect(d.seats[1].entries).toHaveLength(2);
    expect(d.ariaLabel).toContain(`미끼 ${a} 5분 남음, ${b} 2분 남음. `);
  });

  it('안내 한 줄은 확인 실패, 요리 해금 전, 꺼진 자리 순으로 하나만 고른다', () => {
    const locked = seed({ boat: COOKING_UNLOCK_BOAT - 1, potions: { 'luck-small': day } });
    const cooking = '인도양 항로가 열리면 부엌에서 도시락과 미끼를 만들 수 있어요.';
    expect(selectEffectCardDetail(locked, T0, 'account').note).toBe(cooking);
    expect(selectEffectCardDetail(locked, T0, 'unverified').note).toBe(UNVERIFIED_LOCK_TEXT);
    const d = selectEffectCardDetail(locked, T0, 'account');
    expect(d.ariaLabel.endsWith(` ${cooking}`)).toBe(true);
    expect(d.ariaLabel.split(cooking)).toHaveLength(2);
    expect(selectEffectCardDetail(seed({ potions: { 'luck-small': day } }), T0, 'unverified').note).toBe(UNVERIFIED_LOCK_TEXT);
  });
});

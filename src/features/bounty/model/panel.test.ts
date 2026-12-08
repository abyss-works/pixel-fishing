import { describe, expect, it } from 'vitest';
import { BOUNTY_DAILY_CAP, BOUNTY_NAMED_DAILY_CAP } from '../../../game/rules/balance';
import { BOUNTIES, bountyById, dailyQuestFor, offeredQuestsFor } from '../../../game/content/bounties';
import { LICENSE_GRADES, newState, zoneDexMissing } from '../../../game/rules/logic';
import { NAMED_ONE_AT_A_TIME_NOTICE, clearsLeft, clearsStatus, questLabel, selectBountyPanelData, selectNamedBountyCardData } from './panel';

const clears = (general: number, named = 0) => ({ general, named });

describe('의뢰 화면 데이터', () => {
  it('오늘의 의뢰·남은 클리어 수·진행도·도전권 잔여를 한 번에 계산한다', () => {
    const game = newState();
    const day = '2026-10-13';
    const uid = 'player-1';
    const quest = dailyQuestFor('pacific', 'easy', uid, day)!;
    const namedQuest = offeredQuestsFor('pacific', 'named', uid, day)[0];
    const snapshot = {
      clearsToday: clears(1, 1),
      progress: [{ questId: quest.id, progress: 3 }],
      tickets: [{ questId: namedQuest.id, issuedAt: '2026-10-13T00:00:00.000Z' }],
    };

    const data = selectBountyPanelData({
      game, port: 'harbor', uid, day,
      nowMs: Date.parse('2026-10-13T00:01:00.000Z'), snapshot,
    });

    expect(data.offers.easy?.id).toBe(quest.id);
    expect(BOUNTY_DAILY_CAP).toBe(1); // 일반 의뢰 하루 1회
    expect(data.leftAll).toBe(0);
    expect(data.leftNamed).toBe(0);
    expect(data.progressOf(quest.id)).toBe(3);
    expect(data.namedOffers[0].ticketMins).toBeGreaterThan(0);
  });

  it('수주한 의뢰는 진행도가 0이어도 진행 중이다 — 진행 행이 수주의 표시다', () => {
    const game = newState();
    const day = '2026-10-13';
    const uid = 'player-1';
    const quest = dailyQuestFor('pacific', 'easy', uid, day)!;
    const other = dailyQuestFor('pacific', 'normal', uid, day)!;
    const data = selectBountyPanelData({
      game, port: 'harbor', uid, day, nowMs: Date.parse('2026-10-13T00:01:00.000Z'),
      snapshot: { clearsToday: clears(0), progress: [{ questId: quest.id, progress: 0 }], tickets: [] },
    });
    expect(data.isAccepted(quest.id)).toBe(true);
    expect(data.progressOf(quest.id)).toBe(0);
    expect(data.canAbandon(quest.id)).toBe(true);
    expect(data.isAccepted(other.id)).toBe(false);
    expect(data.canAbandon(other.id)).toBe(false);
  });

  it('목표를 채운 의뢰는 수주 중이어도 포기할 수 없다', () => {
    const game = newState();
    const day = '2026-10-13';
    const uid = 'player-1';
    const quest = dailyQuestFor('pacific', 'easy', uid, day)!;
    const namedQuest = offeredQuestsFor('pacific', 'named', uid, day)[0];
    const data = selectBountyPanelData({
      game, port: 'harbor', uid, day, nowMs: Date.parse('2026-10-13T00:01:00.000Z'),
      snapshot: {
        clearsToday: clears(0),
        progress: [{ questId: quest.id, progress: quest.count }, { questId: namedQuest.id, progress: namedQuest.count }],
        tickets: [{ questId: namedQuest.id, issuedAt: '2026-10-13T00:00:00.000Z' }],
      },
    });
    expect(data.canAbandon(quest.id)).toBe(false);
    expect(data.canAbandon(namedQuest.id)).toBe(false);
    expect(data.namedOffers[0].canAbandon).toBe(false);
    expect(data.namedOffers[0].hasTicket).toBe(true);
  });

  it('네임드 카드의 나타나는 곳은 최상위 구역과 출현 해역을 통일된 형식으로 낸다', () => {
    const game = newState();
    const megalodon = bountyById('pacific-named-megalodon')!;
    const jasconius = bountyById('southatlantic-named-jasconius')!;
    expect(selectNamedBountyCardData(game, megalodon, 0)).toMatchObject({
      zoneName: '태평양',
      haunt: '태평양 전체',
    });
    expect(selectNamedBountyCardData(game, jasconius, 0)).toMatchObject({
      zoneName: '남대서양',
      haunt: '남대서양 (세인트헬레나)',
    });
  });

  it('네임드 카드의 발견 공개와 완료 여부를 계산한다', () => {
    const game = newState();
    const quest = BOUNTIES.find(row => row.difficulty === 'named')!;
    const hidden = selectNamedBountyCardData(game, quest, quest.count);
    game.dex[quest.targetFish!] = { normal: { count: 1, maxSize: 10, first: null } };
    const found = selectNamedBountyCardData(game, quest, quest.count);

    expect(hidden).toMatchObject({ found: false, done: true });
    expect(found).toMatchObject({ found: true, done: true });
    expect(found.name).toBeTruthy();
  });
});

describe('의뢰 이름 — 토스트·안내에 쓰는 사람이 읽는 이름', () => {
  it('일반 의뢰는 구역 · 난이도, 네임드는 구역 · 네임드 토벌이다 — 내부 id를 보이지 않는다', () => {
    expect(questLabel(bountyById('pacific-easy-common')!)).toBe('태평양 쉬움 의뢰');
    expect(questLabel(bountyById('pacific-hard-legendary')!)).toBe('태평양 어려움 의뢰');
    const named = BOUNTIES.find(q => q.difficulty === 'named' && q.zone === 'madagascar')!;
    expect(questLabel(named)).toBe('마다가스카르 네임드 토벌');
    expect(questLabel({ zone: 'unknown-zone' as never, difficulty: 'easy' })).toBe('알 수 없는 구역 쉬움 의뢰');
    expect(selectNamedBountyCardData(newState(), { ...named, zone: 'unknown-zone' as never }, 0).zoneName).toBe('알 수 없는 구역');
  });
});

describe('오늘 남은 클리어 횟수', () => {
  it('일반 의뢰와 네임드 토벌을 따로 센다', () => {
    const snapshot = { clearsToday: clears(1, 0), progress: [], tickets: [] };
    expect(clearsLeft(newState(), snapshot)).toEqual({
      general: BOUNTY_DAILY_CAP - 1, named: BOUNTY_NAMED_DAILY_CAP,
    });
  });

  it('수주만으로는 줄지 않는다 — 진행 중인 의뢰가 있어도 클리어가 0이면 한도가 그대로다', () => {
    const snapshot = { clearsToday: clears(0), progress: [{ questId: 'pacific-easy-common', progress: 3 }], tickets: [] };
    expect(clearsLeft(newState(), snapshot)).toEqual({ general: BOUNTY_DAILY_CAP, named: BOUNTY_NAMED_DAILY_CAP });
  });

  it('한도를 넘겨 기록돼도 음수로 보이지 않는다', () => {
    expect(clearsLeft(newState(), { clearsToday: clears(5, 5), progress: [], tickets: [] })).toEqual({ general: 0, named: 0 });
  });

  it('스냅샷이 없으면(불러오는 중·오프라인) null — 0으로 보이지 않게', () => {
    expect(clearsLeft(newState(), null)).toBeNull();
  });
});

describe('의뢰판의 수주 가능 여부와 안내', () => {
  const game = newState();
  const day = '2026-10-13';
  const uid = 'player-1';
  const nowMs = Date.parse('2026-10-13T00:01:00.000Z');
  const data = (snapshot: Parameters<typeof selectBountyPanelData>[0]['snapshot'], port: 'harbor' | 'manila' = 'harbor') =>
    selectBountyPanelData({ game, port, uid, day, nowMs, snapshot });
  const snap = (over: Partial<NonNullable<Parameters<typeof data>[0]>> = {}) =>
    ({ clearsToday: clears(0), progress: [], tickets: [], ...over });

  it('클리어 0이고 진행 중인 의뢰가 없으면 두 갈래 모두 수주할 수 있고 안내가 없다', () => {
    const d = data(snap());
    expect(d.canTake).toBe(true);
    expect(d.canTakeNamed).toBe(true);
    expect(d.notice).toEqual({ general: null, named: null });
  });

  it('스냅샷이 없으면 수주할 수 없고 안내도 없다', () => {
    const d = data(null);
    expect(d.canTake).toBe(false);
    expect(d.canTakeNamed).toBe(false);
    expect(d.notice).toEqual({ general: null, named: null });
  });

  it('일반 의뢰를 오늘 클리어했으면 일반만 막히고 새벽 6시를 안내한다', () => {
    const d = data(snap({ clearsToday: clears(1, 0) }));
    expect(d.canTake).toBe(false);
    expect(d.canTakeNamed).toBe(true);
    expect(d.notice.general).toBe('오늘 일반 의뢰는 이미 마쳤어요. 새벽 6시가 지나면 다시 수주할 수 있어요.');
    expect(d.notice.named).toBeNull();
  });

  it('네임드 토벌을 오늘 클리어했으면 네임드만 막힌다', () => {
    const d = data(snap({ clearsToday: clears(0, 1) }));
    expect(d.canTake).toBe(true);
    expect(d.canTakeNamed).toBe(false);
    expect(d.notice.named).toBe('오늘 네임드 토벌은 이미 마쳤어요. 새벽 6시가 지나면 다시 수주할 수 있어요.');
  });

  it('일반 의뢰가 진행 중이면 이 구역의 다른 난이도도 막히고, 한 번에 하나만 수주한다고 안내한다', () => {
    const held = dailyQuestFor('pacific', 'easy', uid, day)!;
    const d = data(snap({ progress: [{ questId: held.id, progress: 2 }] }));
    expect(d.canTake).toBe(false);
    expect(d.canTakeNamed).toBe(true);
    expect(d.offers.easy?.id).toBe(held.id);
    expect(d.isAccepted(held.id)).toBe(true);
    expect(d.notice.general).toBe('일반 의뢰는 한 번에 하나만 수주할 수 있어요.\n진행 중인 의뢰를 먼저 마쳐 주세요.');
  });

  it('같은 구역의 네임드 하나를 수주 중이면 네임드 수주가 막히고 한 번에 하나만 수주한다고 안내한다', () => {
    const [adamastor] = offeredQuestsFor('southatlantic', 'named', uid, day);
    const d = selectBountyPanelData({
      game, port: 'walvisbay', uid, day, nowMs, snapshot: snap({ progress: [{ questId: adamastor.id, progress: 0 }] }),
    });
    expect(d.namedOffers.map(o => o.quest.id)).toContain('southatlantic-named-jasconius');
    expect(d.canTakeNamed).toBe(false);
    expect(d.isAccepted(adamastor.id)).toBe(true);
    expect(d.notice.named).toBe(NAMED_ONE_AT_A_TIME_NOTICE);
    expect(d.notice.general).toBeNull();
  });

  it('진행 중인 일반 의뢰가 오늘의 의뢰와 달라도(날이 바뀐 뒤) 그 칸에 그대로 보인다 — 마친 의뢰를 받을 수 있어야 한다', () => {
    const today = dailyQuestFor('pacific', 'normal', uid, day)!;
    const old = BOUNTIES.find(q => q.zone === 'pacific' && q.difficulty === 'normal' && q.id !== today.id)!;
    const d = data(snap({ progress: [{ questId: old.id, progress: old.count }] }));
    expect(d.offers.normal?.id).toBe(old.id);
    expect(d.progressOf(old.id)).toBe(old.count);
  });

  it('다른 구역에서 수주한 일반 의뢰가 진행 중이면 막히고 이유를 안내한다', () => {
    const held = dailyQuestFor('seasia', 'hard', uid, day)!;
    const d = data(snap({ progress: [{ questId: held.id, progress: 0 }] }), 'harbor');
    expect(d.canTake).toBe(false);
    expect(d.notice.general).toBe('동남아에서 수주한 일반 의뢰가 있어요.\n그 구역의 수배판에서 먼저 마쳐 주세요.');
    expect(d.offers.hard?.zone).toBe('pacific');
  });

  it('다른 구역에서 수주한 네임드 토벌이 진행 중이면 막히고 이유를 안내한다', () => {
    const held = offeredQuestsFor('seasia', 'named', uid, day)[0];
    const d = data(snap({ progress: [{ questId: held.id, progress: 0 }] }), 'harbor');
    expect(d.canTakeNamed).toBe(false);
    expect(d.notice.named).toBe('동남아에서 수주한 네임드 토벌이 있어요.\n그 구역의 수배판에서 먼저 마쳐 주세요.');
  });

  it('한도와 진행 중이 함께 걸리면 한도 안내가 먼저다', () => {
    const held = dailyQuestFor('seasia', 'hard', uid, day)!;
    const d = data(snap({ clearsToday: clears(1, 0), progress: [{ questId: held.id, progress: 0 }] }));
    expect(d.notice.general).toContain('이미 마쳤어요');
  });
});

describe('오늘 클리어 현황(남은 횟수와 한도)', () => {
  it('남은 횟수와 한도를 한 번에 낸다 - 한도는 규칙이 정한 값이다', () => {
    const status = clearsStatus(newState(), { clearsToday: clears(1, 0), progress: [], tickets: [] });
    expect(status.caps).toEqual({ general: BOUNTY_DAILY_CAP, named: BOUNTY_NAMED_DAILY_CAP });
    expect(status.left).toEqual({ general: BOUNTY_DAILY_CAP - 1, named: BOUNTY_NAMED_DAILY_CAP });
  });

  it('스냅샷이 없으면 남은 횟수는 null이고 한도는 그대로다', () => {
    const status = clearsStatus(newState(), null);
    expect(status.left).toBeNull();
    expect(status.caps).toEqual({ general: BOUNTY_DAILY_CAP, named: BOUNTY_NAMED_DAILY_CAP });
  });
});

describe('마미 와타의 거울이 넓히는 네임드 토벌 한도', () => {
  const mirror = { ...newState(), artifacts: ['mami-wata-mirror'] };
  const done = { clearsToday: clears(0, BOUNTY_NAMED_DAILY_CAP), progress: [], tickets: [] };

  it('거울이 있으면 네임드 한도가 1 늘고 일반 의뢰 한도는 그대로다', () => {
    const status = clearsStatus(mirror, done);
    expect(status.caps).toEqual({ general: BOUNTY_DAILY_CAP, named: BOUNTY_NAMED_DAILY_CAP + 1 });
    expect(status.left).toEqual({ general: BOUNTY_DAILY_CAP, named: 1 });
  });

  it('거울이 없으면 같은 기록에서 네임드 남은 횟수가 0이다', () => {
    expect(clearsStatus(newState(), done).left).toEqual({ general: BOUNTY_DAILY_CAP, named: 0 });
  });

  it('의뢰판 데이터의 남은 횟수와 수주 가능 여부, 한도가 거울을 따른다', () => {
    const data = selectBountyPanelData({
      game: mirror, port: 'harbor', uid: 'p', day: '2026-10-13', nowMs: Date.parse('2026-10-13T00:01:00.000Z'), snapshot: done,
    });
    expect(data.leftNamed).toBe(1);
    expect(data.namedDailyCap).toBe(BOUNTY_NAMED_DAILY_CAP + 1);
    expect(data.canTakeNamed).toBe(true);
    expect(data.notice.named).toBeNull();
  });

  it('네임드 보상은 거울이 있으면 30% 줄어든 값으로 낸다', () => {
    const base = selectBountyPanelData({
      game: newState(), port: 'harbor', uid: 'p', day: '2026-10-13', nowMs: 0, snapshot: null,
    });
    const cut = selectBountyPanelData({
      game: mirror, port: 'harbor', uid: 'p', day: '2026-10-13', nowMs: 0, snapshot: null,
    });
    const reward = base.namedOffers[0].quest.reward;
    expect(base.namedOffers[0].reward).toEqual({ base: reward, mods: [], value: reward });
    expect(cut.namedOffers[0].reward.value).toBe(Math.floor(reward * 0.7));
    expect(cut.namedOffers[0].reward.base).toBe(reward);
    expect(cut.namedOffers[0].reward.mods).toEqual([
      expect.objectContaining({ label: '마미 와타의 거울', delta: cut.namedOffers[0].reward.value - reward }),
    ]);
  });
});

describe('네임드가 둘인 구역의 의뢰판', () => {
  const input = { game: newState(), port: 'walvisbay' as const, uid: 'p', day: '2026-10-13', nowMs: 0, snapshot: null };

  it('남대서양은 네임드 항목 둘을 모두 내고 항목마다 유물이 짝지어진다', () => {
    const data = selectBountyPanelData(input);
    expect(data.namedOffers.map(o => o.quest.targetFish)).toEqual(['adamastor', 'jasconius']);
    expect(data.namedOffers.map(o => o.relic?.namedId)).toEqual(['adamastor', 'jasconius']);
    expect(data.namedOffers[1].relic?.id).toBe('outer-isle-sinker');
  });

  it('유물 탭은 구역의 유물을 모두 낸다', () => {
    const data = selectBountyPanelData(input);
    expect(data.relics.map(r => r.artifact.namedId)).toEqual(['adamastor', 'jasconius']);
  });

  it('네임드가 하나인 구역은 항목이 하나다', () => {
    const data = selectBountyPanelData({ ...input, port: 'harbor' });
    expect(data.namedOffers).toHaveLength(1);
    expect(data.relics).toHaveLength(1);
  });

  it('항목마다 도전권 잔여를 따로 낸다', () => {
    const data = selectBountyPanelData({
      ...input, nowMs: Date.parse('2026-10-13T00:01:00.000Z'),
      snapshot: { clearsToday: clears(0), progress: [], tickets: [{ questId: 'southatlantic-named-jasconius', issuedAt: '2026-10-13T00:00:00.000Z' }] },
    });
    expect(data.namedOffers[0].ticketMins).toBeNull();
    expect(data.namedOffers[1].ticketMins).toBeGreaterThan(0);
  });
});

describe('수배판 해금 조건', () => {
  const input = (game: ReturnType<typeof newState>) => ({
    game, port: 'harbor' as const, uid: 'p', day: '2026-10-13', nowMs: 0, snapshot: null,
  });

  it('빈 도감이어도 일반 의뢰(basicOpen)는 조건 없이 즉시 개방된다', () => {
    const data = selectBountyPanelData(input(newState()));
    expect(data.basicConds).toEqual([]);
    expect(data.basicOpen).toBe(true);
  });

  it('네임드 토벌(namedOpen)은 전설 없이 일반·희귀·영웅 도감만으로 열리고, 하나라도 빠지면 잠긴다', () => {
    const empty = selectBountyPanelData(input(newState()));
    const required = zoneDexMissing(newState(), 'pacific', LICENSE_GRADES.named);
    expect(empty.namedOpen).toBe(false);
    expect(empty.namedConds).toEqual([
      { key: 'dex', label: `태평양 전설을 뺀 모든 어종 모으기 (남은 ${required.length}종)`, ok: false },
    ]);

    const rec = { count: 1, maxSize: null, first: null };
    const dexWithoutEpic = Object.fromEntries(
      required.filter(id => id !== 'oarfish').map(id => [id, { normal: rec }]),
    );
    const missingEpic = selectBountyPanelData(input({ ...newState(), dex: dexWithoutEpic }));
    expect(missingEpic.namedOpen).toBe(false);
    expect(missingEpic.namedConds).toEqual([
      { key: 'dex', label: '태평양 전설을 뺀 모든 어종 모으기 (남은 1종)', ok: false },
    ]);

    const fullNonLegendaryDex = Object.fromEntries(required.map(id => [id, { normal: rec }]));
    const opened = selectBountyPanelData(input({ ...newState(), dex: fullNonLegendaryDex }));
    expect(opened.namedOpen).toBe(true);
    expect(opened.namedConds).toEqual([
      { key: 'dex', label: '태평양 전설을 뺀 모든 어종 모으기', ok: true },
    ]);
  });
});

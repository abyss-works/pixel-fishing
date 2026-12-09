// 라이브 이벤트 저장 모듈(live_events·event_trio_progress·event_championship_scores·event_draws) DB 테스트.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT1_TRIO_TARGETS, EVENT_FISH, EVENT_HAT_IDS } from '../../src/game/content/eventFish.js';
import { fortuneScoreOf } from '../../src/game/rules/fortune.js';
import { createDatabase } from '../_db/client.js';
import type { Database } from '../_db/client.js';
import { captureRealClock, seedUser, startActionEnv, testUid } from '../_dbTest/actionHarness.js';
import type { ActionEnv } from '../_dbTest/actionHarness.js';
import { COMMIT_GUARD, commitAction } from './commit.js';
import { versionUpdate } from './save.js';
import { newState } from '../../src/game/rules/logic.js';
import {
  createAdminEvent,
  deleteAdminEvent,
  deleteUserEventRows,
  devManageEvent,
  endAdminEventNow,
  listAdminEvents,
  listEventDraws,
  listVisibleLiveEvents,
  loadAdminEventDraws,
  loadEventsSnapshot,
  revealEventResult,
  settleChampionshipFragment,
  updateAdminEvent,
  upsertChampionshipCatchFragment,
  upsertTrioProgressFragment,
} from './events.js';

const NOW = '2030-03-06T05:00:00.000Z'; // KST 2030-03-06 14:00
let env: ActionEnv;
let database: Database;
let nextUid = 2201;

beforeAll(async () => {
  env = await startActionEnv();
  database = createDatabase({ connectionString: env.db.url, max: 4 });
});
afterAll(async () => {
  await database?.pool.end();
  await env?.stop();
});
beforeEach(() => {
  captureRealClock(() => performance.timeOrigin + performance.now());
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  return () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  };
});

const seedMember = (nickname: string, look = { shirt: 0, pants: 0, outfit: 'base', hat: null as string | null, costume: null as string | null, boatSkin: null as string | null }) =>
  seedUser(env.client, {
    uid: testUid(nextUid++),
    email: `events-data-${nextUid}@example.test`,
    nickname,
    state: { look },
  });

describe('live_events CRUD 및 진행·순위·추첨', () => {
  it('이벤트 생성·수정·조기종료·삭제와 트리오 진행·추첨·우편 발송·계정 삭제를 수행한다', async () => {
    const u1 = await seedMember('트리오일등');
    const u2 = await seedMember('트리오이등');

    const created = await createAdminEvent(database.db, {
      id: 'trio-s1',
      kind: 'trio',
      title: '삼총사를 낚아라',
      description: '세 마리 낚기',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: '2030-03-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    expect(created).not.toBe('duplicate');

    const updated = await updateAdminEvent(database.db, {
      id: 'trio-s1',
      title: '삼총사를 낚아라 시즌1',
      description: '설명 수정',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: '2030-03-11T00:00:00.000Z',
      active: true,
      config: {},
    });
    expect(typeof updated === 'object' && updated !== null ? updated.title : null).toBe('삼총사를 낚아라 시즌1');

    // u1이 3종 모두 포획
    const targets = EVENT1_TRIO_TARGETS;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const v = i + 2;
      const committed = await commitAction(
        database.db,
        versionUpdate(u1, { ...newState(), version: v } as never, v, NOW),
        [upsertTrioProgressFragment(COMMIT_GUARD, u1, 'trio-s1', targets, t.fishId, t.form, NOW)],
      );
      expect(committed).toBe(true);
    }
    // u2는 1종만 포획 (추첨 대상 제외)
    await commitAction(
      database.db,
      versionUpdate(u2, newState(), 2, NOW),
      [upsertTrioProgressFragment(COMMIT_GUARD, u2, 'trio-s1', targets, targets[0].fishId, 'normal', NOW)],
    );

    const ended = await endAdminEventNow(database.db, 'trio-s1', new Date(NOW));
    expect(ended?.endsAt).toBe(NOW);

    // 개봉 0건 종료 상태에서 drawPool 설정 후 완주자 직접 개봉 (자동 우편 미발송)
    const withPool = await updateAdminEvent(database.db, {
      id: 'trio-s1',
      title: '삼총사를 낚아라 시즌1',
      description: '설명 수정',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: NOW,
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    expect(typeof withPool === 'object' && withPool !== null).toBe(true);

    const revealU1 = await revealEventResult(database.db, u1, false, 'trio-s1', NOW);
    expect(revealU1).toMatchObject({
      ok: true,
      notifyMail: false,
      reveal: {
        outcome: 'won',
        rank: null,
        mailId: null,
        reward: { kind: 'none', id: null, qty: 0, gold: 0 },
      },
    });
    const autoMailCount = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.mails where user_id = $1`,
      [u1],
    );
    expect(autoMailCount.rows[0].n).toBe(0);

    // 미완주자 u2는 개봉 거부
    expect(await revealEventResult(database.db, u2, false, 'trio-s1', NOW)).toEqual({
      ok: false,
      reason: 'not-eligible',
    });

    // 당첨자에게만 본인 보상 정보가 노출되고 타인 당첨자 명단(winners)은 비공개다
    const winnerSnap = await loadEventsSnapshot(database.db, u1, false, NOW);
    expect(winnerSnap.trioById['trio-s1']).toMatchObject({
      eventId: 'trio-s1',
      won: true,
      myDrawReward: { kind: 'none', id: null, qty: 0, gold: 0 },
      winners: [],
      resultReady: true,
      canReveal: false,
      legacyPreDrawn: false,
    });
    expect(winnerSnap.trioById['trio-s1']?.slots.every(s => s.completed)).toBe(true);

    const nonWinnerSnap = await loadEventsSnapshot(database.db, u2, false, NOW);
    expect(nonWinnerSnap.trioById['trio-s1']).toMatchObject({
      eventId: 'trio-s1',
      won: false,
      myDrawReward: null,
      winners: [],
      canReveal: false,
    });

    const drawsList = await listEventDraws(database.db, 'trio-s1');
    expect(drawsList).toHaveLength(1);

    await deleteUserEventRows(database.db, u1);
    expect(await listEventDraws(database.db, 'trio-s1')).toHaveLength(0);
    const leftReveals = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.event_reveals where user_id = $1`,
      [u1],
    );
    expect(leftReveals.rows[0].n).toBe(0);

    const list = await listAdminEvents(database.db);
    expect(list.some(e => e.id === 'trio-s1')).toBe(true);
    expect(await deleteAdminEvent(database.db, 'trio-s1')).toBe(true);
    expect(await deleteAdminEvent(database.db, 'trio-s1')).toBe(false);
  });

  it('챔피언십 순위(동점 선도달 우선)·look·정산 불변성과 행운왕 동점(총점→출석일→도달시각)을 검증한다', async () => {
    const lookA = { shirt: 2, pants: 7, outfit: 'vest', hat: 'cap-red', costume: null, boatSkin: null };
    const lookB = { shirt: 4, pants: 2, outfit: 'coat', hat: null, costume: null, boatSkin: null };
    const a = await seedMember('선수A', lookA);
    const b = await seedMember('선수B', lookB);

    await createAdminEvent(database.db, {
      id: 'champ-1',
      kind: 'championship',
      title: '강태공 선수권',
      description: '대회',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: '2030-03-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await createAdminEvent(database.db, {
      id: 'luck-1',
      kind: 'draw',
      title: '천하제일 행운왕',
      description: '운세왕',
      startsAt: '2030-03-04T21:00:00.000Z', // KST 2030-03-05 06:00 (gameDay 2030-03-05)
      endsAt: '2030-03-06T21:00:00.000Z',   // KST 2030-03-07 06:00 (gameDay 2030-03-05..06)
      active: true,
      config: {},
    });

    const t1 = '2030-03-06T01:00:00.000Z';
    const t2 = '2030-03-06T02:00:00.000Z';
    const t3 = '2030-03-06T03:00:00.000Z';
    await commitAction(database.db, versionUpdate(b, { ...newState(), look: lookB }, 2, t1), [
      upsertChampionshipCatchFragment(COMMIT_GUARD, b, 'champ-1', {
        fishId: EVENT_FISH[0].id, form: 'normal', score: 100, pendingGold: 90, pendingFame: 40, hatsToGrant: [],
      }, t1),
    ]);
    await commitAction(database.db, versionUpdate(a, { ...newState(), look: lookA }, 2, t2), [
      upsertChampionshipCatchFragment(COMMIT_GUARD, a, 'champ-1', {
        fishId: EVENT_FISH[0].id, form: 'normal', score: 100, pendingGold: 90, pendingFame: 40, hatsToGrant: [EVENT_HAT_IDS.normal],
      }, t2),
    ]);
    // b가 정산해도 updated_at(도달 시각)과 score가 보존되므로 동점 시 b가 1위를 유지한다
    await commitAction(database.db, versionUpdate(b, { ...newState(), look: lookB, gold: 90, fame: 40 }, 3, t3), [
      settleChampionshipFragment(COMMIT_GUARD, b, 'champ-1', t3),
    ]);

    // 행운왕: a는 2일 출석(81+90=171), b는 2일 출석(81+90=171, b가 더 이른 created_at), legacy null score 테스트 포함
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-03-05', 'fish', 3, 81, '2030-03-05T05:00:00Z'),
       ($1, '2030-03-06', 'shadow', 3, 90, '2030-03-06T06:00:00Z'),
       ($2, '2030-03-05', 'fish', 3, null, '2030-03-05T05:00:00Z'),
       ($2, '2030-03-06', 'energy', 5, 95, '2030-03-06T05:00:00Z')`,
      [a, b],
    );

    const snapA = await loadEventsSnapshot(database.db, a, false, NOW);
    expect(snapA.championshipById['champ-1']).toMatchObject({
      eventId: 'champ-1',
      score: 100,
      pendingGold: 90,
      pendingFame: 40,
      hatsGranted: [EVENT_HAT_IDS.normal],
      rank: 2,
      participantCount: 2,
    });
    expect(snapA.championshipById['champ-1']?.top.map(r => ({ nickname: r.nickname, rank: r.rank, look: r.look }))).toEqual([
      { nickname: '선수B', rank: 1, look: lookB },
      { nickname: '선수A', rank: 2, look: lookA },
    ]);

    const legacyScoreB = fortuneScoreOf({ day: '2030-03-05', kind: 'fish', index: 3 });
    const snapB = await loadEventsSnapshot(database.db, b, false, NOW);
    expect(snapB.drawById['luck-1']).toMatchObject({
      eventId: 'luck-1',
      totalScore: legacyScoreB + 95,
      attendedDays: 2,
      won: false,
      myDrawReward: null,
    });
    expect(snapB.drawById['luck-1']?.days).toEqual([
      { day: '2030-03-05', kind: 'fish', index: 3, score: legacyScoreB },
      { day: '2030-03-06', kind: 'energy', index: 5, score: 95 },
    ]);
    expect(snapB.drawById['luck-1']?.top[0]).toMatchObject({ userId: b, rank: 1, score: legacyScoreB + 95 });
    expect(snapB.drawById['luck-1']?.rank).toBe(1);
  });

  it('행운왕 단독 1위 확정형은 op: reveal을 거부하고 스냅샷·관리자 podiumWinners에 즉시 확정 반환한다', async () => {
    const first = await seedMember('단독일등');
    const secondA = await seedMember('공동이등A');
    const secondB = await seedMember('공동이등B');

    await createAdminEvent(database.db, {
      id: 'luck-tie-2',
      kind: 'draw',
      title: '행운왕 단독 1위 테스트',
      description: '단독 1위 확정',
      startsAt: '2030-03-07T21:00:00.000Z',
      endsAt: '2030-03-09T21:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });

    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-03-08', 'fish', 5, 100, '2030-03-08T05:00:00Z'),
       ($1, '2030-03-09', 'fish', 5, 100, '2030-03-09T05:00:00Z'),
       ($2, '2030-03-08', 'fish', 3, 90, '2030-03-08T05:00:00Z'),
       ($2, '2030-03-09', 'fish', 3, 90, '2030-03-09T05:00:00Z'),
       ($3, '2030-03-08', 'fish', 3, 90, '2030-03-08T05:01:00Z'),
       ($3, '2030-03-09', 'fish', 3, 90, '2030-03-09T05:01:00Z')`,
      [first, secondA, secondB],
    );

    const afterEnd = '2030-03-10T00:00:00.000Z';
    expect(await revealEventResult(database.db, first, false, 'luck-tie-2', afterEnd)).toEqual({
      ok: false,
      reason: 'not-eligible',
    });
    expect(await revealEventResult(database.db, secondA, false, 'luck-tie-2', afterEnd)).toEqual({
      ok: false,
      reason: 'not-eligible',
    });

    const firstSnap = await loadEventsSnapshot(database.db, first, false, afterEnd);
    expect(firstSnap.drawById['luck-tie-2']).toMatchObject({
      resultReady: true,
      canReveal: false,
      won: true,
      rank: 1,
      tieCount: 1,
    });
    const secondSnap = await loadEventsSnapshot(database.db, secondA, false, afterEnd);
    expect(secondSnap.drawById['luck-tie-2']).toMatchObject({
      resultReady: true,
      canReveal: false,
      won: false,
      rank: 2,
      tieCount: 1,
    });

    const adminDraws = await loadAdminEventDraws(database.db, 'luck-tie-2', afterEnd);
    expect(adminDraws).toMatchObject({
      isTieDraw: false,
      tieCount: 1,
      draws: [],
      podiumWinners: [
        { rank: 1, userId: first, nickname: '단독일등', score: 200, attendedDays: 2 },
        { rank: 2, userId: secondA, nickname: '공동이등A', score: 180, attendedDays: 2 },
        { rank: 3, userId: secondB, nickname: '공동이등B', score: 180, attendedDays: 2 },
      ],
    });
  });

  it('행운왕 점괘판 날짜별 보드는 그날 순위 상위 10명과 10명 밖 내 줄·예정일을 나눠 담는다', async () => {
    const boardNow = '2030-05-01T05:00:00.000Z'; // KST 2030-05-01 14:00 (gameDay 2030-05-01)
    const members: string[] = [];
    for (let i = 0; i < 11; i++) members.push(await seedMember(`보드${i + 1}`));
    const absent = await seedMember('보드미출석');

    await createAdminEvent(database.db, {
      id: 'luck-board-1',
      kind: 'draw',
      title: '점괘판 보드',
      description: '날짜별 순위',
      startsAt: '2030-04-29T21:00:00.000Z', // gameDay 2030-04-30
      endsAt: '2030-05-04T21:00:00.000Z',   // gameDay 2030-04-30..05-04
      active: true,
      config: {},
    });

    // 04-30 한 날에 11명이 100..90점으로 기록하고, 보드미출석은 기록이 없다
    const values = members
      .map((_, i) => `($${i + 1}, '2030-04-30', 'fish', 3, ${100 - i}, '2030-04-30T05:00:00Z')`)
      .join(',');
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values ${values}`,
      members,
    );

    const firstSnap = await loadEventsSnapshot(database.db, members[0], false, boardNow);
    const boards = firstSnap.drawById['luck-board-1']!.dayBoards;
    expect(boards.map(b => b.day)).toEqual(['2030-04-30', '2030-05-01', '2030-05-02', '2030-05-03', '2030-05-04']);

    const board = boards[0];
    expect(board.attendedCount).toBe(11);
    expect(board.upcoming).toBe(false);
    expect(board.rows).toHaveLength(10);
    expect(board.rows[0]).toMatchObject({ rank: 1, userId: members[0], nickname: '보드1', score: 100, me: true, kind: 'fish', index: 3 });
    expect(board.rows[0].look).toMatchObject({ shirt: 0, pants: 0, outfit: 'base', hat: null });
    expect(board.rows.some(r => r.userId === members[10])).toBe(false);
    expect(board.my).toBeNull();

    const lastSnap = await loadEventsSnapshot(database.db, members[10], false, boardNow);
    const lastBoard = lastSnap.drawById['luck-board-1']!.dayBoards[0];
    expect(lastBoard.rows).toHaveLength(10);
    expect(lastBoard.rows.some(r => r.me)).toBe(false);
    expect(lastBoard.my).toEqual({ rank: 11, nickname: '보드11', score: 90, kind: 'fish', index: 3 });

    const absentSnap = await loadEventsSnapshot(database.db, absent, false, boardNow);
    const absentBoard = absentSnap.drawById['luck-board-1']!.dayBoards[0];
    expect(absentBoard.my).toBeNull();
    expect(absentBoard.rows.some(r => r.userId === absent)).toBe(false);
    expect(absentBoard.attendedCount).toBe(11);

    // 예정일은 순위도 기록 인원도 없고, 오늘(05-01)은 기록이 없을 뿐 예정은 아니다
    expect(absentSnap.drawById['luck-board-1']!.dayBoards[2]).toMatchObject({ upcoming: true, attendedCount: 0, rows: [], my: null });
    expect(absentSnap.drawById['luck-board-1']!.dayBoards[1]).toMatchObject({ upcoming: false, attendedCount: 0, rows: [], my: null });
  });

  it('listVisibleLiveEvents는 예정 이벤트 active를 true로 유지하고 종료 이벤트만 false로 내리며, 신규 당첨은 자동 우편 없이 기록된다', async () => {
    const winner = await seedMember('트리오당첨자');

    await env.client.query(`update public.live_events set active = false where kind = 'championship'`);
    await createAdminEvent(database.db, {
      id: 'evt-window-live',
      kind: 'championship',
      title: '진행 중 대회',
      description: 'live',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: '2030-03-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await createAdminEvent(database.db, {
      id: 'evt-window-upcoming',
      kind: 'draw',
      title: '예정 이벤트',
      description: 'upcoming',
      startsAt: '2030-03-08T00:00:00.000Z',
      endsAt: '2030-03-12T00:00:00.000Z',
      active: true,
      config: {},
    });
    await createAdminEvent(database.db, {
      id: 'evt-window-ended',
      kind: 'trio',
      title: '최근 종료 트리오',
      description: 'ended',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T12:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });

    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('evt-window-ended', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-03-04T00:00:00.000Z')`,
      [winner],
    );

    const drawRes = await revealEventResult(database.db, winner, false, 'evt-window-ended', NOW);
    expect(drawRes).toMatchObject({
      ok: true,
      notifyMail: false,
      reveal: { outcome: 'won', mailId: null, reward: { kind: 'none', id: null, qty: 0, gold: 0 } },
    });

    const snap = await loadEventsSnapshot(database.db, winner, false, NOW);
    const byId = new Map(snap.events.map(e => [e.id, e]));
    expect(byId.get('evt-window-live')?.active).toBe(true);
    expect(byId.get('evt-window-upcoming')?.active).toBe(true);
    expect(byId.get('evt-window-ended')?.active).toBe(false);
    expect(snap.trioById['evt-window-ended']?.won).toBe(true);
    expect(snap.trioById['evt-window-ended']?.claimedAt).toBeNull();
    expect(snap.trioById['evt-window-ended']?.myDrawReward).toEqual({ kind: 'none', id: null, qty: 0, gold: 0 });
  });

  it('행운왕 추첨은 총점이 같아도 출석 일수가 많은 후보를 상위 티어로 분리해 시드와 무관하게 우선 당첨시킨다', async () => {
    const moreDays = await seedMember('삼일출석');
    const fewerDaysA = await seedMember('이일출석A');
    const fewerDaysB = await seedMember('이일출석B');

    await createAdminEvent(database.db, {
      id: 'luck-tie-days',
      kind: 'draw',
      title: '행운왕 출석일 우선순위 테스트',
      description: '총점 동점 시 출석일수 티어 분리',
      startsAt: '2030-03-09T21:00:00.000Z', // KST 2030-03-10 06:00
      endsAt: '2030-03-15T21:00:00.000Z',   // KST 2030-03-16 06:00 (2030-03-10..15)
      active: true,
      config: {},
    });

    // 모두 총점 490점이지만 moreDays는 6일(85+81*5), fewerDaysA/B는 5일(490)이며 created_at은 5일 출석 쪽이 더 이르다
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-03-10', 'fish', 3, 85, '2030-03-10T06:00:00Z'),
       ($1, '2030-03-11', 'fish', 3, 81, '2030-03-11T06:00:00Z'),
       ($1, '2030-03-12', 'fish', 3, 81, '2030-03-12T06:00:00Z'),
       ($1, '2030-03-13', 'fish', 3, 81, '2030-03-13T06:00:00Z'),
       ($1, '2030-03-14', 'fish', 3, 81, '2030-03-14T06:00:00Z'),
       ($1, '2030-03-15', 'fish', 3, 81, '2030-03-15T06:00:00Z'),
       ($2, '2030-03-10', 'fish', 5, 100, '2030-03-10T04:10:00Z'),
       ($2, '2030-03-11', 'fish', 5, 100, '2030-03-11T04:10:00Z'),
       ($2, '2030-03-12', 'fish', 5, 100, '2030-03-12T04:10:00Z'),
       ($2, '2030-03-13', 'fish', 5, 100, '2030-03-13T04:10:00Z'),
       ($2, '2030-03-14', 'fish', 3, 90, '2030-03-14T04:10:00Z'),
       ($3, '2030-03-10', 'fish', 5, 100, '2030-03-10T04:20:00Z'),
       ($3, '2030-03-11', 'fish', 5, 100, '2030-03-11T04:20:00Z'),
       ($3, '2030-03-12', 'fish', 5, 100, '2030-03-12T04:20:00Z'),
       ($3, '2030-03-13', 'fish', 5, 95, '2030-03-13T04:20:00Z'),
       ($3, '2030-03-14', 'fish', 5, 95, '2030-03-14T04:20:00Z')`,
      [moreDays, fewerDaysA, fewerDaysB],
    );

    const snap = await loadEventsSnapshot(database.db, moreDays, false, '2030-03-15T10:00:00.000Z');
    expect(snap.drawById['luck-tie-days']?.rank).toBe(1);
    expect(snap.drawById['luck-tie-days']?.top.map(r => r.userId)).toEqual([moreDays, fewerDaysA, fewerDaysB]);

    // 종료 후 단독 1위(출석 일수 우위)는 스냅샷 즉시 확정(canReveal: false, won: true), op: reveal은 전원 not-eligible
    const endAt = '2030-03-16T00:00:00.000Z';
    expect(await revealEventResult(database.db, moreDays, false, 'luck-tie-days', endAt)).toEqual({
      ok: false,
      reason: 'not-eligible',
    });
    expect(await revealEventResult(database.db, fewerDaysA, false, 'luck-tie-days', endAt)).toEqual({
      ok: false,
      reason: 'not-eligible',
    });
    const endSnapWinner = await loadEventsSnapshot(database.db, moreDays, false, endAt);
    expect(endSnapWinner.drawById['luck-tie-days']).toMatchObject({
      rank: 1,
      tieCount: 1,
      won: true,
      canReveal: false,
      resultReady: true,
    });
    const endSnapSecond = await loadEventsSnapshot(database.db, fewerDaysA, false, endAt);
    expect(endSnapSecond.drawById['luck-tie-days']).toMatchObject({
      rank: 2,
      tieCount: 1,
      won: false,
      canReveal: false,
      resultReady: true,
    });
  });

  it('listVisibleLiveEvents는 종료 후 14일 이내 이벤트만 노출하고 14일이 지나면 제외한다', async () => {
    const checkNow = '2030-06-20T00:00:00.000Z';
    await createAdminEvent(database.db, {
      id: 'evt-grace-10d',
      kind: 'trio',
      title: '10일 전 종료',
      description: '유예 내',
      startsAt: '2030-06-01T00:00:00.000Z',
      endsAt: '2030-06-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await createAdminEvent(database.db, {
      id: 'evt-grace-15d',
      kind: 'trio',
      title: '15일 전 종료',
      description: '유예 만료',
      startsAt: '2030-06-01T00:00:00.000Z',
      endsAt: '2030-06-05T00:00:00.000Z',
      active: true,
      config: {},
    });

    const visible = await listVisibleLiveEvents(database.db, checkNow);
    const ids = visible.map(e => e.id);
    expect(ids).toContain('evt-grace-10d');
    expect(ids).not.toContain('evt-grace-15d');
  });

  it('revealEventResult는 종료 전(event-not-ended)·중복 개봉 멱등·동시성 FOR UPDATE 잠금을 보장하고 자동 우편을 발송하지 않는다', async () => {
    const u1 = await seedMember('가드유저1');
    const u2 = await seedMember('가드유저2');

    await createAdminEvent(database.db, {
      id: 'evt-guard-hat',
      kind: 'trio',
      title: '직접 뽑기 가드 테스트',
      description: '가드·멱등',
      startsAt: '2030-07-01T00:00:00.000Z',
      endsAt: '2030-07-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 2 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('evt-guard-hat', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T00:00:00.000Z'),
       ('evt-guard-hat', $2, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T01:00:00.000Z')`,
      [u1, u2],
    );

    // 종료 전 개봉 거부
    expect(await revealEventResult(database.db, u1, false, 'evt-guard-hat', '2030-07-04T23:59:59.000Z')).toEqual({
      ok: false,
      reason: 'event-not-ended',
    });

    // 종료 후 직접 뽑기 성공 및 자동 우편 0통 확인
    const drawnHat = await revealEventResult(database.db, u1, false, 'evt-guard-hat', '2030-07-05T00:00:00.000Z');
    expect(drawnHat).toMatchObject({
      ok: true,
      notifyMail: false,
      reveal: { outcome: 'won', mailId: null, reward: { kind: 'none', id: null, qty: 0, gold: 0 } },
    });
    const mailsForU1 = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.mails where user_id = $1`,
      [u1],
    );
    expect(mailsForU1.rows[0].n).toBe(0);

    if (drawnHat.ok) {
      // 동일 유저 재호출은 멱등하게 같은 결과를 반환한다
      const replay = await revealEventResult(database.db, u1, false, 'evt-guard-hat', '2030-07-05T01:00:00.000Z');
      expect(replay).toEqual({ ok: true, reveal: drawnHat.reveal, notifyMail: false });
    }

    // 동시 개봉 경합 시 FOR UPDATE 잠금으로 정원 1명만 정확히 당첨된다
    await createAdminEvent(database.db, {
      id: 'evt-guard-race',
      kind: 'trio',
      title: '동시 개봉 경합 테스트',
      description: '경합',
      startsAt: '2030-07-01T00:00:00.000Z',
      endsAt: '2030-07-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('evt-guard-race', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T00:00:00.000Z'),
       ('evt-guard-race', $2, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T01:00:00.000Z')`,
      [u1, u2],
    );
    const raceResults = await Promise.all([
      revealEventResult(database.db, u1, false, 'evt-guard-race', '2030-07-05T01:00:00.000Z'),
      revealEventResult(database.db, u2, false, 'evt-guard-race', '2030-07-05T01:00:00.000Z'),
    ]);
    expect(raceResults.filter(r => r.ok && r.reveal.outcome === 'won')).toHaveLength(1);
    expect(raceResults.filter(r => r.ok && r.reveal.outcome === 'missed')).toHaveLength(1);
    const raceRows = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.event_draws where event_id = 'evt-guard-race'`,
    );
    expect(raceRows.rows[0].n).toBe(1);
  });

  it('loadTrioState는 eligibleCount(미완료·익명·제재 제외)와 본인 전용 개봉 상태만 반환하고 타인 winners를 비노출한다', async () => {
    const snapNow = '2030-08-10T05:00:00.000Z';
    const revealAt = '2030-08-10T04:00:00.000Z';
    const look1 = { shirt: 1, pants: 2, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null };
    const look2 = { shirt: 3, pants: 4, outfit: 'vest', hat: null, costume: null, boatSkin: null };
    const u1 = await seedMember('트리오완주A', look1);
    const u2 = await seedMember('트리오완주B', look2);
    const incomplete = await seedMember('트리오미완');
    const restricted = await seedMember('트리오제재');
    const guest = await seedUser(env.client, { uid: testUid(nextUid++), email: null, nickname: '게스트완주' });

    await env.client.query(`update public.saves_current set restricted = true where user_id = $1`, [restricted]);
    await env.client.query(`update public.live_events set active = false where kind = 'trio'`);

    await createAdminEvent(database.db, {
      id: 'trio-public-1',
      kind: 'trio',
      title: '삼총사 직접 뽑기',
      description: '공개 비노출',
      startsAt: '2030-08-01T00:00:00.000Z',
      endsAt: '2030-08-10T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 2 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('trio-public-1', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-08-02T00:00:00.000Z'),
       ('trio-public-1', $2, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-08-02T01:00:00.000Z'),
       ('trio-public-1', $3, '{"mackerel:normal":1}'::jsonb, null),
       ('trio-public-1', $4, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-08-02T02:00:00.000Z'),
       ('trio-public-1', $5, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-08-02T03:00:00.000Z')`,
      [u1, u2, incomplete, restricted, guest],
    );

    const beforeReveal = await loadEventsSnapshot(database.db, u1, false, snapNow);
    expect(beforeReveal.trioById['trio-public-1']).toMatchObject({
      eventId: 'trio-public-1',
      eligibleCount: 2,
      drawn: false,
      drawnAt: null,
      winners: [],
      myDrawReward: null,
      resultReady: true,
      canReveal: true,
      reveal: null,
      legacyPreDrawn: false,
    });

    // u1과 u2 모두 개봉해도 미완주자 및 본인 스냅샷의 winners는 항상 빈 배열이다
    expect((await revealEventResult(database.db, u1, false, 'trio-public-1', revealAt)).ok).toBe(true);
    expect((await revealEventResult(database.db, u2, false, 'trio-public-1', revealAt)).ok).toBe(true);

    const afterIncomplete = await loadEventsSnapshot(database.db, incomplete, false, snapNow);
    expect(afterIncomplete.trioById['trio-public-1']).toMatchObject({
      eventId: 'trio-public-1',
      eligibleCount: 2,
      won: false,
      myDrawReward: null,
      winners: [],
      canReveal: false,
      reveal: null,
    });

    const winnerSelfSnap = await loadEventsSnapshot(database.db, u1, false, snapNow);
    expect(winnerSelfSnap.trioById['trio-public-1']).toMatchObject({
      won: true,
      winners: [],
      canReveal: false,
      reveal: { outcome: 'won', rank: null },
    });
    const adminRes = await loadAdminEventDraws(database.db, 'trio-public-1', snapNow);
    expect(adminRes.draws).toHaveLength(2);
    expect(adminRes.emission).toEqual({
      emittedCount: 2,
      targetCount: 2,
      revealedCount: 2,
      eligibleCount: 2,
      expired: false,
      legacyPreDrawn: false,
    });
  });

  it('loadDrawState는 eligibleCount·tieCount·공동 1위 직접 추첨 및 타인 winners 비노출·본인 claimedAt을 검증한다', async () => {
    const snapNow = '2030-09-10T05:00:00.000Z';
    const revealAt = '2030-09-10T04:00:00.000Z';
    const lookA = { shirt: 1, pants: 1, outfit: 'base', hat: null, costume: null, boatSkin: null };
    const lookB = { shirt: 2, pants: 2, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null };
    const lookC = { shirt: 3, pants: 3, outfit: 'vest', hat: null, costume: null, boatSkin: null };
    const tieA = await seedMember('행운동점A', lookA);
    const tieB = await seedMember('행운동점B', lookB);
    const tieC = await seedMember('행운동점C', lookC);
    const lower = await seedMember('행운하위');

    await env.client.query(`update public.live_events set active = false where kind = 'draw'`);
    await createAdminEvent(database.db, {
      id: 'luck-public-1',
      kind: 'draw',
      title: '행운왕 공동 1위 직접 뽑기',
      description: '동점 추첨',
      startsAt: '2030-09-07T21:00:00.000Z', // gameDay 2030-09-08
      endsAt: '2030-09-09T21:00:00.000Z',   // gameDay 2030-09-08..09
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });

    // 참가자 0명일 때 eligibleCount = 0, tieCount = 0
    const emptySnap = await loadEventsSnapshot(database.db, tieA, false, snapNow);
    expect(emptySnap.drawById['luck-public-1']).toMatchObject({
      eventId: 'luck-public-1',
      eligibleCount: 0,
      tieCount: 0,
      drawn: false,
      drawnAt: null,
      winners: [],
      won: false,
      claimedAt: null,
      myDrawReward: null,
      resultReady: true,
      canReveal: false,
    });

    // tieA, tieB, tieC 모두 2일 190점 동률, lower는 180점
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-09-08', 'fish', 5, 95, '2030-09-08T05:00:00Z'),
       ($1, '2030-09-09', 'fish', 5, 95, '2030-09-09T05:00:00Z'),
       ($2, '2030-09-08', 'fish', 5, 95, '2030-09-08T05:01:00Z'),
       ($2, '2030-09-09', 'fish', 5, 95, '2030-09-09T05:01:00Z'),
       ($3, '2030-09-08', 'fish', 5, 95, '2030-09-08T05:02:00Z'),
       ($3, '2030-09-09', 'fish', 5, 95, '2030-09-09T05:02:00Z'),
       ($4, '2030-09-08', 'fish', 3, 90, '2030-09-08T04:00:00Z'),
       ($4, '2030-09-09', 'fish', 3, 90, '2030-09-09T04:00:00Z')`,
      [tieA, tieB, tieC, lower],
    );

    const beforeReveal = await loadEventsSnapshot(database.db, tieA, false, snapNow);
    expect(beforeReveal.drawById['luck-public-1']).toMatchObject({
      eligibleCount: 4,
      tieCount: 3,
      drawn: false,
      winners: [],
      resultReady: true,
      canReveal: true,
      reveal: null,
    });

    // 공동 1위 3명 전원 개봉 시 정확히 1명 당첨·2명 미당첨, 하위 참여자는 ranked(4위)
    const tieResults = [
      { uid: tieA, res: await revealEventResult(database.db, tieA, false, 'luck-public-1', revealAt) },
      { uid: tieB, res: await revealEventResult(database.db, tieB, false, 'luck-public-1', revealAt) },
      { uid: tieC, res: await revealEventResult(database.db, tieC, false, 'luck-public-1', revealAt) },
    ];
    const winnersFound = tieResults.filter(x => x.res.ok && x.res.reveal.outcome === 'won');
    const losersFound = tieResults.filter(x => x.res.ok && x.res.reveal.outcome === 'missed');
    expect(winnersFound).toHaveLength(1);
    expect(losersFound).toHaveLength(2);

    const lowerRes = await revealEventResult(database.db, lower, false, 'luck-public-1', revealAt);
    expect(lowerRes).toEqual({ ok: false, reason: 'not-eligible' });

    const pickedWinnerId = winnersFound[0].uid;
    const loserId = losersFound[0].uid;

    const winnerSnap = await loadEventsSnapshot(database.db, pickedWinnerId, false, snapNow);
    expect(winnerSnap.drawById['luck-public-1']).toMatchObject({
      eventId: 'luck-public-1',
      eligibleCount: 4,
      tieCount: 3,
      drawn: true,
      won: true,
      claimedAt: null,
      myDrawReward: { kind: 'none', id: null, qty: 0, gold: 0 },
      winners: [],
      canReveal: false,
    });

    // 관리자 조회: 공동 1위 동점 추첨은 isTieDraw: true, eligibleCount = tieCount(3)
    const adminTie = await loadAdminEventDraws(database.db, 'luck-public-1', snapNow);
    expect(adminTie).toMatchObject({
      isTieDraw: true,
      tieCount: 3,
      podiumWinners: [],
      emission: {
        emittedCount: 1,
        targetCount: 1,
        revealedCount: 3,
        eligibleCount: 3,
        isTieDraw: true,
        tieCount: 3,
      },
    });

    // 비당첨자에게는 보상 정보와 타인 winners 모두 비노출
    const loserSnap = await loadEventsSnapshot(database.db, loserId, false, snapNow);
    expect(loserSnap.drawById['luck-public-1']).toMatchObject({
      eligibleCount: 4,
      tieCount: 3,
      won: false,
      claimedAt: null,
      myDrawReward: null,
      winners: [],
      reveal: { outcome: 'missed', rank: 1 },
    });
  });

  it('직접 뽑기 당첨 시 event_draws는 reward_kind=none·gold=0·mail_id=null·reward_pin=null·reward_expires_at=null로 저장되고 자동 우편 0건이다', async () => {
    const revealAt = '2030-11-10T04:00:00.000Z';
    const u1 = await seedMember('당첨기록유저');

    await createAdminEvent(database.db, {
      id: 'trio-no-pin',
      kind: 'trio',
      title: '수동 지급 트리오',
      description: '무우편 기록',
      startsAt: '2030-11-01T00:00:00.000Z',
      endsAt: '2030-11-10T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('trio-no-pin', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-11-02T00:00:00.000Z')`,
      [u1],
    );
    const res = await revealEventResult(database.db, u1, false, 'trio-no-pin', revealAt);
    expect(res).toMatchObject({
      ok: true,
      notifyMail: false,
      reveal: { outcome: 'won', mailId: null, reward: { kind: 'none', id: null, qty: 0, gold: 0 } },
    });

    const rawDraw = await env.client.query<{
      reward_kind: string;
      reward_id: string | null;
      reward_qty: number;
      gold: number;
      reward_pin: string | null;
      reward_expires_at: string | null;
      mail_id: number | null;
      drawn_by: string | null;
    }>(
      `select reward_kind, reward_id, reward_qty, gold, reward_pin, reward_expires_at, mail_id, drawn_by::text
       from public.event_draws where event_id = 'trio-no-pin' and user_id = $1`,
      [u1],
    );
    expect(rawDraw.rows[0]).toEqual({
      reward_kind: 'none',
      reward_id: null,
      reward_qty: 0,
      gold: 0,
      reward_pin: null,
      reward_expires_at: null,
      mail_id: null,
      drawn_by: u1,
    });
    const mailsCnt = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.mails where user_id = $1`,
      [u1],
    );
    expect(mailsCnt.rows[0].n).toBe(0);
  });

  it('복수 슬롯 스냅샷(trioById·championshipById·drawById)과 participantCount, 선수권 기간 중복 차단을 검증한다', async () => {
    const snapNow = '2031-01-15T05:00:00.000Z';
    const u1 = await seedMember('복수슬롯A');
    const u2 = await seedMember('복수슬롯B');

    await env.client.query(`update public.live_events set active = false`);

    // 복수 trio 2건(1슬롯 + 5슬롯) 동시 진행
    const t1 = await createAdminEvent(database.db, {
      id: 'multi-trio-1',
      kind: 'trio',
      title: '1슬롯 포획',
      description: '1종',
      startsAt: '2031-01-10T00:00:00.000Z',
      endsAt: '2031-01-20T00:00:00.000Z',
      active: true,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }] },
    });
    const t2 = await createAdminEvent(database.db, {
      id: 'multi-trio-2',
      kind: 'trio',
      title: '5슬롯 포획',
      description: '5종',
      startsAt: '2031-01-10T00:00:00.000Z',
      endsAt: '2031-01-20T00:00:00.000Z',
      active: true,
      config: {
        targets: [
          { fishId: 'crucian', form: 'normal' },
          { fishId: 'crucian', form: 'variant' },
          { fishId: 'minnow', form: 'normal' },
          { fishId: 'loach', form: 'normal' },
          { fishId: 'carp', form: 'normal' },
        ],
      },
    });
    expect(typeof t1).toBe('object');
    expect(typeof t2).toBe('object');

    // 복수 draw 2건 동시 진행
    const d1 = await createAdminEvent(database.db, {
      id: 'multi-draw-1',
      kind: 'draw',
      title: '행운왕 A',
      description: 'A',
      startsAt: '2031-01-13T21:00:00.000Z',
      endsAt: '2031-01-16T21:00:00.000Z',
      active: true,
      config: {},
    });
    const d2 = await createAdminEvent(database.db, {
      id: 'multi-draw-2',
      kind: 'draw',
      title: '행운왕 B',
      description: 'B',
      startsAt: '2031-01-13T21:00:00.000Z',
      endsAt: '2031-01-17T21:00:00.000Z',
      active: true,
      config: {},
    });
    expect(typeof d1).toBe('object');
    expect(typeof d2).toBe('object');

    // 종료된 1회차 선수권 + 비겹침 신규 2회차 선수권 병행 허용
    const c1 = await createAdminEvent(database.db, {
      id: 'multi-champ-1',
      kind: 'championship',
      title: '선수권 1회차',
      description: '종료됨',
      startsAt: '2031-01-05T00:00:00.000Z',
      endsAt: '2031-01-12T00:00:00.000Z',
      active: true,
      config: {},
    });
    const c2 = await createAdminEvent(database.db, {
      id: 'multi-champ-2',
      kind: 'championship',
      title: '선수권 2회차',
      description: '진행 중',
      startsAt: '2031-01-12T00:00:00.000Z',
      endsAt: '2031-01-20T00:00:00.000Z',
      active: true,
      config: {},
    });
    expect(typeof c1).toBe('object');
    expect(typeof c2).toBe('object');

    // 활성 기간이 겹치는 3회차 선수권 생성 차단(championship-overlap), 비활성(active: false)이면 허용
    expect(await createAdminEvent(database.db, {
      id: 'multi-champ-overlap',
      kind: 'championship',
      title: '겹치는 선수권',
      description: '거부',
      startsAt: '2031-01-19T00:00:00.000Z',
      endsAt: '2031-01-25T00:00:00.000Z',
      active: true,
      config: {},
    })).toBe('championship-overlap');

    const inactiveOverlap = await createAdminEvent(database.db, {
      id: 'multi-champ-draft',
      kind: 'championship',
      title: '비활성 선수권',
      description: '초안',
      startsAt: '2031-01-19T00:00:00.000Z',
      endsAt: '2031-01-25T00:00:00.000Z',
      active: false,
      config: {},
    });
    expect(typeof inactiveOverlap).toBe('object');

    // 비활성 초안을 겹치는 기간 그대로 활성화 시도하면 championship-overlap 차단
    expect(await updateAdminEvent(database.db, {
      id: 'multi-champ-draft',
      title: '비활성 선수권',
      description: '활성화 시도',
      startsAt: '2031-01-19T00:00:00.000Z',
      endsAt: '2031-01-25T00:00:00.000Z',
      active: true,
      config: {},
    })).toBe('championship-overlap');

    // 1회차에 2명 참가, 2회차는 0명 참가
    await commitAction(database.db, versionUpdate(u1, newState(), 2, '2031-01-10T01:00:00.000Z'), [
      upsertChampionshipCatchFragment(COMMIT_GUARD, u1, 'multi-champ-1', {
        fishId: EVENT_FISH[0].id, form: 'normal', score: 120, pendingGold: 0, pendingFame: 0, hatsToGrant: [],
      }, '2031-01-10T01:00:00.000Z'),
    ]);
    await commitAction(database.db, versionUpdate(u2, newState(), 2, '2031-01-10T02:00:00.000Z'), [
      upsertChampionshipCatchFragment(COMMIT_GUARD, u2, 'multi-champ-1', {
        fishId: EVENT_FISH[0].id, form: 'normal', score: 80, pendingGold: 0, pendingFame: 0, hatsToGrant: [],
      }, '2031-01-10T02:00:00.000Z'),
    ]);

    const snap = await loadEventsSnapshot(database.db, u1, false, snapNow);
    expect(Object.keys(snap.trioById).sort()).toEqual(['multi-trio-1', 'multi-trio-2']);
    expect(snap.trioById['multi-trio-1']?.slots).toHaveLength(1);
    expect(snap.trioById['multi-trio-2']?.slots).toHaveLength(5);
    expect(Object.keys(snap.drawById).sort()).toEqual(['multi-draw-1', 'multi-draw-2']);
    expect(Object.keys(snap.championshipById).sort()).toEqual(['multi-champ-1', 'multi-champ-2']);
    expect(snap.championshipById['multi-champ-1']?.participantCount).toBe(2);
    expect(snap.championshipById['multi-champ-2']?.participantCount).toBe(0);
    // 하위 호환 최상위 필드: 진행 중인 대표 1건을 ById 맵에서 그대로 채운다
    expect(snap.trio).toEqual(snap.trioById[snap.trio?.eventId ?? '']);
    expect(['multi-trio-1', 'multi-trio-2']).toContain(snap.trio?.eventId);
    expect(snap.championship).toEqual(snap.championshipById['multi-champ-2']);
    expect(snap.draw).toEqual(snap.drawById[snap.draw?.eventId ?? '']);
    expect(['multi-draw-1', 'multi-draw-2']).toContain(snap.draw?.eventId);
  });

  it('개봉 시작 후 수정 잠금(already-drawn) 및 레거시 drawPool 키가 남은 행의 제목·활성 수정 허용을 검증한다', async () => {
    const revealAt = '2031-02-11T04:00:00.000Z';
    const u1 = await seedMember('잠금당첨');

    await env.client.query(`update public.live_events set active = false`);

    const pool = { winnerCount: 1 };

    await createAdminEvent(database.db, {
      id: 'trio-costume-draw',
      kind: 'trio',
      title: '포획 잠금 테스트',
      description: '설명',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: true,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }], drawPool: pool },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('trio-costume-draw', $1, '{"crucian:normal":1}'::jsonb, '2031-02-02T00:00:00.000Z')`,
      [u1],
    );

    const res = await revealEventResult(database.db, u1, false, 'trio-costume-draw', revealAt);
    expect(res).toMatchObject({
      ok: true,
      notifyMail: false,
      reveal: {
        outcome: 'won',
        mailId: null,
        reward: { kind: 'none', id: null, qty: 0, gold: 0 },
      },
    });

    // 개봉·배출 시작 이벤트 수정 잠금: title·description·active 변경(키 순서만 다른 동일 config 포함)은 허용
    const metaUpdated = await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '포획 잠금 테스트(마감)',
      description: '당첨 발표 완료',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: false,
      config: { drawPool: pool, targets: [{ form: 'normal', fishId: 'crucian' }] },
    });
    expect(typeof metaUpdated === 'object' && metaUpdated !== null ? metaUpdated.title : null).toBe('포획 잠금 테스트(마감)');

    // startsAt·endsAt·config 변경은 already-drawn 거부
    expect(await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '포획 잠금 테스트(마감)',
      description: '기간 변경 시도',
      startsAt: '2031-02-02T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: false,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }], drawPool: pool },
    })).toBe('already-drawn');

    expect(await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '포획 잠금 테스트(마감)',
      description: '종료 변경 시도',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-12T00:00:00.000Z',
      active: false,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }], drawPool: pool },
    })).toBe('already-drawn');

    expect(await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '포획 잠금 테스트(마감)',
      description: '설정 변경 시도',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: false,
      config: { targets: [{ fishId: 'minnow', form: 'normal' }], drawPool: pool },
    })).toBe('already-drawn');
  });

  it('선수권 활성 기간 중복 검사를 트랜잭션 advisory lock으로 직렬화해 동시 생성·활성화 경합을 차단한다', async () => {
    await env.client.query(`update public.live_events set active = false`);

    const waitAdvisoryWaiter = async (): Promise<boolean> => {
      for (let i = 0; i < 60; i++) {
        const res = await env.client.query<{ n: number }>(
          `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`,
        );
        if (res.rows[0].n > 0) return true;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      return false;
    };

    // 1) 동시 createAdminEvent 경합: 첫 트랜잭션이 커밋 전에 두 번째 요청은 advisory lock 대기 후 championship-overlap으로 거부
    let releaseFirst!: () => void;
    let enteredFirst!: () => void;
    const firstEntered = new Promise<void>(resolve => { enteredFirst = resolve; });
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });

    const firstTx = database.withTransaction(async tx => {
      const created = await createAdminEvent(tx, {
        id: 'race-champ-create-1',
        kind: 'championship',
        title: '경합 대회 1',
        description: '선점',
        startsAt: '2031-04-01T00:00:00.000Z',
        endsAt: '2031-04-10T00:00:00.000Z',
        active: true,
        config: {},
      });
      enteredFirst();
      await firstGate;
      return created;
    });

    await firstEntered;
    const secondCreate = createAdminEvent(database.db, {
      id: 'race-champ-create-2',
      kind: 'championship',
      title: '경합 대회 2',
      description: '겹침',
      startsAt: '2031-04-05T00:00:00.000Z',
      endsAt: '2031-04-15T00:00:00.000Z',
      active: true,
      config: {},
    });

    const createBlocked = await waitAdvisoryWaiter();
    releaseFirst();

    const [firstResult, secondResult] = await Promise.all([firstTx, secondCreate]);
    expect(createBlocked).toBe(true);
    expect(typeof firstResult).toBe('object');
    expect(secondResult).toBe('championship-overlap');

    // 2) 동시 updateAdminEvent 활성화 경합: 비활성 초안 두 건을 동시에 겹치는 기간으로 활성화하면 한 건만 성공한다
    const draftA = await createAdminEvent(database.db, {
      id: 'race-champ-upd-a',
      kind: 'championship',
      title: '초안 A',
      description: '비활성',
      startsAt: '2031-05-01T00:00:00.000Z',
      endsAt: '2031-05-10T00:00:00.000Z',
      active: false,
      config: {},
    });
    const draftB = await createAdminEvent(database.db, {
      id: 'race-champ-upd-b',
      kind: 'championship',
      title: '초안 B',
      description: '비활성',
      startsAt: '2031-05-05T00:00:00.000Z',
      endsAt: '2031-05-15T00:00:00.000Z',
      active: false,
      config: {},
    });
    expect(typeof draftA).toBe('object');
    expect(typeof draftB).toBe('object');

    let releaseUpd!: () => void;
    let enteredUpd!: () => void;
    const updEntered = new Promise<void>(resolve => { enteredUpd = resolve; });
    const updGate = new Promise<void>(resolve => { releaseUpd = resolve; });

    const firstUpdateTx = database.withTransaction(async tx => {
      const updated = await updateAdminEvent(tx, {
        id: 'race-champ-upd-a',
        title: '초안 A 활성',
        description: '활성화',
        startsAt: '2031-05-01T00:00:00.000Z',
        endsAt: '2031-05-10T00:00:00.000Z',
        active: true,
        config: {},
      });
      enteredUpd();
      await updGate;
      return updated;
    });

    await updEntered;
    const secondUpdate = updateAdminEvent(database.db, {
      id: 'race-champ-upd-b',
      title: '초안 B 활성',
      description: '활성화',
      startsAt: '2031-05-05T00:00:00.000Z',
      endsAt: '2031-05-15T00:00:00.000Z',
      active: true,
      config: {},
    });

    const updateBlocked = await waitAdvisoryWaiter();
    releaseUpd();

    const [updFirst, updSecond] = await Promise.all([firstUpdateTx, secondUpdate]);
    expect(updateBlocked).toBe(true);
    expect(typeof updFirst === 'object' && updFirst !== null).toBe(true);
    expect(updSecond).toBe('championship-overlap');

    const activeCount = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.live_events
       where id in ('race-champ-create-1', 'race-champ-create-2', 'race-champ-upd-a', 'race-champ-upd-b')
         and active = true`,
    );
    expect(activeCount.rows[0].n).toBe(2);
  });

  it('스냅샷 하위 호환 최상위 필드(trio·championship·draw)는 진행 중 우선, 없으면 가장 최근 종료(endsAt 기준), 예정만·게스트는 null을 반환한다', async () => {
    const snapNow = '2031-06-15T05:00:00.000Z';
    const member = await seedMember('호환대표');

    await env.client.query(`update public.live_events set active = false`);

    // trio: 종료 2건(더 일찍 시작했지만 더 늦게 종료된 이벤트가 대표로 선택되어야 한다)
    await createAdminEvent(database.db, {
      id: 'compat-trio-older-end',
      kind: 'trio',
      title: '먼저 끝난 포획',
      description: '먼저 종료',
      startsAt: '2031-06-05T00:00:00.000Z',
      endsAt: '2031-06-08T00:00:00.000Z',
      active: true,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }] },
    });
    await createAdminEvent(database.db, {
      id: 'compat-trio-latest-end',
      kind: 'trio',
      title: '가장 최근 종료 포획',
      description: '최근 종료',
      startsAt: '2031-06-02T00:00:00.000Z',
      endsAt: '2031-06-12T00:00:00.000Z',
      active: true,
      config: { targets: [{ fishId: 'minnow', form: 'normal' }] },
    });
    // draw: 예정 이벤트만 존재 -> drawById에는 있지만 하위 호환 draw는 null
    await createAdminEvent(database.db, {
      id: 'compat-draw-upcoming',
      kind: 'draw',
      title: '예정 행운왕',
      description: '예정',
      startsAt: '2031-06-20T00:00:00.000Z',
      endsAt: '2031-06-25T00:00:00.000Z',
      active: true,
      config: {},
    });
    // championship: 종료 1건 + 진행 중 1건 -> 진행 중이 우선
    await createAdminEvent(database.db, {
      id: 'compat-champ-ended',
      kind: 'championship',
      title: '종료 선수권',
      description: '종료',
      startsAt: '2031-06-05T00:00:00.000Z',
      endsAt: '2031-06-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await createAdminEvent(database.db, {
      id: 'compat-champ-live',
      kind: 'championship',
      title: '진행 선수권',
      description: '진행',
      startsAt: '2031-06-12T00:00:00.000Z',
      endsAt: '2031-06-20T00:00:00.000Z',
      active: true,
      config: {},
    });

    const memberSnap = await loadEventsSnapshot(database.db, member, false, snapNow);
    expect(Object.keys(memberSnap.trioById).sort()).toEqual(['compat-trio-latest-end', 'compat-trio-older-end']);
    expect(memberSnap.trio).toEqual(memberSnap.trioById['compat-trio-latest-end']);
    expect(Object.keys(memberSnap.championshipById).sort()).toEqual(['compat-champ-ended', 'compat-champ-live']);
    expect(memberSnap.championship).toEqual(memberSnap.championshipById['compat-champ-live']);
    expect(Object.keys(memberSnap.drawById)).toEqual(['compat-draw-upcoming']);
    expect(memberSnap.draw).toBeNull();

    const guestSnap = await loadEventsSnapshot(database.db, null, true, snapNow);
    expect(guestSnap.trioById).toEqual({});
    expect(guestSnap.championshipById).toEqual({});
    expect(guestSnap.drawById).toEqual({});
    expect(guestSnap.trio).toBeNull();
    expect(guestSnap.championship).toBeNull();
    expect(guestSnap.draw).toBeNull();
  });

  it('개발 도구 삼총사(qa-trio) 6명 완주(정원 2명)·미종료 거부·end 복구·게스트 차단·자동 우편 0건·빈 설정 보강을 검증한다', async () => {
    const member = await seedMember('삼총사샌드박스');
    const bots = [
      await seedMember('트리오봇1'),
      await seedMember('트리오봇2'),
      await seedMember('트리오봇3'),
      await seedMember('트리오봇4'),
      await seedMember('트리오봇5'),
    ];
    const guestUid = await seedUser(env.client, { uid: testUid(nextUid++), email: null });
    const seedNow = '2031-07-01T05:00:00.000Z';
    const endNow = '2031-07-01T05:01:00.000Z';

    await env.client.query(`update public.live_events set active = false`);

    try {
      const seeded = await devManageEvent(database.withTransaction, member, bots, 'trio', 'seedComplete', seedNow);
      expect(seeded.eventId).toBe('qa-trio');

      // 실패/재시도 복구: 종료 전에는 개봉이 event-not-ended(HTTP 409)로 거부되고 스냅샷도 미준비다
      const beforeEndSnap = await loadEventsSnapshot(database.db, member, false, seedNow);
      expect(beforeEndSnap.trioById['qa-trio']).toMatchObject({
        resultReady: false,
        canReveal: false,
        eligibleCount: 6,
      });
      expect(await revealEventResult(database.db, member, false, 'qa-trio', seedNow)).toEqual({
        ok: false,
        reason: 'event-not-ended',
      });

      // end 호출 직후 별도 보상 설정 없이 개봉 가능(자동 우편 0건)
      const ended = await devManageEvent(database.withTransaction, member, bots, 'trio', 'end', endNow);
      expect(ended.eventId).toBe('qa-trio');

      // 권한·게스트 거부: 익명 계정은 개봉 거부(account-only) 및 개인 스냅샷 비노출
      expect(await revealEventResult(database.db, guestUid, true, 'qa-trio', endNow)).toEqual({
        ok: false,
        reason: 'account-only',
      });
      const guestSnap = await loadEventsSnapshot(database.db, guestUid, true, endNow);
      expect(guestSnap.trioById).toEqual({});
      expect(guestSnap.trio).toBeNull();

      const snap = await loadEventsSnapshot(database.db, member, false, endNow);
      const trioState = snap.trioById['qa-trio'];
      expect(trioState).toBeDefined();
      expect(trioState?.slots).toHaveLength(EVENT1_TRIO_TARGETS.length);
      expect(trioState?.slots.every(s => s.completed)).toBe(true);
      expect(trioState?.resultReady).toBe(true);
      expect(trioState?.canReveal).toBe(true);
      expect(trioState?.eligibleCount).toBe(6);

      // 6명 전원 개봉 시 정확히 정원 2명 당첨·4명 미당첨·자동 우편 0건
      const allReveals = await Promise.all([member, ...bots].map(u => revealEventResult(database.db, u, false, 'qa-trio', endNow)));
      expect(allReveals.every(r => r.ok && r.notifyMail === false)).toBe(true);
      expect(allReveals.filter(r => r.ok && r.reveal.outcome === 'won')).toHaveLength(2);
      expect(allReveals.filter(r => r.ok && r.reveal.outcome === 'missed')).toHaveLength(4);
      const mailRes = await env.client.query<{ n: number }>(
        `select count(*)::int as n from public.mails where user_id = any($1::uuid[])`,
        [[member, ...bots]],
      );
      expect(mailRes.rows[0].n).toBe(0);

      // seedAlmost는 봇 5명 완주 + 본인 미완주(2/3)
      await devManageEvent(database.withTransaction, member, bots, 'trio', 'seedAlmost', seedNow);
      const almostSnap = await loadEventsSnapshot(database.db, member, false, seedNow);
      expect(almostSnap.trioById['qa-trio']?.eligibleCount).toBe(5);
      expect(almostSnap.trioById['qa-trio']?.completedAt).toBeNull();

      // 기존에 drawPool 없이 생성된 활성 qa-trio에서도 seedComplete 시 기본 당첨 설정({ winnerCount: 2 })이 보강된다
      await devManageEvent(database.withTransaction, member, [], 'trio', 'clear', endNow);
      await createAdminEvent(database.db, {
        id: 'qa-trio',
        kind: 'trio',
        title: '[QA] 삼총사를 낚아라',
        description: '기존 빈 설정',
        startsAt: '2031-06-30T05:00:00.000Z',
        endsAt: '2031-07-08T05:00:00.000Z',
        active: true,
        config: {},
      });
      await devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow);
      await devManageEvent(database.withTransaction, member, [], 'trio', 'end', endNow);
      const backfilledSnap = await loadEventsSnapshot(database.db, member, false, endNow);
      expect(backfilledSnap.trioById['qa-trio']).toMatchObject({
        resultReady: true,
        canReveal: true,
      });
    } finally {
      await devManageEvent(database.withTransaction, member, [], 'trio', 'clear', endNow);
    }
  });

  it('개발 도구 삼총사(qa-trio) 커스텀 drawPool 반복 시딩 보존과 동시 seedComplete·end 직렬 수렴을 검증한다', async () => {
    const member = await seedMember('삼총사커스텀');
    const seedNow = '2031-07-02T05:00:00.000Z';
    const endNow = '2031-07-02T05:01:00.000Z';
    const customPool = { winnerCount: 5 };

    await env.client.query(`update public.live_events set active = false`);

    try {
      // 1) 커스텀 drawPool이 이미 설정된 활성 qa-trio에 seedComplete를 반복 호출해도 커스텀 설정이 유지된다
      await devManageEvent(database.withTransaction, member, [], 'trio', 'clear', seedNow);
      await createAdminEvent(database.db, {
        id: 'qa-trio',
        kind: 'trio',
        title: '[QA] 삼총사를 낚아라',
        description: '커스텀 정원 설정',
        startsAt: '2031-07-01T05:00:00.000Z',
        endsAt: '2031-07-09T05:00:00.000Z',
        active: true,
        config: { drawPool: customPool },
      });

      await devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow);
      await devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow);
      await devManageEvent(database.withTransaction, member, [], 'trio', 'end', endNow);

      const adminEvents = await listAdminEvents(database.db, endNow);
      const qaRow = adminEvents.find(e => e.id === 'qa-trio');
      expect(qaRow?.drawPool).toEqual(customPool);

      const customReveal = await revealEventResult(database.db, member, false, 'qa-trio', endNow);
      expect(customReveal).toMatchObject({
        ok: true,
        notifyMail: false,
        reveal: {
          outcome: 'won',
          rank: null,
          mailId: null,
          reward: { kind: 'none', id: null, qty: 0, gold: 0 },
        },
      });

      // 2) 동시성: 비존재 상태에서 다수 seedComplete 및 다수 end를 Promise.all로 동시 호출해도 손상 없이 직렬 수렴한다
      await devManageEvent(database.withTransaction, member, [], 'trio', 'clear', endNow);
      const concurrentSeeds = await Promise.all([
        devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow),
        devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow),
        devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow),
        devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow),
      ]);
      for (const r of concurrentSeeds) expect(r.eventId).toBe('qa-trio');

      const concurrentEnds = await Promise.all([
        devManageEvent(database.withTransaction, member, [], 'trio', 'end', endNow),
        devManageEvent(database.withTransaction, member, [], 'trio', 'end', endNow),
        devManageEvent(database.withTransaction, member, [], 'trio', 'end', endNow),
        devManageEvent(database.withTransaction, member, [], 'trio', 'end', endNow),
      ]);
      for (const r of concurrentEnds) expect(r.eventId).toBe('qa-trio');

      const afterRaceAdmin = (await listAdminEvents(database.db, endNow)).find(e => e.id === 'qa-trio');
      expect(afterRaceAdmin?.drawPool).toEqual({ winnerCount: 2 });

      const afterRaceSnap = await loadEventsSnapshot(database.db, member, false, endNow);
      expect(afterRaceSnap.trioById['qa-trio']).toMatchObject({
        resultReady: true,
        canReveal: true,
      });
      const raceReveal = await revealEventResult(database.db, member, false, 'qa-trio', endNow);
      expect(raceReveal).toMatchObject({
        ok: true,
        notifyMail: false,
        reveal: { outcome: 'won', mailId: null, reward: { kind: 'none', id: null, qty: 0, gold: 0 } },
      });
    } finally {
      await devManageEvent(database.withTransaction, member, [], 'trio', 'clear', endNow);
    }
  });

  it('개발 도구 삼총사(qa-trio) 다수 참여자(200명) 규모에서 seedComplete·end·개봉이 1,000ms 내에 완료된다', async () => {
    const member = await seedMember('삼총사성능');
    const seedNow = '2031-07-03T05:00:00.000Z';
    const endNow = '2031-07-03T05:01:00.000Z';
    const bulkCount = 200;
    const bulkIds: string[] = [];
    for (let i = 0; i < bulkCount; i++) {
      bulkIds.push(testUid(nextUid++));
    }

    await env.client.query(`update public.live_events set active = false`);

    try {
      await devManageEvent(database.withTransaction, member, [], 'trio', 'create', seedNow);
      await env.client.query(
        `insert into auth.users (id, email, is_anonymous)
         select id, 'qa-trio-scale-' || row_number() over () || '@example.test', false
         from unnest($1::uuid[]) as id`,
        [bulkIds],
      );
      await env.client.query(
        `insert into public.saves_current (user_id, data, restricted)
         select id, '{}'::jsonb, false
         from unnest($1::uuid[]) as id`,
        [bulkIds],
      );
      const bulkAtMs = Date.parse(seedNow) - 5_000;
      const bulkCounts = Object.fromEntries(
        EVENT1_TRIO_TARGETS.flatMap(t => [
          [`${t.fishId}:${t.form}`, 1],
          [`${t.fishId}:${t.form}:at`, bulkAtMs],
        ]),
      );
      await env.client.query(
        `insert into public.event_trio_progress (event_id, user_id, counts, completed_at, updated_at)
         select 'qa-trio', id, $2::jsonb, $3::timestamptz, $3::timestamptz
         from unnest($1::uuid[]) as id`,
        [bulkIds, JSON.stringify(bulkCounts), new Date(bulkAtMs).toISOString()],
      );

      const t0 = performance.now();
      await devManageEvent(database.withTransaction, member, [], 'trio', 'seedComplete', seedNow);
      await devManageEvent(database.withTransaction, member, [], 'trio', 'end', endNow);
      const revealed = await revealEventResult(database.db, member, false, 'qa-trio', endNow);
      const elapsedMs = performance.now() - t0;

      expect(revealed.ok).toBe(true);
      if (revealed.ok) {
        expect(['won', 'missed']).toContain(revealed.reveal.outcome);
      }
      expect(elapsedMs).toBeLessThan(1_000);

      const snap = await loadEventsSnapshot(database.db, member, false, endNow);
      expect(snap.trioById['qa-trio']?.eligibleCount).toBe(bulkCount + 1);
    } finally {
      await devManageEvent(database.withTransaction, member, [], 'trio', 'clear', endNow);
    }
  });
});

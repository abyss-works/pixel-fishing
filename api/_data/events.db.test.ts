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
  drawEventWinners,
  endAdminEventNow,
  listAdminEvents,
  listEventDraws,
  loadEventsSnapshot,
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

const seedMember = (nickname: string, look = { shirt: 0, pants: 0, outfit: 'base', hat: null as string | null, costume: null as string | null }) =>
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
    expect(updated?.title).toBe('삼총사를 낚아라 시즌1');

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

    const drawRes = await drawEventWinners(database.withTransaction, {
      eventId: 'trio-s1',
      count: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      rewardPins: ['PIN-TRIO-7777'],
      rewardExpiresAt: '2030-12-31',
      seed: 'seed-1',
    }, NOW);
    expect(drawRes).not.toBe('no-event');
    if (drawRes !== 'no-event') {
      expect(drawRes.eligibleCount).toBe(1);
      expect(drawRes.draws).toHaveLength(1);
      expect(drawRes.draws[0]).toMatchObject({
        eventId: 'trio-s1',
        userId: u1,
        rewardPin: 'PIN-TRIO-7777',
        rewardExpiresAt: '2030-12-31',
      });
      expect(drawRes.draws[0].mailId).toBeGreaterThan(0);
    }

    // 당첨자에게만 PIN이 노출되고 비당첨자에게는 노출되지 않는다
    const winnerSnap = await loadEventsSnapshot(database.db, u1, false, NOW);
    expect(winnerSnap.trio).toMatchObject({
      eventId: 'trio-s1',
      won: true,
      rewardPin: 'PIN-TRIO-7777',
      rewardExpiresAt: '2030-12-31',
    });
    expect(winnerSnap.trio?.slots.every(s => s.completed)).toBe(true);

    const nonWinnerSnap = await loadEventsSnapshot(database.db, u2, false, NOW);
    expect(nonWinnerSnap.trio).toMatchObject({
      eventId: 'trio-s1',
      won: false,
      rewardPin: null,
      rewardExpiresAt: null,
    });

    const drawsList = await listEventDraws(database.db, 'trio-s1');
    expect(drawsList).toHaveLength(1);

    await deleteUserEventRows(database.db, u1);
    expect(await listEventDraws(database.db, 'trio-s1')).toHaveLength(0);

    const list = await listAdminEvents(database.db);
    expect(list.some(e => e.id === 'trio-s1')).toBe(true);
    expect(await deleteAdminEvent(database.db, 'trio-s1')).toBe(true);
    expect(await deleteAdminEvent(database.db, 'trio-s1')).toBe(false);
  });

  it('챔피언십 순위(동점 선도달 우선)·look·정산 불변성과 행운왕 동점(총점→출석일→도달시각)을 검증한다', async () => {
    const lookA = { shirt: 2, pants: 7, outfit: 'vest', hat: 'cap-red', costume: null };
    const lookB = { shirt: 4, pants: 2, outfit: 'coat', hat: null, costume: null };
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
    expect(snapA.championship).toMatchObject({
      eventId: 'champ-1',
      score: 100,
      pendingGold: 90,
      pendingFame: 40,
      hatsGranted: [EVENT_HAT_IDS.normal],
      rank: 2,
    });
    expect(snapA.championship?.top.map(r => ({ nickname: r.nickname, rank: r.rank, look: r.look }))).toEqual([
      { nickname: '선수B', rank: 1, look: lookB },
      { nickname: '선수A', rank: 2, look: lookA },
    ]);

    const legacyScoreB = fortuneScoreOf({ day: '2030-03-05', kind: 'fish', index: 3 });
    const snapB = await loadEventsSnapshot(database.db, b, false, NOW);
    expect(snapB.draw).toMatchObject({
      eventId: 'luck-1',
      totalScore: legacyScoreB + 95,
      attendedDays: 2,
      won: false,
    });
    expect(snapB.draw?.days).toEqual([
      { day: '2030-03-05', kind: 'fish', index: 3, score: legacyScoreB },
      { day: '2030-03-06', kind: 'energy', index: 5, score: 95 },
    ]);
    expect(snapB.draw?.top[0]).toMatchObject({ userId: b, rank: 1, score: legacyScoreB + 95 });
    expect(snapB.draw?.rank).toBe(1);
  });

  it('행운왕 다수 당첨 추첨 시 1등이 탈락하지 않고 동점 티어 내에서만 잔여 인원을 추첨하며 seed와 drawn_by를 저장한다', async () => {
    const admin = await seedMember('운영자');
    const first = await seedMember('단독일등');
    const tieA = await seedMember('공동이등A');
    const tieB = await seedMember('공동이등B');
    const tieC = await seedMember('공동이등C');
    const fourth = await seedMember('오등참가자');

    await createAdminEvent(database.db, {
      id: 'luck-tie-2',
      kind: 'draw',
      title: '행운왕 동점 티어 테스트',
      description: '티어별 추첨',
      startsAt: '2030-03-07T21:00:00.000Z',
      endsAt: '2030-03-09T21:00:00.000Z',
      active: true,
      config: {},
    });

    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-03-08', 'fish', 5, 100, '2030-03-08T05:00:00Z'),
       ($1, '2030-03-09', 'fish', 5, 100, '2030-03-09T05:00:00Z'),
       ($2, '2030-03-08', 'fish', 3, 90, '2030-03-08T05:00:00Z'),
       ($2, '2030-03-09', 'fish', 3, 90, '2030-03-09T05:00:00Z'),
       ($3, '2030-03-08', 'fish', 3, 90, '2030-03-08T05:01:00Z'),
       ($3, '2030-03-09', 'fish', 3, 90, '2030-03-09T05:01:00Z'),
       ($4, '2030-03-08', 'fish', 3, 90, '2030-03-08T05:02:00Z'),
       ($4, '2030-03-09', 'fish', 3, 90, '2030-03-09T05:02:00Z'),
       ($5, '2030-03-08', 'fish', 3, 81, '2030-03-08T04:30:00Z'),
       ($5, '2030-03-09', 'fish', 3, 81, '2030-03-09T04:30:00Z')`,
      [first, tieA, tieB, tieC, fourth],
    );

    // seed 생략 시에도 비어 있지 않은 hex 감사 시드를 자동 생성해 event_draws에 저장한다
    const outcome = await drawEventWinners(database.withTransaction, {
      eventId: 'luck-tie-2',
      count: 2,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 500,
      drawnBy: admin,
    }, NOW);

    expect(outcome).not.toBe('no-event');
    if (outcome !== 'no-event') {
      expect(outcome.seed).toMatch(/^[0-9a-f]{16}$/);
      expect(outcome.eligibleCount).toBe(5);
      expect(outcome.draws).toHaveLength(2);
      const winnerIds = outcome.draws.map(d => d.userId);
      expect(winnerIds).toContain(first);
      const secondWinner = winnerIds.find(id => id !== first)!;
      expect([tieA, tieB, tieC]).toContain(secondWinner);
      expect(winnerIds).not.toContain(fourth);

      for (const row of outcome.draws) {
        expect(row.seed).toBe(outcome.seed);
        expect(row.drawnBy).toBe(admin);
      }

      const dbRows = await env.client.query<{ user_id: string; seed: string; drawn_by: string | null }>(
        `select user_id::text, seed, drawn_by::text from public.event_draws where event_id = 'luck-tie-2' order by id asc`,
      );
      expect(dbRows.rows).toHaveLength(2);
      for (const r of dbRows.rows) {
        expect(r.seed).toBe(outcome.seed);
        expect(r.drawn_by).toBe(admin);
      }
    }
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
    const boards = firstSnap.draw!.dayBoards;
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
    const lastBoard = lastSnap.draw!.dayBoards[0];
    expect(lastBoard.rows).toHaveLength(10);
    expect(lastBoard.rows.some(r => r.me)).toBe(false);
    expect(lastBoard.my).toEqual({ rank: 11, nickname: '보드11', score: 90, kind: 'fish', index: 3 });

    const absentSnap = await loadEventsSnapshot(database.db, absent, false, boardNow);
    const absentBoard = absentSnap.draw!.dayBoards[0];
    expect(absentBoard.my).toBeNull();
    expect(absentBoard.rows.some(r => r.userId === absent)).toBe(false);
    expect(absentBoard.attendedCount).toBe(11);

    // 예정일은 순위도 기록 인원도 없고, 오늘(05-01)은 기록이 없을 뿐 예정은 아니다
    expect(absentSnap.draw!.dayBoards[2]).toMatchObject({ upcoming: true, attendedCount: 0, rows: [], my: null });
    expect(absentSnap.draw!.dayBoards[1]).toMatchObject({ upcoming: false, attendedCount: 0, rows: [], my: null });
  });

  it('listVisibleLiveEvents는 예정·종료 이벤트의 active를 false로 내리고, trio claimedAt은 당첨 우편 수령/열람 여부를 반영한다', async () => {
    const winner = await seedMember('트리오당첨자');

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
      config: {},
    });

    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('evt-window-ended', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-03-04T00:00:00.000Z')`,
      [winner],
    );

    const drawGold = await drawEventWinners(database.withTransaction, {
      eventId: 'evt-window-ended',
      count: 1,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 300,
      seed: 'seed-claim-check',
    }, NOW);
    expect(drawGold).not.toBe('no-event');

    const beforeClaim = await loadEventsSnapshot(database.db, winner, false, NOW);
    const byId = new Map(beforeClaim.events.map(e => [e.id, e]));
    expect(byId.get('evt-window-live')?.active).toBe(true);
    expect(byId.get('evt-window-upcoming')?.active).toBe(false);
    expect(byId.get('evt-window-ended')?.active).toBe(false);
    expect(beforeClaim.trio?.won).toBe(true);
    expect(beforeClaim.trio?.claimedAt).toBeNull();

    // 당첨 우편 수령 시 trio.claimedAt이 채워진다
    if (drawGold !== 'no-event') {
      const mailId = drawGold.draws[0].mailId!;
      await env.client.query(
        `update public.mails set claimed_at = '2030-03-06T06:00:00.000Z', read_at = '2030-03-06T06:00:00.000Z' where id = $1`,
        [mailId],
      );
    }
    const afterClaim = await loadEventsSnapshot(database.db, winner, false, NOW);
    expect(afterClaim.trio?.won).toBe(true);
    expect(afterClaim.trio?.claimedAt).toBe('2030-03-06T06:00:00.000Z');

    // PIN 전용(첨부 없음) 당첨 우편은 열람 시각(read_at)이 trio.claimedAt에 반영된다
    const pinWinner = await seedMember('핀열람당첨자');
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('evt-window-ended', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-03-04T00:00:00.000Z')`,
      [pinWinner],
    );
    const drawPin = await drawEventWinners(database.withTransaction, {
      eventId: 'evt-window-ended',
      count: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      rewardPins: ['PIN-READ-CHECK'],
      seed: 'seed-pin-read-check',
    }, NOW);
    expect(drawPin).not.toBe('no-event');
    const beforeRead = await loadEventsSnapshot(database.db, pinWinner, false, NOW);
    expect(beforeRead.trio?.won).toBe(true);
    expect(beforeRead.trio?.claimedAt).toBeNull();
    if (drawPin !== 'no-event') {
      await env.client.query(
        `update public.mails set read_at = '2030-03-06T07:00:00.000Z' where id = $1`,
        [drawPin.draws[0].mailId!],
      );
    }
    const afterRead = await loadEventsSnapshot(database.db, pinWinner, false, NOW);
    expect(afterRead.trio?.won).toBe(true);
    expect(afterRead.trio?.claimedAt).toBe('2030-03-06T07:00:00.000Z');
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
    expect(snap.draw?.rank).toBe(1);
    expect(snap.draw?.top.map(r => r.userId)).toEqual([moreDays, fewerDaysA, fewerDaysB]);

    for (const seed of ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']) {
      await env.client.query(`delete from public.event_draws where event_id = 'luck-tie-days'`);
      const single = await drawEventWinners(database.withTransaction, {
        eventId: 'luck-tie-days',
        count: 1,
        rewardKind: 'gold',
        rewardId: null,
        rewardQty: 0,
        gold: 100,
        seed,
      }, '2030-03-16T00:00:00.000Z');
      expect(single).not.toBe('no-event');
      if (single !== 'no-event') {
        expect(single.draws.map(d => d.userId)).toEqual([moreDays]);
      }
    }

    await env.client.query(`delete from public.event_draws where event_id = 'luck-tie-days'`);
    const twoWinners = await drawEventWinners(database.withTransaction, {
      eventId: 'luck-tie-days',
      count: 2,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 100,
      seed: 'tier-two-seed',
    }, '2030-03-16T00:00:00.000Z');
    expect(twoWinners).not.toBe('no-event');
    if (twoWinners !== 'no-event') {
      const ids = twoWinners.draws.map(d => d.userId);
      expect(ids[0]).toBe(moreDays);
      expect([fewerDaysA, fewerDaysB]).toContain(ids[1]);
    }
  });
});

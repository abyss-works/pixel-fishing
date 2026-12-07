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
  listVisibleLiveEvents,
  loadEventsSnapshot,
  parseEventDrawInput,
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

    const drawRes = await drawEventWinners(database.withTransaction, {
      eventId: 'trio-s1',
      count: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      rewardExpiresAt: '2030-12-31',
      seed: 'seed-1',
    }, NOW);
    expect(drawRes).not.toBe('no-event');
    expect(drawRes).not.toBe('event-still-active');
    expect(drawRes).not.toBe('already-drawn');
    if (typeof drawRes === 'object') {
      expect(drawRes.eligibleCount).toBe(1);
      expect(drawRes.draws).toHaveLength(1);
      expect(drawRes.draws[0]).toMatchObject({
        eventId: 'trio-s1',
        userId: u1,
        rewardExpiresAt: '2030-12-31',
        imageAttachment: null,
      });
      expect(drawRes.draws[0].mailId).toBeGreaterThan(0);
    }

    // 당첨자에게만 유효기간·보상 정보가 노출되고 비당첨자에게는 노출되지 않는다
    const winnerSnap = await loadEventsSnapshot(database.db, u1, false, NOW);
    expect(winnerSnap.trioById['trio-s1']).toMatchObject({
      eventId: 'trio-s1',
      won: true,
      rewardExpiresAt: '2030-12-31',
      imageAttachment: null,
      myDrawReward: { kind: 'none', id: null, qty: 0, gold: 0 },
    });
    expect(winnerSnap.trioById['trio-s1']?.slots.every(s => s.completed)).toBe(true);

    const nonWinnerSnap = await loadEventsSnapshot(database.db, u2, false, NOW);
    expect(nonWinnerSnap.trioById['trio-s1']).toMatchObject({
      eventId: 'trio-s1',
      won: false,
      rewardExpiresAt: null,
      imageAttachment: null,
      myDrawReward: null,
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
    }, '2030-03-10T00:00:00.000Z');

    expect(typeof outcome).toBe('object');
    if (typeof outcome === 'object') {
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

  it('listVisibleLiveEvents는 예정·종료 이벤트의 active를 false로 내리고, trio claimedAt은 당첨 우편 수령/열람 여부를 반영한다', async () => {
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
    expect(typeof drawGold).toBe('object');

    const beforeClaim = await loadEventsSnapshot(database.db, winner, false, NOW);
    const byId = new Map(beforeClaim.events.map(e => [e.id, e]));
    expect(byId.get('evt-window-live')?.active).toBe(true);
    expect(byId.get('evt-window-upcoming')?.active).toBe(false);
    expect(byId.get('evt-window-ended')?.active).toBe(false);
    expect(beforeClaim.trioById['evt-window-ended']?.won).toBe(true);
    expect(beforeClaim.trioById['evt-window-ended']?.claimedAt).toBeNull();
    expect(beforeClaim.trioById['evt-window-ended']?.myDrawReward).toEqual({ kind: 'gold', id: null, qty: 0, gold: 300 });

    // 당첨 우편 수령 시 trio.claimedAt이 채워진다
    if (typeof drawGold === 'object') {
      const mailId = drawGold.draws[0].mailId!;
      await env.client.query(
        `update public.mails set claimed_at = '2030-03-06T06:00:00.000Z', read_at = '2030-03-06T06:00:00.000Z' where id = $1`,
        [mailId],
      );
    }
    const afterClaim = await loadEventsSnapshot(database.db, winner, false, NOW);
    expect(afterClaim.trioById['evt-window-ended']?.won).toBe(true);
    expect(afterClaim.trioById['evt-window-ended']?.claimedAt).toBe('2030-03-06T06:00:00.000Z');

    // 인게임 보상 없음(무첨부) 당첨 우편은 열람 시각(read_at)이 trio.claimedAt에 반영된다
    await env.client.query(`update public.live_events set active = false where id = 'evt-window-ended'`);
    await createAdminEvent(database.db, {
      id: 'evt-window-ended-notice',
      kind: 'trio',
      title: '최근 종료 안내 트리오',
      description: 'ended-notice',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T13:00:00.000Z',
      active: true,
      config: {},
    });
    const noticeWinner = await seedMember('안내열람당첨자');
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('evt-window-ended-notice', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-03-04T00:00:00.000Z')`,
      [noticeWinner],
    );
    const drawNotice = await drawEventWinners(database.withTransaction, {
      eventId: 'evt-window-ended-notice',
      count: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      seed: 'seed-notice-read-check',
    }, NOW);
    expect(typeof drawNotice).toBe('object');
    const beforeRead = await loadEventsSnapshot(database.db, noticeWinner, false, NOW);
    expect(beforeRead.trioById['evt-window-ended-notice']?.won).toBe(true);
    expect(beforeRead.trioById['evt-window-ended-notice']?.claimedAt).toBeNull();
    if (typeof drawNotice === 'object') {
      await env.client.query(
        `update public.mails set read_at = '2030-03-06T07:00:00.000Z' where id = $1`,
        [drawNotice.draws[0].mailId!],
      );
    }
    const afterRead = await loadEventsSnapshot(database.db, noticeWinner, false, NOW);
    expect(afterRead.trioById['evt-window-ended-notice']?.won).toBe(true);
    expect(afterRead.trioById['evt-window-ended-notice']?.claimedAt).toBe('2030-03-06T07:00:00.000Z');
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
      expect(typeof single).toBe('object');
      if (typeof single === 'object') {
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
    expect(typeof twoWinners).toBe('object');
    if (typeof twoWinners === 'object') {
      const ids = twoWinners.draws.map(d => d.userId);
      expect(ids[0]).toBe(moreDays);
      expect([fewerDaysA, fewerDaysB]).toContain(ids[1]);
    }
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

  it('drawEventWinners는 종료 전(event-still-active)·중복 추첨(already-drawn)을 막고 모자 첨부 및 PIN 전용 우편을 정상 발송한다', async () => {
    const u1 = await seedMember('가드유저1');
    const u2 = await seedMember('가드유저2');

    await createAdminEvent(database.db, {
      id: 'evt-guard-hat',
      kind: 'trio',
      title: '모자 추첨 테스트',
      description: '가드·모자',
      startsAt: '2030-07-01T00:00:00.000Z',
      endsAt: '2030-07-05T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('evt-guard-hat', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T00:00:00.000Z'),
       ('evt-guard-hat', $2, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T01:00:00.000Z')`,
      [u1, u2],
    );

    // 종료 전 추첨 거부
    const stillActive = await drawEventWinners(database.withTransaction, {
      eventId: 'evt-guard-hat',
      count: 1,
      rewardKind: 'hat',
      rewardId: 'cap-red',
      rewardQty: 1,
      gold: 0,
      seed: 'hat-seed',
    }, '2030-07-04T23:59:59.000Z');
    expect(stillActive).toBe('event-still-active');

    // 종료 후 모자 첨부 추첨 성공 및 public.mails.hats 확인
    const drawnHat = await drawEventWinners(database.withTransaction, {
      eventId: 'evt-guard-hat',
      count: 1,
      rewardKind: 'hat',
      rewardId: 'cap-red',
      rewardQty: 1,
      gold: 0,
      seed: 'hat-seed',
    }, '2030-07-05T00:00:00.000Z');
    expect(typeof drawnHat).toBe('object');
    if (typeof drawnHat === 'object') {
      expect(drawnHat.draws).toHaveLength(1);
      const mailId = drawnHat.draws[0].mailId;
      expect(mailId).toBeGreaterThan(0);
      const mailRow = await env.client.query<{ gold: string; items: unknown; hats: unknown }>(
        `select gold, items, hats from public.mails where id = $1`,
        [mailId],
      );
      expect(Number(mailRow.rows[0].gold)).toBe(0);
      expect(mailRow.rows[0].items).toEqual([]);
      expect(mailRow.rows[0].hats).toEqual(['cap-red']);
    }

    // 중복 추첨 거부
    const duplicateDraw = await drawEventWinners(database.withTransaction, {
      eventId: 'evt-guard-hat',
      count: 1,
      rewardKind: 'hat',
      rewardId: 'cap-red',
      rewardQty: 1,
      gold: 0,
      seed: 'hat-seed-2',
    }, '2030-07-05T01:00:00.000Z');
    expect(duplicateDraw).toBe('already-drawn');

    // 동시 추첨 경합 시 FOR UPDATE 잠금으로 정확히 1회만 성공하고 나머지는 already-drawn을 반환한다
    await createAdminEvent(database.db, {
      id: 'evt-guard-race',
      kind: 'trio',
      title: '동시 추첨 경합 테스트',
      description: '경합',
      startsAt: '2030-07-01T00:00:00.000Z',
      endsAt: '2030-07-05T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('evt-guard-race', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T00:00:00.000Z'),
       ('evt-guard-race', $2, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T01:00:00.000Z')`,
      [u1, u2],
    );
    const raceResults = await Promise.all([
      drawEventWinners(database.withTransaction, {
        eventId: 'evt-guard-race',
        count: 1,
        rewardKind: 'gold',
        rewardId: null,
        rewardQty: 0,
        gold: 100,
        seed: 'race-a',
      }, '2030-07-05T01:00:00.000Z'),
      drawEventWinners(database.withTransaction, {
        eventId: 'evt-guard-race',
        count: 1,
        rewardKind: 'gold',
        rewardId: null,
        rewardQty: 0,
        gold: 100,
        seed: 'race-b',
      }, '2030-07-05T01:00:00.000Z'),
    ]);
    expect(raceResults.filter(r => typeof r === 'object')).toHaveLength(1);
    expect(raceResults.filter(r => r === 'already-drawn')).toHaveLength(1);
    const raceRows = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.event_draws where event_id = 'evt-guard-race'`,
    );
    expect(raceRows.rows[0].n).toBe(1);

    // PIN 전용(gold=0, items=[], hats=[]) 우편 정상 INSERT 및 mail_id 연결
    await createAdminEvent(database.db, {
      id: 'evt-guard-pin',
      kind: 'trio',
      title: '안내 전용 추첨',
      description: '안내',
      startsAt: '2030-07-01T00:00:00.000Z',
      endsAt: '2030-07-05T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('evt-guard-pin', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-07-02T00:00:00.000Z')`,
      [u1],
    );
    const drawnNotice = await drawEventWinners(database.withTransaction, {
      eventId: 'evt-guard-pin',
      count: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      rewardExpiresAt: '2030-12-31',
      seed: 'notice-only-seed',
    }, '2030-07-05T02:00:00.000Z');
    expect(typeof drawnNotice).toBe('object');
    if (typeof drawnNotice === 'object') {
      const mailId = drawnNotice.draws[0].mailId;
      expect(mailId).toBeGreaterThan(0);
      const mailRow = await env.client.query<{ gold: string; items: unknown; hats: unknown; body: string }>(
        `select gold, items, hats, body from public.mails where id = $1`,
        [mailId],
      );
      expect(Number(mailRow.rows[0].gold)).toBe(0);
      expect(mailRow.rows[0].items).toEqual([]);
      expect(mailRow.rows[0].hats).toEqual([]);
      expect(mailRow.rows[0].body).toContain('유효기간: 2030-12-31');
      expect(mailRow.rows[0].body).toContain('우편함에 지급된 당첨 보상을 확인해 주세요.');
      expect(mailRow.rows[0].body).not.toContain('교환권 번호');
    }
  });

  it('loadTrioState는 eligibleCount(미완료·익명·제재 제외)와 공개 당첨자(drawn·drawnAt·winners)를 반환한다', async () => {
    const snapNow = '2030-08-10T05:00:00.000Z';
    const drawAt = '2030-08-10T04:00:00.000Z';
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
      title: '삼총사 공개 결과',
      description: '공개',
      startsAt: '2030-08-01T00:00:00.000Z',
      endsAt: '2030-08-10T00:00:00.000Z',
      active: true,
      config: {},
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

    const beforeDraw = await loadEventsSnapshot(database.db, u1, false, snapNow);
    expect(beforeDraw.trioById['trio-public-1']).toMatchObject({
      eventId: 'trio-public-1',
      eligibleCount: 2,
      drawn: false,
      drawnAt: null,
      winners: [],
      myDrawReward: null,
    });

    const drawn = await drawEventWinners(database.withTransaction, {
      eventId: 'trio-public-1',
      count: 2,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      seed: 'trio-pub-seed',
    }, drawAt);
    expect(typeof drawn).toBe('object');

    const afterDraw = await loadEventsSnapshot(database.db, incomplete, false, snapNow);
    expect(afterDraw.trioById['trio-public-1']).toMatchObject({
      eventId: 'trio-public-1',
      eligibleCount: 2,
      drawn: true,
      drawnAt: drawAt,
      won: false,
      imageAttachment: null,
      myDrawReward: null,
    });
    expect(afterDraw.trioById['trio-public-1']?.winners).toHaveLength(2);
    expect(afterDraw.trioById['trio-public-1']?.winners.map(w => w.rank)).toEqual([1, 2]);
    expect(afterDraw.trioById['trio-public-1']?.winners.map(w => w.nickname).sort()).toEqual(['트리오완주A', '트리오완주B']);
    for (const w of afterDraw.trioById['trio-public-1']!.winners) {
      expect('userId' in w).toBe(false);
      expect(w.me).toBe(false);
      expect(w.look).toEqual(w.nickname === '트리오완주A' ? look1 : look2);
    }

    // 당첨자 본인 조회 시 자신의 항목만 me: true이고 listEventDraws도 id ASC 순위와 일치한다
    const winnerSelfSnap = await loadEventsSnapshot(database.db, u1, false, snapNow);
    expect(winnerSelfSnap.trioById['trio-public-1']?.winners.map(w => ({ nickname: w.nickname, me: w.me }))).toEqual(
      afterDraw.trioById['trio-public-1']!.winners.map(w => ({ nickname: w.nickname, me: w.nickname === '트리오완주A' })),
    );
    const adminDraws = await listEventDraws(database.db, 'trio-public-1');
    expect(adminDraws).toHaveLength(2);
    expect(adminDraws[0].id).toBeLessThan(adminDraws[1].id);
    expect(adminDraws.map(d => d.nickname)).toEqual(afterDraw.trioById['trio-public-1']!.winners.map(w => w.nickname));
  });

  it('loadDrawState는 eligibleCount·tieCount·drawn·winners(점수/출석일/me)·동점 1위 단상 정합성·본인 유효기간/claimedAt을 반환한다', async () => {
    const snapNow = '2030-09-10T05:00:00.000Z';
    const drawAt = '2030-09-10T04:00:00.000Z';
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
      title: '행운왕 공개 결과',
      description: '동점 추첨',
      startsAt: '2030-09-07T21:00:00.000Z', // gameDay 2030-09-08
      endsAt: '2030-09-09T21:00:00.000Z',   // gameDay 2030-09-08..09
      active: true,
      config: {},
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
      rewardExpiresAt: null,
      imageAttachment: null,
      claimedAt: null,
      myDrawReward: null,
    });

    // tieA, tieB, tieC 모두 2일 190점 동률 (도달시각: A < B < C), lower는 180점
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

    const beforeDraw = await loadEventsSnapshot(database.db, tieA, false, snapNow);
    expect(beforeDraw.drawById['luck-public-1']?.eligibleCount).toBe(4);
    expect(beforeDraw.drawById['luck-public-1']?.tieCount).toBe(3);
    expect(beforeDraw.drawById['luck-public-1']?.drawn).toBe(false);
    expect(beforeDraw.drawById['luck-public-1']?.top[0].userId).toBe(tieA);

    // A가 아닌(도달시각 후순위인 B 또는 C) 당첨자가 뽑히는 시드를 선택해 단상 1위 재정렬을 결정적으로 검증
    let pickedWinnerId = tieA;
    let chosenMailId = 0;
    for (const seed of ['draw-tie-1', 'draw-tie-2', 'draw-tie-3', 'draw-tie-4', 'draw-tie-5', 'draw-tie-6']) {
      await env.client.query(`delete from public.event_draws where event_id = 'luck-public-1'`);
      const res = await drawEventWinners(database.withTransaction, {
        eventId: 'luck-public-1',
        count: 1,
        rewardKind: 'none',
        rewardId: null,
        rewardQty: 0,
        gold: 0,
        rewardExpiresAt: '2030-12-31',
        seed,
      }, drawAt);
      if (typeof res === 'object' && res.draws[0].userId !== tieA) {
        pickedWinnerId = res.draws[0].userId;
        chosenMailId = res.draws[0].mailId!;
        break;
      }
    }
    expect(pickedWinnerId).not.toBe(tieA);

    // 당첨자 스냅샷: top[0]이 추첨 당첨자로 정렬되고 winners에 score·attendedDays·me 포함, 본인 유효기간 노출
    const winnerSnap = await loadEventsSnapshot(database.db, pickedWinnerId, false, snapNow);
    expect(winnerSnap.drawById['luck-public-1']).toMatchObject({
      eventId: 'luck-public-1',
      eligibleCount: 4,
      tieCount: 3,
      drawn: true,
      drawnAt: drawAt,
      won: true,
      rewardExpiresAt: '2030-12-31',
      imageAttachment: null,
      claimedAt: null,
      myDrawReward: { kind: 'none', id: null, qty: 0, gold: 0 },
      rank: 1,
    });
    expect(winnerSnap.drawById['luck-public-1']?.top[0]).toMatchObject({ userId: pickedWinnerId, rank: 1, score: 190 });
    expect(winnerSnap.drawById['luck-public-1']?.winners).toEqual([
      {
        rank: 1,
        nickname: pickedWinnerId === tieB ? '행운동점B' : '행운동점C',
        look: pickedWinnerId === tieB ? lookB : lookC,
        me: true,
        score: 190,
        attendedDays: 2,
      },
    ]);

    // 무첨부 우편 열람 시 claimedAt 반영
    await env.client.query(
      `update public.mails set read_at = '2030-09-10T04:30:00.000Z' where id = $1`,
      [chosenMailId],
    );
    const afterReadSnap = await loadEventsSnapshot(database.db, pickedWinnerId, false, snapNow);
    expect(afterReadSnap.drawById['luck-public-1']?.claimedAt).toBe('2030-09-10T04:30:00.000Z');

    // 비당첨자에게는 유효기간·첨부가 노출되지 않고 winners[0].me는 false다
    const loserSnap = await loadEventsSnapshot(database.db, tieA, false, snapNow);
    expect(loserSnap.drawById['luck-public-1']).toMatchObject({
      eligibleCount: 4,
      drawn: true,
      drawnAt: drawAt,
      tieCount: 3,
      won: false,
      rewardExpiresAt: null,
      imageAttachment: null,
      claimedAt: null,
      myDrawReward: null,
    });
    expect(loserSnap.drawById['luck-public-1']?.winners[0]?.me).toBe(false);
    expect(loserSnap.drawById['luck-public-1']?.top[0].userId).toBe(pickedWinnerId);
  });

  it('행운왕 유첨부 당첨 우편은 열람(read_at)만으로 수령 처리되지 않고 claimed_at이 채워져야 반영된다', async () => {
    const snapNow = '2030-10-10T05:00:00.000Z';
    const drawAt = '2030-10-10T04:00:00.000Z';
    const u = await seedMember('행운첨부유저');

    await env.client.query(`update public.live_events set active = false where kind = 'draw'`);
    await createAdminEvent(database.db, {
      id: 'luck-attached-1',
      kind: 'draw',
      title: '행운왕 첨부 보상',
      description: '골드 첨부',
      startsAt: '2030-10-07T21:00:00.000Z',
      endsAt: '2030-10-09T21:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-10-08', 'fish', 5, 95, '2030-10-08T05:00:00Z')`,
      [u],
    );

    const drawn = await drawEventWinners(database.withTransaction, {
      eventId: 'luck-attached-1',
      count: 1,
      rewardKind: 'gold',
      rewardId: null,
      rewardQty: 0,
      gold: 500,
      seed: 'luck-attached-seed',
    }, drawAt);
    expect(typeof drawn).toBe('object');
    const mailId = typeof drawn === 'object' ? drawn.draws[0].mailId! : 0;

    // 첨부(gold > 0) 우편을 열람만 했을 때는 claimedAt이 null이어야 한다
    await env.client.query(
      `update public.mails set read_at = '2030-10-10T04:10:00.000Z' where id = $1`,
      [mailId],
    );
    const readOnlySnap = await loadEventsSnapshot(database.db, u, false, snapNow);
    expect(readOnlySnap.drawById['luck-attached-1']?.won).toBe(true);
    expect(readOnlySnap.drawById['luck-attached-1']?.claimedAt).toBeNull();
    expect(readOnlySnap.drawById['luck-attached-1']?.myDrawReward).toEqual({ kind: 'gold', id: null, qty: 0, gold: 500 });

    // 의상/코스튬 첨부만 있는 경우에도 read_at으로 오판하지 않는다
    await env.client.query(
      `update public.mails set gold = 0, costumes = '["snowman"]'::jsonb where id = $1`,
      [mailId],
    );
    const costumeReadOnlySnap = await loadEventsSnapshot(database.db, u, false, snapNow);
    expect(costumeReadOnlySnap.drawById['luck-attached-1']?.claimedAt).toBeNull();

    // 실제 수령(claimed_at) 기록 후 claimedAt이 반영된다
    await env.client.query(
      `update public.mails set claimed_at = '2030-10-10T04:20:00.000Z' where id = $1`,
      [mailId],
    );
    const claimedSnap = await loadEventsSnapshot(database.db, u, false, snapNow);
    expect(claimedSnap.drawById['luck-attached-1']?.claimedAt).toBe('2030-10-10T04:20:00.000Z');
  });

  it('추첨 시 DB reward_pin은 항상 null로 저장되고, 기본 본문·커스텀 본문 유효기간 보강 및 중복 방지를 검증한다', async () => {
    const drawAt = '2030-11-10T04:00:00.000Z';
    const u1 = await seedMember('본문검증유저1');
    const u2 = await seedMember('본문검증유저2');

    // 부분 첨부 검증: rewardAttachmentIds가 비어 있지 않은데 count보다 적으면 null
    const sampleAttA = '00000000-0000-4000-8000-000000000001';
    const sampleAttB = '00000000-0000-4000-8000-000000000002';
    expect(parseEventDrawInput({ id: 'evt-att-check', count: 2, rewardAttachmentIds: [sampleAttA] })).toBeNull();
    expect(parseEventDrawInput({ id: 'evt-att-check', count: 2, rewardAttachmentIds: [sampleAttA, sampleAttB] })).not.toBeNull();
    expect(parseEventDrawInput({ id: 'evt-att-check', count: 2, rewardAttachmentIds: [] })).not.toBeNull();

    // 1) 무첨부 trio 추첨: DB reward_pin IS NULL, 기본 본문에 구형 교환권 번호 문구 없음
    await createAdminEvent(database.db, {
      id: 'trio-no-pin',
      kind: 'trio',
      title: '무첨부 트리오',
      description: '무첨부',
      startsAt: '2030-11-01T00:00:00.000Z',
      endsAt: '2030-11-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('trio-no-pin', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-11-02T00:00:00.000Z')`,
      [u1],
    );
    const noAttRes = await drawEventWinners(database.withTransaction, {
      eventId: 'trio-no-pin',
      count: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      seed: 'no-att-seed',
    }, drawAt);
    expect(typeof noAttRes).toBe('object');
    if (typeof noAttRes === 'object') {
      expect(noAttRes.draws).toHaveLength(1);
      expect(noAttRes.draws[0].imageAttachment).toBeNull();
      const rawDraw = await env.client.query<{ reward_pin: string | null }>(
        `select reward_pin from public.event_draws where id = $1`,
        [noAttRes.draws[0].id],
      );
      expect(rawDraw.rows[0].reward_pin).toBeNull();
      const mailRow = await env.client.query<{ body: string }>(
        `select body from public.mails where id = $1`,
        [noAttRes.draws[0].mailId],
      );
      expect(mailRow.rows[0].body).toContain('우편함에 지급된 당첨 보상을 확인해 주세요.');
      expect(mailRow.rows[0].body).not.toContain('교환권 번호');
    }

    // 2) 사용자 지정 mailBody에 유효기간이 누락되면 유효기간 줄을 본문 끝에 덧붙인다
    await createAdminEvent(database.db, {
      id: 'trio-custom-body',
      kind: 'trio',
      title: '커스텀 본문 트리오',
      description: '본문 유효기간 보강',
      startsAt: '2030-11-01T00:00:00.000Z',
      endsAt: '2030-11-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('trio-custom-body', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-11-02T00:00:00.000Z'),
       ('trio-custom-body', $2, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-11-02T01:00:00.000Z')`,
      [u1, u2],
    );
    const customBodyRes = await drawEventWinners(database.withTransaction, {
      eventId: 'trio-custom-body',
      count: 2,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      rewardExpiresAt: '2030-12-31',
      mailBody: '참여해 주셔서 감사합니다! 경품을 확인해 주세요.',
      seed: 'custom-body-seed',
    }, drawAt);
    expect(typeof customBodyRes).toBe('object');
    if (typeof customBodyRes === 'object') {
      expect(customBodyRes.draws).toHaveLength(2);
      for (const d of customBodyRes.draws) {
        const mailRow = await env.client.query<{ body: string }>(
          `select body from public.mails where id = $1`,
          [d.mailId],
        );
        expect(mailRow.rows[0].body).toBe('참여해 주셔서 감사합니다! 경품을 확인해 주세요.\n\n유효기간: 2030-12-31');
      }
    }

    // 3) 사용자 지정 mailBody에 이미 유효기간이 들어 있으면 중복 추가하지 않는다
    await createAdminEvent(database.db, {
      id: 'trio-custom-body-inline',
      kind: 'trio',
      title: '커스텀 본문 인라인 유효기간',
      description: '중복 방지',
      startsAt: '2030-11-01T00:00:00.000Z',
      endsAt: '2030-11-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('trio-custom-body-inline', $1, '{"mackerel:normal":1,"squid:normal":1,"sailfish:normal":1}'::jsonb, '2030-11-02T00:00:00.000Z')`,
      [u1],
    );
    const inlineBody = '당첨 축하! 기프티콘은 2030-12-31 까지 사용해 주세요.';
    const inlineRes = await drawEventWinners(database.withTransaction, {
      eventId: 'trio-custom-body-inline',
      count: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      rewardExpiresAt: '2030-12-31',
      mailBody: inlineBody,
      seed: 'inline-body-seed',
    }, drawAt);
    expect(typeof inlineRes).toBe('object');
    if (typeof inlineRes === 'object') {
      const mailRow = await env.client.query<{ body: string }>(
        `select body from public.mails where id = $1`,
        [inlineRes.draws[0].mailId],
      );
      expect(mailRow.rows[0].body).toBe(inlineBody);
    }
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

  it('costume·boatSkin 추첨 우편 발송·myDrawReward 반환과 추첨 완료 후 수정 잠금(already-drawn)을 검증한다', async () => {
    const drawAt = '2031-02-11T04:00:00.000Z';
    const snapNow = '2031-02-11T05:00:00.000Z';
    const u1 = await seedMember('코스튬당첨');
    const u2 = await seedMember('배스킨당첨');

    await env.client.query(`update public.live_events set active = false`);

    // 1) trio 이벤트에 costume(angler-champion) 추첨
    await createAdminEvent(database.db, {
      id: 'trio-costume-draw',
      kind: 'trio',
      title: '코스튬 포획',
      description: '코스튬 보상',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: true,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }] },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('trio-costume-draw', $1, '{"crucian:normal":1}'::jsonb, '2031-02-02T00:00:00.000Z')`,
      [u1],
    );

    const costumeRes = await drawEventWinners(database.withTransaction, {
      eventId: 'trio-costume-draw',
      count: 1,
      rewardKind: 'costume',
      rewardId: 'angler-champion',
      rewardQty: 1,
      gold: 0,
      seed: 'costume-draw-seed',
    }, drawAt);
    expect(typeof costumeRes).toBe('object');
    if (typeof costumeRes === 'object') {
      expect(costumeRes.draws[0]).toMatchObject({
        userId: u1,
        rewardKind: 'costume',
        rewardId: 'angler-champion',
        rewardQty: 1,
        gold: 0,
      });
      const mailRow = await env.client.query<{ costumes: unknown; boat_skins: unknown }>(
        `select costumes, boat_skins from public.mails where id = $1`,
        [costumeRes.draws[0].mailId],
      );
      expect(mailRow.rows[0]).toEqual({ costumes: ['angler-champion'], boat_skins: [] });
    }

    // 2) draw 이벤트에 boatSkin(angler-raft) 추첨
    await createAdminEvent(database.db, {
      id: 'luck-boat-draw',
      kind: 'draw',
      title: '배 스킨 행운왕',
      description: '배 스킨 보상',
      startsAt: '2031-02-07T21:00:00.000Z',
      endsAt: '2031-02-09T21:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at)
       values ($1, '2031-02-08', 'fish', 5, 99, '2031-02-08T05:00:00Z')`,
      [u2],
    );

    const boatRes = await drawEventWinners(database.withTransaction, {
      eventId: 'luck-boat-draw',
      count: 1,
      rewardKind: 'boatSkin',
      rewardId: 'angler-raft',
      rewardQty: 1,
      gold: 250,
      seed: 'boat-draw-seed',
    }, drawAt);
    expect(typeof boatRes).toBe('object');
    if (typeof boatRes === 'object') {
      expect(boatRes.draws[0]).toMatchObject({
        userId: u2,
        rewardKind: 'boatSkin',
        rewardId: 'angler-raft',
        rewardQty: 1,
        gold: 250,
      });
      const mailRow = await env.client.query<{ gold: string; costumes: unknown; boat_skins: unknown }>(
        `select gold, costumes, boat_skins from public.mails where id = $1`,
        [boatRes.draws[0].mailId],
      );
      expect(Number(mailRow.rows[0].gold)).toBe(250);
      expect(mailRow.rows[0].costumes).toEqual([]);
      expect(mailRow.rows[0].boat_skins).toEqual(['angler-raft']);
    }

    // 3) 스냅샷 myDrawReward 확인: 본인만 받고 비당첨자는 null
    const snapU1 = await loadEventsSnapshot(database.db, u1, false, snapNow);
    expect(snapU1.trioById['trio-costume-draw']?.myDrawReward).toEqual({
      kind: 'costume', id: 'angler-champion', qty: 1, gold: 0,
    });
    expect(snapU1.drawById['luck-boat-draw']?.myDrawReward).toBeNull();

    const snapU2 = await loadEventsSnapshot(database.db, u2, false, snapNow);
    expect(snapU2.trioById['trio-costume-draw']?.myDrawReward).toBeNull();
    expect(snapU2.drawById['luck-boat-draw']?.myDrawReward).toEqual({
      kind: 'boatSkin', id: 'angler-raft', qty: 1, gold: 250,
    });

    // 4) 추첨 완료 이벤트 수정 잠금: title·description·active 변경(키 순서만 다른 동일 config 포함)은 허용
    const metaUpdated = await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '코스튬 포획(마감)',
      description: '당첨 발표 완료',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: false,
      config: { targets: [{ form: 'normal', fishId: 'crucian' }] },
    });
    expect(typeof metaUpdated === 'object' && metaUpdated !== null ? metaUpdated.title : null).toBe('코스튬 포획(마감)');

    // startsAt·endsAt·config 변경은 already-drawn 거부
    expect(await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '코스튬 포획(마감)',
      description: '기간 변경 시도',
      startsAt: '2031-02-02T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: false,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }] },
    })).toBe('already-drawn');

    expect(await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '코스튬 포획(마감)',
      description: '종료 변경 시도',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-12T00:00:00.000Z',
      active: false,
      config: { targets: [{ fishId: 'crucian', form: 'normal' }] },
    })).toBe('already-drawn');

    expect(await updateAdminEvent(database.db, {
      id: 'trio-costume-draw',
      title: '코스튬 포획(마감)',
      description: '설정 변경 시도',
      startsAt: '2031-02-01T00:00:00.000Z',
      endsAt: '2031-02-10T00:00:00.000Z',
      active: false,
      config: { targets: [{ fishId: 'minnow', form: 'normal' }] },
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
});

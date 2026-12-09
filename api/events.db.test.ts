// 라이브 이벤트 API(GET /api/events)와 /api/action 이벤트 1·2 원자적 실행 통합 테스트.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT_FISH, EVENT2_SETTLEMENT_RATES, EVENT_HAT_IDS } from '../src/game/content/eventFish.js';
import { SNAPSHOT_EVERY } from '../src/game/rules/balance.js';
import type { GameState } from '../src/game/rules/logic.js';
import { createDatabase } from './_db/client.js';
import type { Database } from './_db/client.js';
import { createAdminEvent, listAdminEvents, loadAdminEventDraws, updateAdminEvent } from './_data/events.js';
import { provideNotify } from './_server/livePresence.js';
import type { ServerMessage } from '../src/game/rules/live.js';
import {
  callAction, captureRealClock, seedUser, seededRandom, sessionHeaders, startActionEnv, testUid, userToken,
} from './_dbTest/actionHarness.js';
import type { ActionEnv, SeedOptions } from './_dbTest/actionHarness.js';
import eventsHandler from './events.js';

const NOW = '2030-03-06T05:30:00.000Z';
let env: ActionEnv;
let database: Database;
let nextUid = 2301;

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
  vi.spyOn(Math, 'random').mockImplementation(seededRandom(123));
  return () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  };
});

const seedMember = (opts: SeedOptions = {}) =>
  seedUser(env.client, { uid: testUid(nextUid++), email: `events-api-${nextUid}@example.test`, ...opts });

const seedGuest = (opts: SeedOptions = {}) =>
  seedUser(env.client, { uid: testUid(nextUid++), email: null, ...opts });

const rewind = (uid: string) =>
  env.client.query(`update public.saves_current set updated_at = '2026-01-01T00:00:00Z', last_catch_at = null where user_id = $1`, [uid]);

async function callEvents(token: string | null, method = 'GET', body?: unknown) {
  const out = { status: 0, body: undefined as unknown, headers: {} as Record<string, string> };
  const res = {
    setHeader(k: string, v: string) { out.headers[k.toLowerCase()] = v; },
    status(c: number) { out.status = c; return res; },
    json(b: unknown) { out.body = b; },
  };
  await eventsHandler({ method, headers: sessionHeaders(token), body } as never, res as never);
  return out;
}

describe('GET /api/events 및 이벤트 1·2 액션', () => {
  it('비로그인 401, 게스트는 활성 목록만 반환하고 진행/순위/당첨 정보는 null로 숨긴다', async () => {
    await createAdminEvent(database.db, {
      id: 'evt-trio-live',
      kind: 'trio',
      title: '삼총사',
      description: '설명',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: '2030-03-10T00:00:00.000Z',
      active: true,
      config: {},
    });
    await createAdminEvent(database.db, {
      id: 'evt-champ-live',
      kind: 'championship',
      title: '강태공 대회',
      description: '설명',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: '2030-03-10T00:00:00.000Z',
      active: true,
      config: {},
    });

    expect(await callEvents(null)).toMatchObject({ status: 401, body: { error: 'unauthorized' } });

    const guestUid = await seedGuest({ state: {} });
    const guestRes = await callEvents(userToken(guestUid));
    expect(guestRes.status).toBe(200);
    expect(guestRes.headers['cache-control']).toBe('private, no-store');
    expect(guestRes.body).toMatchObject({
      now: NOW,
      trioById: {},
      championshipById: {},
      drawById: {},
      trio: null,
      championship: null,
      draw: null,
    });
    expect((guestRes.body as { events: { id: string }[] }).events.map(e => e.id)).toEqual(
      expect.arrayContaining(['evt-trio-live', 'evt-champ-live']),
    );
  });

function mockRngSeq(seq: readonly number[], fallback = 0.5): void {
  let idx = 0;
  vi.spyOn(Math, 'random').mockImplementation(() => seq[idx++] ?? fallback);
}

  it('이벤트 1(trio)은 fastCatch와 !fastCatch(스냅샷 경계)에서 일치하는 어종·형태만 기록하고 게스트는 제외한다', async () => {
    const memberFast = await seedMember({ state: { boat: 1, rod: 10 } });
    const memberFull = await seedMember({ state: { boat: 1, rod: 10 }, version: SNAPSHOT_EVERY - 1 });
    const guestUid = await seedGuest({ state: { boat: 1, rod: 10 } });

    await env.client.query(`update public.live_events set active = false where id = 'evt-trio-live'`);
    await createAdminEvent(database.db, {
      id: 'evt-trio-pond',
      kind: 'trio',
      title: '연못 삼총사',
      description: '연못',
      startsAt: '2030-03-05T00:00:00.000Z',
      endsAt: '2030-03-10T00:00:00.000Z',
      active: true,
      config: {
        targets: [
          { fishId: 'crucian', form: 'normal' },
          { fishId: 'minnow', form: 'variant' },
          { fishId: 'loach', form: 'normal' },
        ],
      },
    });

    // 1. fastCatch: 첫 포획이므로 ensureFortune(3회) + rollFish(2회: common, crucian) + rollCatchExtras(size 2회, form 0.5 -> normal)
    mockRngSeq([0.1, 0.1, 0.1, 0.01, 0.01, 0.5, 0.5, 0.5]);
    const cFast = await callAction(userToken(memberFast), { type: 'catch', spot: 'pond', judgment: 'good' });
    expect(cFast.status).toBe(200);
    // 2. !fastCatch (version = SNAPSHOT_EVERY - 1)
    mockRngSeq([0.1, 0.1, 0.1, 0.01, 0.01, 0.5, 0.5, 0.5]);
    const cFull = await callAction(userToken(memberFull), { type: 'catch', spot: 'pond', judgment: 'good' });
    expect(cFull.status).toBe(200);
    // 3. 게스트는 마을에서 낚아도 집계하지 않는다
    mockRngSeq([0.1, 0.1, 0.1, 0.01, 0.01, 0.5, 0.5, 0.5]);
    expect((await callAction(userToken(guestUid), { type: 'catch', spot: 'pond', judgment: 'good' })).status).toBe(200);
    // 4. minnow가 normal 형태로 잡히면 variant 슬롯에 기록되지 않는다 (이미 운세 뽑았으므로 5회 소비)
    await rewind(memberFast);
    mockRngSeq([0.5, 0.4, 0.5, 0.5, 0.99]);
    await callAction(userToken(memberFast), {
      type: 'catch', spot: 'pond', judgment: 'good',
    });

    const trioRows = await env.client.query<{ event_id: string; user_id: string; counts: Record<string, number> }>(
      `select event_id, user_id::text, counts from public.event_trio_progress where event_id = 'evt-trio-pond'`,
    );
    expect(trioRows.rows.map(r => r.user_id).sort()).toEqual([memberFast, memberFull].sort());
    const fastRow = trioRows.rows.find(r => r.user_id === memberFast)!;
    expect(fastRow.counts['crucian:normal']).toBe(1);
    expect(fastRow.counts['minnow:variant']).toBeUndefined();

    const snap = await callEvents(userToken(memberFast));
    expect(snap.status).toBe(200);
    const body = snap.body as {
      trioById: Record<string, {
        eventId: string;
        slots: Array<{ fishId: string; form: string; completed: boolean; completedAt: string | null }>;
        completedAt: string | null;
      }>;
      trio: {
        eventId: string;
        slots: Array<{ fishId: string; form: string; completed: boolean; completedAt: string | null }>;
        completedAt: string | null;
      } | null;
    };
    const trioState = body.trioById['evt-trio-pond'];
    expect(trioState?.eventId).toBe('evt-trio-pond');
    expect(trioState?.slots[0]).toMatchObject({ fishId: 'crucian', form: 'normal', completed: true });
    expect(trioState?.slots[0].completedAt).not.toBeNull();
    expect(trioState?.slots[1]).toMatchObject({ fishId: 'minnow', form: 'variant', completed: false, completedAt: null });
    expect(trioState?.completedAt).toBeNull();
    expect(body.trio).toEqual(trioState);
  });

  it('이벤트 2(championship) 입퇴장·Lv20 페이싱·전용어획·저금통 정산·한정모자 지급·정규표 비오염을 검증한다', async () => {
    const uid = await seedMember({ state: { boat: 3, rod: 50, gold: 100, fame: 10 } });

    // 구역 입장 → championship 이동
    const enterRes = await callAction(userToken(uid), { type: 'enterEventZone', eventId: 'evt-champ-live' });
    expect(enterRes.status).toBe(200);
    const enterPatch = (enterRes.body as { patch: { scalars: { location: unknown; eventReturn: unknown } } }).patch;
    expect(enterPatch.scalars.location).toEqual({
      kind: 'region', id: 'championship',
    });
    // 입장 전 장소(신규 세이브 기본값인 마을)를 퇴장 복귀 자리로 남긴다
    expect(enterPatch.scalars.eventReturn).toEqual({ kind: 'region', id: 'village' });

    // championship 첫 어획 (수동 good -> perfect 주장해도 Lv20 스펙이라 red=0이므로 good 강등)
    mockRngSeq([0.01, 0.01, 0.5, 0.5, 0.5]); // common 첫 어종(event-boxfish, 10점), normal form
    const catch1 = await callAction(userToken(uid), { type: 'catch', spot: 'championship', judgment: 'perfect' });
    expect(catch1.status).toBe(200);
    const catch1Body = catch1.body as { result: { type: string; fishId: string; info: { form: string } } };
    expect(catch1Body.result.type).toBe('catch');
    expect(catch1Body.result.fishId).toBe(EVENT_FISH[0].id);
    expect(catch1Body.result.info.form).toBe('normal');

    // Lv20 페이싱 검사 — 1초 뒤 바로 재캐치하면 429 too-fast (rod=50이어도 Lv20 기준 2.3s+ 필요)
    vi.setSystemTime(Date.parse(NOW) + 1000);
    const tooFast = await callAction(userToken(uid), { type: 'catch', spot: 'championship', judgment: 'auto' });
    expect(tooFast).toMatchObject({ status: 429, body: { error: 'too-fast' } });

    // 정규 fish_instances, records, saves_current.gold/fame 비오염 확인
    const bagCount = await env.client.query<{ n: number }>('select count(*)::int as n from public.fish_instances where user_id = $1', [uid]);
    const recCount = await env.client.query<{ n: number }>('select count(*)::int as n from public.records where user_id = $1', [uid]);
    const saveRow = await env.client.query<{ gold: string; fame: string; data: GameState }>(
      'select gold, fame, data from public.saves_current where user_id = $1', [uid],
    );
    expect(bagCount.rows[0].n).toBe(0);
    expect(recCount.rows[0].n).toBe(0);
    expect(Number(saveRow.rows[0].gold)).toBe(100);
    expect(Number(saveRow.rows[0].fame)).toBe(10);

    // boat=3 manual 10점당 208G, 4명성 적립 확인
    const expectedGold = Math.floor((EVENT_FISH[0].score * EVENT2_SETTLEMENT_RATES.manual[3]) / 10);
    const expectedFame = Math.floor((EVENT_FISH[0].score * EVENT2_SETTLEMENT_RATES.fame) / 10);

    const beforeSettleMeta = await env.client.query<{ score: number; dex: Record<string, unknown>; updated_at: Date }>(
      `select score, dex, updated_at from public.event_championship_scores where event_id = 'evt-champ-live' and user_id = $1`,
      [uid],
    );

    // 정산 동시성: 두 번 동시에 보내면 한 번만 지급된다 (타이밍에 따라 409 conflict 또는 422 event-nothing-to-settle)
    const settleResults = await Promise.all([
      callAction(userToken(uid), { type: 'settleEventReward' }),
      callAction(userToken(uid), { type: 'settleEventReward' }),
    ]);
    const okSettles = settleResults.filter(r => r.status === 200);
    const failedSettles = settleResults.filter(r => r.status !== 200);
    expect(okSettles).toHaveLength(1);
    expect([409, 422]).toContain(failedSettles[0].status);
    const okSettle = okSettles[0];
    expect((okSettle.body as { result: unknown }).result).toEqual({
      type: 'eventSettle',
      eventId: 'evt-champ-live',
      gold: expectedGold,
      fame: expectedFame,
    });
    const afterSettleSave = await env.client.query<{ gold: string; fame: string }>(
      'select gold, fame from public.saves_current where user_id = $1', [uid],
    );
    expect(Number(afterSettleSave.rows[0].gold)).toBe(100 + expectedGold);
    expect(Number(afterSettleSave.rows[0].fame)).toBe(10 + expectedFame);

    // 정산 뒤 score, dex, updated_at 보존 확인
    const afterSettleMeta = await env.client.query<{ score: number; dex: Record<string, unknown>; updated_at: Date }>(
      `select score, dex, updated_at from public.event_championship_scores where event_id = 'evt-champ-live' and user_id = $1`,
      [uid],
    );
    expect(afterSettleMeta.rows[0].score).toBe(beforeSettleMeta.rows[0].score);
    expect(afterSettleMeta.rows[0].dex).toEqual(beforeSettleMeta.rows[0].dex);
    expect(afterSettleMeta.rows[0].updated_at.toISOString()).toBe(beforeSettleMeta.rows[0].updated_at.toISOString());

    // 다시 정산하면 422 event-nothing-to-settle
    expect(await callAction(userToken(uid), { type: 'settleEventReward' }))
      .toMatchObject({ status: 422, body: { error: 'event-nothing-to-settle' } });

    // 일반 8종 미리 채워 두고 9번째 어종 포획 시 '천지 강태공 삿갓' 원자적 지급
    const preDex = Object.fromEntries(EVENT_FISH.slice(1).map(f => [f.id, { normal: 1, variant: 0 }]));
    await env.client.query(
      `update public.event_championship_scores set dex = $2::jsonb where event_id = 'evt-champ-live' and user_id = $1`,
      [uid, JSON.stringify(preDex)],
    );
    await rewind(uid);
    mockRngSeq([0.01, 0.01, 0.5, 0.5, 0.5]); // event-boxfish normal -> 9/9 완성!
    expect((await callAction(userToken(uid), { type: 'catch', spot: 'championship', judgment: 'auto' })).status).toBe(200);

    const afterHatSave = await env.client.query<{ data: GameState }>(
      'select data from public.saves_current where user_id = $1', [uid],
    );
    const afterHatScore = await env.client.query<{ hats_granted: string[] }>(
      `select hats_granted from public.event_championship_scores where event_id = 'evt-champ-live' and user_id = $1`, [uid],
    );
    expect(afterHatSave.rows[0].data.hats).toContain(EVENT_HAT_IDS.normal);
    expect(afterHatScore.rows[0].hats_granted).toContain(EVENT_HAT_IDS.normal);

    // GET /api/events 스냅샷에서 순위·점수·도감·모자 확인
    const memberSnap = await callEvents(userToken(uid));
    expect(memberSnap.status).toBe(200);
    expect(memberSnap.body).toMatchObject({
      championshipById: {
        'evt-champ-live': {
          eventId: 'evt-champ-live',
          score: EVENT_FISH[0].score * 2,
          catches: 2,
          rank: 1,
          participantCount: 1,
          hatsGranted: [EVENT_HAT_IDS.normal],
        },
      },
      championship: {
        eventId: 'evt-champ-live',
        score: EVENT_FISH[0].score * 2,
        catches: 2,
        rank: 1,
        participantCount: 1,
        hatsGranted: [EVENT_HAT_IDS.normal],
      },
    });

    // 구역 퇴장 → 입장 전 장소인 마을로 복귀하고 복귀 자리를 비운다
    const leaveRes = await callAction(userToken(uid), { type: 'leaveEventZone' });
    expect(leaveRes.status).toBe(200);
    const leavePatch = (leaveRes.body as { patch: { scalars: { location: unknown; eventReturn: unknown } } }).patch;
    expect(leavePatch.scalars.location).toEqual({ kind: 'region', id: 'village' });
    expect(leavePatch.scalars.eventReturn).toBeNull();
  });

  it('eventDex는 종료 7일 경과 과거 회차를 포함해 전 회차 도감을 누적 합산하고 최신순 출현 이력(미래 제외)·게스트 빈 counts를 반환한다', async () => {
    await createAdminEvent(database.db, {
      id: 'evt-champ-past-old',
      kind: 'championship',
      title: '지난 겨울 대회',
      description: '종료 7일 경과',
      startsAt: '2030-02-01T00:00:00.000Z',
      endsAt: '2030-02-10T00:00:00.000Z',
      active: false,
      config: {},
    });
    await createAdminEvent(database.db, {
      id: 'evt-champ-future',
      kind: 'championship',
      title: '다가올 대회',
      description: '미래 미시작',
      startsAt: '2030-03-20T00:00:00.000Z',
      endsAt: '2030-03-25T00:00:00.000Z',
      active: true,
      config: {},
    });

    const memberUid = await seedMember({ state: { boat: 1, rod: 20 } });
    const guestUid = await seedGuest({ state: {} });

    await env.client.query(
      `insert into public.event_championship_scores (event_id, user_id, score, catches, dex)
       values
         ('evt-champ-past-old', $1, 100, 3, $2::jsonb),
         ('evt-champ-live', $1, 50, 2, $3::jsonb)`,
      [
        memberUid,
        JSON.stringify({
          'event-boxfish': { normal: 2, variant: 1 },
          'event-glaaki': { normal: 1, variant: 0 },
        }),
        JSON.stringify({
          'event-boxfish': { normal: 1, variant: 2 },
          'event-snow-smelt': { normal: 3, variant: 0 },
        }),
      ],
    );

    const memberSnap = await callEvents(userToken(memberUid));
    expect(memberSnap.status).toBe(200);
    const memberDex = (memberSnap.body as {
      eventDex: {
        counts: Record<string, { normal: number; variant: number }>;
        appearances: Record<string, Array<{ eventId: string; title: string; startsAt: string; endsAt: string }>>;
      };
    }).eventDex;

    expect(memberDex.counts).toEqual({
      'event-boxfish': { normal: 3, variant: 3 },
      'event-glaaki': { normal: 1, variant: 0 },
      'event-snow-smelt': { normal: 3, variant: 0 },
    });

    for (const fish of EVENT_FISH) {
      const list = memberDex.appearances[fish.id];
      expect(list.map(a => a.eventId)).toEqual(['evt-champ-live', 'evt-champ-past-old']);
      expect(list[0]).toEqual({
        eventId: 'evt-champ-live',
        title: '강태공 대회',
        startsAt: '2030-03-05T00:00:00.000Z',
        endsAt: '2030-03-10T00:00:00.000Z',
      });
      expect(list[1]).toEqual({
        eventId: 'evt-champ-past-old',
        title: '지난 겨울 대회',
        startsAt: '2030-02-01T00:00:00.000Z',
        endsAt: '2030-02-10T00:00:00.000Z',
      });
    }

    const guestSnap = await callEvents(userToken(guestUid));
    expect(guestSnap.status).toBe(200);
    const guestDex = (guestSnap.body as {
      eventDex: {
        counts: Record<string, { normal: number; variant: number }>;
        appearances: Record<string, Array<{ eventId: string }>>;
      };
    }).eventDex;
    expect(guestDex.counts).toEqual({});
    expect(guestDex.appearances[EVENT_FISH[0].id].map(a => a.eventId)).toEqual([
      'evt-champ-live',
      'evt-champ-past-old',
    ]);
  });

  it('분지 호수 첫 입장은 눈사람 코스튬 우편을 같은 트랜잭션에서 계정당 한 번만 보내고, 수령하면 코스튬이 보유 목록에 더해진다', async () => {
    const uid = await seedMember({ state: { boat: 1 } });

    expect((await callAction(userToken(uid), { type: 'enterEventZone', eventId: 'evt-champ-live' })).status).toBe(200);
    const firstMails = await env.client.query<{ id: string; idempotency_key: string; hats: unknown; outfits: unknown; costumes: unknown }>(
      `select id, idempotency_key, hats, outfits, costumes from public.mails where user_id = $1`,
      [uid],
    );
    expect(firstMails.rows).toHaveLength(1);
    expect(firstMails.rows[0]).toMatchObject({
      idempotency_key: 'snowman-gift-first-visit',
      hats: [],
      outfits: [],
      costumes: ['snowman'],
    });

    // 나갔다 다시 들어와도 같은 계정에는 우편을 더 보내지 않는다
    expect((await callAction(userToken(uid), { type: 'leaveEventZone' })).status).toBe(200);
    expect((await callAction(userToken(uid), { type: 'enterEventZone', eventId: 'evt-champ-live' })).status).toBe(200);
    const againMails = await env.client.query<{ n: number }>(
      'select count(*)::int as n from public.mails where user_id = $1',
      [uid],
    );
    expect(againMails.rows[0].n).toBe(1);

    // 우편 수령 — 코스튬이 보유 목록에 더해진다
    const mailId = Number(firstMails.rows[0].id);
    const claim = await callAction(userToken(uid), { type: 'claimMail', id: mailId });
    expect(claim.status).toBe(200);
    expect((claim.body as { result: unknown }).result).toEqual({
      type: 'mail', gold: 0, costumes: ['snowman'],
    });
    const saveRow = await env.client.query<{ data: GameState }>(
      'select data from public.saves_current where user_id = $1',
      [uid],
    );
    expect(saveRow.rows[0].data.costumes).toEqual(['snowman']);
    expect(saveRow.rows[0].data.hats).toEqual([]);
    expect(saveRow.rows[0].data.outfits).toEqual([]);
  });
});

describe('POST /api/events 직접 뽑기·개봉 6대 회귀 검증', () => {
  const reveal = (token: string | null, eventId: string) =>
    callEvents(token, 'POST', { op: 'reveal', eventId });

  it('① 정상 흐름: 삼총사 직접 뽑기·선수권 순위·행운왕 단독/공동 1위·관리자 배출 현황과 입상자 조회를 검증한다', async () => {
    const endAt = '2030-03-05T00:00:00.000Z';
    const u1 = await seedMember({ nickname: '정상유저1', state: { boat: 1 } });
    const u2 = await seedMember({ nickname: '정상유저2', state: { boat: 1 } });
    const u3 = await seedMember({ nickname: '정상유저3', state: { boat: 1 } });

    await env.client.query(`update public.live_events set active = false`);

    // 1) 삼총사(정원 1명): 2명 완주 -> 1명 당첨(자동 우편 0통·알림 0건) + 1명 미당첨, 타인 winners 비노출
    await createAdminEvent(database.db, {
      id: 'dp-trio-normal',
      kind: 'trio',
      title: '직접뽑기 삼총사',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: endAt,
      active: true,
      config: {
        targets: [{ fishId: 'crucian', form: 'normal' }],
        drawPool: { winnerCount: 1 },
      },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('dp-trio-normal', $1, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:00:00.000Z'),
       ('dp-trio-normal', $2, '{"crucian:normal":1}'::jsonb, '2030-03-02T01:00:00.000Z')`,
      [u1, u2],
    );

    // 개봉 전에는 스냅샷 resultReady=true, canReveal=true, winners=[]
    const beforeSnap = await callEvents(userToken(u1));
    expect((beforeSnap.body as { trioById: Record<string, unknown> }).trioById['dp-trio-normal']).toMatchObject({
      resultReady: true,
      canReveal: true,
      reveal: null,
      won: false,
      winners: [],
      legacyPreDrawn: false,
    });

    const notified: Array<{ uid: string; msg: ServerMessage }> = [];
    provideNotify((uid, msg) => { notified.push({ uid, msg }); });
    try {
      const r1 = await reveal(userToken(u1), 'dp-trio-normal');
      const r2 = await reveal(userToken(u2), 'dp-trio-normal');
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);

      const pair = [
        { uid: u1, body: r1.body as { eventId: string; reveal: { outcome: string; mailId: number | null; reward: unknown }; snapshot: { trioById: Record<string, { winners: unknown[]; canReveal: boolean }> } } },
        { uid: u2, body: r2.body as { eventId: string; reveal: { outcome: string; mailId: number | null; reward: unknown }; snapshot: { trioById: Record<string, { winners: unknown[]; canReveal: boolean }> } } },
      ];
      const wonItem = pair.find(x => x.body.reveal.outcome === 'won')!;
      const missedItem = pair.find(x => x.body.reveal.outcome === 'missed')!;
      expect(wonItem).toBeDefined();
      expect(missedItem).toBeDefined();
      expect(wonItem.body.reveal.mailId).toBeNull();
      expect(wonItem.body.reveal.reward).toEqual({ kind: 'none', id: null, qty: 0, gold: 0 });
      expect(missedItem.body.reveal.mailId).toBeNull();
      expect(missedItem.body.reveal.reward).toBeNull();
      expect(wonItem.body.snapshot.trioById['dp-trio-normal'].winners).toEqual([]);
      expect(wonItem.body.snapshot.trioById['dp-trio-normal'].canReveal).toBe(false);
      expect(missedItem.body.snapshot.trioById['dp-trio-normal'].winners).toEqual([]);
      // 자동 우편 발송·웹소켓 알림 0건 검증
      expect(notified).toEqual([]);
      const autoMails = await env.client.query<{ n: number }>(
        `select count(*)::int as n from public.mails where user_id = any($1::uuid[])`,
        [[u1, u2]],
      );
      expect(autoMails.rows[0].n).toBe(0);

      const adminRows = await listAdminEvents(database.db, NOW);
      expect(adminRows.find(e => e.id === 'dp-trio-normal')).toMatchObject({
        drawPool: { winnerCount: 1 },
        emission: {
          emittedCount: 1,
          targetCount: 1,
          revealedCount: 2,
          eligibleCount: 2,
          expired: false,
          legacyPreDrawn: false,
        },
      });
    } finally {
      provideNotify(() => {});
    }

    // 2) 선수권(확정형): op: 'reveal' 409 거부, 스냅샷 canReveal: false 즉시 확정 + 종료 선수권 podiumWinners(1~3위)
    await createAdminEvent(database.db, {
      id: 'dp-champ-normal',
      kind: 'championship',
      title: '직접확인 선수권',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: endAt,
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_championship_scores (event_id, user_id, score, catches, updated_at) values
       ('dp-champ-normal', $1, 3000, 10, '2030-03-02T00:00:00.000Z'),
       ('dp-champ-normal', $2, 1800, 7, '2030-03-02T01:00:00.000Z'),
       ('dp-champ-normal', $3, 900, 4, '2030-03-02T02:00:00.000Z')`,
      [u1, u2, u3],
    );
    expect(await reveal(userToken(u2), 'dp-champ-normal')).toMatchObject({
      status: 409,
      body: { error: 'not-eligible' },
    });
    const champSnapU2 = await callEvents(userToken(u2));
    expect((champSnapU2.body as { championshipById: Record<string, unknown> }).championshipById['dp-champ-normal']).toMatchObject({
      resultReady: true,
      canReveal: false,
      rank: 2,
      score: 1800,
      catches: 7,
      participantCount: 3,
    });
    const champAdmin = await loadAdminEventDraws(database.db, 'dp-champ-normal', NOW);
    expect(champAdmin.podiumWinners).toEqual([
      { rank: 1, userId: u1, nickname: '정상유저1', score: 3000 },
      { rank: 2, userId: u2, nickname: '정상유저2', score: 1800 },
      { rank: 3, userId: u3, nickname: '정상유저3', score: 900 },
    ]);
    expect(champAdmin.emission).toMatchObject({ revealedCount: 0, eligibleCount: 3, expired: false });

    // 3) 행운왕 단독 1위(확정형): op: 'reveal' 409 거부, 스냅샷 즉시 확정(canReveal: false, 1위 won: true) + 관리자 podiumWinners 즉시 반환
    await createAdminEvent(database.db, {
      id: 'dp-draw-solo',
      kind: 'draw',
      title: '단독 1위 행운왕',
      description: '설명',
      startsAt: '2030-03-01T21:00:00.000Z',
      endsAt: '2030-03-03T21:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-03-02', 'fish', 5, 100, '2030-03-02T05:00:00Z'),
       ($2, '2030-03-02', 'fish', 3, 85, '2030-03-02T05:00:00Z')`,
      [u1, u2],
    );
    expect(await reveal(userToken(u1), 'dp-draw-solo')).toMatchObject({
      status: 409,
      body: { error: 'not-eligible' },
    });
    expect(await reveal(userToken(u2), 'dp-draw-solo')).toMatchObject({
      status: 409,
      body: { error: 'not-eligible' },
    });
    const soloSnap1 = await callEvents(userToken(u1));
    expect((soloSnap1.body as { drawById: Record<string, unknown> }).drawById['dp-draw-solo']).toMatchObject({
      resultReady: true,
      canReveal: false,
      won: true,
      rank: 1,
      tieCount: 1,
    });
    const soloSnap2 = await callEvents(userToken(u2));
    expect((soloSnap2.body as { drawById: Record<string, unknown> }).drawById['dp-draw-solo']).toMatchObject({
      resultReady: true,
      canReveal: false,
      won: false,
      rank: 2,
      tieCount: 1,
    });
    const soloAdmin = await loadAdminEventDraws(database.db, 'dp-draw-solo', NOW);
    expect(soloAdmin).toMatchObject({
      isTieDraw: false,
      tieCount: 1,
      draws: [],
      podiumWinners: [
        { rank: 1, userId: u1, nickname: '정상유저1', score: 100, attendedDays: 1 },
        { rank: 2, userId: u2, nickname: '정상유저2', score: 85, attendedDays: 1 },
      ],
      emission: { isTieDraw: false, tieCount: 1 },
    });

    // 4) 행운왕 공동 1위 2명 동점 추첨(정원 1명) -> 동점자만 canReveal: true, 1명 won + 1명 missed, 하위 1명은 409 not-eligible
    await createAdminEvent(database.db, {
      id: 'dp-draw-tie',
      kind: 'draw',
      title: '공동 1위 행운왕',
      description: '설명',
      startsAt: '2030-02-20T21:00:00.000Z',
      endsAt: '2030-02-23T21:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-02-21', 'fish', 5, 95, '2030-02-21T05:00:00Z'),
       ($2, '2030-02-21', 'fish', 5, 95, '2030-02-21T05:01:00Z'),
       ($3, '2030-02-21', 'fish', 3, 82, '2030-02-21T05:02:00Z')`,
      [u1, u2, u3],
    );
    const tieSnapLow = await callEvents(userToken(u3));
    expect((tieSnapLow.body as { drawById: Record<string, unknown> }).drawById['dp-draw-tie']).toMatchObject({
      canReveal: false,
      tieCount: 2,
      won: false,
    });
    const tieA = await reveal(userToken(u1), 'dp-draw-tie');
    const tieB = await reveal(userToken(u2), 'dp-draw-tie');
    const tieLow = await reveal(userToken(u3), 'dp-draw-tie');
    expect(tieA.status).toBe(200);
    expect(tieB.status).toBe(200);
    const tieOutcomes = [
      (tieA.body as { reveal: { outcome: string } }).reveal.outcome,
      (tieB.body as { reveal: { outcome: string } }).reveal.outcome,
    ].sort();
    expect(tieOutcomes).toEqual(['missed', 'won']);
    expect(tieLow).toMatchObject({ status: 409, body: { error: 'not-eligible' } });

    const tieAdmin = await loadAdminEventDraws(database.db, 'dp-draw-tie', NOW);
    expect(tieAdmin).toMatchObject({
      isTieDraw: true,
      tieCount: 2,
      podiumWinners: [],
      emission: {
        emittedCount: 1,
        targetCount: 1,
        revealedCount: 2,
        eligibleCount: 2,
        isTieDraw: true,
        tieCount: 2,
      },
    });
    expect(tieAdmin.draws).toHaveLength(1);
    expect(tieAdmin.draws[0].mailId).toBeNull();
  });

  it('② 경계·만료: 종료 전 409, 14일 만료 410, 미참여 409, 풀 미설정 409, 비활성 404, 첫 개봉 후 수정 잠금을 검증한다', async () => {
    const u1 = await seedMember({ state: {} });
    const u2 = await seedMember({ state: {} });

    // 잘못된 요청 본문 -> 400
    expect(await callEvents(userToken(u1), 'POST', { op: 'other', eventId: 'x' })).toMatchObject({
      status: 400,
      body: { error: 'bad-event' },
    });

    // 종료 전 -> 409 event-not-ended
    await createAdminEvent(database.db, {
      id: 'dp-bound-active',
      kind: 'trio',
      title: '진행 중',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-10T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    expect(await reveal(userToken(u1), 'dp-bound-active')).toMatchObject({
      status: 409,
      body: { error: 'event-not-ended' },
    });

    // 14일 만료 후 -> 410 reveal-expired
    await createAdminEvent(database.db, {
      id: 'dp-bound-expired',
      kind: 'trio',
      title: '만료됨',
      description: '설명',
      startsAt: '2030-02-01T00:00:00.000Z',
      endsAt: '2030-02-15T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('dp-bound-expired', $1, '{"crucian:normal":1}'::jsonb, '2030-02-02T00:00:00.000Z')`,
      [u1],
    );
    expect(await reveal(userToken(u1), 'dp-bound-expired')).toMatchObject({
      status: 410,
      body: { error: 'reveal-expired' },
    });
    const expiredDraws = await loadAdminEventDraws(database.db, 'dp-bound-expired', NOW);
    expect(expiredDraws.emission?.expired).toBe(true);
    expect(expiredDraws.emission?.emittedCount).toBe(0);

    // 미완주·미참여 -> 409 not-eligible, drawPool 미설정 -> 409 pool-not-configured
    await createAdminEvent(database.db, {
      id: 'dp-bound-nopool',
      kind: 'trio',
      title: '풀 미설정',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('dp-bound-nopool', $1, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:00:00.000Z'),
       ('dp-bound-nopool', $2, '{"crucian:normal":1}'::jsonb, null)`,
      [u1, u2],
    );
    expect(await reveal(userToken(u2), 'dp-bound-nopool')).toMatchObject({
      status: 409,
      body: { error: 'not-eligible' },
    });
    expect(await reveal(userToken(u1), 'dp-bound-nopool')).toMatchObject({
      status: 409,
      body: { error: 'pool-not-configured' },
    });

    // 개봉 0건이면 종료 후에도 drawPool 설정(update) 허용
    const postEndUpdate = await updateAdminEvent(database.db, {
      id: 'dp-bound-nopool',
      title: '풀 보완',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    expect(typeof postEndUpdate === 'object' && postEndUpdate !== null).toBe(true);

    // 1건 개봉 후 drawPool 수정은 already-drawn 차단
    expect((await reveal(userToken(u1), 'dp-bound-nopool')).status).toBe(200);
    expect(await updateAdminEvent(database.db, {
      id: 'dp-bound-nopool',
      title: '풀 변경 시도',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 5 } },
    })).toBe('already-drawn');

    // 킬스위치(active = false)는 즉시 신규 개봉 차단(404)
    await updateAdminEvent(database.db, {
      id: 'dp-bound-nopool',
      title: '비활성화',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: false,
      config: { drawPool: { winnerCount: 1 } },
    });
    expect(await reveal(userToken(u1), 'dp-bound-nopool')).toMatchObject({
      status: 404,
      body: { error: 'no-event' },
    });
  });

  it('③ 멱등·레거시: 중복·동시 호출 멱등 및 우편 1통·saves_current.version 불변, 레거시 기추첨 이벤트 중복 우편 0건을 검증한다', async () => {
    const u1 = await seedMember({ state: { gold: 500 } });
    const u2 = await seedMember({ state: { gold: 500 } });

    const beforeSave = await env.client.query<{ version: string }>(
      `select version from public.saves_current where user_id = $1`,
      [u1],
    );

    await createAdminEvent(database.db, {
      id: 'dp-idem-trio',
      kind: 'trio',
      title: '멱등 삼총사',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       values ('dp-idem-trio', $1, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:00:00.000Z')`,
      [u1],
    );

    // 동일 유저 동시 3회 + 순차 1회 호출 모두 동일 reveal 반환, 자동 우편 0통, saves_current.version 불변
    const concurrent = await Promise.all([
      reveal(userToken(u1), 'dp-idem-trio'),
      reveal(userToken(u1), 'dp-idem-trio'),
      reveal(userToken(u1), 'dp-idem-trio'),
    ]);
    for (const res of concurrent) expect(res.status).toBe(200);
    const seq = await reveal(userToken(u1), 'dp-idem-trio');
    expect(seq.status).toBe(200);

    const firstReveal = (concurrent[0].body as { reveal: unknown }).reveal;
    for (const res of [...concurrent, seq]) {
      expect((res.body as { reveal: unknown }).reveal).toEqual(firstReveal);
    }
    const mailCount = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.mails where user_id = $1`,
      [u1],
    );
    expect(mailCount.rows[0].n).toBe(0);
    const drawCount = await env.client.query<{ n: number }>(
      `select count(*)::int as n from public.event_draws where event_id = 'dp-idem-trio' and user_id = $1`,
      [u1],
    );
    expect(drawCount.rows[0].n).toBe(1);
    const afterSave = await env.client.query<{ version: string }>(
      `select version from public.saves_current where user_id = $1`,
      [u1],
    );
    expect(afterSave.rows[0].version).toBe(beforeSave.rows[0].version);

    // 레거시 사전 추첨 완료 이벤트(!config.drawPool + 기존 event_draws 존재): 우편 중복 발송 0건
    await createAdminEvent(database.db, {
      id: 'dp-legacy-trio',
      kind: 'trio',
      title: '레거시 기추첨',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('dp-legacy-trio', $1, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:00:00.000Z'),
       ('dp-legacy-trio', $2, '{"crucian:normal":1}'::jsonb, '2030-03-02T01:00:00.000Z')`,
      [u1, u2],
    );
    const { rows: [legacyMail] } = await env.client.query<{ id: string }>(
      `insert into public.mails (user_id, title, body, gold) values ($1, '[이벤트 당첨] 레거시 기추첨', '기존 우편', 300) returning id`,
      [u1],
    );
    await env.client.query(
      `insert into public.event_draws (event_id, user_id, reward_kind, reward_id, reward_qty, gold, mail_id, seed)
       values ('dp-legacy-trio', $1, 'gold', null, 0, 300, $2, 'legacy-seed-1')`,
      [u1, legacyMail.id],
    );

    const legacyBeforeCount = await env.client.query<{ n: number }>(`select count(*)::int as n from public.mails where user_id = $1`, [u1]);
    const legacyWin = await reveal(userToken(u1), 'dp-legacy-trio');
    expect(legacyWin).toMatchObject({
      status: 200,
      body: {
        reveal: {
          outcome: 'won',
          rank: null,
          mailId: Number(legacyMail.id),
          reward: { kind: 'gold', id: null, qty: 0, gold: 300 },
        },
        snapshot: {
          trioById: {
            'dp-legacy-trio': { legacyPreDrawn: true },
          },
        },
      },
    });
    const legacyAfterCount = await env.client.query<{ n: number }>(`select count(*)::int as n from public.mails where user_id = $1`, [u1]);
    expect(legacyAfterCount.rows[0].n).toBe(legacyBeforeCount.rows[0].n);

    const legacyMiss = await reveal(userToken(u2), 'dp-legacy-trio');
    expect(legacyMiss).toMatchObject({
      status: 200,
      body: { reveal: { outcome: 'missed', rank: null, mailId: null, reward: null } },
    });

    // drawPool 미설정 신규 행운왕에서 공동 1위 A·B가 순차 개봉할 때 legacyPreDrawn으로 오판하지 않고 정상 추첨과 seed를 기록한다
    await createAdminEvent(database.db, {
      id: 'dp-draw-tie-nopool',
      kind: 'draw',
      title: '풀 미설정 공동 1위 행운왕',
      description: '설명',
      startsAt: '2030-02-24T21:00:00.000Z',
      endsAt: '2030-02-26T21:00:00.000Z',
      active: true,
      config: {},
    });
    await env.client.query(
      `insert into public.daily_fortunes (user_id, day, kind, index, score, created_at) values
       ($1, '2030-02-25', 'fish', 5, 98, '2030-02-25T05:00:00Z'),
       ($2, '2030-02-25', 'fish', 5, 98, '2030-02-25T05:01:00Z')`,
      [u1, u2],
    );
    const noPoolFirst = await reveal(userToken(u1), 'dp-draw-tie-nopool');
    expect(noPoolFirst.status).toBe(200);
    const noPoolSecond = await reveal(userToken(u2), 'dp-draw-tie-nopool');
    expect(noPoolSecond.status).toBe(200);
    const noPoolOutcomes = [
      (noPoolFirst.body as { reveal: { outcome: string } }).reveal.outcome,
      (noPoolSecond.body as { reveal: { outcome: string } }).reveal.outcome,
    ].sort();
    expect(noPoolOutcomes).toEqual(['missed', 'won']);
    expect(noPoolSecond.body).toMatchObject({
      snapshot: {
        drawById: {
          'dp-draw-tie-nopool': { legacyPreDrawn: false, tieCount: 2 },
        },
      },
    });
    const { rows: [secondRevealRow] } = await env.client.query<{ outcome: string; seed: string }>(
      `select outcome, seed from public.event_reveals where event_id = 'dp-draw-tie-nopool' and user_id = $1`,
      [u2],
    );
    expect(['won', 'missed']).toContain(secondRevealRow.outcome);
    expect(secondRevealRow.seed).toMatch(/^[0-9a-f]{28}$/);
  });

  it('④ 권한·게스트·제재: 비로그인 401, 게스트 403, 제재 계정 403 및 적격 풀 제외를 검증한다', async () => {
    const guestUid = await seedGuest({ state: {} });
    const restrictedUid = await seedMember({ state: {}, restricted: true });
    const cleanUid = await seedMember({ state: {} });

    await createAdminEvent(database.db, {
      id: 'dp-auth-trio',
      kind: 'trio',
      title: '권한 검증',
      description: '설명',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 1 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values
       ('dp-auth-trio', $1, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:00:00.000Z'),
       ('dp-auth-trio', $2, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:01:00.000Z'),
       ('dp-auth-trio', $3, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:02:00.000Z')`,
      [guestUid, restrictedUid, cleanUid],
    );

    expect(await reveal(null, 'dp-auth-trio')).toMatchObject({ status: 401, body: { error: 'unauthorized' } });
    expect(await reveal(userToken(guestUid), 'dp-auth-trio')).toMatchObject({ status: 403, body: { error: 'account-only' } });
    expect(await reveal(userToken(restrictedUid), 'dp-auth-trio')).toMatchObject({ status: 403, body: { error: 'restricted' } });

    // 제재 계정은 스냅샷에서도 canReveal: false, 적격 인원(eligibleCount)은 정식 비제재 1명만 집계
    const restrictedSnap = await callEvents(userToken(restrictedUid));
    expect((restrictedSnap.body as { trioById: Record<string, { canReveal: boolean; eligibleCount: number }> }).trioById['dp-auth-trio']).toMatchObject({
      canReveal: false,
      eligibleCount: 1,
    });
  });

  it('⑤ 동시성: 적격 응모자 20명이 정원 3명 제비통을 Promise.all 동시 개봉 시 정확히 3명 당첨·17명 미당첨 불변식을 보장한다', async () => {
    const entrants: string[] = [];
    for (let i = 0; i < 20; i++) {
      entrants.push(await seedMember({ nickname: `동시응모${i}`, state: {} }));
    }
    await createAdminEvent(database.db, {
      id: 'dp-concurrency-20-3',
      kind: 'trio',
      title: '동시 개봉 20대3',
      description: '초기하 원자 동시성',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 3 } },
    });
    const valuesSql = entrants
      .map((_, i) => `('dp-concurrency-20-3', $${i + 1}::uuid, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:00:00.000Z')`)
      .join(',');
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at) values ${valuesSql}`,
      entrants,
    );

    const results = await Promise.all(entrants.map(uid => reveal(userToken(uid), 'dp-concurrency-20-3')));
    for (const res of results) expect(res.status).toBe(200);

    const outcomes = results.map(r => (r.body as { reveal: { outcome: string } }).reveal.outcome);
    expect(outcomes.filter(o => o === 'won')).toHaveLength(3);
    expect(outcomes.filter(o => o === 'missed')).toHaveLength(17);

    const { rows: [counts] } = await env.client.query<{ draws: number; reveals: number; mails: number }>(
      `select
         (select count(*)::int from public.event_draws where event_id = 'dp-concurrency-20-3') as draws,
         (select count(*)::int from public.event_reveals where event_id = 'dp-concurrency-20-3') as reveals,
         (select count(*)::int from public.mails where user_id = any($1::uuid[])) as mails`,
      [entrants],
    );
    expect(counts).toEqual({ draws: 3, reveals: 20, mails: 0 });
  });

  it('⑥ 실규모 성능: 다수 응모자(200명) 규모에서 단일 개봉과 스냅샷 조회가 요청 예산 내에서 완료된다', async () => {
    await env.client.query(`update public.live_events set active = false`);
    const scaleCount = 200;
    const bulkIds: string[] = [];
    for (let i = 0; i < scaleCount; i++) {
      bulkIds.push(testUid(nextUid++));
    }
    const targetUid = bulkIds[0];
    // 대량 시딩: auth.users + saves_current + event_trio_progress 일괄 삽입
    await env.client.query(
      `insert into auth.users (id, email, is_anonymous)
       select id, 'scale-' || row_number() over () || '@example.test', false
       from unnest($1::uuid[]) as id`,
      [bulkIds],
    );
    await env.client.query(
      `insert into public.saves_current (user_id, data, restricted)
       select id, '{}'::jsonb, false
       from unnest($1::uuid[]) as id`,
      [bulkIds],
    );
    // 대상 1명은 실제 세션 토큰 발급을 위해 auth.sessions 행만 추가
    await env.client.query(
      `insert into auth.sessions (user_id, token, expires_at)
       values ($1, $2, '2100-01-01T00:00:00Z')`,
      [targetUid, userToken(targetUid)],
    );

    await createAdminEvent(database.db, {
      id: 'dp-scale-200',
      kind: 'trio',
      title: '실규모 성능 테스트',
      description: '200명 규모',
      startsAt: '2030-03-01T00:00:00.000Z',
      endsAt: '2030-03-05T00:00:00.000Z',
      active: true,
      config: { drawPool: { winnerCount: 10 } },
    });
    await env.client.query(
      `insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
       select 'dp-scale-200', id, '{"crucian:normal":1}'::jsonb, '2030-03-02T00:00:00.000Z'
       from unnest($1::uuid[]) as id`,
      [bulkIds],
    );

    const t0 = performance.now();
    const res = await reveal(userToken(targetUid), 'dp-scale-200');
    const elapsedMs = performance.now() - t0;
    expect(res.status).toBe(200);
    // 단일 개봉 + 스냅샷 왕복이 여유 상한(1000ms) 내에서 완료됨을 확인
    expect(elapsedMs).toBeLessThan(1000);
    const snapBody = (res.body as { snapshot: { trioById: Record<string, { eligibleCount: number }> } }).snapshot;
    expect(snapBody.trioById['dp-scale-200'].eligibleCount).toBe(scaleCount);
  });
});

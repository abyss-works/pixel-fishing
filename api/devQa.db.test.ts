// 스테이징·로컬 개발 QA 샌드박스 API(/api/dev/qa) 실제 Postgres 통합 검증.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { gameDayOf } from '../src/game/rules/time.js';
import { ensureDevDummyUsers } from './_data/account.js';
import { database } from './_db/client.js';
import type { DevQaResponse } from './devQa.js';
import { adminSessionHeaders, seedUser, sessionHeaders, startActionEnv, testUid, userToken } from './_dbTest/actionHarness.js';
import type { ActionEnv } from './_dbTest/actionHarness.js';

let env: ActionEnv;
let nextUid = 2200;

beforeAll(async () => {
  env = await startActionEnv();
});

afterAll(async () => {
  await env?.stop();
});

beforeEach(() => {
  process.env.DEPLOY_ENV = 'local';
});

async function callQa(
  body: unknown,
  opts: { method?: string; token?: string | null; adminToken?: string | null } = {},
): Promise<{ status: number; body: DevQaResponse & { error?: string } }> {
  const { default: handler } = await import('./devQa.js');
  const out: { status: number; body: unknown } = { status: 0, body: undefined };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(b: unknown) { out.body = b; },
    setHeader() {},
  };
  const cookieParts = [
    opts.token !== undefined ? (sessionHeaders(opts.token).cookie ?? '') : '',
    opts.adminToken !== undefined ? (adminSessionHeaders(opts.adminToken).cookie ?? '') : '',
  ].filter(Boolean);
  await handler({
    method: opts.method ?? 'POST',
    url: '/api/dev/qa',
    body,
    headers: cookieParts.length > 0 ? { cookie: cookieParts.join('; ') } : {},
  } as never, res as never);
  return out as { status: number; body: DevQaResponse & { error?: string } };
}

describe('POST /api/dev/qa 보안 및 권한 경계', () => {
  it('production·미설정·알 수 없는 DEPLOY_ENV에서는 관리자 쿠키가 있어도 404로 차단한다', async () => {
    const adminUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-admin1@example.test', admin: true });
    for (const deployEnv of ['production', undefined, '', 'staging']) {
      if (deployEnv === undefined) delete process.env.DEPLOY_ENV;
      else process.env.DEPLOY_ENV = deployEnv;

      const res = await callQa({ op: 'idle.status' }, { token: userToken(adminUid), adminToken: userToken(adminUid) });
      expect(res.status, `DEPLOY_ENV=${String(deployEnv)}`).toBe(404);
      expect(res.body.error).toBe('not-found');
    }
  });

  it('POST가 아니면 405, 세션이 없으면 401, preview 비관리자는 403을 반환한다', async () => {
    process.env.DEPLOY_ENV = 'preview';
    const adminUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-admin2@example.test', admin: true });
    const memberUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-member2@example.test' });

    const getRes = await callQa({ op: 'idle.status' }, { method: 'GET', token: userToken(adminUid) });
    expect(getRes.status).toBe(405);

    const noSess = await callQa({ op: 'idle.status' }, { adminToken: userToken(adminUid) });
    expect(noSess.status).toBe(401);

    const forbidden = await callQa({ op: 'idle.status' }, { token: userToken(memberUid) });
    expect(forbidden.status).toBe(403);

    const allowed = await callQa({ op: 'idle.status' }, { token: userToken(memberUid), adminToken: userToken(adminUid) });
    expect(allowed.status).toBe(200);
    expect(allowed.body.ok).toBe(true);
  });

  it('알 수 없는 op 또는 잘못된 본문은 400 bad-request를 반환한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-badop@example.test' });
    const res1 = await callQa({ op: 'unknown.op' }, { token: userToken(uid) });
    expect(res1.status).toBe(400);
    expect(res1.body.error).toBe('bad-request');

    const res2 = await callQa(null, { token: userToken(uid) });
    expect(res2.status).toBe(400);
  });
});

describe('POST /api/dev/qa 핵심 QA 시나리오 분기', () => {
  it('bounty.acceptGeneral, bounty.setProgress, bounty.issueNamedTicket, bounty.setNamedClearCount가 DB 행을 갱신한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-bounty@example.test', state: { boat: 1, rod: 6 } });

    const acc = await callQa({ op: 'bounty.acceptGeneral', zone: 'pacific', difficulty: 'easy' }, { token: userToken(uid) });
    expect(acc.status).toBe(200);
    expect(acc.body.ok).toBe(true);
    const questId = (acc.body as { ok: true; data?: { questId?: string } }).data?.questId;
    expect(typeof questId).toBe('string');

    const prog = await callQa({ op: 'bounty.setProgress', questId, mode: 'complete' }, { token: userToken(uid) });
    expect(prog.status).toBe(200);
    expect(prog.body.ok).toBe(true);
    const progRow = (await env.client.query<{ progress: number }>(
      `select progress from public.bounty_progress where user_id = $1 and quest_id = $2`,
      [uid, questId],
    )).rows[0];
    expect(progRow.progress).toBeGreaterThan(0);

    const ticket = await callQa(
      { op: 'bounty.issueNamedTicket', questId: 'pacific-named-megalodon', wounds: 2, fails: 1 },
      { token: userToken(uid) },
    );
    expect(ticket.status).toBe(200);
    expect(ticket.body.ok).toBe(true);
    const ticketRows = (await env.client.query(
      `select quest_id from public.bounty_tickets where user_id = $1 and quest_id = 'pacific-named-megalodon'`,
      [uid],
    )).rows;
    expect(ticketRows).toHaveLength(1);
    if (ticket.body.ok) {
      expect(ticket.body.state?.namedPity.fails).toBe(1);
      expect(ticket.body.state?.namedPity.wounds['pacific-named-megalodon']).toBe(2);
    }

    const clears = await callQa(
      { op: 'bounty.setNamedClearCount', questId: 'pacific-named-megalodon', count: 3 },
      { token: userToken(uid) },
    );
    expect(clears.status).toBe(200);
    expect(clears.body.ok).toBe(true);
    const clearCnt = (await env.client.query<{ c: number }>(
      `select count(*)::int as c from public.bounty_clears where user_id = $1 and kind = 'named' and quest_id = 'pacific-named-megalodon'`,
      [uid],
    )).rows[0].c;
    expect(clearCnt).toBe(3);
  });

  it('idle.settleNow가 실제 방치 정산을 커밋하고 state·version·AwaySummary와 awaySettle 이벤트를 기록한다', async () => {
    const uid = await seedUser(env.client, {
      uid: testUid(nextUid++),
      email: 'qa-idle@example.test',
      state: { boat: 1, rod: 6, fame: 10 },
      version: 3,
    });

    const settled = await callQa({ op: 'idle.settleNow', spotId: 'pond', durationMin: 60 }, { token: userToken(uid) });
    expect(settled.status).toBe(200);
    expect(settled.body.ok).toBe(true);
    if (settled.body.ok) {
      expect(settled.body.version).toBe(4);
      expect(settled.body.state).toBeDefined();
      expect(settled.body.summary).toBeDefined();
      expect(settled.body.summary!.catches).toBeGreaterThan(0);
    }

    const evCount = (await env.client.query<{ c: number }>(
      `select count(*)::int as c from public.events where user_id = $1 and type = 'awaySettle'`,
      [uid],
    )).rows[0].c;
    expect(evCount).toBe(1);

    const rewind = await callQa({ op: 'idle.rewindQueue', spotId: 'pond', durationMin: 90 }, { token: userToken(uid) });
    expect(rewind.status).toBe(200);
    expect(rewind.body.ok).toBe(true);
    const lastCatch = (await env.client.query<{ last_catch_at: Date | null }>(
      `select last_catch_at from public.saves_current where user_id = $1`,
      [uid],
    )).rows[0].last_catch_at;
    expect(lastCatch).not.toBeNull();
    expect(Date.now() - lastCatch!.getTime()).toBeGreaterThan(80 * 60_000);

    const status = await callQa({ op: 'idle.status' }, { token: userToken(uid) });
    expect(status.status).toBe(200);
    expect(status.body.ok).toBe(true);

    const clear = await callQa({ op: 'idle.clear' }, { token: userToken(uid) });
    expect(clear.status).toBe(200);
    expect(clear.body.ok).toBe(true);
  });

  it('guild.seedPublic, guild.joinSandbox, guild.addDummyMembers, guild.setLevel, guild.setBonuses, guild.createInvite, guild.resetLimits가 동작한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-guild@example.test', state: {} });
    await env.client.query(`update public.saves_current set guild_enhance_reset_count = 3 where user_id = $1`, [uid]);

    expect((await callQa({ op: 'guild.seedPublic' }, { token: userToken(uid) })).body.ok).toBe(true);
    const fullGuildMembers = (await env.client.query<{ c: number }>(
      `select count(*)::int as c from public.guild_members m
       join public.guilds g on g.id = m.guild_id
       where g.name = '테스트만석단' and m.left_at is null`,
    )).rows[0].c;
    expect(fullGuildMembers).toBe(10);
    expect((await callQa({ op: 'guild.seedPublic', clean: true }, { token: userToken(uid) })).body.ok).toBe(true);

    const joined = await callQa({ op: 'guild.joinSandbox', role: 'leader', memberCount: 4 }, { token: userToken(uid) });
    expect(joined.status).toBe(200);
    expect(joined.body.ok).toBe(true);

    const memCnt = (await env.client.query<{ c: number }>(
      `select count(*)::int as c from public.guild_members m
       where m.guild_id = (select guild_id from public.guild_members where user_id = $1 and left_at is null)
         and m.left_at is null`,
      [uid],
    )).rows[0].c;
    expect(memCnt).toBe(4);

    expect((await callQa({ op: 'guild.addDummyMembers', count: 2 }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'guild.addDummyMembers', count: -1 }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'guild.setLevel', level: 5 }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'guild.setBonuses', rank: 3 }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'guild.seedRequests', count: 2 }, { token: userToken(uid) })).body.ok).toBe(true);
    const inv = await callQa({ op: 'guild.createInvite', expired: false }, { token: userToken(uid) });
    expect(inv.body.ok).toBe(true);
    if (inv.body.ok) {
      expect(typeof inv.body.data?.code).toBe('string');
      expect(typeof inv.body.data?.key).toBe('string');
    }

    expect((await callQa({ op: 'live.chat', channel: 'guild', text: '길드 QA' }, { token: userToken(uid) })).body.ok).toBe(true);

    expect((await callQa({ op: 'guild.resetLimits' }, { token: userToken(uid) })).body.ok).toBe(true);
    const resetCnt = (await env.client.query<{ guild_enhance_reset_count: number }>(
      `select guild_enhance_reset_count from public.saves_current where user_id = $1`,
      [uid],
    )).rows[0].guild_enhance_reset_count;
    expect(resetCnt).toBe(0);

    expect((await callQa({ op: 'guild.joinSandbox', role: 'none' }, { token: userToken(uid) })).body.ok).toBe(true);
    const noGuildChat = await callQa({ op: 'live.chat', channel: 'guild', text: '없음' }, { token: userToken(uid) });
    expect(noGuildChat.body.ok).toBe(false);
  });

  it('mail.sendTest(boatSkin), codes.createTest, fortune.seedAll21, friends/blocks, events, rank, live, integrity, consent, daily.resetAll가 동작한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-all@example.test', admin: true });

    // mail.sendTest('cosmetics') 의상 첨부 검증
    const cosmeticsMailRes = await callQa({ op: 'mail.sendTest', preset: 'cosmetics' }, { token: userToken(uid) });
    expect(cosmeticsMailRes.status).toBe(200);
    expect(cosmeticsMailRes.body.ok).toBe(true);
    const cosmeticsMailRow = (await env.client.query<{ outfits: string[]; hats: string[]; costumes: string[] }>(
      `select outfits, hats, costumes from public.mails where user_id = $1 order by id desc limit 1`,
      [uid],
    )).rows[0];
    expect(cosmeticsMailRow.outfits.length).toBeGreaterThan(0);
    expect(cosmeticsMailRow.outfits).toContain('vest');
    expect(cosmeticsMailRow.hats.length).toBeGreaterThan(0);
    expect(cosmeticsMailRow.costumes.length).toBeGreaterThan(0);

    // mail.sendTest('boatSkin') + mail.clearMine
    const mailRes = await callQa({ op: 'mail.sendTest', preset: 'boatSkin' }, { token: userToken(uid) });
    expect(mailRes.status).toBe(200);
    expect(mailRes.body.ok).toBe(true);
    const mailRow = (await env.client.query<{ boat_skins: string[] }>(
      `select boat_skins from public.mails where user_id = $1 order by id desc limit 1`,
      [uid],
    )).rows[0];
    expect(mailRow.boat_skins).toContain('angler-raft');
    expect((await callQa({ op: 'mail.clearMine' }, { token: userToken(uid) })).body.ok).toBe(true);

    // codes.createTest + codes.resetMine
    const codeRes = await callQa({ op: 'codes.createTest', kind: 'coupon-active' }, { token: userToken(uid) });
    expect(codeRes.status).toBe(200);
    expect(codeRes.body.ok).toBe(true);
    if (codeRes.body.ok) {
      const code = codeRes.body.data?.code;
      expect(typeof code).toBe('string');
      expect(String(code).startsWith('QA-TEST-')).toBe(true);
    }
    expect((await callQa({ op: 'codes.resetMine' }, { token: userToken(uid) })).body.ok).toBe(true);

    // fortune
    expect((await callQa({ op: 'fortune.seedMonth', days: 5 }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'fortune.seedAll21' }, { token: userToken(uid) })).body.ok).toBe(true);
    const fortuneCnt = (await env.client.query<{ c: number }>(
      `select count(*)::int as c from public.daily_fortunes where user_id = $1`,
      [uid],
    )).rows[0].c;
    expect(fortuneCnt).toBe(21);
    expect((await callQa({ op: 'fortune.clearHistory' }, { token: userToken(uid) })).body.ok).toBe(true);

    // friends & blocks
    expect((await callQa({ op: 'friends.seed', mode: 'incoming' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'friends.seed', mode: 'clear' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'blocks.seed', mode: 'add' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'blocks.seed', mode: 'clear' }, { token: userToken(uid) })).body.ok).toBe(true);

    // events & rank
    expect((await callQa({ op: 'events.manage', kind: 'trio', action: 'seedAlmost' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'events.manage', kind: 'trio', action: 'clear' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'rank.injectWeekly', fame: 1234, sellGold: 56789, seedDummies: true }, { token: userToken(uid) })).body.ok).toBe(true);

    // live
    expect((await callQa({ op: 'live.notice', mode: 'post', text: '테스트 공지' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'live.notice', mode: 'clear' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'live.chat', channel: 'global', text: '안녕' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'live.catchFx' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'live.staffBadge', show: false }, { token: userToken(uid) })).body.ok).toBe(true);

    // integrity, consent, daily.resetAll
    expect((await callQa({ op: 'integrity.action', mode: 'set', stage: 2 }, { token: userToken(uid) })).body.ok).toBe(true);
    const integ = await callQa({ op: 'integrity.action', mode: 'get' }, { token: userToken(uid) });
    expect(integ.body.ok).toBe(true);
    if (integ.body.ok) expect(integ.body.data?.stage).toBe(2);
    expect((await callQa({ op: 'integrity.action', mode: 'reset' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'consent.reset' }, { token: userToken(uid) })).body.ok).toBe(true);
    expect((await callQa({ op: 'daily.resetAll' }, { token: userToken(uid) })).body.ok).toBe(true);
  });

  it('daily.resetAll은 saves_current.data.fortune·potions·namedPity를 함께 초기화하고 갱신된 state와 version을 반환한다', async () => {
    const uid = await seedUser(env.client, {
      uid: testUid(nextUid++),
      email: 'qa-daily-reset@example.test',
      state: {
        gold: 500,
        fortune: { day: '2026-11-25', kind: 'gold', index: 5 },
        potions: { 'luck-small': '2026-11-25' },
        namedPity: { day: '2026-11-25', misses: 4, fails: 2, wounds: { 'pacific-named-megalodon': 2 } },
      },
      version: 5,
    });

    const res = await callQa({ op: 'daily.resetAll' }, { token: userToken(uid) });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    if (res.body.ok) {
      expect(res.body.version).toBe(6);
      expect(res.body.state?.fortune).toBeNull();
      expect(res.body.state?.potions).toEqual({});
      expect(res.body.state?.namedPity.misses).toBe(0);
      expect(res.body.state?.namedPity.fails).toBe(0);
      expect(res.body.state?.namedPity.wounds).toEqual({});
    }

    const saveRow = (await env.client.query<{ version: string | number; data: { fortune?: unknown; potions?: unknown } }>(
      `select version, data from public.saves_current where user_id = $1`,
      [uid],
    )).rows[0];
    expect(Number(saveRow.version)).toBe(6);
    expect(saveRow.data.fortune).toBeNull();
    expect(saveRow.data.potions).toEqual({});
  });
});

describe('POST /api/dev/qa 픽스처 소유권 격리 및 더미 계정 충돌 회귀', () => {
  it('events.manage는 비테스트 활성 trio 이벤트와 진행 기록을 보존하고 qa-trio만 생성·종료·정리한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-event-iso@example.test' });
    const realEventId = 'live-real-trio';
    const qaEventId = 'qa-trio';
    const startsAt = new Date(Date.now() - 3_600_000).toISOString();
    const endsAt = new Date(Date.now() + 10 * 86_400_000).toISOString();

    try {
      await env.client.query(
        `insert into public.live_events (id, kind, title, description, starts_at, ends_at, active, config)
         values ($1, 'trio', '실제 삼총사 이벤트', '운영 이벤트', $2::timestamptz, $3::timestamptz, true, '{}'::jsonb)`,
        [realEventId, startsAt, endsAt],
      );
      const origEvent = (await env.client.query<{ ends_at: Date; active: boolean }>(
        `select ends_at, active from public.live_events where id = $1`,
        [realEventId],
      )).rows[0];
      await env.client.query(
        `insert into public.event_trio_progress (event_id, user_id, counts)
         values ($1, $2::uuid, '{"carp:normal": 1}'::jsonb)`,
        [realEventId, uid],
      );

      // seedAlmost는 전용 qa-trio에만 시딩해야 한다
      const seedRes = await callQa({ op: 'events.manage', kind: 'trio', action: 'seedAlmost' }, { token: userToken(uid) });
      expect(seedRes.status).toBe(200);
      expect(seedRes.body.ok).toBe(true);
      if (seedRes.body.ok) expect(seedRes.body.data?.eventId).toBe(qaEventId);

      const qaProg = (await env.client.query<{ event_id: string }>(
        `select event_id from public.event_trio_progress where user_id = $1 order by event_id`,
        [uid],
      )).rows.map(r => r.event_id);
      expect(qaProg).toEqual([realEventId, qaEventId]);

      // end는 qa-trio만 종료시키고 live-real-trio는 그대로 둔다
      const endRes = await callQa({ op: 'events.manage', kind: 'trio', action: 'end' }, { token: userToken(uid) });
      expect(endRes.status).toBe(200);
      expect(endRes.body.ok).toBe(true);
      if (endRes.body.ok) expect(endRes.body.data?.eventId).toBe(qaEventId);

      const afterEndReal = (await env.client.query<{ ends_at: Date; active: boolean }>(
        `select ends_at, active from public.live_events where id = $1`,
        [realEventId],
      )).rows[0];
      expect(afterEndReal.active).toBe(true);
      expect(afterEndReal.ends_at.getTime()).toBe(origEvent.ends_at.getTime());

      const afterEndQa = (await env.client.query<{ ends_at: Date }>(
        `select ends_at from public.live_events where id = $1`,
        [qaEventId],
      )).rows[0];
      expect(afterEndQa.ends_at.getTime()).toBeLessThan(Date.now());

      // clear는 qa-trio와 그 진행 행만 삭제하고 live-real-trio와 진행 행은 보존한다
      const clearRes = await callQa({ op: 'events.manage', kind: 'trio', action: 'clear' }, { token: userToken(uid) });
      expect(clearRes.status).toBe(200);
      expect(clearRes.body.ok).toBe(true);

      const qaEventRows = (await env.client.query(`select id from public.live_events where id = $1`, [qaEventId])).rows;
      expect(qaEventRows).toHaveLength(0);

      const realEventRows = (await env.client.query<{ ends_at: Date; active: boolean }>(
        `select ends_at, active from public.live_events where id = $1`,
        [realEventId],
      )).rows;
      expect(realEventRows).toHaveLength(1);
      expect(realEventRows[0].active).toBe(true);
      expect(realEventRows[0].ends_at.getTime()).toBe(origEvent.ends_at.getTime());

      const remainProg = (await env.client.query<{ event_id: string; counts: Record<string, number> }>(
        `select event_id, counts from public.event_trio_progress where user_id = $1`,
        [uid],
      )).rows;
      expect(remainProg).toHaveLength(1);
      expect(remainProg[0].event_id).toBe(realEventId);
      expect(remainProg[0].counts['carp:normal']).toBe(1);

      // qa-trio가 없는 상태에서 end를 호출해도 live-real-trio를 건드리지 않는다
      const endMissingRes = await callQa({ op: 'events.manage', kind: 'trio', action: 'end' }, { token: userToken(uid) });
      expect(endMissingRes.status).toBe(200);
      expect(endMissingRes.body.ok).toBe(true);
      if (endMissingRes.body.ok) expect(endMissingRes.body.data?.eventId).toBeUndefined();
      const stillActiveReal = (await env.client.query<{ ends_at: Date }>(
        `select ends_at from public.live_events where id = $1`,
        [realEventId],
      )).rows[0];
      expect(stillActiveReal.ends_at.getTime()).toBe(origEvent.ends_at.getTime());
    } finally {
      await env.client.query(`delete from public.event_trio_progress where event_id = any($1::text[])`, [[realEventId, qaEventId]]);
      await env.client.query(`delete from public.event_draws where event_id = any($1::text[])`, [[realEventId, qaEventId]]);
      await env.client.query(`delete from public.live_events where id = any($1::text[])`, [[realEventId, qaEventId]]);
    }
  });

  it('guild.seedPublic은 동일 이름의 일반 길드를 보존하고 서로 다른 두 사용자의 guild.joinSandbox 길드가 공존한다', async () => {
    const ownerUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-guild-real-owner@example.test' });
    const uidA = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-guild-user-a@example.test' });
    const uidB = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-guild-user-b@example.test' });
    let realGuildId: string | null = null;
    const createdGuildIds: string[] = [];

    try {
      const inserted = (await env.client.query<{ id: string }>(
        `insert into public.guilds (name, code, join_mode)
         values ('테스트자유단', 'REALG001', 'open')
         returning id::text as id`,
      )).rows[0];
      realGuildId = inserted.id;
      await env.client.query(
        `insert into public.guild_members (guild_id, user_id, role) values ($1::uuid, $2::uuid, 'leader')`,
        [realGuildId, ownerUid],
      );

      // seedPublic 시딩과 정리 모두 일반 유저의 '테스트자유단'을 삭제하지 않아야 한다
      const seedRes = await callQa({ op: 'guild.seedPublic' }, { token: userToken(uidA) });
      expect(seedRes.status).toBe(200);
      expect(seedRes.body.ok).toBe(true);

      const ownerMemberAfterSeed = (await env.client.query<{ guild_id: string; name: string }>(
        `select m.guild_id::text as guild_id, g.name
         from public.guild_members m join public.guilds g on g.id = m.guild_id
         where m.user_id = $1::uuid and m.left_at is null`,
        [ownerUid],
      )).rows;
      expect(ownerMemberAfterSeed).toEqual([{ guild_id: realGuildId, name: '테스트자유단' }]);

      const cleanRes = await callQa({ op: 'guild.seedPublic', clean: true }, { token: userToken(uidA) });
      expect(cleanRes.status).toBe(200);
      expect(cleanRes.body.ok).toBe(true);

      const ownerMemberAfterClean = (await env.client.query<{ guild_id: string; name: string }>(
        `select m.guild_id::text as guild_id, g.name
         from public.guild_members m join public.guilds g on g.id = m.guild_id
         where m.user_id = $1::uuid and m.left_at is null`,
        [ownerUid],
      )).rows;
      expect(ownerMemberAfterClean).toEqual([{ guild_id: realGuildId, name: '테스트자유단' }]);

      // 두 사용자가 각각 leader 샌드박스 길드를 만들어도 동시에 공존해야 한다
      const joinA = await callQa({ op: 'guild.joinSandbox', role: 'leader', memberCount: 3 }, { token: userToken(uidA) });
      expect(joinA.status).toBe(200);
      expect(joinA.body.ok).toBe(true);
      const guildIdA = joinA.body.ok ? String(joinA.body.data?.guildId ?? '') : '';
      const guildNameA = joinA.body.ok ? String(joinA.body.data?.guildName ?? '') : '';
      expect(guildIdA).not.toBe('');
      createdGuildIds.push(guildIdA);

      const joinB = await callQa({ op: 'guild.joinSandbox', role: 'leader', memberCount: 3 }, { token: userToken(uidB) });
      expect(joinB.status).toBe(200);
      expect(joinB.body.ok).toBe(true);
      const guildIdB = joinB.body.ok ? String(joinB.body.data?.guildId ?? '') : '';
      const guildNameB = joinB.body.ok ? String(joinB.body.data?.guildName ?? '') : '';
      expect(guildIdB).not.toBe('');
      createdGuildIds.push(guildIdB);

      expect(guildIdA).not.toBe(guildIdB);
      expect(guildNameA).not.toBe(guildNameB);

      const bothActive = (await env.client.query<{ user_id: string; guild_id: string; role: string }>(
        `select user_id::text as user_id, guild_id::text as guild_id, role
         from public.guild_members
         where user_id = any($1::uuid[]) and left_at is null`,
        [[uidA, uidB]],
      )).rows;
      expect(bothActive).toHaveLength(2);
      expect(bothActive.find(r => r.user_id === uidA)).toEqual({ user_id: uidA, guild_id: guildIdA, role: 'leader' });
      expect(bothActive.find(r => r.user_id === uidB)).toEqual({ user_id: uidB, guild_id: guildIdB, role: 'leader' });
    } finally {
      await callQa({ op: 'guild.seedPublic', clean: true }, { token: userToken(uidA) });
      await callQa({ op: 'guild.joinSandbox', role: 'none' }, { token: userToken(uidA) });
      await callQa({ op: 'guild.joinSandbox', role: 'none' }, { token: userToken(uidB) });
      const cleanupIds = [realGuildId, ...createdGuildIds].filter((id): id is string => Boolean(id));
      if (cleanupIds.length > 0) {
        await env.client.query(`delete from public.guilds where id = any($1::uuid[])`, [cleanupIds]);
      }
    }
  });

  it('ensureDevDummyUsers는 같은 UUID에 다른 이메일을 가진 기존 auth.users 행을 반환 목록에서 제외한다', async () => {
    const collidingId = '00000000-0000-4000-8000-000000000115';
    const collidingEmail = 'unrelated-collision@example.test';
    try {
      await env.client.query(`delete from auth.users where id = $1::uuid`, [collidingId]);
      await env.client.query(
        `insert into auth.users (id, email, email_verified, is_anonymous)
         values ($1::uuid, $2, true, false)`,
        [collidingId, collidingEmail],
      );

      const bots = await ensureDevDummyUsers(database().db, 15);
      expect(bots.some(b => b.id === collidingId)).toBe(false);
      expect(bots).toHaveLength(14);

      const row = (await env.client.query<{ email: string }>(
        `select email from auth.users where id = $1::uuid`,
        [collidingId],
      )).rows[0];
      expect(row.email).toBe(collidingEmail);
    } finally {
      await env.client.query(`delete from auth.users where id = $1::uuid`, [collidingId]);
    }
  });

  it('비샌드박스 일반 길드 소속 사용자의 길드 변경 보조 명령은 not-sandbox-guild로 차단하고 일반 길드를 보존한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-non-sandbox@example.test' });
    let realGuildId: string | null = null;

    try {
      const inserted = (await env.client.query<{ id: string }>(
        `insert into public.guilds (name, code, join_mode)
         values ('일반길드보존', 'REALG002', 'approval')
         returning id::text as id`,
      )).rows[0];
      realGuildId = inserted.id;
      await env.client.query(
        `insert into public.guild_members (guild_id, user_id, role) values ($1::uuid, $2::uuid, 'leader')`,
        [realGuildId, uid],
      );

      const ops = [
        { op: 'guild.setLevel', level: 5 },
        { op: 'guild.setBonuses', rank: 3 },
        { op: 'guild.addDummyMembers', count: 2 },
        { op: 'guild.seedRequests', count: 2 },
        { op: 'guild.createInvite', expired: false },
      ];
      for (const payload of ops) {
        const res = await callQa(payload, { token: userToken(uid) });
        expect(res.status, payload.op).toBe(200);
        expect(res.body.ok, payload.op).toBe(false);
        if (!res.body.ok) {
          expect(res.body.error, payload.op).toBe('not-sandbox-guild');
        }
      }

      const counts = (await env.client.query<{
        contrib: number;
        bonuses: number;
        members: number;
        requests: number;
        invites: number;
      }>(
        `select
           (select count(*)::int from public.guild_contributions where guild_id = $1::uuid) as contrib,
           (select count(*)::int from public.guild_bonuses where guild_id = $1::uuid) as bonuses,
           (select count(*)::int from public.guild_members where guild_id = $1::uuid and left_at is null) as members,
           (select count(*)::int from public.guild_join_requests where guild_id = $1::uuid) as requests,
           (select count(*)::int from public.guild_invite_keys where guild_id = $1::uuid) as invites`,
        [realGuildId],
      )).rows[0];
      expect(counts).toEqual({ contrib: 0, bonuses: 0, members: 1, requests: 0, invites: 0 });
    } finally {
      if (realGuildId) {
        await env.client.query(`delete from public.guilds where id = $1::uuid`, [realGuildId]);
      }
    }
  });

  it('trio seedComplete 직후 end는 starts_at <= completed_at < ends_at를 유지하고, 반복 시딩 시 starts_at을 유지하며, 종료 후 재시딩은 이전 완료를 비운다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-trio-timing@example.test' });
    const qaId = 'qa-trio';

    try {
      const firstSeed = await callQa({ op: 'events.manage', kind: 'trio', action: 'seedComplete' }, { token: userToken(uid) });
      expect(firstSeed.status).toBe(200);
      expect(firstSeed.body.ok).toBe(true);

      const firstEv = (await env.client.query<{ starts_at: Date; ends_at: Date }>(
        `select starts_at, ends_at from public.live_events where id = $1`,
        [qaId],
      )).rows[0];

      await new Promise(resolve => setTimeout(resolve, 15));

      const secondSeed = await callQa({ op: 'events.manage', kind: 'trio', action: 'seedComplete' }, { token: userToken(uid) });
      expect(secondSeed.status).toBe(200);
      expect(secondSeed.body.ok).toBe(true);

      const secondEv = (await env.client.query<{ starts_at: Date }>(
        `select starts_at from public.live_events where id = $1`,
        [qaId],
      )).rows[0];
      expect(secondEv.starts_at.getTime()).toBe(firstEv.starts_at.getTime());

      const endRes = await callQa({ op: 'events.manage', kind: 'trio', action: 'end' }, { token: userToken(uid) });
      expect(endRes.status).toBe(200);
      expect(endRes.body.ok).toBe(true);

      const endedEv = (await env.client.query<{ starts_at: Date; ends_at: Date }>(
        `select starts_at, ends_at from public.live_events where id = $1`,
        [qaId],
      )).rows[0];
      const progAfterEnd = (await env.client.query<{ completed_at: Date | null; updated_at: Date; counts: Record<string, number> }>(
        `select completed_at, updated_at, counts from public.event_trio_progress where event_id = $1 and user_id = $2::uuid`,
        [qaId, uid],
      )).rows[0];

      expect(progAfterEnd.completed_at).not.toBeNull();
      expect(progAfterEnd.completed_at!.getTime()).toBeGreaterThanOrEqual(endedEv.starts_at.getTime());
      expect(progAfterEnd.completed_at!.getTime()).toBeLessThan(endedEv.ends_at.getTime());
      expect(progAfterEnd.updated_at.getTime()).toBeLessThan(endedEv.ends_at.getTime());
      for (const [k, v] of Object.entries(progAfterEnd.counts)) {
        if (k.endsWith(':at')) {
          expect(v).toBeLessThan(endedEv.ends_at.getTime());
        }
      }

      // 종료된 상태에서 seedAlmost 호출 시 이전 완료 상태가 정리되고 새 활성 이벤트로 열려야 한다
      const reopenRes = await callQa({ op: 'events.manage', kind: 'trio', action: 'seedAlmost' }, { token: userToken(uid) });
      expect(reopenRes.status).toBe(200);
      expect(reopenRes.body.ok).toBe(true);

      const reopenedEv = (await env.client.query<{ ends_at: Date; active: boolean }>(
        `select ends_at, active from public.live_events where id = $1`,
        [qaId],
      )).rows[0];
      expect(reopenedEv.active).toBe(true);
      expect(reopenedEv.ends_at.getTime()).toBeGreaterThan(Date.now());

      const reopenedProg = (await env.client.query<{ completed_at: Date | null }>(
        `select completed_at from public.event_trio_progress where event_id = $1 and user_id = $2::uuid`,
        [qaId, uid],
      )).rows[0];
      expect(reopenedProg.completed_at).toBeNull();
    } finally {
      await env.client.query(`delete from public.event_trio_progress where event_id = $1`, [qaId]);
      await env.client.query(`delete from public.event_draws where event_id = $1`, [qaId]);
      await env.client.query(`delete from public.live_events where id = $1`, [qaId]);
    }
  });

  it('행운왕(draw) seedAlmost는 오늘 제외 부분 출석, seedComplete는 오늘 포함 전일 만근 출석과 더미 응모자를 구분 시딩한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-draw-seed@example.test' });
    const qaId = 'qa-draw';
    const today = gameDayOf(new Date().toISOString());
    const botIds = Array.from({ length: 9 }, (_, i) => `00000000-0000-4000-8000-0000000001${String(i + 1).padStart(2, '0')}`);

    try {
      const almostRes = await callQa({ op: 'events.manage', kind: 'draw', action: 'seedAlmost' }, { token: userToken(uid) });
      expect(almostRes.status).toBe(200);
      expect(almostRes.body.ok).toBe(true);

      const drawEv = (await env.client.query<{ config: { days?: string[] } }>(
        `select config from public.live_events where id = $1`,
        [qaId],
      )).rows[0];
      const eventDays = drawEv.config.days ?? [];
      expect(eventDays.length).toBeGreaterThanOrEqual(5);
      expect(eventDays).toContain(today);

      const almostMyDays = (await env.client.query<{ day: string }>(
        `select day from public.daily_fortunes where user_id = $1::uuid and day = any($2::text[]) order by day`,
        [uid, eventDays],
      )).rows.map(r => r.day);
      expect(almostMyDays).toHaveLength(eventDays.length - 1);
      expect(almostMyDays).not.toContain(today);

      const almostDummyCnt = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.daily_fortunes where user_id = any($1::uuid[]) and day = any($2::text[])`,
        [botIds, eventDays],
      )).rows[0].c;
      expect(almostDummyCnt).toBeGreaterThan(0);

      const completeRes = await callQa({ op: 'events.manage', kind: 'draw', action: 'seedComplete' }, { token: userToken(uid) });
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.ok).toBe(true);

      const completeMyRows = (await env.client.query<{ day: string; index: number }>(
        `select day, index from public.daily_fortunes where user_id = $1::uuid and day = any($2::text[]) order by day`,
        [uid, eventDays],
      )).rows;
      expect(completeMyRows).toHaveLength(eventDays.length);
      expect(completeMyRows.map(r => r.day)).toContain(today);
      expect(completeMyRows.every(r => Number(r.index) === 5)).toBe(true);

      const completeDummyStats = (await env.client.query<{ user_id: string; c: number; max_idx: number }>(
        `select user_id::text as user_id, count(*)::int as c, max(index)::int as max_idx
         from public.daily_fortunes
         where user_id = any($1::uuid[]) and day = any($2::text[])
         group by user_id`,
        [botIds, eventDays],
      )).rows;
      expect(completeDummyStats.length).toBeGreaterThan(0);
      expect(completeDummyStats.every(r => r.c === eventDays.length - 1 && r.max_idx === 3)).toBe(true);
    } finally {
      await env.client.query(`delete from public.daily_fortunes where user_id = any($1::uuid[])`, [[uid, ...botIds]]);
      await env.client.query(`delete from public.event_draws where event_id = $1`, [qaId]);
      await env.client.query(`delete from public.live_events where id = $1`, [qaId]);
    }
  });
});

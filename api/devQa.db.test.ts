// 스테이징·로컬 개발 QA 샌드박스 API(/api/dev/qa) 실제 Postgres 통합 검증.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

// 스테이징·로컬 개발 QA 샌드박스 API(/api/dev/qa) 실제 Postgres 통합 검증.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { namedWoundOf } from '../src/game/rules/pity.js';
import { gameDayOf } from '../src/game/rules/time.js';
import { ensureDevDummyUsers } from './_data/account.js';
import { devJoinSandboxGuild } from './_data/guilds.js';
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

  it('bounty.issueNamedTicket은 미지정 상처·실패를 보존하고 북대서양(7)·북극해(8) 네임드 상처 상한까지 저장한다', async () => {
    const today = gameDayOf(new Date().toISOString());
    const northQuest = 'northatlantic-named-gloucester-serpent';
    const arcticQuest = 'arctic-named-kalupiruk';
    const uid = await seedUser(env.client, {
      uid: testUid(nextUid++),
      email: 'qa-bounty-wounds@example.test',
      version: 5,
      state: {
        boat: 10,
        rod: 10,
        namedPity: {
          day: today,
          misses: 17,
          fails: 1,
          wounds: { [northQuest]: 6 },
        },
      },
    });

    const readNamedPity = async () => (await env.client.query<{
      version: string;
      pity: { day: string; misses: number; fails: number; wounds: Record<string, number> };
    }>(
      `select version::text as version, data->'namedPity' as pity from public.saves_current where user_id = $1`,
      [uid],
    )).rows[0];

    // 1) wounds·fails 모두 생략 시 기존 누적 상처(6)·실패(1)·세이브 버전을 그대로 보존한다
    const keepBoth = await callQa(
      { op: 'bounty.issueNamedTicket', questId: northQuest },
      { token: userToken(uid) },
    );
    expect(keepBoth.status).toBe(200);
    expect(keepBoth.body.ok).toBe(true);
    if (keepBoth.body.ok) {
      expect(keepBoth.body.state).toBeUndefined();
      expect(keepBoth.body.version).toBeUndefined();
    }
    const afterKeepBoth = await readNamedPity();
    expect(Number(afterKeepBoth.version)).toBe(5);
    expect(afterKeepBoth.pity).toMatchObject({
      day: today,
      misses: 17,
      fails: 1,
      wounds: { [northQuest]: 6 },
    });

    // 2) wounds 생략 + fails만 지정 시 기존 누적 상처(6)를 보존하고 fails만 갱신한다
    const failsOnly = await callQa(
      { op: 'bounty.issueNamedTicket', questId: northQuest, fails: 2 },
      { token: userToken(uid) },
    );
    expect(failsOnly.status).toBe(200);
    expect(failsOnly.body.ok).toBe(true);
    if (failsOnly.body.ok) {
      expect(failsOnly.body.version).toBe(6);
      expect(failsOnly.body.state?.namedPity.fails).toBe(2);
      expect(failsOnly.body.state?.namedPity.wounds[northQuest]).toBe(6);
    }

    // 3) 북대서양 네임드에 wounds: 7 명시 시 3으로 잘리지 않고 7이 저장되며 fails(2)는 보존된다
    const northMax = await callQa(
      { op: 'bounty.issueNamedTicket', questId: northQuest, wounds: 7 },
      { token: userToken(uid) },
    );
    expect(northMax.status).toBe(200);
    expect(northMax.body.ok).toBe(true);
    if (northMax.body.ok) {
      expect(northMax.body.state?.namedPity.fails).toBe(2);
      expect(northMax.body.state?.namedPity.wounds[northQuest]).toBe(7);
    }
    expect((await readNamedPity()).pity.wounds[northQuest]).toBe(7);

    // 4) 북극해 네임드에 wounds: 8 명시 시 3으로 잘리지 않고 8이 저장되고, 상한 초과는 8로 클램프된다
    const arcticMax = await callQa(
      { op: 'bounty.issueNamedTicket', questId: arcticQuest, wounds: 8 },
      { token: userToken(uid) },
    );
    expect(arcticMax.status).toBe(200);
    expect(arcticMax.body.ok).toBe(true);
    if (arcticMax.body.ok) {
      expect(arcticMax.body.state?.namedPity.wounds[arcticQuest]).toBe(8);
      expect(arcticMax.body.state?.namedPity.wounds[northQuest]).toBe(7);
    }
    expect((await readNamedPity()).pity.wounds[arcticQuest]).toBe(8);

    const arcticOver = await callQa(
      { op: 'bounty.issueNamedTicket', questId: arcticQuest, wounds: 12 },
      { token: userToken(uid) },
    );
    expect(arcticOver.status).toBe(200);
    expect(arcticOver.body.ok).toBe(true);
    if (arcticOver.body.ok) {
      expect(arcticOver.body.state?.namedPity.wounds[arcticQuest]).toBe(8);
    }
  });

  it('bounty.issueNamedTicket은 production·미인가 preview 계정·관리자 세션 없는 게스트·미인증 호출을 거부하고 도전권과 세이브를 변경하지 않는다', async () => {
    const today = gameDayOf(new Date().toISOString());
    const northQuest = 'northatlantic-named-gloucester-serpent';
    const initialPity = {
      day: today,
      misses: 9,
      fails: 1,
      wounds: { [northQuest]: 4 },
    };
    const adminUid = await seedUser(env.client, {
      uid: testUid(nextUid++),
      email: 'qa-bounty-deny-admin@example.test',
      admin: true,
      version: 3,
      state: { boat: 10, rod: 10, namedPity: initialPity },
    });
    const memberUid = await seedUser(env.client, {
      uid: testUid(nextUid++),
      email: 'qa-bounty-deny-member@example.test',
      version: 4,
      state: { boat: 10, rod: 10, namedPity: initialPity },
    });
    const guestUid = await seedUser(env.client, {
      uid: testUid(nextUid++),
      version: 5,
      state: { boat: 10, rod: 10, namedPity: initialPity },
    });

    const assertUntouched = async (uid: string, expectedVersion: number) => {
      const tickets = (await env.client.query(
        `select quest_id from public.bounty_tickets where user_id = $1`,
        [uid],
      )).rows;
      expect(tickets).toHaveLength(0);
      const progress = (await env.client.query(
        `select quest_id from public.bounty_progress where user_id = $1`,
        [uid],
      )).rows;
      expect(progress).toHaveLength(0);
      const save = (await env.client.query<{
        version: string;
        pity: { day: string; misses: number; fails: number; wounds: Record<string, number> };
      }>(
        `select version::text as version, data->'namedPity' as pity from public.saves_current where user_id = $1`,
        [uid],
      )).rows[0];
      expect(Number(save.version)).toBe(expectedVersion);
      expect(save.pity).toEqual(initialPity);
    };

    const payload = { op: 'bounty.issueNamedTicket', questId: northQuest, wounds: 7, fails: 2 };

    // 1) production 환경에서는 관리자 세션·쿠키가 있어도 404로 차단한다
    process.env.DEPLOY_ENV = 'production';
    const prodRes = await callQa(payload, { token: userToken(adminUid), adminToken: userToken(adminUid) });
    expect(prodRes.status).toBe(404);
    expect(prodRes.body.error).toBe('not-found');
    await assertUntouched(adminUid, 3);

    // 2) preview 환경에서 비관리자 일반 계정은 403으로 차단한다
    process.env.DEPLOY_ENV = 'preview';
    const memberRes = await callQa(payload, { token: userToken(memberUid) });
    expect(memberRes.status).toBe(403);
    await assertUntouched(memberUid, 4);

    // 3) preview 환경에서 승인된 관리자 세션이 없는 게스트는 403으로 차단한다
    const guestRes = await callQa(payload, { token: userToken(guestUid) });
    expect(guestRes.status).toBe(403);
    await assertUntouched(guestUid, 5);

    // 4) preview 환경에서 게임 세션이 없는 호출은 401로 차단한다
    const unauthRes = await callQa(payload, { adminToken: userToken(adminUid) });
    expect(unauthRes.status).toBe(401);
    await assertUntouched(adminUid, 3);
  });

  it('bounty.issueNamedTicket은 전일 경계 롤오버·실패 후 재시도·동시 요청에서도 상처와 DB 정합성을 유지한다', async () => {
    const nowIso = new Date().toISOString();
    const today = gameDayOf(nowIso);
    const questId = 'northatlantic-named-gloucester-serpent';
    const uid = await seedUser(env.client, {
      uid: testUid(nextUid++),
      email: 'qa-bounty-rollover-race@example.test',
      version: 2,
      state: {
        boat: 10,
        rod: 10,
        namedPity: {
          day: '2020-01-01',
          misses: 1,
          fails: 2,
          wounds: { [questId]: 6 },
        },
      },
    });

    const readSave = async () => (await env.client.query<{
      version: string;
      pity: { day: string; misses: number; fails: number; wounds: Record<string, number> };
    }>(
      `select version::text as version, data->'namedPity' as pity from public.saves_current where user_id = $1`,
      [uid],
    )).rows[0];

    // 1) 과거 날짜 상처(6) 상태에서 wounds 생략 호출 시 만료된 상처가 오늘 활성 상처로 살아나지 않는다
    const omitted = await callQa(
      { op: 'bounty.issueNamedTicket', questId },
      { token: userToken(uid) },
    );
    expect(omitted.status).toBe(200);
    expect(omitted.body.ok).toBe(true);
    const afterOmitted = await readSave();
    expect(Number(afterOmitted.version)).toBe(2);
    expect(namedWoundOf(afterOmitted.pity, questId, nowIso)).toBe(0);

    // 2) wounds: 4 명시 호출 시 오늘 날짜로 롤오버되며 과거 fails(2)를 이어받지 않고 0으로 초기화된다
    const explicit = await callQa(
      { op: 'bounty.issueNamedTicket', questId, wounds: 4 },
      { token: userToken(uid) },
    );
    expect(explicit.status).toBe(200);
    expect(explicit.body.ok).toBe(true);
    if (explicit.body.ok) {
      expect(explicit.body.version).toBe(3);
      expect(explicit.body.state?.namedPity).toEqual({
        day: today,
        misses: 0,
        fails: 0,
        wounds: { [questId]: 4 },
      });
    }
    const afterExplicit = await readSave();
    expect(Number(afterExplicit.version)).toBe(3);
    expect(afterExplicit.pity).toEqual({
      day: today,
      misses: 0,
      fails: 0,
      wounds: { [questId]: 4 },
    });

    // 3) 잘못된 비네임드 questId로 실패한 직후 정상 재시도가 성공한다
    const badRes = await callQa(
      { op: 'bounty.issueNamedTicket', questId: 'pacific-easy-common', wounds: 5 },
      { token: userToken(uid) },
    );
    expect(badRes.status).toBe(400);
    expect(badRes.body.error).toBe('bad-request');

    const retryRes = await callQa(
      { op: 'bounty.issueNamedTicket', questId, wounds: 5 },
      { token: userToken(uid) },
    );
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.ok).toBe(true);
    const beforeRaceVersion = Number((await readSave()).version);
    expect(beforeRaceVersion).toBe(4);

    // 4) 동일 사용자 동시 2회 호출 뒤에도 티켓·진행 1행과 단조 증가 버전 정합성을 유지한다
    const [r1, r2] = await Promise.all([
      callQa({ op: 'bounty.issueNamedTicket', questId, wounds: 6 }, { token: userToken(uid) }),
      callQa({ op: 'bounty.issueNamedTicket', questId, wounds: 7 }, { token: userToken(uid) }),
    ]);
    for (const r of [r1, r2]) {
      expect([200, 409]).toContain(r.status);
      if (r.status === 409) expect(r.body.error).toBe('version-conflict');
    }
    const okCount = [r1, r2].filter(r => r.status === 200).length;
    expect(okCount).toBeGreaterThanOrEqual(1);

    const tickets = (await env.client.query<{ quest_id: string }>(
      `select quest_id from public.bounty_tickets where user_id = $1`,
      [uid],
    )).rows;
    expect(tickets).toEqual([{ quest_id: questId }]);

    const progress = (await env.client.query<{ quest_id: string }>(
      `select quest_id from public.bounty_progress where user_id = $1 and quest_id = $2`,
      [uid, questId],
    )).rows;
    expect(progress).toEqual([{ quest_id: questId }]);

    const afterRace = await readSave();
    expect(Number(afterRace.version)).toBe(beforeRaceVersion + okCount);
    expect([6, 7]).toContain(afterRace.pity.wounds[questId]);
  });

  it('게스트 계정이 bounty.acceptGeneral·bounty.issueNamedTicket을 호출하면 account-only로 거부하고 DB 행을 쓰지 않는다', async () => {
    const guestUid = await seedUser(env.client, { uid: testUid(nextUid++) });

    const acc = await callQa({ op: 'bounty.acceptGeneral', zone: 'pacific', difficulty: 'easy' }, { token: userToken(guestUid) });
    expect(acc.status).toBe(200);
    expect(acc.body).toEqual({
      ok: false,
      error: 'account-only',
      msg: '정식 계정에서만 의뢰를 진행할 수 있습니다.',
    });

    const ticket = await callQa(
      { op: 'bounty.issueNamedTicket', questId: 'pacific-named-megalodon', wounds: 1 },
      { token: userToken(guestUid) },
    );
    expect(ticket.status).toBe(200);
    expect(ticket.body).toEqual({
      ok: false,
      error: 'account-only',
      msg: '정식 계정에서만 의뢰를 진행할 수 있습니다.',
    });

    const progCnt = (await env.client.query<{ c: number }>(
      `select count(*)::int as c from public.bounty_progress where user_id = $1`,
      [guestUid],
    )).rows[0].c;
    const ticketCnt = (await env.client.query<{ c: number }>(
      `select count(*)::int as c from public.bounty_tickets where user_id = $1`,
      [guestUid],
    )).rows[0].c;
    expect(progCnt).toBe(0);
    expect(ticketCnt).toBe(0);
  });

  it('consent.reset 후 consent.grant 호출 시 현재 약관 판의 동의 기록을 복구한다', async () => {
    const prevDate = process.env.CONSENT_EFFECTIVE_DATE;
    process.env.CONSENT_EFFECTIVE_DATE = '2020-01-01';
    try {
      const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-consent-grant@example.test' });
      const { consentPolicy } = await import('./_auth/consentPolicy.js');
      const { consentRequiredFor, hasAcceptedVersion } = await import('./_data/consent.js');
      const { db } = database();
      const policy = consentPolicy();

      const resetRes = await callQa({ op: 'consent.reset' }, { token: userToken(uid) });
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.ok).toBe(true);
      expect(await hasAcceptedVersion(db, uid, policy.version)).toBe(false);
      expect(await consentRequiredFor(db, { uid, guest: false }, policy, new Date())).toBe(true);

      const grantRes = await callQa({ op: 'consent.grant' }, { token: userToken(uid) });
      expect(grantRes.status).toBe(200);
      expect(grantRes.body.ok).toBe(true);
      expect(await hasAcceptedVersion(db, uid, policy.version)).toBe(true);
      expect(await consentRequiredFor(db, { uid, guest: false }, policy, new Date())).toBe(false);

      // 반복 호출 멱등성: 이미 동의 기록이 있어도 200으로 성공하고 consent_records 행이 유효하게 유지된다
      const grantAgainRes = await callQa({ op: 'consent.grant' }, { token: userToken(uid) });
      expect(grantAgainRes.status).toBe(200);
      expect(grantAgainRes.body.ok).toBe(true);
      expect(await hasAcceptedVersion(db, uid, policy.version)).toBe(true);
      const { rows: consentRows } = await env.client.query<{ c: number }>(
        'select count(*)::int as c from public.consent_records where user_id = $1 and version = $2',
        [uid, policy.version],
      );
      expect(consentRows[0].c).toBeGreaterThanOrEqual(1);
    } finally {
      if (prevDate === undefined) delete process.env.CONSENT_EFFECTIVE_DATE;
      else process.env.CONSENT_EFFECTIVE_DATE = prevDate;
    }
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

      const firstEv = (await env.client.query<{ starts_at: Date; ends_at: Date; config: { drawPool?: { winnerCount: number } } }>(
        `select starts_at, ends_at, config from public.live_events where id = $1`,
        [qaId],
      )).rows[0];
      expect(firstEv.config.drawPool).toEqual({ winnerCount: 2 });

      const completedCnt = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.event_trio_progress where event_id = $1 and completed_at is not null`,
        [qaId],
      )).rows[0].c;
      expect(completedCnt).toBe(6);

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

  it('행운왕(draw)은 전용 기준일(2000-01-01..05)로 단계별 시딩하고 오늘 일반 운세를 보존하며 clear 시 전용 기준일 행을 정리한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-draw-seed@example.test' });
    const qaId = 'qa-draw';
    const today = gameDayOf(new Date().toISOString());
    const drawDays = ['2000-01-01', '2000-01-02', '2000-01-03', '2000-01-04', '2000-01-05'];
    const botIds = Array.from({ length: 9 }, (_, i) => `00000000-0000-4000-8000-0000000001${String(i + 1).padStart(2, '0')}`);

    try {
      await env.client.query(
        `insert into public.daily_fortunes (user_id, day, kind, index, score)
         values ($1::uuid, $2, 'gold', 5, 97)
         on conflict (user_id, day) do update set kind = excluded.kind, index = excluded.index, score = excluded.score`,
        [uid, today],
      );

      const almostRes = await callQa({ op: 'events.manage', kind: 'draw', action: 'seedAlmost' }, { token: userToken(uid) });
      expect(almostRes.status).toBe(200);
      expect(almostRes.body.ok).toBe(true);

      const drawEv = (await env.client.query<{ config: { days?: string[] } }>(
        `select config from public.live_events where id = $1`,
        [qaId],
      )).rows[0];
      expect(drawEv.config.days).toEqual(drawDays);

      const almostMyDays = (await env.client.query<{ day: string }>(
        `select day from public.daily_fortunes where user_id = $1::uuid and day = any($2::text[]) order by day`,
        [uid, drawDays],
      )).rows.map(r => r.day);
      expect(almostMyDays).toEqual(drawDays.slice(0, 4));

      const almostDummyCnt = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.daily_fortunes where user_id = any($1::uuid[]) and day = any($2::text[])`,
        [botIds, drawDays],
      )).rows[0].c;
      expect(almostDummyCnt).toBeGreaterThan(0);

      const completeRes = await callQa({ op: 'events.manage', kind: 'draw', action: 'seedComplete' }, { token: userToken(uid) });
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.ok).toBe(true);

      const completeMyRows = (await env.client.query<{ day: string; index: number }>(
        `select day, index from public.daily_fortunes where user_id = $1::uuid and day = any($2::text[]) order by day`,
        [uid, drawDays],
      )).rows;
      expect(completeMyRows.map(r => r.day)).toEqual(drawDays);
      expect(completeMyRows.every(r => Number(r.index) === 5)).toBe(true);

      const completeDummyStats = (await env.client.query<{ user_id: string; c: number; max_idx: number }>(
        `select user_id::text as user_id, count(*)::int as c, max(index)::int as max_idx
         from public.daily_fortunes
         where user_id = any($1::uuid[]) and day = any($2::text[])
         group by user_id`,
        [botIds, drawDays],
      )).rows;
      expect(completeDummyStats.length).toBeGreaterThan(0);
      expect(completeDummyStats.every(r => r.c === 4 && r.max_idx === 3)).toBe(true);

      // seedTie는 본인 + 봇 3명 4인 공동 1위(500점·5일·3등급) + 하위 봇 2명(360점·4일) + drawPool { winnerCount: 1 }을 시딩한다
      const badTieRes = await callQa({ op: 'events.manage', kind: 'trio', action: 'seedTie' }, { token: userToken(uid) });
      expect(badTieRes.status).toBe(400);

      const tieRes = await callQa({ op: 'events.manage', kind: 'draw', action: 'seedTie' }, { token: userToken(uid) });
      expect(tieRes.status).toBe(200);
      expect(tieRes.body.ok).toBe(true);

      const tieEv = (await env.client.query<{ config: { days?: string[]; drawPool?: { winnerCount: number } } }>(
        `select config from public.live_events where id = $1`,
        [qaId],
      )).rows[0];
      expect(tieEv.config.days).toEqual(drawDays);
      expect(tieEv.config.drawPool).toEqual({ winnerCount: 1 });

      const tieLeaderboard = (await env.client.query<{ user_id: string; total: number; days: number }>(
        `select user_id::text as user_id, sum(score)::int as total, count(*)::int as days
         from public.daily_fortunes
         where day = any($1::text[])
         group by user_id
         order by total desc, days desc`,
        [drawDays],
      )).rows;
      const topTied = tieLeaderboard.filter(r => r.total === 500 && r.days === 5);
      const lowerBots = tieLeaderboard.filter(r => r.total === 360 && r.days === 4);
      expect(topTied).toHaveLength(4);
      expect(topTied.some(r => r.user_id === uid)).toBe(true);
      expect(lowerBots).toHaveLength(2);

      // 오늘 날짜의 일반 운세 행은 그대로 유지돼야 한다
      const todayRowAfterSeed = (await env.client.query<{ kind: string; score: number }>(
        `select kind, score from public.daily_fortunes where user_id = $1::uuid and day = $2`,
        [uid, today],
      )).rows;
      expect(todayRowAfterSeed).toEqual([{ kind: 'gold', score: 97 }]);

      // clear 후 전용 기준일 행은 모두 정리되고 오늘 일반 운세 행은 그대로 남아야 한다
      const clearRes = await callQa({ op: 'events.manage', kind: 'draw', action: 'clear' }, { token: userToken(uid) });
      expect(clearRes.status).toBe(200);
      expect(clearRes.body.ok).toBe(true);

      const remainDrawDays = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.daily_fortunes where day = any($1::text[])`,
        [drawDays],
      )).rows[0].c;
      expect(remainDrawDays).toBe(0);

      const todayRowAfterClear = (await env.client.query<{ kind: string; score: number }>(
        `select kind, score from public.daily_fortunes where user_id = $1::uuid and day = $2`,
        [uid, today],
      )).rows;
      expect(todayRowAfterClear).toEqual([{ kind: 'gold', score: 97 }]);
    } finally {
      await env.client.query(`delete from public.daily_fortunes where user_id = any($1::uuid[]) or day = any($2::text[])`, [[uid, ...botIds], drawDays]);
      await env.client.query(`delete from public.event_draws where event_id = $1`, [qaId]);
      await env.client.query(`delete from public.live_events where id = $1`, [qaId]);
    }
  });

  it('devJoinSandboxGuild(member)는 리더 봇을 확보할 수 없으면 호출자의 기존 일반 길드와 소속을 그대로 보존한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-no-leader-bot@example.test' });
    let realGuildId: string | null = null;

    try {
      const inserted = (await env.client.query<{ id: string }>(
        `insert into public.guilds (name, code, join_mode)
         values ('기존일반길드', 'REALG003', 'approval')
         returning id::text as id`,
      )).rows[0];
      realGuildId = inserted.id;
      await env.client.query(
        `insert into public.guild_members (guild_id, user_id, role) values ($1::uuid, $2::uuid, 'leader')`,
        [realGuildId, uid],
      );

      const res = await devJoinSandboxGuild(database().withTransaction, uid, [], 'member');
      expect(res).toEqual({ guildId: null, guildName: null });

      const membership = (await env.client.query<{ guild_id: string; role: string }>(
        `select guild_id::text as guild_id, role from public.guild_members
         where user_id = $1::uuid and left_at is null`,
        [uid],
      )).rows;
      expect(membership).toEqual([{ guild_id: realGuildId, role: 'leader' }]);
    } finally {
      if (realGuildId) {
        await env.client.query(`delete from public.guilds where id = $1::uuid`, [realGuildId]);
      }
    }
  });

  it('일반 사용자가 공개 테스트 길드(테스트자유단)에 소속된 상태에서는 guild.seedPublic과 clean이 해당 길드와 소속을 삭제하지 않는다', async () => {
    const adminUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-pub-seeder@example.test' });
    const memberUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-pub-joiner@example.test' });
    const openPublicGuildId = '00000000-0000-4000-8000-000000000201';

    try {
      expect((await callQa({ op: 'guild.seedPublic' }, { token: userToken(adminUid) })).body.ok).toBe(true);
      await env.client.query(
        `insert into public.guild_members (guild_id, user_id, role) values ($1::uuid, $2::uuid, 'member')`,
        [openPublicGuildId, memberUid],
      );

      expect((await callQa({ op: 'guild.seedPublic' }, { token: userToken(adminUid) })).body.ok).toBe(true);
      const afterReseed = (await env.client.query<{ guild_id: string }>(
        `select guild_id::text as guild_id from public.guild_members where user_id = $1::uuid and left_at is null`,
        [memberUid],
      )).rows;
      expect(afterReseed).toEqual([{ guild_id: openPublicGuildId }]);

      expect((await callQa({ op: 'guild.seedPublic', clean: true }, { token: userToken(adminUid) })).body.ok).toBe(true);
      const afterClean = (await env.client.query<{ guild_id: string }>(
        `select guild_id::text as guild_id from public.guild_members where user_id = $1::uuid and left_at is null`,
        [memberUid],
      )).rows;
      expect(afterClean).toEqual([{ guild_id: openPublicGuildId }]);

      const guildStillExists = (await env.client.query(
        `select id from public.guilds where id = $1::uuid`,
        [openPublicGuildId],
      )).rows;
      expect(guildStillExists).toHaveLength(1);
    } finally {
      await env.client.query(`delete from public.guild_members where user_id = $1::uuid`, [memberUid]);
      await callQa({ op: 'guild.seedPublic', clean: true }, { token: userToken(adminUid) });
    }
  });

  it('friends.seed는 차단된 봇을 제외하고 blocks.seed(add)는 기존 친구 관계를 제거해 친구·차단 상호 배제를 유지한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-friend-block@example.test' });
    const blockedBots = [
      '00000000-0000-4000-8000-000000000101',
      '00000000-0000-4000-8000-000000000102',
    ];

    try {
      // 1) 먼저 봇 1, 2를 차단한 상태에서 friends.seed(incoming/accepted/outgoing)를 실행해도 차단된 봇은 친구 행이 생기지 않는다
      expect((await callQa({ op: 'blocks.seed', mode: 'add' }, { token: userToken(uid) })).body.ok).toBe(true);

      for (const mode of ['incoming', 'accepted', 'outgoing'] as const) {
        expect((await callQa({ op: 'friends.seed', mode }, { token: userToken(uid) })).body.ok).toBe(true);
        const overlapping = (await env.client.query(
          `select 1 from public.friends
           where (requester_id = $1::uuid and addressee_id = any($2::uuid[]))
              or (addressee_id = $1::uuid and requester_id = any($2::uuid[]))`,
          [uid, blockedBots],
        )).rows;
        expect(overlapping, `mode=${mode}`).toHaveLength(0);
      }

      // 2) 차단을 비우고 봇 1, 2, 3과 친구 관계를 맺은 뒤 blocks.seed(add)를 실행하면 봇 1, 2와의 친구 행이 제거된다
      expect((await callQa({ op: 'blocks.seed', mode: 'clear' }, { token: userToken(uid) })).body.ok).toBe(true);
      expect((await callQa({ op: 'friends.seed', mode: 'accepted' }, { token: userToken(uid) })).body.ok).toBe(true);

      const beforeBlockFriends = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.friends
         where (requester_id = $1::uuid and addressee_id = any($2::uuid[]))
            or (addressee_id = $1::uuid and requester_id = any($2::uuid[]))`,
        [uid, blockedBots],
      )).rows[0].c;
      expect(beforeBlockFriends).toBe(2);

      expect((await callQa({ op: 'blocks.seed', mode: 'add' }, { token: userToken(uid) })).body.ok).toBe(true);

      const afterBlockFriends = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.friends
         where (requester_id = $1::uuid and addressee_id = any($2::uuid[]))
            or (addressee_id = $1::uuid and requester_id = any($2::uuid[]))`,
        [uid, blockedBots],
      )).rows[0].c;
      expect(afterBlockFriends).toBe(0);

      const blockCount = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.blocks where user_id = $1::uuid and blocked_id = any($2::uuid[])`,
        [uid, blockedBots],
      )).rows[0].c;
      expect(blockCount).toBe(2);
    } finally {
      await env.client.query(`delete from public.friends where requester_id = $1::uuid or addressee_id = $1::uuid`, [uid]);
      await env.client.query(`delete from public.blocks where user_id = $1::uuid or blocked_id = $1::uuid`, [uid]);
    }
  });

  it('events.manage reuseActive=true는 활성 이벤트와 진행도를 보존하고 만료 경계·빈 DB 동시 생성을 안전하게 처리한다', async () => {
    const uid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-reuse-event@example.test' });
    const tok = userToken(uid);
    try {
      // (a) 활성 이벤트 + 점수 행 존재 시 같은 eventId를 재사용하고 점수를 보존한다
      const created = await callQa({ op: 'events.manage', kind: 'championship', action: 'create' }, { token: tok });
      expect(created.status).toBe(200);
      expect(created.body.ok).toBe(true);
      const createdId = created.body.ok ? String(created.body.data?.eventId) : '';
      expect(createdId).toBeTruthy();

      await env.client.query(
        `insert into public.event_championship_scores (event_id, user_id, score, best_fish_id, best_fish_score, catches, dex, hats_granted, pending_gold, pending_fame, updated_at)
         values ($1, $2::uuid, 1234, 'carp', 500, 3, '{}'::jsonb, '[]'::jsonb, 100, 10, now())`,
        [createdId, uid],
      );

      const reused = await callQa(
        { op: 'events.manage', kind: 'championship', action: 'create', reuseActive: true },
        { token: tok },
      );
      expect(reused.status).toBe(200);
      expect(reused.body.ok).toBe(true);
      if (reused.body.ok) expect(reused.body.data?.eventId).toBe(createdId);

      const preservedScore = (await env.client.query<{ score: number }>(
        'select score from public.event_championship_scores where event_id = $1 and user_id = $2::uuid',
        [createdId, uid],
      )).rows[0]?.score;
      expect(preservedScore).toBe(1234);

      // (b) ends_at <= now 만료 경계에서는 새 활성 기간으로 다시 생성한다
      await env.client.query(
        `update public.live_events set ends_at = now() - interval '1 second' where id = $1`,
        [createdId],
      );
      const recreated = await callQa(
        { op: 'events.manage', kind: 'championship', action: 'create', reuseActive: true },
        { token: tok },
      );
      expect(recreated.status).toBe(200);
      expect(recreated.body.ok).toBe(true);
      const recreatedEnd = (await env.client.query<{ active_now: boolean }>(
        `select (starts_at <= now() and ends_at > now() and active) as active_now
         from public.live_events where id = $1`,
        [createdId],
      )).rows[0]?.active_now;
      expect(recreatedEnd).toBe(true);

      // (c) 빈 DB에서 동시 2회 create(reuseActive=true) 호출 시 모두 성공하고 단일 행·동일 eventId를 반환한다
      await callQa({ op: 'events.manage', kind: 'championship', action: 'clear' }, { token: tok });
      const [r1, r2] = await Promise.all([
        callQa({ op: 'events.manage', kind: 'championship', action: 'create', reuseActive: true }, { token: tok }),
        callQa({ op: 'events.manage', kind: 'championship', action: 'create', reuseActive: true }, { token: tok }),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r1.body.ok).toBe(true);
      expect(r2.body.ok).toBe(true);
      if (r1.body.ok && r2.body.ok) {
        expect(r1.body.data?.eventId).toBeTruthy();
        expect(r1.body.data?.eventId).toBe(r2.body.data?.eventId);
      }
      const rowCount = (await env.client.query<{ c: number }>(
        `select count(*)::int as c from public.live_events where kind = 'championship'`,
      )).rows[0].c;
      expect(rowCount).toBe(1);
    } finally {
      await callQa({ op: 'events.manage', kind: 'championship', action: 'clear' }, { token: tok });
    }
  });

  it('consent.grant는 preview 비관리자(403)와 production(404)에서 거부되며 consent_records를 변경하지 않는다', async () => {
    const prevEnv = process.env.DEPLOY_ENV;
    const prevDate = process.env.CONSENT_EFFECTIVE_DATE;
    process.env.CONSENT_EFFECTIVE_DATE = '2020-01-01';
    try {
      const memberUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-consent-denied@example.test' });
      const adminUid = await seedUser(env.client, { uid: testUid(nextUid++), email: 'qa-consent-prod@example.test', admin: true });

      process.env.DEPLOY_ENV = 'preview';
      const previewDenied = await callQa({ op: 'consent.grant' }, { token: userToken(memberUid) });
      expect(previewDenied.status).toBe(403);
      const previewRows = (await env.client.query<{ c: number }>(
        'select count(*)::int as c from public.consent_records where user_id = $1::uuid',
        [memberUid],
      )).rows[0].c;
      expect(previewRows).toBe(0);

      process.env.DEPLOY_ENV = 'production';
      const prodDenied = await callQa({ op: 'consent.grant' }, { token: userToken(adminUid), adminToken: userToken(adminUid) });
      expect(prodDenied.status).toBe(404);
      const prodRows = (await env.client.query<{ c: number }>(
        'select count(*)::int as c from public.consent_records where user_id = $1::uuid',
        [adminUid],
      )).rows[0].c;
      expect(prodRows).toBe(0);
    } finally {
      if (prevEnv === undefined) delete process.env.DEPLOY_ENV;
      else process.env.DEPLOY_ENV = prevEnv;
      if (prevDate === undefined) delete process.env.CONSENT_EFFECTIVE_DATE;
      else process.env.CONSENT_EFFECTIVE_DATE = prevDate;
    }
  });
});

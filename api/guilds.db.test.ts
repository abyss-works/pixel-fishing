// 길드 함수 — 실제 Postgres에서 계정 전용, 만들기·이름 바꾸기·가입 방식·코드로 들어오기·가입 신청 처리·떠나기·내보내기·위임·보너스 기부와
// 응답 형식, 소속 변경 알림과 실시간 알림을 검사한다.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedUser, startActionEnv, testUid, sessionHeaders, userToken } from './_dbTest/actionHarness.js';
import type { ActionEnv } from './_dbTest/actionHarness.js';
import { provideNotify, provideNotifyGuild, providePresence } from './_server/livePresence.js';
import type { ServerMessage } from '../src/game/rules/live.js';
import { guildRoutes } from './guilds.js';

const nameLookup = vi.hoisted(() => ({ fail: false }));
vi.mock('./_data/guilds.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./_data/guilds.js')>();
  return {
    ...actual,
    guildNameOf: (...args: Parameters<typeof actual.guildNameOf>) => {
      if (nameLookup.fail) throw new Error('name lookup down');
      return actual.guildNameOf(...args);
    },
  };
});

let env: ActionEnv;
const A = testUid(971);
const B = testUid(972);
const C = testUid(973);
const GUEST = testUid(974);
const D = testUid(975);
const E = testUid(976);

const changes: [string, string | null][] = [];
const notes: [string, ServerMessage][] = [];
provideNotify((uid, msg) => { notes.push([uid, msg]); });
const guildNotes: [string, ServerMessage][] = [];
provideNotifyGuild((guildId, msg) => { guildNotes.push([guildId, msg]); });
const changeNames: [string, string | null][] = [];
const routes = guildRoutes((uid, guild, name) => { changes.push([uid, guild]); changeNames.push([uid, name]); });

beforeAll(async () => {
  env = await startActionEnv();
  await seedUser(env.client, { uid: A, email: 'ga@test.dev', nickname: '가람', state: {} });
  await seedUser(env.client, { uid: B, email: 'gb@test.dev', nickname: '나루', state: {} });
  await seedUser(env.client, { uid: C, email: 'gc@test.dev', nickname: '다온', state: {} });
  await seedUser(env.client, { uid: GUEST, nickname: '손님', state: {} });
  await seedUser(env.client, { uid: D, email: 'gd@test.dev', nickname: '라온', state: { gold: 200_000 } });
  await seedUser(env.client, { uid: E, email: 'ge@test.dev', nickname: '마루', state: { gold: 1_000_000 } });
});
afterAll(async () => {
  await env?.stop();
});
afterEach(() => providePresence(() => null));

async function call(path: string, method: string, who: string | null, opts: { body?: unknown; params?: Record<string, string>; query?: Record<string, string> } = {}) {
  const out: { status: number; body: unknown } = { status: 0, body: undefined };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(b: unknown) { out.body = b; },
    setHeader() {},
  };
  await routes[path]({ method, body: opts.body, params: opts.params ?? {}, query: opts.query ?? {}, headers: sessionHeaders(who && userToken(who)) } as never,
    res as never);
  return out;
}

interface MeBody {
  guild: { id: string; name: string; role: string; code: string; joinMode: string; pitch: string | null;
    requests: { uid: string; nick: string }[];
    members: { uid: string; nick: string; role: string; online: boolean; leftAt: string | null }[] } | null;
  request: { code: string; name: string } | null;
  cooldownUntil: string | null;
}
const mine = async (who: string) => (await call('/api/guilds/me', 'GET', who)).body as MeBody;

describe('길드 함수', () => {
  it('세션이 없으면 401, 게스트는 403, 메서드가 틀리면 405다', async () => {
    expect(await call('/api/guilds/me', 'GET', null)).toMatchObject({ status: 401 });
    expect(await call('/api/guilds', 'POST', GUEST, { body: { name: '손님길드' } })).toMatchObject({ status: 403, body: { error: 'account-only' } });
    expect(await call('/api/guild-memberships', 'POST', GUEST, { body: { code: 'ABCD2345' } })).toMatchObject({ status: 403 });
    expect(await call('/api/guilds', 'GET', A)).toMatchObject({ status: 405 });
    expect(await mine(A)).toEqual({ guild: null, request: null, cooldownUntil: null });
  });

  it('만들고, 가입 방식을 바꿔 코드로 들어오고, 위임·내보내기·떠나기를 거친다', async () => {
    expect(await call('/api/guilds', 'POST', A, { body: { name: '가 나' } })).toMatchObject({ status: 400, body: { error: 'bad-name' } });
    const made = await call('/api/guilds', 'POST', A, { body: { name: ' 심해선단 ' } });
    expect(made).toMatchObject({ status: 201 });
    const id = (made.body as { id: string }).id;
    expect(changes.at(-1)).toEqual([A, id]);
    expect(changeNames.at(-1)).toEqual([A, '심해선단']);
    expect(await call('/api/guilds', 'POST', B, { body: { name: '심해선단' } })).toMatchObject({ status: 409, body: { error: 'name-taken' } });

    const code = (await mine(A)).guild!.code;
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(await call('/api/guilds/:id', 'PATCH', A, { params: { id }, body: { joinMode: 'free' } }))
      .toMatchObject({ status: 400, body: { error: 'bad-join-mode' } });
    expect(await call('/api/guilds/:id', 'PATCH', A, { params: { id }, body: { pitch: '가'.repeat(61) } }))
      .toMatchObject({ status: 400, body: { error: 'bad-pitch' } });
    expect(await call('/api/guilds/:id', 'PATCH', A, { params: { id }, body: {} })).toMatchObject({ status: 400, body: { error: 'bad-settings' } });
    expect(await call('/api/guilds/:id', 'PATCH', A, { params: { id }, body: { joinMode: 'open', pitch: '  같이 낚시해요 ' } }))
      .toMatchObject({ status: 200, body: { joinMode: 'open', pitch: '같이 낚시해요' } });
    expect(guildNotes.at(-1)).toEqual([id, { t: 'guild', kind: 'updated', guild: '', nick: null }]);
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code: 'nope' } })).toMatchObject({ status: 400, body: { error: 'bad-code' } });
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code: 'ZZZZ2222' } })).toMatchObject({ status: 404, body: { error: 'bad-code' } });
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code: code.toLowerCase() } }))
      .toMatchObject({ status: 201, body: { id, result: 'joined' } });
    expect(await call('/api/guild-memberships', 'POST', C, { body: { code } })).toMatchObject({ status: 201 });
    expect(changes.at(-1)).toEqual([C, id]);
    expect(changeNames.at(-1)).toEqual([C, '심해선단']);
    expect(await call('/api/guilds/:id', 'PATCH', B, { params: { id }, body: { joinMode: 'closed' } }))
      .toMatchObject({ status: 403, body: { error: 'not-leader' } });

    providePresence(uid => (uid === B ? { uid: B, nick: '나루', boat: 1, fame: 0, region: 'deep', x: 0, y: 0, dir: 0, line: false } : null));
    const view = await mine(A);
    expect(view.guild).toMatchObject({ id, name: '심해선단', role: 'leader', code, joinMode: 'open', pitch: '같이 낚시해요', requests: [] });
    expect(view.guild?.members.map(m => [m.nick, m.role, m.online])).toEqual(
      [['가람', 'leader', false], ['나루', 'member', true], ['다온', 'member', false]]);
    expect((await mine(B)).guild).toMatchObject({ role: 'member', code, requests: [] });
    // 성장·기여·항해일지 — 새 길드는 Lv1이고 판매가 보너스가 비용 없이 1단계다. 만든 사람과 들어온 사람이 항해일지에 남는다
    expect(view.guild).toMatchObject({
      growth: { level: 1, total: 0, floor: 0, next: 10_000 },
      effects: { sell: 0.02, bag: 0, named: 0, rare: 0, mutation: 0 },
      members: [{ contribution: { total: 0, today: 0 } }, { contribution: { total: 0, today: 0 } }, { contribution: { total: 0, today: 0 } }],
    });
    expect((view.guild as unknown as { logbook: { kind: string; nick: string }[] }).logbook.map(l => [l.kind, l.nick]))
      .toEqual([['join', '다온'], ['join', '나루'], ['join', '가람']]);

    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', B, { params: { id, uid: C } })).toMatchObject({ status: 403 });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', A, { params: { id, uid: A } }))
      .toMatchObject({ status: 409, body: { error: 'handover-first' } });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', A, { params: { id, uid: C } }))
      .toMatchObject({ status: 200, body: { result: 'kicked' } });
    expect(changes.at(-1)).toEqual([C, null]);
    expect(changeNames.at(-1)).toEqual([C, null]);
    expect(notes.at(-1)).toEqual([C, { t: 'guild', kind: 'updated', guild: '', nick: null }]);
    expect(guildNotes.at(-1)).toEqual([id, { t: 'guild', kind: 'updated', guild: '', nick: null }]);
    expect(await call('/api/guilds/:id/leader', 'PUT', A, { params: { id }, body: { uid: 'x' } })).toMatchObject({ status: 400 });
    expect(await call('/api/guilds/:id/leader', 'PUT', A, { params: { id }, body: { uid: C } })).toMatchObject({ status: 404 });
    expect(await call('/api/guilds/:id/leader', 'PUT', A, { params: { id }, body: { uid: B } }))
      .toMatchObject({ status: 200, body: { result: 'handed-over' } });
    expect(guildNotes.at(-1)).toEqual([id, { t: 'guild', kind: 'updated', guild: '', nick: null }]);
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', A, { params: { id, uid: A } }))
      .toMatchObject({ status: 200, body: { result: 'left' } });
    expect(changes.at(-1)).toEqual([A, null]);
    const after = await mine(B);
    expect(after.guild?.members.map(m => [m.nick, m.role, m.leftAt === null])).toEqual(
      [['나루', 'leader', true], ['가람', 'member', false], ['다온', 'member', false]]);
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', B, { params: { id, uid: B } }))
      .toMatchObject({ status: 200, body: { result: 'dissolved' } });
    expect(await mine(B)).toEqual({ guild: null, request: null, cooldownUntil: expect.any(String) });
  });

  it('승인 가입 길드에 코드로 오면 신청이 되어 길드장에게 알리고, 승인과 거절은 신청한 사람에게 알린다', async () => {
    await env.client.query('delete from public.guild_rejoin_cooldowns where user_id = any($1)', [[A, B, C]]);
    const id = ((await call('/api/guilds', 'POST', A, { body: { name: '승인선단' } })).body as { id: string }).id;
    const code = (await mine(A)).guild!.code;
    notes.length = 0;
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code } })).toMatchObject({ status: 202, body: { id, result: 'requested' } });
    expect(notes).toEqual([[A, { t: 'guild', kind: 'request', guild: '승인선단', nick: '나루' }]]);
    expect(await mine(B)).toMatchObject({ guild: null, request: { code, name: '승인선단' } });
    expect((await mine(A)).guild?.requests.map(r => r.nick)).toEqual(['나루']);
    await call('/api/guild-memberships', 'POST', C, { body: { code } });

    expect(await call('/api/guilds/:id/requests/:uid/approval', 'POST', C, { params: { id, uid: B } })).toMatchObject({ status: 404 });
    expect(await call('/api/guilds/:id/requests/:uid/approval', 'POST', A, { params: { id, uid: B } }))
      .toMatchObject({ status: 201, body: { result: 'approved' } });
    expect(changes.at(-1)).toEqual([B, id]);
    expect(changeNames.at(-1)).toEqual([B, '승인선단']);
    expect(notes.at(-1)).toEqual([B, { t: 'guild', kind: 'approved', guild: '승인선단', nick: null }]);
    expect(await call('/api/guilds/:id/requests/:uid', 'DELETE', A, { params: { id, uid: C } }))
      .toMatchObject({ status: 200, body: { result: 'rejected' } });
    expect(notes.at(-1)).toEqual([C, { t: 'guild', kind: 'rejected', guild: '승인선단', nick: null }]);
    expect(await call('/api/guilds/:id/requests/:uid', 'DELETE', A, { params: { id, uid: C } })).toMatchObject({ status: 404, body: { error: 'no-request' } });

    await call('/api/guild-memberships', 'POST', C, { body: { code } });
    notes.length = 0;
    expect(await call('/api/guild-requests/me', 'DELETE', C)).toMatchObject({ status: 200, body: { result: 'cancelled' } });
    expect(notes).toEqual([[A, { t: 'guild', kind: 'updated', guild: '', nick: null }]]);
    expect(await mine(C)).toEqual({ guild: null, request: null, cooldownUntil: null });

    await call('/api/guilds/:id', 'PATCH', A, { params: { id }, body: { joinMode: 'closed' } });
    expect(await call('/api/guild-memberships', 'POST', C, { body: { code } })).toMatchObject({ status: 409, body: { error: 'guild-closed' } });
    // 정리 — 다음 테스트를 위해 길드를 없앤다
    await call('/api/guilds/:id/members/:uid', 'DELETE', B, { params: { id, uid: B } });
    await call('/api/guilds/:id/members/:uid', 'DELETE', A, { params: { id, uid: A } });
  });

  it('유효한 초대 키로 오면 승인 가입 길드에도 바로 들어오고, via 표시만으로는 바로 들어가지 않는다. 닫힘은 키보다 먼저다', async () => {
    await env.client.query('delete from public.guild_rejoin_cooldowns where user_id = any($1)', [[A, B, C]]);
    const id = ((await call('/api/guilds', 'POST', A, { body: { name: '링크선단' } })).body as { id: string }).id;
    const code = (await mine(A)).guild!.code;
    notes.length = 0;
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code, via: 'code' } })).toMatchObject({ status: 202, body: { result: 'requested' } });
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code, via: 'x' } })).toMatchObject({ status: 202, body: { result: 'requested' } });
    expect(notes).toHaveLength(2);
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code, via: 'link' } }))
      .toMatchObject({ status: 202, body: { result: 'requested' } });
    const invite = await call('/api/guilds/:id/invites', 'POST', A, { params: { id } });
    expect(await call('/api/guild-memberships', 'POST', B, { body: { code, key: (invite.body as { key: string }).key } }))
      .toMatchObject({ status: 201, body: { id, result: 'joined' } });
    expect(changes.at(-1)).toEqual([B, id]);
    expect(await mine(B)).toMatchObject({ guild: { id, role: 'member' }, request: null });
    await call('/api/guilds/:id', 'PATCH', A, { params: { id }, body: { joinMode: 'closed' } });
    expect(await call('/api/guild-memberships', 'POST', C, { body: { code, via: 'link' } })).toMatchObject({ status: 409, body: { error: 'guild-closed' } });
    await call('/api/guilds/:id/members/:uid', 'DELETE', B, { params: { id, uid: B } });
    await call('/api/guilds/:id/members/:uid', 'DELETE', A, { params: { id, uid: A } });
  });

  it('경로 변수 형식이 틀리면 400이다', async () => {
    expect(await call('/api/guilds/:id', 'PATCH', A, { params: { id: 'x' }, body: { joinMode: 'open' } })).toMatchObject({ status: 400, body: { error: 'bad-guild' } });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', A, { params: { id: A, uid: 'y' } }))
      .toMatchObject({ status: 400, body: { error: 'bad-user' } });
  });
});

describe('보너스 기부', () => {
  const path = '/api/guilds/:id/bonuses/:bonus/donations';
  const donate = (who: string, id: string, bonus: string, amount: unknown) =>
    call(path, 'POST', who, { params: { id, bonus }, body: { amount } });
  const goldOf = async (uid: string) => Number((await env.client.query<{ gold: string }>(
    'select gold from public.saves_current where user_id = $1', [uid])).rows[0].gold);

  it('길드원은 열린 보너스에 기부하고, 내 길드 조회가 보너스 상태와 전체 기부 순위를 싣는다', async () => {
    const made = await call('/api/guilds', 'POST', D, { body: { name: '기부선단' } });
    const id = (made.body as { id: string }).id;
    expect(await donate(D, id, 'sell', 1_000)).toMatchObject({ status: 409, body: { error: 'rank-maxed' } }); // Lv1은 1단계가 상한
    await env.client.query(`insert into public.guild_contributions (guild_id, user_id, day, fame, clears)
      values ($1, null, '2030-01-01', 0, 10000)`, [id]);
    expect(await donate(GUEST, id, 'sell', 1_000)).toMatchObject({ status: 403, body: { error: 'account-only' } });
    expect(await donate(D, id, 'x', 1_000)).toMatchObject({ status: 400, body: { error: 'bad-bonus' } });
    for (const bad of [0, -5, 1.5, '1000', null]) {
      expect(await donate(D, id, 'sell', bad)).toMatchObject({ status: 400, body: { error: 'bad-amount' } });
    }
    expect(await donate(E, id, 'sell', 1_000)).toMatchObject({ status: 404, body: { error: 'not-member' } });
    expect(await donate(D, id, 'named', 1_000)).toMatchObject({ status: 409, body: { error: 'bonus-locked' } });
    expect(await donate(D, id, 'sell', 200_000)).toMatchObject({ status: 201, body: { rank: 2, pool: 0, accepted: 150_000, gold: 50_000 } });
    expect(await goldOf(D)).toBe(50_000);
    expect(await donate(D, id, 'sell', 1_000)).toMatchObject({ status: 409, body: { error: 'rank-maxed' } });
    expect(await donate(D, id, 'bag', 60_000)).toMatchObject({ status: 409, body: { error: 'not-enough-gold' } });
    expect(await goldOf(D)).toBe(50_000);

    const view = (await call('/api/guilds/me', 'GET', D)).body as { guild: {
      effects: Record<string, number>; bonuses: Record<string, unknown>[]; donors: unknown[];
      logbook: { kind: string; detail: string; value: number }[] } };
    expect(view.guild.effects).toEqual({ sell: 0.04, bag: 0.04, named: 0, rare: 0, mutation: 0 });
    expect(view.guild.bonuses.map(b => b.id)).toEqual(['sell', 'bag', 'named', 'rare', 'mutation']);
    expect(view.guild.bonuses[0]).toEqual({ id: 'sell', unlock: 1, rank: 2, enhanceRank: 0, totalRank: 2, cap: 2, pool: 0, next: 500_000, effect: 0.04,
      nextEffect: 0.06, mine: 150_000 });
    expect(view.guild.bonuses[2]).toMatchObject({ id: 'named', unlock: 3, rank: 0, cap: 0 });
    expect(view.guild.donors).toEqual([{ uid: D, nick: '라온', gold: 150_000 }]);
    expect(view.guild.logbook.slice(0, 2).map(l => [l.kind, l.detail, l.value]))
      .toEqual([['bonus-up', 'sell', 2], ['donate', 'sell', 150_000]]);
  });
});

describe('길드 이름 바꾸기 함수', () => {
  const F = testUid(977);
  const G = testUid(978);
  const rename = (who: string | null, id: string, name: unknown) => call('/api/guilds/:id/name', 'PUT', who, { params: { id }, body: { name } });
  const goldOf = async (uid: string) => Number((await env.client.query<{ gold: string }>(
    'select gold from public.saves_current where user_id = $1', [uid])).rows[0].gold);

  it('길드장이 골드 10만을 내고 하루에 한 번 바꾼다. 내 길드 조회와 항해일지가 새 이름을 보인다', async () => {
    await seedUser(env.client, { uid: F, email: 'gf@test.dev', nickname: '바람', state: { gold: 250_000 } });
    await seedUser(env.client, { uid: G, email: 'gg@test.dev', nickname: '노을', state: { gold: 500_000 } });
    const id = ((await call('/api/guilds', 'POST', F, { body: { name: '옛이름' } })).body as { id: string }).id;
    expect(await call('/api/guilds/:id/name', 'GET', F, { params: { id } })).toMatchObject({ status: 405 });
    expect(await rename(null, id, '새이름')).toMatchObject({ status: 401 });
    expect(await rename(GUEST, id, '새이름')).toMatchObject({ status: 403, body: { error: 'account-only' } });
    expect(await call('/api/guilds/:id/name', 'PUT', F, { params: { id: 'x' }, body: { name: '새이름' } }))
      .toMatchObject({ status: 400, body: { error: 'bad-guild' } });
    expect(await rename(F, id, '가 나')).toMatchObject({ status: 400, body: { error: 'bad-name' } });
    expect(await rename(F, id, undefined)).toMatchObject({ status: 400, body: { error: 'bad-name' } });
    expect(await rename(F, id, '옛이름')).toMatchObject({ status: 400, body: { error: 'same-name' } });
    expect(await rename(F, id, '기부선단')).toMatchObject({ status: 409, body: { error: 'name-taken' } });
    expect(await rename(G, id, '새이름')).toMatchObject({ status: 404, body: { error: 'not-member' } });
    expect(await goldOf(F)).toBe(250_000);
    expect(await rename(F, id, ' 새이름 ')).toMatchObject({ status: 200, body: { name: '새이름', gold: 150_000 } });
    expect(await goldOf(F)).toBe(150_000);
    expect(changeNames.slice(-1)).toEqual([[F, '새이름']]);
    expect(await rename(F, id, '또새이름')).toMatchObject({ status: 409, body: { error: 'renamed-today' } });
    const view = (await call('/api/guilds/me', 'GET', F)).body as { guild: {
      name: string; renamedAt: string | null; logbook: { kind: string; detail: string }[] } };
    expect(view.guild.name).toBe('새이름');
    expect(view.guild.renamedAt).not.toBeNull();
    expect(view.guild.logbook[0]).toMatchObject({ kind: 'rename', detail: '새이름' });
  });

  it('길드원은 바꿀 수 없고, 길드장이라도 골드가 모자라면 바꿀 수 없다', async () => {
    const H = testUid(979);
    const I = testUid(980);
    await seedUser(env.client, { uid: H, email: 'gh@test.dev', nickname: '파도', state: { gold: 99_999 } });
    await seedUser(env.client, { uid: I, email: 'gi@test.dev', nickname: '물결', state: { gold: 500_000 } });
    const id = ((await call('/api/guilds', 'POST', H, { body: { name: '가난선단' } })).body as { id: string }).id;
    await call('/api/guilds/:id', 'PATCH', H, { params: { id }, body: { joinMode: 'open' } });
    const code = ((await call('/api/guilds/me', 'GET', H)).body as { guild: { code: string } }).guild.code;
    await call('/api/guild-memberships', 'POST', I, { body: { code } });
    expect(await rename(I, id, '길드원이름')).toMatchObject({ status: 403, body: { error: 'not-leader' } });
    expect(await rename(H, id, '모자람')).toMatchObject({ status: 409, body: { error: 'not-enough-gold' } });
    expect(await goldOf(H)).toBe(99_999);
    expect(await goldOf(I)).toBe(500_000);
  });
});

describe('길드 갱신 실시간 알림', () => {
  const J = testUid(981);
  const K = testUid(982);
  const L = testUid(983);
  const updated: ServerMessage = { t: 'guild', kind: 'updated', guild: '', nick: null };

  it('들어오기·승인·기부·자유강화·초기화·이름 바꾸기·떠나기·내보내기는 그 길드에 갱신을 알리고, 거부와 해산은 알리지 않는다', async () => {
    await seedUser(env.client, { uid: J, email: 'gj@test.dev', nickname: '하늘', state: { gold: 400_000 } });
    await seedUser(env.client, { uid: K, email: 'gk@test.dev', nickname: '구름', state: {} });
    await seedUser(env.client, { uid: L, email: 'gl@test.dev', nickname: '별빛', state: {} });
    const id = ((await call('/api/guilds', 'POST', J, { body: { name: '갱신선단' } })).body as { id: string }).id;
    const code = (await mine(J)).guild!.code;
    guildNotes.length = 0;
    notes.length = 0;

    // 승인 가입 신청은 길드장 개인 알림만, 거부는 신청한 사람 rejected 알림만 보내고 길드 갱신은 보내지 않는다
    expect(await call('/api/guild-memberships', 'POST', K, { body: { code } })).toMatchObject({ status: 202 });
    expect(await call('/api/guilds/:id/requests/:uid', 'DELETE', J, { params: { id, uid: K } })).toMatchObject({ status: 200 });
    expect(notes.at(-1)).toEqual([K, { t: 'guild', kind: 'rejected', guild: '갱신선단', nick: null }]);
    expect(guildNotes).toEqual([]);

    // 승인은 신청한 사람의 approved와 길드 갱신 하나씩이다
    expect(await call('/api/guild-memberships', 'POST', L, { body: { code } })).toMatchObject({ status: 202 });
    expect(guildNotes).toEqual([]);
    expect(await call('/api/guilds/:id/requests/:uid/approval', 'POST', J, { params: { id, uid: L } })).toMatchObject({ status: 201 });
    expect(notes.at(-1)).toEqual([L, { t: 'guild', kind: 'approved', guild: '갱신선단', nick: null }]);
    expect(guildNotes).toEqual([[id, updated]]);

    await call('/api/guilds/:id', 'PATCH', J, { params: { id }, body: { joinMode: 'open' } });
    expect(guildNotes).toHaveLength(2);
    expect(await call('/api/guild-memberships', 'POST', K, { body: { code } })).toMatchObject({ status: 201 });
    expect(guildNotes).toHaveLength(3);

    await env.client.query(`insert into public.guild_contributions (guild_id, user_id, day, fame, clears)
      values ($1, null, '2030-01-01', 0, 10000)`, [id]);
    expect(await call('/api/guilds/:id/bonuses/:bonus/donations', 'POST', J, { params: { id, bonus: 'sell' }, body: { amount: 150_000 } }))
      .toMatchObject({ status: 201 });
    expect(guildNotes).toHaveLength(4);
    expect(await call('/api/guilds/:id/bonuses/:bonus/donations', 'POST', J, { params: { id, bonus: 'sell' }, body: { amount: 1_000 } }))
      .toMatchObject({ status: 409 });
    expect(guildNotes).toHaveLength(4);

    await env.client.query(`insert into public.guild_contributions (guild_id, user_id, day, fame, clears)
      values ($1, null, '2030-01-02', 0, 190000)`, [id]);
    expect(await call('/api/guilds/:id/bonuses/:bonus/enhancements', 'POST', J, { params: { id, bonus: 'sell' } }))
      .toMatchObject({ status: 201 });
    expect(guildNotes).toHaveLength(5);
    expect(await call('/api/guilds/:id/enhancements/reset', 'POST', J, { params: { id } }))
      .toMatchObject({ status: 200 });
    expect(guildNotes).toHaveLength(6);

    expect(await call('/api/guilds/:id/name', 'PUT', J, { params: { id }, body: { name: '새갱신선단' } })).toMatchObject({ status: 200 });
    expect(guildNotes).toHaveLength(7);
    expect(changeNames.filter(([, n]) => n === '새갱신선단').map(([u]) => u).sort()).toEqual([J, K, L].sort());

    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', L, { params: { id, uid: L } })).toMatchObject({ body: { result: 'left' } });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', J, { params: { id, uid: K } })).toMatchObject({ body: { result: 'kicked' } });
    expect(guildNotes).toHaveLength(9);
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', J, { params: { id, uid: J } })).toMatchObject({ body: { result: 'dissolved' } });
    expect(guildNotes).toHaveLength(9);
    expect(guildNotes.every(([g, m]) => g === id && JSON.stringify(m) === JSON.stringify(updated))).toBe(true);
  });
});

describe('공개 길드 목록과 guildId 바로 가입', () => {
  const P0 = testUid(9983);
  const P1 = testUid(984);
  const P2 = testUid(985);
  const P3 = testUid(986);
  const P4 = testUid(987);
  const P5 = testUid(988);

  it('소속 여부와 무관하게 open·approval·closed·만석 전체 길드 목록을 joinMode와 함께 반환하고 code를 노출하지 않으며 검색·정렬·게스트 차단을 지킨다', async () => {
    await seedUser(env.client, { uid: P0, email: 'gp0@test.dev', nickname: '무소속', state: {} });
    await seedUser(env.client, { uid: P1, email: 'gp1@test.dev', nickname: '산호', state: {} });
    await seedUser(env.client, { uid: P2, email: 'gp2@test.dev', nickname: '해풍', state: {} });
    await seedUser(env.client, { uid: P3, email: 'gp3@test.dev', nickname: '백파', state: {} });
    await seedUser(env.client, { uid: P4, email: 'gp4@test.dev', nickname: '청해', state: {} });
    await seedUser(env.client, { uid: P5, email: 'gp5@test.dev', nickname: '해일', state: {} });

    expect(await call('/api/guilds/public', 'GET', null)).toMatchObject({ status: 401 });
    expect(await call('/api/guilds/public', 'GET', GUEST)).toMatchObject({ status: 403, body: { error: 'account-only' } });
    expect(await call('/api/guilds/public', 'POST', P1)).toMatchObject({ status: 405 });
    expect(await call('/api/guilds/public', 'GET', P1, { query: { sort: 'invalid' } }))
      .toMatchObject({ status: 400, body: { error: 'bad-sort' } });

    const gOpenOld = ((await call('/api/guilds', 'POST', P1, { body: { name: '등대선단' } })).body as { id: string }).id;
    const gOpenHigh = ((await call('/api/guilds', 'POST', P2, { body: { name: '태평양길드' } })).body as { id: string }).id;
    const gApproval = ((await call('/api/guilds', 'POST', P3, { body: { name: '승인길드' } })).body as { id: string }).id;
    const gClosed = ((await call('/api/guilds', 'POST', P4, { body: { name: '닫힘길드' } })).body as { id: string }).id;

    await call('/api/guilds/:id', 'PATCH', P1, { params: { id: gOpenOld }, body: { joinMode: 'open', pitch: '' } });
    await call('/api/guilds/:id', 'PATCH', P2, { params: { id: gOpenHigh }, body: { joinMode: 'open', pitch: '같이 대어 잡아요' } });
    await call('/api/guilds/:id', 'PATCH', P4, { params: { id: gClosed }, body: { joinMode: 'closed' } });

    // 만석 open 길드 하나 생성(10명 채움) — 전체 목록에 포함되어야 한다
    const gFull = ((await call('/api/guilds', 'POST', P5, { body: { name: '만석길드' } })).body as { id: string }).id;
    await call('/api/guilds/:id', 'PATCH', P5, { params: { id: gFull }, body: { joinMode: 'open' } });
    for (let i = 0; i < 9; i++) {
      const filler = testUid(990 + i);
      await seedUser(env.client, { uid: filler, email: `gfiller${i}@test.dev`, nickname: `선원${i}`, state: {} });
      await env.client.query(`insert into public.guild_members (guild_id, user_id, role) values ($1, $2, 'member')`, [gFull, filler]);
    }

    // 레벨과 활동 시각 차이를 만든다: gOpenHigh는 Lv.3(25,000), gOpenOld는 Lv.1이지만 가장 최근 로그
    await env.client.query(`insert into public.guild_contributions (guild_id, user_id, day, fame, clears) values ($1, null, '2030-01-01', 0, 25000)`, [gOpenHigh]);
    // gOpenHigh 인원 2명으로 만들어 여유 인원순에서 gOpenOld(1/10 -> 여유 9)보다 여유 적게(8)
    const extra = testUid(989);
    await seedUser(env.client, { uid: extra, email: 'gextra@test.dev', nickname: '항해사', state: {} });
    await env.client.query(`insert into public.guild_members (guild_id, user_id, role) values ($1, $2, 'member')`, [gOpenHigh, extra]);
    await env.client.query(`update public.guilds set created_at = '2026-11-26T08:00:00Z' where id in ($1, $2, $3, $4, $5)`,
      [gOpenOld, gOpenHigh, gApproval, gClosed, gFull]);
    await env.client.query(`update public.guild_logs set created_at = '2030-01-02T12:00:00Z' where guild_id = $1`, [gOpenOld]);
    await env.client.query(`update public.guild_logs set created_at = '2030-01-02T10:00:00Z' where guild_id = $1`, [gOpenHigh]);
    await env.client.query(`update public.guild_logs set created_at = '2030-01-02T09:00:00Z' where guild_id = $1`, [gApproval]);
    await env.client.query(`update public.guild_logs set created_at = '2030-01-02T08:00:00Z' where guild_id = $1`, [gClosed]);
    await env.client.query(`update public.guild_logs set created_at = '2030-01-02T07:00:00Z' where guild_id = $1`, [gFull]);

    // 기본 정렬(activity): 소속 유저(P1)와 비소속 유저(P0) 모두 open/approval/closed/만석 전체를 받는다
    const ours = new Set([gOpenOld, gOpenHigh, gApproval, gClosed, gFull]);
    const defRes = await call('/api/guilds/public', 'GET', P1);
    expect(defRes.status).toBe(200);
    const list = (defRes.body as { guilds: Record<string, unknown>[] }).guilds;
    const ourList = list.filter(g => ours.has(String(g.guildId)));
    expect(ourList.map(g => g.guildId)).toEqual([gOpenOld, gOpenHigh, gApproval, gClosed, gFull]);
    expect(ourList[0]).toMatchObject({
      guildId: gOpenOld,
      name: '등대선단',
      level: 1,
      members: 1,
      cap: 10,
      joinMode: 'open',
      pitch: '나랑 같이 낚시하자!',
    });
    expect(ourList[2]).toMatchObject({ guildId: gApproval, joinMode: 'approval' });
    expect(ourList[3]).toMatchObject({ guildId: gClosed, joinMode: 'closed' });
    expect(ourList[4]).toMatchObject({ guildId: gFull, joinMode: 'open', members: 10, cap: 10 });
    expect(typeof ourList[0].lastActivityAt).toBe('string');
    for (const g of list) expect('code' in g).toBe(false);

    // 비소속 유저(P0)도 동일한 전체 목록을 조회할 수 있다
    const guestListRes = await call('/api/guilds/public', 'GET', P0);
    expect(guestListRes.status).toBe(200);
    const p0Ours = (guestListRes.body as { guilds: { guildId: string }[] }).guilds.filter(g => ours.has(g.guildId));
    expect(p0Ours.map(g => g.guildId)).toEqual([gOpenOld, gOpenHigh, gApproval, gClosed, gFull]);

    // level 정렬: gOpenHigh(Lv.3)가 먼저
    const byLevel = ((await call('/api/guilds/public', 'GET', P1, { query: { sort: 'level' } })).body as { guilds: { guildId: string }[] }).guilds
      .filter(g => ours.has(g.guildId));
    expect(byLevel.map(g => g.guildId)).toEqual([gOpenHigh, gOpenOld, gApproval, gClosed, gFull]);

    // slots 정렬: 여유 인원이 많은 9자리(gOpenOld·gApproval·gClosed) → 8자리(gOpenHigh) → 0자리(gFull)
    const bySlots = ((await call('/api/guilds/public', 'GET', P1, { query: { sort: 'slots' } })).body as { guilds: { guildId: string }[] }).guilds
      .filter(g => ours.has(g.guildId));
    expect(bySlots.map(g => g.guildId).slice(-2)).toEqual([gOpenHigh, gFull]);
    expect(new Set(bySlots.map(g => g.guildId).slice(0, 3))).toEqual(new Set([gOpenOld, gApproval, gClosed]));

    // 검색어 q 부분 일치 및 50자 초과 검색어 안전 절단
    const searched = ((await call('/api/guilds/public', 'GET', P1, { query: { q: '태평양' } })).body as { guilds: { guildId: string }[] }).guilds;
    expect(searched.map(g => g.guildId)).toEqual([gOpenHigh]);
    const longQueryRes = await call('/api/guilds/public', 'GET', P1, { query: { q: '가'.repeat(80) } });
    expect(longQueryRes).toMatchObject({ status: 200, body: { guilds: [] } });
  });

  it('guildId로 자유 가입·승인 가입 신청·기존 신청 대체를 처리하고, 만석·닫힘·소속 중·존재하지 않는 길드는 거부한다', async () => {
    const L1 = testUid(9991);
    const L2 = testUid(9992);
    const L3 = testUid(9999);
    const J1 = testUid(9993);
    await seedUser(env.client, { uid: L1, email: 'gl1@test.dev', nickname: '선장1', state: {} });
    await seedUser(env.client, { uid: L2, email: 'gl2@test.dev', nickname: '선장2', state: {} });
    await seedUser(env.client, { uid: L3, email: 'gl3@test.dev', nickname: '선장3', state: {} });
    await seedUser(env.client, { uid: J1, email: 'gj1@test.dev', nickname: '신입1', state: {} });

    const approvalId = ((await call('/api/guilds', 'POST', L1, { body: { name: '대기대상' } })).body as { id: string }).id;
    const openId = ((await call('/api/guilds', 'POST', L2, { body: { name: '자유대상' } })).body as { id: string }).id;
    await call('/api/guilds/:id', 'PATCH', L2, { params: { id: openId }, body: { joinMode: 'open' } });
    const closedId = ((await call('/api/guilds', 'POST', L3, { body: { name: '닫힘대상' } })).body as { id: string }).id;
    await call('/api/guilds/:id', 'PATCH', L3, { params: { id: closedId }, body: { joinMode: 'closed' } });

    // 잘못된 guildId / 존재하지 않는 guildId / 닫힘 길드
    expect(await call('/api/guild-memberships', 'POST', J1, { body: { guildId: 'not-uuid' } }))
      .toMatchObject({ status: 400, body: { error: 'bad-guild' } });
    expect(await call('/api/guild-memberships', 'POST', J1, { body: { guildId: testUid(8888) } }))
      .toMatchObject({ status: 404, body: { error: 'not-found' } });
    expect(await call('/api/guild-memberships', 'POST', J1, { body: { guildId: closedId } }))
      .toMatchObject({ status: 409, body: { error: 'guild-closed' } });

    // 승인 가입 길드에 guildId로 가입 신청 -> 202 requested 및 길드장 실시간 알림
    expect(await call('/api/guild-memberships', 'POST', J1, { body: { guildId: approvalId } }))
      .toMatchObject({ status: 202, body: { id: approvalId, result: 'requested' } });
    expect((await mine(J1)).request?.name).toBe('대기대상');
    expect(notes.at(-1)).toEqual([L1, { t: 'guild', kind: 'request', guild: '대기대상', nick: '신입1' }]);

    // 자유 가입 길드에 guildId로 바로 가입 -> 기존 대기 신청 자동 삭제
    expect(await call('/api/guild-memberships', 'POST', J1, { body: { guildId: openId } }))
      .toMatchObject({ status: 201, body: { id: openId, result: 'joined' } });
    expect(changes.at(-1)).toEqual([J1, openId]);
    expect(await mine(J1)).toMatchObject({ guild: { id: openId, role: 'member' }, request: null });
    expect((await mine(L1)).guild?.requests).toEqual([]);

    // 이미 소속된 상태에서 다른 길드 guildId 가입 시도
    expect(await call('/api/guild-memberships', 'POST', J1, { body: { guildId: openId } }))
      .toMatchObject({ status: 409, body: { error: 'already-in-guild' } });

    // 만석 길드에 guildId 가입 시도 -> 409 guild-full
    const J2 = testUid(9994);
    await seedUser(env.client, { uid: J2, email: 'gj2@test.dev', nickname: '신입2', state: {} });
    const fullRow = await env.client.query<{ id: string }>(`select id::text as id from public.guilds where name = '만석길드'`);
    expect(await call('/api/guild-memberships', 'POST', J2, { body: { guildId: fullRow.rows[0].id } }))
      .toMatchObject({ status: 409, body: { error: 'guild-full' } });
  });
});

describe('재가입 대기 (409 rejoin-cooldown 및 cooldownUntil)', () => {
  it('탈퇴·추방·해산 후 GET /api/guilds/me는 cooldownUntil을 반환하고 생성·가입·승인을 409로 거부하며, 20시간 경과 시 허용한다', async () => {
    const L1 = testUid(9995);
    const L2 = testUid(9996);
    const M1 = testUid(9997);
    const M2 = testUid(9998);
    await seedUser(env.client, { uid: L1, email: 'cdl1@test.dev', nickname: '대기선장1', state: {} });
    await seedUser(env.client, { uid: L2, email: 'cdl2@test.dev', nickname: '대기선장2', state: {} });
    await seedUser(env.client, { uid: M1, email: 'cdm1@test.dev', nickname: '대기선원1', state: {} });
    await seedUser(env.client, { uid: M2, email: 'cdm2@test.dev', nickname: '대기선원2', state: {} });

    const gOpenId = ((await call('/api/guilds', 'POST', L1, { body: { name: '대기자유' } })).body as { id: string }).id;
    await call('/api/guilds/:id', 'PATCH', L1, { params: { id: gOpenId }, body: { joinMode: 'open' } });
    const gOpenCode = (await mine(L1)).guild!.code;

    const gApprovalId = ((await call('/api/guilds', 'POST', L2, { body: { name: '대기승인' } })).body as { id: string }).id;
    const gApprovalCode = (await mine(L2)).guild!.code;

    // M1이 대기자유 가입 후 자진 탈퇴 -> cooldownUntil 반환, 409 차단
    await call('/api/guild-memberships', 'POST', M1, { body: { guildId: gOpenId } });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', M1, { params: { id: gOpenId, uid: M1 } }))
      .toMatchObject({ status: 200, body: { result: 'left' } });
    const m1Me = await mine(M1);
    expect(m1Me.guild).toBeNull();
    expect(typeof m1Me.cooldownUntil).toBe('string');
    expect(Number.isNaN(Date.parse(m1Me.cooldownUntil!))).toBe(false);

    expect(await call('/api/guilds', 'POST', M1, { body: { name: '차단생성' } }))
      .toMatchObject({ status: 409, body: { error: 'rejoin-cooldown' } });
    expect(await call('/api/guild-memberships', 'POST', M1, { body: { guildId: gOpenId } }))
      .toMatchObject({ status: 409, body: { error: 'rejoin-cooldown' } });
    expect(await call('/api/guild-memberships', 'POST', M1, { body: { code: gOpenCode } }))
      .toMatchObject({ status: 409, body: { error: 'rejoin-cooldown' } });
    expect(await call('/api/guild-memberships', 'POST', M1, { body: { code: gApprovalCode } }))
      .toMatchObject({ status: 409, body: { error: 'rejoin-cooldown' } });
    expect(await call('/api/guild-memberships', 'POST', M1, { body: { code: gApprovalCode, via: 'link' } }))
      .toMatchObject({ status: 409, body: { error: 'rejoin-cooldown' } });

    // M2가 대기자유 가입 후 L1이 추방 -> M2만 대기, L1은 대기 없음
    await call('/api/guild-memberships', 'POST', M2, { body: { guildId: gOpenId } });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', L1, { params: { id: gOpenId, uid: M2 } }))
      .toMatchObject({ status: 200, body: { result: 'kicked' } });
    expect((await mine(M2)).cooldownUntil).not.toBeNull();
    expect((await mine(L1)).cooldownUntil).toBeNull();

    // L1 혼자 남아 해산 -> L1 대기 시작
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', L1, { params: { id: gOpenId, uid: L1 } }))
      .toMatchObject({ status: 200, body: { result: 'dissolved' } });
    expect((await mine(L1)).cooldownUntil).not.toBeNull();
    expect(await call('/api/guilds', 'POST', L1, { body: { name: '해산후생성' } }))
      .toMatchObject({ status: 409, body: { error: 'rejoin-cooldown' } });

    // 대기 중인 신청 승인 차단 및 신청 유지 검증
    await env.client.query(`insert into public.guild_join_requests (user_id, guild_id) values ($1, $2)`, [M2, gApprovalId]);
    expect(await call('/api/guilds/:id/requests/:uid/approval', 'POST', L2, { params: { id: gApprovalId, uid: M2 } }))
      .toMatchObject({ status: 409, body: { error: 'rejoin-cooldown' } });
    expect((await mine(L2)).guild?.requests.map(r => r.uid)).toEqual([M2]);

    // 20시간 경과 후 cooldownUntil === null 및 모든 동작 허용
    await env.client.query(
      `update public.guild_rejoin_cooldowns set left_at = now() - interval '20 hours' - interval '1 second' where user_id = any($1)`,
      [[L1, M1, M2]],
    );
    expect((await mine(M1)).cooldownUntil).toBeNull();
    expect((await mine(L1)).cooldownUntil).toBeNull();
    expect(await call('/api/guilds/:id/requests/:uid/approval', 'POST', L2, { params: { id: gApprovalId, uid: M2 } }))
      .toMatchObject({ status: 201, body: { result: 'approved' } });
    expect(await call('/api/guilds', 'POST', L1, { body: { name: '해산후복귀' } }))
      .toMatchObject({ status: 201 });
  });
});

describe('가입 알림용 이름 재조회 실패', () => {
  it('별도 이름 조회가 불가능해도 가입하고 저장된 이름으로 실시간 갱신을 보낸다', async () => {
    const owner = testUid(9971);
    const joiner = testUid(9972);
    const name = '이름조회길드';
    await seedUser(env.client, { uid: owner, email: 'gn1@test.dev', nickname: 'nmown1', state: {} });
    await seedUser(env.client, { uid: joiner, email: 'gn2@test.dev', nickname: 'nmjoin1', state: {} });
    const made = await call('/api/guilds', 'POST', owner, { body: { name } });
    const id = (made.body as { id: string }).id;
    await call('/api/guilds/:id', 'PATCH', owner, { params: { id }, body: { joinMode: 'open' } });
    const code = (await mine(owner)).guild!.code;
    const guildNoteCount = guildNotes.length;
    nameLookup.fail = true;
    try {
      expect(await call('/api/guild-memberships', 'POST', joiner, { body: { code } }))
        .toEqual({ status: 201, body: { id, result: 'joined' } });
    } finally {
      nameLookup.fail = false;
    }
    expect(changes.at(-1)).toEqual([joiner, id]);
    expect(changeNames.at(-1)).toEqual([joiner, name]);
    expect(guildNotes.slice(guildNoteCount)).toEqual([[id, { t: 'guild', kind: 'updated', guild: '', nick: null }]]);
    expect((await mine(joiner)).guild?.id).toBe(id);
  });
});

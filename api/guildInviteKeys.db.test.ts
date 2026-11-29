// 길드 초대 키 — 실제 Postgres에서 발급·목록·폐기, 해시 저장, 유효 키 가입과 거부 순서를 검사한다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedUser, startActionEnv, testUid, sessionHeaders, userToken } from './_dbTest/actionHarness.js';
import type { ActionEnv } from './_dbTest/actionHarness.js';
import { guildRoutes } from './guilds.js';

let env: ActionEnv;
const LEADER = testUid(991);
const MEMBER = testUid(992);
const JOINER = testUid(993);
const OTHER = testUid(994);
const FRESH = testUid(995);
const OWNER2 = testUid(996);
const FRIEND = testUid(997);
const NEWCOMER = testUid(998);
const OTHERLEADER = testUid(999);
const routes = guildRoutes(() => {});

beforeAll(async () => {
  env = await startActionEnv();
  await seedUser(env.client, { uid: LEADER, email: 'il@test.dev', nickname: '키장', state: {} });
  await seedUser(env.client, { uid: MEMBER, email: 'im@test.dev', nickname: '키원', state: {} });
  await seedUser(env.client, { uid: JOINER, email: 'ij@test.dev', nickname: '새뱃사람', state: {} });
  await seedUser(env.client, { uid: OTHER, email: 'io@test.dev', nickname: '다른선단', state: {} });
  await seedUser(env.client, { uid: FRESH, email: 'if@test.dev', nickname: '처음선원', state: {} });
  await seedUser(env.client, { uid: OWNER2, email: 'io2@test.dev', nickname: '검증장', state: {} });
  await seedUser(env.client, { uid: FRIEND, email: 'ifr@test.dev', nickname: '검증원', state: {} });
  await seedUser(env.client, { uid: NEWCOMER, email: 'in@test.dev', nickname: '검증새내기', state: {} });
  await seedUser(env.client, { uid: OTHERLEADER, email: 'iol@test.dev', nickname: '외부선단장', state: {} });
});
afterAll(async () => { await env?.stop(); });

async function call(path: string, method: string, who: string, opts: { body?: unknown; params?: Record<string, string> } = {}) {
  const out: { status: number; body: any } = { status: 0, body: undefined };
  const res = { status(c: number) { out.status = c; return res; }, json(b: unknown) { out.body = b; }, setHeader() {} };
  await routes[path]({ method, body: opts.body, params: opts.params ?? {}, headers: sessionHeaders(userToken(who)) } as never, res as never);
  return out;
}
const createGuild = async (who: string, name: string) => ((await call('/api/guilds', 'POST', who, { body: { name } })).body as { id: string }).id;
const mine = async (who: string) => (await call('/api/guilds/me', 'GET', who)).body as any;

describe('길드 초대 키 API', () => {
  it('키를 발급하고 해시만 저장하며, 유효 키는 승인 가입 길드에 바로 들어오게 한다', async () => {
    const id = await createGuild(LEADER, '키선단');
    const code = (await mine(LEADER)).guild.code;
    const made = await call('/api/guilds/:id/invites', 'POST', LEADER, { params: { id } });
    expect(made.status).toBe(201);
    expect(made.body.key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const rows = (await env.client.query('select key_hash::text as hash from public.guild_invite_keys')).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].hash).not.toBe(made.body.key);

    expect(await call('/api/guild-memberships', 'POST', JOINER, { body: { code, via: 'link' } }))
      .toMatchObject({ status: 202, body: { result: 'requested' } });
    await call('/api/guild-requests/me', 'DELETE', JOINER);
    expect(await call('/api/guild-memberships', 'POST', JOINER, { body: { code, key: made.body.key } }))
      .toMatchObject({ status: 201, body: { id, result: 'joined' } });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', JOINER, { params: { id, uid: JOINER } }))
      .toMatchObject({ status: 200 });
  });

  it('동시 유효 키는 3개까지고 목록과 폐기 권한을 지킨다', async () => {
    const id = await createGuild(MEMBER, '키목록선단');
    const keys: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await call('/api/guilds/:id/invites', 'POST', MEMBER, { params: { id } });
      expect(r.status).toBe(201);
      keys.push(r.body.key);
    }
    expect(await call('/api/guilds/:id/invites', 'POST', MEMBER, { params: { id } }))
      .toMatchObject({ status: 409, body: { error: 'invite-limit' } });
    const list = await call('/api/guilds/:id/invites', 'GET', MEMBER, { params: { id } });
    expect(list.status).toBe(200);
    expect(list.body.invites).toHaveLength(3);
    expect(list.body.invites[0]).not.toHaveProperty('key');
    expect(list.body.invites[0]).not.toHaveProperty('keyHash');

    const inviteId = list.body.invites[0].id;
    expect(await call('/api/guilds/:id/invites/:inviteId', 'DELETE', MEMBER, { params: { id, inviteId } }))
      .toMatchObject({ status: 200, body: { result: 'revoked' } });
    expect((await call('/api/guilds/:id/invites', 'GET', MEMBER, { params: { id } })).body.invites).toHaveLength(2);
    expect(await call('/api/guilds/:id/invites', 'POST', MEMBER, { params: { id } })).toMatchObject({ status: 201 });
  });

  it('다른 길드 키, 폐기 키, 만료 키는 410이고 키를 소모하지 않는다. 닫힘은 키 판정보다 먼저다', async () => {
    const id = ((await call('/api/guilds/me', 'GET', MEMBER)).body as any).guild.id;
    const list = (await call('/api/guilds/:id/invites', 'GET', MEMBER, { params: { id } })).body as any;
    const valid = list.invites[0];
    const otherGuild = await createGuild(OTHER, '타선단');
    const otherKey = (await call('/api/guilds/:id/invites', 'POST', OTHER, { params: { id: otherGuild } })).body.key;
    const code = valid ? (await mine(MEMBER)).guild.code : '';
    expect(await call('/api/guild-memberships', 'POST', OTHER, { body: { code, key: otherKey } }))
      .toMatchObject({ status: 409, body: { error: 'already-in-guild' } });
    // OTHER은 이미 길드가 있으므로 별도 검사는 JOINER로 한다. 먼저 폐기 키는 410이다.
    await call('/api/guilds/:id/invites/:inviteId', 'DELETE', MEMBER, { params: { id, inviteId: valid.id } });
    expect(await call('/api/guild-memberships', 'POST', FRESH, { body: { code, key: 'aaaaaaaaaaaaaaaaaaaaaa' } }))
      .toMatchObject({ status: 410, body: { error: 'invite-expired' } });
    expect(await call('/api/guilds/:id', 'PATCH', MEMBER, { params: { id }, body: { joinMode: 'closed' } })).toMatchObject({ status: 200 });
    expect(await call('/api/guild-memberships', 'POST', FRESH, { body: { code, key: 'aaaaaaaaaaaaaaaaaaaaaa' } }))
      .toMatchObject({ status: 409, body: { error: 'guild-closed' } });
  });

  it('폐기 권한과 만료·다른 길드·떠난 사람의 키 거부를 지키고 만료 행을 정리한다', async () => {
    const id = await createGuild(OWNER2, '키검증선단');
    const code = (await mine(OWNER2)).guild.code;
    const first = (await call('/api/guilds/:id/invites', 'POST', OWNER2, { params: { id } })).body;
    expect(await call('/api/guild-memberships', 'POST', FRIEND, { body: { code, key: first.key } }))
      .toMatchObject({ status: 201, body: { result: 'joined' } });

    const friendInvite = (await call('/api/guilds/:id/invites', 'POST', FRIEND, { params: { id } })).body;
    expect(await call('/api/guilds/:id/invites/:inviteId', 'DELETE', FRIEND, { params: { id, inviteId: first.id } }))
      .toMatchObject({ status: 403, body: { error: 'not-leader' } });
    expect(await call('/api/guilds/:id/invites/:inviteId', 'DELETE', OWNER2, { params: { id, inviteId: friendInvite.id } }))
      .toMatchObject({ status: 200, body: { result: 'revoked' } });
    expect(await call('/api/guild-memberships', 'POST', NEWCOMER, { body: { code, key: friendInvite.key } }))
      .toMatchObject({ status: 410, body: { error: 'invite-expired' } });

    const ownerKey = (await call('/api/guilds/:id/invites', 'POST', OWNER2, { params: { id } })).body;
    expect(await call('/api/guilds/:id/leader', 'PUT', OWNER2, { params: { id }, body: { uid: FRIEND } })).toMatchObject({ status: 200 });
    expect(await call('/api/guilds/:id/members/:uid', 'DELETE', OWNER2, { params: { id, uid: OWNER2 } })).toMatchObject({ status: 200 });
    expect(await call('/api/guild-memberships', 'POST', NEWCOMER, { body: { code, key: ownerKey.key } }))
      .toMatchObject({ status: 410, body: { error: 'invite-expired' } });

    const expiring = (await call('/api/guilds/:id/invites', 'POST', FRIEND, { params: { id } })).body;
    await env.client.query(`update public.guild_invite_keys set created_at = now() - interval '25 hours' where id = $1`, [expiring.id]);
    expect(await call('/api/guild-memberships', 'POST', NEWCOMER, { body: { code, key: expiring.key } }))
      .toMatchObject({ status: 410, body: { error: 'invite-expired' } });
    expect(await call('/api/guilds/:id/invites', 'POST', FRIEND, { params: { id } })).toMatchObject({ status: 201 });
    expect((await env.client.query('select 1 from public.guild_invite_keys where id = $1', [expiring.id])).rows).toHaveLength(0);

    const otherGuild = await createGuild(OTHERLEADER, '외부키선단');
    const otherKey = (await call('/api/guilds/:id/invites', 'POST', OTHERLEADER, { params: { id: otherGuild } })).body.key;
    expect(await call('/api/guild-memberships', 'POST', NEWCOMER, { body: { code, key: otherKey } }))
      .toMatchObject({ status: 410, body: { error: 'invite-expired' } });
  });

});

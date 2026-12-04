// 우편·이벤트 기프티콘 이미지 첨부 Postgres 통합 테스트 —
// 선업로드·고아 정리·단일 수신자/재사용 차단·소유자/IDOR/다운로드 조회·100통 상한 예외·탈퇴 CASCADE·이벤트 추첨 1:1 연결을 검증한다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminSessionHeaders,
  seedUser,
  sessionHeaders,
  startActionEnv,
  testUid,
  userToken,
} from './_dbTest/actionHarness.js';
import type { ActionEnv } from './_dbTest/actionHarness.js';
import { deleteOwnAccount } from './_data/account.js';
import { loadEventsSnapshot } from './_data/events.js';
import { linkMailAttachment, purgeOrphanMailAttachments } from './_data/mailAttachments.js';
import { listMails, recentSentMails } from './_data/mailbox.js';
import { database } from './_db/client.js';
import adminHandler from './admin.js';
import {
  adminReadMailAttachmentHandler,
  adminUploadMailAttachmentHandler,
  playerMailAttachmentHandler,
  requireAdminMailAttachmentAuth,
} from './mailAttachments.js';

const ADMIN = testUid(961);
const MAINTAINER = testUid(962);
const WINNER_A = testUid(963);
const WINNER_B = testUid(964);
const OUTSIDER = testUid(965);
const LEAVER = testUid(966);

// 최소 유효 PNG(45B: 시그니처 + IHDR + IEND)
const PNG_SAMPLE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00,
  0x90, 0x77, 0x53, 0xde,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);
// 최소 유효 JPEG(22B: SOI + JFIF APP0 + EOI)
const JPEG_SAMPLE = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xd9,
]);
// 최소 유효 WebP(20B: RIFF + 길이 12 + WEBP + VP8 청크 헤더)
const WEBP_SAMPLE = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  0x00, 0x00, 0x00, 0x00,
]);

interface HandlerResult {
  status: number;
  jsonBody: unknown;
  rawBody: Buffer | null;
  headers: Record<string, string>;
}

function makeRes(): { res: Record<string, unknown>; out: HandlerResult } {
  const out: HandlerResult = { status: 0, jsonBody: undefined, rawBody: null, headers: {} };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(b: unknown) { out.jsonBody = b; },
    end(chunk?: unknown) {
      if (Buffer.isBuffer(chunk)) out.rawBody = chunk;
      else if (typeof chunk === 'string') out.rawBody = Buffer.from(chunk);
    },
    setHeader(k: string, v: string) { out.headers[k.toLowerCase()] = v; },
  };
  return { res, out };
}

async function callUpload(
  token: string | null,
  body: unknown,
  opts: { contentType?: string; filename?: string; method?: string } = {},
): Promise<HandlerResult> {
  const { res, out } = makeRes();
  const headers: Record<string, string> = {
    ...adminSessionHeaders(token),
    ...(opts.contentType ? { 'content-type': opts.contentType } : {}),
    ...(opts.filename ? { 'x-attachment-filename': encodeURIComponent(opts.filename) } : {}),
  };
  await adminUploadMailAttachmentHandler(
    { method: opts.method ?? 'POST', url: '/api/admin/mail-attachments', headers, body } as never,
    res as never,
  );
  return out;
}

async function callAdminRead(token: string | null, id: string, query = ''): Promise<HandlerResult> {
  const { res, out } = makeRes();
  const url = `/api/admin/mail-attachments/${id}${query}`;
  await adminReadMailAttachmentHandler(
    { method: 'GET', url, params: { id }, headers: adminSessionHeaders(token) } as never,
    res as never,
  );
  return out;
}

async function callPlayerRead(token: string | null, id: string, query = ''): Promise<HandlerResult> {
  const { res, out } = makeRes();
  const url = `/api/mail/attachments/${id}${query}`;
  await playerMailAttachmentHandler(
    { method: 'GET', url, params: { id }, headers: sessionHeaders(token) } as never,
    res as never,
  );
  return out;
}

async function callAdminPost(q: string, body: unknown, token: string = userToken(ADMIN)): Promise<HandlerResult> {
  const { res, out } = makeRes();
  await adminHandler(
    { method: 'POST', url: `/api/admin?q=${q}`, query: { q }, body, headers: adminSessionHeaders(token) } as never,
    res as never,
  );
  return out;
}

async function callAdminGet(q: string, params: Record<string, string> = {}, token: string = userToken(ADMIN)): Promise<HandlerResult> {
  const { res, out } = makeRes();
  const query = { q, ...params };
  const qs = new URLSearchParams(query).toString();
  await adminHandler(
    { method: 'GET', url: `/api/admin?${qs}`, query, headers: adminSessionHeaders(token) } as never,
    res as never,
  );
  return out;
}

let env: ActionEnv;

beforeAll(async () => {
  env = await startActionEnv();
  await seedUser(env.client, { uid: ADMIN, email: 'att-admin@example.test', nickname: '관리자' });
  await seedUser(env.client, { uid: MAINTAINER, email: 'att-maint@example.test', nickname: '운영자' });
  await seedUser(env.client, { uid: WINNER_A, email: 'att-a@example.test', nickname: '당첨A' });
  await seedUser(env.client, { uid: WINNER_B, email: 'att-b@example.test', nickname: '당첨B' });
  await seedUser(env.client, { uid: OUTSIDER, email: 'att-out@example.test', nickname: '제3자' });
  await seedUser(env.client, { uid: LEAVER, email: 'att-leave@example.test', nickname: '탈퇴자' });
  await env.client.query(`insert into public.admins (user_id, role) values ($1, 'admin'), ($2, 'maintainer')`, [ADMIN, MAINTAINER]);
});

afterAll(async () => {
  await env?.stop();
});

describe('우편 기프티콘 이미지 선업로드·발송·권한 보호 조회', () => {
  it('비인증(401)·비관리자(403)·비래스터(415)·MIME 불일치(400)를 차단하고, admin·maintainer 선업로드와 미리보기를 허용한다', async () => {
    expect(await callUpload(null, PNG_SAMPLE, { contentType: 'image/png', filename: 'a.png' })).toMatchObject({
      status: 401, jsonBody: { error: 'unauthorized' },
    });
    expect(await callUpload(userToken(WINNER_A), PNG_SAMPLE, { contentType: 'image/png', filename: 'a.png' })).toMatchObject({
      status: 403, jsonBody: { error: 'forbidden' },
    });
    expect(await callUpload(userToken(ADMIN), Buffer.from('<svg></svg>'), { contentType: 'image/png', filename: 'x.svg' })).toMatchObject({
      status: 415, jsonBody: { error: 'unsupported-media-type' },
    });
    // 잘린 PNG/JPEG/WebP도 415로 거부
    expect(await callUpload(userToken(ADMIN), PNG_SAMPLE.subarray(0, 16), { contentType: 'image/png', filename: 'trunc.png' })).toMatchObject({
      status: 415, jsonBody: { error: 'unsupported-media-type' },
    });
    expect(await callUpload(userToken(ADMIN), JPEG_SAMPLE.subarray(0, 12), { contentType: 'image/jpeg', filename: 'trunc.jpg' })).toMatchObject({
      status: 415, jsonBody: { error: 'unsupported-media-type' },
    });
    expect(await callUpload(userToken(ADMIN), PNG_SAMPLE, { contentType: 'image/jpeg', filename: 'x.jpg' })).toMatchObject({
      status: 400, jsonBody: { error: 'mime-mismatch' },
    });

    const uploaded = await callUpload(userToken(MAINTAINER), PNG_SAMPLE, {
      contentType: 'image/png',
      filename: '스타벅스 아메리카노.png',
    });
    expect(uploaded.status).toBe(201);
    const meta = uploaded.jsonBody as { id: string; mimeType: string; filename: string; sizeBytes: number };
    expect(meta).toMatchObject({
      mimeType: 'image/png',
      filename: '스타벅스 아메리카노.png',
      sizeBytes: PNG_SAMPLE.length,
    });

    // 미연결 임시 첨부는 플레이어가 조회할 수 없고(404), 관리자는 미리보기 조회 가능(200)
    expect(await callPlayerRead(userToken(WINNER_A), meta.id)).toMatchObject({ status: 404, jsonBody: { error: 'not-found' } });
    const preview = await callAdminRead(userToken(MAINTAINER), meta.id);
    expect(preview.status).toBe(200);
    expect(preview.headers['cache-control']).toBe('private, no-store');
    expect(preview.headers['x-content-type-options']).toBe('nosniff');
    expect(preview.headers['content-type']).toBe('image/png');
    expect(preview.rawBody?.equals(PNG_SAMPLE)).toBe(true);
  });

  it('사진 단독 개별 우편 발송 → 소유자 200·다운로드 헤더·타인 IDOR 404·재사용 409 롤백·감사 로그·100통 예외를 검증한다', async () => {
    const up = await callUpload(userToken(ADMIN), JPEG_SAMPLE, {
      contentType: 'image/jpeg',
      filename: '치킨 기프티콘.jpg',
    });
    expect(up.status).toBe(201);
    const att = up.jsonBody as { id: string; mimeType: string; filename: string; sizeBytes: number };

    // 전체 발송·복수 수신자 차단
    const allRes = await callAdminPost('mail', {
      op: 'send',
      request: { title: '전체', body: '본문', target: { kind: 'all', gold: 0 }, attachmentId: att.id },
    });
    expect(allRes.status).toBe(200);
    expect((allRes.jsonBody as { problems: string[]; sent: number })).toMatchObject({
      problems: expect.arrayContaining(['attachmentTarget']),
      sent: 0,
    });

    const multiRes = await callAdminPost('mail', {
      op: 'send',
      request: {
        title: '복수', body: '본문',
        target: { kind: 'users', recipients: [{ userId: WINNER_A, gold: 0 }, { userId: WINNER_B, gold: 0 }] },
        attachmentId: att.id,
      },
    });
    expect(multiRes.status).toBe(200);
    expect((multiRes.jsonBody as { problems: string[]; sent: number })).toMatchObject({
      problems: expect.arrayContaining(['attachmentTarget']),
      sent: 0,
    });

    // 특정 1명에게 사진 단독(0G, 인게임 보상 0건) 우편 발송 성공
    const sentRes = await callAdminPost('mail', {
      op: 'send',
      request: {
        title: '기프티콘 단독 선물',
        body: '이미지를 확인해 주세요.',
        target: { kind: 'users', recipients: [{ userId: WINNER_A, gold: 0 }] },
        attachmentId: att.id,
      },
    });
    expect(sentRes.status).toBe(200);
    expect(sentRes.jsonBody).toMatchObject({ problems: [], sent: 1 });

    // 감사 로그에 attachmentId 기록 확인
    const audit = await env.client.query<{ detail: Record<string, unknown> }>(
      `select detail from public.admin_audit_logs where action = 'mail.send' and target_id = $1::uuid order by id desc limit 1`,
      [WINNER_A],
    );
    expect(audit.rows[0]?.detail?.attachmentId).toBe(att.id);

    // 소유자 조회 200 + 보안 헤더
    const ownerRead = await callPlayerRead(userToken(WINNER_A), att.id);
    expect(ownerRead.status).toBe(200);
    expect(ownerRead.headers['cache-control']).toBe('private, no-store');
    expect(ownerRead.headers['x-content-type-options']).toBe('nosniff');
    expect(ownerRead.headers['content-type']).toBe('image/jpeg');
    expect(ownerRead.rawBody?.equals(JPEG_SAMPLE)).toBe(true);

    // ?download=1 시 Content-Disposition: attachment 헤더
    const downloadRead = await callPlayerRead(userToken(WINNER_A), att.id, '?download=1');
    expect(downloadRead.status).toBe(200);
    expect(downloadRead.headers['content-disposition']).toContain('attachment;');
    expect(downloadRead.headers['content-disposition']).toContain(`filename*=UTF-8''${encodeURIComponent('치킨 기프티콘.jpg')}`);

    // 비인증(세션 없음) 플레이어 조회 → 401
    expect(await callPlayerRead(null, att.id)).toMatchObject({ status: 401, jsonBody: { error: 'unauthorized' } });

    // 타인 IDOR 조회 → 404
    expect(await callPlayerRead(userToken(OUTSIDER), att.id)).toMatchObject({ status: 404, jsonBody: { error: 'not-found' } });

    // 이미 연결된 attachmentId 재사용 시 409 invalid-attachment 및 우편 삽입 롤백 검증
    const beforeCount = Number((await env.client.query<{ c: string }>('select count(*) as c from public.mails where user_id = $1::uuid', [WINNER_B])).rows[0].c);
    const reuseRes = await callAdminPost('mail', {
      op: 'send',
      request: {
        title: '재사용 시도',
        body: '막혀야 합니다.',
        target: { kind: 'users', recipients: [{ userId: WINNER_B, gold: 0 }] },
        attachmentId: att.id,
      },
    });
    expect(reuseRes.status).toBe(409);
    expect(reuseRes.jsonBody).toEqual({ error: 'invalid-attachment' });
    const afterCount = Number((await env.client.query<{ c: string }>('select count(*) as c from public.mails where user_id = $1::uuid', [WINNER_B])).rows[0].c);
    expect(afterCount).toBe(beforeCount);

    // recentSentMails에 imageAttachment 메타 포함
    const sentList = await recentSentMails(database().db, 20);
    const matchedSent = sentList.find(m => m.userId === WINNER_A && m.title === '기프티콘 단독 선물');
    expect(matchedSent?.imageAttachment).toEqual(att);

    // MAIL_LIST_LIMIT(100통) 상한 예외: 읽음 완료된 최신 일반 우편 105통을 넣어도 이미지 첨부 우편은 listMails에 상시 포함
    await env.client.query(`update public.mails set read_at = now() where user_id = $1::uuid`, [WINNER_A]);
    await env.client.query(`
      insert into public.mails (user_id, title, body, gold, created_at, read_at)
      select $1::uuid, '일반우편-' || g, '본문', 0, now() + (g || ' seconds')::interval, now()
      from generate_series(1, 105) g
    `, [WINNER_A]);
    const mails = await listMails(database().db, WINNER_A);
    expect(mails.length).toBe(101);
    const giftMail = mails.find(m => m.title === '기프티콘 단독 선물');
    expect(giftMail?.imageAttachment).toEqual(att);
  });

  it('24시간 지난 미연결 고아 행은 새 선업로드 시 정리되고, 회원 탈퇴 시 ON DELETE CASCADE로 첨부도 영구 삭제된다', async () => {
    // 25시간 전 고아 1건 + 1시간 전 미연결 1건 직접 시딩
    const { rows: [oldOrphan] } = await env.client.query<{ id: string }>(`
      insert into public.mail_attachments (mime_type, filename, size_bytes, data, uploaded_by, created_at)
      values ('image/png', 'old.png', $1, $2, $3, now() - interval '25 hours')
      returning id::text as id
    `, [PNG_SAMPLE.length, PNG_SAMPLE, ADMIN]);
    const { rows: [recentOrphan] } = await env.client.query<{ id: string }>(`
      insert into public.mail_attachments (mime_type, filename, size_bytes, data, uploaded_by, created_at)
      values ('image/png', 'recent.png', $1, $2, $3, now() - interval '1 hour')
      returning id::text as id
    `, [PNG_SAMPLE.length, PNG_SAMPLE, ADMIN]);

    // 새 업로드가 24시간 지난 고아만 정리한다
    const fresh = await callUpload(userToken(ADMIN), WEBP_SAMPLE, { contentType: 'image/webp', filename: 'leaver.webp' });
    expect(fresh.status).toBe(201);
    const leaverAttId = (fresh.jsonBody as { id: string }).id;

    const remaining = await env.client.query<{ id: string }>(
      `select id::text as id from public.mail_attachments where id in ($1::uuid, $2::uuid)`,
      [oldOrphan.id, recentOrphan.id],
    );
    expect(remaining.rows.map(r => r.id)).toEqual([recentOrphan.id]);

    // 탈퇴 예정자(LEAVER)에게 사진 우편 발송 후 회원 탈퇴 → ON DELETE CASCADE 확인
    const sent = await callAdminPost('mail', {
      op: 'send',
      request: {
        title: '탈퇴 테스트',
        body: '탈퇴 시 삭제 확인',
        target: { kind: 'users', recipients: [{ userId: LEAVER, gold: 0 }] },
        attachmentId: leaverAttId,
      },
    });
    expect(sent.status).toBe(200);
    expect(await deleteOwnAccount(database().withTransaction, LEAVER)).toBe('deleted');
    const afterDelete = await env.client.query(`select 1 from public.mail_attachments where id = $1::uuid`, [leaverAttId]);
    expect(afterDelete.rowCount).toBe(0);
  });
});

describe('이벤트 추첨 당첨자별 1:1 기프티콘 사진 첨부 및 스냅샷 반환', () => {
  it('트리오·행운왕 추첨 시 당첨자 우편에 1:1 원자 연결하고, loadTrioState·loadDrawState·listEventDraws와 감사 로그에 반영하며 실패 시 롤백한다', async () => {
    const nowMs = Date.now();
    const pastStart = new Date(nowMs - 5 * 86_400_000).toISOString();
    const pastEnd = new Date(nowMs - 1 * 86_400_000).toISOString();

    // 종료된 트리오 이벤트 생성 및 당첨 후보 2명 완주 시딩
    await env.client.query(`
      insert into public.live_events (id, kind, title, description, starts_at, ends_at, active, config)
      values ('ev-att-trio', 'trio', '사진 트리오', '설명', $1, $2, true, '{}'::jsonb)
    `, [pastStart, pastEnd]);
    await env.client.query(`
      insert into public.event_trio_progress (event_id, user_id, counts, completed_at)
      values ('ev-att-trio', $1::uuid, '{}'::jsonb, $3), ('ev-att-trio', $2::uuid, '{}'::jsonb, $3)
    `, [WINNER_A, WINNER_B, pastEnd]);

    const up1 = await callUpload(userToken(ADMIN), PNG_SAMPLE, { contentType: 'image/png', filename: 'trio-1.png' });
    const up2 = await callUpload(userToken(ADMIN), JPEG_SAMPLE, { contentType: 'image/jpeg', filename: 'trio-2.jpg' });
    const att1 = up1.jsonBody as { id: string; mimeType: string; filename: string; sizeBytes: number };
    const att2 = up2.jsonBody as { id: string; mimeType: string; filename: string; sizeBytes: number };

    // 2번째 첨부가 존재하지 않는 UUID면 전체 트랜잭션 롤백 (409 invalid-attachment)
    const missingUuid = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const failDraw = await callAdminPost('events', {
      op: 'draw',
      id: 'ev-att-trio',
      count: 2,
      rewardKind: 'none',
      rewardAttachmentIds: [att1.id, missingUuid],
      seed: 'seed-trio-rollback',
    });
    expect(failDraw.status).toBe(409);
    expect(failDraw.jsonBody).toEqual({ error: 'invalid-attachment' });
    // 롤백 확인: event_draws 0건, att1도 여전히 미연결 상태
    expect((await env.client.query(`select 1 from public.event_draws where event_id = 'ev-att-trio'`)).rowCount).toBe(0);
    const att1Row = await env.client.query<{ mail_id: number | null }>(`select mail_id from public.mail_attachments where id = $1::uuid`, [att1.id]);
    expect(att1Row.rows[0].mail_id).toBeNull();

    // 정상 1:1 사진 첨부 추첨 실행
    const okDraw = await callAdminPost('events', {
      op: 'draw',
      id: 'ev-att-trio',
      count: 2,
      rewardKind: 'none',
      rewardAttachmentIds: [att1.id, att2.id],
      seed: 'seed-trio-ok',
    });
    expect(okDraw.status).toBe(200);
    const outcome = okDraw.jsonBody as { draws: Array<{ userId: string; imageAttachment: { id: string } | null }> };
    expect(outcome.draws).toHaveLength(2);
    expect(outcome.draws[0].imageAttachment?.id).toBe(att1.id);
    expect(outcome.draws[1].imageAttachment?.id).toBe(att2.id);

    // 감사 로그에 rewardAttachmentIds 기록 확인
    const audit = await env.client.query<{ detail: Record<string, unknown> }>(
      `select detail from public.admin_audit_logs where action = 'events.draw' and reason = 'ev-att-trio' order by id desc limit 1`,
    );
    expect(audit.rows[0]?.detail?.rewardAttachmentIds).toEqual([att1.id, att2.id]);

    // listEventDraws에도 imageAttachment 메타 포함
    const drawsRes = await callAdminGet('eventDraws', { eventId: 'ev-att-trio' });
    expect(drawsRes.status).toBe(200);
    const listedDraws = drawsRes.jsonBody as Array<{ userId: string; imageAttachment: { id: string } | null }>;
    expect(listedDraws.map(d => d.imageAttachment?.id)).toEqual([att1.id, att2.id]);

    // loadTrioState에서 본인 당첨 imageAttachment 반환 및 본인 조회 200
    const snapA = await loadEventsSnapshot(database().db, WINNER_A, false);
    const myTrioA = snapA.trioById['ev-att-trio'];
    expect(myTrioA?.won).toBe(true);
    expect(myTrioA?.imageAttachment).not.toBeNull();
    const myAttId = myTrioA!.imageAttachment!.id;
    expect(await callPlayerRead(userToken(WINNER_A), myAttId)).toMatchObject({ status: 200 });
    expect(await callPlayerRead(userToken(OUTSIDER), myAttId)).toMatchObject({ status: 404 });

    // 행운왕(draw) 이벤트 추첨 1:1 사진 첨부 및 loadDrawState 반환 검증
    const drawDay = new Date(nowMs - 2 * 86_400_000).toISOString().slice(0, 10);
    await env.client.query(`
      insert into public.live_events (id, kind, title, description, starts_at, ends_at, active, config)
      values ('ev-att-draw', 'draw', '사진 행운왕', '설명', $1, $2, true, $3::jsonb)
    `, [pastStart, pastEnd, JSON.stringify({ days: [drawDay] })]);
    await env.client.query(`
      insert into public.daily_fortunes (user_id, day, kind, index, score)
      values ($1::uuid, $2, 'gold', 5, 100)
    `, [WINNER_B, drawDay]);

    const upDraw = await callUpload(userToken(ADMIN), WEBP_SAMPLE, { contentType: 'image/webp', filename: 'luck-win.webp' });
    const attDraw = upDraw.jsonBody as { id: string };
    const drawRes = await callAdminPost('events', {
      op: 'draw',
      id: 'ev-att-draw',
      count: 1,
      rewardKind: 'none',
      rewardAttachmentIds: [attDraw.id],
      seed: 'seed-draw-ok',
    });
    expect(drawRes.status).toBe(200);

    const snapB = await loadEventsSnapshot(database().db, WINNER_B, false);
    const myDrawB = snapB.drawById['ev-att-draw'];
    expect(myDrawB?.won).toBe(true);
    expect(myDrawB?.imageAttachment?.id).toBe(attDraw.id);
    const snapOut = await loadEventsSnapshot(database().db, OUTSIDER, false);
    expect(snapOut.drawById['ev-att-draw']?.imageAttachment).toBeNull();
  });
});

describe('첨부 업로드 선행 인증·동시 발송 경합·24시간 만료·고아 정리 안전성', () => {
  it('requireAdminMailAttachmentAuth가 raw 버퍼링 전에 비인증(401)·비관리자(403)를 차단하고 관리자만 통과시킨다', async () => {
    const runGuard = (token: string | null): Promise<{ nextCalled: boolean; out: HandlerResult; locals: Record<string, unknown> }> =>
      new Promise(resolve => {
        const { res, out } = makeRes();
        const locals: Record<string, unknown> = {};
        res.locals = locals;
        let nextCalled = false;
        const origJson = res.json as (b: unknown) => void;
        res.json = (b: unknown) => {
          origJson(b);
          resolve({ nextCalled, out, locals });
        };
        requireAdminMailAttachmentAuth(
          { method: 'POST', url: '/api/admin/mail-attachments', headers: adminSessionHeaders(token) } as never,
          res as never,
          () => {
            nextCalled = true;
            resolve({ nextCalled, out, locals });
          },
        );
      });

    const unauth = await runGuard(null);
    expect(unauth.nextCalled).toBe(false);
    expect(unauth.out).toMatchObject({ status: 401, jsonBody: { error: 'unauthorized' } });

    const nonAdmin = await runGuard(userToken(WINNER_A));
    expect(nonAdmin.nextCalled).toBe(false);
    expect(nonAdmin.out).toMatchObject({ status: 403, jsonBody: { error: 'forbidden' } });

    const okAdmin = await runGuard(userToken(ADMIN));
    expect(okAdmin.nextCalled).toBe(true);
    expect(okAdmin.locals.adminAttachmentUid).toBe(ADMIN);
  });

  it('동일 attachmentId로 동시 2건 발송 시 정확히 1건만 성공하고 패배 1건은 409로 메일·멱등성 행이 완전 롤백된다', async () => {
    const up = await callUpload(userToken(ADMIN), PNG_SAMPLE, { contentType: 'image/png', filename: 'race.png' });
    expect(up.status).toBe(201);
    const attId = (up.jsonBody as { id: string }).id;

    const key1 = `idem-att-race-1-${Date.now()}`;
    const key2 = `idem-att-race-2-${Date.now()}`;
    const [r1, r2] = await Promise.all([
      callAdminPost('mail', {
        op: 'send',
        request: {
          title: '동시 경합 1',
          body: '본문 1',
          idempotencyKey: key1,
          target: { kind: 'users', recipients: [{ userId: WINNER_A, gold: 0 }] },
          attachmentId: attId,
        },
      }),
      callAdminPost('mail', {
        op: 'send',
        request: {
          title: '동시 경합 2',
          body: '본문 2',
          idempotencyKey: key2,
          target: { kind: 'users', recipients: [{ userId: WINNER_B, gold: 0 }] },
          attachmentId: attId,
        },
      }),
    ]);

    const results = [
      { key: key1, title: '동시 경합 1', res: r1 },
      { key: key2, title: '동시 경합 2', res: r2 },
    ];
    const winners = results.filter(x => x.res.status === 200);
    const losers = results.filter(x => x.res.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(winners[0].res.jsonBody).toMatchObject({ problems: [], sent: 1 });
    expect(losers[0].res.jsonBody).toEqual({ error: 'invalid-attachment' });

    // 패배한 요청의 우편 행과 멱등성 행이 모두 롤백되었는지 검증
    const loserMails = await env.client.query(
      `select 1 from public.mails where title = $1`,
      [losers[0].title],
    );
    expect(loserMails.rowCount).toBe(0);

    const idemRows = await env.client.query<{ key: string }>(
      `select key from public.admin_mail_idempotency where key in ($1, $2)`,
      [key1, key2],
    );
    expect(idemRows.rows.map(r => r.key)).toEqual([winners[0].key]);
  });

  it('24시간 만료 경계(직전 허용/경과 거부)와 linkMailAttachment 직후 고아 정리 안전성을 보장한다', async () => {
    // 23시간 59분 전 미연결 첨부 → 관리자 조회·발송 연결 모두 허용
    const { rows: [almostExpired] } = await env.client.query<{ id: string }>(`
      insert into public.mail_attachments (mime_type, filename, size_bytes, data, uploaded_by, created_at)
      values ('image/png', 'almost.png', $1, $2, $3, now() - interval '23 hours 59 minutes')
      returning id::text as id
    `, [PNG_SAMPLE.length, PNG_SAMPLE, ADMIN]);

    // 24시간 1분 전 미연결 첨부 → 관리자 조회(404)·발송 연결(409) 모두 거부
    const { rows: [expired] } = await env.client.query<{ id: string }>(`
      insert into public.mail_attachments (mime_type, filename, size_bytes, data, uploaded_by, created_at)
      values ('image/png', 'expired.png', $1, $2, $3, now() - interval '24 hours 1 minute')
      returning id::text as id
    `, [PNG_SAMPLE.length, PNG_SAMPLE, ADMIN]);

    expect((await callAdminRead(userToken(ADMIN), almostExpired.id)).status).toBe(200);
    expect(await callAdminRead(userToken(ADMIN), expired.id)).toMatchObject({
      status: 404, jsonBody: { error: 'not-found' },
    });

    const expiredSend = await callAdminPost('mail', {
      op: 'send',
      request: {
        title: '만료 첨부 발송',
        body: '거부되어야 함',
        target: { kind: 'users', recipients: [{ userId: WINNER_B, gold: 0 }] },
        attachmentId: expired.id,
      },
    });
    expect(expiredSend).toMatchObject({ status: 409, jsonBody: { error: 'invalid-attachment' } });

    // 직전 첨부는 발송 연결 성공
    const okSend = await callAdminPost('mail', {
      op: 'send',
      request: {
        title: '만료 직전 첨부 발송',
        body: '허용되어야 함',
        target: { kind: 'users', recipients: [{ userId: WINNER_B, gold: 0 }] },
        attachmentId: almostExpired.id,
      },
    });
    expect(okSend).toMatchObject({ status: 200, jsonBody: { problems: [], sent: 1 } });

    // 연결 완료된 첨부는 24시간이 지나도 관리자 이력 조회(200)가 가능하고, 고아 정리에 삭제되지 않는다
    const futureISO = new Date(Date.now() + 2 * 3_600_000).toISOString();
    await purgeOrphanMailAttachments(database().db, futureISO);
    const stillExists = await env.client.query<{ mail_id: number | null }>(
      `select mail_id from public.mail_attachments where id = $1::uuid`,
      [almostExpired.id],
    );
    expect(stillExists.rowCount).toBe(1);
    expect(stillExists.rows[0].mail_id).not.toBeNull();

    // linkMailAttachment 직접 호출도 24시간 경과 행을 거부함을 확인
    const { rows: [directExpired] } = await env.client.query<{ id: string }>(`
      insert into public.mail_attachments (mime_type, filename, size_bytes, data, uploaded_by, created_at)
      values ('image/png', 'direct-exp.png', $1, $2, $3, now() - interval '25 hours')
      returning id::text as id
    `, [PNG_SAMPLE.length, PNG_SAMPLE, ADMIN]);
    const linked = await linkMailAttachment(database().db, directExpired.id, stillExists.rows[0].mail_id!);
    expect(linked).toBeNull();
  });
});

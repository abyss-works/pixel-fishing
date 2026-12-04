// 우편 기프티콘 이미지 첨부 HTTP 핸들러 — 플레이어 본인 인증 보호 조회와 관리자 선업로드·미리보기 조회를 맡는다.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { adminSessionUid, sessionOf } from './_auth/session.js';
import { adminMember } from './_data/admin.js';
import {
  buildContentDispositionAttachment,
  createMailAttachment,
  readMailAttachmentForAdmin,
  readMailAttachmentForUser,
  validateAttachmentUpload,
} from './_data/mailAttachments.js';
import type { MailImageAttachmentBlob } from './_data/mailAttachments.js';
import { database } from './_db/client.js';
import { canAccessResource } from './_server/adminPolicy.js';
import { ApiError, toApiError } from './errors.js';
import { reportServerIssue } from './observability.js';

type Req = IncomingMessage & {
  params?: Record<string, string | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type Res = ServerResponse & {
  status: (code: number) => Res;
  json: (body: unknown) => void;
  locals?: Record<string, unknown>;
};

const ADMIN_ATTACHMENT_RESOURCE = '/api/admin/mail-attachments';

function firstHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return typeof value === 'string' ? value : undefined;
}

function decodeFilenameHeader(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extractIdParam(req: Req, prefix: string): string {
  const fromParams = req.params?.id;
  if (typeof fromParams === 'string' && fromParams.length > 0) return fromParams;
  const pathname = new URL(req.url ?? '/', 'http://x').pathname.replace(/\/+$/, '');
  if (pathname.startsWith(`${prefix}/`)) {
    return pathname.slice(prefix.length + 1);
  }
  return '';
}

function isDownloadRequested(req: Req): boolean {
  const fromQuery = req.query?.download;
  if (fromQuery === '1' || (Array.isArray(fromQuery) && fromQuery[0] === '1')) return true;
  if (req.url) {
    const parsed = new URL(req.url, 'http://x');
    if (parsed.searchParams.get('download') === '1') return true;
  }
  return false;
}

function sendAttachmentBlob(req: Req, res: Res, blob: MailImageAttachmentBlob): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', blob.mimeType);
  res.setHeader('Content-Length', String(blob.sizeBytes));
  if (isDownloadRequested(req)) {
    res.setHeader('Content-Disposition', buildContentDispositionAttachment(blob.filename, blob.mimeType));
  }
  res.status(200).end(blob.data);
}

async function runDb<T>(code: 'db-read' | 'db-write', work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    throw new ApiError(500, code, {}, { cause: e });
  }
}

async function handleErrors(res: Res, work: () => Promise<void>): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    await work();
  } catch (e) {
    const err = toApiError(e);
    if (err.status >= 500) await reportServerIssue(err.code, err.cause ?? err, err.context);
    res.status(err.status).json({ error: err.code });
  }
}

/** 플레이어 본인 우편 기프티콘 이미지 조회(GET /api/mail/attachments/:id) */
export async function playerMailAttachmentHandler(req: Req, res: Res): Promise<void> {
  await handleErrors(res, async () => {
    if (req.method !== 'GET') throw new ApiError(405, 'method-not-allowed');
    if (!process.env.DATABASE_URL) throw new ApiError(500, 'server-config');
    const uid = (await sessionOf(req.headers))?.id ?? null;
    if (!uid) throw new ApiError(401, 'unauthorized');

    const id = extractIdParam(req, '/api/mail/attachments');
    const { db } = database();
    const blob = await runDb('db-read', () => readMailAttachmentForUser(db, id, uid));
    if (!blob) throw new ApiError(404, 'not-found');

    sendAttachmentBlob(req, res, blob);
  });
}

async function authenticateAdminAttachment(req: Req): Promise<string> {
  if (!process.env.DATABASE_URL) throw new ApiError(500, 'server-config');
  const uid = await adminSessionUid(req.headers);
  if (!uid) throw new ApiError(401, 'unauthorized');

  const { db } = database();
  const member = await runDb('db-read', () => adminMember(db, uid));
  if (!member || !canAccessResource(member.role, ADMIN_ATTACHMENT_RESOURCE)) {
    throw new ApiError(403, 'forbidden');
  }
  return uid;
}

/**
 * 관리자 첨부 업로드 선행 인증·권한 가드 미들웨어.
 * raw 본문 버퍼링 전에 배치해 비인증(401)·비관리자(403) 요청이 2MB 본문을 적재하기 전에 즉시 거부되게 한다.
 */
export const requireAdminMailAttachmentAuth: RequestHandler = (req, res, next) => {
  void handleErrors(res as unknown as Res, async () => {
    const uid = await authenticateAdminAttachment(req as unknown as Req);
    res.locals.adminAttachmentUid = uid;
    next();
  });
};

/** 관리자 우편 기프티콘 이미지 선업로드(POST /api/admin/mail-attachments) */
export async function adminUploadMailAttachmentHandler(req: Req, res: Res): Promise<void> {
  await handleErrors(res, async () => {
    if (req.method !== 'POST') throw new ApiError(405, 'method-not-allowed');
    const verifiedUid = typeof res.locals?.adminAttachmentUid === 'string' && res.locals.adminAttachmentUid.length > 0
      ? res.locals.adminAttachmentUid
      : await authenticateAdminAttachment(req);

    if (!Buffer.isBuffer(req.body)) {
      throw new ApiError(415, 'unsupported-media-type');
    }

    const declaredMime = firstHeader(req.headers['content-type']);
    const rawFilename = decodeFilenameHeader(firstHeader(req.headers['x-attachment-filename']));
    const verdict = validateAttachmentUpload(req.body, declaredMime, rawFilename);
    if (!verdict.ok) {
      throw new ApiError(verdict.status, verdict.code);
    }

    const { db } = database();
    const meta = await runDb('db-write', () => createMailAttachment(db, {
      mimeType: verdict.mimeType,
      filename: verdict.filename,
      data: verdict.data,
      uploadedBy: verifiedUid,
    }));
    res.status(201).json(meta);
  });
}

/** 관리자 우편 기프티콘 이미지 미리보기·이력 조회(GET /api/admin/mail-attachments/:id) */
export async function adminReadMailAttachmentHandler(req: Req, res: Res): Promise<void> {
  await handleErrors(res, async () => {
    if (req.method !== 'GET') throw new ApiError(405, 'method-not-allowed');
    await authenticateAdminAttachment(req);

    const { db } = database();
    const id = extractIdParam(req, ADMIN_ATTACHMENT_RESOURCE);
    const blob = await runDb('db-read', () => readMailAttachmentForAdmin(db, id));
    if (!blob) throw new ApiError(404, 'not-found');

    sendAttachmentBlob(req, res, blob);
  });
}

/** raw 바디 파서가 2MB 초과 등으로 오류를 낼 때 JSON 오류 응답으로 변환한다 */
export const mailAttachmentRawErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (!err || typeof err !== 'object') {
    next(err);
    return;
  }
  const status = (err as { status?: unknown; statusCode?: unknown }).status
    ?? (err as { statusCode?: unknown }).statusCode;
  if (status === 413) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(413).json({ error: 'file-too-large' });
    return;
  }
  next(err);
};

// 우편 기프티콘 이미지 첨부 소유 모듈 — 래스터 매직 바이트 판별, 파일명·다운로드 헤더 정규화, 선업로드·고아 정리·1회성 원자 연결·권한별 조회를 맡는다.
import { sql } from 'drizzle-orm';
import type { Executor } from '../_db/client.js';
import { at } from './json.js';

export type MailImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

/** 기프티콘 이미지 1장 최대 크기(2MB) */
export const MAIL_ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
/** 저장 파일명 최대 길이 */
export const MAIL_ATTACHMENT_FILENAME_MAX = 120;
/** 선업로드 시 24시간 미연결 고아 행 배치 정리 상한 */
const ORPHAN_PURGE_LIMIT = 100;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MailImageAttachmentMeta {
  id: string;
  mimeType: MailImageMime;
  filename: string;
  sizeBytes: number;
}

export interface MailImageAttachmentBlob extends MailImageAttachmentMeta {
  data: Buffer;
}

export type AttachmentValidationResult =
  | { ok: true; mimeType: MailImageMime; filename: string; sizeBytes: number; data: Buffer }
  | { ok: false; status: 400 | 413 | 415; code: 'empty-file' | 'file-too-large' | 'unsupported-media-type' | 'mime-mismatch' };

const EXT_BY_MIME: Readonly<Record<MailImageMime, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function readUInt32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24)
      | (buf[offset + 1] << 16)
      | (buf[offset + 2] << 8)
      | buf[offset + 3])
    >>> 0
  );
}

function readUInt32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset]
      | (buf[offset + 1] << 8)
      | (buf[offset + 2] << 16)
      | (buf[offset + 3] << 24))
    >>> 0
  );
}

function isValidPng(buf: Uint8Array): boolean {
  // 8B 시그니처 + 25B IHDR 청크 + 12B IEND 청크 = 최소 45B
  if (buf.length < 45) return false;
  if (
    buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47
    || buf[4] !== 0x0d || buf[5] !== 0x0a || buf[6] !== 0x1a || buf[7] !== 0x0a
  ) {
    return false;
  }
  // 첫 청크는 반드시 데이터 길이 13의 IHDR
  if (
    readUInt32BE(buf, 8) !== 13
    || buf[12] !== 0x49 || buf[13] !== 0x48 || buf[14] !== 0x44 || buf[15] !== 0x52
  ) {
    return false;
  }
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const len = readUInt32BE(buf, offset);
    if (len > 0x7fffffff || offset + 12 + len > buf.length) return false;
    const isIend = buf[offset + 4] === 0x49
      && buf[offset + 5] === 0x45
      && buf[offset + 6] === 0x4e
      && buf[offset + 7] === 0x44;
    if (isIend) return len === 0;
    offset += 12 + len;
  }
  return false;
}

function isValidJpeg(buf: Uint8Array): boolean {
  // SOI(FF D8) + 마커 시작(FF) + 마커/페이로드 + EOI(FF D9)
  if (buf.length < 5) return false;
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return false;
  return buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
}

function isValidWebp(buf: Uint8Array): boolean {
  // 12B RIFF+WEBP 헤더 + 최소 8B 청크 헤더(VP8/VP8L/VP8X) = 최소 20B
  if (buf.length < 20) return false;
  if (
    buf[0] !== 0x52 || buf[1] !== 0x49 || buf[2] !== 0x46 || buf[3] !== 0x46
    || buf[8] !== 0x57 || buf[9] !== 0x45 || buf[10] !== 0x42 || buf[11] !== 0x50
  ) {
    return false;
  }
  const riffSize = readUInt32LE(buf, 4);
  return riffSize >= 12 && 8 + riffSize <= buf.length;
}

/** 매직 바이트와 최소 컨테이너 구조 무결성(PNG IHDR+IEND, JPEG SOI+EOI, WebP RIFF 길이+WEBP)을 검사해 래스터 이미지를 판별한다 */
export function sniffImageMime(buf: Buffer | Uint8Array): MailImageMime | null {
  if (isValidPng(buf)) return 'image/png';
  if (isValidJpeg(buf)) return 'image/jpeg';
  if (isValidWebp(buf)) return 'image/webp';
  return null;
}

/** 업로드·다운로드 파일명에서 경로 구분자·제어문자·위험 문자를 제거하고 검증된 MIME 확장자(.png/.jpg/.webp)로 보정한다 */
export function normalizeAttachmentFilename(raw: string | undefined, mimeType: MailImageMime): string {
  const ext = `.${EXT_BY_MIME[mimeType]}`;
  const fallback = `gifticon${ext}`;
  if (typeof raw !== 'string') return fallback;
  const segments = raw.split(/[/\\]/);
  const base = segments[segments.length - 1] ?? '';
  // 제어문자(0x00-0x1f, 0x7f)와 파일명·헤더에 위험한 문자를 제거한다
  let cleaned = '';
  for (const ch of base) {
    const code = ch.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f) continue;
    if ('"<>|:*?;'.includes(ch)) continue;
    cleaned += ch;
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim().replace(/^\.+/, '').trim();
  if (cleaned.length === 0) return fallback;

  const dotIdx = cleaned.lastIndexOf('.');
  let stem = dotIdx > 0 ? cleaned.slice(0, dotIdx).trim() : cleaned;
  stem = stem.replace(/\.+$/, '').trim();
  if (stem.length === 0) return fallback;

  const maxStem = MAIL_ATTACHMENT_FILENAME_MAX - ext.length;
  if (stem.length > maxStem) {
    stem = stem.slice(0, maxStem).trim();
  }
  return stem.length > 0 ? `${stem}${ext}` : fallback;
}

/** RFC 5987 UTF-8 인코딩과 안전한 ASCII fallback을 함께 담은 Content-Disposition attachment 헤더를 생성한다 */
export function buildContentDispositionAttachment(filename: string, mimeType: MailImageMime): string {
  const safeName = normalizeAttachmentFilename(filename, mimeType);
  const ext = `.${EXT_BY_MIME[mimeType]}`;
  const stem = safeName.slice(0, safeName.length - ext.length);
  const asciiStem = stem.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^_+/, '').replace(/^\.+/, '').replace(/_+$/, '');
  const hasMeaningfulStem = asciiStem.replace(/[._-]/g, '').length > 0;
  const asciiFallback = hasMeaningfulStem ? `${asciiStem}${ext}` : `gifticon${ext}`;
  const rfc5987 = encodeURIComponent(safeName).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${rfc5987}`;
}

/** 업로드 바이너리의 크기·매직 바이트·선언 MIME 일치 여부와 파일명을 검증한다 */
export function validateAttachmentUpload(
  data: Buffer,
  declaredMime: string | undefined,
  rawFilename: string | undefined,
): AttachmentValidationResult {
  if (!Buffer.isBuffer(data) || data.length === 0) {
    return { ok: false, status: 400, code: 'empty-file' };
  }
  if (data.length > MAIL_ATTACHMENT_MAX_BYTES) {
    return { ok: false, status: 413, code: 'file-too-large' };
  }
  const sniffed = sniffImageMime(data);
  if (!sniffed) {
    return { ok: false, status: 415, code: 'unsupported-media-type' };
  }
  if (typeof declaredMime === 'string' && declaredMime.trim().length > 0) {
    const normalizedDeclared = declaredMime.split(';')[0]?.trim().toLowerCase();
    if (normalizedDeclared !== sniffed) {
      return { ok: false, status: 400, code: 'mime-mismatch' };
    }
  }
  const filename = normalizeAttachmentFilename(rawFilename, sniffed);
  return { ok: true, mimeType: sniffed, filename, sizeBytes: data.length, data };
}

type RawMetaRow = {
  id: string;
  mime_type: MailImageMime;
  filename: string;
  size_bytes: number | string;
};

type RawBlobRow = RawMetaRow & {
  data: Buffer;
};

export type JoinedAttachmentColumns = {
  att_id: string | null;
  att_mime: MailImageMime | null;
  att_filename: string | null;
  att_size: number | string | null;
};

/** LEFT JOIN 결과에서 이미지 첨부 메타데이터를 조립한다(바이너리 미포함) */
export function toMailImageAttachment(row: Partial<JoinedAttachmentColumns> | null | undefined): MailImageAttachmentMeta | null {
  if (!row || !row.att_id || !row.att_mime || !row.att_filename) return null;
  return {
    id: row.att_id,
    mimeType: row.att_mime,
    filename: row.att_filename,
    sizeBytes: Number(row.att_size ?? 0),
  };
}

/** 24시간이 지난 미연결 임시 첨부를 최대 100건까지 배치 삭제한다. 삭제 시점에도 mail_id IS NULL을 재검증해 연결 경합을 막는다 */
export async function purgeOrphanMailAttachments(db: Executor, nowISO: string): Promise<number> {
  const res = await db.execute(sql`
    with doomed as (
      select id from public.mail_attachments
      where mail_id is null and created_at < ${at(nowISO)} - interval '24 hours'
      order by created_at asc
      limit ${ORPHAN_PURGE_LIMIT}
    )
    delete from public.mail_attachments a
    using doomed d
    where a.id = d.id and a.mail_id is null
  `);
  return res.rowCount ?? 0;
}

/** 선업로드 이미지를 임시 저장하고 24시간 미연결 고아 행을 배치 정리한다 */
export async function createMailAttachment(
  db: Executor,
  input: { mimeType: MailImageMime; filename: string; data: Buffer; uploadedBy: string },
  nowISO: string = new Date().toISOString(),
): Promise<MailImageAttachmentMeta> {
  await purgeOrphanMailAttachments(db, nowISO);
  const { rows } = await db.execute<RawMetaRow>(sql`
    insert into public.mail_attachments (mime_type, filename, size_bytes, data, uploaded_by, created_at)
    values (${input.mimeType}, ${input.filename}, ${input.data.length}, ${input.data}, ${input.uploadedBy}, ${at(nowISO)})
    returning id::text as id, mime_type, filename, size_bytes
  `);
  const r = rows[0];
  return {
    id: r.id,
    mimeType: r.mime_type,
    filename: r.filename,
    sizeBytes: Number(r.size_bytes),
  };
}

/** 24시간 이내 미연결 임시 첨부가 존재하는지 미리보기 단계에서 확인한다 */
export async function hasUnlinkedMailAttachment(
  db: Executor,
  attachmentId: string,
  nowISO: string = new Date().toISOString(),
): Promise<boolean> {
  if (!UUID_RE.test(attachmentId)) return false;
  const { rows } = await db.execute<{ found: boolean }>(sql`
    select exists (
      select 1 from public.mail_attachments
      where id = ${attachmentId}::uuid
        and mail_id is null
        and created_at >= ${at(nowISO)} - interval '24 hours'
    ) as found
  `);
  return Boolean(rows[0]?.found);
}

/**
 * 발송·추첨 확정 트랜잭션 안에서 24시간 이내 선업로드 이미지를 우편 1통에 1회성 원자 연결한다.
 * 존재하지 않거나 24시간이 지났거나 이미 다른 우편에 연결된 경우 null을 돌려준다.
 */
export async function linkMailAttachment(
  tx: Executor,
  attachmentId: string,
  mailId: number,
  nowISO: string = new Date().toISOString(),
): Promise<MailImageAttachmentMeta | null> {
  if (!UUID_RE.test(attachmentId)) return null;
  const { rows } = await tx.execute<RawMetaRow>(sql`
    update public.mail_attachments
    set mail_id = ${mailId}
    where id = ${attachmentId}::uuid
      and mail_id is null
      and created_at >= ${at(nowISO)} - interval '24 hours'
    returning id::text as id, mime_type, filename, size_bytes
  `);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    mimeType: r.mime_type,
    filename: r.filename,
    sizeBytes: Number(r.size_bytes),
  };
}

/** 플레이어 본인 소유 우편에 연결된 기프티콘 이미지만 반환한다. 타인·미연결·미존재는 null */
export async function readMailAttachmentForUser(
  db: Executor,
  attachmentId: string,
  uid: string,
): Promise<MailImageAttachmentBlob | null> {
  if (!UUID_RE.test(attachmentId) || !UUID_RE.test(uid)) return null;
  const { rows } = await db.execute<RawBlobRow>(sql`
    select a.id::text as id, a.mime_type, a.filename, a.size_bytes, a.data
    from public.mail_attachments a
    join public.mails m on m.id = a.mail_id
    where a.id = ${attachmentId}::uuid and m.user_id = ${uid}::uuid
  `);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    mimeType: r.mime_type,
    filename: r.filename,
    sizeBytes: Number(r.size_bytes),
    data: Buffer.isBuffer(r.data) ? r.data : Buffer.from(r.data),
  };
}

/** 관리자 미리보기·발송 이력 확인용 이미지 조회. 연결 완료 첨부는 상시, 미연결 임시 첨부는 24시간 이내만 조회한다 */
export async function readMailAttachmentForAdmin(
  db: Executor,
  attachmentId: string,
  nowISO?: string,
): Promise<MailImageAttachmentBlob | null> {
  if (!UUID_RE.test(attachmentId)) return null;
  const expiryCutoff = nowISO !== undefined
    ? sql`${at(nowISO)} - interval '24 hours'`
    : sql`now() - interval '24 hours'`;
  const { rows } = await db.execute<RawBlobRow>(sql`
    select id::text as id, mime_type, filename, size_bytes, data
    from public.mail_attachments
    where id = ${attachmentId}::uuid
      and (mail_id is not null or created_at >= ${expiryCutoff})
  `);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    mimeType: r.mime_type,
    filename: r.filename,
    sizeBytes: Number(r.size_bytes),
    data: Buffer.isBuffer(r.data) ? r.data : Buffer.from(r.data),
  };
}

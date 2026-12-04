// 우편 기프티콘 이미지 첨부 검증·정규화 단위 테스트 — 매직 바이트 판별, 용량/MIME 거부, 파일명·다운로드 헤더 정규화를 검사한다.
import { describe, expect, it } from 'vitest';
import {
  MAIL_ATTACHMENT_FILENAME_MAX,
  MAIL_ATTACHMENT_MAX_BYTES,
  buildContentDispositionAttachment,
  normalizeAttachmentFilename,
  sniffImageMime,
  validateAttachmentUpload,
} from './mailAttachments.js';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

describe('sniffImageMime', () => {
  it('PNG, JPEG, WebP 매직 바이트만 정확히 판별한다', () => {
    expect(sniffImageMime(PNG_BYTES)).toBe('image/png');
    expect(sniffImageMime(JPEG_BYTES)).toBe('image/jpeg');
    expect(sniffImageMime(WEBP_BYTES)).toBe('image/webp');
  });

  it('SVG, HTML, PDF, GIF, 텍스트, 빈 버퍼, 불완전한 RIFF는 모두 거부(null)한다', () => {
    expect(sniffImageMime(Buffer.alloc(0))).toBeNull();
    expect(sniffImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImageMime(Buffer.from('<!doctype html><html></html>'))).toBeNull();
    expect(sniffImageMime(Buffer.from('%PDF-1.7\n'))).toBeNull();
    expect(sniffImageMime(Buffer.from('GIF89a\x01\x00\x01\x00'))).toBeNull();
    expect(sniffImageMime(Buffer.from('plain text payload'))).toBeNull();
    expect(sniffImageMime(Buffer.from('RIFF\x00\x00\x00\x00WAVEfmt '))).toBeNull();
    expect(sniffImageMime(Buffer.from([0x89, 0x50, 0x4e]))).toBeNull();
  });
});

describe('normalizeAttachmentFilename', () => {
  it('경로 구분자, 제어문자, 위험 문자를 제거하고 안전한 파일명을 만든다', () => {
    expect(normalizeAttachmentFilename('스타벅스 기프티콘.png', 'image/png')).toBe('스타벅스 기프티콘.png');
    expect(normalizeAttachmentFilename('../../etc/passwd.png', 'image/png')).toBe('passwd.png');
    expect(normalizeAttachmentFilename('C:\\Users\\admin\\voucher?.jpg', 'image/jpeg')).toBe('voucher.jpg');
    expect(normalizeAttachmentFilename('bad\r\n"name";*.webp', 'image/webp')).toBe('badname.webp');
  });

  it('비어 있거나 점만 있는 입력은 기본 파일명으로 대체하고 긴 이름은 상한 내로 자른다', () => {
    expect(normalizeAttachmentFilename('', 'image/png')).toBe('gifticon.png');
    expect(normalizeAttachmentFilename('...', 'image/jpeg')).toBe('gifticon.jpg');
    expect(normalizeAttachmentFilename(undefined, 'image/webp')).toBe('gifticon.webp');
    const longName = `${'가'.repeat(200)}.png`;
    const normalized = normalizeAttachmentFilename(longName, 'image/png');
    expect(normalized.length).toBeLessThanOrEqual(MAIL_ATTACHMENT_FILENAME_MAX);
    expect(normalized.endsWith('.png')).toBe(true);
  });
});

describe('validateAttachmentUpload', () => {
  it('유효한 PNG/JPEG/WebP와 정확히 2MB 경계 입력을 통과시킨다', () => {
    const okPng = validateAttachmentUpload(PNG_BYTES, 'image/png', 'coupon.png');
    expect(okPng).toEqual({
      ok: true,
      mimeType: 'image/png',
      filename: 'coupon.png',
      sizeBytes: PNG_BYTES.length,
      data: PNG_BYTES,
    });

    const exactMax = Buffer.alloc(MAIL_ATTACHMENT_MAX_BYTES);
    PNG_BYTES.copy(exactMax);
    const okMax = validateAttachmentUpload(exactMax, 'image/png; charset=binary', 'max.png');
    expect(okMax.ok).toBe(true);
    if (okMax.ok) expect(okMax.sizeBytes).toBe(MAIL_ATTACHMENT_MAX_BYTES);
  });

  it('0바이트, 2MB 초과, 비래스터, 선언 MIME 불일치를 각각 거부한다', () => {
    expect(validateAttachmentUpload(Buffer.alloc(0), 'image/png', 'empty.png')).toEqual({
      ok: false, status: 400, code: 'empty-file',
    });

    const overMax = Buffer.alloc(MAIL_ATTACHMENT_MAX_BYTES + 1);
    PNG_BYTES.copy(overMax);
    expect(validateAttachmentUpload(overMax, 'image/png', 'over.png')).toEqual({
      ok: false, status: 413, code: 'file-too-large',
    });

    expect(validateAttachmentUpload(Buffer.from('<svg></svg>'), 'image/png', 'xss.svg')).toEqual({
      ok: false, status: 415, code: 'unsupported-media-type',
    });

    expect(validateAttachmentUpload(PNG_BYTES, 'image/jpeg', 'fake.jpg')).toEqual({
      ok: false, status: 400, code: 'mime-mismatch',
    });
  });
});

describe('buildContentDispositionAttachment', () => {
  it('안전한 ASCII fallback과 RFC 5987 UTF-8 filename*을 함께 생성한다', () => {
    const header = buildContentDispositionAttachment('스타벅스 기프티콘.png', 'image/png');
    expect(header).toContain('attachment;');
    expect(header).toMatch(/filename="[A-Za-z0-9._-]+"/);
    expect(header).toContain(`filename*=UTF-8''${encodeURIComponent('스타벅스 기프티콘.png')}`);
    expect(header).not.toMatch(/[\r\n]/);
  });
});

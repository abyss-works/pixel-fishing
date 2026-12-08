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

// 최소 유효 PNG(8B 시그니처 + 25B IHDR + 12B IEND = 45B)
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00,
  0x90, 0x77, 0x53, 0xde,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);
// 최소 유효 JPEG(SOI + JFIF APP0 + EOI)
const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xd9,
]);
// 최소 유효 WebP(RIFF + 선언 길이 12 + WEBP + VP8 청크 헤더 = 20B)
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  0x00, 0x00, 0x00, 0x00,
]);

describe('sniffImageMime', () => {
  it('유효한 구조를 갖춘 PNG, JPEG, WebP만 정확히 판별한다', () => {
    expect(sniffImageMime(PNG_BYTES)).toBe('image/png');
    expect(sniffImageMime(JPEG_BYTES)).toBe('image/jpeg');
    expect(sniffImageMime(WEBP_BYTES)).toBe('image/webp');
  });

  it('잘리거나 손상된 PNG/JPEG/WebP는 거부(null)한다', () => {
    // PNG: 시그니처만 있거나 IEND 누락, IHDR 길이 손상, 청크 길이 초과
    expect(sniffImageMime(PNG_BYTES.subarray(0, 12))).toBeNull();
    expect(sniffImageMime(PNG_BYTES.subarray(0, PNG_BYTES.length - 4))).toBeNull();
    expect(sniffImageMime(PNG_BYTES.subarray(0, 33))).toBeNull();
    const badPngChunk = Buffer.from(PNG_BYTES);
    badPngChunk.writeUInt32BE(999, 33);
    expect(sniffImageMime(badPngChunk)).toBeNull();

    // JPEG: EOI(FF D9) 누락, 너무 짧은 버퍼
    expect(sniffImageMime(JPEG_BYTES.subarray(0, JPEG_BYTES.length - 2))).toBeNull();
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();

    // WebP: 선언 RIFF 길이가 실제 버퍼 길이 초과, 청크 없는 빈 RIFF WEBP
    const truncatedWebp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
    ]);
    expect(sniffImageMime(truncatedWebp)).toBeNull();
    const emptyWebp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50,
    ]);
    expect(sniffImageMime(emptyWebp)).toBeNull();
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
    expect(normalizeAttachmentFilename(['C:', 'Users', 'admin', 'voucher?.jpg'].join('\\'), 'image/jpeg')).toBe('voucher.jpg');
    expect(normalizeAttachmentFilename('bad\r\n"name";*.webp', 'image/webp')).toBe('badname.webp');
  });

  it('파일명 확장자를 검증된 mimeType(.png/.jpg/.webp)으로 보정한다', () => {
    expect(normalizeAttachmentFilename('voucher.html', 'image/png')).toBe('voucher.png');
    expect(normalizeAttachmentFilename('photo.jpeg', 'image/jpeg')).toBe('photo.jpg');
    expect(normalizeAttachmentFilename('coupon.png', 'image/webp')).toBe('coupon.webp');
    expect(normalizeAttachmentFilename('no-extension', 'image/png')).toBe('no-extension.png');
    expect(normalizeAttachmentFilename('multi.dot.name.exe', 'image/jpeg')).toBe('multi.dot.name.jpg');
  });

  it('비어 있거나 점만 있는 입력은 기본 파일명으로 대체하고 긴 이름은 상한 내로 자른다', () => {
    expect(normalizeAttachmentFilename('', 'image/png')).toBe('gifticon.png');
    expect(normalizeAttachmentFilename('...', 'image/jpeg')).toBe('gifticon.jpg');
    expect(normalizeAttachmentFilename(undefined, 'image/webp')).toBe('gifticon.webp');
    const longName = `${'가'.repeat(200)}.jpg`;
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

  it('0바이트, 2MB 초과, 비래스터, 잘린 이미지, 선언 MIME 불일치를 각각 거부한다', () => {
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

    expect(validateAttachmentUpload(PNG_BYTES.subarray(0, 12), 'image/png', 'trunc.png')).toEqual({
      ok: false, status: 415, code: 'unsupported-media-type',
    });

    expect(validateAttachmentUpload(PNG_BYTES, 'image/jpeg', 'fake.jpg')).toEqual({
      ok: false, status: 400, code: 'mime-mismatch',
    });
  });
});

describe('buildContentDispositionAttachment', () => {
  it('안전한 ASCII fallback과 RFC 5987 UTF-8 filename*을 생성하며 확장자를 mimeType으로 보정한다', () => {
    const header = buildContentDispositionAttachment('스타벅스 기프티콘.html', 'image/png');
    expect(header).toContain('attachment;');
    expect(header).toContain('filename="gifticon.png"');
    expect(header).toContain(`filename*=UTF-8''${encodeURIComponent('스타벅스 기프티콘.png')}`);
    expect(header).not.toMatch(/[\r\n]/);

    const asciiHeader = buildContentDispositionAttachment('coupon.svg', 'image/webp');
    expect(asciiHeader).toBe(`attachment; filename="coupon.webp"; filename*=UTF-8''coupon.webp`);
  });
});

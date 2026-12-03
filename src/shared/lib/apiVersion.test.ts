// API 계약 버전 상수와 파서 단위 테스트 — 문자열·숫자·배열 입력 경계와 N-1 기본값 계산을 검증한다.
import { describe, expect, it } from 'vitest';
import {
  API_CONTRACT_VERSION,
  API_VERSION_HEADER,
  BUILD_ID_HEADER,
  CLIENT_VERSION_HEADER,
  LIVE_API_VERSION_PARAM,
  defaultMinSupportedApiVersion,
  parseApiContractVersion,
} from './apiVersion';

describe('apiVersion 상수와 파서', () => {
  it('계약 버전과 헤더·질의 이름 상수를 고정한다', () => {
    expect(API_CONTRACT_VERSION).toBe(1);
    expect(API_VERSION_HEADER).toBe('x-api-version');
    expect(CLIENT_VERSION_HEADER).toBe('x-client-version');
    expect(BUILD_ID_HEADER).toBe('x-build-id');
    expect(LIVE_API_VERSION_PARAM).toBe('apiVersion');
  });

  it('유효한 양의 정수 문자열·숫자·배열 첫 값을 정수로 파싱한다', () => {
    expect(parseApiContractVersion('1')).toBe(1);
    expect(parseApiContractVersion(' 2 ')).toBe(2);
    expect(parseApiContractVersion('42')).toBe(42);
    expect(parseApiContractVersion(1)).toBe(1);
    expect(parseApiContractVersion(3)).toBe(3);
    expect(parseApiContractVersion(['2', '1'])).toBe(2);
    expect(parseApiContractVersion([' 5 '])).toBe(5);
  });

  it('0·음수·선행 0·소수·비숫자·빈 값·안전 정수 초과 값은 null을 돌려준다', () => {
    for (const invalid of [
      undefined,
      null,
      '',
      '   ',
      '0',
      '01',
      '-1',
      '+1',
      '1.5',
      '1a',
      'abc',
      '99999999999999999999',
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      [],
      ['0'],
      ['abc'],
      {},
    ]) {
      expect(parseApiContractVersion(invalid), String(invalid)).toBeNull();
    }
  });

  it('기본 최소 지원 계약 버전은 N-1(하한 1)이다', () => {
    expect(defaultMinSupportedApiVersion(1)).toBe(1);
    expect(defaultMinSupportedApiVersion(2)).toBe(1);
    expect(defaultMinSupportedApiVersion(3)).toBe(2);
    expect(defaultMinSupportedApiVersion(0)).toBe(1);
  });
});

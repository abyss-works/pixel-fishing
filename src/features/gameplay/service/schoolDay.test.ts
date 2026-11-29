import { describe, expect, it } from 'vitest';
import { getSchoolDay, resetSchoolDay, setSchoolDay } from './schoolDay';

describe('schoolDay 서버 날짜 우선', () => {
  it('늦게 도착한 더 이전 서버 날짜는 무시한다', () => {
    resetSchoolDay();
    setSchoolDay('2026-12-01');
    setSchoolDay('2026-11-30');
    expect(getSchoolDay()).toBe('2026-12-01');
    resetSchoolDay();
  });

  it('더 새로운 서버 날짜는 반영한다', () => {
    resetSchoolDay();
    setSchoolDay('2026-11-30');
    setSchoolDay('2026-12-01');
    expect(getSchoolDay()).toBe('2026-12-01');
    resetSchoolDay();
  });
});

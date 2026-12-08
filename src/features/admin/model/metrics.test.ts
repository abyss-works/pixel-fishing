// 대시보드 순수 유틸 — 날짜 축·포맷·통계 변환의 계약. 이 값들이 어긋나면 모든 탭 차트가
// 같은 방식으로 어긋난다 — 그래서 뷰(Row) 없이 검증할 수 있는 순수 함수로만 구성했다.
import { describe, it, expect, vi } from 'vitest';
import {
  todayKST, lastNDays, fmtNum, fmtPct, fmtDT, adminGradeName,
  toLocalInputValue, isoToLocalInput,
  fillSeries, percentile, sumLast, eventSummary, EVENT_LABELS,
} from './metrics';

describe('날짜 축', () => {
  it('todayKST — UTC 자정 직후에도 KST 오늘을 가리킨다', () => {
    // 2026-08-27T15:00Z = KST 2026-08-28 00:00 — 경계에서 하루가 바뀌는 것이 핵심
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-27T15:00:00.000Z'));
    try { expect(todayKST()).toBe('2026-08-28'); } finally { vi.useRealTimers(); }
  });

  it('lastNDays(7) — 오름차순, 마지막이 오늘', () => {
    const days = lastNDays(7);
    expect(days).toHaveLength(7);
    expect(days[0] < days[6]).toBe(true);
    expect(days[6]).toBe(todayKST());
  });
});

describe('포맷', () => {
  it('fmtNum — 억/만 축약과 정수 콤마', () => {
    expect(fmtNum(0)).toBe('0');
    expect(fmtNum(950)).toBe('950');
    expect(fmtNum(12_340)).toBe('1.2만');
    expect(fmtNum(100_000_000)).toBe('1억');
    expect(fmtNum(234_500_000)).toBe('2.3억');
    expect(fmtNum(NaN)).toBe('--');
  });

  it('fmtPct / fmtDT', () => {
    expect(fmtPct(33.333)).toBe('33.3%');
    expect(fmtPct(null)).toBe('--');
    expect(fmtDT(null)).toBe('--');
    expect(fmtDT('not-a-date')).toBe('--');
    expect(fmtDT('2026-08-27T15:30:00.000Z')).toMatch(/^08-28 00:30$/); // KST 변환
  });

  it('toLocalInputValue / isoToLocalInput', () => {
    const sample = new Date(2026, 10, 27, 9, 5, 0, 0);
    expect(toLocalInputValue(sample.getTime())).toBe('2026-11-27T09:05');
    expect(isoToLocalInput(sample.toISOString())).toBe('2026-11-27T09:05');
    expect(isoToLocalInput(null)).toBe('');
    expect(isoToLocalInput('invalid-date')).toBe('');
  });

  it('adminGradeName — 미등록 등급 id는 원시 영문 대신 한글 폴백을 돌려준다', () => {
    expect(adminGradeName('common')).toBe('일반');
    expect(adminGradeName('unknown-grade')).toBe('알 수 없는 등급');
    expect(adminGradeName(null)).toBe('');
  });
});

describe('시계열 정렬', () => {
  it('fillSeries — 없는 날은 0으로, 있는 날은 값으로 채운다', () => {
    const days = lastNDays(3);
    const rows = [{ day: days[0], dau: 2 }, { day: days[2], dau: 5 }];
    expect(fillSeries(rows, days, r => r.day, r => r.dau)).toEqual([2, 0, 5]);
  });

  it('sumLast — 최근 n일만 합산한다', () => {
    expect(sumLast([1, 2, 3, 4, 5], 2)).toBe(9);
    expect(sumLast([], 3)).toBe(0);
  });
});

describe('통계', () => {
  it('percentile — "하위 p% 지점의 값" (선형 보간 아님, 상한 칸 채택)', () => {
    const sorted = [10, 20, 30, 40];
    expect(percentile(sorted, 25)).toBe(10);   // ceil(0.25*4)-1 = 0
    expect(percentile(sorted, 50)).toBe(20);   // ceil(2)-1 = 1
    expect(percentile(sorted, 75)).toBe(30);
    expect(percentile(sorted, 100)).toBe(40);  // 최댓값 그 자체
    expect(Number.isNaN(percentile([], 50))).toBe(true);
  });
});

describe('eventSummary — 리듀서 payload를 사람 문장으로', () => {
  it('catch — 어종·판정·크기·수역·미끼·NEW 순서 고정', () => {
    expect(eventSummary('catch', {
      fishId: 'carp', form: 'variant', judgment: 'perfect',
      size: 21.5, spot: 'pond', bait: 'bait-rare', isNew: true,
    })).toBe('carp(돌연변이)\nPERFECT\n21.5cm\n@pond\n미끼:bait-rare\nNEW');
  });

  it('경제 액션 — 유입은 +, 지출은 −로 읽힌다', () => {
    expect(EVENT_LABELS.buyHat).toBe('모자 구매');
    expect(eventSummary('sell', { gold: 1200, count: 3 })).toBe('3마리 +1,200G');
    expect(eventSummary('upgradeRod', { toLevel: 5, cost: 850 })).toBe('Lv5 −850G');
    expect(eventSummary('buyHat', { hat: 'cap-red', cost: 1200 })).toBe('cap-red −1,200G');
    expect(eventSummary('buyHat', { cost: 1200 })).toBe('? −1,200G');
    expect(eventSummary('buyBait', { bait: 'bait-rare', count: 10, cost: 500 }))
      .toBe('bait-rare ×10 −500G');
    expect(eventSummary('import', { gold: 2_340_000_000, fame: 100_000_000 }))
      .toBe('골드 23.4억\n명성 1억');
  });

  it('코스튬 입기·벗기와 우편 코스튬 첨부를 이름으로 읽는다', () => {
    expect(EVENT_LABELS.wearCostume).toBe('코스튬 입기');
    expect(eventSummary('wearCostume', { costume: 'snowman' })).toBe('눈사람 입기');
    expect(eventSummary('wearCostume', { costume: null })).toBe('코스튬 벗기');
    expect(eventSummary('claimMail', { mailId: 3, gold: 0, costumes: ['snowman'] }))
      .toBe('우편 3 +0G 코스튬 눈사람');
  });

  it('배 스킨 적용·해제와 우편 배 스킨 첨부를 이름으로 읽는다', () => {
    expect(EVENT_LABELS.wearBoatSkin).toBe('배 스킨 적용');
    expect(eventSummary('wearBoatSkin', { boatSkin: 'angler-raft' })).toBe('강태공 뗏목 적용');
    expect(eventSummary('wearBoatSkin', { boatSkin: null })).toBe('배 스킨 해제');
    expect(eventSummary('claimMail', { mailId: 4, gold: 0, boatSkins: ['angler-raft'] }))
      .toBe('우편 4 +0G 배 스킨 강태공 뗏목');
    expect(eventSummary('claimMail', { mailId: 5, gold: 0, costumes: ['angler-champion'], boatSkins: ['angler-raft'] }))
      .toBe('우편 5 +0G 코스튬 강태공 세트 배 스킨 강태공 뗏목');
  });

  it('catch — 걸린 도시락 슬롯은 미끼 슬롯 앞에 보인다', () => {
    expect(eventSummary('catch', { fishId: 'carp', judgment: 'auto', spot: 'pond', lunch: 'cook-lunch-bite' }))
      .toBe('carp\nAUTO\n@pond\n도시락:cook-lunch-bite');
    expect(eventSummary('catch', { fishId: 'carp', judgment: 'good', spot: 'pond', lunch: 'cook-lunch-bite', bait: 'cook-bait-rare' }))
      .toBe('carp\nGOOD\n@pond\n도시락:cook-lunch-bite\n미끼:cook-bait-rare');
  });

  it('요리 액션 — 기운 얻기, 조리, 아이템 사용은 이름표와 한 줄 요약이 있다', () => {
    expect(EVENT_LABELS.extractEnergy).toBe('기운 얻기');
    expect(EVENT_LABELS.cook).toBe('조리 시작');
    expect(EVENT_LABELS.autoExtractEnergy).toBe('자동 기운 얻기');
    expect(EVENT_LABELS.eat).toBe('아이템 사용');
    expect(eventSummary('extractEnergy', { uids: ['a', 'b', 'c'], energy: { common: 20, rare: 10, epic: 0, legendary: 0 } }))
      .toBe('3마리 기운 3개');
    expect(eventSummary('extractEnergy', { uids: ['a', 'b'], energy: { common: 15, rare: 10, epic: 0, legendary: 0 } }))
      .toBe('2마리 기운 2.5개');
    expect(eventSummary('extractEnergy', { uids: Array(1500).fill('x'), energy: { common: 15000, rare: 5, epic: 0, legendary: 0 } }))
      .toBe('1500마리 기운 1,500.5개');
    expect(eventSummary('autoExtractEnergy', { uids: ['a', 'b'], reason: 'bag-full', energy: { common: 15, rare: 10, epic: 0, legendary: 0 } }))
      .toBe('2마리 기운 2.5개 (bag-full)');
    expect(eventSummary('autoExtractEnergy', { uids: [] })).toBe('0마리 기운 0개 ()');
    expect(eventSummary('cook', { recipe: 'cook-lunch-bite', count: 3, bonus: 1 })).toBe('cook-lunch-bite ×3 (추가 완성 1)');
    expect(eventSummary('cook', { recipe: 'cook-lunch-bite', count: 3, bonus: 0 })).toBe('cook-lunch-bite ×3');
    expect(eventSummary('eat', { item: 'cook-lunch-bite', endsAt: '2026-11-12T09:00:00.000Z', replaced: null })).toBe('cook-lunch-bite');
    expect(eventSummary('eat', { item: 'cook-lunch-bite', endsAt: '2026-11-12T09:00:00.000Z', replaced: 'cook-lunch-rare' }))
      .toBe('cook-lunch-bite (교체: cook-lunch-rare)');
  });

  it('관리자 조치는 조치한 관리자 id 앞부분을 보인다', () => {
    const adminId = 'abcdef01-0000-0000-0000-000000000000';
    expect(eventSummary('adminRestrict', { adminId })).toBe('관리자 abcdef01');
    expect(eventSummary('adminUnrestrict', { adminId })).toBe('관리자 abcdef01');
    expect(eventSummary('adminResetLink', { adminId, expiresAt: '2026-11-05T01:00:00.000Z' }))
      .toBe('관리자 abcdef01\n11-05 10:00까지');
    expect(EVENT_LABELS.adminRestrict).toBe('관리자 제재');
    expect(EVENT_LABELS.levelUpArtifact).toBe('유물 강화');
    expect(eventSummary('levelUpArtifact', { artifact: 'wreck-compass', level: 3 })).toBe('wreck-compass Lv.3');
    expect(EVENT_LABELS.adminUnrestrict).toBe('관리자 제재 해제');
    expect(EVENT_LABELS.adminResetLink).toBe('재설정 링크 발급');
  });

  it('알 수 없는 타입은 빈 요약 — 무음이 아니라 타입명은 피드에 이미 보인다', () => {
    expect(eventSummary('futureThing', null)).toBe('');
  });
});

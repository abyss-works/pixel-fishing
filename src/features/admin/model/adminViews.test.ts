import { describe, expect, it } from 'vitest';
import type {
  AdminEconomyRow, AdminEventRow, AdminSpamFlagRow, AdminUserAggregates, AdminUserRow,
} from './types';
import {
  adminIdentityLookup, adminNumber, isDormantGuest, splitDormantGuests, adminUserLabel, filterAdminUsers, shortUid, selectAdminUserDetail, selectAntiAbuseRows,
  selectEconomyMetrics, selectRiskSignals,
  selectProgressionDashboard,
} from './adminViews';

const user = (overrides: Partial<AdminUserRow> = {}): AdminUserRow => ({
  user_id: 'user-1', email: null, nickname: null, is_anonymous: true, signed_up_at: null,
  last_sign_in_at: null, gold: 10, fame: 0, boat: 0, rod: 1,
  location_kind: null, location_id: null, visited: [], restricted: false,
  save_version: 8, last_action_at: null, last_session_at: null, total_session_sec: 0, ...overrides,
});

describe('관리자 화면 파생 데이터', () => {
  it('위험 신호 수를 센다', () => {
    const metrics = selectRiskSignals(
      [user({ restricted: true }), user({ user_id: 'user-2' })],
      [{ user_id: 'user-1', catches_7d: 20, fast_gap_7d: 2, perfect_pct: null, perfect_pct_global: null },
       { user_id: 'user-2', catches_7d: 20, fast_gap_7d: 0, perfect_pct: null, perfect_pct_global: null }],
    );
    expect(metrics).toEqual({ restrictedCount: 1, spamUsers: 1, riskTotal: 2 });
  });

  it('진행 대시보드에서 분포·방문·오픈월드 존 해금·다음 배 명성 부족을 만든다', () => {
    const data = selectProgressionDashboard([
      user({ boat: 0, fame: 0, visited: ['village'] }),
      user({ user_id: 'user-2', boat: 3, fame: 100, rod: 3, visited: ['village', 'world'] }),
    ]);

    expect(data.boatHist.values[0]).toBe(1);
    expect(data.boatHist.values[3]).toBe(1);
    expect(data.rodHist).toMatchObject({ values: [1, 0, 1], labels: ['1', '2', '3'], min: 1 });
    expect(data.regionReach.map(r => r.id)).toEqual(['village', 'world']);
    expect(data.regionReach.find(row => row.id === 'village')?.users).toBe(2);
    expect(data.regionReach.find(row => row.id === 'world')?.sharePercent).toBe(50);
    expect(data.zoneUnlocks.map(z => [z.id, z.users])).toEqual([
      ['village', 2],
      ['pacific', 1],
      ['seasia', 1],
      ['indian', 0],
      ['madagascar', 0],
      ['southatlantic', 0],
      ['northatlantic', 0],
      ['arctic', 0],
    ]);
    expect(data.stalled[0]).toMatchObject({ user: expect.objectContaining({ user_id: 'user-2' }) });
  });

  it('이상탐지 목록과 경제 요약을 만든다', () => {
    const flags: AdminSpamFlagRow[] = [
      { user_id: 'user-1', catches_7d: 30, fast_gap_7d: 3, perfect_pct: 80, perfect_pct_global: 10 },
      { user_id: 'user-2', catches_7d: 10, fast_gap_7d: 0, perfect_pct: 95, perfect_pct_global: 10 },
    ];
    const economy: AdminEconomyRow[] = [{
      day: '2026-10-13', sells: 1, sell_gold: 100, coupon_gold: 10, mail_gold: 0,
      bounty_gold: 50, achievement_gold: 20,
      rod_cost: 20, boat_cost: 30, hat_cost: 5,
    }];
    const abuse = selectAntiAbuseRows([user({ restricted: true })], flags);
    const metrics = selectEconomyMetrics([user({ gold: 80 }), user({ user_id: 'user-2', gold: '20' })], economy);

    expect(abuse.spamUsers.map(row => row.user_id)).toEqual(['user-1']);
    expect(abuse.perfectOutliers.map(row => row.user_id)).toEqual(['user-1']);
    expect(abuse.restricted).toHaveLength(1);
    expect(metrics).toMatchObject({ goldSum: 100, inflowTotal: 180, outflowTotal: 55 });
  });

  it('검색과 사용자 감사 자료를 데이터 함수로 만든다', () => {
    const users = [user({ email: 'angler@example.test' }), user({ user_id: 'user-2', email: null })];
    const events: AdminEventRow[] = [
      { id: 1, user_id: 'user-1', type: 'catch', payload: {}, created_at: '2026-10-13T00:00:00.000Z' },
      { id: 2, user_id: 'user-1', type: 'sell', payload: {}, created_at: '2026-10-13T00:00:00.500Z' },
      { id: 3, user_id: 'user-1', type: 'catch', payload: {}, created_at: '2026-10-13T00:00:01.000Z' },
    ];
    const flags: AdminSpamFlagRow[] = [
      { user_id: 'user-2', catches_7d: 1, fast_gap_7d: 0, perfect_pct: 0, perfect_pct_global: 0 },
      { user_id: 'user-1', catches_7d: 2, fast_gap_7d: 1, perfect_pct: 50, perfect_pct_global: 0 },
    ];

    expect(filterAdminUsers(users, 'ANGLER')).toEqual([users[0]]);
    const named = [...users, user({ user_id: 'user-3', nickname: '바다낚시꾼' })];
    expect(filterAdminUsers(named, '낚시').map(row => row.user_id)).toEqual(['user-3']);
    expect(filterAdminUsers(users, 'user-2')).toEqual([users[1]]);
    const detail = selectAdminUserDetail('user-1', events, flags);
    expect(detail.byType).toEqual([['catch', 2], ['sell', 1]]);
    expect([...detail.fastGaps]).toEqual([2]);
    expect(detail.flag).toEqual(flags[1]);
    expect(adminNumber(null)).toBeNaN();
  });
});

describe('계정 식별 표기', () => {
  it('닉네임(이메일)으로 적는다. 게스트는 이메일 대신 게스트, 닉네임이 없으면 이름 없음이다', () => {
    expect(adminUserLabel(user({ nickname: '갈치', email: 'galchi@example.com', is_anonymous: false }))).toBe('갈치(galchi@example.com)');
    expect(adminUserLabel(user({ nickname: '갈치', is_anonymous: true }))).toBe('갈치(게스트)');
    expect(adminUserLabel(user({ email: 'galchi@example.com', is_anonymous: false }))).toBe('이름 없음(galchi@example.com)');
    expect(adminUserLabel(user({ is_anonymous: null }))).toBe('이름 없음(--)');
  });

  it('짧은 uid는 앞 8자리다', () => {
    expect(shortUid('abcdef01-2345-4678-9abc-def012345678')).toBe('abcdef01');
  });

  it('명부에서 uid의 식별 정보를 대소문자 구분 없이 찾고, 명부에 없으면 uid만 가진 식별 정보를 준다', () => {
    const known = user({ user_id: 'ABCDEF01-0000', nickname: '갈치', email: 'galchi@example.com', is_anonymous: false });
    const lookup = adminIdentityLookup([known]);
    expect(lookup('abcdef01-0000')).toBe(known);
    expect(lookup('ffff0000-0000')).toEqual({ user_id: 'ffff0000-0000', nickname: null, email: null, is_anonymous: null });
  });

  it('opHandle 비식별 투영에서는 이메일 빈칸(--) 없이 닉네임만 보이고 opHandle로도 찾을 수 있다', () => {
    const masked = user({ user_id: 'op-1234', opHandle: 'op-1234', nickname: '갈치', email: null, is_anonymous: false });
    expect(adminUserLabel(masked)).toBe('갈치');
    expect(adminUserLabel(user({ user_id: 'op-9', opHandle: 'op-9', nickname: null, email: null, is_anonymous: null }))).toBe('이름 없음');
    expect(adminUserLabel(user({ user_id: 'op-g', opHandle: 'op-g', nickname: '초보', email: null, is_anonymous: true }))).toBe('초보(게스트)');
    const lookup = adminIdentityLookup([masked]);
    expect(lookup('OP-1234')).toBe(masked);
  });
});

describe('휴면 게스트', () => {
  it('진행이 없는 게스트만 휴면이다: 저장이 없거나 골드와 명성이 모두 0', () => {
    expect(isDormantGuest(user({ gold: null, fame: null, save_version: null }))).toBe(true);
    expect(isDormantGuest(user({ gold: 0, fame: 0 }))).toBe(true);
    expect(isDormantGuest(user({ gold: '0', fame: '0' }))).toBe(true);
    expect(isDormantGuest(user({ gold: 10, fame: 0 }))).toBe(false);
    expect(isDormantGuest(user({ gold: 0, fame: 3 }))).toBe(false);
  });

  it('계정 유저와 제재된 게스트는 진행이 없어도 휴면이 아니다', () => {
    expect(isDormantGuest(user({ is_anonymous: false, gold: 0, fame: 0 }))).toBe(false);
    expect(isDormantGuest(user({ gold: 0, fame: 0, restricted: true }))).toBe(false);
  });

  it('명부를 활동 계정과 휴면 게스트로 나누고 순서를 지킨다', () => {
    const rows = [
      user({ user_id: 'a' }),
      user({ user_id: 'b', gold: 0, fame: 0 }),
      user({ user_id: 'c', is_anonymous: false, gold: 0, fame: 0 }),
      user({ user_id: 'd', gold: null, fame: null, save_version: null }),
    ];
    const { active, dormant } = splitDormantGuests(rows);
    expect(active.map(r => r.user_id)).toEqual(['a', 'c']);
    expect(dormant.map(r => r.user_id)).toEqual(['b', 'd']);
  });
});

describe('사전 집계(userAggregates) 우선 소비', () => {
  const maskedUsers = [
    user({
      user_id: 'op-1',
      opHandle: 'op-1',
      email: null,
      gold: null,
      fame: null,
      boat: null,
      rod: null,
      visited: [],
    }),
  ];

  const aggregates: AdminUserAggregates = {
    totalUsers: 10,
    activePlayers: 4,
    asOf: '2026-11-05T03:00:00Z',
    activeUsers: { today: 2, week: 3, month: 4 },
    newToday: { users: 1, accounts: 1 },
    gold: { count: 6, sum: 12000, median: 1500, p75: 3000, max: 5000 },
    progression: {
      boats: [{ tier: 0, count: 1 }, { tier: 1, count: 2 }, { tier: 3, count: 1 }],
      rods: [{ level: 1, count: 2 }, { level: 3, count: 2 }],
      regionReach: [{ id: 'village', count: 4 }, { id: 'world', count: 3 }],
      zoneUnlocks: [
        { id: 'village', count: 4 },
        { id: 'pacific', count: 3 },
        { id: 'seasia', count: 1 },
      ],
      fameGateStalled: {
        total: 2,
        byNextTier: [{ nextTier: 4, count: 1 }, { nextTier: 2, count: 1 }],
      },
    },
  };

  it('경제 지표는 비식별 명부 대신 사전 집계의 골드 합계·대상 수·분위·최대를 사용한다', () => {
    const economy: AdminEconomyRow[] = [{
      day: '2026-10-13', sells: 1, sell_gold: 100, coupon_gold: 0, mail_gold: 0,
      bounty_gold: 0, achievement_gold: 0, rod_cost: 20, boat_cost: 0, hat_cost: 0,
    }];
    const metrics = selectEconomyMetrics(maskedUsers, economy, aggregates);
    expect(metrics).toMatchObject({
      goldCount: 6,
      goldSum: 12000,
      goldMedian: 1500,
      goldP75: 3000,
      goldMax: 5000,
      inflowTotal: 100,
      outflowTotal: 20,
    });

    const emptyGold = selectEconomyMetrics(maskedUsers, economy, {
      ...aggregates,
      gold: { count: 0, sum: 0, median: null, p75: null, max: null },
    });
    expect(emptyGold.goldCount).toBe(0);
    expect(emptyGold.goldSum).toBe(0);
    expect(emptyGold.goldMedian).toBeNaN();
    expect(emptyGold.goldP75).toBeNaN();
    expect(emptyGold.goldMax).toBeNaN();
  });

  it('진행 지표는 비식별 명부 대신 사전 집계의 활성 인원·배·낚싯대·도달·존 해금·명성 게이트 내역을 사용한다', () => {
    const data = selectProgressionDashboard(maskedUsers, aggregates);
    expect(data.totalUsers).toBe(10);
    expect(data.activePlayers).toBe(4);
    expect(data.dormantGuests).toBe(6);
    expect(data.boatHist.values[0]).toBe(1);
    expect(data.boatHist.values[1]).toBe(2);
    expect(data.boatHist.values[3]).toBe(1);
    expect(data.rodHist).toEqual({ values: [2, 0, 2], labels: ['1', '2', '3'], min: 1 });
    expect(data.regionReach).toEqual([
      { id: 'village', users: 4, sharePercent: 100 },
      { id: 'world', users: 3, sharePercent: 75 },
    ]);
    expect(data.zoneUnlocks.find(z => z.id === 'pacific')).toMatchObject({ users: 3, sharePercent: 75 });
    expect(data.zoneUnlocks.find(z => z.id === 'seasia')).toMatchObject({ users: 1, sharePercent: 25 });
    expect(data.stalled).toEqual([]);
    expect(data.stalledSummary).toEqual({
      total: 2,
      byNextTier: [
        { nextTier: 2, name: '돛단배', fameReq: 250, count: 1 },
        { nextTier: 4, name: '범선', fameReq: 1800, count: 1 },
      ],
    });
  });

  it('활성 플레이어가 0명일 때도 비율 계산에서 NaN이 나지 않는다', () => {
    const zero = selectProgressionDashboard([], {
      ...aggregates,
      totalUsers: 3,
      activePlayers: 0,
      progression: {
        boats: [],
        rods: [],
        regionReach: [{ id: 'village', count: 0 }],
        zoneUnlocks: [{ id: 'village', count: 0 }],
        fameGateStalled: { total: 0, byNextTier: [] },
      },
    });
    expect(zero.dormantGuests).toBe(3);
    expect(zero.rodHist).toEqual({ values: [], labels: [], min: 1 });
    expect(zero.regionReach.every(r => r.sharePercent === 0)).toBe(true);
    expect(zero.zoneUnlocks.every(z => z.sharePercent === 0)).toBe(true);
  });

  it('미등록 배 단계의 명성 게이트 집계는 영문 약칭 대신 한글 단계 표기를 쓴다', () => {
    const data = selectProgressionDashboard(maskedUsers, {
      ...aggregates,
      progression: {
        ...aggregates.progression,
        fameGateStalled: {
          total: 1,
          byNextTier: [{ nextTier: 99, count: 1 }],
        },
      },
    });
    expect(data.stalledSummary.byNextTier).toEqual([
      { nextTier: 99, name: '99단계 배', fameReq: 0, count: 1 },
    ]);
  });
});

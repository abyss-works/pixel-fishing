// 개요 탭 — granted에서 지표 줄(명부·실시간·세션·리텐션), 일별 집계 차트, 이벤트 피드, 위험 신호가 채워지는지 확인한다.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryProvider } from '../../../../core/QueryProvider';
import { AdminAuthCtx } from '../../../../features/admin/service/accessContext';
import type { AdminRole } from '../../../../features/admin/model/types';
import { api } from '../../../../platform/api';
import { AdminViewModeCtx } from '../viewMode';
import OverviewTab from './OverviewTab';

const sampleOverview = () => ({
  users: [
    { user_id: 'u1', email: 'a@example.com', restricted: true, is_anonymous: false,
      signed_up_at: '2026-11-05T01:00:00Z', last_action_at: '2026-11-05T02:00:00Z', last_session_at: null },
    { user_id: 'u2', email: 'b@example.com', restricted: false, is_anonymous: true,
      signed_up_at: '2026-10-01T00:00:00Z', last_action_at: '2026-11-01T00:00:00Z', last_session_at: null },
    { user_id: 'u3', email: null, restricted: false, is_anonymous: true,
      signed_up_at: '2026-09-01T00:00:00Z', last_action_at: '2026-10-20T00:00:00Z', last_session_at: null },
  ],
  recentEvents: [{
    id: 1, user_id: 'u1-aaaaaaaa-bbbb', type: 'catch',
    payload: { fishId: 'x', judgment: 'good', size: 12.3, spot: 's' }, created_at: '2026-11-05T02:00:00Z',
  }],
  spamFlags: [{
    user_id: 'u1', catches_7d: 40, fast_gap_7d: 3, perfect_pct: 10, perfect_pct_global: 10,
  }],
  live: { count: 4, online: [] },
  dailyStats: [{
    day: '2026-11-04', dau: 6, newUsers: 1, newAccounts: 0, sessions: 9, sessionMinutes: 90,
    medianSessionMinutes: 7, catches: 50, goldIn: 2000, goldOut: 500, actions: 120,
  }],
  retention: [
    { day: '2026-11-04', size: 2, d1: null, d7: null, d14: null, d30: null },
    { day: '2026-11-03', size: 4, d1: 0.5, d7: null, d14: null, d30: null },
  ],
  sessions: [
    { id: 2, userId: 'u1', nick: null, startedAt: '2026-11-05T01:00:00Z', endedAt: '2026-11-05T01:20:00Z', durationSec: 1200 },
    { id: 1, userId: 'u2', nick: null, startedAt: '2026-11-05T00:00:00Z', endedAt: '2026-11-05T00:40:00Z', durationSec: 2400 },
  ],
});

vi.mock('../../../../platform/api', () => ({
  api: {
    admin: {
      overview: vi.fn(async () => sampleOverview()),
      dailyStats: vi.fn(async () => [{
        day: '2026-11-04', dau: 6, newUsers: 1, newAccounts: 0, sessions: 9, sessionMinutes: 90,
        medianSessionMinutes: 7, catches: 50, goldIn: 2000, goldOut: 500, actions: 120,
      }]),
      httpMetrics: vi.fn(async (days = 30) => ({
        days,
        scope: 'app_server' as const,
        summary: {
          total: 1000, status426: 2, status429: 15, status5xx: 3,
          rate426: 0.002, rate429: 0.015, rate5xx: 0.003,
        },
        daily: [{
          day: '2026-11-04', total: 1000, status426: 2, status429: 15, status5xx: 3,
          rate426: 0.002, rate429: 0.015, rate5xx: 0.003,
        }],
        byRoute: [],
        rows: [],
      })),
      chatReports: vi.fn(async () => []),
      restrict: vi.fn(async (_uid: string, restricted: boolean) => ({ restricted })),
    },
  },
}));

// 시계는 Date만 고정한다 — 조회의 비동기 흐름은 그대로 흐른다. 2026-11-05 12:00 KST
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-05T03:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); cleanup(); vi.clearAllMocks(); });

// 지표 타일과 큐는 이름이 겹칠 수 있어, 타일은 .pf-admin-kpi-card 또는 .pf-notch 하나로 고른다
const tile = (label: string) => screen.getAllByText(label)
  .map(el => (el.closest('.pf-admin-kpi-card') ?? el.closest('.pf-notch')) as HTMLElement | null)
  .find((el): el is HTMLElement => el !== null)!;

function show(access: 'granted' | 'local', role: AdminRole = 'admin', viewMode: 'summary' | 'detail' = 'detail') {
  render(
    <QueryProvider>
      <AdminAuthCtx.Provider value={{ access, uid: access === 'granted' ? 'admin' : null, role, canViewEmail: role === 'admin', showStaffBadge: false, setStaffBadge: async () => {} }}>
        <AdminViewModeCtx.Provider value={{ viewMode, setViewMode: () => {} }}>
          <OverviewTab />
        </AdminViewModeCtx.Provider>
      </AdminAuthCtx.Provider>
    </QueryProvider>,
  );
}

describe('개요 탭', () => {
  it('지표 줄·일별 집계 차트·최근 이벤트 피드·위험 신호를 채운다', async () => {
    show('granted');
    expect(await screen.findByText('낚시')).toBeInTheDocument(); // 피드의 유형 이름(catch)
    await waitFor(() => expect(within(tile('지금 접속')).getByText('4')).toBeInTheDocument());
    expect(within(tile('오늘 DAU')).getByText('1')).toBeInTheDocument();
    expect(within(tile('이상 경보')).getByText('20')).toBeInTheDocument();
    expect(within(tile('미처리 신고')).getByText('0')).toBeInTheDocument();
    expect(within(tile('WAU')).getByText('2')).toBeInTheDocument();
    expect(within(tile('MAU')).getByText('3')).toBeInTheDocument();
    expect(within(tile('MAU')).getByText(/등록 3명/)).toBeInTheDocument();
    expect(within(tile('D1 리텐션')).getByText('50%')).toBeInTheDocument();
    expect(within(tile('D1 리텐션')).getByText('2026-11-03 가입 4명')).toBeInTheDocument();
    expect(within(tile('D7 리텐션')).getByText('--')).toBeInTheDocument();

    // 어제 집계는 막대로, 오늘(미집계)은 빈 칸으로 그린다
    const dau = screen.getByRole('img', { name: '최근 30일 일별 활성 사람 수' });
    await waitFor(() => expect(dau.querySelector('[data-label="11-04: 6"]')).not.toBeNull());
    expect(dau.querySelector('[data-label="11-05: 미집계"]')).not.toBeNull();
    expect(screen.getByRole('img', { name: '최근 30일 일별 평균 세션 길이(분)' })
      .querySelector('[data-label="11-04: 10분"]')).not.toBeNull();
    expect(screen.getByText(/최근 30일 중 1일이 집계되어 있어요/)).toBeInTheDocument();
    expect(vi.mocked(api.admin.overview)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.admin.overview)).toHaveBeenCalledWith(30);
    expect(vi.mocked(api.admin.dailyStats)).not.toHaveBeenCalled();

    // 즉시 처리 큐 — 제재 1명, 연타 1명, HTTP 경보 18
    const queue = screen.getByRole('heading', { name: /즉시 처리 큐/ }).closest('section')!;
    expect(within(queue).getByText('제재 1명')).toBeInTheDocument();
    expect(within(queue).getByText('연타 1명')).toBeInTheDocument();
    expect(within(queue).getByText('HTTP 경보 18')).toBeInTheDocument();

    // 앱 서버 HTTP 오류율·429 요약
    expect(vi.mocked(api.admin.httpMetrics)).toHaveBeenCalledWith(30);
    expect(within(tile('앱 서버 총 요청')).getByText('1,000')).toBeInTheDocument();
    expect(within(tile('5xx 서버 오류')).getByText('0.3%')).toBeInTheDocument();
    expect(within(tile('429 레이트리밋')).getByText('1.5%')).toBeInTheDocument();
    expect(within(tile('426 구버전 거부')).getByText('0.2%')).toBeInTheDocument();
    expect(screen.getByText(/ingress-nginx/)).toBeInTheDocument();
  });

  it('기간 전환은 그 기간의 일별 집계와 HTTP 지표를 다시 읽는다', async () => {
    show('granted');
    await screen.findByText('낚시');
    fireEvent.click(screen.getByRole('button', { name: '7일' }));
    await waitFor(() => expect(vi.mocked(api.admin.dailyStats)).toHaveBeenCalledWith('2026-10-30', '2026-11-05'));
    await waitFor(() => expect(vi.mocked(api.admin.httpMetrics)).toHaveBeenCalledWith(7));
    expect(screen.getByRole('img', { name: '최근 7일 일별 활성 사람 수' })).toBeInTheDocument();
  });

  it('권한이 없으면 조회하지 않고 빈 골격과 안내를 그린다', () => {
    show('local');
    expect(within(tile('오늘 DAU')).getByText('--')).toBeInTheDocument();
    expect(within(tile('지금 접속')).getByText('--')).toBeInTheDocument();
    expect(within(tile('앱 서버 총 요청')).getByText('--')).toBeInTheDocument();
    expect(within(tile('5xx 서버 오류')).getByText('--')).toBeInTheDocument();
    expect(within(tile('429 레이트리밋')).getByText('--')).toBeInTheDocument();
    expect(within(tile('426 구버전 거부')).getByText('--')).toBeInTheDocument();
    expect(screen.getAllByText('운영 DB에 연결하면 채워져요.').length).toBeGreaterThan(0);
    expect(vi.mocked(api.admin.overview)).not.toHaveBeenCalled();
    expect(vi.mocked(api.admin.httpMetrics)).not.toHaveBeenCalled();
  });

  it('즉시 처리 큐의 제재 해제는 확인 창을 거친 뒤에만 실행한다', async () => {
    vi.mocked(api.admin.chatReports).mockResolvedValueOnce([{
      id: 1, user_id: 'u2', message_id: 11, target_id: 'u1', created_at: '2026-11-05T02:30:00Z',
      lines: [{ id: 11, uid: 'u1', nick: '어부', text: '신고된 말', at: '2026-11-05T02:30:00.000Z' }],
    }]);
    show('granted', 'admin', 'summary');

    const queue = (await screen.findByRole('heading', { name: /즉시 처리 큐/ })).closest('section')!;
    fireEvent.click(await within(queue).findByRole('button', { name: '제재 해제' }));
    const dialog = await screen.findByRole('dialog', { name: '제재 해제' });
    expect(vi.mocked(api.admin.restrict)).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: '해제하기' }));
    await waitFor(() => expect(vi.mocked(api.admin.restrict)).toHaveBeenCalledWith('u1', false));
  });

  it('maintainer 역할에서 명부 시각·수치가 null이어도 userAggregates로 DAU·WAU·MAU·신규·등록 수를 표시한다', async () => {
    vi.mocked(api.admin.overview).mockResolvedValueOnce({
      ...sampleOverview(),
      users: [
        {
          user_id: 'op-1', opHandle: 'op-1', email: null, nickname: '어부', is_anonymous: false,
          signed_up_at: null, last_sign_in_at: null, gold: null, fame: null, boat: null, rod: null,
          location_kind: null, location_id: null, visited: [], restricted: false,
          save_version: null, last_action_at: null, last_session_at: null, total_session_sec: 0,
        },
      ],
      userAggregates: {
        totalUsers: 50,
        activePlayers: 32,
        asOf: '2026-11-05T03:00:00Z',
        activeUsers: { today: 8, week: 19, month: 29 },
        newToday: { users: 4, accounts: 2 },
        gold: { count: 32, sum: 10000, median: 200, p75: 500, max: 3000 },
        progression: {
          boats: [], rods: [], regionReach: [], zoneUnlocks: [],
          fameGateStalled: { total: 0, byNextTier: [] },
        },
      },
    } as never);

    show('granted', 'maintainer');
    await waitFor(() => expect(within(tile('오늘 DAU')).getByText('8')).toBeInTheDocument());
    expect(within(tile('WAU')).getByText('19')).toBeInTheDocument();
    expect(within(tile('MAU')).getByText('29')).toBeInTheDocument();
    expect(within(tile('MAU')).getByText(/등록 50명/)).toBeInTheDocument();
  });

  it('요약 보기(기본)에서는 4 KPI 카드와 즉시 처리 큐·핵심 추이 2열만 표시한다', async () => {
    show('granted', 'admin', 'summary');
    await waitFor(() => expect(within(tile('오늘 DAU')).getByText('1')).toBeInTheDocument());
    expect(screen.queryByText('WAU')).toBeNull();
    expect(screen.queryByText('MAU')).toBeNull();
    expect(screen.queryByRole('heading', { name: '최근 이벤트 피드' })).toBeNull();
    expect(screen.getByRole('heading', { name: /즉시 처리 큐/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /핵심 추이/ })).toBeInTheDocument();
  });
});

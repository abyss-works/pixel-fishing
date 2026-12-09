// 게임 화면 패널 초기화 — 거점을 떠날 때 업적 모달을 포함한 열린 패널을 모두 닫는다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { COOKING_UNLOCK_BOAT } from '../../../game/content/cooking';
import { bountyById } from '../../../game/content/bounties';
import type { BountySnapshot } from '../../../features/bounty/model/types';
import { api } from '../../../platform/api';
import { newState } from '../../../game/rules/logic';
import { TUTORIAL_IDS } from '../../../game/content/tutorials';
import { markPromptsAnswered, resetAnnouncements, setLastSeenVersion } from '../../../platform/adapters/announcements';
import { APP_VERSION } from '../../../version';
import { resetWhatsNewSession } from '../../../features/announcements/service/whatsNew';
import { resetTutorialSession } from '../../../features/tutorial/service/tutorial';
import { resetFortuneModalSession } from '../../../features/fortune/service/fortuneModal';
import { resetCanvasCover } from '../../layouts/game-stage/canvasCover';
import type { NoticeItem } from '../../../game/rules/live';
import type { EventsSnapshot } from '../../../platform/api';
import { boardingOf, resumePoint, schoolsOf } from '../../../game/world';
import { resetKeyScopes } from '../../ui/hotkeys';
import { resetOpenWindows } from '../../ui/openWindows';
import { resetMinimapVisible } from '../../../features/display/service/minimapVisible';
import GameView from './GameView';

const noticeMock = vi.hoisted(() => ({
  activeNotices: [] as NoticeItem[],
  endedNotices: [] as NoticeItem[],
  stackNotices: [] as NoticeItem[],
  dismissNotice: vi.fn(),
}));
const eventMock = vi.hoisted(() => ({
  snap: null as EventsSnapshot | null,
  players: [] as Array<{ uid: string; nick: string; boat: number; fame: number; look: { outfit: string; hat: string | null } }>,
  reveal: vi.fn(),
  loginNoticed: false,
}));

const bountyMock = vi.hoisted(() => ({
  snap: null as BountySnapshot | null,
}));

const fieldMock = vi.hoisted(() => ({
  onLeaveEventZone: undefined as (() => void) | undefined,
  playerPosRef: undefined as { current: { x: number; y: number } | null } | undefined,
}));

vi.mock('../../../features/live/service/useNotices', () => ({
  useNotices: () => noticeMock,
}));
vi.mock('../../../features/events/service/useEvents', async importOriginal => {
  const mod = await importOriginal<typeof import('../../../features/events/service/useEvents')>();
  const { selectUnrevealedEventIds } = await import('../../../features/events/model/events');
  return {
    ...mod,
    useEvents: () => ({
      snap: eventMock.snap,
      loaded: true,
      failed: false,
      offline: eventMock.snap === null,
      reveal: eventMock.reveal,
      takeLoginNotice: (accountState: 'account' | 'guest' | 'unverified') => {
        if (accountState !== 'account' || !eventMock.snap || eventMock.loginNoticed) return 0;
        eventMock.loginNoticed = true;
        return selectUnrevealedEventIds(eventMock.snap, accountState).length;
      },
      refresh: vi.fn(),
    }),
  };
});
vi.mock('../../../features/live/service/useLive', async importOriginal => {
  const mod = await importOriginal<typeof import('../../../features/live/service/useLive')>();
  return {
    ...mod,
    usePlayersIn: () => eventMock.players,
  };
});
vi.mock('../../../features/bounty/service/useBounty', () => ({
  useBounty: () => ({ snap: bountyMock.snap, loaded: true, failed: false, offline: bountyMock.snap === null, refresh: vi.fn() }),
}));
vi.mock('../../layouts/game-stage/Field', () => ({
  default: (props: { onLeaveEventZone?: () => void; playerPosRef?: { current: { x: number; y: number } | null } }) => {
    fieldMock.onLeaveEventZone = props.onLeaveEventZone;
    fieldMock.playerPosRef = props.playerPosRef;
    return null;
  },
}));

const originalConfigured = api.auth.isConfigured;
const originalMatchMedia = window.matchMedia;
const originalContext = HTMLCanvasElement.prototype.getContext;

function fakeContext(): CanvasRenderingContext2D {
  const target = function () {};
  const ctx: unknown = new Proxy(target, {
    get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : ctx),
    set: () => true,
    apply: () => ctx,
  });
  return ctx as CanvasRenderingContext2D;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetCanvasCover();
  resetWhatsNewSession();
  resetTutorialSession();
  resetFortuneModalSession();
  resetAnnouncements();
  setLastSeenVersion(APP_VERSION);
  markPromptsAnswered(['fish-art']);
  resetKeyScopes();
  resetOpenWindows();
  resetMinimapVisible();
  noticeMock.activeNotices = [];
  noticeMock.endedNotices = [];
  noticeMock.stackNotices = [];
  noticeMock.dismissNotice.mockReset();
  eventMock.snap = null;
  eventMock.players = [];
  eventMock.reveal.mockReset();
  eventMock.loginNoticed = false;
  bountyMock.snap = null;
  fieldMock.onLeaveEventZone = undefined;
  fieldMock.playerPosRef = undefined;
  api.auth.isConfigured = false;
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  HTMLCanvasElement.prototype.getContext = (() => fakeContext()) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

afterEach(() => {
  cleanup();
  api.auth.isConfigured = originalConfigured;
  window.matchMedia = originalMatchMedia;
  HTMLCanvasElement.prototype.getContext = originalContext;
});

describe('GameView 패널 초기화', () => {
  it('거점을 떠나면 열려 있던 업적 모달을 닫는다', () => {
    const onScene = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={onScene}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^메뉴 열기/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^업적/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '업적' })).toBeInTheDocument();

    fireEvent.click(document.querySelector('[data-facility="exit"]')!);
    expect(onScene).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('메뉴 줄의 운세를 누르면 스테이지 안에 운세 달력 창이 열리고 거점을 떠나면 닫힌다', () => {
    const onScene = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={onScene}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^메뉴 열기/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^운세/ }));
    const dialog = screen.getByRole('dialog');
    expect(document.querySelector('[data-game-stage]')!).toContainElement(dialog);
    expect(screen.getByRole('heading', { name: '운세' })).toBeInTheDocument();

    fireEvent.click(document.querySelector('[data-facility="exit"]')!);
    expect(onScene).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('FloatingToastLayer는 GameStageLayout([data-game-stage]) 안에 놓이고 닫기 버튼이 동작한다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onDismissToast = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={() => {}}
          onPlace={() => {}}
          log={[]}
          toasts={[{ id: 99, text: '골드가 모자라요.', tone: 'danger' }]}
          onDismissToast={onDismissToast}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    const stage = document.querySelector('[data-game-stage]')!;
    const toastStatus = screen.getAllByRole('status').find(el => el.textContent?.includes('골드가 모자라요.'))!;
    expect(stage.contains(toastStatus)).toBe(true);
    expect(toastStatus.parentElement?.className).toContain('absolute');
    expect(toastStatus.parentElement?.className).toContain('z-(--z-toast)');
    expect(toastStatus.parentElement?.className).toContain('pointer-events-none');

    fireEvent.click(screen.getByRole('button', { name: '알림 닫기' }));
    expect(onDismissToast).toHaveBeenCalledWith(99);
  });

  it('HUD 효과 칩을 누르면 적용 중인 효과 창이 열리고 전체 보너스 보기·가방 열기로 바로 이동한다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), boat: COOKING_UNLOCK_BOAT, tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={() => {}}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^적용 중인 효과\. 도시락 없음/ }));
    expect(screen.getByRole('dialog', { name: '적용 중인 효과' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '전체 보너스 보기' }));
    expect(screen.queryByRole('dialog', { name: '적용 중인 효과' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '보너스' }).className).toContain('active');
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));

    fireEvent.click(screen.getByRole('button', { name: /^적용 중인 효과\. 도시락 없음/ }));
    fireEvent.click(screen.getByRole('button', { name: '가방 열기' }));
    expect(screen.queryByRole('dialog', { name: '적용 중인 효과' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '아이템' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('메시지 창 공지 띠는 별도 공지 버튼 없이 띠 전체가 단일 버튼이며 누르면 현재·지난 공지 탭이 있는 공지사항 창을 연다', () => {
    noticeMock.activeNotices = [
      {
        id: 1,
        title: '정기 등대 점검 안내',
        body: '등대 점검 본문입니다.',
        startsAt: '2026-11-26T01:00:00.000Z',
        endsAt: '2026-11-26T04:00:00.000Z',
        createdAt: '2026-11-26T00:00:00.000Z',
      },
    ];
    noticeMock.endedNotices = [
      {
        id: 2,
        title: '지난 항구 보수 안내',
        body: '지난 본문입니다.',
        startsAt: '2026-11-25T01:00:00.000Z',
        endsAt: '2026-11-25T03:00:00.000Z',
        createdAt: '2026-11-25T00:00:00.000Z',
      },
    ];

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'region', id: 'world' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={() => {}}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    const stripBtn = screen.getByRole('button', { name: '공지사항 열기' });
    expect(stripBtn).toHaveTextContent('공지');
    expect(stripBtn).toHaveTextContent('정기 등대 점검 안내');
    expect(stripBtn.querySelector('[data-glyph="megaphone"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: '공지' })).not.toBeInTheDocument();

    fireEvent.mouseEnter(stripBtn);
    expect(screen.getByRole('tooltip')).toHaveTextContent('누르면 공지사항 창이 열려요.');
    fireEvent.mouseLeave(stripBtn);

    fireEvent.click(screen.getByText('정기 등대 점검 안내'));
    const dialog = screen.getByRole('dialog', { name: '공지사항' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /현재 공지/ })).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: /지난 공지/ })).toHaveTextContent('1');
  });

  it('HUD 이벤트 버튼은 항상 보이며, 정식 계정의 미수령·정산 보상에서만 알림 점을 켠다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderView = (account: string | null) =>
      render(
        <QueryClientProvider client={client}>
          <GameView
            game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
            scene={{ kind: 'base', id: 'home' }}
            entryPos={null}
            placeSeq={0}
            dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
            setToast={() => {}}
            onScene={() => {}}
            onPlace={() => {}}
            log={[]}
            syncLabel={null}
            syncState="off"
            guestProgress="nothing"
            account={account}
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

    renderView('dev@localhost');
    const idleBtn = screen.getByRole('button', { name: '이벤트' });
    expect(idleBtn).toBeInTheDocument();
    expect(idleBtn.querySelector('[data-mark="gold"]')).toBeNull();
    cleanup();

    eventMock.snap = {
      now: '2026-12-01T12:00:00.000Z',
      events: [{
        id: 'ev-champ',
        kind: 'championship',
        title: '강태공 선수권 대회',
        description: '분지 호수 대회',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-11T12:00:00.000Z',
        active: true,
        config: {},
      }],
      trioById: {},
      championshipById: {
        'ev-champ': {
          eventId: 'ev-champ',
          score: 100,
          bestFishId: null,
          bestFishScore: 0,
          catches: 1,
          dex: {},
          hatsGranted: [],
          pendingGold: 500,
          pendingFame: 4,
          rank: 1,
          participantCount: 1,
          top: [],
        },
      },
      drawById: {},
      eventDex: { counts: {}, appearances: {} },
    };

    // 게스트는 활성 이벤트 버튼을 보지만 알림 점은 끄고, 클릭 시 계정 연결 안내를 본다
    api.auth.isConfigured = true;
    renderView(null);
    const guestBtn = screen.getByRole('button', { name: '이벤트' });
    expect(guestBtn.querySelector('[data-mark="gold"]')).toBeNull();
    fireEvent.click(guestBtn);
    expect(screen.getByRole('dialog', { name: '이벤트' })).toBeInTheDocument();
    expect(screen.getByText('계정 연결 필요')).toBeInTheDocument();
    cleanup();

    // 정식 계정은 정산 가능한 보상이 있으면 금색 알림 점을 켠다
    renderView('dev@localhost');
    const accountBtn = screen.getByRole('button', { name: '이벤트' });
    expect(accountBtn.querySelector('[data-mark="gold"]')).not.toBeNull();
  });

  it('미개봉 종료 이벤트 결과가 있으면 접속 1회 토스트와 받을 보상 카드 줄을 띄우고 클릭 시 첫 미개봉 결과 오버레이로 바로 진입한다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const setToast = vi.fn();
    eventMock.snap = {
      now: '2026-12-08T12:00:00.000Z',
      events: [
        {
          id: 'ev-trio-ended',
          kind: 'trio',
          title: '삼총사를 낚아라',
          description: '종료된 삼총사',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: '2026-12-07T12:00:00.000Z',
          active: false,
          config: {},
        },
        {
          id: 'ev-champ-ended',
          kind: 'championship',
          title: '강태공 선수권 대회',
          description: '종료된 선수권',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: '2026-12-07T12:00:00.000Z',
          active: false,
          config: {},
        },
        {
          id: 'ev-draw-ended',
          kind: 'draw',
          title: '천하제일 행운왕',
          description: '종료된 행운왕',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: '2026-12-07T12:00:00.000Z',
          active: false,
          config: {},
        },
      ],
      trioById: {
        'ev-trio-ended': {
          eventId: 'ev-trio-ended',
          slots: [{ fishId: 'salmon', form: 'normal', completed: true, completedAt: '2026-12-05T00:00:00.000Z' }],
          completedAt: '2026-12-05T00:00:00.000Z',
          claimedAt: null,
          won: false,
          myDrawReward: null,
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      championshipById: {
        'ev-champ-ended': {
          eventId: 'ev-champ-ended',
          score: 300,
          bestFishId: null,
          bestFishScore: 0,
          catches: 3,
          dex: {},
          hatsGranted: [],
          pendingGold: 900,
          pendingFame: 4,
          rank: 2,
          participantCount: 10,
          top: [],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      drawById: {
        'ev-draw-ended': {
          eventId: 'ev-draw-ended',
          totalScore: 486,
          attendedDays: 5,
          days: [],
          rank: 1,
          tieCount: 2,
          top: [
            { rank: 1, userId: 'u1', nickname: '테스터', score: 486, me: true },
            { rank: 1, userId: 'u2', nickname: '동점자', score: 486, me: false },
          ],
          won: false,
          myDrawReward: null,
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      eventDex: { counts: {}, appearances: {} },
    };

    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={setToast}
          onScene={() => {}}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="on"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    expect(setToast).toHaveBeenCalledWith('확인할 종료 이벤트 결과 2건이 도착했어요.', 'gold');
    const rewardBtn = screen.getByRole('button', { name: '이벤트 결과 2건, 이벤트 창 열기' });
    fireEvent.click(rewardBtn);
    expect(screen.getByRole('dialog', { name: '삼총사를 낚아라 결과' })).toBeInTheDocument();
    expect(screen.getByText('내 결과에 입질이 왔어요.')).toBeInTheDocument();
  });

  it('미개봉 결과가 0건이고 종료 선수권 미정산 저금통이 남아 있으면 선수권 정산 줄이 정산 탭으로 바로 연다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    eventMock.snap = {
      now: '2026-12-08T12:00:00.000Z',
      events: [{
        id: 'ev-champ-ended',
        kind: 'championship',
        title: '강태공 선수권 대회',
        description: '종료된 선수권',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-07T12:00:00.000Z',
        active: false,
        config: {},
      }],
      trioById: {},
      championshipById: {
        'ev-champ-ended': {
          eventId: 'ev-champ-ended',
          score: 300,
          bestFishId: null,
          bestFishScore: 0,
          catches: 3,
          dex: {},
          hatsGranted: [],
          pendingGold: 900,
          pendingFame: 4,
          rank: 2,
          participantCount: 10,
          top: [],
          resultReady: true,
          canReveal: false,
          reveal: { outcome: 'ranked', rank: 2, reward: null, mailId: null, revealedAt: '2026-12-08T00:00:00.000Z' },
        },
      },
      drawById: {},
      eventDex: { counts: {}, appearances: {} },
    };

    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={() => {}}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="on"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    const settleBtn = screen.getByRole('button', { name: '선수권 정산, 이벤트 창 열기' });
    fireEvent.click(settleBtn);
    expect(screen.getByText('미정산 보상')).toBeInTheDocument();
  });

  it('진행 중 이벤트가 없거나 종료·예정 이벤트만 있어도 상단 이벤트 버튼이 계속 보인다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderView = () =>
      render(
        <QueryClientProvider client={client}>
          <GameView
            game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
            scene={{ kind: 'base', id: 'home' }}
            entryPos={null}
            placeSeq={0}
            dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
            setToast={() => {}}
            onScene={() => {}}
            onPlace={() => {}}
            log={[]}
            syncLabel={null}
            syncState="off"
            guestProgress="nothing"
            account="dev@localhost"
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

    eventMock.snap = {
      now: '2026-12-01T12:00:00.000Z',
      events: [
        {
          id: 'ev-upcoming',
          kind: 'trio',
          title: '다가오는 대회',
          description: '',
          startsAt: '2026-12-02T00:00:00.000Z',
          endsAt: '2026-12-05T00:00:00.000Z',
          active: true,
          config: {},
        },
        {
          id: 'ev-ended',
          kind: 'draw',
          title: '이미 끝난 행사',
          description: '',
          startsAt: '2026-11-20T00:00:00.000Z',
          endsAt: '2026-12-01T12:00:00.000Z',
          active: true,
          config: {},
        },
      ],
      trioById: {},
      championshipById: {},
      drawById: {},
      eventDex: { counts: {}, appearances: {} },
    };

    renderView();
    expect(screen.getByRole('button', { name: '이벤트' })).toBeInTheDocument();
    cleanup();

    eventMock.snap = {
      ...eventMock.snap,
      events: [],
    };
    renderView();
    expect(screen.getByRole('button', { name: '이벤트' })).toBeInTheDocument();
    cleanup();

    eventMock.snap = {
      ...eventMock.snap,
      events: [
        ...eventMock.snap.events,
        {
          id: 'ev-live',
          kind: 'championship',
          title: '강태공 선수권 대회',
          description: '분지 호수 대회',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: '2026-12-11T12:00:00.000Z',
          active: true,
          config: {},
        },
      ],
    };

    renderView();
    expect(screen.getByRole('button', { name: '이벤트' })).toBeInTheDocument();
  });

  it('championship 구역에서는 바다 튜토리얼 없이 PresenceChip으로 접속 인원을 표시한다', () => {
    eventMock.players = [
      { uid: 'p2', nick: '선원2', boat: 1, fame: 10, look: { outfit: 'fisher', hat: null } },
    ];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [], location: { kind: 'region', id: 'championship' } }}
          scene={{ kind: 'region', id: 'championship' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={() => {}}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="on"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('button', { name: '이 바다의 플레이어 1명, 목록 열기' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '바다 항해 안내' })).not.toBeInTheDocument();
  });

  it('의뢰 창에서 의뢰 포기를 누르면 스테이지 확인 창을 거쳐 abandonQuest를 보낸다', async () => {
    const quest = bountyById('pacific-easy-common')!;
    bountyMock.snap = {
      clearsToday: { general: 0, named: 0 },
      progress: [{ questId: quest.id, progress: 1 }],
      tickets: [],
    };
    const dispatch = vi.fn(() => ({ status: 'ok' as const, state: newState(), result: { type: 'none' as const } }));
    const setToast = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={dispatch}
          setToast={setToast}
          onScene={() => {}}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^메뉴 열기/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^의뢰/ }));
    const parentModal = screen.getByRole('dialog', { name: '의뢰' });
    expect(parentModal).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '의뢰 포기' }));
    const confirmDialog = await screen.findByRole('dialog', { name: '의뢰 포기' });
    expect(parentModal).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    expect(parentModal.compareDocumentPosition(confirmDialog) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(document.querySelector('[data-game-stage]')!).toContainElement(confirmDialog);

    fireEvent.click(screen.getByRole('button', { name: '포기' }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({ type: 'abandonQuest', questId: quest.id }));
    expect(setToast).toHaveBeenCalledWith('의뢰를 포기했어요.');
  });

  it('거점에서는 열린 창이나 메뉴가 없을 때 Esc로 마을이나 바다로 나가고, 열려 있으면 위에서부터 차례로 닫는다', () => {
    const onScene = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'home' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={onScene}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    // 1) 업적 모달 + 게임 메뉴를 연 상태에서 Esc 연타(repeat)는 무시된다
    fireEvent.click(screen.getByRole('button', { name: /^메뉴 열기/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^업적/ }));
    expect(screen.getByRole('dialog', { name: '업적' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^메뉴 열기/ }));
    expect(screen.getAllByRole('menuitem').length).toBeGreaterThan(0);

    fireEvent.keyDown(document, { key: 'Escape', repeat: true });
    expect(screen.getAllByRole('menuitem').length).toBeGreaterThan(0);
    expect(screen.getByRole('dialog', { name: '업적' })).toBeInTheDocument();
    expect(onScene).not.toHaveBeenCalled();

    // 2) 첫 번째 Esc -> 위층 게임 메뉴만 닫힌다
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '업적' })).toBeInTheDocument();
    expect(onScene).not.toHaveBeenCalled();

    // 3) 두 번째 Esc -> 업적 모달이 닫힌다
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '업적' })).not.toBeInTheDocument();
    expect(onScene).not.toHaveBeenCalled();

    // 4) 세 번째 Esc -> 열린 창이 없으면 집에서 마을로 나간다
    fireEvent.keyDown(document, { key: 'Escape' });
    const expected = boardingOf('home');
    expect(onScene).toHaveBeenCalledWith({ kind: 'region', id: expected.region }, expected.msg, expected.at, undefined);
  });

  it('항구 거점에서는 열린 창이 없을 때 Esc로 바다로 나간다', () => {
    const onScene = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), boat: 1, tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'base', id: 'harbor' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={onScene}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    const expected = boardingOf('harbor');
    expect(onScene).toHaveBeenCalledWith({ kind: 'region', id: expected.region }, expected.msg, expected.at, undefined);
  });

  it('바다(region) 화면에서는 열린 창이 없을 때 Esc를 눌러도 장면 이동이 일어나지 않는다', () => {
    const onScene = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GameView
          game={{ ...newState(), tutorials: [...TUTORIAL_IDS] }}
          scene={{ kind: 'region', id: 'village' }}
          entryPos={null}
          placeSeq={0}
          dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
          setToast={() => {}}
          onScene={onScene}
          onPlace={() => {}}
          log={[]}
          syncLabel={null}
          syncState="off"
          guestProgress="nothing"
          account="dev@localhost"
          accountChecked={true}
          accountFailed={false}
          uid="u1"
          nickname="테스터"
          onRename={async () => null}
          onAuthChanged={async () => {}}
          onResync={async () => {}}
        />
      </QueryClientProvider>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onScene).not.toHaveBeenCalled();
  });
});

describe('GameView 이벤트 구역 전환 및 미니맵 지도 차단', () => {
  it('championship 구역에서는 미니맵을 클릭해도 세계지도가 열리지 않고, 일반 구역에서는 열린다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderAt = (scene: { kind: 'region'; id: 'championship' | 'village' }) =>
      render(
        <QueryClientProvider client={client}>
          <GameView
            game={{ ...newState(), tutorials: [...TUTORIAL_IDS], location: scene }}
            scene={scene}
            entryPos={null}
            placeSeq={0}
            dispatch={() => ({ status: 'ok', state: newState(), result: { type: 'none' } })}
            setToast={() => {}}
            onScene={() => {}}
            onPlace={() => {}}
            log={[]}
            syncLabel={null}
            syncState="on"
            guestProgress="nothing"
            account="dev@localhost"
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

    renderAt({ kind: 'region', id: 'championship' });
    const champMinimap = screen.getByLabelText('미니맵');
    expect(champMinimap.className).not.toContain('cursor-pointer');
    fireEvent.click(champMinimap);
    expect(screen.queryByRole('dialog', { name: '세계지도' })).toBeNull();
    cleanup();

    renderAt({ kind: 'region', id: 'village' });
    const villageMinimap = screen.getByLabelText('미니맵');
    expect(villageMinimap.className).toContain('cursor-pointer');
    fireEvent.click(villageMinimap);
    expect(screen.getByRole('dialog', { name: '세계지도' })).toBeInTheDocument();
  });

  it('이벤트 창 입장하기·나가기 시 창을 닫고 EventZoneVeil 암전 단계에서 전환과 도착 토스트를 실행한다', async () => {
    vi.useFakeTimers();
    try {
      const baseGame = { ...newState(), boat: 1, tutorials: [...TUTORIAL_IDS] };
      eventMock.snap = {
        now: '2026-12-01T12:00:00.000Z',
        events: [{
          id: 'ev-champ',
          kind: 'championship',
          title: '강태공 선수권 대회',
          description: '분지 호수 대회',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: '2026-12-11T12:00:00.000Z',
          active: true,
          config: {},
        }],
        trioById: {},
        championshipById: {
          'ev-champ': {
            eventId: 'ev-champ',
            score: 0,
            bestFishId: null,
            bestFishScore: 0,
            catches: 0,
            dex: {},
            hatsGranted: [],
            pendingGold: 0,
            pendingFame: 0,
            rank: null,
            participantCount: 0,
            top: [],
          },
        },
        drawById: {},
        eventDex: { counts: {}, appearances: {} },
      };
      const dispatch = vi.fn(async (action: { type: string }) => {
        if (action.type === 'enterEventZone') {
          return {
            status: 'ok' as const,
            state: { ...baseGame, location: { kind: 'region' as const, id: 'championship' as const } },
            result: { type: 'none' as const },
          };
        }
        return {
          status: 'ok' as const,
          state: { ...baseGame, location: { kind: 'base' as const, id: 'harbor' as const } },
          result: { type: 'none' as const },
        };
      });
      const onPlace = vi.fn();
      const setToast = vi.fn();
      const onScene = vi.fn();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      const { rerender } = render(
        <QueryClientProvider client={client}>
          <GameView
            game={baseGame}
            scene={{ kind: 'base', id: 'home' }}
            entryPos={null}
            placeSeq={0}
            dispatch={dispatch}
            setToast={setToast}
            onScene={onScene}
            onPlace={onPlace}
            log={[]}
            syncLabel={null}
            syncState="on"
            guestProgress="nothing"
            account="dev@localhost"
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

      // 입장하기 클릭 -> 이벤트 창이 즉시 닫히고 EventZoneVeil이 뜨며, 암전 전에는 dispatch가 불리지 않는다
      fireEvent.click(screen.getByRole('button', { name: '이벤트' }));
      fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
      fireEvent.click(screen.getByRole('button', { name: '입장하기' }));

      expect(screen.queryByRole('dialog', { name: '이벤트' })).toBeNull();
      expect(screen.getByText('강태공 분지 호수로 이동하고 있어요.')).toBeInTheDocument();
      expect(dispatch).not.toHaveBeenCalled();
      expect(document.querySelector('[data-facility="exit"]')).toBeDisabled();
      // 전환 중 Esc는 거점 탈출을 일으키지 않는다
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onScene).not.toHaveBeenCalled();

      // 암전 도달 -> 서버 액션 확정 + championship 이동 + 도착 토스트
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
      expect(dispatch).toHaveBeenCalledWith({ type: 'enterEventZone', eventId: 'ev-champ' });
      expect(onPlace).toHaveBeenCalledWith({ kind: 'region', id: 'championship' }, expect.any(Object));
      expect(setToast).toHaveBeenCalledWith('강태공 분지 호수에 도착했어요.');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.queryByText('강태공 분지 호수로 이동하고 있어요.')).toBeNull();

      // 퇴장하기
      rerender(
        <QueryClientProvider client={client}>
          <GameView
            game={{ ...baseGame, location: { kind: 'region', id: 'championship' } }}
            scene={{ kind: 'region', id: 'championship' }}
            entryPos={null}
            placeSeq={0}
            dispatch={dispatch}
            setToast={setToast}
            onScene={onScene}
            onPlace={onPlace}
            log={[]}
            syncLabel={null}
            syncState="on"
            guestProgress="nothing"
            account="dev@localhost"
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: '이벤트' }));
      fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
      fireEvent.click(screen.getByRole('button', { name: '나가기' }));

      expect(screen.queryByRole('dialog', { name: '이벤트' })).toBeNull();
      expect(screen.getByText('원래 있던 곳으로 돌아가고 있어요.')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
      expect(dispatch).toHaveBeenCalledWith({ type: 'leaveEventZone' });
      expect(onPlace).toHaveBeenCalledWith({ kind: 'base', id: 'harbor' });
      expect(setToast).toHaveBeenCalledWith('부산항에 도착했어요.');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.queryByText('원래 있던 곳으로 돌아가고 있어요.')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Field의 onLeaveEventZone 콜백이 호출되면 leaveEventZone 전환과 도착 토스트를 실행한다', async () => {
    vi.useFakeTimers();
    try {
      const baseGame = { ...newState(), boat: 1, tutorials: [...TUTORIAL_IDS] };
      const dispatch = vi.fn(async () => ({
        status: 'ok' as const,
        state: { ...baseGame, location: { kind: 'base' as const, id: 'harbor' as const } },
        result: { type: 'none' as const },
      }));
      const onPlace = vi.fn();
      const setToast = vi.fn();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      render(
        <QueryClientProvider client={client}>
          <GameView
            game={{ ...baseGame, location: { kind: 'region', id: 'championship' } }}
            scene={{ kind: 'region', id: 'championship' }}
            entryPos={null}
            placeSeq={0}
            dispatch={dispatch}
            setToast={setToast}
            onScene={() => {}}
            onPlace={onPlace}
            log={[]}
            syncLabel={null}
            syncState="on"
            guestProgress="nothing"
            account="dev@localhost"
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

      expect(fieldMock.onLeaveEventZone).toBeTypeOf('function');
      act(() => {
        fieldMock.onLeaveEventZone?.();
      });

      expect(screen.getByText('원래 있던 곳으로 돌아가고 있어요.')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
      expect(dispatch).toHaveBeenCalledWith({ type: 'leaveEventZone' });
      expect(onPlace).toHaveBeenCalledWith({ kind: 'base', id: 'harbor' });
      expect(setToast).toHaveBeenCalledWith('부산항에 도착했어요.');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.queryByText('원래 있던 곳으로 돌아가고 있어요.')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('이벤트 구역에서 나오면 입장 전 해역 좌표로 돌아온다', async () => {
    vi.useFakeTimers();
    try {
      const school = schoolsOf('world', '2026-12-01')[0];
      const expected = resumePoint('world', { region: 'world', x: school.x, y: school.y });
      expect(expected).not.toBeNull();

      const baseGame = {
        ...newState(),
        boat: 3,
        location: { kind: 'region' as const, id: 'world' as const },
        tutorials: [...TUTORIAL_IDS],
      };
      eventMock.snap = {
        now: '2026-12-01T12:00:00.000Z',
        events: [{
          id: 'ev-champ',
          kind: 'championship',
          title: '강태공 선수권 대회',
          description: '분지 호수 대회',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: '2026-12-11T12:00:00.000Z',
          active: true,
          config: {},
        }],
        trioById: {},
        championshipById: {
          'ev-champ': {
            eventId: 'ev-champ',
            score: 0,
            bestFishId: null,
            bestFishScore: 0,
            catches: 0,
            dex: {},
            hatsGranted: [],
            pendingGold: 0,
            pendingFame: 0,
            rank: null,
            participantCount: 0,
            top: [],
          },
        },
        drawById: {},
        eventDex: { counts: {}, appearances: {} },
      };
      const dispatch = vi.fn(async (action: { type: string }) => {
        if (action.type === 'enterEventZone') {
          return {
            status: 'ok' as const,
            state: {
              ...baseGame,
              location: { kind: 'region' as const, id: 'championship' as const },
              eventReturn: { kind: 'region' as const, id: 'world' as const },
            },
            result: { type: 'none' as const },
          };
        }
        return {
          status: 'ok' as const,
          state: { ...baseGame, eventReturn: null },
          result: { type: 'none' as const },
        };
      });
      const onPlace = vi.fn();
      const setToast = vi.fn();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      const { rerender } = render(
        <QueryClientProvider client={client}>
          <GameView
            game={baseGame}
            scene={{ kind: 'region', id: 'world' }}
            entryPos={null}
            placeSeq={0}
            dispatch={dispatch}
            setToast={setToast}
            onScene={() => {}}
            onPlace={onPlace}
            log={[]}
            syncLabel={null}
            syncState="on"
            guestProgress="nothing"
            account="dev@localhost"
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

      act(() => { if (fieldMock.playerPosRef) fieldMock.playerPosRef.current = { x: school.x, y: school.y }; });

      fireEvent.click(screen.getByRole('button', { name: '이벤트' }));
      fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
      fireEvent.click(screen.getByRole('button', { name: '입장하기' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
      expect(dispatch).toHaveBeenCalledWith({ type: 'enterEventZone', eventId: 'ev-champ' });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });

      rerender(
        <QueryClientProvider client={client}>
          <GameView
            game={{ ...baseGame, location: { kind: 'region', id: 'championship' } }}
            scene={{ kind: 'region', id: 'championship' }}
            entryPos={null}
            placeSeq={0}
            dispatch={dispatch}
            setToast={setToast}
            onScene={() => {}}
            onPlace={onPlace}
            log={[]}
            syncLabel={null}
            syncState="on"
            guestProgress="nothing"
            account="dev@localhost"
            accountChecked={true}
            accountFailed={false}
            uid="u1"
            nickname="테스터"
            onRename={async () => null}
            onAuthChanged={async () => {}}
            onResync={async () => {}}
          />
        </QueryClientProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: '이벤트' }));
      fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
      fireEvent.click(screen.getByRole('button', { name: '나가기' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });

      expect(onPlace).toHaveBeenLastCalledWith({ kind: 'region', id: 'world' }, expected);
      expect(sessionStorage.getItem('pf-event-return:u1')).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    } finally {
      vi.useRealTimers();
    }
  });
});

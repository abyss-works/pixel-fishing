// R1~R3b, R5, R5b, R6~R10, R18, R22~R25 + 관리자 
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import App from './App';
import Field from './presentation/layouts/game-stage/Field';
import Base from './presentation/layouts/game-stage/Base';
import FacilityModal from './presentation/views/overlays/facility/FacilityModal';
import { fmtGold } from './presentation/ui/format';
import { resetBagView } from './presentation/views/game/tabs/bag/bagView';
import { resetCanvasCover } from './presentation/layouts/game-stage/canvasCover';
import { resetTimeOverride } from './features/gameplay/service/timeOverride';
import { resetSchoolDay } from './features/gameplay/service/schoolDay';
import { resetFishArtStyle } from './features/display/service/fishArtStyle';
import { resetToastEnabled } from './features/display/service/toastEnabled';
import { resetAlerts } from './platform/api/attention';
import { resetAlertPrompt } from './features/alerts/service/alertPrompt';
import { resetWhatsNewSession } from './features/announcements/service/whatsNew';
import { resetTutorialSession } from './features/tutorial/service/tutorial';
import { resetFortuneModalSession } from './features/fortune/service/fortuneModal';
import { TUTORIAL_IDS } from './game/content/tutorials';
import { markPromptsAnswered, resetAnnouncements, setLastSeenVersion } from './platform/adapters/announcements';
import { APP_VERSION } from './version';
import { PATCH_NOTES } from './game/content/patchnotes';
import { resetKeyScopes } from './presentation/ui/hotkeys';
import { resetSpotState, setCurrentSpot, setPlayerPos } from './game/world/currentSpot';
import { BIG_CATCH_PERCENTILE, VARIANT_PRICE_MULT, upgradeCost } from './game/rules/balance';
import { WALK_BAG_CAP } from './game/content/boats';
import { ENERGY_ITEM_IDS } from './game/content/cooking';
import { TAB_ORDER } from './presentation/views/game/tabs/tabs';
import { BOATS, FISH, MAX_BOAT, RARITY, COUPONS, newState } from './game/rules/logic';
import type { FishInstance, FormId, FormRecord, GameState } from './game/rules/logic';
import { gameDayOf } from './game/rules/time';
import type { GameAction } from './game/rules/actions';
import { LocalGameGateway } from './platform/adapters/localGameGateway';
import { when } from './platform/api';
import { V_SPAWN, HARBORS, resumePoint, schoolsOf } from './game/world';
import type { Point, RegionId } from './game/world';
import { setSchoolDay } from './features/gameplay/service/schoolDay';
import { setSharedProfileStatus } from './features/gameplay/service/profileStatus';

// 업데이트 소식 창은 현재 버전의 패치노트 항목이 있다고 가정해 검증한다. 실제 노트의 현재 버전 항목에 의존하지 않는다.
// 판매 금액은 어종 데이터에서 유도한다(값이 바뀌어도 기대가 같이 움직인다)
const priceOf = (id: string) => FISH.find(f => f.id === id)!.price;
const CARP = priceOf('carp');
const CRUCIAN = priceOf('crucian');
const sellButton = (count = 0) =>
  screen.getAllByRole('button', { name: count > 0 ? `판매 (${count}마리)` : '판매' })
    .find(b => !b.closest('.pf-tabbar'))!;
const expectSellTotal = (gold: number, count: number) => {
  expect(screen.getByText('받을 골드').nextSibling).toHaveTextContent(`${gold}G`);
  expect(sellButton(count)).toBeInTheDocument();
};

vi.mock('./game/content/patchnotes', async importActual => {
  const actual = await importActual<typeof import('./game/content/patchnotes')>();
  const { APP_VERSION: version } = await import('./version');
  const current = {
    version, date: '2026-01-01', summary: '테스트 요약',
    notes: [{ tag: '기능' as const, text: '테스트용 소식 항목이에요.' }],
  };
  return { ...actual, PATCH_NOTES: [current, ...actual.PATCH_NOTES.filter(n => n.version !== version)] };
});

const SAVE_KEY = 'pixel-fishing-save';

// 튜토리얼 창도 접속 시 떠서 키를 막는다 — 튜토리얼 자체를 다루는 케이스 밖에서는 모두 본 것으로 시작한다
const SEEN_TUTORIALS = { tutorials: [...TUTORIAL_IDS] };
// 신규 세이브의 시작 위치는 바뀔 수 있으므로 집을 전제한 테스트는 위치를 명시한다
const HOME = { kind: 'base', id: 'home' } as const;

function seed(over: Partial<GameState> = {}) {
  localStorage.setItem(SAVE_KEY, JSON.stringify({
    ...newState(), ...SEEN_TUTORIALS,
    // 운세 고정 — 판매액을 정확히 재는 테스트가 하루 운세 추첨(돈 운이면 수령액 ×1.03~1.05)에
    // 흔들리지 않게 오늘 날짜의 그림자 운세를 박는다. 그림자 운은 활성 네임드 의뢰가 없는
    // 이 테스트들에서는 아무 판정에도 걸리지 않는다. 운세를 다루는 테스트는 seed 인자로 덮어쓴다
    fortune: { day: gameDayOf(new Date().toISOString()), kind: 'shadow', index: 3 },
    location: HOME,
    ...over,
  }));
}

// 세이브 v8 픽스처 헬퍼 — 개체(가방)와 도감 기록을 짧게 쓴다
let uidSeq = 0;
// 기본은 **크기 있는 개체** — 흔한 경우다. 크기 미상(v0.4.0 이관분)은 명시적으로 null을 준다
const inst = (
  fishId: string, form: FormId = 'normal', size: number | null = 20, locked = false,
): FishInstance =>
  ({ uid: `u${++uidSeq}`, fishId, form, size, caughtAt: null, spot: null, judgment: null, locked });
const rec = (count: number, maxSize: number | null = null, first: string | null = null): FormRecord =>
  ({ count, maxSize, first });
/** 가방 개체의 종·폼만 뽑아 비교 (uid는 매번 달라 직접 비교 불가) */
const bagOf = (g: GameState) => g.bag.map(i => `${i.fishId}:${i.form}`);

/** 가방 수량은 자원 바 화면에 쓰지 않고 버튼의 접근성 이름에 싣는다. 화면 글자와 접근성 이름을 함께 읽는다 */
const hud = () => `${document.querySelector('.hud')!.textContent!} | ${document.querySelector('.hud')!.getAttribute('aria-label')!}`;
/** 스탯 창의 고정 정보 줄을 연다(배 이름과 낚싯대 레벨은 거기서도 읽는다) */
const statsFixed = () => {
  fireEvent.click(screen.getByRole('button', { name: /^스탯창 열기/ }));
  return within(screen.getByText('스탯').closest<HTMLElement>('[role="dialog"]')!);
};
// idle에는 상태 바 자체를 렌더하지 않는다 → 요소 없음 = idle
const phase = () =>
  (document.querySelector('.status-overlay') as HTMLElement | null)?.dataset.phase ?? 'idle';

// 거점은 시설 카드 메뉴로 그려진다 — 카드는 시설 id를 data-facility로 단다
function clickFurniture(id: string) {
  const card = document.querySelector(`[data-facility="${id}"]`);
  if (!card) throw new Error(`시설 카드 없음: ${id}`);
  fireEvent.click(card);
}

const clickTab = (label: string | RegExp) => fireEvent.click(screen.getByRole('button', { name: label }));
/** 설정 탭이 창을 여는 줄 버튼 — 사이드바 탭과 이름이 같을 수 있어 눌림 상태(aria-pressed)를 가진 쪽을 고른다 */
const openerButton = (name: string) =>
  screen.getAllByRole('button', { name }).find(b => b.hasAttribute('aria-pressed'))!;

beforeEach(() => {
  localStorage.clear();
  resetBagView();     // 가방 보기 설정은 모듈 전역이라 케이스 사이에 새로 시작해야 한다
  resetCanvasCover(); // 캔버스 덮개도 모듈 전역
  resetTimeOverride(); // 시간대 고정도 모듈 전역 (남으면 밤/낮 캐치가 오염된다)
  resetSchoolDay(); // 어군 날짜 store도 모듈 전역 (남으면 날짜 픽스처가 오염된다)
  resetFishArtStyle(); // 물고기 그래픽 선택도 모듈 전역
  resetToastEnabled(); // 플로팅 토스트 표시 설정도 모듈 전역
  resetAlerts(); // 알림 선호도 모듈 전역
  resetAlertPrompt();
  // 업데이트 소식 창은 접속 시 자동으로 떠서 키를 막는다 — 소식 창 자체를 다루는 케이스 밖에서는 본 것으로 둔다
  resetWhatsNewSession();
  resetTutorialSession();
  resetFortuneModalSession();
  resetAnnouncements();
  setLastSeenVersion(APP_VERSION);
  markPromptsAnswered(['fish-art']);
  resetKeyScopes();   // 키 스코프 스택도 모듈 전역
  resetSpotState();   // 현재 수역·좌표 스토어도 모듈 전역
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, '', '/');
});

// ---------- 집(마을 거점): 가구 클릭 → 정비 탭 인라인 패널 ----------

describe('마을 랭킹 게시판', () => {
  it('게시판 클릭 → 랭킹·도감 탭과 세부 분류를 가진 랭킹 창이 열린다(로컬 모드는 연결 안내)', async () => {
    seed({});
    render(<App />);
    clickFurniture('rank');
    const dialog = screen.getByRole('heading', { name: '랭킹' }).closest('[role="dialog"]') as HTMLElement;
    for (const label of ['랭킹', '도감', '명성', '판매골드', '네임드 토벌']) {
      expect(within(dialog).getByRole('button', { name: label })).toBeInTheDocument();
    }
    await waitFor(() => expect(within(dialog).getByText('랭킹은 연결된 상태에서만 볼 수 있어요.')).toBeInTheDocument());
  });
});

describe('R1: 판매 궤짝 → 사이드바 인라인 패널 (어종별 체크 선택)', () => {
  it('궤짝 클릭 → 기본 전부 체크 → 판매 확정 시 골드 증가', () => {
    seed({ bag: [inst('carp'), inst('carp')] }); // 잉어 30G × 2
    render(<App />);
    clickFurniture('sell');
    expect(screen.getByText('잉어')).toBeInTheDocument();      // 내역 표시
    expect(screen.getByText('×2')).toBeInTheDocument();
    expectSellTotal(CARP * 2, 2);
    fireEvent.click(sellButton(2)); // 기본 전부 체크
    expect(hud()).toMatch(new RegExp(`골드 ${CARP * 2}(?![\\d.,])`));
    expect(hud()).toContain('가방 0 /');
    expect(screen.queryByText(/판매하기/)).not.toBeInTheDocument(); // 패널 닫힘
  });

  it('체크 해제한 어종은 팔리지 않고 가방에 남는다', () => {
    seed({ bag: [inst('carp'), inst('crucian')] }); // 잉어 + 붕어
    render(<App />);
    clickFurniture('sell');
    fireEvent.click(screen.getByLabelText('잉어 판매 해제')); // ☑ → ☐
    expectSellTotal(CRUCIAN, 1); // 붕어만
    fireEvent.click(sellButton(1));
    expect(hud()).toMatch(new RegExp(`골드 ${CRUCIAN}(?![\\d.,])`));
    expect(hud()).toContain('가방 1 /'); // 잉어는 남는다
  });

  it('전부 체크 해제하면 판매 버튼 비활성', () => {
    seed({ bag: [inst('carp')] });
    render(<App />);
    clickFurniture('sell');
    fireEvent.click(screen.getByLabelText('잉어 판매 해제'));
    expect(sellButton(0)).toBeDisabled();
    fireEvent.click(screen.getByLabelText('잉어 판매 선택')); // 재선택 가능
    expect(sellButton(1)).toBeEnabled();
  });

  it('가방이 비면 안내만 (판매 버튼 없음)', () => {
    seed({ location: HOME });
    render(<App />);
    clickFurniture('sell');
    expect(screen.getByText(/가방이 비어 있어요/)).toBeInTheDocument();
    expect(screen.queryByText(/판매하기/)).not.toBeInTheDocument();
  });

  it('기운 얻기 확정은 가방의 물고기를 기운으로 바꾸고 창은 열린 채 결과가 메시지 창에 한 줄로 남는다', () => {
    seed({ boat: 5, bag: [inst('carp'), inst('carp')] }); // 잉어: 마을 연못 어종, 배 5의 기본값은 켜짐
    render(<App />);
    clickFurniture('sell');
    fireEvent.click(screen.getAllByRole('button', { name: '기운 얻기' }).find(b => b.closest('.pf-tabbar'))!);
    fireEvent.click(screen.getByRole('button', { name: '기운 얻기 (2마리)' }));
    expect(screen.getByRole('heading', { name: '궤짝' })).toBeInTheDocument();
    expect(screen.getByRole('log')).toHaveTextContent('생명의 기운 2개를 얻었어요!');
    expect(hud()).toContain('가방 0 /');
    expect(screen.getByText(/가방이 비어 있어요/)).toBeInTheDocument();
  });
});

describe('부엌 창 - 집 거점의 부엌 카드가 연다', () => {
  it('부엌 카드를 누르면 부엌 창이 열리고 같은 카드를 다시 누르면 닫힌다', () => {
    seed({ boat: 5 });
    render(<App />);
    clickFurniture('kitchen');
    expect(screen.getByRole('heading', { name: '부엌' })).toBeInTheDocument();
    clickFurniture('kitchen');
    expect(screen.queryByRole('heading', { name: '부엌' })).not.toBeInTheDocument();
  });

  it('요리가 열리기 전에는 부엌 카드가 잠겨 창이 열리지 않는다', () => {
    seed({ boat: 4 });
    render(<App />);
    clickFurniture('kitchen');
    expect(screen.queryByRole('heading', { name: '부엌' })).not.toBeInTheDocument();
  });

  it('도시락 조리를 시작하면 기운이 줄고 정보 줄에 조리 중이 보인다', () => {
    seed({ boat: 5, items: { [ENERGY_ITEM_IDS.common]: 9000, [ENERGY_ITEM_IDS.rare]: 9000 } });
    render(<App />);
    clickFurniture('kitchen');
    fireEvent.click(screen.getByRole('option', { name: /민 몰리/ }));
    fireEvent.click(screen.getByRole('button', { name: '조리 시작' }));
    const line = screen.getByText('조리 중').closest('div')!;
    expect(within(line).getByText('민 몰리')).toBeInTheDocument();
    expect(line).toHaveTextContent('0/1');
    expect(screen.getByRole('button', { name: '대기열에 추가' })).toBeEnabled();
    expect(screen.getByText('보관함').closest('div')).toHaveTextContent('1/10');
  });
});

describe('R1b 개체 단위 선택 — 같은 종에서 큰 놈만 남기기', () => {
  it('개체 하나만 해제하면 그것만 남고 나머지가 팔린다', () => {
    seed({ bag: [inst('carp', 'normal', 42), inst('carp', 'normal', 12)] });
    render(<App />);
    clickFurniture('sell');

    // 기본은 전부 선택 — 두 마리분
    expectSellTotal(CARP * 2, 2);

    // 행이 기본 닫힘 — 펼친 뒤 개체가 보인다
    fireEvent.click(screen.getByLabelText('잉어 개체 펼치기'));
    expect(screen.getByText('42.0cm')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '최대 크기' })).toBeInTheDocument();

    // 42cm 개체를 판매에서 제외 → 12cm 한 마리만 팔린다
    fireEvent.click(screen.getByText('42.0cm').closest('[role="button"]')!);
    expectSellTotal(CARP, 1);
    expect(screen.getByText('1/2')).toBeInTheDocument(); // 부분 선택 표시

    fireEvent.click(sellButton(1));
    expect(hud()).toMatch(new RegExp(`골드 ${CARP}(?![\\d.,])`));
    expect(hud()).toContain('가방 1 /');
    // 남은 게 "큰 놈"인지 가방 탭에서 확인한다 — 이 화면의 존재 이유가 그것
    clickTab(/^가방/);
    // 가방 목록은 **기본 전부 닫힘** — 행을 펼쳐야 개체가 보인다
    fireEvent.click(screen.getByLabelText('잉어 개체 펼치기'));
    expect(screen.getByText('42.0cm')).toBeInTheDocument();
    expect(screen.queryByText('12.0cm')).not.toBeInTheDocument();
  });

  it('잠근 개체는 보여도 고를 수 없다', () => {
    seed({ bag: [inst('carp', 'normal', 20, true)] });
    render(<App />);
    clickFurniture('sell');
    fireEvent.click(screen.getByLabelText('잉어 개체 펼치기'));
    // 개체 줄이 클릭 대상이 아니다 (role=button 없음)
    expect(screen.getByText('20.0cm').closest('[role="button"]')).toBeNull();
    expect(sellButton(0)).toBeDisabled();
  });
});

describe('R2: 작업대(낚싯대 강화) → 인라인 패널', () => {
  it('스탯 비교 패널에서 강화 확정: 골드 차감, 낚싯대 +1', () => {
    seed({ gold: upgradeCost(1) });
    render(<App />);
    clickFurniture('rod');
    fireEvent.click(screen.getByText(/^강화 \(/));
    expect(statsFixed().getByText('Lv.2')).toBeTruthy();
    expect(hud()).toMatch(/골드 0(?![\d.,])/);
  });

  it('골드 부족이면 강화 버튼 비활성', () => {
    seed({ gold: upgradeCost(1) - 1 });
    render(<App />);
    clickFurniture('rod');
    expect(screen.getByText(/^강화 \(/)).toBeDisabled();
  });

  it('상한 없음: 고레벨에서도 강화 가능 (무한 골드 싱크)', () => {
    seed({ rod: 50, gold: upgradeCost(50) });
    render(<App />);
    clickFurniture('rod');
    fireEvent.click(screen.getByText(/^강화 \(/));
    expect(statsFixed().getByText('Lv.51')).toBeTruthy();
  });
});

// 목공소는 마을 필드(포구 옆) 충돌 트리거로 열린다 — 트리거·충돌은 world.test에서 검증하고,
// 여기서는 패널 자체를 FacilityModal 단독 하네스로 검증한다 (항구 조선소도 같은 모달을 쓴다).
describe('R2b: 목공소/조선소(배 구매) 모달', () => {
  function BoatHarness({ initial }: { initial: GameState }) {
    const [g, setG] = useState(initial);
    const [open, setOpen] = useState(true);
    const gateway = useState(() => new LocalGameGateway(initial))[0];
    const dispatch = (a: GameAction) => when(gateway.dispatch(a), r => {
      if (r.status === 'ok') { lastGame = r.state; setG(r.state); }
      return r;
    });
    return open
      ? <FacilityModal sellBonus={0} panel="boat" game={g} dispatch={dispatch}
                       setToast={toastFn} onClose={() => setOpen(false)} />
      : <p>모달 닫힘</p>;
  }
  const renderBoatPanel = (over: Partial<GameState> = {}) => {
    toastFn.mockClear();
    const init = { ...newState(), ...SEEN_TUTORIALS, ...over };
    lastGame = init;
    render(<BoatHarness initial={init} />);
  };

  it('조각배 구매 확정: 골드 차감, 대양 진입 안내', () => {
    renderBoatPanel({ gold: BOATS[0].price });
    fireEvent.click(screen.getByText(/^구매 \(/));
    expect(lastGame.boat).toBe(1);
    expect(lastGame.gold).toBe(0);
    expect(lastToast()).toContain('대양');
    expect(lastTone()).toBe('gold');
  });

  it('골드 부족이면 구매 버튼 비활성 + 버튼 툴팁 안내', () => {
    renderBoatPanel({ gold: BOATS[0].price - 1 });
    const buy = screen.getByText(/^구매 \(/);
    expect(buy).toBeDisabled();
    fireEvent.mouseEnter(buy.parentElement!);
    expect(screen.getByRole('tooltip')).toHaveTextContent(/골드가 부족해요/);
  });

  it('돛단배 구매 시 심해 해구 해금 안내, 명성은 소모되지 않음', () => {
    renderBoatPanel({ boat: 1, gold: BOATS[1].price, fame: BOATS[1].fameReq });
    fireEvent.click(screen.getByText(/^구매 \(/));
    expect(lastToast()).toMatch(/마리아나 해구.*열렸어요/);
    expect(lastGame.fame).toBe(BOATS[1].fameReq); // 소모 없음
  });

  it('명성 부족이면 구매 버튼 비활성 + 버튼 툴팁 하한 안내 (골드 있어도 불가)', () => {
    renderBoatPanel({ boat: 1, gold: BOATS[1].price, fame: BOATS[1].fameReq - 1 });
    const buy = screen.getByText(/^구매 \(/);
    expect(buy).toBeDisabled();
    fireEvent.mouseEnter(buy.parentElement!);
    expect(screen.getByRole('tooltip')).toHaveTextContent(/명성이 부족해요/);
  });

  it('최고 단계면 안내만', () => {
    renderBoatPanel({ boat: MAX_BOAT, gold: 999999 });
    expect(screen.getByText(/이미 가장 좋은 배/)).toBeInTheDocument();
    expect(screen.queryByText(/^구매 \(/)).not.toBeInTheDocument();
  });

  it('닫기를 누르면 모달이 닫힌다', () => {
    renderBoatPanel({ gold: BOATS[0].price });
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.queryByText(/^구매 \(/)).not.toBeInTheDocument();
    expect(screen.getByText('모달 닫힘')).toBeInTheDocument();
  });

  it('배를 구매해도 모달이 닫히지 않고 다음 배 상태로 유지되며, 닫기를 누를 때만 닫힌다', () => {
    renderBoatPanel({
      gold: BOATS[0].price + BOATS[1].price,
      fame: BOATS[1].fameReq,
    });
    fireEvent.click(screen.getByRole('button', { name: `구매 (-${fmtGold(BOATS[0].price)})` }));
    expect(lastGame.boat).toBe(1);
    expect(screen.queryByText('모달 닫힘')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: `구매 (-${fmtGold(BOATS[1].price)})` })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.getByText('모달 닫힘')).toBeInTheDocument();
  });

  it('마지막 배를 구매해도 창이 닫히지 않고 최고 배 안내 상태로 바뀐다', () => {
    const last = BOATS[MAX_BOAT - 1];
    renderBoatPanel({ boat: MAX_BOAT - 1, gold: last.price, fame: last.fameReq });
    fireEvent.click(screen.getByRole('button', { name: `구매 (-${fmtGold(last.price)})` }));
    expect(lastGame.boat).toBe(MAX_BOAT);
    expect(screen.queryByText('모달 닫힘')).not.toBeInTheDocument();
    expect(screen.getByText(new RegExp(`이미 가장 좋은 배\\(${last.name}\\)`))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.getByText('모달 닫힘')).toBeInTheDocument();
  });
});

describe('시설 재클릭 시 패널 토글', () => {
  it('같은 시설 재클릭 → 패널 닫힘', () => {
    seed({ bag: [inst('carp')] });
    render(<App />);
    clickFurniture('sell');
    expect(screen.getByText(/^판매 \(/)).toBeInTheDocument();
    clickFurniture('sell');
    expect(screen.queryByText(/^판매 \(/)).not.toBeInTheDocument();
  });
});

describe('쿠폰 입력 (설정 탭)', () => {
  // 정적 COUPONS에 없는 코드는 DB(coupons 테이블) 조회를 거치므로 비동기 — findBy로 대기.
  it('유효 코드 입력 시 골드 지급, 재사용 불가', async () => {
    seed();
    render(<App />);
    clickTab('설정');
    fireEvent.click(screen.getByRole('button', { name: '코드 입력' }));
    expect(screen.getByRole('dialog', { name: '코드 입력' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('쿠폰 코드'), { target: { value: '출항준비' } });
    fireEvent.click(screen.getByRole('button', { name: '쿠폰 코드 사용' }));
    await waitFor(() => expect(hud()).toMatch(new RegExp(`골드 ${COUPONS['출항준비'].gold}(?![\\d.,])`)));
    fireEvent.change(screen.getByLabelText('쿠폰 코드'), { target: { value: '출항준비' } });
    fireEvent.click(screen.getByRole('button', { name: '쿠폰 코드 사용' }));
    expect((await screen.findAllByText(/이미 사용한 쿠폰/)).length).toBeGreaterThanOrEqual(1);
    expect(hud()).toMatch(new RegExp(`골드 ${COUPONS['출항준비'].gold}(?![\\d.,])`)); // 중복 지급 없음
  });

  it('없는 코드는 안내만', async () => {
    seed();
    render(<App />);
    clickTab('설정');
    fireEvent.click(screen.getByRole('button', { name: '코드 입력' }));
    expect(screen.getByRole('button', { name: '쿠폰 코드 사용' })).toBeDisabled(); // 빈 코드는 못 보낸다
    fireEvent.change(screen.getByLabelText('쿠폰 코드'), { target: { value: '없는코드' } });
    fireEvent.click(screen.getByRole('button', { name: '쿠폰 코드 사용' }));
    expect((await screen.findAllByText(/없는 쿠폰 코드/)).length).toBeGreaterThanOrEqual(1);
  });
});

describe('R3: 도감 탭 (지역 서브탭)', () => {
  it('현재 지역 서브탭 기본 — 잡은 물고기는 상세, 안 잡은 물고기는 ???', () => {
    seed({ dex: { crucian: { normal: rec(3) } } });
    render(<App />);
    clickTab(/^도감/);
    expect(screen.getByRole('button', { name: '도감' })).toHaveClass('active');
    expect(screen.getByText('붕어')).toBeInTheDocument();
    expect(screen.getByText('3마리 잡음')).toBeInTheDocument();
    // 집 = 마을 지역 → 마을 어종 12종 중 붕어 1종만 공개
    expect(screen.getAllByText('???').length).toBe(11);
    expect(screen.queryByText('고등어')).not.toBeInTheDocument(); // 다른 지역은 서브탭 뒤에

    fireEvent.click(screen.getByRole('button', { name: /태평양/ })); // 지역 서브탭 전환
    // 태평양 존 = sea+deep 낮 11종 + 밤 2종(달무리·밤의 장막) = 13종 전부 미획득 (밤도 도감에 노출)
    expect(screen.getAllByText('???').length).toBe(13);
    expect(screen.queryByText('붕어')).not.toBeInTheDocument();

    clickTab('도움말');
    expect(screen.queryByText('???')).not.toBeInTheDocument();
  });

  it('활성 도감 탭 재클릭 = 일반→네임드→이벤트 보기 순환 · 일반 안쪽 돌연변이 토글', () => {
    seed({ dex: { crucian: { normal: rec(3), variant: rec(1) } } });
    render(<App />);
    clickTab('도감');
    expect(screen.getByRole('button', { name: '도감' })).toHaveClass('active');
    expect(screen.getByRole('heading', { name: /^일반 어종/ })).toBeInTheDocument();
    expect(screen.getByText('붕어')).toBeInTheDocument();

    // 일반 탭 안쪽 돌연변이 토글 — 제목은 '일반 어종'을 유지하고 (n/n) 수치에만 돌연변이 색이 적용된다
    fireEvent.click(screen.getByRole('button', { name: '돌연변이' }));
    const variantHeading = screen.getByRole('heading', { name: /^일반 어종/ });
    expect(variantHeading).toBeInTheDocument();
    expect(variantHeading).toHaveTextContent(/^일반 어종 \(\d+\/\d+\)$/);
    expect(variantHeading.querySelector('[data-progress-current]')).toHaveClass('text-mutation');
    expect(variantHeading.querySelector('[data-progress-target]')).toHaveClass('text-text-dim');
    expect(screen.getByText('황금 붕어')).toBeInTheDocument(); // 발견한 변이는 변이 이름
    expect(screen.getByText('1마리 잡음')).toBeInTheDocument(); // 변이 폼 별도 마릿수 (v7)
    expect(screen.getAllByText('???').length).toBe(11); // 나머지 변이는 미확인
    fireEvent.click(screen.getByRole('button', { name: '돌연변이' }));
    const normalHeading = screen.getByRole('heading', { name: /^일반 어종/ });
    expect(normalHeading).toBeInTheDocument();
    expect(normalHeading).toHaveTextContent(/^일반 어종 \(\d+\/\d+\)$/);
    expect(normalHeading.querySelector('[data-progress-current]')).toHaveClass('text-gold');
    expect(normalHeading.querySelector('[data-progress-current]')).not.toHaveClass('text-mutation');
    expect(normalHeading.querySelector('[data-progress-target]')).toHaveClass('text-text-dim');

    clickTab('도감'); // 활성 상태에서 한 번 더 → 네임드 보기
    expect(screen.getByRole('button', { name: '도감' })).toHaveClass('active');
    expect(screen.getByRole('heading', { name: /^네임드/ })).toBeInTheDocument();
    clickTab('도감'); // 네임드 → 이벤트 보기
    expect(screen.getByRole('heading', { name: /^이벤트 어종/ })).toBeInTheDocument();
    clickTab('도감'); // 끝에서 처음으로
    expect(screen.getByRole('heading', { name: /^일반 어종/ })).toBeInTheDocument();
    expect(screen.getByText('붕어')).toBeInTheDocument();
  });

  it('도감 재진입 시 마지막 서브탭 유지 — 씬 기본값으로 리셋하지 않는다', () => {
    seed({});
    render(<App />);
    clickTab('도감');
    fireEvent.click(screen.getByRole('button', { name: /태평양/ })); // 마을 → 태평양
    expect(screen.getAllByText('???').length).toBe(13);
    clickTab('도움말');
    clickTab('도감'); // 재진입
    // 태평양 유지 — 마을로 리셋됐으면 12종(연못 6+강 6)이 뜬다
    expect(screen.getAllByText('???').length).toBe(13);
  });

  it('네임드 보기 — 수배가 있는 해역만 서브탭에 있고 마을은 없다', () => {
    seed({}); // 시작 씬 = 마을 → 도감 열람 존도 마을이지만 네임드는 첫 수배 존(태평양)을 대신 보인다
    render(<App />);
    clickTab('도감');
    clickTab('도감'); // 일반 → 네임드
    expect(screen.getByRole('heading', { name: /^네임드/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^마을/ })).not.toBeInTheDocument();
    expect(screen.getByText('???')).toBeInTheDocument(); // 메갈로돈 미획득
    fireEvent.click(screen.getByRole('button', { name: /^동남아/ }));
    expect(screen.getByText('???')).toBeInTheDocument(); // 리바이어던 미획득
  });
});

describe('현상금 — 항구 수배판 진입', () => {
  it('항구 수배판 가구 클릭 → 수배판 패널이 열린다', async () => {
    seed({ location: { kind: 'base', id: 'harbor' } });
    render(<App />);
    clickFurniture('bounty');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('수배판')).toBeInTheDocument();
    expect(within(dialog).getByText('태평양')).toBeInTheDocument();
  });
});

describe('R3b: 문(마을로) + 항구 여객선', () => {
  it('문 클릭 시 마을 필드로 전환', () => {
    seed({ location: HOME });
    render(<App />);
    clickFurniture('exit');
    expect(screen.getByLabelText('마을')).toBeInTheDocument();
  });

  it('가구가 아닌 곳 클릭은 아무 일 없음', () => {
    seed({ location: HOME });
    render(<App />);
    fireEvent.click(screen.getByLabelText('집'), { clientX: 160, clientY: 40 });
    expect(screen.getByLabelText('집')).toBeInTheDocument();
  });

  it('여객선은 확인 창을 거친다 — 닫으면 항구에 남고 확정하면 마을로 간다', async () => {
    seed({ location: { kind: 'base', id: 'harbor' } });
    render(<App />);
    clickFurniture('travel');
    expect(await screen.findByText(/마을로 돌아갈까요/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText(/마을로 돌아갈까요/)).not.toBeInTheDocument());
    expect(screen.getByLabelText('항구')).toBeInTheDocument();

    clickFurniture('travel');
    fireEvent.click(await screen.findByRole('button', { name: '마을로 가기' }));
    expect(await screen.findByLabelText('마을')).toBeInTheDocument();
  });

  it('항구 거점: 여객선 클릭 → onFacility("travel") 호출', () => {
    const onFacility = vi.fn();
    render(<Base base="harbor" game={newState()} onFacility={onFacility} />);
    fireEvent.click(screen.getByLabelText('항구'), { clientX: 44, clientY: 147 }); // 여객선(16,132,56,30) 중심
    expect(onFacility).toHaveBeenCalledWith('travel');
  });
});

// ---------- 필드: 낚시 상태머신 (Field 단독 하네스 — 사이드바 없이 순수 로직 검증) ----------

const POND_SHORE: Point = { x: 214, y: 92 };   // v-pond-1(214,118) 물가
// 대양 어군은 날짜 시드 배치 — 고정 날짜의 생성 결과에서 자리를 뽑아 항상 어군 위에 선다
const SCHOOL_DAY = '2026-10-18';
const SEA_SCHOOL: Point = schoolsOf('world', SCHOOL_DAY).find(s => s.spot === 'sea')!;
const DEEP_SCHOOL: Point = schoolsOf('world', SCHOOL_DAY).find(s => s.spot === 'deep')!;

let lastGame: GameState;
const toastFn = vi.fn();
const goBaseFn = vi.fn();

function Harness({ region, initial, pos }: { region: RegionId; initial: GameState; pos: Point }) {
  const [g, setG] = useState(initial);
  const gateway = useState(() => new LocalGameGateway(initial))[0];
  const dispatch = (a: GameAction) => when(gateway.dispatch(a), r => {
    if (r.status === 'ok') { lastGame = r.state; setG(r.state); }
    return r;
  });
  return <Field region={region} game={g} dispatch={dispatch}
                setToast={toastFn} onScene={goBaseFn} initialPos={pos} />;
}

function renderField(region: RegionId, pos: Point, initial: Partial<GameState> = {}) {
  toastFn.mockClear();
  setSchoolDay(SCHOOL_DAY); // 하네스는 boot를 보내지 않으므로 어군 배치 날짜를 직접 고정한다
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // wait=biteMin(4s), 추첨=풀 첫 어종, 자동챔질=sweep×0.3
  const init = { ...newState(), ...SEEN_TUTORIALS, ...initial };
  lastGame = init;
  render(<Harness region={region} initial={init} pos={pos} />);
}

const space = () => fireEvent.keyDown(document, { code: 'Space' });
const lastToast = () => toastFn.mock.lastCall?.[0] as string;
/** 메시지 창 톤 — 부르는 쪽이 넘긴다. 문구로 추정하지 않으므로 보상·거부 지점이 직접 정한다 */
const lastTone = () => toastFn.mock.lastCall?.[1] as string | undefined;

describe('R5: 캐스팅 판정(군집 근처)', () => {
  it('군집 밖이면 캐스팅 거부 + 안내', () => {
    renderField('village', V_SPAWN);
    space();
    expect(phase()).toBe('idle');
    expect(lastToast()).toContain('가까이');
    expect(lastTone()).toBe('warn');
  });
});

describe('서버 응답 지연 내성 (catch 홀드)', () => {
  it('응답이 늦어도 catch 페이즈가 만료되지 않는다 — 카드 미표시 버그 방지', () => {
    // 영원히 안 끝나는 dispatch — HTTP 지연의 극단 모형 (타임아웃은 HttpGameGateway 소관)
    const pending = () => new Promise<never>(() => {});
    toastFn.mockClear();
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    render(<Field region="village" game={newState()} dispatch={pending as never}
                  setToast={toastFn} onScene={goBaseFn} initialPos={POND_SHORE} />);
    space();                                       // 캐스팅
    act(() => vi.advanceTimersByTime(4000));       // wait(rng=0 → biteMin 4s) 경과 → bite
    expect(phase()).toBe('bite');
    space();                                       // 챔질 → dispatch 대기
    expect(phase()).toBe('catch');
    act(() => vi.advanceTimersByTime(10000));      // 응답이 안 와도
    expect(phase()).toBe('catch');                 // 재캐스트로 넘어가지 않는다 (결과 도착 후 카운트다운)
  });
});

describe('Esc — X가 있는 창을 닫는다', () => {
  it('앱 모달(계정 관리)은 Esc로 닫힌다', () => {
    seed({});
    render(<App />);
    clickTab('설정');
    clickTab(/계정 관리/);
    expect(screen.getByRole('dialog', { name: '계정 관리' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '계정 관리' })).not.toBeInTheDocument();
  });

  it('스테이지 모달(정비 패널)도 Esc로 닫히고, 닫힌 뒤에는 아래 레이어가 다시 키를 받는다', () => {
    seed({});
    render(<App />);
    clickFurniture('sell');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: '3' });
    expect(document.querySelector('.pf-tabbar button.active')?.textContent).toContain('도감');
  });
});

describe('폼 타이핑 보호 (전역 키 리스너)', () => {
  it('입력 요소에 포커스가 있으면 게임 키를 가로채지 않는다 — 계정 모달 타이핑', () => {
    renderField('village', POND_SHORE);
    space();
    expect(phase()).toBe('wait'); // 낚시 중
    const input = document.createElement('input');
    document.body.appendChild(input);
    // 인풋에서 친 키는 게임 입력이 아니다 — preventDefault 없음(반환 true) + 낚시 유지
    expect(fireEvent.keyDown(input, { code: 'Space' })).toBe(true);
    expect(fireEvent.keyDown(input, { code: 'KeyA' })).toBe(true);
    expect(phase()).toBe('wait');
    expect(toastFn).not.toHaveBeenCalledWith(expect.stringContaining('낚시를 접고'));
    input.remove();
    // 인풋 밖(문서)의 이동 키는 여전히 게임 입력 — 낚시 취소
    fireEvent.keyDown(document, { code: 'KeyA' });
    expect(lastToast()).toContain('낚시를 접고 이동해요');
  });
});

describe('R5b: 배 게이트', () => {
  it('마을 연못은 배 없이 낚시 가능', () => {
    renderField('village', POND_SHORE); // boat 0
    space();
    expect(phase()).toBe('wait'); // 캐스팅 연출 없이 바로 대기
  });

  it('태평양은 배 1단계 필요', () => {
    renderField('world', SEA_SCHOOL, { boat: 0 });
    space();
    expect(phase()).toBe('idle');
    expect(lastToast()).toContain('조각배(1단계)');
  });

  it('심해 해구는 배 2단계 필요, 충분하면 캐스팅', () => {
    renderField('world', DEEP_SCHOOL, { boat: 1 });
    space();
    expect(phase()).toBe('idle');
    expect(lastToast()).toContain('돛단배(2단계)');
    cleanup();
    renderField('world', DEEP_SCHOOL, { boat: 2 });
    space();
    expect(phase()).toBe('wait');
  });
});

describe('R6~R10: 낚시 상태머신 + 타이밍 판정 (마을 연못)', () => {
  it('R6+R8: 캐스팅(즉시 대기) → 입질 → 챔질 → 획득 → 자동 재캐스트', () => {
    renderField('village', POND_SHORE);
    expect(phase()).toBe('idle');
    space();
    expect(phase()).toBe('wait'); // 캐스팅 연출 없이 바로 대기
    act(() => vi.advanceTimersByTime(4000)); // rod1 biteMin
    expect(phase()).toBe('bite');
    space(); // 즉시 챔질 = 커서 0 위치 → 존 밖 = 일반 판정
    expect(phase()).toBe('catch');
    // rng=0 고정이라 변이 롤(0 < 1/3)도 확정 — 표시 이름은 변이 이름이다 (v0.3.0)
    // 획득 순간에는 상태 띠 대신 획득 카드가 등급과 이름을 보인다
    const card = document.querySelector('[data-rarity]')!;
    expect(card).toHaveTextContent('일반');
    expect(card).toHaveTextContent('황금 붕어');
    expect(screen.queryByText('일반 등급 [황금 붕어] 획득!')).not.toBeInTheDocument();
    expect(lastToast()).not.toContain('PERFECT');
    expect(bagOf(lastGame)).toEqual(['crucian:variant']); // R8 — rng=0 → 변이 확정 (개체, v8)
    expect(lastGame.dex.crucian.variant?.count).toBe(1);
    act(() => vi.advanceTimersByTime(2000)); // 자동 재캐스트
    expect(phase()).toBe('wait');
  });

  it('R6b: 존 중앙 타이밍이면 GOOD (연못은 파워 초과 11 → 노란 존만)', () => {
    renderField('village', POND_SHORE);
    space();
    act(() => vi.advanceTimersByTime(4000));
    act(() => vi.advanceTimersByTime(700)); // sweep 1.4s의 정중앙
    space();
    expect(phase()).toBe('catch');
    expect(lastToast()).toContain('GOOD');
    expect(lastTone()).toBe('gold');
  });

  it('R7: 화면 클릭도 스페이스와 동일', () => {
    renderField('village', POND_SHORE);
    fireEvent.click(screen.getByLabelText('마을'));
    expect(phase()).toBe('wait');
    act(() => vi.advanceTimersByTime(4000));
    fireEvent.click(screen.getByLabelText('마을'));
    expect(phase()).toBe('catch');
    expect(lastGame.bag).toHaveLength(1);
  });

  it('R9: 게이지를 놓아두면 방치 낚시 — 일반 부스트 추첨으로 자동 획득 (놓침 없음)', () => {
    renderField('village', POND_SHORE);
    space();
    act(() => vi.advanceTimersByTime(4000));
    expect(phase()).toBe('bite');
    act(() => vi.advanceTimersByTime(3000)); // sweep 3s 경과 = 방치
    expect(phase()).toBe('catch');
    expect(lastToast()).toContain('방치');
    expect(bagOf(lastGame)).toEqual(['crucian:variant']); // rng=0 고정 → 풀 첫 어종(붕어), 변이 확정
  });

  it('R10: bite가 아닐 때 행동 입력은 무시', () => {
    renderField('village', POND_SHORE);
    space(); // 던지면 바로 wait
    space();
    expect(phase()).toBe('wait');
    expect(lastGame.bag).toHaveLength(0);
  });

  it('R5c: 낚시 중 이동 입력 시 낚시 취소', () => {
    renderField('village', POND_SHORE);
    space();
    fireEvent.keyDown(document, { code: 'ArrowLeft' });
    expect(phase()).toBe('idle');
    expect(lastToast()).toContain('접고');
  });
});

describe('R7b: 방치형 루프 (첫 캐스팅 후 무한 반복)', () => {
  it('방치 획득 후에도 같은 군집에 자동 재캐스트 — 손 안 대도 계속 잡힌다', () => {
    renderField('village', POND_SHORE);
    space(); // 최초 1회만 조작 — 던지면 바로 wait
    act(() => vi.advanceTimersByTime(4000)); // wait → bite
    act(() => vi.advanceTimersByTime(3000)); // 방치 → catch (sweep 3s)
    expect(bagOf(lastGame)).toEqual(['crucian:variant']);
    act(() => vi.advanceTimersByTime(2000)); // catch → wait (자동 재캐스트)
    expect(phase()).toBe('wait');
    act(() => vi.advanceTimersByTime(4000));
    act(() => vi.advanceTimersByTime(3000)); // 두 번째 방치 획득
    expect(bagOf(lastGame)).toEqual(['crucian:variant', 'crucian:variant']);
  });
});

// ---------- 저장 ----------

describe('R18: 저장(클라우드 단일 소스) + 레거시 브리지', () => {
  it('레거시 localStorage 세이브는 최초 로드 때 메모리로 이관된다 (읽기 전용 브리지)', () => {
    seed({ bag: [inst('carp')], gold: 10 });
    render(<App />);
    expect(hud()).toMatch(/골드 10(?![\d.,])/);
    expect(hud()).toContain('가방 1 /');
  });

  it('설정 탭은 창을 여는 줄 버튼 넷을 설정, 코드 입력, 개발자에게, 패치노트 순서로 둔다', () => {
    seed();
    render(<App />);
    clickTab('설정');
    expect(openerButton('코드 입력').parentElement).toHaveTextContent(/^설정코드 입력개발자에게패치노트$/);
  });

  it('연 창이 떠 있는 동안 그 버튼은 눌린 모양이고, 닫으면 돌아온다', () => {
    seed();
    render(<App />);
    clickTab('설정');
    // 창이 떠 있는 동안 사이드바는 불활성이라 접근성 조회에서 빠진다 — 눈에 보이는 상태는 DOM에서 읽는다
    const pressed = (name: string) =>
      screen.getAllByRole('button', { name, hidden: true }).find(b => b.hasAttribute('aria-pressed'))!;
    expect(pressed('설정')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(pressed('설정'));
    expect(pressed('설정')).toHaveAttribute('aria-pressed', 'true');
    expect(pressed('코드 입력')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(pressed('설정')).toHaveAttribute('aria-pressed', 'false');
  });

  it('알림을 지원하지 않는 브라우저에서는 세 알림 토글이 흐려져 켤 수 없고, 권한 줄이 지원 안 함을 알린다', () => {
    seed();
    render(<App />);
    clickTab('설정');
    fireEvent.click(openerButton('설정'));
    expect(screen.getByText('지원 안 함')).toBeInTheDocument();
    for (const name of ['네임드 조우', '가방 가득 참', '업데이트']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });

  it('권한이 허용 전이면 알림 토글은 흐리고, 허용 버튼으로 권한을 받으면 세 알림이 모두 켜진다', async () => {
    const api = {
      permission: 'default' as NotificationPermission,
      requestPermission: vi.fn(async () => { api.permission = 'granted'; return api.permission; }),
    };
    vi.stubGlobal('Notification', api);
    localStorage.setItem('pf-alert-prompt-seen', 'on'); // 안내 카드는 이 케이스의 관심사가 아니다
    seed();
    try {
      render(<App />);
      clickTab('설정');
      fireEvent.click(openerButton('설정'));
      expect(screen.getByText('허용 전')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '가방 가득 참' })).toBeDisabled();
      expect(api.requestPermission).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: '허용' }));
      await waitFor(() => expect(screen.getByText('허용됨')).toBeInTheDocument());
      expect(api.requestPermission).toHaveBeenCalledTimes(1);
      for (const name of ['네임드 조우', '가방 가득 참', '업데이트']) {
        expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name })).toBeEnabled();
      }
      // 허용된 뒤에는 알림을 하나씩 끄고 켠다
      fireEvent.click(screen.getByRole('button', { name: '가방 가득 참' }));
      expect(screen.getByRole('button', { name: '가방 가득 참' })).toHaveAttribute('aria-pressed', 'false');
      expect(localStorage.getItem('pf-bag-full-alert')).toBe('off');
      expect(screen.getByRole('button', { name: '네임드 조우' })).toHaveAttribute('aria-pressed', 'true');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('설정의 알림 줄은 네임드 조우, 가방 가득 참, 업데이트 순이다', () => {
    seed();
    render(<App />);
    clickTab('설정');
    fireEvent.click(openerButton('설정'));
    const names = screen.getAllByRole('button').map(b => b.getAttribute('aria-label')).filter(Boolean);
    const order = ['네임드 조우', '가방 가득 참', '업데이트'].map(n => names.indexOf(n));
    expect(order.every(i => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });

  it('설정 창에서 물고기 그래픽을 미리보기로 고른다 — 기본 v1, 선택은 기기에 남는다', () => {
    seed();
    render(<App />);
    clickTab('설정');
    fireEvent.click(openerButton('설정'));
    expect(screen.getByRole('dialog', { name: '설정' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^v1/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: /^v2/ }));
    expect(localStorage.getItem('pf-fish-art')).toBe('v2');
  });

  it('이사 코드는 설정 탭에 없다 — 개발 도구 스튜디오의 이벤트와 시스템 구역에 있다', async () => {
    render(<App />);
    clickTab('설정');
    expect(screen.queryByRole('button', { name: /이사 코드/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '스튜디오 F9' }));
    fireEvent.click(screen.getByRole('button', { name: '이벤트와 시스템' }));
    expect(screen.getByRole('button', { name: '이사 코드 내보내기' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '이사 코드 불러오기' })).toBeInTheDocument();
  });

  it('저장 서버 미연결(오프라인)이면 계정 관리 모달에 경고 표시 — 상태는 메모리에만 있음', () => {
    seed();
    render(<App />);
    clickTab('설정');
    expect(screen.queryByText(/저장 서버가 연결되지 않아/)).not.toBeInTheDocument(); // 설정 화면에는 없다
    clickTab(/계정 관리/);
    expect(screen.getByText(/저장 서버가 연결되지 않아/)).toBeInTheDocument();
  });

  it('구버전 세이브는 조각배 증정 + 도감 소급 명성 + 환영 안내', () => {
    localStorage.setItem(SAVE_KEY,
      JSON.stringify({ gold: 500, xp: 200, rod: 4, bag: [], caught: { tuna: 2 }, spot: 'sea' }));
    render(<App />);
    expect(hud()).toMatch(/골드 500(?![\d.,])/);
    expect(hud()).toContain(`명성 ${RARITY.epic.fame * 2}`); // 참치 2마리 소급
    const fixed = statsFixed();
    expect(fixed.getByText('Lv.4')).toBeTruthy();
    expect(fixed.getByText('조각배')).toBeTruthy(); // v1 증정
    expect(screen.getByText(/소급해 인정/)).toBeInTheDocument();
  });
});

// ---------- 사이드바 탭: 도움말/지도/패치노트/관리자 ----------

describe('R22: 도움말 탭', () => {
  it('일반 시스템 도움말만 — 어종명(도감 스포일러)·지역 한정 정보는 없다', () => {
    seed();
    render(<App />);
    clickTab('도움말');
    expect(screen.getByText('낚시와 타이밍')).toBeInTheDocument();
    expect(screen.getAllByText(/PERFECT/).length).toBeGreaterThan(0);
    expect(screen.queryByText('마리아나 해구')).not.toBeInTheDocument(); // 지역 정보는 지역 탭으로
    expect(screen.queryByText('크라켄')).not.toBeInTheDocument();  // 어종은 비공개
    expect(screen.queryByText('붕어')).not.toBeInTheDocument();
  });

  it('첫 화면은 짧다 — 세부는 전부 접혀 있고 필요할 때 편다', () => {
    seed();
    render(<App />);
    clickTab('도움말');
    const topics = [...document.querySelectorAll('details')];
    expect(topics.length).toBeGreaterThanOrEqual(5);
    expect(topics.every(d => !d.open)).toBe(true); // 기본 닫힘 — 열려 있으면 예전처럼 길어진다
    // 항상 보이는 건 시작 안내뿐
    expect(screen.getByText('처음이라면')).toBeInTheDocument();
    expect(screen.getByText(/여기까지만 알아도 충분해요/)).toBeInTheDocument();
  });

  it('수치는 balance에서 읽어 자동으로 맞는다 — 손으로 적으면 밸런스 바꿀 때 갈라진다', () => {
    seed();
    render(<App />);
    clickTab('도움말');
    const help = document.body.textContent ?? '';
    expect(help).toContain(`도보일 때 ${WALK_BAG_CAP}마리`);   // 가방 용량 — 배 속성(bagCap)
    expect(help).toContain(`${BOATS[BOATS.length - 1].bagCap}마리`);
    expect(help).toContain(`상위 ${BIG_CATCH_PERCENTILE}%`);  // 월척 기준
    expect(help).toContain(`${VARIANT_PRICE_MULT}배 가격`);   // 변이 판매가
  });

  it('갱신된 기능이 도움말에 있다 — 단축키·개체 잠금·두 보기·계정', () => {
    seed();
    render(<App />);
    clickTab('도움말');
    const help = document.body.textContent ?? '';
    for (const topic of ['키보드 단축키', 'Shift + Tab', '자물쇠', '목록과 카드', '계정 관리', '새로고침']) {
      expect(help, topic).toContain(topic);
    }
  });

  it('v0.6.7 이후 콘텐츠가 도움말에 있다 — 바다·낮밤·바운티 헌팅·설정, 마지막 갱신 표기', () => {
    seed();
    render(<App />);
    clickTab('도움말');
    const help = document.body.textContent ?? '';
    for (const topic of ['바다와 항해', '세계지도', '낮과 밤', '바운티 헌팅', '완료를 눌러', '네임드 토벌', '흔적', '추적', '조우', '유물',
      '미끼', 'Esc', '물고기 그래픽', '최근 소식 다시 보기', '닉네임', '오늘의 운세', '비약', '여객선']) {
      expect(help, topic).toContain(topic);
    }
    // 정본에서 쓰지 않는 말
    for (const banned of ['지명 수배', '지명수배', '수역', '군집', '챌린지']) {
      expect(help, banned).not.toContain(banned);
    }
  });
});

describe('지역 탭: 수역 정보 슬롯 — 가까운 수역 ↔ 진입 상세 배타 전환', () => {
  it('진입 전엔 가까운 수역만(물고기 미노출) — 마을에서 연못·강 거리순으로 보인다', () => {
    seed({ dex: { crucian: { normal: rec(1) } } });
    render(<App />);
    clickTab('지역');
    // 존 계층화 — 로어 슬롯은 항상 존 정보 ('고향 마을')
    expect(screen.getByRole('heading', { name: '고향 마을' })).toBeInTheDocument();
    expect(screen.getAllByText('마을 연못').length).toBeGreaterThan(0);
    expect(screen.queryByText('태평양 연안')).not.toBeInTheDocument(); // 다른 지역 수역 미노출
    // 사거리 내 어군이 없으면 어군 목록만 — 어종 카드는 사거리 진입 시
    expect(screen.queryByText('붕어')).not.toBeInTheDocument();
    // 등급 분포 테이블 — 마을 존 서브트리 (연못·강)
    expect(screen.getByText(/등급 분포/)).toBeInTheDocument();
  });

  it('사거리 내 어군 진입 시 어종 카드 — 실루엣·이름·등급만, 미획득은 실루엣 유지', () => {
    seed({ dex: { crucian: { normal: rec(1) } } });
    render(<App />);
    clickTab('지역');
    // 캐스팅 사거리 내 어군 지정 — Field의 근접 판정 대신 스토어에 직접 기록(동일 계약)
    act(() => setCurrentSpot('pond'));
    // 사거리 내 어군이 있으면 상세가 뜬다 — 잡은 종은 이름이, 안 잡은 종은 미확인
    expect(screen.getByLabelText('붕어')).toBeInTheDocument();
    expect(screen.getAllByLabelText('미확인 어종').length).toBeGreaterThan(0);
    expect(screen.getAllByText('일반').length).toBeGreaterThan(0); // 등급 뱃지
  });

  it('가까운 수역은 거리순 정렬 — 플레이어 좌표 기반, 요구 배/낚시 가능만 가볍게', () => {
    seed({ boat: 1 });
    render(<App />);
    clickTab('지역');
    // 연못 학교(214,118)보다 강 학교(100,222) 쪽에 서 있으면 강이 먼저다
    act(() => setPlayerPos({ x: 100, y: 200 }));
    const list = screen.getByText('가까운 어군').parentElement!;
    const names = [...list.querySelectorAll('span')].map(s => s.textContent).filter(Boolean);
    // 가벼운 UI만 — 물고기 카드·서사 없음
    expect(screen.queryByText('붕어')).not.toBeInTheDocument();
    expect(names.join(' ')).toMatch(/마을 강/);
  });
});

describe('설정 — 내 정보 (문의 대응용 uid 노출)', () => {
  it('편지 창구가 열린다 — 로컬(오프라인)은 로그인 상태로 가정한다', () => {
    seed({});
    render(<App />);
    clickTab('설정');
    fireEvent.click(openerButton('개발자에게'));
    expect(screen.getByRole('dialog', { name: '개발자에게' })).toBeInTheDocument();
    // 빈 글은 못 보낸다
    expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled();
  });

  it('편지 모달 버튼행 — 보내기가 전폭이 아니라 닫기와 나란하다', () => {
    seed({});
    render(<App />);
    clickTab('설정');
    fireEvent.click(openerButton('개발자에게'));
    // 보내기는 primary가 아니다 — 전폭(full)이면 버튼행 안에서 닫기를 밀고 줄바꿈시킨다
    expect(screen.getByRole('button', { name: '보내기' })).not.toHaveClass('primary');
  });

  it('내 정보 창이 닉네임·ID를 보여주고 복사 버튼을 단다', () => {
    seed({});
    render(<App />);
    clickTab('설정');
    // 로컬은 로그인 상태로 가정하므로 가짜 계정이 설정 탭 요약에 뜬다(배포 빌드에선 실제 이메일 또는 '게스트')
    expect(screen.getByText('dev@localhost')).toBeInTheDocument();
    fireEvent.click(openerButton('내 정보'));
    const dialog = screen.getByRole('dialog', { name: '내 정보' });
    expect(dialog).toBeInTheDocument();
    // body에 user-select:none이 걸려 있어 드래그 복사가 안 된다 → 버튼이 유일한 경로.
    // 화면은 가운데를 가리지만 복사는 전체 값이라, 버튼이 없으면 문의 대응이 불가능해진다.
    expect(screen.getByRole('button', { name: '복사' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('전체가 복사돼요');
    fireEvent.mouseEnter(within(dialog).getByRole('heading', { name: '내 정보', level: 4 }).firstElementChild!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('전체가 복사돼요');
  });
});

describe('위치 복원 — 새로고침하면 있던 곳에서 재개', () => {
  it('세이브에 대양이 적혀 있으면 대양에서 시작한다', () => {
    seed({ boat: 1, location: { kind: 'region', id: 'world' } });
    render(<App />);
    expect(screen.getByLabelText('대양')).toBeInTheDocument();   // 필드 캔버스
    expect(screen.queryByLabelText('집')).not.toBeInTheDocument();
  });

  it('기본은 집 — 위치가 없던 구세이브도 안전하다', () => {
    seed({});
    const { location: _location, ...legacy } = JSON.parse(localStorage.getItem(SAVE_KEY)!);
    localStorage.setItem(SAVE_KEY, JSON.stringify(legacy));
    render(<App />);
    expect(screen.getByLabelText('집')).toBeInTheDocument();
  });

  it('신규 플레이어가 마을에서 시작하면 안내 문구와 마을 튜토리얼이 먼저 뜨고 운세 창은 뜨지 않는다', async () => {
    seed({ location: { kind: 'region', id: 'village' }, fortune: null, fame: 0, dex: {}, tutorials: [] });
    render(<App />);
    expect(screen.getByLabelText('마을')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('log')).toHaveTextContent('마을 연못 어군에서 낚시하고, 집에 들어가 정비해 보세요.');
    });
    expect(await screen.findByRole('dialog', { name: '마을에 오신 걸 환영해요' })).toBeInTheDocument();
    expect(screen.queryByText('오늘의 운세')).not.toBeInTheDocument();
  });
});

describe('R23b: 미니맵 클릭 = 세계지도 모달 (M 키 트리거는 폐지)', () => {
  it('필드에서 미니맵을 클릭하면 세계지도 모달이 열린다 — 지역 탭은 건드리지 않는다', () => {
    seed({ boat: 1 });
    render(<App />);
    clickFurniture('exit'); // 집 → 마을 (필드 진입, 기본 탭=지역)
    expect(screen.getByRole('button', { name: /지역/ })).toHaveClass('active');

    clickTab(/도감/); // 다른 탭으로
    fireEvent.click(screen.getByLabelText('미니맵'));
    // 세계지도 모달 — 전체 지구(흑백) + 구현 영역(컬러). 지역 탭은 그대로다.
    expect(screen.getByRole('heading', { name: '세계지도' })).toBeInTheDocument();
    expect(screen.getByLabelText('세계지도', { selector: 'canvas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /지역/ })).not.toHaveClass('active');

    fireEvent.keyDown(document, { code: 'KeyM' }); // M 키는 아무 일도 하지 않는다
    expect(screen.getByLabelText('세계지도', { selector: 'canvas' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.queryByLabelText('세계지도', { selector: 'canvas' })).not.toBeInTheDocument();
  });
});

describe('탭은 씬과 무관하게 5개 고정', () => {
  it('거점에도 정비 탭이 없고, 기본 탭은 지역, 씬을 옮겨도 탭 구성 동일', () => {
    seed({ location: HOME });
    render(<App />);
    expect(screen.queryByRole('button', { name: /정비/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /지역/ })).toHaveClass('active');
    clickFurniture('exit'); // 집 → 마을
    expect(screen.queryByRole('button', { name: /정비/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /지역/ })).toHaveClass('active');
  });
});

describe('가방 탭: 조회 + 어종 잠금 (전부 판매 제외)', () => {
  // 가방 목록은 기본 전부 닫힘 — 개체 줄을 보려면 종 행을 펼쳐야 한다
  const openRow = (name: string) =>
    fireEvent.click(screen.getByLabelText(`${name} 개체 펼치기`));

  it('가방 내역 표시, 행 머리 잠금 → 그 종 전 개체가 전부 판매에서 빠진다', () => {
    seed({ bag: [inst('carp'), inst('carp'), inst('crucian')] }); // 잉어 ×2 + 붕어
    render(<App />);
    clickTab(/^가방/);
    expect(screen.getByText('잉어')).toBeInTheDocument();
    expect(screen.getByText('×2')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('잉어 전체 잠금')); // 🔒 — 행 머리는 그 종 전부에 건다
    clickFurniture('sell');
    expectSellTotal(CRUCIAN, 1); // 붕어만 (잠긴 잉어는 자물쇠 고정)
    expect(screen.queryByLabelText(/잉어 판매/)).not.toBeInTheDocument(); // 체크 불가
    fireEvent.click(sellButton(1));
    expect(hud()).toMatch(new RegExp(`골드 ${CRUCIAN}(?![\\d.,])`));
    expect(hud()).toContain('가방 2 /'); // 잠긴 잉어 2마리는 가방에 남는다
  });

  it('행 안 개체는 큰 놈부터 — 잡은 순서와 무관하고 크기 미상은 맨 뒤', () => {
    // 입력을 일부러 뒤섞는다: 정렬이 실제로 일어나는지 봐야 한다
    seed({ bag: [inst('carp', 'normal', 12), inst('carp', 'normal', null), inst('carp', 'normal', 42)] });
    render(<App />);
    clickTab(/^가방/);
    openRow('잉어');
    const shown = screen.getAllByText(/cm|미상/).map(e => e.textContent);
    expect(shown).toEqual(['42.0cm', '12.0cm', '미상']);
  });

  it('TAB_ORDER가 실제 탭바 순서와 같다 — 어긋나면 숫자키가 엉뚱한 탭을 연다', () => {
    seed({});
    render(<App />);
    const shown = [...document.querySelectorAll('.pf-tabbar button')]
      .map(b => b.textContent ?? '');
    expect(shown).toHaveLength(TAB_ORDER.length);
    // 아이콘이 붙어 있어 키가 아니라 대표 글자로 대조한다
    const HEAD: Record<string, string> = {
      region: '지역', bag: '가방', dex: '도감', help: '도움말', settings: '설정',
    };
    expect(shown.map((t, i) => t.startsWith(HEAD[TAB_ORDER[i]]))).toEqual(shown.map(() => true));
  });

  it('숫자 1~5로 탭 직행 — 탭바에 보이는 순서 그대로', () => {
    seed({});
    render(<App />);
    const active = () => document.querySelector('.pf-tabbar button.active')?.textContent;
    fireEvent.keyDown(document, { key: '2' });
    expect(active()).toContain('가방');
    fireEvent.keyDown(document, { key: '5' });
    expect(active()).toContain('설정');
    fireEvent.keyDown(document, { key: '1' });
    expect(active()).toContain('지역');
    fireEvent.keyDown(document, { key: '6' });      // 없는 번호
    expect(active()).toContain('지역');
  });

  it('Tab은 탭을 떠나지 않는다 — 보기 없는 탭에서는 아무것도 안 한다', () => {
    seed({});
    render(<App />);
    const active = () => (document.querySelector('.pf-tabbar button.active')?.textContent ?? '')
      .replace(/\s+/g, '');
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(active()).toBe('지역');
    fireEvent.keyDown(document, { key: '5' }); // 설정
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(active()).toBe('설정');
  });

  it('Tab은 가방에서 물고기 → 아이템 → 유물 서브탭을 순환한다', () => {
    seed({});
    render(<App />);
    const pressed = () => document.querySelector('button[aria-pressed="true"]')?.textContent ?? '';
    fireEvent.keyDown(document, { key: '2' });
    expect(pressed()).toBe('물고기');
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(pressed()).toBe('아이템');
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(pressed()).toBe('유물');
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(pressed()).toBe('아이템');
    const active = document.querySelector('.pf-tabbar button.active')?.textContent ?? '';
    expect(active).toContain('가방'); // 메뉴 탭은 안 바뀐다
  });

  it('가방 물고기 섹션의 보기 전환 아이콘으로 목록 ↔ 카드를 전환한다', () => {
    seed({});
    render(<App />);
    fireEvent.keyDown(document, { key: '2' });
    fireEvent.click(screen.getByRole('button', { name: '카드 보기' }));
    expect(screen.getByRole('button', { name: '목록 보기' })).toBeInTheDocument();
  });

  it('가방 유물 섹션 — 전체 유물을 보이고 보유는 등급·효과를, 보유 중만 보기 켜면 보유 유물만 보인다', () => {
    seed({ artifacts: ['varuna-scale'] });
    render(<App />);
    fireEvent.keyDown(document, { key: '2' });
    fireEvent.keyDown(document, { key: '2' });
    fireEvent.keyDown(document, { key: '2' }); // 유물
    expect(screen.getByRole('heading', { name: /^유물/ })).toBeInTheDocument();
    expect(screen.getByText('진주 상인의 저울')).toBeInTheDocument();
    expect(screen.getByText('요리 추가 완성 +10%')).toBeInTheDocument();
    expect(screen.getByText('해구의 이빨')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '보유 중만 보기' }));
    expect(screen.getByText('진주 상인의 저울')).toBeInTheDocument();
    expect(screen.queryByText('해구의 이빨')).not.toBeInTheDocument();
  });

  it('가방 유물 섹션 — 기본 전체 보기에는 하단 안내가 없고 보유 중만 보기에서 보유가 없으면 수배판 안내를 보인다', () => {
    seed({});
    render(<App />);
    fireEvent.keyDown(document, { key: '2' });
    fireEvent.keyDown(document, { key: '2' });
    fireEvent.keyDown(document, { key: '2' });
    expect(screen.queryByText(/수배판/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '보유 중만 보기' }));
    expect(screen.getByText(/수배판/)).toBeInTheDocument();
  });

  it('도감에서 Tab은 지역 서브탭을 순회한다 — 메뉴 탭과 보기는 그대로다', () => {
    seed({});
    render(<App />);
    fireEvent.keyDown(document, { key: '3' }); // 시작 씬 = 마을
    const zone = () => [...document.querySelectorAll('aside button[aria-pressed="true"]')].at(-1)?.textContent ?? '';
    expect(zone()).toMatch(/^마을/);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(zone()).toMatch(/^태평양/);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); // 역방향
    expect(zone()).toMatch(/^마을/);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); // 처음에서 끝으로
    expect(zone()).not.toMatch(/^마을/);
    expect(screen.getByRole('heading', { name: /^일반 어종/ })).toBeInTheDocument();
    const active = document.querySelector('.pf-tabbar button.active')?.textContent ?? '';
    expect(active).toContain('도감');
  });

  it('네임드 보기에서 Tab은 수배가 있는 해역만 순회한다', () => {
    seed({});
    render(<App />);
    fireEvent.keyDown(document, { key: '3' });
    fireEvent.keyDown(document, { key: '3' }); // 일반 → 네임드
    const zone = () => [...document.querySelectorAll('aside button[aria-pressed="true"]')].at(-1)?.textContent ?? '';
    expect(zone()).toMatch(/^태평양/); // 마을은 수배가 없어 첫 수배 해역을 대신 보인다
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(zone()).toMatch(/^동남아/);
  });

  it('같은 숫자를 다시 누르면 보기가 순환한다 — 가방 물고기→아이템→유물 · 도감 일반→네임드→이벤트', () => {
    seed({});
    render(<App />);
    const active = () => (document.querySelector('.pf-tabbar button.active')?.textContent ?? '')
      .replace(/\s+/g, '');
    fireEvent.keyDown(document, { key: '2' });
    expect(active()).toBe('가방');
    expect(screen.getByRole('button', { name: '물고기' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: '2' });
    expect(active()).toBe('가방');
    expect(screen.getByRole('button', { name: '아이템' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: '2' });
    expect(active()).toBe('가방');
    expect(screen.getByRole('button', { name: '유물' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: '2' });
    expect(active()).toBe('가방');
    expect(screen.getByRole('button', { name: '물고기' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: '3' });
    expect(active()).toBe('도감');
    expect(screen.getByRole('button', { name: '일반' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: '3' });
    expect(screen.getByRole('button', { name: '네임드' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: /^네임드/ })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: '3' });
    expect(within(screen.getByRole('complementary')).getByRole('button', { name: '이벤트' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: /^이벤트 어종/ })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: '3' });
    expect(screen.getByRole('button', { name: '일반' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: /^일반 어종/ })).toBeInTheDocument();
  });

  it('모달이 떠 있으면 아래 레이어가 키를 못 받는다 — 로그인 모달 키 탈취 재발 방지', () => {
    seed({});
    render(<App />);
    clickFurniture('sell'); // 정비 모달 (stage 레이어)
    fireEvent.keyDown(document, { key: '3' });
    // 판매 창의 탭 줄도 pf-tabbar라 활성 탭이 둘이다 — 창 안의 판매 탭을 빼면 앱 탭은 지역 그대로여야 한다
    const active = [...document.querySelectorAll('.pf-tabbar button.active')].map(b => b.textContent);
    expect(active.filter(t => t !== '판매')).toEqual([expect.stringContaining('지역')]);
  });

  it('입력 중에는 단축키가 안 먹는다 — 쿠폰/계정 폼 타이핑 보호', () => {
    seed({});
    render(<App />);
    fireEvent.keyDown(document, { key: '5' });
    const input = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(input, { key: '2' }); // 폼에 포커스가 있는 상태의 키 입력
    expect(document.querySelector('.pf-tabbar button.active')?.textContent).toContain('설정');
    input.remove();
  });

  it('Ctrl/Cmd 조합은 가로채지 않는다 — 브라우저 탭 전환', () => {
    seed({});
    render(<App />);
    fireEvent.keyDown(document, { key: '2', ctrlKey: true });
    expect(document.querySelector('.pf-tabbar button.active')?.textContent).toContain('지역');
  });

  it('v0.4.0 이관분(크기 미상)은 마릿수 한 줄로 접힌다 — 수천 마리여도 줄이 안 는다', () => {
    // v0.4.0 가방은 어종 문자열 배열이라 이관 개체는 전부 size: null이 된다.
    // uid 말고 서로 다른 점이 없으므로 개별 줄로 그릴 근거가 없다.
    const many = Array.from({ length: 2000 }, () => inst('crucian', 'normal', null));
    seed({ bag: [...many, inst('crucian', 'variant', null), inst('crucian', 'normal', 30)] });
    render(<App />);
    clickTab(/^가방/);
    openRow('붕어');

    expect(screen.getByText('×2000')).toBeInTheDocument();  // 일반 미상 묶음
    expect(screen.getByText('×1')).toBeInTheDocument();     // 변이 미상 묶음 (폼은 가른다)
    expect(screen.getByText('30.0cm')).toBeInTheDocument(); // 크기 있는 개체는 그대로 한 줄
    // 개체 줄은 셋뿐 — 크기 1 + 미상 묶음 2
    expect(screen.getAllByText(/^미상$/)).toHaveLength(2);
  });

  it('크기 미상 묶음은 통째로 잠긴다 — 하나씩 고를 근거가 없다', () => {
    seed({ bag: Array.from({ length: 5 }, () => inst('crucian', 'normal', null)) });
    render(<App />);
    clickTab(/^가방/);
    openRow('붕어');
    fireEvent.click(screen.getByLabelText('크기 미상 5마리 잠금'));
    clickFurniture('sell');
    expect(sellButton(0)).toBeDisabled(); // 5마리 전부 판매에서 빠진다
  });

  it('행 안 정렬: 변이가 먼저, 각 무리에서 큰 개체부터', () => {
    seed({ bag: [
      inst('carp', 'normal', 40), inst('carp', 'variant', 12),
      inst('carp', 'normal', 8), inst('carp', 'variant', 33),
    ] });
    render(<App />);
    clickTab(/^가방/);
    openRow('잉어');
    const shown = screen.getAllByText(/cm/).map(e => e.textContent?.replace(/ 상위 .*/, ''));
    // 변이 33 → 변이 12 → 일반 40 → 일반 8
    expect(shown).toEqual(['33.0cm', '12.0cm', '40.0cm', '8.0cm']);
  });

  it('최대 배지는 폼별 — 변이 중 가장 큰 놈도 배지를 받는다', () => {
    // 변이는 "종만 같고 다른 개체" — 도감도 최대 크기를 폼별로 센다.
    // 종 단위로 재면 일반 42cm 때문에 변이 30cm가 배지를 못 받아, 남길 판단 기준과 어긋난다.
    seed({ bag: [
      inst('carp', 'normal', 42), inst('carp', 'normal', 8),
      inst('carp', 'variant', 30), inst('carp', 'variant', 5),
    ] });
    render(<App />);
    clickTab(/^가방/);
    openRow('잉어');
    expect(screen.getAllByRole('img', { name: '최대 크기' })).toHaveLength(2); // 일반 42 + 변이 30
  });

  it('변이는 별도 행이 아니라 같은 행의 배지 — 소계는 폼별 가격 합', () => {
    // 잉어 + 금빛 잉어(변이 배수) = 한 행, 소계는 두 가격의 합
    seed({ bag: [inst('carp', 'normal', 20), inst('carp', 'variant', 35)] });
    render(<App />);
    clickTab(/^가방/);
    openRow('잉어');
    expect(screen.getByText('잉어')).toBeInTheDocument();
    expect(screen.queryByText('금빛 잉어')).not.toBeInTheDocument(); // 행이 갈리지 않는다
    expect(screen.getByText('×2')).toBeInTheDocument();
    expect(screen.getAllByText(`${CARP * (1 + VARIANT_PRICE_MULT)}G`)).toHaveLength(1); // 행 소계 (하단 판매 가능 금액 미노출)
    expect(screen.getByRole('img', { name: '돌연변이' })).toBeInTheDocument(); // 개체 줄의 아이콘
    expect(screen.getAllByRole('img', { name: '최대 크기' })).toHaveLength(2); // 최대는 폼별 — 일반·변이 각각
  });

  it('변이만 골라 파는 것도 개체 단위로 된다', () => {
    seed({ bag: [inst('carp', 'normal', 20), inst('carp', 'variant', 35)] });
    render(<App />);
    clickFurniture('sell');
    fireEvent.click(screen.getByLabelText('잉어 개체 펼치기'));
    expectSellTotal(CARP * (1 + VARIANT_PRICE_MULT), 2);
    fireEvent.click(screen.getByText('20.0cm').closest('[role="button"]')!); // 일반 제외
    expectSellTotal(CARP * VARIANT_PRICE_MULT, 1);
    fireEvent.click(sellButton(1));  // 변이만
    expect(hud()).toMatch(new RegExp(`골드 ${CARP * VARIANT_PRICE_MULT}(?![\\d.,])`));
  });

  it('카드뷰는 보유 마릿수만 보이고, 안 잡은 종은 도감처럼 ???', () => {
    // 잉어 = 보유중 · 붕어 = 잡아봤지만 지금은 없음 · 나머지 = 미발견
    seed({ bag: [inst('carp'), inst('carp'), inst('carp', 'variant')],
           dex: { carp: { normal: rec(2), variant: rec(1) }, crucian: { normal: rec(5) } } });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByRole('button', { name: '카드 보기' })); // 물고기 섹션의 목록/카드 보기 전환 아이콘
    expect(screen.getByLabelText('잉어 일반 2마리 돌연변이 1마리 보유')).toBeInTheDocument();
    expect(screen.getAllByText('???').length).toBeGreaterThan(0); // 미발견 종
    expect(screen.queryByText('30G')).not.toBeInTheDocument();    // 카드엔 값을 안 건다

    // 일반/변이가 한 행 — 흰 글씨 일반, 보라 변이 (행을 둘로 쓰면 카드 높이가 종마다 달라진다)
    const card = screen.getByLabelText('잉어 일반 2마리 돌연변이 1마리 보유');
    const [normal, variant] = [...card.querySelectorAll('span > span')]
      .filter(e => e.textContent?.trim());
    expect(normal.textContent).toBe('2');
    expect(normal.className).toContain('text-text');
    expect(variant.textContent).toBe('1');
    expect(variant.className).toContain('text-mutation');

    // 안 들고 있는 종은 마릿수 줄 자체가 없다 — 가방은 보유 현황만 본다
    const empty = screen.getByLabelText('붕어 미보유');
    expect(empty.textContent).toBe('붕어');
  });

  it('카드뷰 정렬: 보유중 → 발견함 → 미발견, 무리 안에서는 도감 순', () => {
    // 잉어(pond/rare)만 보유, 붕어(pond/common)는 발견만, 나머지는 미발견.
    // 도감 순이면 붕어가 잉어보다 앞이라, 보유 무리가 먼저 오는지로 두 규칙이 갈린다.
    seed({
      bag: [inst('carp')],
      dex: { carp: { normal: rec(1) }, crucian: { normal: rec(3) } },
    });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByRole('button', { name: '카드 보기' }));
    const names = screen.getAllByText(/^(잉어|붕어|\?\?\?)$/).map(e => e.textContent);
    expect(names.slice(0, 3)).toEqual(['잉어', '붕어', '???']); // 보유 → 발견 → 미발견
  });

  it('펼친 행은 탭을 옮겼다 와도 펼친 채다 — 기본은 전부 닫힘', () => {
    seed({ bag: [inst('carp', 'normal', 40)] });
    render(<App />);
    clickTab(/^가방/);
    // 기본 닫힘 — 개체가 바로 보이지 않는다(대량 보유 시 스크롤 방지)
    expect(screen.queryByText('40.0cm')).not.toBeInTheDocument();
    openRow('잉어');
    expect(screen.getByText('40.0cm')).toBeInTheDocument();
    clickTab(/도감/);
    clickTab(/^가방/);
    expect(screen.getByText('40.0cm')).toBeInTheDocument(); // 전역 저장 — 안 잊는다
  });

  it('개체 하나만 잠그면 같은 종의 나머지는 팔린다', () => {
    seed({ bag: [inst('carp', 'normal', 40), inst('carp', 'normal', 10)] });
    render(<App />);
    clickTab(/^가방/);
    openRow('잉어');
    fireEvent.click(screen.getByLabelText('40.0cm 잉어 잠금')); // 큰 놈만 자물쇠
    clickFurniture('sell');
    expectSellTotal(CARP, 1);
    fireEvent.click(sellButton(1)); // 작은 놈 1마리만
    expect(hud()).toMatch(new RegExp(`골드 ${CARP}(?![\\d.,])`));
    expect(hud()).toContain('가방 1 /');
  });

  it('잠금 해제하면 다시 판매 대상', () => {
    seed({ bag: [inst('carp', 'normal', null, true)] });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByLabelText('잉어 전체 잠금 해제')); // 🔓
    clickFurniture('sell');
    expectSellTotal(CARP, 1);
    fireEvent.click(sellButton(1));
    expect(hud()).toMatch(new RegExp(`골드 ${CARP}(?![\\d.,])`));
    expect(hud()).toContain('가방 0 /');
  });

  it('자동 잠금 — 확인 뒤 어종×폼별 가장 큰 1마리만 잠그고 나머지 잠금은 푼다', () => {
    seed({ bag: [
      { ...inst('crucian', 'normal', 12), locked: true }, // 예전 최대 — 이제 더 큰 개체가 있다
      inst('crucian', 'normal', 40),
      inst('crucian', 'variant', 55),
      inst('carp', 'normal', 33),
    ] });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByLabelText('자동 잠금'));
    // 먼저 확인 창 — 풀리는 수를 알려 준다. 정리하기를 눌러야 바뀐다
    expect(screen.getByText(/가장 큰 물고기 한 마리만/)).toBeInTheDocument();
    expect(screen.getByText(/잠금 해제/, { selector: 'span' }).textContent).toContain('1');
    // 확인 창은 무엇이 바뀌는지 물고기 이름과 크기로 알려 준다
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/40\.0cm 붕어/)).toBeInTheDocument();
    expect(within(dialog).getByText(/55\.0cm 돌연변이 붕어/)).toBeInTheDocument();
    expect(within(dialog).getByText(/33\.0cm 잉어/)).toBeInTheDocument();
    expect(within(dialog).getByText(/12\.0cm 붕어/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '정리' }));
    openRow('붕어');
    openRow('잉어');
    expect(screen.getByLabelText('40.0cm 붕어 잠금 해제')).toBeInTheDocument();
    expect(screen.getByLabelText('55.0cm 돌연변이 붕어 잠금 해제')).toBeInTheDocument();
    expect(screen.getByLabelText('33.0cm 잉어 잠금 해제')).toBeInTheDocument();
    // 예전 최대(12cm)는 잠금이 풀렸다
    expect(screen.getByLabelText('12.0cm 붕어 잠금')).toBeInTheDocument();

    // 다시 누르면 정리할 게 없다 — 확인 창 없이 안내만 (멱등)
    fireEvent.click(screen.getByLabelText('자동 잠금'));
    expect(screen.getByText(/정리할 잠금이 없어요/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '정리' })).toBeNull();
  });

  it('자동 잠금 — 정리 대상이 많으면 앞 3마리만 보여 주고 나머지는 외 N마리로 뭉뚱그린다', () => {
    seed({ bag: [
      inst('crucian', 'normal', 40),
      inst('carp', 'normal', 33),
      inst('minnow', 'normal', 12),
      inst('loach', 'normal', 20),
      inst('catfish', 'normal', 50),
    ] });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByLabelText('자동 잠금'));
    const dialog = screen.getByRole('dialog');
    // 큰 것부터 앞 3마리 — 정렬 순서를 고정한다
    expect(within(dialog).getByText(/50\.0cm 메기, 40\.0cm 붕어, 33\.0cm 잉어 외 2마리/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/12\.0cm 피라미/)).toBeNull();
  });

  it('자동 잠금 — 확인 창 내역은 크기 미상을 미상으로, 변이 고유명 경로를 가방 목록과 맞춘다', () => {
    seed({
      bag: [
        { ...inst('crucian', 'variant', 55), size: null },
        inst('carp', 'normal', null),
      ],
      dex: { crucian: { variant: rec(1, 55) } },
    });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByLabelText('자동 잠금'));
    const dialog = screen.getByRole('dialog');
    // 크기 미상은 미상으로 표기하고, 일반 미발견+변이만 보유면 가방과 같은 변이 고유명을 쓴다
    expect(within(dialog).getByText(/미상 돌연변이 황금 붕어/)).toBeInTheDocument();
    expect(within(dialog).getByText(/미상 잉어/)).toBeInTheDocument();
  });

  it('자동 잠금 — 콘텐츠에서 삭제된 어종도 내역의 마릿수에서 빠뜨리지 않는다', () => {
    seed({ bag: [inst('carp', 'normal', 33), inst('ghostfish', 'normal', 20)] });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByLabelText('자동 잠금'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/알 수 없는 물고기/)).toBeInTheDocument();
  });

  it('가공 플랜트선 보유 시 바다에서도 가방 하단 기운 얻기 버튼으로 기운 얻기 창을 연다', () => {
    seed({ boat: MAX_BOAT, location: { kind: 'region', id: 'world' }, bag: [inst('crucian')] });
    render(<App />);
    clickTab(/^가방/);
    fireEvent.click(screen.getByRole('button', { name: '기운 얻기' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { level: 3, name: '기운 얻기' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '판매' })).toBeNull();
    expect(within(dialog).getByRole('group', { name: '등급 선택' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '기운 얻기 (1마리)' })).toBeEnabled();
  });
});

describe('패치노트 (설정 탭)', () => {
  it('설정 탭에 버전별 아코디언 패치노트 — 범주 뱃지 포함', () => {
    seed();
    render(<App />);
    clickTab('설정');
    fireEvent.click(openerButton('패치노트'));
    expect(screen.getByText(/방치 낚시가 좋아졌어요/)).toBeInTheDocument();
    expect(screen.getByText(/클라우드 저장이 생겼어요/)).toBeInTheDocument();
    expect(screen.getAllByText('UI').length).toBeGreaterThan(0); // 범주 뱃지
  });
});

describe('환경 배지', () => {
  it('로컬 빌드(테스트)는 LOCAL DEV 배지를 띄운다 — 운영 가드는 envBadgeLabel이 맡는다', async () => {
    render(<App />);
    expect(await screen.findByRole('status', { name: 'LOCAL DEV 빌드 dev' })).toHaveTextContent('LOCAL DEVdev');
  });
});

// 개발 도구 — 게임 화면 위 8구역 테스트 스튜디오·미니 QA 바(비운영 빌드에서 로컬 오리진 또는 서버 판정). 사이드바는 항상 5탭이다.
describe('개발 도구 패널', () => {
  it('로컬 오리진에서는 ?admin 없이도 버튼과 F9로 스튜디오와 미니 QA 바를 전환한다 — 사이드바 탭은 늘지 않는다', async () => {
    seed();
    render(<App />);
    expect(document.querySelectorAll('.pf-tabbar button')).toHaveLength(TAB_ORDER.length);
    await screen.findByRole('region', { name: '미니 QA 바' });
    fireEvent.keyDown(document, { key: 'F9' });
    expect(screen.getByText('QA STUDIO')).toBeInTheDocument();
    expect(screen.getByText('핵심 QA 원클릭 시나리오')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'F9' });
    expect(screen.queryByText('핵심 QA 원클릭 시나리오')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '미니 QA 바' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '스튜디오 F9' }));
    fireEvent.click(screen.getByRole('button', { name: '이벤트와 시스템' }));
    expect(screen.getByLabelText('대시보드 열기').getAttribute('href')).toBe('/admin/#/admin/overview');
  });

  it('이동과 스탯 구역의 스탯 적용은 debug 명령으로 상태를 바꾼다 (로컬 게이트웨이)', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '스튜디오 F9' }));
    fireEvent.click(screen.getByRole('button', { name: '이동과 스탯' }));
    fireEvent.change(screen.getByLabelText('골드 수량'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '스탯 적용' }));
    expect(await screen.findByLabelText('실행 기록')).toHaveTextContent('스탯 적용');
    expect((screen.getByLabelText('골드 수량') as HTMLInputElement).value).toBe('123456');
  });

  it('스튜디오는 머리줄을 끌어 옮기고 위치를 기억한다 — 8개 구역을 바꿔도 크기가 그대로다', async () => {
    seed();
    render(<App />);
    await screen.findByRole('region', { name: '미니 QA 바' });
    fireEvent.keyDown(document, { key: 'F9' });
    const panel = screen.getByRole('dialog', { name: '테스트 스튜디오' });
    const box = () => ({ left: panel.style.left, top: panel.style.top, w: panel.style.width, h: panel.style.height });
    const before = box();
    const handle = screen.getByText('QA STUDIO');
    fireEvent.pointerDown(handle, { clientX: 500, clientY: 30, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 400, clientY: 130, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 400, clientY: 130, pointerId: 1 });
    expect(parseFloat(box().top)).toBe(parseFloat(before.top) + 100);
    expect(JSON.parse(localStorage.getItem('pf-devtools-pos')!)).toMatchObject({ y: parseFloat(before.top) + 100 });
    const nav = screen.getByRole('navigation', { name: '테스트 스튜디오 구역' });
    for (const name of ['이동과 스탯', '낚시와 방치', '수배와 유물', '부엌과 운세', '옷장과 업적', '길드와 소셜', '이벤트와 시스템']) {
      fireEvent.click(within(nav).getByRole('button', { name }));
      expect([box().w, box().h]).toEqual([before.w, before.h]);
    }
  });

  it('네임드 결투 시나리오는 오프라인에서 DB 전용 안내를 기록하고, QA 패키지 프리셋은 항구로 자동 이동한다', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '스튜디오 F9' }));
    fireEvent.click(screen.getByRole('button', { name: '결투 창 바로 열기' }));
    expect(await screen.findByLabelText('실행 기록')).toHaveTextContent('DB 서버 연결이 필요한 기능이에요.');

    const extraPresetSelect = screen.getByLabelText('추가 QA 프리셋 선택');
    fireEvent.change(extraPresetSelect, { target: { value: 'qa-v020-package' } });
    fireEvent.click(within(extraPresetSelect.parentElement!).getByRole('button', { name: '적용' }));
    await waitFor(() => expect(screen.getByLabelText('실행 기록')).toHaveTextContent('v0.20.0 신콘텐츠 QA 패키지 완료'));
    fireEvent.click(screen.getByRole('button', { name: /^이력 \d+/ }));
    expect(screen.getByLabelText('실행 기록 목록')).toHaveTextContent('거점 이동 (lisbon)');
    expect(screen.getByLabelText('항구')).toBeInTheDocument();
  });
});

describe('의뢰 창 - 메뉴 줄의 의뢰 진입', () => {
  const pressQuests = () => {
    fireEvent.click(screen.getByRole('button', { name: /^메뉴 열기/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^의뢰/ }));
  };
  it('받은 의뢰가 없어도 메뉴 줄의 의뢰를 누르면 의뢰 창이 열리고, 다시 누르면 닫힌다', () => {
    seed();
    render(<App />);
    pressQuests();
    const dialog = screen.getAllByRole('dialog').at(-1)!;
    expect(within(dialog).getByText('의뢰')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '일반 의뢰' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '네임드 토벌' })).toBeInTheDocument();
    pressQuests();
    expect(screen.queryByRole('button', { name: '네임드 토벌' })).not.toBeInTheDocument();
  });
});

describe('스탯창 — 자원 바 클릭 진입 (v0.6.1)', () => {
  const statsDialog = () => screen.getAllByRole('dialog').at(-1)!;
  const openTab = (name: string) => fireEvent.click(within(statsDialog()).getByRole('button', { name }));

  it('클릭하면 요약 탭으로 열리고, 탭마다 배·낚싯대·보너스를 보여 주며 닫기로 닫힌다', () => {
    seed();
    render(<App />);
    fireEvent.click(screen.getByLabelText(/^스탯창 열기/));
    expect(screen.getByText('스탯')).toBeInTheDocument(); // Panel 프레임 제목
    // 요약 — 명성·골드·도감·가방 타일과 기준 해역(마을 Lv.1에서는 진입 가능한 마을 연못)
    const dialog = within(statsDialog());
    expect(dialog.getByText('도감')).toBeInTheDocument();
    expect(dialog.getByText('이 지역 해역')).toBeInTheDocument();
    expect(dialog.getAllByText(/마을 연못/).length).toBeGreaterThan(0);
    expect(dialog.getByRole('meter', { name: '파워' })).toBeInTheDocument();

    openTab('배');
    expect(dialog.getByText('이동 속도')).toBeInTheDocument();
    expect(dialog.getByText('갈 수 있는 곳')).toBeInTheDocument();

    // 낚싯대 — 지역 서브탭과 해역 목록, 고른 해역의 상대 스탯 행
    openTab('낚싯대');
    expect(dialog.getByText('왕복 속도')).toBeInTheDocument();
    expect(dialog.getByText('입질 최소 대기')).toBeInTheDocument();
    expect(dialog.getByText('방치 배수')).toBeInTheDocument();
    expect(dialog.getByRole('row', { name: /마을 연못/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(dialog.getByRole('row', { name: /마을 강/ }));
    expect(dialog.getByRole('row', { name: /마을 강/ })).toHaveAttribute('aria-selected', 'true');
    // 고정 정보 줄의 파워 툴팁 — 게임 스타일 버블(title 툴팁 아님)
    fireEvent.mouseEnter(dialog.getByText('파워', { selector: '[tabindex="0"]' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('요구하는 파워가 달라서');
    fireEvent.mouseLeave(dialog.getByText('파워', { selector: '[tabindex="0"]' }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // 보너스 — 새 게임은 유물·미끼가 없다. 갈래마다 빈 자리를 지킨다
    openTab('보너스');
    expect(dialog.getByText('받는 효과')).toBeInTheDocument();
    expect(dialog.getAllByText('받는 보너스가 없어요.').length).toBeGreaterThan(0);

    fireEvent.click(dialog.getByRole('button', { name: '닫기' }));
    expect(screen.queryByText('받는 효과')).not.toBeInTheDocument();
  });

  it('씬이 바뀌면 스탯창도 닫힌다', () => {
    seed({ location: HOME });
    render(<App />);
    fireEvent.click(screen.getByLabelText(/^스탯창 열기/));
    expect(screen.getByText('스탯')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: '파워' })).toBeInTheDocument();
    // 집 문 → 마을 이동(go) — 모달이 열린 채로 씬 전환
    clickFurniture('exit');
    expect(screen.queryByRole('meter', { name: '파워' })).not.toBeInTheDocument();
  });
});

describe('아이템 — 가방 아이템 섹션', () => {
  it('가방 아이템 섹션은 전체 보기에서 빈 안내 없이 항목 카드를 보이고 보유 중만 보기에서 빈 안내를 보이며 필드에 활성 미끼 오버레이가 없다', () => {
    seed({});
    render(<App />);
    fireEvent.keyDown(document, { key: '2' });
    fireEvent.keyDown(document, { key: '2' }); // 아이템
    expect(screen.queryByText('가진 아이템이 없어요.')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('활성 미끼')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '보유 중만 보기' }));
    expect(screen.getByText('가진 아이템이 없어요.')).toBeInTheDocument();
  });
});

describe('닉네임 (게스트명 표시·변경)', () => {
  it('내 정보 창에서 현재 닉네임이 보이고, 새 이름으로 바꿀 수 있다', async () => {
    seed({});
    render(<App />);
    clickTab(/설정/);
    fireEvent.click(openerButton('내 정보'));
    const current = screen.getByLabelText('현재 닉네임') as HTMLInputElement;
    await waitFor(() => expect(current.value).not.toBe('불러오는 중'));
    expect(current.value).toContain('_');
    fireEvent.click(screen.getByRole('button', { name: '변경' }));
    fireEvent.change(screen.getByLabelText('새 닉네임'), { target: { value: '날치' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(screen.getByLabelText('현재 닉네임')).toHaveValue('날치'));
  });

  it('규칙에 어긋나는 이름은 보내지 않고 안내한다', async () => {
    seed({});
    render(<App />);
    clickTab(/설정/);
    fireEvent.click(openerButton('내 정보'));
    const current = screen.getByLabelText('현재 닉네임') as HTMLInputElement;
    await waitFor(() => expect(current.value).not.toBe('불러오는 중'));
    const before = current.value;
    fireEvent.click(screen.getByRole('button', { name: '변경' }));
    fireEvent.change(screen.getByLabelText('새 닉네임'), { target: { value: '__' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.getByLabelText('현재 닉네임')).toHaveValue(before));
  });

  it('App은 GameView에 profileStatus prop을 직접 전달해 공용 저장소가 비워져도 불러오기 실패와 미설정을 구분한다', async () => {
    seed({});
    const spy = vi.spyOn(LocalGameGateway.prototype, 'getProfile').mockResolvedValueOnce({ ok: false });
    render(<App />);
    clickTab(/설정/);
    await waitFor(() => expect(screen.getByText('불러오기 실패')).toBeInTheDocument());
    act(() => setSharedProfileStatus(null));
    expect(screen.getByText('불러오기 실패')).toBeInTheDocument();
    expect(screen.queryByText('불러오는 중')).not.toBeInTheDocument();
    cleanup();

    spy.mockResolvedValue({ ok: true, nickname: null, devTools: false });
    render(<App />);
    clickTab(/설정/);
    await waitFor(() => expect(screen.getByText('미설정')).toBeInTheDocument());
    act(() => setSharedProfileStatus(null));
    expect(screen.getByText('미설정')).toBeInTheDocument();
    expect(screen.queryByText('불러오는 중')).not.toBeInTheDocument();
    spy.mockRestore();
  });
});

describe('튜토리얼 창 — 트리거마다 한 번', () => {
  it('집 거점에서는 뜨지 않고 마을 야외에 처음 나가면 뜨며, 닫으면 본 것으로 남아 다시 뜨지 않는다', async () => {
    seed({ tutorials: [] });
    const { unmount } = render(<App />);
    expect(screen.queryByRole('dialog', { name: '마을에 오신 걸 환영해요' })).not.toBeInTheDocument();

    fireEvent.click(document.querySelector('[data-facility="exit"]')!);
    const dialog = await screen.findByRole('dialog', { name: '마을에 오신 걸 환영해요' });
    for (let i = 0; i < 3; i++) fireEvent.click(within(dialog).getByRole('button', { name: '다음' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '알겠어요' }));
    expect(screen.queryByRole('dialog', { name: '마을에 오신 걸 환영해요' })).not.toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}').tutorials).toEqual(['village']));
    unmount();
    resetTutorialSession();
    render(<App />);
    expect(screen.queryByRole('dialog', { name: '마을에 오신 걸 환영해요' })).not.toBeInTheDocument();
  });

  it('업데이트 소식 창이 떠 있으면 그 창을 닫은 뒤에 뜬다', async () => {
    localStorage.removeItem('pf-announcements');
    resetAnnouncements();
    seed({ fame: 120, tutorials: [], location: { kind: 'region', id: 'village' } });
    render(<App />);
    expect(screen.getByRole('dialog', { name: '업데이트 소식' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '마을에 오신 걸 환영해요' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('닫기'));
    expect(await screen.findByRole('dialog', { name: '마을에 오신 걸 환영해요' })).toBeInTheDocument();
  });
});

describe('업데이트 소식 창 — 접속 시 이번 버전 소식과 새 설정', () => {
  const news = PATCH_NOTES.find(n => n.version === APP_VERSION)!;
  const unseen = () => { localStorage.removeItem('pf-announcements'); resetAnnouncements(); };
  const stored = () => JSON.parse(localStorage.getItem('pf-announcements') ?? '{}');

  it('기존 플레이어는 소식 → 새 설정 순서로 보고, 고른 그림체가 바로 적용·저장된다', () => {
    unseen();
    seed({ fame: 120, dex: { carp: { normal: rec(3) } } });
    render(<App />);
    expect(screen.getByRole('dialog', { name: '업데이트 소식' })).toBeInTheDocument();
    expect(screen.getByText(`v${news.version}`)).toBeInTheDocument();
    expect(screen.getByText(news.notes[0].text)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /다음/ }));
    expect(screen.getByRole('dialog', { name: '새 설정' })).toBeInTheDocument();
    const v1 = screen.getByRole('radio', { name: /^v1/ });
    const v2 = screen.getByRole('radio', { name: /^v2/ });
    expect(v1).toHaveAttribute('aria-checked', 'true'); // 기본 v1
    fireEvent.click(v2);
    expect(v2).toHaveAttribute('aria-checked', 'true');
    expect(localStorage.getItem('pf-fish-art')).toBe('v2');

    fireEvent.click(screen.getByRole('button', { name: '완료' }));
    expect(screen.queryByRole('dialog', { name: '새 설정' })).not.toBeInTheDocument();
    // 소식은 본 것으로 남고, 질문은 답했다
    expect(stored()).toMatchObject({ lastSeenVersion: APP_VERSION, answered: ['fish-art'] });
  });

  it('소식 창에는 다시 보지 않기 체크가 없고, 닫으면 다음 접속에는 뜨지 않는다', () => {
    unseen();
    seed({ fame: 120 });
    const { unmount } = render(<App />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('닫기'));
    expect(screen.queryByRole('dialog', { name: '업데이트 소식' })).not.toBeInTheDocument();
    expect(stored()).toMatchObject({ lastSeenVersion: APP_VERSION });
    unmount();
    resetWhatsNewSession();
    render(<App />);
    expect(screen.queryByRole('dialog', { name: '업데이트 소식' })).not.toBeInTheDocument();
  });

  it('처음 시작한 플레이어에게는 열지 않고 본 것으로 남긴다', () => {
    unseen();
    seed({});
    render(<App />);
    expect(screen.queryByRole('dialog', { name: '업데이트 소식' })).not.toBeInTheDocument();
    expect(stored()).toMatchObject({ lastSeenVersion: APP_VERSION, answered: ['fish-art'] });
  });

  it('설정 탭에서 최근 소식을 체크 없이 다시 볼 수 있다', () => {
    seed({ fame: 120 });
    render(<App />);
    clickTab('설정');
    fireEvent.click(openerButton('패치노트'));
    fireEvent.click(screen.getByRole('button', { name: '최근 소식 다시 보기' }));
    expect(screen.getByRole('dialog', { name: '업데이트 소식' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(screen.queryByRole('dialog', { name: '업데이트 소식' })).not.toBeInTheDocument();
  });
});

describe('운영 빌드 개발 도구 제거', () => {
  it('DEPLOY_ENV가 production이면 ?admin이 있어도 개발 도구 버튼·환경 배지·제한 화면이 마운트되지 않는다', async () => {
    window.history.replaceState({}, '', '/?admin=1');
    vi.resetModules();
    vi.doMock('./buildId', () => ({
      BUILD_ID: 'prodsha1',
      BUILD_LABEL: 'prodsha',
      DEPLOY_ENV: 'production',
    }));
    try {
      const { default: ProdApp } = await import('./App');
      render(<ProdApp />);
      await act(async () => { await Promise.resolve(); });
      expect(screen.queryByRole('button', { name: '개발 도구' })).not.toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByText(/운영 서버다/)).not.toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'F9' });
      expect(screen.queryByRole('dialog', { name: '개발 도구' })).not.toBeInTheDocument();
    } finally {
      vi.doUnmock('./buildId');
      vi.resetModules();
      window.history.replaceState({}, '', '/');
    }
  });
});

describe('포구 출항 차단 후 로그인 복귀', () => {
  async function renderCloudReturn({
    save,
    landing,
    lastPosition,
    pendingSail,
    accountLookup = { status: 'account', email: 'sailor@example.test' },
  }: {
    save: Partial<GameState>;
    landing: { tag: string; error: string | null } | null;
    lastPosition: { region: RegionId; x: number; y: number } | null;
    pendingSail: boolean;
    accountLookup?: { status: 'account'; email: string } | { status: 'guest' } | { status: 'failed' };
  }) {
    seed(save);
    if (pendingSail) sessionStorage.setItem('pf-sail-return', 'world');
    else sessionStorage.removeItem('pf-sail-return');

    const seenField: { region?: RegionId; initialPos?: Point } = {};
    vi.resetModules();
    vi.doMock('./platform/api', async importActual => {
      const actual = await importActual<typeof import('./platform/api')>();
      const base = actual.createApi();
      Object.defineProperties(base.auth, {
        isConfigured: { value: true, configurable: true },
        ensureSession: { value: async () => 'uid-sail-return', configurable: true },
        currentAccount: { value: async () => accountLookup, configurable: true },
        takeGoogleLanding: { value: () => landing, configurable: true },
      });
      return {
        ...actual,
        readLastPosition: async () => lastPosition,
        api: base,
      };
    });
    vi.doMock('./presentation/layouts/game-stage/Field', async importActual => {
      const actual = await importActual<typeof import('./presentation/layouts/game-stage/Field')>();
      const Wrapped = (props: Parameters<typeof actual.default>[0]) => {
        seenField.region = props.region;
        seenField.initialPos = props.initialPos;
        return actual.default(props);
      };
      return { default: Wrapped };
    });

    try {
      const { default: CloudApp } = await import('./App');
      render(<CloudApp />);
      await waitFor(() => {
        expect(screen.queryByRole('status', { name: /불러오는 중/ })).not.toBeInTheDocument();
        expect(seenField.region).toBeDefined();
      });
      return { seenField };
    } finally {
      vi.doUnmock('./platform/api');
      vi.doUnmock('./presentation/layouts/game-stage/Field');
    }
  }

  afterEach(() => {
    sessionStorage.clear();
    vi.resetModules();
  });

  it('link-guest 복귀 시 출항 대기가 있고 배를 보유하면 대양 출항 좌표로 바로 이동한다', async () => {
    const { seenField } = await renderCloudReturn({
      save: { boat: 1, location: { kind: 'region', id: 'village' } },
      landing: { tag: 'link-guest', error: null },
      lastPosition: { region: 'village', x: 100, y: 120 },
      pendingSail: true,
    });
    await waitFor(() => expect(seenField.region).toBe('world'));
    expect(seenField.initialPos).toEqual(HARBORS.harbor.departure);
    expect(sessionStorage.getItem('pf-sail-return')).toBeNull();
    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY)!) as GameState;
      expect(saved.location).toEqual({ kind: 'region', id: 'world' });
    });
  });

  it('sign-in 덮어쓰기 복귀 시에도 출항 대기가 있고 배를 보유하면 대양 출항 좌표로 바로 이동한다', async () => {
    const { seenField } = await renderCloudReturn({
      save: { boat: 2, location: { kind: 'region', id: 'village' } },
      landing: { tag: 'sign-in', error: null },
      lastPosition: { region: 'village', x: 100, y: 120 },
      pendingSail: true,
    });
    await waitFor(() => expect(seenField.region).toBe('world'));
    expect(seenField.initialPos).toEqual(HARBORS.harbor.departure);
    expect(sessionStorage.getItem('pf-sail-return')).toBeNull();
  });

  it('다른 계정 로그인 후 배가 없으면 대양으로 이동하지 않고 대기 표지만 지운다', async () => {
    const { seenField } = await renderCloudReturn({
      save: { boat: 0, location: { kind: 'region', id: 'village' } },
      landing: { tag: 'sign-in', error: null },
      lastPosition: { region: 'village', x: 100, y: 120 },
      pendingSail: true,
    });
    await waitFor(() => expect(sessionStorage.getItem('pf-sail-return')).toBeNull());
    expect(seenField.region).toBe('village');
  });

  it('로그인한 계정이 이미 대양에 있으면 마지막 위치를 유지하고 대기 표지만 지운다', async () => {
    const worldLast = { region: 'world' as const, x: 10128, y: 1851 };
    const expectedResume = resumePoint('world', worldLast);
    const { seenField } = await renderCloudReturn({
      save: { boat: 1, location: { kind: 'region', id: 'world' } },
      landing: { tag: 'sign-in', error: null },
      lastPosition: worldLast,
      pendingSail: true,
    });
    await waitFor(() => expect(sessionStorage.getItem('pf-sail-return')).toBeNull());
    expect(seenField.region).toBe('world');
    expect(seenField.initialPos).toEqual(expectedResume);
  });

  it('출항 대기 표지가 없는 일반 로그인은 기존 마지막 위치 복원을 따른다', async () => {
    const villageLast = { region: 'village' as const, x: 100, y: 120 };
    const expectedResume = resumePoint('village', villageLast);
    const { seenField } = await renderCloudReturn({
      save: { boat: 1, location: { kind: 'region', id: 'village' } },
      landing: { tag: 'sign-in', error: null },
      lastPosition: villageLast,
      pendingSail: false,
    });
    await waitFor(() => expect(seenField.initialPos).toEqual(expectedResume));
    expect(seenField.region).toBe('village');
  });

  it('계정 확인에 실패해도 출항 대기 표지를 소비하고 기존 마지막 위치 복원을 완료한다', async () => {
    const villageLast = { region: 'village' as const, x: 100, y: 120 };
    const expectedResume = resumePoint('village', villageLast);
    const { seenField } = await renderCloudReturn({
      save: { boat: 1, location: { kind: 'region', id: 'village' } },
      landing: { tag: 'link-guest', error: null },
      lastPosition: villageLast,
      pendingSail: true,
      accountLookup: { status: 'failed' },
    });
    await waitFor(() => expect(sessionStorage.getItem('pf-sail-return')).toBeNull());
    await waitFor(() => expect(seenField.initialPos).toEqual(expectedResume));
    expect(seenField.region).toBe('village');
  });

  it('초기 세이브 로드 전 이용약관 동의 차단 시 전용 불투명 진입 화면 위에 모달을 띄운다', async () => {
    seed({});
    vi.resetModules();
    vi.doMock('./platform/api', async importActual => {
      const actual = await importActual<typeof import('./platform/api')>();
      const base = actual.createApi();
      Object.defineProperties(base.auth, {
        isConfigured: { value: true, configurable: true },
        ensureSession: { value: async () => 'uid-consent-entry', configurable: true },
        currentAccount: { value: async () => ({ status: 'account', email: 'me@example.com' }), configurable: true },
        getAccountConsent: {
          value: async () => ({ required: true, version: '2026-11-25', effectiveAt: '2026-11-25T00:00:00.000Z' }),
          configurable: true,
        },
      });
      return {
        ...actual,
        readLastPosition: async () => null,
        api: base,
      };
    });

    try {
      const { default: CloudApp } = await import('./App');
      render(<CloudApp />);
      await waitFor(() => expect(screen.getByRole('dialog', { name: '이용약관 동의' })).toBeInTheDocument());
      expect(screen.getByText('PIXEL FISHING')).toBeInTheDocument();
      expect(screen.getByText('2026년 11월 25일부터 이용약관이 시행돼요.')).toBeInTheDocument();
    } finally {
      vi.doUnmock('./platform/api');
    }
  });

  it('익명 세션 확보가 429로 실패하면 혼잡 안내 차단 모달을 띄우고 저장 실패 모달은 띄우지 않는다', async () => {
    seed({});
    vi.resetModules();
    vi.doMock('./platform/api', async importActual => {
      const actual = await importActual<typeof import('./platform/api')>();
      const { AppError } = await import('./core/errors');
      const base = actual.createApi();
      Object.defineProperties(base.auth, {
        isConfigured: { value: true, configurable: true },
        ensureSession: {
          value: async () => {
            throw new AppError('rate-limited', '요청이 너무 잦아요. 잠시 뒤 다시 시도해 주세요.', {
              status: 429,
              code: 'rate_limited',
            });
          },
          configurable: true,
        },
      });
      return {
        ...actual,
        readLastPosition: async () => null,
        api: base,
      };
    });

    try {
      const { default: CloudApp } = await import('./App');
      render(<CloudApp />);
      await waitFor(() =>
        expect(screen.getByText('같은 네트워크에서 접속이 잠시 몰려 있어요. 잠시 뒤 다시 시도해 주세요.')).toBeInTheDocument(),
      );
      expect(screen.getByRole('dialog', { name: '접속이 몰려 있어요' })).toBeInTheDocument();
      expect(screen.queryByText('서버에 연결하지 못해 이번 행동이 저장되지 않았어요.')).not.toBeInTheDocument();
    } finally {
      vi.doUnmock('./platform/api');
    }
  });
});

describe('개발 도구 순간이동 회귀', () => {
  it('배 0단계에서 상위 해역 자동 배 승급 순간이동이 첫 클릭에 즉시 성공한다', async () => {
    seed({ boat: 0, location: { kind: 'region', id: 'village' } });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '스튜디오 F9' }));
    const nav = await screen.findByRole('navigation', { name: '테스트 스튜디오 구역' });
    fireEvent.click(within(nav).getByRole('button', { name: '이동과 스탯' }));

    fireEvent.click(screen.getByRole('button', { name: /마리아나 해구/ }));

    await waitFor(() => {
      expect(screen.getByLabelText('대양')).toBeInTheDocument();
    });
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY)!) as GameState;
    expect(saved.boat).toBeGreaterThanOrEqual(2);
    expect(saved.location).toEqual({ kind: 'region', id: 'world' });
    expect(screen.getByRole('log')).not.toHaveTextContent('배 단계가 부족해요');
  });

  it('강태공 분지 호수 대회장 순간이동은 enterEventZone으로 championship 씬에 진입한다', async () => {
    seed({ boat: 1, location: { kind: 'region', id: 'village' } });
    const origDispatch = LocalGameGateway.prototype.dispatch;
    const dispatchSpy = vi.spyOn(LocalGameGateway.prototype, 'dispatch').mockImplementation(function (this: LocalGameGateway, action) {
      if (action.type === 'enterEventZone') {
        const next: GameState = { ...this.load(), location: { kind: 'region', id: 'championship' } };
        return { status: 'ok', state: next, result: { type: 'none' } };
      }
      return origDispatch.call(this, action);
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '스튜디오 F9' }));
    const nav = await screen.findByRole('navigation', { name: '테스트 스튜디오 구역' });
    fireEvent.click(within(nav).getByRole('button', { name: '이동과 스탯' }));

    fireEvent.click(screen.getByRole('button', { name: /강태공 분지 호수/ }));

    await waitFor(() => {
      expect(dispatchSpy).toHaveBeenCalledWith({ type: 'enterEventZone' });
    });
    await waitFor(() => {
      expect(screen.getByLabelText('분지 호수')).toBeInTheDocument();
    });
    expect(screen.getByRole('log')).toHaveTextContent('강태공 분지 호수에 도착했어요.');
  });
});

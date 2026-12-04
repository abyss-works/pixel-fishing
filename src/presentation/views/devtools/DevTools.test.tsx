// 개발 도구 8구역 QA 스튜디오 셸·미니 바·우측 도킹·자동 접힘·로그 바·운영 가드 UI 검증.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DevTools from './DevTools';
import { DevEnvContext, devEnvOf } from './devEnv';
import { PANEL_MODE_KEY } from './panelPosition';
import { api } from '../../../platform/api';
import { newState } from '../../../game/rules/logic';
import type { DevUiBridge } from '../../../features/devtools/model/bridge';
import { resetKeyScopes } from '../../ui/hotkeys';
import { resetTimeOverride, getPhaseOverride } from '../../../features/gameplay/service/timeOverride';

beforeEach(() => {
  localStorage.clear();
  resetTimeOverride();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetKeyScopes();
  resetTimeOverride();
});

const renderPanel = (env: string, extraProps: Partial<Parameters<typeof DevTools>[0]> = {}) => {
  const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
  render(
    <DevEnvContext.Provider value={devEnvOf(env)}>
      <DevTools game={newState()} dispatch={dispatch} setToast={() => {}} granted={false} {...extraProps} />
    </DevEnvContext.Provider>,
  );
  return { dispatch };
};

const showStudio = (env: string, extraProps: Partial<Parameters<typeof DevTools>[0]> = {}) => {
  const res = renderPanel(env, extraProps);
  fireEvent.click(screen.getByRole('button', { name: '스튜디오 F9' }));
  return res;
};

describe('개발 도구 운영 가드', () => {
  it('운영(production) 환경에서는 granted가 참이어도 버튼과 스튜디오를 렌더링하지 않고 F9도 무시한다', () => {
    renderPanel('production', { granted: true });
    expect(screen.queryByRole('button', { name: '개발 도구' })).toBeNull();
    fireEvent.keyDown(document, { key: 'F9' });
    expect(screen.queryByRole('dialog', { name: '테스트 스튜디오' })).toBeNull();
    expect(screen.queryByRole('region', { name: '미니 QA 바' })).toBeNull();
  });

  it('알 수 없는 환경도 렌더링하지 않는다', () => {
    renderPanel('', { granted: true });
    expect(screen.queryByRole('button', { name: '개발 도구' })).toBeNull();
  });

  it('스테이징(preview)이면 제한 안내 없이 원클릭 시나리오 구역부터 열린다', () => {
    showStudio('preview');
    expect(screen.queryByText(/운영 서버다/)).toBeNull();
    expect(screen.getByText('핵심 QA 원클릭 시나리오')).toBeInTheDocument();
  });
});

describe('4종 모드 전환 · 단축키 · 도킹', () => {
  it('런처 클릭·F9·Esc로 스튜디오 ↔ 미니 QA 바 ↔ 접힘 상태를 전환한다', () => {
    renderPanel('preview');
    // 초기 mini: 상단 미니 QA 바 즉시 노출
    expect(screen.getByRole('region', { name: '미니 QA 바' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '테스트 스튜디오' })).toBeNull();

    // F9 -> studio 열림 (상단 미니 QA 바 공존)
    fireEvent.keyDown(document, { key: 'F9' });
    expect(screen.getByRole('dialog', { name: '테스트 스튜디오' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '미니 QA 바' })).toBeInTheDocument();
    expect(localStorage.getItem(PANEL_MODE_KEY)).toBe('studio');

    // F9 -> mini 바 전환
    fireEvent.keyDown(document, { key: 'F9' });
    expect(screen.queryByRole('dialog', { name: '테스트 스튜디오' })).toBeNull();
    expect(screen.getByRole('region', { name: '미니 QA 바' })).toBeInTheDocument();
    expect(localStorage.getItem(PANEL_MODE_KEY)).toBe('mini');

    // 미니 바에서 스튜디오 재열기
    fireEvent.click(screen.getByRole('button', { name: '스튜디오 F9' }));
    expect(screen.getByRole('dialog', { name: '테스트 스튜디오' })).toBeInTheDocument();

    // Esc -> 스튜디오가 열려 있으면 mini로 접힘
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '테스트 스튜디오' })).toBeNull();
    expect(screen.getByRole('region', { name: '미니 QA 바' })).toBeInTheDocument();

    // 미니 바 접기 -> collapsed 칩 복귀
    fireEvent.click(screen.getByRole('button', { name: '미니 바 접기' }));
    expect(screen.queryByRole('region', { name: '미니 QA 바' })).toBeNull();
    expect(screen.getByRole('button', { name: '개발 도구' })).toBeInTheDocument();
    expect(localStorage.getItem(PANEL_MODE_KEY)).toBe('collapsed');
  });

  it('중앙 스튜디오 ↔ 우측 도킹 전환과 저장된 모드 복원이 동작한다', () => {
    showStudio('local');
    const dialog = screen.getByRole('dialog', { name: '테스트 스튜디오' });
    expect(dialog.style.width).not.toBe('');

    // 우측 도킹으로 전환
    fireEvent.click(screen.getByRole('button', { name: '우측 도킹' }));
    expect(localStorage.getItem(PANEL_MODE_KEY)).toBe('dock-right');
    expect(dialog.className).toContain('right-2');
    expect(dialog.style.width).toBe('');
    expect(screen.getByRole('button', { name: '중앙 창' })).toBeInTheDocument();

    // 중앙 창으로 복귀
    fireEvent.click(screen.getByRole('button', { name: '중앙 창' }));
    expect(localStorage.getItem(PANEL_MODE_KEY)).toBe('studio');
    expect(dialog.style.width).not.toBe('');
    expect(screen.getByRole('button', { name: '우측 도킹' })).toBeInTheDocument();
  });
});

describe('8개 구역 탭 전환 및 핵심 기능', () => {
  it('8개 구역 메뉴를 차례로 전환하면 각 구역 본문이 표시된다', () => {
    showStudio('local');
    const nav = screen.getByRole('navigation', { name: '테스트 스튜디오 구역' });

    const cases: [string, RegExp][] = [
      ['원클릭 시나리오', /핵심 QA 원클릭 시나리오/],
      ['이동과 스탯', /스탯과 명성 파워 보너스/],
      ['낚시와 방치', /방치 시뮬레이터/],
      ['수배와 유물', /네임드 결투 테스트기/],
      ['부엌과 운세', /재료와 요리 일괄 지급/],
      ['옷장과 업적', /옷장과 외형 치장/],
      ['길드와 소셜', /길드 1인 샌드박스/],
      ['이벤트와 시스템', /라이브 이벤트 3종 샌드박스/],
    ];

    for (const [label, expected] of cases) {
      fireEvent.click(within(nav).getByRole('button', { name: label }));
      expect(screen.getByText(expected)).toBeInTheDocument();
    }
  });

  it('상단 키워드 검색과 지우기 버튼이 프리셋·시나리오를 필터링한다', () => {
    showStudio('local');
    const searchInput = screen.getByLabelText('테스트 스튜디오 검색');
    fireEvent.change(searchInput, { target: { value: 'v0.20' } });
    expect(screen.getByText('v0.20.0 신콘텐츠 QA 패키지')).toBeInTheDocument();
    expect(screen.queryByText('네임드 결투 바로 열기')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '지우기' }));
    expect((searchInput as HTMLInputElement).value).toBe('');
    expect(screen.getByText('네임드 결투 바로 열기')).toBeInTheDocument();
  });

  it('이동과 스탯 구역에서 낮/밤 3단 스위치·로컬 시각 슬라이더·순간이동이 동작한다', async () => {
    const onTeleportBase = vi.fn().mockResolvedValue(true);
    const onTeleportSpot = vi.fn().mockResolvedValue(true);
    showStudio('preview', {
      onTeleportBase,
      onTeleportSpot,
      accountInfo: { isGuest: false, email: 'qa@example.test', uid: 'qa-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: '이동과 스탯' }));

    expect(screen.queryByLabelText('주기 내 시각 (10게임분)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '밤 고정' }));
    expect(getPhaseOverride()).toBe('night');
    fireEvent.click(screen.getByRole('button', { name: '낮 고정' }));
    expect(getPhaseOverride()).toBe('day');
    fireEvent.click(screen.getByRole('button', { name: '실제' }));
    expect(getPhaseOverride()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /부산항/ }));
    await waitFor(() => expect(onTeleportBase).toHaveBeenCalledWith('harbor'));
    fireEvent.click(screen.getByRole('button', { name: /마닐라항/ }));
    await waitFor(() => expect(onTeleportBase).toHaveBeenCalledWith('manila', { skipBoatCheck: true }));
    fireEvent.click(screen.getByRole('button', { name: /마을 연못/ }));
    await waitFor(() => expect(onTeleportSpot).toHaveBeenCalledWith('pond'));
    fireEvent.click(screen.getByRole('button', { name: /마리아나 해구/ }));
    await waitFor(() => expect(onTeleportSpot).toHaveBeenCalledWith('deep', { skipBoatCheck: true }));

    cleanup();
    localStorage.clear();
    showStudio('local');
    fireEvent.click(screen.getByRole('button', { name: '이동과 스탯' }));
    const slider = screen.getByLabelText('주기 내 시각 (10게임분)') as HTMLInputElement;
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('143');
    fireEvent.change(slider, { target: { value: '132' } });
    expect(screen.getByText('22:00')).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: '36' } });
    expect(screen.getByText('06:00')).toBeInTheDocument();
  });

  it('부엌과 운세 구역의 운세 21종 전환 UI가 fortune.set 명령을 보낸다', async () => {
    const { dispatch } = showStudio('preview');
    fireEvent.click(screen.getByRole('button', { name: '부엌과 운세' }));
    const select = screen.getByLabelText('오늘의 운세 선택') as HTMLSelectElement;
    expect(select.options).toHaveLength(21);
    fireEvent.change(select, { target: { value: 'grand-catch:5' } });
    fireEvent.click(within(select.parentElement!).getByRole('button', { name: '적용' }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({
      type: 'debug',
      command: 'fortune.set',
      args: { kind: 'grand-catch', index: 5 },
    }));
  });

  it('시나리오 실행 시 onStateSynced·브리지 호출 후 자동으로 미니 QA 바로 접힌다', async () => {
    const syncedState = { ...newState(), gold: 9999 };
    const qaSpy = vi.spyOn(api.dev, 'qa').mockResolvedValue({
      ok: true,
      msg: '방치 정산 완료',
      state: syncedState,
      version: 5,
      summary: {
        from: '2026-12-03T00:00:00.000Z',
        to: '2026-12-03T02:00:00.000Z',
        awayMs: 7_200_000,
        catches: 12,
        value: 1200,
        fame: 60,
        perHour: { catches: 6, value: 600, fame: 30 },
        grades: [],
        variants: { count: 0, share: 0 },
        newFish: [],
        released: { count: 0, value: 0 },
        extracted: {
          count: 0,
          energy: { common: 0, rare: 0, epic: 0, legendary: 0 },
        },
        bagFullAfterMs: null,
        spot: 'pond',
      },
    });
    const onStateSynced = vi.fn();
    const bridge: DevUiBridge = {
      openEncounter: vi.fn(),
      openAwayReport: vi.fn(),
      openFacility: vi.fn(),
      openOverlay: vi.fn(),
    };
    showStudio('preview', { onStateSynced, bridgeRef: { current: bridge } });

    fireEvent.click(screen.getByRole('button', { name: '즉시 정산 후 보고서 열기' }));

    await waitFor(() => expect(qaSpy).toHaveBeenCalledWith(expect.objectContaining({ op: 'idle.settleNow' })));
    await waitFor(() => expect(onStateSynced).toHaveBeenCalledWith(syncedState));
    expect(bridge.openAwayReport).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: '테스트 스튜디오' })).toBeNull();
    expect(screen.getByRole('region', { name: '미니 QA 바' })).toBeInTheDocument();
  });

  it('이벤트와 시스템 구역의 스냅샷·계정 도구 3종 및 하단 1줄 로그 펼치기·비우기가 동작한다', async () => {
    const promoteSpy = vi.spyOn(api.dev, 'promoteTestAccount')
      .mockResolvedValueOnce({ ok: true, email: 'qa-stage@pixel-fishing.test', isAnonymous: false })
      .mockResolvedValueOnce({ ok: false, msg: 'already permanent' });
    const resetState = { ...newState(), gold: 777 };
    const resetSpy = vi.spyOn(api.dev, 'resetDevAccount').mockResolvedValue({ state: resetState, version: 3 });
    const signOutSpy = vi.spyOn(api.auth, 'signOut').mockResolvedValue();
    const onAccountPromoted = vi.fn();
    const onAccountReset = vi.fn();
    const onReload = vi.fn();

    const { dispatch } = showStudio('preview', { onAccountPromoted, onAccountReset, onReload });
    fireEvent.click(screen.getByRole('button', { name: '이벤트와 시스템' }));

    // 스냅샷 저장·복원
    fireEvent.change(screen.getByLabelText('스냅샷 이름'), { target: { value: '백업1' } });
    fireEvent.click(screen.getByRole('button', { name: '현재 상태 저장' }));
    expect(screen.getByText('백업1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '복원' }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: 'debug',
      command: 'snapshot.restore',
    })));

    // 계정 도구 3종
    fireEvent.click(screen.getByRole('button', { name: '정식 계정 승격' }));
    await waitFor(() => expect(onAccountPromoted).toHaveBeenCalledWith('qa-stage@pixel-fishing.test'));
    expect(screen.getByLabelText('실행 기록')).toHaveTextContent('테스트 정식 계정 승격 (qa-stage@pixel-fishing.test)');

    fireEvent.click(screen.getByRole('button', { name: '정식 계정 승격' }));
    await waitFor(() => expect(promoteSpy).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText('실행 기록')).toHaveTextContent('테스트 정식 계정 승격 실패: already permanent');

    fireEvent.click(screen.getByRole('button', { name: '현재 계정 완전 초기화' }));
    await waitFor(() => expect(onAccountReset).toHaveBeenCalledWith(resetState));
    expect(resetSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '새 게스트 시작' }));
    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
    expect(signOutSpy).toHaveBeenCalledTimes(1);

    // 평소에는 1줄 접힘 상태
    expect(screen.queryByLabelText('실행 기록 목록')).toBeNull();

    // 이력 버튼 클릭 시 전체 로그 목록 표시
    fireEvent.click(screen.getByRole('button', { name: /^이력 \d+/ }));
    const logList = screen.getByLabelText('실행 기록 목록');
    expect(logList).toHaveTextContent('새 게스트 시작');
    expect(logList).toHaveTextContent('현재 계정 초기화 (v3)');
    expect(logList).toHaveTextContent('테스트 정식 계정 승격 실패: already permanent');

    // 비우기 클릭 시 0건으로 초기화
    fireEvent.click(screen.getByRole('button', { name: '비우기' }));
    expect(screen.getByLabelText('실행 기록')).toHaveTextContent('이력 0');
  });

  it('이사 코드 대화상자는 스튜디오 밖 devtools 층에 열리고 토스트는 해요체를 쓴다', async () => {
    const setToast = vi.fn();
    const writeText = vi.fn().mockRejectedValueOnce(new Error('blocked')).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { dispatch } = showStudio('local', { setToast });
    fireEvent.click(screen.getByRole('button', { name: '이벤트와 시스템' }));

    const studioPanel = screen.getByRole('dialog', { name: '테스트 스튜디오' });
    fireEvent.click(screen.getByRole('button', { name: '이사 코드 내보내기' }));
    const noticeDialog = await screen.findByRole('dialog', { name: '이사 코드' });
    expect(studioPanel).not.toContainElement(noticeDialog);
    expect(noticeDialog.parentElement!.className).toContain('z-(--z-devtools)');
    const exportedCode = (screen.getByLabelText('복사할 값') as HTMLTextAreaElement).value;
    fireEvent.click(screen.getByRole('button', { name: '확인' }));

    fireEvent.click(screen.getByRole('button', { name: '이사 코드 내보내기' }));
    await waitFor(() => expect(setToast).toHaveBeenCalledWith('이사 코드를 클립보드에 복사했어요.'));

    fireEvent.click(screen.getByRole('button', { name: '이사 코드 불러오기' }));
    const inputDialog = await screen.findByRole('dialog', { name: '이사 코드 불러오기' });
    expect(studioPanel).not.toContainElement(inputDialog);
    expect(inputDialog.parentElement!.className).toContain('z-(--z-devtools)');
    fireEvent.change(screen.getByLabelText('이사 코드'), { target: { value: 'invalid-base64' } });
    fireEvent.click(screen.getByRole('button', { name: '불러오기' }));
    await waitFor(() => expect(setToast).toHaveBeenCalledWith('이사 코드가 올바르지 않아요.', 'warn'));

    fireEvent.click(screen.getByRole('button', { name: '이사 코드 불러오기' }));
    fireEvent.change(await screen.findByLabelText('이사 코드'), { target: { value: exportedCode } });
    fireEvent.click(screen.getByRole('button', { name: '불러오기' }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'import' })));
    await waitFor(() => expect(setToast).toHaveBeenCalledWith('세이브를 불러왔어요.'));
  });

  it('시청 완료된 튜토리얼을 다시 열 때 tutorial.set으로 본 기록을 먼저 해제한 뒤 오버레이를 연다', async () => {
    const order: string[] = [];
    const bridge: DevUiBridge = {
      openEncounter: vi.fn(),
      openAwayReport: vi.fn(),
      openFacility: vi.fn(),
      openOverlay: vi.fn((target, arg) => {
        order.push(`overlay:${target}:${arg ?? ''}`);
      }),
    };
    const dispatch = vi.fn().mockImplementation(async action => {
      if (action.type === 'debug' && action.command === 'tutorial.set') {
        order.push(`debug:${action.command}:${String(action.args?.id)}:${String(action.args?.seen)}`);
      }
      return { status: 'ok', state: newState(), result: { type: 'none' } };
    });

    showStudio('preview', {
      game: { ...newState(), tutorials: ['village', 'sea'] },
      dispatch,
      bridgeRef: { current: bridge },
    });
    fireEvent.click(screen.getByRole('button', { name: '이벤트와 시스템' }));

    fireEvent.click(screen.getByRole('button', { name: '해당 튜토리얼 열기' }));

    await waitFor(() => expect(bridge.openOverlay).toHaveBeenCalledWith('tutorial', 'village'));
    expect(dispatch).toHaveBeenCalledWith({
      type: 'debug',
      command: 'tutorial.set',
      args: { id: 'village', seen: false },
    });
    expect(order).toEqual([
      'debug:tutorial.set:village:false',
      'overlay:tutorial:village',
    ]);
    expect(screen.queryByRole('dialog', { name: '테스트 스튜디오' })).toBeNull();
    expect(screen.getByRole('region', { name: '미니 QA 바' })).toBeInTheDocument();
  });

  it('3구역 즉시 캐치 시뮬레이션이 선택한 해역·판정으로 연속 catch 액션을 실행하고 결과를 표시한다', async () => {
    const setToast = vi.fn();
    const dispatch = vi.fn().mockResolvedValue({
      status: 'ok',
      state: newState(),
      result: {
        type: 'catch',
        fishId: 'crucian',
        uid: 'u1',
        info: { size: 22, form: 'variant', percentile: 5, isBig: true, isNew: true },
        released: [],
      },
    });
    showStudio('local', { dispatch, setToast });
    fireEvent.click(screen.getByRole('button', { name: '낚시와 방치' }));

    fireEvent.change(screen.getByLabelText('즉시 캐치 해역'), { target: { value: 'pond' } });
    fireEvent.click(screen.getByRole('button', { name: 'GOOD' }));
    fireEvent.click(screen.getByRole('button', { name: '10회 캐치' }));

    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(10));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: 'catch',
      spot: 'pond',
      judgment: 'good',
    }));
    expect(screen.getAllByText(/마을 연못 GOOD 10\/10회 성공/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByLabelText('실행 기록')).toHaveTextContent('마을 연못 GOOD 10/10회 성공');
    expect(setToast).toHaveBeenCalledWith(expect.stringContaining('10/10회 성공'), undefined);
  });

  it('게스트가 마을 밖 해역 즉시 캐치를 실행하면 자동 승격 없이 안내 로그만 남기고 중단한다', async () => {
    const promoteSpy = vi.spyOn(api.dev, 'promoteTestAccount');
    const setToast = vi.fn();
    const { dispatch } = showStudio('preview', {
      setToast,
      accountInfo: { isGuest: true, email: null, uid: 'guest-catch-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: '낚시와 방치' }));

    fireEvent.change(screen.getByLabelText('즉시 캐치 해역'), { target: { value: 'deep' } });
    fireEvent.click(screen.getByRole('button', { name: '1회 캐치' }));

    expect(promoteSpy).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(screen.getByLabelText('실행 기록')).toHaveTextContent(
      '게스트 상태에서는 마을 연못만 시험할 수 있습니다. 미니 바에서 [정식 승격] 후 실행하세요',
    );
  });

  it('6구역 누적 보너스 단계 맞춤 버튼이 achievement.setCounter를 단계 목표값으로 실행한다', async () => {
    const { dispatch } = showStudio('preview');
    fireEvent.click(screen.getByRole('button', { name: '옷장과 업적' }));

    const seriesSelect = screen.getByLabelText('누적 보너스 계열 선택') as HTMLSelectElement;
    expect(seriesSelect.options.length).toBeGreaterThanOrEqual(9);
    fireEvent.change(seriesSelect, { target: { value: 'bonus-catch-perfect' } });

    fireEvent.click(screen.getByRole('button', { name: '0단계' }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({
      type: 'debug',
      command: 'achievement.setCounter',
      args: { key: 'catch.perfect', value: 0 },
    }));

    fireEvent.click(screen.getByRole('button', { name: /중간 단계/ }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({
      type: 'debug',
      command: 'achievement.setCounter',
      args: { key: 'catch.perfect', value: 250 },
    }));

    fireEvent.click(screen.getByRole('button', { name: /최고 단계/ }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({
      type: 'debug',
      command: 'achievement.setCounter',
      args: { key: 'catch.perfect', value: 5000 },
    }));
  });
});

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, fail } from '../../../core/errors';
import { newState } from '../../../game/rules/logic';
import { FISH } from '../../../game/content/fish';
import { CHAMPIONSHIP_SCHOOLS, V_SCHOOLS } from '../../../game/world';
import type { RegionId } from '../../../game/world';
import { setSchoolDay } from '../../../features/gameplay/service/schoolDay';
import { registerNoticeSink } from '../../../features/display/model/toastPolicy';
import type { SystemNoticeInput } from '../../../features/display/model/toastPolicy';
import * as soundEvents from '../../../features/sound/service/soundEvents';
import { getFxDirective, resetFxPlayback } from '../../../features/display/service/fxPlayback';
import * as liveService from '../../../features/live/service/useLive';
import { createStopIdleDrainer } from '../../../features/away/service/idleDrain';
import { resetKeyScopes } from '../../ui/hotkeys';

const layout = vi.hoisted(() => ({ mobile: false }));
const idleFlag = vi.hoisted(() => ({ enabled: false }));
vi.mock('../useMobileLayout', () => ({ useMobileLayout: () => layout.mobile }));
vi.mock('../../../features/away/service/useAwayReport', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../features/away/service/useAwayReport')>();
  return {
    ...actual,
    get serverIdleAvailable() {
      return idleFlag.enabled;
    },
  };
});

import Field from './Field';

const POND_SHORE = { x: 214, y: 92 };
const SCHOOL_DAY = '2026-10-18';

beforeEach(() => {
  resetFxPlayback();
  setSchoolDay(SCHOOL_DAY);
  resetKeyScopes();
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
});

afterEach(() => {
  cleanup();
  layout.mobile = false;
  idleFlag.enabled = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Field 낚시 상태 띠 슬롯 포털', () => {
  it.each([false, true])('PC와 모바일(mobile=%s) 모두 낚시 상태 띠를 공용 statusSlot으로만 공급하고 idle에서는 비워 둔다', mobile => {
    layout.mobile = mobile;
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    try {
      const { container } = render(
        <Field region="village" game={newState()} dispatch={() => ({ status: 'ok', result: {} as never, state: newState() })}
               setToast={() => {}} onScene={() => {}} initialPos={POND_SHORE} statusSlot={slot} />,
      );
      expect(slot.childElementCount).toBe(0);

      fireEvent.keyDown(document, { code: 'Space' });
      expect(slot.childElementCount).toBe(1);
      expect(slot.textContent).toContain('입질을 기다리는 중');
      expect(slot.firstElementChild!.className).toContain('z-(--z-stage-status)');
      expect(slot.firstElementChild!.className).not.toContain('z-(--z-stage-hud)');
      // 게임 프레임 내부에 상태 띠를 중복 배치하지 않는다
      expect(container.textContent).not.toContain('입질을 기다리는 중');

      act(() => { vi.advanceTimersByTime(4000); });
      expect(slot.childElementCount).toBe(1);
      expect(slot.textContent).toContain('지금 눌러 주세요');
    } finally {
      slot.remove();
    }
  });

  it.each([false, true])('PC와 모바일(mobile=%s) 모두 획득 순간에는 상태 띠를 비우고 catchSlot으로만 CatchCard를 공급한다', mobile => {
    layout.mobile = mobile;
    const statusSlot = document.createElement('div');
    const catchSlot = document.createElement('div');
    document.body.append(statusSlot, catchSlot);
    const fish = FISH[0];
    try {
      const { container } = render(
        <Field region="village" game={newState()}
               dispatch={() => ({
                 status: 'ok',
                 state: newState(),
                 result: {
                   type: 'catch',
                   fishId: fish.id,
                   uid: 'f1',
                   info: { form: 'normal', size: 30, percentile: 50, isBig: false, isNew: false },
                   released: [],
                 },
               })}
               setToast={() => {}} onScene={() => {}} initialPos={POND_SHORE}
               statusSlot={statusSlot} catchSlot={catchSlot} />,
      );
      fireEvent.keyDown(document, { code: 'Space' });
      act(() => { vi.advanceTimersByTime(4000); });
      fireEvent.keyDown(document, { code: 'Space' });

      expect(statusSlot.childElementCount).toBe(0);
      expect(catchSlot.childElementCount).toBe(1);
      expect(catchSlot.querySelector('[data-rarity]')).not.toBeNull();
      expect(container.querySelector('[data-rarity]')).toBeNull();
    } finally {
      statusSlot.remove();
      catchSlot.remove();
    }
  });
});

describe('Field 포획 효과 요청', () => {
  const catchOf = (fishId: string, info: Record<string, unknown>) => ({
    status: 'ok' as const,
    state: newState(),
    result: { type: 'catch' as const, fishId, uid: 'fx-1', info: { form: 'normal', size: 30, percentile: 50, isBig: false, isNew: false, ...info }, released: [] },
  });
  const catchOnce = (fishId: string, info: Record<string, unknown>, catchSlot: HTMLElement) => {
    const utils = render(
      <Field region="village" game={newState()} dispatch={() => catchOf(fishId, info) as never}
             setToast={() => {}} onScene={() => {}} initialPos={POND_SHORE} catchSlot={catchSlot} />,
    );
    fireEvent.keyDown(document, { code: 'Space' });
    act(() => { vi.advanceTimersByTime(4000); });
    fireEvent.keyDown(document, { code: 'Space' });
    return utils;
  };

  it('포획 사건이 분류 종류와 강도로 효과를 요청하고 홀드 종료까지 지시가 유효하다', () => {
    const catchSlot = document.createElement('div');
    document.body.appendChild(catchSlot);
    try {
      catchOnce(FISH[0].id, {}, catchSlot);
      const directive = getFxDirective('catch-card');
      expect(directive?.intensity).toBe('small');
      expect(directive?.request.kind).toBe('catch.routine');
      expect(directive?.request.subject).toMatchObject({ eventId: 'fx-1', region: 'village', fishId: FISH[0].id });
      expect(directive!.endsAt).toBeGreaterThan(Date.now());
    } finally {
      catchSlot.remove();
    }
  });

  it('영웅 포획은 첫 렌더부터 크게 레이어(모서리 발광)를 그린다', () => {
    const catchSlot = document.createElement('div');
    document.body.appendChild(catchSlot);
    const epic = FISH.find(f => f.rarity === 'epic')!;
    try {
      catchOnce(epic.id, {}, catchSlot);
      expect(getFxDirective('catch-card')?.intensity).toBe('large');
      expect(catchSlot.querySelector('[data-catch-corner]')).not.toBeNull();
    } finally {
      catchSlot.remove();
    }
  });

  it('일반 포획은 등장 움직임만 남기고 모서리 발광을 그리지 않는다', () => {
    const catchSlot = document.createElement('div');
    document.body.appendChild(catchSlot);
    try {
      catchOnce(FISH[0].id, {}, catchSlot);
      expect(catchSlot.querySelector('[data-catch-corner]')).toBeNull();
    } finally {
      catchSlot.remove();
    }
  });
});

describe('Field 일시적 429(rate-limited) 낚시 세션 유지', () => {
  it('진행 중인 낚시(wait·bite)에서 일시적 rate-limited 실패가 발생해도 낚시 세션을 강제 중단하지 않는다', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    try {
      const { container } = render(
        <Field region="village" game={newState()}
               dispatch={() => ({ status: 'ok', result: {} as never, state: newState() })}
               setToast={() => {}} onScene={() => {}} initialPos={POND_SHORE} statusSlot={slot} />,
      );
      fireEvent.keyDown(document, { code: 'Space' });
      expect(container.querySelector('[data-phase="wait"]')).not.toBeNull();

      act(() => { fail(new AppError('rate-limited', 'too-fast')); });
      expect(container.querySelector('[data-phase="wait"]')).not.toBeNull();

      act(() => { vi.advanceTimersByTime(4000); });
      expect(container.querySelector('[data-phase="bite"]')).not.toBeNull();

      act(() => { fail(new AppError('rate-limited', 'too-fast', { action: 'sendLetter' })); });
      expect(container.querySelector('[data-phase="bite"]')).not.toBeNull();

      // 네트워크 등 다른 오류는 기존처럼 낚시를 중단한다
      act(() => { fail(new AppError('network', 'offline')); });
      expect(container.querySelector('[data-phase]')).toBeNull();
    } finally {
      slot.remove();
    }
  });

  it('catch 요청이 rate-limited로 실패해도 낚시 세션을 idle로 끊거나 catch에 멈추지 않고 대기 상태로 복구한다', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    try {
      const { container } = render(
        <Field region="village" game={newState()}
               dispatch={() => new Promise(() => {}) as never}
               setToast={() => {}} onScene={() => {}} initialPos={POND_SHORE} statusSlot={slot} />,
      );
      fireEvent.keyDown(document, { code: 'Space' });
      act(() => { vi.advanceTimersByTime(4000); });
      fireEvent.keyDown(document, { code: 'Space' });
      expect(container.querySelector('[data-phase="catch"]')).not.toBeNull();

      act(() => { fail(new AppError('rate-limited', 'too-fast', { action: 'catch' })); });
      expect(container.querySelector('[data-phase="wait"]')).not.toBeNull();
    } finally {
      slot.remove();
    }
  });

  it('catch 대기 중 action이 지정되지 않은(undefined) rate-limited 오류는 wait로 되돌리지 않는다', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    try {
      const { container } = render(
        <Field region="village" game={newState()}
               dispatch={() => new Promise(() => {}) as never}
               setToast={() => {}} onScene={() => {}} initialPos={POND_SHORE} statusSlot={slot} />,
      );
      fireEvent.keyDown(document, { code: 'Space' });
      act(() => { vi.advanceTimersByTime(4000); });
      fireEvent.keyDown(document, { code: 'Space' });
      expect(container.querySelector('[data-phase="catch"]')).not.toBeNull();

      act(() => { fail(new AppError('rate-limited', 'too-fast')); });
      expect(container.querySelector('[data-phase="catch"]')).not.toBeNull();
      expect(container.querySelector('[data-phase="wait"]')).toBeNull();
    } finally {
      slot.remove();
    }
  });
});

describe('Field 이벤트 구역 호환과 낚시 효과음 전달', () => {
  it('region의 shortName을 캔버스 aria-label로 쓰고 championship 어종 획득 카드를 오류 없이 그린다', () => {
    const catchSlot = document.createElement('div');
    document.body.appendChild(catchSlot);
    const school = CHAMPIONSHIP_SCHOOLS[0];
    try {
      const { getByLabelText } = render(
        <Field
          region="championship"
          game={{ ...newState(), location: { kind: 'region', id: 'championship' } }}
          dispatch={() => ({
            status: 'ok',
            state: newState(),
            result: {
              type: 'catch',
              fishId: 'event-glaaki',
              uid: 'ev-1',
              info: { form: 'normal', size: 120, percentile: 50, isBig: false, isNew: true },
              released: [],
            },
          })}
          setToast={() => {}}
          onScene={() => {}}
          initialPos={{ x: school.x, y: school.y }}
          catchSlot={catchSlot}
        />,
      );
      expect(getByLabelText('분지 호수')).toBeInTheDocument();
      fireEvent.keyDown(document, { code: 'Space' });
      act(() => { vi.advanceTimersByTime(4500); });
      fireEvent.keyDown(document, { code: 'Space' });
      expect(catchSlot.textContent).toContain('글라키');
    } finally {
      catchSlot.remove();
    }
  });

  it('수동 낚시 효과음(cast·bite·hit·catch)과 방치 전환 후 무음 규칙을 soundEvents로 전달한다', () => {
    const castSpy = vi.spyOn(soundEvents, 'emitCastSound').mockReturnValue(true);
    const biteSpy = vi.spyOn(soundEvents, 'emitBiteSound').mockReturnValue(true);
    const hitSpy = vi.spyOn(soundEvents, 'emitHitSound').mockReturnValue(true);
    const catchSpy = vi.spyOn(soundEvents, 'emitCatchSound').mockReturnValue(true);
    const fish = FISH[0];

    render(
      <Field
        region="village"
        game={newState()}
        dispatch={() => ({
          status: 'ok',
          state: newState(),
          result: {
            type: 'catch',
            fishId: fish.id,
            uid: 'f1',
            info: { form: 'normal', size: 30, percentile: 50, isBig: false, isNew: false },
            released: [],
          },
        })}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={POND_SHORE}
      />,
    );

    fireEvent.keyDown(document, { code: 'Space' });
    expect(castSpy).toHaveBeenCalledWith(true);

    act(() => { vi.advanceTimersByTime(4000); });
    expect(biteSpy).toHaveBeenCalledWith(true);

    fireEvent.keyDown(document, { code: 'Space' });
    expect(hitSpy).toHaveBeenCalledTimes(1);
    expect(catchSpy).toHaveBeenCalledWith(expect.objectContaining({ manual: true, rarity: fish.rarity, isMutation: false }));

    // 다음 획득 대기 후 입질 타임아웃(auto) 시 다음 cycle의 bite·catch는 manual=false로 전달된다
    act(() => { vi.advanceTimersByTime(2500); });
    act(() => { vi.advanceTimersByTime(4000); });
    act(() => { vi.advanceTimersByTime(15000); });
    expect(catchSpy).toHaveBeenLastCalledWith(expect.objectContaining({ manual: false }));
  });

  it('방치 어획 직후 이어진 입질에서 수동 챔질로 줄이 끊기면(line-cut) 수동 효과음으로 전달한다', () => {
    const snapSpy = vi.spyOn(soundEvents, 'emitLineSnapSound').mockReturnValue(true);
    const riverSchool = V_SCHOOLS.find(s => s.spot === 'river')!;
    const fish = FISH[0];

    const { container } = render(
      <Field
        region="village"
        game={newState()}
        dispatch={() => ({
          status: 'ok',
          state: newState(),
          result: {
            type: 'catch',
            fishId: fish.id,
            uid: 'f1',
            info: { form: 'normal', size: 30, percentile: 50, isBig: false, isNew: false },
            released: [],
          },
        })}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={{ x: riverSchool.x, y: riverSchool.y }}
      />,
    );

    const advanceUntilPhase = (phase: string) => {
      for (let i = 0; i < 40; i++) {
        if (container.querySelector(`[data-phase="${phase}"]`)) return;
        act(() => { vi.advanceTimersByTime(500); });
      }
    };

    // 첫 던짐: 방치 타임아웃으로 auto 어획 완료 -> 다음 cycle은 auto 모드
    fireEvent.keyDown(document, { code: 'Space' });
    advanceUntilPhase('bite');
    expect(container.querySelector('[data-phase="bite"]')).not.toBeNull();
    advanceUntilPhase('catch');
    expect(container.querySelector('[data-phase="catch"]')).not.toBeNull();

    // 획득 카드 종료 후 다음 입질 대기 -> 입질 진입
    advanceUntilPhase('wait');
    advanceUntilPhase('bite');
    expect(container.querySelector('[data-phase="bite"]')).not.toBeNull();
    snapSpy.mockClear();

    // 방치 입질 중 사용자가 수동으로 챔질(파워 부족 수역) -> line-cut은 manual: true여야 한다
    fireEvent.keyDown(document, { code: 'Space' });
    expect(snapSpy).toHaveBeenCalledWith({ manual: true, underpowered: true });
  });
});

describe('Field 실시간 외형 송신', () => {
  it('분지 호수에서도 readPosition이 저장 외형을 그대로 보내고 구역을 옮겨도 바뀌지 않는다', () => {
    const spy = vi.spyOn(liveService, 'useLivePosition');
    const game = { ...newState(), look: { shirt: 0, pants: 0, outfit: 'sunset', hat: 'cap-red', costume: null, boatSkin: null } };
    const look = { shirt: 0, pants: 0, outfit: 'sunset', hat: 'cap-red', costume: null, boatSkin: null };
    try {
      const { rerender } = render(
        <Field
          region={'championship' as RegionId}
          game={game}
          dispatch={() => ({ status: 'ok', result: {} as never, state: game })}
          setToast={() => {}}
          onScene={() => {}}
        />,
      );
      expect(spy.mock.calls.at(-1)?.[0]().look).toEqual(look);

      rerender(
        <Field
          region="village"
          game={game}
          dispatch={() => ({ status: 'ok', result: {} as never, state: game })}
          setToast={() => {}}
          onScene={() => {}}
        />,
      );
      expect(spy.mock.calls.at(-1)?.[0]().look).toEqual(look);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Field 파워 부족 안내와 상태 띠 지속 표시', () => {
  const riverSchool = V_SCHOOLS.find(s => s.spot === 'river')!;
  const okCatch = (game = newState()) => ({
    status: 'ok' as const,
    state: game,
    result: {
      type: 'catch' as const,
      fishId: FISH[0].id,
      uid: 'f-pw',
      info: { form: 'normal' as const, size: 30, percentile: 50, isBig: false, isNew: false },
      released: [],
    },
  });

  it('요구 파워와 총 파워가 일치하면(연못 Lv1, 강 Lv2+명성) line-cut 알림과 파워 부족 표시가 나오지 않는다', () => {
    const snapSpy = vi.spyOn(soundEvents, 'emitLineSnapSound').mockReturnValue(true);
    const cases = [
      { pos: POND_SHORE, game: { ...newState(), rod: 1, fame: 0 } },
      { pos: { x: riverSchool.x, y: riverSchool.y }, game: { ...newState(), rod: 2, fame: 400_000 } },
    ];

    for (const { pos, game } of cases) {
      snapSpy.mockClear();
      const notices: SystemNoticeInput[] = [];
      const setToast = registerNoticeSink(() => {}, input => { notices.push(input); });
      const slot = document.createElement('div');
      document.body.appendChild(slot);
      try {
        const { unmount } = render(
          <Field
            region="village"
            game={game}
            dispatch={() => okCatch(game)}
            setToast={setToast}
            onScene={() => {}}
            initialPos={pos}
            statusSlot={slot}
          />,
        );

        fireEvent.keyDown(document, { code: 'Space' });
        expect(snapSpy).not.toHaveBeenCalled();
        expect(slot.textContent).not.toContain('파워 부족');

        act(() => { vi.advanceTimersByTime(4500); });
        expect(slot.textContent).not.toContain('파워 부족');

        fireEvent.keyDown(document, { code: 'Space' });
        expect(snapSpy).not.toHaveBeenCalled();
        expect(notices.some(n => n.kind === 'catch.lineCut')).toBe(false);
        unmount();
      } finally {
        slot.remove();
      }
    }
  });

  it('파워 미달 수역에서 첫 캐스팅 즉시 정정된 로그·토스트·효과음이 발화하고 상태 띠에 파워 부족이 지속 표시되며 강화 시 즉시 사라진다', () => {
    const snapSpy = vi.spyOn(soundEvents, 'emitLineSnapSound').mockReturnValue(true);
    const notices: SystemNoticeInput[] = [];
    const setToast = registerNoticeSink(() => {}, input => { notices.push(input); });
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const lowGame = { ...newState(), rod: 1, fame: 0 };
    const upgradedGame = { ...lowGame, rod: 3 };
    try {
      const { rerender } = render(
        <Field
          region="village"
          game={lowGame}
          dispatch={() => okCatch(lowGame)}
          setToast={setToast}
          onScene={() => {}}
          initialPos={{ x: riverSchool.x, y: riverSchool.y }}
          statusSlot={slot}
        />,
      );

      // 첫 캐스팅 즉시(타이머 진행 전) 1회 발화
      fireEvent.keyDown(document, { code: 'Space' });
      expect(snapSpy).toHaveBeenCalledTimes(1);
      expect(snapSpy).toHaveBeenCalledWith({ manual: true, underpowered: true });
      const lineCutNotice = notices.find(n => n.kind === 'catch.lineCut');
      expect(lineCutNotice).toMatchObject({
        kind: 'catch.lineCut',
        text: '이 해역은 낚싯대 파워가 모자라 희귀한 물고기가 덜 걸리고 판정 칸이 열리지 않아요.',
        toastText: '낚싯대 파워가 모자라요.',
      });
      expect(notices.some(n => n.text.includes('입질이 늦어져요'))).toBe(false);

      // PC 넓은 폭 상태 띠 지속 표시(주황 경고색)
      const warn = slot.querySelector('.text-orange');
      expect(warn).not.toBeNull();
      expect(warn!.textContent).toBe('파워 부족 10 / 20');

      // 입질 단계에서도 유지
      act(() => { vi.advanceTimersByTime(4500); });
      expect(slot.querySelector('.text-orange')?.textContent).toBe('파워 부족 10 / 20');

      // 낚시 중 강화되어 요구 파워를 충족하면 즉시 사라진다
      rerender(
        <Field
          region="village"
          game={upgradedGame}
          dispatch={() => okCatch(upgradedGame)}
          setToast={setToast}
          onScene={() => {}}
          initialPos={{ x: riverSchool.x, y: riverSchool.y }}
          statusSlot={slot}
        />,
      );
      expect(slot.querySelector('.text-orange')).toBeNull();
      expect(slot.textContent).not.toContain('파워 부족');
    } finally {
      slot.remove();
    }
  });

  it('모바일 레이아웃에서는 파워 부족 표시를 공백 없는 좁은 형식으로 렌더링한다', () => {
    layout.mobile = true;
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    try {
      render(
        <Field
          region="village"
          game={{ ...newState(), rod: 1, fame: 0 }}
          dispatch={() => okCatch()}
          setToast={() => {}}
          onScene={() => {}}
          initialPos={{ x: riverSchool.x, y: riverSchool.y }}
          statusSlot={slot}
        />,
      );

      fireEvent.keyDown(document, { code: 'Space' });
      const warn = slot.querySelector('.text-orange');
      expect(warn).not.toBeNull();
      expect(warn!.textContent).toBe('파워 부족 10/20');
    } finally {
      slot.remove();
    }
  });
});

describe('Field 방치 종료(stopIdle) 분할·잠금 재시도', () => {
  it('stopIdle이 locked 경합 뒤 hasMore 분할 응답을 반환하면 끝까지 반복 호출한다', async () => {
    idleFlag.enabled = true;
    const stopResponses = [
      { status: 'ok' as const, state: newState(), result: { type: 'idleSettled' as const, catches: 0, settledMs: 0, locked: true } },
      { status: 'ok' as const, state: newState(), result: { type: 'idleSettled' as const, catches: 4000, settledMs: 600_000, hasMore: true } },
      { status: 'ok' as const, state: newState(), result: { type: 'idleSettled' as const, catches: 500, settledMs: 120_000, hasMore: false } },
    ];
    let stopCalls = 0;
    const dispatch = vi.fn().mockImplementation((action: { type: string }) => {
      if (action.type === 'stopIdle') {
        const next = stopResponses[stopCalls] ?? stopResponses[stopResponses.length - 1];
        stopCalls += 1;
        return Promise.resolve(next);
      }
      return { status: 'ok' as const, state: newState(), result: {} as never };
    });

    const { rerender } = render(
      <Field
        region="village"
        game={newState()}
        dispatch={dispatch}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={POND_SHORE}
      />,
    );

    // 낚시 시작(startIdle) 후 paused 전이로 낚시 취소(onIdleStop)
    fireEvent.keyDown(document, { code: 'Space' });
    rerender(
      <Field
        region="village"
        game={newState()}
        dispatch={dispatch}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={POND_SHORE}
        paused
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(1_000);
    });

    expect(stopCalls).toBe(3);
  });

  it('stopIdle 잠금 재시도 대기 중 언마운트되면 후속 호출을 중단한다', async () => {
    idleFlag.enabled = true;
    let stopCalls = 0;
    const dispatch = vi.fn().mockImplementation((action: { type: string }) => {
      if (action.type === 'stopIdle') {
        stopCalls += 1;
        return Promise.resolve({
          status: 'ok' as const,
          state: newState(),
          result: { type: 'idleSettled' as const, catches: 0, settledMs: 0, locked: true },
        });
      }
      return { status: 'ok' as const, state: newState(), result: {} as never };
    });

    const { rerender, unmount } = render(
      <Field
        region="village"
        game={newState()}
        dispatch={dispatch}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={POND_SHORE}
      />,
    );

    fireEvent.keyDown(document, { code: 'Space' });
    rerender(
      <Field
        region="village"
        game={newState()}
        dispatch={dispatch}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={POND_SHORE}
        paused
      />,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(stopCalls).toBe(1);

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(stopCalls).toBe(1);
  });

  it('외부 stopIdleDrainer를 주입하면 1차 슬라이스 진행 중 Field가 언마운트되어도 2차 슬라이스까지 중단 없이 완료된다', async () => {
    idleFlag.enabled = true;
    const drainer = createStopIdleDrainer();
    let resolveFirst!: (res: unknown) => void;
    let stopCalls = 0;
    const dispatch = vi.fn().mockImplementation((action: { type: string }) => {
      if (action.type === 'stopIdle') {
        stopCalls += 1;
        if (stopCalls === 1) {
          return new Promise(resolve => { resolveFirst = resolve; });
        }
        return Promise.resolve({
          status: 'ok' as const,
          state: newState(),
          result: { type: 'idleSettled' as const, catches: 500, settledMs: 120_000, hasMore: false },
        });
      }
      return { status: 'ok' as const, state: newState(), result: {} as never };
    });

    const { rerender, unmount } = render(
      <Field
        region="village"
        game={newState()}
        dispatch={dispatch}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={POND_SHORE}
        stopIdleDrainer={drainer}
      />,
    );

    fireEvent.keyDown(document, { code: 'Space' });
    rerender(
      <Field
        region="village"
        game={newState()}
        dispatch={dispatch}
        setToast={() => {}}
        onScene={() => {}}
        initialPos={POND_SHORE}
        stopIdleDrainer={drainer}
        paused
      />,
    );

    expect(stopCalls).toBe(1);
    expect(drainer.active).toBe(true);

    // 1차 슬라이스 진행 중 Field 언마운트
    unmount();
    expect(drainer.active).toBe(true);

    await act(async () => {
      resolveFirst({
        status: 'ok' as const,
        state: newState(),
        result: { type: 'idleSettled' as const, catches: 4000, settledMs: 600_000, hasMore: true },
      });
      await drainer.waitUntilIdle();
    });

    expect(stopCalls).toBe(2);
    expect(drainer.active).toBe(false);
  });
});

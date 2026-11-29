import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FISH, newState } from '../../../game/rules/logic';
import type { ActionResult } from '../../../game/rules/actions';
import type { CatchFxKind } from '../../display/model/fxPolicy';

const pipMock = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../../../platform/api/documentPip', () => ({
  isDocumentPipSupported: () => true,
  openDocumentPipWindow: pipMock.open,
  injectPipStyles: () => {},
  resizeDocumentPipWindow: () => {},
}));

const motion = vi.hoisted(() => ({ reduced: false, listeners: new Set<() => void>() }));
vi.mock('../../display/service/reducedMotion', () => ({
  getReducedMotion: () => motion.reduced,
  subscribeReducedMotion: (listener: () => void) => { motion.listeners.add(listener); return () => { motion.listeners.delete(listener); }; },
}));
const setReducedMotion = (value: boolean) => { motion.reduced = value; for (const l of motion.listeners) l(); };

import { requestFx, resetFxPlayback } from '../../display/service/fxPlayback';
import { recordPipCatch, resetPipLiveState, setPipFishingPhase } from './pipLiveStore';
import { usePipMonitor } from './usePipMonitor';

type CatchResult = Extract<ActionResult, { type: 'catch' }>;
const catchResult = (uid: string): CatchResult => ({
  type: 'catch', uid, fishId: FISH[0].id, released: [],
  info: { form: 'normal', size: 20, percentile: 50, isBig: false, isNew: false },
});
const fxFor = (eventId: string, kind: CatchFxKind = 'catch.epicOrRecord') => {
  const at = Date.now();
  requestFx({
    kind, direct: true, at,
    subject: {
      eventId, region: 'village', fishId: FISH[0].id, rarity: 'common', form: 'normal', isNew: false,
      from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, holdEndsAt: at + 1500,
    },
  });
};

function fakeWindow() {
  return {
    closed: false, document: {}, close: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  };
}

async function mountOpen() {
  pipMock.open.mockResolvedValue(fakeWindow());
  const hook = renderHook(() => usePipMonitor({
    game: newState(), scene: { kind: 'region', id: 'village' }, pipCss: '',
  }));
  await act(async () => { await hook.result.current.togglePip(); });
  act(() => { setPipFishingPhase('wait'); });
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_700_000_000_000);
  resetFxPlayback();
  resetPipLiveState();
});
afterEach(() => { setReducedMotion(false); cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); resetPipLiveState(); resetFxPlayback(); });

describe('usePipMonitor 효과 지시 연동', () => {
  it('버퍼가 먼저 오고 지시가 나중에 와도 도약을 한 번만 재생한다', async () => {
    const { result } = await mountOpen();
    act(() => { recordPipCatch(catchResult('c-1')); });
    expect(result.current.recentCatches[0].eventId).toBe('c-1');
    expect(result.current.leapTrigger).toBeNull();
    act(() => { fxFor('c-1'); });
    expect(result.current.leapTrigger).toMatchObject({ seq: 1, intensity: 'large', item: { eventId: 'c-1' } });
    // 같은 지시를 다시 읽어도 재생하지 않는다
    act(() => { setPipFishingPhase('bite'); });
    expect(result.current.leapTrigger?.seq).toBe(1);
  });

  it('지시가 먼저 오고 버퍼가 나중에 와도 도약을 한 번만 재생한다', async () => {
    const { result } = await mountOpen();
    act(() => { fxFor('c-2'); });
    expect(result.current.leapTrigger).toBeNull();
    act(() => { recordPipCatch(catchResult('c-2')); });
    expect(result.current.leapTrigger).toMatchObject({ seq: 1, item: { eventId: 'c-2' } });
    act(() => { setPipFishingPhase('bite'); });
    expect(result.current.leapTrigger?.seq).toBe(1);
  });

  it('다른 사건의 지시는 최신 포획에 도약을 붙이지 않는다', async () => {
    const { result } = await mountOpen();
    act(() => { recordPipCatch(catchResult('c-3')); fxFor('other'); });
    expect(result.current.leapTrigger).toBeNull();
  });

  it('창이 닫혀 있으면 재생하지 않고 나중에 열어도 지난 지시를 재생하지 않는다', async () => {
    pipMock.open.mockResolvedValue(fakeWindow());
    const { result } = renderHook(() => usePipMonitor({
      game: newState(), scene: { kind: 'region', id: 'village' }, pipCss: '',
    }));
    act(() => { recordPipCatch(catchResult('c-4')); fxFor('c-4'); });
    expect(result.current.leapTrigger).toBeNull();
    await act(async () => { await result.current.togglePip(); });
    act(() => { setPipFishingPhase('wait'); });
    expect(result.current.leapTrigger).toBeNull();
  });

  it('지시의 강도를 도약에 싣는다', async () => {
    const { result } = await mountOpen();
    act(() => { recordPipCatch(catchResult('c-5')); fxFor('c-5', 'catch.legendaryOrFirstVariant'); });
    expect(result.current.leapTrigger?.intensity).toBe('largest');
  });

  it('지시에 실린 동작 축소 값을 도약에 싣는다', async () => {
    const { result } = await mountOpen();
    act(() => { setReducedMotion(true); });
    act(() => { recordPipCatch(catchResult('c-6')); fxFor('c-6'); });
    expect(result.current.leapTrigger?.reducedMotion).toBe(true);
  });
});

async function openWindow() {
  const win = fakeWindow();
  pipMock.open.mockResolvedValue(win);
  const hook = renderHook(() => usePipMonitor({
    game: newState(), scene: { kind: 'region', id: 'village' }, pipCss: '',
  }));
  await act(async () => { await hook.result.current.togglePip(); });
  return { hook, win };
}

function mountMonitor() {
  return renderHook(() => usePipMonitor({
    game: newState(), scene: { kind: 'region', id: 'village' }, pipCss: '',
  }));
}

describe('usePipMonitor 게임 탭 활성 판정', () => {
  it('게임 탭 문서가 보이고 포커스가 있으면 활성으로 시작한다', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const { result } = mountMonitor();
    expect(result.current.gameTabActive).toBe(true);
  });

  it('게임 탭 창이 포커스를 잃으면 비활성으로 바뀐다', () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const { result } = mountMonitor();
    act(() => {
      hasFocus.mockReturnValue(false);
      window.dispatchEvent(new Event('blur'));
    });
    expect(result.current.gameTabActive).toBe(false);
  });

  it('게임 탭 창이 포커스를 되찾고 문서가 보이면 활성으로 바뀐다', () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const { result } = mountMonitor();
    expect(result.current.gameTabActive).toBe(false);
    act(() => {
      hasFocus.mockReturnValue(true);
      hidden.mockReturnValue(false);
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current.gameTabActive).toBe(true);
  });

  it('다른 탭으로 전환해 문서가 숨겨지면 비활성으로 바뀐다', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const { result } = mountMonitor();
    act(() => {
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current.gameTabActive).toBe(false);
  });

  it('문서가 다시 보이고 포커스가 있으면 활성으로 바뀐다', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const { result } = mountMonitor();
    expect(result.current.gameTabActive).toBe(false);
    act(() => {
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current.gameTabActive).toBe(true);
  });

  it('미니창을 연 뒤 PiP 창이 포커스를 가져간 상태로 동기화한다', async () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const { result } = mountMonitor();
    expect(result.current.gameTabActive).toBe(true);
    pipMock.open.mockResolvedValue(fakeWindow());
    hasFocus.mockReturnValue(false);
    await act(async () => { await result.current.togglePip(); });
    expect(result.current.isOpen).toBe(true);
    expect(result.current.gameTabActive).toBe(false);
  });
});

describe('usePipMonitor 수명주기', () => {
  it('오프너 탭의 포커스·가시성 변화로는 미니창을 닫지 않는다', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const { hook, win } = await openWindow();
    expect(hook.result.current.isOpen).toBe(true);
    vi.setSystemTime(Date.now() + 1_000);
    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(win.close).not.toHaveBeenCalled();
    expect(hook.result.current.isOpen).toBe(true);
  });

  it('오프너 탭의 pagehide 이벤트로 미니창을 닫는다', async () => {
    const { win } = await openWindow();
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(win.close).toHaveBeenCalledTimes(1);
  });

  it('미니창 버튼을 다시 누르면 미니창을 닫는다', async () => {
    const { hook, win } = await openWindow();
    await act(async () => { await hook.result.current.togglePip(); });
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(hook.result.current.isOpen).toBe(false);
  });
});

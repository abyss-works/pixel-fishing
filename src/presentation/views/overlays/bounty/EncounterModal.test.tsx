// 조우 창 — 들어가며 → 결투(왕복 커서·옮겨 가는 존·네임드 체력·남은 기회 3칸) → 토벌/놓침의 UI 구동.
// 판정 규칙은 순수 로직에서 검증하고, 여기서는 단계 전환·타이머·입력·결과 확정을 본다.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import EncounterModal from './EncounterModal';
import { selectEncounter } from '../../../../features/bounty/model/challenge';
import {
  DUEL_IDLE_SWEEPS,
  DUEL_LOSS_HOLD_MS,
  DUEL_START_DELAY_MS,
  DUEL_STRIKE_DEBOUNCE_MS,
} from '../../../../features/bounty/model/duel';
import * as soundEvents from '../../../../features/sound/service/soundEvents';
import { newState } from '../../../../game/rules/logic';
import { resetKeyScopes } from '../../../ui/hotkeys';
import { resetOpenWindows } from '../../../ui/openWindows';

beforeEach(() => { vi.useFakeTimers(); resetKeyScopes(); resetOpenWindows(); });
afterEach(() => { cleanup(); vi.useRealTimers(); resetKeyScopes(); resetOpenWindows(); });

const show = () => {
  const onResolve = vi.fn();
  const onClose = vi.fn();
  const data = { ...selectEncounter(newState(), 'pacific-named-megalodon', '2027-01-01T03:00:00Z')!, sweepMs: 1000 };
  const view = render(<EncounterModal data={data} onResolve={onResolve} onClose={onClose} />);
  return { data, onResolve, onClose, rerender: view.rerender, unmount: view.unmount };
};
const enter = () => fireEvent.click(screen.getByRole('button', { name: '조우' }));
const enterReady = () => {
  enter();
  act(() => { vi.advanceTimersByTime(DUEL_START_DELAY_MS); });
};
const pct = (el: Element | null, prop: 'left' | 'width') => parseFloat((el as HTMLElement).style[prop]);
/** 커서가 존 한가운데 쪽에 올 때까지 시간을 보낸다 — 화면에 그려진 위치로 판단한다 */
const waitForZone = (inside = true) => {
  let waited = 0;
  for (let i = 0; i < 400; i++) {
    const zone = document.querySelector('[data-duel="zone"]');
    const cursor = pct(document.querySelector('[data-duel="cursor"]'), 'left');
    const left = pct(zone, 'left'), width = pct(zone, 'width');
    const center = left + width / 2;
    const inZone = Math.abs(cursor - center) <= width * 0.25;
    const farOut = Math.abs(cursor - center) >= width;
    if (waited >= DUEL_STRIKE_DEBOUNCE_MS && (inside ? inZone : farOut)) return;
    act(() => { vi.advanceTimersByTime(16); });
    waited += 16;
  }
  throw new Error('커서가 원하는 자리에 오지 않았다');
};

/** 첫 편도 800ms 기준으로 무입력 3회 탈락 + 600ms 유지까지 넉넉히 진행 */
const IDLE_LOSS_TOTAL_MS = DUEL_START_DELAY_MS + 3 * DUEL_IDLE_SWEEPS * 800 + DUEL_LOSS_HOLD_MS + 500;

describe('EncounterModal', () => {
  it('들어가며 — 목격담과 그림자, 이름은 부르지 않는다. 조우를 눌러야 바가 돈다', () => {
    show();
    expect(screen.getByText(/같은 날 같은 그림자를 보았다/)).toBeInTheDocument();
    expect(screen.getByText('그림자가 돌아선다.')).toBeInTheDocument();
    expect(screen.queryByText('메갈로돈')).toBeNull();
    expect(screen.queryByRole('button', { name: '챔질' })).toBeNull();
    enter();
    expect(screen.getByRole('button', { name: '챔질' })).toBeInTheDocument();
    expect(screen.getByText(/커서가 금색 칸에 들어왔을 때 챔질해 주세요/)).toBeInTheDocument();
    expect(screen.getByText(/두 번 왕복하는 동안 챔질하지 않으면 기회가 줄어요/)).toBeInTheDocument();
  });

  it('조우 직후 준비 시간 동안 첫 금색 칸과 0% 커서를 유지하고 시작 전 입력은 무시한다', () => {
    show();
    enter();
    expect(pct(document.querySelector('[data-duel="cursor"]'), 'left')).toBe(0);
    expect(pct(document.querySelector('[data-duel="zone"]'), 'left')).toBeCloseTo(35);

    act(() => { vi.advanceTimersByTime(DUEL_START_DELAY_MS - 50); });
    expect(pct(document.querySelector('[data-duel="cursor"]'), 'left')).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    expect(screen.getByLabelText('남은 기회 3/3')).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(150); });
    expect(pct(document.querySelector('[data-duel="cursor"]'), 'left')).toBeGreaterThan(0);
  });

  it('네임드 체력(메갈로돈 5)만큼 맞히면 이름이 드러나고 토벌 버튼이 결과를 보낸다', () => {
    const { onResolve } = show();
    enterReady();
    const zoneLefts = new Set<number>();
    for (let i = 0; i < 5; i++) {
      zoneLefts.add(pct(document.querySelector('[data-duel="zone"]'), 'left'));
      waitForZone();
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    expect(zoneLefts.size).toBeGreaterThan(1); // 맞힐 때마다 존이 옮겨 갔다
    expect(onResolve).not.toHaveBeenCalled();
    expect(screen.getByText('메갈로돈')).toBeInTheDocument();
    expect(screen.getByText('메갈로돈이 수면 위로 떠올랐다.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '토벌' }));
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith({ hits: 5, misses: 0, success: true });
  });

  it('스페이스바도 챔질이 된다', () => {
    show();
    enterReady();
    for (let i = 0; i < 5; i++) {
      waitForZone();
      fireEvent.keyDown(document.body, { code: 'Space' });
    }
    expect(screen.getByRole('button', { name: '토벌' })).toBeInTheDocument();
  });

  it('스페이스바 반복 입력과 짧은 채터링 입력은 무시한다', () => {
    show();
    enterReady();
    waitForZone(false);
    // 키 반복(repeat)은 기회를 차감하지 않는다
    fireEvent.keyDown(document.body, { code: 'Space', repeat: true });
    expect(screen.getByLabelText('남은 기회 3/3')).toBeInTheDocument();

    // 첫 수동 챔질(빗나감)
    fireEvent.keyDown(document.body, { code: 'Space' });
    expect(screen.getByLabelText('남은 기회 2/3')).toBeInTheDocument();

    // 80ms 이내 재입력은 채터링으로 무시한다
    act(() => { vi.advanceTimersByTime(DUEL_STRIKE_DEBOUNCE_MS - 20); });
    fireEvent.keyDown(document.body, { code: 'Space' });
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    expect(screen.getByLabelText('남은 기회 2/3')).toBeInTheDocument();

    // 80ms 경과 후 입력은 다시 처리한다
    act(() => { vi.advanceTimersByTime(30); });
    fireEvent.keyDown(document.body, { code: 'Space' });
    expect(screen.getByLabelText('남은 기회 1/3')).toBeInTheDocument();
  });

  it('승부 중에는 닫기 X·Esc가 없다 — 도망으로 흔적을 지키지 못한다', () => {
    const { onClose } = show();
    enter();
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('이긴 뒤에도 토벌을 누르기 전에는 닫기 X·Esc가 없다 — 닫으면 결과가 사라진다', () => {
    const { onClose, onResolve } = show();
    enterReady();
    for (let i = 0; i < 5; i++) {
      waitForZone();
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    expect(screen.getByRole('button', { name: '토벌' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onResolve).not.toHaveBeenCalled();
  });

  describe('닫을 수 없는 창 계약', () => {
    const backdrop = () => screen.getByRole('dialog').parentElement as HTMLElement;
    const win = () => {
      for (let i = 0; i < 5; i++) {
        waitForZone();
        fireEvent.click(screen.getByRole('button', { name: '챔질' }));
      }
    };

    it('들어가며에서는 닫을 수 있는 창 층이고 바깥을 누르면 닫는다', () => {
      const { onClose } = show();
      expect(backdrop().className).toContain('z-(--z-stage-modal)');
      fireEvent.click(backdrop());
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('승부가 시작되면 닫을 수 없는 창이라 바깥을 눌러도 닫히지 않는다', () => {
      const { onClose } = show();
      enter();
      expect(backdrop().className).toContain('z-(--z-stage-modal)');
      fireEvent.click(backdrop());
      expect(onClose).not.toHaveBeenCalled();
    });

    it('놓쳐서 탈락하면 다시 닫을 수 있는 창 층이 되고 바깥 누름이 닫는다', () => {
      const { onClose } = show();
      enter();
      act(() => { vi.advanceTimersByTime(IDLE_LOSS_TOTAL_MS); });
      expect(screen.getByRole('button', { name: '돌아가기' })).toBeInTheDocument();
      expect(backdrop().className).toContain('z-(--z-stage-modal)');
      fireEvent.click(backdrop());
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('이긴 뒤 토벌을 누르기 전에도 닫을 수 없는 창 층이고 바깥 누름이 닫지 못한다', () => {
      const { onClose } = show();
      enterReady();
      win();
      expect(backdrop().className).toContain('z-(--z-stage-modal)');
      fireEvent.click(backdrop());
      expect(onClose).not.toHaveBeenCalled();
    });

    it('승부 중에도 결투 창은 스테이지 창 자리(스테이지 안)에 남는다', () => {
      const { onClose } = show();
      enter();
      expect(backdrop().className).toContain('absolute inset-0');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  it('맞히면 체력이 줄고, 존 밖에서 치면 남은 기회가 줄어든다 — 1칸 남으면 마지막 기회 문구가 뜬다', () => {
    show();
    enterReady();
    expect(screen.getByLabelText('체력 5/5')).toBeInTheDocument();
    expect(screen.getByLabelText('남은 기회 3/3')).toBeInTheDocument();
    expect(screen.queryByText('마지막 기회예요.')).toBeNull();

    waitForZone();
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    expect(screen.getByLabelText('체력 4/5')).toBeInTheDocument();
    expect(screen.getByText('명중')).toBeInTheDocument();

    waitForZone(false);
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    expect(screen.getByLabelText('남은 기회 2/3')).toBeInTheDocument();
    expect(screen.getByText('빗나갔어요. 그림자가 멀어져요.')).toBeInTheDocument();
    expect(screen.queryByText('마지막 기회예요.')).toBeNull();

    waitForZone(false);
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    expect(screen.getByLabelText('남은 기회 1/3')).toBeInTheDocument();
    expect(screen.getByText('마지막 기회예요.')).toBeInTheDocument();
  });

  it('치지 않아 줄어든 기회는 전용 문구로 알리고, 왕복 여유 선이 진행에 따라 차오른다', () => {
    show();
    enterReady();
    // 첫 편도 800ms — 두 번 왕복(3200ms)의 75%(2400ms) 시점에 경고 톤 전환
    act(() => { vi.advanceTimersByTime(2400); });
    const idleBar = document.querySelector('[data-duel="idle-bar"]');
    expect(pct(idleBar, 'width')).toBeGreaterThanOrEqual(70);
    expect(idleBar?.className).toContain('bg-danger');
    expect(screen.getByLabelText('남은 기회 3/3')).toBeInTheDocument();

    // 두 번 왕복(3200ms) 넘기면 기회 1칸 차감
    act(() => { vi.advanceTimersByTime(900); });
    expect(screen.getByLabelText('남은 기회 2/3')).toBeInTheDocument();
    expect(screen.getByText('챔질하지 않았어요')).toBeInTheDocument();
    expect(screen.queryByText(/빗나갔어요/)).not.toBeInTheDocument();
  });

  it('커서는 끝에서 처음으로 순간이동하지 않고 되돌아온다', () => {
    show();
    enterReady();
    // 첫 편도는 바 시간 1000ms의 80% = 800ms
    act(() => { vi.advanceTimersByTime(760); });
    const nearEnd = pct(document.querySelector('[data-duel="cursor"]'), 'left');
    act(() => { vi.advanceTimersByTime(120); });
    const after = pct(document.querySelector('[data-duel="cursor"]'), 'left');
    expect(nearEnd).toBeGreaterThan(80);
    expect(after).toBeGreaterThan(80); // 880ms — 끝(100%)을 찍고 되돌아오는 중
    expect(after).toBeLessThan(100);
  });

  it('3번째 실패 시 즉시 실패를 보내고 600ms 동안 멈춘 커서와 0/3 상태를 보여 준 뒤 결과 화면으로 넘어간다', () => {
    const { onResolve, onClose } = show();
    enterReady();
    // 첫 2회 빗나감
    for (let i = 0; i < 2; i++) {
      waitForZone(false);
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    expect(screen.getByLabelText('남은 기회 1/3')).toBeInTheDocument();
    // 3번째 빗나감 확정
    waitForZone(false);
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    const frozenCursor = pct(document.querySelector('[data-duel="cursor"]'), 'left');

    // 즉시 서버 전송 + 입력 차단, 아직 결과 화면 전
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith({ hits: 0, misses: 3, success: false });
    expect(screen.getByLabelText('남은 기회 0/3')).toBeInTheDocument();
    expect(screen.getByText('빗나갔어요. 그림자가 멀어져요.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '돌아가기' })).toBeNull();

    // 유지 시간 동안 커서는 움직이지 않고 실패 사유가 남는다
    act(() => { vi.advanceTimersByTime(DUEL_LOSS_HOLD_MS - 100); });
    expect(pct(document.querySelector('[data-duel="cursor"]'), 'left')).toBe(frozenCursor);
    expect(screen.getByText('빗나갔어요. 그림자가 멀어져요.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '돌아가기' })).toBeNull();

    // 600ms 경과 후 결과 화면 전환
    act(() => { vi.advanceTimersByTime(100); });
    expect(screen.getByText(/^놓쳤어요\. 흔적이 사라졌으니/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '돌아가기' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('실패 정지 구간 중 서버 응답으로 체력이 갱신되어도 체력 게이지가 이중 차감되지 않고 루프가 재초기화되지 않는다', () => {
    const { data, onResolve, onClose, rerender } = show();
    enterReady();
    // 2히트 명중 -> 체력 3/5
    for (let i = 0; i < 2; i++) {
      waitForZone();
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    expect(screen.getByLabelText('체력 3/5')).toBeInTheDocument();

    // 3회 실패 확정 -> 즉시 onResolve 호출 및 600ms 정지 구간 진입
    for (let i = 0; i < 3; i++) {
      waitForZone(false);
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith({ hits: 2, misses: 3, success: false });
    const frozenCursor = pct(document.querySelector('[data-duel="cursor"]'), 'left');

    // 정지 구간 중 서버 응답으로 상처가 반영된 hp(3)가 내려와도 이중 차감(1/5) 및 rAF 재초기화가 발생하지 않는다
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame');
    rerender(<EncounterModal data={{ ...data, hp: 3 }} onResolve={onResolve} onClose={onClose} />);
    expect(screen.getByLabelText('체력 3/5')).toBeInTheDocument();
    expect(screen.queryByLabelText('체력 1/5')).toBeNull();
    expect(rafSpy).not.toHaveBeenCalled();

    // 정지 구간 유지 후 600ms 경과 시 정상적으로 결과 화면으로 전환
    act(() => { vi.advanceTimersByTime(DUEL_LOSS_HOLD_MS - 100); });
    expect(screen.getByLabelText('체력 3/5')).toBeInTheDocument();
    expect(pct(document.querySelector('[data-duel="cursor"]'), 'left')).toBe(frozenCursor);
    expect(screen.queryByRole('button', { name: '돌아가기' })).toBeNull();

    act(() => { vi.advanceTimersByTime(100); });
    expect(screen.getByText(/^놓쳤어요\. 흔적이 사라졌으니/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '돌아가기' })).toBeInTheDocument();
  });

  it('들어가며 단계에서는 최신 체력을 반영하되 결투 진입 시점의 체력으로 고정해 음수 차감을 막는다', () => {
    const { data, onResolve, onClose, rerender } = show();
    expect(screen.queryByText('지난 결투에서 입힌 상처가 아직 아물지 않았다.')).toBeNull();

    // 들어가며 단계에서 서버 체력이 4로 갱신되면 안내 문구와 결투 시작 체력에 반영된다
    const wounded = { ...data, hp: 4 };
    rerender(<EncounterModal data={wounded} onResolve={onResolve} onClose={onClose} />);
    expect(screen.getByText('지난 결투에서 입힌 상처가 아직 아물지 않았다.')).toBeInTheDocument();

    enterReady();
    expect(screen.getByLabelText('체력 4/5')).toBeInTheDocument();

    // 3히트 후 3실패 -> 남은 체력 1/5, 서버 응답 hp: 1이 돌아와도 음수(-2/5)가 되지 않는다
    for (let i = 0; i < 3; i++) {
      waitForZone();
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    for (let i = 0; i < 3; i++) {
      waitForZone(false);
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    rerender(<EncounterModal data={{ ...wounded, hp: 1 }} onResolve={onResolve} onClose={onClose} />);
    expect(screen.getByLabelText('체력 1/5')).toBeInTheDocument();
    expect(screen.queryByLabelText('체력 -2/5')).toBeNull();

    act(() => { vi.advanceTimersByTime(DUEL_LOSS_HOLD_MS); });
    expect(screen.getByRole('button', { name: '돌아가기' })).toBeInTheDocument();
  });

  it('마지막 실패 대기 중 창이 닫혀도 지연 타이머가 안전하게 정리된다', () => {
    const { onResolve, unmount } = show();
    enterReady();
    for (let i = 0; i < 3; i++) {
      waitForZone(false);
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    expect(onResolve).toHaveBeenCalledTimes(1);
    unmount();
    expect(() => { act(() => { vi.advanceTimersByTime(DUEL_LOSS_HOLD_MS + 100); }); }).not.toThrow();
  });

  it('치지 않고 두 번 왕복할 때마다 기회가 줄어 3회 차감 시 실패를 보내고 결과 화면으로 넘어간다', () => {
    const { onResolve, onClose } = show();
    enter();
    act(() => { vi.advanceTimersByTime(IDLE_LOSS_TOTAL_MS); });
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith({ hits: 0, misses: 3, success: false });
    expect(screen.getByText(/^챔질하지 않는 사이 놓쳤어요\. 흔적이 사라졌으니/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '돌아가기' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('닫기 X와 Esc는 같은 출구다', () => {
    const { onClose } = show();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('네임드 결투 단계마다 출현·타격(단계별)·빗나감·토벌·놓침 효과음을 재생한다', () => {
    const spawnSpy = vi.spyOn(soundEvents, 'emitNamedSpawnSound').mockReturnValue(true);
    const hitSpy = vi.spyOn(soundEvents, 'emitNamedHitSound').mockReturnValue(true);
    const missSpy = vi.spyOn(soundEvents, 'emitNamedMissSound').mockReturnValue(true);
    const clearSpy = vi.spyOn(soundEvents, 'emitNamedClearSound').mockReturnValue(true);
    const escapeSpy = vi.spyOn(soundEvents, 'emitNamedEscapeSound').mockReturnValue(true);

    show();
    expect(spawnSpy).toHaveBeenCalledTimes(1);
    enterReady();

    waitForZone(false);
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    expect(missSpy).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 4; i++) {
      waitForZone();
      fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    }
    expect(hitSpy.mock.calls.map(c => c[0])).toEqual([1, 2, 3, 4]);

    waitForZone();
    fireEvent.click(screen.getByRole('button', { name: '챔질' }));
    expect(clearSpy).toHaveBeenCalledTimes(1);
    cleanup();

    show();
    enter();
    act(() => { vi.advanceTimersByTime(IDLE_LOSS_TOTAL_MS); });
    expect(escapeSpy).toHaveBeenCalledTimes(1);
  });
});

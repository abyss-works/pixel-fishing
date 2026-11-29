/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COOKING_UNLOCK_BOAT } from '../../../game/content/cooking';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { resetMinimapVisible, setMinimapVisible } from '../../../features/display/service/minimapVisible';

const layout = vi.hoisted(() => ({ mobile: false }));
vi.mock('../useMobileLayout', () => ({ useMobileLayout: () => layout.mobile }));
vi.mock('../../ui/hud/MessageLog', () => ({ default: () => <div data-testid="log" /> }));
vi.mock('../../ui/hud/Minimap', () => ({
  default: ({ topLeft, bottomRight }: { topLeft?: unknown; bottomRight?: unknown }) => (
    <div data-testid="minimap"><div data-testid="top-left">{topLeft as never}</div><div data-testid="bottom-right">{bottomRight as never}</div></div>
  ),
}));
vi.mock('./HudHeader', () => ({ default: () => null }));
const NOW = '2026-11-12T00:00:00.000Z';
vi.mock('../../../features/gameplay/service/useGameTime', () => ({
  useGameTime: () => ({ clock: '12:00', phase: 'day', dark: 0 }), useNow: () => NOW,
}));

import HudLayout from './HudLayout';

const props = {
  log: [], covered: false, onOpenStats: () => {}, onOpenMap: () => {},
  filter: { present: [], hidden: [] } as never, onToggleFilter: () => {},
};
const region = { kind: 'region', id: 'village' } as const;
const base = { kind: 'base', id: 'home' } as const;
const chip = <span data-testid="presence">접속</span>;

// 미니맵을 숨기거나 거점일 때 미니맵 자리의 한 줄 - 시계의 부모 칸의 부모다
const rowOf = () => screen.getByText('12:00').closest('div')!.parentElement!;
const kinds = () => [...rowOf().children].map(el =>
  el.matches('[data-testid="presence"]') ? '접속 칩'
  : el.textContent === '12:00' ? '시계'
  : el.querySelector('[aria-label="미니맵 보이기"]') ? '지도 버튼' : '?');

afterEach(() => { cleanup(); resetMinimapVisible(); layout.mobile = false; });

const unlocked = (slots: GameState['slots'] = { lunch: null, bait: null }): GameState =>
  ({ ...newState(), boat: COOKING_UNLOCK_BOAT, slots });
const HOUR_LATER = '2026-11-12T01:00:00.000Z';

describe('HudLayout 오른쪽 아래 열', () => {
  it('미니맵을 보이면 접속 칩은 미니맵 왼쪽 위, 시계는 오른쪽 아래에 겹치고 지도 버튼은 없다', () => {
    setMinimapVisible(true);
    render(<HudLayout {...props} game={newState()} scene={region} presenceChip={chip} />);
    expect(screen.getByTestId('top-left')).toContainElement(screen.getByTestId('presence'));
    expect(screen.getByTestId('bottom-right')).toHaveTextContent('12:00');
    expect(screen.queryByRole('button', { name: '미니맵 보이기' })).toBeNull();
  });

  it('미니맵을 숨기면 그 자리에 접속 칩, 시계, 지도 버튼만 이 순서의 한 줄로 남고 그 줄은 포인터 이벤트를 받지 않는다', () => {
    setMinimapVisible(false);
    render(<HudLayout {...props} game={newState()} scene={region} presenceChip={chip} />);
    expect(screen.queryByTestId('minimap')).toBeNull();
    expect(kinds()).toEqual(['접속 칩', '시계', '지도 버튼']);
    expect(rowOf().className).toContain('pointer-events-none');
    expect(screen.getByText('12:00').closest('div')!.className).toContain('pointer-events-auto');
    act(() => setMinimapVisible(true));
    expect(screen.getByTestId('minimap')).toBeInTheDocument();
  });

  it('거점은 미니맵이 없어 시계만 남고 지도 버튼은 없다', () => {
    render(<HudLayout {...props} game={newState()} scene={base} />);
    expect(kinds()).toEqual(['시계']);
  });

  it('적용 중인 효과 카드는 알림 카드 아래, 미니맵 위에 놓이고 누르면 효과 창 콜백을 부른다', () => {
    setMinimapVisible(true);
    const onOpenEffects = vi.fn();
    render(<HudLayout {...props} onOpenEffects={onOpenEffects} scene={region}
                      game={unlocked({ lunch: { id: 'cook-lunch-bite', endsAt: HOUR_LATER }, bait: null })}
                      notice={<div data-testid="notice">알림</div>} />);
    const card = screen.getByRole('button', { name: /^적용 중인 효과\. / });
    const notice = screen.getByTestId('notice');
    const minimap = screen.getByTestId('minimap');
    expect(notice.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(minimap) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(card);
    expect(onOpenEffects).toHaveBeenCalledTimes(1);
  });

  it('해금 전 적용 중인 효과가 없으면 잠금 카드, 해금 뒤 적용 중인 효과가 없으면 흐린 카드다', () => {
    setMinimapVisible(true);
    const { unmount } = render(<HudLayout {...props} game={newState()} scene={region} />);
    expect(screen.getByRole('group', { name: '적용 중인 효과 잠김' })).toBeInTheDocument();
    unmount();
    render(<HudLayout {...props} game={unlocked()} scene={region} />);
    expect(screen.getByRole('button', { name: /^적용 중인 효과\. 도시락 없음/ })).toBeInTheDocument();
  });

  it.each([false, true])('미니맵 숨김 줄은 모바일에서 한 줄이고 PC에서만 줄을 나눈다(mobile=%s)', mobile => {
    layout.mobile = mobile;
    setMinimapVisible(false);
    render(<HudLayout {...props} game={newState()} scene={region} presenceChip={chip} />);
    const classes = rowOf().className.split(/\s+/);
    expect(classes).toContain('flex');
    expect(classes).toContain('pc:flex-wrap');
    expect(classes).not.toContain('flex-wrap');
    expect(classes).not.toContain('mobile:flex-wrap');
  });
});

describe('HudLayout 하단 HUD 묶음 및 상태 띠 고정 슬롯 분리', () => {
  it.each([false, true])('PC와 모바일(mobile=%s) 모두 statusSlot은 하단 묶음과 분리된 스테이지 상태 층 슬롯이고, 오른쪽 아래 열과 메시지 창만 하단 묶음에 둔다', mobile => {
    layout.mobile = mobile;
    setMinimapVisible(true);
    let slot: HTMLDivElement | null = null;
    render(<HudLayout {...props} game={newState()} scene={region} onStatusSlot={el => { slot = el; }} />);
    const log = screen.getByTestId('log');
    const bundle = log.parentElement!;
    expect(slot).not.toBeNull();
    expect(bundle.contains(slot)).toBe(false);
    expect(slot!.className).toContain('z-(--z-stage-status)');
    expect(slot!.className).toContain('pointer-events-none');
    expect(bundle.contains(screen.getByTestId('minimap'))).toBe(true);
    expect(bundle.contains(screen.getByText('12:00'))).toBe(true);
    expect(bundle.lastElementChild).toBe(log);
    expect(bundle.className).not.toContain('z-(--z-');
  });

  it.each([false, true])('PC와 모바일(mobile=%s) 모두 방치 결과 카드·흔적 카드 출현, 미니맵 숨김, 메시지 창 접기에도 statusSlot DOM 슬롯이 불변이다', mobile => {
    layout.mobile = mobile;
    setMinimapVisible(true);
    let slot: HTMLDivElement | null = null;
    const { rerender } = render(
      <HudLayout {...props} game={newState()} scene={region} folded={false}
                 notice={null} onStatusSlot={el => { slot = el; }} />,
    );
    const initialSlot = slot;
    const initialParent = slot!.parentElement;

    setMinimapVisible(false);
    rerender(
      <HudLayout {...props} game={newState()} scene={region} folded
                 notice={<><div data-testid="away">방치</div><div data-testid="trace">흔적</div></>}
                 onStatusSlot={el => { slot = el; }} />,
    );
    expect(slot).toBe(initialSlot);
    expect(slot!.parentElement).toBe(initialParent);
    expect(screen.getByTestId('away')).toBeInTheDocument();
    expect(screen.getByTestId('trace')).toBeInTheDocument();
  });

  it('채팅이 칩, 미니맵과 같은 묶음의 마지막 자식이다 - 채팅 높이가 늘면 칩과 미니맵이 그 위에 쌓인 채 따라 올라간다', () => {
    layout.mobile = true;
    setMinimapVisible(true);
    render(<HudLayout {...props} game={newState()} scene={region} />);
    const log = screen.getByTestId('log');
    const bundle = log.parentElement!;
    expect(bundle.contains(screen.getByTestId('minimap'))).toBe(true);
    expect(bundle.contains(screen.getByText('12:00'))).toBe(true);
    expect(bundle.lastElementChild).toBe(log);
    expect(bundle.className).toContain('--keyboard-h');
    expect(bundle.className).not.toContain('z-(--z-');
  });

  it('칩과 미니맵을 담은 줄기는 스테이지 위 HUD 층이고 묶음 자체는 층을 갖지 않는다', () => {
    layout.mobile = true;
    setMinimapVisible(true);
    render(<HudLayout {...props} game={newState()} scene={region} />);
    const stack = screen.getByTestId('minimap').parentElement!.parentElement!;
    expect(stack.className).toContain('z-(--z-stage-hud)');
    expect(stack.className).toContain('relative');
  });

  it('PC와 모바일 모두 헤더가 채팅보다 먼저 그려져 탭 이동 순서가 헤더, 채팅이다', () => {
    const src = readFileSync('src/presentation/layouts/hud/HudLayout.tsx', 'utf-8');
    expect(src.indexOf('<HudHeader')).toBeGreaterThan(-1);
    expect(src.indexOf('<HudHeader')).toBeLessThan(src.indexOf('<MessageLog'));
  });

  it.each([false, true])('PC와 모바일(mobile=%s) 모두 catchSlot은 하단 묶음과 분리되고 z-index를 갖지 않는다', mobile => {
    layout.mobile = mobile;
    setMinimapVisible(true);
    let catchSlot: HTMLDivElement | null = null;
    render(<HudLayout {...props} game={newState()} scene={region} onCatchSlot={el => { catchSlot = el; }} />);
    const log = screen.getByTestId('log');
    const bundle = log.parentElement!;
    expect(catchSlot).not.toBeNull();
    expect(bundle.contains(catchSlot)).toBe(false);
    expect(catchSlot!.className).toContain('pointer-events-none');
    expect(catchSlot!.className).not.toMatch(/\bz-/);
  });
});

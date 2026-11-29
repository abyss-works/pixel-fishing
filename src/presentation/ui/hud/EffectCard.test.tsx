import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { COOKING_UNLOCK_BOAT } from '../../../game/content/cooking';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { gameDayOf } from '../../../game/rules/time';

const NOW = '2026-11-12T00:00:00.000Z';
vi.mock('../../../features/gameplay/service/useGameTime', () => ({ useNow: () => NOW }));

import EffectCard from './EffectCard';

afterEach(cleanup);

const at = (ms: number): string => new Date(Date.parse(NOW) + ms).toISOString();

describe('EffectCard (적용 중인 효과 카드)', () => {
  it('요리가 열리기 전이고 적용 중인 효과도 없으면 잠금 카드를 보이고 부엌 해금 조건을 툴팁으로 알린다', () => {
    render(<EffectCard game={{ ...newState(), boat: COOKING_UNLOCK_BOAT - 1 }} accountState="account" />);
    const group = screen.getByRole('group', { name: '적용 중인 효과 잠김' });
    expect(group.querySelectorAll('[data-effect-kind]')).toHaveLength(4);
    expect(group.querySelector('[data-glyph="lock"]')).not.toBeNull();
    expect(screen.queryAllByRole('meter')).toHaveLength(4);
    fireEvent.mouseEnter(group.parentElement!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('인도양 항로가 열리면 부엌에서 도시락과 미끼를 만들 수 있어요.');
  });

  it('요리가 열린 뒤 적용 중인 효과가 없으면 네 자리가 모두 꺼진 누를 수 있는 카드이고 카드 전체 호버 툴팁 하나가 네 자리의 없음과 안내 한 줄을 묶는다', () => {
    const onOpenEffects = vi.fn();
    render(<EffectCard game={{ ...newState(), boat: COOKING_UNLOCK_BOAT }} accountState="account" onOpenEffects={onOpenEffects} />);
    const btn = screen.getByRole('button', { name: /^적용 중인 효과\. 도시락 없음\. 미끼 없음\. 비약 없음\. 운세 없음\. .+$/ });
    expect([...btn.children].map(el => el.getAttribute('data-on'))).toEqual(['false', 'false', 'false', 'false']);
    expect(btn.querySelector('[data-glyph="lock"]')).toBeNull();
    fireEvent.mouseEnter(btn.parentElement!);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('적용 중인 효과');
    expect(tip).toHaveTextContent('도시락없음미끼없음비약없음운세없음');
    expect(tip).toHaveTextContent('꺼진 자리는 가방에서 사용하면 켜져요.');
    expect(tip).not.toHaveTextContent('물고기를 낚으면');
    fireEvent.click(btn);
    expect(onOpenEffects).toHaveBeenCalledTimes(1);
  });

  it('적용 중인 효과는 한 카드에 도시락, 미끼, 비약, 운세 순서로 네 자리가 켜지고 자리마다 막대를 갖는다', () => {
    const onOpenEffects = vi.fn();
    const day = gameDayOf(NOW);
    const game: GameState = {
      ...newState(), boat: COOKING_UNLOCK_BOAT,
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: at(100 * 3_600_000) }, bait: { id: 'cook-bait-rare', endsAt: at(60_000) } },
      potions: { 'luck-small': day }, fortune: { day, kind: 'fish', index: 5 },
    };
    render(<EffectCard game={game} accountState="account" onOpenEffects={onOpenEffects} />);
    const card = screen.getByRole('button', { name: /^적용 중인 효과\. 도시락 .+ 남음\. .+ 미끼 .+ 남음\. .+ 비약 .+ 하루 동안\. .+ 운세 .+ 하루 동안\. .+$/ });
    expect([...card.children].map(el => el.getAttribute('data-effect-kind'))).toEqual(['lunch', 'bait', 'potion', 'fortune']);
    const meters = screen.getAllByRole('meter');
    expect(meters).toHaveLength(4);
    expect(meters[0]).toHaveAttribute('aria-valuenow', '1');
    fireEvent.focus(card);
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    fireEvent.click(card);
    expect(onOpenEffects).toHaveBeenCalledTimes(1);
  });
});

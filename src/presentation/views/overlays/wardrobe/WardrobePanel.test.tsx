import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { newState } from '../../../../game/rules/logic';
import type { GameState } from '../../../../game/rules/logic';
import WardrobePanel from './WardrobePanel';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

function openHatsTab(game: GameState) {
  render(
    <WardrobePanel
      game={game}
      busy={false}
      onWearOutfit={vi.fn()}
      onBuyOutfit={vi.fn()}
      onChangeClothes={vi.fn()}
      onBuyHat={vi.fn()}
      onWearHat={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /모자/ }));
}

describe('WardrobePanel(옷장 창) 모자 상세', () => {
  afterEach(cleanup);

  it('보유한 업적 모자를 고르면 가격 0G 대신 업적 보상 출처와 업적 이름을 보인다', () => {
    openHatsTab(seed({ hats: ['straw-hat'] }));
    fireEvent.click(screen.getByRole('button', { name: '밀짚모자' }));

    expect(screen.queryByText(/0G/)).toBeNull();
    expect(screen.getByText(/업적 보상/)).toBeTruthy();
    expect(screen.getByText('마을 돌연변이 도감')).toBeTruthy();
    expect(screen.getByRole('button', { name: '쓰기' })).toBeTruthy();
  });

  it('보유한 골드 모자를 고르면 기존처럼 가격을 보인다', () => {
    openHatsTab(seed({ hats: ['cap-red'] }));
    fireEvent.click(screen.getByRole('button', { name: '빨간 모자' }));

    expect(screen.getByText('50,000G')).toBeTruthy();
    expect(screen.queryByText(/업적 보상/)).toBeNull();
  });

  it('미보유 업적 모자를 고르면 해금 조건, 진척, 업적 모자 버튼을 보인다', () => {
    openHatsTab(seed());
    fireEvent.click(screen.getByRole('button', { name: '밀짚모자, 아직 없음' }));

    expect(screen.getByText(/해금 조건/)).toBeTruthy();
    expect(screen.getByText(/진척/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '업적 모자' })).toBeTruthy();
  });

  it('미보유 이벤트 모자는 숨기고 보유한 이벤트 모자는 이벤트 한정 출처와 쓰기 버튼을 보인다', () => {
    openHatsTab(seed({ gold: 1_000_000 }));
    expect(screen.queryByRole('button', { name: /천지 강태공 삿갓/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /천년 비늘 왕관/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /산타모자/ })).toBeNull();
    cleanup();

    openHatsTab(seed({ hats: ['event-hat-basin-conical'] }));
    fireEvent.click(screen.getByRole('button', { name: '천지 강태공 삿갓' }));
    expect(screen.queryByText(/0G/)).toBeNull();
    expect(screen.getByText('이벤트 한정 모자')).toBeTruthy();
    expect(screen.getByRole('button', { name: '쓰기' })).toBeTruthy();
    cleanup();

    openHatsTab(seed({ hats: ['santa-hat'] }));
    fireEvent.click(screen.getByRole('button', { name: '산타모자' }));
    expect(screen.queryByText(/0G/)).toBeNull();
    expect(screen.getByText(/이벤트 한정/)).toBeTruthy();
    expect(screen.getByText('겨울 이벤트 접속 선물')).toBeTruthy();
    expect(screen.getByRole('button', { name: '쓰기' })).toBeTruthy();
  });
});

describe('WardrobePanel(옷장 창) 의상 상세', () => {
  afterEach(cleanup);

  function openOutfits(game: GameState) {
    render(
      <WardrobePanel
        game={game}
        busy={false}
        onWearOutfit={vi.fn()}
        onBuyOutfit={vi.fn()}
        onChangeClothes={vi.fn()}
        onBuyHat={vi.fn()}
        onWearHat={vi.fn()}
        onClose={vi.fn()}
      />,
    );
  }

  it('미보유 이벤트 의상은 잠긴 카드로 보이고 상세에 입장 우편 안내를 보인다', () => {
    openOutfits(seed());
    fireEvent.click(screen.getByRole('button', { name: '눈사람 몸 의상 고르기, 잠김' }));

    expect(screen.getByText('이벤트맵에 입장하면 우편으로 받을 수 있어요.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '잠김' })).toBeTruthy();
    expect(screen.queryByText(/50,000G/)).toBeNull();
  });

  it('골드가 모자라면 사기 버튼을 막고 이유를 보인다', () => {
    openOutfits(seed({ gold: 0 }));
    fireEvent.click(screen.getByRole('button', { name: '우비 의상 고르기, 잠김' }));

    expect(screen.getByText('50,000G')).toBeTruthy();
    expect(screen.getByText('골드가 부족해요.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /사기 50,000G/ })).toBeDisabled();
  });
});

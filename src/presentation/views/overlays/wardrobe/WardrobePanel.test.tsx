import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { newState } from '../../../../game/rules/logic';
import type { GameState } from '../../../../game/rules/logic';
import WardrobePanel from './WardrobePanel';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

function renderPanel(game: GameState, over: Partial<Parameters<typeof WardrobePanel>[0]> = {}) {
  const props = {
    game,
    busy: false,
    onWearOutfit: vi.fn(),
    onBuyOutfit: vi.fn(),
    onChangeClothes: vi.fn(),
    onBuyHat: vi.fn(),
    onWearHat: vi.fn(),
    onWearCostume: vi.fn(),
    onWearBoatSkin: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
  const view = render(<WardrobePanel {...props} />);
  return { ...props, rerender: view.rerender };
}

function openHatsTab(game: GameState, over: Partial<Parameters<typeof WardrobePanel>[0]> = {}) {
  const props = renderPanel(game, over);
  fireEvent.click(screen.getByRole('button', { name: /^모자/ }));
  return props;
}

function openBoatSkinsTab(game: GameState, over: Partial<Parameters<typeof WardrobePanel>[0]> = {}) {
  const props = renderPanel(game, over);
  fireEvent.click(screen.getByRole('button', { name: '배 스킨' }));
  return props;
}

const costumed = (over: Partial<GameState> = {}) => seed({
  costumes: ['snowman'],
  look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: 'snowman', boatSkin: null },
  ...over,
});

describe('WardrobePanel(옷장 창) 탭과 옷 탭 구성', () => {
  afterEach(cleanup);

  it('탭은 옷, 모자, 배 스킨 셋이고 의상·색 탭은 없다', () => {
    renderPanel(seed());
    expect(screen.getByRole('button', { name: '옷' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^모자/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: '배 스킨' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '의상' })).toBeNull();
    expect(screen.queryByRole('button', { name: '색' })).toBeNull();
  });

  it('옷 탭에 보이는 코스튬 카드, 의상 6칸, 프리셋 6칸, 웃옷·바지 색을 위에서 아래로 둔다', () => {
    renderPanel(seed());
    expect(screen.getByRole('button', { name: /눈사람 코스튬 고르기/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /강태공 세트 코스튬 고르기/ })).toBeNull();
    for (const name of ['기본', '우비', '노을 조끼', '해군 제복', '숲 코트', '밤바다 두건']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${name} 의상 고르기`) })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: '밤바다 색 조합 고르기' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '웃옷 1번 색' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '바지 12번 색' })).toBeTruthy();
    cleanup();

    renderPanel(seed({ costumes: ['angler-champion'] }));
    expect(screen.getByRole('button', { name: '강태공 세트 코스튬 고르기' })).toBeTruthy();
  });
});

describe('WardrobePanel(옷장 창) 코스튬', () => {
  afterEach(cleanup);

  it('코스튬 카드는 고르기만 하고 입기·벗기 버튼을 두지 않는다', () => {
    renderPanel(seed({ costumes: ['snowman'] }));
    expect(screen.getByRole('button', { name: /눈사람 코스튬 고르기/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '눈사람 코스튬 입기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '눈사람 코스튬 벗기' })).toBeNull();
  });

  it('미보유 코스튬 카드를 고르면 아래 액션 줄에 잠김 버튼과 이벤트 안내를 보인다', () => {
    renderPanel(seed());
    fireEvent.click(screen.getByRole('button', { name: '눈사람 코스튬 고르기, 잠김' }));
    expect(screen.getByRole('button', { name: '눈사람 코스튬 잠김' })).toBeDisabled();
    expect(screen.getByText('이벤트 보상')).toBeTruthy();
    expect(screen.getAllByText('이벤트에서 받을 수 있어요.').length).toBeGreaterThan(0);
  });

  it('가진 코스튬 카드를 고르면 아래 액션 줄 [입기]가 입기를 보낸다', () => {
    const props = renderPanel(seed({ costumes: ['snowman'] }));
    fireEvent.click(screen.getByRole('button', { name: '눈사람 코스튬 고르기' }));
    fireEvent.click(screen.getByRole('button', { name: '눈사람 코스튬 입기' }));
    expect(props.onWearCostume).toHaveBeenCalledWith('snowman');
  });

  it('입고 있는 코스튬이 기본 선택이고 아래 액션 줄 [벗기]가 벗긴다', () => {
    const props = renderPanel(costumed());
    fireEvent.click(screen.getByRole('button', { name: '눈사람 코스튬 벗기' }));
    expect(props.onWearCostume).toHaveBeenCalledWith(null);
  });

  it('코스튬을 입고 있으면 옷 탭 맨 위 배너를 보이고 배너에는 벗기 버튼이 없다', () => {
    renderPanel(costumed());
    expect(screen.getByText(/코스튬이 옷과 모자를 덮고 있어요/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '벗기' })).toBeNull();
  });

  it('모자 탭에서도 코스튬이 모자를 덮는다고 알린다', () => {
    openHatsTab(costumed());
    expect(screen.getByText(/코스튬이 모자를 덮고 있어요/)).toBeTruthy();
    expect(screen.getByText(/코스튬을 벗었을 때 보여요/)).toBeTruthy();
  });

  it('코스튬 카드를 고르면 입어 본 모습 캡션을 보인다', () => {
    renderPanel(seed({ costumes: ['snowman'] }));
    fireEvent.click(screen.getByRole('button', { name: '눈사람 코스튬 고르기' }));
    expect(screen.getByText('입어 본 모습')).toBeTruthy();
    expect(screen.getAllByText('눈사람 코스튬').length).toBeGreaterThan(0);
  });

  it('색을 고르는 것은 선택한 코스튬을 바꾸지 않는다', () => {
    renderPanel(costumed());
    fireEvent.click(screen.getByRole('button', { name: '웃옷 5번 색' }));
    expect(screen.getByRole('button', { name: '눈사람 코스튬 벗기' })).toBeTruthy();
    expect(screen.getByText('코스튬을 벗으면 이 모습이에요')).toBeTruthy();
  });

  it('코스튬을 입지 않았으면 색을 고를 때 고른 모습 캡션을 보인다', () => {
    renderPanel(seed());
    fireEvent.click(screen.getByRole('button', { name: '웃옷 5번 색' }));
    expect(screen.getByText('고른 모습')).toBeTruthy();
  });
});

describe('WardrobePanel(옷장 창) 의상 카드', () => {
  afterEach(cleanup);

  it('의상 카드는 고르기만 하고 사기·입기 버튼을 두지 않는다', () => {
    renderPanel(seed({ gold: 50_000 }));
    expect(screen.queryByRole('button', { name: '우비 의상 사기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '우비 의상 입기' })).toBeNull();
    expect(screen.getByText('50,000G')).toBeTruthy();
  });

  it('미보유 의상 카드를 고르면 아래 액션 줄에 가격과 막힌 [사기] 이유를 보인다', () => {
    renderPanel(seed({ gold: 0 }));
    fireEvent.click(screen.getByRole('button', { name: '우비 의상 고르기, 잠김' }));
    expect(screen.getByText('가격 50,000G')).toBeTruthy();
    expect(screen.getByText('골드가 부족해요.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '우비 의상 사기' })).toBeDisabled();
  });

  it('골드가 충분하면 아래 액션 줄 [사기]가 구매를 보낸다', () => {
    const props = renderPanel(seed({ gold: 50_000 }));
    fireEvent.click(screen.getByRole('button', { name: '우비 의상 고르기, 잠김' }));
    fireEvent.click(screen.getByRole('button', { name: '우비 의상 사기' }));
    expect(props.onBuyOutfit).toHaveBeenCalledWith('raincoat');
  });

  it('보유한 의상 카드를 고르면 아래 액션 줄 [입기]가 의상 입기를 보낸다', () => {
    const props = renderPanel(seed({ outfits: ['raincoat'] }));
    fireEvent.click(screen.getByRole('button', { name: '우비 의상 고르기' }));
    fireEvent.click(screen.getByRole('button', { name: '우비 의상 입기' }));
    expect(props.onWearOutfit).toHaveBeenCalledWith('raincoat');
  });

  it('입고 있는 의상이 기본 선택이면 버튼 없이 입는 중만 보인다', () => {
    renderPanel(seed());
    expect(screen.queryByRole('button', { name: '기본 의상 입기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '기본 의상 입는 중' })).toBeNull();
    expect(screen.getAllByText('입는 중').length).toBeGreaterThan(0);
  });

  it('저장 외형이 바뀌면 기본 선택으로 돌아간다', () => {
    const props = renderPanel(seed({ outfits: ['raincoat'] }));
    fireEvent.click(screen.getByRole('button', { name: '우비 의상 고르기' }));
    expect(screen.getByRole('button', { name: '우비 의상 입기' })).toBeTruthy();

    props.rerender(<WardrobePanel {...props} game={seed({ outfits: ['raincoat'], look: { ...seed().look, outfit: 'raincoat' } })} />);
    expect(screen.queryByRole('button', { name: '우비 의상 입기' })).toBeNull();
    expect(screen.getAllByText('입는 중').length).toBeGreaterThan(0);
  });
});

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

  it('모자 칸을 고르면 코스튬을 벗긴 모습으로 미리보고 캡션을 보인다', () => {
    openHatsTab(costumed({ hats: ['cap-red'] }));
    fireEvent.click(screen.getByRole('button', { name: '빨간 모자' }));
    expect(screen.getByText('코스튬을 벗으면 이 모습이에요')).toBeTruthy();
  });
});

describe('WardrobePanel(옷장 창) 배 스킨 탭', () => {
  afterEach(cleanup);

  it('미보유 숨김 배 스킨은 카드를 노출하지 않고 원래 배 모습만 보인다', () => {
    openBoatSkinsTab(seed({ boat: 3 }));
    expect(screen.getByRole('button', { name: '원래 배 모습, 적용 중' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /강태공 뗏목/ })).toBeNull();
    expect(screen.getByText('지금 적용 중인 모습')).toBeTruthy();
    expect(screen.getByText(/원래 배 모습 \(3단계/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '적용 중' })).toBeDisabled();
  });

  it('배 0단계에서는 경고 안내와 배 없음 상태를 보이고 적용 버튼이 비활성이다', () => {
    openBoatSkinsTab(seed({ boat: 0, boatSkins: ['angler-raft'] }));
    expect(screen.getByText('배 구매 후 적용 가능')).toBeTruthy();
    expect(screen.getByText('배 없음 (0단계)')).toBeTruthy();
    expect(screen.getByText('아직 배가 없어 목공소에서 조각배(1단계)를 구매하면 배 스킨을 적용할 수 있어요.')).toBeTruthy();
    expect(screen.getByText('조각배 구매 전')).toBeTruthy();
    expect(screen.getByRole('button', { name: '원래 배 모습, 배 없음' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '강태공 뗏목, 보유 (배 필요)' })).toBeTruthy();
    expect(screen.getByText('조각배(1단계)를 먼저 구매해야 배 스킨을 적용할 수 있어요.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '적용 불가' })).toBeDisabled();
  });

  it('배 1단계 이상에서 보유 배 스킨을 고르면 미리보기와 적용 버튼이 활성화되고 onWearBoatSkin을 호출한다', () => {
    const props = openBoatSkinsTab(seed({ boat: 8, boatSkins: ['angler-raft'] }));
    expect(screen.getByText('배 스킨을 적용하면 모습만 바뀌고, 실제 배 단계의 성능과 해역 진입 조건은 그대로 유지돼요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '강태공 뗏목, 보유 중' }));
    expect(screen.getByText('미리 보는 모습')).toBeTruthy();
    expect(screen.getByText('배 스킨: 강태공 뗏목')).toBeTruthy();
    expect(screen.getByText('적용을 누르면 외형만 바뀌고 8단계 성능은 그대로 유지돼요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '적용' }));
    expect(props.onWearBoatSkin).toHaveBeenCalledWith('angler-raft');
  });

  it('배 스킨 적용 중에 원래 배 모습을 고르고 적용하면 null로 해제한다', () => {
    const props = openBoatSkinsTab(seed({
      boat: 8,
      boatSkins: ['angler-raft'],
      look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: 'angler-raft' },
    }));
    expect(screen.getByRole('button', { name: '강태공 뗏목, 적용 중' })).toBeTruthy();
    expect(screen.getByText('지금 바다에 적용 중인 모습이에요. (8단계 성능 유지)')).toBeTruthy();
    expect(screen.getByRole('button', { name: '적용 중' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '원래 배 모습, 기본' }));
    fireEvent.click(screen.getByRole('button', { name: '적용' }));
    expect(props.onWearBoatSkin).toHaveBeenCalledWith(null);
  });
});

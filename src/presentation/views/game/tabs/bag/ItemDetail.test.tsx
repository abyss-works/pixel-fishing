import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ARTIFACTS } from '../../../../../game/content/artifacts';
import { COOKING_UNLOCK_BOAT, ENERGY_DESCRIPTIONS, ENERGY_ITEM_IDS, recipeById } from '../../../../../game/content/cooking';
import { POTIONS } from '../../../../../game/content/potions';
import { newState } from '../../../../../game/rules/logic';
import type { GameState } from '../../../../../game/rules/logic';
import { selectItemSection } from '../../../../../features/kitchen/model/bagItems';
import { resetKeyScopes } from '../../../../ui/hotkeys';
import ItemDetail from './ItemDetail';

const NOW = '2026-11-12T00:00:00.000Z';
const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();
const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), boat: COOKING_UNLOCK_BOAT, ...over });

afterEach(() => {
  cleanup();
  resetKeyScopes();
});

describe('ItemDetail', () => {
  it('활성 중인 도시락의 48px 그림, 로어, 수치 효과, 남은 상태, 먹기 버튼을 보이고 하단 닫기 버튼은 두지 않는다', () => {
    const view = selectItemSection(
      seed({
        items: { 'cook-lunch-named': 1 },
        slots: { lunch: { id: 'cook-lunch-named', endsAt: at(6 * HOUR + 12 * 60_000) }, bait: null },
      }),
      NOW,
      'account',
    );
    if (view.state !== 'open') throw new Error('open이어야 해요');
    const row = view.lunch.find(r => r.recipe.id === 'cook-lunch-named')!;
    const onUse = vi.fn();
    const onClose = vi.fn();

    render(
      <ItemDetail
        target={{ kind: 'recipe', row, lockLines: null, onUse }}
        busy={false}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('canvas')).toHaveAttribute('width', '48');
    expect(within(dialog).getByText('암불 티얄')).toBeInTheDocument();
    expect(within(dialog).getByText('도시락')).toBeInTheDocument();
    expect(within(dialog).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '네임드 조우 확률')).toBeInTheDocument();
    expect(within(dialog).getByText('네임드')).toBeInTheDocument();
    expect(within(dialog).getByText('+50%')).toBeInTheDocument();
    expect(within(dialog).getByText('9시간')).toBeInTheDocument();
    expect(within(dialog).getByText('1개')).toBeInTheDocument();
    expect(within(dialog).getByText('사용 중')).toBeInTheDocument();
    expect(within(dialog).getByText('남음 6시간 12분')).toBeInTheDocument();
    expect(within(dialog).getByText(recipeById('cook-lunch-named')!.description)).toBeInTheDocument();
    expect(within(dialog).getByText('방치로 낚을 때만 효과가 있어요.')).toBeInTheDocument();
    expect(within(dialog).getByText('접속하지 않아도 지속 시간이 흘러요.')).toBeInTheDocument();

    // 본문 순서: 설명(로어) → 효과 → 상태 수치(지속 시간·보유 수량·현재 상태) → 주의사항
    const descEl = within(dialog).getByText(recipeById('cook-lunch-named')!.description);
    const effectEl = within(dialog).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '네임드 조우 확률');
    const durationEl = within(dialog).getByText('지속 시간');
    const noteEl = within(dialog).getByText('방치로 낚을 때만 효과가 있어요.');
    expect(descEl.compareDocumentPosition(effectEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(effectEl.compareDocumentPosition(durationEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(durationEl.compareDocumentPosition(noteEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 모달 닫기는 우상단 X만 두고 하단 닫기 버튼은 두지 않는다
    expect(within(dialog).getAllByRole('button', { name: '닫기' })).toHaveLength(1);
    expect(within(dialog).getByRole('button', { name: '사용' })).toBeEnabled();

    fireEvent.click(within(dialog).getByRole('button', { name: '사용' }));
    expect(onUse).toHaveBeenCalledWith(row);

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('미보유 전설 미끼와 비수치형 달빛 미끼 효과를 깔끔히 렌더링하고 미보유 버튼은 비활성이다', () => {
    const view = selectItemSection(seed({ artifacts: ['sargasso-net'], items: { 'cook-bait-night': 2 } }), NOW, 'account');
    if (view.state !== 'open') throw new Error('open이어야 해요');

    const legendary = view.bait.find(r => r.recipe.id === 'cook-bait-legendary')!;
    render(
      <ItemDetail
        target={{ kind: 'recipe', row: legendary, lockLines: null, onUse: vi.fn() }}
        busy={false}
        onClose={vi.fn()}
      />,
    );
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('용연향 미끼')).toBeInTheDocument();
    expect(within(dialog).getByText('(전설)')).toHaveAttribute('data-rarity', 'legendary');
    expect(within(dialog).getByText('미끼')).toBeInTheDocument();
    expect(within(dialog).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '전설 어종 출현 비중')).toBeInTheDocument();
    expect(within(dialog).getByText('전설')).toHaveAttribute('data-rarity', 'legendary');
    expect(within(dialog).getByText('+80%')).toBeInTheDocument();
    expect(within(dialog).getByText('2분 30초')).toBeInTheDocument();
    expect(within(dialog).getByText('0개')).toBeInTheDocument();
    expect(within(dialog).getByText('미보유')).toBeInTheDocument();
    expect(within(dialog).getByText('직접 챔질해 낚을 때만 효과가 있어요.')).toBeInTheDocument();
    expect(within(dialog).getByText('접속하지 않아도 지속 시간이 흘러요.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '사용' })).toBeDisabled();

    cleanup();
    const night = view.bait.find(r => r.recipe.id === 'cook-bait-night')!;
    render(
      <ItemDetail
        target={{ kind: 'recipe', row: night, lockLines: null, onUse: vi.fn() }}
        busy={false}
        onClose={vi.fn()}
      />,
    );
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('달빛 미끼')).toBeInTheDocument();
    expect(within(dialog).getByText('(특수)')).toHaveAttribute('data-rarity', 'special');
    expect(within(dialog).getByText('낮에도 밤 어종이 함께 낚여요.')).toBeInTheDocument();
    expect(within(dialog).getByText('미적용')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '사용' })).toBeEnabled();
  });

  it('비약 상세는 게스트 여부와 무관하게 잠금 없이 등급색 이름, 행운 효과, 하루 동안 지속, 사용 버튼을 보인다', () => {
    const view = selectItemSection(seed({ boat: 0, items: { 'luck-small': 2 } }), NOW, 'guest');
    const potionRow = view.potions[0];
    const onUse = vi.fn();

    render(
      <ItemDetail
        target={{ kind: 'potion', row: potionRow, lockLines: null, onUse }}
        busy={false}
        onClose={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('작은 바다 영약')).toBeInTheDocument();
    expect(within(dialog).getByText('(특수)')).toHaveAttribute('data-rarity', 'special');
    expect(within(dialog).getByText('비약')).toBeInTheDocument();
    expect(within(dialog).getByText(POTIONS[0].description)).toBeInTheDocument();
    expect(within(dialog).getByText('모든 행운 효과')).toBeInTheDocument();
    expect(within(dialog).getByText('×1.05')).toBeInTheDocument();
    expect(within(dialog).getByText('하루 동안')).toBeInTheDocument();
    expect(within(dialog).getByText('2개')).toBeInTheDocument();

    expect(within(dialog).queryByRole('group', { name: /잠김/ })).toBeNull();
    const useBtn = within(dialog).getByRole('button', { name: '사용' });
    expect(useBtn).toBeEnabled();
    fireEvent.click(useBtn);
    expect(onUse).toHaveBeenCalledWith(potionRow);

    cleanup();
    const activeView = selectItemSection(seed({ items: { 'luck-small': 1 }, potions: { 'luck-small': '2026-11-12' } }), NOW, 'account');
    render(
      <ItemDetail
        target={{ kind: 'potion', row: activeView.potions[0], lockLines: null, onUse: vi.fn() }}
        busy={false}
        onClose={vi.fn()}
      />,
    );
    const activeDialog = screen.getByRole('dialog');
    expect(within(activeDialog).getByText('사용 중')).toBeInTheDocument();
    expect(within(activeDialog).getByRole('button', { name: '사용' })).toBeDisabled();
  });

  it('잠긴 요리 상세의 하단 버튼 잠금 그룹 이름은 `${label} 잠김`이고 제작 해금 문구를 보인다', () => {
    const lockedView = selectItemSection(seed({ boat: COOKING_UNLOCK_BOAT - 1 }), NOW, 'account');
    if (lockedView.state !== 'locked') throw new Error('locked이어야 해요');
    const row = lockedView.lunch[0];

    render(
      <ItemDetail
        target={{ kind: 'recipe', row, lockLines: row.lockLines, onUse: vi.fn() }}
        busy={false}
        onClose={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    const lockGroup = within(dialog).getByRole('group', { name: `${row.label} 잠김` });
    expect(lockGroup).toHaveTextContent('인도양 항로가 열리면 부엌에서 도시락과 미끼를 만들 수 있어요.');
    expect(within(lockGroup).getByRole('button', { name: '사용' })).toBeDisabled();
  });

  it('생명의 기운 상세는 48px 그림, 등급별 로어, 보유 수량·획득처·변환 단계, 등급 분기 안내를 보이고 하단 사용 버튼을 두지 않는다', () => {
    const view = selectItemSection(
      seed({ items: { [ENERGY_ITEM_IDS.common]: 125, [ENERGY_ITEM_IDS.rare]: 30, [ENERGY_ITEM_IDS.legendary]: 10 } }),
      NOW,
      'account',
    );
    const common = view.energy.find(e => e.grade === 'common')!;
    const onClose = vi.fn();

    render(<ItemDetail target={{ kind: 'energy', cell: common }} busy={false} onClose={onClose} />);
    let dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('canvas')).toHaveAttribute('width', '48');
    expect(within(dialog).getAllByText('생명의 기운')).toHaveLength(2);
    expect(within(dialog).getByText('(일반)')).toHaveAttribute('data-rarity', 'common');
    expect(within(dialog).getByText(ENERGY_DESCRIPTIONS.common)).toBeInTheDocument();
    expect(within(dialog).getByText('12.5개')).toBeInTheDocument();
    expect(within(dialog).getByText('변환 단계')).toBeInTheDocument();
    expect(within(dialog).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '희귀 기운으로 변환 (10:1)')).toBeInTheDocument();
    expect(within(dialog).getByText((_, el) => el?.tagName === 'P' && el.textContent === '부엌에서 요리하거나 희귀 기운으로 바꿀 때 쓰며, 물고기에서 기운 얻기로 모아요.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '사용' })).toBeNull();
    expect(within(dialog).getAllByRole('button', { name: '닫기' })).toHaveLength(1);

    // 본문 순서: 로어 → 정보(보유 수량) → 안내 문구
    const descEl = within(dialog).getByText(ENERGY_DESCRIPTIONS.common);
    const qtyEl = within(dialog).getByText('보유 수량');
    const noteEl = within(dialog).getByText((_, el) => el?.tagName === 'P' && el.textContent === '부엌에서 요리하거나 희귀 기운으로 바꿀 때 쓰며, 물고기에서 기운 얻기로 모아요.');
    expect(descEl.compareDocumentPosition(qtyEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(qtyEl.compareDocumentPosition(noteEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    cleanup();
    const rare = view.energy.find(e => e.grade === 'rare')!;
    render(<ItemDetail target={{ kind: 'energy', cell: rare }} busy={false} onClose={vi.fn()} />);
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('(희귀)')).toHaveAttribute('data-rarity', 'rare');
    expect(within(dialog).getByText('3개')).toBeInTheDocument();
    expect(within(dialog).getByText((_, el) => el?.tagName === 'P' && el.textContent === '부엌에서 요리하거나 위 등급 기운으로 바꿀 때 쓰며, 물고기에서 기운 얻기로 모아요.')).toBeInTheDocument();

    cleanup();
    const legendary = view.energy.find(e => e.grade === 'legendary')!;
    render(<ItemDetail target={{ kind: 'energy', cell: legendary }} busy={false} onClose={vi.fn()} />);
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('(전설)')).toHaveAttribute('data-rarity', 'legendary');
    expect(within(dialog).getByText(ENERGY_DESCRIPTIONS.legendary)).toBeInTheDocument();
    expect(within(dialog).queryByText('변환 단계')).toBeNull();
    expect(within(dialog).getByText('부엌에서 도시락과 미끼를 요리할 때 쓰며, 물고기에서 기운 얻기로 모아요.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '사용' })).toBeNull();
  });

  it('교환 재료 상세는 등급 괄호 없는 이름, 전용 48px 스프라이트, 로어, 연결 유물·획득처·보유 수량, 전설 분기 안내를 보이고 하단 사용 버튼을 두지 않는다', () => {
    const view = selectItemSection(
      seed({ items: { 'mat-abyss-lantern': 4, 'mat-clouded-mirror': 1 } }),
      NOW,
      'account',
    );
    const tooth = view.materials.find(m => m.id === 'mat-abyss-lantern')!;
    const onClose = vi.fn();

    render(<ItemDetail target={{ kind: 'material', row: tooth }} busy={false} onClose={onClose} />);
    let dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('canvas')).toHaveAttribute('width', '48');
    const heading = within(dialog).getByRole('heading', { level: 3 });
    expect(heading).toHaveTextContent(/^돌이 된 이빨$/);
    expect(within(dialog).getByText('교환 재료')).toBeInTheDocument();
    expect(within(dialog).getByText(ARTIFACTS[0].materialDescription)).toBeInTheDocument();
    expect(within(dialog).getByText('연결 유물')).toBeInTheDocument();
    expect(within(dialog).getByText('해구의 이빨')).toBeInTheDocument();
    expect(within(dialog).getByText('(영웅)')).toHaveAttribute('data-rarity', 'epic');
    expect(within(dialog).getByText('획득처')).toBeInTheDocument();
    expect(within(dialog).getByText('메갈로돈')).toBeInTheDocument();
    expect(within(dialog).getByText('4개')).toBeInTheDocument();
    expect(within(dialog).getByText((_, el) => el?.tagName === 'P' && el.textContent === '수배판에서 유물을 교환하거나 강화할 때 쓰며, 네임드 토벌 보상으로 얻어요.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '사용' })).toBeNull();
    expect(within(dialog).getAllByRole('button', { name: '닫기' })).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    cleanup();
    const mirror = view.materials.find(m => m.id === 'mat-clouded-mirror')!;
    render(<ItemDetail target={{ kind: 'material', row: mirror }} busy={false} onClose={vi.fn()} />);
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { level: 3 })).toHaveTextContent(/^흐려진 손거울$/);
    expect(within(dialog).getByText('마미 와타의 거울')).toBeInTheDocument();
    expect(within(dialog).getByText('(전설)')).toHaveAttribute('data-rarity', 'legendary');
    expect(within(dialog).getByText('아다마스토르')).toBeInTheDocument();
    expect(within(dialog).getByText('1개')).toBeInTheDocument();
    expect(within(dialog).getByText((_, el) => el?.tagName === 'P' && el.textContent === '수배판에서 유물을 교환할 때 쓰며, 네임드 토벌 보상으로 얻어요.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '사용' })).toBeNull();
  });
});

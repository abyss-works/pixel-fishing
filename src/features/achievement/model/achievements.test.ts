import { describe, it, expect } from 'vitest';
import { topZoneOfSpot } from '../../../game/content/zones';
import { FISH, newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import {
  ACHIEVEMENT_MODAL_TABS,
  ACHIEVEMENT_TABS,
  achievementRowById,
  achievementRows,
  achievementSummary,
  canClaim,
  claimableCount,
  cosmeticCards,
  cumulativeBonusCards,
  modalTabClaimableCount,
  newlyClaimable,
  rowStatusOf,
  tabClaimableCount,
} from './achievements';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

describe('탭', () => {
  it('프로필 호환 3탭과 모달 5탭 구성을 함께 제공한다', () => {
    expect(ACHIEVEMENT_TABS.map(t => t.key)).toEqual(['progress', 'bonus', 'cosmetic']);
    expect(ACHIEVEMENT_TABS.map(t => t.label)).toEqual(['진행', '누적 보너스', '치장']);
    expect(ACHIEVEMENT_MODAL_TABS.map(t => t.key)).toEqual(['progress', 'global', 'zoneArtifact', 'special', 'cosmetic']);
    expect(ACHIEVEMENT_MODAL_TABS.map(t => t.label)).toEqual(['진행', '전체 누적', '구역과 유물', '특수', '치장']);
  });
});

describe('행 상태', () => {
  it('저장이 없으면 진행 중, claimable이면 받을 수 있음, claimed면 받음이다', () => {
    expect(rowStatusOf(seed(), 'big-50')).toBe('progress');
    expect(rowStatusOf(seed({ achievements: { 'big-50': 'claimable' } }), 'big-50')).toBe('claimable');
    expect(rowStatusOf(seed({ achievements: { 'big-50': 'claimed' } }), 'big-50')).toBe('claimed');
  });
});

describe('행 진척', () => {
  it('진척은 규칙 판정의 현재와 목표다', () => {
    const row = achievementRowById(seed(), 'big-50')!;
    expect(row.progress).toEqual({ current: 0, target: 50 });
    expect(row.status).toBe('progress');
  });
  it('모르는 id는 행을 만들지 않는다', () => {
    expect(achievementRowById(seed(), 'no-such')).toBeUndefined();
  });
});

describe('탭 목록 정렬', () => {
  it('받을 수 있는 업적이 맨 위, 그 아래 진행 중, 마지막에 받은 순이다', () => {
    const state = seed({
      achievements: {
        'spot-basic-pond': 'claimed',
        'spot-full-sea': 'claimable',
      },
    });
    const rows = achievementRows(state, 'progress');
    expect(rows[0].def.id).toBe('spot-full-sea');
    expect(rows[0].status).toBe('claimable');
    expect(rows[rows.length - 1].def.id).toBe('spot-basic-pond');
    expect(rows[rows.length - 1].status).toBe('claimed');
  });
  it('같은 상태 안에서는 정의 순서를 지킨다', () => {
    const rows = achievementRows(seed(), 'progress');
    expect(rows).toHaveLength(34);
    expect(rows[0].def.id).toBe('spot-basic-pond');
    expect(rows[rows.length - 1].def.id).toBe('spot-full-greenlandfjord');
  });
});

describe('요약 줄', () => {
  it('받을 골드와 모자를 claimable 업적의 보상으로 합산하고 받은 수를 센다', () => {
    const state = seed({
      achievements: {
        'spot-basic-sea': 'claimable',
        'variant-village': 'claimable',
        'spot-full-sea': 'claimed',
      },
    });
    expect(achievementSummary(state)).toEqual({ claimed: 1, total: 86, gold: 1_200, hats: 1, canClaimAll: true });
    expect(tabClaimableCount(state, 'progress')).toBe(1);
    expect(tabClaimableCount(state, 'bonus')).toBe(0);
    expect(tabClaimableCount(state, 'cosmetic')).toBe(1);
    expect(modalTabClaimableCount(state, 'global')).toBe(0);
    expect(modalTabClaimableCount(state, 'zoneArtifact')).toBe(0);
  });
  it('받을 수 있는 업적이 없으면 모두 받기는 거짓이다', () => {
    expect(achievementSummary(seed())).toMatchObject({ gold: 0, hats: 0, canClaimAll: false });
  });
  it('게스트는 받을 수 있는 업적이 있어도 모두 받기가 거짓이다', () => {
    const state = seed({ achievements: { 'spot-basic-sea': 'claimable' } });
    expect(achievementSummary(state, true).canClaimAll).toBe(false);
  });
  it('메뉴 배지 수와 요약 줄의 받을 수 있는 수는 같다', () => {
    const state = seed({ achievements: { 'spot-basic-sea': 'claimable', 'variant-village': 'claimable' } });
    expect(claimableCount(state)).toBe(2);
  });

  it('폐지된 옛 id와 미등록 id가 claimable이어도 배지·요약 줄·모두 받기는 화면에 보이는 현행 목록과 일치한다', () => {
    const ghostOnly = seed({
      achievements: {
        'zone-basic-pacific': 'claimable',
        'manual-variant-1': 'claimable',
        'manual-10': 'claimable',
        'no-such': 'claimable',
      },
    });
    expect(claimableCount(ghostOnly)).toBe(0);
    expect(achievementSummary(ghostOnly)).toMatchObject({ claimed: 0, gold: 0, hats: 0, canClaimAll: false });
    expect(ACHIEVEMENT_TABS.reduce((n, t) => n + tabClaimableCount(ghostOnly, t.key), 0)).toBe(0);

    const mixed = seed({
      achievements: {
        ...ghostOnly.achievements,
        'spot-basic-sea': 'claimable',
        'variant-village': 'claimable',
        'named-megalodon-1': 'claimable',
      },
    });
    const visibleProgressClaimable = achievementRows(mixed, 'progress').filter(r => r.status === 'claimable');
    const visibleCosmeticClaimable = cosmeticCards(mixed, 'all').filter(c =>
      c.kind === 'single' ? c.row.status === 'claimable' : c.status === 'claimable');
    const visibleGold = visibleProgressClaimable.reduce(
      (n, r) => n + (r.def.reward.kind === 'gold' ? r.def.reward.gold : 0), 0);
    const visibleHats = visibleCosmeticClaimable.length;

    expect(claimableCount(mixed)).toBe(ACHIEVEMENT_TABS.reduce((n, t) => n + tabClaimableCount(mixed, t.key), 0));
    expect(claimableCount(mixed)).toBe(visibleProgressClaimable.length + visibleHats);
    expect(achievementSummary(mixed)).toMatchObject({
      gold: visibleGold,
      hats: visibleHats,
      canClaimAll: true,
    });
  });
});

describe('누적 보너스 카드', () => {
  it('43개(전체 11 + 특수 1 + 구역 21 + 유물 10) 다단계 누적 보너스 카드를 생성한다', () => {
    const boosted = seed({
      artifacts: ['mami-wata-mirror'],
      achievementCounters: {
        'manual.total': 1_000,
        'sell.gold': 10_000_000,
        'named.flawless': 1,
        'energy.spent': 10_000,
        'catch.bait': 40,
        'catch.lunch': 1_000,
      },
    });
    const cards = cumulativeBonusCards(boosted);
    expect(cards).toHaveLength(43);
    expect(cards.filter(c => c.series.scope === 'global')).toHaveLength(11);
    expect(cards.filter(c => c.series.scope === 'special')).toHaveLength(1);
    expect(cards.filter(c => c.series.scope === 'zone')).toHaveLength(21);
    expect(cards.filter(c => c.series.scope === 'artifact')).toHaveLength(10);

    const manual = cards.find(c => c.series.id === 'bonus-manual-total')!;
    expect(manual.steps.map(s => s.state)).toEqual(['done', 'done', 'done', 'done', 'now', 'todo']);
    expect(manual.activeText).toBe('입질 대기 −4.8%');

    const named = cards.find(c => c.series.id === 'bonus-named-flawless')!;
    expect(named.activeText).toBe('네임드 조우 확률 +3%');

    const energy = cards.find(c => c.series.id === 'bonus-energy-spent')!;
    expect(energy.activeText).toBe('기운 획득량 +6%');

    const relic = cards.find(c => c.series.id === 'bonus-artifact-mami-wata-mirror')!;
    expect(relic.scopeLabel).toBe('유물');
    expect(relic.allDone).toBe(true);
    expect(relic.activeText).toBe('유물 증폭 +2.5%');

    const fameEmpty = cards.find(c => c.series.id === 'bonus-fame-rod')!;
    expect(fameEmpty.scopeLabel).toBe('특수');
    expect(fameEmpty.activeText).toBe('낚싯대 파워 아직 없음');
    expect(fameEmpty.steps.map(s => s.deltaText)).toEqual(['+5', '+5', '+5', '+5']);
    const fameCards = cumulativeBonusCards(seed({ fame: 1_220_000 }));
    expect(fameCards.find(c => c.series.id === 'bonus-fame-rod')?.activeText).toBe('낚싯대 파워 +10');
  });

  it('바다 7구역 지역 누적 21종은 도감 포획 수로 계산하고 손맛·직접 챔질 문구를 쓰지 않으며 전역 수동 3종은 유지한다', () => {
    const pacDayLeg = FISH.find(f => topZoneOfSpot(f.spot) === 'pacific' && f.rarity === 'legendary' && !f.night)!;
    const pacNightLeg = FISH.find(f => topZoneOfSpot(f.spot) === 'pacific' && f.rarity === 'legendary' && f.night === true)!;
    const pacCommon = FISH.find(f => topZoneOfSpot(f.spot) === 'pacific' && f.rarity === 'common')!;
    const state = seed({
      dex: {
        [pacDayLeg.id]: { normal: { count: 1, maxSize: 10, first: null }, variant: { count: 1, maxSize: 10, first: null } },
        [pacNightLeg.id]: { normal: { count: 1, maxSize: 10, first: null } },
        [pacCommon.id]: { variant: { count: 50, maxSize: 10, first: null } },
      },
    });
    const cards = cumulativeBonusCards(state);
    const zoneCards = cards.filter(c => c.series.scope === 'zone');
    expect(zoneCards).toHaveLength(21);
    for (const card of zoneCards) {
      expect(card.series.name).not.toContain('손맛');
      expect(card.series.desc).not.toContain('직접 챔질');
      expect(card.series.desc).not.toContain('손맛');
    }

    const dayCard = zoneCards.find(c => c.series.id === 'bonus-zone-day-legendary-pacific')!;
    expect(dayCard.series.name).toBe('태평양 전설');
    expect(dayCard.series.desc).toBe('태평양에서 낮에 나타나는 전설 어종을 낚아요.');
    expect(dayCard.current).toBe(2);
    expect(dayCard.activeText).toBe('희귀 이상 출현 비중 +0.3%');

    const nightCard = zoneCards.find(c => c.series.id === 'bonus-zone-night-legendary-pacific')!;
    expect(nightCard.series.name).toBe('태평양 밤 전설');
    expect(nightCard.series.desc).toBe('태평양에서 밤에만 나타나는 전설 어종을 낚아요.');
    expect(nightCard.current).toBe(1);
    expect(nightCard.activeText).toBe('밤 어종 출현 비중 +0.3%');

    const variantCard = zoneCards.find(c => c.series.id === 'bonus-zone-variant-pacific')!;
    expect(variantCard.series.name).toBe('태평양 돌연변이');
    expect(variantCard.series.desc).toBe('태평양에서 돌연변이 물고기를 낚아요.');
    expect(variantCard.current).toBe(51);
    expect(variantCard.activeText).toBe('돌연변이 출현 비중 +0.3%');

    // 전역 수동 3종은 수동 카운터 및 손맛 문구를 유지한다
    expect(cards.find(c => c.series.id === 'bonus-day-legendary')?.series.name).toBe('전체 전설 손맛');
    expect(cards.find(c => c.series.id === 'bonus-night-legendary')?.series.name).toBe('전체 밤 전설 손맛');
    expect(cards.find(c => c.series.id === 'bonus-manual-variant')?.series.name).toBe('전체 돌연변이 손맛');
    expect(cards.find(c => c.series.id === 'bonus-manual-variant')?.current).toBe(0);
  });
});

describe('치장 다단계 카드와 스포일러 가림', () => {
  it('월척 4단계(10·25·50·100종)는 월척 장부 1장 다단계 카드로 압축한다', () => {
    const cards = cosmeticCards(seed({ achievements: { 'big-10': 'claimable' } }), 'big');
    expect(cards).toHaveLength(1);
    const big = cards[0];
    expect(big.kind).toBe('bigGroup');
    if (big.kind === 'bigGroup') {
      expect(big.title).toBe('월척 장부');
      expect(big.status).toBe('claimable');
      expect(big.activeRow.def.id).toBe('big-10');
      expect(big.steps.map(s => s.label)).toEqual(['10종', '25종', '50종', '100종']);
    }
  });
  it('미토벌 네임드는 실명을 가리고 출현 해역·구역 이름으로 표기한다', () => {
    const namedCards = cosmeticCards(seed(), 'named');
    expect(namedCards).toHaveLength(8);
    const mega = namedCards.find(c => c.kind === 'namedGroup' && c.namedId === 'megalodon');
    expect(mega?.kind).toBe('namedGroup');
    if (mega?.kind === 'namedGroup') {
      expect(mega.title).toBe('태평양 네임드 토벌');
      expect(mega.title).not.toContain('메갈로돈');
      expect(mega.desc).not.toContain('메갈로돈');
      expect(mega.steps).toHaveLength(3);
    }
  });

  it('1회 이상 토벌한 네임드는 실명을 드러내고 claimable 단계를 앞으로 띄운다', () => {
    const state = seed({
      clearedNamed: ['pacific-named-megalodon'],
      achievements: { 'named-megalodon-1': 'claimable' },
    });
    const namedCards = cosmeticCards(state, 'named');
    const first = namedCards[0];
    expect(first.kind).toBe('namedGroup');
    if (first.kind === 'namedGroup') {
      expect(first.namedId).toBe('megalodon');
      expect(first.title).toBe('메갈로돈 토벌');
      expect(first.status).toBe('claimable');
      expect(first.activeRow.def.id).toBe('named-megalodon-1');
    }
  });
});

describe('새로 받을 수 있게 된 업적 감지', () => {
  it('이전에 없거나 진행 중이던 업적이 claimable이 되면 이름표를 뽑는다', () => {
    const before = seed({ achievements: { 'variant-village': 'claimable', 'catch-100000': 'claimed' } });
    const after = seed({
      achievements: {
        'variant-village': 'claimable',
        'catch-100000': 'claimed',
        'spot-basic-sea': 'claimable',
        'big-50': 'claimable',
      },
    });
    expect(newlyClaimable(before, after)).toEqual(['태평양 연안 기초', '월척 장부']);
  });
  it('이미 claimable이거나 받기로 바뀐 업적은 새 업적이 아니다', () => {
    const before = seed({ achievements: { 'spot-basic-sea': 'claimable' } });
    const after = seed({ achievements: { 'spot-basic-sea': 'claimed' } });
    expect(newlyClaimable(before, after)).toEqual([]);
  });
  it('모르는 id가 새로 claimable이 돼도 이름표를 지어내지 않는다', () => {
    const before = seed();
    const after = seed({ achievements: { 'no-such': 'claimable' } });
    expect(newlyClaimable(before, after)).toEqual([]);
  });
});

describe('받기 버튼 판정', () => {
  it('claimable이 아니면 받을 수 없다', () => {
    expect(canClaim(seed(), 'spot-basic-sea')).toBe(false);
    expect(canClaim(seed({ achievements: { 'spot-basic-sea': 'claimable' } }), 'spot-basic-sea')).toBe(true);
  });
  it('게스트는 claimable이어도 받을 수 없다', () => {
    const state = seed({ achievements: { 'spot-basic-sea': 'claimable' } });
    expect(canClaim(state, 'spot-basic-sea', true)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { BOUNTIES } from '../../../game/content/bounties';
import { FISH, newState } from '../../../game/rules/logic';
import { topZoneOfSpot } from '../../../game/content/zones';
import { selectNamedBountyCardData } from '../../bounty/model/panel';
import { selectDexDetailData, selectDexGrid, selectNamedDetail, selectNamedDex } from './catalog';

describe('도감 조회 데이터', () => {
  it('폼별 발견 수와 존·수역 어종, 활성 폼 도감 진행도를 구성한다', () => {
    const game = newState();
    const fish = FISH[0];
    game.dex[fish.id] = { normal: { count: 2, maxSize: 20, first: null } };
    const zone = topZoneOfSpot(fish.spot)!;

    const data = selectDexGrid(game, zone, 'normal');
    const spotEntry = data.spots.find(row => row.spot.id === fish.spot)!;

    expect(data.foundCount).toBe(1);
    expect(data.fishCount).toBe(FISH.length);
    expect(data.zones.find(row => row.id === zone)?.foundCount).toBeGreaterThanOrEqual(1);
    expect(spotEntry.progress).toEqual({
      found: 1,
      total: spotEntry.fishes.length,
      completed: spotEntry.fishes.length === 1,
    });
    expect(spotEntry.fishes.find(row => row.fish.id === fish.id))
      .toMatchObject({ fish, discovered: true, count: 2 });
  });

  it('일반과 돌연변이 폼 각각에 대해 해역별 progress(found, total, completed)를 독립적으로 집계한다', () => {
    const pondFish = FISH.filter(f => f.spot === 'pond');
    const riverFish = FISH.filter(f => f.spot === 'river');
    const game = newState();
    for (const f of pondFish) game.dex[f.id] = { normal: { count: 1, maxSize: 10, first: null } };
    for (const f of riverFish) game.dex[f.id] = { variant: { count: 1, maxSize: 10, first: null } };
    game.dex[pondFish[0].id] = {
      ...game.dex[pondFish[0].id],
      variant: { count: 1, maxSize: 10, first: null },
    };

    const normalGrid = selectDexGrid(game, 'village', 'normal');
    expect(normalGrid.spots.find(s => s.spot.id === 'pond')?.progress).toEqual({
      found: pondFish.length, total: pondFish.length, completed: true,
    });
    expect(normalGrid.spots.find(s => s.spot.id === 'river')?.progress).toEqual({
      found: 0, total: riverFish.length, completed: false,
    });

    const variantGrid = selectDexGrid(game, 'village', 'variant');
    expect(variantGrid.spots.find(s => s.spot.id === 'pond')?.progress).toEqual({
      found: 1, total: pondFish.length, completed: pondFish.length === 1,
    });
    expect(variantGrid.spots.find(s => s.spot.id === 'river')?.progress).toEqual({
      found: riverFish.length, total: riverFish.length, completed: true,
    });
  });

  it('네임드 도감은 대상 기록으로 달성 수와 공개 데이터를 만든다', () => {
    const game = newState();
    const quest = BOUNTIES.find(candidate => candidate.difficulty === 'named'
      && candidate.targetFish !== null)!;
    game.dex[quest.targetFish!] = { normal: { count: 1, maxSize: 20, first: null } };

    const data = selectNamedDex(game, quest.zone);

    expect(data.foundCount).toBe(1);
    expect(data.quests.find(row => row.quest.id === quest.id)).toMatchObject({
      found: true,
      displayName: expect.any(String),
    });
  });

  it('상세 화면은 폼별 기록·가격·크기 정보를 한 번에 제공한다', () => {
    const game = newState();
    const fish = FISH[0];
    game.dex[fish.id] = { normal: { count: 2, maxSize: 30, first: '2026-01-01' } };

    const forms = selectDexDetailData(game, fish);

    expect(forms).toHaveLength(2);
    expect(forms[0]).toMatchObject({
      form: 'normal', discovered: true, count: 2, maxSize: 30, firstCaught: '2026-01-01',
    });
    expect(forms[0].price).toBeGreaterThan(0);
    expect(forms[0].sizePercentile).toBeGreaterThanOrEqual(0);
    expect(forms[1].discovered).toBe(false);
  });
});

describe('네임드 상세', () => {
  const quest = BOUNTIES.find(q => q.difficulty === 'named')!;

  it('토벌 전에는 이름·로어·흔적·전승을 가리고 체력과 보상만 보인다', () => {
    const d = selectNamedDetail(newState(), quest)!;
    expect(d.found).toBe(false);
    expect([d.name, d.lore, d.trace, d.chronicle, d.firstCaught]).toEqual([null, null, null, null, null]);
    expect(d.hp).toBeGreaterThan(0);
    expect(d.reward).toEqual({ base: quest.reward, mods: [], value: quest.reward });
  });

  it('보상은 수배판 네임드 카드와 같은 내역이다(거울 페널티 포함)', () => {
    const game = { ...newState(), artifacts: ['mami-wata-mirror'] };
    const detail = selectNamedDetail(game, quest)!;
    expect(detail.reward).toEqual(selectNamedBountyCardData(game, quest, 0).reward);
    expect(detail.reward.value).toBeLessThan(quest.reward);
    expect(detail.reward.mods.map(mod => mod.label)).toEqual(['마미 와타의 거울']);
  });

  it('토벌한 뒤에는 이름·로어·흔적·전승과 처음 토벌한 날을 공개한다', () => {
    const game = newState();
    game.dex[quest.targetFish!] = { normal: { count: 1, maxSize: null, first: '2026-10-18' } };
    const d = selectNamedDetail(game, quest)!;
    expect(d.found).toBe(true);
    expect(d.name).not.toBeNull();
    expect(d.chronicle).toHaveLength(4);
    expect(d.firstCaught).toBe('2026-10-18');
  });
});

import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, CUMULATIVE_BONUS_SERIES, namedSpoilerPlace } from '../../../game/content/achievements';
import { ARTIFACTS } from '../../../game/content/artifacts';
import { FISH } from '../../../game/content/fish';
import { namedById } from '../../../game/content/named';
import { HATS } from '../../../game/content/wardrobe';
import { topZoneOfSpot } from '../../../game/content/zones';
import { MAX_BOAT } from '../../../game/rules/logic';
import { powerOfLevel } from '../../../game/rules/stats';
import { WORLD, WORLD_SPAWN } from '../../../game/world/regions/world';
import { zoneOf } from '../../../game/world/engine';
import type { PublicProfile } from '../../../platform/api';
import { selectProfileView } from './profile';

const profile = (over: Partial<PublicProfile> = {}): PublicProfile => ({
  nickname: '갈치',
  boat: 3,
  rod: 9,
  fame: 100,
  dexFish: [],
  dexVariant: [],
  artifacts: [],
  artifactLevels: {},
  hats: [],
  look: null,
  achievements: [],
  location: null,
  lastPos: null,
  online: false,
  liveRegion: null,
  liveZone: null,
  account: true,
  ...over,
});

describe('플레이어 정보 화면 데이터', () => {
  it('해역별 일반 도감과 돌연변이 수집 현황을 구역별로 집계하고 콘텐츠 외 id는 제외한다', () => {
    const pacific = FISH.filter(f => topZoneOfSpot(f.spot) === 'pacific').map(f => f.id);
    const village = FISH.filter(f => topZoneOfSpot(f.spot) === 'village').map(f => f.id);
    const view = selectProfileView(profile({
      dexFish: [...pacific, 'no-such-fish'],
      dexVariant: [...village, pacific[0], 'ghost-variant'],
    }));
    const pacificRow = view.dex.zones.find(z => z.zone === 'pacific')!;
    const villageRow = view.dex.zones.find(z => z.zone === 'village')!;
    expect(pacificRow).toMatchObject({
      name: '태평양',
      found: pacific.length,
      variantFound: 1,
      total: pacific.length,
      complete: true,
      variantComplete: false,
    });
    expect(villageRow).toMatchObject({
      name: '마을',
      found: 0,
      variantFound: village.length,
      total: village.length,
      complete: false,
      variantComplete: true,
    });
    expect(view.dex.found).toBe(pacific.length);
    expect(view.dex.variantFound).toBe(village.length + 1);
    expect(view.dex.total).toBe(FISH.length);
    expect(view.dex.zones.reduce((n, z) => n + z.total, 0)).toBe(FISH.length);
    expect(view.dex.zones.every(z => z.total > 0)).toBe(true);
  });

  it('배는 이름과 단계, 최대 단계이고 낚싯대는 레벨과 파워다', () => {
    const view = selectProfileView(profile());
    expect(view.boat).toMatchObject({ tier: 3, max: MAX_BOAT });
    expect(view.boat.name.length).toBeGreaterThan(0);
    expect(view.rod).toEqual({ level: 9, power: powerOfLevel(9) });
    expect(view.fame).toBe(100);
    expect(selectProfileView(profile({ boat: 0 })).boat.name).toBe('없음');
  });

  it('현재 또는 마지막 위치를 접속 상태와 저장 위치, 마지막 좌표에서 계산한다', () => {
    // 온라인 liveZone (하위 존 / 최상위 존)
    expect(selectProfileView(profile({ online: true, liveRegion: 'world', liveZone: 'deep' })).placeLabel).toBe('마리아나 해구');
    expect(selectProfileView(profile({ online: true, liveRegion: 'world', liveZone: 'pacific' })).placeLabel).toBe('태평양');
    // 온라인 마을 및 이벤트 호수 및 해역 미상 바다
    expect(selectProfileView(profile({ online: true, liveRegion: 'village', liveZone: null })).placeLabel).toBe('마을');
    expect(selectProfileView(profile({ online: true, liveRegion: 'championship', liveZone: null })).placeLabel).toBe('강태공 분지 호수');
    expect(selectProfileView(profile({ online: true, liveRegion: 'world', liveZone: null })).placeLabel).toBe('바다');
    // 오프라인 거점 (집, 항구)
    expect(selectProfileView(profile({ online: false, location: { kind: 'base', id: 'home' } })).placeLabel).toBe('집');
    expect(selectProfileView(profile({ online: false, location: { kind: 'base', id: 'harbor' } })).placeLabel).toBe('부산항');
    expect(selectProfileView(profile({ online: false, location: { kind: 'base', id: 'manila' } })).placeLabel).toBe('마닐라항');
    expect(selectProfileView(profile({ online: false, location: { kind: 'base', id: 'colombo' } })).placeLabel).toBe('콜롬보항');
    expect(selectProfileView(profile({ online: false, location: { kind: 'base', id: 'toamasina' } })).placeLabel).toBe('투아마시나항');
    expect(selectProfileView(profile({ online: false, location: { kind: 'base', id: 'walvisbay' } })).placeLabel).toBe('월비스베이항');
    // 오프라인 마을
    expect(selectProfileView(profile({ online: false, location: { kind: 'region', id: 'village' } })).placeLabel).toBe('마을');
    // 오프라인 마지막 바다 좌표 -> 구역 매핑
    expect(zoneOf(WORLD, WORLD_SPAWN.x, WORLD_SPAWN.y)).toBe('pacific');
    expect(selectProfileView(profile({
      online: false,
      location: { kind: 'region', id: 'world' },
      lastPos: { region: 'world', x: WORLD_SPAWN.x, y: WORLD_SPAWN.y },
    })).placeLabel).toBe('태평양');
    // 오프라인 바다 좌표가 구역 밖이면 바다
    expect(selectProfileView(profile({
      online: false,
      lastPos: { region: 'world', x: -99999, y: -99999 },
    })).placeLabel).toBe('바다');
    // 오프라인 world 지역이지만 lastPos가 없거나 다른 지역이면 바다
    expect(selectProfileView(profile({
      online: false,
      location: { kind: 'region', id: 'world' },
      lastPos: null,
    })).placeLabel).toBe('바다');
    expect(selectProfileView(profile({
      online: false,
      location: { kind: 'region', id: 'world' },
      lastPos: { region: 'village', x: 10, y: 10 },
    })).placeLabel).toBe('바다');
    // 위치 미상
    expect(selectProfileView(profile()).placeLabel).toBeNull();
  });

  it('업적은 4묶음(진행, 전체 누적, 구역과 유물, 치장)으로 나뉘고 수령 완료(claimed) 항목만 센다', () => {
    const first = ACHIEVEMENTS[0].id;
    const second = ACHIEVEMENTS[1].id;
    const view = selectProfileView(profile({
      achievements: [first, second, first, 'removed-achievement'],
    }));
    expect(view.achievements.claimed).toBe(2);
    expect(view.achievements.total).toBe(ACHIEVEMENTS.length);
    expect(view.achievements.tabs.map(t => t.label)).toEqual(['진행', '전체 누적', '구역과 유물', '치장']);
    const tabMap = new Map(view.achievements.tabs.map(t => [t.tab, t]));
    const progressDefs = ACHIEVEMENTS.filter(a => a.tab === 'progress');
    const cosmeticDefs = ACHIEVEMENTS.filter(a => a.tab === 'cosmetic');
    const claimedIds = new Set([first, second]);
    expect(tabMap.get('progress')).toMatchObject({
      claimed: progressDefs.filter(a => claimedIds.has(a.id)).length,
      total: progressDefs.length,
    });
    expect(tabMap.get('cosmetic')).toMatchObject({
      claimed: cosmeticDefs.filter(a => claimedIds.has(a.id)).length,
      total: cosmeticDefs.length,
    });
    const globalSeries = CUMULATIVE_BONUS_SERIES.filter(s => s.scope === 'global' || s.scope === 'special');
    const zoneArtifactSeries = CUMULATIVE_BONUS_SERIES.filter(s => s.scope === 'zone' || s.scope === 'artifact');
    expect(tabMap.get('global')).toMatchObject({ total: globalSeries.length });
    expect(tabMap.get('zoneArtifact')).toMatchObject({ total: zoneArtifactSeries.length });
    expect(view.achievements.bonus.global.map(c => c.series.id).sort())
      .toEqual(globalSeries.map(s => s.id).sort());
    expect(view.achievements.bonus.zoneArtifact.map(c => c.series.id).sort())
      .toEqual(zoneArtifactSeries.map(s => s.id).sort());
    expect(view.achievements.items).toHaveLength(ACHIEVEMENTS.length);
    expect(view.achievements.items.filter(item => item.claimed)).toHaveLength(2);
    const firstItem = view.achievements.items.find(item => item.id === first)!;
    expect(firstItem).toMatchObject({ id: first, claimed: true, name: ACHIEVEMENTS[0].name });
    expect(firstItem.rewardText.length).toBeGreaterThan(0);
  });

  it('전체 누적 묶음은 공개 카운터와 명성에서 순수 함수로 진척을 계산한다', () => {
    const view = selectProfileView(profile({
      fame: 1_220_000,
      achievementCounters: { 'catch.perfect': 60, 'unknown.key': 9, 'catch.auto': -4 },
    }));
    const perfect = view.achievements.bonus.global.find(c => c.series.id === 'bonus-catch-perfect')!;
    expect(perfect.current).toBe(60);
    expect(perfect.nextThreshold).toBe(100);
    const fameRod = view.achievements.bonus.global.find(c => c.series.id === 'bonus-fame-rod')!;
    expect(fameRod.current).toBe(1_220_000);
    expect(fameRod.nextThreshold).toBe(2_000_000);
    const auto = view.achievements.bonus.global.find(c => c.series.id === 'bonus-catch-auto')!;
    expect(auto.current).toBe(0);
  });

  it('구역과 유물 묶음은 공개 도감과 유물 보유에서 순수 함수로 진척을 계산한다', () => {
    const pacificDay = FISH.filter(f =>
      topZoneOfSpot(f.spot) === 'pacific' && f.rarity === 'legendary' && !f.night);
    expect(pacificDay.length).toBeGreaterThan(1);
    const view = selectProfileView(profile({
      dexFish: pacificDay.slice(0, 2).map(f => f.id),
      dexVariant: [],
      artifacts: ['abyss-angler'],
      artifactLevels: {},
    }));
    const zone = view.achievements.bonus.zoneArtifact.find(c => c.series.id === 'bonus-zone-day-legendary-pacific')!;
    expect(zone.current).toBe(2);
    expect(zone.nextThreshold).toBe(4);
    const relic = view.achievements.bonus.zoneArtifact.find(c => c.series.id === 'bonus-artifact-abyss-angler')!;
    expect(relic.current).toBe(1);
    expect(relic.nextThreshold).toBe(2);
  });

  it('카운터가 없어도 누적 묶음은 0 진척으로 보인다', () => {
    const view = selectProfileView(profile({ fame: 0 }));
    expect(view.achievements.bonus.global.length).toBeGreaterThan(0);
    expect(view.achievements.bonus.zoneArtifact.length).toBeGreaterThan(0);
    expect(view.achievements.bonus.global.every(c => c.current === 0)).toBe(true);
    expect(view.achievements.tabs.map(t => t.total).every(n => n > 0)).toBe(true);
  });

  it('남의 화면의 네임드 치장 이름표는 네임드 실명 대신 구역 기준으로 보인다', () => {
    const namedDef = ACHIEVEMENTS.find(a => a.namedId)!;
    const place = namedSpoilerPlace(namedDef.namedId!);
    const realName = namedById(namedDef.namedId!)?.name ?? '';
    expect(place.length).toBeGreaterThan(0);
    expect(realName.length).toBeGreaterThan(0);
    const count = Number(namedDef.id.split('-').pop());
    expect(Number.isInteger(count)).toBe(true);
    const view = selectProfileView(profile({ achievements: [namedDef.id] }));
    const item = view.achievements.items.find(i => i.id === namedDef.id)!;
    expect(item).toMatchObject({ claimed: true });
    expect(item.name).toBe(`${place} 네임드 토벌 ${count}회`);
    expect(item.name).not.toContain(realName);
    expect(item.desc).toBe(`${place}의 숨은 존재를 토벌해요.`);
    expect(item.desc).not.toContain(realName);
  });

  it('모자 카드 미리보기는 코스튬을 벗긴 외형이고 프로필 외형은 저장값 그대로다', () => {
    const look = { shirt: 2, pants: 7, outfit: 'vest', hat: 'cap-red', costume: 'snowman', boatSkin: null };
    const view = selectProfileView(profile({ look, hats: ['cap-red'] }));
    expect(view.look).toEqual(look);
    expect(view.collectibles.hats.slots.every(h => h.look.costume === null)).toBe(true);
    expect(view.collectibles.hats.slots.find(h => h.id === 'cap-red')?.look.hat).toBe('cap-red');
  });

  it('수집품은 모자(골드·업적·이벤트 분류, 카드 목록)와 유물(희귀·영웅 Lv1~5, 전설 레벨 없음)을 집계한다', () => {
    const goldHat = HATS.find(h => h.source === 'gold')!;
    const achHat = HATS.find(h => h.source === 'achievement')!;
    const eventHat = HATS.find(h => h.source === 'event')!;
    const rare = ARTIFACTS.find(a => a.grade === 'rare')!;
    const epic = ARTIFACTS.find(a => a.grade === 'epic')!;
    const legend = ARTIFACTS.find(a => a.grade === 'legendary')!;
    const view = selectProfileView(profile({
      hats: [goldHat.id, achHat.id, eventHat.id, goldHat.id, 'no-such-hat'],
      artifacts: [rare.id, epic.id, legend.id, 'no-such-relic'],
      artifactLevels: { [rare.id]: 4, [legend.id]: 3 },
    }));

    const permanentHats = HATS.filter(h => h.source !== 'event');
    expect(view.collectibles.hats).toMatchObject({
      owned: 3,
      total: permanentHats.length + 1,
      goldOwned: 1,
      goldTotal: HATS.filter(h => h.source === 'gold').length,
      achievementOwned: 1,
      achievementTotal: HATS.filter(h => h.source === 'achievement').length,
      eventOwned: 1,
      eventTotal: 1,
    });
    expect(view.collectibles.hats.slots).toHaveLength(permanentHats.length + 1);
    expect(view.collectibles.hats.slots.find(h => h.id === goldHat.id)).toMatchObject({
      owned: true,
      name: goldHat.name,
      source: 'gold',
    });
    expect(view.collectibles.hats.slots.find(h => h.id === eventHat.id)).toMatchObject({
      owned: true,
      name: eventHat.name,
      source: 'event',
      conditionText: eventHat.id === 'santa-hat'
        ? '겨울 이벤트 기간에 접속하면 우편함으로 받을 수 있어요.'
        : '이벤트 한정 모자',
    });
    const unownedEventExcluded = selectProfileView(profile({ hats: [goldHat.id, achHat.id] }));
    expect(unownedEventExcluded.collectibles.hats).toMatchObject({
      owned: 2,
      total: permanentHats.length,
      eventOwned: 0,
      eventTotal: 0,
    });
    expect(unownedEventExcluded.collectibles.hats.slots).toHaveLength(permanentHats.length);

    const santaOwned = selectProfileView(profile({ hats: [goldHat.id, achHat.id, 'santa-hat'] }));
    expect(santaOwned.collectibles.hats.slots.find(h => h.id === 'santa-hat')).toMatchObject({
      owned: true,
      name: '산타모자',
      source: 'event',
      conditionText: '겨울 이벤트 기간에 접속하면 우편함으로 받을 수 있어요.',
    });
    const unownedHat = view.collectibles.hats.slots.find(h => !h.owned)!;
    expect(unownedHat.conditionText.length).toBeGreaterThan(0);
    expect(view.collectibles.artifacts.owned).toBe(3);
    expect(view.collectibles.artifacts.total).toBe(ARTIFACTS.length);
    expect(view.collectibles.artifacts.slots).toHaveLength(ARTIFACTS.length);

    const rareSlot = view.collectibles.artifacts.slots.find(s => s.id === rare.id)!;
    const epicSlot = view.collectibles.artifacts.slots.find(s => s.id === epic.id)!;
    const legendSlot = view.collectibles.artifacts.slots.find(s => s.id === legend.id)!;
    const unownedSlot = view.collectibles.artifacts.slots.find(s => !s.owned)!;
    expect(rareSlot).toMatchObject({ owned: true, name: rare.name, grade: rare.grade, level: 4 });
    expect(epicSlot).toMatchObject({ owned: true, name: epic.name, grade: epic.grade, level: 1 });
    expect(legendSlot).toMatchObject({ owned: true, name: legend.name, grade: legend.grade, level: null });
    expect(unownedSlot).toMatchObject({ owned: false, name: null, grade: null, level: null });
    expect(unownedSlot.zone.length).toBeGreaterThan(0);
  });
});

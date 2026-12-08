import { ACHIEVEMENTS, achievementById, isAchievementCounterKey, namedSpoilerPlace } from '../../../game/content/achievements';
import type { AchievementTab } from '../../../game/content/achievements';
import { ARTIFACT_MAX_LEVEL, ARTIFACTS, artifactHasLevel } from '../../../game/content/artifacts';
import type { Artifact } from '../../../game/content/artifacts';
import { boatNameOf } from '../../../game/content/boats';
import { zoneShortNameOrFallback } from '../../../game/content/catalogLabels';
import { FISH } from '../../../game/content/fish';
import type { BaseId } from '../../../game/content/places';
import { DEFAULT_LOOK, HATS } from '../../../game/content/wardrobe';
import type { HatSource, Look } from '../../../game/content/wardrobe';
import { ZONE_IDS, topZoneOfSpot, zoneById } from '../../../game/content/zones';
import type { ZoneId } from '../../../game/content/zones';
import { MAX_BOAT } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { achievementProgress } from '../../../game/rules/achievements';
import { cumulativeBonusCards } from '../../achievement/model/achievements';
import type { CumulativeBonusCardModel } from '../../achievement/model/achievements';
import { famePowerBonusOf, powerOfLevel } from '../../../game/rules/stats';
import { zoneOf } from '../../../game/world/engine';
import { WORLD } from '../../../game/world/regions/world';
import type { PublicProfile } from '../../../platform/api';

// 플레이어 정보 화면 데이터 — 공개 프로필을 위치, 요약, 업적, 수집품, 해역별 도감 비교 값으로 바꾼다.
// 콘텐츠에 없는 어종·유물·모자·업적 id(삭제된 콘텐츠)는 세지 않는다.

const BASE_NAMES: Record<BaseId, string> = {
  home: '집',
  harbor: '부산항',
  manila: '마닐라항',
  colombo: '콜롬보항',
  toamasina: '투아마시나항',
  walvisbay: '월비스베이항',
  lisbon: '리스본항',
  nyalesund: '니올레순항',
};

/** 남의 업적 묶음 — 내 업적 창의 4묶음과 같은 분류다 */
export type ProfileAchievementGroup = 'progress' | 'global' | 'zoneArtifact' | 'cosmetic';

export interface ProfileDexZone {
  zone: ZoneId;
  name: string;
  found: number;
  variantFound: number;
  total: number;
  complete: boolean;
  variantComplete: boolean;
}

/** 유물 칸 — 가지지 않은 유물은 이름·등급·레벨을 밝히지 않고 나오는 해역만 보인다 */
export interface ProfileArtifactSlot {
  id: string;
  zone: string;
  owned: boolean;
  name: string | null;
  grade: Artifact['grade'] | null;
  level: number | null;
}

export interface ProfileAchievementTab {
  tab: ProfileAchievementGroup;
  label: string;
  /** 진행·치장 묶음은 받은 수, 누적 묶음은 최대 단계에 닿은 카드 수 */
  claimed: number;
  total: number;
}

export interface ProfileAchievementItem {
  id: string;
  tab: Exclude<AchievementTab, 'bonus'>;
  tabLabel: string;
  name: string;
  desc: string;
  rewardText: string;
  claimed: boolean;
}

export interface ProfileHatSlot {
  id: string;
  name: string;
  source: HatSource;
  owned: boolean;
  look: Look;
  conditionText: string;
}

export interface ProfileView {
  online: boolean;
  placeLabel: string | null;
  fame: number;
  look: Look | null;
  boat: { tier: number; name: string; max: number };
  rod: { level: number; power: number };
  dex: { found: number; variantFound: number; total: number; zones: ProfileDexZone[] };
  achievements: {
    claimed: number;
    total: number;
    tabs: ProfileAchievementTab[];
    items: ProfileAchievementItem[];
    /** 읽기 전용 누적 보너스 카드 — 전체 누적 묶음과 구역과 유물 묶음으로 나눈다 */
    bonus: { global: CumulativeBonusCardModel[]; zoneArtifact: CumulativeBonusCardModel[] };
  };
  collectibles: {
    hats: {
      owned: number;
      total: number;
      goldOwned: number;
      goldTotal: number;
      achievementOwned: number;
      achievementTotal: number;
      eventOwned: number;
      eventTotal: number;
      slots: ProfileHatSlot[];
    };
    artifacts: { owned: number; total: number; slots: ProfileArtifactSlot[] };
  };
}

function resolvePlaceLabel(profile: PublicProfile): string | null {
  if (profile.online) {
    if (profile.liveZone) {
      const z = zoneById(profile.liveZone as ZoneId);
      if (z) return z.name;
    }
    if (profile.liveRegion === 'village') return '마을';
    if (profile.liveRegion === 'championship') return zoneById('championship')?.name ?? '강태공 분지 호수';
    if (profile.liveRegion === 'world') return '바다';
  }
  if (profile.location?.kind === 'base') {
    return BASE_NAMES[profile.location.id] ?? null;
  }
  if (profile.location?.kind === 'region' && profile.location.id === 'village') {
    return '마을';
  }
  if (profile.location?.kind === 'region' && profile.location.id === 'championship') {
    return zoneById('championship')?.name ?? '강태공 분지 호수';
  }
  if (profile.lastPos?.region === 'championship') {
    return zoneById('championship')?.name ?? '강태공 분지 호수';
  }
  if (profile.lastPos?.region === 'world') {
    const z = zoneOf(WORLD, profile.lastPos.x, profile.lastPos.y);
    return (z ? zoneById(z)?.name : undefined) ?? '바다';
  }
  if (profile.location?.kind === 'region' && profile.location.id === 'world') {
    return '바다';
  }
  return null;
}

/** 공개 프로필을 누적 판정용 최소 상태로 바꾼다 — 도감은 보유 여부만 알 수 있어 한 번씩 잡은 것으로 세고,
 *  카운터는 알려진 키의 0 이상 정수만 남기며, 네임드 토벌 명단은 공개되지 않아 비워 둔다 */
function syntheticAchievementState(profile: PublicProfile): GameState {
  const dex: GameState['dex'] = {};
  for (const id of profile.dexFish) {
    dex[id] = { ...dex[id], normal: { count: 1, maxSize: null, first: null } };
  }
  for (const id of profile.dexVariant) {
    dex[id] = { ...dex[id], variant: { count: 1, maxSize: null, first: null } };
  }
  const counters: Record<string, number> = {};
  for (const [key, value] of Object.entries(profile.achievementCounters ?? {})) {
    if (!isAchievementCounterKey(key)) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) continue;
    counters[key] = value;
  }
  return {
    dex,
    achievementCounters: counters,
    fame: profile.fame,
    artifacts: [...new Set(profile.artifacts)],
    artifactLevels: { ...profile.artifactLevels },
    achievements: {},
    clearedNamed: [],
  } as unknown as GameState;
}

export function selectProfileView(profile: PublicProfile): ProfileView {
  const caught = new Set(profile.dexFish);
  const variantCaught = new Set(profile.dexVariant);
  const ownedArtifacts = new Set(profile.artifacts);
  const ownedHats = new Set(profile.hats);
  const claimedAchievements = new Set(profile.achievements);

  const zones = ZONE_IDS.map(zone => {
    const fish = FISH.filter(f => topZoneOfSpot(f.spot) === zone);
    const found = fish.filter(f => caught.has(f.id)).length;
    const variantFound = fish.filter(f => variantCaught.has(f.id)).length;
    return {
      zone,
      name: zoneShortNameOrFallback(zone),
      found,
      variantFound,
      total: fish.length,
      complete: found === fish.length,
      variantComplete: variantFound === fish.length,
    };
  }).filter(row => row.total > 0);

  const synth = syntheticAchievementState(profile);
  const progressDefs = ACHIEVEMENTS.filter(a => a.tab === 'progress');
  const cosmeticDefs = ACHIEVEMENTS.filter(a => a.tab === 'cosmetic');
  const bonusCards = cumulativeBonusCards(synth);
  const globalBonus = bonusCards.filter(c => c.series.scope === 'global' || c.series.scope === 'special');
  const zoneArtifactBonus = bonusCards.filter(c => c.series.scope === 'zone' || c.series.scope === 'artifact');
  const claimCount = (ids: readonly { id: string }[]) => ids.filter(a => claimedAchievements.has(a.id)).length;
  const achievementTabs: ProfileAchievementTab[] = [
    { tab: 'progress', label: '진행', claimed: claimCount(progressDefs), total: progressDefs.length },
    {
      tab: 'global',
      label: '전체 누적',
      claimed: globalBonus.filter(c => c.allDone).length,
      total: globalBonus.length,
    },
    {
      tab: 'zoneArtifact',
      label: '구역과 유물',
      claimed: zoneArtifactBonus.filter(c => c.allDone).length,
      total: zoneArtifactBonus.length,
    },
    { tab: 'cosmetic', label: '치장', claimed: claimCount(cosmeticDefs), total: cosmeticDefs.length },
  ];
  const totalClaimed = claimCount(ACHIEVEMENTS);
  const hatNames = new Map(HATS.map(h => [h.id, h.name]));
  const achievementItems: ProfileAchievementItem[] = ACHIEVEMENTS.map(a => {
    const rewardText = a.reward.kind === 'gold'
      ? `${a.reward.gold.toLocaleString('ko-KR')}G`
      : (hatNames.get(a.reward.hatId) ?? '모자');
    const claimed = claimedAchievements.has(a.id);
    // 남의 화면의 네임드 이름표는 실명 대신 구역 기준으로 적는다
    if (a.namedId) {
      const place = namedSpoilerPlace(a.namedId);
      const target = achievementProgress(synth, a.id).target;
      return {
        id: a.id,
        tab: a.tab,
        tabLabel: '치장',
        name: `${place} 네임드 토벌 ${target}회`,
        desc: `${place}의 숨은 존재를 토벌해요.`,
        rewardText,
        claimed,
      };
    }
    return {
      id: a.id,
      tab: a.tab,
      tabLabel: a.tab === 'progress' ? '진행' : '치장',
      name: a.name,
      desc: a.desc,
      rewardText,
      claimed,
    };
  });

  const goldHats = HATS.filter(h => h.source === 'gold');
  const achievementHats = HATS.filter(h => h.source === 'achievement');
  const eventOwnedHats = HATS.filter(h => h.source === 'event' && ownedHats.has(h.id));
  const visibleHats = HATS.filter(h => h.source !== 'event' || ownedHats.has(h.id));
  const goldOwned = goldHats.filter(h => ownedHats.has(h.id)).length;
  const achievementOwned = achievementHats.filter(h => ownedHats.has(h.id)).length;
  const eventOwned = eventOwnedHats.length;
  const hatLookBase: Look = { ...(profile.look ?? DEFAULT_LOOK), costume: null };
  const hatSlots: ProfileHatSlot[] = visibleHats.map(h => ({
    id: h.id,
    name: h.name,
    source: h.source,
    owned: ownedHats.has(h.id),
    look: { ...hatLookBase, hat: h.id },
    conditionText: h.source === 'gold'
      ? `${h.price.toLocaleString('ko-KR')}G 구매`
      : h.source === 'event'
        ? (h.id === 'santa-hat' ? '겨울 이벤트 기간에 접속하면 우편함으로 받을 수 있어요.' : '이벤트 한정 모자')
        : (achievementById(h.achievementId)?.desc ?? '업적 보상'),
  }));

  const slots: ProfileArtifactSlot[] = ARTIFACTS.map(a => {
    const has = ownedArtifacts.has(a.id);
    const rawLevel = profile.artifactLevels[a.id];
    const level = has && artifactHasLevel(a)
      ? (typeof rawLevel === 'number' && Number.isInteger(rawLevel)
        ? Math.min(ARTIFACT_MAX_LEVEL, Math.max(1, rawLevel))
        : 1)
      : null;
    return {
      id: a.id,
      zone: zoneShortNameOrFallback(a.zone),
      owned: has,
      name: has ? a.name : null,
      grade: has ? a.grade : null,
      level,
    };
  });

  return {
    online: profile.online,
    placeLabel: resolvePlaceLabel(profile),
    fame: profile.fame,
    look: profile.look,
    boat: { tier: profile.boat, name: boatNameOf(profile.boat), max: MAX_BOAT },
    rod: { level: profile.rod, power: powerOfLevel(profile.rod) + famePowerBonusOf(profile.fame) },
    dex: {
      found: zones.reduce((n, z) => n + z.found, 0),
      variantFound: zones.reduce((n, z) => n + z.variantFound, 0),
      total: FISH.length,
      zones,
    },
    achievements: {
      claimed: totalClaimed,
      total: ACHIEVEMENTS.length,
      tabs: achievementTabs,
      items: achievementItems,
      bonus: { global: globalBonus, zoneArtifact: zoneArtifactBonus },
    },
    collectibles: {
      hats: {
        owned: goldOwned + achievementOwned + eventOwned,
        total: goldHats.length + achievementHats.length + eventOwned,
        goldOwned,
        goldTotal: goldHats.length,
        achievementOwned,
        achievementTotal: achievementHats.length,
        eventOwned,
        eventTotal: eventOwned,
        slots: hatSlots,
      },
      artifacts: {
        owned: slots.filter(s => s.owned).length,
        total: ARTIFACTS.length,
        slots,
      },
    },
  };
}

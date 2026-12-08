// R11~R16 + 데이터 무결성 
import { describe, it, expect } from 'vitest';
import { spotById } from '../content/spots';
import { ZONES } from '../content/zones';
import { BASE_REGION } from '../content/places';
import {
  RARITY, RARITY_ORDER, SPOTS, FISH, BOATS, MAX_BOAT, JUDGMENT_MULT, COUPONS,
  rodStats, rollFish, judgeTiming, migrate, ensureUuidInstances, computeFame, redeemCoupon,
  drawRows, goldEV, fishPool, fishDrawShares, fishDrawWeight,
  type RarityId,
  newState, addCatch, sellAll, tryUpgrade, tryBuyBoat, canFishSpot, boatSpeed, bagValue,
  sellableValue, sellSelected, setLocked, overflowUids, release, bagCapacity,
  autoLockPlan, applyAutoLock, autoLockKey, decideCatchAutoLock, applyCatchAutoLock, addItem, takeItem, rarityWeightOf,
  moveExhibit, freeExhibitSlot,
  WALK_BAG_CAP,
  sizeParams, rollSize, sizePercentile, rollCatchExtras, mutationWeightsOf, pickWeighted, rarityShareOf, globalRarityShare,
  namedWeightsOf, namedEncounterShare, variantShare,
  makeInstance, instanceFish, priceOfInstance, instanceName, dexRecord, speciesCount,
  formDiscovered, variantDiscovered, dexSpeciesCount,
  canBuyBoat, canUpgradeRod, canFish, REJECT_TEXT,
  licenseConditions, zoneDexMissing, LICENSE_GRADES,
  isSpotNormalDexComplete, spotDexProgress, spotNormalDexProgress, newlyCompletedSpotDex,
} from './logic';
import { WALK_SPEED } from './balance';
import type { CatchExtras, FishInstance, FormId, GameState } from './logic';
import { NIGHT_FISH_WEIGHT, upgradeCost } from './balance';
import { idleDialsOf } from './power';
import { COOK_STORAGE_CAP, ENERGY_UNIT, LEGACY_BAIT_REFUND } from '../content/cooking';

// 개체 픽스처 — 캐치 문맥은 테스트마다 고정값이면 충분
let uidSeq = 0;
const mk = (fishId: string, form: FormId = 'normal', size: number | null = 20): FishInstance =>
  ({ uid: `u${++uidSeq}`, fishId, form, size, caughtAt: null, spot: null, judgment: null,
     locked: false });

describe('데이터 무결성', () => {
  it('모든 물고기가 유효한 해역/등급/가격을 가진다', () => {
    const spotIds = new Set(SPOTS.map(s => s.id));
    for (const f of FISH) {
      expect(spotIds.has(f.spot), f.name).toBe(true);
      expect(RARITY[f.rarity], f.name).toBeDefined();
      expect(f.price).toBeGreaterThan(0);
    }
  });

  it('해역마다 물고기가 있고, 배 게이트 구성이 유효하다', () => {
    for (const s of SPOTS) {
      expect(FISH.some(f => f.spot === s.id), s.name).toBe(true);
    }
    expect(SPOTS.map(s => s.boatTier)).toEqual([0, 0, 1, 2, 3, 3, 3, 5, 6, 7, 7, 8, 8, 9, 9, 10, 10]);
    expect(BOATS.map(b => b.tier)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(MAX_BOAT).toBe(10);
  });

  it('1-5·1-6·1-7 해역 구성: 전체 어종 138종(낮 104·밤 34)', () => {
    expect(FISH).toHaveLength(138);
    expect(FISH.filter(f => !f.night)).toHaveLength(104);
    expect(FISH.filter(f => f.night === true)).toHaveLength(34);
    const dayOf = (spot: string) => FISH.filter(f => f.spot === spot && !f.night).map(f => f.rarity).sort();
    expect(dayOf('benguela')).toEqual(['common', 'common', 'common', 'epic', 'epic', 'legendary', 'rare']);
    expect(dayOf('sthelena')).toEqual(['common', 'common', 'common', 'epic', 'legendary', 'rare']);
    expect(dayOf('azores')).toEqual(['common', 'common', 'common', 'epic', 'epic', 'legendary', 'rare']);
    expect(dayOf('bermuda')).toEqual(['common', 'common', 'common', 'epic', 'legendary', 'rare']);
  });

  it('R12: 등급 명성', () => {
    expect(RARITY.common.fame).toBe(5);
    expect(RARITY.legendary.fame).toBe(100);
  });
});

describe('R11: 추첨', () => {
  it('항상 해당 해역의 물고기를 반환 (경계 rng 포함)', () => {
    for (const s of SPOTS) {
      for (const rng of [() => 0, () => 0.5, () => 0.999999]) {
        expect(rollFish(s.id, 1, rng).spot).toBe(s.id);
      }
    }
  });
});

describe('밤 전용 어종 — 시간대 풀 (game/time.ts)', () => {
  it('밤 어종 34종 (night 플래그)', () => {
    const nights = FISH.filter(f => f.night);
    expect(nights.length).toBe(34);
    // 구성: 태평양2=전설1 · 동남아3=영웅/희귀+전설 · 인도양2=희귀/영웅/전설 · 마다가스카르2=희귀/영웅/전설 · 남대서양2=용승대 희귀/전설, 세인트헬레나 영웅/전설 · 북대서양2=아조레스 희귀/전설, 버뮤다 영웅/전설
    const bySpot = (spot: string) => nights.filter(f => f.spot === spot).map(f => f.rarity).sort();
    expect(bySpot('azores')).toEqual(['legendary', 'rare']);
    expect(bySpot('bermuda')).toEqual(['epic', 'legendary']);
    expect(bySpot('sea')).toEqual(['legendary']);
    expect(bySpot('deep')).toEqual(['legendary']);
    expect(bySpot('dragonhole')).toEqual(['epic', 'legendary']);
    expect(bySpot('coron')).toEqual(['epic', 'legendary']);
    expect(bySpot('barrierreef')).toEqual(['legendary', 'rare']); // 낮에 영웅 없음 → 희귀 대칭
    expect(bySpot('indian')).toEqual(['epic', 'legendary', 'rare']);
    expect(bySpot('southindian')).toEqual(['epic', 'legendary', 'rare']);
    expect(bySpot('mozstrait')).toEqual(['epic', 'legendary', 'rare']);
    expect(bySpot('comorodeep')).toEqual(['epic', 'legendary', 'rare']);
    expect(bySpot('benguela')).toEqual(['legendary', 'rare']);
    expect(bySpot('sthelena')).toEqual(['epic', 'legendary']);
    expect(bySpot('svalbard')).toEqual(['epic', 'legendary', 'rare']);
    expect(bySpot('greenlandfjord')).toEqual(['epic', 'legendary', 'rare']);
  });

  it('낮 풀 = night 어종 제외 — 밤 추가가 낮 분포를 안 흔든다', () => {
    for (const s of SPOTS) {
      const dayPool = fishPool(s.id, 'day');
      expect(dayPool.every(f => !f.night)).toBe(true);
      // 낮 EV = night 도입 전과 동일해야 함: 모든 낮 어종이 다 들어 있다
      expect(dayPool.map(f => f.id).sort()).toEqual(
        FISH.filter(f => f.spot === s.id && !f.night).map(f => f.id).sort());
    }
  });

  it('밤 풀 = 합류 (낮 + 밤 전부)', () => {
    for (const s of SPOTS) {
      const nightPool = fishPool(s.id, 'night');
      expect(nightPool.filter(f => !f.night).length).toBeGreaterThan(0); // 낮 어종 그대로
      const nightCount = FISH.filter(f => f.spot === s.id && f.night).length;
      expect(nightPool.filter(f => f.night).length).toBe(nightCount);
    }
  });

  it('낮 rollFish는 절대 밤 어종을 안 준다 — 시드 전수', () => {
    for (let seed = 0; seed < 50; seed++) {
      let r = seed / 50;
      const rng = () => { r = (r + 0.7) % 1; return r; };
      for (const s of SPOTS) {
        const f = rollFish(s.id, 1, rng, 1, { phase: 'day' });
        expect(f.night, `${s.id} 시드 ${seed}`).toBeFalsy();
      }
    }
  });

  it('밤에는 같은 등급 안에서 밤 어종이 기본 어종 가중치 NIGHT_FISH_WEIGHT × nightDepth로 뽑힌다', () => {
    // 인도양 희귀: 낮 어종(가중치 미지정 = 1)과 밤 어종이 함께 있다
    const shares = fishDrawShares('indian', { phase: 'night' });
    const rare = shares.filter(s => s.fish.rarity === 'rare' && s.fish.weight === undefined);
    const day = rare.find(s => !s.fish.night);
    const night = rare.find(s => s.fish.night);
    expect(day && night).toBeTruthy();
    expect(NIGHT_FISH_WEIGHT).toBe(2);
    expect(night!.share / day!.share).toBeCloseTo(NIGHT_FISH_WEIGHT, 10);

    const mid = fishDrawShares('indian', { phase: 'night', nightDepth: 0.5 })
      .filter(s => s.fish.rarity === 'rare' && s.fish.weight === undefined);
    expect(mid.find(s => s.fish.night)!.share / mid.find(s => !s.fish.night)!.share).toBeCloseTo(1, 10);

    const edge = fishDrawShares('indian', { phase: 'night', nightDepth: 0 });
    expect(edge.filter(s => s.fish.night).every(s => s.share === 0)).toBe(true);
  });

  it('fishDrawWeight는 nightDepth를 0..1로 클램프하고 nightDepth=0에서는 밤 어종을 뽑지 않는다', () => {
    const nightFish = FISH.find(f => f.spot === 'indian' && f.night)!;
    const dayFish = FISH.find(f => f.spot === 'indian' && !f.night)!;
    expect(fishDrawWeight(nightFish, { phase: 'night', nightDepth: -0.5 })).toBe(0);
    expect(fishDrawWeight(nightFish, { phase: 'night', nightDepth: 0 })).toBe(0);
    expect(fishDrawWeight(nightFish, { phase: 'night', nightDepth: 0.5 })).toBeCloseTo(1, 10);
    expect(fishDrawWeight(nightFish, { phase: 'night', nightDepth: 1.5 })).toBe(NIGHT_FISH_WEIGHT);
    expect(fishDrawWeight(dayFish, { phase: 'night', nightDepth: 0 })).toBe(1);

    for (const r of [0, 0.5, 0.999999, 1]) {
      expect(rollFish('indian', 1, () => r, 1, { phase: 'night', nightDepth: 0 }).night).toBeFalsy();
    }
  });

  it('등급 내 가중치 합이 0이어도 drawWeights(fishDrawShares)가 NaN을 내지 않는다', () => {
    const zeros = Object.fromEntries(FISH.filter(f => f.spot === 'pond' && f.rarity === 'rare').map(f => [f.id, 0]));
    const shares = fishDrawShares('pond', { fishWeights: zeros });
    for (const s of shares) expect(Number.isFinite(s.share)).toBe(true);
    expect(shares.filter(s => s.fish.rarity === 'rare').every(s => s.share === 0)).toBe(true);
  });

  it('밤 rollFish의 결과는 밤 풀에 속한다 — night 어종은 풀에 있다', () => {
    // 전설 가중치(1/100)는 rng 시드로 강제하기 어렵다 — 풀 구성이 곧 계약.
    const nightPool = fishPool('sea', 'night');
    expect(nightPool.some(f => f.night)).toBe(true); // 달무리 존재
    for (let seed = 0; seed < 100; seed++) {
      const f = rollFish('sea', 1, () => (seed + 1) / 101, 1, { phase: 'night' });
      expect(nightPool.some(p => p.id === f.id)).toBe(true);
    }
  });
});

describe('2단 추첨 — 등급 축·개체 축 분리 (v0.6.6)', () => {
  it('등급 실질확률은 개체 수와 무관하게 설계 가중치 비율이다', () => {
    // 배리어 리프(밸런스 값): 일반47400 · 희귀2300 · 영웅0 · 전설300
    const T = 47400 + 2300 + 300; // 영웅 부재 재균등 + 수역 오버라이드 (50000)
    const rows = drawRows('barrierreef');
    const sumFishPct = (r: RarityId) => rows.filter(x => x.fish.rarity === r)
      .reduce((s, x) => s + x.fishPct, 0);
    // 행의 gradePct는 "그 등급의 총 확률"이라 모든 개체 행에서 같은 값을 담는다
    for (const x of rows.filter(x => x.fish.rarity === 'common')) {
      expect(x.gradePct).toBeCloseTo(47400 / T * 100, 5);
    }
    for (const x of rows.filter(x => x.fish.rarity === 'legendary')) {
      expect(x.gradePct).toBeCloseTo(300 / T * 100, 5); // 오버라이드 300
    }
    expect(sumFishPct('common')).toBeCloseTo(47400 / T * 100, 5);
    expect(sumFishPct('rare')).toBeCloseTo(2300 / T * 100, 5);
    expect(sumFishPct('epic')).toBe(0);
    expect(sumFishPct('legendary')).toBeCloseTo(300 / T * 100, 5);
  });

  it('goldEV — drawRows 확률 × 가격과 동치이고, 수역 오버라이드·다이얼을 반영한다', () => {
    const manual = drawRows('barrierreef')
      .reduce((s, x) => s + x.fishPct / 100 * x.fish.price, 0);
    expect(goldEV('barrierreef')).toBeCloseTo(manual, 6);
    // 회귀 앵커: 중립, GOOD, 방치 대표값
    expect(goldEV('pond')).toBeCloseTo(9.7, 0);
    expect(goldEV('barrierreef', { rareMult: 1.1 })).toBeCloseTo(65.5, 0);
    expect(goldEV('pond', { commonMult: 10 })).toBeCloseTo(4.0, 0);
  });

  it('같은 등급 내 개체는 균등 배분 — 연못 일반 3종 각 74/3%', () => {
    const commons = drawRows('pond').filter(x => x.fish.rarity === 'common');
    expect(commons).toHaveLength(3);
    for (const x of commons) expect(x.fishPct).toBeCloseTo(47400 / 3 / 50000 * 100, 5);
    // 개체 가중치는 기본 1 (고도화 예약 축)
    for (const x of drawRows('pond')) expect(x.individualWeight).toBe(1);
  });

  it('통계(결정적 시드) — 배리어 리프 전설 2종 반반, 합계 ~1%대', () => {
    let s = 42 >>> 0;
    const rng = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const N = 80000;
    const byId = new Map<string, number>();
    let nonCommon = 0;
    for (let i = 0; i < N; i++) {
      const f = rollFish('barrierreef', 1, rng);
      if (f.rarity !== 'common') nonCommon++;
      if (f.rarity === 'legendary') byId.set(f.id, (byId.get(f.id) ?? 0) + 1);
    }
    expect(nonCommon / N).toBeGreaterThan(0.04);   // 설계 5.2% ((2300+300)/50000) ± 여유
    expect(nonCommon / N).toBeLessThan(0.07);
    const [a = 0, b = 0] = [...byId.values()];
    expect(Math.abs(a - b) / Math.max(a, b, 1)).toBeLessThan(0.25); // 두 종 균등
  });
});

describe('R14: 판정 배수 (수동 어드밴티지)', () => {
  function rareRate(mult: number, n = 20000): number {
    let rare = 0;
    for (let i = 0; i < n; i++) {
      if (rollFish('pond', mult).rarity !== 'common') rare++;
    }
    return rare / n;
  }
  it('PERFECT가 일반보다 희귀 이상 확률이 높다 (통계적)', () => {
    expect(rareRate(JUDGMENT_MULT.perfect)).toBeGreaterThan(rareRate(JUDGMENT_MULT.normal) + 0.01);
  });

  it('commonMult(파워 미달): 일반 가중치를 키우면 희귀 이상 확률이 크게 줄어든다', () => {
    const rate = (commonMult: number, n = 20000) => {
      let rare = 0;
      for (let i = 0; i < n; i++) {
        if (rollFish('pond', 1, Math.random, commonMult).rarity !== 'common') rare++;
      }
      return rare / n;
    };
    const normal = rate(1);   // ≈ 26%
    const idle = rate(10);    // ≈ 3.4% — 수동의 1/10 수준
    expect(idle).toBeLessThan(normal / 5);
    expect(idle).toBeGreaterThan(0.001); // 그래도 0은 아님 — 방치로도 희귀가 뜬다
  });
});

describe('R6b: 타이밍 판정', () => {
  it('중앙 존 안이면 good(노란), 더 안이면 perfect(빨간), 밖이면 normal', () => {
    expect(judgeTiming(0.5, 0.24)).toBe('good');
    expect(judgeTiming(0.5, 0.24, 0.10)).toBe('perfect'); // 빨간 안
    expect(judgeTiming(0.5 + 0.11, 0.24)).toBe('good'); // 존 경계 안
    expect(judgeTiming(0.5 + 0.13, 0.24)).toBe('normal');  // 존 경계 밖
    expect(judgeTiming(0, 0.24)).toBe('normal');
    expect(judgeTiming(1, 0.24)).toBe('normal');
  });
});

describe('R13: 낚싯대 스탯 (무한 강화, 입질 대기 번갈아 단축)', () => {
  it('레벨 1 기준값 — 존 스탯은 폐기(존은 수역 파워 게이트 소관), 바 시간은 1.4초 고정', () => {
    expect(rodStats(1)).toEqual({ biteMin: 4, biteMax: 8, sweep: 1.4 });
  });
  it('강화마다 최소와 최대 중 한쪽만 직전의 94%가 된다 — 홀수 레벨에서는 최대, 짝수 레벨에서는 최소, 바 시간은 고정', () => {
    for (let l = 2; l <= 100; l++) {
      const minRatio = rodStats(l).biteMin / rodStats(l - 1).biteMin;
      const maxRatio = rodStats(l).biteMax / rodStats(l - 1).biteMax;
      const [cut, kept] = (l - 1) % 2 === 1 ? [maxRatio, minRatio] : [minRatio, maxRatio];
      expect(cut).toBeCloseTo(0.94, 10);
      expect(kept).toBeCloseTo(1, 10);
      expect(rodStats(l).sweep).toBe(1.4);
    }
  });
  it('입질 대기 최소는 4 x 0.94^내림((Lv-1)/2), 최대는 8 x 0.94^올림((Lv-1)/2)이다', () => {
    for (let l = 1; l <= 60; l++) {
      expect(rodStats(l).biteMin).toBeCloseTo(4 * 0.94 ** Math.floor((l - 1) / 2), 10);
      expect(rodStats(l).biteMax).toBeCloseTo(8 * 0.94 ** Math.ceil((l - 1) / 2), 10);
    }
    expect(rodStats(2)).toMatchObject({ biteMin: 4 });
    expect(rodStats(2).biteMax).toBeCloseTo(7.52, 10);
    expect(rodStats(3).biteMin).toBeCloseTo(3.76, 10);
    expect(rodStats(3).biteMax).toBeCloseTo(7.52, 10);
  });
});

describe('R15: 강화/구매 비용', () => {
  it('낚싯대: 모든 레벨에서 round(100 x 1.25^(레벨-1))', () => {
    expect(upgradeCost(1)).toBe(100);
    expect(upgradeCost(2)).toBe(125);
    for (let l = 1; l <= 60; l++) expect(upgradeCost(l)).toBe(Math.round(100 * 1.25 ** (l - 1)));
  });
  it('낚싯대: 비용은 계속 늘고 직전 대비 배율이 모든 레벨에서 같다', () => {
    for (let l = 2; l <= 60; l++) expect(upgradeCost(l)).toBeGreaterThan(upgradeCost(l - 1));
    for (let l = 40; l <= 60; l++) {
      expect(upgradeCost(l) / upgradeCost(l - 1)).toBeCloseTo(1.25, 3);
    }
  });
  it('배 가방: 정크선 500, 범선에서 두 배로 늘어난다', () => {
    expect(BOATS.map(b => b.bagCap)).toEqual([140, 300, 500, 1000, 1500, 2000, 3000, 4000, 5000, 6000]);
  });
  it('배 가격과 명성 하한은 확정 값이다', () => {
    expect(BOATS.map(b => b.price)).toEqual([125, 200, 1250, 2600, 12500, 32000, 125000, 1250000, 12500000, 125000000]);
    expect(BOATS.map(b => b.fameReq)).toEqual([0, 250, 1500, 1800, 7500, 9000, 25000, 80000, 230000, 720000]);
  });
  it('대양 트롤선(8단계): 가격 1,250,000 · 명성 80,000 · 속도 200 · 가방 4,000', () => {
    expect(BOATS[7]).toMatchObject({ tier: 8, name: '대양 트롤선', price: 1250000, fameReq: 80000, speed: 200, bagCap: 4000 });
  });
  it('가공 플랜트선(9단계): 가격 12,500,000 · 명성 230,000 · 속도 220 · 가방 5,000이고 북대서양 두 해역을 연다', () => {
    expect(BOATS[8]).toMatchObject({ tier: 9, name: '가공 플랜트선', price: 12500000, fameReq: 230000, speed: 220, bagCap: 5000 });
    expect(SPOTS.filter(s => s.boatTier === 9).map(s => s.id)).toEqual(['azores', 'bermuda']);
    expect(ZONES.filter(z => z.entryBoat === 9).map(z => z.id)).toEqual(['northatlantic']);
  });
  it('극지쇄빙선(10단계): 가격 125,000,000 · 명성 720,000 · 속도 240 · 가방 6,000이고 북극해 두 해역을 연다', () => {
    expect(BOATS[9]).toMatchObject({ tier: 10, name: '극지쇄빙선', price: 125000000, fameReq: 720000, speed: 240, bagCap: 6000 });
    expect(SPOTS.filter(s => s.boatTier === 10).map(s => s.id)).toEqual(['svalbard', 'greenlandfjord']);
    expect(ZONES.filter(z => z.entryBoat === 10).map(z => z.id)).toEqual(['arctic']);
  });
  it('이동 속도(px/s): 배 없음 100, 조각배 110부터 극지쇄빙선 240까지', () => {
    expect(WALK_SPEED).toBe(100);
    expect(BOATS.map(b => b.speed)).toEqual([110, 120, 130, 140, 150, 165, 180, 200, 220, 240]);
  });
  it('배 가격과 명성 하한은 단조 증가, 속도와 가방은 늘어난다', () => {
    for (let i = 1; i < BOATS.length; i++) {
      expect(BOATS[i].price).toBeGreaterThan(BOATS[i - 1].price);
      expect(BOATS[i].fameReq).toBeGreaterThan(BOATS[i - 1].fameReq);
      expect(BOATS[i].speed).toBeGreaterThan(BOATS[i - 1].speed);
      expect(BOATS[i].bagCap).toBeGreaterThan(BOATS[i - 1].bagCap); // 가방도 함께
    }
    expect(BOATS[0].bagCap).toBeGreaterThan(WALK_BAG_CAP);          // 첫 배 = 맨발보다 크다
  });
});

describe('배 게이트 (R5b)', () => {
  it('배 단계 미달 해역은 낚시 불가 (마을 물가는 배 없이 가능)', () => {
    const st = newState(); // boat 0
    expect(canFishSpot(st, 'pond')).toBe(true);
    expect(canFishSpot(st, 'river')).toBe(true);
    expect(canFishSpot(st, 'sea')).toBe(false);
    expect(canFishSpot(st, 'deep')).toBe(false);
    expect(canFishSpot({ ...st, boat: 1 }, 'sea')).toBe(true);
    expect(canFishSpot({ ...st, boat: 1 }, 'deep')).toBe(false);
    expect(canFishSpot({ ...st, boat: 2 }, 'deep')).toBe(true);
  });

  it('배 구매: 골드 부족/최고 단계면 null, 성공 시 차감+단계업+속도업', () => {
    const poor = { ...newState(), gold: BOATS[0].price - 1 };
    expect(tryBuyBoat(poor)).toBeNull();
    const first = tryBuyBoat({ ...newState(), gold: BOATS[0].price })!; // 배 없음 → 조각배
    expect(first.boat).toBe(1);
    expect(first.gold).toBe(0);
    const second = tryBuyBoat({ ...first, gold: BOATS[1].price, fame: BOATS[1].fameReq })!;
    expect(second.boat).toBe(2);
    expect(boatSpeed(second)).toBeGreaterThan(boatSpeed(first));
    expect(tryBuyBoat({ ...newState(), boat: MAX_BOAT, gold: 999999, fame: 999999 })).toBeNull();
  });

  it('명성 하한 검증: 부족하면 null, 충족 시 구매되고 명성은 소모되지 않는다', () => {
    const base = { ...newState(), boat: 1, gold: BOATS[1].price };
    expect(tryBuyBoat({ ...base, fame: BOATS[1].fameReq - 1 })).toBeNull();
    const ok = tryBuyBoat({ ...base, fame: BOATS[1].fameReq })!;
    expect(ok.boat).toBe(2);
    expect(ok.fame).toBe(BOATS[1].fameReq); // 검증만, 차감 없음
  });

  it('낚싯대는 상한 없이 강화 가능 (무한 골드 싱크)', () => {
    const high = tryUpgrade({ ...newState(), rod: 500, gold: upgradeCost(500) })!;
    expect(high.rod).toBe(501);
  });
});

describe('상태 변경 (잡기/판매/강화)', () => {
  const carp = FISH.find(f => f.id === 'carp')!;
  const crucian = FISH.find(f => f.id === 'crucian')!;

  it('잡기 → 가방 개체/도감/명성 반영 (불변, 명성 무한 누적)', () => {
    const st = newState();
    const st2 = addCatch(addCatch(st, mk('carp'), carp), mk('carp'), carp);
    expect(st.bag).toHaveLength(0); // 원본 불변
    expect(st2.bag).toHaveLength(2);
    expect(speciesCount(st2, 'carp')).toBe(2);
    expect(dexRecord(st2, 'carp', 'normal')).toMatchObject({ count: 2, maxSize: 20 });
    expect(st2.fame).toBe(RARITY.rare.fame * 2);
  });

  it('전부 판매 = 가격 합만큼 골드 증가, 가방 비움 (도감 기록은 남는다)', () => {
    const st = addCatch(addCatch(newState(), mk('carp'), carp), mk('carp'), carp);
    expect(bagValue(st)).toBe(carp.price * 2);
    const sold = sellAll(st);
    expect(sold.gold).toBe(carp.price * 2);
    expect(sold.bag).toHaveLength(0);
    expect(speciesCount(sold, 'carp')).toBe(2); // 팔아도 기록은 영구
  });

  it('선택 판매: uid로 지목한 개체만 팔리고, 잠근 개체는 uid가 와도 안 팔린다', () => {
    const a = mk('carp'), b = mk('crucian');
    const st = addCatch(addCatch(newState(), a, carp), b, crucian);
    const partial = sellSelected(st, [b.uid]);
    expect(partial.gold).toBe(crucian.price);
    expect(partial.bag.map(i => i.uid)).toEqual([a.uid]);
    // 잠근 개체는 이중 방어 — uid를 넣어도 무시
    const locked = setLocked(st, [a.uid], true);
    const defended = sellSelected(locked, [a.uid, b.uid]);
    expect(defended.gold).toBe(crucian.price);
    expect(defended.bag.map(i => i.uid)).toEqual([a.uid]);
  });

  it('없는 uid는 무시된다 (변조·경합 방어)', () => {
    const st = addCatch(newState(), mk('carp'), carp);
    const out = sellSelected(st, ['ghost-uid']);
    expect(out.gold).toBe(0);
    expect(out.bag).toHaveLength(1);
  });

  it('잠근 개체는 전부 판매에서 제외되고 가방에 남는다 (R1b)', () => {
    const insts = [mk('carp'), mk('carp'), mk('crucian')];
    const st = insts.reduce((acc, i) => addCatch(acc, i, i.fishId === 'carp' ? carp : crucian), newState());
    const carpUids = insts.filter(i => i.fishId === 'carp').map(i => i.uid);
    const locked = setLocked(st, carpUids, true);
    expect(locked.bag.filter(i => i.locked).map(i => i.uid)).toEqual(carpUids);
    expect(sellableValue(locked)).toBe(crucian.price); // 잉어 2마리 제외
    const sold = sellAll(locked);
    expect(sold.gold).toBe(crucian.price);
    expect(sold.bag.map(i => i.fishId)).toEqual(['carp', 'carp']); // 잠긴 개체는 남는다
    // 해제 → 다시 판매 대상
    const unlocked = setLocked(sold, carpUids, false);
    expect(unlocked.bag.every(i => !i.locked)).toBe(true);
    expect(sellableValue(unlocked)).toBe(carp.price * 2);
  });

  it('autoLockPlan — 어종×폼별 최대 1마리를 잠그고, 같은 어종×폼의 나머지 잠금은 푼다', () => {
    const oldTop = { ...mk('crucian', 'normal', 30), locked: true };   // 예전 최대 — 더 큰 개체가 들어왔다
    const newTop = mk('crucian', 'normal', 45);
    const small = mk('crucian', 'normal', 10);
    const variant = mk('crucian', 'variant', 99);
    const carp = { ...mk('carp', 'normal', 70), locked: true };       // 이미 최대가 잠김 — 건드리지 않는다
    const plan = autoLockPlan([oldTop, newTop, small, variant, carp]);
    expect(plan.lock.sort()).toEqual([newTop.uid, variant.uid].sort());
    expect(plan.unlock).toEqual([oldTop.uid]);
  });

  it('autoLockPlan — 이미 정리된 가방이면 할 일이 없다 (멱등)', () => {
    const top = { ...mk('crucian', 'normal', 30), locked: true };
    expect(autoLockPlan([top, mk('crucian', 'normal', 10)])).toEqual({ lock: [], unlock: [] });
    expect(autoLockPlan([])).toEqual({ lock: [], unlock: [] });
  });

  it('applyAutoLock — 계획의 잠금과 해제를 한 번에 적용하고, 다시 적용해도 같다', () => {
    const oldTop = { ...mk('crucian', 'normal', 30), locked: true };
    const newTop = mk('crucian', 'normal', 45);
    const small = mk('crucian', 'normal', 10);
    const state = { ...newState(), bag: [oldTop, newTop, small] };
    const once = applyAutoLock(state);
    expect(once.bag.map(i => i.locked)).toEqual([false, true, false]);
    expect(autoLockPlan(once.bag)).toEqual({ lock: [], unlock: [] });
    expect(applyAutoLock(once)).toEqual(once);
  });

  it('autoLockPlan — 크기 미상은 최소 취급, 동률이어도 그룹당 1마리', () => {
    const bag = [mk('crucian'), mk('crucian', 'normal', null)];
    const { lock } = autoLockPlan(bag);
    expect(lock).toHaveLength(1); // 미상보다 20cm가 이긴다
    expect(bag.find(i => i.uid === lock[0])!.size).toBe(20);
    const ties = Array.from({ length: 5 }, () => mk('crucian', 'normal', null));
    expect(autoLockPlan(ties).lock).toHaveLength(1);
  });

  it('가방 상한: 안 넘치면 아무것도 안 놓아준다', () => {
    const cap = WALK_BAG_CAP;
    const bag = Array.from({ length: cap }, () => mk('crucian'));
    expect(overflowUids(bag, cap)).toEqual([]);
  });

  it('가방 상한: 넘친 만큼만, 가장 안 특별한 것부터 놓아준다', () => {
    // 등급 → 개체 판매가 → 크기 순으로 "덜 특별". 일부러 뒤섞어 넣는다
    const bigCommon = mk('crucian', 'normal', 30);   // 일반 6, 큼
    const smallCommon = mk('crucian', 'normal', 5);  // 일반 6, 작음 ← 가장 안 특별
    const variant = mk('crucian', 'variant', 5);     // 일반 12 (변이라 같은 어종 일반보다 비쌈)
    const rare = mk('carp', 'normal', 5);            // 희귀
    const bag = [rare, variant, bigCommon, smallCommon];
    expect(overflowUids(bag, 3)).toEqual([smallCommon.uid]);
    expect(overflowUids(bag, 2)).toEqual([smallCommon.uid, bigCommon.uid]);
    expect(overflowUids(bag, 1)).toEqual([smallCommon.uid, bigCommon.uid, variant.uid]);
  });

  it('가방 상한은 배 속성(bagCap)을 따른다', () => {
    const few = Array.from({ length: 10 }, () => mk('crucian'));
    expect(bagCapacity(0, few)).toBe(WALK_BAG_CAP); // 맨발
    BOATS.forEach(b => expect(bagCapacity(b.tier, few)).toBe(b.bagCap));
  });

  it('가방 상한은 래칫 — 이미 넘겨 들었으면 그 수가 상한이다', () => {
    const many = Array.from({ length: 3000 }, () => mk('crucian'));
    expect(bagCapacity(0, many)).toBe(3000);                 // 넘겨 들었으면 몰수하지 않는다
    expect(overflowUids(many, bagCapacity(0, many))).toEqual([]); // 가만히 있으면 아무것도 안 나간다
  });

  it('가방 상한: 크기 미상(이관 개체)이 가장 먼저 나간다', () => {
    const unknown = mk('crucian', 'normal', null), known = mk('crucian', 'normal', 1);
    expect(overflowUids([known, unknown], 1)).toEqual([unknown.uid]);
  });

  it('가방 상한: 잠근 개체는 후보가 아니고, 전부 잠기면 상한을 넘긴 채 둔다', () => {
    const locked = [mk('crucian', 'normal', 1), mk('crucian', 'normal', 2)]
      .map(i => ({ ...i, locked: true }));
    const free = mk('carp', 'normal', 99); // 더 특별하지만 유일한 후보
    expect(overflowUids([...locked, free], 1)).toEqual([free.uid]);
    // 놓아줄 게 없으면 빈 목록 — 캐치를 거부하지 않는다(실패 페널티 금지)
    expect(overflowUids(locked, 1)).toEqual([]);
  });

  it('방생은 개체만 지운다 — 명성·도감은 잡는 순간 확정이라 안 건드린다', () => {
    const a = mk('carp'), b = mk('crucian');
    const st = addCatch(addCatch(newState(), a, carp), b, crucian);
    const after = release(st, [a.uid]);
    expect(after.bag.map(i => i.uid)).toEqual([b.uid]);
    expect(after.fame).toBe(st.fame);                                  // 명성 유지
    expect(dexRecord(after, 'carp', 'normal')).toEqual(dexRecord(st, 'carp', 'normal'));
    expect(after.gold).toBe(st.gold);                                  // 골드는 안 준다
  });

  it('같은 종이라도 개체마다 따로 잠긴다 — 큰 놈만 남기기', () => {
    const big = mk('carp', 'normal', 40), small = mk('carp', 'normal', 10);
    const st = [big, small].reduce((acc, i) => addCatch(acc, i, carp), newState());
    const kept = setLocked(st, [big.uid], true);
    expect(sellableValue(kept)).toBe(carp.price);      // 작은 놈 하나만 판매 대상
    expect(sellAll(kept).bag.map(i => i.uid)).toEqual([big.uid]);
  });

  it('낚싯대 강화: 골드 부족이면 null, 성공 시 차감+레벨업', () => {
    const poor = { ...newState(), gold: upgradeCost(1) - 1 };
    expect(tryUpgrade(poor)).toBeNull();
    const rich = { ...newState(), gold: upgradeCost(1) };
    const up = tryUpgrade(rich)!;
    expect(up.rod).toBe(2);
    expect(up.gold).toBe(0);
  });
});

describe('월척(크기)·개체·폼 기록', () => {
  const carp = FISH.find(f => f.id === 'carp')!;
  const crucian = FISH.find(f => f.id === 'crucian')!;
  const kraken = FISH.find(f => f.id === 'kraken')!;

  it('sizeParams: 가격이 비쌀수록 평균 크기가 커진다', () => {
    expect(sizeParams(kraken).mean).toBeGreaterThan(sizeParams(carp).mean);
    expect(sizeParams(carp).std).toBeCloseTo(sizeParams(carp).mean * 0.18);
  });

  it('rollSize: u1=1이면 Box-Muller z=0 → 평균 크기를 그대로 반환', () => {
    expect(rollSize(carp, () => 1)).toBeCloseTo(sizeParams(carp).mean, 5);
  });

  it('sizePercentile: 평균 크기는 상위 50%, 훨씬 크면 0%에 가깝다', () => {
    const { mean, std } = sizeParams(carp);
    expect(sizePercentile(carp, mean)).toBeCloseTo(50, 0);
    expect(sizePercentile(carp, mean + std * 3)).toBeLessThan(1);
    expect(sizePercentile(carp, mean - std * 3)).toBeGreaterThan(99);
  });

  it('sizePercentile: 표준정규 꼬리 확률을 소수 1자리로 올림한다', () => {
    const { mean, std } = sizeParams(carp);
    expect(sizePercentile(carp, mean + std)).toBe(15.9);          // 15.87
    expect(sizePercentile(carp, mean + std * 0.8417)).toBe(20);   // 19.998 — 월척 경계 안
    expect(sizePercentile(carp, mean + std * 2.5)).toBe(0.7);     // 0.621
    expect(sizePercentile(carp, mean + std * 4)).toBe(0.1);       // 0.003 — 0%로 보이지 않는다
  });

  it('rollCatchExtras: 변이 폼 확률은 대략 1/4 — 돌연변이:일반 = 1:3 (통계적)', () => {
    let variant = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) if (rollCatchExtras(carp).form === 'variant') variant++;
    expect(variant / n).toBeGreaterThan(0.22);
    expect(variant / n).toBeLessThan(0.28);
  });

  it('rollCatchExtras: 폼 가중치로 뽑는다 — rng 소비 순서(크기 2회 → 폼 1회)는 그대로', () => {
    const seq = [0.5, 0.5, 0.3];
    const rng = () => seq.shift() ?? 0;
    expect(rollCatchExtras(carp, rng, { variant: 1, normal: 3 }).form).toBe('normal');   // 0.3×4 = 1.2 ≥ 1
    const seq2 = [0.5, 0.5, 0.2];
    const rng2 = () => seq2.shift() ?? 0;
    expect(rollCatchExtras(carp, rng2, { variant: 1, normal: 3 }).form).toBe('variant'); // 0.2×4 = 0.8 < 1
  });

  it('rollCatchExtras: 같은 난수라도 폼 가중치가 바뀌면 결과가 갈린다', () => {
    const at = (weights: { variant: number; normal: number }) => {
      const seq = [0.5, 0.5, 0.3];
      return rollCatchExtras(carp, () => seq.shift() ?? 0, weights).form;
    };
    expect(at({ variant: 1, normal: 3 })).toBe('normal');  // 0.3×4 = 1.2 ≥ 1
    expect(at({ variant: 1, normal: 2 })).toBe('variant'); // 0.3×3 = 0.9 < 1
  });

  it('mutationWeightsOf: 전역 가중치 일반 3 : 돌연변이 1, 코모로의 골판 Lv1 +25%, 길드 돌연변이 보너스 가산', () => {
    expect(mutationWeightsOf(newState(), 'pond')).toEqual({ normal: 3, variant: 1 });
    expect(mutationWeightsOf({ ...newState(), artifacts: ['elder-scale'] }, 'pond')).toEqual({ normal: 3, variant: 1.25 });
    expect(mutationWeightsOf({ ...newState(), artifacts: ['elder-scale'] }, 'pond', 0, 0, 1, 0.2)).toEqual({
      normal: 3, variant: 1.45,
    });
    expect(mutationWeightsOf(newState(), 'pond', 0, 0, 1, 0, 0.5)).toEqual({ normal: 3, variant: 0.5 });
    expect(mutationWeightsOf(newState(), 'pond', 1.5, 0, 1, 0, 0.5)).toEqual({ normal: 3, variant: 1.25 });
  });

  it('addCatch: 폼별로 마릿수/크기가 갈리고 종 합계는 폼 합산으로 파생 (v8)', () => {
    const st1 = addCatch(newState(), mk('carp', 'variant', 40), carp);
    expect(dexRecord(st1, 'carp', 'variant')).toMatchObject({ count: 1, maxSize: 40 });
    expect(dexRecord(st1, 'carp', 'normal')).toBeUndefined(); // 일반 폼 기록은 무변경
    expect(speciesCount(st1, 'carp')).toBe(1);
    expect(variantDiscovered(st1, 'carp')).toBe(true);
    expect(formDiscovered(st1, 'carp', 'normal')).toBe(false); // 변이만 잡았으면 일반은 미발견

    const st2 = addCatch(st1, mk('carp', 'normal', 30), carp);
    expect(speciesCount(st2, 'carp')).toBe(2);                       // 폼 합산
    expect(dexRecord(st2, 'carp', 'normal')?.maxSize).toBe(30);
    expect(dexRecord(st2, 'carp', 'variant')?.maxSize).toBe(40);     // 폼 간 독립
    expect(dexSpeciesCount(st2)).toBe(1);
  });

  it('addCatch: 크기 미상(이관) 개체는 기존 최대 크기를 덮어쓰지 않는다', () => {
    const st = addCatch(newState(), mk('carp', 'normal', 35), carp);
    const withNull = addCatch(st, mk('carp', 'normal', null), carp);
    expect(dexRecord(withNull, 'carp', 'normal')).toMatchObject({ count: 2, maxSize: 35 });
    // 미상 개체만 있으면 최대 크기는 null (UI가 분포 평균으로 폴백)
    const onlyNull = addCatch(newState(), mk('crucian', 'normal', null), crucian);
    expect(dexRecord(onlyNull, 'crucian', 'normal')?.maxSize).toBeNull();
  });

  it('개체 판매가·표시 이름은 폼을 따른다 (변이 ×2)', () => {
    expect(priceOfInstance(mk('carp', 'normal'))).toBe(carp.price);
    expect(priceOfInstance(mk('carp', 'variant'))).toBe(carp.price * 2);
    expect(instanceName(mk('carp', 'variant'))).toBe(carp.variant.name);
    const st = addCatch(addCatch(newState(), mk('carp', 'normal'), carp),
      mk('carp', 'variant'), carp);
    expect(bagValue(st)).toBe(carp.price * 3); // 1배 + 2배
  });

  it('makeInstance: 캐치 문맥(언제/어디서/어떻게)이 개체에 새겨진다', () => {
    const extras: CatchExtras = { size: 33, form: 'variant' };
    const inst = makeInstance(carp, extras, {
      uid: 'u-1', now: '2026-08-22T03:00:00.000Z', spot: 'pond', judgment: 'perfect',
    });
    expect(inst).toEqual({
      uid: 'u-1', fishId: 'carp', form: 'variant', size: 33,
      caughtAt: '2026-08-22T03:00:00.000Z', spot: 'pond', judgment: 'perfect', locked: false,
    });
  });

  it('addCatch: 처음 만난 날은 폼별·최초 1회만 기록되고 이후 캐치로 안 바뀐다', () => {
    const first = addCatch(newState(), mk('carp'), carp, '2026-08-21');
    expect(dexRecord(first, 'carp', 'normal')?.first).toBe('2026-08-21');
    expect(dexRecord(first, 'carp', 'variant')).toBeUndefined(); // 변이 폼은 아직
    const again = addCatch(first, mk('carp'), carp, '2026-09-01');
    expect(dexRecord(again, 'carp', 'normal')?.first).toBe('2026-08-21'); // 불변
    const withVariant = addCatch(again, mk('carp', 'variant'), carp, '2026-09-02');
    expect(dexRecord(withVariant, 'carp', 'variant')?.first).toBe('2026-09-02'); // 폼 독립
    expect(dexRecord(withVariant, 'carp', 'normal')?.first).toBe('2026-08-21');
  });
});

describe('전시대 — 가방 ↔ 슬롯 이동 (인덱스가 곧 칸 번호)', () => {
  it('진열은 가방에서 빼서 지정 칸에 넣는다 — 앞 칸이 비어도 희소 배열로 자리를 지킨다', () => {
    const a = mk('carp'), b = mk('carp');
    const st = moveExhibit({ ...newState(), bag: [a, b] }, b.uid, 1);
    expect(st.bag).toEqual([a]);
    expect(st.exhibit[0]).toBeUndefined();
    expect(st.exhibit[1]).toBe(b);
  });

  it('회수는 칸을 비우고(구멍 유지) 가방 맨 뒤에 붙인다', () => {
    const a = mk('carp'), b = mk('carp'), c = mk('carp');
    const st = moveExhibit({ ...newState(), bag: [a], exhibit: [c, b] }, c.uid, null);
    expect(st.bag).toEqual([a, c]);
    expect(st.exhibit[0]).toBeUndefined();
    expect(st.exhibit[1]).toBe(b);
  });

  it('대상이 없으면 상태를 그대로 돌려준다', () => {
    const s = { ...newState(), bag: [mk('carp')] };
    expect(moveExhibit(s, 'nope', 0)).toBe(s);
    expect(moveExhibit(s, 'nope', null)).toBe(s);
  });

  it('빈 칸 탐색 — 가장 앞의 빈 칸, 다 차면 null', () => {
    const a = mk('carp'), b = mk('carp'), c = mk('carp');
    expect(freeExhibitSlot([])).toBe(0);
    const sparse: FishInstance[] = [];
    sparse[0] = a; sparse[2] = c;
    expect(freeExhibitSlot(sparse)).toBe(1);
    expect(freeExhibitSlot([a, b, c])).toBeNull();
  });
});

describe('R18b: 세이브 마이그레이션', () => {
  // uid 생성기를 주입해 결정적으로 검증 (기본값은 crypto.randomUUID)
  let n = 0;
  const uid = () => `m${++n}`;
  const mig = (raw: unknown) => { n = 0; return migrate(raw, uid); };

  it('전시대는 칸 위치를 보존한다 — JSON 왕복의 null 구멍을 접지 않는다', () => {
    const inst = mk('carp');
    const raw = JSON.parse(JSON.stringify({ ...newState(), exhibit: [undefined, inst] }));
    expect(raw.exhibit[0]).toBeNull(); // JSON은 구멍을 null로 쓴다
    const st = mig(raw);
    expect(st.exhibit[0]).toBeUndefined();
    expect(st.exhibit[1]).toMatchObject({ uid: inst.uid, fishId: 'carp' });
    expect(st.exhibit.length).toBe(2);
  });

  it('v1 세이브(xp/spot 시절): 자산 보존 + 조각배 증정 + 도감에서 명성 소급 + 개체화', () => {
    const legacy = { gold: 777, xp: 340, rod: 5, bag: ['carp'], caught: { carp: 9 }, spot: 'sea' };
    const st = mig(legacy);
    expect(st.v).toBe(10);
    expect(st.gold).toBe(777);
    expect(st.rod).toBe(5);
    expect(st.boat).toBe(1);
    // 구 문자열 엔트리 → 개체. 문맥은 남아 있지 않으므로 "크기 미상"으로 합성한다
    expect(st.bag).toEqual([{
      uid: 'm1', fishId: 'carp', form: 'normal',
      size: null, caughtAt: null, spot: null, judgment: null, locked: false,
    }]);
    expect(dexRecord(st, 'carp', 'normal')).toEqual({ count: 9, maxSize: null, first: null });
    expect(st.fame).toBe(RARITY.rare.fame * 9); // 잡은 만큼 소급 인정 — 데이터 손실 없음
    expect('xp' in st).toBe(false);
  });

  it('computeFame: 도감 → 등급별 명성 합산 (마이그레이션 전용, 없는 어종 id는 무시)', () => {
    expect(computeFame({})).toBe(0);
    expect(computeFame({ crucian: 2, kraken: 1, ghost: 5 }))
      .toBe(RARITY.common.fame * 2 + RARITY.legendary.fame * 1);
  });

  it('명성이 이미 있는 v4 세이브는 소급 계산하지 않고 그대로', () => {
    expect(mig({ v: 4, fame: 42, caught: { kraken: 3 } }).fame).toBe(42);
  });

  it('v7 → v8: 병렬 Record 6개가 dex(종→폼→기록)로 접힌다 — 일반 = 종 합계 − 변이', () => {
    const st = mig({
      v: 7, fame: 5, gold: 0, bag: ['crucian', 'crucian*'], coupons: [], locked: [],
      caught: { crucian: 5, carp: 2 },
      maxSize: { crucian: 21 }, firstCaught: { crucian: '2026-08-01' },
      variantCaught: { crucian: 2 },
      variantMaxSize: { crucian: 30 }, variantFirstCaught: { crucian: '2026-08-10' },
    });
    expect(st.v).toBe(10);
    expect(dexRecord(st, 'crucian', 'normal')).toEqual({ count: 3, maxSize: 21, first: '2026-08-01' });
    expect(dexRecord(st, 'crucian', 'variant')).toEqual({ count: 2, maxSize: 30, first: '2026-08-10' });
    expect(dexRecord(st, 'carp', 'normal')).toEqual({ count: 2, maxSize: null, first: null });
    expect(speciesCount(st, 'crucian')).toBe(5); // 종 합계 무손실
    // 가방 접미사 분해 — 'id*' = 변이 개체
    expect(st.bag.map(i => `${i.fishId}:${i.form}`)).toEqual(['crucian:normal', 'crucian:variant']);
    expect(st.bag.every(i => i.size === null)).toBe(true);
    expect(st.exhibit).toEqual([]);
    for (const k of ['caught', 'maxSize', 'variantCaught', 'variantMaxSize', 'variantFirstCaught']) {
      expect(k in st).toBe(false); // 구 필드 전멸
    }
  });

  it('개체 위생이 good 판정을 버리지 않는다 — 서버 강등값 보존', () => {
    const st = mig({
      v: 8, gold: 0, fame: 0, boat: 0, rod: 1,
      bag: [{ uid: 'g1', fishId: 'carp', form: 'normal', size: 20,
        caughtAt: null, spot: 'pond', judgment: 'good', locked: false }],
      exhibit: [], dex: {}, coupons: [], location: { kind: 'base', id: 'home' },
      visited: [], artifacts: [], items: {}, activeBait: null,
    });
    expect(st.bag[0]?.judgment).toBe('good');
  });

  it('v7 → v8: 변이 마릿수가 종 합계를 넘는 손상 세이브도 음수 없이 흡수', () => {
    const st = mig({
      v: 7, caught: { carp: 1 }, variantCaught: { carp: 3 }, bag: [], coupons: [], locked: [],
    });
    expect(dexRecord(st, 'carp', 'normal')).toBeUndefined(); // 음수 클램프 → 행 없음
    expect(dexRecord(st, 'carp', 'variant')?.count).toBe(3);
  });

  it('v6 → v8: mutated(발견 여부)가 변이 1마리 기록으로 승격된다', () => {
    const st = mig({
      v: 6, fame: 5, gold: 0, caught: { crucian: 3 }, bag: [], coupons: [], locked: [],
      maxSize: { crucian: 20 }, mutated: { crucian: true, minnow: false }, firstCaught: {},
    });
    expect(dexRecord(st, 'crucian', 'variant')).toEqual({ count: 1, maxSize: null, first: null });
    expect(dexRecord(st, 'crucian', 'normal')).toMatchObject({ count: 2, maxSize: 20 });
    expect('mutated' in st).toBe(false);
  });

  it('구세이브에 없는 신규 필드는 기본값으로 채워진다 — v를 올리지 않는 근거', () => {
    // migrate가 `{...newState(), …}`로 끝나므로 환불처럼 한 번만 일어나야 하는 변환이 아닌 가산 필드는
    // 마이그레이션 스텝 없이 자가 치유된다.
    const st = mig({ v: 8, gold: 5, bag: [], dex: {}, coupons: [] });
    expect(st.location).toEqual({ kind: 'base', id: 'home' });
    expect(st.visited).toEqual([]);
    expect(st.artifacts).toEqual([]);
    expect(st.gold).toBe(5); // 기존 값은 그대로
  });

  it('손상된 위치는 집으로 수렴한다', () => {
    expect(mig({ v: 8, location: { kind: 'nowhere', id: 3 } }).location)
      .toEqual({ kind: 'base', id: 'home' });
    expect(mig({ v: 8, location: { kind: 'base', id: '?' } }).location)
      .toEqual({ kind: 'base', id: 'home' });
    expect(mig({ v: 8, location: { kind: 'region', id: 'ocean' } }).location)
      .toEqual({ kind: 'region', id: 'ocean' });
  });

  it('모든 거점 위치는 보존된다 — 거점 정의의 id를 모두 포함한다', () => {
    for (const id of Object.keys(BASE_REGION) as (keyof typeof BASE_REGION)[]) {
      expect(mig({ v: 8, location: { kind: 'base', id } }).location)
        .toEqual({ kind: 'base', id });
    }
  });

  it('v4 → v10: 어종 잠금 목록은 개체 잠금으로 흡수되고 상태에서 사라진다', () => {
    const st = mig({ v: 4, fame: 0, gold: 10, caught: {}, bag: [], coupons: [] });
    expect(st.v).toBe(10);
    expect('locked' in st).toBe(false);
    expect(st.gold).toBe(10);
  });

  it('v7 → v8: 잠갔던 어종의 개체는 잠긴 채로 이관된다', () => {
    const st = mig({ v: 7, caught: { carp: 1, crucian: 1 },
      bag: ['carp', 'crucian'], coupons: [], locked: ['carp'] });
    expect(st.bag.map(i => [i.fishId, i.locked])).toEqual([['carp', true], ['crucian', false]]);
  });

  it('이미 최신인 세이브의 재적용은 무해 (멱등) — 개체 uid도 보존된다', () => {
    const once = mig({ v: 7, caught: { carp: 1 }, bag: ['carp'], coupons: [], locked: [] });
    const twice = mig(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });

  it('손상된 개체·도감 항목은 버리고 나머지는 살린다', () => {
    const st = mig({
      v: 8, gold: 5, coupons: [], locked: [],
      bag: [null, { form: 'variant' }, { uid: 'keep', fishId: 'carp', form: 'nonsense', size: 'big' }],
      dex: { carp: { normal: { count: 0 } }, crucian: { normal: { count: 2 } }, bad: 3 },
    });
    expect(st.bag).toEqual([{
      uid: 'keep', fishId: 'carp', form: 'normal', // 모르는 폼은 normal로 수렴
      size: null, caughtAt: null, spot: null, judgment: null, locked: false,
    }]);
    expect(st.dex).toEqual({ crucian: { normal: { count: 2, maxSize: null, first: null } } });
  });

  it('ensureUuidInstances는 비-UUID 개체 uid만 재발급하고 유효한 UUID와 전시 칸을 보존한다', () => {
    const validUid = '12345678-1234-4123-8123-1234567890AB';
    const validExhibitUid = '87654321-4321-4321-8321-ba0987654321';
    let seq = 0;
    const nextUuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
    const exhibit: FishInstance[] = [];
    exhibit[1] = { uid: 'u-old-exhibit', fishId: 'carp', form: 'normal', size: 25, caughtAt: null, spot: null, judgment: null, locked: false };
    exhibit[3] = { uid: validExhibitUid, fishId: 'crucian', form: 'normal', size: 12, caughtAt: null, spot: null, judgment: null, locked: false };
    const input: GameState = {
      ...newState(),
      bag: [
        { uid: 'legacy-1', fishId: 'carp', form: 'normal', size: 20, caughtAt: null, spot: null, judgment: null, locked: false },
        { uid: validUid, fishId: 'crucian', form: 'variant', size: 15, caughtAt: null, spot: null, judgment: null, locked: true },
        { uid: '', fishId: 'carp', form: 'normal', size: 10, caughtAt: null, spot: null, judgment: null, locked: false },
      ],
      exhibit,
    };

    const normalized = ensureUuidInstances(input, nextUuid);
    expect(normalized.bag[0]?.uid).toBe('00000000-0000-4000-8000-000000000001');
    expect(normalized.bag[1]?.uid).toBe(validUid.toLowerCase());
    expect(normalized.bag[2]?.uid).toBe('00000000-0000-4000-8000-000000000002');
    expect(normalized.exhibit[0]).toBeUndefined();
    expect(normalized.exhibit[1]?.uid).toBe('00000000-0000-4000-8000-000000000003');
    expect(normalized.exhibit[2]).toBeUndefined();
    expect(normalized.exhibit[3]?.uid).toBe(validExhibitUid);

    // 대문자 유효 UUID만 있는 경우에도 소문자로 정규화한다
    const upperOnly: GameState = {
      ...newState(),
      bag: [{ uid: validUid, fishId: 'crucian', form: 'normal', size: 15, caughtAt: null, spot: null, judgment: null, locked: false }],
    };
    const lowered = ensureUuidInstances(upperOnly, nextUuid);
    expect(lowered).not.toBe(upperOnly);
    expect(lowered.bag[0]?.uid).toBe(validUid.toLowerCase());

    // 이미 모두 고유한 소문자 유효 UUID면 원본 상태를 그대로 돌려준다
    expect(ensureUuidInstances(normalized, nextUuid)).toBe(normalized);
    expect(ensureUuidInstances(lowered, nextUuid)).toBe(lowered);
  });

  it('ensureUuidInstances는 bag 내부와 bag·exhibit 간 대소문자 무시 중복 UUID를 고유 UUID로 재발급한다', () => {
    const dupLower = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const dupUpper = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
    const crossLower = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const crossUpper = 'BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB';
    const generatedPool = [
      dupUpper, // 기존 seen과 충돌 — 건너뛰어야 한다
      '00000000-0000-4000-8000-000000000011',
      '00000000-0000-4000-8000-000000000012',
      '00000000-0000-4000-8000-000000000013',
    ];
    let idx = 0;
    const nextUuid = () => generatedPool[idx++] ?? `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`;

    const exhibit: FishInstance[] = [];
    exhibit[0] = { uid: crossUpper, fishId: 'carp', form: 'normal', size: 30, caughtAt: null, spot: null, judgment: null, locked: false };
    exhibit[2] = { uid: dupLower, fishId: 'crucian', form: 'variant', size: 18, caughtAt: null, spot: null, judgment: null, locked: true };

    const input: GameState = {
      ...newState(),
      bag: [
        { uid: dupLower, fishId: 'carp', form: 'normal', size: 20, caughtAt: null, spot: null, judgment: null, locked: false },
        { uid: dupUpper, fishId: 'crucian', form: 'normal', size: 14, caughtAt: null, spot: null, judgment: null, locked: false },
        { uid: crossLower, fishId: 'carp', form: 'variant', size: 22, caughtAt: null, spot: null, judgment: null, locked: false },
      ],
      exhibit,
    };

    const normalized = ensureUuidInstances(input, nextUuid);
    expect(normalized.bag).toHaveLength(3);
    expect(normalized.bag[0]?.uid).toBe(dupLower);
    expect(normalized.bag[1]?.uid).toBe('00000000-0000-4000-8000-000000000011');
    expect(normalized.bag[2]?.uid).toBe(crossLower);
    expect(normalized.exhibit[0]?.uid).toBe('00000000-0000-4000-8000-000000000012');
    expect(normalized.exhibit[1]).toBeUndefined();
    expect(normalized.exhibit[2]?.uid).toBe('00000000-0000-4000-8000-000000000013');

    const allUids = [
      ...normalized.bag.map(i => i.uid.toLowerCase()),
      ...normalized.exhibit.filter(Boolean).map(i => i.uid.toLowerCase()),
    ];
    expect(new Set(allUids).size).toBe(5);
    expect(ensureUuidInstances(normalized, nextUuid)).toBe(normalized);
  });

  it('미래 폼 키가 붙은 세이브를 열어도 그 기록은 살아남는다 (전방 호환)', () => {
    const st = mig({
      v: 8, gold: 0, coupons: [], locked: [], bag: [],
      dex: { carp: { normal: { count: 1 }, golden: { count: 4, maxSize: 50 } } },
    });
    expect(st.dex.carp).toMatchObject({ golden: { count: 4, maxSize: 50, first: null } });
    expect(speciesCount(st, 'carp')).toBe(5); // 합산도 폼 개수에 무관
  });

  it('손상된 값은 새 게임으로', () => {
    expect(mig(null)).toEqual(newState());
    expect(mig('garbage')).toEqual(newState());
    expect(mig({ gold: 'hax' }).gold).toBe(0);
  });
});

describe('세이브 v9 — 미끼 환불과 요리 상태', () => {
  const mig = (raw: unknown) => migrate(raw);
  const START = '2026-11-12T00:00:00.000Z';
  const END = '2026-11-12T09:00:00.000Z';

  it('v8 → v9: 이전 미끼 개수를 정가로 골드에 더하고 아이템 행과 activeBait를 지운다', () => {
    const st = mig({ v: 8, items: { 'bait-rare': 3, 'bait-epic': 1, x: 5 }, activeBait: 'bait-rare', gold: 10 });
    expect(st.v).toBe(10);
    expect(st.gold).toBe(10 + 3 * LEGACY_BAIT_REFUND['bait-rare'] + LEGACY_BAIT_REFUND['bait-epic']);
    expect(st.gold).toBe(1610);
    expect(st.items).toEqual({ x: 5 });
    expect('activeBait' in st).toBe(false);
    expect(st.baitRefund).toEqual({ gold: 1600, items: { 'bait-rare': 3, 'bait-epic': 1 } });
    expect(st.cooking).toBeNull();
    expect(st.slots).toEqual({ lunch: null, bait: null });
    expect(st.energyTargets).toEqual({});
  });

  it('v8 → v9: 네 종류 모두 정가표대로 환불한다', () => {
    const st = mig({ v: 8, gold: 0, items: { 'bait-common': 4, 'bait-rare': 1, 'bait-epic': 1, 'bait-legendary': 1 } });
    expect(st.gold).toBe(4 * 25 + 200 + 1000 + 2500);
    expect(st.baitRefund).toEqual({
      gold: st.gold, items: { 'bait-common': 4, 'bait-rare': 1, 'bait-epic': 1, 'bait-legendary': 1 },
    });
    expect(st.items).toEqual({});
  });

  it('v8 → v9: 환불할 미끼가 없으면 영수증은 null이고 골드와 아이템은 그대로다', () => {
    const st = mig({ v: 8, gold: 7, items: { x: 2 }, activeBait: 'bait-epic' });
    expect(st.baitRefund).toBeNull();
    expect(st.gold).toBe(7);
    expect(st.items).toEqual({ x: 2 });
    expect('activeBait' in st).toBe(false);
  });

  it('v8 → v9: 활성 미끼만 있고 보유가 0이어도 영수증은 없고 activeBait는 사라진다', () => {
    const st = mig({ v: 8, gold: 0, items: { 'bait-rare': 0 }, activeBait: 'bait-rare' });
    expect(st.baitRefund).toBeNull();
    expect(st.gold).toBe(0);
    expect('activeBait' in st).toBe(false);
  });

  it('v8 → v9: 깨진 개수와 비정수는 환불하지 않고, 골드 필드가 없어도 환불은 0에서 시작한다', () => {
    const st = mig({ v: 8, items: { 'bait-rare': 1.5, 'bait-epic': -2, 'bait-common': 2 } });
    expect(st.gold).toBe(50);
    expect(st.baitRefund).toEqual({ gold: 50, items: { 'bait-common': 2 } });
  });

  it('v9 세이브를 다시 migrate해도 그대로다 (멱등) — 이미 받은 환불을 되풀이하지 않는다', () => {
    const once = mig({ v: 8, items: { 'bait-rare': 3, x: 5 }, gold: 10 });
    const twice = mig(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
    expect(twice.gold).toBe(610);
    // v9 세이브에 같은 id의 아이템이 있어도 환불하지 않는다
    const again = mig({ ...JSON.parse(JSON.stringify(once)), items: { 'bait-rare': 9 } });
    expect(again.gold).toBe(610);
    expect(again.items).toEqual({ 'bait-rare': 9 });
  });

  it('newState는 v10 기본 상태다', () => {
    const s = newState();
    expect(s).toMatchObject({ v: 10, cooking: null, cookingQueue: [], slots: { lunch: null, bait: null }, energyTargets: {}, baitRefund: null });
    expect(s.location).toEqual({ kind: 'region', id: 'village' });
    expect(s.visited).toEqual([]);
    expect('activeBait' in s).toBe(false);
  });

  it('cooking 위생 — 대기 시간 있는 유효 조리만 살리고 id 누락 시 보정한다', () => {
    const cooking = { id: 'cook-1', recipe: 'cook-lunch-rare', count: 2, bonus: [false, true], startedAt: START };
    expect(mig({ ...newState(), cooking }).cooking).toEqual(cooking);

    const legacyNoId = { recipe: 'cook-lunch-rare', count: 1, bonus: [false], startedAt: START };
    const migrated = mig({ ...newState(), cooking: legacyNoId });
    expect(migrated.cooking).toMatchObject({ recipe: 'cook-lunch-rare', count: 1, bonus: [false], startedAt: START });
    expect(typeof migrated.cooking?.id).toBe('string');
    expect(migrated.cooking!.id.length).toBeGreaterThan(0);

    // 대기 시간 0인 즉시 요리(가루디야, 미끼)는 cooking에 두지 않는다
    expect(mig({ ...newState(), cooking: { id: 'c0', recipe: 'cook-lunch-bite', count: 1, bonus: [false], startedAt: START } }).cooking).toBeNull();
    expect(mig({ ...newState(), cooking: { id: 'c0', recipe: 'cook-bait-rare', count: 1, bonus: [false], startedAt: START } }).cooking).toBeNull();
  });

  it('cooking 위생 — 없는 레시피, 범위 밖 수량, 길이가 다른 bonus, 시각이 아닌 값은 조리 없음으로 접는다', () => {
    const ok = { id: 'cook-1', recipe: 'cook-lunch-rare', count: 2, bonus: [false, true], startedAt: START };
    const bad: unknown[] = [
      { ...ok, recipe: 'nope' }, { ...ok, recipe: 3 },
      { ...ok, count: 0, bonus: [] }, { ...ok, count: 1.5 },
      { ...ok, count: COOK_STORAGE_CAP + 1, bonus: new Array(COOK_STORAGE_CAP + 1).fill(false) },
      { ...ok, bonus: [false] }, { ...ok, bonus: [false, 'x'] }, { ...ok, bonus: 'ff' },
      { ...ok, startedAt: 'yesterday' }, { ...ok, startedAt: 5 },
      'cooking', 7, [],
    ];
    for (const cooking of bad) expect(mig({ ...newState(), cooking }).cooking, JSON.stringify(cooking)).toBeNull();
    expect(mig({ ...newState(), cooking: { ...ok, count: COOK_STORAGE_CAP, bonus: new Array(COOK_STORAGE_CAP).fill(false) } }).cooking)
      .not.toBeNull();
  });

  it('cookingQueue 위생 — cooking이 null이면 비우고, 유효 대기 레시피만 보관함 상한(10)까지 남긴다', () => {
    const active = { id: 'c1', recipe: 'cook-lunch-rare', count: 4, bonus: [false, false, false, false], startedAt: START };
    expect(mig({
      ...newState(),
      cooking: null,
      cookingQueue: [{ id: 'q1', recipe: 'cook-lunch-rare', count: 2, bonus: [false, false] }],
    }).cookingQueue).toEqual([]);

    const migrated = mig({
      ...newState(),
      cooking: active,
      cookingQueue: [
        { id: 'q-instant', recipe: 'cook-lunch-bite', count: 1, bonus: [false] }, // 즉시 요리는 탈락
        { recipe: 'cook-lunch-mutation', count: 3, bonus: [false, true, false] }, // id 누락 보정
        { id: 'q-fit', recipe: 'cook-lunch-bundle', count: 3, bonus: [false, false, false] }, // 합계 4+3+3=10까지 살림
        { id: 'q-over', recipe: 'cook-lunch-rare', count: 1, bonus: [false] }, // 상한 초과로 잘림
      ],
    });
    expect(migrated.cookingQueue).toHaveLength(2);
    expect(migrated.cookingQueue[0]).toMatchObject({ recipe: 'cook-lunch-mutation', count: 3, bonus: [false, true, false] });
    expect(migrated.cookingQueue[0].id.length).toBeGreaterThan(0);
    expect(migrated.cookingQueue[1]).toEqual({ id: 'q-fit', recipe: 'cook-lunch-bundle', count: 3, bonus: [false, false, false] });
  });

  it('slots 위생 — 슬롯 종류에 맞는 요리 id와 시각만 살린다', () => {
    const st = mig({ ...newState(), slots: {
      lunch: { id: 'cook-lunch-rare', endsAt: END }, bait: { id: 'cook-bait-epic', endsAt: END },
    } });
    expect(st.slots).toEqual({
      lunch: { id: 'cook-lunch-rare', endsAt: END }, bait: { id: 'cook-bait-epic', endsAt: END },
    });
    // 종류가 어긋난 id(도시락 자리의 미끼 요리), 없는 id, 시각이 아닌 값
    const crossed = mig({ ...newState(), slots: {
      lunch: { id: 'cook-bait-epic', endsAt: END }, bait: { id: 'cook-lunch-rare', endsAt: END },
    } });
    expect(crossed.slots).toEqual({ lunch: null, bait: null });
    const broken = mig({ ...newState(), slots: {
      lunch: { id: 'nope', endsAt: END }, bait: { id: 'cook-bait-epic', endsAt: 'soon' },
    } });
    expect(broken.slots).toEqual({ lunch: null, bait: null });
    for (const slots of [null, 3, 'x', [], { lunch: 'cook-lunch-rare' }]) {
      expect(mig({ ...newState(), slots }).slots, JSON.stringify(slots)).toEqual({ lunch: null, bait: null });
    }
    // bait2 위생 — 유효한 미끼만 살리고, null·미끼 아닌 요리·깨진 시각은 생략한다
    const dual = mig({ ...newState(), slots: {
      lunch: null,
      bait: { id: 'cook-bait-rare', endsAt: END },
      bait2: { id: 'cook-bait-epic', endsAt: END },
    } });
    expect(dual.slots).toEqual({
      lunch: null,
      bait: { id: 'cook-bait-rare', endsAt: END },
      bait2: { id: 'cook-bait-epic', endsAt: END },
    });
    expect(mig({ ...newState(), slots: { lunch: null, bait: null, bait2: { id: 'cook-lunch-rare', endsAt: END } } }).slots)
      .toEqual({ lunch: null, bait: null });
    expect(mig({ ...newState(), slots: { lunch: null, bait: null, bait2: null } }).slots)
      .toEqual({ lunch: null, bait: null });
    expect('bait2' in mig({ ...newState(), slots: { lunch: null, bait: null, bait2: null } }).slots).toBe(false);
  });

  it('energyTargets 위생 — boolean만 살리고 모르는 해역 키는 버리지 않는다', () => {
    const st = mig({ ...newState(), energyTargets: { pond: true, sea: false, 'future-zone': true, bad: 1, worse: 'yes', nul: null } });
    expect(st.energyTargets).toEqual({ pond: true, sea: false, 'future-zone': true });
    for (const v of [null, 3, 'x', [true]]) expect(mig({ ...newState(), energyTargets: v }).energyTargets).toEqual({});
  });

  it('baitRefund 위생 — 모양이 맞는 영수증만 살리고 깨진 것은 null로 접는다', () => {
    const good = { gold: 1600, items: { 'bait-rare': 3, 'bait-epic': 1 } };
    expect(mig({ ...newState(), baitRefund: good }).baitRefund).toEqual(good);
    for (const baitRefund of [
      { gold: -1, items: { 'bait-rare': 1 } }, { gold: 1.5, items: { 'bait-rare': 1 } },
      { gold: 10, items: 'x' }, { gold: 10, items: { 'bait-rare': 0 } }, { gold: 10, items: {} },
      { gold: 'a', items: { 'bait-rare': 1 } }, null, 5, 'x',
    ]) expect(mig({ ...newState(), baitRefund }).baitRefund, JSON.stringify(baitRefund)).toBeNull();
    // 이전 미끼가 아닌 키와 깨진 개수는 걸러낸다
    expect(mig({ ...newState(), baitRefund: { gold: 25, items: { 'bait-common': 1, junk: 2, 'bait-rare': 'x' } } }).baitRefund)
      .toEqual({ gold: 25, items: { 'bait-common': 1 } });
  });

  it('모르는 아이템 키는 v8 → v9에서도 보존된다', () => {
    const st = mig({ v: 8, items: { 'future-item': 3, 'energy-common': 2, 'bait-epic': 1 } });
    expect(st.items).toEqual({ 'future-item': 3, 'energy-common': 20 }); // v9 → v10이 기운만 10배로 옮긴다
  });
});

describe('쿠폰 (클라이언트 검증 — P1에서 서버 이관)', () => {
  const CODE = Object.keys(COUPONS)[0];

  it('유효 코드: 골드·아이템 지급 + 사용 기록, 재사용 불가', () => {
    const r1 = redeemCoupon(newState(), CODE);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.gold).toBe(300);
    expect(r1.state.items['luck-small']).toBe(1);
    expect(r1.reward).toEqual({
      gold: 300,
      items: [{ id: 'luck-small', qty: 1 }],
      desc: COUPONS[CODE].desc,
    });
    expect(r1.state.coupons).toContain(CODE);
    const r2 = redeemCoupon(r1.state, CODE);
    expect(r2).toEqual({ ok: false, reason: 'used' });
  });

  it('없는 코드는 invalid, 공백은 무시(trim)', () => {
    expect(redeemCoupon(newState(), '없는코드')).toEqual({ ok: false, reason: 'invalid' });
    expect(redeemCoupon(newState(), `  ${CODE}  `).ok).toBe(true);
  });

  it('첫 쿠폰은 300G와 작은 바다 영약 1개를 지급한다', () => {
    expect(COUPONS[CODE].gold).toBe(300);
    expect(COUPONS[CODE].items).toEqual([{ id: 'luck-small', qty: 1 }]);
    expect(COUPONS[CODE].desc).toContain('작은 바다 영약');
  });

  it('생명의 기운 등 unitSize가 1보다 큰 아이템도 저장 단위로 환산해 지급한다', () => {
    const r = redeemCoupon(newState(), '기운쿠폰', {
      기운쿠폰: { gold: 0, items: [{ id: 'energy-common', qty: 2 }], desc: '기운 지원' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.items['energy-common']).toBe(20);
    expect(r.reward.items).toEqual([{ id: 'energy-common', qty: 2 }]);
  });
});

// dev4 — 규칙 판정을 값으로 
describe('규칙 판정 (rules.ts)', () => {
  it('canBuyBoat: 거부 사유 3종을 구분한다 (구 null 반환은 이걸 뭉갰다)', () => {
    expect(canBuyBoat({ ...newState(), boat: MAX_BOAT, gold: 9e9, fame: 9e9 }))
      .toEqual({ ok: false, reason: 'max-boat' });
    expect(canBuyBoat({ ...newState(), boat: 1, gold: BOATS[1].price, fame: 0 }))
      .toEqual({ ok: false, reason: 'not-enough-fame' });
    expect(canBuyBoat({ ...newState(), boat: 1, gold: 0, fame: BOATS[1].fameReq }))
      .toEqual({ ok: false, reason: 'not-enough-gold' });
    expect(canBuyBoat({ ...newState(), gold: BOATS[0].price })).toEqual({ ok: true });
  });

  it('판정과 적용이 일치한다 — tryBuyBoat/tryUpgrade는 can*에 위임한다', () => {
    for (const st of [
      newState(),
      { ...newState(), gold: BOATS[0].price },
      { ...newState(), boat: 1, gold: BOATS[1].price, fame: BOATS[1].fameReq },
    ]) {
      expect(tryBuyBoat(st) !== null).toBe(canBuyBoat(st).ok);
      expect(tryUpgrade(st) !== null).toBe(canUpgradeRod(st).ok);
    }
  });

  it('canFish: 게이트 사유 + 모든 사유에 유저 문구가 있다', () => {
    expect(canFish(newState(), 'pond')).toEqual({ ok: true });
    expect(canFish(newState(), 'deep')).toEqual({ ok: false, reason: 'spot-locked' });
    for (const [reason, text] of Object.entries(REJECT_TEXT)) {
      expect(text, reason).toBeTruthy();
    }
  });
});

describe('라이선스 도감 조건 — 남은 어종 수', () => {
  const dexLabel = (state: ReturnType<typeof newState>) =>
    licenseConditions(state, 'pacific', 'named').find(c => c.key === 'dex')!;

  it('일반 의뢰(basic)는 도감 조건이 없고 남은 어종도 0종이다', () => {
    const state = newState();
    expect(LICENSE_GRADES.basic).toEqual([]);
    expect(zoneDexMissing(state, 'pacific', LICENSE_GRADES.basic)).toEqual([]);
    expect(licenseConditions(state, 'pacific', 'basic')).toEqual([]);
  });

  it('네임드 토벌(named)은 전설 제외 일반·희귀·영웅이 기준이고 미달이면 남은 어종 수를 붙인다', () => {
    expect(LICENSE_GRADES.named).toEqual(['common', 'rare', 'epic']);
    const state = newState();
    const missing = zoneDexMissing(state, 'pacific', LICENSE_GRADES.named);
    expect(missing.length).toBeGreaterThan(1);
    expect(dexLabel(state)).toEqual({
      key: 'dex', ok: false, label: `태평양 전설을 뺀 모든 어종 모으기 (남은 ${missing.length}종)`,
    });
    const caught = { count: 1, maxSize: 1, first: '2026-01-01' };
    const oneCaught = { ...state, dex: { [missing[0]]: { normal: caught } } };
    expect(dexLabel(oneCaught).label).toMatch(new RegExp(` \\(남은 ${missing.length - 1}종\\)$`));
  });

  it('전설 없이 일반·희귀·영웅만 다 채우면 남은 수 없이 통과한다', () => {
    const state = newState();
    const caught = { count: 1, maxSize: 1, first: '2026-01-01' };
    const full = { ...state, dex: Object.fromEntries(
      zoneDexMissing(state, 'pacific', LICENSE_GRADES.named).map(id => [id, { normal: caught }])) };
    expect(dexLabel(full)).toEqual({ key: 'dex', ok: true, label: '태평양 전설을 뺀 모든 어종 모으기' });
  });

  it('미등록 구역 ID가 들어와도 영문 원시 ID 대신 안전 한글 구역명을 사용한다', () => {
    const [cond] = licenseConditions(newState(), '__retired-slug-sentinel__' as never, 'named');
    expect(cond.label).toBe('알 수 없는 구역 전설을 뺀 모든 어종 모으기');
    expect(cond.label).not.toContain('__retired-slug-sentinel__');
  });
});

describe('해역 일반 폼 도감 완성 판정', () => {
  const caught = { count: 1, maxSize: 10, first: '2026-01-01' };
  const pondIds = FISH.filter(f => f.spot === 'pond').map(f => f.id);

  it('빈 도감과 변이 폼만 있는 도감은 일반 폼 완성으로 세지 않는다', () => {
    expect(spotNormalDexProgress({}, 'pond')).toEqual({ found: 0, total: pondIds.length, completed: false });
    expect(isSpotNormalDexComplete({}, 'pond')).toBe(false);

    const variantsOnly = Object.fromEntries(pondIds.map(id => [id, { variant: caught }]));
    expect(spotNormalDexProgress(variantsOnly, 'pond')).toEqual({ found: 0, total: pondIds.length, completed: false });
    expect(isSpotNormalDexComplete(variantsOnly, 'pond')).toBe(false);
  });

  it('모든 어종 일반 폼이 기록되면 완성과 새로 완성된 해역을 정확히 판정한다', () => {
    const five = Object.fromEntries(pondIds.slice(0, -1).map(id => [id, { normal: caught }]));
    const lastId = pondIds[pondIds.length - 1];
    const fivePlusLastVariant = { ...five, [lastId]: { variant: caught } };
    const six = { ...five, [lastId]: { normal: caught } };

    expect(spotNormalDexProgress(five, 'pond')).toEqual({ found: pondIds.length - 1, total: pondIds.length, completed: false });
    expect(spotNormalDexProgress(six, 'pond')).toEqual({ found: pondIds.length, total: pondIds.length, completed: true });
    expect(isSpotNormalDexComplete(six, 'pond')).toBe(true);

    expect(newlyCompletedSpotDex(five, fivePlusLastVariant, 'pond')).toBeNull();
    expect(newlyCompletedSpotDex(five, six, 'pond')).toBe('pond');
    expect(newlyCompletedSpotDex(six, six, 'pond')).toBeNull();
  });

  it('spotDexProgress는 일반과 돌연변이 폼별 부분 달성·전종 완성을 독립적으로 판정한다', () => {
    const partialNormal = Object.fromEntries(pondIds.slice(0, -1).map(id => [id, { normal: caught }]));
    const fullNormal = Object.fromEntries(pondIds.map(id => [id, { normal: caught }]));
    const partialVariant = Object.fromEntries(pondIds.slice(0, -1).map(id => [id, { variant: caught }]));
    const fullVariant = Object.fromEntries(pondIds.map(id => [id, { variant: caught }]));
    const zeroCountVariant = { [pondIds[0]]: { variant: { count: 0, maxSize: null, first: null } } };

    // 기본값은 normal 폼
    expect(spotDexProgress({}, 'pond')).toEqual({ found: 0, total: pondIds.length, completed: false });
    expect(spotDexProgress(partialNormal, 'pond')).toEqual({ found: pondIds.length - 1, total: pondIds.length, completed: false });
    expect(spotDexProgress(fullNormal, 'pond', 'normal')).toEqual({ found: pondIds.length, total: pondIds.length, completed: true });
    expect(spotDexProgress(fullVariant, 'pond', 'normal')).toEqual({ found: 0, total: pondIds.length, completed: false });

    // variant 폼은 일반 기록과 무관하게 집계한다
    expect(spotDexProgress({}, 'pond', 'variant')).toEqual({ found: 0, total: pondIds.length, completed: false });
    expect(spotDexProgress(fullNormal, 'pond', 'variant')).toEqual({ found: 0, total: pondIds.length, completed: false });
    expect(spotDexProgress(zeroCountVariant, 'pond', 'variant')).toEqual({ found: 0, total: pondIds.length, completed: false });
    expect(spotDexProgress(partialVariant, 'pond', 'variant')).toEqual({ found: pondIds.length - 1, total: pondIds.length, completed: false });
    expect(spotDexProgress(fullVariant, 'pond', 'variant')).toEqual({ found: pondIds.length, total: pondIds.length, completed: true });
  });
});

describe('아이템 (세이브 v8 접기 — 가산 필드 자가 치유)', () => {
  const mig = (raw: unknown) => migrate(raw);

  it('migrate: tutorials 부재 → 빈 목록, 모르는 튜토리얼 id는 버린다', () => {
    expect(mig({ v: 8, gold: 5, bag: [], dex: {}, coupons: [] }).tutorials).toEqual([]);
    expect(mig({ v: 8, tutorials: ['village', 'nope', 3, 'sea'] } as never).tutorials).toEqual(['village', 'sea']);
  });

  it('migrate: 없어진 어종 id의 기록은 오류 없이 살아 있고, 판매가·어종 조회·도감 종 수에서는 빠진다', () => {
    const inst = { uid: 'a', fishId: 'toothfish', form: 'normal', size: 1, caughtAt: null, spot: null, judgment: null, locked: false };
    const st = mig({
      v: 8, bag: [inst], dex: { toothfish: { normal: { count: 2, maxSize: 3, first: 'x' } } },
      pity: { darktoothfish: 3 },
    } as never);
    expect(st.bag).toHaveLength(1);
    expect(instanceFish(st.bag[0])).toBeUndefined();
    expect(priceOfInstance(st.bag[0])).toBe(0);
    expect(instanceName(st.bag[0])).toBe('toothfish');
    expect(dexSpeciesCount(st)).toBe(0);
  });

  it('migrate: look·hats·outfits·costumes·boatSkins 부재 → 기본 외형과 빈 목록', () => {
    const st = mig({ v: 8, gold: 5, bag: [], dex: {}, coupons: [] });
    expect(st.look).toEqual({ shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(st.hats).toEqual([]);
    expect(st.outfits).toEqual([]);
    expect(st.costumes).toEqual([]);
    expect(st.boatSkins).toEqual([]);
    expect(st.v).toBe(10);
  });

  it('migrate: look·hats는 읽어 살리고 모르는 모자 id와 중복은 버린다', () => {
    const st = mig({ v: 8, outfits: ['coat'], look: { shirt: 4, pants: 2, outfit: 'coat', hat: 'cap-red' }, hats: ['cap-red', 'nope', 3, 'cap-red', 'cap-blue'] } as never);
    expect(st.look).toEqual({ shirt: 4, pants: 2, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null });
    expect(st.hats).toEqual(['cap-red', 'cap-blue']);
  });

  it('migrate: 옛 웃옷·바지 번호는 그대로 보존하고 의상은 기본으로 읽는다', () => {
    expect(mig({ v: 8, look: { ['sh' + 'irt']: 6, ['pa' + 'nts']: 1, hat: null } } as never).look)
      .toEqual({ shirt: 6, pants: 1, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(mig({ v: 8, look: { ['sh' + 'irt']: 1, ['pa' + 'nts']: 1, hat: null } } as never).look)
      .toEqual({ shirt: 1, pants: 1, outfit: 'base', hat: null, costume: null, boatSkin: null });
  });

  it('migrate: 갖지 않은 모자는 벗기고, 보유하지 않은 코스튬·배 스킨과 배 0단계의 배 스킨·은퇴 의상은 치유한다', () => {
    expect(mig({ v: 8, look: { outfit: 'navy', hat: 'cap-red' }, hats: [] } as never).look)
      .toEqual({ shirt: 10, pants: 5, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(mig({ v: 8, look: { outfit: 'hood', hat: null, costume: 'snowman' }, costumes: [], outfits: ['hood'] } as never).look)
      .toEqual({ shirt: 0, pants: 0, outfit: 'hood', hat: null, costume: null, boatSkin: null });
    const owned = mig({ v: 8, look: { outfit: 'hood', hat: null, costume: 'snowman' }, costumes: ['snowman'], outfits: ['hood'] } as never);
    expect(owned.look).toEqual({ shirt: 0, pants: 0, outfit: 'hood', hat: null, costume: 'snowman', boatSkin: null });
    expect(owned.costumes).toEqual(['snowman']);

    // 은퇴한 강태공복 의상은 기본 의상으로 치유되고 outfits 목록에서도 빠진다
    const retiredVest = mig({
      v: 10, outfits: ['angler-champion-vest', 'coat'],
      look: { shirt: 1, pants: 2, outfit: 'angler-champion-vest', hat: null, costume: null },
    } as never);
    expect(retiredVest.outfits).toEqual(['coat']);
    expect(retiredVest.look.outfit).toBe('base');

    // 은퇴한 강태공 모자는 착용이 null로 치유되고 hats 목록에서도 빠진다
    const retiredHat = mig({
      v: 10, hats: ['event-hat-angler-champion', 'santa-hat'],
      look: { shirt: 1, pants: 2, outfit: 'base', hat: 'event-hat-angler-champion', costume: null },
    } as never);
    expect(retiredHat.hats).toEqual(['santa-hat']);
    expect(retiredHat.look.hat).toBeNull();

    // 배 스킨 위생: 보유 중이고 배 1단계 이상일 때만 착용 유지, 배 0단계나 미보유면 null 치유
    const noBoat = mig({
      v: 10, boat: 0, boatSkins: ['angler-raft', 'angler-raft', 'nope'],
      look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: 'angler-raft' },
    } as never);
    expect(noBoat.boatSkins).toEqual(['angler-raft']);
    expect(noBoat.look.boatSkin).toBeNull();

    const notOwnedSkin = mig({
      v: 10, boat: 3, boatSkins: [],
      look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: 'angler-raft' },
    } as never);
    expect(notOwnedSkin.look.boatSkin).toBeNull();

    const validSkin = mig({
      v: 10, boat: 1, boatSkins: ['angler-raft'],
      look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: 'angler-raft' },
    } as never);
    expect(validSkin.boatSkins).toEqual(['angler-raft']);
    expect(validSkin.look.boatSkin).toBe('angler-raft');
  });

  it('migrate: 은퇴한 눈사람 세트 6조합을 코스튬으로 옮기고 legacy를 지운다', () => {
    const base = { v: 10 };
    // 1) hats만 legacy
    expect(mig({ ...base, hats: ['snowman-head', 'cap-red'], look: { hat: null, outfit: 'base' } } as never))
      .toMatchObject({ hats: ['cap-red'], costumes: ['snowman'], look: { costume: null } });
    // 2) outfits만 legacy
    expect(mig({ ...base, outfits: ['snowman-body'], look: { hat: null, outfit: 'base' } } as never))
      .toMatchObject({ outfits: [], costumes: ['snowman'], look: { costume: null } });
    // 3) 둘 다 보유
    expect(mig({ ...base, hats: ['snowman-head'], outfits: ['snowman-body'], look: { hat: null, outfit: 'base' } } as never))
      .toMatchObject({ hats: [], outfits: [], costumes: ['snowman'] });
    // 4) look.hat이 legacy — 자동 착용
    expect(mig({ ...base, hats: ['snowman-head'], look: { hat: 'snowman-head', outfit: 'base' } } as never))
      .toMatchObject({ hats: [], costumes: ['snowman'], look: { hat: null, costume: 'snowman' } });
    // 5) look.outfit이 legacy — 자동 착용
    expect(mig({ ...base, outfits: ['snowman-body'], look: { hat: null, outfit: 'snowman-body' } } as never))
      .toMatchObject({ outfits: [], costumes: ['snowman'], look: { outfit: 'base', costume: 'snowman' } });
    // 6) legacy 없음 — 무변경
    expect(mig({ ...base, hats: ['cap-red'], outfits: ['coat'], look: { hat: 'cap-red', outfit: 'coat' } } as never))
      .toMatchObject({ hats: ['cap-red'], outfits: ['coat'], costumes: [], look: { hat: 'cap-red', outfit: 'coat', costume: null } });
  });

  it('migrate: 눈사람 세트 이관은 멱등이고 이미 있는 코스튬을 덮지 않는다', () => {
    const once = mig({ v: 10, hats: ['snowman-head'], outfits: ['snowman-body'], look: { hat: 'snowman-head', outfit: 'snowman-body' } } as never);
    expect(once.costumes).toEqual(['snowman']);
    const twice = mig(once as never);
    expect(twice.costumes).toEqual(['snowman']);
    expect(twice.hats).toEqual([]);
    expect(twice.outfits).toEqual([]);
    const kept = mig({ v: 10, costumes: ['snowman'], hats: ['snowman-head'], look: { hat: null, outfit: 'base', costume: 'snowman' } } as never);
    expect(kept.costumes).toEqual(['snowman']);
  });

  it('migrate: items 부재 → 빈 맵으로 채워진다', () => {
    const st = mig({ v: 9, gold: 5, bag: [], dex: {}, coupons: [] });
    expect(st.items).toEqual({});
    expect(st.v).toBe(10);
  });

  it('migrate: 깨진 items 행은 버리고, 모르는 키는 살린다, 0개 행은 접는다', () => {
    const st = mig({
      v: 10,
      items: { 'energy-common': 2, junk: -1, broken: 1.5, huge: 1e7, 'future-item': 0, 'future-kept': 4 },
    } as never);
    expect(st.items).toEqual({ 'energy-common': 2, 'future-kept': 4 }); // future-item은 0이라 접힘
  });

  it('addItem/takeItem — 적립·정확히 1개 차감·하한 방어·상한 클램프', () => {
    let st = newState();
    st = addItem(st, 'energy-common', 3);
    expect(st.items['energy-common']).toBe(3);
    expect(addItem(st, 'energy-common', 0)).toBe(st); // 무효 수량은 무변환
    st = takeItem(st, 'energy-common');
    st = takeItem(st, 'energy-common');
    st = takeItem(st, 'energy-common');
    expect(st.items['energy-common']).toBeUndefined(); // 0은 아예 기록하지 않는다
    expect(takeItem(st, 'energy-common')).toBe(st);     // 더 떨어뜨리지 않는다

    const cappedPotion = addItem(newState(), 'luck-small', 2_000_000);
    expect(cappedPotion.items['luck-small']).toBe(1_000_000);
    const cappedEnergy = addItem(newState(), 'energy-common', 20_000_000);
    expect(cappedEnergy.items['energy-common']).toBe(10_000_000);
  });

  it('migrate: potions 누락 시 {} 보정하고 세이브 버전은 유지하며 깨진 항목만 버린다', () => {
    const legacy = { ...newState() } as Record<string, unknown>;
    delete legacy.potions;
    const migrated = mig(legacy as never);
    expect(migrated.v).toBe(newState().v);
    expect(migrated.potions).toEqual({});

    const sanitized = mig({
      v: newState().v,
      potions: { 'luck-small': '2026-08-22', broken: 123, empty: '', 'future-potion': '2026-08-23' },
    } as never);
    expect(sanitized.potions).toEqual({ 'luck-small': '2026-08-22', 'future-potion': '2026-08-23' });
  });

  it('등급 예산 ×2 — 등급 실질확률이 정확히 상승하고 타 등급은 비례 감소한다', () => {
    // 대상: 잉어(rare). base 예산 합 T, baited 합 T+W → pct(W)=W/T vs pct'=2W/(T+W)
    for (const spotId of ['pond', 'sea', 'barrierreef'] as const) { // 오버라이드 수역 포함
      const pool = FISH.filter(f => f.spot === spotId);
      const rareBaitTarget = pool.some(f => f.rarity === 'rare') ? 'rare' : 'common';
      const W = rarityWeightOf(spotId, rareBaitTarget);
      const present = new Set(pool.map(f => f.rarity));
      const baseTotal = RARITY_ORDER.reduce(
        (s, r) => s + (present.has(r) ? rarityWeightOf(spotId, r) : 0), 0);
      const baseRows = drawRows(spotId);
      const baitedRows = drawRows(spotId, { budgets: { [rareBaitTarget]: W * 2 } });

      const basePct = baseRows.find(r => r.fish.rarity === rareBaitTarget)?.gradePct ?? 0;
      const baitedPct = baitedRows.find(r => r.fish.rarity === rareBaitTarget)?.gradePct ?? 0;
      expect(baitedPct).toBeCloseTo((W * 2) / (baseTotal + W) * 100, 6);   // 목표 등급 상승
      expect(basePct).toBeCloseTo(W / baseTotal * 100, 6);

      // 타 등급 개체는 같은 요소로 균등 축소 (상대 순위 불변)
      for (const row of baitedRows.filter(r => r.fish.rarity !== rareBaitTarget)) {
        const bRow = baseRows.find(b => b.fish.id === row.fish.id)!;
        expect(row.fishPct / bRow.fishPct).toBeCloseTo(baseTotal / (baseTotal + W), 6);
      }
    }
  });
});

describe('인도양 밸런스 (관리자 시뮬레이션 반영 — EV 앵커)', () => {
  // 합 50000 기준 앵커다. 인도양은 안정화 프리셋(희귀 2000·영웅 500·전설 100)을 쓴다.
  const dials = {
    normal: {},
    perfect: { rareMult: 1.4 },
    idleEntry: { commonMult: 1 },
  } as const;

  it('인도양 — normal 84.5 / perfect 112.1 / 방치 기준 84.5', () => {
    expect(goldEV('indian', dials.normal)).toBeCloseTo(84.5, 1);
    expect(goldEV('indian', dials.perfect)).toBeCloseTo(112.1, 1);
    expect(goldEV('indian', dials.idleEntry)).toBeCloseTo(84.5, 1);
  });

  it('남인도양 — normal 164.8 / perfect 218.4 / 방치 기준 164.8', () => {
    expect(goldEV('southindian', dials.normal)).toBeCloseTo(164.8, 1);
    expect(goldEV('southindian', dials.perfect)).toBeCloseTo(218.4, 1);
    expect(goldEV('southindian', dials.idleEntry)).toBeCloseTo(164.8, 1);
  });

  it('개체 가중치 — 전갱이·꽁치만 ×2, drawRows 배분에 반영된다', () => {
    const rows = drawRows('indian', {}).filter(r => r.fish.rarity === 'common');
    const share = Object.fromEntries(rows.map(r => [r.fish.id, r.fishPct]));
    // 일반 가중치 47400 안에서 가중치 합 4(1+2+1) — 전갱이가 절반(23700/50000 = 47.40%)
    expect(share.horsejack).toBeCloseTo(47.4, 3);
    expect(share.ribbonfish).toBeCloseTo(23.7, 3);
  });
});

describe('해역 간 방치 기대값 사슬 (낮 풀, 방치 진입·플래토)', () => {
  const idle = (spot: Parameters<typeof goldEV>[0]) => {
    const d = idleDialsOf(spot);
    return [d.entry, d.plateau].map(m => goldEV(spot, { commonMult: m }));
  };

  it('해역 순서대로 줄어드는 곳이 없다', () => {
    for (let i = 1; i < SPOTS.length; i++) {
      const [aEntry, aPlateau] = idle(SPOTS[i - 1].id);
      const [bEntry, bPlateau] = idle(SPOTS[i].id);
      expect(bEntry, `${SPOTS[i].id} 진입`).toBeGreaterThan(aEntry);
      expect(bPlateau, `${SPOTS[i].id} 플래토`).toBeGreaterThan(aPlateau);
    }
  });

  it('남대서양·북대서양 진입·플래토 EV가 해역 간 수익 단계를 유지한다', () => {
    const [cEntry, cPlateau] = idle('comorodeep');
    const [bEntry, bPlateau] = idle('benguela');
    const [hEntry, hPlateau] = idle('sthelena');
    const [aEntry, aPlateau] = idle('azores');
    const [mEntry, mPlateau] = idle('bermuda');
    for (const r of [bEntry / cEntry, bPlateau / cPlateau]) {
      expect(r).toBeGreaterThanOrEqual(1.95);
      expect(r).toBeLessThanOrEqual(2.06);
    }
    for (const r of [hEntry / bEntry, hPlateau / bPlateau]) {
      expect(r).toBeGreaterThanOrEqual(2.15);
      expect(r).toBeLessThanOrEqual(2.35);
    }
    for (const r of [aEntry / hEntry, aPlateau / hPlateau]) {
      expect(r).toBeGreaterThanOrEqual(1.65);
      expect(r).toBeLessThanOrEqual(2.1);
    }
    for (const r of [mEntry / aEntry, mPlateau / aPlateau]) {
      expect(r).toBeGreaterThanOrEqual(2.2);
      expect(r).toBeLessThanOrEqual(2.4);
    }
  });
});

describe('가중치 추첨', () => {
  it('pickWeighted: 가중치 합을 분모로 순서대로 누적해 고르고 가중치 0 항목은 제외한다', () => {
    const w = [['a', 1], ['b', 3]] as const;
    expect(pickWeighted(w, () => 0)).toBe('a');
    expect(pickWeighted(w, () => 0.249)).toBe('a');
    expect(pickWeighted(w, () => 0.25)).toBe('b');
    expect(pickWeighted(w, () => 0.999)).toBe('b');
    const withZero = [['a', 1], ['zero', 0]] as const;
    expect(pickWeighted(withZero, () => 1)).toBe('a');
    expect(pickWeighted([['zero1', 0], ['only', 2], ['zero2', 0]] as const, () => 1)).toBe('only');
  });

  it('rollFish: 등급을 먼저 뽑고(rng 1회) 그 등급 안에서 어종을 뽑는다(rng 1회)', () => {
    const seq = [0.99999, 0];              // 0.99999 → 마지막 등급(전설), 0 → 그 등급의 첫 어종
    let calls = 0;
    const f = rollFish('pond', 1, () => { calls++; return seq.shift() ?? 0; });
    expect(f.rarity).toBe('legendary');
    expect(calls).toBe(2);
  });

  it('등급 확률은 해역 가중치 합이 분모다 — 해역마다 분모가 다르다', () => {
    expect(rarityShareOf('pond', 'legendary')).toBeCloseTo(100 / 50000, 10);
    expect(rarityShareOf('indian', 'legendary')).toBeCloseTo(100 / 50000, 10);
    expect(rarityShareOf('mozstrait', 'legendary')).toBeCloseTo(100 / 50000, 10);
    expect(rarityShareOf('benguela', 'legendary')).toBeCloseTo(100 / 50000, 10);
    expect(rarityShareOf('azores', 'legendary')).toBeCloseTo(55 / 50000, 10);
    expect(rarityShareOf('svalbard', 'legendary')).toBeCloseTo(10 / 50000, 10);
    expect(rarityShareOf('barrierreef', 'rare')).toBeCloseTo(2300 / 50000, 10);
    expect(globalRarityShare('rare')).toBeCloseTo(2000 / 50000, 10);
  });

  it('해역 데이터의 폼·조우 가중치가 전역 기본값을 항목별로 덮어쓰고, 유물은 해역보다 우선한다', () => {
    const pond = spotById('pond') as { mutationWeight?: object; namedWeight?: object };
    try {
      pond.mutationWeight = { variant: 2 };
      pond.namedWeight = { named: 9 };
      expect(mutationWeightsOf(newState(), 'pond')).toEqual({ variant: 2, normal: 3 });
      expect(mutationWeightsOf(newState(), 'pond', 0, 0, 1, 0, 0.5)).toEqual({ variant: 1, normal: 3 });
      expect(mutationWeightsOf({ ...newState(), artifacts: ['elder-scale'] }, 'pond')).toEqual({ variant: 1.25, normal: 3 });
      expect(namedWeightsOf('pond')).toEqual({ named: 9, none: 999 });
      expect(namedWeightsOf('river')).toEqual({ named: 1, none: 999 });
    } finally {
      delete pond.mutationWeight;
      delete pond.namedWeight;
    }
  });

  it('표시용 확률은 가중치에서 계산한다', () => {
    expect(variantShare()).toBeCloseTo(1 / 4, 10);
    expect(variantShare({ variant: 1, normal: 2 })).toBeCloseTo(1 / 3, 10);
    expect(namedEncounterShare('sea')).toBeCloseTo(1 / 1000, 10);
  });
});

describe('세이브 v10 — 기운 수량을 10분의 1 단위로 옮기는 이관', () => {
  const mig = (raw: unknown) => migrate(raw);
  const E = ['energy-common', 'energy-rare', 'energy-epic', 'energy-legendary'];

  it('v9 → v10: 기운 키의 수량에만 10을 곱하고 다른 키는 그대로 둔다', () => {
    const st = mig({ v: 9, items: { 'energy-common': 7, 'energy-legendary': 1, 'cook-lunch-bite': 3, 'mat-x': 5, 'future-item': 4 } });
    expect(st.v).toBe(10);
    expect(st.items).toEqual({
      'energy-common': 70, 'energy-legendary': 10, 'cook-lunch-bite': 3, 'mat-x': 5, 'future-item': 4,
    });
  });

  it('기운이 없는 저장은 아이템이 그대로이고 버전만 오른다', () => {
    const st = mig({ v: 9, items: { 'cook-lunch-bite': 2 } });
    expect(st.v).toBe(10);
    expect(st.items).toEqual({ 'cook-lunch-bite': 2 });
  });

  it('기운이 0인 행은 접힌 채로 남고 곱해도 0이다', () => {
    expect(mig({ v: 9, items: { 'energy-common': 0, 'energy-rare': 2 } }).items).toEqual({ 'energy-rare': 20 });
  });

  it('화면 단위 상한 1,000,000은 저장 단위 10,000,000으로 유지되고 넘으면 행이 버려진다', () => {
    const st = mig({ v: 9, items: { 'energy-common': 1_000_000, 'energy-rare': 1_000_001, 'cook-lunch-bite': 1_000_000 } });
    expect(st.items).toEqual({ 'energy-common': 10_000_000, 'cook-lunch-bite': 1_000_000 });
    expect(mig({ v: 10, items: { 'energy-common': 10_000_000, 'energy-rare': 10_000_001, 'cook-lunch-bite': 1_000_001 } }).items)
      .toEqual({ 'energy-common': 10_000_000 });
  });

  it('깨진 수량(비정수, 음수, 문자열)은 곱하지 않고 위생 처리에서 버려진다', () => {
    const st = mig({ v: 9, items: { 'energy-common': 1.5, 'energy-rare': -2, 'energy-epic': '3', 'energy-legendary': 4 } });
    expect(st.items).toEqual({ 'energy-legendary': 40 });
  });

  it('items가 객체가 아니어도 빈 맵으로 접힌다', () => {
    expect(mig({ v: 9, items: 'x' }).items).toEqual({});
    expect(mig({ v: 9 }).items).toEqual({});
  });

  it('9 미만 버전에서 한 번에 올라와도 기운은 한 번만 10배가 된다', () => {
    for (const v of [1, 4, 7, 8]) {
      const st = mig({ v, items: { 'energy-common': 3, 'cook-lunch-bite': 1 } });
      expect(st.items, `v${v}`).toEqual({ 'energy-common': 30, 'cook-lunch-bite': 1 });
    }
  });

  it('이미 v10인 저장은 변화가 없고 다시 migrate해도 같다 (멱등)', () => {
    const raw = { ...newState(), items: { 'energy-common': 15, 'cook-lunch-bite': 2 } };
    const once = mig(JSON.parse(JSON.stringify(raw)));
    expect(once.items).toEqual({ 'energy-common': 15, 'cook-lunch-bite': 2 });
    expect(mig(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });

  it('저장 버전이 미래 값이면 기운을 건드리지 않는다', () => {
    const st = mig({ v: 99, items: { 'energy-common': 3 } });
    expect(st.items).toEqual({ 'energy-common': 3 });
  });

  it('이관 전후에 화면 단위로 본 기운 수가 같다', () => {
    const before = { 'energy-common': 600, 'energy-rare': 20, 'energy-epic': 4, 'energy-legendary': 1 };
    const st = mig({ v: 9, items: before });
    for (const id of E) expect(st.items[id] / ENERGY_UNIT).toBe(before[id as keyof typeof before]);
  });
});

describe('토글식 자동 잠금 — 스키마·위생·추적·판정', () => {
  it('newState 기본값은 꺼짐(false)과 빈 추적 맵({})이며 v: 10을 유지한다', () => {
    const st = newState();
    expect(st.v).toBe(10);
    expect(st.autoLockOnCatch).toBe(false);
    expect(st.autoLockedIds).toEqual({});
  });

  it('migrate — 누락·깨진 autoLockOnCatch와 autoLockedIds를 위생 처리하고 유효 값은 보존한다', () => {
    const missing = migrate({ v: 10 });
    expect(missing.v).toBe(10);
    expect(missing.autoLockOnCatch).toBe(false);
    expect(missing.autoLockedIds).toEqual({});

    const broken = migrate({
      v: 10,
      autoLockOnCatch: 'yes',
      autoLockedIds: { 'carp|normal': 'u1', 'bad|empty': '', 'bad|num': 123, '': 'u2' },
    });
    expect(broken.autoLockOnCatch).toBe(false);
    expect(broken.autoLockedIds).toEqual({ 'carp|normal': 'u1' });

    // 가방이 빈 채로(fastCatch 경로) migrate해도 autoLockedIds를 보존한다
    const valid = migrate({
      v: 10,
      bag: [],
      autoLockOnCatch: true,
      autoLockedIds: { 'carp|normal': 'u1', 'carp|variant': 'u2' },
    });
    expect(valid.autoLockOnCatch).toBe(true);
    expect(valid.autoLockedIds).toEqual({ 'carp|normal': 'u1', 'carp|variant': 'u2' });
  });

  it('migrate — eventReturn은 실제 있는 장소만 보존하고 이벤트 구역·손상 값은 null로 읽는다', () => {
    expect(migrate({ v: 10, eventReturn: { kind: 'region', id: 'world' } }).eventReturn)
      .toEqual({ kind: 'region', id: 'world' });
    expect(migrate({ v: 10, eventReturn: { kind: 'base', id: 'manila' } }).eventReturn)
      .toEqual({ kind: 'base', id: 'manila' });
    expect(migrate({ v: 10, eventReturn: { kind: 'region', id: 'championship' } }).eventReturn).toBeNull();
    expect(migrate({ v: 10, eventReturn: { kind: 'region', id: 'ocean' } }).eventReturn).toBeNull();
    expect(migrate({ v: 10, eventReturn: 'x' }).eventReturn).toBeNull();
    expect(migrate({ v: 10 }).eventReturn).toBeNull();
  });

  it('applyAutoLock — 어종×폼별 최대 개체를 autoLockedIds에 기록한다(기존 맵 교체, 멱등)', () => {
    const oldTop = { ...mk('crucian', 'normal', 30), locked: true };
    const newTop = mk('crucian', 'normal', 45);
    const variant = mk('crucian', 'variant', 12);
    const state = {
      ...newState(),
      bag: [oldTop, newTop, variant],
      autoLockedIds: { 'stale|normal': 'ghost-uid', [autoLockKey('crucian', 'normal')]: oldTop.uid },
    };
    const once = applyAutoLock(state);
    expect(once.autoLockedIds).toEqual({
      [autoLockKey('crucian', 'normal')]: newTop.uid,
      [autoLockKey('crucian', 'variant')]: variant.uid,
    });
    expect(applyAutoLock(once)).toEqual(once);
  });

  it('setLocked — 잠금 걸기(수동 승격)·풀기 모두 autoLockedIds에서 해당 uid를 제거한다', () => {
    const a = { ...mk('carp', 'normal', 40), locked: true };
    const b = { ...mk('crucian', 'normal', 20), locked: true };
    const base = {
      ...newState(),
      bag: [a, b],
      autoLockedIds: {
        [autoLockKey('carp', 'normal')]: a.uid,
        [autoLockKey('crucian', 'normal')]: b.uid,
      },
    };
    const promoted = setLocked(base, [a.uid], true);
    expect(promoted.bag.find(i => i.uid === a.uid)?.locked).toBe(true);
    expect(promoted.autoLockedIds).toEqual({ [autoLockKey('crucian', 'normal')]: b.uid });

    const unlocked = setLocked(promoted, [b.uid], false);
    expect(unlocked.bag.find(i => i.uid === b.uid)?.locked).toBe(false);
    expect(unlocked.autoLockedIds).toEqual({});
  });

  it('sellSelected·release·moveExhibit — 가방에서 빠진 개체는 autoLockedIds에서 정리한다', () => {
    const a = mk('carp', 'normal', 30);
    const b = mk('crucian', 'normal', 20);
    const c = { ...mk('minnow', 'normal', 10), locked: true };
    const base = {
      ...newState(),
      bag: [a, b, c],
      autoLockedIds: {
        [autoLockKey('carp', 'normal')]: a.uid,
        [autoLockKey('crucian', 'normal')]: b.uid,
        [autoLockKey('minnow', 'normal')]: c.uid,
      },
    };
    const sold = sellSelected(base, [a.uid]);
    expect(sold.autoLockedIds).not.toHaveProperty(autoLockKey('carp', 'normal'));
    const released = release(sold, [b.uid]);
    expect(released.autoLockedIds).not.toHaveProperty(autoLockKey('crucian', 'normal'));
    const exhibited = moveExhibit(released, c.uid, 0);
    expect(exhibited.autoLockedIds).toEqual({});
  });

  it('applyCatchAutoLock — 꺼짐이면 잠그지 않고, 켜짐이면 첫 잠금·자동 교체·수동 보호·폼 분리 규칙을 따른다', () => {
    const incoming = mk('crucian', 'normal', 25);
    // 꺼짐: 무변경
    const offRes = applyCatchAutoLock(newState(), incoming);
    expect(offRes.inst.locked).toBe(false);
    expect(offRes.unlockedPrev).toBeNull();
    expect(offRes.state.autoLockedIds).toEqual({});

    // 켜짐, 기존 잠김 없음: 자동 잠금
    const onEmpty = { ...newState(), autoLockOnCatch: true };
    const first = applyCatchAutoLock(onEmpty, incoming);
    expect(first.inst.locked).toBe(true);
    expect(first.unlockedPrev).toBeNull();
    expect(first.state.autoLockedIds).toEqual({ [autoLockKey('crucian', 'normal')]: incoming.uid });

    // 동률·작은 개체는 교체하지 않는다
    const withFirst = { ...first.state, bag: [first.inst] };
    for (const sz of [20, 25]) {
      const small = applyCatchAutoLock(withFirst, mk('crucian', 'normal', sz));
      expect(small.inst.locked).toBe(false);
      expect(small.unlockedPrev).toBeNull();
      expect(small.state.bag[0].locked).toBe(true);
    }

    // 더 큰 개체: 새 개체 잠금 + 기존 자동 잠금만 해제
    const bigger = mk('crucian', 'normal', 30);
    const replaced = applyCatchAutoLock(withFirst, bigger);
    expect(replaced.inst.locked).toBe(true);
    expect(replaced.unlockedPrev?.uid).toBe(incoming.uid);
    expect(replaced.unlockedPrev?.locked).toBe(false);
    expect(replaced.state.bag[0].locked).toBe(false);
    expect(replaced.state.autoLockedIds).toEqual({ [autoLockKey('crucian', 'normal')]: bigger.uid });

    // 다른 폼(변이)은 독립 추적
    const variant = mk('crucian', 'variant', 5);
    const withBigger = { ...replaced.state, bag: [replaced.inst] };
    const varRes = applyCatchAutoLock(withBigger, variant);
    expect(varRes.inst.locked).toBe(true);
    expect(varRes.unlockedPrev).toBeNull();
    expect(varRes.state.autoLockedIds).toEqual({
      [autoLockKey('crucian', 'normal')]: bigger.uid,
      [autoLockKey('crucian', 'variant')]: variant.uid,
    });
  });

  it('applyCatchAutoLock — 수동 잠금 개체는 보호하고, 수동+자동 공존 시 전체 잠김 최대 크기 기준으로 판정한다', () => {
    const manual = { ...mk('carp', 'normal', 50), locked: true };
    const auto = { ...mk('carp', 'normal', 30), locked: true };
    const state = {
      ...newState(),
      autoLockOnCatch: true,
      bag: [manual, auto],
      autoLockedIds: { [autoLockKey('carp', 'normal')]: auto.uid },
    };
    // 40cm는 자동 잠금(30)보다 크지만 수동 잠금(50)보다 작아 잠그지 않는다
    const mid = applyCatchAutoLock(state, mk('carp', 'normal', 40));
    expect(mid.inst.locked).toBe(false);
    expect(mid.unlockedPrev).toBeNull();
    expect(mid.state.bag.map(i => i.locked)).toEqual([true, true]);

    // 60cm는 전체 잠김 최대(50)보다 크므로 새로 잠그고 기존 자동 잠금(30)만 푼다 — 수동(50)은 유지
    const huge = mk('carp', 'normal', 60);
    const top = applyCatchAutoLock(state, huge);
    expect(top.inst.locked).toBe(true);
    expect(top.unlockedPrev?.uid).toBe(auto.uid);
    expect(top.state.bag.find(i => i.uid === manual.uid)?.locked).toBe(true);
    expect(top.state.bag.find(i => i.uid === auto.uid)?.locked).toBe(false);
    expect(top.state.autoLockedIds).toEqual({ [autoLockKey('carp', 'normal')]: huge.uid });
  });

  it('decideCatchAutoLock — 크기 미상(null) 잠김 개체는 최소(-1)로 취급한다', () => {
    const unsized = { ...mk('carp', 'normal', null), locked: true };
    const incoming = mk('carp', 'normal', 10);
    const dec = decideCatchAutoLock(true, { [autoLockKey('carp', 'normal')]: unsized.uid }, incoming, -1, unsized);
    expect(dec.inst.locked).toBe(true);
    expect(dec.unlockedPrev?.uid).toBe(unsized.uid);
    expect(dec.unlockedPrev?.locked).toBe(false);
  });
});

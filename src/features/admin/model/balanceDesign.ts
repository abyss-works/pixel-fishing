// 관리자 밸런스 설계 계산 — 해역 진입 레벨·강화비·첫 강화 시간 h·배 가격을 바꿀 때
// 해역 EV, 전환 시간, 역전 판정이 어떻게 바뀌는지 계산한다. DOM과 저장에 기대지 않는 순수 함수다.
// 게임 데이터는 밸런스 설계 데이터 모듈에서 직접 받고, 측정값(해역별 방치 이득)은 입력으로 받는다.
import type { BalanceDesignGameData, BalanceDesignSpot } from './balanceDesignData.js';

export interface DesignRod {
  curve: 'exp' | 'game';
  start: number;
  g: number;
  game: { base: number; growth: number; from?: number; exp?: number };
  power1: number;
  perLevel: number;
  a: number;
}

export interface DesignSpot {
  uid: string;
  pid?: string;
  name: string;
  level: number;
  hMin: number | null;
  newBoat?: boolean;
  boatPrice?: number;
  boatGold?: number;
  boatRatio?: number;
}

export interface DesignRegion {
  name: string;
  type: 'normal' | 'special';
  boatGold?: number;
  boatPrice?: number;
  boatRatio?: number;
  spots: DesignSpot[];
}

export interface DesignTable {
  steps: number[];
  after: number;
}

export interface DesignWithin {
  mode: 'table' | 'rate';
  full: DesignTable;
  biteOnly: DesignTable;
}

export interface DesignIdle {
  steps: number[];
  perSpot: boolean;
}

export interface DesignBoatConfig {
  mode: 'ratio' | 'fixed';
  ratio: number;
  inRegion: { on: boolean; ratio: number };
}

export interface DesignPlan {
  name?: string;
  rod: DesignRod;
  regions: DesignRegion[];
  h: {
    useFormula: boolean;
    factors: Record<'normalEntry' | 'normalIn' | 'specialEntry' | 'specialIn', number>;
    scale: number;
    h0Min: number;
    solveH0: boolean;
  };
  anchor: { on: boolean; uid: string; ev: number };
  boat: DesignBoatConfig;
  tolerance: number;
  idle: DesignIdle;
  within: DesignWithin;
}

export type DesignVerdict = 'none' | 'normal' | 'tolerated' | 'reversed';

export interface DesignRow {
  index: number;
  uid: string;
  pid: string | null;
  name: string;
  regionName: string;
  regionIndex: number;
  regionType: 'normal' | 'special';
  regionFirst: boolean;
  factorKind: string | null;
  level: number;
  power: number;
  gap: number | null;
  cost: number;
  h: number;
  hSource: 'direct' | 'formula' | 'chained' | 'missing';
  hRatio: number | null;
  hCap: number | null;
  hCapExceeded: boolean;
  capOut: number | null;
  ev: number;
  evGrowth: number | null;
  spanCost: number | null;
  upgradeHours: number | null;
  boat: number | null;
  boatInRegion: boolean;
  boatSource: string | null;
  boatRatio: number | null;
  boatHours: number | null;
  transHours: number | null;
  goldHours: number | null;
  fameWaitHours: number;
  arriveHours: number;
  cumHours: number | null;
  preEv: number | null;
  preEvNoBoost: number | null;
  mult: number | null;
  multNoBoost: number | null;
  gain: number | null;
  ratio: number | null;
  ratioNoBoost: number | null;
  verdict: DesignVerdict;
  verdictNoBoost: DesignVerdict;
}

export interface DesignWarning {
  kind: string;
  text: string;
  spot?: string;
}

export interface DesignResult {
  rows: DesignRow[];
  warnings: DesignWarning[];
  h0: number;
  h0Solved: boolean;
  totalHours: number;
}

export interface DesignInputs {
  gameData?: BalanceDesignGameData;
  idleGain?: Record<string, number[]>;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pct = (x: number): string => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;

/** 강화비 함수(level에서 level+1로 올리는 비용). 제품과 같이 반올림한다 */
export function designCostFn(rod: DesignRod): (level: number) => number {
  if (rod.curve === 'game') {
    const c = rod.game;
    return (lv) => {
      if (c.exp === undefined || c.exp === null || lv <= (c.from ?? 0)) return Math.round(c.base * Math.pow(c.growth, lv - 1));
      return Math.round(c.base * Math.pow(c.growth, (c.from ?? 0) - 1) * Math.pow(lv / (c.from ?? 0), c.exp));
    };
  }
  return (lv) => Math.round(rod.start * Math.pow(rod.g, lv - 1));
}

export function flattenRegions(plan: DesignPlan): { spot: DesignSpot; region: DesignRegion; regionIndex: number; first: boolean }[] {
  const out: { spot: DesignSpot; region: DesignRegion; regionIndex: number; first: boolean }[] = [];
  plan.regions.forEach((r, ri) => {
    r.spots.forEach((s, si) => out.push({ spot: s, region: r, regionIndex: ri, first: si === 0 }));
  });
  return out;
}

/** 방치 이득 표에서 레벨 차 d의 값. 표의 마지막 값이 하한(그 뒤로 같음)이다 */
export function designGainAt(table: number[] | null | undefined, d: number): number {
  if (!table || table.length === 0) return 1;
  return table[Math.min(Math.max(d, 0), table.length - 1)];
}

/** 수입 배수 표에서 k레벨 위의 값. 표 밖은 마지막 값에 레벨마다 after를 곱한다 */
export function designTableAt(t: DesignTable | null | undefined, k: number): number {
  if (!t || !t.steps || t.steps.length === 0) return 1;
  const last = t.steps.length - 1;
  if (k <= last) return t.steps[Math.max(k, 0)];
  return t.steps[last] * Math.pow(t.after, k - last);
}

function withinFns(plan: DesignPlan, idleTable: number[]): { full: (k: number) => number; noBoost: (k: number) => number } {
  if (plan.within.mode === 'table') {
    return {
      full: (k) => designTableAt(plan.within.full, k),
      noBoost: (k) => designTableAt(plan.within.biteOnly, k),
    };
  }
  const a = plan.rod.a;
  return {
    full: (k) => Math.pow(1 + a, k) * designGainAt(idleTable, k),
    noBoost: (k) => Math.pow(1 + a, k),
  };
}

/** 역전 판정: 비가 1 이하 정상, 1 + 허용폭 이하 허용, 그보다 크면 역전 */
export function judgeDesignReversal(ratio: number, tol: number): DesignVerdict {
  if (!Number.isFinite(ratio)) return 'none';
  if (ratio > 1 + tol) return 'reversed';
  return ratio > 1 ? 'tolerated' : 'normal';
}

/** 지역 안 새 배 해역의 기본값: 현재 게임에서 같은 지역 안인데 앞 해역보다 높은 배가 필요한 해역 */
export function gameInRegionBoat(gd: BalanceDesignGameData, pid: string): boolean {
  const i = gd.spots.findIndex((s) => s.pid === pid);
  if (i <= 0) return false;
  const a = gd.spots[i - 1], b = gd.spots[i];
  return a.zone === b.zone && b.boatTier > a.boatTier;
}

/** 해역이 지역 안 새 배를 요구하는가: 해역에 적은 값(newBoat)이 있으면 그 값, 없으면 게임 데이터 기본값 */
export function inRegionBoat(spot: DesignSpot, gameData: BalanceDesignGameData | undefined): boolean {
  if (typeof spot.newBoat === 'boolean') return spot.newBoat;
  return !!(gameData && spot.pid && gameInRegionBoat(gameData, spot.pid));
}

interface BoatPrice {
  price: number;
  source: string | null;
  ratio: number | null;
}

/**
 * 배 가격. 지역 진입 배는 지역(region), 지역 안 배는 해역(spot)에 적은 값을 본다.
 * 우선순위: 고정가 덮어쓰기(boatPrice) → 고정가 모드의 고정가(boatGold) → 구간 강화비 × (덮어쓴 비율 boatRatio 또는 전체 비율)
 */
function boatPriceOf(plan: DesignPlan, target: { spot: DesignSpot; region: DesignRegion }, span: number, inRegion: boolean): BoatPrice {
  const owner = inRegion ? target.spot : target.region;
  const B = plan.boat;
  if (num(owner.boatPrice) && owner.boatPrice >= 0) return { price: owner.boatPrice, source: 'override', ratio: null };
  if (B.mode === 'fixed') return { price: num(owner.boatGold) ? owner.boatGold : 0, source: 'fixed', ratio: null };
  const own = num(owner.boatRatio) && owner.boatRatio >= 0;
  const r = own ? (owner.boatRatio as number) : inRegion ? B.inRegion.ratio : B.ratio;
  return { price: span * r, source: own ? 'ratioOverride' : 'ratio', ratio: r };
}

/**
 * 안 하나의 해역별 EV, 전환 시간, 역전 판정을 계산한다.
 * 측정값은 입력으로 받는다: gameData(게임 데이터 직접 읽기), idleGain(해역별 방치 이득 표).
 */
export function computeDesign(plan: DesignPlan, inputs: DesignInputs = {}): DesignResult {
  const cost = designCostFn(plan.rod);
  const tol = plan.tolerance;
  const flat = flattenRegions(plan);
  const n = flat.length;
  const warnings: DesignWarning[] = [];
  const rows: DesignRow[] = [];
  if (n === 0) return { rows, warnings: [{ kind: 'input', text: '해역이 없습니다.' }], h0: 0, h0Solved: false, totalHours: 0 };

  // 1. 진입 레벨과 간격
  const levels = flat.map((f) => f.spot.level);
  for (let i = 0; i < n; i++) {
    if (!(Number.isInteger(levels[i]) && levels[i] >= 1)) warnings.push({ kind: 'input', text: `${flat[i].spot.name}: 진입 레벨은 1 이상의 정수여야 합니다.` });
    if (i > 0 && !(levels[i] > levels[i - 1])) warnings.push({ kind: 'input', text: `${flat[i].spot.name}: 진입 레벨이 앞 해역보다 커야 합니다(간격 1 이상).` });
  }

  // 2. 공식 h의 누적 배수(첫 해역 1). 해역 i의 h = 앞 해역 h × 배수 × scale
  const f = plan.h.factors, scale = plan.h.scale;
  const kinds: (string | null)[] = [], cum = [1];
  for (let i = 0; i < n; i++) {
    const kind = i === 0 ? null : `${flat[i].region.type === 'special' ? 'special' : 'normal'}${flat[i].first ? 'Entry' : 'In'}`;
    kinds.push(kind);
    if (i > 0) cum.push(cum[i - 1] * f[kind as keyof typeof f] * scale);
  }

  // 3. h0(첫 해역 h, 시간). 기준점에서 풀거나 입력값을 쓴다
  const anchor = plan.anchor;
  let anchorIdx = -1;
  if (anchor && anchor.on) {
    anchorIdx = flat.findIndex((x) => x.spot.uid === anchor.uid);
    if (anchorIdx < 0) warnings.push({ kind: 'anchor', text: '기준점 해역을 찾을 수 없습니다.' });
    else if (!(anchor.ev > 0)) {
      warnings.push({ kind: 'anchor', text: '기준점 EV는 0보다 커야 합니다.' });
      anchorIdx = -1;
    }
  }
  const isDirect = (j: number): boolean => {
    const v = flat[j].spot.hMin;
    return num(v) && v > 0;
  };
  let firstDirect = -1;
  for (let i = 0; i < n; i++) if (isDirect(i)) { firstDirect = i; break; }
  let h0: number;
  let h0Solved = false;
  if (plan.h.useFormula && anchorIdx >= 0 && plan.h.solveH0 && (firstDirect < 0 || firstDirect > anchorIdx)) {
    h0 = cost(levels[anchorIdx]) / anchor.ev / cum[anchorIdx];
    h0Solved = true;
  } else {
    h0 = plan.h.h0Min / 60;
    if (plan.h.useFormula && plan.h.solveH0) {
      if (!(anchor && anchor.on)) warnings.push({ kind: 'anchor', text: '기준점이 없어 h₀를 풀 수 없습니다. 입력한 h₀를 씁니다.' });
      else if (anchorIdx >= 0 && firstDirect >= 0 && firstDirect < anchorIdx) warnings.push({ kind: 'anchor', text: `기준점 앞 해역(${flat[firstDirect].spot.name})에 h 직접 입력이 있어 기준점 h가 h₀에 달려 있지 않습니다. 입력한 h₀를 씁니다.` });
    }
  }

  // 4. 해역별 h(시간). 직접 입력이 우선하고, 공식은 앞 해역의 실제 h에서 이어 간다.
  const hs: number[] = [], hSource: DesignRow['hSource'][] = [];
  for (let i = 0; i < n; i++) {
    if (isDirect(i)) {
      hs.push((flat[i].spot.hMin as number) / 60);
      hSource.push('direct');
    } else if (plan.h.useFormula) {
      if (i === 0) {
        hs.push(h0);
        hSource.push('formula');
      } else {
        hs.push(hs[i - 1] * f[kinds[i] as keyof typeof f] * scale);
        hSource.push(hSource[i - 1] === 'formula' || hSource[i - 1] === 'missing' ? hSource[i - 1] : 'chained');
      }
    } else {
      hs.push(NaN);
      hSource.push('missing');
      warnings.push({ kind: 'input', text: `${flat[i].spot.name}: 공식을 끈 상태에서 h 직접 입력이 없습니다.` });
    }
  }

  // 5. EV
  const evs = hs.map((h, j) => cost(levels[j]) / h);

  if (anchorIdx >= 0) {
    const err = evs[anchorIdx] / anchor.ev - 1;
    if (hSource[anchorIdx] !== 'formula') warnings.push({ kind: 'anchor', text: `기준점 해역(${flat[anchorIdx].spot.name})의 h가 ${hSource[anchorIdx] === 'direct' ? '직접 입력이어서' : '앞쪽 직접 입력에서 이어져'} 기준점 EV와 ${pct(err)} 차이 납니다.` });
    else if (!h0Solved) warnings.push({ kind: 'anchor', text: `h₀를 직접 정해 기준점 EV와 ${pct(err)} 차이 납니다(${flat[anchorIdx].spot.name}).` });
  }

  // 6. 구간, 전환 시간, 역전
  const inRegionOn = !!(plan.boat.inRegion && plan.boat.inRegion.on);
  let arrive = 0;
  for (let i = 0; i < n; i++) {
    const x = flat[i], L = levels[i], h = hs[i], ev = evs[i];
    const last = i === n - 1;
    const k = last ? null : levels[i + 1] - L;
    const row: DesignRow = {
      index: i, uid: x.spot.uid, pid: x.spot.pid || null, name: x.spot.name,
      regionName: x.region.name, regionIndex: x.regionIndex, regionType: x.region.type, regionFirst: x.first,
      factorKind: kinds[i],
      level: L, power: plan.rod.power1 + (L - 1) * plan.rod.perLevel, gap: k,
      cost: cost(L), h, hSource: hSource[i], hRatio: i > 0 ? h / hs[i - 1] : null,
      hCap: null, hCapExceeded: false, capOut: null,
      ev, evGrowth: i > 0 ? ev / evs[i - 1] - 1 : null,
      spanCost: null, upgradeHours: null, boat: null, boatInRegion: false, boatSource: null, boatRatio: null, boatHours: null, transHours: null, goldHours: null, fameWaitHours: 0,
      arriveHours: arrive, cumHours: null,
      preEv: null, preEvNoBoost: null, mult: null, multNoBoost: null, gain: null, ratio: null, ratioNoBoost: null,
      verdict: 'none', verdictNoBoost: 'none',
    };
    if (i > 0 && rows[i - 1].capOut !== null) {
      row.hCap = rows[i - 1].capOut;
      row.hCapExceeded = (row.hRatio as number) > (row.hCap as number);
    }
    const idleTable = plan.idle.perSpot && x.spot.pid && inputs.idleGain?.[x.spot.pid]
      ? inputs.idleGain[x.spot.pid] : plan.idle.steps;
    const wf = withinFns(plan, idleTable);
    if (!last && k !== null && k >= 1) {
      let span = 0, up = 0;
      for (let m = 1; m <= k; m++) {
        const c = cost(L + m - 1);
        span += c;
        up += h * (c / cost(L)) / wf.full(m - 1);
      }
      row.spanCost = span;
      row.upgradeHours = up;
      const nextFirst = flat[i + 1].first;
      const nextIn = !nextFirst && inRegionOn && inRegionBoat(flat[i + 1].spot, inputs.gameData);
      const bp = nextFirst || nextIn ? boatPriceOf(plan, flat[i + 1], span, nextIn) : { price: 0, source: null, ratio: null };
      const boat = bp.price;
      row.boat = nextFirst || nextIn ? boat : null;
      row.boatInRegion = nextIn;
      row.boatSource = bp.source;
      row.boatRatio = bp.ratio;
      row.boatHours = boat / ev;
      row.transHours = up + row.boatHours;
      row.goldHours = row.transHours;
      arrive += row.transHours;
      row.cumHours = arrive;

      // 역전 검사: 앞 해역을 다음 해역 진입 직전 레벨(L + k - 1)까지 올린 EV ÷ 다음 해역 진입 EV
      const d = k - 1;
      const growth = wf.noBoost(d);
      row.mult = wf.full(d);
      row.multNoBoost = growth;
      row.gain = (row.mult as number) / growth;
      row.preEvNoBoost = ev * growth;
      row.preEv = ev * (row.mult as number);
      const nextEv = cost(levels[i + 1]) / hs[i + 1];
      row.ratio = (row.preEv as number) / nextEv;
      row.ratioNoBoost = (row.preEvNoBoost as number) / nextEv;
      row.verdict = judgeDesignReversal(row.ratio as number, tol);
      row.verdictNoBoost = judgeDesignReversal(row.ratioNoBoost as number, tol);
      // 다음 해역 h ÷ 이 해역 h의 상한(방치 이득 제외 역전이 없는 한계) = 강화비 비 ÷ 방치 제외 배수(k-1)
      row.capOut = (cost(levels[i + 1]) / cost(L)) / growth;
    }
    rows.push(row);
  }

  rows.forEach((r, j) => {
    if (r.verdict === 'reversed') warnings.push({ kind: 'reversal', text: `${r.name} → ${rows[j + 1].name}: 역전(방치 포함 ${(r.ratio as number).toFixed(2)}배).` });
    else if (r.verdictNoBoost === 'reversed') warnings.push({ kind: 'reversal', text: `${r.name} → ${rows[j + 1].name}: 방치 이득 제외로도 역전(${(r.ratioNoBoost as number).toFixed(2)}배).` });
    if (r.hCapExceeded) warnings.push({ kind: 'cap', text: `${r.name}: h 배수 ${(r.hRatio as number).toFixed(2)}배가 상한 ${(r.hCap as number).toFixed(2)}배를 넘습니다.` });
  });

  return { rows, warnings, h0, h0Solved, totalHours: arrive };
}

export type { BalanceDesignGameData, BalanceDesignSpot };

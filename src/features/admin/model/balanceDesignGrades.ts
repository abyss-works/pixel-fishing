// 관리자 밸런스 설계 등급 가격 모델 — 해역 EV를 지키면서 등급별·어종별 가격을 정한다.
// 가격 모드(game, formula, share), 어종 가격 고정, 밤 어종 가격 규칙, 반올림, 가격 경고를 다룬다.
import type { BalanceDesignGameData } from './balanceDesignData.js';
import type { DesignPlan, DesignResult, DesignRow, DesignSpot, DesignRegion } from './balanceDesign.js';

export type GradeKey = 'common' | 'rare' | 'epic' | 'legendary';
export type GradeStep = 'rare' | 'epic' | 'legendary';
export type DesignStage = 'latest' | 'previous' | 'stable';

export const GRADES: readonly GradeKey[] = ['common', 'rare', 'epic', 'legendary'];
export const STEPS: readonly GradeStep[] = ['rare', 'epic', 'legendary'];
const STAGE_AHEAD_MIN = -3;
const STAGE_AHEAD_MAX = 3;
const PIN_TOLERANCE_MAX = 30;

export interface DesignGradeFish {
  id?: string;
  name: string;
  rarity: GradeKey;
  price: number;
  night?: boolean;
  weight?: number;
}

export interface DesignGradeSpot extends DesignSpot {
  fish?: DesignGradeFish[];
  fishPrice?: Record<string, number>;
}

export interface DesignGradeRegion extends DesignRegion {
  gradeM?: Partial<Record<GradeStep, number>>;
  shareTarget?: Partial<Record<GradeKey, number>>;
  spots: DesignGradeSpot[];
}

export interface DesignGradeCoef {
  m0: number;
  s: number;
}

export interface DesignStageState {
  ahead: number;
  basis: 'now' | 'ahead';
}

export interface DesignGrades {
  mode: 'game' | 'formula' | 'share';
  nBy: 'spot' | 'region';
  specialSame: boolean;
  coef: Record<'normal' | 'special', Record<GradeStep, DesignGradeCoef>>;
  night: Record<GradeStep, number>;
  share: Record<'start' | 'end', Record<GradeKey, number>>;
  pinTolerance: number;
  stageState: DesignStageState;
  nightRule: { on: boolean; all: number; rare: number | null; epic: number | null; legendary: number | null };
  round: { on: boolean; sig: number };
}

export interface DesignGradePlan extends DesignPlan {
  regions: DesignGradeRegion[];
  grades?: Partial<DesignGrades>;
}

export interface DesignGradeInputShare {
  kind: 'share';
  target: Record<GradeKey, number>;
  overridden: Record<GradeKey, boolean>;
  sum: number;
}

export interface DesignGradeInputFormula {
  kind: 'formula';
  m: Record<GradeStep, number>;
  overridden: Record<GradeStep, boolean>;
  n: number;
}

export type DesignGradeInput = DesignGradeInputShare | DesignGradeInputFormula;

export interface DesignPinInfo {
  count: number;
  share: number;
  rest: number;
  unsolved: boolean;
  allPinned: boolean;
  evRatio: number;
  tolerance: number;
  withinTolerance: boolean;
}

export interface DesignNightRule {
  ruled: ({ mult: number; ref: number[] } | null)[];
  missing: number[];
}

export interface DesignGradeRow {
  uid: string;
  pid: string | null;
  name: string;
  regionName: string;
  regionType: 'normal' | 'special';
  regionIndex: number;
  source: 'game' | 'custom' | 'template';
  templatePid: string | null;
  stage: DesignStage | 'override';
  weights: Record<GradeKey, number>;
  stageShift: number;
  unreleased: boolean;
  other: {
    shift: number;
    stage: DesignStage | 'override';
    weights: Record<GradeKey, number>;
    unreleased: boolean;
    probs: number[];
    prob: Record<GradeKey, number>;
    ev: number;
    evRatio: number;
    famePerHour: number;
  };
  mode: DesignGrades['mode'];
  input: DesignGradeInput | null;
  m: Record<GradeStep, number> | null;
  ev: number;
  catchesPerHour: number;
  catchesPerHour4: number;
  perCatch: number;
  scale: number | null;
  prices: number[];
  basePrices: number[];
  pinned: (number | null)[];
  pin: DesignPinInfo;
  fish: DesignGradeFish[];
  probs: number[];
  dayPrice: Record<GradeKey, number | null>;
  nightPrice: Record<GradeKey, number | null>;
  steps: Record<GradeKey, { ratio: number; from: GradeKey } | null>;
  nightRatio: Record<GradeKey, number | null>;
  legendOverCommon: number | null;
  share: Record<GradeKey, number>;
  prob: Record<GradeKey, number>;
  prob4: Record<GradeKey, number>;
  perHour: Record<GradeKey, number>;
  perHour4: Record<GradeKey, number>;
  energyPerHour: Record<GradeKey, number>;
  famePerHour: number;
  famePerHour4: number;
  evCheck: number;
  currentDayPrice: Record<GradeKey, number | null> | null;
  rules: {
    night: DesignNightRule | null;
    round: { sig: number } | null;
    rawPrices: number[];
    rawEvCheck: number;
    roundDiff: number;
  };
  currentLegendOverCommon: number | null;
}

export interface DesignGradeWarning {
  kind: string;
  text: string;
  spot?: string;
  grade?: GradeKey;
  night?: boolean;
  fish?: string[];
  ref?: string;
  refFish?: string;
}

export interface DesignGradeTableResult {
  rows: DesignGradeRow[];
  warnings: DesignGradeWarning[];
}

export const DEFAULT_GRADES: DesignGrades = {
  mode: 'game',
  nBy: 'spot',
  specialSame: true,
  coef: {
    normal: {
      rare: { m0: 15.9, s: 1.18 },
      epic: { m0: 4.2, s: 1.02 },
      legendary: { m0: 3.5, s: 1.05 },
    },
    special: {
      rare: { m0: 15.9, s: 1.18 },
      epic: { m0: 4.2, s: 1.02 },
      legendary: { m0: 3.5, s: 1.05 },
    },
  },
  night: { rare: 1.9, epic: 1.7, legendary: 1.7 },
  share: {
    start: { common: 70, rare: 11, epic: 10, legendary: 9 },
    end: { common: 6, rare: 44, epic: 35, legendary: 15 },
  },
  pinTolerance: 10,
  stageState: { ahead: 0, basis: 'now' },
  nightRule: { on: false, all: 2, rare: null, epic: null, legendary: null },
  round: { on: false, sig: 2 },
};

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 등급 단계 프리셋: 가장 뒤 지역에서 몇 지역 앞인가(0 최신, 1 한 단계 이전, 2 이상 안정화) */
export function stageOf(regionIndex: number, regionCount: number, shift: number): DesignStage {
  const behind = regionCount - 1 - regionIndex + shift;
  return behind <= 0 ? 'latest' : behind === 1 ? 'previous' : 'stable';
}

/** 그 상태에서 아직 나오지 않은 지역인가 */
export function unreleasedAt(regionIndex: number, regionCount: number, shift: number): boolean {
  return regionCount - 1 - regionIndex + shift < 0;
}

export function normalizeStageState(s?: Partial<DesignStageState> | null): DesignStageState {
  const out: DesignStageState = { ahead: 0, basis: 'now' };
  if (!s || typeof s !== 'object') return out;
  if (num(s.ahead)) out.ahead = Math.min(STAGE_AHEAD_MAX, Math.max(STAGE_AHEAD_MIN, Math.round(s.ahead)));
  if (s.basis === 'ahead') out.basis = 'ahead';
  return out;
}

export function stageShifts(s: DesignStageState, regionCount: number): { ahead: number; design: number; other: number } {
  const ahead = Math.max(s.ahead, -(Math.max(regionCount, 1) - 1));
  return s.basis === 'ahead' ? { ahead, design: ahead, other: 0 } : { ahead, design: 0, other: ahead };
}

export function stageStateName(shift: number): string {
  if (!shift) return '지금';
  return shift > 0 ? `지역 ${shift}개가 더 나온 뒤` : `뒤 지역 ${-shift}개가 나오기 전`;
}

function fillCommon(gd: BalanceDesignGameData, p: Partial<Record<GradeStep, number>>): Record<GradeKey, number> {
  const rare = p.rare ?? 0, epic = p.epic ?? 0, legendary = p.legendary ?? 0;
  return { common: gd.rarityTotal - rare - epic - legendary, rare, epic, legendary };
}

export function biteRange(gd: BalanceDesignGameData, level: number): { min: number; max: number } {
  const r = gd.rod;
  return {
    min: r.biteMin * Math.pow(r.biteDecay, Math.floor((level - 1) / 2)),
    max: r.biteMax * Math.pow(r.biteDecay, Math.ceil((level - 1) / 2)),
  };
}

/** 방치 시간당 캐치 수 = 3600 ÷ (입질 평균 대기 + 바 시간 + 획득 연출) */
export function catchesPerHour(gd: BalanceDesignGameData, level: number): number {
  const b = biteRange(gd, level);
  return 3600 / ((b.min + b.max) / 2 + gd.rod.sweep + gd.catchSec);
}

export function idleBoost(gd: BalanceDesignGameData, d: number): number {
  const t = gd.idleBoost;
  return t[Math.min(Math.max(d, 0), t.length - 1)];
}

function fishWeight(gd: BalanceDesignGameData, f: DesignGradeFish, nightDepth?: number): number {
  if (num(f.weight)) return f.weight;
  if (!f.night) return 1;
  return gd.nightFishWeight * (num(nightDepth) ? nightDepth : 1);
}

const NIGHT_DEPTH_WEIGHTS: readonly [number, number][] = (() => {
  const half = 24, steps = 48;
  const counts: Record<string, number> = {};
  for (let k = 0; k < steps; k++) {
    const d = (k <= half ? k : steps - k) / half;
    counts[d] = (counts[d] ?? 0) + 1;
  }
  return Object.keys(counts).map((d) => [Number(d), counts[d] / steps] as [number, number]);
})();

/** 어종별 출현 확률(낮밤 혼합) */
export function fishProbs(
  gd: BalanceDesignGameData,
  fish: readonly DesignGradeFish[],
  weights: Record<GradeKey, number>,
  commonMult: number,
): number[] {
  const p = fish.map(() => 0);
  const add = (night: boolean, depth: number, share: number): void => {
    if (share === 0) return;
    const idx: number[] = [];
    fish.forEach((f, i) => { if (night || !f.night) idx.push(i); });
    const fw: Record<string, number> = {};
    idx.forEach((i) => {
      const g = fish[i].rarity;
      fw[g] = (fw[g] ?? 0) + fishWeight(gd, fish[i], depth);
    });
    const gw: Record<string, number> = {};
    let total = 0;
    Object.keys(fw).forEach((g) => {
      if (!(fw[g] > 0)) return;
      gw[g] = weights[g as GradeKey] * (g === 'common' ? commonMult : 1);
      total += gw[g];
    });
    if (total <= 0) return;
    idx.forEach((i) => {
      const g = fish[i].rarity;
      if (!(fw[g] > 0)) return;
      p[i] += share * gw[g] / total * fishWeight(gd, fish[i], depth) / fw[g];
    });
  };
  add(false, 1, 1 - gd.nightShare);
  NIGHT_DEPTH_WEIGHTS.forEach(([d, share]) => add(true, d, gd.nightShare * share));
  return p;
}

export function gradeSum(
  fish: readonly DesignGradeFish[],
  values: readonly number[],
  pred?: (f: DesignGradeFish) => boolean,
): Record<GradeKey, number> {
  const out: Record<GradeKey, number> = { common: 0, rare: 0, epic: 0, legendary: 0 };
  fish.forEach((f, i) => {
    if (!pred || pred(f)) out[f.rarity] += values[i];
  });
  return out;
}

/** 등급별 평균 가격(어종 가중치로 평균). night가 true면 밤 어종만, false면 낮 어종만 */
export function gradePrices(
  gd: BalanceDesignGameData,
  fish: readonly DesignGradeFish[],
  prices: readonly number[],
  night: boolean,
): Record<GradeKey, number | null> {
  const out = { common: null, rare: null, epic: null, legendary: null } as Record<GradeKey, number | null>;
  GRADES.forEach((g) => {
    let w = 0, s = 0;
    fish.forEach((f, i) => {
      if (f.rarity === g && !!f.night === night) {
        const fw = fishWeight(gd, f);
        w += fw;
        s += fw * prices[i];
      }
    });
    out[g] = w > 0 ? s / w : null;
  });
  return out;
}

export function stepRatios(dayPrice: Record<GradeKey, number | null>): Record<GradeKey, { ratio: number; from: GradeKey } | null> {
  const out = { common: null, rare: null, epic: null, legendary: null } as Record<GradeKey, { ratio: number; from: GradeKey } | null>;
  let prev: GradeKey | null = null;
  GRADES.forEach((g) => {
    out[g] = null;
    if (dayPrice[g] === null) return;
    if (prev !== null) out[g] = { ratio: (dayPrice[g] as number) / (dayPrice[prev] as number), from: prev };
    prev = g;
  });
  return out;
}

export function normalizeGrades(g?: Partial<DesignGrades> | null): DesignGrades {
  const d: DesignGrades = JSON.parse(JSON.stringify(DEFAULT_GRADES)) as DesignGrades;
  if (!g || typeof g !== 'object') return d;
  const legacy = g as Record<string, unknown>;
  const pos = (v: unknown, dv: number): number => (num(v) && v > 0 ? v : dv);
  const nn = (v: unknown, dv: number): number => (num(v) && v >= 0 ? v : dv);
  d.mode = g.mode === 'formula' || g.mode === 'share' ? g.mode : 'game';
  d.nBy = g.nBy === 'region' ? 'region' : 'spot';
  d.specialSame = g.specialSame !== false;
  (['normal', 'special'] as const).forEach((t) => {
    const src = g.coef?.[t] as Record<string, Partial<DesignGradeCoef>> | undefined;
    const old = legacy[t] as { m0?: unknown; s?: unknown } | undefined;
    STEPS.forEach((k) => {
      const c = src?.[k] ?? (old && num(old.m0) ? old : null);
      if (c) d.coef[t][k] = { m0: pos(c.m0, d.coef[t][k].m0), s: pos(c.s, d.coef[t][k].s) };
    });
  });
  const night = legacy.night as Record<string, unknown> | undefined;
  if (night) STEPS.forEach((k) => { d.night[k] = pos(night[k], d.night[k]); });
  const share = legacy.share as Record<string, Record<string, unknown>> | undefined;
  if (share) (['start', 'end'] as const).forEach((e) => {
    if (share[e]) GRADES.forEach((k) => { d.share[e][k] = nn(share[e][k], d.share[e][k]); });
  });
  const rule = legacy.nightRule as Record<string, unknown> | undefined;
  if (rule && typeof rule === 'object') {
    d.nightRule.on = rule.on === true;
    d.nightRule.all = pos(rule.all, d.nightRule.all);
    STEPS.forEach((k) => { d.nightRule[k] = num(rule[k]) && (rule[k] as number) > 0 ? rule[k] as number : null; });
  }
  const round = legacy.round as Record<string, unknown> | undefined;
  if (round && typeof round === 'object') {
    d.round.on = round.on === true;
    d.round.sig = num(round.sig) && round.sig >= 1 && round.sig <= 6 ? Math.round(round.sig) : d.round.sig;
  }
  if (num(legacy.pinTolerance)) d.pinTolerance = Math.min(PIN_TOLERANCE_MAX, Math.max(0, legacy.pinTolerance));
  d.stageState = normalizeStageState(legacy.stageState as Partial<DesignStageState> | undefined);
  const extra = d as DesignGrades & Record<string, unknown>;
  Object.keys(g).forEach((k) => {
    if (!Object.prototype.hasOwnProperty.call(d, k) && (g as Record<string, unknown>)[k] !== undefined) extra[k] = JSON.parse(JSON.stringify((g as Record<string, unknown>)[k]));
  });
  return d;
}

function stepMOf(
  grades: DesignGrades,
  row: DesignRow,
  region: DesignGradeRegion,
): { n: number; m: Record<GradeStep, number>; overridden: Record<GradeStep, boolean> } {
  const c = grades.coef[row.regionType === 'special' && !grades.specialSame ? 'special' : 'normal'];
  const n = grades.nBy === 'region' ? row.regionIndex : row.index;
  const m = {} as Record<GradeStep, number>;
  const overridden = {} as Record<GradeStep, boolean>;
  STEPS.forEach((k) => {
    const o = region.gradeM && num(region.gradeM[k]) && (region.gradeM[k] as number) > 0 ? region.gradeM[k] as number : null;
    m[k] = o !== null ? o : c[k].m0 * Math.pow(c[k].s, n);
    overridden[k] = o !== null;
  });
  return { n, m, overridden };
}

function shareTargetOf(
  grades: DesignGrades,
  region: DesignGradeRegion,
  ri: number,
  R: number,
): { pct: Record<GradeKey, number>; overridden: Record<GradeKey, boolean>; sum: number } {
  const t = R > 1 ? ri / (R - 1) : 0;
  const pct = {} as Record<GradeKey, number>;
  const overridden = {} as Record<GradeKey, boolean>;
  let sum = 0;
  GRADES.forEach((k) => {
    const o = region.shareTarget && num(region.shareTarget[k]) && (region.shareTarget[k] as number) >= 0 ? region.shareTarget[k] as number : null;
    pct[k] = o !== null ? o : grades.share.start[k] + (grades.share.end[k] - grades.share.start[k]) * t;
    overridden[k] = o !== null;
    sum += pct[k];
  });
  return { pct, overridden, sum };
}

function spotData(
  gd: BalanceDesignGameData,
  row: DesignRow,
): { game: (BalanceDesignGameData['spots'][number]) | null; template: (BalanceDesignGameData['spots'][number]) | null } {
  const g = row.pid ? gd.spots.find((s) => s.pid === row.pid) ?? null : null;
  return g ? { game: g, template: null } : { game: null, template: gd.spots[gd.spots.length - 1] };
}

function findSpot(plan: DesignGradePlan, uid: string): DesignGradeSpot | null {
  for (const region of plan.regions) {
    const s = region.spots.find((x) => x.uid === uid);
    if (s) return s;
  }
  return null;
}

function autoPriceFish(fish: DesignGradeFish[], borrowFish: readonly DesignGradeFish[] | null): DesignGradeFish[] {
  if (!borrowFish) return fish;
  if (!fish.some((f) => !num(f.price))) return fish;
  return fish.map((f) => {
    if (num(f.price)) return f;
    let sum = 0, cnt = 0;
    borrowFish.forEach((b) => {
      if (b.rarity === f.rarity && !!b.night === !!f.night && num(b.price)) { sum += b.price; cnt += 1; }
    });
    if (!cnt) return f;
    return { ...f, price: sum / cnt };
  });
}

function fishPinOf(fish: readonly DesignGradeFish[], spot: DesignGradeSpot | null): { price: (number | null)[]; count: number } {
  const src = spot && spot.fishPrice && typeof spot.fishPrice === 'object' ? spot.fishPrice : null;
  const out: { price: (number | null)[]; count: number } = { price: fish.map(() => null), count: 0 };
  if (!src) return out;
  fish.forEach((f, i) => {
    const v = f.id !== undefined ? src[f.id] : undefined;
    if (num(v) && v >= 0) { out.price[i] = v; out.count += 1; }
  });
  return out;
}

export function pinDisplayOf(grade: DesignGradeRow, i: number): number {
  const pinned = grade.pinned[i];
  if (pinned !== null && pinned !== undefined) return pinned;
  if (grade.source === 'game' && grade.fish[i] && num(grade.fish[i].price)) return grade.fish[i].price;
  return grade.basePrices[i];
}

export function nightRuleMult(grades: DesignGrades, g: GradeStep): number {
  const v = grades.nightRule[g];
  return num(v) && v > 0 ? v : grades.nightRule.all;
}

function nightRuleOf(grades: DesignGrades, fish: readonly DesignGradeFish[], pin: { price: (number | null)[] }): DesignNightRule {
  const ruled: ({ mult: number; ref: number[] } | null)[] = fish.map(() => null);
  const missing: number[] = [];
  fish.forEach((f, i) => {
    if (!f.night || f.rarity === 'common' || pin.price[i] !== null) return;
    const ref: number[] = [];
    fish.forEach((d, j) => { if (!d.night && d.rarity === f.rarity) ref.push(j); });
    if (ref.length) ruled[i] = { mult: nightRuleMult(grades, f.rarity as GradeStep), ref };
    else missing.push(i);
  });
  return { ruled, missing };
}

interface NightRuleSolution {
  factor: number | null;
  prices: number[];
  unsolved: boolean;
  noFree: boolean;
  evShare: number;
  floorShare: number;
}

function solveWithNightRule(
  fish: readonly DesignGradeFish[],
  p0: readonly number[],
  base: readonly number[],
  pin: { price: (number | null)[] },
  rule: DesignNightRule,
  perCatch: number,
): NightRuleSolution {
  const free = fish.map((_, i) => pin.price[i] === null && !rule.ruled[i]);
  let fixedEv = 0, freeEv = 0;
  fish.forEach((_, i) => {
    if (pin.price[i] !== null) fixedEv += p0[i] * (pin.price[i] as number);
    else if (free[i]) freeEv += p0[i] * base[i];
  });
  const terms: { w: number; pm: number; fb: number }[] = [];
  const termOf: (typeof terms[number] | null)[] = fish.map(() => null);
  fish.forEach((_, i) => {
    const r = rule.ruled[i];
    if (!r) return;
    let pm = -Infinity, fb = -Infinity;
    r.ref.forEach((j) => { if (pin.price[j] !== null) pm = Math.max(pm, pin.price[j] as number); else fb = Math.max(fb, base[j]); });
    const t = { w: p0[i] * r.mult, pm, fb };
    terms.push(t);
    termOf[i] = t;
  });
  const dayMax = (t: { pm: number; fb: number }, f: number): number => (t.fb > -Infinity ? Math.max(t.pm, f * t.fb) : t.pm);
  const evAt = (f: number): number => fixedEv + f * freeEv + terms.reduce((s, t) => s + t.w * dayMax(t, f), 0);
  const priceAt = (f: number | null): number[] => fish.map((_, i) => {
    if (pin.price[i] !== null) return pin.price[i] as number;
    if (free[i]) return f === null ? NaN : base[i] * f;
    const t = termOf[i] as { pm: number; fb: number };
    const mult = (rule.ruled[i] as { mult: number }).mult;
    if (f === null) return t.fb > -Infinity ? NaN : t.pm * mult;
    return mult * dayMax(t, f);
  });
  const slopeAny = freeEv > 0 || terms.some((t) => t.fb > 0);
  const floor = evAt(0);
  if (!slopeAny) return { factor: null, prices: priceAt(0), unsolved: false, noFree: true, evShare: floor / perCatch, floorShare: floor / perCatch };
  if (floor >= perCatch) return { factor: null, prices: priceAt(null), unsolved: true, noFree: false, evShare: NaN, floorShare: floor / perCatch };
  const bps = [0];
  terms.forEach((t) => { if (t.pm > 0 && t.fb > 0) bps.push(t.pm / t.fb); });
  bps.sort((a, b) => a - b);
  let f: number | null = null;
  for (let b = 0; b < bps.length && f === null; b++) {
    const lo = bps[b];
    const hi = b + 1 < bps.length ? bps[b + 1] : null;
    if (hi !== null && evAt(hi) < perCatch) continue;
    const mid = hi === null ? lo + 1 : (lo + hi) / 2;
    const slope = freeEv + terms.reduce((s, t) => s + (t.fb > 0 && mid * t.fb > t.pm ? t.w * t.fb : 0), 0);
    f = lo + (perCatch - evAt(lo)) / slope;
  }
  return { factor: f, prices: priceAt(f), unsolved: false, noFree: false, evShare: 1, floorShare: floor / perCatch };
}

export function roundUnit(x: number, sig: number): number {
  const e = Math.floor(Math.log10(x) + 1e-12) - sig + 1;
  return e <= 0 ? 1 : Math.pow(10, e);
}

export function roundSig(x: number, sig: number): number {
  if (!(x > 0)) return x;
  const u = roundUnit(x, sig);
  return Math.max(1, Math.round(x / u) * u);
}

function roundPrices(
  fish: readonly DesignGradeFish[],
  raw: readonly number[],
  pin: { price: (number | null)[] },
  rule: DesignNightRule | null,
  sig: number,
): number[] {
  const out = raw.map((x, i) => (pin.price[i] !== null ? (pin.price[i] as number) : rule && rule.ruled[i] ? null : roundSig(x, sig)));
  if (rule) fish.forEach((_, i) => {
    const r = rule.ruled[i];
    if (!r) return;
    const m = Math.max(...r.ref.map((j) => out[j] as number));
    out[i] = roundSig(r.mult * m, sig);
  });
  return out as number[];
}

export function gradeTable(plan: DesignGradePlan, res: DesignResult, gd: BalanceDesignGameData): DesignGradeTableResult {
  const grades = normalizeGrades(plan.grades);
  const R = plan.regions.length;
  const ss = stageShifts(grades.stageState, R);
  const warned: Record<string, boolean> = {};
  const warnings: DesignGradeWarning[] = [];
  const rows = res.rows.map((row): DesignGradeRow => {
    const region = plan.regions[row.regionIndex];
    const sd = spotData(gd, row);
    const planSpot = findSpot(plan, row.uid);
    const custom = !sd.game && planSpot && Array.isArray(planSpot.fish) ? { fish: planSpot.fish } : null;
    const src = sd.game ?? custom ?? sd.template;
    let fish: DesignGradeFish[] = src ? src.fish : [];
    if (!sd.game && sd.template) fish = autoPriceFish(fish, sd.template.fish);
    const stage = stageOf(row.regionIndex, R, ss.design);
    const override = sd.game && sd.game.rarityOverride ? sd.game.rarityOverride : null;
    const weights = fillCommon(gd, override ?? gd.rarityPresets[stage]);
    const cph0 = catchesPerHour(gd, row.level), cph4 = catchesPerHour(gd, row.level + 4);
    const p0 = fishProbs(gd, fish, weights, idleBoost(gd, 0));
    const p4 = fishProbs(gd, fish, weights, idleBoost(gd, 4));
    const perCatch = row.ev / (cph0 * gd.variantEv);
    const prob0 = gradeSum(fish, p0), prob4 = gradeSum(fish, p4);
    const nightRel = (f: DesignGradeFish): number => (f.night && f.rarity !== 'common' ? grades.night[f.rarity as GradeStep] : 1);
    let input: DesignGradeInput | null = null;
    let prices: number[];
    let k: number | null = null;
    if (grades.mode === 'share') {
      const st = shareTargetOf(grades, region, row.regionIndex, R);
      input = { kind: 'share', target: st.pct, overridden: st.overridden, sum: st.sum };
      if (Math.abs(st.sum - 100) > 1e-6 && !warned[`sum${row.regionIndex}`]) {
        warned[`sum${row.regionIndex}`] = true;
        warnings.push({ kind: 'share', text: `${row.regionName}: EV 몫 목표 합이 ${Math.round(st.sum * 100) / 100}%입니다. 합으로 나눠 맞춥니다.` });
      }
      const present = GRADES.filter((g) => prob0[g] > 0);
      const lost = GRADES.filter((g) => prob0[g] === 0 && st.pct[g] > 0);
      if (lost.length && !warned[`lost${row.uid}`]) {
        warned[`lost${row.uid}`] = true;
        warnings.push({ kind: 'share', text: `${row.name}: ${lost.map((g) => GRADE_KO[g]).join(', ')} 어종이 없어 그 목표 몫을 나머지 등급에 나눕니다.` });
      }
      const tot = present.reduce((s, g) => s + st.pct[g], 0);
      const denom = gradeSum(fish, p0.map((p, i) => p * nightRel(fish[i])));
      prices = fish.map((f) => (tot > 0 && denom[f.rarity] > 0 ? (st.pct[f.rarity] / tot) * perCatch * nightRel(f) / denom[f.rarity] : 0));
    } else {
      const sm = grades.mode === 'formula' ? stepMOf(grades, row, region) : null;
      if (sm) input = { kind: 'formula', m: sm.m, overridden: sm.overridden, n: sm.n };
      const rel = fish.map((f) => {
        if (!sm) return f.price;
        let r = 1;
        for (let j = 0; j < STEPS.length && GRADES.indexOf(STEPS[j]) <= GRADES.indexOf(f.rarity); j++) r *= sm.m[STEPS[j]];
        return r * nightRel(f);
      });
      const relEv = rel.reduce((s, r, i) => s + r * p0[i], 0);
      const factor = perCatch / relEv;
      k = factor;
      prices = rel.map((r) => r * factor);
    }
    const pin = fishPinOf(fish, findSpot(plan, row.uid));
    const basePrices = prices.slice();
    const pinInfo: DesignPinInfo = { count: pin.count, share: 0, rest: 1, unsolved: false, allPinned: false, evRatio: 1, tolerance: grades.pinTolerance, withinTolerance: true };
    const tolOk = (ratio: number): boolean => Math.abs(ratio - 1) <= grades.pinTolerance / 100 + 1e-12;
    const tolText = `, 수동 고정 EV 허용 폭 ±${grades.pinTolerance}%`;
    const rule = grades.nightRule.on ? nightRuleOf(grades, fish, pin) : null;
    if (rule && rule.ruled.some(Boolean)) {
      const sol = solveWithNightRule(fish, p0, basePrices, pin, rule, perCatch);
      let fixedPinEv = 0;
      fish.forEach((_, i) => { if (pin.price[i] !== null) fixedPinEv += p0[i] * (pin.price[i] as number); });
      pinInfo.share = fixedPinEv / perCatch;
      pinInfo.rest = 1 - pinInfo.share;
      pinInfo.allPinned = sol.noFree;
      pinInfo.unsolved = sol.unsolved;
      if (k !== null) k = sol.factor === null ? null : k * sol.factor;
      prices = sol.prices;
      pinInfo.evRatio = sol.unsolved ? NaN : sol.noFree ? sol.evShare : 1;
      pinInfo.withinTolerance = !sol.noFree || tolOk(sol.evShare);
      if (pinInfo.unsolved) warnings.push({ kind: 'fishPin', text: `${row.name}: 고정한 어종과 밤 어종 가격 규칙의 기대 가치가 해역 EV의 ${(sol.floorShare * 100).toFixed(1)}%라 남은 어종의 가격을 정할 수 없습니다.` });
      else if (!pinInfo.withinTolerance) warnings.push({ kind: 'fishPin', text: `${row.name}: 모든 어종이 고정이거나 고정한 낮 어종을 따르는 밤 어종이라 해역 EV를 맞출 어종이 없습니다(기대 가치가 해역 EV의 ${(sol.evShare * 100).toFixed(1)}%${tolText}).` });
    } else if (pin.count) {
      let fixedEv = 0, freeEv = 0;
      fish.forEach((_, i) => {
        if (pin.price[i] !== null) fixedEv += p0[i] * (pin.price[i] as number);
        else freeEv += p0[i] * basePrices[i];
      });
      const restEv = perCatch - fixedEv;
      pinInfo.share = fixedEv / perCatch;
      pinInfo.rest = restEv / perCatch;
      pinInfo.allPinned = pin.count === fish.length;
      pinInfo.unsolved = !pinInfo.allPinned && (restEv <= 0 || freeEv <= 0);
      const factor = pinInfo.unsolved || pinInfo.allPinned ? null : restEv / freeEv;
      if (k !== null) k = factor === null ? null : k * factor;
      prices = basePrices.map((x, i) => (pin.price[i] !== null ? (pin.price[i] as number) : factor === null ? NaN : x * factor));
      pinInfo.evRatio = pinInfo.unsolved ? NaN : pinInfo.allPinned ? pinInfo.share : 1;
      pinInfo.withinTolerance = !pinInfo.allPinned || tolOk(pinInfo.share);
      if (pinInfo.unsolved) warnings.push({ kind: 'fishPin', text: `${row.name}: 고정한 어종의 기대 가치가 해역 EV의 ${(pinInfo.share * 100).toFixed(1)}%라 남은 어종의 가격을 정할 수 없습니다.` });
      else if (!pinInfo.withinTolerance) warnings.push({ kind: 'fishPin', text: `${row.name}: 모든 어종을 고정해 해역 EV를 맞출 어종이 없습니다(고정한 기대 가치가 해역 EV의 ${(pinInfo.share * 100).toFixed(1)}%${tolText}).` });
    }
    if (row.hSource !== 'missing' && !pinInfo.unsolved && !sd.game) {
      if (fish.length === 0) warnings.push({ kind: 'fishAuto', spot: row.uid, text: `${row.name}: 어종이 없어 가격을 계산할 수 없습니다.` });
      else {
        const missingAuto = fish.filter((f, i) => pin.price[i] === null && !num(f.price));
        if (missingAuto.length) warnings.push({ kind: 'fishAuto', spot: row.uid, fish: missingAuto.map((f) => f.id ?? ''), text: `${row.name}: ${missingAuto.map((f) => f.name).join(', ')}의 자동값이 없어 가격을 계산할 수 없습니다(빌린 구성에 같은 등급, 낮밤 어종이 없음).` });
      }
    }
    const rawPrices = prices;
    if (grades.round.on) prices = roundPrices(fish, rawPrices, pin, rule, grades.round.sig);
    const rawEv = rawPrices.reduce((s, x, i) => s + x * p0[i], 0) * cph0 * gd.variantEv;
    const oStage = stageOf(row.regionIndex, R, ss.other);
    const oWeights = override ? weights : fillCommon(gd, gd.rarityPresets[oStage]);
    const po = ss.other === ss.design ? p0 : fishProbs(gd, fish, oWeights, idleBoost(gd, 0));
    const probO = gradeSum(fish, po);
    const evO = prices.reduce((s, x, i) => s + x * po[i], 0) * cph0 * gd.variantEv;
    const share = gradeSum(fish, prices.map((x, i) => x * p0[i] / perCatch));
    const day = gradePrices(gd, fish, prices, false), night = gradePrices(gd, fish, prices, true);
    const perHour0 = {} as Record<GradeKey, number>, perHour4 = {} as Record<GradeKey, number>;
    GRADES.forEach((g) => { perHour0[g] = cph0 * prob0[g]; perHour4[g] = cph4 * prob4[g]; });
    const fame = (prob: Record<GradeKey, number>, cph: number): number => cph * GRADES.reduce((s, g) => s + prob[g] * gd.fame[g], 0);
    const curDay = sd.game ? gradePrices(gd, fish, fish.map((f) => f.price), false) : null;
    return {
      uid: row.uid, pid: row.pid, name: row.name, regionName: row.regionName, regionType: row.regionType, regionIndex: row.regionIndex,
      source: sd.game ? 'game' : custom ? 'custom' : 'template', templatePid: sd.template ? sd.template.pid : null,
      stage: override ? 'override' : stage, weights, stageShift: ss.design, unreleased: unreleasedAt(row.regionIndex, R, ss.design),
      other: {
        shift: ss.other, stage: override ? 'override' : oStage, weights: oWeights, unreleased: unreleasedAt(row.regionIndex, R, ss.other),
        probs: po, prob: probO, ev: evO, evRatio: evO / row.ev, famePerHour: fame(probO, cph0),
      },
      mode: grades.mode, input, m: input && input.kind === 'formula' ? input.m : null,
      ev: row.ev, catchesPerHour: cph0, catchesPerHour4: cph4, perCatch, scale: k,
      prices, basePrices, pinned: pin.price, pin: pinInfo, fish, probs: p0,
      dayPrice: day, nightPrice: night, steps: stepRatios(day),
      nightRatio: (() => { const o = {} as Record<GradeKey, number | null>; GRADES.forEach((g) => { o[g] = day[g] && night[g] ? (night[g] as number) / (day[g] as number) : null; }); return o; })(),
      legendOverCommon: day.legendary && day.common ? day.legendary / day.common : null,
      share, prob: prob0, prob4, perHour: perHour0, perHour4,
      energyPerHour: (() => { const o = {} as Record<GradeKey, number>; GRADES.forEach((g) => { o[g] = perHour0[g] * gd.energyPerFish; }); return o; })(),
      famePerHour: fame(prob0, cph0), famePerHour4: fame(prob4, cph4),
      evCheck: prices.reduce((s, x, i) => s + x * p0[i], 0) * cph0 * gd.variantEv,
      currentDayPrice: curDay,
      rules: {
        night: rule ? { ruled: rule.ruled.map((x) => (x ? { mult: x.mult, ref: x.ref } : null)), missing: rule.missing } : null,
        round: grades.round.on ? { sig: grades.round.sig } : null,
        rawPrices, rawEvCheck: rawEv,
        roundDiff: grades.round.on ? prices.reduce((s, x, i) => s + x * p0[i], 0) * cph0 * gd.variantEv / rawEv - 1 : 0,
      },
      currentLegendOverCommon: curDay && curDay.legendary && curDay.common ? curDay.legendary / curDay.common : null,
    };
  });
  return { rows, warnings };
}

export const GRADE_KO: Record<GradeKey, string> = { common: '일반', rare: '희귀', epic: '영웅', legendary: '전설' };

export function gradePriceWarnings(rows: readonly DesignGradeRow[]): DesignGradeWarning[] {
  const out: DesignGradeWarning[] = [];
  const g = (x: number): string => Math.round(x).toLocaleString('ko-KR');
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    GRADES.forEach((k) => {
      const pa = a.dayPrice[k], pb = b.dayPrice[k];
      if (!(num(pa) && pa > 0 && num(pb) && pb > 0) || !(pb < pa)) return;
      const fmt = (x: number): string => (x >= 100 ? g(x) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
      out.push({ kind: 'gradePrice', grade: k, text: `${b.name} ${GRADE_KO[k]} 어종이 ${a.name}보다 쌉니다(등급 평균 기준, 낮 대표 가격 ${fmt(pb)} G, 앞 해역 ${fmt(pa)} G).` });
    });
  }
  return out;
}

export function fishFloorWarnings(rows: readonly DesignGradeRow[]): DesignGradeWarning[] {
  const out: DesignGradeWarning[] = [];
  const g = (x: number): string => Math.round(x).toLocaleString('ko-KR');
  const fmt = (x: number): string => (x >= 100 ? g(x) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
  STEPS.forEach((k) => {
    [false, true].forEach((night) => {
      let prev: { uid: string; name: string; list: { name: string; price: number; f: DesignGradeFish }[] } | null = null;
      rows.forEach((sp) => {
        const list = sp.fish
          .map((f, i) => ({ name: f.name, price: sp.prices[i], f }))
          .filter((x) => x.f.rarity === k && !!x.f.night === night && num(x.price));
        if (!list.length) return;
        if (prev) {
          const top = prev.list.reduce((m, x) => (x.price > m.price ? x : m));
          const low = list.filter((x) => x.price < top.price * (1 - 1e-12));
          if (low.length) out.push({
            kind: 'fishFloor', grade: k, night, spot: sp.uid, ref: prev.uid,
            fish: low.map((x) => x.f.id ?? ''), refFish: top.f.id ?? '',
            text: `${sp.name} ${GRADE_KO[k]} 어종(${night ? '밤' : '낮'})이 앞 해역 ${prev.name}의 같은 등급 어종보다 쌉니다(어종 가격 기준): ${low.map((x) => `${x.name} ${fmt(x.price)} G`).join(', ')}, 앞 해역 ${top.name} ${fmt(top.price)} G.`,
          });
        }
        prev = { uid: sp.uid, name: sp.name, list };
      });
    });
  });
  return out;
}

export interface DesignFit {
  night: Record<GradeStep, number | null>;
  all: Record<GradeStep, { m0: number; s: number; points: number } | null>;
  normal: Record<GradeStep, { m0: number; s: number; points: number } | null>;
  special: Record<GradeStep, { m0: number; s: number; points: number } | null>;
}

export function fitGrades(plan: DesignGradePlan, res: DesignResult, gd: BalanceDesignGameData): DesignFit {
  const nBy = normalizeGrades(plan.grades).nBy;
  const pts: Record<'all' | 'normal' | 'special', Record<GradeStep, [number, number][]>> = {
    all: { rare: [], epic: [], legendary: [] },
    normal: { rare: [], epic: [], legendary: [] },
    special: { rare: [], epic: [], legendary: [] },
  };
  const nightLog: Record<GradeStep, number[]> = { rare: [], epic: [], legendary: [] };
  res.rows.forEach((row) => {
    const g = row.pid ? gd.spots.find((s) => s.pid === row.pid) ?? null : null;
    if (!g) return;
    const prices = g.fish.map((f) => f.price);
    const day = gradePrices(gd, g.fish, prices, false), night = gradePrices(gd, g.fish, prices, true);
    const n = nBy === 'region' ? row.regionIndex : row.index;
    const type = row.regionType === 'special' ? 'special' : 'normal';
    STEPS.forEach((k, j) => {
      const lo = GRADES[j];
      if (day[k] && day[lo]) {
        const p: [number, number] = [n, Math.log((day[k] as number) / (day[lo] as number))];
        pts.all[k].push(p);
        pts[type][k].push(p);
      }
    });
    STEPS.forEach((k) => { if (night[k] && day[k]) nightLog[k].push(Math.log((night[k] as number) / (day[k] as number))); });
  });
  const fit = (xs: [number, number][]): { m0: number; s: number; points: number } | null => {
    if (xs.length === 0) return null;
    const mx = xs.reduce((s, p) => s + p[0], 0) / xs.length, my = xs.reduce((s, p) => s + p[1], 0) / xs.length;
    const sxx = xs.reduce((s, p) => s + (p[0] - mx) * (p[0] - mx), 0), sxy = xs.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
    const b = sxx > 0 ? sxy / sxx : 0, a = my - b * mx;
    return { m0: Math.exp(a), s: Math.exp(b), points: xs.length };
  };
  return {
    night: {
      rare: nightLog.rare.length ? Math.exp(nightLog.rare.reduce((s, x) => s + x, 0) / nightLog.rare.length) : null,
      epic: nightLog.epic.length ? Math.exp(nightLog.epic.reduce((s, x) => s + x, 0) / nightLog.epic.length) : null,
      legendary: nightLog.legendary.length ? Math.exp(nightLog.legendary.reduce((s, x) => s + x, 0) / nightLog.legendary.length) : null,
    },
    all: { rare: fit(pts.all.rare), epic: fit(pts.all.epic), legendary: fit(pts.all.legendary) },
    normal: { rare: fit(pts.normal.rare), epic: fit(pts.normal.epic), legendary: fit(pts.normal.legendary) },
    special: { rare: fit(pts.special.rare), epic: fit(pts.special.epic), legendary: fit(pts.special.legendary) },
  };
}

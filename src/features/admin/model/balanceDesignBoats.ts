// 관리자 밸런스 설계 배 게이트 모델 — 배 구매 지점, 가격, 명성 하한과 대기 시간을 계산한다.
import { flattenRegions, inRegionBoat } from './balanceDesign.js';
import type { DesignResult, DesignRow } from './balanceDesign.js';
import type { DesignGradePlan, DesignGradeRegion, DesignGradeSpot } from './balanceDesignGrades.js';
import type { BalanceDesignGameData } from './balanceDesignData.js';
import type { DesignWarning } from './balanceDesign.js';

export interface DesignBoatSettings {
  mode: 'ratio' | 'fixed';
  ratio: number;
  inRegion: { on: boolean; ratio: number };
  fameMode: 'current' | 'rule' | 'target';
  fameK: number;
  fameTarget: number;
  fameWarn: number;
  fameWait: boolean;
}

export interface DesignBoatSpot extends DesignGradeSpot {
  boatFame?: number;
  fameK?: number;
}

export interface DesignBoatRegion extends DesignGradeRegion {
  boatFame?: number;
  fameK?: number;
  spots: DesignBoatSpot[];
}

export interface DesignBoatPlan extends DesignGradePlan {
  regions: DesignBoatRegion[];
  boat: DesignBoatSettings;
}

export interface DesignBoatRow {
  index: number;
  toIdx: number;
  toName: string;
  fromName: string;
  regionName: string;
  regionIndex: number;
  inRegion: boolean;
  ownerUid: string | null;
  price: number | null;
  priceSource: string | null;
  priceRatio: number | null;
  hoursFromEv: number | null;
  spanCost: number | null;
  spanShare: number | null;
  current: { tier: number; name: string; price: number; fameReq: number; bagCap: number }[];
  currentPrice: number | null;
  currentFameReq: number | null;
  fameMode: DesignBoatSettings['fameMode'];
  fameReq: number | null;
  fameOverridden: boolean;
  prevBag: number;
  prevBagKnown: boolean;
  fameRuleK: number | null;
  kUsed: number | null;
  kOverridden: boolean;
  fameIncrement: number | null;
  fameHours: number | null;
  goldHours: number;
  fameOverGold: number | null;
  segmentFrom: string;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function normalizeBoat(b?: Partial<DesignBoatSettings> | null): DesignBoatSettings {
  const out: DesignBoatSettings = {
    mode: b && b.mode === 'fixed' ? 'fixed' : 'ratio',
    ratio: b && num(b.ratio) && b.ratio >= 0 ? b.ratio : 0,
    inRegion: { on: false, ratio: 0.15 },
    fameMode: 'current',
    fameK: 2,
    fameTarget: 1,
    fameWarn: 1.3,
    fameWait: false,
  };
  if (!b) return out;
  if (b.inRegion) {
    out.inRegion.on = b.inRegion.on === true;
    if (num(b.inRegion.ratio) && b.inRegion.ratio >= 0) out.inRegion.ratio = b.inRegion.ratio;
  }
  if (b.fameMode === 'rule' || b.fameMode === 'target') out.fameMode = b.fameMode;
  if (num(b.fameK) && b.fameK >= 0) out.fameK = b.fameK;
  if (num(b.fameTarget) && b.fameTarget > 0) out.fameTarget = b.fameTarget;
  if (num(b.fameWarn) && b.fameWarn > 0) out.fameWarn = b.fameWarn;
  out.fameWait = b.fameWait === true;
  return out;
}

/** 시간(시간 단위)을 "N분" 또는 "N시간 M분"으로 쓴다 */
export function fmtDuration(hours: number): string {
  if (!num(hours)) return '';
  const min = hours * 60;
  if (min < 1) return `${Math.round(min * 10) / 10}분`;
  if (min < 59.5) return `${Math.round(min)}분`;
  const total = Math.round(min);
  const hh = Math.floor(total / 60), mm = total % 60;
  return mm === 0 ? `${hh}시간` : `${hh}시간 ${mm}분`;
}

/**
 * 배 게이트 표. 배를 사는 지점은 지역 진입 해역과(지역 안 배를 켜면) 지역 안 새 배 해역이다.
 * 각 배의 가격, 현재 게임 배 단계, 명성 하한과 명성 대기 시간을 낸다.
 */
export function boatTable(
  plan: DesignBoatPlan,
  res: DesignResult,
  gradeRows: readonly { famePerHour: number }[],
  gd: BalanceDesignGameData,
  fixedFame?: readonly (number | null)[],
): DesignBoatRow[] {
  const rows: DesignRow[] = res.rows;
  const B = normalizeBoat(plan.boat);
  const flat = flattenRegions(plan);
  const points: { idx: number; inRegion: boolean }[] = [];
  for (let i = 1; i < rows.length; i++) {
    const first = rows[i].regionFirst;
    const inReg = !first && B.inRegion.on && inRegionBoat(flat[i].spot, gd);
    if (first || inReg) points.push({ idx: i, inRegion: inReg });
  }
  const tierOf = (j: number): number | null => {
    const g = rows[j].pid ? gd.spots.find((s) => s.pid === rows[j].pid) ?? null : null;
    return g ? g.boatTier : null;
  };
  const maxTier = (from: number, to: number): number => {
    let t = 0;
    for (let j = from; j < to; j++) {
      const x = tierOf(j);
      if (x !== null && x > t) t = x;
    }
    return t;
  };
  let prevTier = maxTier(0, points.length ? points[0].idx : rows.length);
  let prevFame = 0, prevIdx = 0, lastBag = gd.walkBag;
  return points.map((p, pi): DesignBoatRow => {
    const owner: DesignBoatSpot | DesignBoatRegion = p.inRegion ? flat[p.idx].spot : flat[p.idx].region;
    const end = pi + 1 < points.length ? points[pi + 1].idx : rows.length;
    const top = maxTier(p.idx, end);
    const cur = gd.boats.filter((b) => b.tier > prevTier && b.tier <= top);
    const topBoat = cur.length ? cur[cur.length - 1] : null;
    const below = topBoat ? gd.boats.find((b) => b.tier === topBoat.tier - 1) ?? null : null;
    const prevBag = topBoat ? (below ? below.bagCap : gd.walkBag) : lastBag;
    const from = rows[p.idx - 1];
    let gold = 0;
    for (let j = prevIdx; j < p.idx; j++) gold += rows[j].goldHours ?? 0;
    const rate = (jj: number): number => gradeRows[jj]?.famePerHour ?? 0;
    const earned = (T: number): number => {
      let e = 0, left = T;
      for (let jj = prevIdx; jj < p.idx && left > 0; jj++) {
        const t = Math.min(left, rows[jj].goldHours ?? 0);
        e += rate(jj) * t;
        left -= t;
      }
      return e + (left > 0 ? left * rate(p.idx - 1) : 0);
    };
    const timeFor = (F: number): number => {
      let h = 0, left = F;
      for (let jj = prevIdx; jj < p.idx && left > 0; jj++) {
        const cap = rate(jj) * (rows[jj].goldHours ?? 0);
        if (cap >= left) { h += left / rate(jj); left = 0; }
        else { h += rows[jj].goldHours ?? 0; left -= cap; }
      }
      return h + (left > 0 ? left / rate(p.idx - 1) : 0);
    };
    let kUsed: number | null = null, kOverridden = false, fameReq: number | null;
    if (B.fameMode === 'rule') {
      kOverridden = num(owner.fameK) && owner.fameK >= 0;
      kUsed = kOverridden ? (owner.fameK as number) : B.fameK;
      fameReq = prevBag * gd.fame.common * kUsed;
    } else if (B.fameMode === 'target') {
      fameReq = prevFame + earned(B.fameTarget * gold);
    } else fameReq = topBoat ? topBoat.fameReq : null;
    const fameOverridden = num(owner.boatFame) && owner.boatFame >= 0;
    if (fameOverridden) fameReq = owner.boatFame as number;
    if (fixedFame) fameReq = fixedFame[pi];
    const inc = fameReq === null ? null : Math.max(0, fameReq - prevFame);
    const fameHours = inc !== null ? timeFor(inc) : null;
    const out: DesignBoatRow = {
      index: pi + 1, toIdx: p.idx, toName: rows[p.idx].name, fromName: from.name, regionName: rows[p.idx].regionName, regionIndex: rows[p.idx].regionIndex,
      inRegion: p.inRegion, ownerUid: p.inRegion ? flat[p.idx].spot.uid : null,
      price: from.boat, priceSource: from.boatSource, priceRatio: from.boatRatio,
      hoursFromEv: from.boatHours, spanCost: from.spanCost,
      spanShare: from.boat !== null && from.spanCost ? from.boat / from.spanCost : null,
      current: cur.map((b) => ({ tier: b.tier, name: b.name, price: b.price, fameReq: b.fameReq, bagCap: b.bagCap })),
      currentPrice: cur.length ? cur.reduce((s, b) => s + b.price, 0) : null,
      currentFameReq: topBoat ? topBoat.fameReq : null,
      fameMode: B.fameMode, fameReq, fameOverridden, prevBag, prevBagKnown: !!topBoat,
      fameRuleK: topBoat ? topBoat.fameReq / (prevBag * gd.fame.common) : null,
      kUsed, kOverridden,
      fameIncrement: inc, fameHours, goldHours: gold,
      fameOverGold: fameHours !== null && gold > 0 ? fameHours / gold : null,
      segmentFrom: rows[prevIdx].name,
    };
    if (top > prevTier) prevTier = top;
    if (topBoat) lastBag = topBoat.bagCap;
    if (fameReq !== null && fameReq > prevFame) prevFame = fameReq;
    prevIdx = p.idx;
    return out;
  });
}

/** 명성 대기가 골드 대기의 허용 배수를 넘는 배를 경고한다 */
export function boatFameWarnings(rows: readonly DesignBoatRow[], settings: DesignBoatSettings): DesignWarning[] {
  const B = normalizeBoat(settings);
  return rows
    .filter((b) => b.fameOverGold !== null && b.fameOverGold > B.fameWarn)
    .map((b) => ({
      kind: 'fame',
      text: `${b.toName} 배: 명성 ${Math.round(b.fameIncrement as number).toLocaleString('ko-KR')}을 모으는 시간(${fmtDuration(b.fameHours as number)})이 골드 시간(${fmtDuration(b.goldHours)})의 ${B.fameWarn}배를 넘습니다(${(b.fameOverGold as number).toFixed(2)}배). 명성이 게이트를 정합니다.`,
    }));
}

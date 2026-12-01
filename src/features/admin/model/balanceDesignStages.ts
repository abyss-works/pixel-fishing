// 관리자 밸런스 설계 등급 단계 비교 — 지금 상태와 앞으로 지역이 더 나온 상태의 진행을 나란히 낸다.
import { judgeDesignReversal } from './balanceDesign.js';
import type { DesignResult, DesignVerdict, DesignWarning } from './balanceDesign.js';
import { normalizeGrades, stageShifts, stageStateName } from './balanceDesignGrades.js';
import type { DesignGradeRow, DesignStage, GradeKey } from './balanceDesignGrades.js';
import { boatTable, normalizeBoat } from './balanceDesignBoats.js';
import type { DesignBoatPlan, DesignBoatRow } from './balanceDesignBoats.js';
import type { BalanceDesignGameData } from './balanceDesignData.js';

export interface DesignStageRow {
  uid: string;
  name: string;
  stage: DesignStage | 'override';
  weights: Record<GradeKey, number>;
  unreleased: boolean;
  ev: number | null;
  evRatio: number | null;
  vsDesign: number | null;
  h: number | null;
  transHours: number | null;
  fameWaitHours: number;
  arriveHours: number | null;
  cumHours: number | null;
  ratio: number | null;
  ratioNoBoost: number | null;
  verdict: DesignVerdict;
  verdictNoBoost: DesignVerdict;
}

export interface DesignStageVariant {
  shift: number;
  name: string;
  design: boolean;
  totalHours: number;
  rows: DesignStageRow[];
}

export interface DesignStageCompare {
  ahead: number;
  basis: 'now' | 'ahead';
  same: boolean;
  design: DesignStageVariant;
  other: DesignStageVariant | null;
  states: DesignStageVariant[];
  pinTolerance: number;
  warnings: DesignWarning[];
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * 등급 단계 상태 비교. 지금 상태와 고른 상태를 해역마다 나란히 낸다.
 * 가격은 설계 기준 상태에서 정한 값 하나이고, 비교 상태는 실효 EV 비율로 진행을 근사한다.
 */
export function stageCompare(
  plan: DesignBoatPlan,
  res: DesignResult,
  gradeRows: readonly DesignGradeRow[],
  boatRows: readonly DesignBoatRow[],
  gd: BalanceDesignGameData,
): DesignStageCompare {
  const G = normalizeGrades(plan.grades);
  const R = plan.regions.length;
  const ss = stageShifts(G.stageState, R);
  const tol = plan.tolerance;
  const B = normalizeBoat(plan.boat);
  const rows = res.rows;
  const same = ss.design === ss.other;
  const design: DesignStageVariant = {
    shift: ss.design,
    name: stageStateName(ss.design),
    design: true,
    totalHours: res.totalHours,
    rows: rows.map((r, i) => {
      const g = gradeRows[i];
      return {
        uid: r.uid, name: r.name, stage: g.stage, weights: g.weights, unreleased: g.unreleased,
        ev: g.evCheck, evRatio: g.evCheck / r.ev, vsDesign: 1, h: r.h,
        transHours: r.transHours, fameWaitHours: r.fameWaitHours, arriveHours: r.arriveHours, cumHours: r.cumHours,
        ratio: r.ratio, ratioNoBoost: r.ratioNoBoost, verdict: r.verdict, verdictNoBoost: r.verdictNoBoost,
      };
    }),
  };
  const out: DesignStageCompare = {
    ahead: ss.ahead, basis: G.stageState.basis, same, design, other: null, states: [design], pinTolerance: G.pinTolerance, warnings: [],
  };
  if (same) return out;

  const n = gradeRows.filter((g) => !g.other.unreleased).length;
  const sc = gradeRows.map((g) => g.other.evRatio);
  const oRows = rows.slice(0, n).map((r, i) => ({ ...r, goldHours: r.goldHours === null ? null : r.goldHours / sc[i] }));
  const wait = rows.map(() => 0);
  if (B.fameWait) {
    const oGrades = gradeRows.map((g) => ({ famePerHour: g.other.famePerHour }));
    boatTable(plan, { ...res, rows: oRows }, oGrades, gd, boatRows.map((b) => b.fameReq)).forEach((b) => {
      if (b.fameHours !== null && b.goldHours > 0 && b.fameHours > b.goldHours) wait[b.toIdx - 1] = b.fameHours - b.goldHours;
    });
  }
  let t = 0;
  const other: DesignStageVariant = { shift: ss.other, name: stageStateName(ss.other), design: false, totalHours: 0, rows: [] };
  other.rows = rows.map((r, i) => {
    const g = gradeRows[i], o = g.other;
    const released = i < n;
    const hasNext = i < n - 1 && r.goldHours !== null;
    const row: DesignStageRow = {
      uid: r.uid, name: r.name, stage: o.stage, weights: o.weights, unreleased: o.unreleased,
      ev: released ? o.ev : null, evRatio: released ? o.evRatio : null, vsDesign: released ? o.ev / g.evCheck : null,
      h: released ? r.h / sc[i] : null, transHours: null, fameWaitHours: 0, arriveHours: released ? t : null, cumHours: null,
      ratio: null, ratioNoBoost: null, verdict: 'none', verdictNoBoost: 'none',
    };
    if (hasNext) {
      row.fameWaitHours = wait[i];
      row.transHours = (oRows[i].goldHours as number) + wait[i];
      t += row.transHours;
      row.cumHours = t;
      if (r.ratio !== null) {
        row.ratio = r.ratio * sc[i] / sc[i + 1];
        row.ratioNoBoost = (r.ratioNoBoost as number) * sc[i] / sc[i + 1];
        row.verdict = judgeDesignReversal(row.ratio, tol);
        row.verdictNoBoost = judgeDesignReversal(row.ratioNoBoost, tol);
      }
    }
    return row;
  });
  other.totalHours = t;
  out.other = other;
  out.states = ss.design === 0 ? [design, other] : [other, design];

  const tag = `[등급 단계 상태: ${other.name}] `;
  other.rows.forEach((r, i) => {
    if (r.unreleased) return;
    if (num(r.evRatio) && Math.abs(r.evRatio - 1) > G.pinTolerance / 100 + 1e-12) {
      out.warnings.push({ kind: 'stageEv', spot: r.uid, text: `${tag}${r.name}: 실효 EV가 목표 EV의 ${(r.evRatio * 100).toFixed(1)}%입니다(수동 고정 EV 허용 폭 ±${G.pinTolerance}%).` });
    }
    if (rows[i].verdict === 'reversed' || rows[i].verdictNoBoost === 'reversed') return;
    if (r.verdict === 'reversed') out.warnings.push({ kind: 'stageReversal', spot: r.uid, text: `${tag}${r.name} → ${rows[i + 1].name}: 실효 EV 기준 역전(방치 포함 ${(r.ratio as number).toFixed(2)}배).` });
    else if (r.verdictNoBoost === 'reversed') out.warnings.push({ kind: 'stageReversal', spot: r.uid, text: `${tag}${r.name} → ${rows[i + 1].name}: 실효 EV 기준 방치 이득 제외로도 역전(${(r.ratioNoBoost as number).toFixed(2)}배).` });
  });
  return out;
}

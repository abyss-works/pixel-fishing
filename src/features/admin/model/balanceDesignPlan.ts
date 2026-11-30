// 관리자 밸런스 설계 안의 기본값과 정규화 — 저장한 안을 채우고, 현재 게임과 기본 안을 만든다.
import { designCostFn, gameInRegionBoat } from './balanceDesign.js';
import type { DesignIdle, DesignResult, DesignRow, DesignTable, DesignWithin } from './balanceDesign.js';
import type { DesignBoatPlan, DesignBoatRegion } from './balanceDesignBoats.js';
import { DEFAULT_GRADES } from './balanceDesignGrades.js';
import type { DesignGrades } from './balanceDesignGrades.js';
import type { BalanceDesignGameData } from './balanceDesignData.js';

export const DEFAULT_IDLE: readonly number[] = [1];

export const DEFAULT_WITHIN: DesignWithin = {
  mode: 'table',
  full: { steps: [1, 1.0122, 1.2324, 1.2469, 1.6009], after: 1.0129 },
  biteOnly: { steps: [1, 1.0122, 1.0269, 1.039, 1.0537], after: 1.0129 },
};

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function defaultWithin(mode: 'table' | 'rate' = 'table'): DesignWithin {
  return {
    mode,
    full: { steps: [...DEFAULT_WITHIN.full.steps], after: DEFAULT_WITHIN.full.after },
    biteOnly: { steps: [...DEFAULT_WITHIN.biteOnly.steps], after: DEFAULT_WITHIN.biteOnly.after },
  };
}

function okTable(t: unknown): t is DesignTable {
  if (!t || typeof t !== 'object') return false;
  const x = t as { steps?: unknown; after?: unknown };
  return Array.isArray(x.steps) && x.steps.length > 0 && x.steps.every((v) => num(v) && v > 0) && num(x.after) && x.after > 0;
}

export function normalizeWithin(w?: Partial<DesignWithin> | null): DesignWithin {
  const out = defaultWithin(w && w.mode === 'rate' ? 'rate' : 'table');
  if (!w || typeof w !== 'object') return out;
  (['full', 'biteOnly'] as const).forEach((kind) => {
    const src = w[kind] as unknown;
    const legacy = (src as { world?: unknown } | null)?.world;
    const t = okTable(src) ? src : okTable(legacy) ? legacy : null;
    if (t) out[kind] = { steps: [...t.steps], after: t.after };
  });
  return out;
}

export function normalizeIdle(idle?: Partial<DesignIdle> | null): DesignIdle {
  const ok = (t: unknown): t is number[] => Array.isArray(t) && t.length > 0 && t.every((x) => num(x) && x > 0);
  const src = idle as { steps?: unknown; world?: unknown } | null | undefined;
  const t = src && ok(src.steps) ? src.steps : src && ok(src.world) ? src.world : DEFAULT_IDLE;
  return { steps: [...t], perSpot: idle?.perSpot === true };
}

export function hasVillageIdle(p?: Record<string, unknown> | null): boolean {
  if (!p) return false;
  const w = (p.within ?? {}) as Record<string, unknown>;
  const idle = p.idle as Record<string, unknown> | undefined;
  return !!(
    (idle && idle.village) ||
    (w.full && (w.full as Record<string, unknown>).village) ||
    (w.biteOnly && (w.biteOnly as Record<string, unknown>).village) ||
    (Array.isArray(p.regions) && p.regions.some((r) => r && (r as Record<string, unknown>).idle === 'village'))
  );
}

export const VILLAGE_IDLE_NOTE = '이 안의 마을 전용 방치 표는 쓰지 않습니다. 이제 모든 해역이 같은 방치 표를 씁니다.';

/** 현재 게임 데이터에서 지역 목록과 진입 레벨을 만든다 */
export function regionDefs(gd: BalanceDesignGameData): DesignBoatRegion[] {
  const zones = [...new Set(gd.spots.map((s) => s.zone).filter((z): z is NonNullable<typeof z> => z !== undefined))];
  return zones.map((zone) => ({
    name: gd.spots.find((s) => s.zone === zone)?.zoneName ?? zone,
    type: 'normal',
    spots: gd.spots.filter((s) => s.zone === zone).map((s) => ({ uid: s.pid, pid: s.pid, name: s.name, level: s.entryLevel, hMin: null })),
  }));
}

function basePlan(gd: BalanceDesignGameData, name: string, levels: readonly number[]): DesignBoatPlan {
  let li = 0;
  return {
    name,
    rod: { curve: 'exp', start: gd.gameCurve.base, g: gd.gameCurve.growth, game: { base: gd.gameCurve.base, growth: gd.gameCurve.growth }, power1: 10, perLevel: 5, a: 0.03 },
    regions: regionDefs(gd).map((r) => ({
      ...r,
      boatGold: 0,
      spots: r.spots.map((s) => ({ ...s, level: levels[li++] ?? s.level, hMin: null })),
    })),
    h: {
      useFormula: true,
      factors: { normalEntry: 1.75, normalIn: 1.2, specialEntry: 1.45, specialIn: 1.3 },
      scale: 1.25,
      h0Min: 60,
      solveH0: false,
    },
    anchor: { on: false, uid: '', ev: 0 },
    boat: {
      mode: 'ratio', ratio: 0, inRegion: { on: false, ratio: 0.15 },
      fameMode: 'current', fameK: 2, fameTarget: 1, fameWarn: 1.3, fameWait: false,
    },
    tolerance: 0.2,
    grades: { ...DEFAULT_GRADES },
    within: defaultWithin('table'),
    idle: { steps: [...DEFAULT_IDLE], perSpot: false },
  } as DesignBoatPlan;
}

/** 기본 안: 현재 게임 진입 레벨에서 출발하는 설계안 */
export function defaultPlan(gd: BalanceDesignGameData): DesignBoatPlan {
  return basePlan(gd, '기본 안', regionDefs(gd).flatMap((r) => r.spots.map((s) => s.level)));
}

export interface DesignMeasurements {
  spots: { pid: string; entryLevel: number; entryEv: number; boatGold: number }[];
  gameCurve: { base: number; growth: number };
  gameData: BalanceDesignGameData;
  idleGain?: Record<string, number[]>;
}

/** 현재 게임: 측정한 진입 레벨과 진입 EV로 h를 역산하고, 현재 배 가격과 방치 이득 표를 쓴다 */
export function currentGamePlan(snapshot: DesignMeasurements): DesignBoatPlan {
  const p = basePlan(snapshot.gameData, '현재 게임', snapshot.spots.map((s) => s.entryLevel));
  p.rod.curve = 'game';
  p.rod.game = { ...snapshot.gameCurve };
  p.rod.a = 0.025;
  p.within = defaultWithin('table');
  const cost = designCostFn(p.rod);
  const by = new Map(snapshot.spots.map((s) => [s.pid, s]));
  p.regions.forEach((r) => {
    r.spots.forEach((s) => {
      const m = s.pid ? by.get(s.pid) : undefined;
      if (m) s.hMin = cost(s.level) / m.entryEv * 60;
    });
    const firstPid = r.spots[0]?.pid;
    const idx = snapshot.spots.findIndex((s) => s.pid === firstPid);
    r.boatGold = idx > 0 ? snapshot.spots[idx - 1].boatGold : 0;
  });
  p.h.useFormula = false;
  p.h.solveH0 = false;
  p.anchor.on = false;
  p.boat = { ...p.boat, mode: 'fixed', ratio: 0, inRegion: { on: true, ratio: 0.15 } };
  p.regions.forEach((r) => {
    r.spots.forEach((s, si) => {
      const idx = s.pid ? snapshot.spots.findIndex((x) => x.pid === s.pid) : -1;
      if (si > 0 && idx > 0 && s.pid && gameInRegionBoat(snapshot.gameData, s.pid)) s.boatGold = snapshot.spots[idx - 1].boatGold;
    });
  });
  p.idle = { steps: [...DEFAULT_IDLE], perSpot: true };
  return p;
}

/** 현재 입력을 제품 밸런스 도구 design 인자로 만든다. notes는 CLI와 맞지 않는 점이다 */
export function designCliArgs(
  plan: DesignBoatPlan,
  result: DesignResult,
  productOrder?: readonly string[],
): { text: string; notes: string[] } {
  const notes: string[] = [];
  const rows: DesignRow[] = result.rows;
  const parts = ['pnpm balance:flow design'];
  if (plan.rod.curve !== 'exp') notes.push('design 명령은 단일 지수 강화비(start × g^(L−1))만 받습니다. 현재 게임 곡선은 인자로 옮길 수 없습니다.');
  parts.push(`--start ${plan.rod.start}`, `--growth ${round(plan.rod.g - 1, 6)}`);
  const pids = rows.map((r) => r.pid);
  const sameOrder = productOrder && pids.length === productOrder.length && pids.every((p, i) => p === productOrder[i]);
  if (!sameOrder) notes.push(`design 명령은 제품 해역 ${productOrder ? productOrder.length : ''}개를 제품 순서대로만 받습니다. 이 안의 해역 구성은 제품과 다르므로 인자를 그대로 쓸 수 없습니다.`);
  rows.forEach((r) => {
    const id = r.pid || `(id 없음: ${r.name})`;
    if (r.gap !== null) parts.push(`--gap ${id}=${r.gap}`);
  });
  if (rows.length > 0 && num(rows[0].h)) parts.push(`--payback ${String(rows[0].h)}`);
  rows.forEach((r) => {
    const id = r.pid || `(id 없음: ${r.name})`;
    if (num(r.h)) parts.push(`--payback ${id}=${String(r.h)}`);
  });
  const anchor = plan.anchor;
  const a = anchor && anchor.on ? rows.find((r) => r.uid === anchor.uid) : null;
  parts.push(a && a.pid ? `--anchor ${a.pid}=${Math.round(anchor.ev)}` : '--anchor none');
  if (plan.boat.mode === 'ratio' && plan.boat.ratio > 0) {
    parts.push(`--boat-share ${round(plan.boat.ratio / (1 + plan.boat.ratio), 6)}`);
    notes.push('--boat-share는 전환 골드(강화비 + 배) 중 배 비중입니다. 이 도구의 비율 r을 r ÷ (1 + r)로 옮겼습니다. design 명령은 제품에서 새 배를 사는 구간(지역 안 구간 포함)에만 배 가격을 둡니다.');
  } else if (plan.boat.mode === 'fixed' && rows.some((r) => r.boat !== null && r.boat > 0)) {
    notes.push('배 고정가는 design 인자로 옮길 수 없습니다(배 비중만 받습니다).');
  }
  parts.push(`--reversal-tolerance ${plan.tolerance}`);
  notes.push('h는 해역별 --payback(시간)으로 넘깁니다. EV가 정확히 같도록 반올림하지 않은 값을 씁니다. EV는 이 도구와 같습니다. design 명령의 역전 비와 시뮬레이션 전환 시간은 제품 규칙으로 잰 값이라 이 도구의 수입 배수 표 근사와 다릅니다.');
  return { text: parts.join(' '), notes };
}

function round(x: number, sig: number): number {
  return Number(x.toPrecision(sig));
}

export type { DesignGrades };

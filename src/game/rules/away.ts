// 방치 결과 보고 — 자리를 비운 사이의 행동 기록(catch·autoRelease)을 요약하고,
// 결과 카드를 띄울지와 "다음엔" 조언을 판정한다. 서버(요약)와 클라이언트(조건·조언)가 함께 쓴다.
import { RARITY, RARITY_ORDER } from '../content/rarity.js';
import type { RarityId } from '../content/rarity.js';
import { fishById } from '../content/fish.js';
import type { FormId } from '../content/fish.js';
import { BOATS } from '../content/boats.js';
import { powerReqOf } from '../content/spots.js';
import type { SpotId } from '../content/spots.js';
import { priceOf } from './logic.js';
import type { GameState } from './logic.js';
import { isEventCatchPayload } from './catchPipeline.js';
import { famePowerBonusOf, powerOfLevel, zonesFor } from './stats.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 결과 카드를 띄우는 최소 부재 시간 */
const REPORT_MIN_MS = 5 * MINUTE;
/** 조회 기간 상한 — 행동 기록 보관 기간 */
const WINDOW_MAX_MS = 7 * 24 * HOUR;

/** 서버 방치 큐 일괄 소모 요약 이벤트 유형 */
export const AWAY_SETTLE_EVENT_TYPE = 'awaySettle' as const;

/** 서버 방치 큐 일괄 소모 요약 이벤트 페이로드 */
export interface AwaySettleEventPayload {
  spot: SpotId;
  from: string;
  to: string;
  awayMs: number;
  catches: number;
  value: number;
  fame: number;
  grades: Record<RarityId, number>;
  variants: number;
  newFish: { fishId: string; form: FormId; rarity: RarityId; maxSize: number }[];
  maxSizes?: Record<string, number>;
  released: { count: number; value: number };
  extracted: { count: number; energy: Record<RarityId, number> };
  bagFullAt: string | null;
}

/** 행동 기록 한 줄 — 서버가 events 행에서 옮겨 담는다 */
export interface AwayEvent { type: string; at: string; payload: unknown }

export interface AwayWindow { from: string; to: string; awayMs: number }

export interface AwaySummary extends AwayWindow {
  catches: number;
  /** 잡은 물고기의 판매가 합 */
  value: number;
  fame: number;
  perHour: { catches: number; value: number; fame: number };
  /** 등급 순서(일반 → 전설). share는 잡은 수에 대한 비율(0~1) */
  grades: { rarity: RarityId; count: number; share: number }[];
  variants: { count: number; share: number };
  /** 새로 도감에 오른 폼. maxSize는 그 폼의 기간 내 가장 큰 크기 */
  newFish: { fishId: string; form: FormId; rarity: RarityId; maxSize: number }[];
  /** 기간 내 포획한 폼별 최대 크기(키 `${fishId}:${form}`) */
  maxSizes?: Record<string, number>;
  /** 가방이 넘쳐 놓아준 수와 판매가 합(어종 정보가 없는 예전 기록은 가치 0) */
  released: { count: number; value: number };
  /** 가방이 넘쳐 기운으로 바꾼 수와 등급별로 얻은 기운(저장 단위) */
  extracted: { count: number; energy: Record<RarityId, number> };
  /** 떠난 뒤 가방이 찬 시점(첫 자동 방생과 첫 자동 기운 얻기 중 먼저 일어난 것)까지의 시간. 차지 않았으면 null */
  bagFullAfterMs: number | null;
  /** 가장 많이 잡은 수역 */
  spot: SpotId | null;
}

export type AwayTip =
  | { kind: 'sell'; fullAfterMs: number }
  | { kind: 'underpowered'; power: number; req: number }
  | { kind: 'fame'; boat: number; left: number; etaMs: number | null };

/** 결과 카드를 띄울 만큼 오래 비웠는가 */
export function awayReportDue(awayMs: number): boolean {
  return awayMs >= REPORT_MIN_MS;
}

/** 지금에서 비운 시간만큼 거슬러 올라간 조회 기간. 상한을 넘으면 자르고, 0 이하·숫자가 아니면 null */
export function awayWindow(awayMs: number, nowISO: string): AwayWindow | null {
  if (!Number.isFinite(awayMs) || awayMs <= 0) return null;
  const ms = Math.min(Math.floor(awayMs), WINDOW_MAX_MS);
  return { from: new Date(Date.parse(nowISO) - ms).toISOString(), to: nowISO, awayMs: ms };
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const form = (v: unknown): FormId => (v === 'variant' ? 'variant' : 'normal');
const fishOf = (id: unknown) => fishById(id);

export function summarizeAway(events: readonly AwayEvent[], window: AwayWindow): AwaySummary {
  const counts = new Map<RarityId, number>();
  const spots = new Map<string, number>();
  const fresh = new Map<string, AwaySummary['newFish'][number]>();
  const biggest = new Map<string, number>();
  let catches = 0, value = 0, fame = 0, variants = 0;
  let released = 0, releasedValue = 0;
  let firstRelease: number | null = null;
  let extracted = 0;
  const energy = Object.fromEntries(RARITY_ORDER.map(r => [r, 0])) as Record<RarityId, number>;

  for (const e of events) {
    const p = (e.payload ?? {}) as Record<string, unknown>;
    if (e.type === 'catch') {
      if (isEventCatchPayload(e.type, p)) continue;
      const fish = fishOf(p.fishId);
      if (!fish) continue;
      const f = form(p.form);
      catches++;
      value += priceOf(fish, f);
      fame += typeof p.fame === 'number' && Number.isFinite(p.fame) ? p.fame : RARITY[fish.rarity].fame;
      if (f === 'variant') variants++;
      counts.set(fish.rarity, (counts.get(fish.rarity) ?? 0) + 1);
      const spot = str(p.spot);
      if (spot) spots.set(spot, (spots.get(spot) ?? 0) + 1);
      const key = `${fish.id}:${f}`;
      const size = typeof p.size === 'number' ? p.size : 0;
      biggest.set(key, Math.max(biggest.get(key) ?? 0, size));
      if (p.isNew === true && !fresh.has(key)) fresh.set(key, { fishId: fish.id, form: f, rarity: fish.rarity, maxSize: 0 });
    } else if (e.type === 'autoRelease') {
      const t = Date.parse(e.at);
      if (firstRelease === null || t < firstRelease) firstRelease = t;
      released += Array.isArray(p.uids) ? p.uids.length : 0;
      for (const r of Array.isArray(p.fish) ? p.fish as Record<string, unknown>[] : []) {
        const fish = fishOf(r?.fishId);
        if (fish) releasedValue += priceOf(fish, form(r.form));
      }
    } else if (e.type === 'autoExtractEnergy') {
      const t = Date.parse(e.at);
      if (firstRelease === null || t < firstRelease) firstRelease = t;
      extracted += Array.isArray(p.uids) ? p.uids.length : 0;
      const by = (p.energy ?? {}) as Record<string, unknown>;
      for (const r of RARITY_ORDER) if (typeof by[r] === 'number') energy[r] += by[r] as number;
    } else if (e.type === AWAY_SETTLE_EVENT_TYPE) {
      const n = typeof p.catches === 'number' && Number.isFinite(p.catches) ? p.catches : 0;
      if (n <= 0) continue;
      catches += n;
      value += typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : 0;
      fame += typeof p.fame === 'number' && Number.isFinite(p.fame) ? p.fame : 0;
      variants += typeof p.variants === 'number' && Number.isFinite(p.variants) ? p.variants : 0;
      const gradesObj = (p.grades ?? {}) as Record<string, unknown>;
      for (const r of RARITY_ORDER) {
        if (typeof gradesObj[r] === 'number' && Number.isFinite(gradesObj[r])) {
          counts.set(r, (counts.get(r) ?? 0) + (gradesObj[r] as number));
        }
      }
      const spot = str(p.spot);
      if (spot) spots.set(spot, (spots.get(spot) ?? 0) + n);
      if (p.maxSizes && typeof p.maxSizes === 'object' && !Array.isArray(p.maxSizes)) {
        for (const [key, rawSize] of Object.entries(p.maxSizes as Record<string, unknown>)) {
          if (typeof rawSize === 'number' && Number.isFinite(rawSize) && rawSize > 0) {
            biggest.set(key, Math.max(biggest.get(key) ?? 0, rawSize));
          }
        }
      }
      for (const nf of Array.isArray(p.newFish) ? p.newFish as Record<string, unknown>[] : []) {
        const fish = fishOf(nf?.fishId);
        if (!fish) continue;
        const f = form(nf.form);
        const key = `${fish.id}:${f}`;
        const size = typeof nf.maxSize === 'number' && Number.isFinite(nf.maxSize) ? nf.maxSize : 0;
        biggest.set(key, Math.max(biggest.get(key) ?? 0, size));
        if (!fresh.has(key)) fresh.set(key, { fishId: fish.id, form: f, rarity: fish.rarity, maxSize: size });
      }
      const rel = (p.released ?? {}) as Record<string, unknown>;
      const relCount = typeof rel.count === 'number' && Number.isFinite(rel.count) ? rel.count : 0;
      const relVal = typeof rel.value === 'number' && Number.isFinite(rel.value) ? rel.value : 0;
      released += relCount;
      releasedValue += relVal;
      const ext = (p.extracted ?? {}) as Record<string, unknown>;
      const extCount = typeof ext.count === 'number' && Number.isFinite(ext.count) ? ext.count : 0;
      extracted += extCount;
      const by = (ext.energy ?? {}) as Record<string, unknown>;
      for (const r of RARITY_ORDER) {
        if (typeof by[r] === 'number' && Number.isFinite(by[r])) energy[r] += by[r] as number;
      }
      const bagFullAt = str(p.bagFullAt);
      if (bagFullAt) {
        const t = Date.parse(bagFullAt);
        if (Number.isFinite(t) && (firstRelease === null || t < firstRelease)) firstRelease = t;
      } else if (relCount > 0 || extCount > 0) {
        const t = Date.parse(e.at);
        if (Number.isFinite(t) && (firstRelease === null || t < firstRelease)) firstRelease = t;
      }
    }
  }

  const share = (n: number) => (catches > 0 ? n / catches : 0);
  const hours = window.awayMs / HOUR;
  const rate = (n: number) => n / hours;
  let spot: SpotId | null = null;
  for (const [id, n] of spots) if (spot === null || n > spots.get(spot)!) spot = id as SpotId;

  return {
    ...window,
    catches, value, fame,
    perHour: { catches: rate(catches), value: rate(value), fame: rate(fame) },
    grades: RARITY_ORDER.map(rarity => ({ rarity, count: counts.get(rarity) ?? 0, share: share(counts.get(rarity) ?? 0) })),
    variants: { count: variants, share: share(variants) },
    newFish: [...fresh].map(([key, n]) => ({ ...n, maxSize: biggest.get(key) ?? 0 })),
    ...(biggest.size > 0 ? { maxSizes: Object.fromEntries(biggest) } : {}),
    released: { count: released, value: releasedValue },
    extracted: { count: extracted, energy },
    bagFullAfterMs: firstRelease === null ? null : Math.max(0, firstRelease - Date.parse(window.from)),
    spot,
  };
}

/** 분할 정산된 두 방치 요약 슬라이스를 단일 AwaySummary로 병합한다 */
export function mergeAwaySummaries(
  prev: AwaySummary | null | undefined,
  next: AwaySummary | undefined,
): AwaySummary | undefined {
  if (!prev) return next;
  if (!next) return prev;

  const prevFromMs = Date.parse(prev.from);
  const nextFromMs = Date.parse(next.from);
  const fromIsPrev = !Number.isFinite(nextFromMs) || (Number.isFinite(prevFromMs) && prevFromMs <= nextFromMs);
  const from = fromIsPrev ? prev.from : next.from;
  const mergedFromMs = fromIsPrev ? prevFromMs : nextFromMs;

  const prevToMs = Date.parse(prev.to);
  const nextToMs = Date.parse(next.to);
  const toIsNext = !Number.isFinite(prevToMs) || (Number.isFinite(nextToMs) && nextToMs >= prevToMs);
  const to = toIsNext ? next.to : prev.to;

  const awayMs = prev.awayMs + next.awayMs;
  const catches = prev.catches + next.catches;
  const value = prev.value + next.value;
  const fame = prev.fame + next.fame;

  const hours = awayMs / HOUR;
  const rate = (n: number) => (hours > 0 ? n / hours : 0);
  const share = (n: number) => (catches > 0 ? n / catches : 0);

  const gradeCounts = new Map<RarityId, number>();
  for (const g of prev.grades) gradeCounts.set(g.rarity, (gradeCounts.get(g.rarity) ?? 0) + g.count);
  for (const g of next.grades) gradeCounts.set(g.rarity, (gradeCounts.get(g.rarity) ?? 0) + g.count);
  const grades = RARITY_ORDER.map(rarity => {
    const count = gradeCounts.get(rarity) ?? 0;
    return { rarity, count, share: share(count) };
  });

  const variantCount = prev.variants.count + next.variants.count;

  const newFishMap = new Map<string, AwaySummary['newFish'][number]>();
  for (const nf of prev.newFish) {
    const key = `${nf.fishId}:${nf.form}`;
    const cur = newFishMap.get(key);
    if (!cur || nf.maxSize > cur.maxSize) {
      newFishMap.set(key, cur ? { ...cur, maxSize: nf.maxSize } : { ...nf });
    }
  }
  for (const nf of next.newFish) {
    const key = `${nf.fishId}:${nf.form}`;
    const cur = newFishMap.get(key);
    if (!cur || nf.maxSize > cur.maxSize) {
      newFishMap.set(key, cur ? { ...cur, maxSize: nf.maxSize } : { ...nf });
    }
  }

  const mergedMaxSizes: Record<string, number> = {};
  const addMaxSize = (key: string, size: number) => {
    if (!Number.isFinite(size) || size <= 0) return;
    mergedMaxSizes[key] = Math.max(mergedMaxSizes[key] ?? 0, size);
  };
  if (prev.maxSizes) {
    for (const [key, size] of Object.entries(prev.maxSizes)) addMaxSize(key, size);
  }
  if (next.maxSizes) {
    for (const [key, size] of Object.entries(next.maxSizes)) addMaxSize(key, size);
  }
  for (const nf of prev.newFish) addMaxSize(`${nf.fishId}:${nf.form}`, nf.maxSize);
  for (const nf of next.newFish) addMaxSize(`${nf.fishId}:${nf.form}`, nf.maxSize);

  const energy = Object.fromEntries(RARITY_ORDER.map(r => [r, 0])) as Record<RarityId, number>;
  for (const r of RARITY_ORDER) {
    energy[r] = (prev.extracted.energy[r] ?? 0) + (next.extracted.energy[r] ?? 0);
  }

  const prevFullAtMs = prev.bagFullAfterMs !== null && Number.isFinite(prevFromMs)
    ? prevFromMs + prev.bagFullAfterMs
    : null;
  const nextFullAtMs = next.bagFullAfterMs !== null && Number.isFinite(nextFromMs)
    ? nextFromMs + next.bagFullAfterMs
    : null;
  const firstFullAtMs = prevFullAtMs !== null && nextFullAtMs !== null
    ? Math.min(prevFullAtMs, nextFullAtMs)
    : (prevFullAtMs ?? nextFullAtMs);
  const bagFullAfterMs = firstFullAtMs === null || !Number.isFinite(mergedFromMs)
    ? null
    : Math.max(0, firstFullAtMs - mergedFromMs);

  let spot: SpotId | null;
  if (prev.spot === next.spot) spot = prev.spot;
  else if (prev.spot === null) spot = next.spot;
  else if (next.spot === null) spot = prev.spot;
  else spot = next.catches > prev.catches ? next.spot : prev.spot;

  return {
    from,
    to,
    awayMs,
    catches,
    value,
    fame,
    perHour: { catches: rate(catches), value: rate(value), fame: rate(fame) },
    grades,
    variants: { count: variantCount, share: share(variantCount) },
    newFish: [...newFishMap.entries()].map(([key, nf]) => ({
      ...nf,
      maxSize: Math.max(nf.maxSize, mergedMaxSizes[key] ?? 0),
    })),
    ...(Object.keys(mergedMaxSizes).length > 0 ? { maxSizes: mergedMaxSizes } : {}),
    released: {
      count: prev.released.count + next.released.count,
      value: prev.released.value + next.released.value,
    },
    extracted: {
      count: prev.extracted.count + next.extracted.count,
      energy,
    },
    bagFullAfterMs,
    spot,
  };
}

/** "다음엔" 조언 — 가방이 찼으면 판매 권유, 방치 해역 요구 파워 미달이면 파워 부족 안내,
 *  다음 배의 명성 조건이 남았으면 남은 양과 지금 속도의 예상 시간. 해당하지 않는 조언은 뺀다 */
export function awayTips(summary: AwaySummary, state: Pick<GameState, 'fame' | 'boat' | 'rod'>): AwayTip[] {
  const tips: AwayTip[] = [];
  if (summary.bagFullAfterMs !== null) tips.push({ kind: 'sell', fullAfterMs: summary.bagFullAfterMs });
  if (summary.spot) {
    const req = powerReqOf(summary.spot);
    if (req > 0) {
      const power = powerOfLevel(state.rod) + famePowerBonusOf(state.fame);
      if (zonesFor(power, req).mult > 1) tips.push({ kind: 'underpowered', power, req });
    }
  }
  // BOATS는 tier 1부터 차례로 놓여 지금 배(tier = state.boat)의 다음 배가 BOATS[state.boat]다
  const next = BOATS[state.boat];
  const left = next ? next.fameReq - state.fame : 0;
  if (next && left > 0) {
    tips.push({ kind: 'fame', boat: next.tier, left,
      etaMs: summary.fame > 0 ? Math.round(left * summary.awayMs / summary.fame) : null });
  }
  return tips;
}

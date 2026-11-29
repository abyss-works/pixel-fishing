// 남극 지형 자산 — 아직 지역 팩으로 열지 않는 마스크다. 게임 배럴·씬·존·어종·항구·저장에는
// 연결하지 않고, 생성물 자체의 형태(전 경도, 남극 대륙, 얼음·빙하·육지)만 검증한다.
import { describe, expect, it } from 'vitest';
import { CELL_H, CELL_W, COLS, MASK_ROWS, ROWS, WINDOW } from './antarctic.mask';

const count = (ch: string) => MASK_ROWS.reduce((n, row) => n + [...row].filter(c => c === ch).length, 0);

describe('남극 지형 마스크', () => {
  it('전 경도 -180..180, 남위 약 -85..-57 창이다', () => {
    expect(WINDOW.lonMin).toBe(-180);
    expect(WINDOW.lonMax).toBe(180);
    expect(WINDOW.latMin).toBeLessThan(-84);
    expect(WINDOW.latMax).toBeGreaterThan(-58);
    expect(WINDOW.latMax).toBeLessThan(-56.5);
    expect(MASK_ROWS.length).toBe(ROWS);
    expect(COLS).toBe(1440);
    expect(CELL_W).toBe(8);
    expect(CELL_H).toBe(11);
  });

  it('남극 대륙이 육지·얼음·빙하로 채워져 있다', () => {
    expect(count('L')).toBeGreaterThan(0);
    expect(count('i')).toBeGreaterThan(1000);
    expect(count('G')).toBeGreaterThan(0);
  });

  it('빙하(G)는 6~8개 패치이고 각 1~3칸이다', () => {
    const cells = new Set<number>();
    MASK_ROWS.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'G') cells.add(r * COLS + c); }));
    expect(cells.size).toBeGreaterThan(0);
    const seen = new Set<number>();
    const patches: number[] = [];
    for (const start of cells) {
      if (seen.has(start)) continue;
      let size = 0;
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const i = stack.pop()!;
        size++;
        const c = i % COLS, r = (i - c) / COLS;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nc = c + dc, nr = r + dr, ni = nr * COLS + nc;
          if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS || seen.has(ni) || !cells.has(ni)) continue;
          seen.add(ni); stack.push(ni);
        }
      }
      patches.push(size);
    }
    expect(patches.length).toBeGreaterThanOrEqual(6);
    expect(patches.length).toBeLessThanOrEqual(8);
    for (const n of patches) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(3);
    }
  });

  it('남극 대륙 덩어리는 남위 60도 이남에 있다', () => {
    let north = 0, south = 0;
    MASK_ROWS.forEach((row, r) => {
      const lat = WINDOW.latMax - (r + 0.5) * (WINDOW.latMax - WINDOW.latMin) / ROWS;
      for (const ch of row) {
        if (ch !== 'L' && ch !== 'i' && ch !== 'G') continue;
        if (lat >= -60) north++;
        else south++;
      }
    });
    expect(south).toBeGreaterThan(north * 100);
  });
});

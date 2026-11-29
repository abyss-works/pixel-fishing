// 마스크 페인터 — 수역 라벨을 지형 패스에서 분리했는지 검증한다.
// 필드는 지도 사본을 여러 장 그리므로, 라벨이 지형 안에 섞이면 동쪽 경계에서 다음 사본 지형이
// 앞 사본 라벨을 덮는다. 라벨은 전 사본 지형이 끝난 뒤 drawMaskLabels 한 번으로 그린다.
import { describe, expect, it } from 'vitest';
import { drawMaskLabels, drawMaskTerrain } from './mask';
import { compileMap } from '../../../world/mask';
import type { MapCellDef } from '../../../world/types';

const legend: Record<string, MapCellDef> = {
  '.': { water: true },
  z: { water: true, label: '테스트 바다' },
};
const map = compileMap(8, 11, legend, ['zz..', 'z...']);

function recordingCtx() {
  const texts: string[] = [];
  const ctx = {
    save: () => {}, restore: () => {}, translate: () => {},
    fillStyle: '', fillRect: () => {},
    fillText: (text: string) => { texts.push(text); },
    measureText: () => ({ width: 10 }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

describe('drawMaskTerrain 수역 라벨 분리', () => {
  it('labels=false면 지형만 그리고 라벨은 남긴다', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskTerrain(ctx, map, true, 0, undefined, undefined, false);
    expect(texts).toEqual([]);
  });

  it('기본값(라벨 포함)은 지형 패스에서 라벨을 그린다 — 미니맵·아틀라스 등 단일 패스 호출 호환', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskTerrain(ctx, map, true);
    // label()은 그림자와 본 글자를 두 번 찍는다
    expect(texts).toEqual(['테스트 바다', '테스트 바다']);
  });

  it('drawMaskLabels는 라벨만 따로 그린다', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskLabels(ctx, map);
    expect(texts).toEqual(['테스트 바다', '테스트 바다']);
  });

  it('detail이 false면(미니맵) labels 기본값과 무관하게 라벨이 없다', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskTerrain(ctx, map, false);
    expect(texts).toEqual([]);
  });
});

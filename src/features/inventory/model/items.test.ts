import { describe, expect, it } from 'vitest';
import { ARTIFACTS } from '../../../game/content/artifacts';
import { ENERGY_DESCRIPTIONS, ENERGY_ITEM_IDS } from '../../../game/content/cooking';
import { formatItemQtyText, itemNameOrFallback, resolveItemDetail, resolveItemDisplay } from './items';

describe('스택 아이템 표시 및 상세 모델', () => {
  it('교환 재료 8종은 전용 material 스프라이트 종류와 설명을 돌려준다', () => {
    for (const artifact of ARTIFACTS) {
      const info = resolveItemDisplay(artifact.materialId);
      expect(info).toEqual({
        id: artifact.materialId,
        kind: 'material',
        name: artifact.materialName,
        spriteKind: 'material',
        kindLabel: '교환 재료',
        description: artifact.materialDescription,
      });
    }
  });

  it('생명의 기운 4종 상세는 등급별 로어와 등급 분기 안내 문구를 돌려준다', () => {
    expect(resolveItemDetail(ENERGY_ITEM_IDS.common)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.common,
      note: '부엌에서 도시락과 미끼를 만들 때 써요.\n부엌의 기운 변환 탭에서 희귀 기운으로 바꿀 수 있어요.',
    });
    expect(resolveItemDetail(ENERGY_ITEM_IDS.rare)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.rare,
      note: '부엌에서 도시락과 미끼를 만들 때 써요.\n부엌의 기운 변환 탭에서 위 등급 기운으로 바꿀 수 있어요.',
    });
    expect(resolveItemDetail(ENERGY_ITEM_IDS.epic)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.epic,
      note: '부엌에서 도시락과 미끼를 만들 때 써요.\n부엌의 기운 변환 탭에서 위 등급 기운으로 바꿀 수 있어요.',
    });
    expect(resolveItemDetail(ENERGY_ITEM_IDS.legendary)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.legendary,
      note: '부엌에서 도시락과 미끼를 만들 때 써요.',
    });
  });

  it('교환 재료 상세는 희귀·영웅 6종과 전설 2종의 용도 안내를 분기한다', () => {
    expect(resolveItemDetail('mat-abyss-lantern')).toMatchObject({
      grade: null,
      spriteKind: 'material',
      note: '수배판 유물 탭에서 유물과 교환하거나 그 유물을 강화할 때 써요.',
    });
    expect(resolveItemDetail('mat-clouded-mirror')).toMatchObject({
      grade: null,
      spriteKind: 'material',
      note: '수배판 유물 탭에서 유물과 교환할 때 써요.',
    });
    expect(resolveItemDetail('mat-wet-sargasso-rope')).toMatchObject({
      grade: null,
      spriteKind: 'material',
      note: '수배판 유물 탭에서 유물과 교환할 때 써요.',
    });
  });

  it('formatItemQtyText와 itemNameOrFallback은 미등록 id를 영문 대신 한글 기본명으로 표시한다', () => {
    expect(itemNameOrFallback('luck-small')).toBe('작은 바다 영약');
    expect(itemNameOrFallback('__retired-slug-sentinel__')).toBe('알 수 없는 아이템');
    expect(formatItemQtyText('luck-small', 2)).toBe('작은 바다 영약 2개');
    const fallbackText = formatItemQtyText('__retired-slug-sentinel__', 3);
    expect(fallbackText).toBe('알 수 없는 아이템 3개');
    expect(fallbackText).not.toContain('__retired-slug-sentinel__');
  });
});

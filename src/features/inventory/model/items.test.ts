import { describe, expect, it } from 'vitest';
import { ARTIFACTS } from '../../../game/content/artifacts';
import { ENERGY_DESCRIPTIONS, ENERGY_ITEM_IDS } from '../../../game/content/cooking';
import { resolveItemDetail, resolveItemDisplay } from './items';

describe('스택 아이템 표시 및 상세 모델', () => {
  it('교환 재료 8종은 전용 material 스프라이트 종류와 설명을 돌려준다', () => {
    for (const artifact of ARTIFACTS) {
      const info = resolveItemDisplay(artifact.materialId);
      expect(info).toEqual({
        id: artifact.materialId,
        kind: 'material',
        name: artifact.materialName,
        spriteKind: 'material',
        kindLabel: '재료',
        description: artifact.materialDescription,
      });
    }
  });

  it('생명의 기운 4종 상세는 등급별 로어와 등급 분기 안내 문구를 돌려준다', () => {
    expect(resolveItemDetail(ENERGY_ITEM_IDS.common)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.common,
      note: '부엌에서 요리하거나 희귀 기운으로 바꿀 때 쓰며, 물고기에서 기운 얻기로 모아요.',
    });
    expect(resolveItemDetail(ENERGY_ITEM_IDS.rare)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.rare,
      note: '부엌에서 요리하거나 위 등급 기운으로 바꿀 때 쓰며, 물고기에서 기운 얻기로 모아요.',
    });
    expect(resolveItemDetail(ENERGY_ITEM_IDS.epic)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.epic,
      note: '부엌에서 요리하거나 위 등급 기운으로 바꿀 때 쓰며, 물고기에서 기운 얻기로 모아요.',
    });
    expect(resolveItemDetail(ENERGY_ITEM_IDS.legendary)).toMatchObject({
      description: ENERGY_DESCRIPTIONS.legendary,
      note: '부엌에서 도시락과 미끼를 요리할 때 쓰며, 물고기에서 기운 얻기로 모아요.',
    });
  });

  it('교환 재료 상세는 희귀·영웅 6종과 전설 2종의 용도 안내를 분기한다', () => {
    expect(resolveItemDetail('mat-abyss-lantern')).toMatchObject({
      grade: null,
      spriteKind: 'material',
      note: '수배판에서 유물을 교환하거나 강화할 때 쓰며, 네임드 토벌 보상으로 얻어요.',
    });
    expect(resolveItemDetail('mat-clouded-mirror')).toMatchObject({
      grade: null,
      spriteKind: 'material',
      note: '수배판에서 유물을 교환할 때 쓰며, 네임드 토벌 보상으로 얻어요.',
    });
    expect(resolveItemDetail('mat-wet-sargasso-rope')).toMatchObject({
      grade: null,
      spriteKind: 'material',
      note: '수배판에서 유물을 교환할 때 쓰며, 네임드 토벌 보상으로 얻어요.',
    });
  });
});

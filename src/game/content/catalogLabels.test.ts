import { describe, it, expect } from 'vitest';
import {
  boatSkinLabelOrFallback,
  costumeLabelOrFallback,
  fishNameOrFallback,
  hatLabelOrFallback,
  namedNameOrFallback,
  outfitLabelOrFallback,
  spotNameOrFallback,
  stackableItemNameOrFallback,
  zoneNameOrFallback,
  zoneShortNameOrFallback,
} from './catalogLabels.js';

const SENTINEL = '__retired-slug-sentinel__';

describe('카탈로그 안전 한글 폴백 헬퍼', () => {
  it('hatLabelOrFallback은 활성 모자 → 은퇴 모자 사전 → 기본 한글명 순으로 반환한다', () => {
    expect(hatLabelOrFallback('cap-red')).toBe('빨간 모자');
    expect(hatLabelOrFallback('santa-hat')).toBe('산타모자');
    expect(hatLabelOrFallback('snowman-head')).toBe('눈사람 머리');
    expect(hatLabelOrFallback('event-hat-angler-champion')).toBe('강태공 모자');
    expect(hatLabelOrFallback('snowman-body')).toBe('알 수 없는 모자');
    expect(hatLabelOrFallback(SENTINEL)).toBe('알 수 없는 모자');
    expect(hatLabelOrFallback('')).toBe('알 수 없는 모자');
    expect(hatLabelOrFallback(null)).toBe('알 수 없는 모자');
    expect(hatLabelOrFallback(undefined)).toBe('알 수 없는 모자');
    expect(hatLabelOrFallback('toString')).toBe('알 수 없는 모자');
  });

  it('outfitLabelOrFallback은 활성 의상 → 은퇴 의상 사전 → 기본 한글명 순으로 반환한다', () => {
    expect(outfitLabelOrFallback('base')).toBe('기본');
    expect(outfitLabelOrFallback('raincoat')).toBe('우비');
    expect(outfitLabelOrFallback('snowman-body')).toBe('눈사람 몸통');
    expect(outfitLabelOrFallback('angler-champion-vest')).toBe('강태공 조끼');
    expect(outfitLabelOrFallback('snowman-head')).toBe('알 수 없는 의상');
    expect(outfitLabelOrFallback(SENTINEL)).toBe('알 수 없는 의상');
    expect(outfitLabelOrFallback('')).toBe('알 수 없는 의상');
    expect(outfitLabelOrFallback(null)).toBe('알 수 없는 의상');
    expect(outfitLabelOrFallback('constructor')).toBe('알 수 없는 의상');
  });

  it('costumeLabelOrFallback과 boatSkinLabelOrFallback은 활성 항목과 기본 한글명을 반환한다', () => {
    expect(costumeLabelOrFallback('snowman')).toBe('눈사람');
    expect(costumeLabelOrFallback('angler-champion')).toBe('강태공 세트');
    expect(costumeLabelOrFallback(SENTINEL)).toBe('알 수 없는 코스튬');
    expect(costumeLabelOrFallback(null)).toBe('알 수 없는 코스튬');

    expect(boatSkinLabelOrFallback('angler-raft')).toBe('강태공 뗏목');
    expect(boatSkinLabelOrFallback(SENTINEL)).toBe('알 수 없는 배 스킨');
    expect(boatSkinLabelOrFallback(undefined)).toBe('알 수 없는 배 스킨');
  });

  it('구역·해역·수역·네임드 안전 폴백 헬퍼는 등록명 또는 범주별 기본 한글명을 반환한다', () => {
    expect(zoneShortNameOrFallback('village')).toBe('마을');
    expect(zoneShortNameOrFallback('pacific')).toBe('태평양');
    expect(zoneShortNameOrFallback('deep')).toBe('해구');
    expect(zoneShortNameOrFallback('championship')).toBe('분지 호수');
    expect(zoneShortNameOrFallback(SENTINEL)).toBe('알 수 없는 구역');
    expect(zoneShortNameOrFallback(null)).toBe('알 수 없는 구역');

    expect(zoneNameOrFallback('village')).toBe('고향 마을');
    expect(zoneNameOrFallback('deep')).toBe('마리아나 해구');
    expect(zoneNameOrFallback('championship')).toBe('강태공 분지 호수');
    expect(zoneNameOrFallback(SENTINEL)).toBe('알 수 없는 해역');
    expect(zoneNameOrFallback(undefined)).toBe('알 수 없는 해역');

    expect(spotNameOrFallback('pond')).toBe('마을 연못');
    expect(spotNameOrFallback('championship')).toBe('강태공 분지 호수');
    expect(spotNameOrFallback(SENTINEL)).toBe('알 수 없는 수역');
    expect(spotNameOrFallback('')).toBe('알 수 없는 수역');

    expect(namedNameOrFallback('megalodon')).toBe('메갈로돈');
    expect(namedNameOrFallback('elder-sixgill')).toBe('둔클레오스');
    expect(namedNameOrFallback(SENTINEL)).toBe('알 수 없는 네임드');
    expect(namedNameOrFallback(null)).toBe('알 수 없는 네임드');
  });

  it('fishNameOrFallback은 일반·이벤트 어종의 일반/돌연변이 이름을 반환하고 미등록은 기본 한글명을 반환한다', () => {
    expect(fishNameOrFallback('crucian')).toBe('붕어');
    expect(fishNameOrFallback('crucian', 'normal')).toBe('붕어');
    expect(fishNameOrFallback('crucian', 'variant')).toBe('황금 붕어');
    expect(fishNameOrFallback('event-boxfish')).toBe('거북복');
    expect(fishNameOrFallback('event-boxfish', 'variant')).toBe('심홍 거북복');
    expect(fishNameOrFallback(SENTINEL)).toBe('알 수 없는 물고기');
    expect(fishNameOrFallback(SENTINEL, 'variant')).toBe('알 수 없는 물고기');
    expect(fishNameOrFallback(null)).toBe('알 수 없는 물고기');
  });

  it('stackableItemNameOrFallback은 등록된 스택 아이템명 또는 기본 한글명을 반환한다', () => {
    expect(stackableItemNameOrFallback('luck-small')).toBe('작은 바다 영약');
    expect(stackableItemNameOrFallback(SENTINEL)).toBe('알 수 없는 아이템');
    expect(stackableItemNameOrFallback('')).toBe('알 수 없는 아이템');
    expect(stackableItemNameOrFallback(undefined)).toBe('알 수 없는 아이템');
  });

  it('어떤 안전 폴백 헬퍼도 미등록 영문 센티넬 ID나 영문자를 노출하지 않는다', () => {
    const results = [
      hatLabelOrFallback(SENTINEL),
      outfitLabelOrFallback(SENTINEL),
      costumeLabelOrFallback(SENTINEL),
      boatSkinLabelOrFallback(SENTINEL),
      zoneShortNameOrFallback(SENTINEL),
      zoneNameOrFallback(SENTINEL),
      spotNameOrFallback(SENTINEL),
      namedNameOrFallback(SENTINEL),
      fishNameOrFallback(SENTINEL),
      fishNameOrFallback(SENTINEL, 'variant'),
      stackableItemNameOrFallback(SENTINEL),
    ];
    for (const label of results) {
      expect(label).not.toContain(SENTINEL);
      expect(label).not.toMatch(/[a-zA-Z]/);
    }
  });
});

// 스탯 서비스 — 파생 내역({base, mods, value})과 단일 출구 계약을 검증한다.
import { describe, expect, it } from 'vitest';
import { newState } from './logic';
import { SPOTS, powerReqOf } from '../content/spots';
import { autoPenaltyHelpText, powerZones, zonesFor, powerHelpText, rodAxes, rodPower } from './stats';

type G = ReturnType<typeof newState>;
const s = (over: Partial<G> = {}): G => ({ ...newState(), ...over });

describe('낚싯대 축 — 파워(레벨) 단일 입력 (roadmap 2.1)', () => {
  it('곡선 값을 그대로 담고 mods는 비어 있다(환경 기여 미도입)', () => {
    const axes = rodAxes(s());
    expect(axes.sweep.value).toBe(1.4);      // 전 레벨 1.4초 고정
    expect(axes.biteMax.mods).toEqual([]);
  });

  it('강화하면 입질 대기가 줄어든다', () => {
    expect(rodAxes(s({ rod: 50 })).biteMin.value).toBeLessThan(
      rodAxes(s()).biteMin.value,
    );
    expect(rodAxes(s({ rod: 50 })).biteMax.value).toBeLessThan(8);
  });
});

describe('파워 수치화 — 레벨당 5씩 단조 증가 (선형)', () => {
  it('Lv1=10, 레벨당 +5', () => {
    expect(rodPower(s())).toBe(10);
    expect(rodPower(s({ rod: 2 }))).toBe(15);
    expect(rodPower(s({ rod: 10 }))).toBe(55);
    expect(rodPower(s({ rod: 50 }))).toBe(255);
  });
  it('단조 증가', () => {
    expect(rodPower(s({ rod: 50 }))).toBeGreaterThan(rodPower(s({ rod: 10 })));
    expect(rodPower(s({ rod: 100 }))).toBeGreaterThan(rodPower(s({ rod: 50 })));
  });
});

describe('해역 파워 게이트 — 미달 ×4부터 두 배씩, 초과 존', () => {
  it('기준 — 초과 0은 GOOD 0, PERFECT 0', () => {
    const z = zonesFor(40, 40);
    expect(z).toMatchObject({ yellow: 0, red: 0, mult: 1, biteExtra: 0 });
  });

  it('초과 1, 2레벨 — GOOD 20, 40', () => {
    expect(zonesFor(45, 40)).toMatchObject({ yellow: 20, red: 0, mult: 1 });
    expect(zonesFor(50, 40)).toMatchObject({ yellow: 40, red: 0, mult: 1 });
  });

  it('초과 3레벨 이상 — GOOD 바깥 폭 60 안에 PERFECT 20, 상한', () => {
    expect(zonesFor(55, 40)).toMatchObject({ yellow: 60, red: 20, mult: 1 });
    expect(zonesFor(100, 40)).toMatchObject({ yellow: 60, red: 20, mult: 1 });
  });

  it('미달 — 존 0, 일반 비중 ×4/×8/×16, 입질 추가 없음', () => {
    expect(zonesFor(35, 40)).toMatchObject({ yellow: 0, red: 0, mult: 4, biteExtra: 0 });
    expect(zonesFor(30, 40)).toMatchObject({ yellow: 0, red: 0, mult: 8, biteExtra: 0 });
    expect(zonesFor(25, 40)).toMatchObject({ yellow: 0, red: 0, mult: 16, biteExtra: 0 });
    expect(zonesFor(20, 40)).toMatchObject({ yellow: 0, red: 0, mult: 32, biteExtra: 0 });
    expect(zonesFor(1, 60).mult).toBe(8192);
  });

  it('수역 연동 — powerZones가 요구량을 반영한다', () => {
    expect(powerZones(s({ rod: 1 }), 'pond').yellow).toBe(0);
    expect(powerZones(s({ rod: 1 }), 'barrierreef').yellow).toBe(0);
  });
});

describe('도움말 문장 — 담백한 정보 제공형, 수치 금지', () => {
  it('도움말 문장 모두 숫자를 쓰지 않는다 — 수치는 행이 보여준다', () => {
    expect(powerHelpText()).not.toMatch(/\d/);
    expect(autoPenaltyHelpText()).not.toMatch(/\d/);
  });

  it('문장마다 줄을 바꾼다', () => {
    expect(powerHelpText().split('\n')).toHaveLength(2);
    expect(autoPenaltyHelpText().split('\n')).toHaveLength(3);
  });

  it('파워는 해역별 요구 차이를, 미달은 파워의 결과를 사실로 알린다', () => {
    expect(powerHelpText()).toContain('요구하는 파워가 달라서');
    expect(autoPenaltyHelpText()).toContain('희귀한 어종이 잘 걸리지 않아요');
  });
});

describe('해역 요구 파워', () => {
  // 해역별 진입 레벨. 요구 파워 = 10 + (진입 레벨 - 1) x 5
  const ENTRY_LEVEL = {
    pond: 1, river: 3, sea: 6, deep: 10, dragonhole: 14, coron: 18, barrierreef: 22,
    indian: 26, southindian: 31, mozstrait: 36, comorodeep: 41, benguela: 46, sthelena: 52,
    azores: 58, bermuda: 64, svalbard: 70, greenlandfjord: 77,
  } as const;

  it('모든 해역의 요구 파워는 진입 레벨의 파워다', () => {
    expect(SPOTS.map(s => s.id).sort()).toEqual(Object.keys(ENTRY_LEVEL).sort());
    for (const [id, level] of Object.entries(ENTRY_LEVEL)) {
      expect(powerReqOf(id as keyof typeof ENTRY_LEVEL), id).toBe(10 + (level - 1) * 5);
    }
  });
  it('해역 진행 순서로 요구 파워가 오른다', () => {
    const powers = SPOTS.map(s => powerReqOf(s.id));
    for (let i = 1; i < powers.length; i++) expect(powers[i]).toBeGreaterThan(powers[i - 1]);
  });
});

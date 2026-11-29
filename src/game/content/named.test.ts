// 지명 수배 레지스트리 무결성 — 수배 의뢰(bounties)와 어긋나면 수배판·도감이
// 가리키는 대상이 없어 조용히 빈 칸이 된다.
import { describe, it, expect } from 'vitest';
import { NAMED, namedById } from './named';
import { BOUNTIES } from './bounties';
import { topZoneOfSpot } from './zones';

describe('named 데이터 계약', () => {
  it('전승은 네 문단이고 아라비아 숫자를 쓰지 않으며 도감 로어·수배서와 문장을 공유하지 않는다', () => {
    for (const n of NAMED) {
      expect(n.chronicle, n.id).toHaveLength(4);
      for (const p of n.chronicle) {
        expect(p, n.id).not.toMatch(/[0-9]/);
        for (const sentence of p.split('. ')) {
          expect(n.lore.includes(sentence) || n.poster.includes(sentence), `${n.id}: ${sentence}`).toBe(false);
        }
      }
    }
  });

  it('id가 유일하고 출현 해역을 1곳 이상 든다', () => {
    const ids = NAMED.map(n => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const n of NAMED) {
      expect(n.zones.length).toBeGreaterThan(0);
      for (const z of n.zones) {
        expect(['pacific', 'seasia', 'indian', 'madagascar', 'southatlantic', 'northatlantic', 'arctic']).toContain(z);
      }
    }
  });

  it('결투 체력은 태평양 5에서 구역마다 1씩 늘어난다 — 뒤 구역 네임드일수록 어렵다', () => {
    const hpByZone: Record<string, number[]> = {};
    for (const n of NAMED) (hpByZone[n.zones[0]] ??= []).push(n.hp);
    expect(hpByZone).toEqual({
      pacific: [5], seasia: [6], indian: [7], madagascar: [8], southatlantic: [9, 9], northatlantic: [10, 10], arctic: [11, 11],
    });
  });

  it('네임드는 10마리이고 아다마스토르는 용승대에서만 나온다', () => {
    expect(NAMED).toHaveLength(10);
    const a = namedById('adamastor')!;
    expect(a.zones).toEqual(['southatlantic']);
    expect(a.spot).toBe('benguela');
  });

  it('북대서양 네임드 2종은 아조레스 해령과 버뮤다 삼각지대에 각 1종이고 결투 체력 10이다', () => {
    const g = namedById('gloucester-serpent')!;
    expect(g).toMatchObject({ name: '글로스터 바다뱀', zones: ['northatlantic'], spot: 'azores', shape: 'eel', hp: 10 });
    const q = namedById('guabancex')!;
    expect(q).toMatchObject({ name: '구아반세스', zones: ['northatlantic'], spot: 'bermuda', shape: 'flowing', hp: 10 });
  });

  it('북극해 네임드 2종은 스발바르 폴리냐와 그린란드 피오르에 각 1종이고 결투 체력 11이다', () => {
    const k = namedById('kalupiruk')!;
    expect(k).toMatchObject({ name: '칼루피룩', zones: ['arctic'], spot: 'svalbard', shape: 'flowing', hp: 11 });
    const a = namedById('aupallovik')!;
    expect(a).toMatchObject({ name: '아우팔로빅', zones: ['arctic'], spot: 'greenlandfjord', shape: 'ancient', hp: 11 });
  });

  it('야스코니우스는 세인트헬레나에서만 나오는 둥근형이고 결투 체력과 가속은 아다마스토르와 같다', () => {
    const j = namedById('jasconius')!;
    const a = namedById('adamastor')!;
    expect(j.name).toBe('야스코니우스');
    expect(j.zones).toEqual(['southatlantic']);
    expect(j.spot).toBe('sthelena');
    expect(j.shape).toBe('round');
    expect(j.hp).toBe(a.hp);
    expect(j.duelSpeedup).toBe(a.duelSpeedup);
  });

  it('출현 수역(spot)이 있으면 그 수역은 출현 해역 안에 있다', () => {
    for (const n of NAMED) {
      if (n.spot === undefined) continue;
      expect(n.zones, n.id).toContain(topZoneOfSpot(n.spot));
    }
  });

  it('수배 의뢰의 대상 어종은 전부 레지스트리에 있다', () => {
    for (const q of BOUNTIES) {
      if (q.difficulty !== 'named') continue;
      expect(namedById(q.targetFish!), `${q.id} 대상 미등록`).toBeDefined();
    }
  });

  it('레지스트리 어종은 수배 의뢰 해역에서만 출현한다', () => {
    for (const q of BOUNTIES) {
      if (q.difficulty !== 'named') continue;
      expect(namedById(q.targetFish!)!.zones, q.id).toContain(q.zone);
    }
  });

  it('수배서 본문이 있고 도감 로어와 문장을 공유하지 않는다', () => {
    for (const n of NAMED) {
      expect(n.poster.length).toBeGreaterThan(0);
      expect(n.poster).not.toBe(n.lore);
    }
  });

  it('로어와 수배서가 네임드 로어 형식을 지킨다', () => {
    const sentences = (s: string) => s.split(/(?<=다\.)\s*/).filter(Boolean);
    for (const n of NAMED) {
      for (const text of [n.lore, n.poster]) {
        expect(text, n.id).not.toMatch(/\d/);
        expect(sentences(text), n.id).toHaveLength(4);
      }
      expect(n.poster, n.id).toMatch(/토벌하고 돌아오면 수배판에서 값을 치른다\.$/);
      expect(n.poster, `${n.id} 수배서는 이름을 부르지 않는다`).not.toContain(n.name);
    }
  });

  it('흔적은 이름·수치 없는 한 문장이고 로어·수배서와 문장을 공유하지 않는다', () => {
    const sentences = (s: string) => s.split(/(?<=다\.)\s*/).filter(Boolean);
    for (const n of NAMED) {
      expect(sentences(n.trace), n.id).toHaveLength(1);
      expect(n.trace, n.id).not.toMatch(/\d/);
      expect(n.trace, n.id).not.toContain(n.name);
      expect([...sentences(n.lore), ...sentences(n.poster)], n.id).not.toContain(n.trace);
    }
  });
});

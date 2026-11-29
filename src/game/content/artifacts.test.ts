// 유물 레지스트리 무결성 — 네임드마다 1개·재료 id 유일·문장 무수치가 계약이다.
import { describe, it, expect } from 'vitest';
import { ARTIFACTS, artifactById, artifactOfNamed, artifactsOfZone } from './artifacts';
import { NAMED, namedById } from './named';
import { BOUNTIES } from './bounties';

describe('artifacts 데이터 계약', () => {
  it('id·재료 id가 유일하고 네임드마다 1개다', () => {
    const ids = ARTIFACTS.map(a => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    const mats = ARTIFACTS.map(a => a.materialId);
    expect(new Set(mats).size).toBe(mats.length);
    const named = ARTIFACTS.map(a => a.namedId);
    expect(new Set(named).size).toBe(named.length);
    expect([...named].sort()).toEqual(NAMED.map(n => n.id).sort());
    for (const a of ARTIFACTS) expect(namedById(a.namedId)!.zones, a.id).toContain(a.zone);
    for (const a of ARTIFACTS) {
      expect(['pacific', 'seasia', 'indian', 'madagascar', 'southatlantic', 'northatlantic', 'arctic']).toContain(a.zone);
    }
  });

  it('등급 — 시스템 효과(고정 보너스·페널티)는 전설, 낚시·결투 결과를 바꾸는 유물(변이 확률·결투 가속·등급 가중치 증가)은 영웅, 나머지는 희귀', () => {
    for (const a of ARTIFACTS) {
      const decisive = a.effects.mutationWeight !== undefined
        || a.effects.duelSpeedupCut !== undefined
        || a.effects.rareWeight !== undefined
        || a.effects.epicWeight !== undefined;
      expect(a.grade).toBe(a.system ? 'legendary' : decisive ? 'epic' : 'rare');
    }
  });

  it('유물은 10개이고 아다마스토르의 유물은 효과가 고정인 전설 유물이다', () => {
    expect(ARTIFACTS).toHaveLength(10);
    const a = artifactOfNamed('adamastor')!;
    expect(a).toMatchObject({
      name: '마미 와타의 거울', grade: 'legendary', materialName: '흐려진 손거울',
      effects: {}, system: { namedCapBonus: 1, namedRewardCut: 0.3 },
    });
  });

  it('북대서양 유물 2종은 영웅(희귀 이상 가중치 증가)과 전설(다중 미끼·미끼 지속 감소)이다', () => {
    expect(artifactOfNamed('gloucester-serpent')).toMatchObject({
      id: 'gloucester-vertebra', name: '글로스터의 등마디', grade: 'epic', zone: 'northatlantic',
      materialName: '소금 절인 등마디', effects: { rareWeight: 0.1 },
    });
    expect(artifactOfNamed('guabancex')).toMatchObject({
      id: 'sargasso-net', name: '사르가소의 그물망', grade: 'legendary', zone: 'northatlantic',
      materialId: 'mat-wet-sargasso-rope', materialName: '젖은 모자반 밧줄',
      effects: {}, system: { extraBaitSlots: 1, baitDurationCut: 0.5 },
    });
    expect(artifactOfNamed('guabancex')!.lore).not.toMatch(/[·—–\d]/);
  });

  it('북극해 유물 2종은 희귀(이동 속도)와 영웅(영웅 이상 가중치 증가)이다', () => {
    expect(artifactOfNamed('kalupiruk')).toMatchObject({
      id: 'floe-anchor', name: '빙연의 닻줄', grade: 'rare', zone: 'arctic',
      materialId: 'mat-frozen-anchor', materialName: '얼어붙은 닻줄', effects: { sail: 0.1 },
    });
    expect(artifactOfNamed('aupallovik')).toMatchObject({
      id: 'fjord-sinker', name: '협만의 그물추', grade: 'epic', zone: 'arctic',
      materialId: 'mat-mossy-sinker', materialName: '이끼 낀 그물추', effects: { epicWeight: 0.2 },
    });
    expect(artifactOfNamed('aupallovik')!.system).toBeUndefined();
    expect(artifactOfNamed('kalupiruk')!.lore).toBe('얼음 가장자리에서 끌어 올린 닻줄을 풀어 말린 것이다. 매듭 사이마다 소금기가 하얗게 남아 있다. 이 닻줄을 쓴 배는 얼음 사이에서 노를 덜 저었다.');
  });

  it('야스코니우스의 유물은 희귀 등급이고 입질 대기 10%를 줄인다', () => {
    const a = artifactOfNamed('jasconius')!;
    expect(a).toMatchObject({
      id: 'outer-isle-sinker', name: '바깥섬의 봉돌', grade: 'rare', zone: 'southatlantic',
      materialName: '그을린 봉돌', effects: { biteWaitCut: 0.1 },
    });
    expect(a.system).toBeUndefined();
    expect(a.lore).toBe('바깥섬 등의 그을린 자리에서 떼어 낸 돌을 깎아 만든 봉돌이다. 섬의 낚시꾼들은 이 봉돌을 단 줄 아래로 물고기들이 바깥섬 그늘을 찾아가듯 금세 모여든다고 한다.');
  });

  it('네임드 의뢰마다 그 네임드의 유물이 있다', () => {
    for (const q of BOUNTIES.filter(row => row.difficulty === 'named')) {
      expect(artifactOfNamed(q.targetFish!), q.id).toBeDefined();
    }
  });

  it('해역의 유물 목록은 그 해역 네임드의 유물이다', () => {
    expect(artifactsOfZone('southatlantic').map(a => a.namedId)).toEqual(['adamastor', 'jasconius']);
    expect(artifactsOfZone('pacific')).toHaveLength(1);
  });

  it('로어에 손으로 적은 수치가 없다', () => {
    for (const a of ARTIFACTS) {
      expect(a.lore).not.toMatch(/\d/);
      expect(artifactById(a.id)?.name).toBe(a.name);
    }
  });

  it('교환 재료 10종은 연결 유물 로어와 구별되는 전용 설명을 가진다', () => {
    const expected: Record<string, string> = {
      'mat-abyss-lantern': '어두운 검회색 표면에 굵은 소금기가 하얗게 말라붙어 있다. 가장자리의 잔 톱니가 아직 무뎌지지 않았고, 바싹 굳은 이빨을 쥔 손바닥이 서늘해진다.',
      'mat-wreck-compass': '놋쇠 뚜껑의 경첩이 푸른 녹으로 굳어 열리지 않는다. 유리에 낀 이끼를 손등으로 훔쳐 내자, 고인 물 너머에서 붉은 바늘 끝이 미세하게 떨린다.',
      'mat-varuna-weight': '꼭지 구멍에 젖은 노끈 자투리가 감긴 채 붉은 녹이 온몸을 덮었다. 틈새를 손끝으로 쓸어내리면 마른 소금 가루가 부서지며 무게를 새긴 낡은 홈이 드러난다.',
      'mat-elder-scale': '들쭉날쭉 부러진 골판 조각의 모서리가 손끝에 거칠다. 겉면 틈새마다 하얀 따개비가 다닥다닥 붙어 있고, 깨진 뼈 단면에는 아직 검은 물기가 가시지 않았다.',
      'mat-clouded-mirror': '뒷면 은칠이 소금물에 벗겨져 거울면 위로 얼룩이 길게 번졌다. 소매로 겉물기를 닦아 내도, 유리 안쪽에는 물안개 낀 듯 희뿌연 윤곽만 비친다.',
      'mat-scorched-sinker': '돌결 깊숙이 배어든 까만 그을음이 바닷물을 털어 낸 뒤에도 그대로 남았다. 손끝에 검은 재가 묻어나며, 낚싯줄을 꿰던 구멍 가장자리만 반들거린다.',
      'mat-salted-vertebra': '두 손으로 감싸 쥘 만큼 굵고 허연 등뼈가 소금에 절어 빳빳하다. 표면을 덮은 소금 막이 손끝에 닿을 때마다 마른 조개껍데기처럼 서걱거린다.',
      'mat-wet-sargasso-rope': '거친 올 사이로 바닷말 줄기가 엉겨 붙어 밧줄 타래가 한층 무겁다. 물을 한껏 머금은 채 갑판에 놓이자마자, 꼬인 틈에서 짠물이 배어 나온다.',
      'mat-frozen-anchor': '돌돌 말린 닻줄이 얼어붙은 채 놓여 있다. 매듭마다 박힌 얼음이 풀리지 않고 그대로 굳어 있다. 녹기 전에는 묶인 채로 무게만으로 바닥을 누른다.',
      'mat-mossy-sinker': '건져 올린 그물추가 이끼에 덮인 채 놓여 있다. 겉은 미끄럽고 차갑게 젖어 손에 무겁다. 닦고 매달기 전이라 어디에도 쓰이지 않은 채 놓여 있다.',
    };
    expect(Object.fromEntries(ARTIFACTS.map(a => [a.materialId, a.materialDescription]))).toEqual(expected);
    for (const a of ARTIFACTS) {
      expect(a.materialDescription.trim().length, a.materialId).toBeGreaterThan(0);
      expect(a.materialDescription, a.materialId).not.toBe(a.lore);
      expect(a.materialDescription, a.materialId).not.toMatch(/[·—–\d]/);
    }
  });
});

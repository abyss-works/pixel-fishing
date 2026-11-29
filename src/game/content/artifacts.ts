// 유물 레지스트리 — 네임드마다 하나씩 제공한다.
// 유물은 네임드 토벌로 얻은 교환 재료(수치는 items 축)로 맞바꾼 영구 소유물이다.
// 슬롯·장착이 없어 소유 목록(state.artifacts)이 곧 효과다. 효과 수치는 data에 두고
// 문장(로어·효과 설명)에는 손으로 숫자를 적지 않는다 — UI가 data에서 뽑는다.
// 행 추가 = 여기 1행 (무결성은 artifacts.test가 자동 검증).
import type { RarityId } from './rarity.js';
import type { FormId } from './fish.js';
import type { BountyZone } from './bounties.js';

export interface ArtifactEffects {
  /** 항해 속도 가산율 (예: 0.03 = +3%) */
  sail?: number;
  /** 네임드 결투 가속 단위 감소율 — 가속 배수에 (1 − 값)을 곱한다 (예: 0.1 = 10% 감소) */
  duelSpeedupCut?: number;
  /** 입질 대기 감소율 — 유효 입질 대기(최소·최대)에 (1 − 값)을 곱한다 (예: 0.1 = 10% 감소) */
  biteWaitCut?: number;
  /** 일반 등급 가중치 감소율 — 일반 등급 가중치에 (1 − 합)을 곱한다 (예: 0.1 = 10% 감소) */
  commonWeightCut?: number;
  /** 희귀 이상 가중치 증가율 — 희귀·영웅·전설 등급 가중치에 (1 + 값)을 곱한다 (예: 0.1 = +10%) */
  rareWeight?: number;
  /** 영웅 이상 가중치 증가율 — 영웅·전설 등급 가중치에 (1 + 값)을 곱한다 (예: 0.2 = +20%) */
  epicWeight?: number;
  /** 가방 용량 증가율 — 배 기본 가방 용량에 (1 + 합)을 곱한다 (예: 0.1 = +10%) */
  bagCap?: number;
  /** 폼 가중치 — 전역 기본 가중치(돌연변이 1 : 일반 3) 기준 Lv1 값이다. 돌연변이 가중치가 기본보다 올린 몫(여기서는 +25%)이
   *  레벨 계수로 커진다. 이 유물을 가지면 해역의 폼 가중치 오버라이드는 무시하고, 전역 기본 가중치의 돌연변이 쪽에 그 비율을 곱해 쓴다 */
  mutationWeight?: Record<FormId, number>;
}

/** 요리 효과 — 조리 규칙이 읽는 유물 효과. 값은 Lv1 기준이고 레벨 계수가 곱해진다 */
export interface ArtifactCookEffects {
  /** 요리를 조리할 때 1개마다 하나 더 완성될 확률 (예: 0.1 = 10%) */
  extraCookChance: number;
}

/** 전설 유물의 고정 효과 — 레벨이 없고 보너스와 페널티가 함께 적용된다 */
export interface ArtifactSystemEffects {
  /** 네임드 토벌 하루 상한 가산 (예: 1 = +1회) */
  namedCapBonus?: number;
  /** 네임드 토벌 골드 보상 감소율 — 골드에만 붙고 교환 재료 수는 그대로다 (예: 0.3 = 30% 감소) */
  namedRewardCut?: number;
  /** 동시 장착 가능한 미끼 슬롯 추가 수 (예: 1 = +1칸) */
  extraBaitSlots?: number;
  /** 미끼 지속 시간 감소율 — 미끼 슬롯 지속에 (1 − 값)을 곱한다 (예: 0.5 = 50% 감소) */
  baitDurationCut?: number;
}

/** 유물 최고 레벨 — 희귀와 영웅 유물이 Lv1에서 여기까지 오른다 */
export const ARTIFACT_MAX_LEVEL = 5;
/** 레벨 계수 — 인덱스 0이 Lv1. Lv1 효과(또는 효과가 더해 주는 몫)에 곱한다 */
export const ARTIFACT_LEVEL_COEF: readonly number[] = [1, 1.25, 1.5, 1.75, 2];
/** 그 레벨로 올릴 때 드는 교환 재료 수 (Lv2부터 1, 2, 4, 8) */
export const artifactLevelCost = (toLevel: number): number => 2 ** (toLevel - 2);

export interface Artifact {
  id: string;
  name: string;
  zone: BountyZone;
  /** 이 유물을 주는 네임드 id — 네임드마다 유물이 하나다 */
  namedId: string;
  /** 유물 급 — 희귀가 기본이고, 낚시·결투 결과를 바꾸는 유물은 영웅, 시스템을 바꾸는 유물은 전설이다 (일반은 두지 않는다) */
  grade: RarityId;
  /** 교환 재료 — items 축 id/이름/전용 로어. 네임드 토벌 시 1개 지급, 교환 시 1개 소모 */
  materialId: string;
  materialName: string;
  materialDescription: string;
  lore: string;
  effects: ArtifactEffects;
  /** 요리 효과 — 요리 규칙이 읽는다. 없으면 요리에 영향이 없다 */
  cook?: ArtifactCookEffects;
  /** 전설 유물의 고정 효과 — 전설만 둔다 */
  system?: ArtifactSystemEffects;
}

/** 레벨이 있는 유물인가 — 희귀와 영웅만 레벨이 있고 전설은 효과가 고정이다 */
export const artifactHasLevel = (a: Pick<Artifact, 'grade'>): boolean => a.grade !== 'legendary';

export const ARTIFACTS: readonly Artifact[] = [
  // id는 세이브의 소유 목록·재료 스택이 참조하므로 개명 전 값을 유지한다
  { id: 'abyss-angler', namedId: 'megalodon', name: '해구의 이빨', zone: 'pacific', grade: 'epic',
    materialId: 'mat-abyss-lantern', materialName: '돌이 된 이빨',
    materialDescription: '어두운 검회색 표면에 굵은 소금기가 하얗게 말라붙어 있다. 가장자리의 잔 톱니가 아직 무뎌지지 않았고, 바싹 굳은 이빨을 쥔 손바닥이 서늘해진다.',
    lore: '해구 바닥에 돌처럼 쌓여 있던 거대한 이빨이다. 이 이빨을 지닌 배와 맞붙으면 깊은 곳의 것들도 더 큰 것을 떠올리고 몸을 사린다.',
    effects: { duelSpeedupCut: 0.1 } },
  { id: 'wreck-compass', namedId: 'leviathan', name: '침선의 나침반', zone: 'seasia', grade: 'rare',
    materialId: 'mat-wreck-compass', materialName: '이끼 낀 나침반',
    materialDescription: '놋쇠 뚜껑의 경첩이 푸른 녹으로 굳어 열리지 않는다. 유리에 낀 이끼를 손등으로 훔쳐 내자, 고인 물 너머에서 붉은 바늘 끝이 미세하게 떨린다.',
    lore: '코론 침선의 선실에서 건져 올린 나침반이다. 바다가 자리를 고쳐 누운 밤에도 바늘은 새로 열린 물길을 먼저 가리킨다.',
    effects: { sail: 0.1 } },
  { id: 'varuna-scale', namedId: 'ananta', name: '진주 상인의 저울', zone: 'indian', grade: 'rare',
    materialId: 'mat-varuna-weight', materialName: '녹슨 저울추',
    materialDescription: '꼭지 구멍에 젖은 노끈 자투리가 감긴 채 붉은 녹이 온몸을 덮었다. 틈새를 손끝으로 쓸어내리면 마른 소금 가루가 부서지며 무게를 새긴 낡은 홈이 드러난다.',
    lore: '진주 자루를 이 저울에 달아 묶으면, 다시 풀 때 가끔 한 알이 더 나왔다.',
    effects: {}, cook: { extraCookChance: 0.1 } },
  { id: 'elder-scale', namedId: 'elder-sixgill', name: '코모로의 골판', zone: 'madagascar', grade: 'epic',
    materialId: 'mat-elder-scale', materialName: '깨진 골판',
    materialDescription: '들쭉날쭉 부러진 골판 조각의 모서리가 손끝에 거칠다. 겉면 틈새마다 하얀 따개비가 다닥다닥 붙어 있고, 깨진 뼈 단면에는 아직 검은 물기가 가시지 않았다.',
    lore: '코모로 심해 바닥에서 떨어져 나온 골판 조각이다. 오래된 것이 아직 살아 있는 바다의 것이라, 지닌 자의 그물에는 남들과 다른 개체가 더 자주 걸린다.',
    effects: { mutationWeight: { variant: 1.25, normal: 3 } } },
  { id: 'mami-wata-mirror', namedId: 'adamastor', name: '마미 와타의 거울', zone: 'southatlantic', grade: 'legendary',
    materialId: 'mat-clouded-mirror', materialName: '흐려진 손거울',
    materialDescription: '뒷면 은칠이 소금물에 벗겨져 거울면 위로 얼룩이 길게 번졌다. 소매로 겉물기를 닦아 내도, 유리 안쪽에는 물안개 낀 듯 희뿌연 윤곽만 비친다.',
    lore: '이 손거울을 월비스베이항 어부들은 물의 여인 마미 와타의 거울이라 부른다. 거울을 뱃머리에 건 배는 같은 날 거울에 비친 물길을 따라 다시 나간다. 그 배의 선주는 수배판에서 받은 값을 조금 떼어 뱃전 너머로 던진다.',
    effects: {}, system: { namedCapBonus: 1, namedRewardCut: 0.3 } },
  { id: 'outer-isle-sinker', namedId: 'jasconius', name: '바깥섬의 봉돌', zone: 'southatlantic', grade: 'rare',
    materialId: 'mat-scorched-sinker', materialName: '그을린 봉돌',
    materialDescription: '돌결 깊숙이 배어든 까만 그을음이 바닷물을 털어 낸 뒤에도 그대로 남았다. 손끝에 검은 재가 묻어나며, 낚싯줄을 꿰던 구멍 가장자리만 반들거린다.',
    lore: '바깥섬 등의 그을린 자리에서 떼어 낸 돌을 깎아 만든 봉돌이다. 섬의 낚시꾼들은 이 봉돌을 단 줄 아래로 물고기들이 바깥섬 그늘을 찾아가듯 금세 모여든다고 한다.',
    effects: { biteWaitCut: 0.1 } },
  { id: 'gloucester-vertebra', namedId: 'gloucester-serpent', name: '글로스터의 등마디', zone: 'northatlantic', grade: 'epic',
    materialId: 'mat-salted-vertebra', materialName: '소금 절인 등마디',
    materialDescription: '두 손으로 감싸 쥘 만큼 굵고 허연 등뼈가 소금에 절어 빳빳하다. 표면을 덮은 소금 막이 손끝에 닿을 때마다 마른 조개껍데기처럼 서걱거린다.',
    lore: '아조레스 해령의 연승 줄에 매달려 올라온 소금 절인 등마디다. 이것을 뱃머리에 두면 흔한 떼고기들이 먼저 비켜서고, 깊은 물의 귀한 것들이 바늘 가까이 다가온다.',
    effects: { rareWeight: 0.1 } },
  { id: 'sargasso-net', namedId: 'guabancex', name: '사르가소의 그물망', zone: 'northatlantic', grade: 'legendary',
    materialId: 'mat-wet-sargasso-rope', materialName: '젖은 모자반 밧줄',
    materialDescription: '거친 올 사이로 바닷말 줄기가 엉겨 붙어 밧줄 타래가 한층 무겁다. 물을 한껏 머금은 채 갑판에 놓이자마자, 꼬인 틈에서 짠물이 배어 나온다.',
    lore: '버뮤다 모자반 숲에서 건져 올린 질긴 밧줄을 엮어 만든 그물망이다. 촘촘히 걸어 둔 그물코 사이로 서로 다른 미끼를 나란히 매달아 함께 내릴 수 있다. 대신 바닷물이 그물 사이로 거세게 스며들어 미끼의 냄새와 기운은 여느 때보다 훨씬 빨리 씻겨 나간다.',
    effects: {}, system: { extraBaitSlots: 1, baitDurationCut: 0.5 } },
  { id: 'floe-anchor', namedId: 'kalupiruk', name: '빙연의 닻줄', zone: 'arctic', grade: 'rare',
    materialId: 'mat-frozen-anchor', materialName: '얼어붙은 닻줄',
    materialDescription: '돌돌 말린 닻줄이 얼어붙은 채 놓여 있다. 매듭마다 박힌 얼음이 풀리지 않고 그대로 굳어 있다. 녹기 전에는 묶인 채로 무게만으로 바닥을 누른다.',
    lore: '얼음 가장자리에서 끌어 올린 닻줄을 풀어 말린 것이다. 매듭 사이마다 소금기가 하얗게 남아 있다. 이 닻줄을 쓴 배는 얼음 사이에서 노를 덜 저었다.',
    effects: { sail: 0.1 } }, // shortcut: 임시 효과(이동 속도 +10), 확정 효과로 교체할 때 걷어낸다
  { id: 'fjord-sinker', namedId: 'aupallovik', name: '협만의 그물추', zone: 'arctic', grade: 'epic',
    materialId: 'mat-mossy-sinker', materialName: '이끼 낀 그물추',
    materialDescription: '건져 올린 그물추가 이끼에 덮인 채 놓여 있다. 겉은 미끄럽고 차갑게 젖어 손에 무겁다. 닦고 매달기 전이라 어디에도 쓰이지 않은 채 놓여 있다.',
    lore: '협만 어귀에서 건져 올린 그물추를 닦아 매단 것이다. 표면에는 작은 불빛 같은 점액 자국이 남아 있다. 이 추를 단 그물은 바람 멎은 밤에도 가라앉는 법이 없었다.',
    effects: { epicWeight: 0.2 } },
];

const ARTIFACT_BY_ID = new Map(ARTIFACTS.map(a => [a.id, a]));

/** id → 유물. 없는 id는 undefined */
export const artifactById = (id: string): Artifact | undefined => ARTIFACT_BY_ID.get(id);

/** 네임드의 유물 — 네임드마다 하나다. 없는 id는 undefined */
export const artifactOfNamed = (namedId: string): Artifact | undefined =>
  ARTIFACTS.find(a => a.namedId === namedId);

/** 해역의 유물 목록 — 그 해역 네임드의 유물이 레지스트리 순서로 나온다 */
export const artifactsOfZone = (zone: BountyZone): Artifact[] =>
  ARTIFACTS.filter(a => a.zone === zone);

// 수역 데이터 — 새 수역 추가 시 여기 행 추가만으로 SpotId까지 자동 확장
// boatTier 0 = 배 없이 가능(마을), 1+ = 대양(배 필요). region = **legacy 열**(admin 표기용) —
// 게임 로직의 그룹핑은 구역 데이터가 정본이다. 불변 데이터.
// powerReq = 낚싯대 파워 요구량(stats.rodPower). 진입 레벨을 파워 리터럴로 적고 주석에 레벨을 둔다
// (환산식 10+(Lv-1)*5 — stats.powerOfLevel과 같은 식).
// data가 game을 import하면 game→data 순환이 생겨 층서(game > data)가 깨진다.
// 미달이면 그 수역에서 존이 사라지고 일반 가중치 벌점을 받는다(stats.powerZones 참조).
// rarityWeight = 등급 가중치 수역 오버라이드(합 50000 기준) — 희귀·영웅·전설을 모두 명시하고 일반은 나머지다.
// 없는 수역은 지역 단계 프리셋을 쓴다(등급 가중치 규칙 모듈 참조).
import type { RarityPermyriad } from './rarityWeights.js';
import type { FormId } from './fish.js';

const DATA = [
  { id: 'pond',  name: '마을 연못',  boatTier: 0, region: 'village', powerReq: 10 }, // Lv1
  { id: 'river', name: '마을 강',    boatTier: 0, region: 'village', powerReq: 20 }, // Lv3
  // 해역 표시명은 구역명과 분리한다. 같은 구역을 가리키는 두 이름이 섞이지 않게
  // 일반 수역은 '연안' 접미어를 둔다.
  { id: 'sea',   name: '태평양 연안',    boatTier: 1, region: 'ocean', powerReq: 35 }, // Lv6
  { id: 'deep',  name: '마리아나 해구', boatTier: 2, region: 'ocean', powerReq: 55 }, // Lv10
  // 동남아&오세아니아 — 일반 수역 없이 특화 3수역(어군은 특화에만 둔다)
  { id: 'dragonhole',  name: '드래곤 홀',         boatTier: 3, region: 'seasia', powerReq: 75 }, // Lv14
  { id: 'coron',       name: '코론 침선 지대',    boatTier: 3, region: 'seasia', powerReq: 95, // Lv18
    rarityWeight: { rare: 2000, epic: 900, legendary: 100 } },
  { id: 'barrierreef', name: '그레이트 배리어 리프', boatTier: 3, region: 'seasia', powerReq: 115, // Lv22
    rarityWeight: { rare: 2300, epic: 0, legendary: 300 } }, // 영웅 어종 없음
  // 1-3 인도양 — 지역당 수역 2개 원칙(일반 연안 + 특화) 복귀. powerReq는 낚싯대 Lv를
  // powerOfLevel로 환산한 파워다. 인도양 연안 Lv26, 남인도양 Lv31, 모잠비크 해협 Lv36, 코모로 심해 Lv41.
  // 배 게이트: 1-2 동남아를 **건너뛰고** 인도양으로 넘어가려면
  // tier5(증기선)가 필요하다. 즉 1-2의 말라카 트리거는 requiredBoat 4에서 5로 올라야 하고,
  // 인도양 연안은 tier5 소비 · 남인도양은 tier6 소비다("같은 배로 오래 머물러도 무방" —
  // 여러 해역을 한 번에 탐험하는 느낌).
  { id: 'indian',      name: '인도양 연안',   boatTier: 5, region: 'indian',
    powerReq: 135 }, // Lv26 환산 (10+(26-1)*5)
  { id: 'southindian', name: '남인도양',     boatTier: 6, region: 'indian',
    powerReq: 160 }, // Lv31 환산
  // 1-4 마다가스카르 — 일반 연안(모잠비크 해협) + 특화 심해(코모로 심해). 두 수역 모두 tier7 한 척으로
  // 연다(수역 간 EV 격차가 작아 두 번째 배를 두지 않았다). 등급 가중치 덮어쓰기가 없어 지역 단계 프리셋을 따른다.
  { id: 'mozstrait',   name: '모잠비크 해협', boatTier: 7, region: 'madagascar',
    powerReq: 185 }, // Lv36 환산
  { id: 'comorodeep',  name: '코모로 심해',   boatTier: 7, region: 'madagascar',
    powerReq: 210 }, // Lv41 환산
  // 1-5 남대서양 — 특수 해역 둘(일반 연안 없음). 두 해역 모두 tier8 한 척으로 연다.
  // 등급 가중치 덮어쓰기가 없어 한 단계 이전 프리셋을 따른다.
  { id: 'benguela',    name: '남대서양 용승대', boatTier: 8, region: 'southatlantic',
    powerReq: 235 }, // Lv46 환산
  { id: 'sthelena',    name: '세인트헬레나',     boatTier: 8, region: 'southatlantic',
    powerReq: 265 }, // Lv52 환산
  // 1-6 북대서양 — 특수 해역 둘(일반 연안 없음). 두 해역 모두 tier9 한 척으로 연다.
  // 등급 가중치 덮어쓰기가 없어 최신 지역 프리셋을 따른다.
  { id: 'azores',      name: '아조레스 해령',   boatTier: 9, region: 'northatlantic',
    powerReq: 295 }, // Lv58 환산
  { id: 'bermuda',     name: '버뮤다 삼각지대', boatTier: 9, region: 'northatlantic',
    powerReq: 325 }, // Lv64 환산
  // 1-7 북극해 — 특수 해역 둘(일반 연안 없음). 두 해역 모두 tier10 극지쇄빙선 한 척으로 연다.
  // 최신 지역 프리셋을 따른다(등급 가중치 덮어쓰기 없음).
  { id: 'svalbard',    name: '스발바르 폴리냐', boatTier: 10, region: 'arctic',
    powerReq: 355 }, // Lv70 환산
  { id: 'greenlandfjord', name: '그린란드 피오르', boatTier: 10, region: 'arctic',
    powerReq: 390 }, // Lv77 환산
] as const;

export const EVENT_SPOTS = [
  {
    id: 'championship',
    name: '강태공 분지 호수',
    boatTier: 0,
    region: 'championship',
    powerReq: 105, // Lv20 환산
    rarityWeight: { rare: 2000, epic: 500, legendary: 100 },
  },
] as const;

export type SpotId = (typeof DATA)[number]['id'] | (typeof EVENT_SPOTS)[number]['id'];
export type SpotRegionId = (typeof DATA)[number]['region'] | (typeof EVENT_SPOTS)[number]['region'];

export interface Spot {
  id: SpotId;
  name: string;
  boatTier: number;
  region: SpotRegionId;
  /** 낚싯대 파워 요구량 — 생략 시 제한 없음. 미달 벌점은 stats.powerZones 참조 */
  powerReq?: number;
  /** 등급 가중치 수역 오버라이드(합 50000 기준) — 없으면 지역 단계 프리셋 */
  rarityWeight?: RarityPermyriad;
  /** 폼(일반·돌연변이) 가중치 수역 오버라이드 — 생략한 폼은 전역 기본 가중치를 따른다 */
  mutationWeight?: Partial<Record<FormId, number>>;
  /** 네임드 조우 가중치 수역 오버라이드 — 생략한 항목은 전역 기본 가중치를 따른다 */
  namedWeight?: Partial<Record<'named' | 'none', number>>;
}

export const SPOTS: readonly Spot[] = DATA;

/** id → 수역 행(이벤트 전용 수역 포함). 없는 id는 undefined (호출부 계약상 정상 클라이언트에선 나오지 않는다) */
export const spotById = (id: SpotId): Spot | undefined =>
  SPOTS.find(s => s.id === id) ?? (EVENT_SPOTS as readonly Spot[]).find(s => s.id === id);

/** 수역 요구 파워 — 미기재는 0(제한 없음). stats·actions의 게이트 판단이 이 단일 출처를 본다 */
export const powerReqOf = (id: SpotId): number => spotById(id)?.powerReq ?? 0;

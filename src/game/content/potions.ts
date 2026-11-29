// 비약 카탈로그 — 특수 소비 아이템 정의와 조회 헬퍼의 단일 정본.
// 행을 더하면 아이템 카탈로그와 가방·사용 규칙이 함께 인식한다.
// 상대경로 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버의 import 그래프에 포함된다.
import type { DisplayGradeId } from './rarity.js';

/** 비약이 올리는 행운 배수 대상 — 운세의 보너스 대상과 같은 3종 */
export type PotionLuckTarget = 'rarity' | 'sell' | 'named';

export interface PotionEffects {
  /** 대상별 독립 곱연산 배수 증가분 (예: 0.05 = ×1.05) */
  luck?: Readonly<Partial<Record<PotionLuckTarget, number>>>;
}

export interface Potion {
  id: string;
  name: string;
  grade: DisplayGradeId;
  description: string;
  duration: 'game-day';
  effects: PotionEffects;
}

export const POTIONS: readonly Potion[] = [
  {
    id: 'luck-small',
    name: '작은 바다 영약',
    grade: 'special',
    description: '엄지손가락만 한 작은 유리병에 맑은 물약이 담겨 있다. 물가로 나서기 전 어부들이 하루 조업이 순조롭길 바라며 마개를 열어 단숨에 비운다.',
    duration: 'game-day',
    effects: {
      luck: { rarity: 0.05, sell: 0.05, named: 0.05 },
    },
  },
];

export const POTION_BY_ID: ReadonlyMap<string, Potion> = new Map(POTIONS.map(p => [p.id, p]));

/** id → 비약. 없는 id나 비문자열 입력은 undefined */
export const potionById = (id: unknown): Potion | undefined =>
  typeof id === 'string' ? POTION_BY_ID.get(id) : undefined;

/** 등록된 비약 id인가 */
export const isPotionId = (id: unknown): id is string =>
  typeof id === 'string' && POTION_BY_ID.has(id);

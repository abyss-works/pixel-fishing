// 필드 배 배치 계산 — 단계별 필드용 배 그림 위에 사람을 세우고 이름표·말풍선 높이를 정한다. 그리기는 하지 않는다.
import {
  FIELD_BOAT_DECK_COL, FIELD_BOAT_FEET, FIELD_BOAT_H, FIELD_BOAT_SKIN_DECK_COL, FIELD_BOAT_SKIN_SPRITES,
  FIELD_BOAT_SPRITES, FIELD_BOAT_W, FIELD_BOAT_WATERLINE,
} from '../../../content/sprites/fieldBoatSprites.js';
import { opaqueBounds } from '../../../content/sprites/types.js';

/** 발에서 가장 높은 모자 끝까지 */
export const PERSON_TOP = 20;
/** 배 위 미리보기 캔버스(그림 단위) — 모자가 배 그림 맨 위 행 위로 나오는 만큼 위쪽 여유를 두고, (x, y)는 drawBoat에 넘길 배 가운데·수면 자리다 */
export const FIELD_BOAT_PREVIEW = (() => {
  const pad = PERSON_TOP - FIELD_BOAT_FEET;
  return { w: FIELD_BOAT_W, h: FIELD_BOAT_H + pad, x: FIELD_BOAT_W / 2, y: FIELD_BOAT_WATERLINE + pad };
})();
/** 이름표와 그 아래 가장 높은 것 사이 간격 */
const NAME_GAP = 3;
const ROCK_RATE = 2.2;
/** 닉네임 한 줄의 높이 — 길드 줄이 닉네임 아래에 붙을 때 닉네임이 올라가는 양 */
const GUILD_LINE = 8;
const BUBBLE_GAP = 10;

const tiers = Object.keys(FIELD_BOAT_SPRITES).map(Number);
const MIN_TIER = Math.min(...tiers), MAX_TIER = Math.max(...tiers);
const TOP_ROW: Record<number, number> = Object.fromEntries(
  tiers.map(t => [t, opaqueBounds(FIELD_BOAT_SPRITES[t].frames[0])!.minY]),
);
const SKIN_TOP_ROW: Record<string, number> = Object.fromEntries(
  Object.entries(FIELD_BOAT_SKIN_SPRITES).map(([id, sprite]) => [id, opaqueBounds(sprite.frames[0])!.minY]),
);

export interface FieldBoatLayout {
  /** 그림에 쓸 단계(범위 밖은 가장 가까운 단계) */
  tier: number;
  /** 배 그림 왼쪽 위 */
  left: number;
  top: number;
  /** 사람 발 자리 */
  footX: number;
  footY: number;
  /** 배 그림에서 첫 불투명 행 */
  boatTopRow: number;
  /** 이름표 글자 기준선 — 흔들림과 무관하다 */
  nameY: number;
}

/** (x, y)는 수면 위 배 가운데. 배 그림과 사람은 같은 흔들림을 따른다. facing=1이면 배 중심 X 기준으로 좌우 반전한다 */
export function fieldBoatLayout(
  tier: number,
  x: number,
  y: number,
  t: number,
  boatSkin?: string | null,
  facing: -1 | 1 = -1,
): FieldBoatLayout {
  const tr = Math.min(MAX_TIER, Math.max(MIN_TIER, Math.round(tier)));
  const activeSkin = tier >= 1 && boatSkin && Object.hasOwn(FIELD_BOAT_SKIN_SPRITES, boatSkin) ? boatSkin : null;
  const left = Math.floor(x) - FIELD_BOAT_W / 2;
  const rest = Math.floor(y) - FIELD_BOAT_WATERLINE;
  const top = Math.floor(y + Math.sin(t * ROCK_RATE)) - FIELD_BOAT_WATERLINE;
  const boatTopRow = activeSkin ? SKIN_TOP_ROW[activeSkin] : TOP_ROW[tr];
  const deckCol = activeSkin ? FIELD_BOAT_SKIN_DECK_COL[activeSkin] : FIELD_BOAT_DECK_COL[tr];
  const footCol = facing === 1 ? FIELD_BOAT_W - deckCol : deckCol;
  return {
    tier: tr, left, top,
    footX: left + footCol, footY: top + FIELD_BOAT_FEET,
    boatTopRow,
    nameY: Math.min(rest + FIELD_BOAT_FEET - PERSON_TOP, rest + boatTopRow) - NAME_GAP,
  };
}

/** 발에서 낚싯대 끝(손)까지의 높이 */
const HAND_UP = 13;

/** 사람 손 자리 — 낚싯줄이 나가고 낚은 물고기가 날아와 닿는 점 */
export function fieldBoatHand(l: Pick<FieldBoatLayout, 'footX' | 'footY'>): { x: number; y: number } {
  return { x: l.footX, y: l.footY - HAND_UP };
}

/** 닉네임·길드 줄·말풍선의 글자 기준선. 길드 줄이 있으면 그것이 이름표 자리에 오고 닉네임과 말풍선이 그만큼 올라간다 */
export function nameplateLayout(nameY: number, hasGuild: boolean): { nickY: number; guildY: number | null; bubbleY: number } {
  if (!hasGuild) return { nickY: nameY, guildY: null, bubbleY: nameY - BUBBLE_GAP };
  return { nickY: nameY - GUILD_LINE, guildY: nameY, bubbleY: nameY - GUILD_LINE - BUBBLE_GAP };
}

export interface WakeParticle {
  x: number;
  y: number;
  age: number;
  facing: -1 | 1;
}

export const WAKE_MAX_PARTICLES = 14;
export const WAKE_LIFETIME_S = 0.9;
export const WAKE_SPAWN_INTERVAL_S = 0.09;
const STERN_OFFSET_X = 18;

/** 프레임마다 선미 항적 입자의 수명을 갱신하고 이동 중이면 새 입자를 쌓는다 */
export function stepWakeTrail(
  prev: readonly WakeParticle[],
  prevAccum: number,
  input: { x: number; y: number; facing: -1 | 1; moving: boolean; dt: number },
): { trail: WakeParticle[]; accum: number } {
  const dt = Math.max(0, input.dt);
  const next: WakeParticle[] = [];
  for (const p of prev) {
    const age = p.age + dt;
    if (age < WAKE_LIFETIME_S) next.push({ ...p, age });
  }
  if (!input.moving) {
    return { trail: next, accum: WAKE_SPAWN_INTERVAL_S };
  }
  let accum = prevAccum + dt;
  if (accum >= WAKE_SPAWN_INTERVAL_S) {
    accum = 0;
    next.push({
      x: input.x - input.facing * STERN_OFFSET_X,
      y: input.y + 1,
      age: 0,
      facing: input.facing,
    });
    if (next.length > WAKE_MAX_PARTICLES) {
      next.splice(0, next.length - WAKE_MAX_PARTICLES);
    }
  }
  return { trail: next, accum };
}

// 액션 스키마 — 서버 요청의 런타임 화이트리스트다.
// GameAction 유니온과 1:1로 대응한다. 새 액션에는 스키마도 추가한다.
// 키 집합 일치는 계약 테스트로 검증한다.
// 클라는 이 모듈을 import하지 않는다 (타입도 필요 없음) — zod 런타임이 클라 번들에
// 타면 안 된다. 서버·테스트 전용.
//
// 상대 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 직접 불러온다.
import { z } from 'zod';
import type { GameAction } from './actions.js';
import { DEBUG_COMMAND_IDS } from './debug.js';
import type { DebugCommandId } from './debug.js';

// 판정 enum — 문자열 화이트리스트. 미지 값은 NaN 가중합 → 풀末尾 전설 확정으로
// 이어졌던 입력 경로이므로 여기서 null로 잘라 400 bad-action으로 돌린다.
const Judgment = z.enum(['perfect', 'good', 'normal', 'auto']);

const LocationRef = z.union([
  z.object({ kind: z.literal('region'), id: z.string() }),
  z.object({ kind: z.literal('base'), id: z.string() }),
]);

const DebugStepSchema = z.object({
  command: z.enum(DEBUG_COMMAND_IDS as [DebugCommandId, ...DebugCommandId[]]),
  args: z.record(z.string(), z.unknown()).optional(),
});

const schemas = {
  catch: z.object({
    type: z.literal('catch'), spot: z.string(), judgment: Judgment,
    biteElapsed: z.number().finite().nonnegative().optional(),
    forceEncounter: z.literal(true).optional(),
    forcePhase: z.enum(['day', 'night']).optional(),
  }),
  sell: z.object({ type: z.literal('sell'), uids: z.array(z.unknown()) }),
  upgradeRod: z.object({ type: z.literal('upgradeRod') }),
  buyBoat: z.object({ type: z.literal('buyBoat') }),
  setLocked: z.object({ type: z.literal('setLocked'), uids: z.array(z.unknown()), locked: z.boolean() }),
  autoLock: z.object({ type: z.literal('autoLock') }),
  setAutoLockOnCatch: z.object({ type: z.literal('setAutoLockOnCatch'), on: z.boolean() }),
  travel: z.object({ type: z.literal('travel'), to: LocationRef }),
  sendLetter: z.object({ type: z.literal('sendLetter'), text: z.string() }),
  redeemCoupon: z.object({ type: z.literal('redeemCoupon'), code: z.string() }),
  claimRelief: z.object({ type: z.literal('claimRelief'), code: z.string() }),
  claimMail: z.object({ type: z.literal('claimMail'), id: z.number().int().positive() }),
  // 개발 도구 명령 — 명령 id는 목록 화이트리스트, 인자 형태는 리듀서(reduceDebug)가 본다
  debug: z.object({
    type: z.literal('debug'),
    command: z.enum(DEBUG_COMMAND_IDS as [DebugCommandId, ...DebugCommandId[]]),
    args: z.record(z.string(), z.unknown()).optional(),
  }),
  debugBatch: z.object({
    type: z.literal('debugBatch'),
    steps: z.array(DebugStepSchema).min(1).max(50),
  }),
  debugSnapshot: z.object({ type: z.literal('debugSnapshot') }),
  dismissBaitRefund: z.object({ type: z.literal('dismissBaitRefund') }),
  extractEnergy: z.object({ type: z.literal('extractEnergy'), uids: z.array(z.string()) }),
  setEnergyTarget: z.object({ type: z.literal('setEnergyTarget'), spot: z.string(), on: z.boolean() }),
  resetEnergyTargets: z.object({ type: z.literal('resetEnergyTargets') }),
  cook: z.object({ type: z.literal('cook'), recipe: z.string(), count: z.number().int() }),
  cancelCook: z.object({ type: z.literal('cancelCook'), id: z.string() }),
  transmuteEnergy: z.object({ type: z.literal('transmuteEnergy'), from: z.string(), count: z.number().int() }),
  eat: z.object({ type: z.literal('eat'), item: z.string(), replaceSlot: z.enum(['bait', 'bait2']).optional() }),
  usePotion: z.object({ type: z.literal('usePotion'), id: z.string() }),
  seeTutorial: z.object({ type: z.literal('seeTutorial'), id: z.string() }),
  wearCostume: z.object({ type: z.literal('wearCostume'), costume: z.unknown() }),
  wearBoatSkin: z.object({ type: z.literal('wearBoatSkin'), boatSkin: z.unknown() }),
  wearOutfit: z.object({ type: z.literal('wearOutfit'), outfit: z.unknown() }),
  buyOutfit: z.object({ type: z.literal('buyOutfit'), outfit: z.unknown() }),
  changeClothes: z.object({ type: z.literal('changeClothes'), shirt: z.unknown(), pants: z.unknown() }),
  buyHat: z.object({ type: z.literal('buyHat'), hat: z.unknown() }),
  wearHat: z.object({ type: z.literal('wearHat'), hat: z.unknown() }),
  boot: z.object({ type: z.literal('boot'), buildId: z.unknown().optional() }),
  setNickname: z.object({ type: z.literal('setNickname'), nickname: z.unknown() }),
  acceptQuest: z.object({ type: z.literal('acceptQuest'), questId: z.string(), port: z.string() }),
  deliverBounty: z.object({ type: z.literal('deliverBounty'), questId: z.string() }),
  abandonQuest: z.object({ type: z.literal('abandonQuest'), questId: z.string() }),
  exchangeArtifact: z.object({ type: z.literal('exchangeArtifact'), artifact: z.string() }),
  levelUpArtifact: z.object({ type: z.literal('levelUpArtifact'), artifact: z.string() }),
  exhibit: z.object({ type: z.literal('exhibit'), uid: z.string(), slot: z.number().int().nullable() }),
  resolveChallenge: z.object({
    type: z.literal('resolveChallenge'),
    questId: z.string(), success: z.boolean(), hits: z.number(), misses: z.number(),
  }),
  claimAchievement: z.object({ type: z.literal('claimAchievement'), id: z.string() }),
  claimAllAchievements: z.object({ type: z.literal('claimAllAchievements') }),
  enterEventZone: z.object({ type: z.literal('enterEventZone'), eventId: z.string().optional() }),
  leaveEventZone: z.object({ type: z.literal('leaveEventZone') }),
  settleEventReward: z.object({ type: z.literal('settleEventReward'), eventId: z.string().optional() }),
  startIdle: z.object({ type: z.literal('startIdle'), spot: z.string() }),
  stopIdle: z.object({ type: z.literal('stopIdle'), supportsSlice: z.boolean().optional() }),
  settleIdle: z.object({ type: z.literal('settleIdle'), keepActive: z.boolean().optional(), supportsSlice: z.boolean().optional() }),
  import: z.object({ type: z.literal('import'), save: z.unknown() }),
};

// 리듀서 유니온과의 완전 일치 강제용 키 목록 — ACTION_TYPES와 대조한다.
export const ACTION_SCHEMA_TYPES = Object.keys(schemas) as (keyof typeof schemas)[];

const ActionSchema = z.discriminatedUnion('type', [
  schemas.catch, schemas.sell, schemas.upgradeRod, schemas.buyBoat,
  schemas.setLocked, schemas.autoLock, schemas.setAutoLockOnCatch, schemas.travel, schemas.sendLetter, schemas.redeemCoupon,
  schemas.claimRelief, schemas.claimMail, schemas.debug, schemas.debugBatch, schemas.debugSnapshot, schemas.dismissBaitRefund,
  schemas.extractEnergy, schemas.setEnergyTarget, schemas.resetEnergyTargets, schemas.cook, schemas.cancelCook, schemas.transmuteEnergy, schemas.eat, schemas.usePotion,
  schemas.boot, schemas.setNickname, schemas.acceptQuest,
  schemas.deliverBounty, schemas.abandonQuest, schemas.exchangeArtifact, schemas.levelUpArtifact, schemas.exhibit, schemas.resolveChallenge,
  schemas.claimAchievement, schemas.claimAllAchievements,
  schemas.enterEventZone, schemas.leaveEventZone, schemas.settleEventReward,
  schemas.startIdle, schemas.stopIdle, schemas.settleIdle,
  schemas.import, schemas.seeTutorial, schemas.wearCostume, schemas.wearBoatSkin, schemas.wearOutfit, schemas.buyOutfit, schemas.changeClothes, schemas.buyHat, schemas.wearHat,
]);

/** 미검증 body → GameAction. 실패는 null (호출자가 400 bad-action으로). */
export function parseAction(body: unknown): GameAction | null {
  const r = ActionSchema.safeParse(body);
  // spot: string → SpotId 좁히기는 리듀서·게이트(canFish)가 맡는다. 여기서 캐스팅하는
  // 이유는 스키마가 데이터 행(FISH/SPOTS) 추가에 딸려 바뀌지 않게 하기 위해서다.
  return r.success ? (r.data as GameAction) : null;
}

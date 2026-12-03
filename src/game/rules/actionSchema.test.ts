// 액션 스키마 검증 — 서버 요청의 유일한 화이트리스트다.
// 클라는 이 모듈의 런타임을 import하지 않는다 (타입만) — 번들에 zod가 타면 안 된다.
// 잘못된 judgment 문자열은 NaN 가중합으로 전설을 확정할 수 있어 입력을 검증한다.
import { describe, it, expect } from 'vitest';
import { parseAction, ACTION_SCHEMA_TYPES } from './actionSchema';
import { ACTION_TYPES } from './actions';

describe('parseAction', () => {
  it('알 수 없는 judgment를 거부한다 — 전설 확정 주입 차단', () => {
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: 'legendary-hax' })).toBeNull();
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: null })).toBeNull();
    expect(parseAction({ type: 'catch', spot: 'pond' })).toBeNull();
  });

  it('정상 catch 4판정을 통과시킨다', () => {
    for (const judgment of ['perfect', 'good', 'normal', 'auto']) {
      const a = parseAction({ type: 'catch', spot: 'pond', judgment });
      expect(a).toEqual({ type: 'catch', spot: 'pond', judgment });
    }
  });

  it('catch의 챔질 경과는 0 이상의 유한한 숫자일 때만 통과한다', () => {
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: 730 }))
      .toEqual({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: 730 });
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: 0 }))
      .toEqual({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: 0 });
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: -1 })).toBeNull();
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: Number.NaN })).toBeNull();
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: Number.POSITIVE_INFINITY })).toBeNull();
    expect(parseAction({ type: 'catch', spot: 'pond', judgment: 'good', biteElapsed: '730' })).toBeNull();
  });

  it('catch의 강제 조우·시간대 표시는 유효 값만 통과한다 — 허용 여부는 서버가 따로 판정한다', () => {
    expect(parseAction({ type: 'catch', spot: 'sea', judgment: 'auto', forceEncounter: true }))
      .toEqual({ type: 'catch', spot: 'sea', judgment: 'auto', forceEncounter: true });
    expect(parseAction({ type: 'catch', spot: 'sea', judgment: 'auto', forcePhase: 'night' }))
      .toEqual({ type: 'catch', spot: 'sea', judgment: 'auto', forcePhase: 'night' });
    expect(parseAction({ type: 'catch', spot: 'sea', judgment: 'normal', forcePhase: 'day' }))
      .toEqual({ type: 'catch', spot: 'sea', judgment: 'normal', forcePhase: 'day' });
    expect(parseAction({ type: 'catch', spot: 'sea', judgment: 'auto', forceEncounter: 'yes' })).toBeNull();
    expect(parseAction({ type: 'catch', spot: 'sea', judgment: 'auto', forcePhase: 'dawn' })).toBeNull();
  });

  it('debug는 목록에 있는 명령만 통과한다 — 인자 형태는 리듀서가 본다', () => {
    expect(parseAction({ type: 'debug', command: 'stats.set', args: { fame: 1 } }))
      .toEqual({ type: 'debug', command: 'stats.set', args: { fame: 1 } });
    expect(parseAction({ type: 'debug', command: 'bounty.clearTickets' })?.type).toBe('debug');
    expect(parseAction({ type: 'debug', command: 'dex.fill', args: { zone: 'village' } })?.type).toBe('debug');
    expect(parseAction({ type: 'debug', command: 'snapshot.restore', args: { snapshot: {} } })?.type).toBe('debug');
    expect(parseAction({ type: 'debug', command: 'bounty.expireTickets' })?.type).toBe('debug');
    expect(parseAction({ type: 'debug', command: 'bounty.ticketNearExpiry' })).toBeNull();
    expect(parseAction({ type: 'debug', command: 'gold.infinite' })).toBeNull();
    expect(parseAction({ type: 'adminSet', gold: 1 })).toBeNull();
    expect(parseAction({
      type: 'debugBatch',
      steps: [{ command: 'stats.set', args: { gold: 10 } }, { command: 'bounty.resetToday', args: { kind: 'named' } }],
    })?.type).toBe('debugBatch');
    expect(parseAction({ type: 'debugBatch', steps: [] })).toBeNull();
    expect(parseAction({ type: 'debugBatch', steps: [{ command: 'nope' }] })).toBeNull();
    expect(parseAction({ type: 'debugSnapshot' })).toEqual({ type: 'debugSnapshot' });
  });

  it('알 수 없는 type·비객체를 거부한다', () => {
    expect(parseAction({ type: 'fish', spot: 'pond', judgment: 'normal' })).toBeNull();
    expect(parseAction(null)).toBeNull();
    expect(parseAction('catch')).toBeNull();
  });

  it('스칼라 액션의 형태를 검증한다', () => {
    expect(parseAction({ type: 'sell', uids: ['a', 'b'] })?.type).toBe('sell');
    expect(parseAction({ type: 'sell', uids: 'a' })).toBeNull();
    expect(parseAction({ type: 'setLocked', uids: [], locked: true })?.type).toBe('setLocked');
    expect(parseAction({ type: 'setLocked', uids: [] })).toBeNull();
    expect(parseAction({ type: 'autoLock' })?.type).toBe('autoLock');
    expect(parseAction({ type: 'setAutoLockOnCatch', on: true })).toEqual({ type: 'setAutoLockOnCatch', on: true });
    expect(parseAction({ type: 'setAutoLockOnCatch', on: false })).toEqual({ type: 'setAutoLockOnCatch', on: false });
    expect(parseAction({ type: 'setAutoLockOnCatch', on: 'yes' })).toBeNull();
    expect(parseAction({ type: 'setAutoLockOnCatch' })).toBeNull();
    expect(parseAction({ type: 'sendLetter', text: 'hi' })?.type).toBe('sendLetter');
    expect(parseAction({ type: 'sendLetter', text: 7 })).toBeNull();
    expect(parseAction({ type: 'dismissBaitRefund' })).toEqual({ type: 'dismissBaitRefund' });
    expect(parseAction({ type: 'buyBait', bait: 'bait-rare' })).toBeNull();
    expect(parseAction({ type: 'setActiveBait', bait: null })).toBeNull();
  });

  it('요리 액션의 형태를 검증한다', () => {
    expect(parseAction({ type: 'extractEnergy', uids: ['a'] })).toEqual({ type: 'extractEnergy', uids: ['a'] });
    expect(parseAction({ type: 'extractEnergy', uids: [1] })).toBeNull();
    expect(parseAction({ type: 'extractEnergy' })).toBeNull();
    expect(parseAction({ type: 'setEnergyTarget', spot: 'indian', on: false }))
      .toEqual({ type: 'setEnergyTarget', spot: 'indian', on: false });
    expect(parseAction({ type: 'setEnergyTarget', spot: 'indian', on: 'no' })).toBeNull();
    expect(parseAction({ type: 'resetEnergyTargets' })).toEqual({ type: 'resetEnergyTargets' });
    expect(parseAction({ type: 'cook', recipe: 'cook-lunch-bite', count: 2 }))
      .toEqual({ type: 'cook', recipe: 'cook-lunch-bite', count: 2 });
    expect(parseAction({ type: 'cook', recipe: 'cook-lunch-bite', count: 1.5 })).toBeNull();
    expect(parseAction({ type: 'cook', recipe: 7, count: 1 })).toBeNull();
    expect(parseAction({ type: 'cancelCook', id: 'cook-1' })).toEqual({ type: 'cancelCook', id: 'cook-1' });
    expect(parseAction({ type: 'cancelCook' })).toBeNull();
    expect(parseAction({ type: 'cancelCook', id: 1 })).toBeNull();
    expect(parseAction({ type: 'transmuteEnergy', from: 'common', count: 2 }))
      .toEqual({ type: 'transmuteEnergy', from: 'common', count: 2 });
    expect(parseAction({ type: 'transmuteEnergy', from: 'common', count: 1.5 })).toBeNull();
    expect(parseAction({ type: 'transmuteEnergy', count: 1 })).toBeNull();
    expect(parseAction({ type: 'eat', item: 'cook-lunch-bite' })).toEqual({ type: 'eat', item: 'cook-lunch-bite' });
    expect(parseAction({ type: 'eat', item: 'cook-bait-rare', replaceSlot: 'bait' }))
      .toEqual({ type: 'eat', item: 'cook-bait-rare', replaceSlot: 'bait' });
    expect(parseAction({ type: 'eat', item: 'cook-bait-rare', replaceSlot: 'bait2' }))
      .toEqual({ type: 'eat', item: 'cook-bait-rare', replaceSlot: 'bait2' });
    expect(parseAction({ type: 'eat', item: 'cook-bait-rare', replaceSlot: 'lunch' })).toBeNull();
    expect(parseAction({ type: 'eat' })).toBeNull();
  });

  it('setNickname은 스키마를 통과한다 — 형태 검증은 리듀서 몫', () => {
    expect(parseAction({ type: 'setNickname', nickname: '날치' })?.type).toBe('setNickname');
    expect(parseAction({ type: 'setNickname', nickname: '__' })?.type).toBe('setNickname');
    expect(parseAction({ type: 'setNickname' })).toBeNull();
  });

  it('스키마 키 집합이 리듀서 유니온과 일치한다 — 드리프트 방지', () => {
    expect([...ACTION_SCHEMA_TYPES].sort()).toEqual([...ACTION_TYPES].sort());
  });

  it('옷장 액션은 형식이 맞아야 통과한다 — 값의 범위는 리듀서가 본다', () => {
    expect(parseAction({ type: 'wearOutfit', outfit: 'vest' })).toEqual({ type: 'wearOutfit', outfit: 'vest' });
    expect(parseAction({ type: 'buyOutfit', outfit: 'raincoat' })).toEqual({ type: 'buyOutfit', outfit: 'raincoat' });
    expect(parseAction({ type: 'changeClothes', shirt: 1, pants: 2 })).toEqual({ type: 'changeClothes', shirt: 1, pants: 2 });
    expect(parseAction({ type: 'buyHat', hat: 'cap-red' })).toEqual({ type: 'buyHat', hat: 'cap-red' });
    expect(parseAction({ type: 'wearHat', hat: null })).toEqual({ type: 'wearHat', hat: null });
    expect(parseAction({ type: 'wearBoatSkin', boatSkin: 'angler-raft' })).toEqual({ type: 'wearBoatSkin', boatSkin: 'angler-raft' });
    expect(parseAction({ type: 'wearBoatSkin', boatSkin: null })).toEqual({ type: 'wearBoatSkin', boatSkin: null });
    expect(parseAction({ type: 'wearBoatSkin' })).toBeNull();
    expect(parseAction({ type: 'buyHat' })).toBeNull();
    expect(parseAction({ type: 'wearHat' })).toBeNull();
    expect(parseAction({ type: 'wearOutfit' })).toBeNull();
    expect(parseAction({ type: 'buyOutfit' })).toBeNull();
    expect(parseAction({ type: 'changeClothes', shirt: 1 })).toBeNull();
  });

  it('업적 수령 액션의 형태를 검증한다', () => {
    expect(parseAction({ type: 'claimAchievement', id: 'spot-basic-sea' }))
      .toEqual({ type: 'claimAchievement', id: 'spot-basic-sea' });
    expect(parseAction({ type: 'claimAchievement' })).toBeNull();
    expect(parseAction({ type: 'claimAchievement', id: 1 })).toBeNull();
    expect(parseAction({ type: 'claimAllAchievements' })).toEqual({ type: 'claimAllAchievements' });
  });

  it('usePotion 액션의 형태를 검증한다', () => {
    expect(parseAction({ type: 'usePotion', id: 'luck-small' })).toEqual({ type: 'usePotion', id: 'luck-small' });
    expect(parseAction({ type: 'usePotion' })).toBeNull();
    expect(parseAction({ type: 'usePotion', id: 1 })).toBeNull();
  });

  it('라이브 이벤트 액션의 형태를 검증한다', () => {
    expect(parseAction({ type: 'enterEventZone' })).toEqual({ type: 'enterEventZone' });
    expect(parseAction({ type: 'enterEventZone', eventId: 'evt-2' })).toEqual({ type: 'enterEventZone', eventId: 'evt-2' });
    expect(parseAction({ type: 'enterEventZone', eventId: 1 })).toBeNull();
    expect(parseAction({ type: 'leaveEventZone' })).toEqual({ type: 'leaveEventZone' });
    expect(parseAction({ type: 'settleEventReward' })).toEqual({ type: 'settleEventReward' });
    expect(parseAction({ type: 'settleEventReward', eventId: 'evt-2' })).toEqual({ type: 'settleEventReward', eventId: 'evt-2' });
  });

  it('abandonQuest 액션의 형태를 검증한다', () => {
    expect(parseAction({ type: 'abandonQuest', questId: 'pacific-easy-common' }))
      .toEqual({ type: 'abandonQuest', questId: 'pacific-easy-common' });
    expect(parseAction({ type: 'abandonQuest' })).toBeNull();
    expect(parseAction({ type: 'abandonQuest', questId: 1 })).toBeNull();
  });

  it('서버 방치 큐 액션(startIdle·stopIdle·settleIdle)의 형태를 검증한다', () => {
    expect(parseAction({ type: 'startIdle', spot: 'sea' })).toEqual({ type: 'startIdle', spot: 'sea' });
    expect(parseAction({ type: 'startIdle' })).toBeNull();
    expect(parseAction({ type: 'startIdle', spot: 1 })).toBeNull();
    expect(parseAction({ type: 'stopIdle' })).toEqual({ type: 'stopIdle' });
    expect(parseAction({ type: 'stopIdle', supportsSlice: true })).toEqual({ type: 'stopIdle', supportsSlice: true });
    expect(parseAction({ type: 'stopIdle', supportsSlice: 'yes' })).toBeNull();
    expect(parseAction({ type: 'settleIdle' })).toEqual({ type: 'settleIdle' });
    expect(parseAction({ type: 'settleIdle', keepActive: true })).toEqual({ type: 'settleIdle', keepActive: true });
    expect(parseAction({ type: 'settleIdle', keepActive: true, supportsSlice: true }))
      .toEqual({ type: 'settleIdle', keepActive: true, supportsSlice: true });
    expect(parseAction({ type: 'settleIdle', keepActive: 'yes' })).toBeNull();
    expect(parseAction({ type: 'settleIdle', supportsSlice: 1 })).toBeNull();
  });
});

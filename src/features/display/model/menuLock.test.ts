import { describe, expect, it } from 'vitest';
import { COOKING_UNLOCK_BOAT } from '../../../game/content/cooking';
import { REJECT_TEXT } from '../../../game/rules/rules';
import { energyTabLock, facilityGuestAllowed, facilityProgress, GUEST_CHAT_NOTICE, GUEST_LOCK_DEFAULT_LINES, GUEST_LOCK_TEXT, guestLock, isMarkable, menuLock, progressLines, progressNote, UNVERIFIED_LOCK_TEXT } from './menuLock';
import type { GuestFeature } from './menuLock';
import { POLICY } from '../../../core/errors';

const base = { feature: '부엌', guestAllowed: true, progress: undefined };

describe('메뉴 카드 잠금 사유', () => {
  it('게스트에게 닫힌 기능은 게스트 잠금이다', () => {
    expect(menuLock({ ...base, account: 'guest', guestAllowed: false })).toEqual({ kind: 'guest', lines: [...GUEST_LOCK_DEFAULT_LINES] });
  });

  it('확인 실패 상태에서 계정 전용 기능은 확인 실패 잠금이다', () => {
    expect(menuLock({ ...base, account: 'unverified', guestAllowed: false })).toEqual({ kind: 'unverified', lines: [UNVERIFIED_LOCK_TEXT] });
  });

  it('게스트에게 열린 기능은 게스트나 확인 실패 상태에서도 계정 잠금이 걸리지 않는다', () => {
    expect(menuLock({ ...base, account: 'guest' })).toEqual({ kind: 'none' });
    expect(menuLock({ ...base, account: 'unverified' })).toEqual({ kind: 'none' });
  });

  it('계정이고 진행 조건을 채우지 못하면 구역 형식의 진행 조건 잠금이다', () => {
    expect(menuLock({ ...base, account: 'account', guestAllowed: false, progress: { met: false, boat: 5 } })).toEqual({
      kind: 'progress',
      lines: ['인도양 항로가 열리면 부엌을 쓸 수 있어요.', '인도양 항로는 증기선(5단계)부터 열려요.'],
    });
  });

  it('조사는 받침에 맞춘다', () => {
    const r = menuLock({ ...base, feature: '옷장', account: 'account', progress: { met: false, boat: 3 } });
    expect(r.kind === 'progress' && r.lines[0]).toBe('동남아 항로가 열리면 옷장을 쓸 수 있어요.');
  });

  it('진행 조건을 채웠으면 잠기지 않는다', () => {
    expect(menuLock({ ...base, account: 'account', progress: { met: true, boat: 5 } })).toEqual({ kind: 'none' });
  });

  it('게스트에게 진행 조건이 1단계보다 뒷단계이면 진행 조건 잠금만 반환한다', () => {
    const r = menuLock({ ...base, account: 'guest', guestAllowed: false, progress: { met: false, boat: 5 } });
    expect(r).toEqual({
      kind: 'progress',
      lines: ['인도양 항로가 열리면 부엌을 쓸 수 있어요.', '인도양 항로는 증기선(5단계)부터 열려요.'],
    });
  });

  it('게스트에게 진행 조건이 없거나 충족했거나 1단계 이하이면 게스트 잠금을 반환한다', () => {
    expect(menuLock({ ...base, account: 'guest', guestAllowed: false, progress: undefined })).toEqual({
      kind: 'guest', lines: [...GUEST_LOCK_DEFAULT_LINES],
    });
    expect(menuLock({ ...base, account: 'guest', guestAllowed: false, progress: { met: true, boat: 5 } })).toEqual({
      kind: 'guest', lines: [...GUEST_LOCK_DEFAULT_LINES],
    });
    expect(menuLock({ ...base, account: 'guest', guestAllowed: false, progress: { met: false, boat: 1 } })).toEqual({
      kind: 'guest', lines: [...GUEST_LOCK_DEFAULT_LINES],
    });
  });

  it('확인 실패 잠금과 진행 조건 잠금이 둘 다 걸리면 확인 실패 잠금이 우선한다', () => {
    const r = menuLock({ ...base, account: 'unverified', guestAllowed: false, progress: { met: false, boat: 5 } });
    expect(r).toEqual({ kind: 'unverified', lines: [UNVERIFIED_LOCK_TEXT] });
  });

  it('구역에 들어서는 배 단계가 아니면 던지지 않고 배 단계 형식 한 줄이다', () => {
    const r = menuLock({ ...base, account: 'account', progress: { met: false, boat: 4 } });
    expect(r.kind === 'progress' && r.lines).toHaveLength(1);
    expect(r.kind === 'progress' && r.lines[0]).toMatch(/^.+\(4단계\)(이|가) 되면 부엌을 쓸 수 있어요\.$/);
  });
});

describe('진행 조건 문안의 어순', () => {
  it('기능을 주제로 쓰면 첫 줄만 기능 이름이 앞에 온다', () => {
    expect(progressLines('부엌', 5, 'topic')).toEqual([
      '부엌은 인도양 항로가 열리면 쓸 수 있어요.',
      '인도양 항로는 증기선(5단계)부터 열려요.',
    ]);
    expect(progressLines('옷장', 3, 'topic')[0]).toBe('옷장은 동남아 항로가 열리면 쓸 수 있어요.');
  });
});

describe('진행 조건 문안의 서술부', () => {
  it('구역 항로 조건 뒤에 호출부의 서술부를 붙이고 배 단계 줄을 더한다', () => {
    expect(progressNote(5, '부엌에서 도시락과 미끼를 만들 수 있어요.')).toEqual([
      '인도양 항로가 열리면 부엌에서 도시락과 미끼를 만들 수 있어요.',
      '인도양 항로는 증기선(5단계)부터 열려요.',
    ]);
  });

  it('구역에 들어서는 배 단계가 아니면 배 단계 조건 한 줄이다', () => {
    const lines = progressNote(4, '쓸 수 있어요.');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^.+\(4단계\)(이|가) 되면 쓸 수 있어요\.$/);
  });
});

describe('거점 카드의 게스트 허용', () => {
  it('옷장은 게스트에게 닫혀 있고 작업대는 열려 있다(게스트 규칙 판정)', () => {
    expect(facilityGuestAllowed('wardrobe')).toBe(false);
    expect(facilityGuestAllowed('rod')).toBe(true);
  });

  it('부엌은 요리 액션이 계정 전용이라 게스트에게 닫혀 있다', () => {
    expect(facilityGuestAllowed('kitchen')).toBe(false);
  });

  it('여객선 빠른 이동은 마을 밖 이동이라 게스트에게 닫혀 있다', () => {
    expect(facilityGuestAllowed('ferry')).toBe(false);
  });
});

describe('거점 카드의 진행 조건', () => {
  it('부엌은 요리가 열리는 배 단계부터 열린다', () => {
    expect(facilityProgress('kitchen', COOKING_UNLOCK_BOAT - 1)).toEqual({ met: false, boat: COOKING_UNLOCK_BOAT });
    expect(facilityProgress('kitchen', COOKING_UNLOCK_BOAT)).toEqual({ met: true, boat: COOKING_UNLOCK_BOAT });
  });

  it('여객선 빠른 이동은 배 1단계부터 열린다', () => {
    expect(facilityProgress('ferry', 0)).toEqual({ met: false, boat: 1 });
    expect(facilityProgress('ferry', 1)).toEqual({ met: true, boat: 1 });
    expect(menuLock({ account: 'account', guestAllowed: facilityGuestAllowed('ferry'), feature: '여객선', progress: facilityProgress('ferry', 0) })).toEqual({
      kind: 'progress',
      lines: ['조각배(1단계)가 되면 여객선을 쓸 수 있어요.'],
    });
    expect(menuLock({ account: 'guest', guestAllowed: facilityGuestAllowed('ferry'), feature: '여객선', progress: facilityProgress('ferry', 0) })).toEqual({
      kind: 'guest',
      lines: [...GUEST_LOCK_DEFAULT_LINES],
    });
  });

  it('진행 조건이 없는 카드는 조건을 내지 않는다', () => {
    expect(facilityProgress('wardrobe', 0)).toBeUndefined();
  });
});

describe('게스트에게 닫힌 화면 기능의 잠금 문안', () => {
  const closed: GuestFeature[] = ['quests', 'guild', 'friends', 'mailbox', 'chat', 'letter', 'nickname', 'player', 'events'];

  it('운세 메뉴 줄은 게스트와 확인 실패 상태에서도 열려 있어 창을 열 수 있다', () => {
    expect(guestLock('fortune', 'guest')).toBeNull();
    expect(guestLock('fortune', 'unverified')).toBeNull();
    expect(guestLock('fortune', 'account')).toBeNull();
  });

  it('게스트에게는 닫힌 기능마다 잠금 줄이 있고 계정을 연결한 사용자에게는 없다', () => {
    for (const feature of closed) {
      expect(guestLock(feature, 'guest'), feature).not.toBeNull();
      expect(guestLock(feature, 'account'), feature).toBeNull();
    }
  });

  it('표식은 열린 줄에만 켠다 - 잠긴 줄(게스트, 확인 실패)은 표식이 없다', () => {
    expect(isMarkable('fortune', 'guest')).toBe(true);
    for (const feature of closed) {
      expect(isMarkable(feature, 'account'), feature).toBe(true);
      expect(isMarkable(feature, 'guest'), feature).toBe(false);
      expect(isMarkable(feature, 'unverified'), feature).toBe(false);
    }
  });

  it('확인 실패 상태에서는 닫힌 모든 기능에 확인 실패 전용 문안을 돌려준다', () => {
    for (const feature of closed) {
      expect(guestLock(feature, 'unverified'), feature).toEqual([UNVERIFIED_LOCK_TEXT]);
    }
  });

  it('메뉴 줄, 플레이어 정보, 차단 목록, 닉네임은 공통 두 줄이다', () => {
    expect(GUEST_LOCK_DEFAULT_LINES).toEqual([
      '태평양 항로가 열리면 쓸 수 있어요.', '태평양 항로는 조각배(1단계)부터 열려요.']);
    for (const feature of ['quests', 'guild', 'friends', 'mailbox', 'player', 'nickname'] as const) {
      expect(guestLock(feature, 'guest'), feature).toEqual(GUEST_LOCK_DEFAULT_LINES);
    }
  });

  it('채팅과 편지는 첫 줄에 기능 이름을 더하고 둘째 줄은 태평양 항로 배 단계를 알린다', () => {
    expect(guestLock('chat', 'guest')).toEqual([
      '채팅은 태평양 항로가 열리면 쓸 수 있어요.', '태평양 항로는 조각배(1단계)부터 열려요.']);
    expect(guestLock('letter', 'guest')).toEqual([
      '편지는 태평양 항로가 열리면 쓸 수 있어요.', '태평양 항로는 조각배(1단계)부터 열려요.']);
  });

  it('채팅 거부 안내는 채팅 잠금 첫 줄 문구다', () => {
    expect(GUEST_CHAT_NOTICE).toBe('채팅은 태평양 항로가 열리면 쓸 수 있어요.');
  });

  it('계정 전용 거부 정책 문구는 공통 잠금 문장으로 시작한다', () => {
    expect(POLICY['account-only'].message.startsWith(GUEST_LOCK_TEXT)).toBe(true);
  });

  it('잠금 문안에 만든 뒤 계열 표현이 없다', () => {
    for (const feature of closed) expect((guestLock(feature, 'guest') ?? []).join(' '), feature).not.toMatch(/만든|만들/);
  });
});

describe('판매 창의 기운 얻기 탭 잠금', () => {
  it('게스트는 해금 전(5단계 미만)이면 진행 조건 잠금이고, 해금 뒤에는 게스트 잠금이다', () => {
    expect(energyTabLock('guest', COOKING_UNLOCK_BOAT)).toEqual({ kind: 'guest', lines: [...GUEST_LOCK_DEFAULT_LINES] });
    expect(energyTabLock('guest', COOKING_UNLOCK_BOAT - 1)).toEqual({
      kind: 'progress',
      lines: ['인도양 항로가 열리면 기운 얻기를 할 수 있어요.', '인도양 항로는 증기선(5단계)부터 열려요.'],
    });
  });

  it('확인 실패 상태는 해금 여부와 상관없이 확인 실패 잠금이다', () => {
    expect(energyTabLock('unverified', COOKING_UNLOCK_BOAT)).toEqual({ kind: 'unverified', lines: [UNVERIFIED_LOCK_TEXT] });
    expect(energyTabLock('unverified', COOKING_UNLOCK_BOAT - 1)).toEqual({ kind: 'unverified', lines: [UNVERIFIED_LOCK_TEXT] });
  });

  it('계정이 해금 전이면 구역 항로를 먼저 쓰고 배 단계를 보충하는 진행 조건 잠금이다', () => {
    expect(energyTabLock('account', COOKING_UNLOCK_BOAT - 1)).toEqual({
      kind: 'progress',
      lines: ['인도양 항로가 열리면 기운 얻기를 할 수 있어요.', '인도양 항로는 증기선(5단계)부터 열려요.'],
    });
  });

  it('해금 전 첫 줄은 규칙의 기운 얻기 거부 문구와 같다', () => {
    const lock = energyTabLock('account', COOKING_UNLOCK_BOAT - 1);
    expect(lock.kind === 'progress' && lock.lines[0]).toBe(REJECT_TEXT['energy-locked']);
  });

  it('계정이 해금했으면 잠기지 않는다', () => {
    expect(energyTabLock('account', COOKING_UNLOCK_BOAT)).toEqual({ kind: 'none' });
    expect(energyTabLock('account', COOKING_UNLOCK_BOAT + 1)).toEqual({ kind: 'none' });
  });
});

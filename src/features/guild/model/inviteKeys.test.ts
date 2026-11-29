import { describe, expect, it } from 'vitest';
import type { GuildInviteKeyView } from '../../../platform/api';
import {
  INVITE_KEY_LIMIT_NOTE, INVITE_KEY_RULE_TEXT, canCreateInviteKey, inviteKeyCopyText, inviteKeyRemainingText, inviteKeyRows,
} from './inviteKeys';

const key = (id: string, uid: string, over: Partial<GuildInviteKeyView> = {}): GuildInviteKeyView => ({
  id,
  uid,
  nick: uid === 'me' ? '나루' : '가람',
  createdAt: '2026-11-29T00:00:00.000Z',
  expiresAt: '2026-11-30T00:00:00.000Z',
  ...over,
});

describe('초대 링크 창 모델', () => {
  it('링크는 24시간 동안 여러 번 쓸 수 있고, 동시 상한은 한 길드원에 3개다', () => {
    expect(INVITE_KEY_RULE_TEXT).toBe('링크는 24시간 동안 유효하고 여러 번 쓸 수 있어요.');
    expect(INVITE_KEY_LIMIT_NOTE).toBe('이 길드원의 링크가 3개예요. 하나가 만료되거나 폐기되면 새 링크를 만들 수 있어요.');
  });

  it('남은 시간은 분 단위로 올려 세고, 지난 링크는 만료됨이다', () => {
    expect(inviteKeyRemainingText('2026-11-29T01:00:00.000Z', '2026-11-29T00:00:00.000Z')).toBe('1시간 남음');
    expect(inviteKeyRemainingText('2026-11-29T01:30:00.000Z', '2026-11-29T00:00:00.000Z')).toBe('1시간 30분 남음');
    expect(inviteKeyRemainingText('2026-11-29T00:05:00.000Z', '2026-11-29T00:00:00.000Z')).toBe('5분 남음');
    expect(inviteKeyRemainingText('2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z')).toBe('만료됨');
  });

  it('목록은 만든 사람, 내 링크 여부, 폐기 권한, 남은 시간을 싣는다', () => {
    const rows = inviteKeyRows([key('i1', 'me'), key('i2', 'other')], {
      myUid: 'me', myRole: 'leader', nowISO: '2026-11-29T12:00:00.000Z',
    });
    expect(rows).toEqual([
      { id: 'i1', maker: '나루', mine: true, canRevoke: true, remainingText: '12시간 남음' },
      { id: 'i2', maker: '가람', mine: false, canRevoke: true, remainingText: '12시간 남음' },
    ]);
    expect(inviteKeyRows([key('i2', 'other')], { myUid: 'me', myRole: 'member', nowISO: '2026-11-29T12:00:00.000Z' })[0])
      .toMatchObject({ mine: false, canRevoke: false });
    expect(inviteKeyRows([key('i3', 'other', { nick: null })], { myUid: 'me', myRole: 'member', nowISO: '2026-11-29T12:00:00.000Z' })[0])
      .toMatchObject({ maker: '이름 없음' });
  });

  it('새 링크 상한은 내가 만든 링크 수로 센다', () => {
    const mine = [key('i1', 'me'), key('i2', 'me')];
    expect(canCreateInviteKey(mine, 'me')).toBe(true);
    expect(canCreateInviteKey([...mine, key('i3', 'me')], 'me')).toBe(false);
    // 다른 사람 링크는 내 상한을 채우지 않는다
    expect(canCreateInviteKey([key('i4', 'other'), key('i5', 'other'), key('i6', 'other')], 'me')).toBe(true);
  });

  it('복사 문구는 권유 문구 다음 줄에 키를 붙인 링크를 둔다', () => {
    expect(inviteKeyCopyText('같이 가요', 'https://pf.dev', 'K7QX2MAB', 'InviteKey_0123456789ab'))
      .toBe('같이 가요\nhttps://pf.dev/g/K7QX2MAB#InviteKey_0123456789ab');
    expect(inviteKeyCopyText(null, 'https://pf.dev', 'K7QX2MAB', 'InviteKey_0123456789ab'))
      .toBe('나랑 같이 낚시하자!\nhttps://pf.dev/g/K7QX2MAB#InviteKey_0123456789ab');
  });
});

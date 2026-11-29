import { describe, expect, it } from 'vitest';
import {
  GUILD_INVITE_ACTIVE_LIMIT, GUILD_INVITE_KEY_TTL_MS, guildInviteExpiresAt, guildInviteLinkPath,
  guildInviteRemainingMs, joinOutcome, normalizeGuildInviteKey,
} from './guild';

describe('길드 초대 키 규칙', () => {
  it('키는 22자 base64url이고 앞뒤 공백만 다듬는다', () => {
    const key = 'aBcdefghij0123456789-_';
    expect(normalizeGuildInviteKey(` ${key} `)).toBe(key);
    expect(normalizeGuildInviteKey('short')).toBeNull();
    expect(normalizeGuildInviteKey(`${key}extra`)).toBeNull();
    expect(normalizeGuildInviteKey(`${key.slice(0, 21)}+`)).toBeNull();
    expect(normalizeGuildInviteKey(1)).toBeNull();
  });

  it('만료 시각은 발급 뒤 24시간이고 남은 시간은 0 아래로 내려가지 않는다', () => {
    const created = '2026-11-29T01:00:00.000Z';
    const expires = '2026-11-30T01:00:00.000Z';
    expect(GUILD_INVITE_KEY_TTL_MS).toBe(86_400_000);
    expect(GUILD_INVITE_ACTIVE_LIMIT).toBe(3);
    expect(guildInviteExpiresAt(created)).toBe(expires);
    expect(guildInviteRemainingMs(expires, created)).toBe(86_400_000);
    expect(guildInviteRemainingMs(expires, '2026-11-30T02:00:00.000Z')).toBe(0);
  });

  it('초대 링크는 코드 경로 뒤 fragment에 키를 붙인다', () => {
    expect(guildInviteLinkPath('ABCD2345', 'aBcdefghij0123456789-_')).toBe('/g/ABCD2345#aBcdefghij0123456789-_');
  });

  it('유효한 키만 승인 가입을 바로 가입으로 바꾸고 via 표시만으로는 바꾸지 않는다', () => {
    expect(joinOutcome('approval', 3, 'link', true)).toBe('join');
    expect(joinOutcome('approval', 3, 'link', false)).toBe('request');
    expect(joinOutcome('approval', 3, 'link')).toBe('request');
    expect(joinOutcome('closed', 3, 'link', true)).toBe('closed');
    expect(joinOutcome('approval', 10, 'link', true)).toBe('guild-full');
  });
});

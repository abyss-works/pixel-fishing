import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveUserOf } from './liveAuth.js';

const db = {} as never;
const deps = (guild: string | null, nick: string | null = '바다') => ({
  identityOf: async () => ({ nick, boat: 2, fame: 30, staff: false }),
  guildNameOf: async () => guild,
});

describe('실시간 연결 사용자', () => {
  it('길드 이름을 채운다', async () => {
    expect(await liveUserOf(db, { id: 'u1', email: 'a@b.c' }, deps('고래단'))).toEqual({
      uid: 'u1', nick: '바다', boat: 2, fame: 30, guest: false, staff: false, guild: '고래단',
    });
  });

  it('길드가 없으면 null이고 프로필이 없는 게스트는 기본 이름이다', async () => {
    expect(await liveUserOf(db, { id: 'u2', email: null }, deps(null, null))).toMatchObject({ nick: '낚시꾼', guest: true, guild: null });
  });

  it('내장 경로와 별도 실시간 파드 경로가 같은 함수를 쓴다', () => {
    for (const f of ['main.ts', 'realtimeMain.ts']) {
      expect(readFileSync(join(import.meta.dirname, f), 'utf-8')).toContain('liveUserOf(');
    }
  });
});

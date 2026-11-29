// 실시간 채널 연결 인증의 사용자 조립. 내장 경로와 별도 실시간 파드가 함께 쓴다.
import type { SessionUser } from '../_auth/session.js';
import type { Executor } from '../_db/client.js';
import { guildNameOf } from '../_data/guilds.js';
import { liveIdentity } from '../_data/profile.js';
import type { LiveUser } from './live.js';

const defaultDeps = { identityOf: liveIdentity, guildNameOf };

export async function liveUserOf(db: Executor, session: SessionUser, deps = defaultDeps): Promise<LiveUser> {
  const { nick, boat, fame, staff } = await deps.identityOf(db, session.id);
  // 프로필은 첫 액션에서 생긴다. 그 전에 연결한 게스트는 기본 이름으로 보인다
  return {
    uid: session.id, nick: nick ?? '낚시꾼', boat, fame, guest: session.email === null, staff: Boolean(staff),
    guild: await deps.guildNameOf(db, session.id),
  };
}

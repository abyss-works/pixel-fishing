// 서버 데이터 계층 경계 검사 — 표마다 쓰기를 맡는 저장 모듈은 하나이고, SQL과 드라이버는 저장 모듈과 DB 모듈에만 둔다.
// transaction 모드 풀러와 맞지 않는 사용(prepared statement, 세션 잠금)과 PostgREST 경유 DB 접근도 막는다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const API = join(import.meta.dirname, '..');

/** 쓰기 소유 — 저장 모듈 파일 → 그 모듈만 쓰는 표 */
const WRITE_OWNERS: Record<string, readonly string[]> = {
  '_data/save.ts': ['saves_current', 'fish_instances', 'records', 'saves'],
  '_data/profile.ts': ['profiles'],
  '_data/bounty.ts': ['bounty_accepts', 'bounty_clears', 'bounty_progress', 'bounty_tickets', 'bounty_licenses'],
  '_data/codes.ts': ['coupons', 'coupon_redemptions', 'reliefs'],
  '_data/events.ts': ['live_events', 'event_trio_progress', 'event_championship_scores', 'event_draws', 'event_reveals'],
  '_data/mail.ts': ['letters'],
  '_data/mailbox.ts': ['mails', 'admin_mail_idempotency'],
  '_data/mailAttachments.ts': ['mail_attachments'],
  '_data/blocks.ts': ['blocks'],
  '_data/chat.ts': ['chat_messages', 'chat_reports'],
  '_data/friends.ts': ['friends'],
  '_data/guilds.ts': ['guilds', 'guild_members', 'guild_join_requests', 'guild_contributions', 'guild_logs', 'guild_bonuses',
    'guild_bonus_donations', 'guild_member_enhancements', 'guild_rejoin_cooldowns', 'guild_invite_keys'],
  '_data/telemetry.ts': ['events'],
  '_data/activity.ts': ['play_sessions', 'user_active_days', 'daily_stats'],
  '_data/position.ts': ['last_positions'],
  '_data/consent.ts': ['consent_records'],
  '_data/achievements.ts': ['achievement_counters'],
  '_data/fortune.ts': ['daily_fortunes'],
  '_data/httpMetrics.ts': ['http_metrics_daily'],
  '_data/wsMetrics.ts': ['ws_metrics_daily'],
  '_data/clientMetrics.ts': ['client_metrics_daily'],
  '_data/notices.ts': ['notices'],
  '_data/widget.ts': ['widget_auth_codes', 'widget_tokens'],
  '_data/rank.ts': ['ranking_weekly_fame', 'ranking_weekly_sell_gold'],
  '_data/integrity.ts': ['integrity_states', 'integrity_events'],
  '_data/admin.ts': ['admins', 'admin_audit_logs'],
  // 마이그레이션 runner는 initContainer에서만 실행돼 런타임 서버 풀을 쓰지 않고, 적용 이력 표를 맡는다.
  '_server/migrationRunner.ts': ['schema_migrations'],
};

const MIGRATION_RUNNER_FILES = new Set(['migrate.ts', '_server/migrationRunner.ts']);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '_dbTest' || name === '__snapshots__' ? [] : sources(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

const files = sources(API).map(path => ({ path: relative(API, path).replaceAll('\\', '/'), src: readFileSync(path, 'utf8') }));
const WRITE = /\b(?:insert\s+into|update|delete\s+from)\s+public\.([a-z_]+)/gi;
const AUTH_WRITE = /\b(?:insert\s+into|update|delete\s+from)\s+auth\.([a-z_]+)/gi;
/** 인증 스키마(auth)를 쓰는 SQL을 가진 유일한 모듈(계정 모듈) */
const AUTH_OWNER = '_data/account.ts';

describe('서버 데이터 계층 경계', () => {
  it('표를 쓰는 SQL은 그 표의 소유 저장 모듈에만 있다', () => {
    const violations = files.flatMap(({ path, src }) =>
      [...src.matchAll(WRITE)].map(m => m[1]).filter(table => !(WRITE_OWNERS[path] ?? []).includes(table))
        .map(table => `${path} -> ${table}`));
    expect(violations).toEqual([]);
  });

  it('인증 스키마(auth)를 쓰는 SQL은 계정 모듈에만 있다', () => {
    const violations = files.filter(({ path }) => path !== AUTH_OWNER)
      .flatMap(({ path, src }) => [...src.matchAll(AUTH_WRITE)].map(m => `${path} -> ${m[1]}`));
    expect(violations).toEqual([]);
  });

  it('drizzle-orm 값과 pg 드라이버는 저장 모듈과 DB 모듈만 가져온다', () => {
    const violations = files
      .filter(({ path }) => !path.startsWith('_data/') && !path.startsWith('_db/') && !MIGRATION_RUNNER_FILES.has(path))
      .filter(({ src }) => /^import\s+(?!type\b)[^;]*from\s+'(?:drizzle-orm[^']*|pg)'/m.test(src))
      .map(({ path }) => path);
    expect(violations).toEqual([]);
  });

  it('transaction 모드 풀러와 맞지 않는 prepared statement와 세션 잠금을 쓰지 않는다', () => {
    const violations = files.filter(({ path, src }) => !MIGRATION_RUNNER_FILES.has(path) && /\.prepare\(|pg_advisory_lock\(|pg_try_advisory_lock\(/.test(src))
      .map(({ path }) => path);
    expect(violations).toEqual([]);
  });

  it('서버 코드는 질의 빌더 SDK로 표를 읽고 쓰지 않는다(SQL로만 읽고 쓴다)', () => {
    const violations = files.filter(({ src }) => /\.from\(\s*'[a-z_]+'\s*\)|\.rpc\(/.test(src)).map(({ path }) => path);
    expect(violations).toEqual([]);
  });
});

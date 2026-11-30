// 서버 무상태성(Stateless) 정적 가드 — 멀티 파드 환경에서 프로세스 메모리에 의존하는
// 모듈 수준 가변 Map/Set 캐시와 인메모리 속도 제한(createRateLimiter)의 신규 도입을 차단한다.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const API = join(import.meta.dirname, '..');

/**
 * 허용 예외 목록 — 요청 간 공유 상태가 아닌 기동 배선·연결 풀·단일 프로세스 폴백과
 * 위젯 허브만 이유와 함께 명시한다. 새 파일이나 이관이 끝난 파일(consent.ts, mailbox.ts 등)을 여기에 추가하지 않는다.
 */
const ALLOWLIST: Record<string, string> = {
  // 요청 내 비동기 작업 완료 대기 추적용(요청 간 캐시·상태 공유 없음, 종료 드레인 전용)
  '_server/afterResponse.ts': 'request-scoped promise tracking for graceful drain',
  // 공유 제한기가 저장소 미연결 때 쓰는 인메모리 제한기 구현
  '_server/rateLimit.ts': 'in-memory limiter kept as fallback for shared limiters',
  // 기동 시 1회 등록하는 위임·프로바이더 슬롯
  '_server/livePresence.ts': 'one-time provider slots registered at startup',
  '_server/opsRuntime.ts': 'one-time provider slots registered at startup',
  'widget/guard.ts': 'one-time widget disconnect registrar',
  '_server/clientMetrics.ts': 'beacon recorder registration pointer',
  // 프로세스 수명 동안 유지하는 연결·설정·원격 클라이언트
  '_server/main.ts': 'process-lifetime live hub handle and metrics timer',
  '_server/adminMain.ts': 'process shutdown flag',
  '_server/redisClient.ts': 'shared Redis connection singleton and log throttle',
  'clientMetrics.ts': 'shared Redis-backed rate limiter singleton',
  'observability.ts': 'lazy Sentry client singleton',
  '_db/client.ts': 'database connection pool',
  '_auth/session.ts': 'auth configuration singletons',
  // 위젯 SSE 허브는 프로세스 로컬 구독자 상태를 갖는다
  '_server/widgetHub.ts': 'widget SSE hub keeps process-local subscribers',
};

function collectApiSources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      return name === '_dbTest' || name === '__snapshots__' ? [] : collectApiSources(full);
    }
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [full] : [];
  });
}

const MODULE_LEVEL_COLLECTION = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*new\s+(?:Map|Set)\b/gm;
const MODULE_LEVEL_LET = /^(?:export\s+)?(?:let|var)\s+([A-Za-z_$][\w$]*)/gm;
const UPPER_CASE_CONST = /^[A-Z][A-Z0-9_]*$/;
const RATE_LIMITER_USE = /\bcreateRateLimiter\b/;

interface Violation {
  path: string;
  reasons: string[];
}

function findViolations(files: { path: string; src: string }[]): Violation[] {
  const violations: Violation[] = [];
  for (const { path, src } of files) {
    const reasons = new Set<string>();
    for (const match of src.matchAll(MODULE_LEVEL_COLLECTION)) {
      const varName = match[1];
      if (!UPPER_CASE_CONST.test(varName)) {
        reasons.add(`module-level mutable Map/Set (${varName})`);
      }
    }
    for (const match of src.matchAll(MODULE_LEVEL_LET)) {
      reasons.add(`module-level mutable let (${match[1]})`);
    }
    if (RATE_LIMITER_USE.test(src)) {
      reasons.add('createRateLimiter');
    }
    if (reasons.size > 0 && !(path in ALLOWLIST)) {
      violations.push({ path, reasons: [...reasons] });
    }
  }
  return violations;
}

describe('서버 무상태성 정적 가드', () => {
  const files = collectApiSources(API).map(full => ({
    path: relative(API, full).replaceAll('\\', '/'),
    src: readFileSync(full, 'utf8'),
  }));

  it('허용 목록 밖 서버 모듈에 모듈 수준 가변 Map/Set 캐시와 createRateLimiter가 없다', () => {
    expect(findViolations(files)).toEqual([]);
  });

  it('모듈 수준 let 싱글턴을 잡고 허용 예외 파일은 통과시킨다', () => {
    expect(findViolations([{ path: '_server/fake.ts', src: 'let hub = createHub();\n' }]))
      .toEqual([{ path: '_server/fake.ts', reasons: ['module-level mutable let (hub)'] }]);
    expect(findViolations([{ path: '_server/redisClient.ts', src: 'let singleton = null;\n' }])).toEqual([]);
  });

  it('이관 완료된 consent.ts와 mailbox.ts는 허용 목록에 없으며 허용 목록의 모든 경로가 실제 존재한다', () => {
    expect(ALLOWLIST).not.toHaveProperty('_data/consent.ts');
    expect(ALLOWLIST).not.toHaveProperty('_data/mailbox.ts');
    expect(ALLOWLIST).not.toHaveProperty('guildInvites.ts');
    for (const rel of Object.keys(ALLOWLIST)) {
      expect(existsSync(join(API, rel))).toBe(true);
    }
  });
});

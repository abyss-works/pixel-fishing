// 낡은 클라이언트·API 계약 버전 호환 판정 — HTTP API(426)와 실시간 채널 연결(4001)이 같은 기준을 쓴다.
import type { RequestHandler } from 'express';
import { APP_VERSION } from '../../src/version.js';
import {
  API_CONTRACT_VERSION,
  API_VERSION_HEADER,
  defaultMinSupportedApiVersion,
  parseApiContractVersion,
} from '../../src/shared/lib/apiVersion.js';

/** 클라이언트가 보낸 배포 식별자·릴리즈 버전·API 계약 버전. 보내지 않았으면 undefined다 */
export interface ClientBuild {
  build?: string | string[] | undefined;
  version?: string | string[] | undefined;
  apiVersion?: string | string[] | undefined;
}

export type ApiContractCheckResult =
  | { ok: true }
  | { ok: false; reason: 'api_version_unsupported'; minApiVersion: number; currentApiVersion: number };

export type ClientCompatibilityResult =
  | ApiContractCheckResult
  | { ok: false; reason: 'client_upgrade_required'; serverVersion: string };

export interface ApiVersionConfig {
  currentApiVersion: number;
  minSupportedApiVersion: number;
  minClientVersion: string | null;
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

function firstHeader(raw: string | string[] | undefined): string | undefined {
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val.trim() : undefined;
}

function parseSemver(raw: unknown): readonly [number, number, number] | null {
  if (typeof raw !== 'string') return null;
  const match = SEMVER_RE.exec(raw);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

/** 환경 변수에서 현재 API 계약 버전, 최소 지원 계약 버전(기본 N-1), 선택적 최소 클라이언트 버전을 해석한다 */
export function resolveApiVersionConfig(env: NodeJS.ProcessEnv = process.env): ApiVersionConfig {
  const currentApiVersion = parseApiContractVersion(env.API_CONTRACT_VERSION) ?? API_CONTRACT_VERSION;
  const rawMin = parseApiContractVersion(env.MIN_SUPPORTED_API_VERSION) ?? defaultMinSupportedApiVersion(currentApiVersion);
  const minSupportedApiVersion = Math.min(rawMin, currentApiVersion);
  const rawMinClient = env.MIN_CLIENT_VERSION?.trim();
  const minClientVersion = rawMinClient && parseSemver(rawMinClient) ? rawMinClient : null;
  return { currentApiVersion, minSupportedApiVersion, minClientVersion };
}

/** API 계약 버전 헤더만 단독으로 판정한다. 헤더가 생략된 이행기 요청은 계약 버전 1로 본다 */
export function evaluateApiContractOnly(
  apiVersion: string | string[] | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ApiContractCheckResult {
  const { currentApiVersion, minSupportedApiVersion } = resolveApiVersionConfig(env);
  if (apiVersion !== undefined) {
    const parsed = parseApiContractVersion(apiVersion);
    if (parsed === null || parsed < minSupportedApiVersion) {
      return { ok: false, reason: 'api_version_unsupported', minApiVersion: minSupportedApiVersion, currentApiVersion };
    }
    return { ok: true };
  }
  if (1 < minSupportedApiVersion) {
    return { ok: false, reason: 'api_version_unsupported', minApiVersion: minSupportedApiVersion, currentApiVersion };
  }
  return { ok: true };
}

/**
 * 클라이언트 호환성 판정.
 * - 비운영(DEPLOY_ENV !== 'production'): API 계약 버전(생략 시 1)을 먼저 검사하고, 이어서 BUILD_ID 일치를 대조한다.
 * - 운영(DEPLOY_ENV === 'production'): x-client-version 형식 → API 계약 버전(N-1 기본, 생략 시 1) → 선택적 MIN_CLIENT_VERSION 순으로 판정한다.
 */
export function evaluateClientCompatibility(
  input: ClientBuild,
  env: NodeJS.ProcessEnv = process.env,
): ClientCompatibilityResult {
  if (env.DEPLOY_ENV !== 'production') {
    const contract = evaluateApiContractOnly(input.apiVersion, env);
    if (!contract.ok) return contract;
    const expectedBuild = env.BUILD_ID ?? 'dev';
    if (firstHeader(input.build) !== expectedBuild) {
      return { ok: false, reason: 'client_upgrade_required', serverVersion: APP_VERSION };
    }
    return { ok: true };
  }

  const clientSemver = parseSemver(firstHeader(input.version));
  if (!clientSemver) {
    return { ok: false, reason: 'client_upgrade_required', serverVersion: APP_VERSION };
  }

  const contract = evaluateApiContractOnly(input.apiVersion, env);
  if (!contract.ok) return contract;

  const { minClientVersion } = resolveApiVersionConfig(env);
  if (minClientVersion !== null) {
    const minSemver = parseSemver(minClientVersion);
    if (minSemver && compareSemver(clientSemver, minSemver) < 0) {
      return { ok: false, reason: 'client_upgrade_required', serverVersion: APP_VERSION };
    }
  }
  return { ok: true };
}

/** 낡은 클라이언트 여부 요약(실시간 채널 업그레이드 등 불리언 호출부용) */
export function staleClient(input: ClientBuild): boolean {
  return !evaluateClientCompatibility(input).ok;
}

const API_VERSION_EXEMPT_PREFIXES: readonly string[] = [
  '/api/client-metrics',
  '/api/auth',
  '/api/admin',
  '/api/cron',
  '/api/widget',
];

function matchesPathPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** 헤더 없이 호출되는 헬스·비콘·인증·관리자·크론·위젯·공개 초대 미리보기 경로는 계약 버전 미들웨어에서 제외한다 */
export function isApiVersionExemptPath(method: string, path: string): boolean {
  const upper = method.toUpperCase();
  if (path === '/api/action' && (upper === 'GET' || upper === 'HEAD')) return true;
  if (API_VERSION_EXEMPT_PREFIXES.some(prefix => matchesPathPrefix(path, prefix))) return true;
  if (upper === 'GET' && path.startsWith('/api/guild-invites/')) return true;
  return false;
}

/**
 * `/api` 전역 계약 버전 검사 미들웨어.
 * 제외 경로와 `POST /api/action`(핸들러 내부에서 전체 클라이언트 호환성 판정 수행)을 제외한 모든 경로에서
 * 최소 지원 계약 버전 미만 요청을 426 `api_version_unsupported`로 차단한다.
 */
export function apiVersionGate(env?: NodeJS.ProcessEnv): RequestHandler {
  return (req, res, next) => {
    const path = `${req.baseUrl}${req.path}`;
    const method = req.method.toUpperCase();
    if (isApiVersionExemptPath(method, path) || (path === '/api/action' && method === 'POST')) {
      next();
      return;
    }
    const verdict = evaluateApiContractOnly(req.headers[API_VERSION_HEADER], env ?? process.env);
    if (!verdict.ok) {
      res.status(426).json({
        error: verdict.reason,
        minApiVersion: verdict.minApiVersion,
        currentApiVersion: verdict.currentApiVersion,
        server: APP_VERSION,
      });
      return;
    }
    next();
  };
}

// 클라이언트·API 계약 버전 호환성 판정 단위 테스트 — 운영 N-1 계약 호환, 선택적 MIN_CLIENT_VERSION, 비운영 BUILD_ID 대조 및 미들웨어 제외 경로를 검증한다.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '../../src/version.js';
import {
  apiVersionGate,
  assertValidApiVersionConfig,
  evaluateApiContractOnly,
  evaluateClientCompatibility,
  isApiVersionExemptPath,
  resolveApiVersionConfig,
  staleClient,
} from './clientBuild.js';

function bumpVersion(ver: string, part: 'major' | 'minor' | 'patch', delta: number): string {
  const [maj, min, pat] = ver.split('.').map(Number);
  if (part === 'major') return `${maj + delta}.${min}.${pat}`;
  if (part === 'minor') return `${maj}.${min + delta}.${pat}`;
  return `${maj}.${min}.${pat + delta}`;
}

describe('resolveApiVersionConfig / assertValidApiVersionConfig', () => {
  it('환경 변수가 비어 있으면 기본값(current=1, min=1, minClientVersion=null)을 반환한다', () => {
    expect(resolveApiVersionConfig({})).toEqual({
      currentApiVersion: 1,
      minSupportedApiVersion: 1,
      minClientVersion: null,
    });
  });

  it('런타임 환경 변수 API_CONTRACT_VERSION은 컴파일된 계약 버전을 덮어쓰지 않는다', () => {
    expect(resolveApiVersionConfig({ API_CONTRACT_VERSION: '2' })).toEqual({
      currentApiVersion: 1,
      minSupportedApiVersion: 1,
      minClientVersion: null,
    });
    expect(resolveApiVersionConfig({ API_CONTRACT_VERSION: '99' })).toEqual({
      currentApiVersion: 1,
      minSupportedApiVersion: 1,
      minClientVersion: null,
    });
  });

  it('MIN_SUPPORTED_API_VERSION이 생략되면 N-1 호환 기본값을 계산한다', () => {
    expect(resolveApiVersionConfig({}, 2)).toEqual({
      currentApiVersion: 2,
      minSupportedApiVersion: 1,
      minClientVersion: null,
    });
    expect(resolveApiVersionConfig({}, 3)).toEqual({
      currentApiVersion: 3,
      minSupportedApiVersion: 2,
      minClientVersion: null,
    });
    expect(resolveApiVersionConfig({ MIN_SUPPORTED_API_VERSION: '  ' }, 3)).toEqual({
      currentApiVersion: 3,
      minSupportedApiVersion: 2,
      minClientVersion: null,
    });
  });

  it('MIN_SUPPORTED_API_VERSION이 비정수·0·음수이거나 현재 계약 버전을 넘으면 예외를 던진다', () => {
    for (const raw of ['abc', '0', '-1', '1.5', '2']) {
      expect(() => resolveApiVersionConfig({ MIN_SUPPORTED_API_VERSION: raw })).toThrow(/MIN_SUPPORTED_API_VERSION/);
      expect(() => assertValidApiVersionConfig({ MIN_SUPPORTED_API_VERSION: raw })).toThrow(/MIN_SUPPORTED_API_VERSION/);
    }
    expect(() => resolveApiVersionConfig({ MIN_SUPPORTED_API_VERSION: '3' }, 2)).toThrow(/MIN_SUPPORTED_API_VERSION/);
    expect(assertValidApiVersionConfig({ MIN_SUPPORTED_API_VERSION: '2' }, 2)).toEqual({
      currentApiVersion: 2,
      minSupportedApiVersion: 2,
      minClientVersion: null,
    });
  });

  it('MIN_CLIENT_VERSION은 유효한 3자리 SemVer만 채택하고 미설정·공백은 null, 잘못된 비공백 값은 예외를 던진다', () => {
    expect(resolveApiVersionConfig({ MIN_CLIENT_VERSION: ' 0.22.5 ' }).minClientVersion).toBe('0.22.5');
    expect(resolveApiVersionConfig({}).minClientVersion).toBeNull();
    expect(resolveApiVersionConfig({ MIN_CLIENT_VERSION: '' }).minClientVersion).toBeNull();
    expect(resolveApiVersionConfig({ MIN_CLIENT_VERSION: '   ' }).minClientVersion).toBeNull();
    for (const raw of ['0.22', 'invalid']) {
      expect(() => resolveApiVersionConfig({ MIN_CLIENT_VERSION: raw })).toThrow(/Invalid MIN_CLIENT_VERSION/);
      expect(() => assertValidApiVersionConfig({ MIN_CLIENT_VERSION: raw })).toThrow(/Invalid MIN_CLIENT_VERSION/);
    }
  });
});

describe('evaluateClientCompatibility / staleClient', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('운영(DEPLOY_ENV=production)', () => {
    it('MIN_CLIENT_VERSION 미설정 시 서버 전용 패치(구 클라이언트 버전 + 호환 계약 버전)도 통과시킨다', () => {
      vi.stubEnv('DEPLOY_ENV', 'production');
      const prevPatch = '0.22.4';
      expect(evaluateClientCompatibility({ build: 'old-build', version: prevPatch, apiVersion: '1' }))
        .toEqual({ ok: true });
      expect(evaluateClientCompatibility({ build: 'any-build', version: APP_VERSION, apiVersion: '1' }))
        .toEqual({ ok: true });
      expect(staleClient({ build: 'old-build', version: '0.0.1', apiVersion: '1' })).toBe(false);
    });

    it('N-1 호환: currentApiVersion=2에서 MIN_SUPPORTED_API_VERSION 미설정 시 v1·v2 모두 통과한다', () => {
      const env = { DEPLOY_ENV: 'production' };
      expect(evaluateClientCompatibility({ version: APP_VERSION, apiVersion: '1' }, env, 2)).toEqual({ ok: true });
      expect(evaluateClientCompatibility({ version: APP_VERSION, apiVersion: '2' }, env, 2)).toEqual({ ok: true });
      // 헤더 없는 이행기 열린 탭도 계약 버전 1로 취급해 통과한다
      expect(evaluateClientCompatibility({ version: APP_VERSION }, env, 2)).toEqual({ ok: true });
    });

    it('호환 종료(cutover): currentApiVersion=2, MIN_SUPPORTED_API_VERSION=2이면 v1·생략은 api_version_unsupported로 거부하고 v2는 통과한다', () => {
      const env = { DEPLOY_ENV: 'production', MIN_SUPPORTED_API_VERSION: '2' };

      expect(evaluateClientCompatibility({ version: APP_VERSION, apiVersion: '1' }, env, 2)).toEqual({
        ok: false,
        reason: 'api_version_unsupported',
        minApiVersion: 2,
        currentApiVersion: 2,
      });
      expect(evaluateClientCompatibility({ version: APP_VERSION }, env, 2)).toEqual({
        ok: false,
        reason: 'api_version_unsupported',
        minApiVersion: 2,
        currentApiVersion: 2,
      });
      expect(evaluateClientCompatibility({ version: APP_VERSION, apiVersion: '2' }, env, 2)).toEqual({ ok: true });
    });

    it('MIN_CLIENT_VERSION이 설정되면 미만 클라이언트 버전을 client_upgrade_required로 거부하고 이상은 통과한다', () => {
      vi.stubEnv('DEPLOY_ENV', 'production');
      vi.stubEnv('MIN_CLIENT_VERSION', '0.22.5');

      expect(evaluateClientCompatibility({ version: '0.22.4', apiVersion: '1' })).toEqual({
        ok: false,
        reason: 'client_upgrade_required',
        serverVersion: APP_VERSION,
      });
      expect(evaluateClientCompatibility({ version: '0.22.5', apiVersion: '1' })).toEqual({ ok: true });
      expect(evaluateClientCompatibility({ version: '0.22.6', apiVersion: '1' })).toEqual({ ok: true });
    });

    it('롤링 배포 중 신 클라이언트 버전·신 계약 버전은 통과한다', () => {
      vi.stubEnv('DEPLOY_ENV', 'production');
      expect(evaluateClientCompatibility({ version: bumpVersion(APP_VERSION, 'patch', 1), apiVersion: '2' }))
        .toEqual({ ok: true });
      expect(evaluateClientCompatibility({ version: bumpVersion(APP_VERSION, 'minor', 1), apiVersion: '1' }))
        .toEqual({ ok: true });
      expect(evaluateClientCompatibility({ version: bumpVersion(APP_VERSION, 'major', 1), apiVersion: '1' }))
        .toEqual({ ok: true });
    });

    it('클라이언트 버전이 누락·비정상 형식이면 client_upgrade_required를 반환한다', () => {
      vi.stubEnv('DEPLOY_ENV', 'production');
      for (const version of [undefined, '', 'invalid', '0.21', '0.21.0.1']) {
        expect(evaluateClientCompatibility({ build: 'b', version, apiVersion: '1' })).toEqual({
          ok: false,
          reason: 'client_upgrade_required',
          serverVersion: APP_VERSION,
        });
      }
    });

    it('잘못된 apiVersion 헤더(abc·0·빈 문자열)는 api_version_unsupported를 반환한다', () => {
      vi.stubEnv('DEPLOY_ENV', 'production');
      for (const apiVersion of ['abc', '0', '-1', '']) {
        expect(evaluateClientCompatibility({ build: 'b', version: APP_VERSION, apiVersion })).toEqual({
          ok: false,
          reason: 'api_version_unsupported',
          minApiVersion: 1,
          currentApiVersion: 1,
        });
      }
    });
  });

  describe('프리뷰/비운영(DEPLOY_ENV!==production)', () => {
    it('BUILD_ID 불일치는 client_upgrade_required, apiVersion 미만은 api_version_unsupported를 반환한다', () => {
      vi.stubEnv('DEPLOY_ENV', 'preview');
      const expectedBuild = process.env.BUILD_ID ?? 'dev';

      expect(evaluateClientCompatibility({ build: expectedBuild, version: '0.0.1' })).toEqual({ ok: true });
      expect(evaluateClientCompatibility({ build: expectedBuild, version: '0.0.1', apiVersion: '1' })).toEqual({ ok: true });
      expect(evaluateClientCompatibility({ build: 'stale-build-id', version: APP_VERSION, apiVersion: '1' })).toEqual({
        ok: false,
        reason: 'client_upgrade_required',
        serverVersion: APP_VERSION,
      });
      expect(evaluateClientCompatibility({ build: undefined, version: APP_VERSION, apiVersion: '1' })).toEqual({
        ok: false,
        reason: 'client_upgrade_required',
        serverVersion: APP_VERSION,
      });

      const cutoverEnv = { DEPLOY_ENV: 'preview', BUILD_ID: expectedBuild, MIN_SUPPORTED_API_VERSION: '2' };
      expect(evaluateClientCompatibility({ build: expectedBuild, version: APP_VERSION, apiVersion: '1' }, cutoverEnv, 2)).toEqual({
        ok: false,
        reason: 'api_version_unsupported',
        minApiVersion: 2,
        currentApiVersion: 2,
      });
      expect(evaluateClientCompatibility({ build: expectedBuild, version: APP_VERSION }, cutoverEnv, 2)).toEqual({
        ok: false,
        reason: 'api_version_unsupported',
        minApiVersion: 2,
        currentApiVersion: 2,
      });
      expect(evaluateClientCompatibility({ build: expectedBuild, version: APP_VERSION, apiVersion: '2' }, cutoverEnv, 2)).toEqual({ ok: true });
    });
  });
});

describe('evaluateApiContractOnly / isApiVersionExemptPath / apiVersionGate', () => {
  it('evaluateApiContractOnly는 헤더 생략 시 1로 간주하고 최소 지원 버전과 비교한다', () => {
    expect(evaluateApiContractOnly(undefined, {})).toEqual({ ok: true });
    expect(evaluateApiContractOnly('1', {}, 2)).toEqual({ ok: true });
    expect(evaluateApiContractOnly(undefined, { MIN_SUPPORTED_API_VERSION: '2' }, 2)).toEqual({
      ok: false,
      reason: 'api_version_unsupported',
      minApiVersion: 2,
      currentApiVersion: 2,
    });
    expect(evaluateApiContractOnly('invalid', {})).toEqual({
      ok: false,
      reason: 'api_version_unsupported',
      minApiVersion: 1,
      currentApiVersion: 1,
    });
  });

  it('isApiVersionExemptPath는 비웹·헬스·인증·관리자·크론·위젯·공개 초대 미리보기만 제외한다', () => {
    expect(isApiVersionExemptPath('GET', '/api/action')).toBe(true);
    expect(isApiVersionExemptPath('GET', '/api/action/')).toBe(true);
    expect(isApiVersionExemptPath('HEAD', '/api/action')).toBe(true);
    expect(isApiVersionExemptPath('HEAD', '/api/action/')).toBe(true);
    expect(isApiVersionExemptPath('POST', '/api/action')).toBe(false);
    expect(isApiVersionExemptPath('POST', '/api/action/')).toBe(false);
    expect(isApiVersionExemptPath('POST', '/api/client-metrics')).toBe(true);
    expect(isApiVersionExemptPath('GET', '/api/auth')).toBe(true);
    expect(isApiVersionExemptPath('POST', '/api/auth/sign-in/anonymous')).toBe(true);
    expect(isApiVersionExemptPath('GET', '/api/admin')).toBe(true);
    expect(isApiVersionExemptPath('GET', '/api/admin/live')).toBe(true);
    expect(isApiVersionExemptPath('POST', '/api/cron/archive')).toBe(true);
    expect(isApiVersionExemptPath('GET', '/api/widget/summary')).toBe(true);
    expect(isApiVersionExemptPath('GET', '/api/guild-invites/ABCD2345')).toBe(true);
    expect(isApiVersionExemptPath('HEAD', '/api/guild-invites/ABCD2345')).toBe(true);
    expect(isApiVersionExemptPath('POST', '/api/guild-invites/ABCD2345')).toBe(false);
    expect(isApiVersionExemptPath('GET', '/api/me')).toBe(false);
    expect(isApiVersionExemptPath('GET', '/api/rank')).toBe(false);
    expect(isApiVersionExemptPath('POST', '/api/friends')).toBe(false);
  });

  it('apiVersionGate는 일반 API에 Vary: x-api-version을 붙이고 미지원 버전을 426 JSON으로 차단하며 제외 경로와 POST /api/action은 통과시킨다', () => {
    const gate = apiVersionGate({ MIN_SUPPORTED_API_VERSION: '2' }, 2);
    const run = (
      method: string,
      path: string,
      headers: Record<string, string> = {},
      initialVary?: string,
    ) => {
      let nextCalled = false;
      let statusCode = 0;
      let body: unknown = null;
      const resHeaders: Record<string, string> = initialVary ? { vary: initialVary } : {};
      const varyCalls: string[] = [];
      const req = { method, baseUrl: '/api', path: path.replace(/^\/api/, ''), headers };
      const res = {
        vary(field: string) {
          varyCalls.push(field);
          return res;
        },
        getHeader(name: string) { return resHeaders[name.toLowerCase()]; },
        setHeader(name: string, value: string) { resHeaders[name.toLowerCase()] = value; return res; },
        status(code: number) { statusCode = code; return res; },
        json(b: unknown) { body = b; return res; },
      };
      gate(req as never, res as never, () => { nextCalled = true; });
      return { nextCalled, statusCode, body, varyCalls };
    };

    expect(run('GET', '/api/me', { 'x-api-version': '1' })).toEqual({
      nextCalled: false,
      statusCode: 426,
      body: {
        error: 'api_version_unsupported',
        minApiVersion: 2,
        currentApiVersion: 2,
        server: APP_VERSION,
      },
      varyCalls: ['x-api-version'],
    });
    expect(run('GET', '/api/rank', { 'x-api-version': '2' })).toMatchObject({
      nextCalled: true,
      varyCalls: ['x-api-version'],
    });
    expect(run('GET', '/api/action')).toMatchObject({ nextCalled: true, varyCalls: [] });
    expect(run('POST', '/api/action', { 'x-api-version': '1' })).toMatchObject({ nextCalled: true, varyCalls: [] });
    expect(run('POST', '/api/client-metrics')).toMatchObject({ nextCalled: true, varyCalls: [] });
    expect(run('GET', '/api/guild-invites/ABCD2345')).toMatchObject({ nextCalled: true, varyCalls: [] });
    expect(run('GET', '/api/mail/attachments/00000000-0000-4000-8000-000000000001')).toMatchObject({ nextCalled: true, varyCalls: [] });
    expect(run('GET', '/api/widget/summary')).toMatchObject({ nextCalled: true, varyCalls: [] });
    expect(run('GET', '/api/admin/live')).toMatchObject({ nextCalled: true, varyCalls: [] });
  });

  it('apiVersionGate는 res.vary가 없는 응답 객체에서도 기존 Vary 헤더를 보존하며 x-api-version을 병합한다', () => {
    const gate = apiVersionGate({});
    const resHeaders: Record<string, string> = { vary: 'Accept-Encoding' };
    let nextCalled = false;
    const req = { method: 'GET', baseUrl: '/api', path: '/rank', headers: { 'x-api-version': '1' } };
    const res = {
      getHeader(name: string) { return resHeaders[name.toLowerCase()]; },
      setHeader(name: string, value: string) { resHeaders[name.toLowerCase()] = value; return res; },
      status() { return res; },
      json() { return res; },
    };
    gate(req as never, res as never, () => { nextCalled = true; });
    expect(nextCalled).toBe(true);
    expect(resHeaders.vary).toBe('Accept-Encoding, x-api-version');
  });
});

describe('apiVersionGate Express 통합', () => {
  let server: Server | null = null;

  afterEach(async () => {
    if (!server) return;
    const target = server;
    server = null;
    target.closeAllConnections();
    await new Promise<void>(resolve => target.close(() => resolve()));
  });

  async function startTestApp(): Promise<string> {
    const app = express();
    app.use('/api', apiVersionGate({ MIN_SUPPORTED_API_VERSION: '2' }, 2));
    app.get('/api/action', (_req, res) => { res.status(200).json({ ok: true }); });
    app.post('/api/action', (_req, res) => { res.status(200).json({ delegated: true }); });
    app.get('/api/guild-invites/:code', (req, res) => { res.status(200).json({ code: req.params.code }); });
    app.get('/api/ranking', (_req, res) => { res.status(200).json({ items: [] }); });

    server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject);
      server!.listen(0, '127.0.0.1', () => {
        server!.off('error', reject);
        resolve();
      });
    });
    const { port } = server.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  it('트레일링 슬래시가 붙은 /api/action/ (GET·HEAD·POST)와 /api/guild-invites/* (GET·HEAD)를 426 없이 통과·위임한다', async () => {
    const base = await startTestApp();

    const getAction = await fetch(`${base}/api/action/`);
    expect(getAction.status).toBe(200);

    const headAction = await fetch(`${base}/api/action/`, { method: 'HEAD' });
    expect(headAction.status).toBe(200);

    const postAction = await fetch(`${base}/api/action/`, {
      method: 'POST',
      headers: { 'x-api-version': '1' },
    });
    expect(postAction.status).toBe(200);
    expect(await postAction.json()).toEqual({ delegated: true });

    const getInvite = await fetch(`${base}/api/guild-invites/test-code`);
    expect(getInvite.status).toBe(200);
    expect(await getInvite.json()).toEqual({ code: 'test-code' });

    const headInvite = await fetch(`${base}/api/guild-invites/test-code`, { method: 'HEAD' });
    expect(headInvite.status).toBe(200);
  });

  it('GET /api/ranking은 Vary: x-api-version을 설정하고 미지원 버전에 426, 지원 버전에 200을 반환한다', async () => {
    const base = await startTestApp();

    const rejected = await fetch(`${base}/api/ranking`, {
      headers: { 'x-api-version': '1' },
    });
    expect(rejected.status).toBe(426);
    expect(rejected.headers.get('vary')?.toLowerCase()).toContain('x-api-version');
    expect(await rejected.json()).toEqual({
      error: 'api_version_unsupported',
      minApiVersion: 2,
      currentApiVersion: 2,
      server: APP_VERSION,
    });

    const accepted = await fetch(`${base}/api/ranking`, {
      headers: { 'x-api-version': '2' },
    });
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get('vary')?.toLowerCase()).toContain('x-api-version');
    expect(await accepted.json()).toEqual({ items: [] });
  });
});

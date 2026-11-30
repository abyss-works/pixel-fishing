// 존 추적 편차 분산 배치 cron 핸들러의 규약을 검사한다. 인증과 메서드 가드, 설정 없음 skip, 요약 응답,
// 실패 보고를 다룬다. 배치 실행과 DB는 모킹하고, 실제 집계·갱신은 실제 Postgres 테스트가 맡는다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../_data/integrityZone.js', () => ({ runZoneDispersion: vi.fn() }));
vi.mock('../_db/client.js', () => ({ database: vi.fn(() => ({ db: 'DB', withTransaction: 'TX' })) }));
vi.mock('../observability.js', () => ({ reportServerIssue: vi.fn(async () => undefined) }));
import handler from './integrity-zone.js';
import { runZoneDispersion } from '../_data/integrityZone.js';
import { reportServerIssue } from '../observability.js';

const BASE = {
  spanMax: 0.0063,
  runLength: 10,
  sessionGapMs: 19_800,
  pressureStep: 27,
  pressureLeak: 1.8,
  midPressure: 19,
  highPressure: 47,
  midModifier: 0.7,
  highModifier: 0.4,
};
const ZONE = { zoneWindowDays: 14, zoneMinSamples: 20, zoneStdMax: 0.02, zonePressureStep: 30 };

function mkRes() {
  const r = {
    statusCode: 0,
    body: null as unknown,
    status(code: number) { r.statusCode = code; return r; },
    json(b: unknown) { r.body = b; },
  };
  return r;
}

async function call(authorization: string | null = 'Bearer test-secret', method = 'GET') {
  const res = mkRes();
  await handler({ method, headers: authorization ? { authorization } : {} } as never, res as never);
  return res;
}

describe('api/cron/integrity-zone 핸들러', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', 'test-secret');
    vi.stubEnv('DATABASE_URL', 'postgres://user:pass@127.0.0.1:1/none');
    vi.mocked(runZoneDispersion).mockResolvedValue({ examined: 3, flagged: 1, updated: 1, skipped: 0 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(runZoneDispersion).mockReset();
    vi.mocked(reportServerIssue).mockClear();
  });

  it('GET 외 메서드는 405다', async () => {
    expect((await call('Bearer test-secret', 'POST')).statusCode).toBe(405);
    expect(runZoneDispersion).not.toHaveBeenCalled();
  });

  it('Authorization이 없거나 다르면 401이고 배치를 실행하지 않는다', async () => {
    expect((await call(null)).statusCode).toBe(401);
    expect((await call('Bearer wrong')).statusCode).toBe(401);
    expect(runZoneDispersion).not.toHaveBeenCalled();
  });

  it('CRON_SECRET이 설정되지 않았으면 어떤 헤더도 401이다', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call('Bearer ')).statusCode).toBe(401);
    expect(runZoneDispersion).not.toHaveBeenCalled();
  });

  it('가중치 설정이 없으면 배치를 끈 상태로 끝낸다', async () => {
    delete process.env.DRAW_WEIGHTING_CONFIG;
    const res = await call();
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, skipped: 'disabled' });
    expect(runZoneDispersion).not.toHaveBeenCalled();
  });

  it('존 추적 설정이 없는 기존 가중치 설정도 배치를 끈 상태로 끝낸다', async () => {
    vi.stubEnv('DRAW_WEIGHTING_CONFIG', JSON.stringify(BASE));
    const res = await call();
    expect(res.body).toEqual({ ok: true, skipped: 'disabled' });
    expect(runZoneDispersion).not.toHaveBeenCalled();
  });

  it('잘못된 가중치 설정도 배치를 끈 상태로 끝낸다', async () => {
    vi.stubEnv('DRAW_WEIGHTING_CONFIG', JSON.stringify({ ...BASE, ...ZONE, zoneMinSamples: 4 }));
    const res = await call();
    expect(res.body).toEqual({ ok: true, skipped: 'disabled' });
    expect(runZoneDispersion).not.toHaveBeenCalled();
  });

  it('배치를 실행하고 계정 식별자 없는 요약만 응답한다', async () => {
    vi.stubEnv('DRAW_WEIGHTING_CONFIG', JSON.stringify({ ...BASE, ...ZONE }));
    const res = await call();
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ examined: 3, flagged: 1, updated: 1, skipped: 0 });
    expect(runZoneDispersion).toHaveBeenCalledTimes(1);
    expect(runZoneDispersion).toHaveBeenCalledWith(
      { db: 'DB', withTransaction: 'TX' }, ZONE, expect.any(Function), expect.any(String),
    );
    expect(JSON.stringify(res.body)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
  });

  it('배치가 실패하면 500으로 응답하고 보고한다', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('DRAW_WEIGHTING_CONFIG', JSON.stringify({ ...BASE, ...ZONE }));
    const failure = new Error('aggregate failed');
    vi.mocked(runZoneDispersion).mockRejectedValue(failure);
    const res = await call();
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'integrity-zone-failed' });
    expect(reportServerIssue).toHaveBeenCalledWith('integrity-zone', failure);
    expect(JSON.parse((spy.mock.calls[0] as [string, string])[1])).toMatchObject({
      job: 'integrity-zone', stage: 'zone-dispersion', message: 'aggregate failed',
    });
    spy.mockRestore();
  });
});

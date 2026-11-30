// 예약 작업 — 콜드 아카이브를 매일 한 번 실행한다.
// 아카이브가 events를 옮기기 전에 일별 집계와 활동일을 그 events로 먼저 갱신한다. 집계가 실패하면 아카이브도 하지 않는다.
// 인증: 예약 실행기가 CRON_SECRET을 Authorization: Bearer로 첨부한다 — 불일치·부재는 401.
// ⚠️ Node (req,res) 시그니처를 사용한다. Web 표준 시그니처로 배포하면 요청이 모두 500으로 실패한다.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { runArchive } from '../cold-archive.js';
import { refreshDailyStats } from '../_data/activity.js';
import { database } from '../_db/client.js';
import { reportServerIssue } from '../observability.js';
import { inStage, logCronFailure } from '../cronFailure.js';

type Req = IncomingMessage;
type Res = ServerResponse & { status: (code: number) => Res; json: (b: unknown) => void };

function reqEnv(key: string): string {
  const v = process.env[key];
  if (!v) throw new Error(`missing env: ${key}`);
  return v;
}

export default async function handler(req: Req, res: Res): Promise<void> {
  if (req.method !== 'GET') { res.status(405).json({ error: 'method-not-allowed' }); return; }
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    res.status(401).json({ error: 'unauthorized' }); return;
  }
  try {
    reqEnv('DATABASE_URL');
    const now = new Date();
    const { db } = database();
    const days = await inStage('daily-stats', () => refreshDailyStats(db, now.toISOString()));
    console.log('== daily stats ==', JSON.stringify({ days }));
    const summary = await runArchive({
      db,
      r2AccountId: reqEnv('R2_ACCOUNT_ID'),
      r2Bucket: reqEnv('R2_BUCKET'),
      r2AccessKeyId: reqEnv('R2_ACCESS_KEY_ID'),
      r2SecretAccessKey: reqEnv('R2_SECRET_ACCESS_KEY'),
      r2Prefix: process.env.R2_PREFIX ?? 'pixel-fishing/cold',
      cutoffDays: Math.max(1, parseInt(process.env.ARCHIVE_CUTOFF_DAYS ?? '7', 10)),
      tmpDir: process.env.ARCHIVE_TMP_DIR ?? '/tmp',
    }, now);
    res.status(200).json(summary);
  } catch (e) {
    logCronFailure('archive', e, 'setup');   // 단계 표시가 없는 실패는 설정과 연결 준비 단계다
    await reportServerIssue('cold-archive', e);   // 실패를 알리고 CronJob 재시도가 이어진다 (스펙 3절)
    res.status(500).json({ error: 'archive-failed' });
  }
}

// 인증: 예약 실행기가 CRON_SECRET을 Authorization: Bearer로 첨부한다. 불일치와 부재는 401.
// ⚠️ Node (req,res) 시그니처를 사용한다. Web 표준 시그니처로 배포하면 요청이 모두 500으로 실패한다.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseIntegrityConfig, integrityStageOf, zoneDispersionConfigOf } from '../../src/game/rules/integrity.js';
import { database } from '../_db/client.js';
import { runZoneDispersion } from '../_data/integrityZone.js';
import { reportServerIssue } from '../observability.js';
import { inStage, logCronFailure } from '../cronFailure.js';

type Req = IncomingMessage;
type Res = ServerResponse & { status: (code: number) => Res; json: (b: unknown) => void };

export default async function handler(req: Req, res: Res): Promise<void> {
  if (req.method !== 'GET') { res.status(405).json({ error: 'method-not-allowed' }); return; }
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    res.status(401).json({ error: 'unauthorized' }); return;
  }
  try {
    const config = parseIntegrityConfig(process.env.DRAW_WEIGHTING_CONFIG);
    const zone = config ? zoneDispersionConfigOf(config) : null;
    if (!config || !zone) { res.status(200).json({ ok: true, skipped: 'disabled' }); return; }
    const { db, withTransaction } = database();
    const summary = await inStage('zone-dispersion', () => runZoneDispersion(
      { db, withTransaction }, zone, pressure => integrityStageOf(pressure, config), new Date().toISOString(),
    ));
    console.log('== integrity zone ==', JSON.stringify(summary));
    res.status(200).json(summary);
  } catch (e) {
    logCronFailure('integrity-zone', e, 'setup');
    await reportServerIssue('integrity-zone', e);
    res.status(500).json({ error: 'integrity-zone-failed' });
  }
}

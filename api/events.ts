// 라이브 이벤트 스냅샷 조회(GET /api/events)와 본인 결과 개봉·직접 뽑기(POST /api/events) 핸들러(Node 런타임).
// 비로그인은 401, 게스트는 GET에서 활성 요약 목록만 반환하고 POST 개봉은 403으로 차단한다.
//
// 주의: 시그니처는 Node 스타일(req, res)만 쓴다. default export = Node 시그니처.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { sessionOf } from './_auth/session.js';
import { EVENT_ID_PATTERN, loadEventsSnapshot, revealEventResult } from './_data/events.js';
import type { EventRevealFailureReason } from './_data/events.js';
import { database } from './_db/client.js';
import { notifyUser } from './_server/livePresence.js';
import { ApiError, toApiError } from './errors.js';
import { reportServerIssue } from './observability.js';

type Req = IncomingMessage & { body?: unknown };
type Res = ServerResponse & { status: (code: number) => Res; json: (body: unknown) => void };

function toRevealApiError(reason: EventRevealFailureReason): ApiError {
  switch (reason) {
    case 'account-only': return new ApiError(403, 'account-only');
    case 'restricted': return new ApiError(403, 'restricted');
    case 'not-found': return new ApiError(404, 'no-event');
    case 'event-not-ended': return new ApiError(409, 'event-not-ended');
    case 'reveal-expired': return new ApiError(410, 'reveal-expired');
    case 'not-eligible': return new ApiError(409, 'not-eligible');
    case 'pool-not-configured': return new ApiError(409, 'pool-not-configured');
  }
}

export default async function handler(req: Req, res: Res): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    if (req.method !== 'GET' && req.method !== 'POST') throw new ApiError(405, 'method-not-allowed');
    if (!process.env.DATABASE_URL) throw new ApiError(500, 'server-config');
    const session = await sessionOf(req.headers);
    if (!session) throw new ApiError(401, 'unauthorized');

    const { db } = database();
    const nowISO = new Date().toISOString();

    if (req.method === 'GET') {
      let snapshot;
      try {
        snapshot = await loadEventsSnapshot(db, session.id, session.email === null, nowISO);
      } catch (e) {
        throw new ApiError(500, 'db-read', {}, { cause: e });
      }
      res.status(200).json(snapshot);
      return;
    }

    if (session.email === null) throw new ApiError(403, 'account-only');
    const body = req.body !== null && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body as { op?: unknown; eventId?: unknown }
      : null;
    if (body?.op !== 'reveal' || typeof body.eventId !== 'string' || !EVENT_ID_PATTERN.test(body.eventId.trim())) {
      throw new ApiError(400, 'bad-event');
    }
    const eventId = body.eventId.trim();

    let outcome;
    try {
      outcome = await revealEventResult(db, session.id, false, eventId, nowISO);
    } catch (e) {
      throw new ApiError(500, 'db-write', {}, { cause: e });
    }
    if (!outcome.ok) throw toRevealApiError(outcome.reason);

    if (outcome.notifyMail) {
      notifyUser(session.id, { t: 'mail' });
    }

    let snapshot;
    try {
      snapshot = await loadEventsSnapshot(db, session.id, false, nowISO);
    } catch (e) {
      throw new ApiError(500, 'db-read', {}, { cause: e });
    }

    res.status(200).json({ eventId, reveal: outcome.reveal, snapshot });
  } catch (e) {
    const err = toApiError(e);
    if (err.status >= 500) await reportServerIssue(err.code, err.cause ?? err, err.context);
    res.status(err.status).json({ error: err.code });
  }
}

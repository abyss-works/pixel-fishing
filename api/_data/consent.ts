// 이용약관의 수락 기록 저장 모듈 — 계정, 문서, 판마다 한 행(consent_records)을 쓰고 읽는다.
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '../_db/client.js';
import { CONSENT_DOCUMENTS, consentInEffect, consentPolicy, consentRequired } from '../_auth/consentPolicy.js';
import type { ConsentChannel, ConsentPolicy } from '../_auth/consentPolicy.js';
import type { SessionUser } from '../_auth/session.js';
import { at } from './json.js';

/**
 * 그 계정이 그 판의 수락 대상 문서를 수락한 것으로 기록한다.
 * 만 14세 이상 확인은 두 수락 경로 모두 참으로 받는다. 이미 같은 판의 기록이 있으면 새로 쓰지 않는다.
 */
export async function recordConsent(db: Executor, uid: string, version: string, channel: ConsentChannel): Promise<void> {
  const values = CONSENT_DOCUMENTS.map(document => sql`(${uid}::uuid, ${document}, ${version}, true, ${channel})`);
  await db.execute(sql`insert into public.consent_records (user_id, document, version, age_confirmed, channel)
    values ${sql.join(values, sql`, `)} on conflict (user_id, document, version) do nothing`);
}

/** 그 계정이 그 판의 모든 문서를 수락했는가 */
export async function hasAcceptedVersion(db: Executor, uid: string, version: string): Promise<boolean> {
  const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int as n from public.consent_records
    where user_id = ${uid} and version = ${version} and document in (${sql.join(CONSENT_DOCUMENTS.map(document => sql`${document}`), sql`, `)})`);
  return rows[0].n === CONSENT_DOCUMENTS.length;
}

/** 계정 삭제에서 사용자의 수락 기록을 지운다 */
export async function deleteUserConsents(db: Executor, uid: string): Promise<void> {
  await db.execute(sql`delete from public.consent_records where user_id = ${uid}`);
}

/** 개발 전용 약관 동의 부여 SQL 조각 — 현재 약관 버전의 수락 대상 문서를 멱등 기록한다 */
export function grantDevConsentFragment(
  uid: string,
  nowISO: string,
  version: string = consentPolicy().version,
): SQL {
  const values = CONSENT_DOCUMENTS.map(
    document => sql`(${uid}::uuid, ${document}, ${version}, ${at(nowISO)}, true, 'confirm-screen')`,
  );
  return sql`insert into public.consent_records (user_id, document, version, accepted_at, age_confirmed, channel)
    values ${sql.join(values, sql`, `)}
    on conflict (user_id, document, version) do nothing`;
}

/** 개발 전용 약관 동의 삭제 SQL 조각 */
export function clearDevConsentFragment(uid: string): SQL {
  return sql`delete from public.consent_records where user_id = ${uid}::uuid`;
}

/** 개발 전용 약관 동의 전체 삭제 */
export async function devClearUserConsent(db: Executor, uid: string): Promise<void> {
  await db.execute(clearDevConsentFragment(uid));
}

/** 계정 정보 조회와 수락 응답이 담는 약관 상태 */
export interface ConsentStatus {
  /** 확인 화면을 보여야 하고 게임 요청을 받지 않는 계정인가 */
  required: boolean;
  /** 현재 판. 시행일 문자열이다 */
  version: string;
  /** 시행 시각(ISO, UTC) */
  effectiveAt: string;
}

/**
 * 이 사용자가 확인이 필요한 계정인가. 게스트가 아니고, 시행일이 됐고, 현재 판의 수락 기록이 없을 때다.
 * 게스트와 시행일 전은 기록을 읽지 않고 판정한다. 게이트와 실시간 채널이 모두 이 함수로 판정한다.
 */
export async function consentRequiredFor(db: Executor, who: { uid: string; guest: boolean }, policy: ConsentPolicy, now: Date): Promise<boolean> {
  if (who.guest || !consentInEffect(policy, now)) return false;
  const accepted = await hasAcceptedVersion(db, who.uid, policy.version);
  return consentRequired(policy, now, { guest: who.guest, accepted });
}

/** 사용자의 약관 상태 */
export async function consentStatus(db: Executor, user: SessionUser, policy: ConsentPolicy, now: Date): Promise<ConsentStatus> {
  return {
    required: await consentRequiredFor(db, { uid: user.id, guest: user.email === null }, policy, now),
    version: policy.version,
    effectiveAt: policy.effectiveAt.toISOString(),
  };
}

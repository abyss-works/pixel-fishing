// 요청의 로그인 세션 — 서버 함수가 요청한 사용자를 정한다. 게임과 관리자 대시보드의 인증 인스턴스를 환경 변수로 조립한다.
import type { IncomingHttpHeaders } from 'node:http';
import { fromNodeHeaders } from 'better-auth/node';
import { FIRST_LINK_REWARD_ITEMS, FIRST_LINK_REWARD_KEY, FIRST_LINK_REWARD_MAIL } from '../../src/game/content/firstLinkReward.js';
import { recordConsent } from '../_data/consent.js';
import { sendIdempotentMail } from '../_data/mailbox.js';
import { database } from '../_db/client.js';
import { ApiError } from '../errors.js';
import { reportServerIssue } from '../observability.js';
import { createAdminAuth, createAuth } from './auth.js';
import { consentPolicy } from './consentPolicy.js';
import type { AdminAuth, Auth } from './auth.js';
import type { GoogleConfig } from './googleLink.js';

let appAuthInstance: Auth | null = null;

/** 구글 OAuth 클라이언트. 환경 변수가 하나라도 없으면 null이다 */
function googleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** 앱의 인증 인스턴스. 인스턴스마다 한 번 만들고, 필수 환경 변수(약관 시행일 포함)가 없으면 실패한다 */
export function appAuth(): Auth {
  if (appAuthInstance) return appAuthInstance;
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  const google = googleConfig();
  if (!secret || !baseURL || !google) throw new ApiError(500, 'server-config');
  // 약관 시행일이 없거나 날짜가 아니면 서버가 기동하지 않는다
  consentPolicy();
  appAuthInstance = createAuth({
    pool: database().pool, secret, baseURL, google,
    // 연결은 이미 확정된 뒤라 기록이 실패해도 연결은 성공으로 답한다. 빠진 기록은 시행일 뒤 확인 화면이 채운다
    recordLinkConsent: async uid => {
      try {
        await recordConsent(database().db, uid, consentPolicy().version, 'google-link');
      } catch (e) {
        console.error('약관 수락 기록에 실패했습니다', e);
        await reportServerIssue('consent-record', e, { uid });
      }
    },
    // 최초 연결 보상 지급이 실패해도 구글 계정 연결·승격의 성공 흐름은 되돌리지 않는다
    onGuestLinked: async uid => {
      try {
        await sendIdempotentMail(
          database().db,
          {
            userId: uid,
            idempotencyKey: FIRST_LINK_REWARD_KEY,
            title: FIRST_LINK_REWARD_MAIL.title,
            body: FIRST_LINK_REWARD_MAIL.body,
            gold: 0,
            items: FIRST_LINK_REWARD_ITEMS,
          },
          new Date().toISOString(),
        );
      } catch (e) {
        console.error('최초 연결 보상 우편 발송에 실패했습니다', e);
        await reportServerIssue('first-link-reward', e, { uid });
      }
    },
  });
  return appAuthInstance;
}

export interface SessionUser {
  id: string;
  /** 영구 계정의 이메일. 게스트는 null이다 */
  email: string | null;
  /** 익명(게스트) 계정 여부 */
  isAnonymous?: boolean;
}

/**
 * 요청 쿠키의 로그인 사용자. 세션이 없거나 만료됐으면 null이다.
 * 쿠키 캐시를 쓰지 않고 세션 표를 읽는다. 재설정·탈퇴로 끊은 세션이 캐시 수명 동안 통과하지 않게 하기 위해서다.
 */
export async function sessionOf(headers: IncomingHttpHeaders): Promise<SessionUser | null> {
  const result = await appAuth().api.getSession({ headers: fromNodeHeaders(headers), query: { disableCookieCache: true } });
  if (!result) return null;
  const user = result.user as { id: string; email: string; isAnonymous?: boolean | null };
  const isAnonymous = Boolean(user.isAnonymous || !user.email);
  return { id: user.id, email: isAnonymous ? null : user.email, isAnonymous };
}

/**
 * 쿠키 캐시를 건너뛰고 DB에서 최신 게임 세션을 다시 읽어 갱신된 Set-Cookie 헤더 목록을 돌려준다.
 * 계정 상태가 바뀐 직후 cookieCache가 이전 사용자 정보를 돌려주지 않게 할 때 쓴다.
 */
export async function refreshAppSessionCookies(headers: IncomingHttpHeaders): Promise<string[]> {
  const response = await appAuth().api.getSession({
    headers: fromNodeHeaders(headers),
    query: { disableCookieCache: true },
    asResponse: true,
  });
  return response.headers.getSetCookie?.() ?? [];
}

let adminAuthInstance: AdminAuth | null = null;

/** 관리자 대시보드의 인증 인스턴스. 인스턴스마다 한 번 만들고, 필수 환경 변수가 없으면 실패한다 */
export function adminAuth(): AdminAuth {
  if (adminAuthInstance) return adminAuthInstance;
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  const google = googleConfig();
  if (!secret || !baseURL || !google) throw new ApiError(500, 'server-config');
  adminAuthInstance = createAdminAuth({ pool: database().pool, secret, baseURL, google });
  return adminAuthInstance;
}

/** 요청 쿠키의 관리자 OAuth 세션 사용자. 게임 세션 쿠키는 인정하지 않고, 세션이 없거나 만료됐으면 null이다 */
export async function adminSession(headers: IncomingHttpHeaders): Promise<SessionUser | null> {
  const result = await adminAuth().api.getSession({ headers: fromNodeHeaders(headers), query: { disableCookieCache: true } });
  if (!result) return null;
  const user = result.user as { id: string; email?: string | null; isAnonymous?: boolean | null };
  const email = typeof user.email === 'string' && !user.isAnonymous ? user.email : null;
  return { id: user.id, email };
}

/** 요청 쿠키의 관리자 세션 사용자 id. 게임 세션 쿠키는 인정하지 않고, 세션이 없거나 만료됐으면 null이다 */
export async function adminSessionUid(headers: IncomingHttpHeaders): Promise<string | null> {
  return (await adminSession(headers))?.id ?? null;
}

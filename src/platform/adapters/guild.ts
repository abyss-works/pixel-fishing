// 길드 — 서버 함수(/api/guilds, /api/guild-memberships, /api/guild-requests, /api/guild-invites)를 부른다. 길드 표를 브라우저에서 직접 읽지 않는다.
// 로컬 모드(클라우드 미설정)에는 길드 기능이 없어 부르는 쪽이 조회하지 않는다. 세션이 아직 없으면 실패로 던진다(조회가 다시 시도한다).
// 초대 링크(/g/코드#키)로 열린 첫 화면은 부팅 때 주소에서 코드와 키를 꺼내 들고 주소를 첫 화면으로 되돌린다.
import { AppError } from '../../core/errors';
import { API_CONTRACT_VERSION, API_VERSION_HEADER } from '../../shared/lib/apiVersion';
import { GUILD_LINK_PREFIX, normalizeGuildCode, normalizeGuildInviteKey } from '../../game/rules/guild';
import type { PublicGuildSort } from '../../game/rules/guild';
import { isCloud } from './auth';
import type {
  GuildInviteKeyCreated, GuildInviteKeyIssueResult, GuildInviteKeyRevokeResult, GuildInviteKeyView, GuildInvitePreview,
  GuildOp, GuildOpResult, GuildState, PublicGuildItem,
} from '../api/types';
import {
  CONSENT_REQUIRED_CODE, isRateLimited, requestFailure, throwConsentRequired, throwRequestFailure,
} from './requestFailure';

const NO_GUILD: GuildState = { guild: null, request: null };

/** 내 길드와, 길드가 없으면 내가 넣어 둔 가입 신청. 로컬 모드면 모두 null */
export async function readGuild(): Promise<GuildState> {
  if (!isCloud) return NO_GUILD;
  const res = await fetch('/api/guilds/me', {
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (res.status === 401) throw new AppError('unauthorized', 'guild read before session');
  if (!res.ok) await throwRequestFailure(res, 'guild read failed');
  const body = await res.json() as Partial<GuildState>;
  return {
    guild: body.guild ?? null,
    request: body.request ?? null,
  };
}

/** 초대 링크 미리보기. 없는 코드면 null이고, 그 밖의 실패는 던진다. 초대 키는 주소가 아니라 머리글로만 보낸다 */
export async function readGuildInvite(code: string, key?: string): Promise<GuildInvitePreview | null> {
  if (!isCloud) return null;
  const url = `/api/guild-invites/${encodeURIComponent(code)}`;
  const res = key ? await fetch(url, { headers: { 'x-guild-invite-key': key } }) : await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) await throwRequestFailure(res, 'guild invite read failed');
  return (await res.json() as { invite: GuildInvitePreview }).invite;
}

const invitesPath = (guildId: string) => `/api/guilds/${encodeURIComponent(guildId)}/invites`;

/** 유효한 초대 키 목록. 길드원은 자기 키, 길드장은 그 길드의 모든 키를 본다 */
export async function readGuildInviteKeys(guildId: string): Promise<GuildInviteKeyView[]> {
  if (!isCloud) return [];
  const res = await fetch(invitesPath(guildId), {
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (res.status === 401) throw new AppError('unauthorized', 'guild invite keys read before session');
  if (!res.ok) await throwRequestFailure(res, 'guild invite keys read failed');
  const body = await res.json() as { invites?: GuildInviteKeyView[] };
  return body.invites ?? [];
}

/** 초대 키 발급. 키 평문은 이 응답에만 있다. 동시 유효 상한(invite-limit)은 거절 값으로 돌려준다 */
export async function createGuildInviteKey(guildId: string): Promise<GuildInviteKeyIssueResult> {
  const res = await fetch(invitesPath(guildId), {
    method: 'POST',
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (res.status >= 500 || res.status === 426) throw requestFailure(res, 'guild invite key create failed');
  const body = await res.json().catch(() => ({})) as Partial<GuildInviteKeyCreated> & { error?: string };
  if (isRateLimited(res) && typeof body.error !== 'string') throw requestFailure(res, 'guild invite key create failed');
  if (res.status === 403 && body.error === CONSENT_REQUIRED_CODE) throwConsentRequired('guild invite key create failed', { status: 403 });
  if (!res.ok) return { ok: false, error: body.error ?? 'unknown' };
  return { ok: true, invite: body as GuildInviteKeyCreated };
}

/** 초대 키 폐기. 만든 사람이나 길드장만 폐기한다 */
export async function revokeGuildInviteKey(guildId: string, inviteId: string): Promise<GuildInviteKeyRevokeResult> {
  const res = await fetch(`${invitesPath(guildId)}/${encodeURIComponent(inviteId)}`, {
    method: 'DELETE',
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (res.status >= 500 || res.status === 426) throw requestFailure(res, 'guild invite key revoke failed');
  const body = await res.json().catch(() => ({})) as { error?: string };
  if (isRateLimited(res) && typeof body.error !== 'string') throw requestFailure(res, 'guild invite key revoke failed');
  if (res.status === 403 && body.error === CONSENT_REQUIRED_CODE) throwConsentRequired('guild invite key revoke failed', { status: 403 });
  if (!res.ok) return { ok: false, error: body.error ?? 'unknown' };
  return { ok: true };
}

/** 전체 길드 목록 조회(검색 q, 정렬 sort) */
export async function readPublicGuilds(opts: { q?: string; sort?: PublicGuildSort } = {}): Promise<PublicGuildItem[]> {
  if (!isCloud) return [];
  const params = new URLSearchParams();
  const q = opts.q?.trim();
  if (q) params.set('q', q);
  if (opts.sort) params.set('sort', opts.sort);
  const qs = params.toString();
  const res = await fetch(`/api/guilds/public${qs ? `?${qs}` : ''}`, {
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (res.status === 401) throw new AppError('unauthorized', 'public guilds read before session');
  if (!res.ok) await throwRequestFailure(res, 'public guilds read failed');
  const body = await res.json() as { guilds?: PublicGuildItem[] };
  return body.guilds ?? [];
}

const apiHeaders = () => ({ [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) });
const json = (method: string, body: unknown): RequestInit =>
  ({ method, headers: { 'content-type': 'application/json', ...apiHeaders() }, body: JSON.stringify(body) });
const methodOnly = (method: string): RequestInit => ({ method, headers: apiHeaders() });

function request(op: GuildOp): [string, RequestInit] {
  const guild = (id: string) => `/api/guilds/${encodeURIComponent(id)}`;
  switch (op.op) {
    case 'create': return ['/api/guilds', json('POST', { name: op.name })];
    case 'rename': return [`${guild(op.guildId)}/name`, json('PUT', { name: op.name })];
    case 'join': return ['/api/guild-memberships', json('POST', op.key ? { code: op.code, key: op.key } : { code: op.code })];
    case 'joinPublic': return ['/api/guild-memberships', json('POST', { guildId: op.guildId })];
    case 'settings': {
      const body: Record<string, unknown> = {};
      if (op.joinMode !== undefined) body.joinMode = op.joinMode;
      if (op.pitch !== undefined) body.pitch = op.pitch;
      return [guild(op.guildId), json('PATCH', body)];
    }
    case 'approve': return [`${guild(op.guildId)}/requests/${encodeURIComponent(op.uid)}/approval`, methodOnly('POST')];
    case 'reject': return [`${guild(op.guildId)}/requests/${encodeURIComponent(op.uid)}`, methodOnly('DELETE')];
    case 'cancelRequest': return ['/api/guild-requests/me', methodOnly('DELETE')];
    case 'remove': return [`${guild(op.guildId)}/members/${encodeURIComponent(op.uid)}`, methodOnly('DELETE')];
    case 'handover': return [`${guild(op.guildId)}/leader`, json('PUT', { uid: op.uid })];
    case 'donate': return [`${guild(op.guildId)}/bonuses/${encodeURIComponent(op.bonus)}/donations`, json('POST', { amount: op.amount })];
    case 'enhance': return [`${guild(op.guildId)}/bonuses/${encodeURIComponent(op.bonus)}/enhancements`, methodOnly('POST')];
    case 'resetEnhancements': return [`${guild(op.guildId)}/enhancements/reset`, methodOnly('POST')];
  }
}

/** 길드 요청. 서버가 거절하면 오류 코드를 돌려주고, 연결 실패는 던진다. 들어오기는 들어갔는지 신청이 됐는지를 싣는다 */
export async function guildAction(op: GuildOp): Promise<GuildOpResult> {
  const res = await fetch(...request(op));
  if (res.status >= 500 || res.status === 426) throw requestFailure(res, 'guild action failed');
  const body = await res.json().catch(() => ({})) as {
    error?: string; result?: string; gold?: number; recovered?: number; enhanceResetCount?: number;
  };
  // 앱 서버의 429는 오류 코드를 싣는다(아래에서 거절로 돌려준다). 코드가 없는 429는 인그레스의 요청 한도다
  if (isRateLimited(res) && typeof body.error !== 'string') throw requestFailure(res, 'guild action failed');
  if (res.status === 403 && body.error === CONSENT_REQUIRED_CODE) throwConsentRequired('guild action failed', { status: 403 });
  if (!res.ok) return { ok: false, error: body.error ?? 'unknown' };
  return {
    ok: true,
    ...(body.result === 'joined' || body.result === 'requested' ? { result: body.result } : {}),
    ...(op.op === 'resetEnhancements' && typeof body.gold === 'number' ? { gold: body.gold } : {}),
    ...(typeof body.recovered === 'number' ? { recovered: body.recovered } : {}),
    ...(typeof body.enhanceResetCount === 'number' ? { enhanceResetCount: body.enhanceResetCount } : {}),
  };
}

/**
 * 초대 링크로 열린 주소(`/g/<코드>#<키>`)면 코드와 초대 키를 꺼내고 주소를 첫 화면(/)으로 되돌린다. 아니면 null.
 * 키 없는 기존 링크는 key가 null이고, 형식이 틀린 키는 버린다.
 * 새로고침하거나 뒤로 가도 같은 초대가 다시 뜨지 않게 경로와 조각을 주소에서 바로 지운다.
 */
export function takeGuildInviteLanding(): { code: string; key: string | null } | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname;
  if (!path.startsWith(GUILD_LINK_PREFIX)) return null;
  const code = normalizeGuildCode(decodeURIComponent(path.slice(GUILD_LINK_PREFIX.length)).replace(/\/$/, ''));
  const key = normalizeGuildInviteKey(window.location.hash.replace(/^#/, ''));
  window.history.replaceState(window.history.state, '', '/');
  return code ? { code, key } : null;
}

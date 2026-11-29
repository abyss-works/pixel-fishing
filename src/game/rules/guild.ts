// 길드 규칙 — 서버와 클라이언트가 공유하는 순수 판정이다. 이름 검사, 인원 상한, 고유 코드와 가입 방식, 가입 신청, 길드원 권한,
// 성장(기여도·레벨)과 보너스(해금·단계·기부·효과)를 맡는다.
//
// 상대 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 직접 불러온다.
import { checkNickname } from './nickname.js';
import type { RuleCheck } from './rules.js';
import { gameDayOf } from './time.js';
import { bountyKindOf } from '../content/bounties.js';
import { dailyClearCap } from './artifactLevel.js';
import type { ArtifactHolder } from './artifactLevel.js';
import type { BountyQuest } from '../content/bounties.js';

export type GuildRole = 'leader' | 'member';

/** 판정에 쓰는 길드원 — 지금 길드에 있는 사람이다 */
export interface GuildActor { uid: string; role: GuildRole }

/** 길드 하나의 최대 인원 */
export const GUILD_MAX_MEMBERS = 10;

// 읽고 옮겨 적기 쉽게 헷갈리는 글자(0 O 1 I L)를 뺀 대문자·숫자
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** 길드 이름 — 닉네임 규칙과 같다(한글 1~8자, 영문 2~16자, 한글·영문·숫자와 - _). 대소문자 무시 중복은 저장소가 막는다 */
export function checkGuildName(v: unknown): RuleCheck {
  return checkNickname(v);
}

/** 지금 길드원 수로 더 들어올 수 없는가 */
export function guildFull(activeCount: number): boolean {
  return activeCount >= GUILD_MAX_MEMBERS;
}

/**
 * 새 길드 고유 코드. 길드를 만들 때 한 번 정하고 바꾸지 않는다. 초대 링크와 코드 입력이 이 코드를 쓴다.
 * @param randomIndex 0 이상 n 미만의 정수를 고르는 난수(서버는 암호학적 난수를 넘긴다)
 */
export function guildCode(randomIndex: (n: number) => number): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomIndex(CODE_ALPHABET.length)];
  return code;
}

/** 입력한 길드 코드를 저장 형식으로. 앞뒤 공백과 대소문자를 무시하고, 형식이 틀리면 null이다 */
export function normalizeGuildCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

/** 초대 링크의 경로. 서버는 이 경로에 길드 미리보기를 담은 HTML을 내고, 앱은 부팅 때 이 경로를 초대로 받는다 */
export const GUILD_LINK_PREFIX = '/g/';
export function guildLinkPath(code: string): string {
  return `${GUILD_LINK_PREFIX}${code}`;
}


/** 초대 키의 유효 기간과 한 길드원이 동시에 가질 수 있는 유효 키 수 */
export const GUILD_INVITE_KEY_TTL_MS = 86_400_000;
export const GUILD_INVITE_ACTIVE_LIMIT = 3;
const INVITE_KEY_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** 초대 키 입력을 저장 비교 형식으로. 앞뒤 공백만 다듬고 형식이 틀리면 null이다 */
export function normalizeGuildInviteKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  return INVITE_KEY_PATTERN.test(key) ? key : null;
}

/** 초대 키의 만료 시각 */
export function guildInviteExpiresAt(createdAtISO: string): string {
  return new Date(Date.parse(createdAtISO) + GUILD_INVITE_KEY_TTL_MS).toISOString();
}

/** 초대 키의 남은 유효 시간(ms). 지났으면 0 */
export function guildInviteRemainingMs(expiresAtISO: string, nowISO: string): number {
  return Math.max(0, Date.parse(expiresAtISO) - Date.parse(nowISO));
}

/** 키를 단 초대 링크 경로 */
export function guildInviteLinkPath(code: string, key: string): string {
  return `${guildLinkPath(code)}#${key}`;
}

/** 가입 방식. open은 자유 가입, approval은 길드장 승인, closed는 새 길드원을 받지 않는다 */
export const GUILD_JOIN_MODES = ['open', 'approval', 'closed'] as const;
export type GuildJoinMode = typeof GUILD_JOIN_MODES[number];
/** 새 길드의 가입 방식 */
export const DEFAULT_GUILD_JOIN_MODE: GuildJoinMode = 'approval';

export function parseJoinMode(raw: unknown): GuildJoinMode | null {
  return (GUILD_JOIN_MODES as readonly unknown[]).includes(raw) ? raw as GuildJoinMode : null;
}

/** 공개 길드 목록 정렬 기준 — 최근 활동순(기본), 레벨순, 여유 인원순 */
export const PUBLIC_GUILD_SORTS = ['activity', 'level', 'slots'] as const;
export type PublicGuildSort = typeof PUBLIC_GUILD_SORTS[number];

export function parsePublicGuildSort(raw: unknown): PublicGuildSort | null {
  return (PUBLIC_GUILD_SORTS as readonly unknown[]).includes(raw) ? raw as PublicGuildSort : null;
}

/** 들어오는 경로 — 코드를 직접 넣었는가(code), 초대 링크의 확인 창에서 왔는가(link) */
export type GuildJoinVia = 'code' | 'link';

/** 가입 요청의 경로 표시. link만 링크로 보고, 없거나 다른 값은 코드로 본다 */
export function parseJoinVia(raw: unknown): GuildJoinVia {
  return raw === 'link' ? 'link' : 'code';
}

/**
 * 코드나 링크로 들어오려는 사람에게 일어날 일. join은 바로 들어가고, request는 가입 신청이 된다.
 * 닫힌 길드는 인원과 무관하게 닫힘이고, 열린 길드는 인원이 가득 차면 받지 않는다.
 * 승인 가입은 코드로 오면 신청이 되고, 유효한 초대 키가 있으면 길드원이 직접 건넨 초대라서 바로 들어간다.
 * @param activeCount 지금 길드원 수
 */
export function joinOutcome(mode: GuildJoinMode, activeCount: number, _via: GuildJoinVia = 'code', inviteKeyValid = false):
  'join' | 'request' | 'closed' | 'guild-full' {
  if (mode === 'closed') return 'closed';
  if (guildFull(activeCount)) return 'guild-full';
  return mode === 'open' || inviteKeyValid ? 'join' : 'request';
}

/** 가입 신청이 남는 기간. 처리하지 않으면 사라진다 */
export const GUILD_JOIN_REQUEST_TTL_MS = 7 * 86_400_000;

/** 그 시각에 신청이 아직 살아 있는가 */
export function joinRequestActive(requestedAtISO: string, nowISO: string): boolean {
  return Date.parse(nowISO) < Date.parse(requestedAtISO) + GUILD_JOIN_REQUEST_TTL_MS;
}

/** 신청이 사라지기까지 남은 날 수(올림). 이미 사라졌으면 0 */
export function joinRequestDaysLeft(requestedAtISO: string, nowISO: string): number {
  const left = Date.parse(requestedAtISO) + GUILD_JOIN_REQUEST_TTL_MS - Date.parse(nowISO);
  return left <= 0 ? 0 : Math.ceil(left / 86_400_000);
}

/** 초대 링크와 함께 복사하는 권유 문구의 최대 길이와, 길드장이 비워 두었을 때의 기본 문구 */
export const GUILD_PITCH_MAX = 60;
export const DEFAULT_GUILD_PITCH = '나랑 같이 낚시하자!';

/** 권유 문구 입력. 앞뒤 공백을 다듬고, 비었으면 기본 문구를 쓴다는 뜻으로 null이다 */
export function normalizeGuildPitch(raw: unknown): { ok: true; pitch: string | null } | { ok: false } {
  if (raw === null || raw === undefined) return { ok: true, pitch: null };
  if (typeof raw !== 'string') return { ok: false };
  const pitch = raw.trim();
  if (pitch === '') return { ok: true, pitch: null };
  return [...pitch].length <= GUILD_PITCH_MAX ? { ok: true, pitch } : { ok: false };
}

/**
 * 길드원 한 사람을 길드에서 뺄 때의 결과.
 * 자기 자신이면 떠나기다. 길드장은 다른 길드원이 남아 있으면 먼저 위임해야 하고, 혼자면 떠나며 길드를 없앤다.
 * 다른 사람이면 내보내기이고 길드장만 할 수 있다.
 * @param activeCount 지금 길드원 수(행위자 포함)
 */
export function removalOutcome(actor: GuildActor, target: GuildActor, activeCount: number):
  'leave' | 'dissolve' | 'handover-first' | 'kick' | 'not-leader' {
  if (actor.uid === target.uid) {
    if (actor.role === 'member') return 'leave';
    return activeCount > 1 ? 'handover-first' : 'dissolve';
  }
  return actor.role === 'leader' ? 'kick' : 'not-leader';
}

/** 길드장 위임 — 길드장만, 자기 아닌 길드원에게 넘긴다. 대상이 길드원인지는 저장소가 확인한다 */
export function handoverOutcome(actor: GuildActor, targetUid: string): 'ok' | 'self' | 'not-leader' {
  if (actor.role !== 'leader') return 'not-leader';
  return actor.uid === targetUid ? 'self' : 'ok';
}

// ── 이름 바꾸기 ──────────────────────────────────────────
// 길드장만, 길드장의 골드를 내고, 하루(게임 날짜, 한국 시간 새벽 6시 경계)에 한 번 바꾼다.

/** 이름을 바꾸는 비용(길드장의 골드) */
export const GUILD_RENAME_COST = 100_000;

export type RenameError = 'not-leader' | 'bad-name' | 'same-name' | 'name-taken' | 'renamed-today' | 'not-enough-gold';

/** 지금 이름을 바꿀 수 없는 사유. 같은 게임 날짜에 이미 바꿨는지를 골드 부족보다 먼저 본다. 바꿀 수 있으면 null */
export function renameBlock(v: { lastRenamedAt: string | null; nowISO: string; gold: number }):
  'renamed-today' | 'not-enough-gold' | null {
  if (v.lastRenamedAt !== null && gameDayOf(v.lastRenamedAt) === gameDayOf(v.nowISO)) return 'renamed-today';
  return v.gold < GUILD_RENAME_COST ? 'not-enough-gold' : null;
}

/**
 * 이름 바꾸기 판정. 지금 이름과 글자까지 같을 때만 same-name이라 대소문자만 바꾸는 것은 된다.
 * @param taken 다른 길드가 대소문자를 무시하고 같은 이름을 쓰고 있는가(저장소가 확인한다)
 * @param lastRenamedAt 마지막으로 이름을 바꾼 시각. 바꾼 적이 없으면 null
 * @param gold 길드장이 가진 골드
 */
export function renameOutcome(actor: GuildActor, v: {
  current: string; next: unknown; taken: boolean; lastRenamedAt: string | null; nowISO: string; gold: number;
}): { ok: true } | { ok: false; error: RenameError } {
  if (actor.role !== 'leader') return { ok: false, error: 'not-leader' };
  if (!checkGuildName(v.next).ok) return { ok: false, error: 'bad-name' };
  if (v.next === v.current) return { ok: false, error: 'same-name' };
  if (v.taken) return { ok: false, error: 'name-taken' };
  const block = renameBlock(v);
  return block ? { ok: false, error: block } : { ok: true };
}

// ── 성장 ──────────────────────────────────────────────
// 기여도는 길드원이 얻은 명성(하루 상한)과 의뢰 클리어(상한과 별개)로 쌓이고, 누적 기여도가 레벨을 정한다.
// 떠난 선원의 기여도 길드에 남는다.

/** 항해일지에 남는 사건 — 가입, 떠남, 내보냄, 전설 획득, 네임드 토벌, 보너스 기부, 보너스 단계 상승, 이름 바꾸기, 자유 강화, 강화 초기화 */
export type GuildLogKind =
  | 'join' | 'leave' | 'kick' | 'legendary' | 'named' | 'donate' | 'bonus-up' | 'rename' | 'enhance' | 'enhance-reset';

/** 길드원 한 사람이 하루(게임 날짜)에 명성으로 쌓을 수 있는 기여 */
export const GUILD_DAILY_FAME_CAP = 2_500;
/** 의뢰 클리어 한 번의 기여 — 명성 기여의 하루 상한과 별개다 */
const CLEAR_CONTRIBUTION = { general: 1_000, named: 1_000 } as const;

/** 길드원 한 사람이 하루에 쌓을 수 있는 기여의 갈래별 상한: 명성, 일반 의뢰 클리어, 네임드 토벌.
 *  네임드 토벌 횟수 상한은 보유 유물(마미 와타의 거울)의 가산을 반영한다 */
export function guildDailyContributionCaps(state: ArtifactHolder): { fame: number; general: number; named: number } {
  return {
    fame: GUILD_DAILY_FAME_CAP,
    general: CLEAR_CONTRIBUTION.general * dailyClearCap(state, 'general'),
    named: CLEAR_CONTRIBUTION.named * dailyClearCap(state, 'named'),
  };
}
/** 레벨마다 필요한 누적 기여도 — 인덱스 0이 Lv1이다 */
export const GUILD_LEVEL_FLOORS = [
  0, 10_000, 25_000, 50_000, 100_000, 200_000, 350_000, 550_000, 800_000, 1_100_000,
] as const;
export const GUILD_MAX_LEVEL = GUILD_LEVEL_FLOORS.length;

/** 누적 기여도의 레벨 */
export function guildLevelOf(total: number): number {
  let level = 1;
  while (level < GUILD_MAX_LEVEL && total >= GUILD_LEVEL_FLOORS[level]) level++;
  return level;
}

/** 레벨 진행도 — 지금 레벨이 시작된 문턱과 다음 레벨 문턱. 최대 레벨이면 next가 null이다 */
export function guildProgress(total: number): { level: number; total: number; floor: number; next: number | null } {
  const level = guildLevelOf(total);
  return { level, total, floor: GUILD_LEVEL_FLOORS[level - 1], next: level < GUILD_MAX_LEVEL ? GUILD_LEVEL_FLOORS[level] : null };
}

// ── 보너스 ──────────────────────────────────────────────
// 보너스 다섯이 Lv1~5에 하나씩 열린다. 길드가 그 레벨에 닿으면 그 보너스는 비용 없이 1단계다. 단계 상한은 길드 레벨이다.
// 2단계부터는 길드원 누구나 열린 보너스에 골드를 기부한다. 보너스에 모인 골드가 다음 단계 비용에 닿으면 단계가 오르고
// 남은 골드는 다음 단계로 이어진다. 상한까지 필요한 골드보다 많이 내면 필요한 만큼만 받는다.
// 저장하는 단계는 기부로 오른 단계다(기부가 없으면 0). 지금 단계는 bonusRank가 레벨로 열린 1단계와 합쳐 정한다.
//
// 합연산: 보너스 하나의 효과는 "단계 × 단계당 효과"인 값 하나다(단계마다 곱하지 않는다). 받는 규칙은 그 값을
// 적용 지점 한 곳에서 한 번만 쓴다 — 판매 총액·배의 가방 칸·네임드 조우 가중치·일반 등급 가중치에 (1 ± 효과)를,
// 돌연변이는 유물·해역이 정한 확률 위에 퍼센트포인트를 더한다. 같은 효과를 다른 지점에서 다시 쓰지 않는다.

/** 보너스 — 판매가, 가방 용량, 네임드 조우, 희귀 어종(일반 등급 가중치 감소), 돌연변이. 순서가 해금 순서다 */
export type GuildBonusId = 'sell' | 'bag' | 'named' | 'rare' | 'mutation';
export const GUILD_BONUS_IDS: readonly GuildBonusId[] = ['sell', 'bag', 'named', 'rare', 'mutation'];
export const GUILD_BONUS_MAX_RANK = 5;
/** 단계 2~5에 오르는 비용(골드). 1단계는 레벨 도달로 열려 비용이 없다 */
const RANK_COSTS: Readonly<Record<number, number>> = { 2: 150_000, 3: 500_000, 4: 1_500_000, 5: 5_000_000 };
/** 단계당 효과(만분율) — 판매가 +2%, 가방 칸 +4%, 네임드 조우 가중치 +5%, 일반 등급 가중치 −2%, 돌연변이 폼 가중치 +4% */
const EFFECT_BP_PER_RANK: Record<GuildBonusId, number> = { sell: 200, bag: 400, named: 500, rare: 200, mutation: 400 };

/** 보너스가 열리는 길드 레벨 */
export function bonusUnlockLevel(id: GuildBonusId): number {
  return GUILD_BONUS_IDS.indexOf(id) + 1;
}

/** 그 길드 레벨에서 보너스가 오를 수 있는 단계 상한 — 열리지 않았으면 0 */
function rankCap(id: GuildBonusId, guildLevel: number): number {
  return guildLevel >= bonusUnlockLevel(id) ? Math.min(guildLevel, GUILD_BONUS_MAX_RANK) : 0;
}

/** 길드 레벨의 보너스별 해금 레벨과 단계 상한 */
export function guildBonusLevels(guildLevel: number): { id: GuildBonusId; unlock: number; cap: number }[] {
  return GUILD_BONUS_IDS.map(id => ({ id, unlock: bonusUnlockLevel(id), cap: rankCap(id, guildLevel) }));
}

/** 그 단계(2~5)에 오르는 비용. 1단계(비용 없음)와 범위 밖은 null */
export function bonusRankCost(rank: number): number | null {
  return RANK_COSTS[rank] ?? null;
}

/**
 * 보너스의 지금 단계 — 열렸으면 레벨로 열린 1단계와 기부로 오른 단계 중 높은 쪽, 열리지 않았으면 0.
 * @param donatedRank 저장된 단계(기부로 오른 단계, 없으면 0)
 */
export function bonusRank(id: GuildBonusId, guildLevel: number, donatedRank: number): number {
  return rankCap(id, guildLevel) > 0 ? Math.max(1, donatedRank) : 0;
}

/**
 * 기부 하나를 보너스에 반영한다. 모인 골드(pool)로 오를 수 있는 만큼 단계를 올리고, 상한(cap)까지 필요한 골드만 받는다.
 * @param rank 지금 단계(bonusRank)
 * @returns 새 단계, 새로 모인 골드, 받은 골드(accepted ≤ amount)
 */
export function applyDonation(pool: number, rank: number, cap: number, amount: number): { rank: number; pool: number; accepted: number } {
  let needed = -pool;
  for (let r = rank + 1; r <= cap; r++) needed += bonusRankCost(r) ?? 0;
  const accepted = Math.max(0, Math.min(amount, needed));
  let next = rank;
  let left = pool + accepted;
  while (next < cap && left >= (bonusRankCost(next + 1) ?? Infinity)) {
    left -= bonusRankCost(next + 1)!;
    next++;
  }
  return { rank: next, pool: left, accepted };
}

export type DonationOutcome =
  | { ok: true; rank: number; pool: number; accepted: number }
  | { ok: false; error: 'bonus-locked' | 'rank-maxed' | 'not-enough-gold' };

/**
 * 기부 판정 — 열리지 않은 보너스와 상한에 닿은 보너스에는 기부할 수 없고, 받을 골드만큼 가지고 있어야 한다.
 * @param bonus 저장된 단계(기부로 오른 단계)와 모인 골드
 * @param gold 기부하는 사람이 가진 골드
 */
export function donationOutcome(id: GuildBonusId, guildLevel: number, bonus: { rank: number; pool: number },
  gold: number, amount: number): DonationOutcome {
  const cap = rankCap(id, guildLevel);
  if (cap === 0) return { ok: false, error: 'bonus-locked' };
  const rank = bonusRank(id, guildLevel, bonus.rank);
  if (rank >= cap) return { ok: false, error: 'rank-maxed' };
  const next = applyDonation(bonus.pool, rank, cap, amount);
  if (next.accepted > gold) return { ok: false, error: 'not-enough-gold' };
  return { ok: true, ...next };
}

/** 기부액 형식 — 1 이상의 안전한 정수 골드 */
export function validDonationAmount(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
}

/**
 * 길드 보너스 효과 — 보너스마다 단계 효과를 더한 값 하나다. 판매가·가방·네임드는 늘어나는 비율, rare는 일반 등급 가중치가
 * 줄어드는 비율, mutation은 돌연변이 폼 가중치에 더하는 비율(0.04 = +4%)이다. 서버 액션 경로만 적용한다.
 */
export interface GuildEffects {
  sell: number;
  bag: number;
  named: number;
  rare: number;
  mutation: number;
}

/** 길드가 없을 때 — 모든 규칙이 길드 없이 동작한다 */
export const NO_GUILD_EFFECTS: GuildEffects = { sell: 0, bag: 0, named: 0, rare: 0, mutation: 0 };

/** 보너스 하나의 그 단계 효과 */
export function bonusEffect(id: GuildBonusId, rank: number): number {
  return rank * EFFECT_BP_PER_RANK[id] / 10_000;
}

/** 길드 레벨과 저장된 보너스별 단계(기부로 오른 단계) + 자유 강화 단계에서 효과를 모은다. 열린 보너스는 기부가 없어도 1단계다.
 * @param donatedRanks 보너스별 저장된 단계. 없는 보너스는 0이다
 * @param enhanceRanks 보너스별 자유 강화 단계. 없는 보너스는 0이다
 */
export function guildEffectsOf(
  guildLevel: number,
  donatedRanks: Partial<Record<GuildBonusId, number>>,
  enhanceRanks: Partial<Record<GuildBonusId, number>> = {},
): GuildEffects {
  const out = { ...NO_GUILD_EFFECTS };
  for (const id of GUILD_BONUS_IDS) {
    out[id] = bonusEffect(id, bonusTotalRank(id, guildLevel, donatedRanks[id] ?? 0, enhanceRanks[id] ?? 0));
  }
  return out;
}

// ── 자유 강화 ──────────────────────────────────────────────
// Lv.6부터 레벨이 오를 때마다 자유 강화 포인트 1개를 얻는다(최대 5개).
// 길드원 누구나 포인트를 원하는 열린 스킬에 무료로 투자해 최대 5단계까지 추가로 올릴 수 있다(기본 5 + 강화 5 = 최대 10단계).
// 초기화는 길드원 누구나 개인 골드를 내고 횟수 제한 없이 언제든 할 수 있으며(계정 누적 초기화 횟수별 단계 비용), 기본 기부 단계와 풀은 건드리지 않는다.

export const GUILD_ENHANCE_MIN_LEVEL = 6;
export const GUILD_ENHANCE_MAX_RANK = 5;
/** 자유 강화 초기화 단계별 비용(골드) — 누적 초기화 0회차부터 4회차 이상 상한까지 */
export const GUILD_ENHANCE_RESET_COSTS = [100_000, 500_000, 1_000_000, 5_000_000, 10_000_000] as const;

/** 누적 자유 강화 초기화 횟수에 따른 초기화 비용 — 음수·비유한수는 0회차로 보고, 4회차 이상은 상한으로 고정한다 */
export function guildEnhanceResetCost(resetCount: number): number {
  const idx = Number.isFinite(resetCount)
    ? Math.min(GUILD_ENHANCE_RESET_COSTS.length - 1, Math.max(0, Math.floor(resetCount)))
    : 0;
  return GUILD_ENHANCE_RESET_COSTS[idx];
}

/** 길드 레벨에서 얻을 수 있는 총 자유 강화 포인트(0~5) */
export function maxEnhancePoints(guildLevel: number): number {
  return Math.max(0, Math.min(guildLevel, GUILD_MAX_LEVEL) - (GUILD_ENHANCE_MIN_LEVEL - 1));
}

/** 보너스별 자유 강화 단계의 합 */
export function usedEnhancePoints(enhanceRanks: Partial<Record<GuildBonusId, number>>): number {
  let total = 0;
  for (const id of GUILD_BONUS_IDS) total += Math.max(0, enhanceRanks[id] ?? 0);
  return total;
}

/** 남은 자유 강화 포인트 */
export function remainingEnhancePoints(guildLevel: number, enhanceRanks: Partial<Record<GuildBonusId, number>>): number {
  return Math.max(0, maxEnhancePoints(guildLevel) - usedEnhancePoints(enhanceRanks));
}

/** 보너스의 합산 단계(기본 + 자유 강화). 열리지 않은 보너스는 0이다 */
export function bonusTotalRank(id: GuildBonusId, guildLevel: number, donatedRank: number, enhanceRank = 0): number {
  if (rankCap(id, guildLevel) === 0) return 0;
  return bonusRank(id, guildLevel, donatedRank) + Math.max(0, Math.min(GUILD_ENHANCE_MAX_RANK, enhanceRank));
}

export type EnhanceError = 'enhance-locked' | 'no-enhance-points' | 'enhance-maxed';

/** 자유 강화 1단계 올리기 판정 — 길드원 누구나, Lv.6 이상, 스킬당 최대 5단계, 남은 포인트가 있어야 한다 */
export function enhanceOutcome(
  guildLevel: number,
  enhanceRanks: Partial<Record<GuildBonusId, number>>,
  target: GuildBonusId,
): { ok: true; enhanceRank: number } | { ok: false; error: EnhanceError } {
  if (guildLevel < GUILD_ENHANCE_MIN_LEVEL) return { ok: false, error: 'enhance-locked' };
  const current = Math.max(0, enhanceRanks[target] ?? 0);
  if (current >= GUILD_ENHANCE_MAX_RANK) return { ok: false, error: 'enhance-maxed' };
  if (remainingEnhancePoints(guildLevel, enhanceRanks) <= 0) return { ok: false, error: 'no-enhance-points' };
  return { ok: true, enhanceRank: current + 1 };
}

export type EnhanceResetError = 'no-enhance-used' | 'not-enough-gold';

/** 자유 강화 초기화 판정 — 길드원 누구나, 투자한 포인트가 1개 이상 있어야 하고, 누적 초기화 횟수별 개인 골드를 낸다 */
export function enhanceResetOutcome(
  enhanceRanks: Partial<Record<GuildBonusId, number>>,
  gold: number,
  resetCount = 0,
): { ok: true; recovered: number; cost: number } | { ok: false; error: EnhanceResetError; cost: number } {
  const recovered = usedEnhancePoints(enhanceRanks);
  const cost = guildEnhanceResetCost(resetCount);
  if (recovered <= 0) return { ok: false, error: 'no-enhance-used', cost };
  if (gold < cost) return { ok: false, error: 'not-enough-gold', cost };
  return { ok: true, recovered, cost };
}

/** 기여를 세는 하루 — 의뢰 클리어 한도와 같은 게임 날짜(한국 시간 새벽 6시 경계)다 */
export function contributionDayOf(nowISO: string): string {
  return gameDayOf(nowISO);
}

/**
 * 액션 하나가 쌓는 기여. fame은 그 액션이 더한 명성(줄었으면 0)이고 한 액션에서도 하루 상한을 넘지 않는다.
 * 그날 이미 쌓은 명성 기여와 합친 하루 상한은 저장소가 같은 상한(GUILD_DAILY_FAME_CAP)으로 원자적으로 건다.
 * @param cleared 이번 액션으로 클리어한 의뢰. 없으면 null
 */
export function contributionFor(fameGained: number, cleared: Pick<BountyQuest, 'difficulty'> | null): { fame: number; clears: number } {
  const clears = cleared === null ? 0 : CLEAR_CONTRIBUTION[bountyKindOf(cleared)];
  return { fame: Math.min(Math.max(0, fameGained), GUILD_DAILY_FAME_CAP), clears };
}

// ── 재가입 대기 ──────────────────────────────────────────
// 길드를 떠나거나 내보내지면 20시간 동안 모든 길드에 재가입하거나 새 길드를 만들 수 없다(혼자 남아 해산한 경우 포함).

/** 길드 탈퇴·내보내기·단독 해산 후 재가입 대기 기간(20시간, ms) */
export const GUILD_REJOIN_COOLDOWN_MS = 20 * 3_600_000;

/** 탈퇴 시각 기준 재가입 대기 종료 시각(ms) */
export function guildRejoinCooldownUntil(leftAtMs: number): number {
  return leftAtMs + GUILD_REJOIN_COOLDOWN_MS;
}

/** 현재 시각 기준 남은 재가입 대기 시간(ms). 대기가 없거나 지났으면 0 */
export function guildRejoinRemainingMs(cooldownUntilMs: number | null, nowMs: number): number {
  return cooldownUntilMs !== null && cooldownUntilMs > nowMs ? cooldownUntilMs - nowMs : 0;
}

/** 남은 재가입 대기 시간 표시 문자열(분 올림, 최소 1분) */
export function formatGuildCooldownRemaining(remainingMs: number): string {
  const totalMin = Math.max(1, Math.ceil(remainingMs / 60_000));
  if (totalMin >= 60) {
    const hours = Math.floor(totalMin / 60);
    const minutes = totalMin % 60;
    return minutes === 0 ? `${hours}시간` : `${hours}시간 ${minutes}분`;
  }
  return `${totalMin}분`;
}

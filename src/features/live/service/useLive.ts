import { useEffect, useSyncExternalStore } from 'react';
import { liveAvailable, openLive } from '../../../platform/api';
import type { LiveConnection } from '../../../platform/api';
import type { Look } from '../../../game/content/wardrobe';
import type { Bob, ChatLine, NoticeItem, Presence, ServerMessage } from '../../../game/rules/live';
import { glidePosition, LIVE_MOVE_MS, nextGlide } from '../../../game/rules/live';
import type { Glide } from '../../../game/rules/live';
import { nearestCopyX, REGION_PACKS, wrapX } from '../../../game/world';
import type { RegionId } from '../../../game/world';

import { fieldBoatHand, fieldBoatLayout } from '../../../game/rendering/pixel/sprites/fieldBoat';
import { clearFx, requestFx } from '../../display/service/fxPlayback';
import { setSchoolDay } from '../../gameplay/service/schoolDay';
import { useSession } from '../../account/service/session';
import { isDocumentPrerendering } from '../../account/service/prerender';
import { useConsentReady } from '../../account/service/consentGate';
import {
  applyLiveMessage,
  bubbleOf,
  EMPTY_LIVE,
  idleLabel,
  isStale,
  matesInRegion,
  nextPositionMessage,
  othersInRegion,
  selectPlayersInRegion,
  withoutAuthor,
  wrapPeriodOf,
} from '../model/live';
import type { Bubble, ChatError, ChatRoom, LiveState, MyPosition, PlayerListItem, SentPosition } from '../model/live';

// 실시간 채널 연결과 다른 플레이어 상태 — 게임 화면이 떠 있는 동안 연결을 유지한다.
// 연결은 로그인 쿠키로 인증되므로 세션이 선 뒤 열고, 계정이 바뀌면 새 쿠키로 다시 연다.
// 상태는 모듈 하나에만 있다(창 하나에 연결 하나). 화면 구독은 접속·퇴장·바다 이동·채팅·공지 때만 알린다.

let state: LiveState = EMPTY_LIVE;
let conn: LiveConnection | null = null;
/** 현재 플레이어가 속한 최상위 지역 — 연결/재연결 시 지역 채팅 동기화에 쓴다 */
let currentRegion: string | null = null;
/** 마지막 공지 목록을 받은 시각(epoch ms) */
let noticesUpdatedAt = 0;
/** hello를 받을 때마다 늘어난다 — 재연결 뒤 내 위치를 다시 보내는 기준 */
let helloCount = 0;
const listeners = new Set<() => void>();
/** 다른 플레이어의 화면 이동 — 좌표를 받을 때마다 지금 위치에서 새 위치까지 송신 주기 동안 일정 속도로 간다.
    시각은 화면 프레임과 같은 performance.now 기준이다 */
const glides = new Map<string, Glide>();
/** 다른 플레이어가 마지막으로 보낸 채팅과 받은 시각, 입력 중 표시를 켠 시각 — 머리 위 말풍선용(performance.now 기준) */
const said = new Map<string, { text: string; at: number }>();
const typingAt = new Map<string, number>();
/** 내가 입력 중 표시를 켠 시각 — 서버는 내 입력 중 소식을 나에게 돌려주지 않으므로 보낼 때 기록한다 */
let myTypingAt: number | null = null;
/** 내 방치 시간을 세기 시작한 시각 — 위치를 읽는 송신 주기마다 갱신한다(Date.now 기준). 세지 않으면 null */
let myIdleSince: number | null = null;
/** 친구 알림 구독자 — 화면 상태가 아니라 한 번 일어나는 일이라 상태에 넣지 않고 바로 넘긴다 */
type FriendEvent = Extract<ServerMessage, { t: 'friend' }>;
const friendListeners = new Set<(e: FriendEvent) => void>();
/** 길드 알림 구독자 — 가입 신청 도착, 승인, 거절. 친구 알림과 같이 상태에 넣지 않고 바로 넘긴다 */
type GuildEvent = Extract<ServerMessage, { t: 'guild' }>;
const guildListeners = new Set<(e: GuildEvent) => void>();
/** 닉네임 변경 알림 구독자 — 닉네임 관련 조회 캐시 무효화에 쓴다 */
type NickEvent = Extract<ServerMessage, { t: 'nick' }>;
const nickListeners = new Set<(e: NickEvent) => void>();
/** 새 우편 도착 알림 구독자 — 우편함 캐시 즉시 무효화에 쓴다 */
const mailListeners = new Set<() => void>();

/** 바다 지역에서는 보낸 사람의 프레즌스 위치와 배 단계·배 스킨으로 잡은 손 자리가 점프 목표다. 육지나 보낸 사람을 모르면 받은 좌표 그대로 */
function catchTarget(toX: number, toY: number, region: RegionId, sender: Presence | undefined): { x: number; y: number } {
  if (!sender || REGION_PACKS[region].movement !== 'sail') return { x: toX, y: toY };
  return fieldBoatHand(fieldBoatLayout(sender.boat, sender.x, sender.y, 0, sender.look?.boatSkin));
}

function receive(msg: ServerMessage): void {
  const now = Date.now();
  const prev = state;
  state = applyLiveMessage(state, msg, now);
  if (msg.t === 'hello') {
    helloCount++;
    noticesUpdatedAt = now;
    if (msg.schoolDay) setSchoolDay(msg.schoolDay);
    glides.clear();
    said.clear();
    typingAt.clear();
    clearFx('live.peerCatch');
    if (currentRegion) conn?.send({ t: 'region', region: currentRegion });
  }
  if (msg.t === 'notices') noticesUpdatedAt = now;
  // 06:00 경계에 서버가 새 어군 날짜를 보낸다 — 세션 중에도 즉시 새 어군으로 바꾼다
  if (msg.t === 'schoolDay') setSchoolDay(msg.day);
  if (msg.t === 'leave') { glides.delete(msg.uid); said.delete(msg.uid); typingAt.delete(msg.uid); }
  if (msg.t === 'catchFx') {
    requestFx({
      kind: 'live.peerCatch',
      direct: false,
      at: now,
      subject: {
        region: msg.region,
        fishId: msg.fishId,
        ...(msg.form !== undefined ? { form: msg.form } : {}),
        from: { x: msg.x, y: msg.y },
        ...(msg.toX != null && msg.toY != null ? { to: catchTarget(msg.toX, msg.toY, msg.region, Object.hasOwn(state.others, msg.uid) ? state.others[msg.uid].presence : undefined) } : {}),
      },
    });
  }
  // 머리 위 말풍선은 전체·지역 채팅만 띄운다 — 길드 채팅은 길드원끼리만 보는 대화다
  if (msg.t === 'chat' && msg.room !== 'guild') { said.set(msg.line.uid, { text: msg.line.text, at: performance.now() }); typingAt.delete(msg.line.uid); }
  if (msg.t === 'typing') {
    if (msg.on) typingAt.set(msg.uid, performance.now());
    else typingAt.delete(msg.uid);
  }
  if (msg.t === 'friend') for (const listener of friendListeners) listener(msg);
  if (msg.t === 'guild') for (const listener of guildListeners) listener(msg);
  if (msg.t === 'nick') for (const listener of nickListeners) listener(msg);
  if (msg.t === 'mail') for (const listener of mailListeners) listener();
  // 접속자 id는 임의 문자열이라 프로토타입 키(constructor 등)를 아는 접속자로 오인하지 않게 직접 확인한다
  const prevPeer = 'uid' in msg && Object.hasOwn(prev.others, msg.uid) ? prev.others[msg.uid] : undefined;
  if (msg.t === 'move') {
    // 모르는 접속자의 move는 상태에 반영되지 않는다 — 보간 항목도 남기지 않는다
    if (!Object.hasOwn(state.others, msg.uid)) {
      glides.delete(msg.uid);
    } else {
      const samePeerRegion = prevPeer?.presence.region === msg.region;
      const at = performance.now();
      // 지역이 바뀌면 좌표계가 달라진다 — 거리와 무관하게 그 자리로 바로 옮긴다
      glides.set(msg.uid, prevPeer && !samePeerRegion
        ? { from: { x: msg.x, y: msg.y }, to: { x: msg.x, y: msg.y }, at }
        : nextGlide(glides.get(msg.uid) ?? null, msg, at, wrapPeriodOf(msg.region)));
    }
  }
  const regionChanged = msg.t === 'move' && prevPeer?.presence.region !== msg.region;
  const zoneChanged = msg.t === 'move' && (prevPeer?.presence.zone ?? null) !== (msg.zone ?? null);
  const prevLook = prevPeer?.presence.look;
  const lookChanged = msg.t === 'move' && msg.look !== undefined
    && (prevLook?.shirt !== msg.look.shirt || prevLook?.pants !== msg.look.pants
      || prevLook?.outfit !== msg.look.outfit || prevLook?.hat !== msg.look.hat
      || prevLook?.costume !== msg.look.costume || prevLook?.boatSkin !== msg.look.boatSkin);
  const nickChanged = msg.t === 'nick' && state !== prev;
  const boatChanged = msg.t === 'boat' && state !== prev;
  if (
    msg.t === 'hello'
    || msg.t === 'join'
    || msg.t === 'leave'
    || msg.t === 'chat'
    || msg.t === 'localHistory'
    || msg.t === 'notices'
    || msg.t === 'error'
    || regionChanged
    || zoneChanged
    || lookChanged
    || nickChanged
    || boatChanged
  ) {
    notify();
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

function reset(): void {
  state = EMPTY_LIVE;
  noticesUpdatedAt = 0;
  glides.clear();
  clearFx('live.peerCatch');
  myTypingAt = null;
  myIdleSince = null;
  notify();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getState = () => state;

/** 실시간 채널 연결을 게임 화면 수명에 묶는다 */
export function useLive(): void {
  const { ready, uid } = useSession();
  const consentReady = useConsentReady();
  useEffect(() => {
    if (!ready || !uid || !consentReady) return;
    if (!isDocumentPrerendering()) {
      conn = openLive(receive);
      return () => { conn?.close(); conn = null; reset(); };
    }
    let cancelled = false;
    const doc = document;
    const onActivate = () => {
      if (cancelled) return;
      conn = openLive(receive);
    };
    doc.addEventListener('prerenderingchange', onActivate, { once: true });
    return () => {
      cancelled = true;
      doc.removeEventListener('prerenderingchange', onActivate);
      if (conn) {
        conn.close();
        conn = null;
        reset();
      }
    };
  }, [ready, uid, consentReady]);
}

/** 그 바다에 있는 다른 플레이어 목록. 차단한 사람도 들어 있다(접속 상태는 차단과 무관하다) */
export function usePlayersIn(region: string): PlayerListItem[] {
  const s = useSyncExternalStore(subscribe, getState, getState);
  return selectPlayersInRegion(s, region);
}

/** 친구 알림(받은 요청·내 요청의 수락)을 받는다. 돌려준 함수로 구독을 끝낸다 */
export function onFriendEvent(listener: (e: FriendEvent) => void): () => void {
  friendListeners.add(listener);
  return () => { friendListeners.delete(listener); };
}

/** 길드 알림을 받는다. 반환값은 구독을 멈춘다 */
export function onGuildEvent(listener: (e: GuildEvent) => void): () => void {
  guildListeners.add(listener);
  return () => { guildListeners.delete(listener); };
}

/** 닉네임 변경 알림을 받는다. 돌려준 함수로 구독을 끝낸다 */
export function onNickEvent(listener: (e: NickEvent) => void): () => void {
  nickListeners.add(listener);
  return () => { nickListeners.delete(listener); };
}

/** 새 우편 도착 알림을 받는다. 돌려준 함수로 구독을 끝낸다 */
export function onMailEvent(listener: () => void): () => void {
  mailListeners.add(listener);
  return () => { mailListeners.delete(listener); };
}

/** 내 닉네임 변경 직후 서버 브로드캐스트 전에도 3방 채팅·접속 목록 닉네임을 즉시 갱신한다 */
export function applyLocalNick(uid: string | null, nick: string): void {
  const targetUid = uid ?? state.you;
  if (!targetUid) return;
  const prev = state;
  state = applyLiveMessage(state, { t: 'nick', uid: targetUid, nick }, Date.now());
  if (state !== prev) notify();
}

/** 그 플레이어가 지금 실시간 채널에 접속해 있는가 — 위치를 한 번이라도 보낸 연결만 접속으로 본다 */
export function useOnline(uid: string): boolean {
  const s = useSyncExternalStore(subscribe, getState, getState);
  return Object.hasOwn(s.others, uid);
}

type Speech = string | 'typing' | null;
const speechOf = (b: Bubble | null): Speech => b ? (b.kind === 'chat' ? b.text : 'typing') : null;

/**
 * 프레임마다 부른다 — 그 바다의 다른 플레이어를 보간한 위치로 돌려주고, 내 머리 위 말풍선을 함께 돌려준다.
 * 내 말풍선은 서버가 돌려준 내 전체·지역 채팅과 내 입력 중 표시로, 다른 플레이어에게 보이는 것과 같다.
 */
export function liveFrame(region: string, now: number): {
  others: { x: number; y: number; nick: string; line: boolean; bob: Bob | null; stale: boolean; bubble: Speech; idle: string | null; look?: Look; boat: number; guild: string | null }[];
  bubble: Speech;
  /** 내 머리 위에 그릴 방치 시간. 말풍선이 떠 있거나 낚시 중이 아니거나 첫 결과 전이면 null */
  idle: string | null;
} {
  const wall = Date.now();
  const others = othersInRegion(state, region).map(o => {
    const { uid, x, y, nick, line, bob, look, boat, guild } = o.presence;
    const pos = glidePosition(glides.get(uid) ?? nextGlide(null, { x, y }, now), now);
    const pack = REGION_PACKS[region as RegionId];
    const period = pack?.wrapX ? pack.bounds.w : undefined;
    // wrap 팩은 그리는 x를 정본으로 접고, 찌도 같은 사본으로 맞춘다 — 줄이 화면을 가로지르지 않게
    const px = period ? wrapX(pos.x, pack!.bounds) : pos.x;
    const pbob = bob ? { x: period ? nearestCopyX(bob.x, px, period) : bob.x, y: bob.y } : null;
    const bubble = speechOf(bubbleOf(said.get(uid) ?? null, typingAt.get(uid) ?? null, now));
    // 말풍선이 떠 있는 동안에는 방치 시간을 그리지 않는다
    const idle = bubble === null ? idleLabel(o.idleSince, wall) : null;
    return { x: px, y: pos.y, nick, line, bob: pbob, stale: isStale(o, wall), bubble, idle, boat, guild: guild ?? null, ...(look ? { look } : {}) };
  });
  const mine = state.you === null ? null : said.get(state.you) ?? null;
  const bubble = speechOf(bubbleOf(mine, myTypingAt, now));
  return { others, bubble, idle: bubble === null ? idleLabel(myIdleSince, wall) : null };
}

/** 그 바다에 접속한 길드원의 위치 — 미니맵이 그릴 때마다 부른다 */
export function guildMatesIn(region: string, uids: ReadonlySet<string>): { uid: string; x: number; y: number }[] {
  return matesInRegion(state, region, uids);
}

/**
 * 내 위치를 송신 주기마다 보낸다. 탭이 숨겨져 있으면 보내지 않고, 다시 보이거나 재연결되면 현재 위치를 다시 보낸다.
 * @param read 지금 위치와 낚싯줄 상태
 */
export function useLivePosition(read: () => MyPosition): void {
  useEffect(() => {
    let last: SentPosition | null = null;
    let seenHello = helloCount;
    const timer = setInterval(() => {
      const cur = read();
      myIdleSince = cur.idleMs === undefined ? null : Date.now() - cur.idleMs;
      if (!conn) return;
      if (document.hidden || seenHello !== helloCount) { last = null; seenHello = helloCount; if (document.hidden) return; }
      const next = nextPositionMessage(last, cur);
      last = next.sent;
      if (next.msg) conn.send(next.msg);
    }, LIVE_MOVE_MS);
    return () => clearInterval(timer);
  }, [read]);
}

export interface ChatView {
  /** 채팅을 쓸 수 있는 환경인가. 로컬 모드에는 실시간 채널이 없다 */
  enabled: boolean;
  /** 내 id. 연결 전에는 null */
  you: string | null;
  globalLines: readonly ChatLine[];
  localLines: readonly ChatLine[];
  /** 내 길드의 채팅 줄 */
  guildLines: readonly ChatLine[];
  error: ChatError | null;
  errorRetryAfterMs: number | null;
  globalCooldownUntil: number;
  globalCooldownExempt: boolean;
}

/** 채팅 목록과 마지막 거부 이유 */
export function useChat(): ChatView {
  const s = useSyncExternalStore(subscribe, getState, getState);
  return {
    enabled: liveAvailable,
    you: s.you,
    globalLines: s.globalChat,
    localLines: s.localChat,
    guildLines: s.guildChat,
    error: s.chatError,
    errorRetryAfterMs: s.chatErrorRetryAfterMs,
    globalCooldownUntil: s.globalCooldownUntil,
    globalCooldownExempt: s.globalCooldownExempt,
  };
}

/** 서버에서 받은 마감 전 공지 목록과 수신 시각·동기화 여부를 구독한다 */
export function useLiveNotices(): { notices: readonly NoticeItem[]; updatedAt: number; noticesSynced: boolean } {
  const s = useSyncExternalStore(subscribe, getState, getState);
  return { notices: s.notices, updatedAt: noticesUpdatedAt, noticesSynced: s.noticesSynced };
}

/** 현재 지역을 기억하고 연결 중이면 지역 채팅 동기화를 요청한다 */
export function sendRegion(region: string): void {
  currentRegion = region;
  conn?.send({ t: 'region', region });
}

/** 입력 중 표시를 켜고 끈다. 연결이 끊긴 동안에는 버린다 */
export function sendTyping(on: boolean): void {
  if (!conn) return;
  conn.send({ t: 'typing', on });
  myTypingAt = on ? performance.now() : null;
}

/** 그 방에 채팅을 보낸다 */
export function sendChat(text: string, room: ChatRoom = 'local'): void {
  if (!conn) return;
  conn.send({ t: 'chat', text, room });
}

/** 보이고 있는 거부 이유를 지운다 */
export function clearChatError(): void {
  if (state.chatError === null && state.chatErrorRetryAfterMs === null) return;
  state = { ...state, chatError: null, chatErrorRetryAfterMs: null };
  notify();
}

/** 차단한 사람의 채팅 줄을 화면에서 지운다 */
export function hideAuthor(uid: string): void {
  state = withoutAuthor(state, uid);
  notify();
}

// 입력 중 표시를 켠 동안 다시 알리는 간격 — 받는 쪽은 소식이 끊기면 스스로 끈다
const TYPING_REFRESH_MS = 4000;

/** 채팅 입력 중(포커스가 있고 글이 있음)인 동안 입력 중 표시를 켜 둔다. 끝나거나 화면이 사라지면 끈다 */
export function useTypingSignal(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    sendTyping(true);
    const timer = setInterval(() => sendTyping(true), TYPING_REFRESH_MS);
    return () => { clearInterval(timer); sendTyping(false); };
  }, [active]);
}

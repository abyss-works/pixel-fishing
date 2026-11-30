// 실시간 버스 공유 계약 및 단일 프로세스 인메모리 폴백 구현.
// 다중 파드 환경에서는 RedisLiveBus가 구현하고, 로컬·단위·Redis 장애 시 InProcessLiveBus로 폴백한다.
import type { Presence, ServerMessage } from '../../src/game/rules/live.js';
import type { CatchFxPayload } from './livePresence.js';

/** 서버 간에 공유하는 접속 스냅샷. idleSince는 서버 epoch ms 기준 방치 시작 시각이고, 클라이언트로 보낼 때는 idleMs로 바꾼다 */
export type BusPresence = Presence & { idleSince?: number };

export interface RelayBroadcastPayload {
  sourcePodId: string;
  fromUid: string;
  msg: ServerMessage;
  room?: 'global' | 'local' | 'guild';
  region?: string | null;
  guildId?: string | null;
}

export interface OnlineEntry {
  uid: string;
  guest: boolean;
  podId: string;
  updatedAtMs: number;
}

/** 계정 하나에 한 번 — 같은 계정이 여러 파드에 걸쳐 있어도 첫 항목만 남긴다 */
export function uniqueOnline(entries: readonly OnlineEntry[]): OnlineEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => {
    if (seen.has(e.uid)) return false;
    seen.add(e.uid);
    return true;
  });
}

/** 온라인 명부의 저장 키 — 계정과 파드 조합마다 항목 하나 */
export const onlineField = (uid: string, podId?: string): string => `${uid}:${podId ?? ''}`;

export type LiveBusEvent =
  | { t: 'notifyUser'; uid: string; msg: ServerMessage; sourcePodId?: string }
  | { t: 'notifyGuild'; guildId: string; msg: ServerMessage; sourcePodId?: string }
  | { t: 'notifyAll'; msg: ServerMessage; sourcePodId?: string }
  | { t: 'setNick'; uid: string; nick: string; sourcePodId?: string }
  | { t: 'setFame'; uid: string; fame: number; sourcePodId?: string }
  | { t: 'setBoat'; uid: string; boat: number; sourcePodId?: string }
  | { t: 'setBlocked'; uid: string; ids: string[]; sourcePodId?: string }
  | { t: 'setGuild'; uid: string; guild: string | null; name: string | null; sourcePodId?: string }
  | { t: 'broadcastCatchFx'; uid: string; payload: CatchFxPayload; sourcePodId?: string }
  | { t: 'disconnectWidget'; uid: string; sourcePodId?: string }
  | ({ t: 'relayBroadcast' } & RelayBroadcastPayload);

export type LiveBusHandler = (event: LiveBusEvent) => void;

export interface PodMetricsSnapshot {
  podId: string;
  updatedAt: string;
  connections?: number;
  onlineUsers?: number;
  [key: string]: unknown;
}

export interface LiveBus {
  notifyUser(uid: string, msg: ServerMessage): Promise<void>;
  notifyGuild(guildId: string, msg: ServerMessage): Promise<void>;
  notifyAll(msg: ServerMessage): Promise<void>;
  setNick(uid: string, nick: string): Promise<void>;
  setFame(uid: string, fame: number): Promise<void>;
  setBoat(uid: string, boat: number): Promise<void>;
  setBlocked(uid: string, ids: readonly string[]): Promise<void>;
  setGuild(uid: string, guild: string | null, name: string | null): Promise<void>;
  broadcastCatchFx(uid: string, payload: CatchFxPayload): Promise<void>;
  disconnectWidget(uid: string): Promise<void>;
  relayBroadcast(payload: RelayBroadcastPayload): Promise<void>;
  publishPresence(presence: BusPresence, podId?: string): Promise<void>;
  removePresence(uid: string, podId?: string): Promise<void>;
  listPresence(): Promise<BusPresence[]>;
  presenceOf(uid: string): Promise<BusPresence | null>;
  /** 그 계정의 프레즌스를 마지막으로 발행한 파드. 없으면 null */
  presenceOwnerOf(uid: string): Promise<string | null>;
  publishOnline(entry: OnlineEntry): Promise<void>;
  removeOnline(uid: string, podId?: string): Promise<void>;
  /** 이 파드의 온라인 항목을 지우고, 그 계정이 다른 파드에 남아 있는지 돌려준다 */
  releaseOnline(uid: string, podId: string): Promise<boolean>;
  listOnline(): Promise<OnlineEntry[]>;
  isUserOnline(uid: string): Promise<boolean>;
  /** 공유 저장소가 연결되거나 재연결될 때 부를 핸들러. 해제 함수를 돌려준다 */
  onReady(handler: () => void): () => void;
  acquireAlertLock(key: string, ttlSec: number): Promise<boolean>;
  publishPodMetrics(podId: string, metrics: PodMetricsSnapshot): Promise<void>;
  removePodMetrics(podId: string): Promise<void>;
  listPodMetrics(): Promise<PodMetricsSnapshot[]>;
  subscribe(handler: LiveBusHandler): () => void;
  close(): Promise<void>;
}

/** 단일 프로세스 인메모리 LiveBus 구현 */
export class InProcessLiveBus implements LiveBus {
  private readonly handlers = new Set<LiveBusHandler>();
  private readonly presences = new Map<string, { presence: Presence; podId?: string }>();
  private readonly onlineEntries = new Map<string, OnlineEntry>();
  private readonly alertLocks = new Map<string, number>();
  private readonly podMetrics = new Map<string, PodMetricsSnapshot>();

  private emit(event: LiveBusEvent): void {
    for (const handler of this.handlers) {
      handler(event);
    }
  }

  async notifyUser(uid: string, msg: ServerMessage): Promise<void> {
    this.emit({ t: 'notifyUser', uid, msg });
  }

  async notifyGuild(guildId: string, msg: ServerMessage): Promise<void> {
    this.emit({ t: 'notifyGuild', guildId, msg });
  }

  async notifyAll(msg: ServerMessage): Promise<void> {
    this.emit({ t: 'notifyAll', msg });
  }

  async setNick(uid: string, nick: string): Promise<void> {
    this.emit({ t: 'setNick', uid, nick });
  }

  async setFame(uid: string, fame: number): Promise<void> {
    this.emit({ t: 'setFame', uid, fame });
  }

  async setBoat(uid: string, boat: number): Promise<void> {
    this.emit({ t: 'setBoat', uid, boat });
  }

  async setBlocked(uid: string, ids: readonly string[]): Promise<void> {
    this.emit({ t: 'setBlocked', uid, ids: [...ids] });
  }

  async setGuild(uid: string, guild: string | null, name: string | null): Promise<void> {
    this.emit({ t: 'setGuild', uid, guild, name });
  }

  async broadcastCatchFx(uid: string, payload: CatchFxPayload): Promise<void> {
    this.emit({ t: 'broadcastCatchFx', uid, payload });
  }

  async disconnectWidget(uid: string): Promise<void> {
    this.emit({ t: 'disconnectWidget', uid });
  }

  async relayBroadcast(payload: RelayBroadcastPayload): Promise<void> {
    this.emit({ t: 'relayBroadcast', ...payload });
  }

  async publishPresence(presence: BusPresence, podId?: string): Promise<void> {
    this.presences.set(presence.uid, { presence, podId });
  }

  async removePresence(uid: string, podId?: string): Promise<void> {
    const existing = this.presences.get(uid);
    if (!existing) return;
    if (podId !== undefined && existing.podId !== podId) return;
    this.presences.delete(uid);
  }

  async listPresence(): Promise<BusPresence[]> {
    return [...this.presences.values()].map(entry => entry.presence);
  }

  async presenceOf(uid: string): Promise<BusPresence | null> {
    return this.presences.get(uid)?.presence ?? null;
  }

  async presenceOwnerOf(uid: string): Promise<string | null> {
    return this.presences.get(uid)?.podId ?? null;
  }

  async publishOnline(entry: OnlineEntry): Promise<void> {
    this.onlineEntries.set(onlineField(entry.uid, entry.podId), entry);
  }

  async removeOnline(uid: string, podId?: string): Promise<void> {
    if (podId !== undefined) {
      this.onlineEntries.delete(onlineField(uid, podId));
      return;
    }
    for (const [key, entry] of this.onlineEntries) {
      if (entry.uid === uid) this.onlineEntries.delete(key);
    }
  }

  async releaseOnline(uid: string, podId: string): Promise<boolean> {
    this.onlineEntries.delete(onlineField(uid, podId));
    return [...this.onlineEntries.values()].some((entry) => entry.uid === uid);
  }

  async listOnline(): Promise<OnlineEntry[]> {
    return [...this.onlineEntries.values()];
  }

  async isUserOnline(uid: string): Promise<boolean> {
    return [...this.onlineEntries.values()].some((entry) => entry.uid === uid);
  }

  onReady(_handler: () => void): () => void {
    return () => {};
  }

  async acquireAlertLock(key: string, ttlSec: number): Promise<boolean> {
    const now = Date.now();
    const expiresAt = this.alertLocks.get(key);
    if (expiresAt !== undefined && expiresAt > now) {
      return false;
    }
    this.alertLocks.set(key, now + Math.max(1, ttlSec) * 1000);
    return true;
  }

  async publishPodMetrics(podId: string, metrics: PodMetricsSnapshot): Promise<void> {
    this.podMetrics.set(podId, { ...metrics, podId });
  }

  async removePodMetrics(podId: string): Promise<void> {
    this.podMetrics.delete(podId);
  }

  async listPodMetrics(): Promise<PodMetricsSnapshot[]> {
    return [...this.podMetrics.values()];
  }

  subscribe(handler: LiveBusHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    this.presences.clear();
    this.onlineEntries.clear();
    this.alertLocks.clear();
    this.podMetrics.clear();
  }
}

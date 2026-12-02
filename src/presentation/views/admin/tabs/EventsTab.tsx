// 이벤트 구역 — 라이브 이벤트 목록(조기 종료 및 추첨 실행)과 선택한 이벤트의 추첨 확정 내역을 관리한다.
import { useState } from 'react';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import DataTable from '../../../ui/DataTable';
import EmptyState from '../../../ui/EmptyState';
import Field from '../../../ui/Field';
import { fmtGold } from '../../../ui/format';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import Note from '../../../ui/Note';
import Select from '../../../ui/Select';
import Skeleton from '../../../ui/Skeleton';
import TextArea from '../../../ui/TextArea';
import TextInput from '../../../ui/TextInput';
import { useDialogs } from '../../../ui/useDialogs';
import type {
  AdminEventDrawRow,
  AdminLiveEventDrawRequest,
  AdminLiveEventRow,
  LiveEventKind,
} from '../../../../features/admin/model/types';
import { useAdminAuth } from '../../../../features/admin/service/accessContext';
import { useAdminEvents } from '../../../../features/admin/service/useAdminEvents';
import { AdminCard, AdminSplit, AdminTableWrap, TabState } from '../layout';

const NO_EVENTS: AdminLiveEventRow[] = [];
const NO_DRAWS: AdminEventDrawRow[] = [];
const currentNowMs = () => Date.now();

type AdminEventStatus = '진행 중' | '예정' | '종료' | '비활성';
type DrawRewardKind = NonNullable<AdminLiveEventDrawRequest['rewardKind']>;

const KIND_LABEL: Record<LiveEventKind, string> = {
  trio: '삼총사',
  championship: '강태공',
  draw: '행운왕',
};

const STATUS_TONE: Record<AdminEventStatus, 'gold' | 'accent' | 'dim'> = {
  '진행 중': 'gold',
  예정: 'accent',
  종료: 'dim',
  비활성: 'dim',
};

const REWARD_KIND_LABEL: Record<DrawRewardKind, string> = {
  none: '교환권 또는 안내',
  gold: '골드',
  item: '아이템',
  hat: '모자',
};

function eventStatusOf(
  ev: Pick<AdminLiveEventRow, 'active' | 'startsAt' | 'endsAt'>,
  nowMs: number,
): AdminEventStatus {
  if (!ev.active) return '비활성';
  const startMs = Date.parse(ev.startsAt);
  const endMs = Date.parse(ev.endsAt);
  if (Number.isFinite(endMs) && nowMs >= endMs) return '종료';
  if (Number.isFinite(startMs) && nowMs < startMs) return '예정';
  return '진행 중';
}

function isDrawableEvent(
  ev: Pick<AdminLiveEventRow, 'kind' | 'endsAt'>,
  nowMs: number,
): boolean {
  if (ev.kind !== 'trio' && ev.kind !== 'draw') return false;
  const endMs = Date.parse(ev.endsAt);
  return Number.isFinite(endMs) && endMs <= nowMs;
}

function fmtKstDateTime(iso: string | null): string {
  if (!iso) return '--';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '--';
  const kst = new Date(ms + 9 * 3_600_000);
  return kst.toISOString().slice(0, 16).replace('T', ' ');
}

function localInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function maskPin(pin: string): string {
  if (pin.length <= 4) return '****';
  return `${'*'.repeat(Math.min(8, pin.length - 4))}${pin.slice(-4)}`;
}

function formatDrawRewardCell(row: AdminEventDrawRow): string {
  const base = REWARD_KIND_LABEL[row.rewardKind] ?? row.rewardKind;
  if (row.rewardKind === 'item' && row.rewardId) {
    return `${base} (${row.rewardId} ×${row.rewardQty})`;
  }
  if (row.rewardKind === 'hat' && row.rewardId) {
    return `${base} (${row.rewardId})`;
  }
  return base;
}

export default function EventsTab() {
  const { access } = useAdminAuth();
  const granted = access === 'granted';
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const { eventsQuery, drawsQuery, endEvent, drawEvent, refresh } = useAdminEvents(granted, selectedEventId);
  const { confirm, dialogs } = useDialogs();

  const events = eventsQuery.data ?? NO_EVENTS;
  const draws = drawsQuery.data ?? NO_DRAWS;
  const selectedEvent = selectedEventId === null
    ? null
    : (events.find(ev => ev.id === selectedEventId) ?? null);

  const [nowMs, setNowMs] = useState(currentNowMs);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [revealedPinIds, setRevealedPinIds] = useState<ReadonlySet<number>>(() => new Set());
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [drawTarget, setDrawTarget] = useState<AdminLiveEventRow | null>(null);
  const [drawCount, setDrawCount] = useState('1');
  const [drawRewardKind, setDrawRewardKind] = useState<DrawRewardKind>('none');
  const [drawRewardId, setDrawRewardId] = useState('');
  const [drawRewardQty, setDrawRewardQty] = useState('1');
  const [drawGold, setDrawGold] = useState('0');
  const [drawPinsText, setDrawPinsText] = useState('');
  const [drawExpiresInput, setDrawExpiresInput] = useState('');
  const [drawMailTitle, setDrawMailTitle] = useState('');
  const [drawMailBody, setDrawMailBody] = useState('');
  const [drawSeed, setDrawSeed] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [drawFailure, setDrawFailure] = useState<string | null>(null);

  const markBusy = (eventId: string, active: boolean) => {
    setBusyIds(prev => {
      const next = new Set(prev);
      if (active) next.add(eventId);
      else next.delete(eventId);
      return next;
    });
  };

  const togglePinReveal = (drawId: number) => {
    setRevealedPinIds(prev => {
      const next = new Set(prev);
      if (next.has(drawId)) next.delete(drawId);
      else next.add(drawId);
      return next;
    });
  };

  const openDrawModal = (ev: AdminLiveEventRow) => {
    if (drawing || busyIds.has(ev.id) || !isDrawableEvent(ev, nowMs)) return;
    setDrawTarget(ev);
    setDrawCount('1');
    setDrawRewardKind('none');
    setDrawRewardId('');
    setDrawRewardQty('1');
    setDrawGold('0');
    setDrawPinsText('');
    setDrawExpiresInput('');
    setDrawMailTitle('');
    setDrawMailBody('');
    setDrawSeed('');
    setDrawFailure(null);
    setFailure(null);
    setDone(null);
  };

  const closeDrawModal = () => {
    if (drawing) return;
    setDrawTarget(null);
    setDrawFailure(null);
  };

  const handleEnd = async (ev: AdminLiveEventRow) => {
    if (busyIds.has(ev.id) || drawing) return;
    const ok = await confirm({
      layer: 'app',
      title: '이벤트 조기 종료',
      confirmLabel: '조기 종료',
      body: `'${ev.title}' 이벤트를 지금 종료할까요? 종료하면 플레이어가 더 이상 참여할 수 없어요.`,
    });
    if (!ok || busyIds.has(ev.id)) return;

    markBusy(ev.id, true);
    setFailure(null);
    setDone(null);
    try {
      await endEvent(ev.id);
      setNowMs(currentNowMs());
      setDone(`'${ev.title}' 이벤트를 조기 종료했어요.`);
    } catch (e) {
      setFailure(String((e as { message?: unknown }).message ?? e));
    } finally {
      markBusy(ev.id, false);
    }
  };

  const submitDraw = async () => {
    if (!drawTarget || drawing) return;
    setDrawFailure(null);

    const count = Number(drawCount.trim());
    if (!Number.isSafeInteger(count) || count < 1) {
      setDrawFailure('당첨 인원은 1 이상 정수여야 해요.');
      return;
    }

    const goldNum = drawGold.trim() === '' ? 0 : Number(drawGold.trim());
    if (!Number.isSafeInteger(goldNum) || goldNum < 0) {
      setDrawFailure('골드는 0 이상 정수여야 해요.');
      return;
    }

    const trimmedRewardId = drawRewardId.trim();
    const rewardQtyNum = Number(drawRewardQty.trim());
    if (drawRewardKind === 'item') {
      if (!trimmedRewardId) {
        setDrawFailure('아이템 보상은 아이템 ID를 입력해야 해요.');
        return;
      }
      if (!Number.isSafeInteger(rewardQtyNum) || rewardQtyNum < 1) {
        setDrawFailure('아이템 수량은 1 이상 정수여야 해요.');
        return;
      }
    }
    if (drawRewardKind === 'hat' && !trimmedRewardId) {
      setDrawFailure('모자 보상은 모자 ID를 입력해야 해요.');
      return;
    }

    const rewardPins = drawPinsText
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);
    if (rewardPins.length > 0 && rewardPins.length < count) {
      setDrawFailure(`교환권 번호는 당첨 인원(${count}명) 이상 입력하거나 모두 비워 주세요.`);
      return;
    }

    const hasExpiresInput = drawExpiresInput.trim() !== '';
    const expiresIso = hasExpiresInput ? localInputToIso(drawExpiresInput) : null;
    if (hasExpiresInput && expiresIso === null) {
      setDrawFailure('교환권 유효기간 형식을 확인해 주세요.');
      return;
    }

    const summaryParts = [
      `당첨 인원 ${count}명`,
      `보상 종류 ${REWARD_KIND_LABEL[drawRewardKind]}`,
      ...(goldNum > 0 ? [`골드 ${fmtGold(goldNum)}`] : []),
      ...(rewardPins.length > 0 ? [`교환권 ${rewardPins.length}건`] : []),
    ];

    const ok = await confirm({
      layer: 'app',
      title: '이벤트 추첨 확정',
      confirmLabel: '추첨 확정',
      body: `'${drawTarget.title}' 이벤트의 추첨을 실행할까요? ${summaryParts.join(', ')}으로 확정하며 되돌릴 수 없어요.`,
    });
    if (!ok || drawing) return;

    const payload: Omit<AdminLiveEventDrawRequest, 'op'> = {
      eventId: drawTarget.id,
      count,
      rewardKind: drawRewardKind,
      ...(drawRewardKind === 'item' ? { rewardId: trimmedRewardId, rewardQty: rewardQtyNum } : {}),
      ...(drawRewardKind === 'hat' ? { rewardId: trimmedRewardId } : {}),
      ...(goldNum > 0 ? { gold: goldNum } : {}),
      ...(rewardPins.length > 0 ? { rewardPins } : {}),
      ...(expiresIso !== null ? { rewardExpiresAt: expiresIso } : {}),
      ...(drawMailTitle.trim() ? { mailTitle: drawMailTitle.trim() } : {}),
      ...(drawMailBody.trim() ? { mailBody: drawMailBody.trim() } : {}),
      ...(drawSeed.trim() ? { seed: drawSeed.trim() } : {}),
    };

    const targetEvent = drawTarget;
    setDrawing(true);
    setFailure(null);
    setDone(null);
    try {
      const outcome = await drawEvent(payload);
      const drawnCount = outcome?.draws?.length ?? 0;
      const eligiblePart = typeof outcome?.eligibleCount === 'number'
        ? ` (응모 대상 ${outcome.eligibleCount.toLocaleString('ko-KR')}명)`
        : '';
      const seedPart = outcome?.seed ? ` 시드 ${outcome.seed}` : '';
      setSelectedEventId(targetEvent.id);
      setRevealedPinIds(new Set());
      setDrawTarget(null);
      setDone(`'${targetEvent.title}' 추첨을 확정했어요. 당첨 ${drawnCount}명${eligiblePart}.${seedPart}`);
    } catch (e) {
      setDrawFailure(String((e as { message?: unknown }).message ?? e));
    } finally {
      setDrawing(false);
    }
  };

  return (
    <>
      <TabState error={eventsQuery.error} onRetry={refresh} />
      {!granted && <Note className="my-0">운영 DB에 연결하거나 admins에 등록하면 채워져요.</Note>}
      {failure && <Note tone="warn" className="my-0">{failure}</Note>}
      {done && <Note className="my-0">{done}</Note>}

      <AdminCard
        title={`라이브 이벤트 (${events.length})`}
        badge={<Badge tone="dim" size="2xs">한국 시간 표시</Badge>}
        actions={(
          <Button size="sm" variant="ghost" disabled={!granted} onClick={() => { setNowMs(currentNowMs()); refresh(); }}>
            새로고침
          </Button>
        )}
      >
        {granted && eventsQuery.loading ? (
          <div role="status" aria-label="이벤트 목록을 불러오는 중" className="flex flex-col gap-2 p-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : events.length === 0 ? (
          <EmptyState message="등록된 라이브 이벤트가 없어요." />
        ) : (
          <AdminTableWrap scroll>
            <DataTable>
              <thead>
                <tr>
                  <th className="text-left">종류</th>
                  <th className="text-left">제목</th>
                  <th className="text-left">시작 시각 (KST)</th>
                  <th className="text-left">종료 시각 (KST)</th>
                  <th className="text-left">상태</th>
                  <th className="text-left">동작</th>
                </tr>
              </thead>
              <tbody>
                {events.map(ev => {
                  const status = eventStatusOf(ev, nowMs);
                  const selected = selectedEventId === ev.id;
                  const rowBusy = busyIds.has(ev.id);
                  return (
                    <tr key={ev.id} className={selected ? 'is-selected' : undefined}>
                      <td className="whitespace-nowrap">
                        <Badge tone="accent" size="xs">{KIND_LABEL[ev.kind] ?? ev.kind}</Badge>
                      </td>
                      <td className="text-xs min-w-[180px]">
                        <div className="font-medium text-text">{ev.title}</div>
                        <div className="mt-0.5 font-mono text-2xs text-text-dim">{ev.id}</div>
                      </td>
                      <td className="text-2xs text-text-dim whitespace-nowrap">{fmtKstDateTime(ev.startsAt)}</td>
                      <td className="text-2xs text-text-dim whitespace-nowrap">{fmtKstDateTime(ev.endsAt)}</td>
                      <td className="whitespace-nowrap">
                        <Badge tone={STATUS_TONE[status]} size="xs">{status}</Badge>
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="xs"
                            variant={selected ? 'accent' : 'ghost'}
                            pressed={selected}
                            onClick={() => { setSelectedEventId(ev.id); setRevealedPinIds(new Set()); }}
                          >
                            당첨 내역
                          </Button>
                          {status === '진행 중' && (
                            <Button
                              size="xs"
                              variant="danger"
                              disabled={!granted || rowBusy || drawing}
                              onClick={() => void handleEnd(ev)}
                            >
                              조기 종료
                            </Button>
                          )}
                          {isDrawableEvent(ev, nowMs) && (
                            <Button
                              size="xs"
                              disabled={!granted || rowBusy || drawing}
                              onClick={() => openDrawModal(ev)}
                            >
                              추첨 실행
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          </AdminTableWrap>
        )}
      </AdminCard>

      <AdminCard
        title={selectedEvent ? `추첨 확정 내역: ${selectedEvent.title}` : '추첨 확정 내역'}
        badge={selectedEvent ? <Badge tone="dim" size="2xs">{`${draws.length}건`}</Badge> : undefined}
      >
        {selectedEventId === null ? (
          <EmptyState message="위 이벤트 목록에서 당첨 내역을 선택해 주세요." />
        ) : drawsQuery.error ? (
          <TabState error={drawsQuery.error} onRetry={drawsQuery.refresh} />
        ) : granted && drawsQuery.loading ? (
          <div role="status" aria-label="당첨 내역을 불러오는 중" className="flex flex-col gap-2 p-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : draws.length === 0 ? (
          <EmptyState message="확정된 추첨 내역이 없어요." />
        ) : (
          <AdminTableWrap scroll>
            <DataTable>
              <thead>
                <tr>
                  <th className="text-left">순위</th>
                  <th className="text-left">당첨자</th>
                  <th className="text-left">보상 종류</th>
                  <th className="text-right">골드</th>
                  <th className="text-left">교환권 번호</th>
                  <th className="text-left">시드</th>
                  <th className="text-left">추첨 시각 (KST)</th>
                </tr>
              </thead>
              <tbody>
                {draws.map((row, idx) => {
                  const pinRevealed = revealedPinIds.has(row.id);
                  return (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap text-xs font-medium text-gold">{`${idx + 1}위`}</td>
                      <td className="text-xs">
                        {row.nickname ? (
                          <div>
                            <div className="font-medium text-text">{row.nickname}</div>
                            <div className="font-mono text-2xs text-text-dim">{row.userId}</div>
                          </div>
                        ) : (
                          <span className="font-mono text-2xs text-text">{row.userId}</span>
                        )}
                      </td>
                      <td className="text-xs whitespace-nowrap">{formatDrawRewardCell(row)}</td>
                      <td className="text-xs text-right whitespace-nowrap">
                        {row.gold > 0 ? fmtGold(row.gold) : '-'}
                      </td>
                      <td className="text-xs">
                        {row.rewardPin ? (
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs text-text">
                                {pinRevealed ? row.rewardPin : maskPin(row.rewardPin)}
                              </span>
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => togglePinReveal(row.id)}
                                aria-label={pinRevealed ? '교환권 번호 숨기기' : '교환권 번호 확인'}
                              >
                                {pinRevealed ? '숨기기' : '확인'}
                              </Button>
                            </div>
                            {row.rewardExpiresAt && (
                              <span className="text-2xs text-text-dim">
                                {`유효기간 ${fmtKstDateTime(row.rewardExpiresAt)}`}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-text-dim">-</span>
                        )}
                      </td>
                      <td className="font-mono text-2xs text-text-dim whitespace-nowrap">{row.seed}</td>
                      <td className="text-2xs text-text-dim whitespace-nowrap">{fmtKstDateTime(row.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          </AdminTableWrap>
        )}
      </AdminCard>

      {drawTarget && (
        <Modal layer="app" xl bare frameless onClose={closeDrawModal}>
          <ModalCard
            title={`추첨 실행: ${drawTarget.title}`}
            onClose={drawing ? undefined : closeDrawModal}
            confirm={(
              <ButtonRow>
                <Button size="sm" variant="ghost" disabled={drawing} onClick={closeDrawModal}>
                  취소
                </Button>
                <Button size="sm" variant="primary" disabled={!granted || drawing} onClick={() => void submitDraw()}>
                  추첨 실행
                </Button>
              </ButtonRow>
            )}
          >
            <div className="flex flex-col gap-3">
              <AdminSplit variant="3">
                <Field label="당첨 인원" hint="1 이상 정수">
                  <TextInput
                    inputMode="numeric"
                    value={drawCount}
                    onChange={e => { setDrawCount(e.target.value); setDrawFailure(null); }}
                  />
                </Field>
                <Field label="보상 종류">
                  <Select
                    value={drawRewardKind}
                    onChange={e => { setDrawRewardKind(e.target.value as DrawRewardKind); setDrawFailure(null); }}
                  >
                    <option value="none">교환권 또는 안내</option>
                    <option value="gold">골드</option>
                    <option value="item">아이템</option>
                    <option value="hat">모자</option>
                  </Select>
                </Field>
                <Field label="골드" hint="0 이상 정수">
                  <TextInput
                    inputMode="numeric"
                    value={drawGold}
                    onChange={e => { setDrawGold(e.target.value); setDrawFailure(null); }}
                  />
                </Field>
              </AdminSplit>

              {drawRewardKind === 'item' && (
                <AdminSplit variant="2">
                  <Field label="아이템 ID">
                    <TextInput
                      value={drawRewardId}
                      placeholder="예: luck-small"
                      onChange={e => { setDrawRewardId(e.target.value); setDrawFailure(null); }}
                    />
                  </Field>
                  <Field label="아이템 수량" hint="1 이상 정수">
                    <TextInput
                      inputMode="numeric"
                      value={drawRewardQty}
                      onChange={e => { setDrawRewardQty(e.target.value); setDrawFailure(null); }}
                    />
                  </Field>
                </AdminSplit>
              )}

              {drawRewardKind === 'hat' && (
                <Field label="모자 ID">
                  <TextInput
                    value={drawRewardId}
                    placeholder="예: event-hat-basin-conical"
                    onChange={e => { setDrawRewardId(e.target.value); setDrawFailure(null); }}
                  />
                </Field>
              )}

              <Field label="교환권 번호" hint="줄바꿈으로 구분해 입력해요. 비워 두면 교환권 없이 추첨해요.">
                <TextArea
                  rows={3}
                  value={drawPinsText}
                  className="font-mono text-xs"
                  onChange={e => { setDrawPinsText(e.target.value); setDrawFailure(null); }}
                />
              </Field>

              <AdminSplit variant="2">
                <Field label="교환권 유효기간" hint="비워 두면 지정하지 않아요.">
                  <TextInput
                    type="datetime-local"
                    value={drawExpiresInput}
                    onChange={e => { setDrawExpiresInput(e.target.value); setDrawFailure(null); }}
                  />
                </Field>
                <Field label="추첨 시드 (선택)" hint="비워 두면 서버가 자동으로 만들어요.">
                  <TextInput
                    value={drawSeed}
                    onChange={e => { setDrawSeed(e.target.value); setDrawFailure(null); }}
                  />
                </Field>
              </AdminSplit>

              <Field label="우편 제목" hint="비워 두면 기본 안내 제목으로 보내요.">
                <TextInput
                  maxLength={60}
                  value={drawMailTitle}
                  onChange={e => { setDrawMailTitle(e.target.value); setDrawFailure(null); }}
                />
              </Field>

              <Field label="우편 본문" hint="비워 두면 기본 안내 본문으로 보내요.">
                <TextArea
                  rows={3}
                  maxLength={2000}
                  value={drawMailBody}
                  onChange={e => { setDrawMailBody(e.target.value); setDrawFailure(null); }}
                />
              </Field>

              {drawFailure && <Note tone="warn" className="my-0">{drawFailure}</Note>}
            </div>
          </ModalCard>
        </Modal>
      )}

      {dialogs}
    </>
  );
}

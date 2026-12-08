// 이벤트 구역: 라이브 이벤트 생성, 수정, 직접 뽑기 당첨 설정, 조기 종료와 실시간 당첨 배출 및 입상 현황을 관리한다.
import { useState } from 'react';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import CheckToggle from '../../../ui/CheckToggle';
import DataTable from '../../../ui/DataTable';
import EmptyState from '../../../ui/EmptyState';
import Field from '../../../ui/Field';
import FishSprite from '../../../ui/fish/FishSprite';
import Inset from '../../../ui/Inset';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import Note from '../../../ui/Note';
import NumberStepper from '../../../ui/NumberStepper';
import RewardChip, { RewardChipList, type RewardSpec } from '../../../ui/RewardChip';
import Select from '../../../ui/Select';
import SelectList from '../../../ui/SelectList';
import Skeleton from '../../../ui/Skeleton';
import Subheading from '../../../ui/Subheading';
import TextArea from '../../../ui/TextArea';
import TextInput from '../../../ui/TextInput';
import { useDialogs } from '../../../ui/useDialogs';
import {
  BOAT_SKIN_SOURCE_LABEL,
  COSTUME_SOURCE_LABEL,
  DRAW_POOL_MAIL_BODY_MAX,
  DRAW_POOL_MAIL_TITLE_MAX,
  DRAW_POOL_WINNER_MAX,
  DRAW_POOL_WINNER_MIN,
  EVENT_DESC_MAX,
  EVENT_DRAW_REWARD_KINDS,
  EVENT_DRAW_REWARD_KIND_LABEL,
  EVENT_ID_MAX,
  EVENT_KIND_LABEL,
  EVENT_KIND_OPTION_LABEL,
  EVENT_TITLE_MAX,
  HAT_SOURCE_LABEL,
  ITEM_CAP,
  STACKABLE_ITEM_KIND_LABEL,
  TRIO_TARGET_MAX,
  TRIO_TARGET_MIN,
  buildEventWritePayload,
  createEditEventDraft,
  createEmptyEventDraft,
  defaultWinnerCountForKind,
  eventStatusOf,
  findDuplicateTrioTargetIndices,
  findOverlappingChampionship,
  fishNameOrFallback,
  fmtKstDateTime,
  formatEventAdminError,
  formatEventDrawReward,
  isEventEmissionStarted,
  kstInputToIso,
  parseDrawPoolFromEvent,
  pickNextDefaultTrioTarget,
  searchAttachableBoatSkins,
  searchAttachableCostumes,
  searchAttachableHats,
  searchAttachableItems,
  searchTrioTargetFish,
  selectEventEmissionView,
  trioTargetFishById,
  type AdminEventStatus,
  type EventDrawPoolDraft,
  type EventFormDraft,
  type EventTrioTarget,
} from '../../../../features/admin/model/eventDraft';
import type {
  AdminChampionshipPodiumWinner,
  AdminEventDrawRow,
  AdminLiveEventRow,
  EventDrawRewardKind,
  LiveEventKind,
} from '../../../../features/admin/model/types';
import { useAdminAuth } from '../../../../features/admin/service/accessContext';
import { useAdminEventEmission, useAdminEvents } from '../../../../features/admin/service/useAdminEvents';
import { AdminCard, AdminSplit, AdminTableWrap, TabState } from '../layout';

const NO_EVENTS: AdminLiveEventRow[] = [];
const NO_DRAWS: AdminEventDrawRow[] = [];
const NO_PODIUM: readonly AdminChampionshipPodiumWinner[] = [];
const currentNowMs = () => Date.now();

const STATUS_TONE: Record<AdminEventStatus, 'gold' | 'accent' | 'dim'> = {
  '진행 중': 'gold',
  예정: 'accent',
  종료: 'dim',
  비활성: 'dim',
};

function buildDrawRewardSpecs(
  row: Pick<AdminEventDrawRow, 'rewardKind' | 'rewardId' | 'rewardQty' | 'gold'>,
): RewardSpec[] {
  const specs: RewardSpec[] = [];
  if (row.rewardKind === 'item' && row.rewardId) {
    specs.push({ kind: 'item', id: row.rewardId, qty: Math.max(1, row.rewardQty || 1) });
  } else if (row.rewardKind === 'hat' && row.rewardId) {
    specs.push({ kind: 'hat', id: row.rewardId });
  } else if (row.rewardKind === 'costume' && row.rewardId) {
    specs.push({ kind: 'costume', id: row.rewardId });
  } else if (row.rewardKind === 'boatSkin' && row.rewardId) {
    specs.push({ kind: 'boatSkin', id: row.rewardId });
  }
  if (row.gold > 0) {
    specs.push({ kind: 'gold', amount: row.gold });
  }
  return specs;
}

export default function EventsTab({
  onCompose,
  onSendMail,
}: {
  onCompose?: (userId: string) => void;
  onSendMail?: (userId: string) => void;
} = {}) {
  const handleSendMail = onCompose ?? onSendMail;
  const { access } = useAdminAuth();
  const granted = access === 'granted';
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const { eventsQuery, emissionQuery, writeEvent, endEvent, refresh } = useAdminEvents(granted, selectedEventId);
  const { confirm, dialogs } = useDialogs();

  const events = eventsQuery.data ?? NO_EVENTS;
  const emissionData = emissionQuery.data;
  const draws = emissionData?.draws ?? NO_DRAWS;
  const podiumWinners = emissionData?.podiumWinners ?? NO_PODIUM;
  const selectedEvent = selectedEventId === null
    ? null
    : (events.find(ev => ev.id === selectedEventId) ?? null);
  const activeEmission = emissionData?.emission ?? selectedEvent?.emission;
  const selectedDrawPool = selectedEvent ? parseDrawPoolFromEvent(selectedEvent) : null;
  const summaryEmitted = activeEmission?.emittedCount ?? draws.length;
  const summaryTarget = activeEmission?.targetCount ?? selectedDrawPool?.winnerCount ?? null;

  const [nowMs, setNowMs] = useState(currentNowMs);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // 이벤트 생성, 수정 및 직접 뽑기 당첨 설정 모달 상태
  const [formDraft, setFormDraft] = useState<EventFormDraft | null>(null);
  const [slotQueries, setSlotQueries] = useState<Record<number, string>>({});
  const [drawPoolCatalogQuery, setDrawPoolCatalogQuery] = useState('');
  const [savingForm, setSavingForm] = useState(false);
  const [formFailure, setFormFailure] = useState<string | null>(null);

  const editEmissionQueryId = formDraft?.mode === 'edit' ? formDraft.id : null;
  const editEmissionQuery = useAdminEventEmission(granted, editEmissionQueryId);
  const editingEventRow = formDraft?.mode === 'edit'
    ? (events.find(ev => ev.id === formDraft.id) ?? null)
    : null;
  const editEmissionStarted = editEmissionQueryId !== null && (
    isEventEmissionStarted(editingEventRow?.emission)
    || isEventEmissionStarted(
      editEmissionQuery.data?.emission,
      editEmissionQuery.data?.draws.length ?? 0,
    )
  );
  const editingEventEnded = editingEventRow !== null
    && Number.isFinite(Date.parse(editingEventRow.endsAt))
    && Date.parse(editingEventRow.endsAt) <= nowMs;
  const checkingEditLock = editEmissionQueryId !== null
    && editingEventEnded
    && !editEmissionStarted
    && editEmissionQuery.loading;
  const effectiveFormLocked = formDraft !== null
    && formDraft.mode === 'edit'
    && (formDraft.lockedScheduleAndConfig || editEmissionStarted);
  const scheduleControlsDisabled = effectiveFormLocked || checkingEditLock || savingForm;

  const markBusy = (eventId: string, active: boolean) => {
    setBusyIds(prev => {
      const next = new Set(prev);
      if (active) next.add(eventId);
      else next.delete(eventId);
      return next;
    });
  };

  const openCreateModal = () => {
    if (savingForm) return;
    const now = currentNowMs();
    setNowMs(now);
    setFormDraft(createEmptyEventDraft(now));
    setSlotQueries({});
    setDrawPoolCatalogQuery('');
    setFormFailure(null);
    setFailure(null);
    setDone(null);
  };

  const openEditModal = (ev: AdminLiveEventRow, intent: 'edit' | 'reward' = 'edit') => {
    if (savingForm || busyIds.has(ev.id)) return;
    const alreadyKnownStarted = isEventEmissionStarted(ev.emission)
      || (selectedEventId === ev.id && isEventEmissionStarted(activeEmission, draws.length));
    setFormDraft(createEditEventDraft(ev, alreadyKnownStarted, intent));
    setSlotQueries({});
    setDrawPoolCatalogQuery('');
    setFormFailure(null);
    setFailure(null);
    setDone(null);
  };

  const closeFormModal = () => {
    if (savingForm) return;
    setFormDraft(null);
    setSlotQueries({});
    setDrawPoolCatalogQuery('');
    setFormFailure(null);
  };

  const patchDraft = (patch: Partial<EventFormDraft>) => {
    setFormDraft(prev => (prev ? { ...prev, ...patch } : prev));
    setFormFailure(null);
  };

  const patchDrawPool = (patch: Partial<EventDrawPoolDraft>) => {
    setFormDraft(prev => (prev ? { ...prev, drawPool: { ...prev.drawPool, ...patch } } : prev));
    setFormFailure(null);
  };

  const handleDrawPoolRewardKindChange = (rewardKind: EventDrawRewardKind) => {
    setFormDraft(prev => (
      prev
        ? {
          ...prev,
          drawPool: {
            ...prev.drawPool,
            rewardKind,
            rewardId: '',
            rewardQty: 1,
          },
        }
        : prev
    ));
    setDrawPoolCatalogQuery('');
    setFormFailure(null);
  };

  const handleKindChange = (kind: LiveEventKind) => {
    setFormDraft(prev => {
      if (!prev || prev.mode !== 'create') return prev;
      const trioTargets = kind === 'trio' && prev.trioTargets.length === 0
        ? createEmptyEventDraft(nowMs, 'trio').trioTargets
        : prev.trioTargets;
      const prevDefault = defaultWinnerCountForKind(prev.kind);
      const nextWinnerCount = prev.kind === 'championship' || prev.drawPool.winnerCount === prevDefault
        ? defaultWinnerCountForKind(kind)
        : prev.drawPool.winnerCount;
      return {
        ...prev,
        kind,
        trioTargets,
        drawPool: {
          ...prev.drawPool,
          winnerCount: nextWinnerCount,
        },
      };
    });
    setSlotQueries({});
    setDrawPoolCatalogQuery('');
    setFormFailure(null);
  };

  const addTrioSlot = () => {
    setFormDraft(prev => {
      if (!prev || prev.trioTargets.length >= TRIO_TARGET_MAX) return prev;
      const nextTarget = pickNextDefaultTrioTarget(prev.trioTargets);
      return { ...prev, trioTargets: [...prev.trioTargets, nextTarget] };
    });
    setFormFailure(null);
  };

  const removeTrioSlot = (index: number) => {
    setFormDraft(prev => {
      if (!prev || prev.trioTargets.length <= TRIO_TARGET_MIN) return prev;
      return { ...prev, trioTargets: prev.trioTargets.filter((_, idx) => idx !== index) };
    });
    setSlotQueries(prev => {
      const next: Record<number, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        const num = Number(k);
        if (num < index) next[num] = v;
        else if (num > index) next[num - 1] = v;
      }
      return next;
    });
    setFormFailure(null);
  };

  const updateTrioSlot = (index: number, patch: Partial<EventTrioTarget>) => {
    setFormDraft(prev => {
      if (!prev) return prev;
      const nextTargets = prev.trioTargets.map((slot, idx) => (
        idx === index ? { ...slot, ...patch } : slot
      ));
      return { ...prev, trioTargets: nextTargets };
    });
    setFormFailure(null);
  };

  const submitForm = async () => {
    if (!formDraft || savingForm || checkingEditLock) return;
    setFormFailure(null);

    const effectiveDraft: EventFormDraft = {
      ...formDraft,
      lockedScheduleAndConfig: effectiveFormLocked,
    };
    const built = buildEventWritePayload(effectiveDraft);
    if (!built.ok) {
      setFormFailure(built.error);
      return;
    }

    const isEdit = effectiveDraft.mode === 'edit';
    const isRewardIntent = effectiveDraft.intent === 'reward';
    const drawPoolPayload = built.request.drawPool;
    const summaryParts = [
      `ID ${built.request.id}`,
      `종류 ${EVENT_KIND_LABEL[effectiveDraft.kind]}`,
      `기간 ${fmtKstDateTime(built.request.startsAt)} ~ ${fmtKstDateTime(built.request.endsAt)} (KST)`,
      built.request.active ? '목록 노출 활성' : '목록 노출 비활성',
      ...(effectiveDraft.kind === 'trio' && !effectiveFormLocked
        ? [`목표 어종 ${effectiveDraft.trioTargets.length}종`]
        : []),
      ...(drawPoolPayload && !effectiveFormLocked
        ? [
          `당첨 인원 ${drawPoolPayload.winnerCount}명`,
          `당첨 보상 ${formatEventDrawReward(
            drawPoolPayload.rewardKind,
            drawPoolPayload.rewardId,
            drawPoolPayload.rewardQty,
            drawPoolPayload.gold,
          )}`,
        ]
        : []),
    ];

    const ok = await confirm({
      layer: 'app',
      title: isRewardIntent ? '이벤트 보상 설정 저장' : isEdit ? '이벤트 수정 저장' : '이벤트 생성',
      confirmLabel: isEdit ? '저장' : '생성',
      body: isEdit
        ? `'${built.request.title}' 이벤트 설정을 저장할까요? ${summaryParts.join(', ')} 설정으로 반영돼요.`
        : `'${built.request.title}' 이벤트를 생성할까요? ${summaryParts.join(', ')} 설정으로 등록돼요.`,
    });
    if (!ok || savingForm) return;

    setSavingForm(true);
    setFailure(null);
    setDone(null);
    try {
      await writeEvent(built.request);
      setNowMs(currentNowMs());
      setFormDraft(null);
      setSlotQueries({});
      setDrawPoolCatalogQuery('');
      setDone(isEdit ? `'${built.request.title}' 이벤트를 수정했어요.` : `'${built.request.title}' 이벤트를 생성했어요.`);
    } catch (e) {
      setFormFailure(formatEventAdminError(e));
    } finally {
      setSavingForm(false);
    }
  };

  const handleEnd = async (ev: AdminLiveEventRow) => {
    if (busyIds.has(ev.id) || savingForm) return;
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
      setFailure(formatEventAdminError(e));
    } finally {
      markBusy(ev.id, false);
    }
  };

  const duplicateTrioIndices = formDraft?.kind === 'trio'
    ? findDuplicateTrioTargetIndices(formDraft.trioTargets)
    : new Set<number>();

  const overlappingChampionship = formDraft?.kind === 'championship' && formDraft.active && !effectiveFormLocked
    ? findOverlappingChampionship(
      events,
      kstInputToIso(formDraft.startsAtLocal),
      kstInputToIso(formDraft.endsAtLocal),
      formDraft.mode === 'edit' ? formDraft.id : undefined,
    )
    : null;

  const supportsDrawPool = formDraft !== null && (formDraft.kind === 'trio' || formDraft.kind === 'draw');
  const dpKind = formDraft?.drawPool.rewardKind ?? 'none';
  const foundPoolItems = supportsDrawPool && !scheduleControlsDisabled && dpKind === 'item'
    ? searchAttachableItems(drawPoolCatalogQuery)
    : [];
  const foundPoolHats = supportsDrawPool && !scheduleControlsDisabled && dpKind === 'hat'
    ? searchAttachableHats(drawPoolCatalogQuery)
    : [];
  const foundPoolCostumes = supportsDrawPool && !scheduleControlsDisabled && dpKind === 'costume'
    ? searchAttachableCostumes(drawPoolCatalogQuery)
    : [];
  const foundPoolBoatSkins = supportsDrawPool && !scheduleControlsDisabled && dpKind === 'boatSkin'
    ? searchAttachableBoatSkins(drawPoolCatalogQuery)
    : [];

  const isChampionshipSelected = selectedEvent?.kind === 'championship';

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
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={!granted}
              onClick={() => { setNowMs(currentNowMs()); refresh(); }}
            >
              새로고침
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!granted || savingForm}
              onClick={openCreateModal}
            >
              이벤트 생성
            </Button>
          </div>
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
                  <th className="text-left">배출 현황</th>
                  <th className="text-left">동작</th>
                </tr>
              </thead>
              <tbody>
                {events.map(ev => {
                  const status = eventStatusOf(ev, nowMs);
                  const emissionView = selectEventEmissionView(ev, nowMs);
                  const selected = selectedEventId === ev.id;
                  const rowBusy = busyIds.has(ev.id);
                  return (
                    <tr key={ev.id} className={selected ? 'is-selected' : undefined}>
                      <td className="whitespace-nowrap">
                        <Badge tone="accent" size="xs">{EVENT_KIND_LABEL[ev.kind]}</Badge>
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
                          {emissionView.countText && (
                            <span className="pf-accent text-xs text-text">{emissionView.countText}</span>
                          )}
                          <Badge tone={emissionView.stateTone} size="xs">{emissionView.stateLabel}</Badge>
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ev.kind === 'championship' ? (
                            emissionView.isChampionshipEnded && (
                              <Button
                                size="xs"
                                variant={selected ? 'accent' : 'ghost'}
                                pressed={selected}
                                onClick={() => setSelectedEventId(ev.id)}
                              >
                                입상 내역
                              </Button>
                            )
                          ) : (
                            <Button
                              size="xs"
                              variant={selected ? 'accent' : 'ghost'}
                              pressed={selected}
                              onClick={() => setSelectedEventId(ev.id)}
                            >
                              배출 현황
                            </Button>
                          )}
                          {emissionView.canConfigureReward && (
                            <Button
                              size="xs"
                              variant="primary"
                              disabled={!granted || rowBusy || savingForm}
                              onClick={() => openEditModal(ev, 'reward')}
                            >
                              보상 설정
                            </Button>
                          )}
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={!granted || rowBusy || savingForm}
                            onClick={() => openEditModal(ev, 'edit')}
                          >
                            수정
                          </Button>
                          {status === '진행 중' && (
                            <Button
                              size="xs"
                              variant="danger"
                              disabled={!granted || rowBusy || savingForm}
                              onClick={() => void handleEnd(ev)}
                            >
                              조기 종료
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
        title={
          selectedEvent
            ? (isChampionshipSelected
              ? `최종 입상 현황: ${selectedEvent.title}`
              : `당첨 배출 현황: ${selectedEvent.title}`)
            : '당첨 배출 현황'
        }
        badge={selectedEvent ? (
          isChampionshipSelected ? (
            <>
              <Badge tone="gold" size="2xs">{`입상 ${podiumWinners.length}명`}</Badge>
              {activeEmission && (
                <Badge tone="dim" size="2xs">
                  {`확인 참여자 ${activeEmission.revealedCount} / ${activeEmission.eligibleCount}명`}
                </Badge>
              )}
              {activeEmission?.expired && (
                <Badge tone="danger" size="2xs">기간 만료 소멸</Badge>
              )}
            </>
          ) : (
            <>
              {summaryTarget !== null ? (
                <Badge tone="gold" size="2xs">{`${summaryEmitted} / ${summaryTarget}명 배출`}</Badge>
              ) : (
                <Badge tone="orange" size="2xs">보상 미설정</Badge>
              )}
              {activeEmission && (
                <Badge tone="dim" size="2xs">
                  {`확인 참여자 ${activeEmission.revealedCount} / ${activeEmission.eligibleCount}명`}
                </Badge>
              )}
              {activeEmission?.expired && (
                <Badge tone="danger" size="2xs">기간 만료 소멸</Badge>
              )}
              {activeEmission?.legacyPreDrawn && (
                <Badge tone="dim" size="2xs">사전 추첨 완료 회차</Badge>
              )}
            </>
          )
        ) : undefined}
      >
        {selectedEventId === null ? (
          <EmptyState message="위 이벤트 목록에서 배출 현황이나 입상 내역을 확인할 이벤트를 선택해 주세요." />
        ) : emissionQuery.error ? (
          <TabState error={emissionQuery.error} onRetry={emissionQuery.refresh} />
        ) : granted && emissionQuery.loading ? (
          <div role="status" aria-label="당첨 배출 현황을 불러오는 중" className="flex flex-col gap-2 p-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : isChampionshipSelected ? (
          podiumWinners.length === 0 ? (
            <EmptyState glyph="trophy" message="확정된 입상 내역이 아직 없어요." />
          ) : (
            <AdminTableWrap scroll>
              <DataTable>
                <thead>
                  <tr>
                    <th className="text-left">순위</th>
                    <th className="text-left">입상자</th>
                    <th className="text-right">최종 점수</th>
                    <th className="text-left">동작</th>
                  </tr>
                </thead>
                <tbody>
                  {podiumWinners.map(winner => (
                    <tr key={`${winner.rank}-${winner.userId}`}>
                      <td className="whitespace-nowrap text-xs font-medium text-gold">{`${winner.rank}위`}</td>
                      <td className="text-xs">
                        <div className="font-medium text-text">{winner.nickname}</div>
                        <div className="font-mono text-2xs text-text-dim">{winner.userId}</div>
                      </td>
                      <td className="text-xs text-right whitespace-nowrap pf-accent text-text">
                        {`${winner.score.toLocaleString('ko-KR')}점`}
                      </td>
                      <td className="whitespace-nowrap">
                        <Button
                          size="xs"
                          variant="accent"
                          disabled={!granted || !handleSendMail}
                          onClick={() => handleSendMail?.(winner.userId)}
                        >
                          우편 보내기
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </AdminTableWrap>
          )
        ) : draws.length === 0 ? (
          <EmptyState
            glyph="lock"
            message="아직 배출된 당첨자가 없으며, 참여자가 직접 결과를 낚기 전까지 추첨 결과는 비공개로 유지돼요."
          />
        ) : (
          <AdminTableWrap scroll>
            <DataTable>
              <thead>
                <tr>
                  <th className="text-left">배출 순서</th>
                  <th className="text-left">당첨자</th>
                  <th className="text-left">보상</th>
                  <th className="text-left">낚은 시각 (KST)</th>
                  <th className="text-left">동작</th>
                </tr>
              </thead>
              <tbody>
                {draws.map((row, idx) => {
                  const specs = buildDrawRewardSpecs(row);
                  return (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap text-xs font-medium text-gold">{`${idx + 1}번째 당첨`}</td>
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
                      <td className="text-xs whitespace-nowrap">
                        {specs.length > 0 ? (
                          <RewardChipList items={specs} />
                        ) : (
                          <Badge tone="dim" size="xs">당첨 안내 우편만</Badge>
                        )}
                      </td>
                      <td className="text-2xs text-text-dim whitespace-nowrap">{fmtKstDateTime(row.createdAt)}</td>
                      <td className="whitespace-nowrap">
                        <Button
                          size="xs"
                          variant="accent"
                          disabled={!granted || !handleSendMail}
                          onClick={() => handleSendMail?.(row.userId)}
                        >
                          우편 보내기
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          </AdminTableWrap>
        )}
      </AdminCard>

      {formDraft && (
        <Modal layer="app" xl bare frameless onClose={closeFormModal}>
          <ModalCard
            title={
              formDraft.intent === 'reward'
                ? `보상 설정: ${formDraft.id}`
                : formDraft.mode === 'edit'
                  ? `이벤트 수정: ${formDraft.id}`
                  : '새 이벤트 생성'
            }
            onClose={savingForm ? undefined : closeFormModal}
            confirm={(
              <ButtonRow>
                <Button size="sm" variant="ghost" disabled={savingForm} onClick={closeFormModal}>
                  취소
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!granted || savingForm || checkingEditLock}
                  onClick={() => void submitForm()}
                >
                  {formDraft.intent === 'reward' ? '보상 설정 저장' : formDraft.mode === 'edit' ? '수정 저장' : '이벤트 생성'}
                </Button>
              </ButtonRow>
            )}
          >
            <div className="flex flex-col gap-3">
              {effectiveFormLocked && (
                <Note tone="warn" className="my-0">
                  이미 개봉 또는 당첨 배출이 시작된 이벤트예요. 시작 시각과 종료 시각, 목표 어종, 직접 뽑기 당첨 설정은 잠겨 있으며 제목과 설명 및 목록 노출 여부만 수정할 수 있어요.
                </Note>
              )}
              {checkingEditLock && !effectiveFormLocked && (
                <Note className="my-0">
                  개봉 및 배출 현황을 확인하는 동안 기간과 목표 및 당첨 설정 입력을 잠시 잠가요.
                </Note>
              )}

              <AdminSplit variant="2">
                <Field
                  label="이벤트 종류"
                  hint={formDraft.mode === 'edit' ? '생성 후에는 종류를 바꿀 수 없어요.' : undefined}
                >
                  <Select
                    value={formDraft.kind}
                    disabled={formDraft.mode === 'edit' || savingForm}
                    onChange={e => handleKindChange(e.target.value as LiveEventKind)}
                  >
                    <option value="trio">{EVENT_KIND_OPTION_LABEL.trio}</option>
                    <option value="championship">{EVENT_KIND_OPTION_LABEL.championship}</option>
                    <option value="draw">{EVENT_KIND_OPTION_LABEL.draw}</option>
                  </Select>
                </Field>
                <Field
                  label="이벤트 ID"
                  hint={formDraft.mode === 'edit'
                    ? '생성 후에는 ID를 바꿀 수 없어요.'
                    : `영문, 숫자, 하이픈(-), 밑줄(_) 1~${EVENT_ID_MAX}자`}
                >
                  <TextInput
                    value={formDraft.id}
                    maxLength={EVENT_ID_MAX}
                    disabled={formDraft.mode === 'edit' || savingForm}
                    placeholder="예: spring-trio-2026"
                    onChange={e => patchDraft({ id: e.target.value })}
                  />
                </Field>
              </AdminSplit>

              <Field label="제목" hint={`1자 이상 ${EVENT_TITLE_MAX}자 이하`}>
                <TextInput
                  value={formDraft.title}
                  maxLength={EVENT_TITLE_MAX}
                  disabled={savingForm}
                  onChange={e => patchDraft({ title: e.target.value })}
                />
              </Field>

              <Field label="설명" hint={`최대 ${EVENT_DESC_MAX.toLocaleString('ko-KR')}자`}>
                <TextArea
                  rows={3}
                  value={formDraft.description}
                  maxLength={EVENT_DESC_MAX}
                  disabled={savingForm}
                  onChange={e => patchDraft({ description: e.target.value })}
                />
              </Field>

              <AdminSplit variant="2">
                <Field label="시작 시각 (KST)">
                  <TextInput
                    type="datetime-local"
                    value={formDraft.startsAtLocal}
                    disabled={scheduleControlsDisabled}
                    onChange={e => patchDraft({ startsAtLocal: e.target.value })}
                  />
                </Field>
                <Field label="종료 시각 (KST)">
                  <TextInput
                    type="datetime-local"
                    value={formDraft.endsAtLocal}
                    disabled={scheduleControlsDisabled}
                    onChange={e => patchDraft({ endsAtLocal: e.target.value })}
                  />
                </Field>
              </AdminSplit>

              <CheckToggle
                checked={formDraft.active}
                disabled={savingForm}
                onChange={checked => patchDraft({ active: checked })}
                label="목록 노출 (활성)"
              />

              {formDraft.kind === 'championship' && (
                <div className="flex flex-col gap-2">
                  <Note className="my-0">
                    강태공 선수권 대회는 전용 호수를 함께 쓰므로 다른 활성 선수권 대회와 진행 기간이 겹치지 않아야 해요.
                  </Note>
                  {overlappingChampionship && (
                    <Note tone="warn" className="my-0">
                      {`진행 기간이 기존 선수권 대회 '${overlappingChampionship.title}' (${fmtKstDateTime(overlappingChampionship.startsAt)} ~ ${fmtKstDateTime(overlappingChampionship.endsAt)})와 겹쳐요.`}
                    </Note>
                  )}
                </div>
              )}

              {formDraft.kind === 'trio' && (
                <Inset as="section" tone="deep" className="flex flex-col gap-2.5 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Subheading className="mb-0 text-text">
                      {`목표 어종 슬롯 (${formDraft.trioTargets.length} / ${TRIO_TARGET_MAX})`}
                    </Subheading>
                    <Button
                      size="xs"
                      disabled={scheduleControlsDisabled || formDraft.trioTargets.length >= TRIO_TARGET_MAX}
                      onClick={addTrioSlot}
                    >
                      슬롯 추가
                    </Button>
                  </div>
                  <Note size="2xs" className="my-0">
                    {`일반 해역 어종을 ${TRIO_TARGET_MIN}개에서 ${TRIO_TARGET_MAX}개까지 지정할 수 있어요. 같은 어종과 형태 조합은 중복할 수 없어요.`}
                  </Note>

                  <div className="flex flex-col gap-2">
                    {formDraft.trioTargets.map((slot, idx) => {
                      const fishOption = trioTargetFishById(slot.fishId);
                      const isDuplicate = duplicateTrioIndices.has(idx);
                      const query = slotQueries[idx] ?? '';
                      const foundFish = !scheduleControlsDisabled ? searchTrioTargetFish(query) : [];
                      const displayName = fishOption
                        ? (slot.form === 'variant' ? fishOption.variantName : fishOption.name)
                        : fishNameOrFallback(slot.fishId, slot.form);

                      return (
                        <Inset
                          key={idx}
                          tone="base"
                          border={isDuplicate ? 'danger' : undefined}
                          className="flex flex-col gap-2 p-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <Badge tone="dim" size="2xs">{`슬롯 ${idx + 1}`}</Badge>
                              {fishOption && (
                                <FishSprite fish={fishOption.fish} preset="thumb" form={slot.form} />
                              )}
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-text">{displayName}</div>
                                <div className="text-2xs text-text-dim">
                                  {fishOption ? `${fishOption.habitatLabel} (${fishOption.id})` : slot.fishId}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Select
                                aria-label={`슬롯 ${idx + 1} 형태`}
                                value={slot.form}
                                disabled={scheduleControlsDisabled}
                                onChange={e => updateTrioSlot(idx, { form: e.target.value as EventTrioTarget['form'] })}
                              >
                                <option value="normal">일반</option>
                                <option value="variant">돌연변이</option>
                              </Select>
                              <Button
                                size="xs"
                                variant="danger"
                                disabled={scheduleControlsDisabled || formDraft.trioTargets.length <= TRIO_TARGET_MIN}
                                onClick={() => removeTrioSlot(idx)}
                                aria-label={`슬롯 ${idx + 1} 삭제`}
                              >
                                삭제
                              </Button>
                            </div>
                          </div>

                          {!effectiveFormLocked && (
                            <Field label={`슬롯 ${idx + 1} 어종 검색`}>
                              <TextInput
                                value={query}
                                disabled={scheduleControlsDisabled}
                                placeholder="어종 이름, ID 또는 서식지 검색"
                                onChange={e => setSlotQueries(prev => ({ ...prev, [idx]: e.target.value }))}
                              />
                            </Field>
                          )}

                          {!scheduleControlsDisabled && foundFish.length > 0 && (
                            <SelectList
                              label={`슬롯 ${idx + 1} 어종 검색 결과`}
                              items={foundFish}
                              keyOf={f => f.id}
                              selectedKey={slot.fishId}
                              onSelect={fishId => {
                                updateTrioSlot(idx, { fishId });
                                setSlotQueries(prev => ({ ...prev, [idx]: '' }));
                              }}
                              renderItem={f => (
                                <span className="flex min-w-0 items-center gap-2">
                                  <FishSprite fish={f.fish} preset="thumb" form={slot.form} />
                                  <span className="font-medium text-text">
                                    {slot.form === 'variant' ? f.variantName : f.name}
                                  </span>
                                  <span className="text-2xs text-text-dim">{f.habitatLabel}</span>
                                  <span className="font-mono text-2xs text-text-dim">{f.id}</span>
                                </span>
                              )}
                            />
                          )}

                          {!scheduleControlsDisabled && query.trim() !== '' && foundFish.length === 0 && (
                            <Note size="xs" className="my-0">찾는 일반 해역 어종이 없어요.</Note>
                          )}

                          {isDuplicate && (
                            <Note tone="warn" size="xs" className="my-0">
                              다른 슬롯과 어종 및 형태가 중복돼요.
                            </Note>
                          )}
                        </Inset>
                      );
                    })}
                  </div>
                </Inset>
              )}

              {supportsDrawPool && (
                <Inset as="section" tone="deep" className="flex flex-col gap-2.5 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Subheading className="mb-0 text-text">직접 뽑기 당첨 설정</Subheading>
                    <Badge tone="dim" size="2xs">개봉 시 서버 자동 추첨</Badge>
                  </div>
                  <Note size="2xs" className="my-0">
                    종료 후 적격 참여자가 결과를 직접 낚을 때 아래 정원과 보상으로 서버가 즉시 추첨해 우편을 보내요.
                  </Note>

                  <AdminSplit variant="3">
                    <Field label="당첨 인원" hint={`${DRAW_POOL_WINNER_MIN}~${DRAW_POOL_WINNER_MAX}명`}>
                      <NumberStepper
                        ariaLabel="당첨 인원"
                        value={formDraft.drawPool.winnerCount}
                        min={DRAW_POOL_WINNER_MIN}
                        max={DRAW_POOL_WINNER_MAX}
                        disabled={scheduleControlsDisabled}
                        onChange={winnerCount => patchDrawPool({ winnerCount })}
                        className="self-start"
                      />
                    </Field>
                    <Field label="인게임 보상 종류">
                      <Select
                        value={formDraft.drawPool.rewardKind}
                        disabled={scheduleControlsDisabled}
                        onChange={e => handleDrawPoolRewardKindChange(e.target.value as EventDrawRewardKind)}
                      >
                        {EVENT_DRAW_REWARD_KINDS.map(kind => (
                          <option key={kind} value={kind}>{EVENT_DRAW_REWARD_KIND_LABEL[kind]}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field
                      label="추가 골드"
                      hint={formDraft.drawPool.rewardKind === 'gold' ? '1 이상 정수 (필수)' : '0 이상 정수'}
                    >
                      <TextInput
                        inputMode="numeric"
                        value={formDraft.drawPool.goldText}
                        disabled={scheduleControlsDisabled}
                        onChange={e => patchDrawPool({ goldText: e.target.value })}
                      />
                    </Field>
                  </AdminSplit>

                  {formDraft.drawPool.rewardKind === 'none' && (
                    <Note size="2xs" className="my-0">
                      인게임 보상 없이 당첨 안내 우편만 보내요. 실물 경품은 배출된 당첨자를 확인한 뒤 우편 보내기로 별도 전달해 주세요.
                    </Note>
                  )}

                  {formDraft.drawPool.rewardKind === 'item' && (
                    <Inset tone="base" className="flex flex-col gap-2 p-2.5">
                      <Subheading className="mb-0 text-text">아이템 보상 선택</Subheading>
                      <AdminSplit variant="2">
                        <Field label="보상 아이템 찾기" hint="이름, 종류 또는 ID 일부를 입력해 고르세요.">
                          <TextInput
                            value={drawPoolCatalogQuery}
                            disabled={scheduleControlsDisabled}
                            placeholder="아이템 이름 또는 종류"
                            onChange={e => { setDrawPoolCatalogQuery(e.target.value); setFormFailure(null); }}
                          />
                        </Field>
                        <Field label="아이템 수량">
                          <NumberStepper
                            ariaLabel="보상 아이템"
                            value={formDraft.drawPool.rewardQty}
                            min={1}
                            max={ITEM_CAP}
                            disabled={scheduleControlsDisabled}
                            onChange={rewardQty => patchDrawPool({ rewardQty })}
                            className="self-start"
                          />
                        </Field>
                      </AdminSplit>
                      {foundPoolItems.length > 0 && (
                        <SelectList
                          label="보상 아이템 검색 결과"
                          items={foundPoolItems}
                          keyOf={item => item.id}
                          selectedKey={formDraft.drawPool.rewardId}
                          onSelect={rewardId => { patchDrawPool({ rewardId }); setDrawPoolCatalogQuery(''); }}
                          renderItem={item => (
                            <span className="flex min-w-0 items-center gap-2">
                              <Badge size="2xs">{STACKABLE_ITEM_KIND_LABEL[item.kind]}</Badge>
                              <RewardChip spec={{ kind: 'item', id: item.id }} />
                            </span>
                          )}
                        />
                      )}
                      {!scheduleControlsDisabled && drawPoolCatalogQuery.trim() !== '' && foundPoolItems.length === 0 && (
                        <Note size="xs" className="my-0">찾는 아이템이 없어요.</Note>
                      )}
                      {formDraft.drawPool.rewardId && (
                        <div className="flex flex-wrap items-center gap-2" aria-label="선택된 당첨 보상">
                          <RewardChip spec={{ kind: 'item', id: formDraft.drawPool.rewardId, qty: formDraft.drawPool.rewardQty }} />
                          {!scheduleControlsDisabled && (
                            <Button size="sm" variant="ghost" className="shrink-0" onClick={() => patchDrawPool({ rewardId: '' })}>
                              선택 해제
                            </Button>
                          )}
                        </div>
                      )}
                    </Inset>
                  )}

                  {formDraft.drawPool.rewardKind === 'hat' && (
                    <Inset tone="base" className="flex flex-col gap-2 p-2.5">
                      <Subheading className="mb-0 text-text">모자 보상 선택</Subheading>
                      <Field label="보상 모자 찾기" hint="이름, 출처 또는 ID 일부를 입력해 고르세요.">
                        <TextInput
                          value={drawPoolCatalogQuery}
                          disabled={scheduleControlsDisabled}
                          placeholder="모자 이름 또는 출처"
                          onChange={e => { setDrawPoolCatalogQuery(e.target.value); setFormFailure(null); }}
                        />
                      </Field>
                      {foundPoolHats.length > 0 && (
                        <SelectList
                          label="보상 모자 검색 결과"
                          items={foundPoolHats}
                          keyOf={hat => hat.id}
                          selectedKey={formDraft.drawPool.rewardId}
                          onSelect={rewardId => { patchDrawPool({ rewardId }); setDrawPoolCatalogQuery(''); }}
                          renderItem={hat => (
                            <span className="flex min-w-0 items-center gap-2">
                              <Badge size="2xs">{HAT_SOURCE_LABEL[hat.source]}</Badge>
                              <RewardChip spec={{ kind: 'hat', id: hat.id }} />
                            </span>
                          )}
                        />
                      )}
                      {!scheduleControlsDisabled && drawPoolCatalogQuery.trim() !== '' && foundPoolHats.length === 0 && (
                        <Note size="xs" className="my-0">찾는 모자가 없어요.</Note>
                      )}
                      {formDraft.drawPool.rewardId && (
                        <div className="flex flex-wrap items-center gap-2" aria-label="선택된 당첨 보상">
                          <RewardChip spec={{ kind: 'hat', id: formDraft.drawPool.rewardId }} />
                          {!scheduleControlsDisabled && (
                            <Button size="sm" variant="ghost" className="shrink-0" onClick={() => patchDrawPool({ rewardId: '' })}>
                              선택 해제
                            </Button>
                          )}
                        </div>
                      )}
                    </Inset>
                  )}

                  {formDraft.drawPool.rewardKind === 'costume' && (
                    <Inset tone="base" className="flex flex-col gap-2 p-2.5">
                      <Subheading className="mb-0 text-text">코스튬 보상 선택</Subheading>
                      <Field label="보상 코스튬 찾기" hint="이름, 출처 또는 ID 일부를 입력해 고르세요.">
                        <TextInput
                          value={drawPoolCatalogQuery}
                          disabled={scheduleControlsDisabled}
                          placeholder="코스튬 이름 또는 출처"
                          onChange={e => { setDrawPoolCatalogQuery(e.target.value); setFormFailure(null); }}
                        />
                      </Field>
                      {foundPoolCostumes.length > 0 && (
                        <SelectList
                          label="보상 코스튬 검색 결과"
                          items={foundPoolCostumes}
                          keyOf={costume => costume.id}
                          selectedKey={formDraft.drawPool.rewardId}
                          onSelect={rewardId => { patchDrawPool({ rewardId }); setDrawPoolCatalogQuery(''); }}
                          renderItem={costume => (
                            <span className="flex min-w-0 items-center gap-2">
                              <Badge size="2xs">{COSTUME_SOURCE_LABEL[costume.source]}</Badge>
                              <RewardChip spec={{ kind: 'costume', id: costume.id }} />
                            </span>
                          )}
                        />
                      )}
                      {!scheduleControlsDisabled && drawPoolCatalogQuery.trim() !== '' && foundPoolCostumes.length === 0 && (
                        <Note size="xs" className="my-0">찾는 코스튬이 없어요.</Note>
                      )}
                      {formDraft.drawPool.rewardId && (
                        <div className="flex flex-wrap items-center gap-2" aria-label="선택된 당첨 보상">
                          <RewardChip spec={{ kind: 'costume', id: formDraft.drawPool.rewardId }} />
                          {!scheduleControlsDisabled && (
                            <Button size="sm" variant="ghost" className="shrink-0" onClick={() => patchDrawPool({ rewardId: '' })}>
                              선택 해제
                            </Button>
                          )}
                        </div>
                      )}
                    </Inset>
                  )}

                  {formDraft.drawPool.rewardKind === 'boatSkin' && (
                    <Inset tone="base" className="flex flex-col gap-2 p-2.5">
                      <Subheading className="mb-0 text-text">배 스킨 보상 선택</Subheading>
                      <Field label="보상 배 스킨 찾기" hint="이름, 출처 또는 ID 일부를 입력해 고르세요.">
                        <TextInput
                          value={drawPoolCatalogQuery}
                          disabled={scheduleControlsDisabled}
                          placeholder="배 스킨 이름 또는 출처"
                          onChange={e => { setDrawPoolCatalogQuery(e.target.value); setFormFailure(null); }}
                        />
                      </Field>
                      {foundPoolBoatSkins.length > 0 && (
                        <SelectList
                          label="보상 배 스킨 검색 결과"
                          items={foundPoolBoatSkins}
                          keyOf={skin => skin.id}
                          selectedKey={formDraft.drawPool.rewardId}
                          onSelect={rewardId => { patchDrawPool({ rewardId }); setDrawPoolCatalogQuery(''); }}
                          renderItem={skin => (
                            <span className="flex min-w-0 items-center gap-2">
                              <Badge size="2xs">{BOAT_SKIN_SOURCE_LABEL[skin.source]}</Badge>
                              <RewardChip spec={{ kind: 'boatSkin', id: skin.id }} />
                            </span>
                          )}
                        />
                      )}
                      {!scheduleControlsDisabled && drawPoolCatalogQuery.trim() !== '' && foundPoolBoatSkins.length === 0 && (
                        <Note size="xs" className="my-0">찾는 배 스킨이 없어요.</Note>
                      )}
                      {formDraft.drawPool.rewardId && (
                        <div className="flex flex-wrap items-center gap-2" aria-label="선택된 당첨 보상">
                          <RewardChip spec={{ kind: 'boatSkin', id: formDraft.drawPool.rewardId }} />
                          {!scheduleControlsDisabled && (
                            <Button size="sm" variant="ghost" className="shrink-0" onClick={() => patchDrawPool({ rewardId: '' })}>
                              선택 해제
                            </Button>
                          )}
                        </div>
                      )}
                    </Inset>
                  )}

                  <Field label="당첨 우편 제목" hint="비워 두면 기본 안내 제목으로 보내요.">
                    <TextInput
                      maxLength={DRAW_POOL_MAIL_TITLE_MAX}
                      value={formDraft.drawPool.mailTitle}
                      disabled={scheduleControlsDisabled}
                      onChange={e => patchDrawPool({ mailTitle: e.target.value })}
                    />
                  </Field>

                  <Field label="당첨 우편 본문" hint="비워 두면 기본 안내 본문으로 보내요.">
                    <TextArea
                      rows={3}
                      maxLength={DRAW_POOL_MAIL_BODY_MAX}
                      value={formDraft.drawPool.mailBody}
                      disabled={scheduleControlsDisabled}
                      onChange={e => patchDrawPool({ mailBody: e.target.value })}
                    />
                  </Field>
                </Inset>
              )}

              {formFailure && <Note tone="warn" className="my-0">{formFailure}</Note>}
            </div>
          </ModalCard>
        </Modal>
      )}

      {dialogs}
    </>
  );
}

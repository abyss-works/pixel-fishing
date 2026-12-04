// 이벤트 구역: 라이브 이벤트 생성, 수정, 조기 종료, 시드 추첨 실행과 선택한 이벤트의 추첨 확정 내역을 관리한다.
import { useState } from 'react';
import Badge from '../../../ui/Badge';
import BoatSkinBadge from '../../../ui/BoatSkinBadge';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import CheckToggle from '../../../ui/CheckToggle';
import CostumeBadge from '../../../ui/CostumeBadge';
import DataTable from '../../../ui/DataTable';
import EmptyState from '../../../ui/EmptyState';
import Field from '../../../ui/Field';
import FilePickerButton from '../../../ui/FilePickerButton';
import FishSprite from '../../../ui/fish/FishSprite';
import { fmtGold } from '../../../ui/format';
import HatBadge from '../../../ui/HatBadge';
import Inset from '../../../ui/Inset';
import ItemBadge from '../../../ui/ItemBadge';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import Note from '../../../ui/Note';
import NumberStepper from '../../../ui/NumberStepper';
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
  EVENT_DESC_MAX,
  EVENT_DRAW_REWARD_KINDS,
  EVENT_DRAW_REWARD_KIND_LABEL,
  EVENT_ID_MAX,
  EVENT_KIND_LABEL,
  EVENT_KIND_OPTION_LABEL,
  EVENT_TITLE_MAX,
  HAT_SOURCE_LABEL,
  ITEM_CAP,
  MAIL_GOLD_MAX,
  STACKABLE_ITEM_KIND_LABEL,
  TRIO_TARGET_MAX,
  TRIO_TARGET_MIN,
  buildEventWritePayload,
  createEditEventDraft,
  createEmptyEventDraft,
  findDuplicateTrioTargetIndices,
  findOverlappingChampionship,
  fmtKstDateTime,
  formatEventAdminError,
  formatEventDrawReward,
  kstInputToIso,
  pickNextDefaultTrioTarget,
  searchAttachableBoatSkins,
  searchAttachableCostumes,
  searchAttachableHats,
  searchAttachableItems,
  searchTrioTargetFish,
  trioTargetFishById,
  type EventFormDraft,
  type EventTrioTarget,
} from '../../../../features/admin/model/eventDraft';
import {
  MAIL_ATTACHMENT_ACCEPT,
  formatAttachmentBytes,
  validateMailAttachmentFile,
} from '../../../../features/admin/model/mailDraft';
import type {
  AdminEventDrawRow,
  AdminLiveEventDrawRequest,
  AdminLiveEventRow,
  EventDrawRewardKind,
  LiveEventKind,
  MailImageAttachment,
} from '../../../../features/admin/model/types';
import { uploadAdminMailAttachment } from '../../../../features/admin/service/queries';
import { useAdminAuth } from '../../../../features/admin/service/accessContext';
import { useAdminEventDraws, useAdminEvents } from '../../../../features/admin/service/useAdminEvents';
import { AdminCard, AdminSplit, AdminTableWrap, TabState } from '../layout';

const NO_EVENTS: AdminLiveEventRow[] = [];
const NO_DRAWS: AdminEventDrawRow[] = [];
const currentNowMs = () => Date.now();

type AdminEventStatus = '진행 중' | '예정' | '종료' | '비활성';

const STATUS_TONE: Record<AdminEventStatus, 'gold' | 'accent' | 'dim'> = {
  '진행 중': 'gold',
  예정: 'accent',
  종료: 'dim',
  비활성: 'dim',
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

function maskPin(pin: string): string {
  if (pin.length <= 4) return '****';
  return `${'*'.repeat(Math.min(8, pin.length - 4))}${pin.slice(-4)}`;
}

function renderDrawRewardCell(row: AdminEventDrawRow) {
  if (row.rewardKind === 'item' && row.rewardId) {
    return <ItemBadge id={row.rewardId} qty={Math.max(1, row.rewardQty || 1)} />;
  }
  if (row.rewardKind === 'hat' && row.rewardId) {
    return <HatBadge id={row.rewardId} />;
  }
  if (row.rewardKind === 'costume' && row.rewardId) {
    return <CostumeBadge id={row.rewardId} />;
  }
  if (row.rewardKind === 'boatSkin' && row.rewardId) {
    return <BoatSkinBadge id={row.rewardId} />;
  }
  if (row.rewardKind === 'gold') {
    return <Badge tone="gold" size="xs">{row.gold > 0 ? fmtGold(row.gold) : EVENT_DRAW_REWARD_KIND_LABEL.gold}</Badge>;
  }
  return <span>{formatEventDrawReward(row.rewardKind, row.rewardId, row.rewardQty, 0)}</span>;
}

export default function EventsTab() {
  const { access } = useAdminAuth();
  const granted = access === 'granted';
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const { eventsQuery, drawsQuery, writeEvent, endEvent, drawEvent, refresh } = useAdminEvents(granted, selectedEventId);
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

  // 이벤트 생성 및 수정 모달 상태
  const [formDraft, setFormDraft] = useState<EventFormDraft | null>(null);
  const [slotQueries, setSlotQueries] = useState<Record<number, string>>({});
  const [savingForm, setSavingForm] = useState(false);
  const [formFailure, setFormFailure] = useState<string | null>(null);

  const editDrawQueryId = formDraft?.mode === 'edit' && (formDraft.kind === 'trio' || formDraft.kind === 'draw')
    ? formDraft.id
    : null;
  const editDrawsQuery = useAdminEventDraws(granted, editDrawQueryId);
  const editingEventRow = formDraft?.mode === 'edit'
    ? (events.find(ev => ev.id === formDraft.id) ?? null)
    : null;
  const editHasDraws = editDrawQueryId !== null && (editDrawsQuery.data?.length ?? 0) > 0;
  const checkingEditLock = editDrawQueryId !== null
    && editingEventRow !== null
    && isDrawableEvent(editingEventRow, nowMs)
    && editDrawsQuery.loading;
  const effectiveFormLocked = formDraft !== null
    && formDraft.mode === 'edit'
    && (formDraft.lockedScheduleAndConfig || editHasDraws);
  const scheduleControlsDisabled = effectiveFormLocked || checkingEditLock || savingForm;

  // 추첨 실행 모달 상태
  const [drawTarget, setDrawTarget] = useState<AdminLiveEventRow | null>(null);
  const [drawCount, setDrawCount] = useState('1');
  const [drawRewardKind, setDrawRewardKind] = useState<EventDrawRewardKind>('none');
  const [drawRewardId, setDrawRewardId] = useState('');
  const [drawRewardQty, setDrawRewardQty] = useState(1);
  const [drawCatalogQuery, setDrawCatalogQuery] = useState('');
  const [drawGold, setDrawGold] = useState('0');
  const [drawPinsText, setDrawPinsText] = useState('');
  const [drawExpiresInput, setDrawExpiresInput] = useState('');
  const [drawMailTitle, setDrawMailTitle] = useState('');
  const [drawMailBody, setDrawMailBody] = useState('');
  const [drawSeed, setDrawSeed] = useState('');
  const [drawAttachments, setDrawAttachments] = useState<(MailImageAttachment | null)[]>([]);
  const [uploadingDrawSlot, setUploadingDrawSlot] = useState<number | null>(null);
  const [drawAttachError, setDrawAttachError] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<MailImageAttachment | null>(null);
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

  const openCreateModal = () => {
    if (savingForm || drawing) return;
    const now = currentNowMs();
    setNowMs(now);
    setFormDraft(createEmptyEventDraft(now));
    setSlotQueries({});
    setFormFailure(null);
    setFailure(null);
    setDone(null);
  };

  const openEditModal = (ev: AdminLiveEventRow) => {
    if (savingForm || drawing || busyIds.has(ev.id)) return;
    const alreadyKnownDrawn = selectedEventId === ev.id && draws.length > 0;
    setFormDraft(createEditEventDraft(ev, alreadyKnownDrawn));
    setSlotQueries({});
    setFormFailure(null);
    setFailure(null);
    setDone(null);
  };

  const closeFormModal = () => {
    if (savingForm) return;
    setFormDraft(null);
    setSlotQueries({});
    setFormFailure(null);
  };

  const patchDraft = (patch: Partial<EventFormDraft>) => {
    setFormDraft(prev => (prev ? { ...prev, ...patch } : prev));
    setFormFailure(null);
  };

  const handleKindChange = (kind: LiveEventKind) => {
    setFormDraft(prev => {
      if (!prev || prev.mode !== 'create') return prev;
      const trioTargets = kind === 'trio' && prev.trioTargets.length === 0
        ? createEmptyEventDraft(nowMs).trioTargets
        : prev.trioTargets;
      return { ...prev, kind, trioTargets };
    });
    setSlotQueries({});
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
    const summaryParts = [
      `ID ${built.request.id}`,
      `종류 ${EVENT_KIND_LABEL[effectiveDraft.kind]}`,
      `기간 ${fmtKstDateTime(built.request.startsAt)} ~ ${fmtKstDateTime(built.request.endsAt)} (KST)`,
      built.request.active ? '목록 노출 활성' : '목록 노출 비활성',
      ...(effectiveDraft.kind === 'trio' && !effectiveFormLocked
        ? [`목표 어종 ${effectiveDraft.trioTargets.length}종`]
        : []),
    ];

    const ok = await confirm({
      layer: 'app',
      title: isEdit ? '이벤트 수정 저장' : '이벤트 생성',
      confirmLabel: isEdit ? '저장' : '생성',
      body: isEdit
        ? `'${built.request.title}' 이벤트 수정을 저장할까요? ${summaryParts.join(', ')} 설정으로 반영돼요.`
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
      setDone(isEdit ? `'${built.request.title}' 이벤트를 수정했어요.` : `'${built.request.title}' 이벤트를 생성했어요.`);
    } catch (e) {
      setFormFailure(formatEventAdminError(e));
    } finally {
      setSavingForm(false);
    }
  };

  const openDrawModal = (ev: AdminLiveEventRow) => {
    if (drawing || savingForm || busyIds.has(ev.id) || !isDrawableEvent(ev, nowMs)) return;
    setDrawTarget(ev);
    setDrawCount('1');
    setDrawRewardKind('none');
    setDrawRewardId('');
    setDrawRewardQty(1);
    setDrawCatalogQuery('');
    setDrawGold('0');
    setDrawPinsText('');
    setDrawExpiresInput('');
    setDrawMailTitle('');
    setDrawMailBody('');
    setDrawSeed('');
    setDrawAttachments([]);
    setUploadingDrawSlot(null);
    setDrawAttachError(null);
    setDrawFailure(null);
    setFailure(null);
    setDone(null);
  };

  const closeDrawModal = () => {
    if (drawing || uploadingDrawSlot !== null) return;
    setDrawTarget(null);
    setDrawAttachments([]);
    setDrawAttachError(null);
    setDrawFailure(null);
  };

  const handleSelectDrawAttachment = async (slotIndex: number, file: File) => {
    if (drawing || uploadingDrawSlot !== null) return;
    const validationError = validateMailAttachmentFile(file);
    if (validationError) {
      setDrawAttachError(`${slotIndex + 1}번 당첨자: ${validationError}`);
      return;
    }
    setUploadingDrawSlot(slotIndex);
    setDrawAttachError(null);
    setDrawFailure(null);
    try {
      const uploaded = await uploadAdminMailAttachment(file, file.name);
      setDrawAttachments(prev => {
        const next = [...prev];
        while (next.length <= slotIndex) next.push(null);
        next[slotIndex] = uploaded;
        return next;
      });
    } catch (e) {
      setDrawAttachError(`${slotIndex + 1}번 당첨자: ${String((e as { message?: unknown }).message ?? e)}`);
    } finally {
      setUploadingDrawSlot(null);
    }
  };

  const removeDrawAttachment = (slotIndex: number) => {
    setDrawAttachError(null);
    setDrawAttachments(prev => {
      if (slotIndex >= prev.length) return prev;
      const next = [...prev];
      next[slotIndex] = null;
      return next;
    });
  };

  const handleDrawRewardKindChange = (nextKind: EventDrawRewardKind) => {
    setDrawRewardKind(nextKind);
    setDrawRewardId('');
    setDrawRewardQty(1);
    setDrawCatalogQuery('');
    setDrawFailure(null);
  };

  const handleEnd = async (ev: AdminLiveEventRow) => {
    if (busyIds.has(ev.id) || drawing || savingForm) return;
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

  const submitDraw = async () => {
    if (!drawTarget || drawing) return;
    setDrawFailure(null);

    const count = Number(drawCount.trim());
    if (!Number.isSafeInteger(count) || count < 1) {
      setDrawFailure('당첨 인원은 1 이상 정수여야 해요.');
      return;
    }

    const goldNum = drawGold.trim() === '' ? 0 : Number(drawGold.trim());
    if (!Number.isSafeInteger(goldNum) || goldNum < 0 || goldNum > MAIL_GOLD_MAX) {
      setDrawFailure('골드는 0 이상 10억 이하 정수여야 해요.');
      return;
    }
    if (drawRewardKind === 'gold' && goldNum < 1) {
      setDrawFailure('골드 보상은 1 이상 정수를 입력해 주세요.');
      return;
    }

    const trimmedRewardId = drawRewardId.trim();
    if (drawRewardKind === 'item') {
      if (!trimmedRewardId) {
        setDrawFailure('아이템 보상은 카탈로그에서 아이템을 선택해 주세요.');
        return;
      }
      if (!Number.isSafeInteger(drawRewardQty) || drawRewardQty < 1 || drawRewardQty > ITEM_CAP) {
        setDrawFailure(`아이템 수량은 1~${ITEM_CAP.toLocaleString('ko-KR')} 사이 정수여야 해요.`);
        return;
      }
    }
    if (drawRewardKind === 'hat' && !trimmedRewardId) {
      setDrawFailure('모자 보상은 카탈로그에서 모자를 선택해 주세요.');
      return;
    }
    if (drawRewardKind === 'costume' && !trimmedRewardId) {
      setDrawFailure('코스튬 보상은 카탈로그에서 코스튬을 선택해 주세요.');
      return;
    }
    if (drawRewardKind === 'boatSkin' && !trimmedRewardId) {
      setDrawFailure('배 스킨 보상은 카탈로그에서 배 스킨을 선택해 주세요.');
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
    const expiresIso = hasExpiresInput ? kstInputToIso(drawExpiresInput) : null;
    if (hasExpiresInput && expiresIso === null) {
      setDrawFailure('교환권 유효기간 형식을 확인해 주세요.');
      return;
    }

    const activeAttachments = Array.from({ length: count }, (_, idx) => drawAttachments[idx] ?? null);
    const attachedSlots = activeAttachments.filter((a): a is MailImageAttachment => a !== null);
    if (attachedSlots.length > 0 && attachedSlots.length < count) {
      setDrawFailure(`기프티콘 사진은 당첨 인원(${count}명) 모두에게 1:1로 첨부하거나 모두 비워 주세요.`);
      return;
    }
    const rewardAttachmentIds = attachedSlots.length === count ? attachedSlots.map(a => a.id) : [];

    const rewardSummary = formatEventDrawReward(
      drawRewardKind,
      trimmedRewardId || null,
      drawRewardQty,
      goldNum,
    );
    const summaryParts = [
      `당첨 인원 ${count}명`,
      `보상 ${rewardSummary}`,
      ...(rewardPins.length > 0 ? [`교환권 ${rewardPins.length}건`] : []),
      ...(rewardAttachmentIds.length > 0 ? [`기프티콘 사진 ${rewardAttachmentIds.length}장`] : []),
    ];

    const ok = await confirm({
      layer: 'app',
      title: '이벤트 추첨 확정',
      confirmLabel: '추첨 확정',
      body: `'${drawTarget.title}' 이벤트의 추첨을 실행할까요? ${summaryParts.join(', ')}으로 확정하며 되돌릴 수 없어요.`,
    });
    if (!ok || drawing) return;

    const needsCatalogId = drawRewardKind === 'item'
      || drawRewardKind === 'hat'
      || drawRewardKind === 'costume'
      || drawRewardKind === 'boatSkin';

    const payload: Omit<AdminLiveEventDrawRequest, 'op'> = {
      eventId: drawTarget.id,
      count,
      rewardKind: drawRewardKind,
      ...(needsCatalogId ? { rewardId: trimmedRewardId } : {}),
      ...(drawRewardKind === 'item' ? { rewardQty: drawRewardQty } : {}),
      ...(goldNum > 0 ? { gold: goldNum } : {}),
      ...(rewardPins.length > 0 ? { rewardPins } : {}),
      ...(rewardAttachmentIds.length > 0 ? { rewardAttachmentIds } : {}),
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
      setDrawAttachments([]);
      setDrawAttachError(null);
      setDrawTarget(null);
      setDone(`'${targetEvent.title}' 추첨을 확정했어요. 당첨 ${drawnCount}명${eligiblePart}.${seedPart}`);
    } catch (e) {
      setDrawFailure(formatEventAdminError(e));
    } finally {
      setDrawing(false);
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

  const foundDrawItems = drawRewardKind === 'item' ? searchAttachableItems(drawCatalogQuery) : [];
  const foundDrawHats = drawRewardKind === 'hat' ? searchAttachableHats(drawCatalogQuery) : [];
  const foundDrawCostumes = drawRewardKind === 'costume' ? searchAttachableCostumes(drawCatalogQuery) : [];
  const foundDrawBoatSkins = drawRewardKind === 'boatSkin' ? searchAttachableBoatSkins(drawCatalogQuery) : [];
  const parsedDrawCount = Number(drawCount.trim());
  const drawSlotCount = Number.isSafeInteger(parsedDrawCount) && parsedDrawCount >= 1
    ? Math.min(parsedDrawCount, 50)
    : 0;
  const attachedDrawSlotCount = Array.from({ length: drawSlotCount }, (_, idx) => drawAttachments[idx] ?? null)
    .filter(Boolean).length;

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
              disabled={!granted || savingForm || drawing}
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
                        <Badge tone="accent" size="xs">{EVENT_KIND_LABEL[ev.kind] ?? ev.kind}</Badge>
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
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={!granted || rowBusy || drawing || savingForm}
                            onClick={() => openEditModal(ev)}
                          >
                            수정
                          </Button>
                          {status === '진행 중' && (
                            <Button
                              size="xs"
                              variant="danger"
                              disabled={!granted || rowBusy || drawing || savingForm}
                              onClick={() => void handleEnd(ev)}
                            >
                              조기 종료
                            </Button>
                          )}
                          {isDrawableEvent(ev, nowMs) && (
                            <Button
                              size="xs"
                              disabled={!granted || rowBusy || drawing || savingForm}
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
                  <th className="text-left">보상</th>
                  <th className="text-right">골드</th>
                  <th className="text-left">교환권 번호</th>
                  <th className="text-left">기프티콘 사진</th>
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
                      <td className="text-xs whitespace-nowrap">{renderDrawRewardCell(row)}</td>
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
                      <td className="text-xs whitespace-nowrap">
                        {row.imageAttachment ? (
                          <div className="flex items-center gap-1.5">
                            <img
                              src={`/api/admin/mail-attachments/${encodeURIComponent(row.imageAttachment.id)}`}
                              alt={row.imageAttachment.filename || '당첨 기프티콘 사진'}
                              className="h-9 w-9 shrink-0 border border-line bg-bg object-contain"
                            />
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => setPreviewAttachment(row.imageAttachment!)}
                            >
                              보기
                            </Button>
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

      {formDraft && (
        <Modal layer="app" xl bare frameless onClose={closeFormModal}>
          <ModalCard
            title={formDraft.mode === 'edit' ? `이벤트 수정: ${formDraft.id}` : '새 이벤트 생성'}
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
                  {formDraft.mode === 'edit' ? '수정 저장' : '이벤트 생성'}
                </Button>
              </ButtonRow>
            )}
          >
            <div className="flex flex-col gap-3">
              {effectiveFormLocked && (
                <Note tone="warn" className="my-0">
                  이미 추첨이 확정된 이벤트예요. 시작 시각과 종료 시각 및 목표 설정은 잠겨 있으며 제목과 설명 및 목록 노출 여부만 수정할 수 있어요.
                </Note>
              )}
              {checkingEditLock && !effectiveFormLocked && (
                <Note className="my-0">
                  추첨 확정 여부를 확인하는 동안 기간과 목표 설정 입력을 잠시 잠가요.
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
                        : slot.fishId;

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

              {formFailure && <Note tone="warn" className="my-0">{formFailure}</Note>}
            </div>
          </ModalCard>
        </Modal>
      )}

      {drawTarget && (
        <Modal layer="app" xl bare frameless onClose={closeDrawModal}>
          <ModalCard
            title={`추첨 실행: ${drawTarget.title}`}
            onClose={drawing ? undefined : closeDrawModal}
            confirm={(
              <ButtonRow>
                <Button size="sm" variant="ghost" disabled={drawing || uploadingDrawSlot !== null} onClick={closeDrawModal}>
                  취소
                </Button>
                <Button size="sm" variant="primary" disabled={!granted || drawing || uploadingDrawSlot !== null} onClick={() => void submitDraw()}>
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
                    onChange={e => handleDrawRewardKindChange(e.target.value as EventDrawRewardKind)}
                  >
                    {EVENT_DRAW_REWARD_KINDS.map(kind => (
                      <option key={kind} value={kind}>{EVENT_DRAW_REWARD_KIND_LABEL[kind]}</option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="골드"
                  hint={drawRewardKind === 'gold' ? '1 이상 정수 (필수)' : '0 이상 정수 (추가 골드)'}
                >
                  <TextInput
                    inputMode="numeric"
                    value={drawGold}
                    onChange={e => { setDrawGold(e.target.value); setDrawFailure(null); }}
                  />
                </Field>
              </AdminSplit>

              {drawRewardKind === 'item' && (
                <Inset as="section" tone="deep" className="flex flex-col gap-2.5 p-3">
                  <Subheading className="mb-0 text-text">아이템 보상 선택</Subheading>
                  <AdminSplit variant="2">
                    <Field label="보상 아이템 찾기" hint="이름, 종류 또는 ID 일부를 입력해 고르세요.">
                      <TextInput
                        value={drawCatalogQuery}
                        placeholder="아이템 이름 또는 종류"
                        onChange={e => { setDrawCatalogQuery(e.target.value); setDrawFailure(null); }}
                      />
                    </Field>
                    <Field label="아이템 수량">
                      <NumberStepper
                        ariaLabel="보상 아이템"
                        value={drawRewardQty}
                        min={1}
                        max={ITEM_CAP}
                        onChange={v => { setDrawRewardQty(v); setDrawFailure(null); }}
                        className="self-start"
                      />
                    </Field>
                  </AdminSplit>
                  {foundDrawItems.length > 0 && (
                    <SelectList
                      label="보상 아이템 검색 결과"
                      items={foundDrawItems}
                      keyOf={item => item.id}
                      selectedKey={drawRewardId}
                      onSelect={id => { setDrawRewardId(id); setDrawCatalogQuery(''); setDrawFailure(null); }}
                      renderItem={item => (
                        <span className="flex min-w-0 items-center gap-2">
                          <Badge size="2xs">{STACKABLE_ITEM_KIND_LABEL[item.kind]}</Badge>
                          <ItemBadge id={item.id} />
                        </span>
                      )}
                    />
                  )}
                  {drawCatalogQuery.trim() !== '' && foundDrawItems.length === 0 && (
                    <Note size="xs" className="my-0">찾는 아이템이 없어요.</Note>
                  )}
                  {drawRewardId && (
                    <div className="flex flex-wrap items-center gap-2" aria-label="선택된 추첨 보상">
                      <ItemBadge id={drawRewardId} qty={drawRewardQty} />
                      <Button size="xs" variant="ghost" onClick={() => setDrawRewardId('')}>선택 해제</Button>
                    </div>
                  )}
                </Inset>
              )}

              {drawRewardKind === 'hat' && (
                <Inset as="section" tone="deep" className="flex flex-col gap-2.5 p-3">
                  <Subheading className="mb-0 text-text">모자 보상 선택</Subheading>
                  <Field label="보상 모자 찾기" hint="이름, 출처 또는 ID 일부를 입력해 고르세요.">
                    <TextInput
                      value={drawCatalogQuery}
                      placeholder="모자 이름 또는 출처"
                      onChange={e => { setDrawCatalogQuery(e.target.value); setDrawFailure(null); }}
                    />
                  </Field>
                  {foundDrawHats.length > 0 && (
                    <SelectList
                      label="보상 모자 검색 결과"
                      items={foundDrawHats}
                      keyOf={hat => hat.id}
                      selectedKey={drawRewardId}
                      onSelect={id => { setDrawRewardId(id); setDrawCatalogQuery(''); setDrawFailure(null); }}
                      renderItem={hat => (
                        <span className="flex min-w-0 items-center gap-2">
                          <Badge size="2xs">{HAT_SOURCE_LABEL[hat.source]}</Badge>
                          <HatBadge id={hat.id} />
                        </span>
                      )}
                    />
                  )}
                  {drawCatalogQuery.trim() !== '' && foundDrawHats.length === 0 && (
                    <Note size="xs" className="my-0">찾는 모자가 없어요.</Note>
                  )}
                  {drawRewardId && (
                    <div className="flex flex-wrap items-center gap-2" aria-label="선택된 추첨 보상">
                      <HatBadge id={drawRewardId} />
                      <Button size="xs" variant="ghost" onClick={() => setDrawRewardId('')}>선택 해제</Button>
                    </div>
                  )}
                </Inset>
              )}

              {drawRewardKind === 'costume' && (
                <Inset as="section" tone="deep" className="flex flex-col gap-2.5 p-3">
                  <Subheading className="mb-0 text-text">코스튬 보상 선택</Subheading>
                  <Field label="보상 코스튬 찾기" hint="이름, 출처 또는 ID 일부를 입력해 고르세요.">
                    <TextInput
                      value={drawCatalogQuery}
                      placeholder="코스튬 이름 또는 출처"
                      onChange={e => { setDrawCatalogQuery(e.target.value); setDrawFailure(null); }}
                    />
                  </Field>
                  {foundDrawCostumes.length > 0 && (
                    <SelectList
                      label="보상 코스튬 검색 결과"
                      items={foundDrawCostumes}
                      keyOf={costume => costume.id}
                      selectedKey={drawRewardId}
                      onSelect={id => { setDrawRewardId(id); setDrawCatalogQuery(''); setDrawFailure(null); }}
                      renderItem={costume => (
                        <span className="flex min-w-0 items-center gap-2">
                          <Badge size="2xs">{COSTUME_SOURCE_LABEL[costume.source]}</Badge>
                          <CostumeBadge id={costume.id} />
                        </span>
                      )}
                    />
                  )}
                  {drawCatalogQuery.trim() !== '' && foundDrawCostumes.length === 0 && (
                    <Note size="xs" className="my-0">찾는 코스튬이 없어요.</Note>
                  )}
                  {drawRewardId && (
                    <div className="flex flex-wrap items-center gap-2" aria-label="선택된 추첨 보상">
                      <CostumeBadge id={drawRewardId} />
                      <Button size="xs" variant="ghost" onClick={() => setDrawRewardId('')}>선택 해제</Button>
                    </div>
                  )}
                </Inset>
              )}

              {drawRewardKind === 'boatSkin' && (
                <Inset as="section" tone="deep" className="flex flex-col gap-2.5 p-3">
                  <Subheading className="mb-0 text-text">배 스킨 보상 선택</Subheading>
                  <Field label="보상 배 스킨 찾기" hint="이름, 출처 또는 ID 일부를 입력해 고르세요.">
                    <TextInput
                      value={drawCatalogQuery}
                      placeholder="배 스킨 이름 또는 출처"
                      onChange={e => { setDrawCatalogQuery(e.target.value); setDrawFailure(null); }}
                    />
                  </Field>
                  {foundDrawBoatSkins.length > 0 && (
                    <SelectList
                      label="보상 배 스킨 검색 결과"
                      items={foundDrawBoatSkins}
                      keyOf={skin => skin.id}
                      selectedKey={drawRewardId}
                      onSelect={id => { setDrawRewardId(id); setDrawCatalogQuery(''); setDrawFailure(null); }}
                      renderItem={skin => (
                        <span className="flex min-w-0 items-center gap-2">
                          <Badge size="2xs">{BOAT_SKIN_SOURCE_LABEL[skin.source]}</Badge>
                          <BoatSkinBadge id={skin.id} />
                        </span>
                      )}
                    />
                  )}
                  {drawCatalogQuery.trim() !== '' && foundDrawBoatSkins.length === 0 && (
                    <Note size="xs" className="my-0">찾는 배 스킨이 없어요.</Note>
                  )}
                  {drawRewardId && (
                    <div className="flex flex-wrap items-center gap-2" aria-label="선택된 추첨 보상">
                      <BoatSkinBadge id={drawRewardId} />
                      <Button size="xs" variant="ghost" onClick={() => setDrawRewardId('')}>선택 해제</Button>
                    </div>
                  )}
                </Inset>
              )}

              <Field label="교환권 번호" hint="줄바꿈으로 구분해 입력해요. 비워 두면 교환권 없이 추첨해요.">
                <TextArea
                  rows={3}
                  value={drawPinsText}
                  className="font-mono text-xs"
                  onChange={e => { setDrawPinsText(e.target.value); setDrawFailure(null); }}
                />
              </Field>

              <Inset as="section" tone="deep" className="flex flex-col gap-2.5 p-3" aria-label="당첨자별 기프티콘 사진 첨부">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Subheading className="mb-0 text-text">기프티콘 사진 첨부 (선택, 당첨자 1:1)</Subheading>
                  <Badge tone={attachedDrawSlotCount > 0 && attachedDrawSlotCount === drawSlotCount ? 'gold' : 'dim'} size="2xs">
                    {`${attachedDrawSlotCount} / ${drawSlotCount}명 첨부됨`}
                  </Badge>
                </div>
                <Note size="2xs" className="my-0">
                  PNG, JPG, WebP 형식의 장당 2MB 이하 이미지만 허용해요. 비워 두면 사진 없이 추첨하고, 첨부할 때는 당첨 인원 모두에게 1:1로 올려 주세요.
                </Note>
                {drawSlotCount > 0 ? (
                  <div className="flex flex-col gap-2">
                    {Array.from({ length: drawSlotCount }, (_, idx) => {
                      const att = drawAttachments[idx] ?? null;
                      const slotUploading = uploadingDrawSlot === idx;
                      return (
                        <Inset
                          key={idx}
                          tone={att ? 'base' : 'deep'}
                          border={att ? 'gold' : 'line'}
                          className="flex flex-wrap items-center justify-between gap-2 p-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Badge tone={att ? 'gold' : 'dim'} size="2xs">{`${idx + 1}번 당첨자`}</Badge>
                            {att ? (
                              <>
                                <img
                                  src={`/api/admin/mail-attachments/${encodeURIComponent(att.id)}`}
                                  alt={att.filename || `${idx + 1}번 당첨자 사진`}
                                  className="h-10 w-10 shrink-0 border border-line bg-bg object-contain"
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-medium text-text">{att.filename}</div>
                                  <div className="text-2xs text-text-dim">{formatAttachmentBytes(att.sizeBytes)}</div>
                                </div>
                              </>
                            ) : (
                              <span className="text-xs text-text-dim">미첨부</span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {att ? (
                              <>
                                <Button size="xs" variant="accent" onClick={() => setPreviewAttachment(att)}>
                                  미리보기
                                </Button>
                                <Button
                                  size="xs"
                                  variant="danger"
                                  disabled={drawing || uploadingDrawSlot !== null}
                                  onClick={() => removeDrawAttachment(idx)}
                                >
                                  제거
                                </Button>
                              </>
                            ) : (
                              <FilePickerButton
                                size="xs"
                                variant="accent"
                                accept={MAIL_ATTACHMENT_ACCEPT}
                                disabled={!granted || drawing || uploadingDrawSlot !== null}
                                onSelectFile={file => void handleSelectDrawAttachment(idx, file)}
                              >
                                {slotUploading ? '올리는 중' : '사진 첨부'}
                              </FilePickerButton>
                            )}
                          </div>
                        </Inset>
                      );
                    })}
                  </div>
                ) : (
                  <Note size="xs" className="my-0">당첨 인원을 1 이상 입력하면 슬롯이 표시돼요.</Note>
                )}
                {drawAttachError && <Note tone="warn" size="xs" className="my-0">{drawAttachError}</Note>}
              </Inset>

              <AdminSplit variant="2">
                <Field label="교환권 유효기간 (KST)" hint="비워 두면 지정하지 않아요.">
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

      {previewAttachment && (
        <Modal
          layer="app"
          wide
          title={`첨부 사진: ${previewAttachment.filename}`}
          onClose={() => setPreviewAttachment(null)}
          footer={<Button size="sm" onClick={() => setPreviewAttachment(null)}>닫기</Button>}
        >
          <Inset tone="deep" className="flex items-center justify-center p-2">
            <img
              src={`/api/admin/mail-attachments/${encodeURIComponent(previewAttachment.id)}`}
              alt={previewAttachment.filename || '첨부 사진'}
              className="max-h-[60vh] max-w-full object-contain"
            />
          </Inset>
        </Modal>
      )}

      {dialogs}
    </>
  );
}

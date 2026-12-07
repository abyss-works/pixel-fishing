import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  isEventResultRevealed,
  type EventResultStageModel,
} from '../../../../features/events/model/events';
import { useRevealedEventIds } from '../../../../features/events/service/useEvents';
import type { PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import Button from '../../../ui/Button';
import { HOTKEY_TIER } from '../../../ui/hotkeys';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import PixelIcon from '../../../ui/PixelIcon';
import EventResultStage from './EventResultStage';

/** 상세 화면 진입 시 미개봉 결과 오버레이의 열림 상태와 개봉 여부를 관리한다 */
export function useEventResultOverlay(stage: EventResultStageModel | null) {
  const revealedIds = useRevealedEventIds();
  const [open, setOpen] = useState<boolean>(() =>
    Boolean(stage && stage.catches.length > 0 && !isEventResultRevealed(stage.eventId)),
  );
  const revealed = stage ? revealedIds.includes(stage.eventId) : false;

  const openOverlay = useCallback(() => setOpen(true), []);
  const closeOverlay = useCallback(() => setOpen(false), []);

  return { open, openOverlay, closeOverlay, revealed };
}

/** 상세 머리말 우측 결과 확인 버튼 (미개봉 시 골드 강조와 알림 점을 표시한다) */
export function EventResultButton({
  revealed,
  onClick,
}: {
  revealed: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="sm"
      variant={revealed ? undefined : 'primary'}
      onClick={onClick}
    >
      <PixelIcon glyph="trophy" size={12} />
      <span>결과 확인</span>
      {!revealed && (
        <span className="ml-0.5 inline-block size-[7px] bg-danger shrink-0" aria-hidden="true" data-alert="true" />
      )}
    </Button>
  );
}

/** 결과 확인 전용 오버레이 (Esc, 백드롭, X 닫기 시 오버레이만 닫고 상세 화면을 유지한다) */
export default function EventResultOverlay({
  open,
  stage,
  dialogHost,
  onClose,
  onPullSfx,
}: {
  open: boolean;
  stage: EventResultStageModel | null;
  dialogHost?: HTMLElement | null;
  onClose: () => void;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
}) {
  if (!open || !stage) return null;

  const modal = (
    <Modal
      layer="stage"
      sm
      onClose={onClose}
      hotkeyTier={HOTKEY_TIER.STAGE_CONFIRM}
    >
      <ModalCard title={stage.stageTitle} onClose={onClose}>
        <EventResultStage stage={stage} dialogHost={dialogHost} onPullSfx={onPullSfx} />
      </ModalCard>
    </Modal>
  );

  return dialogHost ? createPortal(modal, dialogHost) : modal;
}

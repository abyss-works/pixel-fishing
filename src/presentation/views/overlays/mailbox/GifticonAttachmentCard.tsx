import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { MailImageAttachment } from '../../../../features/mailbox/model/mailbox';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import { HOTKEY_TIER } from '../../../ui/hotkeys';
import Inset from '../../../ui/Inset';
import LinkButton from '../../../ui/LinkButton';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import Note from '../../../ui/Note';
import PixelIcon from '../../../ui/PixelIcon';

// 플레이어 기프티콘 사진 첨부 카드 — 썸네일 표시, 로드 실패 폴백, 확대 라이트박스, 기기 이미지 저장을 제공한다.
export default function GifticonAttachmentCard({
  attachment,
  dialogHost,
  basePath = '/api/mail/attachments',
  title = '첨부 기프티콘 사진',
  description = '눌러서 원본 크기로 확인',
  showDownload = true,
  tone = 'deep',
}: {
  attachment: MailImageAttachment;
  dialogHost?: HTMLElement | null;
  basePath?: string;
  title?: string;
  description?: string;
  showDownload?: boolean;
  tone?: 'base' | 'light' | 'deep';
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  const loadFailed = failedId === attachment.id;
  const imageSrc = retrySeq > 0
    ? `${basePath}/${encodeURIComponent(attachment.id)}?r=${retrySeq}`
    : `${basePath}/${encodeURIComponent(attachment.id)}`;
  const downloadHref = `${basePath}/${encodeURIComponent(attachment.id)}?download=1`;

  const handleRetry = () => {
    setFailedId(null);
    setRetrySeq(prev => prev + 1);
  };

  const lightboxModal = lightboxOpen ? (
    <Modal
      layer="stage"
      md
      hotkeyTier={HOTKEY_TIER.STAGE_CONFIRM + 2}
      onClose={() => setLightboxOpen(false)}
    >
      <ModalCard
        title={title}
        onClose={() => setLightboxOpen(false)}
        confirm={showDownload ? (
          <ButtonRow>
            <LinkButton
              size="sm"
              href={downloadHref}
              download={attachment.filename}
              className="gap-[5px]"
            >
              <PixelIcon glyph="download" size={11} />
              이미지 저장
            </LinkButton>
          </ButtonRow>
        ) : undefined}
      >
        <div className="flex flex-col items-center gap-2.5">
          {loadFailed ? (
            <div className="w-full py-6 flex flex-col items-center gap-2 text-center">
              <Note tone="warn" className="my-0">
                사진을 불러오지 못했어요. 잠시 뒤 다시 시도하거나 이미지 저장을 이용해 주세요.
              </Note>
              <Button size="sm" onClick={handleRetry}>
                <PixelIcon glyph="refresh" size={11} />
                다시 불러오기
              </Button>
            </div>
          ) : (
            <Inset tone="deep" className="w-full p-2 flex items-center justify-center">
              <img
                key={`zoom-${attachment.id}-${retrySeq}`}
                src={imageSrc}
                alt={title}
                onError={() => setFailedId(attachment.id)}
                className="max-w-full max-h-[60vh] object-contain"
              />
            </Inset>
          )}
        </div>
      </ModalCard>
    </Modal>
  ) : null;

  return (
    <>
      <Inset
        tone={tone}
        className="px-2.5 py-2 flex items-center justify-between gap-2.5 flex-wrap min-w-0"
        aria-label="첨부 기프티콘 사진"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Inset
            as="button"
            type="button"
            tone="base"
            hoverAccent
            onClick={() => setLightboxOpen(true)}
            aria-label="기프티콘 사진 크게 보기"
            className="w-12 h-12 shrink-0 p-1 flex items-center justify-center overflow-hidden cursor-pointer"
          >
            {loadFailed ? (
              <PixelIcon glyph="warn" size={16} className="text-gold shrink-0" />
            ) : (
              <img
                key={`${attachment.id}-${retrySeq}`}
                src={imageSrc}
                alt={title}
                onError={() => setFailedId(attachment.id)}
                className="max-w-full max-h-full object-contain"
              />
            )}
          </Inset>

          <div className="flex flex-col gap-0.5 min-w-0 text-left">
            <span className="text-xs font-bold text-text truncate">첨부 이미지</span>
            <span className="text-2xs text-text-dim truncate">
              {loadFailed ? '사진을 불러오지 못했어요.' : description}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {loadFailed ? (
            <Button size="xs" onClick={handleRetry}>
              <PixelIcon glyph="refresh" size={11} />
              다시 불러오기
            </Button>
          ) : (
            <Button size="xs" onClick={() => setLightboxOpen(true)}>
              <PixelIcon glyph="external" size={11} />
              크게 보기
            </Button>
          )}
          {showDownload && (
            <LinkButton
              size="xs"
              variant="ghost"
              href={downloadHref}
              download={attachment.filename}
              className="gap-[5px]"
            >
              <PixelIcon glyph="download" size={11} />
              저장
            </LinkButton>
          )}
        </div>
      </Inset>

      {lightboxModal && (dialogHost ? createPortal(lightboxModal, dialogHost) : lightboxModal)}
    </>
  );
}

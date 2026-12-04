import { useState } from 'react';
import { formatMailAttachmentBytes, type MailImageAttachment } from '../../../../features/mailbox/model/mailbox';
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
  basePath = '/api/mail/attachments',
  title = '첨부 기프티콘 사진',
  description = '사진을 누르면 크게 확대해 바코드를 선명하게 볼 수 있어요.',
  showDownload = true,
  tone = 'light',
}: {
  attachment: MailImageAttachment;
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

  return (
    <>
      <Inset
        tone={tone}
        border="gold"
        className="p-2.5 flex items-start gap-3 mobile:flex-col min-w-0"
        aria-label="첨부 기프티콘 사진"
      >
        <Inset
          as="button"
          type="button"
          tone="deep"
          hoverAccent
          onClick={() => setLightboxOpen(true)}
          aria-label="기프티콘 사진 크게 보기"
          className="w-24 h-24 mobile:w-full mobile:h-36 shrink-0 p-1 flex items-center justify-center overflow-hidden cursor-pointer"
        >
          {loadFailed ? (
            <div className="flex flex-col items-center justify-center gap-1 px-1 text-center text-2xs text-text-dim">
              <PixelIcon glyph="warn" size={14} className="text-gold shrink-0" />
              <span>불러오기 실패</span>
            </div>
          ) : (
            <img
              key={`${attachment.id}-${retrySeq}`}
              src={imageSrc}
              alt={attachment.filename || title}
              onError={() => setFailedId(attachment.id)}
              className="max-w-full max-h-full object-contain"
            />
          )}
        </Inset>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5 text-left">
          <div className="flex items-center gap-1.5 min-w-0">
            <PixelIcon glyph="ticket" size={13} className="text-gold shrink-0" />
            <span className="text-xs font-bold text-text truncate">{title}</span>
          </div>
          <p className="m-0 text-2xs text-text-dim leading-relaxed break-keep">
            {loadFailed
              ? '기프티콘 사진을 불러오지 못했어요. 다시 불러오거나 이미지 저장을 이용해 주세요.'
              : description}
          </p>
          <span className="text-2xs text-text-dim truncate">
            {attachment.filename} ({formatMailAttachmentBytes(attachment.sizeBytes)})
          </span>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {loadFailed ? (
              <Button size="sm" variant="accent" onClick={handleRetry}>
                <PixelIcon glyph="refresh" size={11} />
                다시 불러오기
              </Button>
            ) : (
              <Button size="sm" variant="accent" onClick={() => setLightboxOpen(true)}>
                <PixelIcon glyph="external" size={11} />
                크게 보기
              </Button>
            )}
            {showDownload && (
              <LinkButton
                size="sm"
                href={downloadHref}
                download={attachment.filename}
                className="gap-[5px]"
              >
                <PixelIcon glyph="download" size={11} />
                이미지 저장
              </LinkButton>
            )}
          </div>
        </div>
      </Inset>

      {lightboxOpen && (
        <Modal
          layer="stage"
          md
          hotkeyTier={HOTKEY_TIER.STAGE_CONFIRM}
          onClose={() => setLightboxOpen(false)}
        >
          <ModalCard
            title={title}
            onClose={() => setLightboxOpen(false)}
            confirm={(
              <ButtonRow>
                {showDownload && (
                  <LinkButton
                    size="sm"
                    href={downloadHref}
                    download={attachment.filename}
                    className="gap-[5px]"
                  >
                    <PixelIcon glyph="download" size={11} />
                    이미지 저장
                  </LinkButton>
                )}
                <Button size="sm" onClick={() => setLightboxOpen(false)}>닫기</Button>
              </ButtonRow>
            )}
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
                    alt={attachment.filename || title}
                    onError={() => setFailedId(attachment.id)}
                    className="max-w-full max-h-[60vh] object-contain"
                  />
                </Inset>
              )}
              <span className="text-xs text-text-dim break-all text-center">
                {attachment.filename} ({formatMailAttachmentBytes(attachment.sizeBytes)})
              </span>
            </div>
          </ModalCard>
        </Modal>
      )}
    </>
  );
}

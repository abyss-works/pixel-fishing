// 보낸 우편 상세 카드 — 우편 탭 상세 보기와 편지 탭 답장 우편 미리보기가 공용으로 사용한다.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import Badge from '../../ui/Badge';
import BoatSkinBadge from '../../ui/BoatSkinBadge';
import Button from '../../ui/Button';
import HatBadge from '../../ui/HatBadge';
import CostumeBadge from '../../ui/CostumeBadge';
import Inset from '../../ui/Inset';
import ItemBadge from '../../ui/ItemBadge';
import Modal from '../../ui/Modal';
import OutfitBadge from '../../ui/OutfitBadge';
import KeyValueRow from '../../ui/KeyValueRow';
import { fmtGold } from '../../ui/format';
import type { AdminIdentity } from '../../../features/admin/model/adminViews';
import { fmtDT } from '../../../features/admin/model/metrics';
import { sentMailStatus, type SentMailStatus } from '../../../features/admin/model/sentMailView';
import type { AdminSentMailRow } from '../../../features/admin/model/types';
import UserIdentity from './UserIdentity';

const STATUS_TONE: Record<SentMailStatus, 'gold' | 'accent' | 'dim'> = {
  받음: 'gold',
  읽음: 'accent',
  '안 읽음': 'dim',
};

export default function SentMailCard({ mail, recipient }: {
  mail: AdminSentMailRow;
  recipient?: AdminIdentity;
}) {
  const items = mail.items ?? [];
  const hats = mail.hats ?? [];
  const outfits = mail.outfits ?? [];
  const costumes = mail.costumes ?? [];
  const boatSkins = mail.boatSkins ?? [];
  const imageAttachment = mail.imageAttachment ?? null;
  const status = sentMailStatus(mail);
  const [previewOpen, setPreviewOpen] = useState(false);

  const previewModal = previewOpen && imageAttachment ? (
    <Modal
      layer="app"
      wide
      title={`첨부 사진: ${imageAttachment.filename}`}
      onClose={() => setPreviewOpen(false)}
    >
      <Inset tone="deep" className="flex items-center justify-center p-2">
        <img
          src={`/api/admin/mail-attachments/${encodeURIComponent(imageAttachment.id)}`}
          alt={imageAttachment.filename || '첨부 사진'}
          className="max-h-[60vh] max-w-full object-contain"
        />
      </Inset>
    </Modal>
  ) : null;

  return (
    <Inset className="flex flex-col gap-3 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-sm font-bold text-text break-words">{mail.title}</div>
        <Badge tone={STATUS_TONE[status]} size="xs">{status}</Badge>
      </div>

      <Inset tone="deep" className="p-2.5">
        <div className="text-xs text-text whitespace-pre-wrap break-words select-text">
          {mail.body}
        </div>
      </Inset>

      <Inset divided className="px-2.5">
        {recipient && (
          <KeyValueRow compact wrap label="받는 사람" value={<UserIdentity user={recipient} inline />} />
        )}
        <KeyValueRow compact label="첨부 골드" value={mail.gold > 0 ? fmtGold(mail.gold) : '없음'} />
        <KeyValueRow compact label="발송 시각" value={fmtDT(mail.createdAt)} />
        <KeyValueRow compact label="읽음 시각" value={mail.readAt ? fmtDT(mail.readAt) : '안 읽음'} />
        <KeyValueRow compact label="수령 시각" value={mail.claimedAt ? fmtDT(mail.claimedAt) : '미수령'} />
      </Inset>

      {(items.length > 0 || hats.length > 0 || outfits.length > 0 || costumes.length > 0 || boatSkins.length > 0 || imageAttachment) && (
        <div className="flex flex-wrap items-center gap-1">
          {imageAttachment && <Badge tone="gold" size="xs">사진 첨부</Badge>}
          {items.map(att => <ItemBadge key={att.id} id={att.id} qty={att.qty} />)}
          {hats.map(hatId => <HatBadge key={hatId} id={hatId} />)}
          {outfits.map(outfitId => <OutfitBadge key={outfitId} id={outfitId} />)}
          {costumes.map(costumeId => <CostumeBadge key={costumeId} id={costumeId} />)}
          {boatSkins.map(skinId => <BoatSkinBadge key={skinId} id={skinId} />)}
        </div>
      )}

      {imageAttachment && (
        <Inset tone="deep" border="gold" className="flex items-center gap-3 p-2.5">
          <img
            src={`/api/admin/mail-attachments/${encodeURIComponent(imageAttachment.id)}`}
            alt={imageAttachment.filename || '첨부 사진'}
            className="h-14 w-14 shrink-0 border border-line bg-bg object-contain"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-xs font-medium text-text">{imageAttachment.filename}</span>
            <div className="flex items-center gap-2">
              <Button size="xs" variant="accent" onClick={() => setPreviewOpen(true)}>크게 보기</Button>
            </div>
          </div>
        </Inset>
      )}

      {previewModal && (typeof document !== 'undefined' ? createPortal(previewModal, document.body) : previewModal)}
    </Inset>
  );
}

import { useState } from 'react';
import {
  INVITE_KEY_FOOTNOTE, INVITE_KEY_LIMIT_NOTE, INVITE_KEY_LIMIT_TOOLTIP, INVITE_KEY_NO_COPY_TOOLTIP, INVITE_KEY_RULE_TEXT,
  canCreateInviteKey, inviteKeyCopyText, inviteKeyRows,
} from '../../../../features/guild/model/inviteKeys';
import type { InviteKeyRow } from '../../../../features/guild/model/inviteKeys';
import { guildErrorText } from '../../../../features/guild/model/guild';
import type { GuildInfo } from '../../../../features/guild/model/guild';
import { sendNotice } from '../../../../features/display/model/toastPolicy';
import { useGuildInviteKeys } from '../../../../features/guild/service/useGuildInviteKeys';
import { useNow } from '../../../../features/gameplay/service/useGameTime';
import Button from '../../../ui/Button';
import ConfirmDialog from '../../../ui/ConfirmDialog';
import { copyText } from '../../../ui/copyText';
import EmptyState from '../../../ui/EmptyState';
import type { Notify } from '../../../ui/hud/messageFeed';
import Inset from '../../../ui/Inset';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import PixelIcon from '../../../ui/PixelIcon';
import Skeleton from '../../../ui/Skeleton';
import Subheading from '../../../ui/Subheading';
import Tip from '../../../ui/Tip';

// 초대 링크 창 — 400 폭. 위에 새 링크 만들기와 규칙 한 줄, 아래에 유효한 링크 목록(만든 사람, 남은 시간, 복사, 폐기)을 둔다.
// 길드장은 모든 길드원의 링크를 만들 사람과 함께 보고, 길드원은 자기 링크만 본다(서버가 고른다).
// 키 평문은 이 접속에서 만든 링크만 기억하므로 그 링크만 복사할 수 있다. 폐기는 확인 창을 거친다.
export default function GuildInviteKeysModal({ guild, me, setToast, onClose }: {
  guild: GuildInfo;
  /** 내 uid */
  me: string;
  setToast: Notify;
  onClose: () => void;
}) {
  const keys = useGuildInviteKeys(guild.id);
  const nowISO = useNow();
  const [creating, setCreating] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<InviteKeyRow | null>(null);
  const [revoking, setRevoking] = useState(false);
  const rows = inviteKeyRows(keys.keys, { myUid: me, myRole: guild.role, nowISO });
  const atLimit = !canCreateInviteKey(keys.keys, me);

  const create = async () => {
    setCreating(true);
    try {
      const result = await keys.create();
      if (!result.ok) sendNotice(setToast, { kind: 'system.modalRejected', text: guildErrorText(result.error) });
      else sendNotice(setToast, { kind: 'guild.modalAction', text: '새 초대 링크를 만들었어요.', toastText: '초대 링크 생성 완료!' });
    } catch {
      sendNotice(setToast, { kind: 'system.modalRejected', text: '초대 링크를 만들지 못했어요. 연결을 확인해 주세요.' });
    } finally {
      setCreating(false);
    }
  };

  const copy = async (row: InviteKeyRow) => {
    const key = keys.sessionKey(row.id);
    if (!key) return;
    const ok = await copyText(inviteKeyCopyText(guild.pitch, window.location.origin, guild.code, key));
    if (ok) sendNotice(setToast, { kind: 'system.modalConfirmUtility', text: '초대 링크를 복사했어요.' });
    else sendNotice(setToast, { kind: 'system.modalRejected', text: '복사하지 못했어요. 복사 버튼을 다시 눌러 주세요.', toastText: '복사하지 못했어요.' });
  };

  const revoke = async () => {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    try {
      const result = await keys.revoke(revokeTarget.id);
      if (result.ok) sendNotice(setToast, { kind: 'guild.modalAction', text: '초대 링크를 폐기했어요.' });
      else sendNotice(setToast, { kind: 'system.modalRejected', text: guildErrorText(result.error) });
    } catch {
      sendNotice(setToast, { kind: 'system.modalRejected', text: '초대 링크를 폐기하지 못했어요. 연결을 확인해 주세요.' });
    } finally {
      setRevoking(false);
      setRevokeTarget(null);
    }
  };

  const createBlocked = creating || keys.loading || keys.failed;
  const createButton = (
    <Button full disabled={createBlocked || atLimit} onClick={() => { void create(); }}>새 링크 만들기</Button>
  );

  return (
    <Modal layer="stage" onClose={onClose}>
      <ModalCard title="초대 링크" onClose={onClose}>
        <div className="flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <Subheading className="mb-0 text-xs">새 링크 만들기</Subheading>
              <p className="m-0 text-xs text-text-dim">{INVITE_KEY_RULE_TEXT}</p>
            </div>
            <PixelIcon glyph="key" size={20} className="text-guild shrink-0" />
          </div>
          {atLimit && (
            <Inset tone="deep" border="gold" className="px-2.5 py-2 text-2xs text-gold">{INVITE_KEY_LIMIT_NOTE}</Inset>
          )}
          {atLimit ? <Tip wraps className="w-full" text={INVITE_KEY_LIMIT_TOOLTIP}>{createButton}</Tip> : createButton}

          <div className="min-h-[190px] flex flex-col">
            {keys.failed ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                <p className="m-0 text-sm text-text-dim">초대 링크를 불러오지 못했어요.</p>
                <Button size="sm" onClick={keys.refresh}>다시 시도</Button>
              </div>
            ) : keys.loading ? (
              <div role="status" aria-label="초대 링크를 불러오는 중이에요" className="flex flex-1 flex-col justify-center gap-2 p-2">
                <Skeleton className="h-2.5" />
                <Skeleton className="h-2.5 w-[86%]" />
                <Skeleton className="h-2.5 w-[70%]" />
              </div>
            ) : rows.length === 0 ? (
              <EmptyState
                framed={false}
                className="flex-1"
                message={<><b>유효한 초대 링크가 없어요.</b><br />새 링크를 만들면 이곳에 남은 시간과 함께 보여요.</>}
              />
            ) : (
              <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
                {rows.map(row => {
                  const copyable = keys.sessionKey(row.id) !== null;
                  const copyButton = (
                    <Button size="sm" disabled={!copyable} onClick={() => { void copy(row); }}>복사</Button>
                  );
                  return (
                    <Inset as="li" key={row.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5">
                      <span className="flex flex-col min-w-0 flex-1">
                        <b className="truncate text-xs text-text">{row.maker}</b>
                        <span className="truncate text-2xs text-text-dim">{row.mine ? '내가 만든 링크' : '길드원이 만든 링크'}</span>
                      </span>
                      <span className="pf-accent text-2xs text-gold whitespace-nowrap shrink-0">{row.remainingText}</span>
                      <span className="flex items-center gap-1.5 shrink-0 ml-auto">
                        {copyable ? copyButton : <Tip wraps text={INVITE_KEY_NO_COPY_TOOLTIP}>{copyButton}</Tip>}
                        {row.canRevoke && (
                          <Button size="sm" variant="ghost" disabled={revoking} onClick={() => setRevokeTarget(row)}>폐기</Button>
                        )}
                      </span>
                    </Inset>
                  );
                })}
              </ul>
            )}
          </div>

          <p className="m-0 text-2xs text-text-dim">{INVITE_KEY_FOOTNOTE}</p>
        </div>
      </ModalCard>
      {revokeTarget && (
        <ConfirmDialog
          layer="stage"
          title="초대 링크 폐기"
          confirmLabel="폐기"
          onCancel={() => setRevokeTarget(null)}
          onConfirm={() => { void revoke(); }}
        >
          <p className="m-0 text-sm whitespace-pre-line">이 링크를 폐기할까요?{'\n'}폐기한 링크는 바로 쓸 수 없어요.</p>
        </ConfirmDialog>
      )}
    </Modal>
  );
}

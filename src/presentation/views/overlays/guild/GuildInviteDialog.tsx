import { useState } from 'react';
import { guildErrorText, inviteDialogView } from '../../../../features/guild/model/guild';
import { sendNotice } from '../../../../features/display/model/toastPolicy';
import { useGuild } from '../../../../features/guild/service/useGuild';
import { useGuildInvite } from '../../../../features/guild/service/useGuildInvite';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import EmptyState from '../../../ui/EmptyState';
import type { Notify } from '../../../ui/hud/messageFeed';
import Inset from '../../../ui/Inset';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import Note from '../../../ui/Note';
import Skeleton from '../../../ui/Skeleton';
import GuildInviteSummary, { GuildInviteAction } from './GuildInviteSummary';

// 초대 링크 확인 창 — 초대 링크(/g/코드#키)로 열린 게임이 상태를 불러온 뒤 띄운다. 400 폭.
// 위는 길드 요약, 아래는 상태마다 다른 안내 한 줄과 버튼이다. 링크를 연 것만으로는 가입하지 않고, 버튼을 눌러야 들어간다.
// 키가 없거나 만료된 링크는 가입 버튼 없이 안내만 보인다. 링크를 받은 사람이라 유효한 키의 승인 가입 길드는 승인 없이 들어간다.
// 가입 직전에 키가 폐기·만료돼 서버가 거부하면 오류를 알리고 가입 버튼을 바로 숨긴 채 미리보기를 다시 읽는다.
// 게스트에게는 계정을 연결하거나 로그인하라고 알리고 계정 관리 창을 열 수 있게 한다. 초대는 계정이 연결될 때까지 남아 이 창이 다시 뜬다.
export default function GuildInviteDialog({ code, inviteKey, account, onAccount, onClose, setToast }: {
  code: string;
  /** 주소 조각에서 꺼낸 초대 키. 옛 링크면 null */
  inviteKey: string | null;
  /** 계정 유저의 이메일. 게스트면 null */
  account: string | null;
  /** 게스트가 계정 창을 연다(초대는 그대로 남는다) */
  onAccount: () => void;
  /** 초대를 마친다 */
  onClose: () => void;
  setToast: Notify;
}) {
  const invite = useGuildInvite(code, inviteKey);
  const { guild, loading: guildLoading, failed: guildFailed, act, refresh: refreshGuild } = useGuild(account !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 미리보기 캐시 뒤에서 키가 폐기·만료돼 가입이 거부되면, 다시 읽기 전에도 가입 버튼을 숨긴다 */
  const [expired, setExpired] = useState(false);
  const inviteLoading = invite.loading ?? (!invite.settled && !invite.failed);
  const asyncLoading = inviteLoading || (account !== null && guildLoading);
  const asyncFailed = invite.failed || (account !== null && guildFailed);
  const ready = !asyncLoading && !asyncFailed && invite.settled;
  const preview = expired && invite.preview ? { ...invite.preview, key: 'expired' as const } : invite.preview;
  const view = ready
    ? inviteDialogView(preview, { account: account !== null, guild: guild?.name ?? null }, 'link')
    : null;
  const retry = () => {
    if (invite.failed) void invite.refresh();
    if (account !== null && guildFailed) refreshGuild();
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const r = await act(inviteKey ? { op: 'join', code, key: inviteKey } : { op: 'join', code });
      if (!r.ok) {
        setError(guildErrorText(r.error));
        if (r.error === 'invite-expired') {
          setExpired(true);
          void invite.refresh();
        }
        return;
      }
      sendNotice(setToast, {
        kind: 'guild.modalAction',
        text: `${invite.preview?.name ?? ''} 길드에 들어갔어요.`,
        toastText: '길드에 들어갔어요!',
      });
      onClose();
    } catch {
      setError('길드 요청을 보내지 못했어요. 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  // 주 버튼은 카드의 확정 자리(하단 고정)에 둔다
  const action = asyncFailed || asyncLoading || !view ? undefined
    : view.state === 'bad' || view.state === 'expired' ? <ButtonRow><Button onClick={onClose}>확인</Button></ButtonRow>
    : view.state === 'guest' ? <Button full variant="primary" onClick={onAccount}>계정 관리</Button>
    : invite.preview ? <GuildInviteAction view={view} busy={busy} onConfirm={() => { void confirm(); }} /> : undefined;

  return (
    <Modal layer="stage" onClose={onClose}>
      <ModalCard title="길드 초대" onClose={onClose} confirm={action}>
        <div className="flex flex-col gap-3">
          {asyncFailed ? (
            <EmptyState
              glyph="warn"
              iconTone="danger"
              className="py-4"
              message="길드 초대 정보를 열지 못했어요."
              action={<Button size="sm" onClick={retry}>다시 시도</Button>}
            />
          )
            : asyncLoading ? (
              <div role="status" aria-label="초대를 불러오는 중이에요." className="flex flex-col gap-2 py-1">
                <Inset className="flex flex-col justify-center gap-2 min-h-28 px-3 py-2">
                  <Skeleton className="h-3.5 w-2/5" />
                  <Skeleton className="h-3 w-3/5" />
                  <Skeleton className="h-3 w-1/2" />
                </Inset>
                <Skeleton className="h-3.5 w-4/5" />
              </div>
            )
            : !view ? (
              <EmptyState
                glyph="warn"
                iconTone="danger"
                className="py-4"
                message="길드 초대 정보를 열지 못했어요."
                action={<Button size="sm" onClick={retry}>다시 시도</Button>}
              />
            )
            : view.state === 'bad' ? (
              <p className="m-0 text-sm text-text-dim whitespace-pre-line" role="status">{view.text}</p>
            ) : view.state === 'guest' ? (
              <>
                <GuildInviteSummary preview={invite.preview} view={null} busy={busy} onConfirm={() => {}} />
                <p className="m-0 text-sm text-text-dim whitespace-pre-line" role="status">{view.text}</p>
              </>
            ) : (
              <GuildInviteSummary preview={invite.preview} view={view} busy={busy} onConfirm={() => { void confirm(); }} actionSlot />
            )}
          {error && <Note tone="warn">{error}</Note>}
        </div>
      </ModalCard>
    </Modal>
  );
}

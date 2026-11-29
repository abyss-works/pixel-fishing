// 채팅 신고 구역, 플레이어가 신고한 채팅 메시지와 앞뒤 대화를 표시하고 상세 보기, 원클릭 제재를 실행한다.
import { Suspense, lazy, useState } from 'react';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import DataTable from '../../../ui/DataTable';
import Note from '../../../ui/Note';
import { cx } from '../../../ui/cx';
import { useDialogs } from '../../../ui/useDialogs';
import { fmtDT } from '../../../../features/admin/model/metrics';
import { adminIdentityLookup } from '../../../../features/admin/model/adminViews';
import { restrictConfirmSpec } from '../../../../features/admin/model/userActionConfirm';
import { readAdminChatReports, readAdminUsers } from '../../../../features/admin/service/queries';
import { adminKeys } from '../../../../features/admin/service/queryKeys';
import { useAdminQuery } from '../../../../features/admin/service/useAdminQuery';
import { useAdminUserActions } from '../../../../features/admin/service/useAdminUserActions';
import type { AdminChatReportRow, AdminUserRow } from '../../../../features/admin/model/types';
import { useAdminAuth } from '../../../../features/admin/service/accessContext';
import { AdminCard, AdminTableWrap, TabState } from '../layout';
import UserIdentity from '../UserIdentity';

const UserDetail = lazy(() => import('./UserDetail'));

const NO_REPORTS: AdminChatReportRow[] = [];
const NO_USERS: AdminUserRow[] = [];

const fallbackUserRow = (userId: string): AdminUserRow => ({
  user_id: userId,
  email: null,
  nickname: null,
  is_anonymous: null,
  signed_up_at: null,
  last_sign_in_at: null,
  gold: null,
  fame: null,
  boat: null,
  rod: null,
  location_kind: null,
  location_id: null,
  visited: null,
  restricted: null,
  save_version: null,
  last_action_at: null,
  last_session_at: null,
  total_session_sec: 0,
});

export default function ChatReportsSection({ onCompose }: {
  onCompose?: (userId: string) => void;
}) {
  const { access } = useAdminAuth();
  const granted = access === 'granted';
  const reportsQuery = useAdminQuery(adminKeys.chatReports, readAdminChatReports, granted);
  const usersQuery = useAdminQuery(adminKeys.users, readAdminUsers, granted);
  const actions = useAdminUserActions();

  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { confirm, dialogs } = useDialogs();

  const reports = reportsQuery.data ?? NO_REPORTS;
  const users = usersQuery.data ?? NO_USERS;
  const loading = reportsQuery.loading || usersQuery.loading;
  const error = reportsQuery.error ?? usersQuery.error;
  const refresh = () => {
    reportsQuery.refresh();
    usersQuery.refresh();
  };

  const identityOf = adminIdentityLookup(users);
  const userByUid = new Map(users.map(u => [u.user_id.toLowerCase(), u]));
  const targetUserOf = (uid: string) => userByUid.get(uid.toLowerCase()) ?? null;

  const toggleRestrict = async (target: AdminUserRow) => {
    const ok = await confirm({
      layer: 'app',
      ...restrictConfirmSpec(target, target.restricted === true),
    });
    if (!ok) return;
    setBusyUid(target.user_id);
    setActionError(null);
    try {
      await actions.restrict(target.user_id, target.restricted !== true);
    } catch (e) {
      setActionError(String((e as { message?: unknown }).message ?? e));
    } finally {
      setBusyUid(null);
    }
  };

  const detailUser = selectedUid
    ? (targetUserOf(selectedUid) ?? fallbackUserRow(selectedUid))
    : null;

  return (
    <>
      <TabState loading={loading && granted} error={error} onRetry={refresh} />
      {actionError && <Note tone="warn" className="my-0">{actionError}</Note>}
      {!granted && <Note size="xs" className="my-0">운영 DB에 연결하면 채워져요.</Note>}

      <AdminCard
        title={`채팅 신고 (${reports.length})`}
        badge={reports.length > 0 ? <Badge tone="danger" size="xs">{reports.length}건</Badge> : undefined}
      >
        <AdminTableWrap scroll>
          <DataTable>
            <thead>
              <tr>
                <th>시각</th>
                <th>신고한 사람</th>
                <th>보낸 사람</th>
                <th>대화</th>
                <th>조치</th>
              </tr>
            </thead>
            <tbody>
              {reports.map(r => {
                const target = targetUserOf(r.target_id);
                const restricted = target?.restricted === true;
                const canRestrict = target !== null && target.restricted !== null;
                const busy = busyUid === r.target_id;
                const baseTarget = identityOf(r.target_id);
                const targetIdentity = r.opHandle && !baseTarget.opHandle
                  ? { ...baseTarget, opHandle: r.opHandle }
                  : baseTarget;
                return (
                  <tr key={r.id}>
                    <td className="text-2xs text-text-dim whitespace-nowrap align-top">{fmtDT(r.created_at)}</td>
                    <td className="align-top">
                      {r.user_id
                        ? <UserIdentity user={identityOf(r.user_id)} />
                        : <span className="text-2xs text-text-dim">비공개</span>}
                    </td>
                    <td className="align-top">
                      <div className="flex flex-col gap-1">
                        <UserIdentity user={targetIdentity} />
                        {restricted && <Badge tone="danger" size="xs">제재됨</Badge>}
                      </div>
                    </td>
                    <td className="text-xs select-text">
                      {r.lines.map(l => (
                        <div key={l.id} className={cx('whitespace-pre-wrap', l.id === r.message_id ? 'text-danger' : 'text-text-dim')}>
                          <span className="text-accent">{l.nick}: </span>{l.text}
                        </div>
                      ))}
                    </td>
                    <td className="align-top whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <Button size="xs" variant={restricted ? 'ghost' : 'danger'}
                                disabled={!granted || busy || !canRestrict}
                                onClick={() => target && void toggleRestrict(target)}>
                          {restricted ? '제재 해제' : '제재'}
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => setSelectedUid(r.target_id)}>
                          상세 보기
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {reports.length === 0 && (
                <tr><td colSpan={5} className="text-text-dim text-center py-3">신고가 없어요.</td></tr>
              )}
            </tbody>
          </DataTable>
        </AdminTableWrap>
      </AdminCard>

      {detailUser && (
        <Suspense fallback={null}>
          <UserDetail key={detailUser.user_id} user={detailUser}
                      onClose={() => setSelectedUid(null)} onCompose={onCompose} />
        </Suspense>
      )}
      {dialogs}
    </>
  );
}

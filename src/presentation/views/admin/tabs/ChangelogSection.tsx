// 변경 기록 칸 — 체인지로그의 public과 admin 항목을 최신 버전부터 버전별로 보인다. 읽기 전용이다.
import { useState } from 'react';
import Badge from '../../../ui/Badge';
import CheckToggle from '../../../ui/CheckToggle';
import EmptyState from '../../../ui/EmptyState';
import Note from '../../../ui/Note';
import NoteTag from '../../../ui/NoteTag';
import { cx } from '../../../ui/cx';
import { SCROLL_Y_ROWS } from '../../../ui/scrollArea';
import Subheading from '../../../ui/Subheading';
import { groupChangelog } from '../../../../features/admin/model/changelog';
import { readAdminChangelog } from '../../../../features/admin/service/queries';
import { adminKeys } from '../../../../features/admin/service/queryKeys';
import { useAdminQuery } from '../../../../features/admin/service/useAdminQuery';
import { useAdminAuth } from '../../../../features/admin/service/accessContext';
import { AdminCard, TabState } from '../layout';

export default function ChangelogSection() {
  const { access, role } = useAdminAuth();
  const granted = access === 'granted';
  const { data, loading, error, refresh } = useAdminQuery(adminKeys.changelog, readAdminChangelog, granted);
  const [showWithdrawn, setShowWithdrawn] = useState(false);

  const rows = data ?? [];
  const withdrawnCount = rows.filter(r => r.withdrawnAt !== null).length;
  const groups = groupChangelog(rows, showWithdrawn);

  return (
    <AdminCard
      title="변경 기록"
      actions={<CheckToggle checked={showWithdrawn} onChange={setShowWithdrawn} label={`철회된 항목 보기 (${withdrawnCount}개)`} />}
    >
      <div className="flex flex-col gap-3">
        <Note size="2xs" className="my-0">
          {role === 'maintainer'
            ? '운영자 세션에서는 플레이어에게도 보이는 공개(public) 변경 기록만 보여줘요.'
            : 'public은 플레이어에게도 보이는 변경이며 admin은 관리자만 보는 변경이에요.'}
        </Note>
        <TabState loading={loading && granted} error={error} onRetry={refresh} />
        {!granted && <Note className="my-0">운영 DB에 연결하거나 admins에 등록하면 채워져요.</Note>}
        <div className={`${SCROLL_Y_ROWS} max-h-[560px] flex flex-col gap-3`}>
          {groups.map(g => (
            <section key={g.version} aria-label={`v${g.version}`}>
              <Subheading className="flex items-baseline gap-2">
                <span className="pf-accent text-gold">v{g.version}</span>
                <span className="text-2xs">{g.date}</span>
              </Subheading>
              <ul className="list-none flex flex-col gap-1">
                {g.entries.map(e => (
                  <li key={e.id} className={cx('flex items-start gap-2 text-xs leading-[1.6]', e.withdrawnAt !== null && 'opacity-60')}>
                    <Badge>{e.tier}</Badge>
                    <NoteTag tag={e.tag} className="shrink-0 mt-[0.15em]" />
                    <span className="select-text">{e.text}</span>
                    {e.withdrawnAt !== null && <Badge>철회</Badge>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {granted && !loading && !error && groups.length === 0 && (
            <EmptyState message="변경 기록이 없어요." />
          )}
        </div>
      </div>
    </AdminCard>
  );
}

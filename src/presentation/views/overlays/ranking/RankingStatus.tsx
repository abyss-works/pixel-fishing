import Button from '../../../ui/Button';
import EmptyState from '../../../ui/EmptyState';
import Skeleton from '../../../ui/Skeleton';

// 랭킹 조회 상태 안내 — 로컬 모드·불러오는 중·실패·기록 없음. 정상이면 아무것도 그리지 않는다.
export default function RankingStatus({ loading, failed, offline, empty, onRetry }: {
  loading: boolean; failed: boolean; offline: boolean; empty: boolean; onRetry?: () => void;
}) {
  if (offline) return <EmptyState framed={false} className="py-4" glyph="crown" message="랭킹은 연결된 상태에서만 볼 수 있어요." />;
  if (loading) {
    return (
      <div role="status" aria-label="불러오는 중" className="flex w-full flex-col gap-2 py-2">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-4/5" />
        <Skeleton className="h-3.5 w-3/5" />
      </div>
    );
  }
  if (failed) {
    return (
      <EmptyState
        framed={false}
        className="py-4"
        glyph="warn"
        iconTone="danger"
        message={<>랭킹을 열지 못했어요.<br />잠시 뒤 다시 시도해 주세요.</>}
        action={onRetry && <Button size="sm" onClick={onRetry}>다시 시도</Button>}
      />
    );
  }
  if (empty) return <EmptyState framed={false} className="py-4" glyph="crown" message="아직 기록이 없어요." />;
  return null;
}

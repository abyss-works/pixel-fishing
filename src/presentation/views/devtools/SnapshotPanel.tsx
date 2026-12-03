import { useState } from 'react';
import type { GameState } from '../../../game/rules/logic';
import type { DevBountySnapshot } from '../../../game/rules/debug';
import type { DevSnapshotEntry } from '../../../features/devtools/model/snapshots';
import { useDevSnapshots } from '../../../features/devtools/service/useDevSnapshots';
import Badge from '../../ui/Badge';
import TextInput from '../../ui/TextInput';
import { DevChipButton, DevChipRow, DevSection } from './DevSection';

// 원클릭 테스트 스냅샷: 현재 상태를 로컬에 백업하고 복원 명령으로 되돌린다.
export default function SnapshotPanel({ game, busy, onRestore, onSaved, onCaptureBounty }: {
  game: GameState;
  busy: boolean;
  onRestore: (entry: DevSnapshotEntry) => void;
  onSaved: (entry: DevSnapshotEntry) => void;
  onCaptureBounty?: () => Promise<DevBountySnapshot | undefined>;
}) {
  const { snapshots, save, attachBounty, remove } = useDevSnapshots();
  const [label, setLabel] = useState('');

  const handleSave = () => {
    const entry = save(game, label);
    setLabel('');
    onSaved(entry);
    if (onCaptureBounty) {
      void onCaptureBounty().then(bounty => {
        if (bounty) attachBounty(entry.id, bounty);
      }).catch(() => { /* 수배 DB 조회 실패 시 상태 스냅샷만 유지 */ });
    }
  };

  return (
    <DevSection
      title="원클릭 테스트 스냅샷"
      right={<Badge tone={snapshots.length > 0 ? 'accent' : 'dim'} size="xs">{snapshots.length} / 5개</Badge>}
      hint="테스트 전 현재 계정을 저장해 두면 도감, 가방, 토벌 기록, 업적 카운터까지 한 번에 되돌릴 수 있습니다."
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <TextInput
          compact="sm"
          className="flex-1 min-w-36"
          value={label}
          placeholder="스냅샷 이름 (선택)"
          aria-label="스냅샷 이름"
          onChange={e => setLabel(e.target.value)}
        />
        <DevChipButton disabled={busy} onClick={handleSave}>
          현재 상태 저장
        </DevChipButton>
      </div>

      {snapshots.length === 0 ? (
        <p className="text-2xs text-text-dim">저장된 스냅샷이 없습니다.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {snapshots.map(entry => (
            <div
              key={entry.id}
              className="bg-bg border border-line-dim px-2.5 py-2 flex flex-col gap-1"
            >
              <div className="flex items-center justify-between gap-2">
                <b className="text-xs text-gold truncate">{entry.label}</b>
                <span className="text-2xs text-text-dim shrink-0 pf-accent">
                  {entry.savedAt.slice(5, 16).replace('T', ' ')}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-2xs text-text-dim min-w-0 flex-1">{entry.summary}</span>
                <DevChipRow className="shrink-0">
                  <DevChipButton disabled={busy} onClick={() => onRestore(entry)}>
                    복원
                  </DevChipButton>
                  <DevChipButton variant="ghost" disabled={busy} onClick={() => remove(entry.id)}>
                    삭제
                  </DevChipButton>
                </DevChipRow>
              </div>
            </div>
          ))}
        </div>
      )}
    </DevSection>
  );
}

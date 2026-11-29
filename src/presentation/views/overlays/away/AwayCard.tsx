import type { AwaySummary } from '../../../../game/rules/away';
import Button from '../../../ui/Button';
import CloseButton from '../../../ui/CloseButton';
import { fmtMinutes, fmtNum } from '../../../ui/format';
import HudPanel from '../../../ui/hud/HudPanel';
import HudRows from '../../../ui/hud/HudRows';
import { STACK_OMIT_CLASS } from '../../../ui/hud/stackTier';
import ProgressCount from '../../../ui/ProgressCount';
import Tip, { TipBullets, TipList } from '../../../ui/Tip';
import { useOmitted } from '../../../ui/useOmitted';
import { awayDuration, bagFullText } from './awayText';

// 방치 결과 알림 카드 — 돌아오면 HUD 오른쪽 열(알림 칸)에 뜨는 골드 테두리 노치 패널. 비운 시간을 크게,
// 잡은 물고기·명성·새 도감을 목록(이름 왼쪽, 값 오른쪽)으로, 가방이 찼으면 주황 한 줄을 보인다.
// 오른쪽 위 X로 닫고, 자세히는 결과 창을 연다.
// 새 도감 줄, 가방 안내 줄, 흔적 줄은 렌더링 역할이 생략이다. 쌓기 단계(stackTier)에서는 숨기고 카드에 마우스를 올리거나 포커스하면 툴팁으로 보인다.
const TRACE_NOTES = ['흔적이 남아 있어요.', '바다로 나가 흔적 카드의 추적을 눌러 보세요.'];

export default function AwayCard({ report, trace = null, onClose, onDetail }: {
  report: AwaySummary;
  /** 거점에 남은 흔적의 남은 시간 — 없으면 흔적 줄을 두지 않는다 */
  trace?: { leftMins: number } | null;
  onClose: () => void;
  onDetail: () => void;
}) {
  const bag = bagFullText(report);
  const { ref: dexRef, isOmitted } = useOmitted<HTMLLIElement>();
  const dex = fmtNum(report.newFish.length);
  const traceTime = trace ? fmtMinutes(trace.leftMins) : '';
  return (
    <Tip wraps plain onlyIf={isOmitted} className="block w-full"
         text={(
           <>
             <TipList rows={[{ label: '새 도감', value: dex }, ...(trace ? [{ label: '흔적 남은 시간', value: traceTime }] : [])]} note={bag ?? undefined} />
             {trace && <TipBullets items={TRACE_NOTES} />}
           </>
         )}>
      <HudPanel tone="gold" className="relative w-full flex flex-col gap-1.5 px-2.5 py-2 text-xs"
                role="status" aria-label="자리를 비운 사이">
        <CloseButton onClose={onClose} />
        <span className="text-text-dim">자리를 비운 사이</span>
        <span className="pf-accent text-gold text-lg leading-none">{awayDuration(report.awayMs)}</span>
        <HudRows rows={[
          { key: 'catches', label: '잡은 물고기', value: <ProgressCount value={report.catches} /> },
          { key: 'fame', label: '명성', value: <ProgressCount value={`+${fmtNum(report.fame)}`} /> },
          { key: 'dex', label: '새 도감', value: <ProgressCount value={dex} />, omittable: true, omitRef: dexRef },
          ...(trace ? [{ key: 'trace', label: <Tip text={<TipBullets items={TRACE_NOTES} />}>흔적 남은 시간</Tip>, value: <ProgressCount value={traceTime} />, omittable: true }] : []),
        ]} />
        {bag && <span data-omittable className={`text-orange ${STACK_OMIT_CLASS}`}>{bag}</span>}
        <Button size="sm" variant="primary" full onClick={onDetail}>자세히</Button>
      </HudPanel>
    </Tip>
  );
}

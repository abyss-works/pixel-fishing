import type { GameState } from '../../../../game/rules/logic';
import { useWhatsNew } from '../../../../features/announcements/service/whatsNew';
import type { WhatsNewStep } from '../../../../features/announcements/model/whatsNew';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import { cx } from '../../../ui/cx';
import Divider from '../../../ui/Divider';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import { SCROLL_Y } from '../../../ui/scrollArea';
import NewsStep from './NewsStep';
import SettingsStep from './SettingsStep';

const STEP_TITLE: Record<WhatsNewStep, string> = { news: '업데이트 소식', settings: '새 설정' };

/** 단계 표시 — 두 단계 이상일 때만. 지금 단계를 골드로, 지난 단계는 본문색, 남은 단계는 보조색 */
function StepTrail({ steps, index }: { steps: readonly WhatsNewStep[]; index: number }) {
  if (steps.length < 2) return null;
  return (
    <ol className="flex items-center gap-1.5 mb-3 text-xs" aria-label="단계">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5">
          {i > 0 && <Divider className="w-4 my-0" />}
          <span className={cx('flex items-center gap-1',
            i === index ? 'text-gold' : i < index ? 'text-text' : 'text-text-dim')}
                aria-current={i === index ? 'step' : undefined}>
            <span aria-hidden="true" className="inline-flex">
              <Badge size="square" pixel inline tone={i === index ? 'gold-plain' : 'dim-plain'}>{i + 1}</Badge>
            </span>
            {STEP_TITLE[s]}
          </span>
        </li>
      ))}
    </ol>
  );
}

// 업데이트 소식 창 — 접속 후 세이브가 준비되면 아직 보지 않은 버전의 소식과 새 설정을 차례로 보여 준다.
// 소식은 한 번 보이면 다음 접속에 다시 뜨지 않는다. 고른 설정은 이미 적용돼 있다.
export default function WhatsNewModal({ game, ready }: {
  game: Pick<GameState, 'fame' | 'dex'>;
  /** 세이브가 준비됐는지 — 준비 전의 빈 상태로 "처음 시작"을 판정하지 않게 */
  ready: boolean;
}) {
  const w = useWhatsNew(game, ready);
  if (!w.open || !w.step) return null;
  const last = w.index === w.steps.length - 1;
  const nextStep = w.steps[w.index + 1];
  const multiStep = w.steps.length > 1;

  return (
    <Modal layer="stage" md height={520} mobileFixed onClose={w.close}>
      <ModalCard
        title={STEP_TITLE[w.step]}
        onClose={w.close}
        fixed
        confirm={multiStep ? (
          <ButtonRow>
            {w.index > 0 && <Button variant="ghost" onClick={w.back}>이전</Button>}
            <Button variant="primary" onClick={w.next}>
              {last ? (w.step === 'settings' ? '완료' : '확인') : `다음: ${STEP_TITLE[nextStep]} 고르기`}
            </Button>
          </ButtonRow>
        ) : undefined}
      >
        <div className={cx('flex flex-col flex-1 min-h-0', SCROLL_Y)}>
          <StepTrail steps={w.steps} index={w.index} />
          {w.step === 'news' && w.news.length > 0 && <NewsStep news={w.news} />}
          {w.step === 'settings' && <SettingsStep prompts={w.prompts} />}
        </div>
      </ModalCard>
    </Modal>
  );
}

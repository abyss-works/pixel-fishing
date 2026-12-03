import type { GameState } from '../../../game/rules/logic';
import type { GameAction } from '../../../game/rules/actions';
import type { DispatchResult, MaybePromise } from '../../../features/gameplay/service/types';
import { settleAction } from '../../../features/gameplay/service/useGame';
import { saveGameCode } from '../../../features/account/service/accountActions';
import { sendNotice } from '../../../features/display/model/toastPolicy';
import { useDialogs } from '../../ui/useDialogs';
import type { Notify } from '../../ui/hud/messageFeed';
import { DevChipButton, DevChipRow, DevSection } from './DevSection';

// 이사 코드: 세이브 문자열을 내보내고 허용된 환경에서 불러온다.
export default function MigrationCode({ game, dispatch, setToast }: {
  game: GameState;
  dispatch: (a: GameAction) => MaybePromise<DispatchResult>;
  setToast: Notify;
}) {
  const { input, notice, dialogs } = useDialogs();

  const exportSave = async () => {
    const code = saveGameCode(game);
    try {
      await navigator.clipboard.writeText(code);
      sendNotice(setToast, {
        kind: 'system.modalConfirmUtility',
        text: '이사 코드를 클립보드에 복사했어요.',
        tone: 'accent',
      });
    } catch {
      void notice({
        layer: 'devtools',
        title: '이사 코드',
        body: '복사가 막혀 있어요. 아래 코드를 복사해서 보관하세요.',
        value: code,
      });
    }
  };

  // 불러오기 시 settleAction으로 감싸 서버 거부나 AppError 예외를 안전하게 처리한다.
  const importSave = async () => {
    const code = await input({
      layer: 'devtools',
      title: '이사 코드 불러오기',
      label: '이사 코드',
      placeholder: '이사 코드를 붙여넣으세요',
      confirmLabel: '불러오기',
    });
    if (!code) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeURIComponent(atob(code.trim())));
    } catch {
      sendNotice(setToast, { kind: 'system.modalRejected', text: '이사 코드가 올바르지 않아요.' });
      return;
    }
    const settled = await settleAction(() => dispatch({ type: 'import', save: parsed }));
    if (settled.ok) {
      sendNotice(setToast, {
        kind: 'system.modalConfirmUtility',
        text: '세이브를 불러왔어요.',
        tone: 'accent',
      });
    } else if (settled.notice) {
      sendNotice(setToast, {
        kind: 'system.modalRejected',
        text: settled.notice,
      });
    }
  };

  return (
    <DevSection
      title="이사 코드"
      hint="관리자 전용 도구입니다. 자동 백업으로 받은 이사 코드를 내보내거나 불러올 수 있습니다."
    >
      <DevChipRow>
        <DevChipButton onClick={() => void exportSave()}>
          이사 코드 내보내기
        </DevChipButton>
        <DevChipButton onClick={() => void importSave()}>
          이사 코드 불러오기
        </DevChipButton>
      </DevChipRow>
      {dialogs}
    </DevSection>
  );
}

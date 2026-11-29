import Button from '../../../ui/Button';
import Modal from '../../../ui/Modal';
import NoticeBody from '../../../ui/NoticeBody';

// 다른 창 접속 안내 — 닫을 수 없는 앱 모달(closable=false). 계속하기를 누르면 이 창이 조작 권한을 되찾는다.
export default function SessionReplacedModal({ onContinue }: { onContinue: () => void }) {
  return (
    <Modal layer="app" title="다른 창에서 게임을 열었어요" onClose={() => {}} closable={false}
           footer={<Button variant="primary" full className="mt-3" onClick={onContinue}>이 창에서 계속하기</Button>}>
      <NoticeBody lead="이 계정으로 다른 창에서 플레이해서 이 창은 더 진행할 수 없어요."
                  aside="방금 한 행동 하나만 저장되지 않았어요.">
        <p>한 계정은 한 번에 한 창에서만 플레이할 수 있어요.<br />계속하기를 누르면 이 창에서 다시 플레이할 수 있는 대신, 다른 창은 조작할 수 없어요.<br />지금까지의 진행은 서버에 저장되어 있어요.</p>
      </NoticeBody>
    </Modal>
  );
}

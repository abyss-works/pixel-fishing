import { useState } from 'react';
import type { TutorialId } from '../../../game/content/tutorials';
import type { GameAction } from '../../../game/rules/actions';
import type { GameState } from '../../../game/rules/logic';
import type { DispatchResult, MaybePromise } from '../../../features/gameplay/service/types';
import type {
  DevAccountInfo,
  DevBlockerPreview,
  DevOverlayTarget,
  DevUiBridge,
} from '../../../features/devtools/model/bridge';
import { DEV_TUTORIALS } from '../../../features/devtools/model/catalogs';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import CheckToggle from '../../ui/CheckToggle';
import Divider from '../../ui/Divider';
import Field from '../../ui/Field';
import Inset from '../../ui/Inset';
import LinkButton from '../../ui/LinkButton';
import Note from '../../ui/Note';
import NumberStepper from '../../ui/NumberStepper';
import PillButton from '../../ui/PillButton';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import TitledCell from '../../ui/TitledCell';
import type { Notify } from '../../ui/hud/messageFeed';
import MigrationCode from './MigrationCode';
import SnapshotPanel from './SnapshotPanel';

export interface TabEventsSystemProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  query: string;
  onAutoCollapse: () => void;
  previewBlocker?: DevBlockerPreview | null;
  onPreviewBlocker?: (modal: DevBlockerPreview | null) => void;
  openOverlay?: (target: DevOverlayTarget, arg?: string) => void;
  bridgeRef?: { current: DevUiBridge | null };
  dispatch?: (action: GameAction) => MaybePromise<DispatchResult>;
  setToast?: Notify;
}

type DevLiveEventKind = 'trio' | 'championship' | 'draw';
type DevChatChannel = 'global' | 'local' | 'guild';

interface IntegrityStatusView {
  stage: number | null;
  pressure: number | null;
  msg: string;
}

const LIVE_EVENT_OPTIONS: readonly { kind: DevLiveEventKind; label: string }[] = [
  { kind: 'trio', label: '삼총사' },
  { kind: 'championship', label: '강태공 선수권 대회' },
  { kind: 'draw', label: '행운왕' },
];

const CHAT_CHANNEL_OPTIONS: readonly { channel: DevChatChannel; label: string }[] = [
  { channel: 'global', label: '전체' },
  { channel: 'local', label: '지역' },
  { channel: 'guild', label: '길드' },
];

const BLOCKER_PREVIEW_OPTIONS: readonly { id: DevBlockerPreview; label: string }[] = [
  { id: 'consent', label: '약관 동의' },
  { id: 'replaced', label: '다중 창' },
  { id: 'update', label: '업데이트' },
  { id: 'rate-limited', label: '요청 과다' },
  { id: 'restricted', label: '이용 제한' },
];

const INTEGRITY_STAGES: readonly (0 | 1 | 2)[] = [0, 1, 2];

function EventsLiveSandboxSection({
  tools,
  eventKind,
  setEventKind,
}: {
  tools: ReturnType<typeof useDevTools>;
  eventKind: DevLiveEventKind;
  setEventKind: (kind: DevLiveEventKind) => void;
}) {
  const currentLabel = LIVE_EVENT_OPTIONS.find(o => o.kind === eventKind)?.label ?? eventKind;

  return (
    <TitledCell title="라이브 이벤트 3종 샌드박스">
      <Inset border="line" className="p-2.5 flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="라이브 이벤트 종류">
          {LIVE_EVENT_OPTIONS.map(opt => (
            <PillButton
              key={opt.kind}
              type="button"
              active={eventKind === opt.kind}
              aria-pressed={eventKind === opt.kind}
              onClick={() => setEventKind(opt.kind)}
            >
              {opt.label}
            </PillButton>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            size="xs"
            variant="primary"
            disabled={tools.busy}
            onClick={() => void tools.runQa(
              { op: 'events.manage', kind: eventKind, action: 'create' },
              `${currentLabel} 테스트 이벤트 개설`,
            )}
          >
            테스트 이벤트 개설
          </Button>
          <Button
            size="xs"
            disabled={tools.busy}
            onClick={() => void tools.runQa(
              { op: 'events.manage', kind: eventKind, action: 'seedAlmost' },
              `${currentLabel} 달성 직전 시딩`,
            )}
          >
            달성 직전 시딩
          </Button>
          <Button
            size="xs"
            disabled={tools.busy}
            onClick={() => void tools.runQa(
              { op: 'events.manage', kind: eventKind, action: 'seedComplete' },
              `${currentLabel} 달성 완료 시딩`,
            )}
          >
            달성 완료 시딩
          </Button>
          <Button
            size="xs"
            disabled={tools.busy}
            onClick={() => void tools.runQa(
              { op: 'events.manage', kind: eventKind, action: 'end' },
              `${currentLabel} 즉시 종료(정산 확인)`,
            )}
          >
            즉시 종료(정산 확인)
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={tools.busy}
            onClick={() => void tools.runQa(
              { op: 'events.manage', kind: eventKind, action: 'clear' },
              `${currentLabel} 테스트 이벤트 정리`,
            )}
          >
            테스트 이벤트 정리
          </Button>
        </div>
      </Inset>
    </TitledCell>
  );
}

function EventsRankingLiveSection({
  tools,
  weeklyFame,
  setWeeklyFame,
  weeklySellGold,
  setWeeklySellGold,
  noticeText,
  setNoticeText,
  chatChannel,
  setChatChannel,
  chatText,
  setChatText,
  chatAsStaff,
  setChatAsStaff,
}: {
  tools: ReturnType<typeof useDevTools>;
  weeklyFame: number;
  setWeeklyFame: (v: number) => void;
  weeklySellGold: number;
  setWeeklySellGold: (v: number) => void;
  noticeText: string;
  setNoticeText: (v: string) => void;
  chatChannel: DevChatChannel;
  setChatChannel: (ch: DevChatChannel) => void;
  chatText: string;
  setChatText: (v: string) => void;
  chatAsStaff: boolean;
  setChatAsStaff: (v: boolean) => void;
}) {
  const channelLabel = CHAT_CHANNEL_OPTIONS.find(c => c.channel === chatChannel)?.label ?? chatChannel;

  return (
    <TitledCell title="주간 랭킹 · 상시 공지 · 채팅 · 운영자 배지">
      <Inset border="line" className="p-2.5 flex flex-col gap-2.5">
        <div className="flex flex-col gap-2">
          <span className="text-xs text-text-dim">주간 랭킹</span>
          <div className="grid grid-cols-2 gap-2">
            <Field label="주간 명성">
              <NumberStepper
                variant="side"
                value={weeklyFame}
                onChange={setWeeklyFame}
                min={0}
                max={99_999_999}
                step={1000}
                ariaLabel="주간 명성"
              />
            </Field>
            <Field label="주간 판매 골드">
              <NumberStepper
                variant="side"
                value={weeklySellGold}
                onChange={setWeeklySellGold}
                min={0}
                max={999_999_999}
                step={10_000}
                ariaLabel="주간 판매 골드"
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'rank.injectWeekly', fame: weeklyFame, sellGold: weeklySellGold },
                `내 주간 기록 주입 (명성 ${weeklyFame} · 판매 ${weeklySellGold})`,
              )}
            >
              내 주간 기록 주입
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'rank.injectWeekly', seedDummies: true },
                '더미 랭커 시딩',
              )}
            >
              더미 랭커 시딩
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">상시 공지</span>
          <TextInput
            compact="sm"
            value={noticeText}
            placeholder="테스트 공지 문구를 입력하세요"
            aria-label="테스트 공지 문구"
            onChange={e => setNoticeText(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'live.notice', mode: 'post', text: noticeText.trim() || 'QA 테스트 상시 공지입니다.' },
                '공지 게시',
              )}
            >
              공지 게시
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'live.notice', mode: 'clear' }, '공지 정리')}
            >
              공지 정리
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-text-dim">채팅 · 포획 연출 · 운영자 배지</span>
            <CheckToggle
              checked={chatAsStaff}
              onChange={setChatAsStaff}
              label="운영자 말머리"
              disabled={tools.busy}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {CHAT_CHANNEL_OPTIONS.map(opt => (
              <PillButton
                key={opt.channel}
                type="button"
                active={chatChannel === opt.channel}
                aria-pressed={chatChannel === opt.channel}
                onClick={() => setChatChannel(opt.channel)}
              >
                {opt.label}
              </PillButton>
            ))}
          </div>

          <TextInput
            compact="sm"
            value={chatText}
            placeholder="테스트 채팅 문구 (비우면 기본 문구 발송)"
            aria-label="테스트 채팅 문구"
            onChange={e => setChatText(e.target.value)}
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                {
                  op: 'live.chat',
                  channel: chatChannel,
                  ...(chatText.trim() ? { text: chatText.trim() } : {}),
                  staff: chatAsStaff,
                },
                `테스트 채팅 발송 (${channelLabel})`,
              )}
            >
              테스트 채팅 발송
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'live.catchFx' }, '타인 포획 연출')}
            >
              타인 포획 연출
            </Button>
            <Divider vertical />
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'live.staffBadge', show: true }, '운영자 배지 켜기')}
            >
              배지 켜기
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'live.staffBadge', show: false }, '운영자 배지 끄기')}
            >
              배지 끄기
            </Button>
          </div>
        </div>
      </Inset>
    </TitledCell>
  );
}

function EventsOnboardingIntegritySection({
  game,
  tools,
  tutorialId,
  setTutorialId,
  previewBlocker,
  onSelectBlocker,
  integrityStatus,
  onIntegrityAction,
  onOpenTutorial,
  onOpenWhatsNew,
}: {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  tutorialId: TutorialId;
  setTutorialId: (id: TutorialId) => void;
  previewBlocker?: DevBlockerPreview | null;
  onSelectBlocker: (modal: DevBlockerPreview | null) => void;
  integrityStatus: IntegrityStatusView | null;
  onIntegrityAction: (mode: 'get' | 'set' | 'reset', stage?: 0 | 1 | 2) => void;
  onOpenTutorial: (id: TutorialId) => void;
  onOpenWhatsNew: () => void;
}) {
  const selectedTutorial = DEV_TUTORIALS.find(t => t.id === tutorialId);
  const selectedLabel = selectedTutorial?.label ?? tutorialId;

  return (
    <TitledCell title="온보딩 · 시스템 차단 창 미리보기 · 무결성">
      <Inset border="line" className="p-2.5 flex flex-col gap-2.5">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">튜토리얼 4종 · 업데이트 소식</span>
          <Select
            compact="sm"
            value={tutorialId}
            aria-label="튜토리얼 선택"
            onChange={e => setTutorialId(e.target.value as TutorialId)}
          >
            {DEV_TUTORIALS.map(t => (
              <option key={t.id} value={t.id}>
                {t.label} ({game.tutorials.includes(t.id) ? '시청 완료' : '미시청'})
              </option>
            ))}
          </Select>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runCommand(
                'tutorial.set',
                { id: tutorialId, seen: false },
                `튜토리얼 본 기록 초기화 (${selectedLabel})`,
              )}
            >
              본 기록 초기화
            </Button>
            <Button
              size="xs"
              variant="primary"
              disabled={tools.busy}
              onClick={() => onOpenTutorial(tutorialId)}
            >
              해당 튜토리얼 열기
            </Button>
            <Button size="xs" disabled={tools.busy} onClick={onOpenWhatsNew}>
              업데이트 소식 다시 열기
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-text-dim">시스템 차단 창 비파괴 미리보기</span>
            {previewBlocker && (
              <Badge tone="gold" size="xs">
                미리보기 중: {BLOCKER_PREVIEW_OPTIONS.find(b => b.id === previewBlocker)?.label ?? previewBlocker}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BLOCKER_PREVIEW_OPTIONS.map(item => (
              <Button
                key={item.id}
                size="xs"
                variant={previewBlocker === item.id ? 'primary' : 'default'}
                onClick={() => onSelectBlocker(item.id)}
              >
                {item.label}
              </Button>
            ))}
            <Button
              size="xs"
              variant="ghost"
              disabled={!previewBlocker}
              onClick={() => onSelectBlocker(null)}
            >
              미리보기 해제
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">무결성 단계</span>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" disabled={tools.busy} onClick={() => onIntegrityAction('get')}>
              현재 상태 조회
            </Button>
            {INTEGRITY_STAGES.map(stage => (
              <Button
                key={stage}
                size="xs"
                disabled={tools.busy}
                onClick={() => onIntegrityAction('set', stage)}
              >
                {stage}단계
              </Button>
            ))}
            <Button size="xs" variant="ghost" disabled={tools.busy} onClick={() => onIntegrityAction('reset')}>
              초기화
            </Button>
          </div>
          {integrityStatus && (
            <Inset tone="deep" border="line-dim" className="p-2 flex flex-wrap items-center gap-2 text-2xs">
              {integrityStatus.stage !== null && (
                <Badge tone={integrityStatus.stage > 0 ? 'danger' : 'accent'} size="xs">
                  {integrityStatus.stage}단계
                </Badge>
              )}
              {integrityStatus.pressure !== null && (
                <span className="text-text-dim">압력: <b className="text-text">{integrityStatus.pressure}</b></span>
              )}
              <span className="text-text-dim">{integrityStatus.msg}</span>
            </Inset>
          )}
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">약관 동의 초기화</span>
          <div>
            <Button
              size="xs"
              variant="danger"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'consent.reset' }, '약관 동의 기록 삭제')}
            >
              약관 동의 기록 삭제
            </Button>
          </div>
        </div>
      </Inset>
    </TitledCell>
  );
}

function EventsAccountSystemSection({
  game,
  tools,
  accountInfo,
  dispatch,
  setToast,
}: {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  dispatch: (action: GameAction) => MaybePromise<DispatchResult>;
  setToast: Notify;
}) {
  return (
    <TitledCell title="계정 · 스냅샷 · 이사 코드 · 대시보드">
      <Inset border="line" className="p-2.5 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <Badge tone={accountInfo.isGuest ? 'gold' : 'accent'} size="xs">
              {accountInfo.isGuest ? '게스트' : '정식 계정'}
            </Badge>
            <span className="text-text-dim truncate">
              {accountInfo.email ?? accountInfo.uid ?? '세션 정보 없음'}
            </span>
          </div>
          <LinkButton
            href="/admin/#/admin/overview"
            aria-label="대시보드 열기"
            variant="ghost"
            className="text-xs px-2 py-1"
          >
            대시보드 열기
          </LinkButton>
        </div>

        <Note size="2xs" className="my-0">
          현재 계정 완전 초기화는 세이브·도감·길드·우편·운세·방치 큐를 함께 초기 상태로 되돌린다.
        </Note>

        <div className="flex flex-col gap-1.5">
          <Button
            size="sm"
            full
            variant="primary"
            disabled={tools.busy}
            onClick={() => void tools.promoteTestAccount()}
          >
            테스트 정식 계정 승격(약관 자동 동의)
          </Button>
          <Button
            size="sm"
            full
            variant="danger"
            disabled={tools.busy}
            onClick={() => void tools.resetDevAccount()}
          >
            현재 계정 완전 초기화
          </Button>
          <Button
            size="sm"
            full
            variant="ghost"
            disabled={tools.busy}
            onClick={() => void tools.startNewGuest()}
          >
            새 게스트 시작
          </Button>
        </div>

        <Divider className="my-0.5" />

        <SnapshotPanel
          game={game}
          busy={tools.busy}
          onCaptureBounty={tools.captureBounty}
          onSaved={entry => tools.pushLog(true, `스냅샷 저장 (${entry.label})`)}
          onRestore={entry => void tools.runCommand(
            'snapshot.restore',
            entry.bounty ? { snapshot: entry.state, bounty: entry.bounty } : { snapshot: entry.state },
            `스냅샷 복원 (${entry.label})`,
          )}
        />

        <MigrationCode game={game} dispatch={dispatch} setToast={setToast} />
      </Inset>
    </TitledCell>
  );
}

/** 8구역: 이벤트와 시스템 QA 스튜디오 탭 */
export default function TabEventsSystem({
  game,
  tools,
  accountInfo,
  query,
  onAutoCollapse,
  previewBlocker,
  onPreviewBlocker,
  openOverlay,
  bridgeRef,
  dispatch,
  setToast,
}: TabEventsSystemProps) {
  const [eventKind, setEventKind] = useState<DevLiveEventKind>('trio');
  const [weeklyFame, setWeeklyFame] = useState<number>(5000);
  const [weeklySellGold, setWeeklySellGold] = useState<number>(50_000);
  const [noticeText, setNoticeText] = useState<string>('');
  const [chatChannel, setChatChannel] = useState<DevChatChannel>('global');
  const [chatText, setChatText] = useState<string>('');
  const [chatAsStaff, setChatAsStaff] = useState<boolean>(false);
  const [tutorialId, setTutorialId] = useState<TutorialId>(DEV_TUTORIALS[0]?.id ?? 'village');
  const [integrityStatus, setIntegrityStatus] = useState<IntegrityStatusView | null>(null);

  const q = query.trim().toLowerCase();
  const matches = (keywords: string) => !q || keywords.toLowerCase().includes(q);

  const showEvents = matches(
    '라이브 이벤트 삼총사 강태공 선수권 대회 행운왕 개설 시딩 달성 종료 정산 정리 event trio championship draw',
  );
  const showRankingLive = matches(
    '주간 랭킹 명성 판매 골드 더미 랭커 상시 공지 게시 채팅 발송 포획 연출 운영자 배지 rank notice chat catch staff',
  );
  const showOnboardingIntegrity = matches(
    '온보딩 튜토리얼 업데이트 소식 시스템 차단 창 모달 미리보기 약관 동의 다중 창 요청 과다 이용 제한 무결성 단계 초기화 tutorial whatsnew blocker consent integrity',
  );
  const showAccountSystem = matches(
    '계정 정식 승격 완전 초기화 게스트 스냅샷 백업 복원 이사 코드 내보내기 불러오기 대시보드 관리자 account snapshot migration admin',
  );

  const triggerOverlay = (target: DevOverlayTarget, arg?: string) => {
    if (openOverlay) {
      openOverlay(target, arg);
    } else if (bridgeRef?.current) {
      bridgeRef.current.openOverlay(target, arg);
    } else {
      tools.pushLog(false, `오버레이 열기 실패 (${target}) — 화면 브리지 미연결`);
      return;
    }
    onAutoCollapse();
  };

  const handleOpenTutorial = async (id: TutorialId) => {
    if (game.tutorials.includes(id)) {
      const label = DEV_TUTORIALS.find(t => t.id === id)?.label ?? id;
      const ok = await tools.runCommand(
        'tutorial.set',
        { id, seen: false },
        `튜토리얼 본 기록 초기화 (${label})`,
      );
      if (!ok) return;
    }
    triggerOverlay('tutorial', id);
  };

  const handleSelectBlocker = (modal: DevBlockerPreview | null) => {
    if (!onPreviewBlocker) {
      tools.pushLog(false, '차단 모달 미리보기 콜백 미연결');
      return;
    }
    onPreviewBlocker(modal);
    tools.pushLog(true, modal ? `차단 창 미리보기 (${modal})` : '차단 창 미리보기 해제');
  };

  const handleIntegrityAction = (mode: 'get' | 'set' | 'reset', stage?: 0 | 1 | 2) => {
    const label = mode === 'get'
      ? '무결성 현재 상태 조회'
      : mode === 'reset'
        ? '무결성 초기화'
        : `무결성 ${stage}단계 설정`;
    void tools.runQa({ op: 'integrity.action', mode, ...(stage !== undefined ? { stage } : {}) }, label).then(res => {
      if (res.ok) {
        const data = res.data ?? {};
        const nextStage = typeof data.stage === 'number' ? data.stage : stage ?? null;
        const nextPressure = typeof data.pressure === 'number' ? data.pressure : null;
        setIntegrityStatus({ stage: nextStage, pressure: nextPressure, msg: res.msg });
      }
    });
  };

  const effectiveDispatch: (action: GameAction) => MaybePromise<DispatchResult> =
    dispatch ?? (() => {
      tools.pushLog(false, '이사 코드 불러오기 실패 — dispatch 미연결');
      return { status: 'rejected', error: 'debug-forbidden' };
    });

  const effectiveSetToast: Notify =
    setToast ?? ((text, tone) => {
      tools.pushLog(tone !== 'warn', text);
    });

  return (
    <div className="flex flex-col gap-3">
      {showEvents && (
        <EventsLiveSandboxSection
          tools={tools}
          eventKind={eventKind}
          setEventKind={setEventKind}
        />
      )}

      {showRankingLive && (
        <EventsRankingLiveSection
          tools={tools}
          weeklyFame={weeklyFame}
          setWeeklyFame={setWeeklyFame}
          weeklySellGold={weeklySellGold}
          setWeeklySellGold={setWeeklySellGold}
          noticeText={noticeText}
          setNoticeText={setNoticeText}
          chatChannel={chatChannel}
          setChatChannel={setChatChannel}
          chatText={chatText}
          setChatText={setChatText}
          chatAsStaff={chatAsStaff}
          setChatAsStaff={setChatAsStaff}
        />
      )}

      {showOnboardingIntegrity && (
        <EventsOnboardingIntegritySection
          game={game}
          tools={tools}
          tutorialId={tutorialId}
          setTutorialId={setTutorialId}
          previewBlocker={previewBlocker}
          onSelectBlocker={handleSelectBlocker}
          integrityStatus={integrityStatus}
          onIntegrityAction={handleIntegrityAction}
          onOpenTutorial={id => void handleOpenTutorial(id)}
          onOpenWhatsNew={() => triggerOverlay('whatsNew')}
        />
      )}

      {showAccountSystem && (
        <EventsAccountSystemSection
          game={game}
          tools={tools}
          accountInfo={accountInfo}
          dispatch={effectiveDispatch}
          setToast={effectiveSetToast}
        />
      )}

      {!showEvents && !showRankingLive && !showOnboardingIntegrity && !showAccountSystem && (
        <Note size="xs" className="my-0">검색 조건에 맞는 이벤트·시스템 항목이 없다.</Note>
      )}
    </div>
  );
}

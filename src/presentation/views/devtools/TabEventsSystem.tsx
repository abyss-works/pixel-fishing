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
import { cx } from '../../ui/cx';
import CheckToggle from '../../ui/CheckToggle';
import Field from '../../ui/Field';
import LinkButton from '../../ui/LinkButton';
import NumberStepper from '../../ui/NumberStepper';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import ToggleChip from '../../ui/ToggleChip';
import type { Notify } from '../../ui/hud/messageFeed';
import {
  DEV_BTN_CLS,
  DevChipButton,
  DevChipRow,
  DevLabel,
  DevSection,
  DevSubBlock,
  matchesDevQuery,
} from './DevSection';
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
  docked?: boolean;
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

/** 8구역: 이벤트와 시스템 */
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
  docked = false,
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

  const showEvents = matchesDevQuery(
    query,
    '라이브 이벤트 3종 삼총사 강태공 선수권 대회 행운왕 개설 달성 직전 완료 공동 1위 동점 즉시 종료 정산 정리 event trio championship draw seedTie',
  );
  const showRanking = matchesDevQuery(
    query,
    '주간 랭킹 명성 판매 골드 기록 주입 더미 랭커 시딩 rank',
  );
  const showNotice = matchesDevQuery(query, '상시 공지 게시 정리 배너 notice');
  const showLiveFx = matchesDevQuery(
    query,
    '실시간 연출 채팅 발송 타인 포획 운영진 운영자 배지 말머리 전체 지역 길드 chat catch staff',
  );
  const showOnboarding = matchesDevQuery(
    query,
    '온보딩 튜토리얼 4종 업데이트 소식 시스템 차단 창 미리보기 약관 동의 다중 창 요청 과다 이용 제한 무결성 단계 조회 초기화 tutorial whatsnew blocker integrity',
  );
  const showAccount = matchesDevQuery(
    query,
    '계정 정식 승격 약관 동의 삭제 즉시 동의 완전 초기화 새 게스트 시작 대시보드 관리자 account consent admin',
  );
  const showSnapshot = matchesDevQuery(query, '스냅샷 백업 복원 저장 5개 snapshot');
  const showMigration = matchesDevQuery(query, '이사 코드 내보내기 불러오기 세이브 migration');

  const currentEventLabel = LIVE_EVENT_OPTIONS.find(o => o.kind === eventKind)?.label ?? eventKind;
  const channelLabel = CHAT_CHANNEL_OPTIONS.find(c => c.channel === chatChannel)?.label ?? chatChannel;
  const selectedTutorialLabel = DEV_TUTORIALS.find(t => t.id === tutorialId)?.label ?? tutorialId;

  const triggerOverlay = (target: DevOverlayTarget, arg?: string) => {
    if (openOverlay) {
      openOverlay(target, arg);
    } else if (bridgeRef?.current) {
      bridgeRef.current.openOverlay(target, arg);
    } else {
      tools.pushLog(false, `오버레이를 열 수 없습니다 (${target})`);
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

  const handleToggleBlocker = (modal: DevBlockerPreview | null) => {
    if (!onPreviewBlocker) {
      tools.pushLog(false, '차단 창 미리보기 콜백이 연결되어 있지 않습니다.');
      return;
    }
    const next = modal !== null && previewBlocker === modal ? null : modal;
    onPreviewBlocker(next);
    tools.pushLog(true, next ? `차단 창 미리보기 (${next})` : '차단 창 미리보기 해제');
  };

  const handleIntegrityAction = (mode: 'get' | 'set' | 'reset', stage?: 0 | 1 | 2) => {
    const label = mode === 'get'
      ? '무결성 상태 조회'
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
      tools.pushLog(false, '이사 코드를 불러올 수 없습니다 (dispatch 미연결)');
      return { status: 'rejected', error: 'debug-forbidden' };
    });

  const effectiveSetToast: Notify =
    setToast ?? ((text, tone) => {
      tools.pushLog(tone !== 'warn', text);
    });

  const hasAnySection =
    showEvents || showRanking || showNotice || showLiveFx
    || showOnboarding || showAccount || showSnapshot || showMigration;

  return (
    <div className="flex flex-col gap-3">
      {showEvents && (
        <DevSection
          title="라이브 이벤트 3종 샌드박스"
          hint="이벤트를 선택한 뒤 개설, 진행 시딩, 종료 정산까지 한 줄에서 제어할 수 있습니다."
        >
          <DevChipRow role="group" aria-label="라이브 이벤트 종류">
            {LIVE_EVENT_OPTIONS.map(opt => (
              <ToggleChip
                key={opt.kind}
                size="sm"
                variant="choice"
                pressed={eventKind === opt.kind}
                emphasis={eventKind === opt.kind}
                onClick={() => setEventKind(opt.kind)}
              >
                {opt.label}
              </ToggleChip>
            ))}
          </DevChipRow>

          <DevChipRow>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'events.manage', kind: eventKind, action: 'create' },
                `${currentEventLabel} 개설`,
              )}
            >
              개설
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'events.manage', kind: eventKind, action: 'seedAlmost' },
                `${currentEventLabel} 달성 직전`,
              )}
            >
              달성 직전
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'events.manage', kind: eventKind, action: 'seedComplete' },
                `${currentEventLabel} 달성 완료`,
              )}
            >
              달성 완료
            </DevChipButton>
            {eventKind === 'draw' && (
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runQa(
                  { op: 'events.manage', kind: 'draw', action: 'seedTie' },
                  `${currentEventLabel} 공동 1위 동점`,
                )}
              >
                공동 1위 동점
              </DevChipButton>
            )}
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'events.manage', kind: eventKind, action: 'end' },
                `${currentEventLabel} 즉시 종료`,
              )}
            >
              즉시 종료
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'events.manage', kind: eventKind, action: 'clear' },
                `${currentEventLabel} 정리`,
              )}
            >
              정리
            </DevChipButton>
          </DevChipRow>
        </DevSection>
      )}

      {showRanking && (
        <DevSection title="주간 랭킹">
          <div className={cx('grid gap-2', docked ? 'grid-cols-1' : 'grid-cols-2 mobile:grid-cols-1')}>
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
          <DevChipRow>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'rank.injectWeekly', fame: weeklyFame, sellGold: weeklySellGold },
                `주간 기록 주입 (명성 ${weeklyFame}, 판매 ${weeklySellGold})`,
              )}
            >
              내 주간 기록 주입
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'rank.injectWeekly', seedDummies: true },
                '더미 랭커 시딩',
              )}
            >
              더미 랭커 시딩
            </DevChipButton>
          </DevChipRow>
        </DevSection>
      )}

      {showNotice && (
        <DevSection title="상시 공지">
          <div className="flex flex-wrap items-center gap-1.5">
            <TextInput
              compact="sm"
              className="flex-1 min-w-40"
              value={noticeText}
              placeholder="테스트 공지 문구를 입력해 주세요"
              aria-label="테스트 공지 문구"
              onChange={e => setNoticeText(e.target.value)}
            />
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'live.notice', mode: 'post', text: noticeText.trim() || 'QA 테스트 상시 공지입니다.' },
                '상시 공지 게시',
              )}
            >
              공지 게시
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'live.notice', mode: 'clear' }, '상시 공지 정리')}
            >
              공지 정리
            </DevChipButton>
          </div>
        </DevSection>
      )}

      {showLiveFx && (
        <DevSection
          title="실시간 연출과 운영진 배지"
          right={
            <CheckToggle
              checked={chatAsStaff}
              onChange={setChatAsStaff}
              label="운영자 말머리"
              disabled={tools.busy}
            />
          }
        >
          <DevChipRow>
            <DevLabel>채널</DevLabel>
            {CHAT_CHANNEL_OPTIONS.map(opt => (
              <ToggleChip
                key={opt.channel}
                size="sm"
                variant="choice"
                pressed={chatChannel === opt.channel}
                emphasis={chatChannel === opt.channel}
                onClick={() => setChatChannel(opt.channel)}
              >
                {opt.label}
              </ToggleChip>
            ))}
          </DevChipRow>

          <div className="flex flex-wrap items-center gap-1.5">
            <TextInput
              compact="sm"
              className="flex-1 min-w-40"
              value={chatText}
              placeholder="테스트 채팅 문구 (비우면 기본 문구 발송)"
              aria-label="테스트 채팅 문구"
              onChange={e => setChatText(e.target.value)}
            />
            <DevChipButton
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
              채팅 발송
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'live.catchFx' }, '타인 포획 연출')}
            >
              타인 포획 연출
            </DevChipButton>
          </div>

          <DevSubBlock>
            <DevChipRow>
              <DevLabel>운영진 배지</DevLabel>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'live.staffBadge', show: true }, '운영진 배지 켜기')}
              >
                배지 켜기
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'live.staffBadge', show: false }, '운영진 배지 끄기')}
              >
                배지 끄기
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>
        </DevSection>
      )}

      {showOnboarding && (
        <DevSection title="튜토리얼, 차단 창 미리보기, 무결성">
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              compact="sm"
              className="flex-1 min-w-40"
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
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runCommand(
                'tutorial.set',
                { id: tutorialId, seen: false },
                `튜토리얼 본 기록 초기화 (${selectedTutorialLabel})`,
              )}
            >
              기록 초기화
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void handleOpenTutorial(tutorialId)}
            >
              해당 튜토리얼 열기
            </DevChipButton>
            <DevChipButton disabled={tools.busy} onClick={() => triggerOverlay('whatsNew')}>
              업데이트 소식
            </DevChipButton>
          </div>

          <DevSubBlock
            title="시스템 차단 창 미리보기"
            right={
              previewBlocker && (
                <Badge tone="gold" size="xs">
                  미리보기 중: {BLOCKER_PREVIEW_OPTIONS.find(b => b.id === previewBlocker)?.label ?? previewBlocker}
                </Badge>
              )
            }
          >
            <DevChipRow>
              {BLOCKER_PREVIEW_OPTIONS.map(item => (
                <ToggleChip
                  key={item.id}
                  size="sm"
                  variant="choice"
                  pressed={previewBlocker === item.id}
                  emphasis={previewBlocker === item.id}
                  onClick={() => handleToggleBlocker(item.id)}
                >
                  {item.label}
                </ToggleChip>
              ))}
              <DevChipButton
                variant="ghost"
                disabled={!previewBlocker}
                onClick={() => handleToggleBlocker(null)}
              >
                미리보기 해제
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>

          <DevSubBlock title="무결성 단계">
            <DevChipRow>
              <DevChipButton disabled={tools.busy} onClick={() => handleIntegrityAction('get')}>
                상태 조회
              </DevChipButton>
              {INTEGRITY_STAGES.map(stage => (
                <DevChipButton
                  key={stage}
                  disabled={tools.busy}
                  onClick={() => handleIntegrityAction('set', stage)}
                >
                  {stage}단계
                </DevChipButton>
              ))}
              <DevChipButton variant="ghost" disabled={tools.busy} onClick={() => handleIntegrityAction('reset')}>
                초기화
              </DevChipButton>
            </DevChipRow>
            {integrityStatus && (
              <div className="bg-bg border border-line-dim px-2 py-1.5 flex flex-wrap items-center gap-2 text-2xs">
                {integrityStatus.stage !== null && (
                  <Badge tone={integrityStatus.stage > 0 ? 'danger' : 'accent'} size="xs">
                    {integrityStatus.stage}단계
                  </Badge>
                )}
                {integrityStatus.pressure !== null && (
                  <span className="text-text-dim">압력: <b className="text-text">{integrityStatus.pressure}</b></span>
                )}
                <span className="text-text-dim">{integrityStatus.msg}</span>
              </div>
            )}
          </DevSubBlock>
        </DevSection>
      )}

      {showAccount && (
        <DevSection
          title="계정, 약관, 초기화, 대시보드"
          right={
            <LinkButton
              size="xs"
              href="/admin/#/admin/overview"
              aria-label="대시보드 열기"
              variant="ghost"
              className={DEV_BTN_CLS}
            >
              대시보드 열기
            </LinkButton>
          }
          hint="현재 계정 완전 초기화는 세이브, 도감, 길드, 우편, 운세, 방치 큐를 초기 상태로 되돌립니다."
        >
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge tone={accountInfo.isGuest ? 'orange' : 'accent'} size="xs">
              {accountInfo.isGuest ? '게스트' : '정식 계정'}
            </Badge>
            <span className="text-text-dim truncate">
              {accountInfo.email ?? accountInfo.uid ?? '세션 정보 없음'}
            </span>
          </div>

          <DevChipRow>
            <DevChipButton
              variant={accountInfo.isGuest ? 'primary' : 'default'}
              disabled={tools.busy || !accountInfo.isGuest}
              onClick={() => void tools.promoteTestAccount()}
            >
              정식 계정 승격
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'consent.reset' }, '약관 동의 삭제')}
            >
              약관 동의 삭제
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'consent.grant' }, '약관 즉시 동의')}
            >
              약관 즉시 동의
            </DevChipButton>
            <DevChipButton
              variant="danger"
              disabled={tools.busy}
              onClick={() => void tools.resetDevAccount()}
            >
              현재 계정 완전 초기화
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.startNewGuest()}
            >
              새 게스트 시작
            </DevChipButton>
          </DevChipRow>
        </DevSection>
      )}

      {showSnapshot && (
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
      )}

      {showMigration && (
        <MigrationCode game={game} dispatch={effectiveDispatch} setToast={effectiveSetToast} />
      )}

      {!hasAnySection && (
        <p className="py-6 text-center text-xs text-text-dim">
          검색 조건에 맞는 이벤트와 시스템 항목이 없습니다.
        </p>
      )}
    </div>
  );
}

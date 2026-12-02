// 수배판 — 바운티 헌팅의 수주·의뢰 완료·보상 UI (항구 전용, 마을의 집 제외).
// 네임드 도전은 여기서 치르지 않는다 — 바다 위 흔적 카드·조우 창이 맡고, 토벌 뒤 보상만 여기서 받는다.
// 상태 변경은 dispatch(서버 권위)만, 표시용 조회는 useBounty 경유(RLS 본인 읽기)다.
// 성공한 액션은 useGame이 스냅샷을 무효화해 다시 읽는다 — 진행도·오늘 남은 클리어는 서버(DB)가 진실이다.
// 일반 의뢰 탭은 해당 구역 항구 진입 시 도감 조건 없이 즉시 열리고, 네임드 토벌 탭만
// 전설을 뺀 일반·희귀·영웅 도감 조건을 본다. 미충족이면 본문을 흐리게 하고 조건 리스트를 덮는다.
// 창은 탭이 있어 높이가 고정이다. 구역과 오늘 남은 클리어는 어느 탭에서나 의미가 있어 탭 위 고정 정보 줄에 두고,
// 초기화 시각과 클리어 기준은 그 줄의 툴팁이다. 수주를 막는 이유(오프라인, 한도 소진, 다른 구역 수주)는 수주 버튼의 툴팁이다.
import { useEffect, useState } from 'react';
import { useTutorialTrigger } from '../../../../features/tutorial/service/tutorial';
import { REJECT_TEXT } from '../../../../game/rules/logic.js';
import type { GameState } from '../../../../game/rules/logic.js';
import type { Artifact } from '../../../../game/content/artifacts.js';
import type { BountyKind, BountyPort, BountyQuest } from '../../../../game/content/bounties.js';
import { zoneById } from '../../../../game/content/zones.js';
import type { GameAction } from '../../../../game/rules/actions.js';
import { gameDay } from '../../../../features/bounty/service/queryKeys';
import { questLabel, selectBountyPanelData } from '../../../../features/bounty/model/panel';
import { sendNotice } from '../../../../features/display/model/toastPolicy';
import type { SystemEventKind, ToastTone } from '../../../../features/display/model/toastPolicy';
import { levelUpShortToast, selectArtifactLevel } from '../../../../features/inventory/model/artifactLevel';
import { levelUpArtifact } from '../../../../features/inventory/service/levelUpArtifact';
import { useBounty } from '../../../../features/bounty/service/useBounty';
import { ALERT_DENIED_TEXT, ALERT_DENIED_TOAST, PERMISSION_BLOCK_LINES, PERMISSION_LABEL } from '../../../../features/alerts/model/alerts';
import { currentAlertPermission } from '../../../../features/alerts/service/alertSettings';
import { useEncounterAlertSetting } from '../../../../features/bounty/service/encounterAlert';
import type { DispatchResult, MaybePromise } from '../../../../features/gameplay/service/types';
import { when } from '../../../../shared/lib/when';
import BountyCard from './BountyCard';
import { confirmAndAbandonQuest } from './abandonQuest';
import type { ConfirmDialogFn } from './abandonQuest';
import { ClearsLeft } from './boardParts';
import NamedCard from './NamedCard';
import RelicCard from './RelicCard';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import CheckToggle from '../../../ui/CheckToggle';
import { HighlightRarityText } from '../../../ui/fish/RarityTag';
import Gated from '../../../ui/Gated';
import IconButton from '../../../ui/IconButton';
import Inset from '../../../ui/Inset';
import PixelIcon from '../../../ui/PixelIcon';
import SectionTitle from '../../../ui/SectionTitle';
import TabBar from '../../../ui/TabBar';
import Tip, { TipBullets, TipCard } from '../../../ui/Tip';
import ArtifactDetail from '../../game/tabs/bag/ArtifactDetail';
import NamedDetail from '../../game/tabs/dex/NamedDetail';
import { fmtGold, josa } from '../../../ui/format';
import type { Notify } from '../../../ui/hud/messageFeed';
import { SCROLL_Y } from '../../../ui/scrollArea';

type BoardScreen = 'quests' | 'named' | 'relic';

/** 네임드 탭과 유물 탭의 카드 줄 - PC는 가로로 같은 폭, 모바일 레이아웃은 한 열로 쌓아 값 칸이 잘리지 않게 한다 */
const CARD_ROW = 'grid grid-flow-col auto-cols-fr gap-2 flex-1 min-h-0 mobile:grid-flow-row mobile:auto-cols-auto mobile:flex-none';

const OFFLINE_TEXT = '오프라인에서는 의뢰를 수주하거나 마칠 수 없어요.\n서버에 연결된 뒤 다시 해 주세요.';
const FAILED_TEXT = '의뢰를 불러오지 못했어요.\n다시 시도해 주세요.';

/** 고정 정보 줄: 구역, 오늘 남은 클리어(일반 의뢰, 네임드 토벌). 스냅샷이 오기 전에는 값 자리에 -를 둔다 */
function BoardStatus({ zoneName, leftAll, leftNamed, dailyCap, namedDailyCap, onRetry }: {
  zoneName: string; leftAll: number | null; leftNamed: number | null; dailyCap: number; namedDailyCap: number;
  /** 조회 실패일 때만 준다 — 다시 읽기 버튼을 둔다 */
  onRetry?: () => void;
}) {
  return (
    <Inset className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-10 px-3 py-1.5 shrink-0 text-xs">
      <b className="text-sm text-text">{zoneName}</b>
      <ClearsLeft leftAll={leftAll} leftNamed={leftNamed} dailyCap={dailyCap} namedDailyCap={namedDailyCap} />
      {onRetry && (
        <>
          <span className="text-text-dim">의뢰를 불러오지 못했어요.</span>
          <Button size="sm" onClick={onRetry}>다시 시도</Button>
        </>
      )}
    </Inset>
  );
}

/** 라이선스 미달 조건 목록 — 닫힌 네임드 게이트 위에 덮는다 */
function CondList({ conds }: { conds: ReturnType<typeof selectBountyPanelData>['namedConds'] }) {
  return (
    <ul>
      {conds.map(c => (
        <li key={c.key}>
          <PixelIcon glyph="checkOff" size={11} /> <HighlightRarityText text={c.label} />
        </li>
      ))}
    </ul>
  );
}

export default function BountyPanel({ game, port, uid, dispatch, setToast, confirm }: {
  game: GameState;
  port: BountyPort;
  /** 표시 대상 — 일일 의뢰 해시에 쓴다. 없으면 로컬 고정값 (서버 검증은 uid 기준) */
  uid: string | null;
  dispatch: (a: GameAction) => MaybePromise<DispatchResult>;
  setToast: Notify;
  confirm?: ConfirmDialogFn;
}) {
  const { snap, loaded, failed, offline, refresh } = useBounty({ refetchOnMount: 'always' });
  const alertSetting = useEncounterAlertSetting();
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<BoardScreen>('quests');
  const [namedDetail, setNamedDetail] = useState<BountyQuest | null>(null);
  const [relicDetail, setRelicDetail] = useState<Artifact | null>(null);
  // 튜토리얼 트리거 — 일반 의뢰·네임드 토벌 탭을 처음 열었을 때
  useTutorialTrigger('bounty-quests', screen === 'quests');
  useTutorialTrigger('bounty-named', screen === 'named');
  // 도전권 잔여 표시용 시계 — 스냅샷 적재 시점에 함께 찍는다 (액션마다 refresh되므로 충분).
  // 렌더 중 Date.now 호출은 금지라 비동기 콜백에서만 찍는다.
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => { if (loaded) setNowMs(Date.now()); }, [loaded, snap]);
  const run = (action: GameAction, kind: SystemEventKind, done: string, toastText?: string, tone?: ToastTone) => {
    if (busy) return;
    setBusy(true);
    when(dispatch(action), r => {
      setBusy(false);
      if (r.status === 'ok') { sendNotice(setToast, { kind, text: done, toastText, tone }); }
      else if (r.status === 'rejected') sendNotice(setToast, { kind: 'system.modalRejected', text: REJECT_TEXT[r.error] });
    });
  };

  const day = gameDay();
  const data = selectBountyPanelData({ game, port, uid, day, nowMs, snapshot: snap });
  const {
    zone, leftAll, leftNamed, dailyCap, namedDailyCap, offers, progressOf, isAccepted, canAbandon, namedConds,
    basicOpen, namedOpen, canTake, canTakeNamed, notice, namedOffers, relics,
  } = data;

  const abandon = (quest: BountyQuest, hasTicket: boolean) => {
    void confirmAndAbandonQuest({ quest, hasTicket, busy, setBusy, confirm, dispatch, setToast });
  };

  const upgradeRelic = async (artifact: Artifact, nextLevel: number | null) => {
    if (busy) return;
    setBusy(true);
    let outcome;
    try {
      outcome = await levelUpArtifact(dispatch, game, artifact.id);
    } finally {
      setBusy(false);
    }
    if (outcome.ok) {
      sendNotice(setToast, {
        kind: 'artifact.levelUp',
        text: outcome.toast,
        toastText: nextLevel !== null ? levelUpShortToast(artifact, nextLevel) : undefined,
      });
    } else if (outcome.notice) {
      sendNotice(setToast, { kind: 'system.modalRejected', text: outcome.notice });
    }
  };

  /** 수주를 막는 이유 — 오프라인이면 그것, 아니면 갈래의 한도 소진·다른 구역 수주 */
  const reasonOf = (kind: BountyKind): string | null =>
    failed && snap === null ? FAILED_TEXT : offline ? OFFLINE_TEXT : notice[kind];

  const gradeCard = (d: 'easy' | 'normal' | 'hard') => {
    const q = offers[d];
    if (!q) return null;
    const prog = progressOf(q.id);
    return (
      <BountyCard key={q.id} quest={q} progress={prog} accepted={isAccepted(q.id)}
        canAccept={basicOpen && canTake} canAbandon={canAbandon(q.id)} reason={reasonOf('general')} busy={busy}
        onAccept={() => run({ type: 'acceptQuest', questId: q.id, port },
          'bounty.questAccepted',
          `${josa(questLabel(q), '을/를')} 수주했어요. 지금부터 잡는 물고기를 세요.`,
          `${questLabel(q)} 수주`)}
        onDeliver={() => run({ type: 'deliverBounty', questId: q.id },
          'bounty.questDelivered',
          `의뢰를 완료했어요! ${fmtGold(q.reward)}를 받았어요. 잡은 물고기는 가방에 그대로 있어요.`,
          '의뢰 보상 수령 완료!',
          'gold')}
        onAbandon={() => abandon(q, false)} />
    );
  };

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      <BoardStatus zoneName={zoneById(zone)?.shortName ?? zone} leftAll={leftAll} leftNamed={leftNamed}
                   dailyCap={dailyCap} namedDailyCap={namedDailyCap}
                   onRetry={failed && snap === null ? refresh : undefined} />
      <TabBar
        tabs={[
          { key: 'quests' as BoardScreen, label: '일반 의뢰' },
          { key: 'named' as BoardScreen, label: '네임드 토벌' },
          { key: 'relic' as BoardScreen, label: '유물' },
        ]}
        activeKey={screen}
        onSelect={setScreen}
      />
      <div className={`flex flex-col gap-2 flex-1 min-h-0 ${SCROLL_Y}`}>
      {screen === 'quests' ? (
        <>
          <SectionTitle className="flex items-center justify-between gap-2">
            <span>오늘의 의뢰</span>
            <Tip wraps pressOpens text={<TipBullets items={['수주한 뒤에 잡은 물고기부터 세요.', '물고기는 가방에 남아요.']} />}>
              <IconButton type="button" glyph="question" size={12} tone="dim" aria-label="수주 안내" className="p-0.5" />
            </Tip>
          </SectionTitle>
          <div className="grid grid-cols-3 gap-2 items-stretch flex-1 min-h-0 mobile:grid-cols-1">
            {gradeCard('easy')}
            {gradeCard('normal')}
            {gradeCard('hard')}
          </div>
        </>
      ) : screen === 'named' ? (
        <>
        <div className="flex-1 min-h-0 flex flex-col mobile:flex-none">
        <Gated open={namedOpen} overlay={<CondList conds={namedConds} />}>
          <div className={CARD_ROW}>
            {namedOffers.map(({ quest, reward, ticketMins, hasTicket, canAbandon: canAbandonNamed, relic }) => (
              <NamedCard key={quest.id} game={game} quest={quest}
                canAccept={namedOpen && canTakeNamed} canAbandon={canAbandonNamed} reason={reasonOf('named')} busy={busy}
                progress={progressOf(quest.id)} accepted={isAccepted(quest.id)}
                ticketMins={ticketMins}
                materialName={relic?.materialName ?? null}
                onOpenDetail={() => setNamedDetail(quest)}
                onAccept={() => run(
                  { type: 'acceptQuest', questId: quest.id, port },
                  'bounty.questAccepted',
                  `${josa(questLabel(quest), '을/를')} 수주했어요.`,
                  `${questLabel(quest)} 수주`)}
                onDeliver={() => run(
                  { type: 'deliverBounty', questId: quest.id },
                  'bounty.questDelivered',
                  `토벌 보상으로 ${fmtGold(reward.value)}와 교환 재료를 받았어요!`,
                  '토벌 보상 수령 완료!',
                  'gold')}
                onAbandon={() => abandon(quest, hasTicket)} />
            ))}
          </div>
        </Gated>
        </div>
        {/* 조우는 방치 중에도 일어난다 — 다른 화면을 보고 있으면 시스템 알림으로 알린다.
            권한 요청은 이 클릭 안에서 해야 브라우저가 묻는다. 체크가 없을 때도 줄 높이를 비워 둔다 */}
        <div className="h-6 shrink-0 flex items-center gap-2">
          {namedOpen && alertSetting.permission !== 'unsupported' && (
            <>
              <CheckToggle label="조우하면 알림 받기"
                checked={alertSetting.active}
                disabled={alertSetting.permission === 'denied'}
                onChange={on => {
                  if (!on) { alertSetting.disable(); return; }
                  void alertSetting.enable().then(ok => {
                    if (!ok && currentAlertPermission() === 'denied') {
                      sendNotice(setToast, { kind: 'system.modalRejected', text: ALERT_DENIED_TEXT, toastText: ALERT_DENIED_TOAST });
                    }
                  });
                }} />
              {alertSetting.permission === 'denied' && (
                <Tip plain text={(
                  <TipCard title="조우하면 알림 받기" badge={<Badge tone="danger" size="2xs">{PERMISSION_LABEL.denied}</Badge>}
                           status={{ tone: 'warn', lines: PERMISSION_BLOCK_LINES.denied ?? [] }} />
                )}>
                  <Badge tone="danger" size="xs">{PERMISSION_LABEL.denied}</Badge>
                </Tip>
              )}
            </>
          )}
        </div>
        </>
      ) : (
        <>
          <SectionTitle className="flex items-center justify-between gap-2">
            <span>해역 유물</span>
            <Tip wraps pressOpens text="교환 재료는 네임드 토벌 보상으로 받아요.">
              <IconButton type="button" glyph="question" size={12} tone="dim" aria-label="교환 재료 안내" className="p-0.5" />
            </Tip>
          </SectionTitle>
          <div className={CARD_ROW}>
            {relics.map(({ artifact, owned, level, mats }) => {
              const levelView = selectArtifactLevel(game, artifact);
              return (
                <RelicCard key={artifact.id} artifact={artifact} owned={owned} level={level}
                  materialCount={mats} levelView={levelView} busy={busy}
                  onOpenDetail={() => setRelicDetail(artifact)}
                  onExchange={() => run(
                    { type: 'exchangeArtifact', artifact: artifact.id },
                    'artifact.exchanged',
                    `${josa(artifact.name, '을/를')} 손에 넣었어요!`,
                    `유물 [${artifact.name}] 획득!`,
                    'gold')}
                  onUpgrade={() => { void upgradeRelic(artifact, levelView.next?.level ?? null); }} />
              );
            })}
          </div>
        </>
      )}
      </div>
      {namedDetail && <NamedDetail quest={namedDetail} game={game} onClose={() => setNamedDetail(null)} />}
      {relicDetail && <ArtifactDetail artifact={relicDetail} game={game} dispatch={dispatch} setToast={setToast} onClose={() => setRelicDetail(null)} />}
    </div>
  );
}

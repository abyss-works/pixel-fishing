import { useCallback, useState } from 'react';
import {
  EVENT2_STANDARD_SPEC_VIEW,
  EVENT2_UPGRADE_TIP,
  EVENT_SCORE_TIERS,
  UPCOMING_EVENT_NOTICE,
} from '../../../../features/events/model/events';
import type {
  EventChampionshipView,
  EventDexEntryView,
  EventPersonalPullSummary,
} from '../../../../features/events/model/events';
import type { PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import type { FormId } from '../../../../game/content/fish';
import { DEFAULT_LOOK } from '../../../../game/content/wardrobe';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import Frame from '../../../ui/Frame';
import Inset from '../../../ui/Inset';
import Note from '../../../ui/Note';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import ProgressCount from '../../../ui/ProgressCount';
import SubTabs from '../../../ui/SubTabs';
import TabBar from '../../../ui/TabBar';
import ToggleChip from '../../../ui/ToggleChip';
import FishSprite from '../../../ui/fish/FishSprite';
import { DIM_CARD, RARITY_CARD, RarityDot, RarityText } from '../../../ui/fish/RarityTag';
import { fmtGold, fmtNum } from '../../../ui/format';
import { SCROLL_Y } from '../../../ui/scrollArea';
import EventResultOverlay, { EventResultButton, useEventResultOverlay } from './EventResultOverlay';
import { EventDecidedResultCard, EventDepthHeader, EventPodium, EventRankRows } from './eventParts';

export type TourneyTab = 'rank' | 'settle' | 'dex';

function TourneySpecBox() {
  return (
    <Inset tone="deep" className="p-2.5 flex flex-col gap-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-bold text-text">표준 장비</span>
        <Badge size="2xs">낚싯대 Lv.{EVENT2_STANDARD_SPEC_VIEW.rodLevel}</Badge>
        <Badge size="2xs">파워 {EVENT2_STANDARD_SPEC_VIEW.power}</Badge>
        <Badge size="2xs">입질 {EVENT2_STANDARD_SPEC_VIEW.biteRangeText}</Badge>
        <Badge size="2xs">방치 {EVENT2_STANDARD_SPEC_VIEW.idleBoost}배</Badge>
        <Badge size="2xs" tone="mutation">돌연변이 {EVENT2_STANDARD_SPEC_VIEW.variantEv}배</Badge>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-text">점수 기준</span>
        {EVENT_SCORE_TIERS.map(t => (
          <span key={t.rarity} className="inline-flex items-center gap-1">
            <RarityText rarity={t.rarity} />
            <span className="pf-accent text-gold">{t.score}</span>
          </span>
        ))}
        <span className="text-mutation font-bold">돌연변이 2배</span>
      </div>
    </Inset>
  );
}

function TourneyRankTab({ view }: { view: EventChampionshipView }) {
  return (
    <div className="flex flex-col gap-2.5">
      {view.decidedResult && <EventDecidedResultCard result={view.decidedResult} />}
      {view.status === 'upcoming' && (
        <Note size="xs" className="my-0">{UPCOMING_EVENT_NOTICE}</Note>
      )}
      {view.status === 'active' && (
        <Note size="xs" className="my-0">
          모두 같은 표준 장비로 누적 점수를 겨루며, 첫 입장 때 눈사람 코스튬을 우편으로 받아요.
        </Note>
      )}
      <EventPodium podium={view.podium} />
      <EventRankRows rows={view.rows} myRow={view.myRow} />
      <TourneySpecBox />
    </div>
  );
}

function TourneySettleTab({
  view,
  busy,
  onSettle,
}: {
  view: EventChampionshipView;
  busy: boolean;
  onSettle: () => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <Note size="xs" className="my-0">
        {view.status === 'ended'
          ? '대회가 끝난 뒤에도 남은 골드와 명성은 계속 정산할 수 있어요.'
          : '대회에서 쌓인 골드와 명성을 원할 때 바로 정산받을 수 있어요.'}
      </Note>
      <Inset tone="base" className="p-2.5 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-text">미정산 보상</span>
          <Button variant="primary" size="sm" disabled={busy || !view.canSettle} onClick={onSettle}>
            정산하기
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Inset tone="light" border="gold" className="px-2.5 py-2 flex flex-col items-center gap-0.5 text-center">
            <span className="text-2xs text-text-dim">미정산 골드</span>
            <ProgressCount value={fmtGold(view.pendingGold)} className="text-base" />
          </Inset>
          <Inset tone="light" border="accent" className="px-2.5 py-2 flex flex-col items-center gap-0.5 text-center">
            <span className="text-2xs text-text-dim">미정산 명성</span>
            <ProgressCount value={fmtNum(view.pendingFame)} tone="accent" className="text-base" />
          </Inset>
        </div>
      </Inset>
      <Inset tone="base" className="p-2.5 flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold text-text">{view.boatName}</span>
          <Badge tone="gold" size="2xs">{view.boatTier}단계</Badge>
          <span className="ml-auto text-2xs text-text-dim">10점당 적립</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Inset tone="deep" className="p-2 flex flex-col items-center gap-0.5 text-center">
            <span className="text-2xs text-text-dim">방치</span>
            <ProgressCount value={fmtGold(view.idleRate)} className="text-sm" />
          </Inset>
          <Inset tone="deep" className="p-2 flex flex-col items-center gap-0.5 text-center">
            <span className="text-2xs text-text-dim">수동</span>
            <ProgressCount value={fmtGold(view.manualRate)} className="text-sm" />
          </Inset>
          <Inset tone="deep" className="p-2 flex flex-col items-center gap-0.5 text-center">
            <span className="text-2xs text-text-dim">명성 (고정)</span>
            <ProgressCount value={fmtNum(view.fameRate)} tone="accent" className="text-sm" />
          </Inset>
        </div>
      </Inset>
      <Note size="xs" className="my-0">{EVENT2_UPGRADE_TIP}</Note>
    </div>
  );
}

function TourneyDexTab({ view }: { view: EventChampionshipView }) {
  const [form, setForm] = useState<FormId>('normal');
  const [revealAll, setRevealAll] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(view.dex[0]?.id ?? '');

  const hats = [view.normalHat, view.variantHat];
  const selectedEntry: EventDexEntryView | null = view.dex.find(d => d.id === selectedId) ?? null;
  const selectedCaught = selectedEntry
    ? (form === 'variant' ? selectedEntry.variantCaught : selectedEntry.normalCaught)
    : false;
  const selectedShown = selectedCaught || revealAll;

  return (
    <div className="flex flex-col gap-2.5">
      <Note size="xs" className="my-0">호수의 일반과 돌연변이 도감을 모두 채우면 한정 모자를 받아요.</Note>
      <div className="grid grid-cols-2 gap-2 mobile:grid-cols-1" aria-label="대회 한정 모자 보상">
        {hats.map(hat => (
          <Inset
            key={hat.id}
            tone={hat.owned ? 'light' : 'base'}
            border={hat.owned ? 'gold' : 'line'}
            className="p-2 flex items-center gap-2.5"
          >
            <Inset tone="deep" className="size-10 shrink-0 flex items-center justify-center">
              <PersonSprite
                look={{ ...DEFAULT_LOOK, hat: hat.id }}
                scale={3}
                headOnly
                ariaLabel={hat.name}
              />
            </Inset>
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-xs font-bold text-text truncate">{hat.name}</span>
              <span className="text-2xs text-text-dim">
                {hat.form === 'normal' ? '일반 도감 완성' : '돌연변이 도감 완성'}
              </span>
            </div>
            <Badge tone={hat.owned ? 'gold' : 'dim'} size="2xs">
              {hat.owned ? '획득' : `${hat.count} / ${hat.total}`}
            </Badge>
          </Inset>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <SubTabs
          items={[
            { key: 'normal' as FormId, label: '일반', sub: `${view.normalHat.count}/${view.normalHat.total}` },
            { key: 'variant' as FormId, label: '돌연변이', sub: `${view.variantHat.count}/${view.variantHat.total}` },
          ]}
          activeKey={form}
          onSelect={setForm}
        />
        <ToggleChip size="sm" pressed={revealAll} emphasis={revealAll} onClick={() => setRevealAll(v => !v)}>
          어종 공개
        </ToggleChip>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {view.dex.map(entry => {
          const caught = form === 'variant' ? entry.variantCaught : entry.normalCaught;
          const shown = caught || revealAll;
          const name = form === 'variant' ? entry.variantName : entry.normalName;
          const score = form === 'variant' ? entry.variantScore : entry.normalScore;
          const count = form === 'variant' ? entry.variantCount : entry.normalCount;
          const picked = selectedId === entry.id;
          return (
            <Frame
              key={entry.id}
              as="button"
              type="button"
              data-rarity={entry.rarity}
              aria-pressed={picked}
              className={cx(
                RARITY_CARD,
                !shown && DIM_CARD,
                picked && 'border-gold! bg-(--inset-light) translate-y-px',
                'p-2 text-xs text-center cursor-pointer flex flex-col items-center gap-0.5',
              )}
              onClick={() => setSelectedId(entry.id)}
            >
              <FishSprite
                fish={entry.fish}
                preset="icon"
                form={form}
                discovered={shown}
                ariaLabel={shown ? name : '미확인 어종'}
                className="block mx-auto mb-0.5"
              />
              {shown ? (
                <>
                  <b className="text-text truncate max-w-full">{name}</b>
                  <span className="pf-accent text-gold">{score}점</span>
                  <span className="text-2xs text-text-dim">{caught ? `${count}마리` : '미획득'}</span>
                </>
              ) : (
                <>
                  <b className="truncate max-w-full">???</b>
                  <span className="pf-accent text-text-dim" aria-hidden="true">{'\u00A0'}</span>
                  <span className="text-2xs text-text-dim"><RarityDot rarity={entry.rarity} />미확인</span>
                </>
              )}
            </Frame>
          );
        })}
      </div>

      {selectedEntry && (
        <Inset tone="light" border={selectedEntry.rarity === 'legendary' ? 'legend' : selectedEntry.rarity} className="p-2.5 flex items-center gap-3">
          <FishSprite
            fish={selectedEntry.fish}
            preset="icon"
            form={form}
            discovered={selectedShown}
            className="shrink-0"
          />
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-bold text-text">
                {selectedShown
                  ? (form === 'variant' ? selectedEntry.variantName : selectedEntry.normalName)
                  : '???'}
              </span>
              <RarityText rarity={selectedEntry.rarity} />
              <span className="pf-accent text-xs text-gold ml-auto">
                {form === 'variant' ? selectedEntry.variantScore : selectedEntry.normalScore}점
              </span>
            </div>
            <p className="m-0 text-xs text-text-dim leading-relaxed">
              {selectedShown
                ? (form === 'variant' ? selectedEntry.variantLore : selectedEntry.normalLore)
                : '아직 낚지 못한 어종이에요.'}
            </p>
          </div>
        </Inset>
      )}
    </div>
  );
}

/** 강태공 선수권 대회 상세 화면 */
export default function EventTourneyDetail({
  view,
  busy,
  initialTab = 'rank',
  activeTab,
  onTabChange,
  remainingCount = 0,
  dialogHost,
  onEnterZone,
  onLeaveZone,
  onSettle,
  onRequestReveal,
  onNextEvent,
  onGoSettle,
  onPullSfx,
  onBack,
}: {
  view: EventChampionshipView;
  busy: boolean;
  initialTab?: TourneyTab;
  activeTab?: TourneyTab;
  onTabChange?: (tab: TourneyTab) => void;
  remainingCount?: number;
  dialogHost?: HTMLElement | null;
  onEnterZone: () => void;
  onLeaveZone: () => void;
  onSettle: () => void;
  onRequestReveal?: () => Promise<EventPersonalPullSummary>;
  onNextEvent?: () => void;
  onGoSettle?: () => void;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
  onBack: () => void;
}) {
  const [innerTab, setInnerTab] = useState<TourneyTab>(initialTab);
  const tab = activeTab ?? innerTab;
  const setTab = useCallback((next: TourneyTab) => {
    if (onTabChange) onTabChange(next);
    else setInnerTab(next);
  }, [onTabChange]);
  const { open, openOverlay, closeOverlay, revealed } = useEventResultOverlay(view.resultStage);

  const handleGoSettle = useCallback(() => {
    closeOverlay();
    if (onGoSettle) {
      onGoSettle();
    } else {
      setTab('settle');
    }
  }, [closeOverlay, onGoSettle, setTab]);

  const resultBtn = view.resultStage?.canPull
    ? <EventResultButton revealed={revealed} onClick={openOverlay} />
    : null;

  const headerAction = view.status === 'upcoming'
    ? (view.inEventZone ? (
        <Button variant="primary" size="sm" disabled={busy} onClick={onLeaveZone}>
          나가기
        </Button>
      ) : undefined)
    : view.status === 'ended'
      ? (resultBtn || view.inEventZone ? (
          <div className="flex items-center gap-1.5">
            {resultBtn}
            {view.inEventZone && (
              <Button variant="primary" size="sm" disabled={busy} onClick={onLeaveZone}>
                나가기
              </Button>
            )}
          </div>
        ) : undefined)
      : (
        <Button variant="primary" size="sm" disabled={busy} onClick={view.inEventZone ? onLeaveZone : onEnterZone}>
          {view.inEventZone ? '나가기' : '입장하기'}
        </Button>
      );

  return (
    <div className="flex flex-col gap-2.5 flex-1 min-h-0">
      <EventDepthHeader
        title={view.title}
        summary={view.summary}
        remainingText={view.remainingText}
        badge={view.statusLabel ? <Badge tone="dim">{view.statusLabel}</Badge> : undefined}
        action={headerAction}
        onBack={onBack}
      />

      <TabBar
        inline
        tabs={[
          { key: 'rank' as TourneyTab, label: '순위', icon: <PixelIcon glyph="trophy" size={12} /> },
          { key: 'settle' as TourneyTab, label: '정산', icon: <PixelIcon glyph="coin" size={12} />, count: view.canSettle ? 1 : 0 },
          { key: 'dex' as TourneyTab, label: '도감', icon: <PixelIcon glyph="book" size={12} /> },
        ]}
        activeKey={tab}
        onSelect={setTab}
      />

      <div className={`flex-1 min-h-0 flex flex-col gap-2.5 pr-1 ${SCROLL_Y}`}>
        {tab === 'rank' && <TourneyRankTab view={view} />}
        {tab === 'settle' && <TourneySettleTab view={view} busy={busy} onSettle={onSettle} />}
        {tab === 'dex' && <TourneyDexTab view={view} />}
      </div>

      <EventResultOverlay
        open={open}
        stage={view.resultStage}
        remainingCount={remainingCount}
        dialogHost={dialogHost}
        onRequestReveal={onRequestReveal}
        onNextEvent={onNextEvent}
        onGoSettle={onGoSettle ? handleGoSettle : undefined}
        onGoList={onBack}
        onClose={closeOverlay}
        onPullSfx={onPullSfx}
      />
    </div>
  );
}

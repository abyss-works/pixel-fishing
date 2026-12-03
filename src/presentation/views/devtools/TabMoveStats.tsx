import { useMemo, useState } from 'react';
import type { SpotId } from '../../../game/content/spots';
import {
  DEV_BASES,
  DEV_BOATS,
  DEV_SPOTS,
  FAME_BONUS_TIERS,
  currentSpotIdOf,
  spotPowerInfo,
} from '../../../features/devtools/model/catalogs';
import type { SpotPowerMode, SpotPowerStatus } from '../../../features/devtools/model/catalogs';
import {
  TIME_CYCLE,
  timeClockOf,
  timePhaseOf,
  timeStepOf,
} from '../../../features/devtools/model/time';
import {
  setPhaseOverride,
  setTimeOverride,
  usePhaseOverride,
  useTimeOverride,
} from '../../../features/gameplay/service/timeOverride';
import { useGameTime } from '../../../features/gameplay/service/useGameTime';
import { setCanvasCover, useCanvasCover } from '../../layouts/game-stage/canvasCover';
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import CheckToggle from '../../ui/CheckToggle';
import { cx } from '../../ui/cx';
import Divider from '../../ui/Divider';
import Field from '../../ui/Field';
import Inset from '../../ui/Inset';
import Note from '../../ui/Note';
import Panel from '../../ui/Panel';
import PillButton from '../../ui/PillButton';
import PixelIcon from '../../ui/PixelIcon';
import Select from '../../ui/Select';
import Slider from '../../ui/Slider';
import NumberStepper from '../../ui/NumberStepper';
import { useDevEnv } from './devEnv';
import type { DevTabProps } from './panelPosition';

export type { DevTabProps } from './panelPosition';

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const EVENT_SPOTS_LIST = DEV_SPOTS.filter(s => s.isEvent);

const POWER_CALC_BUTTONS: readonly { mode: SpotPowerMode; label: string }[] = [
  { mode: 'under3', label: '미달 -3' },
  { mode: 'under1', label: '미달 -1' },
  { mode: 'exact', label: '딱렙 일치' },
  { mode: 'good', label: '초과 GOOD' },
  { mode: 'perfect', label: '초과 PERFECT' },
];

const matchQueryText = (q: string, text: string): boolean => !q || text.toLowerCase().includes(q);

function MoveStatsPowerBadge({ status }: { status: SpotPowerStatus }) {
  if (status === 'under') return <Badge tone="danger" size="xs">미달</Badge>;
  if (status === 'exact') return <Badge tone="gold" size="xs">딱렙</Badge>;
  if (status === 'good') return <Badge tone="accent" size="xs">GOOD</Badge>;
  return <Badge tone="mutation" size="xs">PERFECT</Badge>;
}

function MoveStatsTimeCard() {
  const { env } = useDevEnv();
  const isLocal = env === 'local';
  const override = useTimeOverride();
  const phaseOverride = usePhaseOverride();
  const gameTime = useGameTime();
  const [, setTick] = useState(0);

  const liveIso = new Date().toISOString();
  const step = timeStepOf(override ?? liveIso);
  const phase = phaseOverride ?? timePhaseOf(override ?? liveIso);
  const clockText = override !== null ? timeClockOf(override) : gameTime.clock;

  const atStep = (nextStep: number): string => {
    const d = new Date();
    const totalSec = nextStep * TIME_CYCLE.stepSec;
    d.setUTCMinutes(Math.floor(totalSec / 60), totalSec % 60, 0);
    return d.toISOString();
  };

  const pct = (min: number): string => `${(min / TIME_CYCLE.cycleMin) * 100}%`;

  return (
    <Inset tone="base" border="line" className="p-2.5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm">
          <PixelIcon
            glyph={phase === 'night' ? 'moon' : 'sun'}
            size={16}
            className={phase === 'night' ? 'text-accent' : 'text-gold'}
          />
          <b className="pf-accent text-base text-gold">{clockText}</b>
          <b className={cx('text-xs', phase === 'night' ? 'text-accent' : 'text-gold')}>
            {phase === 'night' ? '밤' : '낮'}
            {phaseOverride ? ' (고정)' : ''}
          </b>
        </span>
        <div className="flex items-center gap-1" role="group" aria-label="낮밤 시간 고정">
          <PillButton
            type="button"
            active={phaseOverride === null && override === null}
            aria-pressed={phaseOverride === null && override === null}
            onClick={() => {
              setPhaseOverride(null);
              setTimeOverride(null);
              setTick(t => t + 1);
            }}
          >
            실제
          </PillButton>
          <PillButton
            type="button"
            active={phaseOverride === 'day'}
            aria-pressed={phaseOverride === 'day'}
            onClick={() => setPhaseOverride('day')}
          >
            낮 고정
          </PillButton>
          <PillButton
            type="button"
            active={phaseOverride === 'night'}
            aria-pressed={phaseOverride === 'night'}
            onClick={() => setPhaseOverride('night')}
          >
            밤 고정
          </PillButton>
        </div>
      </div>

      {isLocal && (
        <>
          <Slider
            min={0}
            max={TIME_CYCLE.totalSteps - 1}
            step={1}
            value={step}
            aria-label="주기 내 시각 (10게임분)"
            onChange={e => {
              const nextStep = Number(e.target.value);
              setPhaseOverride(null);
              setTimeOverride(atStep(nextStep));
              setTick(t => t + 1);
            }}
          />
          <div className="flex items-center gap-2 text-2xs text-text-dim">
            <span className="shrink-0 w-8">자정</span>
            <div className="flex-1 h-2 overflow-hidden flex bg-surface-2 border border-line">
              <span
                aria-label="밤 0~6시"
                className="block h-full bg-accent/50"
                style={{ width: pct(TIME_CYCLE.dayStartMin) }}
              />
              <span
                aria-label="낮 6~22시"
                className="block h-full bg-gold/30"
                style={{ width: pct(TIME_CYCLE.nightStartMin - TIME_CYCLE.dayStartMin) }}
              />
              <span
                aria-label="밤 22~24시"
                className="block h-full bg-accent/50"
                style={{ width: pct(TIME_CYCLE.cycleMin - TIME_CYCLE.nightStartMin) }}
              />
            </div>
            <span className="shrink-0 w-10 text-right">다음 자정</span>
          </div>
        </>
      )}

      <Note size="2xs" className="my-0">
        낮/밤 3단 스위치는 프리뷰·로컬 모두에서 수동·방치 캐치와 화면 어둠에 즉시 반영된다.
        {!isLocal && ' (시각 슬라이더는 로컬 개발 전용)'}
      </Note>
    </Inset>
  );
}

// 2구역: 이동과 스탯 (직접 입력·명성 파워 5단계·해역 파워 계산기·순간이동·시간·화면 덮개).
export default function TabMoveStats({ game, tools, query }: DevTabProps) {
  const statsKey = `${game.gold}:${game.fame}:${game.rod}:${game.boat}`;
  const [draft, setDraft] = useState<{
    key: string;
    gold?: number;
    fame?: number;
    rod?: number;
    boat?: number;
  }>({ key: statsKey });
  const activeDraft = draft.key === statsKey ? draft : { key: statsKey };
  const gold = activeDraft.gold ?? game.gold;
  const fame = activeDraft.fame ?? game.fame;
  const rod = activeDraft.rod ?? game.rod;
  const boat = activeDraft.boat ?? game.boat;

  const updateDraft = (patch: Partial<{ gold: number; fame: number; rod: number; boat: number }>) => {
    setDraft(prev => (prev.key === statsKey ? { ...prev, ...patch } : { key: statsKey, ...patch }));
  };

  const [autoBoat, setAutoBoat] = useState<boolean>(true);
  const [calcSpotId, setCalcSpotId] = useState<SpotId>(() => {
    const cur = currentSpotIdOf(game);
    return REGULAR_SPOTS.some(s => s.id === cur) ? cur : (REGULAR_SPOTS[0]?.id ?? 'pond');
  });

  const canvasCover = useCanvasCover();

  const q = query.trim().toLowerCase();

  const calcInfo = useMemo(() => spotPowerInfo(game, calcSpotId), [game, calcSpotId]);

  const showStats = matchQueryText(q, '골드 명성 낚싯대 배 스탯 보너스 gold fame rod boat stats');
  const showPowerCalc = matchQueryText(
    q,
    `해역 파워 계산기 미달 딱렙 초과 good perfect power ${REGULAR_SPOTS.map(s => `${s.name} ${s.zoneLabel}`).join(' ')}`,
  );
  const visibleBases = useMemo(
    () => DEV_BASES.filter(b => matchQueryText(q, `거점 순간이동 ${b.name} ${b.zoneLabel} ${b.id}`)),
    [q],
  );
  const visibleSpots = useMemo(
    () => REGULAR_SPOTS.filter(s => matchQueryText(q, `해역 순간이동 ${s.name} ${s.zoneLabel} ${s.id}`)),
    [q],
  );
  const visibleEvents = useMemo(
    () => EVENT_SPOTS_LIST.filter(s => matchQueryText(q, `대회장 이벤트 순간이동 ${s.name} ${s.zoneLabel} ${s.id}`)),
    [q],
  );
  const showTeleport = visibleBases.length > 0 || visibleSpots.length > 0 || visibleEvents.length > 0;
  const showTimeAndCover = matchQueryText(q, '시간 낮 밤 고정 슬라이더 덮개 캔버스 time phase cover');

  const handleApplyStats = () => {
    void tools.runCommand(
      'stats.set',
      {
        gold: Math.max(0, Math.floor(gold)),
        fame: Math.max(0, Math.floor(fame)),
        rod: Math.max(1, Math.floor(rod)),
        boat: Math.max(0, Math.min(DEV_BOATS.length - 1, Math.floor(boat))),
      },
      `스탯 적용 (Lv${Math.max(1, Math.floor(rod))} · 배${boat})`,
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 1. 스탯 직접 입력 & 명성 파워 보너스 5단계 */}
      {showStats && (
        <Panel title="스탯 · 명성 파워 보너스" className="gap-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="골드">
              <NumberStepper
                variant="side"
                ariaLabel="골드"
                min={0}
                max={99_999_999_999}
                step={100_000}
                value={gold}
                onChange={v => updateDraft({ gold: v })}
                className="w-full [&>span:first-child]:flex-1"
              />
            </Field>
            <Field label="명성">
              <NumberStepper
                variant="side"
                ariaLabel="명성"
                min={0}
                max={99_999_999}
                step={10_000}
                value={fame}
                onChange={v => updateDraft({ fame: v })}
                className="w-full [&>span:first-child]:flex-1"
              />
            </Field>
            <Field label="낚싯대 Lv">
              <NumberStepper
                variant="side"
                ariaLabel="낚싯대 Lv"
                min={1}
                max={200}
                step={1}
                value={rod}
                onChange={v => updateDraft({ rod: v })}
                className="w-full [&>span:first-child]:flex-1"
              />
            </Field>
            <Field label="배 단계 (0~10)">
              <Select
                compact="sm"
                aria-label="배 단계"
                value={String(boat)}
                onChange={e => updateDraft({ boat: Number(e.target.value) })}
              >
                {DEV_BOATS.map(b => (
                  <option key={b.tier} value={String(b.tier)}>
                    {b.tier}단계 · {b.name} (가방 {b.bagCap})
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Button
            type="button"
            size="sm"
            variant="primary"
            full
            disabled={tools.busy}
            onClick={handleApplyStats}
          >
            스탯 적용
          </Button>

          <Divider className="my-0.5" />

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-text-dim">명성 파워 보너스 5단계</span>
              <span className="text-gold">현재 보너스 +{calcInfo.fameBonus}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {FAME_BONUS_TIERS.map(tier => (
                <PillButton
                  key={tier.step}
                  type="button"
                  active={calcInfo.fameBonus === tier.bonus}
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'stats.set',
                    { fame: tier.fame },
                    `명성 파워 보너스 ${tier.label}`,
                  )}
                >
                  {tier.label}
                </PillButton>
              ))}
            </div>
          </div>
        </Panel>
      )}

      {/* 2. 해역 파워 계산기 */}
      {showPowerCalc && (
        <Panel title="해역 파워 계산기 (17곳)" className="gap-2">
          <Select
            compact="sm"
            aria-label="파워 계산 대상 해역"
            value={calcSpotId}
            onChange={e => setCalcSpotId(e.target.value as SpotId)}
          >
            {REGULAR_SPOTS.map(s => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.zoneLabel} · 요구 {s.powerReq} / Lv{s.requiredRod} / 배{s.requiredBoat})
              </option>
            ))}
          </Select>

          <Inset tone="deep" border="line" className="p-2 flex flex-col gap-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-text-dim">
                합산 <b className="pf-accent text-text">{calcInfo.currentPower}</b>
                {' '}(기본 {calcInfo.basePower} + 명성 +{calcInfo.fameBonus})
                {' '}vs 요구 <b className="pf-accent text-gold">{calcInfo.reqPower}</b>
              </span>
              <MoveStatsPowerBadge status={calcInfo.status} />
            </div>
            <div className="flex items-center justify-between gap-2 text-2xs text-text-dim">
              <span>판정 구간: <b className="text-text">{calcInfo.powerZonesSummary}</b></span>
              <span>차이 {calcInfo.diff >= 0 ? `+${calcInfo.diff}` : calcInfo.diff}</span>
            </div>
          </Inset>

          <div className="flex flex-wrap gap-1.5">
            {POWER_CALC_BUTTONS.map(btn => (
              <Button
                key={btn.mode}
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.applySpotPower(calcSpotId, btn.mode, game)}
              >
                {btn.label}
              </Button>
            ))}
          </div>
        </Panel>
      )}

      {/* 3. 순간이동 */}
      {showTeleport && (
        <Panel title="순간이동" className="gap-2">
          <CheckToggle
            checked={autoBoat}
            onChange={setAutoBoat}
            label="배 단계 부족 시 자동 승급"
          />

          {visibleBases.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-text-dim">거점 ({visibleBases.length}곳)</span>
              <div className="grid grid-cols-2 gap-1.5">
                {visibleBases.map(b => {
                  const isCurrent = game.location.kind === 'base' && game.location.id === b.id;
                  const locked = game.boat < b.requiredBoat;
                  return (
                    <Button
                      key={b.id}
                      type="button"
                      size="sm"
                      variant={isCurrent ? 'primary' : 'default'}
                      disabled={tools.busy}
                      onClick={() => void tools.teleportBaseAuto(b.id, autoBoat, game)}
                    >
                      {b.name} ({b.zoneLabel}){locked ? ` · 배${b.requiredBoat}` : ''}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          {visibleSpots.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-text-dim">해역 ({visibleSpots.length}곳)</span>
              <div className="grid grid-cols-2 gap-1.5">
                {visibleSpots.map(s => {
                  const locked = game.boat < s.requiredBoat;
                  return (
                    <Button
                      key={s.id}
                      type="button"
                      size="sm"
                      disabled={tools.busy}
                      onClick={() => void tools.teleportSpotAuto(s.id, autoBoat, game)}
                    >
                      {s.name} ({s.zoneLabel}) · Lv{s.requiredRod}
                      {locked ? ` · 배${s.requiredBoat}` : ''}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          {visibleEvents.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-text-dim">대회장</span>
              <div className="flex flex-wrap gap-1.5">
                {visibleEvents.map(s => (
                  <Button
                    key={s.id}
                    type="button"
                    size="sm"
                    variant="accent"
                    disabled={tools.busy}
                    onClick={() => void tools.teleportSpotAuto(s.id, autoBoat, game)}
                  >
                    {s.name} (대회장)
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Panel>
      )}

      {/* 4. 시간 제어 & 게임 화면 덮개 */}
      {showTimeAndCover && (
        <Panel title="시간 제어 · 화면 덮개" className="gap-2">
          <MoveStatsTimeCard />
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-text-dim">게임 화면 덮개 (캔버스만 가리고 게임은 유지)</span>
            <PillButton
              type="button"
              active={canvasCover}
              aria-pressed={canvasCover}
              aria-label="게임 화면 덮개"
              onClick={() => setCanvasCover(!canvasCover)}
            >
              {canvasCover ? '덮음' : '열림'}
            </PillButton>
          </div>
        </Panel>
      )}

      {!showStats && !showPowerCalc && !showTeleport && !showTimeAndCover && (
        <Note className="my-0">검색 조건에 맞는 이동·스탯 항목이 없다.</Note>
      )}
    </div>
  );
}

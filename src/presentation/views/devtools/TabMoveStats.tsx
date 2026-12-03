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
import { cx } from '../../ui/cx';
import Field from '../../ui/Field';
import Note from '../../ui/Note';
import NumberStepper from '../../ui/NumberStepper';
import PixelIcon from '../../ui/PixelIcon';
import Select from '../../ui/Select';
import Slider from '../../ui/Slider';
import ToggleChip from '../../ui/ToggleChip';
import { useDevEnv } from './devEnv';
import {
  DevChipButton,
  DevChipRow,
  DevSection,
  DevSubBlock,
  matchesDevQuery,
} from './DevSection';
import type { DevTabProps } from './panelPosition';

export type { DevTabProps } from './panelPosition';

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const EVENT_SPOTS_LIST = DEV_SPOTS.filter(s => s.isEvent);

const GOLD_CHIPS = [
  { value: 0, label: '0G' },
  { value: 100_000, label: '10만G' },
  { value: 15_000_000, label: '1,500만G' },
  { value: 150_000_000, label: '1.5억G' },
] as const;

const ROD_PRESET_CHIPS = [1, 20, 45, 69, 75] as const;
const ROD_DELTA_CHIPS = [-10, -1, 1, 10] as const;

const POWER_CALC_BUTTONS: readonly { mode: SpotPowerMode; label: string }[] = [
  { mode: 'under3', label: '미달 -3' },
  { mode: 'under1', label: '미달 -1' },
  { mode: 'exact', label: '딱렙 일치' },
  { mode: 'good', label: '초과 GOOD' },
  { mode: 'perfect', label: '초과 PERFECT' },
];

function cleanSummary(text: string): string {
  return text.replace(/\u00b7/g, '/').replace(/\s+/g, ' ').trim();
}

function MoveStatsPowerBadge({ status }: { status: SpotPowerStatus }) {
  if (status === 'under') return <Badge tone="danger" size="xs">미달</Badge>;
  if (status === 'exact') return <Badge tone="gold" size="xs">딱렙</Badge>;
  if (status === 'good') return <Badge tone="accent" size="xs">초과 GOOD</Badge>;
  return <Badge tone="gold" size="xs">초과 PERFECT</Badge>;
}

function MoveStatsTimeSection({
  canvasCover,
  onToggleCover,
}: {
  canvasCover: boolean;
  onToggleCover: () => void;
}) {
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
    <DevSection
      title="시간대와 화면 덮개"
      right={(
        <span className="inline-flex items-center gap-1.5 text-xs">
          <PixelIcon
            glyph={phase === 'night' ? 'moon' : 'sun'}
            size={13}
            className={phase === 'night' ? 'text-accent' : 'text-gold'}
          />
          <b className="pf-accent text-gold">{clockText}</b>
          <Badge tone={phase === 'night' ? 'accent' : 'gold'} size="2xs">
            {phase === 'night' ? '밤' : '낮'}
            {phaseOverride ? ' 고정' : ''}
          </Badge>
        </span>
      )}
      hint={
        isLocal
          ? '낮과 밤 고정, 시각 슬라이더는 수동과 방치 낚시 및 화면 어둠에 즉시 반영합니다.'
          : '낮과 밤 고정은 수동과 방치 낚시 및 화면 어둠에 즉시 반영합니다.'
      }
    >
      <DevChipRow className="justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="낮밤 시간 고정">
          <ToggleChip
            size="sm"
            variant="choice"
            pressed={phaseOverride === null && override === null}
            emphasis={phaseOverride === null && override === null}
            onClick={() => {
              setPhaseOverride(null);
              setTimeOverride(null);
              setTick(t => t + 1);
            }}
          >
            실제
          </ToggleChip>
          <ToggleChip
            size="sm"
            variant="choice"
            pressed={phaseOverride === 'day'}
            emphasis={phaseOverride === 'day'}
            onClick={() => setPhaseOverride('day')}
          >
            낮 고정
          </ToggleChip>
          <ToggleChip
            size="sm"
            variant="choice"
            pressed={phaseOverride === 'night'}
            emphasis={phaseOverride === 'night'}
            onClick={() => setPhaseOverride('night')}
          >
            밤 고정
          </ToggleChip>
        </div>

        <ToggleChip
          size="sm"
          variant="toggle"
          pressed={canvasCover}
          emphasis={canvasCover}
          aria-label="게임 화면 덮개"
          onClick={onToggleCover}
        >
          화면 덮개: {canvasCover ? '덮음' : '열림'}
        </ToggleChip>
      </DevChipRow>

      {isLocal && (
        <DevSubBlock title="로컬 시각 슬라이더 (10게임분 단위)">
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
        </DevSubBlock>
      )}
    </DevSection>
  );
}

// 2구역: 이동과 스탯 (파워 요약 바, 원클릭 재화/명성/낚싯대/배 칩, 해역 파워 5단계 맞춤, 컴팩트 순간이동, 시간과 화면 덮개).
export default function TabMoveStats({ game, tools, query, docked = false }: DevTabProps) {
  const statsKey = `${game.gold}:${game.fame}:${game.rod}:${game.boat}`;
  const [draft, setDraft] = useState<{
    key: string;
    gold?: number;
    fame?: number;
    rod?: number;
  }>({ key: statsKey });
  const activeDraft = draft.key === statsKey ? draft : { key: statsKey };
  const gold = activeDraft.gold ?? game.gold;
  const fame = activeDraft.fame ?? game.fame;
  const rod = activeDraft.rod ?? game.rod;

  const updateDraft = (patch: Partial<{ gold: number; fame: number; rod: number }>) => {
    setDraft(prev => (prev.key === statsKey ? { ...prev, ...patch } : { key: statsKey, ...patch }));
  };

  const [autoBoat, setAutoBoat] = useState<boolean>(true);
  const [calcSpotId, setCalcSpotId] = useState<SpotId>(() => {
    const cur = currentSpotIdOf(game);
    return REGULAR_SPOTS.some(s => s.id === cur) ? cur : (REGULAR_SPOTS[0]?.id ?? 'pond');
  });

  const canvasCover = useCanvasCover();

  const currentSpotId = useMemo(() => currentSpotIdOf(game), [game]);
  const currentPowerInfo = useMemo(() => spotPowerInfo(game, currentSpotId), [game, currentSpotId]);
  const calcInfo = useMemo(() => spotPowerInfo(game, calcSpotId), [game, calcSpotId]);
  const currentBoatMeta = DEV_BOATS[game.boat] ?? DEV_BOATS[0];

  const showStats = matchesDevQuery(query, '골드 명성 낚싯대 배 스탯 보너스 재화 gold fame rod boat stats');
  const showPowerCalc = matchesDevQuery(
    query,
    `해역 파워 5단계 맞춤 계산기 미달 딱렙 초과 good perfect power ${REGULAR_SPOTS.map(s => `${s.name} ${s.zoneLabel}`).join(' ')}`,
  );
  const visibleBases = useMemo(
    () => DEV_BASES.filter(b => matchesDevQuery(query, `거점 순간이동 ${b.name} ${b.zoneLabel} ${b.id}`)),
    [query],
  );
  const visibleSpots = useMemo(
    () => REGULAR_SPOTS.filter(s => matchesDevQuery(query, `해역 순간이동 ${s.name} ${s.zoneLabel} ${s.id}`)),
    [query],
  );
  const visibleEvents = useMemo(
    () => EVENT_SPOTS_LIST.filter(s => matchesDevQuery(query, `대회장 이벤트 순간이동 ${s.name} ${s.zoneLabel} ${s.id}`)),
    [query],
  );
  const showTeleport = visibleBases.length > 0 || visibleSpots.length > 0 || visibleEvents.length > 0;
  const showTimeAndCover = matchesDevQuery(query, '시간 낮 밤 자동 실제 고정 슬라이더 덮개 캔버스 time phase cover');

  const handleApplyDirectStats = () => {
    const nextGold = Math.max(0, Math.floor(gold));
    const nextFame = Math.max(0, Math.floor(fame));
    const nextRod = Math.max(1, Math.min(200, Math.floor(rod)));
    void tools.runCommand(
      'stats.set',
      { gold: nextGold, fame: nextFame, rod: nextRod },
      `스탯 적용 (Lv.${nextRod}, 골드 ${nextGold.toLocaleString('ko-KR')}G)`,
    );
  };

  const applyRodLevel = (nextRod: number) => {
    const clamped = Math.max(1, Math.min(200, Math.floor(nextRod)));
    void tools.runCommand('stats.set', { rod: clamped }, `낚싯대 Lv.${clamped} 설정`);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 1. 현재 파워 요약과 원클릭 재화, 명성, 낚싯대, 배 제어 */}
      {showStats && (
        <DevSection
          title="스탯과 명성 파워 보너스"
          right={(
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-2xs text-text-dim whitespace-nowrap">
                합산 <b className="pf-accent text-text">{currentPowerInfo.currentPower}</b>
                {' '}(명성 +{currentPowerInfo.fameBonus}) / 요구 <b className="pf-accent text-gold">{currentPowerInfo.reqPower}</b>
              </span>
              <MoveStatsPowerBadge status={currentPowerInfo.status} />
            </div>
          )}
        >
          {/* 골드 원클릭 칩 */}
          <DevSubBlock
            title="보유 골드"
            className="border-t-0 pt-0"
            right={<span className="pf-accent text-xs text-gold">{game.gold.toLocaleString('ko-KR')}G</span>}
          >
            <DevChipRow>
              {GOLD_CHIPS.map(chip => (
                <DevChipButton
                  key={chip.value}
                  active={game.gold === chip.value}
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand('stats.set', { gold: chip.value }, `골드 ${chip.label} 설정`)}
                >
                  {chip.label}
                </DevChipButton>
              ))}
            </DevChipRow>
          </DevSubBlock>

          {/* 명성 파워 보너스 5단계 */}
          <DevSubBlock
            title="명성 파워 보너스"
            right={<span className="pf-accent text-xs text-gold">+{currentPowerInfo.fameBonus}</span>}
          >
            <DevChipRow>
              {FAME_BONUS_TIERS.map(tier => (
                <ToggleChip
                  key={tier.step}
                  size="sm"
                  variant="choice"
                  pressed={currentPowerInfo.fameBonus === tier.bonus}
                  emphasis={currentPowerInfo.fameBonus === tier.bonus}
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'stats.set',
                    { fame: tier.fame },
                    `명성 파워 보너스 ${tier.bonus === 0 ? '0' : `+${tier.bonus}`}`,
                  )}
                >
                  {tier.bonus === 0 ? '0' : `+${tier.bonus}`}
                </ToggleChip>
              ))}
            </DevChipRow>
          </DevSubBlock>

          {/* 낚싯대 레벨 칩 */}
          <DevSubBlock
            title="낚싯대 레벨"
            right={(
              <span className="pf-accent text-xs text-text">
                Lv.{game.rod} (기본 {currentPowerInfo.basePower})
              </span>
            )}
          >
            <DevChipRow>
              {ROD_PRESET_CHIPS.map(lv => (
                <DevChipButton
                  key={lv}
                  active={game.rod === lv}
                  disabled={tools.busy}
                  onClick={() => applyRodLevel(lv)}
                >
                  Lv.{lv}
                </DevChipButton>
              ))}
              {ROD_DELTA_CHIPS.map(delta => (
                <DevChipButton
                  key={delta}
                  variant="ghost"
                  disabled={tools.busy}
                  onClick={() => applyRodLevel(game.rod + delta)}
                >
                  {delta > 0 ? `+${delta}` : String(delta)}
                </DevChipButton>
              ))}
            </DevChipRow>
          </DevSubBlock>

          {/* 배 단계 0~10 칩 */}
          <DevSubBlock
            title="배 단계 (0부터 10)"
            right={
              <span className="text-2xs text-text">
                {currentBoatMeta.tier}단계 {currentBoatMeta.name} (가방 {currentBoatMeta.bagCap})
              </span>
            }
          >
            <DevChipRow>
              {DEV_BOATS.map(b => (
                <ToggleChip
                  key={b.tier}
                  size="sm"
                  variant="choice"
                  pressed={game.boat === b.tier}
                  emphasis={game.boat === b.tier}
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'stats.set',
                    { boat: b.tier },
                    `배 ${b.tier}단계 (${b.name}) 설정`,
                  )}
                >
                  {b.tier}
                </ToggleChip>
              ))}
            </DevChipRow>
          </DevSubBlock>

          {/* 직접 입력 */}
          <DevSubBlock title="직접 수치 입력">
            <div className={cx('grid gap-2', docked ? 'grid-cols-1' : 'grid-cols-3 mobile:grid-cols-1')}>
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
            </div>
            <DevChipRow className="justify-end">
              <DevChipButton
                variant="primary"
                disabled={tools.busy}
                onClick={handleApplyDirectStats}
              >
                스탯 적용
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>
        </DevSection>
      )}

      {/* 2. 해역 파워 5단계 맞춤 */}
      {showPowerCalc && (
        <DevSection
          title="해역 파워 5단계 맞춤"
          right={(
            <div className="flex items-center gap-1.5">
              <span className="pf-accent text-2xs text-text-dim">
                {calcInfo.currentPower} / {calcInfo.reqPower}
              </span>
              <MoveStatsPowerBadge status={calcInfo.status} />
            </div>
          )}
          hint="명성 보너스를 역산해 선택한 해역의 목표 파워 단계로 낚싯대와 배를 맞춥니다."
        >
          <Select
            compact="sm"
            aria-label="파워 계산 대상 해역"
            value={calcSpotId}
            onChange={e => setCalcSpotId(e.target.value as SpotId)}
          >
            {REGULAR_SPOTS.map(s => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.zoneLabel}, 요구 {s.powerReq} / Lv{s.requiredRod} / 배{s.requiredBoat})
              </option>
            ))}
          </Select>

          <div className="flex flex-wrap items-center justify-between gap-1.5 border border-line-dim/70 bg-bg px-2.5 py-1.5 text-2xs text-text-dim">
            <span>
              기본 <b className="pf-accent text-text">{calcInfo.basePower}</b> + 명성 <b className="pf-accent text-gold">+{calcInfo.fameBonus}</b>
              {' '}(차이 {calcInfo.diff >= 0 ? `+${calcInfo.diff}` : calcInfo.diff})
            </span>
            <span className="text-text">{cleanSummary(calcInfo.powerZonesSummary)}</span>
          </div>

          <DevChipRow>
            {POWER_CALC_BUTTONS.map(btn => (
              <DevChipButton
                key={btn.mode}
                variant={btn.mode === 'perfect' ? 'primary' : btn.mode === 'good' ? 'accent' : 'default'}
                disabled={tools.busy}
                onClick={() => void tools.applySpotPower(calcSpotId, btn.mode, game)}
              >
                {btn.label}
              </DevChipButton>
            ))}
          </DevChipRow>
        </DevSection>
      )}

      {/* 3. 순간이동 컴팩트 칩 묶음 */}
      {showTeleport && (
        <DevSection
          title="순간이동"
          right={(
            <ToggleChip
              size="sm"
              variant="toggle"
              pressed={autoBoat}
              emphasis={autoBoat}
              onClick={() => setAutoBoat(v => !v)}
            >
              배 자동 승급: {autoBoat ? '켜짐' : '꺼짐'}
            </ToggleChip>
          )}
        >
          {visibleBases.length > 0 && (
            <DevSubBlock title={`거점 (${visibleBases.length}곳)`} className="border-t-0 pt-0">
              <DevChipRow>
                {visibleBases.map(b => {
                  const isCurrent = game.location.kind === 'base' && game.location.id === b.id;
                  return (
                    <DevChipButton
                      key={b.id}
                      active={isCurrent}
                      variant={isCurrent ? 'primary' : 'default'}
                      disabled={tools.busy}
                      onClick={() => void tools.teleportBaseAuto(b.id, autoBoat, game)}
                    >
                      {b.name}
                    </DevChipButton>
                  );
                })}
              </DevChipRow>
            </DevSubBlock>
          )}

          {visibleSpots.length > 0 && (
            <DevSubBlock title={`해역 (${visibleSpots.length}곳)`}>
              <DevChipRow>
                {visibleSpots.map(s => {
                  const locked = game.boat < s.requiredBoat;
                  return (
                    <DevChipButton
                      key={s.id}
                      disabled={tools.busy}
                      onClick={() => void tools.teleportSpotAuto(s.id, autoBoat, game)}
                    >
                      {s.name}
                      {locked && !autoBoat ? ` (배${s.requiredBoat})` : ''}
                    </DevChipButton>
                  );
                })}
              </DevChipRow>
            </DevSubBlock>
          )}

          {visibleEvents.length > 0 && (
            <DevSubBlock title="대회장">
              <DevChipRow>
                {visibleEvents.map(s => (
                  <DevChipButton
                    key={s.id}
                    variant="accent"
                    disabled={tools.busy}
                    onClick={() => void tools.teleportSpotAuto(s.id, autoBoat, game)}
                  >
                    {s.name}
                  </DevChipButton>
                ))}
              </DevChipRow>
            </DevSubBlock>
          )}
        </DevSection>
      )}

      {/* 4. 시간대와 화면 덮개 */}
      {showTimeAndCover && (
        <MoveStatsTimeSection
          canvasCover={canvasCover}
          onToggleCover={() => setCanvasCover(!canvasCover)}
        />
      )}

      {!showStats && !showPowerCalc && !showTeleport && !showTimeAndCover && (
        <Note className="my-0">검색 조건에 맞는 이동이나 스탯 항목이 없습니다.</Note>
      )}
    </div>
  );
}

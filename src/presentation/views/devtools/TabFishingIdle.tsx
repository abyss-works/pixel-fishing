import { useMemo, useState } from 'react';
import type { SpotId } from '../../../game/content/spots';
import type { GameAction } from '../../../game/rules/actions';
import type { GameState, Judgment } from '../../../game/rules/logic';
import type { DispatchResult, MaybePromise } from '../../../features/gameplay/service/types';
import {
  usePhaseOverride,
  useTimeOverride,
} from '../../../features/gameplay/service/timeOverride';
import {
  DEV_FISH_LIST,
  DEV_SPOTS,
  DEV_ZONES,
  bagCountSummary,
  currentSpotIdOf,
} from '../../../features/devtools/model/catalogs';
import { timePhaseOf } from '../../../features/devtools/model/time';
import Badge from '../../ui/Badge';
import { cx } from '../../ui/cx';
import Note from '../../ui/Note';
import NumberStepper from '../../ui/NumberStepper';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import ToggleChip from '../../ui/ToggleChip';
import type { Notify } from '../../ui/hud/messageFeed';
import {
  DevChipButton,
  DevChipRow,
  DevLabel,
  DevSection,
  DevSubBlock,
  matchesDevQuery,
} from './DevSection';
import type { DevTabProps } from './panelPosition';

export type { DevTabProps } from './panelPosition';

export interface TabFishingIdleProps extends DevTabProps {
  dispatch?: (action: GameAction) => MaybePromise<DispatchResult>;
  setToast?: Notify;
}

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const BOUNTY_ZONE_SET = new Set(DEV_ZONES.filter(z => z.isBountyZone).map(z => z.id));
const FISH_BY_ID = new Map(DEV_FISH_LIST.map(f => [f.id, f] as const));
const SPOT_NAME_BY_ID = new Map(DEV_SPOTS.map(s => [s.id, s.name] as const));

const CATCH_COUNTS = [1, 10, 50] as const;
const CATCH_JUDGMENTS: readonly { id: Judgment; label: string }[] = [
  { id: 'perfect', label: 'PERFECT' },
  { id: 'good', label: 'GOOD' },
  { id: 'normal', label: 'NORMAL' },
  { id: 'auto', label: 'AUTO (방치)' },
];

const IDLE_DURATIONS = [
  { minutes: 5, label: '5분' },
  { minutes: 30, label: '30분' },
  { minutes: 120, label: '2시간' },
  { minutes: 480, label: '8시간' },
  { minutes: 1200, label: '20시간' },
] as const;

type SpawnForm = 'normal' | 'variant';
type DexForm = 'both' | 'normal' | 'variant';

interface IdleQueueSummary {
  state: 'active' | 'empty' | 'error';
  spotName?: string;
  elapsedText?: string;
  disabled?: boolean;
  message: string;
}

function formatElapsedDuration(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0 && mins > 0) return `${hours}시간 ${mins}분`;
  if (hours > 0) return `${hours}시간`;
  return `${mins}분`;
}

function parseIdleQueueStatus(data: unknown, fallbackMsg: string): IdleQueueSummary {
  if (!data || typeof data !== 'object') {
    return { state: 'empty', message: fallbackMsg || '활성 방치 큐가 없습니다.' };
  }
  const record = data as Record<string, unknown>;
  const disabled = record.disabled === true;
  const rawQueue = record.queue;
  if (!rawQueue || typeof rawQueue !== 'object') {
    return {
      state: 'empty',
      disabled,
      message: disabled
        ? '활성 방치 큐가 없으며 서버 정산이 비활성 상태입니다.'
        : '활성 방치 큐가 없습니다.',
    };
  }
  const q = rawQueue as Record<string, unknown>;
  const spotId = typeof q.spotId === 'string' ? q.spotId : '';
  const spotName = SPOT_NAME_BY_ID.get(spotId as SpotId) ?? (spotId || '알 수 없는 해역');
  const startedAtMs = typeof q.startedAtMs === 'number' && Number.isFinite(q.startedAtMs)
    ? q.startedAtMs
    : null;
  const elapsedText = startedAtMs !== null
    ? formatElapsedDuration(Date.now() - startedAtMs)
    : '확인 불가';
  return {
    state: 'active',
    spotName,
    elapsedText,
    disabled,
    message: `${spotName}에서 ${elapsedText} 경과 대기 중입니다.`,
  };
}

// 3구역: 낚시와 방치 (방치 시뮬레이터, 즉시 캐치와 천장/첫 경험 보장, 가방과 전시대, 도감 138종과 라이선스).
export default function TabFishingIdle({
  game,
  tools,
  accountInfo,
  query,
  docked = false,
  dispatch,
  setToast,
}: TabFishingIdleProps) {
  const phaseOverride = usePhaseOverride();
  const timeOverride = useTimeOverride();

  const [idleSpotId, setIdleSpotId] = useState<SpotId>(() => {
    const cur = currentSpotIdOf(game);
    return REGULAR_SPOTS.some(s => s.id === cur) ? cur : (REGULAR_SPOTS[0]?.id ?? 'sea');
  });
  const [idleMinutes, setIdleMinutes] = useState<number>(120);
  const [idleQueueInfo, setIdleQueueInfo] = useState<IdleQueueSummary | null>(null);

  const [catchSpotId, setCatchSpotId] = useState<SpotId>(() => {
    const cur = currentSpotIdOf(game);
    return REGULAR_SPOTS.some(s => s.id === cur) ? cur : (REGULAR_SPOTS[0]?.id ?? 'pond');
  });
  const [catchJudgment, setCatchJudgment] = useState<Judgment>('perfect');
  const [catchSummary, setCatchSummary] = useState<string | null>(null);

  const [pityFishId, setPityFishId] = useState<string>(DEV_FISH_LIST[0]?.id ?? 'all');

  const [fishFilter, setFishFilter] = useState<string>('');
  const [spawnFishId, setSpawnFishId] = useState<string>(DEV_FISH_LIST[0]?.id ?? '');
  const [spawnForm, setSpawnForm] = useState<SpawnForm>('normal');
  const [spawnCount, setSpawnCount] = useState<number>(1);
  const [spawnBig, setSpawnBig] = useState<boolean>(false);

  const [dexZone, setDexZone] = useState<string>('all');
  const [dexForm, setDexForm] = useState<DexForm>('both');
  const [dexBig, setDexBig] = useState<boolean>(false);
  const [dexIncludeNamed, setDexIncludeNamed] = useState<boolean>(true);

  const bagSummary = useMemo(() => bagCountSummary(game), [game]);
  const exhibitCount = useMemo(() => game.exhibit.filter(Boolean).length, [game.exhibit]);

  const filteredBagFish = useMemo(() => {
    const kw = fishFilter.trim().toLowerCase();
    if (!kw) return DEV_FISH_LIST;
    return DEV_FISH_LIST.filter(f =>
      `${f.name} ${f.zoneLabel} ${f.rarityLabel} ${f.id}`.toLowerCase().includes(kw),
    );
  }, [fishFilter]);

  const effectiveSpawnFishId = filteredBagFish.some(f => f.id === spawnFishId)
    ? spawnFishId
    : (filteredBagFish[0]?.id ?? '');

  const showIdle = matchesDevQuery(
    query,
    `방치 시뮬레이터 정산 보고서 타임머신 되감기 큐 valkey idle away ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showCatchSim = matchesDevQuery(
    query,
    `즉시 캐치 시뮬레이션 연속 포획 판정 어종 천장 첫 경험 보장 perfect good normal auto catch pity firstcatch ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showBag = matchesDevQuery(
    query,
    `가방 전시대 개체 생성 만석 잠금 비우기 월척 변이 bag exhibit spawn ${fishFilter}`,
  );
  const showDex = matchesDevQuery(
    query,
    `도감 채우기 초기화 라이선스 138종 1종 직전 네임드 월척 dex license ${DEV_ZONES.map(z => z.shortName).join(' ')}`,
  );

  const selectedPityVal = pityFishId === 'all' ? null : (game.pity[pityFishId] ?? 0);
  const targetLicenseZone = BOUNTY_ZONE_SET.has(dexZone as typeof DEV_ZONES[number]['id'])
    ? dexZone
    : 'pacific';
  const targetLicenseZoneLabel = DEV_ZONES.find(z => z.id === targetLicenseZone)?.shortName ?? targetLicenseZone;

  const firstCatchActive = game.firstCatch.pond.active || game.firstCatch.river.active;

  const handleIdleStatus = async () => {
    const res = await tools.runQa({ op: 'idle.status' }, '방치 큐 상태 조회');
    if (res.ok) {
      setIdleQueueInfo(parseIdleQueueStatus(res.data, res.msg));
    } else {
      setIdleQueueInfo({
        state: 'error',
        message: res.msg || res.error || '방치 큐 상태를 불러오지 못했습니다.',
      });
    }
  };

  const handleIdleClear = async () => {
    const res = await tools.runQa({ op: 'idle.clear' }, '방치 큐 해제');
    if (res.ok) {
      setIdleQueueInfo({
        state: 'empty',
        message: '방치 큐를 비웠습니다.',
      });
    }
  };

  const handleCatchSimulate = async (count: number) => {
    if (!dispatch) {
      const msg = '즉시 캐치 시뮬레이션 실패: dispatch가 연결되지 않았습니다.';
      setCatchSummary(msg);
      tools.pushLog(false, msg);
      setToast?.(msg, 'warn');
      return;
    }
    const spotMeta = REGULAR_SPOTS.find(s => s.id === catchSpotId);
    const spotName = spotMeta?.name ?? catchSpotId;
    const judgmentLabel = CATCH_JUDGMENTS.find(j => j.id === catchJudgment)?.label ?? catchJudgment;

    // 마을 밖 해역에서 게스트 상태라면 403 오류를 막기 위해 정식 계정으로 먼저 승격한다.
    if (accountInfo.isGuest && spotMeta && spotMeta.zone !== 'village') {
      const promoted = await tools.promoteTestAccount();
      if (!promoted) {
        const msg = `${spotName} 즉시 캐치 중단: 정식 계정 승격에 실패했습니다.`;
        setCatchSummary(msg);
        setToast?.(msg, 'warn');
        return;
      }
    }

    void tools.runScenario(`즉시 캐치 ${spotName} ${judgmentLabel} ${count}회`, async () => {
      // 해역 요구 배 단계보다 낮으면 422 spot-locked 오류를 막기 위해 먼저 배 단계를 승급한다.
      if (spotMeta && game.boat < spotMeta.requiredBoat) {
        const boatOk = await tools.runCommand(
          'stats.set',
          { boat: spotMeta.requiredBoat },
          `${spotName} 필요 배 ${spotMeta.requiredBoat}단계 자동 승급`,
        );
        if (!boatOk) {
          const msg = `${spotName} 즉시 캐치 중단: 필요 배 단계 승급에 실패했습니다.`;
          setCatchSummary(msg);
          return false;
        }
      }

      const activePhase = phaseOverride ?? timePhaseOf(timeOverride ?? new Date().toISOString());

      let okCount = 0;
      let variantCount = 0;
      let bigCount = 0;
      let newCount = 0;
      let ticketCount = 0;
      let lastFishName: string | null = null;
      let stopReason: string | null = null;

      for (let i = 0; i < count; i++) {
        try {
          const res = await Promise.resolve(
            dispatch({
              type: 'catch',
              spot: catchSpotId,
              judgment: catchJudgment,
              forcePhase: activePhase,
            }),
          );
          if (res.status !== 'ok') {
            stopReason = res.error;
            break;
          }
          okCount += 1;
          if (res.result.type === 'catch') {
            lastFishName = FISH_BY_ID.get(res.result.fishId)?.name ?? res.result.fishId;
            if (res.result.info.form === 'variant') variantCount += 1;
            if (res.result.info.isBig) bigCount += 1;
            if (res.result.info.isNew) newCount += 1;
            if (res.result.ticket) ticketCount += 1;
          }
        } catch (e) {
          stopReason = e instanceof Error ? e.message : String(e);
          break;
        }
      }

      const details: string[] = [];
      if (count === 1 && lastFishName) details.push(lastFishName);
      if (variantCount > 0) details.push(`변이 ${variantCount}`);
      if (bigCount > 0) details.push(`월척 ${bigCount}`);
      if (newCount > 0) details.push(`NEW ${newCount}`);
      if (ticketCount > 0) details.push(`도전권 ${ticketCount}`);
      const detailSuffix = details.length > 0 ? ` (${details.join(', ')})` : '';
      const failSuffix = stopReason ? ` / 중단: ${stopReason}` : '';
      const summary = `${spotName} ${judgmentLabel} ${okCount}/${count}회 성공${detailSuffix}${failSuffix}`;

      setCatchSummary(summary);
      const succeeded = okCount > 0 && stopReason === null;
      tools.pushLog(succeeded, `즉시 캐치: ${summary}`);
      setToast?.(`즉시 캐치: ${summary}`, succeeded ? undefined : 'warn');
      return succeeded;
    });
  };

  const handleLicenseOneShort = () => {
    void tools.runScenario(`${targetLicenseZoneLabel} 라이선스 1종 직전 세팅`, async () => {
      const candidates = DEV_FISH_LIST.filter(
        f => f.zone === targetLicenseZone && f.rarity !== 'legendary',
      );
      if (candidates.length === 0) {
        tools.pushLog(false, `${targetLicenseZoneLabel} 라이선스 대상 어종이 없습니다.`);
        return false;
      }
      const missingFish = candidates.find(f => f.rarity === 'common' && !f.night) ?? candidates[0];
      const today = new Date().toISOString().slice(0, 10);
      const nextDex: GameState['dex'] = { ...game.dex };
      for (const f of candidates) {
        if (f.id === missingFish.id) {
          delete nextDex[f.id];
          continue;
        }
        const prev = nextDex[f.id];
        if (!prev?.normal || prev.normal.count <= 0) {
          nextDex[f.id] = {
            ...prev,
            normal: { count: 1, maxSize: null, first: today },
          };
        }
      }
      const bounty = await tools.captureBounty();
      const snapshot: GameState = { ...game, dex: nextDex };
      await tools.runCommand(
        'snapshot.restore',
        bounty ? { snapshot, bounty } : { snapshot },
        `${targetLicenseZoneLabel} 라이선스 1종 직전 (${missingFish.name} 미발견)`,
      );
      return true;
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 1. 방치 시뮬레이터 */}
      {showIdle && (
        <DevSection
          title="방치 시뮬레이터"
          right={idleQueueInfo ? (
            <Badge
              tone={
                idleQueueInfo.state === 'active'
                  ? 'accent'
                  : idleQueueInfo.state === 'error'
                    ? 'danger'
                    : 'dim'
              }
              size="2xs"
            >
              {idleQueueInfo.state === 'active'
                ? '큐 대기 중'
                : idleQueueInfo.state === 'error'
                  ? '조회 실패'
                  : '큐 없음'}
            </Badge>
          ) : undefined}
          hint="지정한 해역과 방치 시간으로 즉시 정산하거나 백그라운드 복귀 큐를 제어합니다."
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              compact="sm"
              aria-label="방치 시뮬레이터 해역"
              className="flex-1 min-w-[160px]"
              value={idleSpotId}
              onChange={e => setIdleSpotId(e.target.value as SpotId)}
            >
              {REGULAR_SPOTS.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.zoneLabel})
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="방치 시간 선택">
              {IDLE_DURATIONS.map(d => (
                <ToggleChip
                  key={d.minutes}
                  size="sm"
                  variant="choice"
                  pressed={idleMinutes === d.minutes}
                  emphasis={idleMinutes === d.minutes}
                  disabled={tools.busy}
                  onClick={() => setIdleMinutes(d.minutes)}
                >
                  {d.label}
                </ToggleChip>
              ))}
            </div>
          </div>

          <DevChipRow>
            <DevChipButton
              variant="primary"
              disabled={tools.busy}
              onClick={() => void tools.launchAwayReport(idleSpotId, idleMinutes)}
            >
              방치 보고서 바로 열기
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'idle.rewindQueue', spotId: idleSpotId, durationMin: idleMinutes },
                `방치 큐 되감기 (${idleMinutes}분)`,
              )}
            >
              백그라운드 복귀 타임머신
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void handleIdleStatus()}
            >
              방치 큐 상태 조회
            </DevChipButton>
            <DevChipButton
              variant="danger"
              disabled={tools.busy}
              onClick={() => void handleIdleClear()}
            >
              방치 큐 해제
            </DevChipButton>
          </DevChipRow>

          {idleQueueInfo && (
            <div className="flex flex-wrap items-center justify-between gap-2 border border-line-dim/70 bg-bg px-2.5 py-1.5 text-2xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  tone={
                    idleQueueInfo.state === 'active'
                      ? 'accent'
                      : idleQueueInfo.state === 'error'
                        ? 'danger'
                        : 'dim'
                  }
                  size="2xs"
                >
                  {idleQueueInfo.state === 'active'
                    ? '대기 중'
                    : idleQueueInfo.state === 'error'
                      ? '오류'
                      : '없음'}
                </Badge>
                {idleQueueInfo.spotName && (
                  <span className="text-text font-semibold">{idleQueueInfo.spotName}</span>
                )}
                {idleQueueInfo.elapsedText && (
                  <span className="text-text-dim">경과 {idleQueueInfo.elapsedText}</span>
                )}
                {!idleQueueInfo.spotName && (
                  <span className="text-text-dim">{idleQueueInfo.message}</span>
                )}
              </div>
              {idleQueueInfo.disabled && (
                <Badge tone="orange" size="2xs">정산 비활성</Badge>
              )}
            </div>
          )}
        </DevSection>
      )}

      {/* 2. 즉시 캐치 시뮬레이션 + 어종 천장 + 첫 경험 보장 */}
      {showCatchSim && (
        <DevSection
          title="즉시 캐치 시뮬레이션"
          hint="선택한 해역의 배 단계와 계정 조건을 자동으로 맞춘 뒤 실제 포획 액션을 실행합니다."
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              compact="sm"
              aria-label="즉시 캐치 해역"
              className="flex-1 min-w-[160px]"
              value={catchSpotId}
              onChange={e => setCatchSpotId(e.target.value as SpotId)}
            >
              {REGULAR_SPOTS.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.zoneLabel}, 배{s.requiredBoat})
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="즉시 캐치 판정 선택">
              {CATCH_JUDGMENTS.map(item => (
                <ToggleChip
                  key={item.id}
                  size="sm"
                  variant="choice"
                  pressed={catchJudgment === item.id}
                  emphasis={catchJudgment === item.id}
                  disabled={tools.busy}
                  onClick={() => setCatchJudgment(item.id)}
                >
                  {item.label}
                </ToggleChip>
              ))}
            </div>
          </div>

          <DevChipRow>
            {CATCH_COUNTS.map(count => (
              <DevChipButton
                key={count}
                variant={count === 1 ? 'primary' : 'default'}
                disabled={tools.busy || !dispatch}
                onClick={() => void handleCatchSimulate(count)}
              >
                {count}회 캐치
              </DevChipButton>
            ))}
          </DevChipRow>

          {catchSummary && (
            <div className="border border-line-dim/70 bg-bg px-2.5 py-1.5 text-2xs text-text-dim break-all">
              {catchSummary}
            </div>
          )}

          {/* 어종 천장 */}
          <DevSubBlock
            title="어종 천장"
            right={selectedPityVal !== null ? (
              <Badge tone="gold" size="2xs">현재 누적 {selectedPityVal.toFixed(2)}</Badge>
            ) : undefined}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                compact="sm"
                aria-label="천장 대상 어종"
                className="flex-1 min-w-[160px]"
                value={pityFishId}
                onChange={e => setPityFishId(e.target.value)}
              >
                <option value="all">전체 어종 ({DEV_FISH_LIST.length}종)</option>
                {DEV_FISH_LIST.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.zoneLabel}, {f.rarityLabel})
                  </option>
                ))}
              </Select>
              <DevChipRow>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'pity.set',
                    { fishId: pityFishId, mode: 'almost' },
                    '어종 천장 임계 직전 설정',
                  )}
                >
                  임계 직전
                </DevChipButton>
                <DevChipButton
                  variant="accent"
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'pity.set',
                    { fishId: pityFishId, mode: 'ready' },
                    '어종 천장 확정 설정',
                  )}
                >
                  확정
                </DevChipButton>
                <DevChipButton
                  variant="danger"
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'pity.set',
                    { fishId: pityFishId, mode: 'reset' },
                    '어종 천장 초기화',
                  )}
                >
                  초기화
                </DevChipButton>
              </DevChipRow>
            </div>
          </DevSubBlock>

          {/* 첫 경험 보장 */}
          <DevSubBlock
            title="첫 경험 보장"
            right={(
              <DevLabel>
                연못 {game.firstCatch.pond.active ? `진행 (${game.firstCatch.pond.n}회)` : '완료'} / 강{' '}
                {game.firstCatch.river.active ? `진행 (${game.firstCatch.river.n}회)` : '완료'}
              </DevLabel>
            )}
          >
            <DevChipRow>
              <ToggleChip
                size="sm"
                variant="choice"
                pressed={firstCatchActive}
                emphasis={firstCatchActive}
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'firstCatch.set',
                  { reset: true },
                  '첫 경험 보장 초기화',
                )}
              >
                진행 중으로 초기화
              </ToggleChip>
              <ToggleChip
                size="sm"
                variant="choice"
                pressed={!firstCatchActive}
                emphasis={!firstCatchActive}
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'firstCatch.set',
                  { reset: false },
                  '첫 경험 보장 완료',
                )}
              >
                완료 처리
              </ToggleChip>
            </DevChipRow>
          </DevSubBlock>
        </DevSection>
      )}

      {/* 3. 가방과 전시대 */}
      {showBag && (
        <DevSection
          title="가방과 전시대"
          right={(
            <div className="flex flex-wrap items-center gap-1">
              <Badge tone={bagSummary.count >= bagSummary.cap ? 'danger' : 'gold'} size="2xs">
                가방 {bagSummary.count}/{bagSummary.cap}
              </Badge>
              <Badge tone="dim" size="2xs">잠금 {bagSummary.lockedCount}</Badge>
              <Badge tone="accent" size="2xs">전시대 {exhibitCount}/3</Badge>
            </div>
          )}
        >
          <DevSubBlock title={`가방 개체 생성 (${DEV_FISH_LIST.length}종)`} className="border-t-0 pt-0">
            <div className={cx('grid gap-1.5', docked ? 'grid-cols-1' : 'grid-cols-2 mobile:grid-cols-1')}>
              <TextInput
                compact="sm"
                value={fishFilter}
                placeholder="어종, 구역, 등급 검색"
                aria-label="가방 생성 어종 검색"
                onChange={e => setFishFilter(e.target.value)}
              />
              <Select
                compact="sm"
                aria-label="가방 생성 어종 선택"
                value={effectiveSpawnFishId}
                onChange={e => setSpawnFishId(e.target.value)}
              >
                {filteredBagFish.length === 0 ? (
                  <option value="">일치 어종 없음</option>
                ) : filteredBagFish.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.zoneLabel}, {f.rarityLabel}{f.night ? ', 밤' : ''})
                  </option>
                ))}
              </Select>
            </div>

            <DevChipRow className="justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1" role="group" aria-label="개체 폼 선택">
                  <ToggleChip
                    size="sm"
                    variant="choice"
                    pressed={spawnForm === 'normal'}
                    emphasis={spawnForm === 'normal'}
                    disabled={tools.busy}
                    onClick={() => setSpawnForm('normal')}
                  >
                    일반
                  </ToggleChip>
                  <ToggleChip
                    size="sm"
                    variant="choice"
                    pressed={spawnForm === 'variant'}
                    emphasis={spawnForm === 'variant'}
                    disabled={tools.busy}
                    onClick={() => setSpawnForm('variant')}
                  >
                    변이
                  </ToggleChip>
                </div>
                <NumberStepper
                  ariaLabel="생성 수량"
                  min={1}
                  max={50}
                  value={spawnCount}
                  onChange={setSpawnCount}
                />
                <ToggleChip
                  size="sm"
                  variant="toggle"
                  pressed={spawnBig}
                  emphasis={spawnBig}
                  disabled={tools.busy}
                  onClick={() => setSpawnBig(v => !v)}
                >
                  월척
                </ToggleChip>
              </div>
              <DevChipButton
                variant="primary"
                disabled={tools.busy || !effectiveSpawnFishId}
                onClick={() => void tools.runCommand(
                  'bag.spawn',
                  { fishId: effectiveSpawnFishId, form: spawnForm, count: spawnCount, big: spawnBig },
                  `가방 개체 생성 (${spawnCount}마리)`,
                )}
              >
                가방에 생성
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>

          <DevSubBlock title="가방 경계 원클릭">
            <DevChipRow>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.fillBoundary', { mode: 'almostFull' }, '가방 만석 -1')}
              >
                만석 -1
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.fillBoundary', { mode: 'exactFull' }, '가방 만석')}
              >
                만석
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.fillBoundary', { mode: 'lockedFull' }, '가방 전부 잠금 만석')}
              >
                전부 잠금 만석
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.clear', { includeLocked: false }, '잠금 제외 비우기')}
              >
                잠금 제외 비우기
              </DevChipButton>
              <DevChipButton
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.clear', { includeLocked: true }, '가방 전체 비우기')}
              >
                전체 비우기
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>

          <DevSubBlock title="전시대 3칸">
            <DevChipRow>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand('exhibit.set', { mode: 'fill3' }, '전시대 3칸 채우기')}
              >
                3칸 채우기
              </DevChipButton>
              <DevChipButton
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('exhibit.set', { mode: 'clear' }, '전시대 비우기')}
              >
                전시대 비우기
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>
        </DevSection>
      )}

      {/* 4. 도감 138종과 라이선스 */}
      {showDex && (
        <DevSection
          title={`도감 ${DEV_FISH_LIST.length}종과 라이선스`}
          hint="라이선스 1종 직전 세팅은 선택한 수배 구역(전체 또는 마을 선택 시 태평양)에서 전설 제외 1종만 미발견 상태로 둡니다."
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              compact="sm"
              aria-label="도감 대상 구역"
              className="flex-1 min-w-[160px]"
              value={dexZone}
              onChange={e => setDexZone(e.target.value)}
            >
              <option value="all">전체 구역 ({DEV_FISH_LIST.length}종)</option>
              {DEV_ZONES.map(z => (
                <option key={z.id} value={z.id}>
                  {z.shortName}{z.isBountyZone ? ' (수배 구역)' : ''}
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="도감 폼 선택">
              <ToggleChip
                size="sm"
                variant="choice"
                pressed={dexForm === 'both'}
                emphasis={dexForm === 'both'}
                onClick={() => setDexForm('both')}
              >
                일반+변이
              </ToggleChip>
              <ToggleChip
                size="sm"
                variant="choice"
                pressed={dexForm === 'normal'}
                emphasis={dexForm === 'normal'}
                onClick={() => setDexForm('normal')}
              >
                일반만
              </ToggleChip>
              <ToggleChip
                size="sm"
                variant="choice"
                pressed={dexForm === 'variant'}
                emphasis={dexForm === 'variant'}
                onClick={() => setDexForm('variant')}
              >
                변이만
              </ToggleChip>
            </div>
          </div>

          <DevChipRow className="justify-between">
            <div className="flex items-center gap-1.5">
              <ToggleChip
                size="sm"
                variant="toggle"
                pressed={dexBig}
                emphasis={dexBig}
                onClick={() => setDexBig(v => !v)}
              >
                월척
              </ToggleChip>
              <ToggleChip
                size="sm"
                variant="toggle"
                pressed={dexIncludeNamed}
                emphasis={dexIncludeNamed}
                onClick={() => setDexIncludeNamed(v => !v)}
              >
                네임드 포함
              </ToggleChip>
            </div>

            <DevChipRow>
              <DevChipButton
                variant="primary"
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'dex.fill',
                  { zone: dexZone, form: dexForm, big: dexBig, includeNamed: dexIncludeNamed },
                  '도감 채우기',
                )}
              >
                도감 채우기
              </DevChipButton>
              <DevChipButton
                variant="accent"
                disabled={tools.busy}
                onClick={handleLicenseOneShort}
              >
                라이선스 1종 직전 ({targetLicenseZoneLabel})
              </DevChipButton>
              <DevChipButton
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'dex.reset',
                  { zone: dexZone, includeNamed: dexIncludeNamed },
                  '도감 초기화',
                )}
              >
                초기화
              </DevChipButton>
            </DevChipRow>
          </DevChipRow>
        </DevSection>
      )}

      {!showIdle && !showCatchSim && !showBag && !showDex && (
        <Note className="my-0">검색 조건에 맞는 낚시나 방치 항목이 없습니다.</Note>
      )}
    </div>
  );
}

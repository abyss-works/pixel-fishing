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
import Button from '../../ui/Button';
import CheckToggle from '../../ui/CheckToggle';
import Divider from '../../ui/Divider';
import Field from '../../ui/Field';
import Inset from '../../ui/Inset';
import Note from '../../ui/Note';
import NumberStepper from '../../ui/NumberStepper';
import Panel from '../../ui/Panel';
import PillButton from '../../ui/PillButton';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import type { Notify } from '../../ui/hud/messageFeed';
import type { DevTabProps } from './panelPosition';

export type { DevTabProps } from './panelPosition';

export interface TabFishingIdleProps extends DevTabProps {
  dispatch?: (action: GameAction) => MaybePromise<DispatchResult>;
  setToast?: Notify;
}

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const BOUNTY_ZONE_SET = new Set(DEV_ZONES.filter(z => z.isBountyZone).map(z => z.id));
const FISH_BY_ID = new Map(DEV_FISH_LIST.map(f => [f.id, f] as const));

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

// 3구역: 낚시와 방치 (즉시 캐치 시뮬레이션·방치 시뮬레이터·천장/첫경험·가방/전시대·도감 138종).
export default function TabFishingIdle({ game, tools, query, dispatch, setToast }: TabFishingIdleProps) {
  const phaseOverride = usePhaseOverride();
  const timeOverride = useTimeOverride();
  const [catchSpotId, setCatchSpotId] = useState<SpotId>(() => {
    const cur = currentSpotIdOf(game);
    return REGULAR_SPOTS.some(s => s.id === cur) ? cur : (REGULAR_SPOTS[0]?.id ?? 'pond');
  });
  const [catchJudgment, setCatchJudgment] = useState<Judgment>('perfect');
  const [catchSummary, setCatchSummary] = useState<string | null>(null);

  const [idleSpotId, setIdleSpotId] = useState<SpotId>(() => {
    const cur = currentSpotIdOf(game);
    return REGULAR_SPOTS.some(s => s.id === cur) ? cur : (REGULAR_SPOTS[0]?.id ?? 'sea');
  });
  const [idleMinutes, setIdleMinutes] = useState<number>(120);
  const [idleStatusText, setIdleStatusText] = useState<string | null>(null);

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

  const q = query.trim().toLowerCase();
  const match = (text: string) => !q || text.toLowerCase().includes(q);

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

  const showCatchSim = match(
    `즉시 캐치 시뮬레이션 연속 포획 판정 perfect good normal auto catch ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showIdle = match(
    `방치 시뮬레이터 정산 보고서 타임머신 되감기 큐 idle away ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showPity = match('어종 천장 첫 경험 보장 pity firstcatch 임계 확정 초기화');
  const showBag = match(
    `가방 전시대 개체 생성 만석 잠금 비우기 월척 변이 bag exhibit spawn ${fishFilter}`,
  );
  const showDex = match(
    `도감 채우기 초기화 라이선스 1종 직전 네임드 월척 dex license ${DEV_ZONES.map(z => z.shortName).join(' ')}`,
  );

  const selectedPityVal = pityFishId === 'all' ? null : (game.pity[pityFishId] ?? 0);
  const targetLicenseZone = BOUNTY_ZONE_SET.has(dexZone as typeof DEV_ZONES[number]['id'])
    ? dexZone
    : 'pacific';
  const targetLicenseZoneLabel = DEV_ZONES.find(z => z.id === targetLicenseZone)?.shortName ?? targetLicenseZone;

  const handleCatchSimulate = (count: number) => {
    if (!dispatch) {
      const msg = '즉시 캐치 시뮬레이션 실패 — dispatch 미연결';
      setCatchSummary(msg);
      tools.pushLog(false, msg);
      setToast?.(msg, 'warn');
      return;
    }
    const spotMeta = REGULAR_SPOTS.find(s => s.id === catchSpotId);
    const spotName = spotMeta?.name ?? catchSpotId;
    const judgmentLabel = CATCH_JUDGMENTS.find(j => j.id === catchJudgment)?.label ?? catchJudgment;
    void tools.runScenario(`즉시 캐치 ${spotName} ${judgmentLabel} ${count}회`, async () => {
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
      const detailSuffix = details.length > 0 ? ` (${details.join(' · ')})` : '';
      const failSuffix = stopReason ? ` — 중단: ${stopReason}` : '';
      const summary = `${spotName} ${judgmentLabel} ${okCount}/${count}회 성공${detailSuffix}${failSuffix}`;

      setCatchSummary(summary);
      const succeeded = okCount > 0 && stopReason === null;
      tools.pushLog(succeeded, `즉시 캐치: ${summary}`);
      setToast?.(`즉시 캐치: ${summary}`, succeeded ? undefined : 'warn');
      return succeeded;
    });
  };

  const handleIdleStatus = async () => {
    const res = await tools.runQa({ op: 'idle.status' }, '방치 큐 상태 조회');
    if (res.ok) {
      const extra = res.data ? ` · ${JSON.stringify(res.data)}` : '';
      setIdleStatusText(`${res.msg}${extra}`);
    } else {
      setIdleStatusText(`조회 실패: ${res.msg || res.error}`);
    }
  };

  const handleIdleClear = async () => {
    const res = await tools.runQa({ op: 'idle.clear' }, '방치 큐 해제');
    if (res.ok) setIdleStatusText(null);
  };

  const handleLicenseOneShort = () => {
    void tools.runScenario(`${targetLicenseZoneLabel} 라이선스 1종 직전 세팅`, async () => {
      const candidates = DEV_FISH_LIST.filter(
        f => f.zone === targetLicenseZone && f.rarity !== 'legendary',
      );
      if (candidates.length === 0) {
        tools.pushLog(false, `${targetLicenseZoneLabel} 라이선스 대상 어종이 없다.`);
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
      {/* 0. 즉시 캐치 시뮬레이션 */}
      {showCatchSim && (
        <Panel title="즉시 캐치 시뮬레이션" className="gap-2">
          <Field label="대상 해역">
            <Select
              compact="sm"
              aria-label="즉시 캐치 해역"
              value={catchSpotId}
              onChange={e => setCatchSpotId(e.target.value as SpotId)}
            >
              {REGULAR_SPOTS.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.zoneLabel} · 배{s.requiredBoat})
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="즉시 캐치 판정 선택">
            {CATCH_JUDGMENTS.map(item => (
              <PillButton
                key={item.id}
                type="button"
                active={catchJudgment === item.id}
                aria-pressed={catchJudgment === item.id}
                onClick={() => setCatchJudgment(item.id)}
              >
                {item.label}
              </PillButton>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CATCH_COUNTS.map(count => (
              <Button
                key={count}
                type="button"
                size="sm"
                variant={count === 1 ? 'primary' : 'default'}
                disabled={tools.busy || !dispatch}
                onClick={() => handleCatchSimulate(count)}
              >
                {count}회 캐치
              </Button>
            ))}
          </div>

          {catchSummary && (
            <Inset tone="deep" border="line" className="p-2 text-2xs text-text-dim break-all">
              {catchSummary}
            </Inset>
          )}
          <Note size="2xs" className="my-0">
            지정한 해역과 판정으로 실제 포획 액션을 연속 실행한다. 현재 낮/밤 설정이 반영된다.
          </Note>
        </Panel>
      )}

      {/* 1. 방치 시뮬레이터 */}
      {showIdle && (
        <Panel title="방치 시뮬레이터" className="gap-2">
          <Field label="방치 해역">
            <Select
              compact="sm"
              aria-label="방치 시뮬레이터 해역"
              value={idleSpotId}
              onChange={e => setIdleSpotId(e.target.value as SpotId)}
            >
              {REGULAR_SPOTS.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.zoneLabel})
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="방치 시간 선택">
            {IDLE_DURATIONS.map(d => (
              <PillButton
                key={d.minutes}
                type="button"
                active={idleMinutes === d.minutes}
                aria-pressed={idleMinutes === d.minutes}
                onClick={() => setIdleMinutes(d.minutes)}
              >
                {d.label}
              </PillButton>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={tools.busy}
              onClick={() => void tools.launchAwayReport(idleSpotId, idleMinutes)}
            >
              즉시 정산 후 보고서 열기
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'idle.rewindQueue', spotId: idleSpotId, durationMin: idleMinutes },
                `방치 큐 되감기 (${idleMinutes}분)`,
              )}
            >
              백그라운드 복귀 타임머신(되감기)
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={tools.busy}
              onClick={() => void handleIdleStatus()}
            >
              방치 큐 상태 조회
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={tools.busy}
              onClick={() => void handleIdleClear()}
            >
              방치 큐 해제
            </Button>
          </div>

          {idleStatusText && (
            <Inset tone="deep" border="line" className="p-2 text-2xs text-text-dim break-all">
              {idleStatusText}
            </Inset>
          )}
        </Panel>
      )}

      {/* 2. 어종 천장 & 첫 경험 보장 */}
      {showPity && (
        <Panel title="어종 천장 · 첫 경험 보장" className="gap-2.5">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-text-dim">어종 천장 (pity.set)</span>
              {selectedPityVal !== null && (
                <Badge tone="gold" size="2xs">현재 누적 {selectedPityVal.toFixed(2)}</Badge>
              )}
            </div>
            <Select
              compact="sm"
              aria-label="천장 대상 어종"
              value={pityFishId}
              onChange={e => setPityFishId(e.target.value)}
            >
              <option value="all">전체 어종 ({DEV_FISH_LIST.length}종)</option>
              {DEV_FISH_LIST.map(f => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.zoneLabel} · {f.rarityLabel})
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'pity.set',
                  { fishId: pityFishId, mode: 'almost' },
                  '어종 천장 임계 직전 설정',
                )}
              >
                임계 직전
              </Button>
              <Button
                type="button"
                size="xs"
                variant="primary"
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'pity.set',
                  { fishId: pityFishId, mode: 'ready' },
                  '어종 천장 확정 설정',
                )}
              >
                확정
              </Button>
              <Button
                type="button"
                size="xs"
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'pity.set',
                  { fishId: pityFishId, mode: 'reset' },
                  '어종 천장 초기화',
                )}
              >
                초기화
              </Button>
            </div>
          </div>

          <Divider className="my-0.5" />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5 text-xs">
              <span className="text-text">첫 경험 보장 (firstCatch.set)</span>
              <span className="text-2xs text-text-dim">
                연못 {game.firstCatch.pond.active ? `진행 (${game.firstCatch.pond.n}회)` : '완료'}
                {' · '}
                강 {game.firstCatch.river.active ? `진행 (${game.firstCatch.river.n}회)` : '완료'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'firstCatch.set',
                  { reset: true },
                  '첫 경험 보장 초기화',
                )}
              >
                초기화
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'firstCatch.set',
                  { reset: false },
                  '첫 경험 보장 완료',
                )}
              >
                완료
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {/* 3. 가방과 전시대 */}
      {showBag && (
        <Panel title="가방과 전시대" className="gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge tone={bagSummary.count >= bagSummary.cap ? 'danger' : 'gold'} size="xs">
              가방 {bagSummary.count}/{bagSummary.cap}
            </Badge>
            <Badge tone="dim" size="xs">잠금 {bagSummary.lockedCount}</Badge>
            <Badge tone="accent" size="xs">전시대 {exhibitCount}/3</Badge>
          </div>

          {/* 개체 생성 */}
          <Inset tone="deep" border="line" className="p-2 flex flex-col gap-2">
            <span className="text-xs font-semibold text-text">가방 개체 생성 (138종)</span>
            <TextInput
              compact="sm"
              value={fishFilter}
              placeholder="어종·구역·등급 검색 필터"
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
                  {f.name} ({f.zoneLabel} · {f.rarityLabel}{f.night ? ' · 밤' : ''})
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1" role="group" aria-label="개체 폼 선택">
                <PillButton
                  type="button"
                  active={spawnForm === 'normal'}
                  aria-pressed={spawnForm === 'normal'}
                  onClick={() => setSpawnForm('normal')}
                >
                  일반
                </PillButton>
                <PillButton
                  type="button"
                  active={spawnForm === 'variant'}
                  aria-pressed={spawnForm === 'variant'}
                  onClick={() => setSpawnForm('variant')}
                >
                  변이
                </PillButton>
              </div>
              <NumberStepper
                ariaLabel="생성 수량"
                min={1}
                max={50}
                value={spawnCount}
                onChange={setSpawnCount}
              />
              <CheckToggle
                checked={spawnBig}
                onChange={setSpawnBig}
                label="월척"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="primary"
              full
              disabled={tools.busy || !effectiveSpawnFishId}
              onClick={() => void tools.runCommand(
                'bag.spawn',
                { fishId: effectiveSpawnFishId, form: spawnForm, count: spawnCount, big: spawnBig },
                `가방 개체 생성 (${spawnCount}마리)`,
              )}
            >
              가방에 생성
            </Button>
          </Inset>

          {/* 가방 경계 원클릭 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-text-dim">가방 경계 원클릭</span>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.fillBoundary', { mode: 'almostFull' }, '가방 만석 -1')}
              >
                만석 -1
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.fillBoundary', { mode: 'exactFull' }, '가방 만석')}
              >
                만석
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.fillBoundary', { mode: 'lockedFull' }, '가방 전부 잠금 만석')}
              >
                전부 잠금 만석
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.clear', { includeLocked: false }, '잠금 제외 비우기')}
              >
                잠금 제외 비우기
              </Button>
              <Button
                type="button"
                size="xs"
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bag.clear', { includeLocked: true }, '가방 전체 비우기')}
              >
                전체 비우기
              </Button>
            </div>
          </div>

          <Divider className="my-0.5" />

          {/* 전시대 3칸 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-text-dim">전시대 3칸</span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('exhibit.set', { mode: 'fill3' }, '전시대 3칸 채우기')}
              >
                3칸 채우기
              </Button>
              <Button
                type="button"
                size="xs"
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('exhibit.set', { mode: 'clear' }, '전시대 비우기')}
              >
                비우기
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {/* 4. 도감 (138종) */}
      {showDex && (
        <Panel title={`도감 (${DEV_FISH_LIST.length}종)`} className="gap-2">
          <Field label="대상 구역">
            <Select
              compact="sm"
              aria-label="도감 대상 구역"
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
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="도감 폼 선택">
              <PillButton
                type="button"
                active={dexForm === 'both'}
                aria-pressed={dexForm === 'both'}
                onClick={() => setDexForm('both')}
              >
                일반+변이
              </PillButton>
              <PillButton
                type="button"
                active={dexForm === 'normal'}
                aria-pressed={dexForm === 'normal'}
                onClick={() => setDexForm('normal')}
              >
                일반만
              </PillButton>
              <PillButton
                type="button"
                active={dexForm === 'variant'}
                aria-pressed={dexForm === 'variant'}
                onClick={() => setDexForm('variant')}
              >
                변이만
              </PillButton>
            </div>
            <div className="flex items-center gap-3">
              <CheckToggle checked={dexBig} onChange={setDexBig} label="월척" />
              <CheckToggle checked={dexIncludeNamed} onChange={setDexIncludeNamed} label="네임드 포함" />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={tools.busy}
              onClick={() => void tools.runCommand(
                'dex.fill',
                { zone: dexZone, form: dexForm, big: dexBig, includeNamed: dexIncludeNamed },
                '도감 채우기',
              )}
            >
              도감 채우기
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={tools.busy}
              onClick={() => void tools.runCommand(
                'dex.reset',
                { zone: dexZone, includeNamed: dexIncludeNamed },
                '도감 초기화',
              )}
            >
              초기화
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={tools.busy}
              onClick={handleLicenseOneShort}
            >
              라이선스 1종 직전 세팅 ({targetLicenseZoneLabel})
            </Button>
          </div>
          <Note size="2xs" className="my-0">
            라이선스 1종 직전 세팅은 선택한 수배 구역(전체·마을 선택 시 태평양)에서 전설 제외 1종만 미발견 상태로 둔다.
          </Note>
        </Panel>
      )}

      {!showCatchSim && !showIdle && !showPity && !showBag && !showDex && (
        <Note className="my-0">검색 조건에 맞는 낚시·방치 항목이 없다.</Note>
      )}
    </div>
  );
}

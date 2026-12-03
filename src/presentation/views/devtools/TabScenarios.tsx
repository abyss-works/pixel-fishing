import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { BaseId } from '../../../game/content/places';
import type { SpotId } from '../../../game/content/spots';
import {
  DEV_BASES,
  DEV_NAMED_LIST,
  DEV_POTIONS,
  DEV_SPOTS,
  clampNamedWoundSelection,
  currentSpotIdOf,
  namedWoundOptionsOf,
  resolveNamedWoundArg,
  spotPowerInfo,
  spotPowerPlan,
} from '../../../features/devtools/model/catalogs';
import type { DevWoundSelection, SpotPowerMode } from '../../../features/devtools/model/catalogs';
import { DEV_PRESETS, STAGE_PRESETS, filterPresets } from '../../../features/devtools/model/presets';
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import Inset from '../../ui/Inset';
import Note from '../../ui/Note';
import Panel from '../../ui/Panel';
import PillButton from '../../ui/PillButton';
import Select from '../../ui/Select';
import TitledCell from '../../ui/TitledCell';
import type { DevTabProps } from './panelPosition';

export type { DevTabProps } from './panelPosition';

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const BOUNTY_PORTS = DEV_BASES.filter(b => b.hasBounty);
const STAGE_IDS = new Set(STAGE_PRESETS.map(p => p.id));
const STAGE_AND_QA_PRESETS = DEV_PRESETS.filter(
  p => !p.id.startsWith('named-ready:') && !p.id.startsWith('relic-ready:'),
);

const AWAY_DURATIONS = [
  { minutes: 30, label: '30분' },
  { minutes: 120, label: '2시간' },
  { minutes: 480, label: '8시간' },
] as const;

const POWER_COMPARE_MODES: readonly { mode: SpotPowerMode; label: string }[] = [
  { mode: 'under1', label: '미달' },
  { mode: 'exact', label: '딱렙 일치' },
  { mode: 'good', label: '초과 GOOD' },
  { mode: 'perfect', label: '초과 PERFECT' },
];

function DevScenarioCard({
  title,
  badge,
  badgeTone = 'gold',
  hint,
  children,
}: {
  title: string;
  badge?: string;
  badgeTone?: 'gold' | 'accent' | 'orange' | 'dim';
  hint: string;
  children: ReactNode;
}) {
  return (
    <Inset tone="base" border="line" className="p-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-gold">{title}</span>
        {badge && <Badge tone={badgeTone} size="2xs">{badge}</Badge>}
      </div>
      <Note size="2xs" className="my-0">{hint}</Note>
      {children}
    </Inset>
  );
}

// 1구역: 원클릭 QA 시나리오 + 성장 단계 정확 덮어쓰기 프리셋 + 시간 경계 초기화.
export default function TabScenarios({
  game,
  tools,
  accountInfo,
  query,
  onAutoCollapse,
  onOpenOverlay,
}: DevTabProps) {
  const [namedQuestId, setNamedQuestId] = useState<string>(
    () => DEV_NAMED_LIST[0]?.questId ?? 'pacific-named-megalodon',
  );
  const [wounds, setWounds] = useState<DevWoundSelection>('keep');

  const [powerSpotId, setPowerSpotId] = useState<SpotId>(() => {
    const svalbard = REGULAR_SPOTS.find(s => s.id === 'svalbard');
    return svalbard?.id ?? REGULAR_SPOTS[0]?.id ?? 'pond';
  });

  const [relicPortId, setRelicPortId] = useState<BaseId>(
    () => BOUNTY_PORTS[0]?.id ?? 'harbor',
  );

  const [awaySpotId, setAwaySpotId] = useState<SpotId>(() => {
    const cur = currentSpotIdOf(game);
    return REGULAR_SPOTS.some(s => s.id === cur) ? cur : (REGULAR_SPOTS[0]?.id ?? 'sea');
  });
  const [awayMinutes, setAwayMinutes] = useState<number>(120);

  const q = query.trim().toLowerCase();
  const match = (keywords: string) => !q || keywords.toLowerCase().includes(q);

  const woundOptions = useMemo(() => namedWoundOptionsOf(namedQuestId), [namedQuestId]);
  const handleSelectNamed = (nextQuestId: string) => {
    setNamedQuestId(nextQuestId);
    setWounds(prev => clampNamedWoundSelection(prev, nextQuestId));
  };

  const powerInfo = useMemo(() => spotPowerInfo(game, powerSpotId), [game, powerSpotId]);
  const visiblePresets = useMemo(
    () => filterPresets(STAGE_AND_QA_PRESETS, query, 'all'),
    [query],
  );

  const showNamedCard = match(
    `네임드 결투 바로 열기 상처 조우 named duel ${DEV_NAMED_LIST.map(n => `${n.name} ${n.zoneLabel}`).join(' ')}`,
  );
  const showPowerCard = match(
    `해역 파워 비교 세팅 미달 딱렙 초과 good perfect 스발바르 power ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showRelicCard = match(
    `수배판 유물 강화 5상태 비교 항구 bounty relic artifact ${BOUNTY_PORTS.map(b => b.name).join(' ')}`,
  );
  const showGuildCard = match('길드 1인 탈퇴 재가입 샌드박스 다인 길드원 더미 시딩 guild sandbox');
  const showAwayCard = match(
    `방치 결과 보고서 바로 열기 즉시 정산 idle away report ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showBoundaryCard = match('시간 경계 다음 날 06:00 kst 일일 초기화 시뮬레이션 daily fortune potions namedpity 운세 비약 천장');

  const hasAnyScenarioCard = showNamedCard || showPowerCard || showRelicCard || showGuildCard || showAwayCard;

  const handlePowerCompare = (mode: SpotPowerMode, modeLabel: string) => {
    const spotMeta = REGULAR_SPOTS.find(s => s.id === powerSpotId);
    const spotName = spotMeta?.name ?? powerSpotId;
    void tools.runScenario(
      `${spotName} 파워 ${modeLabel} + 이동`,
      async () => {
        const plan = spotPowerPlan(game, powerSpotId, mode);
        const args: Record<string, unknown> = { rod: plan.rod };
        if (plan.fame !== undefined) args.fame = plan.fame;
        if (plan.boat !== undefined) args.boat = plan.boat;
        const ok = await tools.runCommand('stats.set', args, `${spotName} 파워 ${modeLabel} 설정`);
        if (!ok) return false;
        const nextGame = {
          ...game,
          rod: plan.rod,
          fame: plan.fame ?? game.fame,
          boat: plan.boat ?? game.boat,
        };
        await tools.teleportSpotAuto(
          powerSpotId,
          true,
          nextGame,
          plan.boat !== undefined ? { skipBoatCheck: true } : undefined,
        );
        onAutoCollapse();
        return true;
      },
      { autoCollapse: true },
    );
  };

  const handleGuildSandbox = () => {
    void tools.runScenario(
      '길드 1인 탈퇴·재가입 샌드박스',
      async () => {
        const seeded = await tools.runQa({ op: 'guild.seedPublic' }, '공개 더미 길드 시딩');
        if (!seeded.ok) return false;
        const joined = await tools.runQa(
          { op: 'guild.joinSandbox', role: 'member', memberCount: 4 },
          '다인 길드원 샌드박스 가입',
        );
        if (!joined.ok) return false;
        onOpenOverlay?.('guild');
        onAutoCollapse();
        return true;
      },
      { autoCollapse: true },
    );
  };

  const handleDailyReset = () => {
    void tools.runScenario('다음 날 06:00 KST 일일 초기화', async () => {
      const qaRes = await tools.runQa({ op: 'daily.resetAll' }, '일일 초기화 (06:00 KST)');
      if (!qaRes.ok) return false;
      await tools.runCommand('namedPity.set', { resetAll: true }, '네임드 천장·상처 초기화');
      for (const potion of DEV_POTIONS) {
        if (game.potions[potion.id]) {
          await tools.runCommand('potion.set', { id: potion.id, active: false }, `${potion.name} 해제`);
        }
      }
      return true;
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 5개 핵심 QA 원클릭 시나리오 */}
      {hasAnyScenarioCard && (
        <TitledCell title="핵심 QA 원클릭 시나리오">
          <div className="flex flex-col gap-2">
            {showNamedCard && (
              <DevScenarioCard
                title="네임드 결투 바로 열기"
                badge="자동 접힘"
                badgeTone="accent"
                hint="상처 횟수와 네임드 도전권을 세팅한 뒤 결투 창을 바로 연다."
              >
                <Select
                  compact="sm"
                  aria-label="결투 네임드 선택"
                  value={namedQuestId}
                  onChange={e => handleSelectNamed(e.target.value)}
                >
                  {DEV_NAMED_LIST.map(n => (
                    <option key={n.questId} value={n.questId}>
                      {n.name} ({n.zoneLabel} · HP {n.hp})
                    </option>
                  ))}
                </Select>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1 min-w-0" role="group" aria-label="네임드 상처 횟수">
                    <span className="text-2xs text-text-dim mr-1 shrink-0">상처</span>
                    {woundOptions.map(opt => (
                      <PillButton
                        key={String(opt)}
                        type="button"
                        active={wounds === opt}
                        aria-pressed={wounds === opt}
                        onClick={() => setWounds(opt)}
                      >
                        {opt === 'keep' ? '유지' : opt}
                      </PillButton>
                    ))}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={tools.busy}
                    onClick={() => void tools.launchNamedDuel(namedQuestId, resolveNamedWoundArg(wounds))}
                  >
                    결투 창 바로 열기
                  </Button>
                </div>
                {accountInfo.isGuest && (
                  <Note tone="warn" size="2xs" className="my-0">
                    게스트 계정은 도전권 발급 전 정식 계정 승격이 필요하다.
                  </Note>
                )}
              </DevScenarioCard>
            )}

            {showPowerCard && (
              <DevScenarioCard
                title="해역 파워 비교 세팅"
                badge="스탯+이동"
                badgeTone="gold"
                hint="명성 보너스를 역산해 목표 파워 구간에 정확히 맞춘 뒤 해당 해역으로 바로 이동한다."
              >
                <Select
                  compact="sm"
                  aria-label="파워 비교 해역 선택"
                  value={powerSpotId}
                  onChange={e => setPowerSpotId(e.target.value as SpotId)}
                >
                  {REGULAR_SPOTS.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.zoneLabel} · 요구 파워 {s.powerReq} / Lv{s.requiredRod})
                    </option>
                  ))}
                </Select>
                <div className="flex flex-wrap items-center justify-between gap-1 text-2xs text-text-dim">
                  <span>
                    현재 합산 <b className="pf-accent text-text">{powerInfo.currentPower}</b>
                    {' '}(기본 {powerInfo.basePower} + 명성 +{powerInfo.fameBonus}) / 요구 {powerInfo.reqPower}
                  </span>
                  <span className="text-gold">{powerInfo.powerZonesSummary}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {POWER_COMPARE_MODES.map(item => (
                    <Button
                      key={item.mode}
                      type="button"
                      size="xs"
                      disabled={tools.busy}
                      onClick={() => handlePowerCompare(item.mode, item.label)}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>
              </DevScenarioCard>
            )}

            {showRelicCard && (
              <DevScenarioCard
                title="수배판 유물 강화 5상태 비교"
                badge="자동 접힘"
                badgeTone="accent"
                hint="미보유·강화 가능·재료 부족·최대 레벨·전설 Lv1 5상태를 세팅하고 선택한 항구의 수배판을 연다."
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Select
                    compact="sm"
                    aria-label="유물 비교 항구 선택"
                    className="flex-1 min-w-0"
                    value={relicPortId}
                    onChange={e => setRelicPortId(e.target.value as BaseId)}
                  >
                    {BOUNTY_PORTS.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.zoneLabel})
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={tools.busy}
                    onClick={() => void tools.launchRelicCompare(relicPortId)}
                  >
                    세팅 후 수배판 열기
                  </Button>
                </div>
              </DevScenarioCard>
            )}

            {showGuildCard && (
              <DevScenarioCard
                title="길드 1인 탈퇴·재가입 샌드박스"
                badge="자동 접힘"
                badgeTone="accent"
                hint="공개 더미 길드를 시딩하고 다인 길드원 샌드박스에 가입한 뒤 길드 창을 연다."
              >
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  full
                  disabled={tools.busy}
                  onClick={handleGuildSandbox}
                >
                  더미 길드 시딩 + 다인 길드원 가입 후 길드 창 열기
                </Button>
                {accountInfo.isGuest && (
                  <Note tone="warn" size="2xs" className="my-0">
                    길드 샌드박스는 정식 계정에서 동작한다.
                  </Note>
                )}
              </DevScenarioCard>
            )}

            {showAwayCard && (
              <DevScenarioCard
                title="방치 결과 보고서 바로 열기"
                badge="자동 접힘"
                badgeTone="accent"
                hint="지정한 해역과 방치 시간으로 즉시 정산해 복귀 보고서 창을 연다."
              >
                <Select
                  compact="sm"
                  aria-label="방치 보고서 해역 선택"
                  value={awaySpotId}
                  onChange={e => setAwaySpotId(e.target.value as SpotId)}
                >
                  {REGULAR_SPOTS.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.zoneLabel})
                    </option>
                  ))}
                </Select>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1" role="group" aria-label="방치 보고서 시간">
                    {AWAY_DURATIONS.map(d => (
                      <PillButton
                        key={d.minutes}
                        type="button"
                        active={awayMinutes === d.minutes}
                        aria-pressed={awayMinutes === d.minutes}
                        onClick={() => setAwayMinutes(d.minutes)}
                      >
                        {d.label}
                      </PillButton>
                    ))}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={tools.busy}
                    onClick={() => void tools.launchAwayReport(awaySpotId, awayMinutes)}
                  >
                    즉시 정산 후 보고서 열기
                  </Button>
                </div>
              </DevScenarioCard>
            )}
          </div>
        </TitledCell>
      )}

      {/* 성장 단계 정확 덮어쓰기 프리셋 */}
      {visiblePresets.length > 0 && (
        <Panel title="성장 단계 · QA 패키지 프리셋" className="gap-2">
          <div className="flex items-center justify-between gap-2">
            <Note size="2xs" className="my-0">
              고스펙 계정에서도 골드·명성·배·낚싯대를 하향 포함 정확히 덮어쓴다.
            </Note>
            <Badge tone="accent" size="2xs">하향 덮어쓰기 지원</Badge>
          </div>
          <div className="flex flex-col gap-1.5">
            {visiblePresets.map(preset => (
              <Inset
                key={preset.id}
                tone="deep"
                border="line"
                className="p-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-text">{preset.label}</span>
                    {STAGE_IDS.has(preset.id) && (
                      <Badge tone="gold" size="2xs">단계 덮어쓰기</Badge>
                    )}
                  </div>
                  <span className="text-2xs text-text-dim">{preset.hint}</span>
                </div>
                <Button
                  type="button"
                  size="xs"
                  disabled={tools.busy}
                  onClick={() => void tools.runPreset(preset, { game })}
                >
                  적용
                </Button>
              </Inset>
            ))}
          </div>
        </Panel>
      )}

      {/* 시간 경계 */}
      {showBoundaryCard && (
        <Panel title="시간 경계 시뮬레이션" className="gap-2">
          <Note size="2xs" className="my-0">
            일일 한도(수배·길드·운세)를 초기화하고 활성 비약과 네임드 천장·상처를 함께 비운다.
          </Note>
          <Button
            type="button"
            size="sm"
            variant="accent"
            full
            disabled={tools.busy}
            onClick={handleDailyReset}
          >
            다음 날 06:00 KST 일일 초기화 시뮬레이션
          </Button>
        </Panel>
      )}

      {!hasAnyScenarioCard && visiblePresets.length === 0 && !showBoundaryCard && (
        <Note className="my-0">검색 조건에 맞는 시나리오나 프리셋이 없다.</Note>
      )}
    </div>
  );
}

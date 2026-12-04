import { useMemo, useState } from 'react';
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
import type { DevWoundSelection, SpotPowerMode, SpotPowerStatus } from '../../../features/devtools/model/catalogs';
import { DEV_PRESETS, STAGE_PRESETS, filterPresets } from '../../../features/devtools/model/presets';
import Badge from '../../ui/Badge';
import { cx } from '../../ui/cx';
import Note from '../../ui/Note';
import Select from '../../ui/Select';
import ToggleChip from '../../ui/ToggleChip';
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

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const BOUNTY_PORTS = DEV_BASES.filter(b => b.hasBounty);
const STAGE_IDS = new Set(STAGE_PRESETS.map(p => p.id));
const EXTRA_PRESETS = DEV_PRESETS.filter(
  p => !STAGE_IDS.has(p.id) && !p.id.startsWith('named-ready:') && !p.id.startsWith('relic-ready:'),
);

const STAGE_SHORT_LABELS: Record<string, string> = {
  'starter-pond': '초반 연못 게스트',
  'mid-indian-kitchen': '중반 인도양 요리',
  'late-arctic-icebreaker': '후반 북극해 쇄빙선',
  'all-clear': '전 구역 완주',
};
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

function cleanPresetLabel(label: string): string {
  return label.replace(/\u00b7/g, ' ').replace(/\s+/g, ' ').trim();
}

function powerStatusTone(status: SpotPowerStatus): 'danger' | 'gold' | 'accent' {
  if (status === 'under') return 'danger';
  if (status === 'good') return 'accent';
  return 'gold';
}

// 1구역: 원클릭 QA 시나리오 6종 2열 격자 + 성장 단계 덮어쓰기 프리셋 스트립.
export default function TabScenarios({
  game,
  tools,
  accountInfo,
  query,
  onAutoCollapse,
  onOpenOverlay,
  docked = false,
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

  const [selectedExtraPresetId, setSelectedExtraPresetId] = useState<string>(
    () => EXTRA_PRESETS[0]?.id ?? '',
  );

  const woundOptions = useMemo(() => namedWoundOptionsOf(namedQuestId), [namedQuestId]);
  const handleSelectNamed = (nextQuestId: string) => {
    setNamedQuestId(nextQuestId);
    setWounds(prev => clampNamedWoundSelection(prev, nextQuestId));
  };

  const powerInfo = useMemo(() => spotPowerInfo(game, powerSpotId), [game, powerSpotId]);

  const visibleStagePresets = useMemo(
    () => filterPresets(STAGE_PRESETS, query, 'all'),
    [query],
  );
  const visibleExtraPresets = useMemo(
    () => filterPresets(EXTRA_PRESETS, query, 'all'),
    [query],
  );

  const effectiveExtraPreset = useMemo(() => {
    if (visibleExtraPresets.length === 0) return null;
    return visibleExtraPresets.find(p => p.id === selectedExtraPresetId) ?? visibleExtraPresets[0];
  }, [visibleExtraPresets, selectedExtraPresetId]);

  const showNamedCard = matchesDevQuery(
    query,
    `네임드 결투 바로 열기 상처 조우 named duel ${DEV_NAMED_LIST.map(n => `${n.name} ${n.zoneLabel}`).join(' ')}`,
  );
  const showPowerCard = matchesDevQuery(
    query,
    `해역 파워 4단 비교 세팅 미달 딱렙 초과 good perfect 스발바르 power ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showRelicCard = matchesDevQuery(
    query,
    `수배판 유물 5상태 비교 강화 항구 bounty relic artifact ${BOUNTY_PORTS.map(b => b.name).join(' ')}`,
  );
  const showGuildCard = matchesDevQuery(
    query,
    '길드 1인 탈퇴 재가입 샌드박스 다인 길드원 더미 시딩 guild sandbox',
  );
  const showAwayCard = matchesDevQuery(
    query,
    `방치 결과 보고서 바로 열기 즉시 정산 idle away report ${REGULAR_SPOTS.map(s => s.name).join(' ')}`,
  );
  const showBoundaryCard = matchesDevQuery(
    query,
    '06시 일일 초기화 시뮬레이션 시간 경계 다음 날 kst daily fortune potions namedpity 운세 비약 천장',
  );

  const hasAnyScenarioCard = showNamedCard
    || showPowerCard
    || showRelicCard
    || showGuildCard
    || showAwayCard
    || showBoundaryCard;
  const hasAnyPreset = visibleStagePresets.length > 0 || visibleExtraPresets.length > 0;

  const handlePowerCompare = (mode: SpotPowerMode, modeLabel: string) => {
    const spotMeta = REGULAR_SPOTS.find(s => s.id === powerSpotId);
    const spotName = spotMeta?.name ?? powerSpotId;
    void tools.runScenario(
      `${spotName} 파워 ${modeLabel} 이동`,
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

  const handleGuildSandbox = async () => {
    if (accountInfo.isGuest) {
      tools.pushLog(false, '정식 계정 전용 기능입니다. [정식 승격] 후 실행하세요');
      return;
    }
    void tools.runScenario(
      '길드 1인 탈퇴와 재가입 샌드박스',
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
    void tools.runScenario('06시 일일 초기화 시뮬레이션', async () => {
      const qaRes = await tools.runQa({ op: 'daily.resetAll' }, '일일 초기화 (06:00 KST)');
      if (!qaRes.ok) return false;
      await tools.runCommand('namedPity.set', { resetAll: true }, '네임드 천장과 상처 초기화');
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
      {hasAnyScenarioCard && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-xs font-bold text-gold tracking-wide">핵심 QA 원클릭 시나리오</span>
            <DevLabel>창을 여는 시나리오는 실행 후 미니 바로 접힙니다.</DevLabel>
          </div>

          <div className={cx('grid gap-2.5', docked ? 'grid-cols-1' : 'grid-cols-2 mobile:grid-cols-1')}>
            {showNamedCard && (
              <DevSection
                title="네임드 결투 바로 열기"
                right={<Badge tone="named" size="2xs">자동 접힘</Badge>}
                hint="상처 횟수와 도전권을 준비하고 결투 창을 바로 엽니다."
              >
                <Select
                  compact="sm"
                  aria-label="결투 네임드 선택"
                  value={namedQuestId}
                  onChange={e => handleSelectNamed(e.target.value)}
                >
                  {DEV_NAMED_LIST.map(n => (
                    <option key={n.questId} value={n.questId}>
                      {n.name} ({n.zoneLabel}, HP {n.hp})
                    </option>
                  ))}
                </Select>
                <DevChipRow className="justify-between">
                  <div className="flex flex-wrap items-center gap-1 min-w-0" role="group" aria-label="네임드 상처 횟수">
                    <DevLabel className="mr-0.5 shrink-0">상처</DevLabel>
                    {woundOptions.map(opt => (
                      <ToggleChip
                        key={String(opt)}
                        size="sm"
                        variant="choice"
                        pressed={wounds === opt}
                        emphasis={wounds === opt}
                        disabled={tools.busy}
                        onClick={() => setWounds(opt)}
                      >
                        {opt === 'keep' ? '유지' : opt}
                      </ToggleChip>
                    ))}
                  </div>
                  <DevChipButton
                    variant="accent"
                    disabled={tools.busy}
                    onClick={() => void tools.launchNamedDuel(namedQuestId, resolveNamedWoundArg(wounds))}
                  >
                    결투 창 바로 열기
                  </DevChipButton>
                </DevChipRow>
                {accountInfo.isGuest && (
                  <Note tone="warn" size="2xs" className="my-0">
                    게스트 계정이면 실행 시 정식 계정으로 자동 승격합니다.
                  </Note>
                )}
              </DevSection>
            )}

            {showPowerCard && (
              <DevSection
                title="해역 파워 4단 비교"
                right={(
                  <Badge tone={powerStatusTone(powerInfo.status)} size="2xs" pixel>
                    {powerInfo.currentPower} / {powerInfo.reqPower}
                  </Badge>
                )}
                hint="명성 보너스를 역산해 목표 파워로 맞춘 뒤 해역으로 이동합니다."
              >
                <Select
                  compact="sm"
                  aria-label="파워 비교 해역 선택"
                  value={powerSpotId}
                  onChange={e => setPowerSpotId(e.target.value as SpotId)}
                >
                  {REGULAR_SPOTS.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.zoneLabel}, 요구 {s.powerReq} / Lv{s.requiredRod})
                    </option>
                  ))}
                </Select>
                <DevChipRow>
                  {POWER_COMPARE_MODES.map(item => (
                    <DevChipButton
                      key={item.mode}
                      variant={item.mode === 'perfect' ? 'accent' : 'default'}
                      disabled={tools.busy}
                      onClick={() => handlePowerCompare(item.mode, item.label)}
                    >
                      {item.label}
                    </DevChipButton>
                  ))}
                </DevChipRow>
              </DevSection>
            )}

            {showRelicCard && (
              <DevSection
                title="수배판 유물 5상태 비교"
                right={<Badge tone="gold" size="2xs">자동 접힘</Badge>}
                hint="미보유, 강화 가능, 재료 부족, 최대, 전설 상태를 맞추고 수배판을 엽니다."
              >
                <Select
                  compact="sm"
                  aria-label="유물 비교 항구 선택"
                  value={relicPortId}
                  onChange={e => setRelicPortId(e.target.value as BaseId)}
                >
                  {BOUNTY_PORTS.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.zoneLabel})
                    </option>
                  ))}
                </Select>
                <DevChipRow className="justify-end">
                  <DevChipButton
                    variant="accent"
                    disabled={tools.busy}
                    onClick={() => void tools.launchRelicCompare(relicPortId)}
                  >
                    세팅 후 수배판 열기
                  </DevChipButton>
                </DevChipRow>
              </DevSection>
            )}

            {showGuildCard && (
              <DevSection
                title="길드 1인 탈퇴와 재가입"
                right={<Badge tone="guild" size="2xs">샌드박스</Badge>}
                hint="공개 더미 길드를 만들고 다인 길드원으로 가입한 뒤 길드 창을 엽니다."
              >
                <DevChipRow className="justify-between">
                  <DevLabel>
                    {accountInfo.isGuest ? '게스트 상태에서는 미니 바에서 정식 승격 후 실행합니다.' : '정식 계정으로 즉시 실행합니다.'}
                  </DevLabel>
                  <DevChipButton
                    variant="accent"
                    disabled={tools.busy}
                    onClick={() => void handleGuildSandbox()}
                  >
                    샌드박스 후 길드 열기
                  </DevChipButton>
                </DevChipRow>
              </DevSection>
            )}

            {showAwayCard && (
              <DevSection
                title="방치 결과 보고서 바로 열기"
                right={<Badge tone="accent" size="2xs">자동 접힘</Badge>}
                hint="지정한 해역과 방치 시간으로 즉시 정산해 보고서 창을 엽니다."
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
                <DevChipRow className="justify-between">
                  <div className="flex items-center gap-1" role="group" aria-label="방치 보고서 시간">
                    {AWAY_DURATIONS.map(d => (
                      <ToggleChip
                        key={d.minutes}
                        size="sm"
                        variant="choice"
                        pressed={awayMinutes === d.minutes}
                        emphasis={awayMinutes === d.minutes}
                        disabled={tools.busy}
                        onClick={() => setAwayMinutes(d.minutes)}
                      >
                        {d.label}
                      </ToggleChip>
                    ))}
                  </div>
                  <DevChipButton
                    variant="accent"
                    disabled={tools.busy}
                    onClick={() => void tools.launchAwayReport(awaySpotId, awayMinutes)}
                  >
                    즉시 정산 후 보고서 열기
                  </DevChipButton>
                </DevChipRow>
              </DevSection>
            )}

            {showBoundaryCard && (
              <DevSection
                title="06시 일일 초기화 시뮬레이션"
                right={<Badge tone="accent" size="2xs">시간 경계</Badge>}
                hint="일일 수배, 길드, 운세 한도와 활성 비약, 네임드 상처를 함께 비웁니다."
              >
                <DevChipRow className="justify-end">
                  <DevChipButton
                    variant="accent"
                    disabled={tools.busy}
                    onClick={handleDailyReset}
                  >
                    다음 날 06:00 일일 초기화 실행
                  </DevChipButton>
                </DevChipRow>
              </DevSection>
            )}
          </div>
        </div>
      )}

      {hasAnyPreset && (
        <DevSection
          title="성장 단계 덮어쓰기 프리셋"
          right={<Badge tone="accent" size="2xs">하향 덮어쓰기 지원</Badge>}
          hint="고스펙 계정에서도 골드, 명성, 배, 낚싯대를 지정 단계로 정확히 덮어씁니다."
        >
          {visibleStagePresets.length > 0 && (
            <DevChipRow>
              {visibleStagePresets.map(preset => (
                <DevChipButton
                  key={preset.id}
                  disabled={tools.busy}
                  title={cleanPresetLabel(preset.hint)}
                  onClick={() => void tools.runPreset(preset, { game })}
                >
                  {STAGE_SHORT_LABELS[preset.id] ?? cleanPresetLabel(preset.label)}
                </DevChipButton>
              ))}
            </DevChipRow>
          )}

          {visibleExtraPresets.length > 0 && effectiveExtraPreset && (
            <DevSubBlock title="추가 QA 패키지 프리셋">
              <div className="flex items-center gap-1.5 mobile:flex-col mobile:items-stretch">
                <Select
                  compact="sm"
                  aria-label="추가 QA 프리셋 선택"
                  className="flex-1 min-w-0"
                  value={effectiveExtraPreset.id}
                  onChange={e => setSelectedExtraPresetId(e.target.value)}
                >
                  {visibleExtraPresets.map(preset => (
                    <option key={preset.id} value={preset.id}>
                      {cleanPresetLabel(preset.label)}
                    </option>
                  ))}
                </Select>
                <DevChipButton
                  variant="primary"
                  disabled={tools.busy}
                  onClick={() => void tools.runPreset(effectiveExtraPreset, { game })}
                >
                  적용
                </DevChipButton>
              </div>
              <DevLabel>{cleanPresetLabel(effectiveExtraPreset.hint)}</DevLabel>
            </DevSubBlock>
          )}
        </DevSection>
      )}

      {!hasAnyScenarioCard && !hasAnyPreset && (
        <Note className="my-0">검색 조건에 맞는 시나리오나 프리셋이 없습니다.</Note>
      )}
    </div>
  );
}

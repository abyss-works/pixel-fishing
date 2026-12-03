import { useMemo, useState } from 'react';
import type { HatSource } from '../../../game/content/wardrobe';
import type { GameState } from '../../../game/rules/logic';
import type { DevAccountInfo } from '../../../features/devtools/model/bridge';
import {
  DEV_ACHIEVEMENTS,
  DEV_ACHIEVEMENT_COUNTER_KEYS,
  DEV_BOAT_SKINS,
  DEV_BONUS_SERIES,
  DEV_COSTUMES,
  DEV_HATS,
  DEV_LOOK_PRESETS,
  DEV_NAMED_LIST,
  DEV_OUTFITS,
  DEV_ZONES,
} from '../../../features/devtools/model/catalogs';
import type { DevPreset } from '../../../features/devtools/model/presets';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import Badge from '../../ui/Badge';
import Note from '../../ui/Note';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import ToggleChip from '../../ui/ToggleChip';
import {
  DevChipButton,
  DevChipRow,
  DevLabel,
  DevSection,
  DevSubBlock,
  matchesDevQuery,
} from './DevSection';

export interface TabWardrobeAchProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  query: string;
  onAutoCollapse: () => void;
}

type HatSourceFilter = 'all' | HatSource;

const HAT_SOURCE_FILTERS: readonly { id: HatSourceFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'gold', label: '상점' },
  { id: 'achievement', label: '업적' },
  { id: 'event', label: '이벤트' },
];

const HAT_SOURCE_LABEL: Record<HatSource, string> = {
  gold: '상점',
  achievement: '업적',
  event: '이벤트',
};

const NAMED_CLEAR_COUNTS = [0, 1, 5, 10] as const;
const HAT_BATCH_CHUNK = 40;

const COUNTER_LABELS: Readonly<Record<string, string>> = {
  'sell.gold': '판매 골드 누적',
  'energy.spent': '생명의 기운 소모',
  'catch.perfect': '퍼펙트 판정 포획',
  'catch.auto': '자동 낚시 포획',
  'catch.bait': '미끼 적용 포획',
  'catch.lunch': '도시락 적용 포획',
  'named.flawless': '네임드 무상처 토벌',
  'manual.total': '수동 전체 포획',
  'manual.legendary.total': '수동 전설 포획',
  'manual.variant.total': '수동 돌연변이 포획',
};

const ZONE_NAME_MAP = new Map(DEV_ZONES.map(z => [z.id as string, z.shortName] as const));

function formatCounterName(key: string): string {
  const direct = COUNTER_LABELS[key];
  if (direct) return direct;
  if (key.startsWith('manual.total.')) {
    const zoneName = ZONE_NAME_MAP.get(key.slice('manual.total.'.length)) ?? '지정 구역';
    return `수동 ${zoneName} 전체 포획`;
  }
  if (key.startsWith('manual.variant.')) {
    const zoneName = ZONE_NAME_MAP.get(key.slice('manual.variant.'.length)) ?? '지정 구역';
    return `수동 ${zoneName} 돌연변이 포획`;
  }
  return '누적 기록 항목';
}

/** 6구역: 옷장과 업적 */
export default function TabWardrobeAch({
  game,
  tools,
  accountInfo,
  query,
  onAutoCollapse: _onAutoCollapse,
}: TabWardrobeAchProps) {
  const [hatFilter, setHatFilter] = useState<HatSourceFilter>('all');
  const [selectedHatId, setSelectedHatId] = useState(() => DEV_HATS[0]?.id ?? '');
  const [selectedOutfitId, setSelectedOutfitId] = useState(() => DEV_OUTFITS[1]?.id ?? DEV_OUTFITS[0]?.id ?? 'base');
  const [namedQuestId, setNamedQuestId] = useState(() => DEV_NAMED_LIST[0]?.questId ?? '');
  const [bonusSeriesId, setBonusSeriesId] = useState(() => DEV_BONUS_SERIES[0]?.id ?? '');
  const [counterKey, setCounterKey] = useState(() => DEV_ACHIEVEMENT_COUNTER_KEYS[0]?.key ?? 'sell.gold');
  const [counterRaw, setCounterRaw] = useState('0');
  const [achTarget, setAchTarget] = useState('all');

  const filteredHats = useMemo(
    () => DEV_HATS.filter(h => hatFilter === 'all' || h.source === hatFilter),
    [hatFilter],
  );
  const effectiveHatId = filteredHats.some(h => h.id === selectedHatId)
    ? selectedHatId
    : (filteredHats[0]?.id ?? '');

  const selectedNamed = useMemo(
    () => DEV_NAMED_LIST.find(n => n.questId === namedQuestId) ?? DEV_NAMED_LIST[0],
    [namedQuestId],
  );

  const selectedBonusSeries = useMemo(
    () => DEV_BONUS_SERIES.find(s => s.id === bonusSeriesId) ?? DEV_BONUS_SERIES[0],
    [bonusSeriesId],
  );
  const bonusCurrentValue = selectedBonusSeries
    ? (game.achievementCounters[selectedBonusSeries.counterKey] ?? 0)
    : 0;
  const bonusCurrentStep = selectedBonusSeries
    ? selectedBonusSeries.tiers.filter(t => bonusCurrentValue >= t.target).length
    : 0;
  const bonusMidTier = selectedBonusSeries
    ? selectedBonusSeries.tiers[Math.floor((selectedBonusSeries.tiers.length - 1) / 2)]
    : undefined;
  const bonusMaxTier = selectedBonusSeries
    ? selectedBonusSeries.tiers[selectedBonusSeries.tiers.length - 1]
    : undefined;

  const parsedCounter = useMemo(() => {
    const trimmed = counterRaw.trim();
    if (!trimmed) return { valid: false as const, value: 0 };
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0) return { valid: false as const, value: 0 };
    return { valid: true as const, value: n };
  }, [counterRaw]);

  const wardrobeKeywords = useMemo(
    () => [
      '옷장 모자 상점 업적 이벤트 해금 회수 착용 의상 전신 코스튬 눈사람 강태공 세트 배 스킨 뗏목 기본 외형 색상 프리셋',
      ...DEV_HATS.map(h => h.name),
      ...DEV_OUTFITS.map(o => o.name),
      ...DEV_COSTUMES.map(c => c.name),
      ...DEV_BOAT_SKINS.map(s => s.name),
      ...DEV_LOOK_PRESETS.map(p => p.name),
    ].join(' '),
    [],
  );
  const achievementKeywords = useMemo(
    () => [
      '업적 93종 네임드 다회 토벌 횟수 누적 보너스 단계 맞춤 카운터 수령 가능 완료 재평가 초기화',
      ...DEV_NAMED_LIST.map(n => `${n.name} ${n.zoneLabel}`),
      ...DEV_BONUS_SERIES.map(s => s.label),
      ...DEV_ACHIEVEMENTS.map(a => `${a.name} ${a.desc}`),
    ].join(' '),
    [],
  );

  const showWardrobe = matchesDevQuery(query, wardrobeKeywords);
  const showAchievements = matchesDevQuery(query, achievementKeywords);

  // 출처별 모자 목록은 debugBatch 상한(50건)을 넘지 않도록 40건씩 나누어 순차 적용한다.
  const unlockHatsBySource = async (source: HatSource) => {
    const targets = DEV_HATS.filter(h => h.source === source);
    if (targets.length === 0) return;
    const sourceLabel = HAT_SOURCE_LABEL[source];
    for (let i = 0; i < targets.length; i += HAT_BATCH_CHUNK) {
      const chunk = targets.slice(i, i + HAT_BATCH_CHUNK);
      const batchIndex = Math.floor(i / HAT_BATCH_CHUNK) + 1;
      const label = `${sourceLabel} 모자 전체 해금`;
      const preset: DevPreset = {
        id: `dev-hat-source-${source}-${batchIndex}`,
        label,
        hint: label,
        zone: 'all',
        tags: [],
        plan: () => ({
          ok: true,
          steps: chunk.map(h => ({
            kind: 'debug',
            command: 'hat.set',
            args: { hat: h.id, owned: true },
          })),
        }),
      };
      await tools.runPreset(preset, { game });
    }
  };

  const unlockAndWearHat = (hatId: string) => {
    const hat = DEV_HATS.find(h => h.id === hatId);
    const label = `${hat?.name ?? '모자'} 착용`;
    const preset: DevPreset = {
      id: `dev-hat-wear-${hatId}`,
      label,
      hint: label,
      zone: 'all',
      tags: [],
      plan: () => ({
        ok: true,
        steps: [
          { kind: 'debug', command: 'hat.set', args: { hat: hatId, owned: true } },
          { kind: 'debug', command: 'look.set', args: { hat: hatId } },
        ],
      }),
    };
    void tools.runPreset(preset, { game });
  };

  const setNamedMultiClears = async (questId: string, name: string, count: number) => {
    const res = await tools.runQa(
      { op: 'bounty.setNamedClearCount', questId, count },
      `${name} 토벌 횟수 ${count}회`,
    );
    if (res.ok) {
      await tools.runCommand('achievement.evaluate', { id: 'all', status: 'recompute' }, '업적 재평가');
    }
  };

  const currentOutfitName = DEV_OUTFITS.find(o => o.id === game.look.outfit)?.name ?? '기본 의상';
  const currentHatName = game.look.hat
    ? (DEV_HATS.find(h => h.id === game.look.hat)?.name ?? '착용 중')
    : '없음';
  const currentBoatSkinName = game.look.boatSkin
    ? (DEV_BOAT_SKINS.find(s => s.id === game.look.boatSkin)?.name ?? '착용 중')
    : '기본 외형';
  const currentCounterValue = game.achievementCounters[counterKey] ?? 0;
  const selectedCounterLabel = formatCounterName(counterKey);
  const selectedAchLabel = achTarget === 'all'
    ? '전체 업적'
    : (DEV_ACHIEVEMENTS.find(a => a.id === achTarget)?.name ?? '선택 업적');

  let claimableCount = 0;
  let claimedCount = 0;
  for (const a of DEV_ACHIEVEMENTS) {
    const status = game.achievements[a.id];
    if (status === 'claimable') claimableCount += 1;
    else if (status === 'claimed') claimedCount += 1;
  }

  return (
    <div className="flex flex-col gap-3">
      {showWardrobe && (
        <DevSection
          title="옷장과 외형 치장"
          right={
            <Badge tone="accent" size="xs">
              모자 {game.hats.length}/{DEV_HATS.length}
            </Badge>
          }
          hint="출처별 모자 일괄 해금과 의상, 전신 코스튬, 배 스킨, 색상 프리셋을 바로 적용할 수 있습니다."
        >
          <DevChipRow>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void unlockHatsBySource('gold')}
            >
              상점 모자 전체 해금
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void unlockHatsBySource('achievement')}
            >
              업적 모자 전체 해금
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void unlockHatsBySource('event')}
            >
              이벤트 모자 전체 해금
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy || game.hats.length === 0}
              onClick={() => void tools.runCommand('hat.set', { hat: 'all', owned: false }, '모자 전체 회수')}
            >
              모자 회수
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy || game.look.hat === null}
              onClick={() => void tools.runCommand('look.set', { hat: null }, '모자 벗기')}
            >
              모자 벗기
            </DevChipButton>
          </DevChipRow>

          <DevSubBlock
            title="개별 모자 선택"
            right={<span className="text-2xs text-text-dim">착용: <b className="text-text">{currentHatName}</b></span>}
          >
            <DevChipRow>
              {HAT_SOURCE_FILTERS.map(f => (
                <ToggleChip
                  key={f.id}
                  size="sm"
                  variant="choice"
                  pressed={hatFilter === f.id}
                  emphasis={hatFilter === f.id}
                  onClick={() => setHatFilter(f.id)}
                >
                  {f.label}
                </ToggleChip>
              ))}
            </DevChipRow>
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                compact="sm"
                className="flex-1 min-w-40"
                aria-label="모자 선택"
                value={effectiveHatId}
                onChange={e => setSelectedHatId(e.target.value)}
              >
                {filteredHats.map(h => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({HAT_SOURCE_LABEL[h.source]}{game.hats.includes(h.id) ? ', 보유' : ''})
                  </option>
                ))}
              </Select>
              <DevChipButton
                disabled={tools.busy || !effectiveHatId}
                onClick={() => {
                  const hat = DEV_HATS.find(h => h.id === effectiveHatId);
                  void tools.runCommand('hat.set', { hat: effectiveHatId, owned: true }, `${hat?.name ?? '모자'} 해금`);
                }}
              >
                해금
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy || !effectiveHatId}
                onClick={() => unlockAndWearHat(effectiveHatId)}
              >
                착용
              </DevChipButton>
            </div>
          </DevSubBlock>

          <DevSubBlock
            title={`의상 ${DEV_OUTFITS.length}종`}
            right={
              <span className="text-2xs text-text-dim">
                착용: <b className="text-text">{currentOutfitName}</b> ({game.outfits.length + 1}/{DEV_OUTFITS.length})
              </span>
            }
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                compact="sm"
                className="flex-1 min-w-36"
                aria-label="의상 선택"
                value={selectedOutfitId}
                onChange={e => setSelectedOutfitId(e.target.value)}
              >
                {DEV_OUTFITS.map(o => {
                  const owned = o.source === 'starter' || game.outfits.includes(o.id);
                  return (
                    <option key={o.id} value={o.id}>
                      {o.name}{owned ? ' (보유)' : ''}
                    </option>
                  );
                })}
              </Select>
              <DevChipButton
                disabled={tools.busy || !selectedOutfitId}
                onClick={() =>
                  void tools.runCommand(
                    'outfit.set',
                    { id: selectedOutfitId, owned: true, wear: true },
                    `${DEV_OUTFITS.find(o => o.id === selectedOutfitId)?.name ?? '의상'} 착용`,
                  )}
              >
                착용
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand('outfit.set', { id: 'all', owned: true }, '의상 전체 해금')}
              >
                전체 해금
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy || game.outfits.length === 0}
                onClick={() => void tools.runCommand('outfit.set', { id: 'all', owned: false }, '의상 전체 회수')}
              >
                회수
              </DevChipButton>
            </div>
          </DevSubBlock>

          <DevSubBlock
            title="전신 코스튬과 배 스킨"
            right={<span className="text-2xs text-text-dim">배 외형: <b className="text-text">{currentBoatSkinName}</b></span>}
          >
            <DevChipRow>
              <DevLabel>코스튬</DevLabel>
              {DEV_COSTUMES.map(costume => {
                const equipped = game.look.costume === costume.id;
                return (
                  <ToggleChip
                    key={costume.id}
                    size="sm"
                    variant="choice"
                    pressed={equipped}
                    emphasis={equipped}
                    disabled={tools.busy}
                    onClick={() =>
                      void tools.runCommand(
                        'costume.set',
                        { id: costume.id, owned: true, wear: true },
                        `${costume.name} 착용`,
                      )}
                  >
                    {costume.name}
                  </ToggleChip>
                );
              })}
              <DevChipButton
                variant="ghost"
                disabled={tools.busy || !game.look.costume}
                onClick={() => void tools.runCommand('look.set', { costume: null }, '코스튬 벗기')}
              >
                벗기
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy || game.costumes.length === 0}
                onClick={() => void tools.runCommand('costume.set', { id: 'all', owned: false }, '코스튬 회수')}
              >
                회수
              </DevChipButton>
            </DevChipRow>

            <DevChipRow>
              <DevLabel>배 스킨</DevLabel>
              {DEV_BOAT_SKINS.map(skin => {
                const equipped = game.look.boatSkin === skin.id;
                return (
                  <ToggleChip
                    key={skin.id}
                    size="sm"
                    variant="choice"
                    pressed={equipped}
                    emphasis={equipped}
                    disabled={tools.busy}
                    onClick={() =>
                      void tools.runCommand(
                        'boatSkin.set',
                        { id: skin.id, owned: true, wear: true },
                        `${skin.name} 착용`,
                      )}
                  >
                    {skin.name}
                  </ToggleChip>
                );
              })}
              <ToggleChip
                size="sm"
                variant="choice"
                pressed={!game.look.boatSkin}
                emphasis={!game.look.boatSkin}
                disabled={tools.busy || !game.look.boatSkin}
                onClick={() => void tools.runCommand('look.set', { boatSkin: null }, '기본 배 외형 복귀')}
              >
                기본 외형
              </ToggleChip>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy || game.boatSkins.length === 0}
                onClick={() => void tools.runCommand('boatSkin.set', { id: 'all', owned: false }, '배 스킨 회수')}
              >
                회수
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>

          <DevSubBlock title="색상 프리셋">
            <DevChipRow>
              {DEV_LOOK_PRESETS.map(p => {
                const active = game.look.shirt === p.shirt && game.look.pants === p.pants;
                return (
                  <ToggleChip
                    key={p.name}
                    size="sm"
                    variant="choice"
                    pressed={active}
                    emphasis={active}
                    disabled={tools.busy}
                    onClick={() =>
                      void tools.runCommand('look.set', { shirt: p.shirt, pants: p.pants }, `색상 프리셋 (${p.name})`)}
                  >
                    {p.name}
                  </ToggleChip>
                );
              })}
            </DevChipRow>
          </DevSubBlock>
        </DevSection>
      )}

      {showAchievements && (
        <DevSection
          title={`업적 ${DEV_ACHIEVEMENTS.length}종과 네임드 다회 토벌`}
          right={
            <div className="flex items-center gap-1.5">
              <Badge tone={claimableCount > 0 ? 'gold' : 'dim'} size="xs">
                수령 가능 {claimableCount}
              </Badge>
              <Badge tone="dim" size="xs">
                완료 {claimedCount}
              </Badge>
            </div>
          }
        >
          <DevSubBlock
            title="네임드 다회 토벌 횟수"
            right={<Badge tone="named" size="xs">네임드 {DEV_NAMED_LIST.length}종</Badge>}
            className="border-t-0 pt-0"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                compact="sm"
                className="flex-1 min-w-40"
                aria-label="다회 토벌 대상 네임드 선택"
                value={selectedNamed?.questId ?? ''}
                onChange={e => setNamedQuestId(e.target.value)}
              >
                {DEV_NAMED_LIST.map(n => (
                  <option key={n.questId} value={n.questId}>
                    {n.name} ({n.zoneLabel})
                  </option>
                ))}
              </Select>
              {selectedNamed && NAMED_CLEAR_COUNTS.map(count => (
                <DevChipButton
                  key={count}
                  disabled={tools.busy}
                  onClick={() => void setNamedMultiClears(selectedNamed.questId, selectedNamed.name, count)}
                >
                  {count}회
                </DevChipButton>
              ))}
            </div>
            {accountInfo.isGuest && (
              <Note size="2xs" className="my-0">
                네임드 다회 토벌 횟수는 정식 계정에서 서버에 저장됩니다.
              </Note>
            )}
          </DevSubBlock>

          {selectedBonusSeries && bonusMidTier && bonusMaxTier && (
            <DevSubBlock
              title="누적 보너스 단계 맞춤"
              right={
                <Badge tone={bonusCurrentStep > 0 ? 'gold' : 'dim'} size="xs">
                  {bonusCurrentStep}/{selectedBonusSeries.tiers.length}단계 ({bonusCurrentValue.toLocaleString('ko-KR')})
                </Badge>
              }
            >
              <Select
                compact="sm"
                aria-label="누적 보너스 계열 선택"
                value={selectedBonusSeries.id}
                onChange={e => setBonusSeriesId(e.target.value)}
              >
                {DEV_BONUS_SERIES.map(series => {
                  const cur = game.achievementCounters[series.counterKey] ?? 0;
                  const done = series.tiers.filter(t => cur >= t.target).length;
                  return (
                    <option key={series.id} value={series.id}>
                      {series.label} ({done}/{series.tiers.length}단계)
                    </option>
                  );
                })}
              </Select>
              <DevChipRow>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'achievement.setCounter',
                    { key: selectedBonusSeries.counterKey, value: 0 },
                    `${selectedBonusSeries.label} 0단계`,
                  )}
                >
                  0단계
                </DevChipButton>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'achievement.setCounter',
                    { key: selectedBonusSeries.counterKey, value: bonusMidTier.target },
                    `${selectedBonusSeries.label} ${bonusMidTier.step}단계 (${bonusMidTier.label})`,
                  )}
                >
                  중간 단계 ({bonusMidTier.step}단계 {bonusMidTier.label})
                </DevChipButton>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'achievement.setCounter',
                    { key: selectedBonusSeries.counterKey, value: bonusMaxTier.target },
                    `${selectedBonusSeries.label} ${bonusMaxTier.step}단계 (${bonusMaxTier.label})`,
                  )}
                >
                  최고 단계 ({bonusMaxTier.step}단계 {bonusMaxTier.label})
                </DevChipButton>
              </DevChipRow>
            </DevSubBlock>
          )}

          <DevSubBlock
            title="누적 기록 수치 조정"
            right={
              <span className="text-2xs text-text-dim">
                현재 <b className="text-gold pf-accent">{currentCounterValue.toLocaleString('ko-KR')}</b>
              </span>
            }
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                compact="sm"
                className="flex-1 min-w-40"
                aria-label="누적 기록 항목 선택"
                value={counterKey}
                onChange={e => setCounterKey(e.target.value)}
              >
                {DEV_ACHIEVEMENT_COUNTER_KEYS.map(item => (
                  <option key={item.key} value={item.key}>
                    {formatCounterName(item.key)} ({(game.achievementCounters[item.key] ?? 0).toLocaleString('ko-KR')})
                  </option>
                ))}
              </Select>
              <TextInput
                compact="sm"
                className="w-28"
                inputMode="numeric"
                aria-label="누적 기록 수치 입력"
                placeholder="0 이상 정수"
                value={counterRaw}
                onChange={e => setCounterRaw(e.target.value)}
              />
              <DevChipButton
                disabled={tools.busy || !parsedCounter.valid}
                onClick={() => {
                  if (!parsedCounter.valid) return;
                  void tools.runCommand(
                    'achievement.setCounter',
                    { key: counterKey, value: parsedCounter.value },
                    `${selectedCounterLabel} ${parsedCounter.value.toLocaleString('ko-KR')} 적용`,
                  );
                }}
              >
                적용
              </DevChipButton>
            </div>
            <DevChipRow>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.resetCounters',
                    { key: '', resetAchievements: false },
                    '누적 기록 초기화',
                  )}
              >
                기록 초기화
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.resetCounters',
                    { key: '', resetAchievements: true },
                    '기록과 업적 달성 전체 초기화',
                  )}
              >
                기록과 달성 전체 초기화
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>

          <DevSubBlock title="업적 상태 전환">
            <Select
              compact="sm"
              aria-label="대상 업적 선택"
              value={achTarget}
              onChange={e => setAchTarget(e.target.value)}
            >
              <option value="all">전체 업적 ({DEV_ACHIEVEMENTS.length}종)</option>
              {DEV_ACHIEVEMENTS.map(a => {
                const st = game.achievements[a.id];
                const stLabel = st === 'claimed' ? '수령 완료' : st === 'claimable' ? '수령 가능' : '미달성';
                return (
                  <option key={a.id} value={a.id}>
                    {a.name} [{stLabel}]
                  </option>
                );
              })}
            </Select>
            <DevChipRow>
              <DevChipButton
                variant="primary"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: achTarget, status: 'recompute' },
                    `업적 재평가 (${selectedAchLabel})`,
                  )}
              >
                재평가
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: achTarget, status: 'claimable' },
                    `업적 수령 가능 (${selectedAchLabel})`,
                  )}
              >
                수령 가능
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: achTarget, status: 'claimed' },
                    `업적 수령 완료 (${selectedAchLabel})`,
                  )}
              >
                수령 완료
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: achTarget, status: 'reset' },
                    `업적 초기화 (${selectedAchLabel})`,
                  )}
              >
                초기화
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>
        </DevSection>
      )}

      {!showWardrobe && !showAchievements && (
        <p className="py-6 text-center text-xs text-text-dim">
          검색 조건에 맞는 옷장과 업적 항목이 없습니다.
        </p>
      )}
    </div>
  );
}

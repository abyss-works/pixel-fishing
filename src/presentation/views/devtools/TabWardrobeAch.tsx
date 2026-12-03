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
} from '../../../features/devtools/model/catalogs';
import type { DevPreset } from '../../../features/devtools/model/presets';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import Divider from '../../ui/Divider';
import Field from '../../ui/Field';
import Inset from '../../ui/Inset';
import Note from '../../ui/Note';
import PillButton from '../../ui/PillButton';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import TitledCell from '../../ui/TitledCell';
import ToggleChip from '../../ui/ToggleChip';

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

function matchesWardrobeQuery(text: string, q: string): boolean {
  return !q || text.toLowerCase().includes(q);
}

function WardrobeAchCosmeticRow({
  name,
  owned,
  equipped,
  unequipLabel,
  busy,
  onUnlockWear,
  onUnequip,
  onRevoke,
}: {
  name: string;
  owned: boolean;
  equipped: boolean;
  unequipLabel: string;
  busy: boolean;
  onUnlockWear: () => void;
  onUnequip: () => void;
  onRevoke: () => void;
}) {
  return (
    <Inset tone="deep" border={equipped ? 'gold' : 'line-dim'} className="p-2 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-text font-medium">{name}</span>
        <div className="flex items-center gap-1">
          <Badge tone={owned ? 'accent' : 'dim'} size="2xs">{owned ? '보유' : '미보유'}</Badge>
          {equipped && <Badge tone="gold" size="2xs">착용 중</Badge>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button type="button" size="xs" variant="primary" disabled={busy} onClick={onUnlockWear}>
          해금 + 착용
        </Button>
        <PillButton type="button" disabled={busy || !equipped} onClick={onUnequip}>
          {unequipLabel}
        </PillButton>
        <PillButton type="button" disabled={busy || !owned} onClick={onRevoke}>
          회수
        </PillButton>
      </div>
    </Inset>
  );
}

/** 6구역: 옷장과 업적 — 배 스킨·코스튬·의상·모자·색상 프리셋, 업적 93종 & 네임드 다회 토벌 */
export default function TabWardrobeAch({
  game,
  tools,
  accountInfo,
  query,
  onAutoCollapse: _onAutoCollapse,
}: TabWardrobeAchProps) {
  const [selectedOutfitId, setSelectedOutfitId] = useState(() => DEV_OUTFITS[1]?.id ?? DEV_OUTFITS[0]?.id ?? 'base');
  const [hatFilter, setHatFilter] = useState<HatSourceFilter>('all');
  const [selectedHatId, setSelectedHatId] = useState(() => DEV_HATS[0]?.id ?? '');
  const [namedQuestId, setNamedQuestId] = useState(() => DEV_NAMED_LIST[0]?.questId ?? '');
  const [bonusSeriesId, setBonusSeriesId] = useState(() => DEV_BONUS_SERIES[0]?.id ?? '');
  const [counterKey, setCounterKey] = useState(() => DEV_ACHIEVEMENT_COUNTER_KEYS[0]?.key ?? 'sell.gold');
  const [counterRaw, setCounterRaw] = useState('0');
  const [achTarget, setAchTarget] = useState('all');

  const q = query.trim().toLowerCase();

  const visibleBoatSkins = useMemo(
    () => DEV_BOAT_SKINS.filter(s => matchesWardrobeQuery(`${s.name} ${s.id} 배 스킨`, q)),
    [q],
  );
  const visibleCostumes = useMemo(
    () => DEV_COSTUMES.filter(c => matchesWardrobeQuery(`${c.name} ${c.id} 코스튬`, q)),
    [q],
  );
  const visibleOutfits = useMemo(
    () => DEV_OUTFITS.filter(o => matchesWardrobeQuery(`${o.name} ${o.id} 의상`, q)),
    [q],
  );
  const effectiveOutfitId = visibleOutfits.some(o => o.id === selectedOutfitId)
    ? selectedOutfitId
    : (visibleOutfits[0]?.id ?? DEV_OUTFITS[0]?.id ?? 'base');

  const filteredHats = useMemo(
    () => DEV_HATS.filter(h =>
      (hatFilter === 'all' || h.source === hatFilter)
      && matchesWardrobeQuery(`${h.name} ${h.id} ${h.achievementId ?? ''} ${HAT_SOURCE_LABEL[h.source]} 모자`, q)),
    [hatFilter, q],
  );
  const effectiveHatId = filteredHats.some(h => h.id === selectedHatId)
    ? selectedHatId
    : (filteredHats[0]?.id ?? '');

  const visibleAchievements = useMemo(
    () => DEV_ACHIEVEMENTS.filter(a => matchesWardrobeQuery(`${a.name} ${a.id} ${a.desc} 업적`, q)),
    [q],
  );
  const effectiveAchTarget =
    achTarget === 'all' || visibleAchievements.some(a => a.id === achTarget) ? achTarget : 'all';

  const selectedNamed = useMemo(
    () => DEV_NAMED_LIST.find(n => n.questId === namedQuestId) ?? DEV_NAMED_LIST[0],
    [namedQuestId],
  );

  const visibleBonusSeries = useMemo(
    () => DEV_BONUS_SERIES.filter(s =>
      matchesWardrobeQuery(`${s.label} ${s.id} ${s.counterKey} 누적 보너스 단계`, q)),
    [q],
  );
  const selectedBonusSeries = useMemo(
    () => visibleBonusSeries.find(s => s.id === bonusSeriesId)
      ?? visibleBonusSeries[0]
      ?? DEV_BONUS_SERIES[0],
    [visibleBonusSeries, bonusSeriesId],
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

  const unlockAndWearHat = (hatId: string) => {
    const hat = DEV_HATS.find(h => h.id === hatId);
    const label = `${hat?.name ?? hatId} 해금·착용`;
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

  const currentOutfitName = DEV_OUTFITS.find(o => o.id === game.look.outfit)?.name ?? game.look.outfit;
  const currentHatName = game.look.hat ? (DEV_HATS.find(h => h.id === game.look.hat)?.name ?? game.look.hat) : '없음';
  const currentCounterValue = game.achievementCounters[counterKey] ?? 0;

  let claimableCount = 0;
  let claimedCount = 0;
  for (const a of DEV_ACHIEVEMENTS) {
    const status = game.achievements[a.id];
    if (status === 'claimable') claimableCount += 1;
    else if (status === 'claimed') claimedCount += 1;
  }

  return (
    <div className="flex flex-col gap-3">
      {/* 1. 옷장 전체 제어 */}
      <TitledCell title="옷장 전체 제어">
        <Inset className="p-2.5 flex flex-col gap-2.5">
          {/* 배 스킨 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-gold font-medium">배 스킨 ({visibleBoatSkins.length}/{DEV_BOAT_SKINS.length})</span>
            {visibleBoatSkins.length === 0 ? (
              <Note size="2xs" className="my-0">검색 조건에 맞는 배 스킨이 없습니다.</Note>
            ) : (
              visibleBoatSkins.map(skin => (
                <WardrobeAchCosmeticRow
                  key={skin.id}
                  name={skin.name}
                  owned={game.boatSkins.includes(skin.id)}
                  equipped={game.look.boatSkin === skin.id}
                  unequipLabel="원래 배 모습"
                  busy={tools.busy}
                  onUnlockWear={() =>
                    void tools.runCommand('boatSkin.set', { id: skin.id, owned: true, wear: true }, `${skin.name} 해금·착용`)}
                  onUnequip={() =>
                    void tools.runCommand('look.set', { boatSkin: null }, '원래 배 모습으로 복귀')}
                  onRevoke={() =>
                    void tools.runCommand('boatSkin.set', { id: skin.id, owned: false }, `${skin.name} 회수`)}
                />
              ))
            )}
          </div>

          <Divider className="my-0" />

          {/* 전신 코스튬 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-gold font-medium">전신 코스튬 ({visibleCostumes.length}/{DEV_COSTUMES.length})</span>
            {visibleCostumes.length === 0 ? (
              <Note size="2xs" className="my-0">검색 조건에 맞는 코스튬이 없습니다.</Note>
            ) : (
              visibleCostumes.map(costume => (
                <WardrobeAchCosmeticRow
                  key={costume.id}
                  name={costume.name}
                  owned={game.costumes.includes(costume.id)}
                  equipped={game.look.costume === costume.id}
                  unequipLabel="벗기"
                  busy={tools.busy}
                  onUnlockWear={() =>
                    void tools.runCommand('costume.set', { id: costume.id, owned: true, wear: true }, `${costume.name} 해금·착용`)}
                  onUnequip={() =>
                    void tools.runCommand('look.set', { costume: null }, '코스튬 벗기')}
                  onRevoke={() =>
                    void tools.runCommand('costume.set', { id: costume.id, owned: false }, `${costume.name} 회수`)}
                />
              ))
            )}
          </div>

          <Divider className="my-0" />

          {/* 의상 (6종) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-gold font-medium">의상 ({DEV_OUTFITS.length}종)</span>
              <span className="text-2xs text-text-dim">
                착용: <b className="text-text">{currentOutfitName}</b> ({game.outfits.length + 1}/{DEV_OUTFITS.length})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                compact="sm"
                className="flex-1 min-w-32"
                aria-label="의상 선택"
                value={effectiveOutfitId}
                onChange={e => setSelectedOutfitId(e.target.value)}
              >
                {(visibleOutfits.length > 0 ? visibleOutfits : DEV_OUTFITS).map(o => {
                  const owned = o.source === 'starter' || game.outfits.includes(o.id);
                  return (
                    <option key={o.id} value={o.id}>
                      {o.name}{owned ? ' (보유)' : ''}
                    </option>
                  );
                })}
              </Select>
              <Button
                type="button"
                size="xs"
                variant="primary"
                disabled={tools.busy || !effectiveOutfitId}
                onClick={() =>
                  void tools.runCommand(
                    'outfit.set',
                    { id: effectiveOutfitId, owned: true, wear: true },
                    `${DEV_OUTFITS.find(o => o.id === effectiveOutfitId)?.name ?? effectiveOutfitId} 해금·착용`,
                  )}
              >
                해금 + 착용
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('outfit.set', { id: 'all', owned: true }, '의상 전체 해금')}
              >
                전체 해금
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('outfit.set', { id: 'all', owned: false }, '의상 전체 회수')}
              >
                전체 회수
              </PillButton>
            </div>
          </div>

          <Divider className="my-0" />

          {/* 모자 (61종) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-gold font-medium">모자 ({filteredHats.length}/{DEV_HATS.length}종)</span>
              <span className="text-2xs text-text-dim">
                착용: <b className="text-text">{currentHatName}</b> ({game.hats.length}/{DEV_HATS.length})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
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
            </div>
            {filteredHats.length === 0 ? (
              <Note size="2xs" className="my-0">조건에 맞는 모자가 없습니다.</Note>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <Select
                  compact="sm"
                  className="flex-1 min-w-36"
                  aria-label="모자 선택"
                  value={effectiveHatId}
                  onChange={e => setSelectedHatId(e.target.value)}
                >
                  {filteredHats.map(h => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({HAT_SOURCE_LABEL[h.source]}){game.hats.includes(h.id) ? ' · 보유' : ''}
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  size="xs"
                  variant="primary"
                  disabled={tools.busy || !effectiveHatId}
                  onClick={() => unlockAndWearHat(effectiveHatId)}
                >
                  해금 + 착용
                </Button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1">
              <PillButton
                type="button"
                disabled={tools.busy || game.look.hat === null}
                onClick={() => void tools.runCommand('look.set', { hat: null }, '모자 벗기')}
              >
                벗기
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('hat.set', { hat: 'all', owned: true }, '모자 전체 해금')}
              >
                전체 해금
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('hat.set', { hat: 'all', owned: false }, '모자 전체 회수')}
              >
                전체 회수
              </PillButton>
            </div>
          </div>

          <Divider className="my-0" />

          {/* 외형 색상 프리셋 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-gold font-medium">외형 색상 프리셋</span>
            <div className="flex flex-wrap items-center gap-1">
              {DEV_LOOK_PRESETS.map(p => (
                <PillButton
                  key={p.name}
                  type="button"
                  active={game.look.shirt === p.shirt && game.look.pants === p.pants}
                  disabled={tools.busy}
                  onClick={() =>
                    void tools.runCommand('look.set', { shirt: p.shirt, pants: p.pants }, `외형 프리셋 (${p.name})`)}
                >
                  {p.name}
                </PillButton>
              ))}
            </div>
          </div>
        </Inset>
      </TitledCell>

      {/* 2. 업적 (93종) & 네임드 다회 토벌 */}
      <TitledCell
        title={
          <div className="flex items-center justify-between gap-2 w-full">
            <span>업적 ({DEV_ACHIEVEMENTS.length}종) & 네임드 다회 토벌</span>
            <Badge tone={claimableCount > 0 ? 'gold' : 'dim'} size="2xs">
              수령 가능 {claimableCount} · 완료 {claimedCount}
            </Badge>
          </div>
        }
      >
        <Inset className="p-2.5 flex flex-col gap-2.5">
          {/* 네임드 다회 토벌 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-gold font-medium">네임드 다회 토벌 횟수</span>
            <Field label="네임드 선택">
              <Select
                compact="sm"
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
            </Field>
            {selectedNamed && (
              <div className="flex flex-wrap items-center gap-1">
                {NAMED_CLEAR_COUNTS.map(count => (
                  <Button
                    key={count}
                    type="button"
                    size="xs"
                    variant={count === 10 ? 'primary' : 'default'}
                    disabled={tools.busy}
                    onClick={() => void setNamedMultiClears(selectedNamed.questId, selectedNamed.name, count)}
                  >
                    {count}회
                  </Button>
                ))}
              </div>
            )}
            {accountInfo.isGuest && (
              <Note size="2xs" className="my-0">
                네임드 다회 토벌 횟수 주입은 정식 계정 승격 후 서버 DB에 반영됩니다.
              </Note>
            )}
          </div>

          <Divider className="my-0" />

          {/* 누적 보너스 단계 맞춤 */}
          {selectedBonusSeries && bonusMidTier && bonusMaxTier && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-gold font-medium">누적 보너스 단계 맞춤</span>
                <Badge tone={bonusCurrentStep > 0 ? 'gold' : 'dim'} size="2xs">
                  {bonusCurrentStep}/{selectedBonusSeries.tiers.length}단계 ({bonusCurrentValue.toLocaleString('ko-KR')})
                </Badge>
              </div>
              <Field label="보너스 계열">
                <Select
                  compact="sm"
                  aria-label="누적 보너스 계열 선택"
                  value={selectedBonusSeries.id}
                  onChange={e => setBonusSeriesId(e.target.value)}
                >
                  {(visibleBonusSeries.length > 0 ? visibleBonusSeries : DEV_BONUS_SERIES).map(series => {
                    const cur = game.achievementCounters[series.counterKey] ?? 0;
                    const done = series.tiers.filter(t => cur >= t.target).length;
                    return (
                      <option key={series.id} value={series.id}>
                        {series.label} ({done}/{series.tiers.length}단계 · {series.counterKey})
                      </option>
                    );
                  })}
                </Select>
              </Field>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'achievement.setCounter',
                    { key: selectedBonusSeries.counterKey, value: 0 },
                    `${selectedBonusSeries.label} 0단계 (0)`,
                  )}
                >
                  0단계
                </Button>
                <Button
                  type="button"
                  size="xs"
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'achievement.setCounter',
                    { key: selectedBonusSeries.counterKey, value: bonusMidTier.target },
                    `${selectedBonusSeries.label} 중간 단계 (${bonusMidTier.step}단계 · ${bonusMidTier.label})`,
                  )}
                >
                  중간 단계 ({bonusMidTier.step}단계 · {bonusMidTier.label})
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="primary"
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'achievement.setCounter',
                    { key: selectedBonusSeries.counterKey, value: bonusMaxTier.target },
                    `${selectedBonusSeries.label} 최고 단계 (${bonusMaxTier.step}단계 · ${bonusMaxTier.label})`,
                  )}
                >
                  최고 단계 ({bonusMaxTier.step}단계 · {bonusMaxTier.label})
                </Button>
              </div>
            </div>
          )}

          <Divider className="my-0" />

          {/* 업적 카운터 설정 */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-gold font-medium">업적 카운터 설정</span>
              <span className="text-2xs text-text-dim">
                현재값: <b className="text-gold">{currentCounterValue.toLocaleString('ko-KR')}</b>
              </span>
            </div>
            <Field label="카운터 키">
              <Select
                compact="sm"
                aria-label="업적 카운터 키 선택"
                value={counterKey}
                onChange={e => setCounterKey(e.target.value)}
              >
                {DEV_ACHIEVEMENT_COUNTER_KEYS.map(item => (
                  <option key={item.key} value={item.key}>
                    {item.label} ({(game.achievementCounters[item.key] ?? 0).toLocaleString('ko-KR')})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-wrap items-center gap-1.5">
              <TextInput
                compact="sm"
                className="flex-1 min-w-28"
                inputMode="numeric"
                aria-label="업적 카운터 값 입력"
                placeholder="0 이상의 정수"
                value={counterRaw}
                onChange={e => setCounterRaw(e.target.value)}
              />
              <Button
                type="button"
                size="xs"
                variant="primary"
                disabled={tools.busy || !parsedCounter.valid}
                onClick={() => {
                  if (!parsedCounter.valid) return;
                  void tools.runCommand(
                    'achievement.setCounter',
                    { key: counterKey, value: parsedCounter.value },
                    `카운터 ${counterKey} = ${parsedCounter.value}`,
                  );
                }}
              >
                적용
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.resetCounters',
                    { key: '', resetAchievements: false },
                    '업적 카운터 초기화',
                  )}
              >
                카운터 초기화
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.resetCounters',
                    { key: '', resetAchievements: true },
                    '카운터+달성 전체 초기화',
                  )}
              >
                카운터+달성 전체 초기화
              </PillButton>
            </div>
          </div>

          <Divider className="my-0" />

          {/* 업적 상태 지정 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-gold font-medium">업적 상태 지정 ({visibleAchievements.length}/{DEV_ACHIEVEMENTS.length})</span>
            <Field label="대상 업적">
              <Select
                compact="sm"
                aria-label="대상 업적 선택"
                value={effectiveAchTarget}
                onChange={e => setAchTarget(e.target.value)}
              >
                <option value="all">전체 업적 ({DEV_ACHIEVEMENTS.length}종)</option>
                {visibleAchievements.map(a => {
                  const st = game.achievements[a.id];
                  const stLabel = st === 'claimed' ? '수령 완료' : st === 'claimable' ? '수령 가능' : '미달성';
                  return (
                    <option key={a.id} value={a.id}>
                      {a.name} [{stLabel}]
                    </option>
                  );
                })}
              </Select>
            </Field>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="primary"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: effectiveAchTarget, status: 'recompute' },
                    `업적 재평가 (${effectiveAchTarget})`,
                  )}
              >
                재평가
              </Button>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: effectiveAchTarget, status: 'claimable' },
                    `업적 수령 가능 (${effectiveAchTarget})`,
                  )}
              >
                수령 가능
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: effectiveAchTarget, status: 'claimed' },
                    `업적 수령 완료 (${effectiveAchTarget})`,
                  )}
              >
                수령 완료
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'achievement.evaluate',
                    { id: effectiveAchTarget, status: 'reset' },
                    `업적 초기화 (${effectiveAchTarget})`,
                  )}
              >
                초기화
              </PillButton>
            </div>
          </div>
        </Inset>
      </TitledCell>
    </div>
  );
}

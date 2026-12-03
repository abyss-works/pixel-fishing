import { useMemo, useState } from 'react';
import type { FortuneTier } from '../../../game/rules/fortune';
import type { GameState } from '../../../game/rules/logic';
import type { RarityId } from '../../../game/content/rarity';
import type {
  DevAccountInfo,
  DevOverlayTarget,
  DevUiBridge,
} from '../../../features/devtools/model/bridge';
import {
  DEV_ENERGIES,
  DEV_FORTUNES,
  DEV_POTIONS,
  DEV_RECIPES,
} from '../../../features/devtools/model/catalogs';
import type { DevRecipeCatalogItem } from '../../../features/devtools/model/catalogs';
import type { DevPreset } from '../../../features/devtools/model/presets';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import {
  currentGameDay,
  fortuneName,
  fortuneScore,
} from '../../../features/fortune/model/fortune';
import Badge from '../../ui/Badge';
import Note from '../../ui/Note';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import {
  DevChipButton,
  DevChipRow,
  DevLabel,
  DevSection,
  DevSubBlock,
  matchesDevQuery,
} from './DevSection';

export interface TabKitchenFortuneProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  query: string;
  onAutoCollapse: () => void;
  bridgeRef?: { current: DevUiBridge | null };
  onOpenOverlay?: (target: DevOverlayTarget, arg?: string) => void;
}

const ENERGY_STORED_UNIT = 10;
const DEFAULT_SCORE_RANGE: readonly [number, number] = [81, 100];

const FORTUNE_SCORE_BANDS: Readonly<Record<FortuneTier, Readonly<Record<3 | 5, readonly [number, number]>>>> = {
  1: { 3: [81, 84], 5: [85, 88] },
  2: { 3: [89, 92], 5: [93, 96] },
  3: { 3: [97, 100], 5: [97, 100] },
};

type ItemTone = 'dim' | 'accent' | 'epic' | 'gold';

interface SingleItemOption {
  id: string;
  name: string;
  group: 'energy' | 'lunch' | 'bait' | 'potion';
  badgeLabel: string;
  tone: ItemTone;
  isEnergy: boolean;
}

function energyToneOf(rarity: RarityId): ItemTone {
  if (rarity === 'legendary') return 'gold';
  if (rarity === 'epic') return 'epic';
  if (rarity === 'rare') return 'accent';
  return 'dim';
}

function formatScreenEnergy(stored: number): string {
  const safe = Number.isFinite(stored) ? Math.round(stored) : 0;
  const whole = Math.trunc(safe / ENERGY_STORED_UNIT);
  const tenth = Math.abs(safe % ENERGY_STORED_UNIT);
  return `${whole.toLocaleString('ko-KR')}${tenth === 0 ? '' : `.${tenth}`}`;
}

function formatSlotRemaining(endsAt: string): string {
  const diffSec = Math.ceil((Date.parse(endsAt) - Date.now()) / 1000);
  if (!Number.isFinite(diffSec)) return endsAt;
  if (diffSec <= 0) return '만료됨';
  const min = Math.floor(diffSec / 60);
  const sec = diffSec % 60;
  return min > 0 ? `${min}분 ${sec}초 남음` : `${sec}초 남음`;
}

function KitchenSlotRow({
  slot,
  label,
  recipes,
  activeId,
  activeEndsAt,
  picked,
  onPick,
  busy,
  tools,
}: {
  slot: 'lunch' | 'bait' | 'bait2';
  label: string;
  recipes: readonly DevRecipeCatalogItem[];
  activeId: string | null;
  activeEndsAt: string | null;
  picked: string;
  onPick: (id: string) => void;
  busy: boolean;
  tools: ReturnType<typeof useDevTools>;
}) {
  const activeRecipe = activeId ? recipes.find(r => r.id === activeId) : undefined;
  return (
    <div className="bg-bg border border-line-dim px-2.5 py-2 flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <span className="text-text font-medium">{label}</span>
        {activeId ? (
          <div className="flex items-center gap-1.5">
            <Badge tone="gold" size="2xs">{activeRecipe?.name ?? activeId}</Badge>
            {activeEndsAt && (
              <span className="text-2xs text-text-dim">{formatSlotRemaining(activeEndsAt)}</span>
            )}
          </div>
        ) : (
          <span className="text-2xs text-text-dim">비어 있음</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Select
          compact="sm"
          className="flex-1 min-w-32"
          aria-label={`${label} 장착 요리 선택`}
          value={picked}
          onChange={e => onPick(e.target.value)}
        >
          {recipes.map(r => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </Select>
        <DevChipButton
          disabled={busy || !picked}
          onClick={() =>
            void tools.runCommand(
              'slots.set',
              { slot, itemId: picked },
              `${label} 장착 (${recipes.find(r => r.id === picked)?.name ?? picked})`,
            )}
        >
          장착
        </DevChipButton>
        <DevChipButton
          disabled={busy || !activeId}
          onClick={() =>
            void tools.runCommand('slots.set', { slot, remainingSec: 10 }, `${label} 만료 10초 전`)}
        >
          10초 전
        </DevChipButton>
        <DevChipButton
          variant="ghost"
          disabled={busy || !activeId}
          onClick={() =>
            void tools.runCommand('slots.set', { slot, itemId: null }, `${label} 해제`)}
        >
          해제
        </DevChipButton>
      </div>
    </div>
  );
}

/** 5구역: 부엌과 운세 */
export default function TabKitchenFortune({
  game,
  tools,
  accountInfo,
  query,
  onAutoCollapse,
  bridgeRef,
  onOpenOverlay,
}: TabKitchenFortuneProps) {
  const lunches = useMemo(() => DEV_RECIPES.filter(r => r.kind === 'lunch'), []);
  const baits = useMemo(() => DEV_RECIPES.filter(r => r.kind === 'bait'), []);

  const singleItems = useMemo<readonly SingleItemOption[]>(() => [
    ...DEV_ENERGIES.map(e => ({
      id: e.id,
      name: e.name,
      group: 'energy' as const,
      badgeLabel: e.name.replace(' 생명의 기운', ''),
      tone: energyToneOf(e.rarity),
      isEnergy: true,
    })),
    ...lunches.map(r => ({
      id: r.id,
      name: r.name,
      group: 'lunch' as const,
      badgeLabel: '도시락',
      tone: 'dim' as const,
      isEnergy: false,
    })),
    ...baits.map(r => ({
      id: r.id,
      name: r.name,
      group: 'bait' as const,
      badgeLabel: '미끼',
      tone: 'accent' as const,
      isEnergy: false,
    })),
    ...DEV_POTIONS.map(p => ({
      id: p.id,
      name: p.name,
      group: 'potion' as const,
      badgeLabel: '비약',
      tone: 'gold' as const,
      isEnergy: false,
    })),
  ], [lunches, baits]);

  const [pickedItemId, setPickedItemId] = useState(() => DEV_ENERGIES[2]?.id ?? singleItems[0]?.id ?? '');
  const [lunchPick, setLunchPick] = useState(() => lunches[0]?.id ?? '');
  const [bait1Pick, setBait1Pick] = useState(() => baits[0]?.id ?? '');
  const [bait2Pick, setBait2Pick] = useState(() => baits[1]?.id ?? baits[0]?.id ?? '');
  const [fortuneKey, setFortuneKey] = useState(() => DEV_FORTUNES[0]?.key ?? 'fish:3');
  const [scoreRaw, setScoreRaw] = useState('');

  const selectedItem = useMemo(
    () => singleItems.find(item => item.id === pickedItemId) ?? singleItems[0],
    [singleItems, pickedItemId],
  );

  const today = currentGameDay(new Date().toISOString());
  const primaryPotion = DEV_POTIONS[0];
  const anyPotionActiveToday = DEV_POTIONS.some(p => game.potions[p.id] === today);

  const selectedFortune = useMemo(
    () => DEV_FORTUNES.find(f => f.key === fortuneKey) ?? DEV_FORTUNES[0],
    [fortuneKey],
  );
  const scoreRange = selectedFortune
    ? FORTUNE_SCORE_BANDS[selectedFortune.tier][selectedFortune.index]
    : DEFAULT_SCORE_RANGE;
  const [scoreMin, scoreMax] = scoreRange;

  const parsedScore = useMemo(() => {
    const trimmed = scoreRaw.trim();
    if (!trimmed) return { valid: true as const, value: undefined as number | undefined };
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < scoreMin || n > scoreMax) {
      return { valid: false as const, value: undefined as number | undefined };
    }
    return { valid: true as const, value: n };
  }, [scoreRaw, scoreMin, scoreMax]);

  const bulkKeywords = useMemo(
    () => [
      '재료 요리 일괄 지급 생명의 기운 일반 희귀 영웅 전설 도시락 미끼 비약 작은 바다 영약 당일 복용 해제 개별 품목',
      ...DEV_ENERGIES.map(e => e.name),
      ...DEV_RECIPES.map(r => r.name),
      ...DEV_POTIONS.map(p => p.name),
    ].join(' '),
    [],
  );
  const cookingKeywords = '조리 상태 완료 5초 전 취소 대기열 버프 활성 슬롯 도시락 미끼 장착 해제 10초 전 구 미끼 환불 안내 창 영수증';
  const fortuneKeywords = useMemo(
    () => [
      '오늘의 운세 점괘첩 21종 출석 달력 팝업 재열기 시딩 이력 비우기 점수',
      ...DEV_FORTUNES.map(f => `${f.name} ${f.summary}`),
    ].join(' '),
    [],
  );

  const showBulk = matchesDevQuery(query, bulkKeywords);
  const showCooking = matchesDevQuery(query, cookingKeywords);
  const showFortune = matchesDevQuery(query, fortuneKeywords);

  const runBatchGrant = (label: string, entries: readonly { id: string }[], count: number) => {
    if (entries.length === 0) return;
    const preset: DevPreset = {
      id: `dev-kitchen-bulk-${label}`,
      label,
      hint: label,
      zone: 'all',
      tags: [],
      plan: () => ({
        ok: true,
        steps: entries.map(entry => ({
          kind: 'debug',
          command: 'items.grant',
          args: { itemId: entry.id, count },
        })),
      }),
    };
    void tools.runPreset(preset, { game });
  };

  const setItemZero = async (itemId: string, label: string) => {
    const bounty = await tools.captureBounty();
    const nextItems = { ...game.items };
    delete nextItems[itemId];
    const nextSnapshot: GameState = { ...game, items: nextItems };
    await tools.runCommand(
      'snapshot.restore',
      bounty ? { snapshot: nextSnapshot, bounty } : { snapshot: nextSnapshot },
      label,
    );
  };

  const cancelCooking = async () => {
    if (!game.cooking && game.cookingQueue.length === 0) return;
    if (!game.cooking) {
      await tools.runCommand('cooking.set', { clearQueue: true }, '조리 대기열 취소');
      return;
    }
    const bounty = await tools.captureBounty();
    const nextSnapshot: GameState = { ...game, cooking: null, cookingQueue: [] };
    await tools.runCommand(
      'snapshot.restore',
      bounty ? { snapshot: nextSnapshot, bounty } : { snapshot: nextSnapshot },
      '진행 조리 및 대기열 취소',
    );
  };

  const releaseAllPotions = () => {
    if (DEV_POTIONS.length === 0) return;
    if (DEV_POTIONS.length === 1) {
      const p = DEV_POTIONS[0];
      void tools.runCommand('potion.set', { id: p.id, active: false }, `${p.name} 당일 복용 해제`);
      return;
    }
    const preset: DevPreset = {
      id: 'dev-kitchen-potion-release',
      label: '당일 비약 해제',
      hint: '당일 비약 복용 상태 해제',
      zone: 'all',
      tags: [],
      plan: () => ({
        ok: true,
        steps: DEV_POTIONS.map(p => ({
          kind: 'debug',
          command: 'potion.set',
          args: { id: p.id, active: false },
        })),
      }),
    };
    void tools.runPreset(preset, { game });
  };

  const triggerOverlay = (target: DevOverlayTarget, collapse: boolean) => {
    const toolOverlay = (tools as { openOverlay?: (t: DevOverlayTarget, arg?: string) => void }).openOverlay;
    const openFn = onOpenOverlay ?? bridgeRef?.current?.openOverlay ?? toolOverlay;
    if (openFn) {
      openFn(target);
      if (collapse) onAutoCollapse();
      return;
    }
    tools.pushLog(false, `오버레이 브리지가 연결되어 있지 않습니다 (${target})`);
  };

  const cookingRecipeName = game.cooking
    ? (DEV_RECIPES.find(r => r.id === game.cooking?.recipe)?.name ?? game.cooking.recipe)
    : null;

  const selectedStock = selectedItem ? (game.items[selectedItem.id] ?? 0) : 0;

  return (
    <div className="flex flex-col gap-3">
      {showBulk && (
        <DevSection
          title="재료와 요리 일괄 지급"
          right={
            <Badge tone={anyPotionActiveToday ? 'gold' : 'dim'} size="xs">
              {anyPotionActiveToday ? '당일 비약 복용 중' : '당일 비약 미복용'}
            </Badge>
          }
          hint="부엌 재료, 요리, 비약을 한 줄에서 바로 지급하거나 품목별로 수량을 맞출 수 있습니다."
        >
          <DevChipRow>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => runBatchGrant('생명의 기운 4등급 +100', DEV_ENERGIES, 100)}
            >
              생명의 기운 4등급 +100
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => runBatchGrant('도시락 6종 +5', lunches, 5)}
            >
              도시락 6종 +5
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => runBatchGrant('미끼 6종 +5', baits, 5)}
            >
              미끼 6종 +5
            </DevChipButton>
            {primaryPotion && (
              <DevChipButton
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'items.grant',
                    { itemId: primaryPotion.id, count: 5 },
                    `${primaryPotion.name} +5`,
                  )}
              >
                작은 바다 영약 +5
              </DevChipButton>
            )}
            <DevChipButton
              variant="ghost"
              disabled={tools.busy || !anyPotionActiveToday}
              onClick={releaseAllPotions}
            >
              당일 비약 해제
            </DevChipButton>
          </DevChipRow>

          <DevChipRow className="text-2xs">
            <DevLabel>기운 보유</DevLabel>
            {DEV_ENERGIES.map(energy => (
              <Badge key={energy.id} tone={energyToneOf(energy.rarity)} size="xs" inline>
                <span>{energy.name.replace(' 생명의 기운', '')}</span>
                <span className="pf-accent">{formatScreenEnergy(game.items[energy.id] ?? 0)}</span>
              </Badge>
            ))}
          </DevChipRow>

          {selectedItem && (
            <DevSubBlock
              title="개별 품목 지급"
              right={
                <Badge tone={selectedItem.tone} size="xs" inline>
                  <span>{selectedItem.badgeLabel}</span>
                  <span className="pf-accent">
                    {selectedItem.isEnergy ? formatScreenEnergy(selectedStock) : `${selectedStock}개`}
                  </span>
                </Badge>
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Select
                  compact="sm"
                  className="flex-1 min-w-40"
                  aria-label="개별 부엌 품목 선택"
                  value={selectedItem.id}
                  onChange={e => setPickedItemId(e.target.value)}
                >
                  <optgroup label="생명의 기운">
                    {DEV_ENERGIES.map(e => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({formatScreenEnergy(game.items[e.id] ?? 0)})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="도시락">
                    {lunches.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({game.items[r.id] ?? 0}개)
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="미끼">
                    {baits.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({game.items[r.id] ?? 0}개)
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="비약">
                    {DEV_POTIONS.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({game.items[p.id] ?? 0}개)
                      </option>
                    ))}
                  </optgroup>
                </Select>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() =>
                    void tools.runCommand(
                      'items.grant',
                      { itemId: selectedItem.id, count: selectedItem.isEnergy ? 10 : 1 },
                      `${selectedItem.name} +1`,
                    )}
                >
                  +1
                </DevChipButton>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() =>
                    void tools.runCommand(
                      'items.grant',
                      { itemId: selectedItem.id, count: selectedItem.isEnergy ? 100 : 10 },
                      `${selectedItem.name} +10`,
                    )}
                >
                  +10
                </DevChipButton>
                <DevChipButton
                  variant="ghost"
                  disabled={tools.busy || selectedStock <= 0}
                  onClick={() => void setItemZero(selectedItem.id, `${selectedItem.name} 0으로 초기화`)}
                >
                  0
                </DevChipButton>
              </div>
            </DevSubBlock>
          )}
        </DevSection>
      )}

      {showCooking && (
        <DevSection
          title="조리 상태와 버프 슬롯"
          right={
            <div className="flex items-center gap-1.5">
              <Badge tone={cookingRecipeName ? 'gold' : 'dim'} size="xs">
                {cookingRecipeName ? `${cookingRecipeName} x${game.cooking?.count}` : '조리 없음'}
              </Badge>
              <Badge tone={game.cookingQueue.length > 0 ? 'accent' : 'dim'} size="xs">
                대기 {game.cookingQueue.length}건
              </Badge>
            </div>
          }
        >
          <DevChipRow>
            <DevChipButton
              disabled={tools.busy || !game.cooking}
              onClick={() =>
                void tools.runCommand('cooking.set', { finishAll: true }, '조리 즉시 완료')}
            >
              조리 완료
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy || !game.cooking}
              onClick={() =>
                void tools.runCommand('cooking.set', { almostDoneSec: 5 }, '조리 완료 5초 전')}
            >
              완료 5초 전
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy || (!game.cooking && game.cookingQueue.length === 0)}
              onClick={() => void cancelCooking()}
            >
              취소
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() =>
                void tools.runCommand('baitRefund.set', { active: true }, '구 미끼 환불 안내 창 주입')}
            >
              구 미끼 환불 안내 창
            </DevChipButton>
            {game.baitRefund && (
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand('baitRefund.set', { active: false }, '구 미끼 환불 안내 제거')}
              >
                환불 안내 제거
              </DevChipButton>
            )}
          </DevChipRow>

          <DevSubBlock title="버프 슬롯 3칸">
            <div className="flex flex-col gap-1.5">
              <KitchenSlotRow
                slot="lunch"
                label="도시락 슬롯"
                recipes={lunches}
                activeId={game.slots.lunch?.id ?? null}
                activeEndsAt={game.slots.lunch?.endsAt ?? null}
                picked={lunchPick}
                onPick={setLunchPick}
                busy={tools.busy}
                tools={tools}
              />
              <KitchenSlotRow
                slot="bait"
                label="미끼 슬롯 1"
                recipes={baits}
                activeId={game.slots.bait?.id ?? null}
                activeEndsAt={game.slots.bait?.endsAt ?? null}
                picked={bait1Pick}
                onPick={setBait1Pick}
                busy={tools.busy}
                tools={tools}
              />
              <KitchenSlotRow
                slot="bait2"
                label="미끼 슬롯 2"
                recipes={baits}
                activeId={game.slots.bait2?.id ?? null}
                activeEndsAt={game.slots.bait2?.endsAt ?? null}
                picked={bait2Pick}
                onPick={setBait2Pick}
                busy={tools.busy}
                tools={tools}
              />
            </div>
          </DevSubBlock>
        </DevSection>
      )}

      {showFortune && (
        <DevSection
          title="오늘의 운세와 점괘첩"
          right={
            <Badge tone={game.fortune ? 'gold' : 'dim'} size="xs">
              {game.fortune
                ? `${fortuneName(game.fortune)} (${fortuneScore(game.fortune, accountInfo.uid ?? '')}점)`
                : '운세 없음'}
            </Badge>
          }
          hint="운세 21종을 지정하고 점괘첩 수집 기록과 월별 출석을 바로 시험할 수 있습니다."
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              compact="sm"
              className="flex-1 min-w-44"
              aria-label="오늘의 운세 선택"
              value={selectedFortune?.key ?? ''}
              onChange={e => setFortuneKey(e.target.value)}
            >
              {DEV_FORTUNES.map(f => (
                <option key={f.key} value={f.key}>
                  {f.name} ({f.summary})
                </option>
              ))}
            </Select>
            <TextInput
              compact="sm"
              className="w-24"
              inputMode="numeric"
              aria-label="운세 점수 입력"
              placeholder={`${scoreRange[0]}~${scoreRange[1]}점`}
              value={scoreRaw}
              onChange={e => setScoreRaw(e.target.value)}
            />
            <DevChipButton
              variant="primary"
              disabled={tools.busy || !selectedFortune || !parsedScore.valid}
              onClick={() => {
                if (!selectedFortune || !parsedScore.valid) return;
                const args: Record<string, unknown> = {
                  kind: selectedFortune.kind,
                  index: selectedFortune.index,
                };
                if (parsedScore.value !== undefined) args.score = parsedScore.value;
                void tools.runCommand('fortune.set', args, `운세 적용 (${selectedFortune.name})`);
              }}
            >
              적용
            </DevChipButton>
          </div>

          {!parsedScore.valid && (
            <p className="text-2xs text-danger">
              {scoreRange[0]}부터 {scoreRange[1]} 사이의 정수를 입력해 주세요.
            </p>
          )}

          <DevChipRow>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => triggerOverlay('fortunePopup', true)}
            >
              운세 팝업 재열기
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => triggerOverlay('fortuneCalendar', false)}
            >
              운세 달력 열기
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() =>
                void tools.runQa({ op: 'fortune.seedMonth', days: 10 }, '월별 출석 시딩')}
            >
              월별 출석 시딩
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() =>
                void tools.runQa({ op: 'fortune.seedAll21' }, '점괘첩 21종 채우기')}
            >
              점괘첩 21종 채우기
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() =>
                void tools.runQa({ op: 'fortune.clearHistory' }, '운세 이력 비우기')}
            >
              운세 이력 비우기
            </DevChipButton>
          </DevChipRow>

          {accountInfo.isGuest && (
            <Note size="2xs" className="my-0">
              운세 이력과 월별 출석 시딩은 정식 계정에서 서버에 저장됩니다.
            </Note>
          )}
        </DevSection>
      )}

      {!showBulk && !showCooking && !showFortune && (
        <p className="py-6 text-center text-xs text-text-dim">
          검색 조건에 맞는 부엌과 운세 항목이 없습니다.
        </p>
      )}
    </div>
  );
}

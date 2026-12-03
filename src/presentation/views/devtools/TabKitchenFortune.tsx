import { useMemo, useState } from 'react';
import type { FortuneTier } from '../../../game/rules/fortune';
import type { GameState } from '../../../game/rules/logic';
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
import Button from '../../ui/Button';
import Divider from '../../ui/Divider';
import Field from '../../ui/Field';
import Inset from '../../ui/Inset';
import Note from '../../ui/Note';
import PillButton from '../../ui/PillButton';
import Select from '../../ui/Select';
import TextInput from '../../ui/TextInput';
import TitledCell from '../../ui/TitledCell';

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

function matchesKitchenQuery(text: string, q: string): boolean {
  return !q || text.toLowerCase().includes(q);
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

function KitchenFortuneSlotRow({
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
    <Inset tone="deep" border={activeId ? 'gold' : 'line-dim'} className="p-2 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-text font-medium">{label}</span>
        {activeId ? (
          <div className="flex items-center gap-1">
            <Badge tone="gold" size="2xs">{activeRecipe?.name ?? activeId}</Badge>
            {activeEndsAt && (
              <span className="text-2xs text-text-dim">{formatSlotRemaining(activeEndsAt)}</span>
            )}
          </div>
        ) : (
          <span className="text-2xs text-text-dim">비어 있음</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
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
        <Button
          type="button"
          size="xs"
          variant="primary"
          disabled={busy || !picked}
          onClick={() =>
            void tools.runCommand(
              'slots.set',
              { slot, itemId: picked },
              `${label} 장착 (${recipes.find(r => r.id === picked)?.name ?? picked})`,
            )}
        >
          장착
        </Button>
        <PillButton
          type="button"
          disabled={busy || !activeId}
          onClick={() =>
            void tools.runCommand('slots.set', { slot, remainingSec: 10 }, `${label} 만료 10초 전`)}
        >
          만료 10초 전 당기기
        </PillButton>
        <PillButton
          type="button"
          disabled={busy || !activeId}
          onClick={() =>
            void tools.runCommand('slots.set', { slot, itemId: null }, `${label} 해제`)}
        >
          슬롯 해제
        </PillButton>
      </div>
    </Inset>
  );
}

/** 5구역: 부엌과 운세 — 생명의 기운·요리·비약, 조리 대기열·슬롯, 오늘의 운세 21종 & 점괘첩 */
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

  const [lunchPick, setLunchPick] = useState(() => lunches[0]?.id ?? '');
  const [bait1Pick, setBait1Pick] = useState(() => baits[0]?.id ?? '');
  const [bait2Pick, setBait2Pick] = useState(() => baits[1]?.id ?? baits[0]?.id ?? '');
  const [fortuneKey, setFortuneKey] = useState(() => DEV_FORTUNES[0]?.key ?? 'fish:3');
  const [scoreRaw, setScoreRaw] = useState('');

  const q = query.trim().toLowerCase();

  const visibleLunches = useMemo(
    () => lunches.filter(r => matchesKitchenQuery(`${r.name} ${r.id} 도시락`, q)),
    [lunches, q],
  );
  const visibleBaits = useMemo(
    () => baits.filter(r => matchesKitchenQuery(`${r.name} ${r.id} 미끼`, q)),
    [baits, q],
  );

  const today = currentGameDay(new Date().toISOString());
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

  const grantBatch = (label: string, items: readonly DevRecipeCatalogItem[], count: number) => {
    if (items.length === 0) return;
    const preset: DevPreset = {
      id: `dev-kitchen-bulk-${label}`,
      label,
      hint: label,
      zone: 'all',
      tags: [],
      plan: () => ({
        ok: true,
        steps: items.map(r => ({
          kind: 'debug',
          command: 'items.grant',
          args: { itemId: r.id, count },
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
    tools.pushLog(false, `오버레이 브리지 미연결 (${target})`);
  };

  const cookingRecipeName = game.cooking
    ? (DEV_RECIPES.find(r => r.id === game.cooking?.recipe)?.name ?? game.cooking.recipe)
    : null;

  return (
    <div className="flex flex-col gap-3">
      {/* 1. 생명의 기운 · 요리 · 비약 */}
      <TitledCell title="생명의 기운 · 요리 · 비약">
        <Inset className="p-2.5 flex flex-col gap-2.5">
          {/* 생명의 기운 4등급 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-gold font-medium">생명의 기운 (화면 단위)</span>
            <div className="grid grid-cols-1 gap-1.5">
              {DEV_ENERGIES.map(energy => {
                const stored = game.items[energy.id] ?? 0;
                const tone =
                  energy.rarity === 'legendary' ? 'gold'
                    : energy.rarity === 'epic' ? 'mutation'
                      : energy.rarity === 'rare' ? 'accent'
                        : 'dim';
                return (
                  <Inset key={energy.id} tone="deep" border="line-dim" className="px-2 py-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Badge tone={tone} size="xs">{energy.name.replace(' 생명의 기운', '')}</Badge>
                      <span className="text-xs text-text">{formatScreenEnergy(stored)}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <PillButton
                        type="button"
                        disabled={tools.busy}
                        onClick={() =>
                          void tools.runCommand('items.grant', { itemId: energy.id, count: 100 }, `${energy.name} +100`)}
                      >
                        +100
                      </PillButton>
                      <PillButton
                        type="button"
                        disabled={tools.busy}
                        onClick={() =>
                          void tools.runCommand('items.grant', { itemId: energy.id, count: 1000 }, `${energy.name} +1000`)}
                      >
                        +1000
                      </PillButton>
                      <PillButton
                        type="button"
                        disabled={tools.busy || stored <= 0}
                        onClick={() => void setItemZero(energy.id, `${energy.name} 0으로 초기화`)}
                      >
                        0
                      </PillButton>
                    </div>
                  </Inset>
                );
              })}
            </div>
          </div>

          <Divider className="my-0" />

          {/* 도시락 6종 */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-gold font-medium">도시락 ({visibleLunches.length}/{lunches.length}종)</span>
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => grantBatch('도시락 전체 +5', lunches, 5)}
              >
                도시락 일괄 +5
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {visibleLunches.map(r => (
                <Inset key={r.id} tone="deep" border="line-dim" className="px-2 py-1 flex items-center justify-between gap-1">
                  <span className="text-2xs text-text truncate">
                    {r.name} <b className="text-gold">({game.items[r.id] ?? 0})</b>
                  </span>
                  <PillButton
                    type="button"
                    disabled={tools.busy}
                    onClick={() =>
                      void tools.runCommand('items.grant', { itemId: r.id, count: 5 }, `${r.name} +5`)}
                  >
                    +5
                  </PillButton>
                </Inset>
              ))}
            </div>
          </div>

          {/* 미끼 6종 */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-gold font-medium">미끼 ({visibleBaits.length}/{baits.length}종)</span>
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => grantBatch('미끼 전체 +5', baits, 5)}
              >
                미끼 일괄 +5
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {visibleBaits.map(r => (
                <Inset key={r.id} tone="deep" border="line-dim" className="px-2 py-1 flex items-center justify-between gap-1">
                  <span className="text-2xs text-text truncate">
                    {r.name} <b className="text-gold">({game.items[r.id] ?? 0})</b>
                  </span>
                  <PillButton
                    type="button"
                    disabled={tools.busy}
                    onClick={() =>
                      void tools.runCommand('items.grant', { itemId: r.id, count: 5 }, `${r.name} +5`)}
                  >
                    +5
                  </PillButton>
                </Inset>
              ))}
            </div>
          </div>

          <Divider className="my-0" />

          {/* 비약 (작은 바다 영약) */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-gold font-medium">비약</span>
            {DEV_POTIONS.map(potion => {
              const stock = game.items[potion.id] ?? 0;
              const activeToday = game.potions[potion.id] === today;
              return (
                <Inset
                  key={potion.id}
                  tone="deep"
                  border={activeToday ? 'gold' : 'line-dim'}
                  className="p-2 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-text font-medium">
                      {potion.name} <span className="text-text-dim">({stock}개)</span>
                    </span>
                    <Badge tone={activeToday ? 'gold' : 'dim'} size="2xs">
                      {activeToday ? '오늘 복용 활성' : '미복용'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <PillButton
                      type="button"
                      disabled={tools.busy}
                      onClick={() =>
                        void tools.runCommand('items.grant', { itemId: potion.id, count: 5 }, `${potion.name} +5 지급`)}
                    >
                      +5 지급
                    </PillButton>
                    <PillButton
                      type="button"
                      active={!activeToday}
                      disabled={tools.busy}
                      onClick={() =>
                        void tools.runCommand('potion.set', { id: potion.id, active: false }, `${potion.name} 복용 해제`)}
                    >
                      오늘 복용 상태 해제
                    </PillButton>
                    <PillButton
                      type="button"
                      active={activeToday}
                      disabled={tools.busy}
                      onClick={() =>
                        void tools.runCommand('potion.set', { id: potion.id, active: true }, `${potion.name} 복용 활성`)}
                    >
                      오늘 복용 활성
                    </PillButton>
                  </div>
                </Inset>
              );
            })}
          </div>
        </Inset>
      </TitledCell>

      {/* 2. 조리 대기열 & 활성 슬롯 & 구 미끼 환불 */}
      <TitledCell title="조리 대기열 & 활성 슬롯">
        <Inset className="p-2.5 flex flex-col gap-2">
          <Inset tone="deep" border="line-dim" className="p-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-text-dim">
                진행 조리: <b className="text-text">{cookingRecipeName ? `${cookingRecipeName} ×${game.cooking?.count}` : '없음'}</b>
              </span>
              <Badge tone={game.cookingQueue.length > 0 ? 'accent' : 'dim'} size="2xs">
                대기열 {game.cookingQueue.length}건
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="primary"
                disabled={tools.busy || !game.cooking}
                onClick={() =>
                  void tools.runCommand('cooking.set', { finishAll: true }, '조리 즉시 전체 완료')}
              >
                즉시 전체 완료
              </Button>
              <PillButton
                type="button"
                disabled={tools.busy || !game.cooking}
                onClick={() =>
                  void tools.runCommand('cooking.set', { almostDoneSec: 5 }, '조리 완료 5초 전 당기기')}
              >
                완료 5초 전 당기기
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy || game.cookingQueue.length === 0}
                onClick={() =>
                  void tools.runCommand('cooking.set', { clearQueue: true }, '조리 대기열 비우기')}
              >
                대기열 비우기
              </PillButton>
            </div>
          </Inset>

          <KitchenFortuneSlotRow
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
          <KitchenFortuneSlotRow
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
          <KitchenFortuneSlotRow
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

          <Divider className="my-0" />

          {/* 구 미끼 환불 안내 창 */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-text-dim">구 미끼 환불 안내</span>
              <Badge tone={game.baitRefund ? 'gold' : 'dim'} size="2xs">
                {game.baitRefund ? `${game.baitRefund.gold.toLocaleString('ko-KR')}G 영수증` : '없음'}
              </Badge>
            </div>
            <div className="flex items-center gap-1">
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand('baitRefund.set', { active: true }, '미끼 환불 영수증 주입')}
              >
                환불 영수증 주입
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy || !game.baitRefund}
                onClick={() =>
                  void tools.runCommand('baitRefund.set', { active: false }, '미끼 환불 영수증 제거')}
              >
                제거
              </PillButton>
            </div>
          </div>
        </Inset>
      </TitledCell>

      {/* 3. 오늘의 운세 (21종) & 점괘첩 */}
      <TitledCell title={`오늘의 운세 (${DEV_FORTUNES.length}종) & 점괘첩`}>
        <Inset className="p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-text-dim">
              현재 운세:{' '}
              <b className="text-gold">
                {game.fortune
                  ? `${fortuneName(game.fortune)} (${fortuneScore(game.fortune, accountInfo.uid ?? '')}점)`
                  : '없음'}
              </b>
            </span>
          </div>

          <Field label="운세 선택 (21종)">
            <Select
              compact="sm"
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
          </Field>

          <Field
            label={`점수 직접 지정 (${scoreRange[0]}~${scoreRange[1]}, 비우면 자동)`}
            error={!parsedScore.valid ? `${scoreRange[0]}~${scoreRange[1]} 사이의 정수를 입력하세요.` : undefined}
          >
            <TextInput
              compact="sm"
              inputMode="numeric"
              aria-label="운세 점수 입력"
              placeholder={`예: ${scoreRange[0]}~${scoreRange[1]}`}
              value={scoreRaw}
              onChange={e => setScoreRaw(e.target.value)}
            />
          </Field>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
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
              즉시 적용
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={tools.busy}
              onClick={() => triggerOverlay('fortunePopup', true)}
            >
              운세 팝업 다시 열기
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => triggerOverlay('fortuneCalendar', false)}
            >
              운세 달력 열기
            </Button>
          </div>

          <Divider className="my-0.5" />

          <div className="flex flex-col gap-1">
            <span className="text-xs text-text-dim">점괘첩 · 출석 시딩</span>
            <div className="flex flex-wrap items-center gap-1">
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runQa({ op: 'fortune.seedMonth', days: 10 }, '이번 달 10일 출석 시딩')}
              >
                이번 달 10일 출석 시딩
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runQa({ op: 'fortune.seedAll21' }, '점괘첩 21종 전체 수집')}
              >
                점괘첩 21종 전체 수집
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runQa({ op: 'fortune.clearHistory' }, '운세 이력 비우기')}
              >
                운세 이력 비우기
              </PillButton>
            </div>
            {accountInfo.isGuest && (
              <Note size="2xs" className="my-0">
                운세 이력 시딩은 서버 저장 계정에서 동작합니다.
              </Note>
            )}
          </div>
        </Inset>
      </TitledCell>
    </div>
  );
}

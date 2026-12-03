import { useMemo, useState } from 'react';
import type { BountyZone } from '../../../game/content/bounties';
import type { GameState } from '../../../game/rules/logic';
import type { DevAccountInfo } from '../../../features/devtools/model/bridge';
import {
  DEV_ARTIFACTS,
  DEV_NAMED_LIST,
  DEV_ZONES,
  clampNamedWoundSelection,
  currentNamedWoundOf,
  dailyGeneralQuestsFor,
  namedWoundOptionsOf,
  resolveNamedWoundArg,
} from '../../../features/devtools/model/catalogs';
import type {
  DevArtifactCatalogItem,
  DevDailyGeneralQuest,
  DevWoundSelection,
} from '../../../features/devtools/model/catalogs';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import {
  armForceEncounter,
  disarmForceEncounter,
  useForceEncounterArmed,
} from '../../../features/bounty/service/forceEncounter';
import { currentGameDay } from '../../../features/fortune/model/fortune';
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import Divider from '../../ui/Divider';
import Field from '../../ui/Field';
import Inset from '../../ui/Inset';
import Note from '../../ui/Note';
import PillButton from '../../ui/PillButton';
import Select from '../../ui/Select';
import TitledCell from '../../ui/TitledCell';
import ToggleChip from '../../ui/ToggleChip';

export interface TabBountyRelicProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  query: string;
  onAutoCollapse: () => void;
}

const FAIL_LEVELS = [0, 1, 2] as const;
const ARTIFACT_LEVELS = [0, 1, 2, 3, 4, 5] as const;
const BOUNTY_ZONE_LIST = DEV_ZONES.filter(z => z.isBountyZone);

function matchesBountyQuery(text: string, q: string): boolean {
  return !q || text.toLowerCase().includes(q);
}

function nextMaterialTarget(art: DevArtifactCatalogItem, owned: boolean, level: number): number | null {
  if (!owned) return 1;
  if (!art.hasLevel || level >= art.maxLevel) return null;
  return art.levelCosts[level - 1] ?? null;
}

function BountyRelicQuestRow({
  quest,
  zone,
  busy,
  tools,
}: {
  quest: DevDailyGeneralQuest;
  zone: BountyZone;
  busy: boolean;
  tools: ReturnType<typeof useDevTools>;
}) {
  const diffTone = quest.difficulty === 'hard' ? 'danger' : quest.difficulty === 'normal' ? 'gold' : 'dim';
  return (
    <Inset tone="deep" border="line-dim" className="p-2 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Badge tone={diffTone} size="xs">{quest.difficultyLabel}</Badge>
          <span className="text-xs text-text truncate">{quest.title}</span>
        </div>
        <span className="text-2xs text-gold shrink-0">{quest.reward.toLocaleString('ko-KR')}G</span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          size="xs"
          variant="primary"
          disabled={busy}
          onClick={() =>
            void tools.runQa(
              { op: 'bounty.acceptGeneral', zone, difficulty: quest.difficulty },
              `${quest.title} 바로 수주`,
            )}
        >
          항구 없이 바로 수주
        </Button>
        <PillButton
          type="button"
          disabled={busy}
          onClick={() =>
            void tools.runQa(
              { op: 'bounty.setProgress', questId: quest.id, mode: 'zero' },
              `${quest.title} 진행 0`,
            )}
        >
          0
        </PillButton>
        <PillButton
          type="button"
          disabled={busy}
          onClick={() =>
            void tools.runQa(
              { op: 'bounty.setProgress', questId: quest.id, mode: 'almost' },
              `${quest.title} 목표 -1`,
            )}
        >
          목표 -1
        </PillButton>
        <PillButton
          type="button"
          disabled={busy}
          onClick={() =>
            void tools.runQa(
              { op: 'bounty.setProgress', questId: quest.id, mode: 'complete' },
              `${quest.title} 완료`,
            )}
        >
          완료
        </PillButton>
        <PillButton
          type="button"
          disabled={busy}
          onClick={() =>
            void tools.runQa(
              { op: 'bounty.setProgress', questId: quest.id, mode: 'expire' },
              `${quest.title} 만료`,
            )}
        >
          만료
        </PillButton>
      </div>
    </Inset>
  );
}

function BountyRelicArtifactRow({
  art,
  game,
  busy,
  tools,
  onSetItemCount,
}: {
  art: DevArtifactCatalogItem;
  game: GameState;
  busy: boolean;
  tools: ReturnType<typeof useDevTools>;
  onSetItemCount: (itemId: string, count: number, label: string) => Promise<void>;
}) {
  const owned = game.artifacts.includes(art.id);
  const level = owned ? (art.hasLevel ? (game.artifactLevels?.[art.id] ?? 1) : 1) : 0;
  const matCount = game.items[art.materialId] ?? 0;
  const nextNeed = nextMaterialTarget(art, owned, level);
  const gradeTone = art.grade === 'legendary' ? 'gold' : art.grade === 'epic' ? 'mutation' : 'accent';

  const handleMatchNext = () => {
    if (nextNeed === null) return;
    if (matCount < nextNeed) {
      const delta = nextNeed - matCount;
      void tools.runCommand(
        'bounty.grantMaterial',
        { artifact: art.id, count: delta },
        `${art.materialName} 다음 강화 맞춤 (+${delta})`,
      );
    } else if (matCount > nextNeed) {
      void onSetItemCount(art.materialId, nextNeed, `${art.materialName} 다음 강화 맞춤 (${nextNeed})`);
    }
  };

  return (
    <Inset tone="deep" border={owned ? 'gold' : 'line-dim'} className="p-2 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Badge tone={gradeTone} size="xs">{art.zoneLabel}</Badge>
          <span className="text-xs text-text font-medium truncate">{art.name}</span>
          <Badge tone={owned ? 'gold' : 'dim'} size="2xs">
            {owned ? (art.hasLevel ? `Lv.${level}` : '보유') : '미보유'}
          </Badge>
        </div>
        <span className="text-2xs text-text-dim shrink-0">
          {art.materialName}: <b className="text-gold">{matCount}</b>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <span className="text-2xs text-text-dim mr-0.5">레벨</span>
        {art.hasLevel ? (
          ARTIFACT_LEVELS.map(lv => (
            <PillButton
              key={lv}
              type="button"
              active={level === lv}
              disabled={busy}
              onClick={() =>
                void tools.runCommand(
                  'artifact.set',
                  { artifact: art.id, level: lv },
                  `${art.name} ${lv === 0 ? '회수' : `Lv.${lv}`}`,
                )}
            >
              {lv === 0 ? '미보유' : String(lv)}
            </PillButton>
          ))
        ) : (
          <>
            <PillButton
              type="button"
              active={!owned}
              disabled={busy}
              onClick={() =>
                void tools.runCommand('artifact.set', { artifact: art.id, level: 0 }, `${art.name} 회수`)}
            >
              미보유
            </PillButton>
            <PillButton
              type="button"
              active={owned}
              disabled={busy}
              onClick={() =>
                void tools.runCommand('artifact.set', { artifact: art.id, level: 1 }, `${art.name} 보유`)}
            >
              보유
            </PillButton>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <span className="text-2xs text-text-dim mr-0.5">재료</span>
        <PillButton
          type="button"
          disabled={busy || matCount === 0}
          onClick={() => void onSetItemCount(art.materialId, 0, `${art.materialName} 0으로 초기화`)}
        >
          0
        </PillButton>
        <PillButton
          type="button"
          disabled={busy}
          onClick={() =>
            void tools.runCommand('bounty.grantMaterial', { artifact: art.id, count: 1 }, `${art.materialName} +1`)}
        >
          +1
        </PillButton>
        <PillButton
          type="button"
          disabled={busy || nextNeed === null || matCount === nextNeed}
          onClick={handleMatchNext}
        >
          {nextNeed === null ? '최대 강화' : `다음 강화 맞춤 (${nextNeed})`}
        </PillButton>
        <PillButton
          type="button"
          disabled={busy}
          onClick={() =>
            void tools.runCommand('bounty.grantMaterial', { artifact: art.id, count: 16 }, `${art.materialName} +16`)}
        >
          +16
        </PillButton>
      </div>
    </Inset>
  );
}

/** 4구역: 수배와 유물 — 네임드 결투 10종, 일반 일일 의뢰 77종, 유물·재료 매트릭스 10종 */
export default function TabBountyRelic({
  game,
  tools,
  accountInfo,
  query,
  onAutoCollapse,
}: TabBountyRelicProps) {
  const [namedQuestId, setNamedQuestId] = useState(() => DEV_NAMED_LIST[0]?.questId ?? '');
  const [wounds, setWounds] = useState<DevWoundSelection>('keep');
  const [fails, setFails] = useState<number>(0);
  const [bountyZone, setBountyZone] = useState<BountyZone>(
    () => (BOUNTY_ZONE_LIST[0]?.id as BountyZone | undefined) ?? 'pacific',
  );
  const forceArmed = useForceEncounterArmed();

  const q = query.trim().toLowerCase();

  const selectedNamed = useMemo(
    () => DEV_NAMED_LIST.find(n => n.questId === namedQuestId) ?? DEV_NAMED_LIST[0],
    [namedQuestId],
  );

  const today = currentGameDay(new Date().toISOString());
  const dailyQuests = useMemo(
    () => dailyGeneralQuestsFor(bountyZone, accountInfo.uid ?? '', today),
    [bountyZone, accountInfo.uid, today],
  );

  const visibleArtifacts = useMemo(
    () => DEV_ARTIFACTS.filter(art =>
      matchesBountyQuery(`${art.name} ${art.materialName} ${art.zoneLabel} ${art.id} ${art.materialId}`, q)),
    [q],
  );

  const setItemCount = async (itemId: string, count: number, label: string) => {
    const bounty = await tools.captureBounty();
    const nextItems = { ...game.items };
    if (count <= 0) delete nextItems[itemId];
    else nextItems[itemId] = count;
    const nextSnapshot: GameState = { ...game, items: nextItems };
    await tools.runCommand(
      'snapshot.restore',
      bounty ? { snapshot: nextSnapshot, bounty } : { snapshot: nextSnapshot },
      label,
    );
  };

  const woundStatus = selectedNamed
    ? currentNamedWoundOf(game, selectedNamed.questId)
    : { current: 0, max: 0 };
  const woundOptions = useMemo(
    () => (selectedNamed ? namedWoundOptionsOf(selectedNamed.questId) : ['keep'] as const),
    [selectedNamed],
  );
  const woundArg = resolveNamedWoundArg(wounds);
  const isNamedCleared = selectedNamed ? game.clearedNamed.includes(selectedNamed.questId) : false;

  const handleSelectNamed = (nextQuestId: string) => {
    setNamedQuestId(nextQuestId);
    setWounds(prev => clampNamedWoundSelection(prev, nextQuestId));
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 1. 네임드 결투 테스트기 (10종 전수) */}
      <TitledCell title={`네임드 결투 테스트기 (${DEV_NAMED_LIST.length}종)`}>
        <Inset className="p-2.5 flex flex-col gap-2">
          <Field label="대상 네임드">
            <Select
              compact="sm"
              value={selectedNamed?.questId ?? ''}
              aria-label="대상 네임드 선택"
              onChange={e => handleSelectNamed(e.target.value)}
            >
              {DEV_NAMED_LIST.map(n => (
                <option key={n.questId} value={n.questId}>
                  {n.name} ({n.zoneLabel} · HP {n.hp})
                </option>
              ))}
            </Select>
          </Field>

          {selectedNamed && (
            <Inset tone="deep" border="line-dim" className="px-2 py-1.5 flex flex-wrap items-center gap-1.5 text-2xs">
              <Badge tone="accent" size="2xs">{selectedNamed.spotName}</Badge>
              <Badge tone="gold" size="2xs">기본 HP {selectedNamed.hp}</Badge>
              <Badge tone={woundStatus.current > 0 ? 'orange' : 'dim'} size="2xs">
                현재 상처 {woundStatus.current}/{woundStatus.max}
              </Badge>
              <Badge tone="dim" size="2xs">오늘 실패 {game.namedPity.fails}</Badge>
              <Badge tone="dim" size="2xs">천장 누적 {game.namedPity.misses}</Badge>
              <Badge tone={isNamedCleared ? 'gold' : 'dim'} size="2xs">
                {isNamedCleared ? '토벌 완료' : '미토벌'}
              </Badge>
            </Inset>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 min-w-0" role="group" aria-label="당일 상처">
              <span className="text-2xs text-text-dim shrink-0">당일 상처</span>
              {woundOptions.map(opt => (
                <PillButton
                  key={String(opt)}
                  type="button"
                  active={wounds === opt}
                  aria-pressed={wounds === opt}
                  disabled={tools.busy}
                  onClick={() => setWounds(opt)}
                >
                  {opt === 'keep' ? '유지' : opt}
                </PillButton>
              ))}
            </div>
            <Divider vertical />
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="실패 횟수">
              <span className="text-2xs text-text-dim shrink-0">실패 횟수</span>
              {FAIL_LEVELS.map(v => (
                <PillButton
                  key={v}
                  type="button"
                  active={fails === v}
                  aria-pressed={fails === v}
                  disabled={tools.busy}
                  onClick={() => setFails(v)}
                >
                  {v}
                </PillButton>
              ))}
            </div>
          </div>

          {selectedNamed && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={tools.busy}
                onClick={() => {
                  void tools.launchNamedDuel(selectedNamed.questId, woundArg, fails).then(() => {
                    onAutoCollapse();
                  });
                }}
              >
                결투 창 바로 열기
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runQa(
                    {
                      op: 'bounty.issueNamedTicket',
                      questId: selectedNamed.questId,
                      ...(woundArg !== undefined ? { wounds: woundArg } : {}),
                      fails,
                    },
                    `${selectedNamed.name} 도전권 발급`,
                  )}
              >
                도전권만 발급
              </Button>
              <ToggleChip
                size="sm"
                pressed={forceArmed}
                emphasis={forceArmed}
                aria-label="다음 낚시 강제 조우"
                onClick={() => (forceArmed ? disarmForceEncounter() : armForceEncounter())}
              >
                다음 낚시 강제 조우: {forceArmed ? '켜짐' : '꺼짐'}
              </ToggleChip>
            </div>
          )}

          {selectedNamed && (
            <div className="flex flex-wrap items-center gap-1">
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'namedPity.set',
                    {
                      questId: selectedNamed.questId,
                      ...(woundArg !== undefined ? { wounds: woundArg } : {}),
                      fails,
                      missesMode: 'almostCeiling',
                    },
                    `${selectedNamed.name} 조우 천장 직전`,
                  )}
              >
                조우 천장 직전
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bounty.expireTickets', {}, '도전권 즉시 만료')}
              >
                도전권 만료
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bounty.clearTickets', {}, '도전권 흔적 지우기')}
              >
                흔적 지우기
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'named.unlock',
                    { namedId: selectedNamed.fishId, consumeDailyCap: false },
                    `${selectedNamed.name} 해금`,
                  )}
              >
                네임드 해금
              </PillButton>
              <PillButton
                type="button"
                disabled={tools.busy}
                onClick={() =>
                  void tools.runCommand(
                    'named.reset',
                    { namedId: selectedNamed.fishId },
                    `${selectedNamed.name} 초기화`,
                  )}
              >
                네임드 초기화
              </PillButton>
            </div>
          )}

          {accountInfo.isGuest && (
            <Note size="2xs" tone="warn" className="my-0">
              게스트 계정은 도전권 발급 전 정식 계정 승격이 필요합니다.
            </Note>
          )}
        </Inset>
      </TitledCell>

      {/* 2. 일반 일일 의뢰 (77종 — 7개 수배 구역 오늘 배정 3종) */}
      <TitledCell title="일반 일일 의뢰 (77종 · 오늘 배정)">
        <Inset className="p-2.5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {BOUNTY_ZONE_LIST.map(z => {
              const id = z.id as BountyZone;
              return (
                <ToggleChip
                  key={id}
                  size="sm"
                  variant="choice"
                  pressed={bountyZone === id}
                  emphasis={bountyZone === id}
                  onClick={() => setBountyZone(id)}
                >
                  {z.shortName}
                </ToggleChip>
              );
            })}
          </div>

          <div className="flex flex-col gap-1.5">
            {dailyQuests.length === 0 ? (
              <Note size="xs" className="my-0">선택한 구역에 배정된 일일 의뢰가 없습니다.</Note>
            ) : (
              dailyQuests.map(quest => (
                <BountyRelicQuestRow
                  key={quest.id}
                  quest={quest}
                  zone={bountyZone}
                  busy={tools.busy}
                  tools={tools}
                />
              ))
            )}
          </div>

          <Divider className="my-0.5" />

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runCommand('bounty.resetToday', { kind: 'all' }, '오늘 클리어 초기화')}
            >
              오늘 클리어 초기화
            </Button>
            <Button
              type="button"
              size="xs"
              variant="danger"
              disabled={tools.busy}
              onClick={() => void tools.runCommand('bounty.clearProgress', {}, '진행 의뢰 전부 정리')}
            >
              진행 의뢰 전부 정리
            </Button>
          </div>
        </Inset>
      </TitledCell>

      {/* 3. 유물 & 교환 재료 매트릭스 (10종 전수) */}
      <TitledCell
        title={
          <div className="flex items-center justify-between gap-2 w-full">
            <span>유물 & 교환 재료 매트릭스 ({visibleArtifacts.length}/{DEV_ARTIFACTS.length})</span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('artifact.set', { artifact: 'all', level: 5 }, '전체 유물 Lv.5')}
              >
                전체 Lv.5
              </Button>
              <Button
                type="button"
                size="xs"
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('artifact.set', { artifact: 'all', level: 0 }, '전체 유물 회수')}
              >
                전체 회수
              </Button>
            </div>
          </div>
        }
      >
        <Inset className="p-2 flex flex-col gap-1.5">
          {visibleArtifacts.length === 0 ? (
            <Note size="xs" className="my-0">검색 조건에 맞는 유물이 없습니다.</Note>
          ) : (
            visibleArtifacts.map(art => (
              <BountyRelicArtifactRow
                key={art.id}
                art={art}
                game={game}
                busy={tools.busy}
                tools={tools}
                onSetItemCount={setItemCount}
              />
            ))
          )}
        </Inset>
      </TitledCell>
    </div>
  );
}

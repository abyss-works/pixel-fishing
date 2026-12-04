import { useMemo, useState } from 'react';
import type { BountyDifficulty, BountyZone } from '../../../game/content/bounties';
import type { RarityId } from '../../../game/content/rarity';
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
import { cx } from '../../ui/cx';
import DataTable from '../../ui/DataTable';
import Note from '../../ui/Note';
import Select from '../../ui/Select';
import TableBox from '../../ui/TableBox';
import ToggleChip from '../../ui/ToggleChip';
import {
  DevChipButton,
  DevChipRow,
  DevLabel,
  DevSection,
  DevSubBlock,
  matchesDevQuery,
} from './DevSection';

export interface TabBountyRelicProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  query: string;
  docked?: boolean;
}

const FAIL_LEVELS = [0, 1, 2] as const;
const ARTIFACT_LEVELS = [0, 1, 2, 3, 4, 5] as const;
const BOUNTY_ZONE_LIST = DEV_ZONES.filter(z => z.isBountyZone);

type GeneralDifficulty = Exclude<BountyDifficulty, 'named'>;

function artifactGradeMeta(grade: RarityId): { tone: 'gold' | 'epic' | 'accent' | 'dim'; label: string } {
  if (grade === 'legendary') return { tone: 'gold', label: '전설' };
  if (grade === 'epic') return { tone: 'epic', label: '영웅' };
  if (grade === 'rare') return { tone: 'accent', label: '희귀' };
  return { tone: 'dim', label: '일반' };
}

function ArtifactMatrixRow({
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
  const gradeMeta = artifactGradeMeta(art.grade);

  return (
    <tr className="border-b border-line-dim/60 last:border-b-0">
      <td className="py-1.5 pr-2 align-middle whitespace-nowrap">
        <div className="inline-flex items-center gap-1.5">
          <span className="text-xs font-semibold text-text">{art.name}</span>
          <Badge tone={gradeMeta.tone} size="2xs">{gradeMeta.label}</Badge>
        </div>
      </td>
      <td className="py-1.5 px-2 align-middle whitespace-nowrap">
        <div className="inline-flex items-center gap-1">
          {art.hasLevel ? (
            ARTIFACT_LEVELS.map(lv => (
              <ToggleChip
                key={lv}
                size="sm"
                variant="choice"
                className="px-1.5 min-h-[22px]"
                pressed={level === lv}
                emphasis={level === lv}
                disabled={busy}
                aria-label={`${art.name} 레벨 ${lv}`}
                onClick={() => void tools.runCommand(
                  'artifact.set',
                  { artifact: art.id, level: lv },
                  `${art.name} ${lv === 0 ? '회수' : `Lv.${lv}`}`,
                )}
              >
                {lv}
              </ToggleChip>
            ))
          ) : (
            <>
              <ToggleChip
                size="sm"
                variant="choice"
                className="px-1.5 min-h-[22px]"
                pressed={!owned}
                emphasis={!owned}
                disabled={busy}
                onClick={() => void tools.runCommand('artifact.set', { artifact: art.id, level: 0 }, `${art.name} 회수`)}
              >
                0
              </ToggleChip>
              <ToggleChip
                size="sm"
                variant="choice"
                className="px-1.5 min-h-[22px]"
                pressed={owned}
                emphasis={owned}
                disabled={busy}
                onClick={() => void tools.runCommand('artifact.set', { artifact: art.id, level: 1 }, `${art.name} 보유`)}
              >
                보유
              </ToggleChip>
            </>
          )}
        </div>
      </td>
      <td className="py-1.5 px-2 align-middle whitespace-nowrap text-2xs">
        <span className="text-text-dim">{art.materialName}</span>{' '}
        <b className="pf-accent text-gold">{matCount}</b>
      </td>
      <td className="py-1.5 pl-2 align-middle whitespace-nowrap">
        <div className="inline-flex items-center gap-1">
          <DevChipButton
            className="min-h-[22px] px-1.5 py-0.5"
            disabled={busy || matCount === 0}
            onClick={() => void onSetItemCount(art.materialId, 0, `${art.materialName} 0으로 초기화`)}
          >
            0
          </DevChipButton>
          <DevChipButton
            className="min-h-[22px] px-1.5 py-0.5"
            disabled={busy}
            onClick={() => void tools.runCommand(
              'bounty.grantMaterial',
              { artifact: art.id, count: 5 },
              `${art.materialName} +5`,
            )}
          >
            +5
          </DevChipButton>
          <DevChipButton
            className="min-h-[22px] px-1.5 py-0.5"
            disabled={busy}
            onClick={() => void tools.runCommand(
              'bounty.grantMaterial',
              { artifact: art.id, count: 20 },
              `${art.materialName} +20`,
            )}
          >
            +20
          </DevChipButton>
        </div>
      </td>
    </tr>
  );
}

// 4구역: 수배와 유물 (네임드 결투 10종, 일반 일일 의뢰 77종, 유물 10종 4열 매트릭스 표).
export default function TabBountyRelic({
  game,
  tools,
  accountInfo,
  query,
  docked = false,
}: TabBountyRelicProps) {
  const [namedQuestId, setNamedQuestId] = useState(() => DEV_NAMED_LIST[0]?.questId ?? '');
  const [wounds, setWounds] = useState<DevWoundSelection>('keep');
  const [fails, setFails] = useState<number>(0);
  const [bountyZone, setBountyZone] = useState<BountyZone>(
    () => (BOUNTY_ZONE_LIST[0]?.id as BountyZone | undefined) ?? 'pacific',
  );
  const [bountyDifficulty, setBountyDifficulty] = useState<GeneralDifficulty>('easy');
  const forceArmed = useForceEncounterArmed();

  const selectedNamed = useMemo(
    () => DEV_NAMED_LIST.find(n => n.questId === namedQuestId) ?? DEV_NAMED_LIST[0],
    [namedQuestId],
  );

  const today = currentGameDay(new Date().toISOString());
  const dailyQuests = useMemo(
    () => dailyGeneralQuestsFor(bountyZone, accountInfo.uid ?? '', today),
    [bountyZone, accountInfo.uid, today],
  );
  const selectedQuest = useMemo(
    () => dailyQuests.find(q => q.difficulty === bountyDifficulty) ?? dailyQuests[0] ?? null,
    [dailyQuests, bountyDifficulty],
  );

  const showNamed = matchesDevQuery(
    query,
    `네임드 결투 테스트기 도전권 상처 실패 강제 조우 천장 만료 해금 초기화 named duel ${DEV_NAMED_LIST.map(n => `${n.name} ${n.zoneLabel} ${n.spotName}`).join(' ')}`,
  );
  const showDaily = matchesDevQuery(
    query,
    `일반 일일 의뢰 수배 수주 진행 목표 직전 완료 만료 클리어 초기화 bounty quest ${BOUNTY_ZONE_LIST.map(z => z.shortName).join(' ')} ${dailyQuests.map(q => q.title).join(' ')}`,
  );
  const visibleArtifacts = useMemo(
    () => DEV_ARTIFACTS.filter(art => matchesDevQuery(
      query,
      `유물 재료 매트릭스 강화 레벨 회수 artifact relic ${art.name} ${art.materialName} ${art.zoneLabel} ${art.id} ${art.materialId}`,
    )),
    [query],
  );
  const showRelics = visibleArtifacts.length > 0;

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
      {/* 1. 네임드 결투 제어 (10종) */}
      {showNamed && (
        <DevSection
          title={`네임드 결투 테스트기 (${DEV_NAMED_LIST.length}종)`}
          right={selectedNamed ? (
            <Badge tone="named" size="2xs">
              {selectedNamed.spotName} / HP {selectedNamed.hp}
            </Badge>
          ) : undefined}
        >
          <Select
            compact="sm"
            value={selectedNamed?.questId ?? ''}
            aria-label="대상 네임드 선택"
            onChange={e => handleSelectNamed(e.target.value)}
          >
            {DEV_NAMED_LIST.map(n => (
              <option key={n.questId} value={n.questId}>
                {n.name} ({n.zoneLabel}, {n.spotName}, HP {n.hp})
              </option>
            ))}
          </Select>

          {selectedNamed && (
            <DevChipRow>
              <Badge tone={woundStatus.current > 0 ? 'orange' : 'dim'} size="2xs">
                현재 상처 {woundStatus.current}/{woundStatus.max}
              </Badge>
              <Badge tone="dim" size="2xs">오늘 실패 {game.namedPity.fails}</Badge>
              <Badge tone="dim" size="2xs">천장 누적 {game.namedPity.misses}</Badge>
              <Badge tone={isNamedCleared ? 'gold' : 'dim'} size="2xs">
                {isNamedCleared ? '토벌 완료' : '미토벌'}
              </Badge>
            </DevChipRow>
          )}

          <DevChipRow className="gap-3">
            <div className="flex flex-wrap items-center gap-1 min-w-0" role="group" aria-label="당일 상처 횟수">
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
            <div className="flex items-center gap-1" role="group" aria-label="결투 실패 횟수">
              <DevLabel className="mr-0.5 shrink-0">실패</DevLabel>
              {FAIL_LEVELS.map(v => (
                <ToggleChip
                  key={v}
                  size="sm"
                  variant="choice"
                  pressed={fails === v}
                  emphasis={fails === v}
                  disabled={tools.busy}
                  onClick={() => setFails(v)}
                >
                  {v}
                </ToggleChip>
              ))}
            </div>
          </DevChipRow>

          {selectedNamed && (
            <DevChipRow>
              <DevChipButton
                variant="primary"
                disabled={tools.busy}
                onClick={() => {
                  void tools.launchNamedDuel(selectedNamed.questId, woundArg, fails);
                }}
              >
                결투 창 바로 열기
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runQa(
                  {
                    op: 'bounty.issueNamedTicket',
                    questId: selectedNamed.questId,
                    ...(woundArg !== undefined ? { wounds: woundArg } : {}),
                    fails,
                  },
                  `${selectedNamed.name} 도전권 발급`,
                )}
              >
                도전권 발급
              </DevChipButton>
              <ToggleChip
                size="sm"
                variant="toggle"
                pressed={forceArmed}
                emphasis={forceArmed}
                aria-label="강제 조우"
                onClick={() => (forceArmed ? disarmForceEncounter() : armForceEncounter())}
              >
                강제 조우: {forceArmed ? '켜짐' : '꺼짐'}
              </ToggleChip>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand(
                  'namedPity.set',
                  {
                    questId: selectedNamed.questId,
                    ...(woundArg !== undefined ? { wounds: woundArg } : {}),
                    fails,
                    missesMode: 'almostCeiling',
                  },
                  `${selectedNamed.name} 천장 직전`,
                )}
              >
                천장 직전
              </DevChipButton>
              <DevChipButton
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('bounty.expireTickets', {}, '네임드 도전권 만료')}
              >
                의뢰 만료
              </DevChipButton>
            </DevChipRow>
          )}

          {selectedNamed && (
            <DevSubBlock title="추가 네임드 제어">
              <DevChipRow>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand('bounty.clearTickets', {}, '도전권 흔적 지우기')}
                >
                  흔적 지우기
                </DevChipButton>
                <DevChipButton
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'named.unlock',
                    { namedId: selectedNamed.fishId, consumeDailyCap: false },
                    `${selectedNamed.name} 해금`,
                  )}
                >
                  네임드 해금
                </DevChipButton>
                <DevChipButton
                  variant="danger"
                  disabled={tools.busy}
                  onClick={() => void tools.runCommand(
                    'named.reset',
                    { namedId: selectedNamed.fishId },
                    `${selectedNamed.name} 초기화`,
                  )}
                >
                  네임드 초기화
                </DevChipButton>
              </DevChipRow>
            </DevSubBlock>
          )}

          {accountInfo.isGuest && (
            <Note size="2xs" tone="warn" className="my-0">
              게스트 계정은 도전권 발급 전 정식 계정 승격이 필요합니다.
            </Note>
          )}
        </DevSection>
      )}

      {/* 2. 일반 일일 의뢰 (77종) */}
      {showDaily && (
        <DevSection
          title="일반 일일 의뢰 (77종)"
          right={selectedQuest ? (
            <Badge tone="gold" size="2xs">{selectedQuest.reward.toLocaleString('ko-KR')}G</Badge>
          ) : undefined}
          hint="구역과 난이도를 고르면 항구 이동 없이 오늘 배정 의뢰를 수주하고 진행도를 조절합니다."
        >
          <div className={cx('grid gap-1.5', docked ? 'grid-cols-1' : 'grid-cols-2 mobile:grid-cols-1')}>
            <Select
              compact="sm"
              aria-label="일일 의뢰 구역 선택"
              value={bountyZone}
              onChange={e => setBountyZone(e.target.value as BountyZone)}
            >
              {BOUNTY_ZONE_LIST.map(z => (
                <option key={z.id} value={z.id}>
                  {z.shortName}
                </option>
              ))}
            </Select>
            <Select
              compact="sm"
              aria-label="일일 의뢰 난이도 선택"
              value={selectedQuest?.difficulty ?? bountyDifficulty}
              onChange={e => setBountyDifficulty(e.target.value as GeneralDifficulty)}
            >
              {dailyQuests.length === 0 ? (
                <option value="easy">배정 의뢰 없음</option>
              ) : dailyQuests.map(q => (
                <option key={q.id} value={q.difficulty}>
                  {q.difficultyLabel}: {q.title}
                </option>
              ))}
            </Select>
          </div>

          <DevChipRow>
            <DevChipButton
              variant="primary"
              disabled={tools.busy || !selectedQuest}
              onClick={() => selectedQuest && void tools.runQa(
                { op: 'bounty.acceptGeneral', zone: bountyZone, difficulty: selectedQuest.difficulty },
                `${selectedQuest.title} 수주`,
              )}
            >
              수주
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy || !selectedQuest}
              onClick={() => selectedQuest && void tools.runQa(
                { op: 'bounty.setProgress', questId: selectedQuest.id, mode: 'zero' },
                `${selectedQuest.title} 진행 0`,
              )}
            >
              진행 0
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy || !selectedQuest}
              onClick={() => selectedQuest && void tools.runQa(
                { op: 'bounty.setProgress', questId: selectedQuest.id, mode: 'almost' },
                `${selectedQuest.title} 목표 직전`,
              )}
            >
              목표 직전
            </DevChipButton>
            <DevChipButton
              variant="accent"
              disabled={tools.busy || !selectedQuest}
              onClick={() => selectedQuest && void tools.runQa(
                { op: 'bounty.setProgress', questId: selectedQuest.id, mode: 'complete' },
                `${selectedQuest.title} 완료`,
              )}
            >
              완료
            </DevChipButton>
            <DevChipButton
              variant="danger"
              disabled={tools.busy || !selectedQuest}
              onClick={() => selectedQuest && void tools.runQa(
                { op: 'bounty.setProgress', questId: selectedQuest.id, mode: 'expire' },
                `${selectedQuest.title} 만료`,
              )}
            >
              만료
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runCommand('bounty.resetToday', { kind: 'all' }, '오늘 클리어 초기화')}
            >
              오늘 클리어 초기화
            </DevChipButton>
          </DevChipRow>
        </DevSection>
      )}

      {/* 3. 유물 10종 4열 매트릭스 표 */}
      {showRelics && (
        <DevSection
          title={`유물 ${DEV_ARTIFACTS.length}종과 재료 매트릭스 (${visibleArtifacts.length}/${DEV_ARTIFACTS.length})`}
          right={(
            <div className="flex items-center gap-1">
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runCommand('artifact.set', { artifact: 'all', level: 5 }, '전체 유물 Lv.5')}
              >
                전체 Lv.5
              </DevChipButton>
              <DevChipButton
                variant="danger"
                disabled={tools.busy}
                onClick={() => void tools.runCommand('artifact.set', { artifact: 'all', level: 0 }, '전체 유물 회수')}
              >
                전체 회수
              </DevChipButton>
            </div>
          )}
        >
          <TableBox scroll="x" className="p-2">
            <DataTable className="text-left" aria-label="유물 10종과 재료 매트릭스">
              <thead>
                <tr className="border-b border-line text-2xs text-text-dim">
                  <th className="py-1 pr-2 font-semibold">유물 이름</th>
                  <th className="py-1 px-2 font-semibold">레벨 0..5</th>
                  <th className="py-1 px-2 font-semibold">교환 재료</th>
                  <th className="py-1 pl-2 font-semibold">재료 제어</th>
                </tr>
              </thead>
              <tbody>
                {visibleArtifacts.map(art => (
                  <ArtifactMatrixRow
                    key={art.id}
                    art={art}
                    game={game}
                    busy={tools.busy}
                    tools={tools}
                    onSetItemCount={setItemCount}
                  />
                ))}
              </tbody>
            </DataTable>
          </TableBox>
        </DevSection>
      )}

      {!showNamed && !showDaily && !showRelics && (
        <Note className="my-0">검색 조건에 맞는 수배나 유물 항목이 없습니다.</Note>
      )}
    </div>
  );
}

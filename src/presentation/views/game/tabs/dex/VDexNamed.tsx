import { useMemo, useState } from 'react';
import type { BountyQuest } from '../../../../../game/content/bounties';
import type { GameState } from '../../../../../game/rules/logic';
import { zoneById } from '../../../../../game/content/zones';
import type { ZoneId } from '../../../../../game/content/zones';
import { selectNamedDex } from '../../../../../features/dex/model/catalog';
import { cx } from '../../../../ui/cx';
import EmptyState from '../../../../ui/EmptyState';
import Frame from '../../../../ui/Frame';
import SubTabs from '../../../../ui/SubTabs';
import FishSprite from '../../../../ui/fish/FishSprite';
import { RARITY_CARD, DIM_CARD } from '../../../../ui/fish/RarityTag';
import PageTitle from '../../../../ui/PageTitle';
import PixelIcon from '../../../../ui/PixelIcon';
import ProgressCount from '../../../../ui/ProgressCount';
import NamedDetail from './NamedDetail';

// 도감 네임드 화면 — 네임드는 구역별 1칸. 수배가 없는 존(마을)은 서브탭에 두지 않는다.
// 수배 목록에서만 공개된 히든 어종이라
// FISH 행이 없을 수 있다. 발견 여부는 도감 기록(records) 기준이라 어종 데이터가
// 나중에 와도 소급된다.
export default function DexNamedView({ game, sub, onSub }: {
  game: GameState;
  sub: ZoneId;
  onSub: (z: ZoneId) => void;
}) {
  const data = useMemo(() => selectNamedDex(game, sub), [game, sub]);
  const [detail, setDetail] = useState<BountyQuest | null>(null);

  return (
    <div>
      <PageTitle className="mb-1">
        네임드{' '}
        <span className="text-text-dim">
          (<ProgressCount current={data.foundCount} target={data.totalCount} tight />)
        </span>
      </PageTitle>
      <SubTabs
        items={data.zones.map(({ id, foundCount, totalCount }) => ({
          key: id, label: zoneById(id)!.shortName, sub: `${foundCount}/${totalCount}`,
        }))}
        activeKey={data.zone}
        onSelect={onSub}
      />
      {/* 네임드는 해역별 1칸 — 너비 꽉 채우는 가로 3 세로 2 비율 카드 1장 */}
      <div className="flex flex-col gap-2 mt-2">
        {data.quests.map(({ quest: q, found: ok, fish, displayName }) => {
          return (
            <Frame as="button" type="button" key={q.id} aria-label={`${ok ? (displayName ?? q.targetFish) : '미확인 네임드'} 상세 보기`}
                   onClick={() => setDetail(q)}
                   className={cx(
                     RARITY_CARD,
                     'p-4 w-full aspect-[3/2] flex flex-col items-center justify-center cursor-pointer hover:brightness-110',
                     ok ? 'border-named bg-[color-mix(in_oklab,var(--c-named)_7%,var(--c-surface))]' : DIM_CARD,
                   )}>
              {fish && (
                <FishSprite fish={fish} preset="portrait" discovered={ok}
                            ariaLabel={ok && displayName ? displayName : '미확인 네임드'} className="block mx-auto" />
              )}
              <b className={cx('mt-1 text-center inline-flex items-center justify-center gap-1', ok && 'text-named')}>
                {ok && <PixelIcon glyph="target" size={12} className="shrink-0" />}
                {ok ? (displayName ?? q.targetFish) : '???'}
              </b>
              <span className="block text-center text-text-dim text-xs">
                {ok ? '토벌' : '미확인'}
              </span>
            </Frame>
          );
        })}
        {data.quests.length === 0 && (
          <EmptyState glyph="target" className="p-4" message="이 구역의 네임드는 아직 없어요." />
        )}
      </div>
      {detail && <NamedDetail quest={detail} game={game} onClose={() => setDetail(null)} />}
    </div>
  );
}

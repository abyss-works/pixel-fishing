import { useMemo, useState } from 'react';
import type { Fish, FormId, GameState } from '../../../../../game/rules/logic';
import { zoneById } from '../../../../../game/content/zones';
import type { ZoneId } from '../../../../../game/content/zones';
import { selectDexGrid } from '../../../../../features/dex/model/catalog';
import { cx } from '../../../../ui/cx';
import Badge from '../../../../ui/Badge';
import Frame from '../../../../ui/Frame';
import PixelIcon from '../../../../ui/PixelIcon';
import ProgressCount from '../../../../ui/ProgressCount';
import SubTabs from '../../../../ui/SubTabs';
import FishSprite from '../../../../ui/fish/FishSprite';
import NightMark, { NightMarkLegend } from '../../../../ui/fish/NightMark';
import { RarityDot, RARITY_CARD, DIM_CARD } from '../../../../ui/fish/RarityTag';
import PageTitle from '../../../../ui/PageTitle';
import Subheading from '../../../../ui/Subheading';
import ToggleChip from '../../../../ui/ToggleChip';
import { fmtGold } from '../../../../ui/format';
import DexDetail from './DexDetail';

// 일반/돌연변이 공용 격자 — 폼별 발견 기준만 다르다. 변이는 별개 개체라 변이만 잡은 종은
// 기본 도감에서 여전히 ??? (v0.3.3)
export default function DexGrid({ game, form, onToggleForm, sub, onSub }: {
  game: GameState;
  form: FormId;
  onToggleForm: () => void;
  /** 열람 중인 최상위 존 — GameTabs 소유(탭을 떠났다 와도 유지) */
  sub: ZoneId;
  onSub: (z: ZoneId) => void;
}) {
  // 폼별 발견 기준 — 변이는 별개 개체라 변이만 잡은 종은 기본 도감에서 여전히 ??? (v0.3.3)
  const data = useMemo(() => selectDexGrid(game, sub, form), [game, sub, form]);
  const [detail, setDetail] = useState<Fish | null>(null);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <PageTitle>
          일반 어종{' '}
          <span className={form === 'variant' ? 'text-mutation' : 'text-text-dim'}>
            (<ProgressCount current={data.foundCount} target={data.fishCount} tone={form === 'variant' ? 'mutation' : 'gold'} tight />)
          </span>
        </PageTitle>
        <div className="flex items-center gap-2 shrink-0">
          <ToggleChip
            size="sm"
            pressed={form === 'variant'}
            emphasis={form === 'variant'}
            onClick={onToggleForm}
          >
            <PixelIcon glyph="sparkle" size={10} />
            돌연변이
          </ToggleChip>
          <NightMarkLegend />
        </div>
      </div>
      <SubTabs
        items={data.zones.map(({ id, foundCount, fishCount }) => ({
          key: id, label: zoneById(id)!.shortName, sub: `${foundCount}/${fishCount}`,
        }))}
        activeKey={sub}
        onSelect={onSub}
      />
      {data.spots.map(({ spot: s, progress, fishes }) => {
        const progressTone = form === 'variant' ? 'mutation' : 'gold';
        return (
          <div key={s.id} className="mt-2">
            <Subheading className="border-b border-line pb-1 min-h-7 flex items-center justify-between gap-2">
              <span>{s.name}</span>
              <span className="inline-flex items-center gap-1.5 text-xs">
                <ProgressCount current={progress.found} target={progress.total} tone={progressTone} tight />
                {progress.completed && (
                  <Badge tone={progressTone} size="xs" inline>
                    <PixelIcon glyph="check" size={10} />
                    완성
                  </Badge>
                )}
              </span>
            </Subheading>
            <div className="grid grid-cols-3 gap-2">
              {fishes.map(({ fish: f, discovered: ok, count, name, price }) => {
                // 등급은 테두리(알파25%)와 등급 점으로만 — 미획득 카드도 티어는 알 수 있게
                const body = (
                  <>
                    <NightMark fish={f} discovered={ok} />
                    <FishSprite fish={f} preset="icon" form={form} discovered={ok}
                                ariaLabel={ok ? name : '미확인 어종'}
                                className="block mx-auto mb-1 shrink-0" />
                    {ok ? (
                      <>
                        <b className="block w-full truncate leading-5">{name}</b>
                        <span className="pf-accent block w-full truncate leading-5">{fmtGold(price)}</span>
                        <span className="block w-full truncate text-text-dim text-xs leading-4">
                          {count}마리 잡음
                        </span>
                      </>
                    ) : (
                      <>
                        <b className="block w-full truncate leading-5">???</b>
                        <span className="block w-full truncate text-text-dim text-xs leading-5">
                          <RarityDot rarity={f.rarity} />미확인
                        </span>
                        <span aria-hidden="true" className="block w-full h-4" />
                      </>
                    )}
                  </>
                );
                return ok ? (
                  <Frame as="button" type="button" key={f.id} data-rarity={f.rarity}
                         className={cx(RARITY_CARD, 'min-w-0 p-2 text-sm text-center cursor-pointer')}
                         onClick={() => setDetail(f)}>
                    {body}
                  </Frame>
                ) : (
                  <div key={f.id} data-rarity={f.rarity}
                       className={cx(RARITY_CARD, 'min-w-0 p-2 text-sm', DIM_CARD)}>
                    {body}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {detail && (
        <DexDetail key={`${detail.id}-${form}`} fish={detail} game={game}
                   initialForm={form === 'variant' ? 1 : 0} onClose={() => setDetail(null)} />
      )}
    </div>
  );
}

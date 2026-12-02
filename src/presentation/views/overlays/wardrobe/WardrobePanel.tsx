import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { DEFAULT_LOOK, HATS, LOOK_PRESETS, PANTS_COLORS, SHIRT_COLORS, hatById } from '../../../../game/content/wardrobe';
import type { Look } from '../../../../game/content/wardrobe';
import type { GameState } from '../../../../game/rules/logic';
import {
  COSTUME_GRID, clothesChanged, colorsName, costumeDetail, costumeName, hatCountText, hatDetail,
  outfitDetail, outfitName, previewLook, visibleHats, visibleOutfits,
} from '../../../../features/wardrobe/model/wardrobe';
import Button from '../../../ui/Button';
import Frame from '../../../ui/Frame';
import ColorSwatch from '../../../ui/ColorSwatch';
import Inset from '../../../ui/Inset';
import ModalCard from '../../../ui/ModalCard';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import ProgressCount from '../../../ui/ProgressCount';
import SlotCell from '../../../ui/SlotCell';
import Subheading from '../../../ui/Subheading';
import TabBar from '../../../ui/TabBar';
import Tip from '../../../ui/Tip';
import { cx } from '../../../ui/cx';
import { fmtGold } from '../../../ui/format';
import { SCROLL_Y } from '../../../ui/scrollArea';

type Screen = 'clothes' | 'hats';

/** 아래 액션 줄이 다루는 고른 항목 — 의상 카드와 코스튬 카드 중 하나 */
type ItemPick = { kind: 'outfit'; id: string } | { kind: 'costume'; id: string };

/** 기본 선택 — 지금 입은 코스튬이 있으면 그 코스튬, 없으면 지금 입은 의상 */
function defaultPick(look: Look): ItemPick {
  return look.costume !== null ? { kind: 'costume', id: look.costume } : { kind: 'outfit', id: look.outfit };
}

const CARD = 'relative flex flex-col items-stretch gap-1 min-w-0 min-h-[96px] border p-1.5';
const CARD_FORM = {
  raised: 'bg-surface-2 border-line',
  pressed: 'bg-surface-2 border-gold translate-y-px',
  sunken: 'bg-bg text-text-dim border-line-dim',
} as const;

// 옷장 창 — 680 폭, 높이 고정. 제목 아래 미리보기 줄(확대 그림, 배 위 필드 크기 그림, 이름)은 어느 탭에서나 같은 자리에 두고,
// 그 아래 탭 둘(옷, 모자 가진 수/전체)을 둔다.
// 옷 탭은 위에서 아래로 코스튬 줄, 의상 6칸, 프리셋, 색을 쌓고, 코스튬·의상은 카드 안 버튼으로 바로 확정한다(상세 칸 없음).
// 색과 프리셋만 아래 [되돌리기]·[입기]로 확정한다. 모자 탭은 칸을 고르면 상세 칸에서 확정한다.
// 코스튬을 입고 있으면 미리보기는 코스튬이고, 옷·색·모자를 고르는 동안은 코스튬을 벗긴 밑모습을 보인다.
export default function WardrobePanel({ game, busy, onWearOutfit, onBuyOutfit, onChangeClothes, onBuyHat, onWearHat, onWearCostume, onClose }: {
  game: GameState;
  busy: boolean;
  onWearOutfit: (outfitId: string) => void;
  onBuyOutfit: (outfitId: string) => void;
  onChangeClothes: (shirt: number, pants: number) => void;
  onBuyHat: (hatId: string) => void;
  onWearHat: (hatId: string | null) => void;
  onWearCostume: (costumeId: string | null) => void;
  onClose: () => void;
}) {
  const hats = visibleHats(game);
  const outfits = visibleOutfits(game);
  const hasEventOutfit = outfits.some(o => o.source !== 'starter' && o.source !== 'gold');
  const [screen, setScreen] = useState<Screen>('clothes');
  const [pick, setPick] = useState<ItemPick>(() => defaultPick(game.look));
  const [colorPick, setColorPick] = useState({ shirt: game.look.shirt, pants: game.look.pants });
  const [hatId, setHatId] = useState<string | null>(game.look.hat);

  // 저장 외형이 바뀌면(입기·사기·색·코스튬) 선택을 기본값으로 돌리고 색 초안도 저장값에 맞춘다
  const { shirt, pants, hat, outfit, costume } = game.look;
  useEffect(() => {
    setPick(costume !== null ? { kind: 'costume', id: costume } : { kind: 'outfit', id: outfit });
    setColorPick({ shirt, pants });
    setHatId(hat);
  }, [shirt, pants, hat, outfit, costume]);

  const costumeWorn = costume !== null;
  const colorsDiffer = clothesChanged(game.look, colorPick);
  const outfitPick = pick.kind === 'outfit' ? pick.id : game.look.outfit;
  const outfitDiffer = outfitPick !== game.look.outfit;
  const hatDiffer = hatId !== game.look.hat;
  const costumeCandidate = pick.kind === 'costume' && pick.id !== costume;
  const clothesDraft: Partial<Look> = { outfit: outfitPick, shirt: colorPick.shirt, pants: colorPick.pants };
  const underlying = pick.kind === 'outfit' || colorsDiffer;
  const changed = outfitDiffer || colorsDiffer;
  const preview: Look = screen === 'hats'
    ? (hatDiffer ? previewLook(game, { hat: hatId }, 'underlying') : game.look)
    : costumeCandidate
      ? previewLook(game, { ...clothesDraft, costume: pick.id }, 'candidate')
      : underlying && (costumeWorn || changed)
        ? previewLook(game, clothesDraft, 'underlying')
        : game.look;
  const caption = screen === 'hats'
    ? (costumeWorn && hatDiffer ? '코스튬을 벗으면 이 모습이에요' : hatDiffer ? '써 본 모습' : '지금 쓴 모습')
    : costumeCandidate
      ? '입어 본 모습'
      : underlying && (costumeWorn || changed)
        ? (costumeWorn ? '코스튬을 벗으면 이 모습이에요' : '고른 모습')
        : '지금 입은 모습';

  return (
    <ModalCard title="옷장" onClose={onClose} fixed>
      <Inset className="flex items-center gap-4 h-[108px] px-3 shrink-0">
        <PersonSprite look={preview} scale={4} ariaLabel="확대한 미리보기" />
        <PersonSprite look={preview} scale={2} boatTier={game.boat} ariaLabel="배 위 미리보기" />
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-2xs text-text-dim">{caption}</span>
          <b className="text-base text-text break-keep leading-tight line-clamp-2">
            {preview.costume !== null
              ? `${costumeName(preview.costume)} 코스튬`
              : `${outfitName(preview.outfit)}, ${colorsName(preview)} 색, ${hatById(preview.hat)?.name ?? '모자 없음'}`}
          </b>
        </div>
      </Inset>
      <TabBar
        tabs={[
          { key: 'clothes' as Screen, label: '옷' },
          { key: 'hats' as Screen, label: `모자 ${hatCountText(game)}` },
        ]}
        activeKey={screen}
        onSelect={setScreen}
      />
      {screen === 'clothes' && (
        <div className="flex flex-col gap-2 flex-1 min-h-0">
          <div className={`flex flex-col gap-3 flex-1 min-h-0 ${SCROLL_Y}`}>
            {costumeWorn && (
              <CoverBanner>
                <b className="text-accent">코스튬이 옷과 모자를 덮고 있어요.</b> 벗으면 아래에서 고른 옷과 모자가 보여요.
              </CoverBanner>
            )}
            <div>
              <div className="flex items-baseline justify-between gap-2 mb-1">
                <Subheading className="mb-0">코스튬</Subheading>
                <span className="text-2xs text-text-dim">더 받으면 이 줄에 추가돼요</span>
              </div>
              <div className="grid grid-cols-6 gap-2 mobile:grid-cols-3">
                {COSTUME_GRID.map(c => {
                  const d = costumeDetail(game, c.id);
                  const locked = d.action === 'locked';
                  return (
                    <div key={c.id}
                         className={cx(CARD, locked ? CARD_FORM.sunken : d.worn ? CARD_FORM.pressed : CARD_FORM.raised,
                           pick.kind === 'costume' && pick.id === c.id && 'border-accent')}>
                      {d.worn && <span className="absolute left-1 top-1 z-1 bg-gold px-1 text-[10px] font-bold leading-4 text-bg">입는 중</span>}
                      {locked && <PixelIcon glyph="lock" size={12} className="absolute right-1 top-1 z-1 text-text-dim" />}
                      <Frame as="button" type="button"
                              aria-label={`${d.name} 코스튬 고르기${locked ? ', 잠김' : d.worn ? ', 입는 중' : ''}`}
                              onClick={() => setPick({ kind: 'costume', id: c.id })}
                              className="flex flex-col items-center gap-1 min-w-0">
                        <span className="shrink-0 bg-(--c-line) px-2 pt-1">
                          <PersonSprite look={{ ...DEFAULT_LOOK, costume: c.id }} scale={3} />
                        </span>
                        <span className="text-xs truncate max-w-full px-1">{d.name}</span>
                        <span className="text-2xs text-text-dim text-center break-keep leading-tight">
                          {d.worn ? '입는 중' : d.owned ? '가지고 있어요' : d.hint}
                        </span>
                      </Frame>
                    </div>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="flex items-baseline justify-between gap-2 mb-1">
                <Subheading className="mb-0">의상</Subheading>
                <span className="text-2xs text-text-dim">
                  {hasEventOutfit ? '기본 + 유료 5종 (이벤트 보상 포함)' : '기본 + 유료 5종'}
                </span>
              </div>
              <div className="grid grid-cols-6 gap-2 mobile:grid-cols-3">
                {outfits.map(o => {
                  const d = outfitDetail(game, o.id);
                  const isEvent = d.source !== 'starter' && d.source !== 'gold';
                  const locked = !d.owned;
                  return (
                    <div key={o.id}
                         className={cx(CARD, locked ? CARD_FORM.sunken : d.worn ? CARD_FORM.pressed : CARD_FORM.raised,
                           pick.kind === 'outfit' && pick.id === o.id && 'border-accent')}>
                      {d.worn && <span className="absolute left-1 top-1 z-1 bg-gold px-1 text-[10px] font-bold leading-4 text-bg">입는 중</span>}
                      {locked && <PixelIcon glyph="lock" size={12} className="absolute right-1 top-1 z-1 text-text-dim" />}
                      <Frame as="button" type="button"
                              aria-label={`${d.name} 의상 고르기${locked ? ', 잠김' : d.worn ? ', 입는 중' : ''}`}
                              onClick={() => setPick({ kind: 'outfit', id: o.id })}
                              className="flex flex-col items-center gap-1 min-w-0">
                        <span className="shrink-0 bg-(--c-line) px-2 pt-1">
                          <PersonSprite look={{ ...game.look, outfit: o.id, hat: null, costume: null }} scale={3} />
                        </span>
                        <span className="text-xs truncate max-w-full px-1">{d.name}</span>
                        <span className="text-2xs text-text-dim">
                          {d.source === 'starter' ? '무료' : isEvent ? '이벤트 보상' : locked ? fmtGold(d.price) : '보유'}
                        </span>
                      </Frame>
                    </div>
                  );
                })}
              </div>
            </div>
            <div>
              <Subheading>프리셋</Subheading>
              <div className="grid grid-cols-6 gap-2 mobile:grid-cols-3">
                {LOOK_PRESETS.map(p => (
                  <SlotCell key={p.name} ariaLabel={`${p.name} 색 조합 고르기`}
                            picked={colorPick.shirt === p.shirt && colorPick.pants === p.pants}
                            onSelect={() => setColorPick({ shirt: p.shirt, pants: p.pants })}
                            className="flex flex-col items-center gap-0.5 min-h-[96px] justify-center py-1.5">
                    <PersonSprite look={{ ...game.look, shirt: p.shirt, pants: p.pants, hat: null, costume: null }} scale={3} />
                    <span className="text-xs">{p.name}</span>
                  </SlotCell>
                ))}
              </div>
            </div>
            <ColorRow title="웃옷" colors={SHIRT_COLORS} picked={colorPick.shirt}
                      onPick={shirtIndex => setColorPick(v => ({ ...v, shirt: shirtIndex }))} />
            <ColorRow title="바지" colors={PANTS_COLORS} picked={colorPick.pants}
                      onPick={pantsIndex => setColorPick(v => ({ ...v, pants: pantsIndex }))} />
          </div>
          <SelectedActionRow game={game} pick={pick} busy={busy}
                             onBuyOutfit={onBuyOutfit} onWearOutfit={onWearOutfit} onWearCostume={onWearCostume} />
          {colorsDiffer && (
            <div className="flex items-center justify-between gap-2 shrink-0">
              <span className="text-2xs text-text-dim">색을 고르면 미리보기에만 먼저 보여요.</span>
              <div className="flex gap-2">
                <Button variant="ghost" aria-label="색 되돌리기" disabled={busy}
                        onClick={() => setColorPick({ shirt: game.look.shirt, pants: game.look.pants })}>색 되돌리기</Button>
                <Button variant="ghost" aria-label="색 적용" disabled={busy}
                        onClick={() => onChangeClothes(colorPick.shirt, colorPick.pants)}>색 적용</Button>
              </div>
            </div>
          )}
        </div>
      )}
      {screen === 'hats' && (
        <div className="flex flex-col gap-2 flex-1 min-h-0">
          <div className={`flex flex-col gap-2 flex-1 min-h-0 ${SCROLL_Y}`}>
            {costumeWorn && (
              <CoverBanner>
                <b className="text-accent">코스튬이 모자를 덮고 있어요.</b> 모자를 바꾸면 코스튬을 벗었을 때 보여요.
              </CoverBanner>
            )}
            <div className="grid grid-cols-5 gap-2 content-start mobile:grid-cols-3">
              {hats.map(h => {
                const owned = game.hats.includes(h.id);
                const worn = game.look.hat === h.id;
                return (
                  <SlotCell key={h.id} ariaLabel={`${h.name}${worn ? ', 쓰는 중' : owned ? '' : ', 아직 없음'}`}
                            form={worn ? 'pressed' : owned ? 'raised' : 'sunken'} picked={hatId === h.id}
                            onSelect={() => setHatId(h.id)}
                            className="flex flex-col items-center gap-0.5 py-1.5">
                    <PersonSprite look={{ ...game.look, hat: h.id, costume: null }} scale={3} />
                    <span className="text-xs">{h.name}</span>
                  </SlotCell>
                );
              })}
            </div>
          </div>
          <HatDetailBox game={game} hatId={hatId ?? HATS[0].id} busy={busy} onBuy={onBuyHat} onWear={onWearHat} />
        </div>
      )}
    </ModalCard>
  );
}

/** 코스튬이 옷·모자를 덮고 있음을 알리는 배너 — 벗기는 아래 액션 줄 하나로 모은다 */
function CoverBanner({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border border-accent bg-accent/10 px-2 py-1.5 text-2xs leading-tight">
      <span className="min-w-0 break-keep">{children}</span>
    </div>
  );
}

/** 고른 항목의 액션 한 줄 — 카드 아래, 색 [되돌리기]·[입기] 줄 위에 둔다. 모자 상세 칸과 같은 위치·높이 감각을 쓴다 */
function SelectedActionRow({ game, pick, busy, onBuyOutfit, onWearOutfit, onWearCostume }: {
  game: GameState; pick: ItemPick; busy: boolean;
  onBuyOutfit: (outfitId: string) => void;
  onWearOutfit: (outfitId: string) => void;
  onWearCostume: (costumeId: string | null) => void;
}) {
  if (pick.kind === 'costume') {
    const d = costumeDetail(game, pick.id);
    return (
      <Inset className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-h-[44px] py-1.5 px-3 shrink-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
          <b className="pf-accent text-base text-gold truncate">{d.name}</b>
          <span className="text-xs text-text-dim">이벤트 보상</span>
          {d.worn && <span className="text-xs text-text-dim">입는 중</span>}
          {d.hint && <span className="text-xs text-text-dim break-keep">{d.hint}</span>}
        </div>
        <Button variant={d.action === 'unwear' ? 'ghost' : 'primary'}
                aria-label={`${d.name} 코스튬 ${d.action === 'unwear' ? '벗기' : d.action === 'wear' ? '입기' : '잠김'}`}
                disabled={busy || d.action === 'locked'}
                onClick={() => onWearCostume(d.action === 'unwear' ? null : pick.id)}>
          {d.action === 'unwear' ? '벗기' : d.action === 'wear' ? '입기' : '잠김'}
        </Button>
      </Inset>
    );
  }
  const d = outfitDetail(game, pick.id);
  const isEvent = d.source !== 'starter' && d.source !== 'gold';
  const price = fmtGold(d.price);
  return (
    <Inset className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-h-[44px] py-1.5 px-3 shrink-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
        <b className="pf-accent text-base text-gold truncate">{d.name}</b>
        {isEvent && d.eventHint && (
          <span className="text-xs text-text-dim break-keep">{d.eventHint}</span>
        )}
        {d.worn ? (
          <span className="text-xs text-text-dim">입는 중</span>
        ) : isEvent ? (
          <span className="text-xs text-text-dim">보유</span>
        ) : (
          <span className="text-xs text-text-dim">
            {d.source === 'starter' ? '무료' : d.owned ? '보유' : `가격 ${price}`}
          </span>
        )}
        {d.buyBlock && <span className="text-xs text-danger break-keep">{d.buyBlock}</span>}
      </div>
      {!d.worn && (d.action === 'buy' ? (
        <Button variant="primary" aria-label={`${d.name} 의상 사기`} disabled={busy || d.buyBlock !== null}
                onClick={() => onBuyOutfit(pick.id)}>사기 {price}</Button>
      ) : (
        <Button variant="primary" aria-label={`${d.name} 의상 입기`} disabled={busy}
                onClick={() => onWearOutfit(pick.id)}>입기</Button>
      ))}
    </Inset>
  );
}

/** 색 칸 한 줄 — 팔레트 색마다 고르는 칸이다 */
function ColorRow({ title, colors, picked, onPick }: {
  title: string; colors: readonly string[]; picked: number; onPick: (index: number) => void;
}) {
  return (
    <div>
      <Subheading>{title}</Subheading>
      <div className="grid grid-cols-12 gap-1.5 mobile:grid-cols-6">
        {colors.map((c, i) => (
          <SlotCell key={c} ariaLabel={`${title} ${i + 1}번 색`} picked={picked === i} onSelect={() => onPick(i)}
                    className="flex items-center justify-center p-1.5 min-h-11">
            <ColorSwatch color={c} big />
          </SlotCell>
        ))}
      </div>
    </div>
  );
}

/** 고른 모자의 상세 칸 — 높이를 고정해 버튼이 바뀌어도 배치가 흔들리지 않는다 */
function HatDetailBox({ game, hatId, busy, onBuy, onWear }: {
  game: GameState; hatId: string; busy: boolean;
  onBuy: (hatId: string) => void;
  onWear: (hatId: string | null) => void;
}) {
  const d = hatDetail(game, hatId);
  const state = d.worn ? '쓰고 있어요.' : d.owned ? '가지고 있어요.' : '아직 없어요.';
  if (d.action === 'achievement' || d.action === 'event') {
    return (
      <Inset className="flex items-center justify-between gap-3 min-h-[84px] py-2 px-3 shrink-0 mobile:flex-col mobile:items-stretch">
        <div className="flex flex-col gap-1 min-w-0">
          <b className="pf-accent text-base text-gold">{d.name}</b>
          {d.action === 'achievement' ? (
            <>
              {d.unlock && (
                <span className="text-xs text-text-dim break-keep break-words">해금 조건 {d.unlock.condition}</span>
              )}
              {d.unlock && (
                <span className="text-xs text-text-dim">진척 <ProgressCount current={d.unlock.current} target={d.unlock.target} tight /></span>
              )}
            </>
          ) : (
            <>
              <span className="text-xs text-text-dim break-keep break-words">{d.eventHint}</span>
              <span className="text-xs text-text-dim">{state}</span>
            </>
          )}
        </div>
        <Tip wraps text={d.buyBlock ?? ''} className="block mobile:self-end">
          <Button disabled>{d.action === 'event' ? '이벤트 한정' : '업적 모자'}</Button>
        </Tip>
      </Inset>
    );
  }
  const button = d.action === 'buy'
    ? <Button variant="primary" disabled={busy || d.buyBlock !== null} onClick={() => onBuy(hatId)}>사기 {fmtGold(d.price)}</Button>
    : d.action === 'wear'
      ? <Button variant="primary" disabled={busy} onClick={() => onWear(hatId)}>쓰기</Button>
      : <Button disabled={busy} onClick={() => onWear(null)}>벗기</Button>;
  return (
    <Inset className="flex items-center justify-between gap-3 min-h-[84px] py-2 px-3 shrink-0 mobile:flex-col mobile:items-stretch">
      <div className="flex flex-col gap-1 min-w-0">
        <b className="pf-accent text-base text-gold">{d.name}</b>
        {d.source === 'achievement' ? (
          <span className="text-xs text-text-dim break-keep break-words">
            업적 보상 {d.unlock && <span className="text-text">{d.unlock.achievementName}</span>}
          </span>
        ) : d.source === 'event' ? (
          <span className="text-xs text-text-dim break-keep break-words">
            {d.eventHint ? <>이벤트 한정 <span className="text-text">{d.eventHint}</span></> : '이벤트 한정 모자'}
          </span>
        ) : (
          <span className="text-xs text-text-dim">가격 <span className="pf-accent text-text">{fmtGold(d.price)}</span></span>
        )}
        <span className="text-xs text-text-dim">{state}</span>
      </div>
      <div className="shrink-0 mobile:self-end">
        {d.buyBlock ? <Tip wraps text={d.buyBlock} className="block">{button}</Tip> : button}
      </div>
    </Inset>
  );
}

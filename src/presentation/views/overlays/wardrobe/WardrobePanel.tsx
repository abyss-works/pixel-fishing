import { useState } from 'react';
import { HATS, LOOK_PRESETS, PANTS_COLORS, SHIRT_COLORS, hatById } from '../../../../game/content/wardrobe';
import type { Look } from '../../../../game/content/wardrobe';
import type { GameState } from '../../../../game/rules/logic';
import {
  OUTFIT_GRID, clothesChanged, colorsName, hatCountText, hatDetail, outfitDetail, outfitName, visibleHats,
} from '../../../../features/wardrobe/model/wardrobe';
import Button from '../../../ui/Button';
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
import { fmtGold } from '../../../ui/format';
import { SCROLL_Y } from '../../../ui/scrollArea';

type Screen = 'outfits' | 'colors' | 'hats';

// 옷장 창 — 680 폭, 높이 고정. 제목 아래 미리보기 줄(확대 그림, 배 위 필드 크기 그림, 이름)은 어느 탭에서나 같은 자리에 두고,
// 그 아래 탭 셋(의상, 색, 모자 가진 수/전체)을 둔다.
// 의상 탭은 카드를 고르면 미리보기에만 반영하고 상세 칸의 [사기]·[입기]로 확정한다.
// 색 탭은 색과 프리셋을 고르면 미리보기에만 반영하고 아래 [입기]로 확정한다. 모자 탭은 칸을 고르면 미리보기에 씌워 보인다.
export default function WardrobePanel({ game, busy, onWearOutfit, onBuyOutfit, onChangeClothes, onBuyHat, onWearHat, onClose }: {
  game: GameState;
  busy: boolean;
  onWearOutfit: (outfitId: string) => void;
  onBuyOutfit: (outfitId: string) => void;
  onChangeClothes: (shirt: number, pants: number) => void;
  onBuyHat: (hatId: string) => void;
  onWearHat: (hatId: string | null) => void;
  onClose: () => void;
}) {
  const hats = visibleHats(game);
  const [screen, setScreen] = useState<Screen>('outfits');
  const [outfitPick, setOutfitPick] = useState(game.look.outfit);
  const [colorPick, setColorPick] = useState({ shirt: game.look.shirt, pants: game.look.pants });
  const [hatId, setHatId] = useState(game.look.hat ?? HATS[0].id);
  const colorsDiffer = clothesChanged(game.look, colorPick);
  const hatOnPreview = screen === 'hats' ? hatId : game.look.hat;
  const outfitOwned = outfitPick === 'base' || game.outfits.includes(outfitPick);
  const previewOutfit = screen === 'colors' && !outfitOwned ? game.look.outfit : outfitPick;
  const preview: Look = { ...colorPick, outfit: previewOutfit, hat: hatOnPreview };
  const changed = previewOutfit !== game.look.outfit || colorsDiffer;
  const caption = screen === 'hats' ? '써 본 모습' : changed ? '고른 모습' : '지금 입은 모습';

  return (
    <ModalCard title="옷장" onClose={onClose} fixed>
      <Inset className="flex items-center gap-4 h-[108px] px-3 shrink-0">
        <PersonSprite look={preview} scale={4} ariaLabel="확대한 미리보기" />
        <PersonSprite look={preview} scale={2} boatTier={game.boat} ariaLabel="배 위 미리보기" />
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-2xs text-text-dim">{caption}</span>
          <b className="text-base text-text break-keep leading-tight line-clamp-2">
            {outfitName(previewOutfit)}, {colorsName(colorPick)} 색, {hatById(hatOnPreview)?.name ?? '모자 없음'}
          </b>
        </div>
      </Inset>
      <TabBar
        tabs={[
          { key: 'outfits' as Screen, label: '의상' },
          { key: 'colors' as Screen, label: '색' },
          { key: 'hats' as Screen, label: `모자 ${hatCountText(game)}` },
        ]}
        activeKey={screen}
        onSelect={setScreen}
      />
      {screen === 'outfits' && (
        <div className="flex flex-col gap-2 flex-1 min-h-0">
          <div className={`grid grid-cols-6 gap-2 flex-1 min-h-0 content-start auto-rows-min mobile:grid-cols-3 ${SCROLL_Y}`}>
            {OUTFIT_GRID.map(o => {
              const d = outfitDetail(game, o.id);
              const locked = !d.owned;
              return (
                <SlotCell key={o.id}
                          ariaLabel={`${o.name} 의상 고르기${d.worn ? ', 입는 중' : locked ? ', 잠김' : ''}`}
                          form={d.worn ? 'pressed' : locked ? 'sunken' : 'raised'} picked={outfitPick === o.id}
                          onSelect={() => setOutfitPick(o.id)}
                          className="flex flex-col items-center gap-0.5 py-1.5 min-h-[96px]">
                  <span className="relative shrink-0 bg-(--c-line) px-2 pt-1">
                    <PersonSprite look={{ ...colorPick, outfit: o.id, hat: null }} scale={3} />
                    {locked && <PixelIcon glyph="lock" size={12} className="absolute -right-1 -top-1 text-text-dim" />}
                  </span>
                  <span className="text-xs truncate max-w-full px-1">{o.name}</span>
                </SlotCell>
              );
            })}
          </div>
          <OutfitDetailBox game={game} outfitId={outfitPick} busy={busy}
                           onBuy={onBuyOutfit} onWear={onWearOutfit} />
        </div>
      )}
      {screen === 'colors' && (
        <div className="flex flex-col gap-2 flex-1 min-h-0">
          <div className={`flex flex-col gap-3 flex-1 min-h-0 ${SCROLL_Y}`}>
            <div>
              <Subheading>프리셋</Subheading>
              <div className="grid grid-cols-6 gap-2 mobile:grid-cols-3">
                {LOOK_PRESETS.map(p => (
                  <SlotCell key={p.name} ariaLabel={`${p.name} 색 조합 고르기`}
                            picked={colorPick.shirt === p.shirt && colorPick.pants === p.pants}
                            onSelect={() => setColorPick({ shirt: p.shirt, pants: p.pants })}
                            className="flex flex-col items-center gap-0.5 py-1.5">
                    <PersonSprite look={{ ...colorPick, shirt: p.shirt, pants: p.pants, outfit: previewOutfit, hat: null }} scale={3} />
                    <span className="text-xs">{p.name}</span>
                  </SlotCell>
                ))}
              </div>
            </div>
            <ColorRow title="웃옷" colors={SHIRT_COLORS} picked={colorPick.shirt}
                      onPick={shirt => setColorPick(v => ({ ...v, shirt }))} />
            <ColorRow title="바지" colors={PANTS_COLORS} picked={colorPick.pants}
                      onPick={pants => setColorPick(v => ({ ...v, pants }))} />
          </div>
          <div className="flex justify-end gap-2 shrink-0">
            <Button variant="ghost" disabled={!colorsDiffer || busy}
                    onClick={() => setColorPick({ shirt: game.look.shirt, pants: game.look.pants })}>되돌리기</Button>
            <Button variant="primary" disabled={!colorsDiffer || busy}
                    onClick={() => onChangeClothes(colorPick.shirt, colorPick.pants)}>입기</Button>
          </div>
        </div>
      )}
      {screen === 'hats' && (
        <div className="flex flex-col gap-2 flex-1 min-h-0">
          <div className={`grid grid-cols-5 gap-2 flex-1 min-h-0 content-start mobile:grid-cols-3 ${SCROLL_Y}`}>
            {hats.map(h => {
              const owned = game.hats.includes(h.id);
              const worn = game.look.hat === h.id;
              return (
                <SlotCell key={h.id} ariaLabel={`${h.name}${worn ? ', 쓰는 중' : owned ? '' : ', 아직 없음'}`}
                          form={worn ? 'pressed' : owned ? 'raised' : 'sunken'} picked={hatId === h.id}
                          onSelect={() => setHatId(h.id)}
                          className="flex flex-col items-center gap-0.5 py-1.5">
                  <PersonSprite look={{ ...colorPick, outfit: previewOutfit, hat: h.id }} scale={3} />
                  <span className="text-xs">{h.name}</span>
                </SlotCell>
              );
            })}
          </div>
          <HatDetailBox game={game} hatId={hatId} busy={busy} onBuy={onBuyHat} onWear={onWearHat} />
        </div>
      )}
    </ModalCard>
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
                    className="flex items-center justify-center p-1.5">
            <ColorSwatch color={c} big />
          </SlotCell>
        ))}
      </div>
    </div>
  );
}

/** 고른 의상의 상세 칸 — 이름, 상태, 가격 또는 획득처, [사기]·[입기]·[잠김] */
function OutfitDetailBox({ game, outfitId, busy, onBuy, onWear }: {
  game: GameState; outfitId: string; busy: boolean;
  onBuy: (outfitId: string) => void; onWear: (outfitId: string) => void;
}) {
  const d = outfitDetail(game, outfitId);
  const state = d.worn ? '입고 있어요.' : d.owned ? '입을 수 있어요.' : '아직 없어요.';
  return (
    <Inset className="flex items-center justify-between gap-3 min-h-[84px] py-2 px-3 shrink-0 mobile:flex-col mobile:items-stretch">
      <div className="flex flex-col gap-1 min-w-0">
        <b className="pf-accent text-base text-gold">{d.name}</b>
        {d.source === 'starter' ? (
          <span className="text-xs text-text-dim">처음부터 입을 수 있어요.</span>
        ) : d.source === 'event' ? (
          <span className="text-xs text-text-dim break-keep break-words">
            {d.eventHint ?? '이벤트 우편 보상'}
          </span>
        ) : d.owned ? (
          <span className="text-xs text-text-dim">산 의상이에요.</span>
        ) : (
          <span className="text-xs text-text-dim">가격 <span className="pf-accent text-text">{fmtGold(d.price)}</span></span>
        )}
        <span className="text-xs text-text-dim">{state}</span>
        {d.action === 'buy' && d.buyBlock !== null && (
          <span className="text-xs text-danger break-keep break-words">{d.buyBlock}</span>
        )}
      </div>
      <div className="shrink-0 mobile:self-end">
        {d.action === 'buy' ? (
          d.buyBlock ? (
            <Tip wraps text={d.buyBlock} className="block">
              <Button variant="primary" disabled>사기 {fmtGold(d.price)}</Button>
            </Tip>
          ) : (
            <Button variant="primary" disabled={busy} onClick={() => onBuy(outfitId)}>사기 {fmtGold(d.price)}</Button>
          )
        ) : d.action === 'locked' ? (
          <Tip wraps text={d.eventHint ?? ''} className="block">
            <Button disabled>잠김</Button>
          </Tip>
        ) : (
          <Button variant="primary" disabled={busy || d.worn} onClick={() => onWear(outfitId)}>입기</Button>
        )}
      </div>
    </Inset>
  );
}

/** 고른 모자의 상세 칸 — 높이를 고정해 버튼이 바뀌어도 배치가 흔들리지 않는다 */
function HatDetailBox({ game, hatId, busy, onBuy, onWear }: {
  game: GameState; hatId: string; busy: boolean;
  onBuy: (hatId: string) => void; onWear: (hatId: string | null) => void;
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

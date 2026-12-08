import { useState } from 'react';
import type { HatCatalogItem, WardrobeCatalog } from '../../../../../features/admin/model/contentCatalog';
import Badge from '../../../../ui/Badge';
import BoatSprite from '../../../../ui/BoatSprite';
import ColorSwatch from '../../../../ui/ColorSwatch';
import DataTable from '../../../../ui/DataTable';
import EmptyState from '../../../../ui/EmptyState';
import Inset from '../../../../ui/Inset';
import PersonSprite from '../../../../ui/PersonSprite';
import PillButton from '../../../../ui/PillButton';
import SlotCell from '../../../../ui/SlotCell';
import Subheading from '../../../../ui/Subheading';
import TableBox from '../../../../ui/TableBox';
import { fmtGold } from '../../../../ui/format';

/** 이벤트 모자 획득처 — 한 종씩 실제 받는 자리를 적는다 */
const EVENT_HAT_ACQUIRED: Readonly<Record<string, string>> = {
  'event-hat-basin-conical': '대회 전용 도감 완성',
  'event-hat-abyss-crown': '대회 전용 도감 완성',
  'santa-hat': '겨울 접속 선물',
};

const eventHatAcquired = (id: string): string => EVENT_HAT_ACQUIRED[id] ?? '이벤트 한정 모자';

export default function WardrobeCatalogSection({
  wardrobe, hats,
}: {
  wardrobe: WardrobeCatalog;
  hats: readonly HatCatalogItem[];
}) {
  const [outfitId, setOutfitId] = useState(wardrobe.defaultLook.outfit);
  const [selectedHatId, setSelectedHatId] = useState<string | null>(wardrobe.hats[0]?.id ?? null);
  const [selectedCostumeId, setSelectedCostumeId] = useState<string | null>(null);
  const [selectedBoatSkinId, setSelectedBoatSkinId] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'gold' | 'achievement' | 'event'>('all');

  const previewLook = {
    ...wardrobe.defaultLook,
    outfit: outfitId,
    hat: selectedHatId,
    costume: selectedCostumeId,
    boatSkin: selectedBoatSkinId,
  };
  const selectedHat = wardrobe.hats.find(h => h.id === selectedHatId) ?? null;
  const selectedCostume = wardrobe.costumes.find(c => c.id === selectedCostumeId) ?? null;
  const selectedBoatSkin = wardrobe.boatSkins.find(s => s.id === selectedBoatSkinId) ?? null;

  const visibleHats = sourceFilter === 'all'
    ? hats
    : hats.filter(h => h.source === sourceFilter);

  return (
    <div className="@container flex flex-col gap-4">
      <Inset className="flex flex-wrap items-center justify-between gap-4 p-3">
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <PersonSprite look={previewLook} scale={4} ariaLabel="확대한 캐릭터 미리보기" className="shrink-0" />
          <PersonSprite look={previewLook} scale={2} boatTier={1} ariaLabel="배 위 캐릭터 미리보기" className="shrink-0" />
          <PersonSprite look={previewLook} scale={3} headOnly ariaLabel="머리 미리보기" className="shrink-0" />
          <div className="flex flex-col gap-1 text-xs min-w-0">
            <span className="pf-accent text-sm text-gold">
              {selectedCostume ? `${selectedCostume.name} 코스튬` : selectedHat ? selectedHat.name : '모자 없음'}
            </span>
            <span className="text-text-dim">
              {selectedCostume
                ? '전신 코스튬 미리보기'
                : `${wardrobe.outfits.find(o => o.id === outfitId)?.name ?? '기본'} 의상`}
              {selectedBoatSkin ? ` / 배 스킨: ${selectedBoatSkin.name}` : ''}
            </span>
            {!selectedCostume && selectedHat && (
              <span className="text-text-dim">
                {selectedHat.source === 'gold'
                  ? `상점 구매 ${fmtGold(selectedHat.price)}`
                  : selectedHat.source === 'event'
                    ? `이벤트 획득: ${eventHatAcquired(selectedHat.id)}`
                    : `업적 획득: ${selectedHat.achievementName ?? ''} ${selectedHat.achievementDesc ?? ''}`}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <PillButton type="button" active={selectedHatId === null && selectedCostumeId === null}
                      onClick={() => { setSelectedHatId(null); setSelectedCostumeId(null); }}>
            모자 벗기
          </PillButton>
          {selectedBoatSkinId !== null && (
            <PillButton type="button" active={false} onClick={() => setSelectedBoatSkinId(null)}>
              원래 배 모습
            </PillButton>
          )}
        </div>
      </Inset>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Subheading>
            의상 ({wardrobe.outfits.length}종, 기본 {wardrobe.starterOutfitCount} / 골드 {wardrobe.goldOutfitCount})
          </Subheading>
          <div className="grid grid-cols-3 gap-2 @min-[600px]:grid-cols-6">
            {wardrobe.outfits.map(o => (
              <SlotCell key={o.id} ariaLabel={`${o.name} 의상 미리보기`}
                        picked={selectedCostumeId === null && outfitId === o.id}
                        onSelect={() => { setSelectedCostumeId(null); setOutfitId(o.id); }}
                        className="flex flex-col items-center gap-1 py-2">
                <PersonSprite look={{ ...wardrobe.defaultLook, outfit: o.id, hat: selectedHatId }} scale={3} />
                <span className="text-xs">{o.name}</span>
                <span className="text-2xs text-text-dim">{o.source === 'gold' ? `${o.sourceLabel} ${fmtGold(o.price)}` : o.sourceLabel}</span>
              </SlotCell>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <Subheading>코스튬 ({wardrobe.costumes.length}종)</Subheading>
          <div className="grid grid-cols-3 gap-2 @min-[600px]:grid-cols-6">
            {wardrobe.costumes.map(c => (
              <SlotCell key={c.id} ariaLabel={`${c.name} 코스튬 미리보기`}
                        picked={selectedCostumeId === c.id}
                        onSelect={() => setSelectedCostumeId(prev => prev === c.id ? null : c.id)}
                        className="flex flex-col items-center gap-1 py-2">
                <PersonSprite look={{ ...wardrobe.defaultLook, costume: c.id }} scale={3} />
                <span className="text-xs">{c.name}</span>
                <span className="text-2xs text-text-dim">{c.sourceLabel}</span>
              </SlotCell>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <Subheading>배 스킨 ({wardrobe.boatSkins.length}종)</Subheading>
          <div className="grid grid-cols-2 gap-2 @min-[600px]:grid-cols-4">
            {wardrobe.boatSkins.map(s => (
              <SlotCell key={s.id} ariaLabel={`${s.name} 배 스킨 미리보기`}
                        picked={selectedBoatSkinId === s.id}
                        onSelect={() => setSelectedBoatSkinId(prev => prev === s.id ? null : s.id)}
                        className="flex flex-col items-center gap-1 py-2">
                <BoatSprite tier={1} skinId={s.id} preset="row" ariaLabel={s.name} />
                <span className="text-xs">{s.name}</span>
                <span className="text-2xs text-text-dim">{s.sourceLabel}</span>
              </SlotCell>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Subheading>모자 카탈로그 (표시 {visibleHats.length} / 전체 {wardrobe.hats.length}종)</Subheading>
          <div className="flex items-center gap-1.5">
            <PillButton type="button" active={sourceFilter === 'all'} onClick={() => setSourceFilter('all')}>
              전체 ({hats.length})
            </PillButton>
            <PillButton type="button" active={sourceFilter === 'gold'} onClick={() => setSourceFilter('gold')}>
              상점 ({hats.filter(h => h.source === 'gold').length})
            </PillButton>
            <PillButton type="button" active={sourceFilter === 'achievement'} onClick={() => setSourceFilter('achievement')}>
              업적 ({hats.filter(h => h.source === 'achievement').length})
            </PillButton>
            <PillButton type="button" active={sourceFilter === 'event'} onClick={() => setSourceFilter('event')}>
              이벤트 ({hats.filter(h => h.source === 'event').length})
            </PillButton>
          </div>
        </div>

        {visibleHats.length === 0 ? (
          <EmptyState message="조건에 맞는 모자가 없어요." />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 @min-[520px]:grid-cols-4 @min-[760px]:grid-cols-6 @min-[1000px]:grid-cols-8">
              {visibleHats.map(h => (
                <SlotCell key={h.id} ariaLabel={`${h.name} 미리보기`}
                          picked={selectedHatId === h.id}
                          onSelect={() => setSelectedHatId(h.id)}
                          className="flex flex-col items-center gap-1 p-2">
                  <PersonSprite look={{ ...wardrobe.defaultLook, outfit: outfitId, hat: h.id }} scale={3} headOnly className="shrink-0" />
                  <span className="text-xs text-center leading-tight line-clamp-1 max-w-full">{h.name}</span>
                  <span className="text-2xs text-text-dim">
                    {h.source === 'gold' ? fmtGold(h.price) : h.source === 'event' ? eventHatAcquired(h.id) : (h.zoneName ?? '업적')}
                  </span>
                </SlotCell>
              ))}
            </div>

            <TableBox className="max-h-[420px] p-2">
              <DataTable>
                <thead>
                  <tr>
                    <th className="text-left">미리보기</th>
                    <th className="text-left">이름</th>
                    <th className="text-left">구분</th>
                    <th className="text-left">색상</th>
                    <th className="text-left">가격 및 획득처</th>
                    <th className="text-left">해금 조건</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleHats.map(h => (
                    <tr key={h.id} onClick={() => setSelectedHatId(h.id)} className="cursor-pointer hover:bg-surface-2">
                      <td><PersonSprite look={{ ...wardrobe.defaultLook, outfit: outfitId, hat: h.id }} scale={2} headOnly /></td>
                      <td className="whitespace-nowrap font-medium text-text">{h.name}</td>
                      <td className="whitespace-nowrap"><Badge>{h.sourceLabel}</Badge></td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <ColorSwatch color={h.color} />
                          {h.accentColor && <ColorSwatch color={h.accentColor} />}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-xs">
                        {h.source === 'gold'
                          ? <span className="pf-accent text-gold">{fmtGold(h.price)}</span>
                          : h.source === 'event'
                            ? eventHatAcquired(h.id)
                            : (h.achievementName ?? '업적')}
                      </td>
                      <td className="text-xs text-text-dim">
                        {h.source === 'gold' ? '상점 구매' : h.source === 'event' ? eventHatAcquired(h.id) : (h.achievementDesc ?? '--')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </TableBox>
          </>
        )}
      </div>
    </div>
  );
}

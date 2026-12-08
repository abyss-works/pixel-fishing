import { Fragment, useMemo, useState } from 'react';
import { FISH, RARITY, SPOTS } from '../../../../game/rules/logic';
import {
  BALANCE_EV_BASIS_LABELS, buildFishDeltaExport, buildFishSnapshotExport, countSimulationOverrides,
  filterSpots, formatHourlyBasis, hasSpotSimulationOverride, resetSpotPriceOverrides,
  selectBaseRarityWeight, selectSpotBudgets, selectDeltaValues, selectFishForSpot,
  selectSpotAxisEvs, selectSpotDraws, selectSpotHourlyEvs, selectSpotNightDraws,
  SIM_AXES, SPOT_RARITY_OPTIONS, SPOT_ZONE_OPTIONS, stepPercent,
} from '../../../../features/admin/model/fishSimulation';
import type { AxisEvs, SimOverrides, SpotHourlyEvs, SpotRarityFilter } from '../../../../features/admin/model/fishSimulation';
import DataTable from '../../../ui/DataTable';
import EmptyState from '../../../ui/EmptyState';
import Inset from '../../../ui/Inset';
import Note from '../../../ui/Note';
import { useDialogs } from '../../../ui/useDialogs';
import PixelIcon from '../../../ui/PixelIcon';
import IconButton from '../../../ui/IconButton';
import PillButton from '../../../ui/PillButton';
import Select from '../../../ui/Select';
import Subheading from '../../../ui/Subheading';
import TableBox from '../../../ui/TableBox';
import TextInput from '../../../ui/TextInput';
import Tip from '../../../ui/Tip';
import TitledCell from '../../../ui/TitledCell';
import { FishSpriteThumb } from './FishSpriteThumb';
import { cx } from '../../../ui/cx';
import { AdminCard, AdminTableWrap } from '../layout';
import type { AdminViewMode } from '../viewMode';

// 시뮬레이션 구역, **수역 단위 통합 대시보드**. 한 칸 안에 편집과 통계가 같이 산다. 어종별 데이터와 통계치를 나누지 않아 수치를 조절하면 그 자리에서 즉시 읽힌다.
//
//   [칸 제목] 해역명, 요구 파워, 배 단계 + 접기 토글(기본 접힘), 오버라이드가 있을 때 수역 초기화 버튼
//   [왼쪽]   축별 EV 요약 띠(5축 + 지역 내 Δ + Δ직전), 좁은 화면에서는 위에 놓인다
//   [오른쪽] 어종 행, 등급/예산, 가격, 개체가중치는 인라인 편집(오버라이드), 확률은 실시간
//
// 오버라이드는 저장 안 됨(새로고침 초기화). 확정 변경은 어종 데이터, 수역 데이터 수정이 정본이다.

const SPOT_KEY = 'admin-spots-expanded';

/** Δ 셀, **비율(%)이 본체**다(절대치는 꼭 필요한 곳만). prev=null은 '--' */
function Delta({ prev, cur }: { prev: number | null; cur: number }) {
  if (prev === null || !Number.isFinite(prev)) return <span className="text-text-dim">--</span>;
  const { diff, percent, unchanged } = selectDeltaValues(prev, cur);
  if (unchanged) return <span className="text-text-dim">±0</span>;
  const up = diff > 0;
  return (
    <span className={up ? 'text-gold pf-accent whitespace-nowrap'
                        : 'text-danger pf-accent whitespace-nowrap'}>
      {percent !== null ? `${percent > 0 ? '+' : ''}${percent.toFixed(0)}%` : `${diff > 0 ? '+' : ''}${diff.toFixed(1)}G`}
    </span>
  );
}

export default function FishTab({ mode = 'detail' }: { mode?: AdminViewMode } = {}) {
  const [sbBudgets, setSbBudgets] = useState<SimOverrides['budgets']>({});
  const [sbFish, setSbFish] = useState<Record<string, Record<string, number>>>({});
  const [sbPrice, setSbPrice] = useState<Record<string, number>>({});
  const [zoneFilter, setZoneFilter] = useState('all');
  const [rarityFilter, setRarityFilter] = useState<SpotRarityFilter>('all');
  const [query, setQuery] = useState('');
  const [openSpots, setOpenSpots] = useState<Set<string>>(() => {
    try {
      const raw = sessionStorage.getItem(SPOT_KEY);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set<string>();
    } catch { return new Set<string>(); }
  });
  const sim = useMemo<SimOverrides>(
    () => ({ budgets: sbBudgets, fishWeights: sbFish, price: sbPrice }),
    [sbBudgets, sbFish, sbPrice],
  );

  // 전체 5축 EV, 편집할 때마다 다시 계산(닫힌형이라 저렴한다)
  const evsBySpot = useMemo(() => new Map<string, AxisEvs>(
    SPOTS.map(spot => [spot.id, selectSpotAxisEvs(spot.id, sim)])),
  [sim]);
  const hourlyBySpot = useMemo(() => new Map<string, SpotHourlyEvs>(
    SPOTS.map(spot => [spot.id, selectSpotHourlyEvs(spot.id, sim)])),
  [sim]);
  const spotIndex = useMemo(() => new Map(SPOTS.map((spot, i) => [spot.id, i])), []);
  const filteredSpots = useMemo(() => filterSpots(SPOTS, zoneFilter, query, rarityFilter), [zoneFilter, query, rarityFilter]);

  const persistOpen = (next: Set<string>) => {
    try { sessionStorage.setItem(SPOT_KEY, JSON.stringify([...next])); } catch { /* 무해 */ }
  };
  const toggleSpot = (id: string) => {
    setOpenSpots(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      persistOpen(next);
      return next;
    });
  };
  const allFilteredOpen = filteredSpots.length > 0 && filteredSpots.every(s => openSpots.has(s.id));
  const toggleAll = () => {
    setOpenSpots(prev => {
      const next = new Set(prev);
      if (allFilteredOpen) {
        for (const s of filteredSpots) next.delete(s.id);
      } else {
        for (const s of filteredSpots) next.add(s.id);
      }
      persistOpen(next);
      return next;
    });
  };

  const { notice, dialogs } = useDialogs();
  const tell = (body: string) => void notice({ title: 'JSON 추출', body });

  const exportJson = async () => {
    const payload = buildFishSnapshotExport(SPOTS, sim, evsBySpot, new Date().toISOString(), hourlyBySpot);
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      tell('어종 현황 JSON을 클립보드에 복사했어요.');
    } catch {
      console.log('pf-export', JSON.stringify(payload, null, 2));
      tell('클립보드에 접근하지 못했어요. 개발자 콘솔(pf-export)에서 복사해 주세요.');
    }
  };

  // 변화량(Δ)만 추출, sb* ≠ null 인 항목만 모은다. 오버라이드 0건이면 빈 spots.
  const deltaCount = countSimulationOverrides(sim);

  const exportDeltaJson = async () => {
    const payload = buildFishDeltaExport(SPOTS, sim, evsBySpot, new Date().toISOString(), hourlyBySpot);
    if (!payload) {
      tell('변경된 항목이 없어요. Δ JSON이 비어 있어요.');
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      tell(`변화량 Δ JSON(${deltaCount}건)을 클립보드에 복사했어요.`);
    } catch {
      console.log('pf-export-delta', JSON.stringify(payload, null, 2));
      tell('클립보드에 접근하지 못했어요. 개발자 콘솔(pf-export-delta)에서 복사해 주세요.');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <Subheading>해역 시뮬레이션 (어종 {FISH.length}종 및 해역 {SPOTS.length}개)</Subheading>
        <div className="flex flex-wrap items-center gap-2">
          <Select compact value={zoneFilter} onChange={e => setZoneFilter(e.target.value)} aria-label="구역 필터">
            {SPOT_ZONE_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </Select>
          <Select compact value={rarityFilter} onChange={e => setRarityFilter(e.target.value as SpotRarityFilter)} aria-label="등급 필터">
            {SPOT_RARITY_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </Select>
          <TextInput compact value={query} onChange={e => setQuery(e.target.value)}
                     placeholder="해역 또는 어종 검색" className="w-[180px]" aria-label="어종 또는 해역 검색" />
          <span className="text-2xs text-text-dim">{filteredSpots.length}/{SPOTS.length}개 해역</span>
          {mode === 'detail' && (
            <>
              <PillButton type="button" onClick={toggleAll} disabled={filteredSpots.length === 0}>
                {allFilteredOpen ? '모두 접기' : '모두 펼치기'}
              </PillButton>
              <PillButton type="button" aria-label="변화량 Δ JSON 추출"
                      onClick={exportDeltaJson}
                      disabled={deltaCount === 0}>
                <PixelIcon glyph="download" size={12} />Δ JSON{deltaCount > 0 ? ` (${deltaCount})` : ''}
              </PillButton>
              <PillButton type="button" aria-label="어종 데이터 JSON 추출"
                      onClick={exportJson}>
                <PixelIcon glyph="download" size={12} />현황 JSON
              </PillButton>
            </>
          )}
        </div>
      </div>

      {mode === 'summary' ? (
        <AdminCard title={`해역별 어종 기대값 요약 (${filteredSpots.length}/${SPOTS.length})`}>
          <AdminTableWrap scroll>
            <DataTable>
              <thead>
                <tr>
                  <th className="text-left">해역</th>
                  <th className="text-right">요구 파워</th>
                  <th className="text-right">어종 수</th>
                  <th className="text-right">무판정 1회 EV</th>
                  <th className="text-right">GOOD 1회 EV</th>
                  <th className="text-right">시간당 EV (GOOD)</th>
                </tr>
              </thead>
              <tbody>
                {filteredSpots.map(spot => {
                  const evs = evsBySpot.get(spot.id)!;
                  const hourly = hourlyBySpot.get(spot.id)!;
                  const spotFish = selectFishForSpot(spot.id, false);
                  const fishCount = rarityFilter === 'all'
                    ? spotFish.length
                    : spotFish.filter(f => f.rarity === rarityFilter).length;
                  return (
                    <tr key={spot.id}>
                      <td className="text-xs font-medium">{spot.name}</td>
                      <td className="text-right">{spot.powerReq}</td>
                      <td className="text-right">{fishCount}종</td>
                      <td className="text-right">{`${evs.normal.toFixed(1)}G`}</td>
                      <td className="text-right">{`${evs.good.toFixed(1)}G`}</td>
                      <td className="text-right pf-accent text-gold">{`${Math.round(hourly.evs.good).toLocaleString('ko-KR')}G/h`}</td>
                    </tr>
                  );
                })}
                {filteredSpots.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-3 text-center text-text-dim">조건에 맞는 해역이 없어요.</td>
                  </tr>
                )}
              </tbody>
            </DataTable>
          </AdminTableWrap>
        </AdminCard>
      ) : (
        <>
          <Note size="xs" className="my-0">
            입력칸은 시뮬레이션 오버라이드예요. 흐린 글씨가 확정값이며 비우면 원본으로 돌아가요.
            저장되지 않아서 새로고침하면 초기화돼요. 기대값 띠와 어종 행의 확률은 입력하는 즉시 함께 움직여요.
          </Note>

          {/* 수역별 통합 대시보드, 한 칸에 통계 띠와 편집 가능한 어종 행 */}
          {filteredSpots.map(spot => {
            const idx = spotIndex.get(spot.id) ?? 0;
            return (
              <SpotDashboard key={spot.id} spot={spot}
                             rarityFilter={rarityFilter}
                             open={openSpots.has(spot.id)}
                             onToggle={() => toggleSpot(spot.id)}
                             evs={evsBySpot.get(spot.id)!} prevEvs={idx > 0 ? evsBySpot.get(SPOTS[idx - 1].id)! : null}
                             hourly={hourlyBySpot.get(spot.id)!}
                             prevHourly={idx > 0 ? hourlyBySpot.get(SPOTS[idx - 1].id)! : null}
                             sim={sim}
                             setBudgets={setSbBudgets} setWeights={setSbFish} setPrice={setSbPrice} />
            );
          })}
          {filteredSpots.length === 0 && (
            <EmptyState message="조건에 맞는 해역이 없어요." />
          )}
        </>
      )}
      {dialogs}
    </div>
  );
}

/** 한 수역의 통합 대시보드, [통계 띠]와 [편집 표]가 한 칸 안의 오목한 칸에 같이 산다 */
function SpotDashboard({ spot, rarityFilter, open, onToggle, evs, prevEvs, hourly, prevHourly, sim, setBudgets, setWeights, setPrice }: {
  spot: (typeof SPOTS)[number];
  rarityFilter: SpotRarityFilter;
  open: boolean;
  onToggle: () => void;
  evs: AxisEvs;
  prevEvs: AxisEvs | null;
  hourly: SpotHourlyEvs;
  prevHourly: SpotHourlyEvs | null;
  sim: SimOverrides;
  setBudgets: React.Dispatch<React.SetStateAction<SimOverrides['budgets']>>;
  setWeights: React.Dispatch<React.SetStateAction<Record<string, Record<string, number>>>>;
  setPrice: React.Dispatch<React.SetStateAction<Record<string, number>>>;
}) {
  const bid = spot.id as string;
  // 낮 어종(확률 계산, 예산 편집 대상)과 밤 전용 어종을 가른다, drawRows(day 풀)는
  // night를 안 담아 확률, 등급 합계가 낮 시간대 기준으로 정직하게 나온다.
  const list = useMemo(() => selectFishForSpot(spot.id, false), [spot.id]);
  const nightList = useMemo(() => selectFishForSpot(spot.id, true), [spot.id]);
  const visibleList = useMemo(
    () => (rarityFilter === 'all' ? list : list.filter(f => f.rarity === rarityFilter)),
    [list, rarityFilter],
  );
  const visibleNightList = useMemo(
    () => (rarityFilter === 'all' ? nightList : nightList.filter(f => f.rarity === rarityFilter)),
    [nightList, rarityFilter],
  );
  const allSpotFish = useMemo(() => [...list, ...nightList], [list, nightList]);
  const draws = useMemo(
    () => selectSpotDraws(spot.id, sim),
    [spot.id, sim],
  );
  const nightDraws = useMemo(
    () => (nightList.length > 0 ? selectSpotNightDraws(spot.id, sim) : new Map()),
    [spot.id, nightList.length, sim],
  );

  const dropKey = <K extends string>(obj: Record<string, unknown>, key: K) => {
    const { [key]: _drop, ...rest } = obj; return rest;
  };
  const hasOverride = hasSpotSimulationOverride(bid, sim, allSpotFish);

  return (
    <TitledCell className="@container" aria-labelledby={`h-${bid}`}
      title={
        /* 칸 제목 줄, 해역 식별 + 펼침 토글, 오른쪽에 수역 초기화 */
        <span className="flex flex-wrap items-center justify-between gap-2">
          <IconButton glyph={open ? 'caretDown' : 'caretRight'} size={10}
                  aria-expanded={open}
                  aria-label={`${spot.name} ${open ? '접기' : '펼치기'}`}
                  onClick={onToggle}
                  className="gap-1">
            <span id={`h-${bid}`}>{spot.name}</span>
            <span className="text-xs text-text-dim pf-accent ml-1 inline-flex flex-wrap items-center gap-x-2">
              <span>요구 파워 {spot.powerReq ?? '-'}</span>
              <span>배{spot.boatTier}</span>
              {'rarityWeight' in spot && spot.rarityWeight ? <span>예산 오버라이드</span> : null}
            </span>
          </IconButton>
          {hasOverride && (
            <PillButton type="button" aria-label={`${spot.name} 오버라이드 초기화`}
                    onClick={() => {
                      setBudgets(p => ({ ...p, [bid]: {} }));
                      setWeights(p => ({ ...p, [bid]: {} }));
                      setPrice(p => resetSpotPriceOverrides(p, allSpotFish));
                    }}>
              이 해역 초기화
            </PillButton>
          )}
        </span>
      }>
      {open && (
        // 넓은 화면에서는 통계 띠(내용 폭)와 어종 표(남는 폭)를 나란히 둔다
        <Inset className="grid grid-cols-1 gap-3 p-2 @min-[1100px]:grid-cols-[auto_minmax(0,1fr)] @min-[1100px]:items-start">
          {/* ── 기대값 띠, 행=축(수동 3 + 방치 2, 그룹 구분선 분리), 열=[축명|EV(1회)|1회 대비|지역 내|시간당(G/h)|시간당 대비] ──
              지역내Δ: 수동 사다리는 직전 판정 대비 %를 연쇄한다. 방치는 사다리가 아니라
              폭 하나, 마지막 방치 행(진입)에 한 번만 표기하고 플래토에는 붙이지 않는다. */}
          <div className="flex flex-col gap-1.5 min-w-0">
            <TableBox>
              <DataTable>
                <thead>
                  <tr>
                    <th scope="col" className="whitespace-nowrap">기대값 (골드)</th>
                    <th scope="col" className="whitespace-nowrap">EV (1회)</th>
                    <th scope="col" className="whitespace-nowrap">1회 대비</th>
                    <th scope="col" className="whitespace-nowrap">지역 내</th>
                    <th scope="col" className="whitespace-nowrap">시간당 (G/h)</th>
                    <th scope="col" className="whitespace-nowrap">시간당 대비</th>
                  </tr>
                </thead>
                <tbody>
                  {SIM_AXES.map((a, ai) => {
                    const v = evs[a.key];
                    const pv = prevEvs ? prevEvs[a.key] : null;
                    const hv = hourly.evs[a.key];
                    const phv = prevHourly ? prevHourly.evs[a.key] : null;
                    // 그룹 전환점, 수동→방치 경계에 소제목 행을 놓아 "같은 선상이 아님"을 표시
                    const groupDivider = ai === 3;
                    // 지역 내 변화량, 수동 사다리만 연쇄 %. 방치는 폭 하나(진입 행에만).
                    let inRegion: string | null = null;
                    if (a.group === 'manual' && ai > 0) {
                      const prevKey = SIM_AXES[ai - 1].key;
                      inRegion = fmtPct(stepPercent(evs[prevKey], v));
                    } else if (a.key === 'idleWorst') {
                      inRegion = `폭 ${fmtPct(stepPercent(evs.idleWorst, evs.idleBest))}`;
                    }
                    return (
                      <Fragment key={a.key}>
                        {groupDivider && (
                          <tr aria-hidden="true">
                            <td colSpan={6}
                                className="bg-surface/60 text-2xs text-text-dim py-0.5 px-1 border-y border-line">
                              방치: 파워 여유에 따른 자동 획득 (사다리 아님)
                            </td>
                          </tr>
                        )}
                        <tr key={a.key} className={ai % 2 ? '' : 'bg-surface/40'}>
                          <th scope="row"
                              className={cx('whitespace-nowrap text-left', a.group === 'manual' && ai === 0 ? 'text-gold' : '')}>
                            {a.group === 'idle' ? `${a.label} ×${a.mult(spot.id).commonMult}` : a.label}
                          </th>
                          <td className="pf-accent whitespace-nowrap text-gold">{v.toFixed(1)}G</td>
                          <td><Delta prev={pv} cur={v} /></td>
                          <td className={cx('pf-accent whitespace-nowrap',
                                            inRegion ? 'text-text' : 'text-text-dim')}>
                            {inRegion ?? '--'}
                          </td>
                          <td className="pf-accent whitespace-nowrap text-gold">{fmtHourlyGold(hv)}</td>
                          <td><Delta prev={phv} cur={hv} /></td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </DataTable>
            </TableBox>
            <Note size="2xs" className="my-0 px-1">
              {`${formatHourlyBasis(hourly.entryLevel, hourly.plateauLevel)}\n${BALANCE_EV_BASIS_LABELS.perCatch}`}
            </Note>
          </div>

          {/* ── 어종 행, 편집 + 실시간 확률 ── */}
          <TableBox>
            <DataTable>
              <thead>
                <tr>
                  <th scope="col" className="whitespace-nowrap">등급 및 예산</th>
                  <th scope="col">그림</th>
                  <th scope="col" className="whitespace-nowrap">이름</th>
                  <th scope="col">가격</th>
                  <th scope="col" className="whitespace-nowrap">개체 가중치</th>
                  <th scope="col">확률</th>
                  <th scope="col">등급 합계</th>
                </tr>
              </thead>
              <tbody>
                {visibleList.map((f, i) => {
                  const d = draws.get(f.id)!;
                  const firstOfGrade = i === 0 || visibleList[i - 1].rarity !== f.rarity;
                  return (
                    <tr key={f.id}>
                      <td>
                        {firstOfGrade && (
                          <div className="flex items-center gap-1">
                            {RARITY[f.rarity].name}
                            {f.rarity === 'common' ? (
                              <span className="w-14 text-right tabular-nums" aria-label={`${spot.name} 일반 가중치(계산값)`}>
                                {selectSpotBudgets(spot.id, sim)[f.rarity]}
                              </span>
                            ) : <TextInput compact type="number" min={0}
                                   placeholder={String(selectBaseRarityWeight(spot.id, f.rarity))}
                                   value={sim.budgets[bid]?.[f.rarity] ?? ''}
                                   aria-label={`${spot.name} ${f.rarity} 예산`}
                                   onChange={e => setBudgets(p => {
                                     const cur = p[bid] ?? {};
                                     if (e.target.value === '') {
                                       return { ...p, [bid]: dropKey(cur, f.rarity) };
                                     }
                                     const n = Number(e.target.value);
                                     if (!Number.isFinite(n) || n < 0) return p;
                                     return { ...p, [bid]: { ...cur, [f.rarity]: n } };
                                   })}
                                   className="w-14" />}
                          </div>
                        )}
                      </td>
                      <td><FishSpriteThumb fish={f} /></td>
                      <td className="whitespace-nowrap">{f.name}</td>
                      <td className="whitespace-nowrap">
                        <TextInput compact type="number" min={0} placeholder={String(f.price)}
                               value={sim.price[f.id] ?? ''}
                               aria-label={`${f.name} 가격`}
                               onChange={e => setPrice(p => {
                                 if (e.target.value === '') return dropKey(p, f.id);
                                 const n = Number(e.target.value);
                                 if (!Number.isFinite(n) || n < 0) return p;
                                 return { ...p, [f.id]: n };
                               })}
                               className="w-16" />G
                      </td>
                      <td>
                        <TextInput compact type="number" min={0} step="0.5" placeholder="1"
                               value={sim.fishWeights[bid]?.[f.id] ?? ''}
                               aria-label={`${f.name} 개체 가중치`}
                               onChange={e => setWeights(p => {
                                 const cur = p[bid] ?? {};
                                 if (e.target.value === '') return { ...p, [bid]: dropKey(cur, f.id) };
                                 const n = Number(e.target.value);
                                 if (!Number.isFinite(n) || n < 0) return p;
                                 return { ...p, [bid]: { ...cur, [f.id]: n } };
                               })}
                               className="w-14" />
                      </td>
                      <td className="pf-accent whitespace-nowrap">{d.fishPct.toFixed(3)}%</td>
                      <td className="pf-accent whitespace-nowrap">
                        {firstOfGrade ? `${d.gradePct.toFixed(2)}%` : (
                          <Tip plain hoverOnly text="위 줄과 같은 등급">
                            <span className="text-text-dim">
                              <PixelIcon glyph="caretDown" size={8} className="rotate-180" />
                            </span>
                          </Tip>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visibleNightList.length > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={7} className="bg-bg/80 text-2xs text-accent py-0.5 px-1 border-y border-line">
                      밤 전용. 낮 시간대 풀에 없음. 게임 22시부터 다음 6시까지이며 심야 02시 최대 가중치를 기준으로 해요. 아래 확률은 밤 시간대 풀 기준이에요.
                    </td>
                  </tr>
                )}
                {visibleNightList.map(f => {
                  const nd = nightDraws.get(f.id);
                  return (
                    <tr key={f.id}>
                      <td><span className="text-2xs text-accent">밤</span></td>
                      <td><FishSpriteThumb fish={f} /></td>
                      <td className="whitespace-nowrap">{f.name}
                        <span className="text-2xs text-text-dim ml-1">({RARITY[f.rarity].name})</span></td>
                      <td className="whitespace-nowrap">
                        <TextInput compact type="number" min={0} placeholder={String(f.price)}
                               value={sim.price[f.id] ?? ''}
                               aria-label={`${f.name} 가격`}
                               onChange={e => setPrice(p => {
                                 if (e.target.value === '') return dropKey(p, f.id);
                                 const n = Number(e.target.value);
                                 if (!Number.isFinite(n) || n < 0) return p;
                                 return { ...p, [f.id]: n };
                               })}
                               className="w-16" />G
                      </td>
                      <td>
                        <TextInput compact type="number" min={0} step="0.5" placeholder={String(nd?.individualWeight ?? 1)}
                               value={sim.fishWeights[bid]?.[f.id] ?? ''}
                               aria-label={`${f.name} 개체 가중치`}
                               onChange={e => setWeights(p => {
                                 const cur = p[bid] ?? {};
                                 if (e.target.value === '') return { ...p, [bid]: dropKey(cur, f.id) };
                                 const n = Number(e.target.value);
                                 if (!Number.isFinite(n) || n < 0) return p;
                                 return { ...p, [bid]: { ...cur, [f.id]: n } };
                               })}
                               className="w-14" />
                      </td>
                      <td className="pf-accent whitespace-nowrap">
                        <Tip plain hoverOnly text="밤 시간대 풀 기준">
                          {nd ? `${nd.fishPct.toFixed(3)}%` : '--'}
                        </Tip>
                      </td>
                      <td className="text-2xs text-accent whitespace-nowrap">
                        <Tip plain hoverOnly text="밤 시간대 풀 기준 등급 합계">
                          밤 전용 {nd ? `${nd.gradePct.toFixed(2)}%` : '--'}
                        </Tip>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          </TableBox>
        </Inset>
      )}
    </TitledCell>
  );
}

function fmtPct(v: number): string {
  return `${v > 0 ? '+' : ''}${v.toFixed(0)}%`;
}

function fmtHourlyGold(v: number): string {
  return `${Math.round(v).toLocaleString('ko-KR')}G/h`;
}

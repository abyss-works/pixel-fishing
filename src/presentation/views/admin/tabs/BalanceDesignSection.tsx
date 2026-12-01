// 관리자 밸런스 설계 — 낚싯대, 해역 진입 레벨, 첫 강화 시간, 등급 가격, 배 게이트를 바꿔
// 전환 시간과 역전, 가격 경고를 바로 읽는다. 게임 데이터는 데이터 모듈이 현재 값을 그대로 넘긴다.
import { useMemo, useState } from 'react';
import { balanceDesignGameData } from '../../../../features/admin/model/balanceDesignData.js';
import { computeDesign } from '../../../../features/admin/model/balanceDesign.js';
import type { DesignVerdict } from '../../../../features/admin/model/balanceDesign.js';
import {
  fishFloorWarnings, gradePriceWarnings, gradeTable,
} from '../../../../features/admin/model/balanceDesignGrades.js';
import type { DesignGrades } from '../../../../features/admin/model/balanceDesignGrades.js';
import { boatFameWarnings, boatTable, fmtDuration } from '../../../../features/admin/model/balanceDesignBoats.js';
import type { DesignBoatPlan } from '../../../../features/admin/model/balanceDesignBoats.js';
import { stageCompare } from '../../../../features/admin/model/balanceDesignStages.js';
import { defaultPlan } from '../../../../features/admin/model/balanceDesignPlan.js';
import { AdminCard, AdminTableWrap } from '../layout';
import DataTable from '../../../ui/DataTable';
import Note from '../../../ui/Note';
import PillButton from '../../../ui/PillButton';
import Select from '../../../ui/Select';
import TextInput from '../../../ui/TextInput';

const n0 = (x: number | null): string => (x === null ? '--' : Math.round(x).toLocaleString('ko-KR'));
const n1 = (x: number | null): string => (x === null ? '--' : x.toFixed(1));
const VERDICT_LABEL: Record<DesignVerdict, string> = { none: '--', normal: '정상', tolerated: '허용', reversed: '역전' };
const VERDICT_CLASS: Record<DesignVerdict, string> = {
  none: 'text-text-dim', normal: 'text-text-dim', tolerated: 'text-gold', reversed: 'text-danger',
};
const MODE_LABEL: Record<DesignGrades['mode'], string> = { game: '현재 가격 비율', formula: '단계 배율', share: 'EV 몫 목표' };

export default function BalanceDesignSection() {
  const gd = useMemo(() => balanceDesignGameData(), []);
  const [plan, setPlan] = useState<DesignBoatPlan>(() => defaultPlan(gd));

  const result = useMemo(() => computeDesign(plan, { gameData: gd }), [plan, gd]);
  const gradeResult = useMemo(() => gradeTable(plan, result, gd), [plan, result, gd]);
  const boatRows = useMemo(() => boatTable(plan, result, gradeResult.rows, gd), [plan, result, gradeResult, gd]);
  const stages = useMemo(() => stageCompare(plan, result, gradeResult.rows, boatRows, gd), [plan, result, gradeResult, boatRows, gd]);
  const warnings = useMemo(() => [
    ...result.warnings,
    ...gradeResult.warnings,
    ...gradePriceWarnings(gradeResult.rows),
    ...fishFloorWarnings(gradeResult.rows),
    ...boatFameWarnings(boatRows, plan.boat),
    ...stages.warnings,
  ], [result, gradeResult, boatRows, stages, plan.boat]);

  const flat = useMemo(() => plan.regions.flatMap((r, ri) => r.spots.map((s, si) => ({ ri, si, s }))), [plan]);
  const setRod = (key: 'start' | 'g' | 'power1' | 'perLevel', value: number): void => {
    setPlan((p) => ({ ...p, rod: { ...p.rod, [key]: value } }));
  };
  const setSpot = (ri: number, si: number, patch: { level?: number; hMin?: number | null }): void => {
    setPlan((p) => ({
      ...p,
      regions: p.regions.map((r, i) => (i !== ri ? r : {
        ...r,
        spots: r.spots.map((s, j) => (j !== si ? s : { ...s, ...patch })),
      })),
    }));
  };
  const setGrades = (patch: Partial<DesignGrades>): void => {
    setPlan((p) => ({ ...p, grades: { ...p.grades, ...patch } }));
  };
  const setAhead = (ahead: number): void => {
    setPlan((p) => ({
      ...p,
      grades: { ...p.grades, stageState: { ...(p.grades?.stageState ?? { ahead: 0, basis: 'now' }), ahead } },
    }));
  };

  return (
    <AdminCard
      title="밸런스 설계"
      actions={<PillButton type="button" onClick={() => setPlan(defaultPlan(gd))}>기본 안</PillButton>}
    >
      <Note size="xs">
        낚싯대와 해역 진입 레벨, 첫 강화 시간을 바꿔 골드 전환 시간과 역전을 확인해요.
        해역 이름, 진입 레벨, 강화비 곡선, 어종 가격은 현재 게임 데이터를 그대로 읽어요.
        명성 대기는 배 게이트 표에 따로 보여요. 확정 변경은 게임 데이터 파일이 정본이에요.
      </Note>

      <div className="mb-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-2xs text-text-dim">
          시작 강화비
          <TextInput compact type="number" min={1} step={1} value={plan.rod.start}
                      onChange={(e) => setRod('start', Number(e.target.value))} aria-label="시작 강화비" />
        </label>
        <label className="flex flex-col gap-1 text-2xs text-text-dim">
          강화비 증가율
          <TextInput compact type="number" min={1} step={0.01} value={plan.rod.g}
                      onChange={(e) => setRod('g', Number(e.target.value))} aria-label="강화비 증가율" />
        </label>
        <label className="flex flex-col gap-1 text-2xs text-text-dim">
          레벨당 파워
          <TextInput compact type="number" min={1} step={1} value={plan.rod.perLevel}
                      onChange={(e) => setRod('perLevel', Number(e.target.value))} aria-label="레벨당 파워" />
        </label>
        <label className="flex flex-col gap-1 text-2xs text-text-dim">
          허용 폭(%)
          <TextInput compact type="number" min={0} step={1} value={Math.round(plan.tolerance * 100)}
                      onChange={(e) => setPlan((p) => ({ ...p, tolerance: Number(e.target.value) / 100 }))} aria-label="역전 허용 폭" />
        </label>
        <label className="flex flex-col gap-1 text-2xs text-text-dim">
          배 가격 비율(%)
          <TextInput compact type="number" min={0} step={1} value={Math.round(plan.boat.ratio * 100)}
                      onChange={(e) => setPlan((p) => ({ ...p, boat: { ...p.boat, ratio: Number(e.target.value) / 100 } }))} aria-label="배 가격 비율" />
        </label>
        <label className="flex flex-col gap-1 text-2xs text-text-dim">
          가격 모드
          <Select compact value={plan.grades?.mode ?? 'game'} onChange={(e) => setGrades({ mode: e.target.value as DesignGrades['mode'] })} aria-label="가격 모드">
            {Object.entries(MODE_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-2xs text-text-dim">
          앞 지역 수
          <TextInput compact type="number" min={-3} max={3} step={1} value={plan.grades?.stageState?.ahead ?? 0}
                      onChange={(e) => setAhead(Number(e.target.value))} aria-label="등급 단계 이동" />
        </label>
      </div>

      <AdminTableWrap scroll maxHeight={460}>
        <DataTable aria-label="해역별 골드 전환 시간">
          <thead>
            <tr>
              <th>해역</th><th>레벨</th><th>파워</th><th>첫 강화 시간(h)</th><th>강화비</th>
              <th>시간당 수입</th><th>골드 전환 시간</th><th>역전</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row, i) => {
              const loc = flat[i];
              const hMin = loc?.s.hMin ?? null;
              return (
                <tr key={row.uid}>
                  <td>{row.name}</td>
                  <td>
                    <TextInput compact type="number" min={1} step={1} value={loc?.s.level ?? row.level}
                                onChange={(e) => loc && setSpot(loc.ri, loc.si, { level: Number(e.target.value) })}
                                aria-label={`${row.name} 진입 레벨`} />
                  </td>
                  <td>{n0(row.power)}</td>
                  <td>
                    <TextInput compact type="number" min={0} step={0.1} value={hMin === null ? '' : (hMin / 60).toFixed(2)}
                                placeholder="공식" onChange={(e) => {
                                  if (!loc) return;
                                  const raw = e.target.value;
                                  setSpot(loc.ri, loc.si, { hMin: raw === '' ? null : Number(raw) * 60 });
                                }} aria-label={`${row.name} 첫 강화 시간`} />
                  </td>
                  <td>{n0(row.cost)}</td>
                  <td>{n0(row.ev)}</td>
                  <td>{n1(row.transHours)}</td>
                  <td><span className={VERDICT_CLASS[row.verdict]}>{VERDICT_LABEL[row.verdict]}</span></td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      </AdminTableWrap>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <div>
          <p className="mb-1 text-xs text-text-dim">등급별 낮 대표 가격</p>
          <AdminTableWrap scroll maxHeight={300}>
            <DataTable aria-label="등급별 낮 대표 가격">
              <thead>
                <tr><th>해역</th><th>일반</th><th>희귀</th><th>영웅</th><th>전설</th><th>EV 검산</th></tr>
              </thead>
              <tbody>
                {gradeResult.rows.map((g) => (
                  <tr key={g.uid}>
                    <td>{g.name}</td>
                    <td>{n0(g.dayPrice.common)}</td>
                    <td>{n0(g.dayPrice.rare)}</td>
                    <td>{n0(g.dayPrice.epic)}</td>
                    <td>{n0(g.dayPrice.legendary)}</td>
                    <td>{n0(g.evCheck)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </AdminTableWrap>
        </div>
        <div>
          <p className="mb-1 text-xs text-text-dim">배 게이트</p>
          <AdminTableWrap scroll maxHeight={300}>
            <DataTable aria-label="배 게이트">
              <thead>
                <tr><th>배</th><th>가격</th><th>명성 하한</th><th>명성 시간</th><th>골드 시간</th></tr>
              </thead>
              <tbody>
                {boatRows.length === 0 ? (
                  <tr><td colSpan={5} className="text-text-dim">배를 사는 해역이 없어요.</td></tr>
                ) : boatRows.map((b) => (
                  <tr key={`${b.toIdx}-${b.index}`}>
                    <td>{b.toName}</td>
                    <td>{n0(b.price)}</td>
                    <td>{n0(b.fameReq)}</td>
                    <td>{b.fameHours === null ? '--' : fmtDuration(b.fameHours)}</td>
                    <td>{fmtDuration(b.goldHours)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </AdminTableWrap>
        </div>
      </div>

      <p className="mt-3 text-xs text-text-dim">
        등급 단계 비교(골드 누적): {stages.same ? '이동 없음' : `${stages.design.name} ${n1(stages.design.totalHours)}시간 대 ${stages.other ? `${stages.other.name} ${n1(stages.other.totalHours)}시간` : '--'}`}
      </p>

      {warnings.length > 0 && (
        <div className="mt-2">
          <p className="mb-1 text-xs text-danger">경고 {warnings.length}건</p>
          {warnings.slice(0, 12).map((w, i) => <Note key={`${w.kind}-${i}`} tone="warn" size="xs" className="my-1">{w.text}</Note>)}
          {warnings.length > 12 && <Note tone="warn" size="xs" className="my-1">외 {warnings.length - 12}건이 있어요.</Note>}
        </div>
      )}
    </AdminCard>
  );
}

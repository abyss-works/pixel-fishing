// 레이아웃 폭 검사의 판정 로직 - 브라우저와 분리한 순수 함수. 페이지에서 잰 값(Measure)을 받아 항목별 통과/위반을 낸다.

export interface Rect { x: number; y: number; width: number; height: number }

export type TierId = 'default' | 'tight' | 'two-row';
export const TIER_LABEL: Record<TierId, string> = { default: '기본', tight: '간격 축소', 'two-row': '두 행' };

/** 단계 경계 - 스테이지 폭이 wide 이상이면 기본, tight 이상 wide 미만이면 간격 축소, tight 미만이면 두 행 */
export interface TierBounds { tight: number; wide: number }
export interface TierClassInfo extends TierBounds { baseGap: number }

/** 제품의 단계 클래스 문자열에서 경계(`@max-[Npx]`)와 기본 단계의 칸 사이 간격(`--hdr-gap`의 첫 값)을 읽는다 */
export function parseTierClass(cls: string): TierClassInfo {
  const bounds = [...new Set([...cls.matchAll(/@max-\[(\d+)px\]/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
  const gap = /\[--hdr-gap:(\d+)px\]/.exec(cls);
  if (bounds.length !== 2 || !gap) {
    throw new Error('헤더 단계 클래스에서 경계 두 개와 기본 칸 간격을 읽지 못했습니다. 단계 정의의 형식이 바뀐 것으로 보입니다.');
  }
  return { tight: bounds[0], wide: bounds[1], baseGap: Number(gap[1]) };
}

export const expectedTier = (stageWidth: number, b: TierBounds): TierId =>
  stageWidth >= b.wide ? 'default' : stageWidth >= b.tight ? 'tight' : 'two-row';

/** 헤더의 계산된 변수로 실제 단계를 판별한다. rows는 두 행 본문이 켜졌는가, gap은 칸 사이 간격(px) */
export const observedTier = (v: { rows: boolean; gap: number }, baseGap: number): TierId =>
  v.rows ? 'two-row' : v.gap === baseGap ? 'default' : 'tight';

export const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export interface Clickable { label: string; rect: Rect }
export interface Overlap { a: string; b: string; width: number; height: number }

/** 누를 수 있는 요소끼리 겹친 쌍과 겹친 크기 */
export function findOverlaps(items: readonly Clickable[]): Overlap[] {
  const out: Overlap[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i].rect;
      const b = items[j].rect;
      if (!rectsOverlap(a, b)) continue;
      out.push({
        a: items[i].label, b: items[j].label,
        width: round(Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)),
        height: round(Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)),
      });
    }
  }
  return out;
}

export interface ClippedText { text: string; scrollWidth: number; clientWidth: number }

/** 페이지에서 잰 값 */
export interface Measure {
  viewportWidth: number;
  /** 뷰포트 폭에서 사이드바 폭을 뺀 값 */
  stageWidth: number;
  tier: { rows: boolean; gap: number };
  /** 헤더 행의 바깥 여백(px) */
  inset: number;
  stage: Rect;
  sidebar: Rect;
  bar: Rect;
  menu: Rect;
  clipped: ClippedText[];
  clickables: Clickable[];
}

export const CHECKS = [
  ['viewport', '뷰포트 안'], ['overlap', '겹침'], ['inStage', '스테이지 안'], ['gap', '간격'],
  ['center', '세로 중심'], ['clip', '글자 잘림'], ['tier', '단계'],
] as const;
export type CheckId = typeof CHECKS[number][0];
export interface Check { ok: boolean; detail: string }

export interface CaseResult {
  stageWidth: number;
  tier: TierId;
  expectedTier: TierId;
  checks: Record<CheckId, Check>;
  observations: Overlap[];
}

/** 간격과 위치에 허용하는 오차(px) */
const GAP_TOLERANCE = 1;
const CENTER_TOLERANCE = 2;
/** 스테이지 경계 비교의 부동소수 오차(px) */
const EDGE_EPS = 0.5;

const round = (n: number) => Math.round(n * 10) / 10;
const pass: Check = { ok: true, detail: '' };
const fail = (detail: string): Check => ({ ok: false, detail });
const fmtRect = (r: Rect) => `x${round(r.x)}~${round(r.x + r.width)} y${round(r.y)}~${round(r.y + r.height)}`;

export function judgeCase(m: Measure, info: TierClassInfo): CaseResult {
  const { bar, menu } = m;
  const gap = menu.x - (bar.x + bar.width);
  const centerDiff = Math.abs(menu.y + menu.height / 2 - (bar.y + bar.height / 2));
  const tier = observedTier(m.tier, info.baseGap);
  const want = expectedTier(m.stageWidth, info);
  const inside = (r: Rect) => r.x >= m.stage.x - EDGE_EPS && r.x + r.width <= m.stage.x + m.stage.width + EDGE_EPS
    && r.y >= m.stage.y - EDGE_EPS && r.y + r.height <= m.stage.y + m.stage.height + EDGE_EPS;
  const inViewport = (r: Rect) => r.x >= -EDGE_EPS && r.x + r.width <= m.viewportWidth + EDGE_EPS;
  const checks: Record<CheckId, Check> = {
    viewport: inViewport(m.stage) && inViewport(m.sidebar) ? pass
      : fail(`뷰포트 폭 ${m.viewportWidth} 밖: 스테이지 ${fmtRect(m.stage)}, 사이드바 ${fmtRect(m.sidebar)}`),
    overlap: rectsOverlap(bar, menu) ? fail(`자원 바 ${fmtRect(bar)}와 메뉴 버튼 ${fmtRect(menu)}가 겹칩니다`) : pass,
    inStage: inside(bar) && inside(menu) ? pass
      : fail(`스테이지 ${fmtRect(m.stage)} 밖: 자원 바 ${fmtRect(bar)}, 메뉴 버튼 ${fmtRect(menu)}`),
    gap: gap >= m.inset - GAP_TOLERANCE ? pass : fail(`간격 ${round(gap)}px < 바깥 여백 ${m.inset}px`),
    center: centerDiff <= CENTER_TOLERANCE ? pass : fail(`세로 중심 차 ${round(centerDiff)}px`),
    clip: m.clipped.length === 0 ? pass
      : fail(m.clipped.map(c => `"${c.text}" ${c.scrollWidth} > ${c.clientWidth}`).join(', ')),
    tier: tier === want ? pass : fail(`스테이지 ${m.stageWidth}px의 기대 단계는 ${TIER_LABEL[want]}, 실제는 ${TIER_LABEL[tier]}`),
  };
  return { stageWidth: m.stageWidth, tier, expectedTier: want, checks, observations: findOverlaps(m.clickables) };
}

export interface Row {
  width: number;
  state: string;
  /** 자원 바에 화면으로 나온 글자 */
  shown?: string;
  result: CaseResult;
}

export function summarize(rows: readonly Row[]): { violations: number; observations: number } {
  return {
    violations: rows.reduce((n, r) => n + Object.values(r.result.checks).filter(c => !c.ok).length, 0),
    observations: rows.reduce((n, r) => n + r.result.observations.length, 0),
  };
}

/** 한글처럼 넓은 글자를 2칸으로 센 표시 폭 */
const cellWidth = (s: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);
const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - cellWidth(s)));

/** 폭 × 상태 표와 위반 상세, 관측 목록 */
export function formatReport(rows: readonly Row[]): string {
  const head = ['폭', '상태', '스테이지', '단계', ...CHECKS.map(([, label]) => label), '관측'];
  const body = rows.map(r => [
    String(r.width), r.state, String(r.result.stageWidth), TIER_LABEL[r.result.tier],
    ...CHECKS.map(([id]) => (r.result.checks[id].ok ? '통과' : '위반')), String(r.result.observations.length),
  ]);
  const widths = head.map((h, i) => Math.max(...[h, ...body.map(b => b[i])].map(cellWidth)));
  const line = (cells: string[]) => cells.map((c, i) => pad(c, widths[i])).join('  ').trimEnd();
  const out = [line(head), ...body.map(line)];
  const sum = summarize(rows);
  const violations = rows.flatMap(r => CHECKS.filter(([id]) => !r.result.checks[id].ok)
    .map(([id, label]) => `- 폭 ${r.width} / ${r.state} / ${label}: ${r.result.checks[id].detail}`));
  out.push('', `위반 ${sum.violations}건, 관측 ${sum.observations}건`);
  if (violations.length > 0) out.push('', '위반 상세', ...violations);
  const obs = rows.flatMap(r => r.result.observations.map(o => `- 폭 ${r.width} / ${r.state}: ${o.a} / ${o.b} (${o.width}x${o.height}px)`));
  if (obs.length > 0) out.push('', '관측(스테이지 안 누를 수 있는 요소끼리의 겹침, 실패로 치지 않음)', ...obs);
  return out.join('\n');
}

// ============================================================================
// 보상 칩·어종 카드 픽스처 실측 판정
// ============================================================================

export const REWARD_CHIP_EXPECTED_HEIGHT = 28;
const CHIP_HEIGHT_EPS = 0.5;
const LINE_Y_TOLERANCE = 2;
const SLUG_LEAK_RE = /__retired-slug-sentinel__|\b[a-z]{2,}(?:-[a-z0-9]+){2,}\b/g;

export interface FixtureChipMeasure {
  kind: string;
  text: string;
  rect: Rect;
  protrudingChildren: { tag: string; rect: Rect }[];
}

export interface FixtureChipListMeasure {
  rect: Rect;
  scrollWidth: number;
  clientWidth: number;
  chips: FixtureChipMeasure[];
}

export interface FixtureFishCardMeasure {
  state: string;
  rect: Rect;
  scrollWidth: number;
  clientWidth: number;
  canvas: Rect | null;
  protrudingChildren: { tag: string; rect: Rect }[];
}

export interface FixtureMeasure {
  label: string;
  viewportWidth: number;
  expectWrapped: boolean;
  docScrollWidth: number;
  docClientWidth: number;
  lists: FixtureChipListMeasure[];
  fishCards: FixtureFishCardMeasure[];
  visibleText: string;
}

export const FIXTURE_CHECKS = [
  ['chipHeight', '칩 높이'],
  ['protrusion', '자식 돌출'],
  ['overflow', '가로 넘침'],
  ['slugLeak', '슬러그 노출'],
] as const;
export type FixtureCheckId = typeof FIXTURE_CHECKS[number][0];

export interface FixtureCaseResult {
  label: string;
  viewportWidth: number;
  chipCount: number;
  lineCount: number;
  fishCardCount: number;
  checks: Record<FixtureCheckId, Check>;
}

/** 보상 칩들을 y 좌표 기준으로 시각 줄 단위로 묶는다 */
function groupChipLines(chips: readonly FixtureChipMeasure[]): FixtureChipMeasure[][] {
  const sorted = [...chips].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const lines: FixtureChipMeasure[][] = [];
  for (const chip of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].rect.y - chip.rect.y) <= LINE_Y_TOLERANCE) {
      last.push(chip);
    } else {
      lines.push([chip]);
    }
  }
  return lines;
}

export function judgeFixtureCase(m: FixtureMeasure): FixtureCaseResult {
  const heightIssues: string[] = [];
  const protrusionIssues: string[] = [];
  const overflowIssues: string[] = [];
  let totalChips = 0;
  let maxLines = 0;

  if (m.lists.length === 0) {
    heightIssues.push('보상 칩 목록([data-reward-chip-list])을 찾지 못했습니다');
  }

  for (let li = 0; li < m.lists.length; li++) {
    const list = m.lists[li];
    totalChips += list.chips.length;
    if (list.chips.length === 0) {
      heightIssues.push(`목록 #${li + 1}: 보상 칩이 0개입니다`);
      continue;
    }
    if (list.scrollWidth > list.clientWidth) {
      overflowIssues.push(`보상 목록 #${li + 1} scrollWidth(${list.scrollWidth}) > clientWidth(${list.clientWidth})`);
    }
    const lines = groupChipLines(list.chips);
    if (lines.length > maxLines) maxLines = lines.length;
    if (m.expectWrapped && lines.length < 2) {
      heightIssues.push(`목록 #${li + 1}: 줄바꿈 기대(>=2줄)이나 실제 ${lines.length}줄`);
    }

    for (let ri = 0; ri < lines.length; ri++) {
      const row = lines[ri];
      const heights = row.map(c => c.rect.height);
      const minH = Math.min(...heights);
      const maxH = Math.max(...heights);
      const spread = round(maxH - minH);
      if (spread > CHIP_HEIGHT_EPS) {
        heightIssues.push(`목록 #${li + 1} ${ri + 1}줄: 높이 편차 ${spread}px (min ${round(minH)}px, max ${round(maxH)}px)`);
      }
      for (const chip of row) {
        if (Math.abs(chip.rect.height - REWARD_CHIP_EXPECTED_HEIGHT) > CHIP_HEIGHT_EPS) {
          heightIssues.push(`칩(${chip.kind} "${chip.text}"): 높이 ${round(chip.rect.height)}px !== ${REWARD_CHIP_EXPECTED_HEIGHT}px`);
        }
        const chipBottom = chip.rect.y + chip.rect.height;
        const listBottom = list.rect.y + list.rect.height;
        const chipRight = chip.rect.x + chip.rect.width;
        const listRight = list.rect.x + list.rect.width;
        if (chipBottom > listBottom + EDGE_EPS || chipRight > listRight + EDGE_EPS) {
          protrusionIssues.push(`칩(${chip.kind} "${chip.text}") 목록 경계 이탈: ${fmtRect(chip.rect)} vs ${fmtRect(list.rect)}`);
        }
        for (const child of chip.protrudingChildren) {
          protrusionIssues.push(`칩(${chip.kind} "${chip.text}") 내부 ${child.tag} 돌출: ${fmtRect(child.rect)} vs ${fmtRect(chip.rect)}`);
        }
      }
    }
  }

  if (m.docScrollWidth > m.docClientWidth) {
    overflowIssues.push(`문서 가로 넘침: scrollWidth(${m.docScrollWidth}) > clientWidth(${m.docClientWidth})`);
  }

  if (m.fishCards.length === 0) {
    protrusionIssues.push('어종 카드([data-audit-fish-card])를 찾지 못했습니다');
  }
  for (let fi = 0; fi < m.fishCards.length; fi++) {
    const card = m.fishCards[fi];
    if (card.scrollWidth > card.clientWidth) {
      overflowIssues.push(`어종 카드 #${fi + 1}(${card.state}) 가로 넘침: ${card.scrollWidth} > ${card.clientWidth}`);
    }
    if (!card.canvas || card.canvas.width <= 0 || card.canvas.height <= 0) {
      protrusionIssues.push(`어종 카드 #${fi + 1}(${card.state}) 스프라이트 캔버스 누락`);
    }
    for (const child of card.protrudingChildren) {
      protrusionIssues.push(`어종 카드 #${fi + 1}(${card.state}) 내부 ${child.tag} 돌출: ${fmtRect(child.rect)} vs ${fmtRect(card.rect)}`);
    }
  }

  const leakedSlugs = [...new Set(m.visibleText.match(SLUG_LEAK_RE) ?? [])];

  return {
    label: m.label,
    viewportWidth: m.viewportWidth,
    chipCount: totalChips,
    lineCount: maxLines,
    fishCardCount: m.fishCards.length,
    checks: {
      chipHeight: heightIssues.length === 0 ? pass : fail(heightIssues.join('; ')),
      protrusion: protrusionIssues.length === 0 ? pass : fail(protrusionIssues.join('; ')),
      overflow: overflowIssues.length === 0 ? pass : fail(overflowIssues.join('; ')),
      slugLeak: leakedSlugs.length === 0 ? pass : fail(`가시 텍스트 내 슬러그 검출: ${leakedSlugs.join(', ')}`),
    },
  };
}

export function summarizeFixtures(rows: readonly FixtureCaseResult[]): { violations: number } {
  return {
    violations: rows.reduce((n, r) => n + Object.values(r.checks).filter(c => !c.ok).length, 0),
  };
}

export function formatFixtureReport(rows: readonly FixtureCaseResult[]): string {
  const head = ['픽스처', '폭', '칩', '줄', '카드', ...FIXTURE_CHECKS.map(([, label]) => label)];
  const body = rows.map(r => [
    r.label, String(r.viewportWidth), String(r.chipCount), String(r.lineCount), String(r.fishCardCount),
    ...FIXTURE_CHECKS.map(([id]) => (r.checks[id].ok ? '통과' : '위반')),
  ]);
  const widths = head.map((h, i) => Math.max(...[h, ...body.map(b => b[i])].map(cellWidth)));
  const line = (cells: string[]) => cells.map((c, i) => pad(c, widths[i])).join('  ').trimEnd();
  const out = ['', '픽스처 실측 결과', line(head), ...body.map(line)];
  const sum = summarizeFixtures(rows);
  const violations = rows.flatMap(r => FIXTURE_CHECKS.filter(([id]) => !r.checks[id].ok)
    .map(([id, label]) => `- ${r.label} (${r.viewportWidth}px) / ${label}: ${r.checks[id].detail}`));
  out.push('', `픽스처 위반 ${sum.violations}건`);
  if (violations.length > 0) out.push('', '픽스처 위반 상세', ...violations);
  return out.join('\n');
}

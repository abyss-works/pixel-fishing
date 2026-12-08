import { describe, expect, it } from 'vitest';
import {
  expectedTier, findOverlaps, formatFixtureReport, formatReport, judgeCase, judgeFixtureCase,
  observedTier, parseTierClass, rectsOverlap, summarize, summarizeFixtures,
} from './judge';
import type { FixtureMeasure, Measure, Rect } from './judge';

const BOUNDS = { tight: 640, wide: 772 };
const r = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

describe('parseTierClass', () => {
  it('단계 경계와 기본 칸 간격을 클래스 문자열에서 읽는다', () => {
    const cls = '[--hdr-gap:18px] @max-[772px]:[--hdr-gap:8px] @max-[640px]:[--hdr-inset:8px] @max-[772px]:[--hdr-pad:12px]';
    expect(parseTierClass(cls)).toEqual({ tight: 640, wide: 772, baseGap: 18 });
  });
  it('경계가 둘이 아니면 오류다', () => {
    expect(() => parseTierClass('[--hdr-gap:18px] @max-[772px]:[--hdr-gap:8px]')).toThrow();
  });
});

describe('expectedTier', () => {
  it.each([[772, 'default'], [771, 'tight'], [640, 'tight'], [639, 'two-row'], [1536, 'default']] as const)(
    '스테이지 폭 %i는 %s', (w, tier) => expect(expectedTier(w, BOUNDS)).toBe(tier));
});

describe('observedTier', () => {
  it('행 변수가 켜지면 두 행, 아니면 칸 간격이 기본과 같을 때 기본', () => {
    expect(observedTier({ rows: true, gap: 8 }, 18)).toBe('two-row');
    expect(observedTier({ rows: false, gap: 18 }, 18)).toBe('default');
    expect(observedTier({ rows: false, gap: 8 }, 18)).toBe('tight');
  });
});

describe('rectsOverlap', () => {
  it('넓이가 있는 교차만 겹침이다', () => {
    expect(rectsOverlap(r(0, 0, 10, 10), r(5, 5, 10, 10))).toBe(true);
    expect(rectsOverlap(r(0, 0, 10, 10), r(10, 0, 10, 10))).toBe(false);
    expect(rectsOverlap(r(0, 0, 10, 10), r(20, 20, 5, 5))).toBe(false);
  });
});

describe('findOverlaps', () => {
  it('겹친 쌍과 겹친 크기를 돌려준다', () => {
    const found = findOverlaps([
      { label: 'A', rect: r(0, 0, 10, 10) }, { label: 'B', rect: r(6, 4, 10, 10) }, { label: 'C', rect: r(100, 0, 5, 5) },
    ]);
    expect(found).toEqual([{ a: 'A', b: 'B', width: 4, height: 6 }]);
  });
});

/** 스테이지 772(기본 단계)에서 문제가 없는 측정값 */
const good = (): Measure => ({
  viewportWidth: 1156, stageWidth: 772,
  tier: { rows: false, gap: 18 }, inset: 12,
  stage: r(0, 0, 772, 800), sidebar: r(772, 0, 384, 800), bar: r(100, 12, 500, 60), menu: r(612, 12, 60, 60),
  clipped: [], clickables: [],
});
const ctx = { ...BOUNDS, baseGap: 18 };

describe('judgeCase', () => {
  it('문제가 없으면 모든 항목이 통과다', () => {
    const c = judgeCase(good(), ctx);
    expect(c.tier).toBe('default');
    expect(Object.values(c.checks).every(v => v.ok)).toBe(true);
    expect(c.observations).toEqual([]);
  });

  it('사이드바가 뷰포트 밖으로 나가면 위반이다', () => {
    const c = judgeCase({ ...good(), sidebar: r(800, 0, 384, 800) }, ctx);
    expect(c.checks.viewport.ok).toBe(false);
    expect(judgeCase({ ...good(), stage: r(-20, 0, 772, 800) }, ctx).checks.viewport.ok).toBe(false);
  });

  it('자원 바와 메뉴 버튼이 겹치면 위반이다', () => {
    const c = judgeCase({ ...good(), menu: r(590, 12, 60, 60) }, ctx);
    expect(c.checks.overlap.ok).toBe(false);
    expect(c.checks.gap.ok).toBe(false);
  });

  it('스테이지 밖으로 나가면 위반이다', () => {
    const c = judgeCase({ ...good(), menu: r(740, 12, 60, 60) }, ctx);
    expect(c.checks.inStage.ok).toBe(false);
  });

  it('간격이 바깥 여백보다 1px을 넘게 좁으면 위반, 1px 이내는 허용한다', () => {
    expect(judgeCase({ ...good(), menu: r(611, 12, 60, 60) }, ctx).checks.gap.ok).toBe(true);
    expect(judgeCase({ ...good(), menu: r(609, 12, 60, 60) }, ctx).checks.gap.ok).toBe(false);
  });

  it('세로 중심이 2px을 넘게 어긋나면 위반이다', () => {
    expect(judgeCase({ ...good(), menu: r(612, 14, 60, 60) }, ctx).checks.center.ok).toBe(true);
    expect(judgeCase({ ...good(), menu: r(612, 15, 60, 60) }, ctx).checks.center.ok).toBe(false);
  });

  it('잘린 글자가 있으면 위반이고 상세에 글자가 든다', () => {
    const c = judgeCase({ ...good(), clipped: [{ text: '999.9K', scrollWidth: 50, clientWidth: 40 }] }, ctx);
    expect(c.checks.clip.ok).toBe(false);
    expect(c.checks.clip.detail).toContain('999.9K');
  });

  it('스테이지 폭에 맞지 않는 단계는 위반이다 - 639에서 간격 축소', () => {
    const m: Measure = { ...good(), stageWidth: 639, stage: r(0, 0, 639, 800), tier: { rows: false, gap: 8 }, inset: 8 };
    const c = judgeCase(m, ctx);
    expect(c.tier).toBe('tight');
    expect(c.expectedTier).toBe('two-row');
    expect(c.checks.tier.ok).toBe(false);
  });


  it('누를 수 있는 요소끼리 겹친 것은 관측이고 위반이 아니다', () => {
    const m = { ...good(), clickables: [
      { label: '입력', rect: r(10, 700, 300, 40) }, { label: '칩', rect: r(200, 710, 100, 30) },
    ] };
    const c = judgeCase(m, ctx);
    expect(c.observations).toHaveLength(1);
    expect(Object.values(c.checks).every(v => v.ok)).toBe(true);
  });
});

describe('summarize', () => {
  it('위반 항목 수와 관측 수를 센다', () => {
    const ok = judgeCase(good(), ctx);
    const bad = judgeCase({ ...good(), sidebar: r(800, 0, 384, 800), menu: r(590, 12, 60, 60) }, ctx);
    expect(summarize([{ width: 1156, state: '초기', result: ok }]).violations).toBe(0);
    expect(summarize([{ width: 1156, state: '초기', result: ok }, { width: 900, state: '최장', result: bad }]).violations).toBe(3);
  });
});

describe('formatReport', () => {
  it('표에 폭, 상태, 항목별 결과를 쓰고 위반 상세를 붙인다', () => {
    const bad = judgeCase({ ...good(), sidebar: r(800, 0, 384, 800) }, ctx);
    const text = formatReport([{ width: 1156, state: '최장', result: bad }]);
    expect(text).toContain('1156');
    expect(text).toContain('위반 1건');
    expect(text).toContain('폭 1156 / 최장 / 뷰포트 안');
  });
});

const goodFixture = (): FixtureMeasure => ({
  label: '모바일 픽스처',
  viewportWidth: 360,
  expectWrapped: true,
  docScrollWidth: 360,
  docClientWidth: 360,
  lists: [
    {
      rect: r(12, 60, 336, 62),
      scrollWidth: 336,
      clientWidth: 336,
      chips: [
        { kind: 'gold', text: '50,000G', rect: r(12, 60, 90, 28), protrudingChildren: [] },
        { kind: 'hat', text: '강태공 모자', rect: r(108, 60, 110, 28), protrudingChildren: [] },
        { kind: 'costume', text: '강태공 세트', rect: r(12, 94, 110, 28), protrudingChildren: [] },
      ],
    },
  ],
  fishCards: [
    { state: 'discovered', rect: r(12, 140, 106, 96), scrollWidth: 106, clientWidth: 106, canvas: r(40, 148, 48, 24), protrudingChildren: [] },
    { state: 'undiscovered', rect: r(126, 140, 106, 96), scrollWidth: 106, clientWidth: 106, canvas: r(154, 148, 48, 24), protrudingChildren: [] },
  ],
  visibleText: '50,000G 강태공 모자 강태공 세트 알 수 없는 모자 ??? 미확인',
});

describe('judgeFixtureCase', () => {
  it('높이 28px 일치·돌출 없음·넘침 없음·슬러그 없음이면 모두 통과한다', () => {
    const res = judgeFixtureCase(goodFixture());
    expect(res.lineCount).toBe(2);
    expect(Object.values(res.checks).every(c => c.ok)).toBe(true);
    expect(summarizeFixtures([res]).violations).toBe(0);
    expect(formatFixtureReport([res])).toContain('픽스처 위반 0건');
  });

  it('같은 줄 내 보상 칩 높이 편차나 28px 불일치를 위반으로 잡는다', () => {
    const m = goodFixture();
    m.lists[0].chips[1].rect = r(108, 60, 110, 44);
    const res = judgeFixtureCase(m);
    expect(res.checks.chipHeight.ok).toBe(false);
    expect(res.checks.chipHeight.detail).toContain('높이 편차');
  });

  it('자식 돌출, 목록 경계 이탈, 가로 넘침, kebab-case 슬러그 노출을 각각 위반으로 잡는다', () => {
    const m = goodFixture();
    m.docScrollWidth = 390;
    m.lists[0].chips[0].protrudingChildren = [{ tag: 'CANVAS', rect: r(12, 55, 32, 44) }];
    m.visibleText = '강태공 모자 event-hat-angler-champion';
    const res = judgeFixtureCase(m);
    expect(res.checks.protrusion.ok).toBe(false);
    expect(res.checks.overflow.ok).toBe(false);
    expect(res.checks.slugLeak.ok).toBe(false);
    expect(res.checks.slugLeak.detail).toContain('event-hat-angler-champion');
    expect(summarizeFixtures([res]).violations).toBe(3);
  });
});

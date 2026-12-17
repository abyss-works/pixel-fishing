// @vitest-environment node
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { newState } from '../../src/game/rules/logic.js';
import { jsonValueEqual, snapshotInsert, stateRow, versionUpdate } from './save.js';

const dialect = new PgDialect();
const UID = '00000000-0000-4000-8000-000000000001';
const NOW = '2030-01-01T00:00:00.000Z';

describe('jsonValueEqual', () => {
  it('키 순서가 달라도 JSON 의미가 같으면 true를 반환한다', () => {
    expect(jsonValueEqual({ a: 1, b: { x: true, y: [1, 2] } }, { b: { y: [1, 2], x: true }, a: 1 })).toBe(true);
  });

  it('객체의 undefined 속성은 없는 키와 동일하게 취급한다', () => {
    expect(jsonValueEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(jsonValueEqual({ a: 1 }, { a: 1, b: undefined })).toBe(true);
  });

  it('중첩 값이나 null·버전 누락이 다르면 false를 반환한다', () => {
    expect(jsonValueEqual({ v: 10, items: { a: 1 } }, { v: 10, items: { a: 2 } })).toBe(false);
    expect(jsonValueEqual(null, { v: 10 })).toBe(false);
    expect(jsonValueEqual({ items: {} }, { v: 10, items: {} })).toBe(false);
    expect(jsonValueEqual([1, 2], [1, 2, 3])).toBe(false);
  });
});

describe('snapshotInsert', () => {
  it('주기 스냅샷에서 bag·exhibit와 런타임 주입 필드를 제외하고 v·dex·스칼라를 유지한다', () => {
    const base = newState();
    const sampleFish = {
      uid: UID, fishId: 'crucian', form: 'normal' as const, size: 12,
      caughtAt: NOW, spot: 'pond' as const, judgment: 'normal' as const, locked: false,
    };
    const state = {
      ...base,
      gold: 1234,
      fame: 56,
      bag: [sampleFish],
      exhibit: [sampleFish],
      dex: { crucian: { normal: { count: 1, maxSize: 12, first: NOW } } },
      achievementCounters: { 'catch.total': 1 },
      clearedNamed: ['n1'],
    };

    const query = dialect.sqlToQuery(snapshotInsert(UID, state, NOW));
    const jsonParam = query.params.find((p): p is string => typeof p === 'string' && p.startsWith('{'));
    expect(jsonParam).toBeDefined();
    const parsed = JSON.parse(jsonParam!) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty('bag');
    expect(parsed).not.toHaveProperty('exhibit');
    expect(parsed).not.toHaveProperty('achievementCounters');
    expect(parsed).not.toHaveProperty('clearedNamed');
    expect(parsed.v).toBe(base.v);
    expect(parsed.gold).toBe(1234);
    expect(parsed.fame).toBe(56);
    expect(parsed.dex).toEqual(state.dex);
  });
});

describe('versionUpdate', () => {
  it('prevData가 새 stateRow.data와 JSON 동치이면 data 열 갱신을 생략한다', () => {
    const state = { ...newState(), gold: 500, fame: 10 };
    const prev = stateRow(state).data as Record<string, unknown>;
    const reversedPrev = Object.fromEntries(Object.entries(prev).reverse());

    const query = dialect.sqlToQuery(versionUpdate(UID, state, 10, NOW, {}, null, reversedPrev));
    expect(query.sql).not.toContain('data =');
    expect(query.sql).toContain('version =');
  });

  it('prevData가 없거나 내용이 바뀌었으면 data 열을 함께 갱신한다', () => {
    const state = { ...newState(), gold: 500 };
    const qNoPrev = dialect.sqlToQuery(versionUpdate(UID, state, 10, NOW));
    expect(qNoPrev.sql).toContain('data =');

    const prev = { ...(stateRow(state).data as Record<string, unknown>), v: 9 };
    const qChanged = dialect.sqlToQuery(versionUpdate(UID, state, 10, NOW, {}, null, prev));
    expect(qChanged.sql).toContain('data =');

    const qNullPrev = dialect.sqlToQuery(versionUpdate(UID, state, 10, NOW, {}, null, null));
    expect(qNullPrev.sql).toContain('data =');
  });
});

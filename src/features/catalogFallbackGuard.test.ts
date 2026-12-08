// 카탈로그 폴백 센티넬 퍼징 가드 — 미등록·은퇴 식별자 주입 시 원시 영문 슬러그가 사용자 문구에 새어 나가지 않음을 검증한다.
import { describe, expect, it } from 'vitest';
import {
  boatSkinLabelOrFallback,
  costumeLabelOrFallback,
  fishNameOrFallback,
  hatLabelOrFallback,
  namedNameOrFallback,
  outfitLabelOrFallback,
  spotNameOrFallback,
  stackableItemNameOrFallback,
  zoneNameOrFallback,
  zoneShortNameOrFallback,
} from '../game/content/catalogLabels';
import { normalizeStoredMailCosmetics } from '../game/content/wardrobe';
import type { MailItem } from '../platform/api';
import { formatDrawRewardLabel } from './events/model/events';
import { formatItemQtyText } from './inventory/model/items';
import {
  claimMailNoticeText,
  claimMailToastText,
  mailRewardSummary,
} from './mailbox/model/mailbox';
import {
  boatSkinName,
  costumeName,
  resolveHatDisplay,
} from './wardrobe/model/wardrobe';

const SENTINEL = '__retired-slug-sentinel__';
const KEBAB_SLUG_RE = /\b[a-z]{2,}(?:-[a-z0-9]+){2,}\b/;

function expectSafeKoreanLabel(value: string | null, label: string): void {
  expect(value, `${label}: null이 아니어야 한다`).not.toBeNull();
  const text = value!;
  expect(text.length, `${label}: 빈 문자열이 아니어야 한다`).toBeGreaterThan(0);
  expect(text, `${label}: 센티넬이 그대로 노출되면 안 된다`).not.toContain(SENTINEL);
  expect(text, `${label}: 영문 kebab-case 슬러그가 노출되면 안 된다`).not.toMatch(KEBAB_SLUG_RE);
}

const mailFixture = (over: Partial<MailItem>): MailItem => ({
  id: 1,
  title: '테스트 우편',
  body: '본문',
  gold: 0,
  items: [],
  createdAt: '2026-12-08T00:00:00.000Z',
  readAt: null,
  claimedAt: null,
  ...over,
});

describe('카탈로그 안전 한글 폴백 센티넬 퍼징 가드', () => {
  it('catalogLabels 10종 헬퍼는 미등록 센티넬에서 원시 ID나 kebab-case 슬러그를 반환하지 않는다', () => {
    expectSafeKoreanLabel(hatLabelOrFallback(SENTINEL), 'hatLabelOrFallback');
    expectSafeKoreanLabel(outfitLabelOrFallback(SENTINEL), 'outfitLabelOrFallback');
    expectSafeKoreanLabel(costumeLabelOrFallback(SENTINEL), 'costumeLabelOrFallback');
    expectSafeKoreanLabel(boatSkinLabelOrFallback(SENTINEL), 'boatSkinLabelOrFallback');
    expectSafeKoreanLabel(zoneShortNameOrFallback(SENTINEL), 'zoneShortNameOrFallback');
    expectSafeKoreanLabel(zoneNameOrFallback(SENTINEL), 'zoneNameOrFallback');
    expectSafeKoreanLabel(spotNameOrFallback(SENTINEL), 'spotNameOrFallback');
    expectSafeKoreanLabel(namedNameOrFallback(SENTINEL), 'namedNameOrFallback');
    expectSafeKoreanLabel(fishNameOrFallback(SENTINEL, 'normal'), 'fishNameOrFallback(normal)');
    expectSafeKoreanLabel(fishNameOrFallback(SENTINEL, 'variant'), 'fishNameOrFallback(variant)');
    expectSafeKoreanLabel(stackableItemNameOrFallback(SENTINEL), 'stackableItemNameOrFallback');
  });

  it('wardrobe·inventory 표시 모델은 미등록 센티넬에서 원시 ID나 kebab-case 슬러그를 반환하지 않는다', () => {
    const hat = resolveHatDisplay(SENTINEL);
    expect(hat.look).toBeNull();
    expectSafeKoreanLabel(hat.name, 'resolveHatDisplay.name');
    expectSafeKoreanLabel(costumeName(SENTINEL), 'costumeName');
    expectSafeKoreanLabel(boatSkinName(SENTINEL), 'boatSkinName');
    expectSafeKoreanLabel(formatItemQtyText(SENTINEL, 3), 'formatItemQtyText');
  });

  it('mailbox 요약·수령 안내·토스트 문구는 미등록 센티넬에서 원시 ID나 kebab-case 슬러그를 노출하지 않는다', () => {
    const CLAIMED_AT = '2026-12-08T01:00:00.000Z';
    const cases: { name: string; mail: MailItem }[] = [
      { name: 'item', mail: mailFixture({ items: [{ id: SENTINEL, qty: 2 }] }) },
      { name: 'hat', mail: mailFixture({ hats: [SENTINEL], claimedAt: CLAIMED_AT }) },
      { name: 'outfit', mail: mailFixture({ outfits: [SENTINEL], claimedAt: CLAIMED_AT }) },
      { name: 'costume', mail: mailFixture({ costumes: [SENTINEL], claimedAt: CLAIMED_AT }) },
      { name: 'boatSkin', mail: mailFixture({ boatSkins: [SENTINEL], claimedAt: CLAIMED_AT }) },
      {
        name: 'mixed',
        mail: mailFixture({
          gold: 5000,
          items: [{ id: SENTINEL, qty: 1 }],
          hats: [SENTINEL],
          outfits: [SENTINEL],
          costumes: [SENTINEL],
          boatSkins: [SENTINEL],
          claimedAt: CLAIMED_AT,
        }),
      },
    ];
    for (const c of cases) {
      expectSafeKoreanLabel(mailRewardSummary(c.mail), `mailRewardSummary(${c.name})`);
      expectSafeKoreanLabel(claimMailNoticeText(c.mail), `claimMailNoticeText(${c.name})`);
      expectSafeKoreanLabel(claimMailToastText(c.mail), `claimMailToastText(${c.name})`);
    }
    // 미수령 미등록 외형은 정규화에서 제외되어 빈 요약과 안전 문구만 반환한다
    const unclaimedCosmeticCases: { name: string; mail: MailItem }[] = [
      { name: 'unclaimed-hat', mail: mailFixture({ hats: [SENTINEL] }) },
      { name: 'unclaimed-outfit', mail: mailFixture({ outfits: [SENTINEL] }) },
      { name: 'unclaimed-costume', mail: mailFixture({ costumes: [SENTINEL] }) },
      { name: 'unclaimed-boatSkin', mail: mailFixture({ boatSkins: [SENTINEL] }) },
    ];
    for (const c of unclaimedCosmeticCases) {
      expect(mailRewardSummary(c.mail), `mailRewardSummary(${c.name})`).toBe('');
      expectSafeKoreanLabel(claimMailNoticeText(c.mail), `claimMailNoticeText(${c.name})`);
      expectSafeKoreanLabel(claimMailToastText(c.mail), `claimMailToastText(${c.name})`);
    }
  });

  it('formatDrawRewardLabel은 미등록 센티넬에서 원시 ID나 kebab-case 슬러그를 노출하지 않는다', () => {
    const kinds = ['item', 'hat', 'costume', 'boatSkin'] as const;
    for (const kind of kinds) {
      expectSafeKoreanLabel(
        formatDrawRewardLabel({ kind, id: SENTINEL, qty: 2, gold: 0 }),
        `formatDrawRewardLabel(${kind})`,
      );
      expectSafeKoreanLabel(
        formatDrawRewardLabel({ kind, id: SENTINEL, qty: 1, gold: 10000 }),
        `formatDrawRewardLabel(${kind}+gold)`,
      );
    }
  });

  it('normalizeStoredMailCosmetics는 코스튬 동반 은퇴 모자 중복 제거·단독 과거 수령 보존·미수령 은퇴 필터를 지킨다', () => {
    // 1. 미등록 센티넬은 미수령 상태에서 모두 제거된다
    const unclaimedSentinel = normalizeStoredMailCosmetics({
      hats: [SENTINEL],
      outfits: [SENTINEL],
      costumes: [SENTINEL],
      boatSkins: [SENTINEL],
      claimed: false,
    });
    expect(unclaimedSentinel).toEqual({ hats: [], outfits: [], costumes: [], boatSkins: [] });

    // 2. angler-champion 동반 event-hat-angler-champion은 수령 여부와 무관하게 중복 제거된다
    for (const claimed of [false, true] as const) {
      const deduped = normalizeStoredMailCosmetics({
        hats: ['event-hat-angler-champion'],
        outfits: [],
        costumes: ['angler-champion'],
        boatSkins: ['angler-raft'],
        claimed,
      });
      expect(deduped.hats).toEqual([]);
      expect(deduped.costumes).toEqual(['angler-champion']);
      expect(deduped.boatSkins).toEqual(['angler-raft']);
    }

    // 3. 단독 수령 완료 과거 우편은 은퇴 모자 기록을 보존하고, 표시 헬퍼가 한글 이름으로 풀어낸다
    const claimedStandalone = normalizeStoredMailCosmetics({
      hats: ['event-hat-angler-champion'],
      outfits: [],
      costumes: [],
      boatSkins: [],
      claimed: true,
    });
    expect(claimedStandalone.hats).toEqual(['event-hat-angler-champion']);
    expectSafeKoreanLabel(hatLabelOrFallback(claimedStandalone.hats[0]), 'retired standalone hatLabelOrFallback');
    const retiredHatDisplay = resolveHatDisplay(claimedStandalone.hats[0]);
    expect(retiredHatDisplay.look).toBeNull();
    expectSafeKoreanLabel(retiredHatDisplay.name, 'retired standalone resolveHatDisplay');

    // 4. 미수령 은퇴 모자는 지급 불가 항목으로 필터링된다
    const unclaimedRetired = normalizeStoredMailCosmetics({
      hats: ['event-hat-angler-champion'],
      outfits: [],
      costumes: [],
      boatSkins: [],
      claimed: false,
    });
    expect(unclaimedRetired.hats).toEqual([]);
  });
});

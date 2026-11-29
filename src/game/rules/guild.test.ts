// 길드 규칙 — 이름 검사, 인원 상한, 초대 코드 형식, 권한 판정을 확인한다.
import { describe, expect, it } from 'vitest';
import {
  guildDailyContributionCaps,
  DEFAULT_GUILD_PITCH, GUILD_JOIN_REQUEST_TTL_MS, GUILD_MAX_MEMBERS, GUILD_PITCH_MAX, checkGuildName, guildCode, guildFull,
  guildLinkPath, handoverOutcome, joinOutcome, joinRequestActive, joinRequestDaysLeft, normalizeGuildCode, normalizeGuildPitch,
  parseJoinMode, removalOutcome,
  GUILD_DAILY_FAME_CAP, GUILD_LEVEL_FLOORS, GUILD_MAX_LEVEL, contributionDayOf, contributionFor, guildLevelOf, guildProgress,
  GUILD_BONUS_IDS, NO_GUILD_EFFECTS, applyDonation, bonusEffect, bonusRank, bonusRankCost, bonusTotalRank, donationOutcome,
  guildBonusLevels, guildEffectsOf, validDonationAmount,
  GUILD_ENHANCE_MAX_RANK, GUILD_ENHANCE_MIN_LEVEL, GUILD_ENHANCE_RESET_COSTS, enhanceOutcome, enhanceResetOutcome,
  guildEnhanceResetCost, maxEnhancePoints, remainingEnhancePoints, usedEnhancePoints,
  GUILD_RENAME_COST, parseJoinVia, renameBlock, renameOutcome,
  PUBLIC_GUILD_SORTS, parsePublicGuildSort,
  GUILD_REJOIN_COOLDOWN_MS, guildRejoinCooldownUntil, guildRejoinRemainingMs, formatGuildCooldownRemaining,
} from './guild';

describe('길드 이름', () => {
  it('닉네임 규칙과 같다(한글 1~8자, 영문 2~16자, 한글·영문·숫자와 - _)', () => {
    expect(checkGuildName('바다').ok).toBe(true);
    expect(checkGuildName('가').ok).toBe(true);
    expect(checkGuildName('가나다라마바사아').ok).toBe(true);
    expect(checkGuildName('가나다라마바사아자').ok).toBe(false);
    expect(checkGuildName('a').ok).toBe(false);
    expect(checkGuildName('Deep_Sea-16chars').ok).toBe(true);
    expect(checkGuildName('바다 길드').ok).toBe(false);
    expect(checkGuildName(3).ok).toBe(false);
  });
});

describe('인원 상한', () => {
  it('지금 길드원이 10명이면 더 들어올 수 없다', () => {
    expect(GUILD_MAX_MEMBERS).toBe(10);
    expect(guildFull(9)).toBe(false);
    expect(guildFull(10)).toBe(true);
  });
});

describe('길드 고유 코드', () => {
  it('헷갈리는 글자(0 O 1 I L)를 뺀 8자 대문자 코드를 만든다', () => {
    let i = 0;
    const code = guildCode(n => (i++ * 7) % n);
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(guildCode(() => 0)).toBe('AAAAAAAA');
  });

  it('입력은 앞뒤 공백과 대소문자를 무시하고, 형식이 틀리면 null이다', () => {
    expect(normalizeGuildCode(' abcd2345 ')).toBe('ABCD2345');
    expect(normalizeGuildCode('ABCD234')).toBeNull();
    expect(normalizeGuildCode('ABCD234O')).toBeNull();
    expect(normalizeGuildCode(12345678)).toBeNull();
  });

  it('초대 링크 경로는 /g/ 뒤에 코드를 붙인다', () => {
    expect(guildLinkPath('ABCD2345')).toBe('/g/ABCD2345');
  });
});

describe('가입 방식', () => {
  it('자유 가입은 바로 들어오고, 승인 가입은 신청이 되며, 닫힘은 받지 않는다', () => {
    expect(joinOutcome('open', 3)).toBe('join');
    expect(joinOutcome('approval', 3)).toBe('request');
    expect(joinOutcome('closed', 3)).toBe('closed');
  });

  it('유효한 초대 키로 오면 승인 가입도 바로 들어온다. 닫힘과 인원 가득은 키가 있어도 받지 않는다', () => {
    expect(joinOutcome('approval', 3, 'link', true)).toBe('join');
    expect(joinOutcome('approval', 3, 'link')).toBe('request');
    expect(joinOutcome('open', 3, 'link')).toBe('join');
    expect(joinOutcome('closed', 3, 'link', true)).toBe('closed');
    expect(joinOutcome('approval', GUILD_MAX_MEMBERS, 'link', true)).toBe('guild-full');
    expect(joinOutcome('approval', 3, 'code')).toBe('request');
  });

  it('가입 경로 입력은 link만 링크로 보고 나머지는 모두 코드로 본다', () => {
    expect(parseJoinVia('link')).toBe('link');
    expect(parseJoinVia('code')).toBe('code');
    expect(parseJoinVia(undefined)).toBe('code');
    expect(parseJoinVia(1)).toBe('code');
  });

  it('인원이 가득 차면 자유 가입과 승인 가입 모두 받지 않는다. 닫힘은 닫힘이 먼저다', () => {
    expect(joinOutcome('open', GUILD_MAX_MEMBERS)).toBe('guild-full');
    expect(joinOutcome('approval', GUILD_MAX_MEMBERS)).toBe('guild-full');
    expect(joinOutcome('closed', GUILD_MAX_MEMBERS)).toBe('closed');
  });

  it('가입 방식 입력은 셋 가운데 하나만 받는다', () => {
    expect(parseJoinMode('open')).toBe('open');
    expect(parseJoinMode('approval')).toBe('approval');
    expect(parseJoinMode('closed')).toBe('closed');
    expect(parseJoinMode('free')).toBeNull();
    expect(parseJoinMode(1)).toBeNull();
  });
});

describe('가입 신청', () => {
  const at = '2026-11-05T00:00:00.000Z';
  it('신청한 때부터 7일 동안 남는다', () => {
    expect(GUILD_JOIN_REQUEST_TTL_MS).toBe(7 * 86_400_000);
    expect(joinRequestActive(at, '2026-11-11T23:59:59.000Z')).toBe(true);
    expect(joinRequestActive(at, '2026-11-12T00:00:00.000Z')).toBe(false);
  });

  it('남은 기간은 올림한 날 수다', () => {
    expect(joinRequestDaysLeft(at, at)).toBe(7);
    expect(joinRequestDaysLeft(at, '2026-11-05T01:00:00.000Z')).toBe(7);
    expect(joinRequestDaysLeft(at, '2026-11-11T12:00:00.000Z')).toBe(1);
    expect(joinRequestDaysLeft(at, '2026-11-12T00:00:00.000Z')).toBe(0);
  });
});

describe('권유 문구', () => {
  it('앞뒤 공백을 다듬고, 비면 기본 문구를 쓰라는 뜻으로 null이다', () => {
    expect(normalizeGuildPitch('  같이 낚시해요  ')).toEqual({ ok: true, pitch: '같이 낚시해요' });
    expect(normalizeGuildPitch('   ')).toEqual({ ok: true, pitch: null });
    expect(normalizeGuildPitch(null)).toEqual({ ok: true, pitch: null });
  });

  it('상한을 넘거나 문자열이 아니면 거부한다', () => {
    expect(normalizeGuildPitch('가'.repeat(GUILD_PITCH_MAX))).toEqual({ ok: true, pitch: '가'.repeat(GUILD_PITCH_MAX) });
    expect(normalizeGuildPitch('가'.repeat(GUILD_PITCH_MAX + 1))).toEqual({ ok: false });
    expect(normalizeGuildPitch(3)).toEqual({ ok: false });
  });

  it('기본 문구는 부드러운 권유다', () => {
    expect(DEFAULT_GUILD_PITCH).toBe('나랑 같이 낚시하자!');
  });
});

describe('길드원 빼기', () => {
  const leader = { uid: 'L', role: 'leader' as const };
  const member = { uid: 'M', role: 'member' as const };
  const other = { uid: 'N', role: 'member' as const };

  it('길드원은 스스로 떠날 수 있다', () => {
    expect(removalOutcome(member, member, 3)).toBe('leave');
  });

  it('길드장은 다른 길드원이 있으면 먼저 위임해야 하고, 혼자면 떠나며 길드를 없앤다', () => {
    expect(removalOutcome(leader, leader, 2)).toBe('handover-first');
    expect(removalOutcome(leader, leader, 1)).toBe('dissolve');
  });

  it('다른 길드원은 길드장만 내보낼 수 있다', () => {
    expect(removalOutcome(leader, member, 3)).toBe('kick');
    expect(removalOutcome(member, other, 3)).toBe('not-leader');
    expect(removalOutcome(member, leader, 3)).toBe('not-leader');
  });
});

describe('길드장 위임', () => {
  it('길드장만 다른 길드원에게 넘길 수 있다', () => {
    expect(handoverOutcome({ uid: 'L', role: 'leader' }, 'M')).toBe('ok');
    expect(handoverOutcome({ uid: 'L', role: 'leader' }, 'L')).toBe('self');
    expect(handoverOutcome({ uid: 'M', role: 'member' }, 'N')).toBe('not-leader');
  });
});

describe('하루 기여 상한', () => {
  it('명성 기여 상한과, 의뢰 갈래마다 하루 클리어 횟수만큼의 클리어 기여', () => {
    expect(guildDailyContributionCaps({ artifacts: [] })).toEqual({ fame: 2_500, general: 1_000, named: 1_000 });
  });

  it('마미 와타의 거울을 가지면 네임드 토벌 기여 상한이 거울의 가산만큼 늘고 일반 의뢰는 그대로다', () => {
    expect(guildDailyContributionCaps({ artifacts: ['mami-wata-mirror'] })).toEqual({ fame: 2_500, general: 1_000, named: 2_000 });
  });
});

describe('길드 성장 — 레벨', () => {
  it('누적 기여도 문턱에서 Lv2~10이 되고 Lv10이 끝이다', () => {
    expect(GUILD_MAX_LEVEL).toBe(10);
    expect(GUILD_LEVEL_FLOORS).toEqual([0, 10_000, 25_000, 50_000, 100_000, 200_000, 350_000, 550_000, 800_000, 1_100_000]);
    expect(guildLevelOf(0)).toBe(1);
    expect(guildLevelOf(9_999)).toBe(1);
    expect(guildLevelOf(10_000)).toBe(2);
    expect(guildLevelOf(24_999)).toBe(2);
    expect(guildLevelOf(25_000)).toBe(3);
    expect(guildLevelOf(50_000)).toBe(4);
    expect(guildLevelOf(99_999)).toBe(4);
    expect(guildLevelOf(100_000)).toBe(5);
    expect(guildLevelOf(199_999)).toBe(5);
    expect(guildLevelOf(200_000)).toBe(6);
    expect(guildLevelOf(350_000)).toBe(7);
    expect(guildLevelOf(550_000)).toBe(8);
    expect(guildLevelOf(800_000)).toBe(9);
    expect(guildLevelOf(1_099_999)).toBe(9);
    expect(guildLevelOf(1_100_000)).toBe(10);
    expect(guildLevelOf(9_000_000)).toBe(10);
  });

  it('진행도는 지금 레벨의 시작 문턱과 다음 레벨 문턱을 준다. 최대 레벨은 다음 문턱이 없다', () => {
    expect(guildProgress(0)).toEqual({ level: 1, total: 0, floor: 0, next: 10_000 });
    expect(guildProgress(45_000)).toEqual({ level: 3, total: 45_000, floor: 25_000, next: 50_000 });
    expect(guildProgress(100_000)).toEqual({ level: 5, total: 100_000, floor: 100_000, next: 200_000 });
    expect(guildProgress(1_200_000)).toEqual({ level: 10, total: 1_200_000, floor: 1_100_000, next: null });
  });
});

describe('길드 보너스 — 해금과 단계 상한', () => {
  it('다섯 보너스가 Lv1~5에 하나씩 열리고, 단계 상한은 길드 레벨이다. 열리지 않은 보너스는 상한 0이다', () => {
    expect(GUILD_BONUS_IDS).toEqual(['sell', 'bag', 'named', 'rare', 'mutation']);
    expect(guildBonusLevels(1)).toEqual([
      { id: 'sell', unlock: 1, cap: 1 }, { id: 'bag', unlock: 2, cap: 0 }, { id: 'named', unlock: 3, cap: 0 },
      { id: 'rare', unlock: 4, cap: 0 }, { id: 'mutation', unlock: 5, cap: 0 },
    ]);
    expect(guildBonusLevels(3).map(b => b.cap)).toEqual([3, 3, 3, 0, 0]);
    expect(guildBonusLevels(5).map(b => b.cap)).toEqual([5, 5, 5, 5, 5]);
  });

  it('1단계는 레벨 도달로 비용 없이 열린다. 2~5단계 비용은 15만 · 50만 · 150만 · 500만 골드다', () => {
    expect([2, 3, 4, 5].map(bonusRankCost)).toEqual([150_000, 500_000, 1_500_000, 5_000_000]);
    expect(bonusRankCost(1)).toBeNull();
    expect(bonusRankCost(6)).toBeNull();
  });

  it('지금 단계 — 열린 보너스는 기부가 없어도 1단계다. 열리지 않았으면 0단계다', () => {
    expect(bonusRank('sell', 1, 0)).toBe(1);
    expect(bonusRank('sell', 3, 2)).toBe(2);
    expect(bonusRank('bag', 1, 0)).toBe(0);
    expect(bonusRank('mutation', 5, 0)).toBe(1);
  });
});

describe('길드 보너스 — 기부', () => {
  it('모인 골드가 다음 단계 비용에 닿으면 단계가 오르고 남은 골드는 이어진다', () => {
    expect(applyDonation(0, 1, 5, 100_000)).toEqual({ rank: 1, pool: 100_000, accepted: 100_000 });
    expect(applyDonation(100_000, 1, 5, 100_000)).toEqual({ rank: 2, pool: 50_000, accepted: 100_000 });
  });

  it('한 번에 여러 단계가 오를 수 있다', () => {
    expect(applyDonation(0, 1, 5, 700_000)).toEqual({ rank: 3, pool: 50_000, accepted: 700_000 });
  });

  it('상한을 넘는 골드는 받지 않는다 — 상한 단계까지 필요한 만큼만 받는다', () => {
    expect(applyDonation(50_000, 1, 3, 5_000_000)).toEqual({ rank: 3, pool: 0, accepted: 600_000 });
    expect(applyDonation(0, 3, 3, 1_000)).toEqual({ rank: 3, pool: 0, accepted: 0 });
  });

  it('판정 — 열리지 않았으면 bonus-locked, 상한이면 rank-maxed, 받을 골드보다 가진 골드가 적으면 not-enough-gold', () => {
    expect(donationOutcome('bag', 1, { rank: 0, pool: 0 }, 1e9, 1_000)).toEqual({ ok: false, error: 'bonus-locked' });
    // Lv1 판매가는 비용 없이 1단계이고 상한도 1이라 기부할 곳이 없다
    expect(donationOutcome('sell', 1, { rank: 0, pool: 0 }, 1e9, 1_000)).toEqual({ ok: false, error: 'rank-maxed' });
    expect(donationOutcome('sell', 3, { rank: 0, pool: 0 }, 999, 1_000)).toEqual({ ok: false, error: 'not-enough-gold' });
    // 처음 기부도 1단계 위(2단계 비용)부터 모은다. 상한까지 필요한 골드만 받으므로 요청액보다 적게 가져도 된다
    expect(donationOutcome('sell', 2, { rank: 0, pool: 140_000 }, 10_000, 50_000))
      .toEqual({ ok: true, rank: 2, pool: 0, accepted: 10_000 });
  });

  it('기부액은 1 이상의 정수 골드다', () => {
    expect(validDonationAmount(1)).toBe(true);
    expect(validDonationAmount(100_000)).toBe(true);
    for (const v of [0, -1, 1.5, '100', null, Number.MAX_SAFE_INTEGER + 1, Number.NaN]) expect(validDonationAmount(v)).toBe(false);
  });
});

describe('길드 보너스 — 효과(합연산)', () => {
  it('단계당 효과 — 판매가 +2%, 가방 +4%, 네임드 조우 +5%, 일반 가중치 −2%, 돌연변이 +4%', () => {
    expect([1, 5].map(r => bonusEffect('sell', r))).toEqual([0.02, 0.1]);
    expect([1, 5].map(r => bonusEffect('bag', r))).toEqual([0.04, 0.2]);
    expect([1, 5].map(r => bonusEffect('named', r))).toEqual([0.05, 0.25]);
    expect([1, 5].map(r => bonusEffect('rare', r))).toEqual([0.02, 0.1]);
    expect([1, 5, 10].map(r => bonusEffect('mutation', r))).toEqual([0.04, 0.2, 0.4]);
  });

  it('효과는 단계 효과를 더한 값 하나다 — 단계마다 곱하지 않는다', () => {
    expect(bonusEffect('sell', 3)).toBe(0.06);
    expect(bonusEffect('rare', 5)).toBe(0.1); // 0.98^5가 아니다
    expect(NO_GUILD_EFFECTS).toEqual({ sell: 0, bag: 0, named: 0, rare: 0, mutation: 0 });
  });

  it('길드 효과는 레벨로 열린 1단계와 기부로 오른 단계 중 높은 단계에 자유 강화 단계를 더해 정한다', () => {
    expect(guildEffectsOf(3, { sell: 3, bag: 2 })).toEqual({ sell: 0.06, bag: 0.08, named: 0.05, rare: 0, mutation: 0 });
    expect(guildEffectsOf(1, {})).toEqual({ sell: 0.02, bag: 0, named: 0, rare: 0, mutation: 0 });
    expect(guildEffectsOf(5, {})).toEqual({ sell: 0.02, bag: 0.04, named: 0.05, rare: 0.02, mutation: 0.04 });
    expect(guildEffectsOf(10, { sell: 5, bag: 5, named: 5, rare: 5, mutation: 5 }, { sell: 5, bag: 1, mutation: 2 }))
      .toEqual({ sell: 0.2, bag: 0.24, named: 0.25, rare: 0.1, mutation: 0.28 });
    expect(bonusTotalRank('rare', 6, 1, 3)).toBe(4);
    expect(bonusTotalRank('sell', 10, 5, 5)).toBe(10);
  });
});

describe('길드 성장 — 기여', () => {
  const general = { difficulty: 'easy' } as const;
  const named = { difficulty: 'named' } as const;

  it('얻은 명성만큼 쌓고, 의뢰 클리어는 일반 1,000·네임드 1,000을 따로 쌓는다', () => {
    expect(contributionFor(15, null)).toEqual({ fame: 15, clears: 0 });
    expect(contributionFor(0, general)).toEqual({ fame: 0, clears: 1_000 });
    expect(contributionFor(0, named)).toEqual({ fame: 0, clears: 1_000 });
  });

  it('명성이 줄어든 액션은 기여를 깎지 않는다', () => {
    expect(contributionFor(-50, null)).toEqual({ fame: 0, clears: 0 });
  });

  it('명성 기여의 하루 상한은 2,500이고 클리어 기여는 상한과 별개다', () => {
    expect(GUILD_DAILY_FAME_CAP).toBe(2_500);
    expect(contributionFor(5_000, named)).toEqual({ fame: 2_500, clears: 1_000 });
  });

  it('기여의 하루는 게임 날짜다(한국 시간 새벽 4시 경계)', () => {
    expect(contributionDayOf('2026-11-05T18:59:59Z')).toBe('2026-11-05'); // KST 03:59
    expect(contributionDayOf('2026-11-05T19:00:00Z')).toBe('2026-11-06'); // KST 04:00
  });
});

describe('길드 자유 강화', () => {
  it('Lv.6부터 레벨마다 강화 포인트 1개를 얻어 최대 5개다', () => {
    expect(GUILD_ENHANCE_MIN_LEVEL).toBe(6);
    expect(GUILD_ENHANCE_MAX_RANK).toBe(5);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(maxEnhancePoints)).toEqual([0, 0, 0, 0, 0, 1, 2, 3, 4, 5]);
    expect(usedEnhancePoints({ sell: 2, rare: 3 })).toBe(5);
    expect(remainingEnhancePoints(7, { sell: 1 })).toBe(1);
  });

  it('기본 단계가 5가 아니어도 열린 스킬에는 무료로 강화 포인트를 투자할 수 있다', () => {
    expect(enhanceOutcome(5, {}, 'sell')).toEqual({ ok: false, error: 'enhance-locked' });
    expect(enhanceOutcome(6, { sell: 1 }, 'bag')).toEqual({ ok: false, error: 'no-enhance-points' });
    expect(enhanceOutcome(10, { sell: 5 }, 'sell')).toEqual({ ok: false, error: 'enhance-maxed' });
    expect(enhanceOutcome(6, {}, 'rare')).toEqual({ ok: true, enhanceRank: 1 });
    expect(enhanceOutcome(10, { rare: 4 }, 'rare')).toEqual({ ok: true, enhanceRank: 5 });
  });

  it('초기화 비용은 누적 초기화 횟수에 따라 단계별로 오르고 5회차(인덱스 4)부터 10,000,000G로 상한을 둔다', () => {
    expect(GUILD_ENHANCE_RESET_COSTS).toEqual([100_000, 500_000, 1_000_000, 5_000_000, 10_000_000]);
    expect([0, 1, 2, 3, 4, 5, 6].map(guildEnhanceResetCost)).toEqual([
      100_000, 500_000, 1_000_000, 5_000_000, 10_000_000, 10_000_000, 10_000_000,
    ]);
    expect(guildEnhanceResetCost(-1)).toBe(100_000);
    expect(guildEnhanceResetCost(-0.5)).toBe(100_000);
    expect(guildEnhanceResetCost(1.9)).toBe(500_000);
    expect(guildEnhanceResetCost(Number.NaN)).toBe(100_000);
    expect(guildEnhanceResetCost(Number.POSITIVE_INFINITY)).toBe(100_000);
  });

  it('초기화는 투자한 포인트가 있고 회차별 필요 골드 이상이면 허용하며 recovered와 cost를 돌려준다', () => {
    expect(enhanceResetOutcome({}, 50_000_000)).toEqual({ ok: false, error: 'no-enhance-used', cost: 100_000 });
    expect(enhanceResetOutcome({}, 50_000_000, 3)).toEqual({ ok: false, error: 'no-enhance-used', cost: 5_000_000 });

    const cases: [number, number][] = [
      [0, 100_000],
      [1, 500_000],
      [2, 1_000_000],
      [3, 5_000_000],
      [4, 10_000_000],
      [5, 10_000_000],
      [6, 10_000_000],
    ];
    for (const [resetCount, cost] of cases) {
      expect(enhanceResetOutcome({ sell: 1, rare: 2 }, cost - 1, resetCount), `count ${resetCount} 부족`)
        .toEqual({ ok: false, error: 'not-enough-gold', cost });
      expect(enhanceResetOutcome({ sell: 1, rare: 2 }, cost, resetCount), `count ${resetCount} 허용`)
        .toEqual({ ok: true, recovered: 3, cost });
    }
    expect(enhanceResetOutcome({ sell: 2 }, 100_000)).toEqual({ ok: true, recovered: 2, cost: 100_000 });
  });
});

describe('길드 이름 바꾸기', () => {
  const leader = { uid: 'a', role: 'leader' as const };
  const member = { uid: 'b', role: 'member' as const };
  const base = { current: '심해선단', next: '새바다', taken: false, lastRenamedAt: null, nowISO: '2026-11-06T03:00:00.000Z', gold: 100_000 };

  it('비용은 10만 골드다', () => {
    expect(GUILD_RENAME_COST).toBe(100_000);
  });

  it('길드장이 조건을 갖추면 바꿀 수 있다', () => {
    expect(renameOutcome(leader, base)).toEqual({ ok: true });
  });

  it('길드장이 아니면 거절한다', () => {
    expect(renameOutcome(member, base)).toEqual({ ok: false, error: 'not-leader' });
  });

  it('이름 규칙에 맞지 않으면 bad-name이다', () => {
    expect(renameOutcome(leader, { ...base, next: '가 나' })).toEqual({ ok: false, error: 'bad-name' });
    expect(renameOutcome(leader, { ...base, next: 3 })).toEqual({ ok: false, error: 'bad-name' });
  });

  it('지금 이름과 같으면 거절하고, 대소문자만 바꾸는 것은 허용한다', () => {
    expect(renameOutcome(leader, { ...base, next: '심해선단' })).toEqual({ ok: false, error: 'same-name' });
    expect(renameOutcome(leader, { ...base, current: 'Deep', next: 'deep' })).toEqual({ ok: true });
  });

  it('다른 길드가 쓰는 이름이면 name-taken이다', () => {
    expect(renameOutcome(leader, { ...base, taken: true })).toEqual({ ok: false, error: 'name-taken' });
  });

  it('같은 게임 날짜(한국 시간 새벽 4시 경계)에 이미 바꿨으면 거절한다', () => {
    // 11월 6일 04:00 KST = 11월 5일 19:00Z
    const nowISO = '2026-11-06T18:59:00.000Z';
    expect(renameOutcome(leader, { ...base, nowISO, lastRenamedAt: '2026-11-05T19:00:00.000Z' }))
      .toEqual({ ok: false, error: 'renamed-today' });
    expect(renameOutcome(leader, { ...base, nowISO: '2026-11-06T19:00:00.000Z', lastRenamedAt: '2026-11-06T18:59:00.000Z' }))
      .toEqual({ ok: true });
  });

  it('골드가 모자라면 거절하고, 정확히 10만이면 된다', () => {
    expect(renameOutcome(leader, { ...base, gold: 99_999 })).toEqual({ ok: false, error: 'not-enough-gold' });
    expect(renameOutcome(leader, { ...base, gold: 100_000 })).toEqual({ ok: true });
  });

  it('화면용 막힘 사유는 오늘 바꿨음을 골드 부족보다 먼저 알린다', () => {
    const nowISO = '2026-11-06T03:00:00.000Z';
    expect(renameBlock({ lastRenamedAt: null, nowISO, gold: 0 })).toBe('not-enough-gold');
    expect(renameBlock({ lastRenamedAt: nowISO, nowISO, gold: 0 })).toBe('renamed-today');
    expect(renameBlock({ lastRenamedAt: null, nowISO, gold: 100_000 })).toBeNull();
  });
});

describe('공개 길드 목록 정렬', () => {
  it('activity, level, slots만 허용하고 그 외는 null이다', () => {
    expect(PUBLIC_GUILD_SORTS).toEqual(['activity', 'level', 'slots']);
    expect(parsePublicGuildSort('activity')).toBe('activity');
    expect(parsePublicGuildSort('level')).toBe('level');
    expect(parsePublicGuildSort('slots')).toBe('slots');
    expect(parsePublicGuildSort('unknown')).toBeNull();
    expect(parsePublicGuildSort('')).toBeNull();
    expect(parsePublicGuildSort(null)).toBeNull();
  });
});

describe('길드 재가입 대기', () => {
  it('재가입 대기 기간은 20시간이고 종료 시각을 계산한다', () => {
    expect(GUILD_REJOIN_COOLDOWN_MS).toBe(20 * 3_600_000);
    const leftAtMs = Date.parse('2026-11-27T00:00:00.000Z');
    expect(guildRejoinCooldownUntil(leftAtMs)).toBe(leftAtMs + 20 * 3_600_000);
  });

  it('남은 대기 시간은 종료 시각이 없거나 지났으면 0이고, 아직 남았으면 차이를 돌려준다', () => {
    const untilMs = 1_000_000;
    expect(guildRejoinRemainingMs(null, 500_000)).toBe(0);
    expect(guildRejoinRemainingMs(untilMs, untilMs)).toBe(0);
    expect(guildRejoinRemainingMs(untilMs, untilMs + 1)).toBe(0);
    expect(guildRejoinRemainingMs(untilMs, untilMs - 1)).toBe(1);
    expect(guildRejoinRemainingMs(untilMs, 400_000)).toBe(600_000);
  });

  it('남은 대기 시간 표시는 분 올림(최소 1분)으로 시간과 분을 반환한다', () => {
    expect(formatGuildCooldownRemaining(0)).toBe('1분');
    expect(formatGuildCooldownRemaining(-5_000)).toBe('1분');
    expect(formatGuildCooldownRemaining(1)).toBe('1분');
    expect(formatGuildCooldownRemaining(60_000)).toBe('1분');
    expect(formatGuildCooldownRemaining(59 * 60_000)).toBe('59분');
    expect(formatGuildCooldownRemaining(59 * 60_000 + 1_000)).toBe('1시간');
    expect(formatGuildCooldownRemaining(60 * 60_000)).toBe('1시간');
    expect(formatGuildCooldownRemaining(19 * 3_600_000 + 42 * 60_000)).toBe('19시간 42분');
    expect(formatGuildCooldownRemaining(20 * 3_600_000)).toBe('20시간');
  });
});

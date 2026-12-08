// 대시보드 순수 유틸, 날짜 축, 포맷, 통계 변환. 뷰(Row)를 모른다, 탭이 계산을 맡기 전
// 한 번 거치는 결정론적 단계라 단위 테스트로 검증한다.
// 서버의 todayKST와 같은 KST 하루 기준을 쓴다, 전원 한국 친구 그룹.
import { formatEnergy } from '../../../game/content/cooking';
import { RARITY } from '../../../game/content/rarity';
import type { RarityId } from '../../../game/content/rarity';
import { boatSkinName, costumeName } from '../../wardrobe/model/wardrobe';

/** 오늘(KST) YYYY-MM-DD, 서버의 todayKST와 같은 공식 */
export const todayKST = (): string =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** KST 오늘로부터 n-1일 전까지의 day 문자열들 (오름차순, 길이 n).
 *  슬라이스 전에 +9h로 미는 것은 todayKST와 같은 공식이다, 이걸 빼면 KST 자정이
 *  UTC 전날 15시로 내려가 어제 날짜가 채워진다(metrics.test가 잡은 실수). */
export function lastNDays(n: number): string[] {
  const out: string[] = [];
  const shifted = Date.now() + 9 * 3600_000;
  for (let i = n - 1; i >= 0; i--) {
    out.push(new Date(shifted - i * 86_400_000).toISOString().slice(0, 10));
  }
  return out;
}

// ---------- 포맷 ----------

/** 숫자 축약, 게임 규모(골드 수십억)에 맞춘 한국 단위. 소수 .0은 잘라낸다 */
export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return '--';
  const abs = Math.abs(v);
  if (abs >= 1e8) return `${trim1(v / 1e8)}억`;
  if (abs >= 1e4) return `${trim1(v / 1e4)}만`;
  return Math.round(v).toLocaleString('ko-KR');
}
const trim1 = (v: number): string => v.toFixed(1).replace(/\.0$/, '');

export const fmtPct = (v: number | null): string =>
  v === null || !Number.isFinite(v) ? '--' : `${trim1(v)}%`;

/** date-time 표시용 짧은 형태, 'MM-DD HH:mm' (연도는 대시보드 범위에서 항상 현재) */
export const fmtDT = (iso: string | null): string => {
  if (!iso) return '--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--';
  const kst = new Date(d.getTime() + 9 * 3600_000);
  return kst.toISOString().slice(5, 16).replace('T', ' ');
};

/** 시각(ms) → KST 'HH:mm:ss'. 도착 전(0 이하)이면 '--' */
export const fmtTimeKST = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  return new Date(ms + 9 * 3600_000).toISOString().slice(11, 19);
};

/** 시각(ms) → datetime-local 입력 문자열('YYYY-MM-DDTHH:mm') */
export function toLocalInputValue(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

/** ISO 문자열 → datetime-local 입력 문자열. 비었거나 유효하지 않으면 빈 문자열을 반환한다. */
export function isoToLocalInput(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? toLocalInputValue(ms) : '';
}

/** 저장 단위 기운 → 화면 표기 */
export const formatAdminEnergy = (stored: number): string => formatEnergy(stored);

/** 등급 id → 한글 등급명 */
export const adminGradeName = (grade: string | null): string =>
  grade && Object.hasOwn(RARITY, grade) ? RARITY[grade as RarityId].name : (grade ? '알 수 없는 등급' : '');

// ---------- 시계열 정렬 ----------

/** day-keyed 행을 lastNDays 축에 붙인 값 배열, 없는 날은 0 */
export function fillSeries<T>(rows: readonly T[], days: readonly string[],
                              keyOf: (r: T) => string, valOf: (r: T) => number): number[] {
  const map = new Map<string, number>();
  for (const r of rows) map.set(keyOf(r), valOf(r));
  return days.map(d => map.get(d) ?? 0);
}

// ---------- 통계 ----------

/** 백분위, 선형 보간 없음(친구 규모 데이터, 경계값 정확도보다 간단함이 낫다). sorted 오름차순 필수 */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0,
    Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/** 시계열의 최근 n일 합계 */
export function sumLast(values: readonly number[], n: number): number {
  return values.slice(-n).reduce((a, b) => a + b, 0);
}

// ---------- 이벤트 해석 ----------
// events.type과 payload의 구조는 GameAction 유니온을 단일 기준으로 삼는다.
// 여기서는 표시용 한 줄 요약만 만든다, 값 검증, 재구성은 하지 않는다(감사는 원문 payload로).

/** 위험 주시 이벤트, 직접 수정, 반입. 피드와 유저 상세가 같은 표를 본다 (adminSet은 과거 기록 표시용) */
export const RISKY_EVENT_TYPES: ReadonlySet<string> = new Set(['import', 'adminSet', 'debug']);

export const EVENT_LABELS: Record<string, string> = {
  boot: '접속',
  catch: '낚시',
  autoRelease: '자동 방생',
  autoExtractEnergy: '자동 기운 얻기',
  sell: '판매',
  upgradeRod: '낚싯대 강화',
  buyBoat: '배 구매',
  buyHat: '모자 구매',
  wearOutfit: '의상 입기',
  buyOutfit: '의상 구매',
  changeClothes: '옷 색 변경',
  wearCostume: '코스튬 입기',
  wearBoatSkin: '배 스킨 적용',
  visit: '지역 첫 도달',
  coupon: '쿠폰',
  claimRelief: '지원 코드',
  claimMail: '우편 받기',
  letter: '편지',
  buyBait: '미끼 구매',
  setActiveBait: '미끼 활성화',
  extractEnergy: '기운 얻기',
  cook: '조리 시작',
  eat: '아이템 사용',
  acceptQuest: '의뢰 수주',
  deliverBounty: '납품과 토벌',
  exchangeArtifact: '유물 교환',
  levelUpArtifact: '유물 강화',
  ticket: '도전권 획득',
  resolveChallenge: '네임드 도전',
  adminSet: '관리자 스탯 수정',
  debug: '개발 도구 명령',
  import: '이사 코드 반입',
  adminRestrict: '관리자 제재',
  adminUnrestrict: '관리자 제재 해제',
  adminResetLink: '재설정 링크 발급',
  adminRevokeSessions: '세션 강제 종료',
};

const s = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 이벤트 1행 → 사람용 한 줄. 알 수 없는 타입은 타입명 그대로 보여준다(무음보다 낫다) */
export function eventSummary(type: string, p: Record<string, unknown> | null | undefined): string {
  const pay = p ?? {};
  switch (type) {
    case 'boot': {
      const b = s(pay.buildId);
      return b ? `빌드 ${b.slice(0, 7)}` : '접속';
    }
    case 'catch': {
      const parts = [`${s(pay.fishId)}${pay.form === 'variant' ? '(돌연변이)' : ''}`,
        s(pay.judgment).toUpperCase(),
        pay.size !== undefined ? `${Number(pay.size).toFixed(1)}cm` : '',
        s(pay.spot) ? `@${s(pay.spot)}` : '',
        pay.lunch ? `도시락:${s(pay.lunch)}` : '',
        pay.bait ? `미끼:${s(pay.bait)}` : '',
        pay.isNew === true ? 'NEW' : ''];
      return parts.filter(Boolean).join('\n');
    }
    case 'sell': {
      const count = Number(pay.count ?? 0);
      return `${count}마리 +${fmtNum(Number(pay.gold ?? 0))}G`;
    }
    case 'upgradeRod': return `Lv${String(pay.toLevel ?? '?')} −${fmtNum(Number(pay.cost ?? 0))}G`;
    case 'buyBoat': return `T${String(pay.tier ?? '?')} −${fmtNum(Number(pay.cost ?? 0))}G`;
    case 'buyHat': return `${s(pay.hat) || '?'} −${fmtNum(Number(pay.cost ?? 0))}G`;
    case 'wearOutfit': return `${s(pay.outfit) || '?'} 입기`;
    case 'buyOutfit': return `${s(pay.outfit) || '?'} −${fmtNum(Number(pay.cost ?? 0))}G`;
    case 'changeClothes': return `웃옷 ${String(pay.shirt ?? '?')}번, 바지 ${String(pay.pants ?? '?')}번`;
    case 'wearCostume': {
      const costume = s(pay.costume);
      return costume ? `${costumeName(costume)} 입기` : '코스튬 벗기';
    }
    case 'wearBoatSkin': {
      const boatSkin = s(pay.boatSkin);
      return boatSkin ? `${boatSkinName(boatSkin)} 적용` : '배 스킨 해제';
    }
    case 'visit': return `첫 도달: ${s(pay.region)}`;
    case 'coupon': return `${s(pay.code)} +${fmtNum(Number(pay.gold ?? 0))}G`;
    case 'claimRelief': return `${s(pay.code)} 지급`;
    case 'claimMail': {
      const costumes = Array.isArray(pay.costumes) ? pay.costumes.filter((id): id is string => typeof id === 'string') : [];
      const boatSkins = Array.isArray(pay.boatSkins) ? pay.boatSkins.filter((id): id is string => typeof id === 'string') : [];
      const parts = [
        costumes.length > 0 ? `코스튬 ${costumes.map(costumeName).join(' 및 ')}` : '',
        boatSkins.length > 0 ? `배 스킨 ${boatSkins.map(boatSkinName).join(' 및 ')}` : '',
      ].filter(Boolean);
      const suffix = parts.length > 0 ? ` ${parts.join(' ')}` : '';
      return `우편 ${String(pay.mailId ?? '?')} +${fmtNum(Number(pay.gold ?? 0))}G${suffix}`;
    }
    case 'letter': return `"${s(pay.text).slice(0, 60)}"`;
    case 'buyBait': return `${s(pay.bait)} ×${String(pay.count ?? '?')} −${fmtNum(Number(pay.cost ?? 0))}G`;
    case 'exchangeArtifact': return `${s(pay.artifact)} 교환`;
    case 'levelUpArtifact': return `${s(pay.artifact)} Lv.${String(pay.level ?? '?')}`;
    case 'ticket': return `${s(pay.questId)} 도전권`;
    case 'resolveChallenge': return `${s(pay.questId)} ${pay.success === true ? '성공' : '실패'}`;
    case 'setActiveBait': return `${s(pay.bait)} 활성`;
    case 'extractEnergy': {
      const energy = pay.energy !== null && typeof pay.energy === 'object' ? Object.values(pay.energy) : [];
      const total = energy.reduce<number>((sum, n) => sum + (typeof n === 'number' ? n : 0), 0);
      return `${Array.isArray(pay.uids) ? pay.uids.length : 0}마리 기운 ${formatEnergy(total)}개`;
    }
    case 'cook': {
      const bonus = Number(pay.bonus ?? 0);
      return `${s(pay.recipe)} ×${String(pay.count ?? '?')}${bonus > 0 ? ` (추가 완성 ${bonus})` : ''}`;
    }
    case 'eat': return `${s(pay.item)}${s(pay.replaced) ? ` (교체: ${s(pay.replaced)})` : ''}`;
    case 'debug': return `${s(pay.command)} ${JSON.stringify(pay.args ?? {})}`;
    case 'adminSet': return `골드=${fmtNum(Number(pay.gold ?? NaN))} 명성=${fmtNum(Number(pay.fame ?? NaN))}`;
    case 'import': return `골드 ${fmtNum(Number(pay.gold ?? 0))}\n명성 ${fmtNum(Number(pay.fame ?? 0))}`;
    case 'adminRestrict': case 'adminUnrestrict': return `관리자 ${s(pay.adminId).slice(0, 8)}`;
    case 'adminResetLink': return `관리자 ${s(pay.adminId).slice(0, 8)}\n${fmtDT(s(pay.expiresAt))}까지`;
    case 'adminRevokeSessions': return `관리자 ${s(pay.adminId).slice(0, 8)} (${Number(pay.revoked ?? 0)}건)`;
    case 'autoRelease': {
      const uids = Array.isArray(pay.uids) ? pay.uids.length : 0;
      return `${uids}마리 놓아줌 (${s(pay.reason)})`;
    }
    case 'autoExtractEnergy': {
      const uids = Array.isArray(pay.uids) ? pay.uids.length : 0;
      const energy = pay.energy !== null && typeof pay.energy === 'object' ? Object.values(pay.energy) : [];
      const total = energy.reduce<number>((sum, n) => sum + (typeof n === 'number' ? n : 0), 0);
      return `${uids}마리 기운 ${formatEnergy(total)}개 (${s(pay.reason)})`;
    }
    default: return Object.keys(pay).length > 0 ? JSON.stringify(pay).slice(0, 60) : '';
  }
}


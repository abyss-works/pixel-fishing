import type { BaseId } from '../../../game/content/places';
import { BOUNTY_ZONES } from '../../../game/content/bounties';
import { zoneNameOrFallback } from '../../../game/content/catalogLabels';
import { ZONES, zoneById } from '../../../game/content/zones';
import type { ZoneId } from '../../../game/content/zones';

// 관리자 화면의 지역 표기 공용, 실시간, 진행, 명부 탭이 함께 쓴다.
// 단일 근원은 월드 진입점(BASE_PACKS, RegionPack.name)이지만, 그쪽 import는 마스크 데이터
// 수백 KB를 번들로 끌어온다. 관리자 화면을 위해 이름 표기만 콘텐츠({places, zones})와
// 리터럴 미러로 두고 world.mask는 참조하지 않는다.
// 'world' = 병합 바다(오픈월드). 구세이브 location 표기를 위해 구 지역명 키는 REGION_NAMES에만 유지하고
// 진행 퍼널 순서(REGION_ORDER)에는 현행 오픈월드 지역('village', 'world')만 둔다.
export const REGION_NAMES: Record<string, string> = {
  village: '마을',
  world: '대양',
  ocean: '태평양',
  seasia: '동남아&오세아니아',
  indian: '인도양',
  madagascar: '마다가스카르',
  southatlantic: '남대서양',
  northatlantic: '북대서양',
  championship: '강태공 분지 호수',
};

/** 현행 오픈월드 진행 방문 순서(visited 기준), 폐지된 구 바다 6개는 포함하지 않는다. */
export const REGION_ORDER = ['village', 'world'] as const;

const BOUNTY_ZONE_SET = new Set<string>(BOUNTY_ZONES);

/** 현행 오픈월드 최상위 존과 수배 해금 기준, 진행 구역 해금 막대의 단일 출처 */
export const OPEN_WORLD_ZONE_UNLOCKS = ZONES.filter(z => !z.parent).map(z => ({
  id: z.id,
  name: z.shortName,
  fullName: z.name,
  entryBoat: z.entryBoat ?? (z.id === 'village' ? 0 : 1),
  hasBounty: BOUNTY_ZONE_SET.has(z.id),
}));

/** 거점 id → 한글 표시명 */
export const BASE_NAMES: Record<BaseId, string> = {
  home: '집',
  harbor: '부산항',
  manila: '마닐라항',
  colombo: '콜롬보항',
  toamasina: '투아마시나항',
  walvisbay: '월비스베이항',
  lisbon: '리스본항',
  nyalesund: '니올레순항',
};

/** 거점 → 소속 지역(state.location.kind==='base'일 때의 표기용) */
export const BASE_TO_REGION: Record<string, string> = {
  home: 'village', harbor: 'world', manila: 'world', colombo: 'world', toamasina: 'world', walvisbay: 'world', lisbon: 'world',
  nyalesund: 'world',
};

/** LocationRef(kind:id) → 지역 id. 미지 값은 undefined, 호출부에서 '--' 처리 */
export function toRegionId(kind: string | null, id: string | null): string | undefined {
  if (!id) return undefined;
  if (kind === 'base') return BASE_TO_REGION[id];
  return kind === 'region' ? id : undefined;
}

/** 원시 위치("base:lisbon", "region:world", 또는 { kind, id })를 읽기 쉬운 한글명으로 바꾼다 */
export function formatAdminLocation(
  raw: string | { kind: string | null; id: string | null } | null | undefined,
): string {
  if (!raw) return '--';
  let kind: string | null;
  let id: string | null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '--';
    const colon = trimmed.indexOf(':');
    if (colon < 0) {
      return BASE_NAMES[trimmed as BaseId] ?? REGION_NAMES[trimmed] ?? zoneById(trimmed as ZoneId)?.name ?? '알 수 없는 위치';
    }
    kind = trimmed.slice(0, colon);
    id = trimmed.slice(colon + 1);
  } else {
    kind = raw.kind;
    id = raw.id;
  }
  if (!kind || !id) return '--';
  if (kind === 'base') return BASE_NAMES[id as BaseId] ?? '알 수 없는 거점';
  if (kind === 'region') return REGION_NAMES[id] ?? zoneNameOrFallback(id);
  if (kind === 'zone') return zoneById(id as ZoneId)?.name ?? REGION_NAMES[id] ?? zoneNameOrFallback(id);
  return '알 수 없는 위치';
}

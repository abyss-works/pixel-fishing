// 레벨 데이터 스키마 (리팩토링 축 2)
// 지역과 거점은 데이터로 정의한다 — 새 지역은 지역 정의와 신규 스프라이트를 추가한다.
// 충돌·수역 판정은 지도 데이터에서 파생하고, 픽셀 렌더링 인터프리터가 이를 그린다.
import type { SpotId } from '../content/spots';
import type { BaseId, LocationRef, RegionId } from '../content/places';
import type { ZoneId } from '../content/zones';

// 지역 id의 단일 근원 = 장소 데이터(수역 region 열 + 병합 바다 'world') — 수역·지역 소개·팩이
// 전부 같은 타입을 쓴다 (구: world가 리터럴 유니온을 별도 정의해 3중 정의 + 캐스트가 필요했다)
export type { RegionId };
export type { BaseId } from '../content/places';
export type FurnitureId = 'sell' | 'rod' | 'boat' | 'exit' | 'travel' | 'ferry' | 'bounty' | 'rank' | 'wardrobe' | 'kitchen';

/** 씬 참조 — 앱 셸의 장면 전환이 이 값으로 흐른다 (씬 그래프 = 팩 데이터에서 파생).
 *  저장 데이터에서도 사용하므로 의존 방향은 월드에서 게임 데이터로만 향한다.
 *  이 모듈에서는 타입을 재수출한다. */
export type SceneRef = LocationRef;

/** 거점(집·항구 내부) 설계 좌표 — 배경·가구가 이 공간에 깔린다. 필드와 **별개 축**이다:
 *  거점은 1인칭 정지 화면이라 시야 확대의 대상이 아니다(확대 시 가구 재배치 필요). */
export const VIEW_W = 320, VIEW_H = 180;
/** 필드 카메라 시야 — 1.4× 확대(320×180 → 448×252, 16:9 유지).
 *  병합 바다 2배 확대와 짝을 이루는 체감 조정: 같은 화면에 더 넓은 세계가 들어온다.
 *  카메라 클램프·마스크 컬링·미니맵 crop이 이 값을 따른다. */
export const FIELD_VIEW_W = 448, FIELD_VIEW_H = 252;

export interface Rect { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }
export interface School { id: string; spot: SpotId; x: number; y: number }

/** 물 스타일 — 채움/가장자리/모래테는 픽셀 렌더링의 WATER_STYLE 레지스트리가 정의 */
export type WaterStyleId = 'pond' | 'river' | 'sea' | 'deep' | 'coral' | 'wreck';
export type DeckStyleId = 'bridge' | 'pier';

// 지형 조각 — 배열 순서 = 그리기 순서. 충돌 규칙(engine.canMove):
//   walk: 건물 불가 · deck 통행 · water 불가 · 그 외(지반) 통행
//   sail: 건물/land 불가 · 그 외(물) 통행
export type TerrainPiece =
  | { kind: 'water'; rect: Rect; style: WaterStyleId }  // 낚시 대상은 어군(학교) — 물은 지형일 뿐
  | { kind: 'land'; rect: Rect; name?: string }         // sail 지역의 장애물 대륙
  | { kind: 'deck'; rect: Rect; style: DeckStyleId };   // 물 위 통행로(다리/부두)

export type BuildingSpriteId = 'house' | 'harbor';
/** flip = 그림을 좌우로 뒤집어 그린다(회전하지 않는다) */
export interface Building { rect: Rect; sprite: BuildingSpriteId; flip?: boolean }

// 트리거 — 전환 목적지·안내문·게이트까지 데이터. 새 지역/항로 = 행 추가 (게임 필드 무수정)
export type Edge = 'top' | 'bottom' | 'left' | 'right';
export type TriggerDef =
  | { rect: Rect; action: 'base'; msg: string;                    // 거점 진입
      /** 진입할 거점 — 병합 바다처럼 팩에 거점이 여러 개일 때 필수. 미지정 = pack.base */
      base?: BaseId }
  | { rect: Rect; action: 'travel'; to: RegionId; msg: string;       // 다른 지역으로
      requiredBoat: number; blockedMsg: string;                      // 게이트 미달 시 되밀기+안내
      /** 경계 봉합(오픈월드) — 지정하면 스폰 텔레포트 대신 상대 지역의 마주 보는 가장자리에서
       *  벗어난 자리 좌표를 보존해 입장한다(edge=top/bottom이면 x, left/right면 y 보존).
       *  미지정이면 목적지 pack.spawn에서 시작(거점 항로 — 포구→항구 앞). */
      entry?: { edge: Edge } }
  | { rect: Rect; action: 'leaveEventZone' };                       // 이벤트 구역 도보 퇴장

export interface MapLabel {
  text: string; x: number; y: number;
  color?: 'gold' | 'text' | 'faint'; // faint = 지명 워터마크 톤 (필드/지도에서 알파가 다름)
  size?: number;
}

export type Decoration = {
  kind: 'tree' | 'xmasTree' | 'snowPine' | 'snowman' | 'giftBox' | 'candyCane' | 'lantern';
  x: number;
  y: number;
};

/** 지형 마스크 셀 정의 — legend 문자 하나가 한 칸(cellW×cellH)의 성질 */
export interface MapCellDef {
  /** 육지 — sail 지역에서 통행 불가. 렌더러는 풀+모래테로 찍는다 */
  land?: boolean;
  /** 육지 표면 — 생략하면 풀(grass). ice는 빙하·만년설, glacier는 작은 빙하 패치 팔레트로
   *  찍는다(이동 판정은 모두 land와 같다) */
  landStyle?: 'grass' | 'ice' | 'glacier';
  /** 물 — walk 지역에서 통행 불가 */
  water?: boolean;
  style?: WaterStyleId;   // 물 색 토큰 (WATER_STYLE)
  /** 소속 구역 — 셀은 zone만 안다. 스팟은 존 안에 배치되는 어군 오브젝트라 셀에 새기지 않는다.
   *  미지정 = 구역 밖 물(통행만) */
  zone?: ZoneId;
  /** 아직 열지 않은 바다 — 실제 바다로 그리되 들어설 수 없다(통행 불가, 시도하면 안내). 북대서양 구역을 열 때 구역 문자로 바꾼다 */
  closed?: boolean;
  /** 수역 표기명 — 같은 def 셀 군집의 상단 중앙에 자동 라벨로 뜬다 (하드코딩 금지) */
  label?: string;
}

/** 컴파일된 마스크 — codes[r*cols+c] = palette 인덱스(1부터, 0=미정의 기반).
 *  셀은 비등방(cellW≠cellH) — 세로 스케일링으로 지형 비율을 조정한다. */
export interface CompiledMap {
  cellW: number; cellH: number;
  cols: number; rows: number;
  /** 이 격자(창)의 서북 모서리가 게임 좌표 원점에서 떨어진 칸 수. 게임 좌표의 원점은 창이 아니라
   *  전지구 고정 원점이라 창을 넓히거나 줄여도 같은 경위도는 같은 좌표를 갖는다 */
  colOffset: number; rowOffset: number;
  /** 전지구 격자의 열 수 — 칸 인덱스(행 * globalCols + 열)의 기준. 창과 무관한 상수다 */
  globalCols: number;
  /** 격자 서북 모서리의 게임 좌표 = 칸 오프셋 * 셀 크기 */
  originX: number; originY: number;
  codes: Uint8Array;
  palette: (MapCellDef | undefined)[];
  /** 위도 기반 눈 전이 — 없으면 눈을 찍지 않는다(마을 등 비지구 마스크) */
  snow?: SnowField;
}

/** 위도 기반 눈 — 58N부터 63N까지 확률·밀도가 올라가고 63N 이상은 0.98로 포화된다
 *  (남반구 자산은 fromLat/toLat로 조정) */
export interface SnowField {
  /** 첫 행 북쪽 가장자리의 위도 */
  latTop: number;
  /** 행 하나가 내려가는 위도(양수) */
  latPerRow: number;
  /** 첫 열 서쪽 가장자리의 경도 */
  lonLeft: number;
  /** 열 하나가 동쪽으로 가는 경도(양수) */
  lonPerCol: number;
  /** 이 위도 아래는 눈 0 */
  fromLat?: number;
  /** 이 위도 이상은 거의 전부 덮는다 */
  toLat?: number;
  /** 해상도와 무관한 공통 눈 격자(도) — 필드·미니맵·세계지도가 같은 지점에서 같은 눈을 갖는다 */
  snowGrid?: { lon: number; lat: number };
  /** 눈 불투명도 배율(기본 1). 지구 마스크처럼 눈이 지도 가독성을 해치는 화면은 1보다 작게 둔다 */
  opacity?: number;
}

/** 지역 소개 — 사이드바 지역 탭·도감 서브탭용 로어/팁 (구 게임 데이터 REGION_INFO 흡수) */
export interface RegionLore {
  shortName: string;  // 도감 서브탭 등 좁은 UI용
  tagline: string;    // 한 줄 분위기
  lore: string;       // 2~3문장 소개
  tips: string[];     // 지역 한정 도움말
  controls: string[]; // 조작 안내 (지역 탭 맨 아래)
}

export interface RegionPack {
  id: RegionId;
  name: string;
  /** 이 지역의 거점 (base 트리거가 진입시키는 곳) */
  base: BaseId;
  info: RegionLore;
  /** 이 지역에서 이동할 수 있는 게임 좌표 영역. 항해 지역은 지형 격자(창)의 자리이고 원점이 아닐 수 있다 */
  bounds: Rect;
  /** 지리 창(경위도) — 실지형 파이프라인(config → generated 마스크)이 심는다.
   *  이 값으로 px↔m 스케일을 파생한다(1° 위도 ≈ 111,320m). walk 지역(마을)은 없음. */
  geoWindow?: { lonMin: number; lonMax: number; latMin: number; latMax: number };
  movement: 'walk' | 'sail';
  /** 동서 원통 — true면 x를 [bounds.x, bounds.x + bounds.w) 주기로 잇는다. y는 유한하다.
   *  world(대양)만 켠다. 마을·챔피언십은 지금처럼 사각 경계다. */
  wrapX?: boolean;
  /** 구역 id 단일 지정 — walk 지역이 기본 'village' 대신 다른 구역(championship 등)일 때 쓴다 */
  zone?: ZoneId;
  /** 다른 플레이어(실시간 접속자)를 이 지역에서도 그릴지 여부 — sail이 아닌 이벤트 도보 구역용 */
  showOthers?: boolean;
  /** 바탕 (walk 지역/village) — 지반색. mask 지역은 생략(전체가 바다) */
  ground?: { kind: 'grass'; color: string; dot: string; mapColor: string };
  /** 지형 마스크 (항해 지역) — ASCII rows를 compileMap으로 컴파일한 격자.
   *  육지·특화 수역 전부 여기로 기술한다. village 같은 walk 지역은 terrain rect를 쓴다. */
  map?: CompiledMap;
  /** 마스크 위 통행판(부두) — sail 지역 장식용 (충돌 영향 없음) */
  decks?: { rect: Rect; style: DeckStyleId }[];
  /** 물결 파티클 수 */
  waveCount: number;
  /** walk 지역용 rect 지형 (village — 물/통행판). mask와 상호배타 */
  terrain?: TerrainPiece[];
  buildings: Building[];
  decorations: Decoration[];
  /** 어군은 팩 데이터가 아니다 — 지역별 현재 어군은 schoolsOf(region, day)가 돌려준다
   *  (마을은 고정, 대양은 날짜 시드 생성). */
  spawn: Point;
  triggers: TriggerDef[]; // 배열 순서 = 검사 순서
  labels: MapLabel[];     // 필드 라벨
  /** 지반 상세 훅 — 바탕·이끼 점을 그린 직후, 물·데크·건물·장식 아래에 깔리는 지면 디테일 */
  groundDetail?: (ctx: CanvasRenderingContext2D, t: number) => void;
  /** 지역 고유 연출 훅 (지역당 1개, 장식 전용 — 지형/건물을 여기서 그리지 말 것) */
  flavor?: (ctx: CanvasRenderingContext2D, t: number) => void;
}

// ---------- 거점 (집/항구) ----------

export type FurnitureSpriteId =
  | 'workbench' | 'chest' | 'wardrobe' | 'kitchen' | 'door' // 집
  | 'rodshop' | 'market' | 'shipyard' | 'boarding' | 'ferry' | 'board'; // 항구

/** 시설 카드 라벨 — 제목과 선택 설명. 설명은 자리가 모자라면 생략될 수 있는 보조 정보다 */
export interface FacilityLabel { title: string; sub?: string }

/** 라벨의 동적 데이터(낚싯대 Lv·배 이름) 주입 */
export interface BaseInfo { rod: number; boatName: string }

// Rect 평면 필드 유지 — 히트테스트/테스트가 f.x + f.w/2 형태로 읽는 기존 계약 보존
export interface Furniture extends Rect {
  id: FurnitureId;
  sprite: FurnitureSpriteId;
  label: (info: BaseInfo) => FacilityLabel;
  /** 판매 시설이 여는 창의 제목 — 판매 시설(id 'sell')만 가지며 라벨의 제목과 같다 */
  windowTitle?: string;
  labelDy: number; // 라벨 y 오프셋 (rect.y 기준)
}

export interface BasePack {
  id: BaseId;
  /** 거점 이름 — 빠른 이동 목적지와 도착 안내에 쓴다 */
  name: string;
  /** 소속 지역 — exit 시설이 내보내는 곳이자 사이드바 지역 탭의 문맥 */
  region: RegionId;
  headline: string;  // 상단 안내 문구
  exitMsg: string;   // exit 시설로 필드에 나갈 때 안내
  /** exit로 필드에 나갈 착지점(물 위) — 병합 바다처럼 팩 spawn이 고향 항구 하나뿐일 때
   *  접안했던 항구 앞에서 이어서 나가야 한다. 미지정 = 팩 spawn(구 계약). */
  exitAt?: Point;
  /** 여객선 등 지역 간 이동 시설 (travel 가구가 있을 때만) */
  travel?: { to: RegionId; msg: string };
  furniture: Furniture[];
}

// 존 계층 트리 — zone은 **범위(range)**(존 아래 존), spot은 **조업 어군 오브젝트**.
// 존 재정의는 기존 스팟 식별자와 소속을 유지하는 계약을 따른다.
// 이전 모델("zone = 로어 단위, spot = 추첨 수역 범위")에서는 범위와 오브젝트가 1:1로
// 뭉쳐 구역/수역 이름이 충돌했다. 이제 셀은 존만 알고, 스팟은 존 안에 배치된 어군이다.
//
// 하위 존 id는 스팟 id와 **같은 문자열**을 쓴다(deep 존 + deep 스팟) — ZoneId/SpotId가
// 별개 타입이라 충돌하지 않고, "그 범위의 어군" 대응이 이름에서 읽힌다.
// spot 자체(수역 데이터 — id·fish.spot 소속)는 절대 불변. zone은 그 위의 조회 뷰다.
// entryBoat = 이 존으로 진입할 때 필요한 배 tier — **최상위 경계에만** 존재한다.
// 하위 존(해구 등)은 항해 가능, 캐스팅만 스팟의 배 레벨을 서버가 검증한다.
import { EVENT_SPOTS, SPOTS } from './spots.js';
import type { SpotId, Spot } from './spots.js';
import type { RegionId } from './places.js';
import { boatGateText } from './boats.js';

export type ZoneId =
  | 'village' | 'pacific' | 'seasia' | 'indian' | 'madagascar' | 'southatlantic' | 'northatlantic' | 'arctic'  // 최상위 존
  | 'deep' | 'dragonhole' | 'coron' | 'barrierreef' | 'southindian' | 'comorodeep' // 하위 존 (id = 스팟 id)
  | 'benguela' | 'sthelena' | 'azores' | 'bermuda' | 'svalbard' | 'greenlandfjord'
  | 'championship';

/** 씬 지역 — 최상위 존만 명시한다. 하위 존은 부모 체인으로 파생(zoneGroup). */
type TopGroup = RegionId;

export interface Zone {
  id: ZoneId;
  /** 상위 존 — 최상위 존은 생략 */
  parent?: ZoneId;
  name: string;
  shortName: string;
  group?: TopGroup;
  tagline: string;
  lore: string;
  /** 팁·조작 — 씬 조작 안내는 씬 공통이라 최상위 존만 둔다. 하위 존은 부모 폴백(zoneTips) */
  tips?: string[];
  controls?: string[];
  /** 이 범위 안에 배치된 어군(스팟) — 하위 존은 자기 범위의 스팟만 */
  spots: SpotId[];
  /** 진입 게이트(배 tier) — 최상위 경계에만 존재. 없으면 자유 통행 */
  entryBoat?: number;
  gateMsg?: string;
}

const DATA: Zone[] = [
  {
    id: 'village',
    name: '고향 마을',
    shortName: '마을',
    group: 'village',
    tagline: '모든 낚시꾼의 이야기가 시작되는 곳',
    lore: '낚시꾼들이 나고 자란 조용한 마을이다. 집 앞 연못과 마을을 가로지르는 강에는 어릴 적부터 봐 온 물고기들이 산다. 강을 따라 내려가면 포구가 나오고, 그 너머로 바다가 열려 있다. 배 한 척만 있다면.',
    tips: [
      '연못과 강은 배 없이 낚시할 수 있어요.',
      '강 다리를 건너 남쪽 포구로 가면 배를 타고 넓은 바다로 출항할 수 있어요.',
      '배는 집의 목공소에서 살 수 있어요.',
      '집 문 앞에 서면 자동으로 집에 들어가요.',
    ],
    controls: [
      '이동: 방향키 또는 WASD',
      '낚시: 어군 옆에서 스페이스(또는 화면 누르기)',
    ],
    spots: ['pond', 'river'],
  },
  {
    id: 'pacific',
    name: '태평양',
    shortName: '태평양',
    group: 'world',
    tagline: '익숙한 바다, 그러나 그 아래는 아직 아무도 모른다',
    lore: '고향 항구를 떠나면 가장 먼저 만나는 넓은 바다다. 낮에는 고등어 떼가 수면을 스치고, 뱃전에는 갈치 비늘이 은가루처럼 묻어난다. 해도의 한쪽에는 “마리아나 해구”라 적힌 검은 물이 있다. 그 바닥에 닿아 본 낚싯줄은, 아직 없다.',
    tips: [
      '항해 속도는 배가 좋을수록 빨라져요.',
      '어두운 물(마리아나 해구)은 더 튼튼한 배가 있어야 낚시할 수 있어요.',
      '항구에 접안하면 판매와 강화, 조선소 정비를 할 수 있고 여객선으로 마을에 돌아갈 수 있어요.',
    ],
    controls: [
      '항해: 방향키 또는 WASD',
      '낚시: 어군 위에서 스페이스(또는 화면 누르기)',
    ],
    spots: ['sea'],
  },
  {
    id: 'deep',
    parent: 'pacific',
    name: '마리아나 해구',
    shortName: '해구',
    tagline: '지구에서 가장 깊은 물',
    lore: '태평양 한가운데에서 물빛이 갑자기 검게 바뀐다. 추를 아무리 내려도 바닥에 닿는 손맛이 오지 않는다. 해구 바닥에는 이빨이 돌처럼 쌓여 있다고들 한다. 무엇의 이빨인지는 아무도 말하지 않는다.',
    spots: ['deep'],
  },
  {
    id: 'seasia',
    name: '동남아&오세아니아',
    shortName: '동남아',
    group: 'world',
    tagline: '햇살이 내리쬐는 얕은 바다, 생명이 모이는 곳',
    lore: '루손 해협을 지나면 바다 빛이 달라진다. 바다 한가운데 움푹 파인 검은 구멍 “드래곤 홀”은 용이 잠든 우물이라 불린다. 팔라완 섬 그늘의 코론 바다에서는 밤마다 철이 우는 소리가 난다고 한다. 그리고 그 너머, 햇살을 머금은 산호 정원이 끝없이 펼쳐진다.',
    tips: [
      '드래곤 홀, 코론 침선 지대, 그레이트 배리어 리프 세 해역은 모두 정크선으로 갈 수 있어요.',
      '코론의 침몰선 틈에는 커다란 것이 숨어 있고, 드래곤 홀에는 용이 잠들었다는 소문이 있어요.',
      '마닐라항에서 정비하고, 여객선으로 마을에 다녀올 수 있어요.',
      `말라카 해협 너머 서쪽 바다(인도양)는 ${boatGateText(5)}이 있어야 건널 수 있어요.`,
    ],
    controls: [
      '항해: 방향키 또는 WASD',
      '낚시: 어군 위에서 스페이스(또는 화면 누르기)',
    ],
    // 최상위 스팟 없음 — 열린 바다('2')는 통행 전용. 동남아 일반 어종은 미래 가산 여지.
    spots: [],
    entryBoat: 3,
    get gateMsg(): string {
      return `${boatGateText(3)}이 있어야 동남아&오세아니아에 들어설 수 있어요.`;
    },
  },
  {
    id: 'dragonhole',
    parent: 'seasia',
    name: '드래곤 홀',
    shortName: '드래곤 홀',
    tagline: '한가운데 움푹 꺼진 구멍',
    lore: '주변보다 한층 어두운 물이 둥그렇게 가라앉아 있다. 가장자리는 산호로 밝은데, 안쪽으로 조금만 들어가도 빛이 끊긴다. 마닐라항 어부들은 이 구멍 위에서 그물을 오래 내려 두지 않는다. 그 아래가 어디로 통하는지는, 아무도 모른다.',
    spots: ['dragonhole'],
  },
  {
    id: 'coron',
    parent: 'seasia',
    name: '코론 침선 지대',
    shortName: '코론',
    tagline: '침선들이 늘어선 물',
    lore: '오래전 가라앉은 배들이 산호를 두른 채 줄지어 누워 있다. 녹슨 갑판 틈은 곰치와 쏠배감펭의 집이 되었다. 선실에서 건진 나침반은 물 밖에서도 엉뚱한 쪽을 가리켰다고 한다. 그 바늘 끝을 따라가 본 배는 없다.',
    spots: ['coron'],
  },
  {
    id: 'barrierreef',
    parent: 'seasia',
    name: '그레이트 배리어 리프',
    shortName: '배리어 리프',
    tagline: '산호가 이어지는 장관',
    lore: '산호가 끝없이 이어져 바다 밑에 또 하나의 땅을 이룬다. 물이 얕을수록 빛깔이 많고, 흰동가리와 나비고기가 그 틈을 드나든다. 산호가 하얗게 바랜 자리에서는 물고기도 자취를 감춘다. 어디로 갔는지는 물빛도 알려 주지 않는다.',
    spots: ['barrierreef'],
  },
  {
    id: 'indian',
    name: '인도양',
    shortName: '인도양',
    group: 'world',
    tagline: '남으로 갈수록 물이 차가워지는 향신료의 바다',
    lore: '말라카 해협을 지나면 바다가 넓어진다. 콜롬보항에는 후추와 계피 냄새가 배어 있고, 몬순은 예부터 뱃사람의 시계였다. 진주를 사고팔던 상인들은 사원의 등잔 아래에서 저울 눈금을 맞췄다. 남쪽으로 내려갈수록 물은 회청색으로 식어 가고, 뱃사람들은 그쪽 이야기를 할 때면 목소리를 낮춘다.',
    tips: [
      `인도양 연안은 열려 있지만, 차가운 남인도양은 ${boatGateText(6)}이 있어야 낚시할 수 있어요.`,
      '콜롬보항에서 정비하고, 여객선으로 마을에 다녀올 수 있어요.',
      '동쪽 물길을 따라 돌아가면 동남아예요.',
      `서쪽 수평선 너머 마다가스카르 해역은 ${boatGateText(7)}이 있어야 건널 수 있어요.`,
    ],
    controls: [
      '항해: 방향키 또는 WASD',
      '낚시: 어군 위에서 스페이스(또는 화면 누르기)',
    ],
    spots: ['indian'],
    // 말라카 해협 게이트(구 travel requiredBoat 5)의 계승 — 1-2 동남아를 건너뛰고 인도양으로
    // 넘어가려면 tier5(증기선)가 필요하다.
    entryBoat: 5,
    get gateMsg(): string {
      return `${boatGateText(5)}이 있어야 인도양에 들어설 수 있어요.`;
    },
  },
  {
    id: 'southindian',
    parent: 'indian',
    name: '남인도양',
    shortName: '남인도양',
    tagline: '회청색으로 식어가는 물',
    lore: '남쪽으로 갈수록 물이 차가워지고 하늘이 낮아진다. 향신료 냄새는 여기까지 따라오지 못한다. 큰 그림자가 배 밑을 느리게 지나가도 수면은 거의 흔들리지 않는다. 콜롬보항에서 파는 해도는 이 언저리에서 끝난다. 그 아래까지 내려갔다 돌아온 배가 없기 때문에.',
    spots: ['southindian'],
  },
  {
    id: 'madagascar',
    name: '마다가스카르',
    shortName: '마다가스카르',
    group: 'world',
    tagline: '야생이 그대로 남은 바다',
    lore: '모잠비크 해협을 건너면 물빛이 짙어진다. 섬과 대륙 사이의 좁은 물에는 날치가 튀고, 투아마시나항 어부들은 그 높이로 바람을 읽는다. 코모로 앞바다 아래에는 아주 오래전과 같은 물이 그대로 있다. 거기 사는 것들도 그때 모습 그대로다.',
    tips: [
      '모잠비크 해협과 코모로 심해는 모두 열려 있지만, 코모로 심해 쪽에는 더 강한 낚싯대가 필요해요.',
      '투아마시나항에서 정비하고, 여객선으로 마을에 다녀올 수 있어요.',
      '섬 동쪽 물길을 따라 돌아가면 인도양이에요.',
      `희망봉 서쪽 바다(남대서양)는 ${boatGateText(8)}이 있어야 건널 수 있어요.`,
    ],
    controls: [
      '항해: 방향키 또는 WASD',
      '낚시: 어군 위에서 스페이스(또는 화면 누르기)',
    ],
    spots: ['mozstrait'],
    entryBoat: 7,
    get gateMsg(): string {
      return `${boatGateText(7)}이 있어야 마다가스카르에 들어설 수 있어요.`;
    },
  },
  {
    id: 'comorodeep',
    parent: 'madagascar',
    name: '코모로 심해',
    shortName: '코모로',
    tagline: '수억 년 전과 같은 물',
    lore: '섬들 사이로 바닥이 갑자기 꺼진다. 이 아래의 물은 아주 오래전부터 바뀐 적이 없다고 한다. 여기서 그물에 걸려 올라오는 것들은 하나같이 지금 바다의 물고기와 생김새가 다르다. 어부들은 함께 딸려 올라온 깨진 골판을 포구에 걸어 두고, 그 주인이 무엇인지는 묻지 않는다.',
    spots: ['comorodeep'],
  },
  {
    id: 'southatlantic',
    name: '남대서양',
    shortName: '남대서양',
    group: 'world',
    tagline: '공기가 달라지는 서쪽 바다',
    lore: '희망봉을 돌아 북서로 오르면 바다 냄새가 달라진다. 아프리카 서안의 차가운 물과 멀리 떨어진 화산섬의 맑은 물이 한 장의 해도에 놓여 있다. 월비스베이항 어부들은 안개 낀 아침이면 말수를 줄이고, 뱃사람들은 이 바다가 이상하게 조용하다고만 말한다. 무슨 일이 있었다는 이야기는 아직 없다.',
    tips: [
      '남대서양 용승대와 세인트헬레나 모두 갈 수 있어요. 다만 세인트헬레나는 더 강한 낚싯대를 갖춘 뒤에 도전해 보세요.',
      '월비스베이항에서 정비하고, 여객선으로 마을에 다녀올 수 있어요.',
      '희망봉을 돌아 동쪽으로 가면 마다가스카르예요.',
      `적도 너머 북쪽 바다(북대서양)는 ${boatGateText(9)}이 있어야 건널 수 있어요.`,
    ],
    controls: [
      '항해: 방향키 또는 WASD',
      '낚시: 어군 위에서 스페이스(또는 화면 누르기)',
    ],
    // 최상위 스팟 없음 — 열린 바다는 통행 전용이다.
    spots: [],
    entryBoat: 8,
    get gateMsg(): string {
      return `${boatGateText(8)}이 있어야 남대서양에 들어설 수 있어요.`;
    },
  },
  {
    id: 'benguela',
    parent: 'southatlantic',
    name: '남대서양 용승대',
    shortName: '용승대',
    tagline: '차가운 물이 솟는 안개의 해안',
    lore: '벵겔라 해류가 바닥의 차가운 물을 끌어올려 아프리카 서안의 바다는 한여름에도 서늘하다. 안개가 낀 날이면 남방긴수염고래가 해안 가까이 모여든다. 뭍에는 신이 분노해 만든 땅이라 불리는 해안이 있고, 포르투갈 선원들은 그곳을 지옥의 문이라 불렀다. 월비스베이항 어부들은 그 해안의 난파선 쪽으로 배를 대지 않는다.',
    spots: ['benguela'],
  },
  {
    id: 'sthelena',
    parent: 'southatlantic',
    name: '세인트헬레나',
    shortName: '세인트헬레나',
    tagline: '바다 한가운데 떨어진 화산섬',
    lore: '대서양 중앙 해령에서 동쪽으로 한참 떨어진 화산섬이다. 한때 유배지였던 섬에는 사람이 심은 숲이 남아 있고, 둘레의 암초는 따뜻하고 맑다. 가까운 뭍이 멀어서 이 물의 물고기들은 오랫동안 다른 바다와 섞이지 않았다. 어부들은 섬이 보이기 전에 물빛이 먼저 달라지는 것을 안다.',
    spots: ['sthelena'],
  },
  {
    id: 'northatlantic',
    name: '북대서양',
    shortName: '북대서양',
    group: 'world',
    tagline: '나침반이 어긋나기 시작하는 서쪽 대양',
    lore: '적도를 넘어 북쪽으로 올라가면 안개와 해류가 얽힌 넓은 바다가 펼쳐진다. 동쪽 화산 해령에서 시작해 서쪽 모자반 숲까지, 뱃사람들은 항해일지에 적기 꺼리는 현상들을 하나씩 지나친다. 리스본항의 늙은 선원들은 이 바다를 건널 때 눈금보다 바람 냄새를 믿으라고 말한다. 무언가 어긋나고 있지만, 아직 누구도 그 끝을 보지 못했다.',
    tips: [
      '아조레스 해령과 버뮤다 삼각지대 모두 열려 있어요. 버뮤다 삼각지대는 훨씬 거친 해역이니 더 강한 낚싯대를 준비해 주세요.',
      '리스본항에서 정비하고, 여객선으로 마을에 다녀올 수 있어요.',
      '적도를 넘어 남쪽으로 내려가면 남대서양이에요.',
    ],
    controls: [
      '항해: 방향키 또는 WASD',
      '낚시: 어군 위에서 스페이스(또는 화면 누르기)',
    ],
    // 최상위 스팟 없음 — 열린 바다는 통행 전용이다.
    spots: [],
    entryBoat: 9,
    get gateMsg(): string {
      return `${boatGateText(9)}이 있어야 북대서양에 들어설 수 있어요.`;
    },
  },
  {
    id: 'azores',
    parent: 'northatlantic',
    name: '아조레스 해령',
    shortName: '아조레스',
    tagline: '안개와 해류가 교차하는 화산 해저산맥',
    lore: '동중부 대서양 바닥에서 화산 산맥이 수면 가까이까지 솟아 있다. 따뜻한 해류와 찬 해류가 엇갈려 사철 짙은 안개가 가시지 않는다. 리스본항에서 떠난 배들은 이 해령을 지나며 나침반이 잠깐씩 떨리는 것을 겪는다. 산맥 너머 깊은 골짜기에는 아직 돌아오지 않은 것들이 머문다고 한다.',
    spots: ['azores'],
  },
  {
    id: 'bermuda',
    parent: 'northatlantic',
    name: '버뮤다 삼각지대',
    shortName: '버뮤다',
    tagline: '모자반 숲이 떠 있는 어긋난 바다',
    lore: '서대서양의 해류가 둥글게 감아 도는 가운데에 끝없는 모자반 숲이 떠 있다. 물결은 잔잔한데 나침반 바늘이 제멋대로 돌아 뱃길을 잃기 쉽다. 뱃사람들은 이곳에서 소리가 멀리 퍼지지 않고 물속으로 빨려 들어간다고 말한다. 닻을 내린 자리가 아침이면 다른 곳에 가 있어도, 아무도 이유를 적지 못한다.',
    spots: ['bermuda'],
  },
  {
    id: 'arctic',
    name: '북극해',
    shortName: '북극해',
    group: 'world',
    tagline: '얼음이 물을 덮은 것이 아니라, 물이 얼음을 참고 있는 바다',
    lore: '잔잔한 날일수록 물밑이 보이지 않는다. 두 해역의 물은 조용하고, 조용함이 먼저 눈에 띈다.',
    tips: [
      `북극권 경계(66.5N)를 넘으려면 ${boatGateText(10)}이 있어야 해요.`,
      '스발바르 폴리냐의 니올레순항에서 정비하고, 마을이나 다른 항구로 여객선을 탈 수 있어요.',
      '스발바르 폴리냐와 그린란드 피오르는 같은 배 한 척으로 오갈 수 있어요.',
    ],
    controls: [
      '항해: 방향키 또는 WASD',
      '낚시: 어군 위에서 스페이스(또는 화면 누르기)',
    ],
    // 최상위 스팟 없음 — q(북극해 열린 바다)는 통행 전용이다.
    spots: [],
    entryBoat: 10,
    get gateMsg(): string {
      return `${boatGateText(10)}이 있어야 북극해에 들어설 수 있어요.`;
    },
  },
  {
    id: 'svalbard',
    parent: 'arctic',
    name: '스발바르 폴리냐',
    shortName: '스발바르',
    tagline: '빙연 사이로 김이 오르는 검푸른 물',
    lore: '빙연 가장자리의 물은 잔잔하고, 그 아래는 보이지 않는다.',
    spots: ['svalbard'],
  },
  {
    id: 'greenlandfjord',
    parent: 'arctic',
    name: '그린란드 피오르',
    shortName: '그린란드',
    tagline: '빙하가 깎아 낸 협만, 거울 같은 물 아래의 다른 바다',
    lore: '빙하가 물속으로 흘러드는 협만. 수면은 거울 같고, 거울 아래는 다른 바다다.',
    spots: ['greenlandfjord'],
  },
];

export const ZONES: readonly Zone[] = DATA;

export const CHAMPIONSHIP_ZONE: Zone = {
  id: 'championship',
  name: '강태공 분지 호수',
  shortName: '분지 호수',
  group: 'championship',
  tagline: '이벤트 기간에만 열리는 고요한 분지 호수',
  lore: '화산 분지 한가운데 맑은 물이 고인 호수다. 대회 기간에만 들어설 수 있으며, 각지에서 모여든 희귀한 어종들이 수면 아래를 맴돈다.',
  tips: [
    '이벤트 창에서 언제든 분지 호수로 들어오고 나갈 수 있어요.',
    '분지 호수에서는 표준 낚싯대가 적용되어 보유 배와 무관하게 공정하게 겨룰 수 있어요.',
  ],
  controls: [
    '이동: 방향키 또는 WASD',
    '낚시: 어군 옆에서 스페이스(또는 화면 누르기)',
  ],
  spots: ['championship'],
};

export const EVENT_ZONES: readonly Zone[] = [CHAMPIONSHIP_ZONE];
const ALL_ZONES: readonly Zone[] = [...DATA, ...EVENT_ZONES];

/** 아직 열지 않은 바다에 들어서려 할 때의 안내문 — 구역 게이트 안내와 같은 토스트로 나간다 */
export const CLOSED_SEA_MSG = '아직 열리지 않은 바다라 들어설 수 없어요.';

/** 최상위 존 순서의 단일 출처 — 도감 서브탭·Tab 순환(등록 순서 = 마을→태평양→…→북대서양→북극해).
 *  하위 존은 순환 대상이 아니다 — 로어는 셀 구역(하위 존)으로 자연 승격된다. */
export const ZONE_IDS: ZoneId[] = DATA.filter(z => !z.parent).map(z => z.id);

const ZONE_BY_ID = new Map(ALL_ZONES.map(z => [z.id, z]));

/** id → 존. 없는 id는 undefined (호출부 계약상 정상 클라이언트에선 나오지 않는다) */
export const zoneById = (id: ZoneId): Zone | undefined => ZONE_BY_ID.get(id);

/** 최상위 존까지 부모 체인을 거슬러 올라간다 — 최상위 그룹핑(도감·통계)의 기본 연산 */
export function topZoneOf(id: ZoneId): ZoneId {
  let cur = ZONE_BY_ID.get(id);
  while (cur?.parent) cur = ZONE_BY_ID.get(cur.parent);
  return cur!.id;
}

/** 존이 속한 씬 지역 — 부모 체인의 최상위 group */
export function zoneGroup(id: ZoneId): TopGroup {
  let cur = ZONE_BY_ID.get(id);
  while (cur && !cur.group) cur = cur.parent ? ZONE_BY_ID.get(cur.parent) : undefined;
  return cur!.group!;
}

/** 팁 — 하위 존은 부모 것을 쓴다(씬 조작 안내는 씬 공통) */
export function zoneTips(id: ZoneId): string[] {
  let cur = ZONE_BY_ID.get(id);
  while (cur) {
    if (cur.tips) return cur.tips;
    cur = cur.parent ? ZONE_BY_ID.get(cur.parent) : undefined;
  }
  return [];
}

/** 조작 안내 — zoneTips와 같은 폴백 규칙 */
export function zoneControls(id: ZoneId): string[] {
  let cur = ZONE_BY_ID.get(id);
  while (cur) {
    if (cur.controls) return cur.controls;
    cur = cur.parent ? ZONE_BY_ID.get(cur.parent) : undefined;
  }
  return [];
}

// spot → 존 역색인 — 스팟이 배치된 존(하위 존 포함). 수역 데이터의 region 열(legacy)과 별개다.
const ZONE_OF_SPOT = new Map<SpotId, ZoneId>(
  ALL_ZONES.flatMap(z => z.spots.map(s => [s, z.id] as const)),
);

/** 어군의 소속 존 — 미소속 어군은 undefined(발생하면 zones.test가 잡는다) */
export const zoneOfSpot = (spotId: SpotId): ZoneId | undefined => ZONE_OF_SPOT.get(spotId);

/** 어군의 최상위 존 — 도감 서브탭·통계 그룹핑(하위 존은 부모 쪽으로 합산) */
export const topZoneOfSpot = (spotId: SpotId): ZoneId | undefined => {
  const z = ZONE_OF_SPOT.get(spotId);
  return z ? topZoneOf(z) : undefined;
};

/** 씬 지역의 기본 존 — 위치를 못 읽을 때(부팅 직후 등) 지역 탭이 띄울 존.
 *  병합 바다는 고향 항구가 태평양에 있으니 pacific이 기본값이다. */
export const defaultZoneOfRegion = (region: RegionId): ZoneId =>
  region === 'village' ? 'village' : region === 'championship' ? 'championship' : 'pacific';

/** 씬 지역에 속한 어군 목록 — 최상위 존 서브트리의 스팟 전부(지역 탭 가까운 어군 목록).
 *  병합 바다 = 3존 서브트리 전부(하위 존 스팟 포함). */
export const spotsOfRegion = (region: RegionId): Spot[] =>
  (region === 'championship' ? EVENT_SPOTS : SPOTS).filter(s => {
    const z = ZONE_OF_SPOT.get(s.id);
    return z !== undefined && zoneGroup(z) === region;
  });

/** 존 서브트리의 어군 — 자기 존 + 모든 하위 존의 스팟(등급 분포 표 단위: 최상위 존 기준) */
export function subtreeSpots(id: ZoneId): Spot[] {
  const ids = ALL_ZONES.filter(z => topZoneOf(z.id) === id).flatMap(z => z.spots);
  return [...SPOTS, ...EVENT_SPOTS].filter(s => ids.includes(s.id));
}

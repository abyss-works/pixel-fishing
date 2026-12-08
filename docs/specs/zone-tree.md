# 존 계층화 + 스팟 오브젝트화 — zone/spot 재정의 명세

> 근거: 오픈월드화 이후 "범위"와 "어군 오브젝트"가 한 타입에 뭉쳐 1:1로 뭉개진 문제 —
> 구역 이름과 해역 이름 충돌('태평양' 둘), '태평양 연안' 개명 하핵, 로어 덮임.

## 0. 핵심 재정의

| 개념 | 이전 | 이후 |
|---|---|---|
| **zone** | 지리 구획·로어 단위(평면 4개), `spots` 소유 | **범위(range)** — 계층 트리(존 아래 존), 셀 소속의 단일 근원, 로어·게이트 보유. 조업과 무관 |
| **spot** | 추첨 단위이자 해역 범위(1:1로 겹침) | **조업 가능 어군 오브젝트** — 미끼를 던지는 대상. 어종 풀·배 레벨·파워 요구·등급 예산 보유, 소속 존 안에 배치 |
| 셀 | `spot` + `zone` 둘 다 | **zone만** (스팟은 오브젝트라 셀에 새기지 않는다) |
| 어군(School) | 클라 전용 시각 오브젝트 | 스팟의 **위치 표현** — 캐스팅 판정의 실체(기존과 동일) |

## 1. 존 트리

```
village (최상위 — 게이트 없음)
├─ spot pond 「마을 연못」        배 0
└─ spot river 「마을 강」         배 0

pacific (최상위 — 진입 게이트 없음)
├─ spot sea 「태평양 연안」       배 1 · 최상위 존 스팟 (열린 바다 '1')
└─ zone deep 「마리아나 해구」 (하위)
    └─ spot deep                  배 2 · 특화 타원 ('t')

seasia (최상위 — 진입 게이트 배 3) · 최상위 스팟 없음(열린 바다 '2' 통행 전용)
├─ zone dragonhole 「드래곤 홀」 → spot dragonhole      배 3 ('d')
├─ zone coron 「코론 침선 지대」 → spot coron           배 3 ('w')
└─ zone barrierreef 「그레이트 배리어 리프」 → spot barrierreef  배 3 ('r')

indian (최상위 — 진입 게이트 배 5)
├─ spot indian 「인도양 연안」    배 5 · 최상위 존 스팟 (열린 바다 '3')
└─ zone southindian 「남인도양」 (하위)
    └─ spot southindian           배 6 · 특화 타원 ('s')

madagascar (최상위, 진입 게이트 배 7)
├─ spot mozstrait 「모잠비크 해협」   배 7, 최상위 존 스팟 (열린 바다 'm')
└─ zone comorodeep 「코모로 심해」 (하위)
    └─ spot comorodeep               배 7, 특화 타원 ('c')

southatlantic (최상위, 진입 게이트 배 8), 최상위 스팟 없음(열린 바다 'a' 통행 전용)
├─ zone benguela 「남대서양 용승대」 (하위)
│   └─ spot benguela                 배 8, 특화 타원 ('b')
└─ zone sthelena 「세인트헬레나」 (하위)
    └─ spot sthelena                 배 8, 특화 타원 ('h')

northatlantic (최상위, 진입 게이트 배 9), 최상위 스팟 없음(열린 바다 'p' 통행 전용)
├─ zone azores 「아조레스 해령」 (하위)
│   └─ spot azores                   배 9, 특화 타원 ('e')
└─ zone bermuda 「버뮤다 삼각지대」 (하위)
    └─ spot bermuda                  배 9, 특화 타원 ('g')
```

- **하위 존 id = 스팟 id와 동일 문자열**(`deep` 존 + `deep` 스팟) — "그 범위의 어군" 1:1 대응이
  명확하고 ZoneId/SpotId 타입이 분리돼 충돌 없음
- **최상위 존 스팟명**: 구역명과 해역명 충돌을 막기 위해 `sea`는 **'태평양 연안'**, `indian`은 **'인도양 연안'**을 쓴다. `spot` id·`fish.spot`·`instances.spot` 불변
- **seasia 최상위 스팟 없음** — 미래 가산(동남아 일반 어종) 여지. '2' 셀 = seasia 범위의 통행 전용 물
- **southatlantic, northatlantic 최상위 스팟 없음**: seasia와 같은 구조다. 'a', 'p' 셀은 각각 남대서양과 북대서양의 통행 전용 물이다. 상세는 1-5 명세(`region-1-5-south-atlantic.md`)와 1-6 명세(`region-1-6-north-atlantic.md`)

## 2. 표시 규칙

1. **로어 슬롯 = 표시 존** — **사거리(`game.md` R5) 내 어군이 있으면 그 어군의 존**(하위 존 포함,
   즉시 전환 — 어군 정보와 로어 트리거를 통일), 없으면 셀 구역의 **최상위 존**이 기본값이다
   (`Field.tsx` displayZone). 어군 로어와 존 로어는 같은 슬롯을 쓴다.
2. **해역 정보 슬롯 = 어군 오브젝트** — **캐스팅 사거리 내 어군**이 있으면 그 스팟 상세
   (어종 캐러셀·경향 텍스트), 없으면 가까운 어군 목록(거리순 3개). 스팟 상세가 존 로어를
   덮는 구(舊) 동작은 폐기 — 서로 다른 슬롯.
3. **등급 분포 표 = 최상위 존 서브트리 기준** — 태평양 탭 = 태평양 연안+해구 2행, 동남아 = 3행,
   인도양 = 인도양 연안+남인도양 2행, 마다가스카르 = 해협+코모로 심해 2행, 남대서양 = 용승대+세인트헬레나 2행, 북대서양 = 아조레스 해령+버뮤다 삼각지대 2행. 구역 이동 시 표가 자주 바뀌지 않는다(행 구성은 이전과 동일).
4. **하위 존 경계에는 되밀기 없음** — 존 게이트(되밀기)는 `entryBoat`가 있는 최상위 존의 경계에만 있다.
   하위 존(해구 등)은 항해 가능, 캐스팅만 스팟의 배 레벨이 서버에서 검증한다.

## 3. 불변 계약 (무변경)

- **spot id** · `fish.spot` · `instances.spot` · catch 액션 — 서버·세이브·어종 데이터 그대로
- **2단 추첨** · `powerReq` · `rarityWeight` · 배 레벨 게이트 — 전부 스팟 소속 유지
- **마스크 문자** ('1'/'2'/'3'/'m'/'a'/'t'/'d'/'w'/'r'/'s'/'c'/'b'/'h'/'4'/'5'/'6'/'7'/'8'/'L'/'.'): 의미만 재정의(셀 = zone).
  남대서양 문자('a'/'b'/'h'/'8')와 넓힌 'm'은 지도 확장 때 config와 generated를 재생성해 찍는다
- 캐스팅 UX — nearest school → spot → 서버 검증 동일

## 4. 구현 계약

- `content/zones.ts`: `Zone.parent?: ZoneId`. 하위 존(deep/dragonhole/coron/barrierreef/
  southindian/comorodeep/benguela/sthelena/azores/bermuda)이 있고, 각 존은 **자기 범위 안의 스팟**만 소유. `topZoneOf(zone)` 워크업 헬퍼.
  하위 존은 tagline/lore 보유(spotLore 텍스트 이전), tips/controls는 부모 폴백.
- `MapCellDef.spot` / `TerrainPiece.water.spot` **삭제** — 셀은 범위만.
- `engine.zoneAt` **삭제** — 셀→스팟 판정 폐기. `zoneOf` 유지. 사거리 내 어군 판정은
  `nearestSchoolInRange`(기존)로 Field가 수행.
- `currentSpot` 스토어의 `spot` = **캐스팅 사거리 내 어군**(null = 사거리 밖) — 표시 전용.
- `zoneOfSpot(spot)` = 스팟이 배치된 존(하위 존 포함). Dex·등급 분포 등 "최상위 그룹핑"은
  `topZoneOf(zoneOfSpot(spot))`.
- `spots.region` 열 — **legacy 유지**(admin 표기 등). 게임 로직 소비처는 존 트리로 전환.

## 5. 검증 계약

- `zones.test`: 트리 불변식 — 단일 부모 · 순환 금지 · 전 스팟 정확히 1 존 소속 · 하위 존의
  부모는 최상위 · 최상위 존(group) 확인
- `world.test`: "어군은 자기 구역 위에 있다"(`zoneOf(어군) === zoneOfSpot(어군.spot)`) ·
  셀 zone ↔ 트리 정합 · 하위 존 면적 하한 · 게이트 값 · BFS 전역 도달성
- `app.test`: 지역 탭 회귀(고정 높이 유지) · 도감 순회
- **api 테스트 무변경 통과 = 서버 계약 불변의 증명**

---
name: pf-patchnote
description: pixel-fishing의 공개 체인지로그 매니페스트(changelog/<버전>.mjs)와 게임 내 패치노트(src/game/content/patchnotes.ts) 문안을 작성·승인·생성·검증할 때 쓴다.
---

# pixel-fishing 공개 패치노트 작성 절차

스키마와 명령 기준은 `docs/workflows/patchnotes.md`, 문체와 용어는 `docs/principles/LORE.md`를 따른다.

## 1. 공개 매니페스트 작성 규칙 (`changelog/<버전>.mjs`)

- `changelog/<버전>.mjs`에는 플레이어가 체감하는 `tier: 'public'` 항목만 기록한다. 내부 상세, 변경 전후 수치, 관리자 운영 항목, 비공개 참조는 넣지 않는다.
- 허용 태그와 고정 순서: `기능 -> UI -> 밸런스 -> 수정 -> 기타`. 같은 태그 항목은 이어서 배치한다.
- `summary`, `public`, `compact` 문안은 `docs/principles/LORE.md` 안내의 목소리(해요체)를 따른다:
  - 확률·배율·가격·개수·단계 번호 등 아라비아 숫자를 쓰지 않는다(불가피한 고유 표기는 `digitsReason` 기재).
  - 한 항목에 변경 하나만 담고 기본 1문장(최대 2문장)으로 간결하게 쓴다.
  - 밸런스 변경은 플레이어에게 유리할 때만 방향을 적고, 불리하거나 혼합된 변경은 중립적으로 `"조정했어요"`로 적는다.
  - 숨은 보정 장치, 미공개 스포일러(네임드·밤 어종 실명), 바뀌지 않은 동작은 적지 않는다.
- `refs`에는 공개 커밋 해시 목록(`{ commits: ['<7-40 hex>'] }`)만 적는다.
- 미릴리즈 앞 버전 항목을 교체할 때만 `supersedes`에 해당 `id`를 적는다(이미 태그된 릴리즈 경계 너머는 대체 불가).

## 2. 검증·승인·생성 순서

1. 변경 diff와 `docs/specs/`를 확인해 공개 항목 초안을 작성한다(플레이어 문안은 `.agents/agents/writer.md` 기준 점검).
2. 스키마·태그 순서·무수치·누출 패턴 검증:
   ```bash
   pnpm run changelog:check
   ```
3. 문안 검토와 승인이 끝나면 `approvedHash` 기록:
   ```bash
   node tools/changelog.mjs approve <버전...>
   ```
4. 게임 패치노트 생성 영역(`src/game/content/patchnotes.ts`) 갱신 및 재검증:
   ```bash
   pnpm run changelog:gen
   pnpm run changelog:check
   ```
   - `pnpm run changelog:gen`은 기본적으로 기존 `CHANGELOG.md`를 보존하고 `src/game/content/patchnotes.ts` 생성 영역만 갱신한다.
5. 릴리즈 노트 미리보기 또는 발행용 마크다운 출력:
   ```bash
   node tools/changelog.mjs release vX.Y.Z
   ```

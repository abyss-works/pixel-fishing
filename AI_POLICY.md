# AI Assistance Policy

This policy applies to all contributors (maintainers and pre-approved external contributors) submitting code, tests, documentation, or assets to `pixel-fishing`.

## Mandatory Disclosure

Every pull request must explicitly complete the `## AI 도구 사용 고지 / AI Assistance Disclosure` checkbox section in the pull request template (enforced by CI `pr-policy`):

1. **When AI tools or LLMs were used** to generate, edit, or refactor any part of a pull request:
   - **Required (PR template)**: Check the AI usage box in the pull request template (`## AI 도구 사용 고지 / AI Assistance Disclosure`) and name the tool/model used.
   - **Recommended (commit-level supplementary record)**: You may additionally include an `Assisted-by:` trailer in the relevant commit message(s) alongside the PR template disclosure:
     ```text
     Assisted-by: Tool or Model Name
     ```
2. **When no AI tools were used (human-only contribution)**:
   - **Required (PR template)**: Explicitly check the "No AI tools were used" checkbox in the pull request template.

## Human Responsibility & Guard Integrity

- Contributors remain fully responsible for every line submitted under their account.
- You must read, test, understand, and be able to explain every change during code review.
- Do **not** submit unverified AI-generated patches, speculative workarounds, or edits that disable, weaken, or add unauthorized exceptions to static, architecture, stateless, or UI guard tests.

## Pixel Art, Audio, and Lore Restrictions

- Do **not** submit unapproved AI-generated pixel art, sprites, illustrations, music, sound effects, or worldbuilding lore / in-game player-facing narrative copy.
- All visual, audio, and narrative assets must follow the repository's established creative pipeline and receive explicit maintainer approval.

## 3-Tier Agent Rule Priority Contract

When contributors use coding agents or automated assistants in this repository, instructions follow a strict 3-tier precedence hierarchy:

1. **Tier 1 (Repository Mandatory Contracts, Highest Priority)**:
   - Root policies (`CONTRIBUTING.md`, `AI_POLICY.md`, `SECURITY.md`, `AGENTS.md`), repository principles (`docs/principles/*`), domain specifications (`docs/specs/*`), GitHub policies & workflows (`.github/*`), Git hooks (`.githooks/*`), automated guard tests, and CI verification gates.
2. **Tier 2 (Repository Workflows & Built-in Agent Definitions)**:
   - Repository workflows (`docs/workflows/*`), built-in skills (`.agents/skills/*`), and built-in agent definitions (`.agents/agents/*`).
3. **Tier 3 (Personal Agent Constitutions & Local Preferences)**:
   - Contributor personal agent constitutions, global user instructions, and local IDE/agent runtime preferences.

### Three Precedence Principles

1. **Artifact Repository First (산출물 저장소 최우선)**: Whenever a Tier 3 personal preference conflicts with Tier 1 or Tier 2 repository contracts, the repository's contract wins unconditionally.
2. **One-Way Safety Strengthening (단방향 안전 강화)**: Lower tiers may add stricter local checks, but may never relax, bypass, or override safety, boundary, disclosure, or verification requirements defined in higher tiers.
3. **Execution Engine Separation (실행 엔진 분리)**: Repository contracts define tool-neutral invariants and verification requirements (*what* must hold); specific agent harnesses, models, and editors remain interchangeable execution engines (*how* work is carried out).

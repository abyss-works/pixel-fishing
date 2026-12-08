# UI Design & Verification Workflow

Standard workflow for designing, reviewing, implementing, and guarding UI screens in `pixel-fishing`.

## 1. Design Authority

- Visual tokens, pixel bevels, color palette, and elevation depth: `docs/principles/DESIGN.md`
- Layout structure, information hierarchy, interaction states, and copy constraints: `docs/principles/UI-UX.md`
- Voice, terminology, and punctuation rules: `docs/principles/LORE.md`
- Pixel sprite grid and binary-alpha rules: `docs/principles/SPRITES.md`

When generic web design defaults conflict with `DESIGN.md` or `UI-UX.md`, the repository principles take precedence.

## 2. Local HTML Mockup Review (`.local/mockups/`)

Before implementing structural screen changes (new modals, layout shifts, moving/adding buttons, collapsing information into tooltips), create a standalone local HTML mockup under `.local/mockups/` (gitignored):

- Use the naming pattern `yyyy-mm-dd-HHMM-<kind>-<slug>.html` (`mockup`, `review`, `design`, `bundle`).
- Include three clearly separated zones:
  1. **Decision summary**: Options, trade-offs, and key questions.
  2. **Interactive preview**: Real game CSS tokens, pixel bevels, state switches, PC/mobile (`360px`) viewport toggle, and `location.hash` deep-linking.
  3. **Collapsed self-review (`<details>`)**: Element audit table, contrast checks, and implementation notes.
- Test worst-case mixed data in mockups: high-digit gold values (`8-9` digits with bonus strikethrough), maximum bag counts, tallest and widest sprites mixed with currency chips and fallback icons on the same row, and `360px` wrapping with `0px` sibling row-height drift.
- Never place internal code identifiers, file paths, or forbidden punctuation (`·`, `—`, `–`) in visible mockup text.

Run automated mockup checks until zero violations remain:

```bash
pnpm run mockup:check
# or target a specific file:
node tools/check-html-mockup.mjs .local/mockups/<file>.html
```

## 3. Shared UI Primitives & Static Guard Checks

Screens under `src/presentation/views/` and `src/presentation/layouts/` must compose shared primitives from `src/presentation/ui/`:

- Do not use raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<label>`, `<table>`, or `<h1>`-`<h6>` directly in screens.
- Do not use `window.alert`, `window.confirm`, or `window.prompt`; use the shared dialog system.
- Do not add direct `overflow-auto`/`overflow-scroll` styles in screens; use shared scroll containers.
- Use `12x12` inline pixel SVG icons (`PixelIcon`) instead of Unicode emojis or symbols.
- Never include `·`, `—`, or `–` in player-facing UI copy.

Run fast UI static checks, fixture layout verification, and UI guard unit tests:

```bash
pnpm run guard:ui
pnpm run layout:check:fixture
pnpm exec vitest run src/presentation/ui/uiGuard.test.ts src/presentation/ui/guestLockGuard.test.ts src/presentation/ui/motionGuard.test.ts
```

## 4. Visual Verification Checklist

Before requesting review on UI changes:

- [ ] `pnpm run mockup:check` passed with 0 violations (when a local mockup was authored).
- [ ] `pnpm run guard:ui` passed with 0 errors.
- [ ] `pnpm run layout:check:fixture` passed without overflow or horizontal scroll.
- [ ] `uiGuard.test.ts`, `guestLockGuard.test.ts`, and `motionGuard.test.ts` pass without weakening allowlists.
- [ ] Screen verified across empty, loading, populated, locked, max-level, and high-digit/mobile (`360px`) states with zero console errors and zero unexpected `4xx`/`5xx` responses.

# AI Assistance Policy

This policy applies to all contributors (maintainers and pre-approved external contributors) submitting code, tests, documentation, or assets to `pixel-fishing`.

## Mandatory Disclosure

If you used an AI coding assistant or LLM to generate, edit, or refactor any part of a pull request, you **must** disclose it by doing at least one of the following:

1. Checking the AI assistance disclosure box in `.github/PULL_REQUEST_TEMPLATE.md` and naming the tool/model used, **or**
2. Adding an `Assisted-by:` trailer to the relevant commit message(s), for example:
   ```text
   Assisted-by: <Tool or Model Name>
   ```

## Human Responsibility & Comprehension

- Every contributor is fully responsible for all code submitted under their account.
- You must read, test, understand, and be able to explain every line of code in your pull request during review.
- Do not submit unverified AI-generated patches, speculative workarounds, or changes that weaken existing guard tests.

## Art, Sprite, and Audio Assets

- Do **not** submit unapproved AI-generated pixel art, sprites, illustrations, music, or sound effects.
- All visual and audio assets must follow the project's established asset pipeline and explicit maintainer approval.

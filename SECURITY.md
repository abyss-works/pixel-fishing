# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities, exploit paths, or suspected anti-cheat bypasses through public GitHub issues, discussions, or pull requests.

Instead, use **GitHub Private Vulnerability Reporting** (Security Advisories):

1. Open the repository's **Security** tab on GitHub.
2. Select **Advisories** -> **Report a vulnerability**.
3. Include a clear description of the issue, affected component, and minimal reproduction steps.

## Response Expectations

- The maintainer will review private reports as promptly as possible.
- Please allow reasonable time for investigation and remediation before any public disclosure.
- Out-of-scope social engineering, denial-of-service against live infrastructure, or testing against other players' accounts is prohibited.

## Public Boundary Rules (Contributors & Maintainers)

Because `pixel-fishing` is a public repository, never include any of the following in source code, comments, documentation, commit messages, pull request descriptions, or public issues:

- **Exploit reproduction details**: step-by-step exploit procedures, attack payloads, or vulnerability proof-of-concept scripts.
- **Anti-cheat internals**: detection formulas, scoring thresholds, bypass analysis, or server-side anomaly heuristics.
- **Internal infrastructure weaknesses**: private cluster topology details, internal hostnames, or unhardened operational endpoints.
- **Real user data**: player identifiers, account emails, IP addresses, session tokens, or unredacted production logs.
- **Credentials & secrets**: API tokens, private keys, signing secrets, or real database connection strings.
- **Local host paths**: workstation absolute paths or local file URIs.
- **Internal tracker references**: private issue tracker keys or internal operational notes.

Automated checks (`tools/ci/governance-check.mjs`) enforce detectable boundary patterns in local Git hooks and CI, while contributors and reviewers remain responsible for semantic boundary review.

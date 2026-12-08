# pixel-fishing

Browser-based pixel-art fishing game built with React, TypeScript, Express, PostgreSQL, and Valkey/Redis.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, TanStack Query
- **Backend**: Express 5, Node.js 22 (ESM), PostgreSQL (Drizzle ORM), Valkey/Redis, Better Auth, WebSockets
- **Testing & Linting**: Vitest, Testing Library, Testcontainers (PostgreSQL), Oxlint
- **Deployment**: Docker, Kubernetes (Kustomize), GitHub Actions

## Local Development

### Prerequisites

- Node.js 22+
- pnpm 11+
- Docker (only required for PostgreSQL integration tests via `pnpm run test:db`)

### Install & Run

```bash
pnpm install --frozen-lockfile
pnpm run setup:hooks
pnpm run dev
```

### Verification Commands

```bash
pnpm test
pnpm run lint
npx tsc -b
npx tsc -b api/tsconfig.json
pnpm run build
pnpm run build:server
pnpm run check:governance
```

To run database integration tests (requires Docker):

```bash
pnpm run test:db
```

## Repository Guides, Policies & Documentation

- [AGENTS.md](./AGENTS.md): Core architecture, stateless/UI guard invariants, 3-tier rule precedence, and contextual document router
- [CONTRIBUTING.md](./CONTRIBUTING.md): Allowlist contribution policy, branch/worktree rules, commit conventions, PR templates, and verification workflow
- [AI_POLICY.md](./AI_POLICY.md): Mandatory AI assistance disclosure, asset/lore rules, and 3-tier agent precedence contract
- [SECURITY.md](./SECURITY.md): Private vulnerability reporting and public boundary rules
- Repository principles, specifications, and workflows: `docs/principles/`, `docs/specs/`, `docs/workflows/`

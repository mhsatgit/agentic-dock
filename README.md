# AgenticDock (`@agentic-web/dock`)

AgenticDock is an open-source, framework-agnostic browser runtime and Lit 3 Web Component library (`@agentic-web/dock`) designed for **Open Agentic Web MVP Profile 0.3** websites.

> **Current Status:** Active early development. The repository includes the `pnpm` monorepo workspace, Vitest test suite, `@agentic-web/dock` manifest/links/parser/validation core modules (`loadManifest`, `resolveNetwork`, `LinksResolver`, `parseJson`, `parseHocon`, `NeuroSanLinter`, `NetworkValidator`, `loadAndValidateNetwork`), minimal starter applications (`apps/showcase` and `apps/peer-site`), and architecture/protocol documentation. The execution engine, `sly_data` runtime firewall, inference routers, MCP/WebMCP integrations, CRUSE UI renderer, and Web Components are not yet implemented.

---

## Overview

Open Agentic Web sites publish declarative agent networks (`agent-manifest.json`, `*.network.json`, `links.json`) meant to execute directly in a visitor's browser without requiring a central agent server. AgenticDock provides a reusable TypeScript package (`@agentic-web/dock`) designed to power browser-native multi-agent execution, strict protocol validation, pluggable inference, privacy isolation, origin consent, capabilities, and UI integration.

---

## What Is Currently Implemented

- **Monorepo Workspace:** `pnpm` workspace linking `@agentic-web/dock`, `@agentic-web/showcase`, and `@agentic-web/peer-site`, built with TypeScript 5 (`strict: true`), Vite 7, ESLint (`no-eval`, `no-implied-eval`, `no-new-func`, `no-script-url`, `no-explicit-any`), and Vitest + V8 coverage.
- **Manifest & Site-Base Resolution (`packages/dock/src/core/manifest/`):**
  - `ManifestLoader` / `loadManifest()` — Bounded `fetch` with `AbortSignal`, timeout, response size caps, same-origin redirect guards, URL scheme safety, `1..20` network rules, duplicate checking, and subpath site-base URL resolution.
  - `resolveNetwork()` — Exact case-sensitive network lookup without silent fallback to `networks[0]`.
- **Symbolic Peer Links Resolution (`packages/dock/src/core/links/`):**
  - `LinksResolver` / `loadLinks()` — Validates `links.json` (`version: 1`), enforces precedence (`override > published > inline > unresolved`), exposes `StorageAdapter` (`BrowserStorageAdapter`, `InMemoryStorageAdapter`) keyed via `nsdeploy-link-v1::<base>::<networkName>::<reference>`, and validates peer target URLs offline.
- **Safe Data Parsers (`packages/dock/src/core/parser/`):**
  - `parseJson()` and restricted CSP-safe `parseHocon()` with depth, byte, array, and object limits, prototype-pollution guards, accurate line/column diagnostics, and explicit rejection of `include`, `${...}`, `${?...}`, `+=`, and concatenation.
- **Schema & Network Validation (`packages/dock/src/core/validation/` & `pipeline.ts`):**
  - `resolveCommondefs()` — Safe `replacement_values` / `replacement_strings` expansion with cycle and depth bounds.
  - `NeuroSanLinter` — Strict JSON Schema subset validator for `function.parameters`, `sly_data_schema`, and `sly_data_output_schema`.
  - `NetworkValidator` — Tool classification (`llm_agent`, `coded_tool`, `toolbox`), `front_man` checks, reference & cycle checks, `allow.* .sly_data` checks, and data-only purity verification.
  - `loadAndValidateNetwork()` — Complete manifest-to-validated-network pipeline.
- **Starter Applications:**
  - `apps/showcase` (`@agentic-web/showcase`) — Showcase host verifying `@agentic-web/dock` workspace integration (`http://127.0.0.1:5173`).
  - `apps/peer-site` (`@agentic-web/peer-site`) — Independent CORS-enabled Vite app with zero dependency on `@agentic-web/dock` (`http://localhost:5174`).
- **Specification & Architecture Docs (`docs/`):**
  - [System Architecture](docs/architecture/system-architecture.md)
  - [Protocol Schemas (MVP 0.3 & Neuro SAN)](docs/architecture/protocol-schemas.md)
  - [Restricted HOCON Subset](docs/architecture/hocon-subset.md)
  - [Reference Audit](docs/day-01-reference-audit.md)

---

## Workspace Structure

```text
agentic-dock/
├── packages/
│   └── dock/               # @agentic-web/dock library package (core, ESM + .d.ts, Vitest tests)
├── apps/
│   ├── showcase/           # Showcase host app (consumes @agentic-web/dock)
│   └── peer-site/          # Independent cross-origin peer app
├── docs/
│   ├── architecture/       # System architecture, HOCON subset & MVP 0.3 schema specifications
│   ├── day-01-initial-audit.md
│   ├── day-01-reference-audit.md
│   └── DEVELOPMENT_LOG.md
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.json
├── eslint.config.js
├── LICENSE
└── README.md
```

---

## Technology Stack

- **Package Manager:** pnpm (`>= 10.0.0`)
- **Runtime:** Node.js (`>= 22.12.0`)
- **Language:** TypeScript `5.9.3` (`strict: true`)
- **Bundler:** Vite `7.3.8` + `vite-plugin-dts`
- **Testing:** Vitest `5.1.2` + `@vitest/coverage-v8`
- **Web Components:** Lit `3.3.3`
- **Linting:** ESLint `10.17.0` + `typescript-eslint`

---

## Getting Started

### Installation

```bash
pnpm install
```

### Workspace Commands

| Command | Description |
|---|---|
| `pnpm dev` | Starts `@agentic-web/showcase` (`http://127.0.0.1:5173`) and `@agentic-web/peer-site` (`http://localhost:5174`) |
| `pnpm build` | Builds `@agentic-web/dock` (`dist/agentic-dock.js`, `dist/agentic-dock.d.ts`) and both apps |
| `pnpm test` | Runs the Vitest unit, integration, and security test suite |
| `pnpm test:watch` | Runs Vitest in interactive watch mode for `@agentic-web/dock` |
| `pnpm test:coverage` | Runs Vitest with V8 coverage reporting |
| `pnpm typecheck` | Runs strict TypeScript checks across all workspace projects |
| `pnpm lint` | Runs ESLint across the workspace |

---

## License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 Mohamed Hashin.

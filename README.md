# AgenticDock (`@agentic-web/dock`)

AgenticDock is an open-source, framework-agnostic browser runtime and Lit 3 Web Component library (`@agentic-web/dock`) designed for **Open Agentic Web MVP Profile 0.3** websites.

> **Current Status:** Early foundation. The repository currently provides the `pnpm` monorepo workspace, strict TypeScript/ESLint/Vite build configuration, `@agentic-web/dock` library package setup, minimal starter applications (`apps/showcase` and `apps/peer-site`), and architecture/protocol documentation. The runtime engine, schema linter, inference routers, MCP/WebMCP integrations, CRUSE UI renderer, and Web Components are under active development and not yet implemented.

---

## Overview

Open Agentic Web sites publish declarative agent networks (`agent-manifest.json`, `*.network.json`, `links.json`) meant to execute directly in a visitor's browser without requiring a central agent server. AgenticDock aims to provide a reusable package and drop-in components (`<agentic-dock>`, `<agentic-slot>`) that handle protocol validation, multi-agent execution, pluggable inference (Mozilla Otari, OpenAI-compatible BYOK, browser WebGPU), `sly_data` isolation, origin-scoped user consent, MCP/WebMCP capabilities, CRUSE generative UI, and observability.

---

## What Is Currently Implemented

- **Monorepo Workspace:** `pnpm` workspace linking `@agentic-web/dock`, `@agentic-web/showcase`, and `@agentic-web/peer-site`.
- **Reusable Package Shell (`packages/dock`):** `@agentic-web/dock` configured for ESM output (`dist/agentic-dock.js`), bundled TypeScript declarations (`dist/agentic-dock.d.ts`), strict TypeScript 5, ESLint CSP security rules (`no-eval`, `no-implied-eval`, `no-new-func`), and Lit 3 compatibility. Currently exposes package foundation metadata (`getDockFoundationInfo()`).
- **Starter Applications:**
  - `apps/showcase` (`@agentic-web/showcase`) — Minimal development host verifying `@agentic-web/dock` workspace resolution (`http://127.0.0.1:5173`).
  - `apps/peer-site` (`@agentic-web/peer-site`) — Independent CORS-enabled Vite application with zero runtime dependency on `@agentic-web/dock` (`http://localhost:5174`), reserved for cross-origin peer composition.
- **Specification & Architecture Docs (`docs/`):**
  - [System Architecture](docs/architecture/system-architecture.md)
  - [Protocol Schemas (MVP 0.3 & Neuro SAN)](docs/architecture/protocol-schemas.md)
  - [Reference Audit](docs/day-01-reference-audit.md)

---

## Workspace Structure

```text
agentic-dock/
├── packages/
│   └── dock/               # @agentic-web/dock library package (ESM + .d.ts + Lit 3)
├── apps/
│   ├── showcase/           # Showcase host app (consumes @agentic-web/dock)
│   └── peer-site/          # Independent cross-origin peer app
├── docs/
│   ├── architecture/       # System architecture & MVP 0.3 schema specifications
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
| `pnpm typecheck` | Runs strict TypeScript checks across all workspace projects |
| `pnpm lint` | Runs ESLint across the workspace |
| `pnpm test` | Reports test status (unit tests not yet implemented) |

---

## License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 Mohamed Hashin.

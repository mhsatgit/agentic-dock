# AgenticDock — System Architecture

**Version:** Day 1 Architecture Baseline  
**Package Identity:** `@agentic-web/dock`  
**Target Specification:** Open Agentic Web MVP Profile 0.3

---

## 1. Architectural Vision & Design Principles

AgenticDock is a reusable, framework-agnostic, browser-native multi-agent runtime and Web Component system (`<agentic-dock>`, `<agentic-slot>`). Its architecture isolates the core protocol runtime cleanly from showcase websites so any developer can drop `@agentic-web/dock` into an ordinary static or dynamic web application without duplicating runtime logic.

Core architectural invariants:
1. **Strict Package Independence:** `packages/dock` (`@agentic-web/dock`) MUST NEVER import from or depend on `apps/showcase` or `apps/peer-site`.
2. **Strict Content Security Policy (No `unsafe-eval`):** Zero use of `eval()`, `new Function()`, string-based `setTimeout`/`setInterval`, or dynamic execution of untrusted network instructions. Future coded-tool execution will run inside an isolated Web Worker enforcing `default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`.
3. **Browser-First Trust Boundaries:** Peer networks execute locally in the caller's browser via fetch-and-run-locally (`§3.2`), inheriting the caller's active inference router and never receiving BYOK credentials (`§4`) or unfiltered `sly_data` (`§5`).
4. **Open Shadow DOM Conformance:** Web Components use Lit 3 with `mode: "open"` shadow roots and optional `data-agent-check` attributes so automated conformance harnesses (`conformance/check_site.mjs`) can inspect and drive the UI reliably.

---

## 2. Intended Repository Structure

```text
agentic-dock/
│
├── packages/
│   └── dock/                      # Reusable @agentic-web/dock library & Web Components
│       ├── src/
│       │   ├── core/              # [Day 2–6] Manifest, links, linter, engine, sly_data, consent, providers, MCP, WebMCP
│       │   ├── ui/                # [Day 7] Lit 3 <agentic-dock>, <agentic-slot>, CRUSE renderer, Trust X-Ray
│       │   └── index.ts           # Public ESM package entrypoint
│       ├── tests/                 # [Day 2+] Unit & integration tests for @agentic-web/dock
│       ├── package.json
│       ├── tsconfig.json
│       └── vite.config.ts
│
├── apps/
│   ├── showcase/                  # AgenticDock Studio (primary developer showcase; consumes @agentic-web/dock)
│   │   ├── public/                # [Day 8] Showcase manifest, network JSON, links.json
│   │   ├── functions/             # [Future] Optional edge proxy for non-CORS BYOK forwarding
│   │   └── src/
│   │
│   └── peer-site/                 # TemplateCraft Peer (independent cross-origin site; NO dependency on @agentic-web/dock)
│       ├── public/                # [Day 8] CORS-enabled agent-manifest.json, *.network.json, links.json, action bridge
│       ├── functions/             # [Future] Optional peer endpoints
│       └── src/
│
├── tests/
│   ├── conformance/               # [Day 8] MVP 0.3 interoperability & conformance verification
│   └── e2e/                       # [Day 8] Two-origin browser E2E tests
│
├── docs/
│   ├── architecture/
│   │   ├── protocol-schemas.md
│   │   └── system-architecture.md
│   ├── day-01-initial-audit.md
│   ├── day-01-reference-audit.md
│   └── DEVELOPMENT_LOG.md
│
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.json
├── eslint.config.js
├── .gitignore
├── LICENSE
└── README.md
```

> **Day 1 Foundation Note:** On Day 1, only the baseline configuration files, minimal entrypoints, and documentation exist. Feature directories (`src/core/`, `src/ui/`, `functions/`, `tests/conformance/`, `tests/e2e/`) are deferred until their corresponding implementation days to avoid empty placeholder sprawl.

---

## 3. Package & Application Boundaries

| Workspace | Package Name | Responsibilities | Allowed Dependencies | Forbidden Dependencies |
|---|---|---|---|---|
| `packages/dock` | `@agentic-web/dock` | Portable MVP 0.3 runtime (manifest/link resolution, Neuro SAN linter, multi-agent loop, `sly_data` firewall, consent manager, Otari/BYOK/WebGPU inference routers, MCP/WebMCP clients, CRUSE renderer, `<agentic-dock>` & `<agentic-slot>` Lit 3 components, Trust X-Ray trace bus) | `lit` (`^3.3.3`) + browser Web APIs (`fetch`, `WebCrypto`, `MessageChannel`, `Worker`, optional WebGPU/WebMCP) | `apps/showcase`, `apps/peer-site`, Node-only runtime APIs, server secrets |
| `apps/showcase` | `@agentic-web/showcase` | **AgenticDock Studio:** Developer playground, interactive demo site, Trust X-Ray inspector UI, BYOK/Otari/WebGPU configuration UI | `@agentic-web/dock` (`workspace:*`) | Duplicating runtime execution logic; direct imports from `apps/peer-site` |
| `apps/peer-site` | `@agentic-web/peer-site` | **TemplateCraft Peer:** Independent cross-origin agentic website hosting declarative MVP 0.3 public files (`agent-manifest.json`, `*.network.json`, `links.json`) and optional `nsdeploy-actions-v1` bridge | Standard frontend tooling (Vite / TypeScript) | `@agentic-web/dock` (must remain independently authored/served to prove true cross-origin interoperability), `apps/showcase` |
| `tests/*` | *(workspace root / test suites)* | Cross-origin E2E and MVP 0.3 conformance tests | Dev/test harnesses & workspace outputs | Production bundle coupling |

---

## 4. Cross-Origin Runtime & Security Architecture

```mermaid
flowchart TB
    subgraph CallerOrigin["Caller Origin (e.g. AgenticDock Studio :5173)"]
        HostPage["Host Web Application"]
        subgraph DockPkg["@agentic-web/dock (Browser Runtime + Lit 3 UI)"]
            DockUI["<agentic-dock> / <agentic-slot> / CRUSE Renderer"]
            XRay["Trust X-Ray TraceBus (sly_data Redacted)"]
            CoreEngine["Execution Engine + DeadlineClock + Budgets"]
            Linter["Manifest, Links & Neuro SAN Linter"]
            SlyFirewall["sly_data Boundary Firewall (Deny-by-Default)"]
            ConsentMgr["OriginConsentManager (Per-Origin Session Gate)"]
            Router["Pluggable Inference Router (BYOK Isolated)"]
        end
        LocalActions["Same-Origin Site Actions & WebMCP"]
    end

    subgraph Inference["Inference Targets (Caller-Selected Only)"]
        Otari["Mozilla Otari (US/EU)"]
        BYOK["OpenAI-Compatible BYOK"]
        WebGPU["Zero-Key Browser WebGPU"]
    end

    subgraph PeerOrigin["Independent Peer Origin (e.g. TemplateCraft Peer :5174)"]
        PeerFiles["CORS Public Files: agent-manifest.json, *.network.json, links.json"]
        PeerBridge["nsdeploy-actions-v1 Bridge (iframe read / popup write)"]
    end

    subgraph McpOrigin["External MCP Origin"]
        McpServer["Hosted MCP Server (JSON-RPC 2.0 / SSE)"]
    end

    HostPage --> DockUI
    DockUI --> CoreEngine
    CoreEngine --> XRay
    CoreEngine --> Linter
    CoreEngine --> SlyFirewall
    CoreEngine --> ConsentMgr
    CoreEngine --> LocalActions
    CoreEngine --> Router

    Router -->|"User Key Sent ONLY to Active Router"| Otari
    Router -->|"User Key Sent ONLY to Active Router"| BYOK
    Router -->|"Local Zero-Key Inference"| WebGPU

    ConsentMgr -->|"1. User Approval -> 2. Public CORS GET (No BYOK Key)"| PeerFiles
    SlyFirewall -->|"Filtered allow.to_downstream / from_downstream"| CoreEngine
    CoreEngine -->|"MessageChannel (origin-checked)"| PeerBridge
    ConsentMgr -->|"Discover & Call Consent -> JSON-RPC"| McpServer
```

---

## 5. Module Layout Inside `packages/dock`

### Currently Implemented (`src/core/` & `tests/`)

- **`src/core/diagnostics.ts`** — Unified structured `DockDiagnostic` (`severity`, `code`, `message`, `path`, optional `line`/`column`/`suggestion`) and `ValidationResult` helpers.
- **`src/core/shared/`** — Zero-dependency browser-safe infrastructure:
  - `safe-object.ts` — Prototype-pollution guards (`__proto__`, `constructor`, `prototype`), `isPlainObject`, `safeDefineProperty`, `deepCloneSafe`, and depth-bounded `safeDeepMerge`.
  - `url-utils.ts` — Safe HTTP(S) / loopback HTTP validation, credential stripping, subpath site-base derivation (`deriveSiteBase`), and reference leading-slash resource resolution (`resolveResourceUrl`) with traversal protection.
  - `safe-fetch.ts` — Bounded `fetch` wrapper enforcing `AbortSignal`, timeout timers, streaming `maxBytes` caps, and default `same-origin` redirect checks.
- **`src/core/manifest/`** (`manifest-types.ts`, `manifest-loader.ts`) — Fetches, parses, and validates `agent-manifest.json` (1..20 networks, unique identifiers, safe `hocon` URL resolution, optional fields preserved cleanly) plus exact case-sensitive `resolveNetwork` without implicit fallback to `networks[0]`.
- **`src/core/links/`** (`links-types.ts`, `links-resolver.ts`) — Loads and validates `links.json` (`version: 1`), injects pluggable `StorageAdapter` (`BrowserStorageAdapter` and deterministic `InMemoryStorageAdapter`) scoped via `nsdeploy-link-v1::<base>::<networkName>::<reference>`, applies override -> published -> inline -> unresolved precedence, and validates peer URL targets offline without making network calls.
- **`src/core/parser/`** (`json-parser.ts`, `hocon-parser.ts`) — Safe CSP-compliant JSON parser (with deterministic line/column error localization fallback) and restricted HOCON subset parser (documented in [hocon-subset.md](hocon-subset.md)), enforcing byte, depth, array, and object key limits while rejecting `include`, `${...}`, `${?...}`, `+=`, and concatenation.
- **`src/core/validation/`** (`validation-types.ts`, `commondefs.ts`, `neuro-san-linter.ts`, `network-validator.ts`) — Cleanly separated schema vs network validation:
  - `commondefs.ts` resolves `replacement_values` and `replacement_strings` with cycle detection, missing-definition checks, and substitution depth bounds.
  - `NeuroSanLinter` validates `function.parameters`, `sly_data_schema`, and `sly_data_output_schema` across supported Neuro SAN types, recursive objects/arrays, `required` consistency, forbidden `parameters` nesting, reserved Pydantic field names, and unsupported composite keywords.
  - `NetworkValidator` validates root structure, tool classification (`llm_agent`, `coded_tool`, `toolbox`), `front_man` binding, local/external/`action:`/`mcp:` references, delegation cycles, data-only purity, and `allow.* .sly_data` privacy configurations (with legacy `allow.sly_data` fallback).
- **`src/core/pipeline.ts`** — High-level `loadAndValidateNetwork()` orchestrating manifest load -> network selection -> optional links load -> network fetch -> JSON/HOCON parse -> `commondefs` -> `NetworkValidator` + `NeuroSanLinter`.
- **`packages/dock/vitest.config.ts` & `packages/dock/tests/`** — Vitest unit, integration, and security test suite covering all core loaders, parsers, validators, and end-to-end pipeline flows.

### Upcoming Runtime & UI Modules

- **`src/core/engine/`** — Multi-agent execution loop, `DeadlineClock`, budget tracking (`maxDepth`, `maxRemoteCalls`, `maxCallsPerPeer`, `maxAgentCalls`), parallel tool dispatch.
- **`src/core/security/`** — `sly_data` boundary firewall, `OriginConsentManager`, BYOK origin guard, SRI/CSP sandbox worker controller.
- **`src/core/inference/`** — Unified `LlmProvider` interface with Otari (US/EU), OpenAI-compatible BYOK, and WebGPU adapters.
- **`src/core/capabilities/`** — MCP (`2025-06-18`) client, WebMCP adapter, Site Action registry, `nsdeploy-actions-v1` bridge client/host.
- **`src/core/trace/`** — Structured `TraceBus` events powering Trust X-Ray (`model_call`, `remote_fetch`, `remote_call`, `consent`, `sly_data_accepted`, `composition_limit`, `action_receipts`).
- **`src/ui/`** (Lit 3 Web Components + safe CRUSE DOM/SVG renderer):
  - `cruse/` — Safe `cruse-ui` / `render_cruse` parser, normalizer, and XSS-safe DOM/SVG renderer (`9` component kinds).
  - `components/` — `<agentic-dock>`, `<agentic-slot>`, consent dialog, action confirmation dialog, settings panel, Trust X-Ray drawer.

---

## 6. Build, Packaging & Distribution Design

- **Package Format:** Pure ESM (`"type": "module"`) bundled via Vite 7 library mode to `packages/dock/dist/agentic-dock.js` with consolidated TypeScript declarations at `packages/dock/dist/agentic-dock.d.ts`.
- **Dependency Hygiene:** Only `lit` is declared as a runtime dependency of `@agentic-web/dock` (`external` in library bundle for npm consumers, keeping bundle size minimal and avoiding duplicate Lit runtimes).
- **Two-Origin Local Development:**
  - `apps/showcase` defaults to `http://127.0.0.1:5173`.
  - `apps/peer-site` defaults to `http://localhost:5174` (distinct origin from `127.0.0.1:5173` to prevent shared loopback cookies and exercise real browser CORS & `postMessage` origin boundaries).

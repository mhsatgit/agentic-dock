# AgenticDock — Development Log

## Day 1 — Reference Audit, Architecture Validation & Monorepo Bootstrap

**Date:** 2026-12-23  
**Branch:** `main` (starting from `b06f15f Initial commit`)

---

### 1. Completed Tasks

1. **Initial Repository Inspection (`docs/day-01-initial-audit.md`):**
   - Verified baseline files (`LICENSE`, 2-line `README.md`), clean working tree on `main`, and installed toolchain (`Node v24.19.0`, `pnpm 11.25.0`, `npm 11.19.0`).
2. **Official Reference Audit (`docs/day-01-reference-audit.md`):**
   - Shallow-cloned `cognizant-ai-labs/agentic-web`, `cognizant-ai-lab/nsdeploy`, and `cognizant-ai-lab/neuro-san` into `%TEMP%\agentic-dock-ref` outside the workspace.
   - Inspected `worldwide_agentic_web_mvp_spec.md`, Stage 1 conformance suite (`check_site.mjs`, `site_check.mjs`, `manifest_rules.mjs`, `network_rules.mjs`, `network_parser.mjs`, `page_links.mjs`, `tool_arguments.mjs`, `action_catalog.mjs`), example sites (`guesthouse_agentified`, `harbor_tours_agentified`, `marrow_point_pizza_agentified`, `tests/linking/fixtures/caller_site`), `nsdeploy` runtimes (`engine.js`, `runner.js`, `ts-package/composition.js`, `ts-package/engine.js`, `ts-package/agent-network.js`, `actions.js`, `action-transport.js`, `cruse.js`, `cruse-render.js`, `sandbox.js`, `sandbox-worker.js`, `byok.js`, `mcp.js`, `llm.js`, `hocon.js`), and `neuro-san` parameter validators (`BaseModelDictionaryConverter`, `ParametersSchemaNetworkValidator`, `SemanticParametersNetworkValidator`).
3. **Protocol Schema Documentation (`docs/architecture/protocol-schemas.md`):**
   - Documented verified required, optional, illustrative, and extension fields for `agent-manifest.json`, `*.network.json`, `links.json`, and Neuro SAN schema constraints.
4. **Architecture Design (`docs/architecture/system-architecture.md`):**
   - Defined strict package boundaries (`@agentic-web/dock` isolated from `apps/showcase` and `apps/peer-site`), strict-CSP guarantees (no `unsafe-eval`), two-origin local setup, and Mermaid topology diagram.
5. **Monorepo Bootstrap:**
   - Created `pnpm-workspace.yaml`, `.gitignore`, root `package.json`, strict root `tsconfig.json`, `eslint.config.js`, `packages/dock` (`@agentic-web/dock`), `apps/showcase` (`@agentic-web/showcase`), and `apps/peer-site` (`@agentic-web/peer-site`).
6. **Integration & Build Verification:**
   - Verified `pnpm install`, `pnpm ls -r --depth 0`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test`, and HTTP 200 startup of both Vite dev servers.
7. **Project Documentation:**
   - Updated root `README.md` and recorded Day 1 log in `docs/DEVELOPMENT_LOG.md`.

---

### 2. Architectural Decisions

- **Pure TypeScript Browser Core (No LangChain Bundle):** Audited both `nsdeploy/runtime/engine.js` + `runner.js` and `nsdeploy/runtime/ts-package/engine.js` (`@cognizant-ai-lab/neuro-san`). Chose a clean, pure TypeScript MVP 0.3 core in `@agentic-web/dock` to minimize bundle weight, keep runtime dependencies limited to `lit`, and guarantee strict CSP compliance without `unsafe-eval`.
- **Separate Neuro SAN vs. Site Action Validators:** `neuro-san` validates `function.parameters` using its `type: object + properties` converter (ignoring `additionalProperties`, `format`, `min/max`), whereas `ActionRegistry` (`actions.js`) strictly rejects unknown JSON Schema keywords and enforces `additionalProperties !== true` and depth `<= 8`. Day 2 will implement both as distinct, purpose-built validators.
- **Open Shadow DOM (`mode: "open"`):** Lit 3 default open shadow roots ensure compatibility with `agentic-web` Stage 1 conformance DOM discovery (`how_it_works.md:88-91`) alongside `data-agent-check` attributes.
- **Distinct Loopback Origins for Two-Origin Testing:** `apps/showcase` serves on `http://127.0.0.1:5173` while `apps/peer-site` serves on `http://localhost:5174` with `cors: true`, avoiding shared loopback host cookies and exercising real CORS and `postMessage` origin checks.
- **Pre-Build Typechecking + Post-Build Packaging Verification:** `packages/dock/package.json` `exports` points directly to `./dist/agentic-dock.js` and `./dist/agentic-dock.d.ts` so `pnpm build` validates the real distributable artifact, while `apps/showcase/tsconfig.json` (`paths`) and `apps/showcase/vite.config.ts` (serve-mode alias) let `pnpm typecheck` and `pnpm dev` work prior to building.

---

### 3. Dependency Choices

| Package | Version | Scope | Rationale |
|---|---|---|---|
| `lit` | `3.3.3` | `packages/dock` `dependencies` | Only runtime dependency; provides lightweight, open-shadow-root Web Components |
| `typescript` | `5.9.3` | Root & workspace `devDependencies` | Latest TypeScript 5 release; avoids npm `latest` (`7.1.2`) and satisfies `typescript-eslint` (`>=4.8.4 <6.1.0`) |
| `vite` | `7.3.8` | Root & workspace `devDependencies` | Rollup-based stable bundler (matches `nsdeploy/runtime-build`) and compatible with `vite-plugin-dts` (`rollup >= 3`) |
| `vite-plugin-dts` | `4.5.4` | `packages/dock` `devDependencies` | Rolls up declarations cleanly into `dist/agentic-dock.d.ts` alongside `dist/agentic-dock.js` |
| `eslint` | `10.17.0` | Root `devDependencies` | Modern flat-config linter |
| `@eslint/js` | `10.0.1` | Root `devDependencies` | Standard ESLint recommended JS rules |
| `typescript-eslint` | `8.77.0` | Root `devDependencies` | Type-checked TypeScript linting (`recommendedTypeChecked` via `projectService`) |
| `globals` | `17.15.1` | Root `devDependencies` | Browser, ES2022, and Node globals for flat config |
| `@types/node` | `24.19.5` | Root, `dock`, `showcase` `devDependencies` | Matches Node `v24.19.0` for `vite.config.ts` and root config files (isolated from browser `src/` via `tsconfig.node.json` in `showcase`) |

*Note:* `pnpm-workspace.yaml` sets `allowBuilds: { esbuild: true }` (pnpm 11 syntax) so `esbuild@0.28.2` runs its postinstall binary check cleanly.

---

### 4. Executed Commands & Verification Results

| Check | Command | Result |
|---|---|---|
| Dependency install | `pnpm install` | Passed (18 direct/workspace packages resolved; `pnpm-lock.yaml` generated) |
| Workspace resolution | `pnpm ls -r --depth 0` | Passed (4 workspace projects recognized; `@agentic-web/showcase` links `@agentic-web/dock`; `@agentic-web/peer-site` independent) |
| Typecheck | `pnpm typecheck` | Passed (`tsc` strict mode across `@agentic-web/dock`, `@agentic-web/showcase`, `@agentic-web/peer-site`) |
| Lint | `pnpm lint` | Passed (`eslint .` — 0 errors, 0 warnings) |
| Production build | `pnpm build` | Passed (`dist/agentic-dock.js` 407 B, `dist/agentic-dock.d.ts` 1,051 B, `apps/showcase/dist`, `apps/peer-site/dist`) |
| Test script | `pnpm test` | Exited 0 reporting: `No unit tests implemented yet (Day 1 monorepo foundation).` |
| Showcase dev startup | `apps/showcase` Vite probe (`http://127.0.0.1:5173`) | Passed (ready in 585 ms; HTTP 200 on `/` and `/src/main.ts`) |
| Peer dev startup | `apps/peer-site` Vite probe (`http://localhost:5174`) | Passed (ready in 547 ms; HTTP 200 on `/` and `/src/main.ts` with `Access-Control-Allow-Origin: *`) |
| CSP / Secrets scan | `Select-String` over all `src/*.ts` | Passed (0 `eval(`, `new Function`, or API key patterns) |

---

### 5. Known Issues & Observations

1. **Upstream Path Relocation in `nsdeploy`:** `nsdeploy/runtime/composition.js` returns 404 on upstream `HEAD`; the composition logic resides in `nsdeploy/runtime/ts-package/composition.js` and `nsdeploy/runtime/runner.js`. Documented in [day-01-reference-audit.md](day-01-reference-audit.md).
2. **`vite-plugin-dts` Internal Analyzer Version:** During `vite build`, `vite-plugin-dts@4.5.4` logs `Analysis will use the bundled TypeScript version 6.0.3` internally via API Extractor while workspace compilation (`tsc` and `typescript-eslint`) runs strictly on TypeScript `5.9.3`. Output `.d.ts` verified valid.
3. **Sandbox Warning on `~/.npmrc`:** Running `pnpm` inside the Windows sandbox emits a non-fatal warning `Issue while reading "C:\Users\hashi\.npmrc". EPERM` when attempting to read user-home `.npmrc`; does not affect workspace resolution or lockfile integrity.
4. **No Unit Tests Yet:** Deliberately deferred to Day 2 when runtime logic begins; `vitest` (or `node --test`) will be added in Day 2 alongside the manifest/linter test suite.

---

### 6. Deferred Tasks (Days 2–8)

- Manifest loader & `links.json` resolver (Day 2)
- HOCON subset parser & Neuro SAN schema linter (Day 2)
- Multi-agent execution loop & `sly_data` firewall (Day 3)
- Origin consent manager & cross-origin peer/action composition (Day 4)
- Otari, OpenAI-compatible BYOK, and WebGPU inference routers (Day 5)
- MCP & WebMCP integration (Day 6)
- CRUSE renderer, `<agentic-dock>`, `<agentic-slot>`, Trust X-Ray (Day 7)
- Showcase & TemplateCraft Peer full integration and Stage 1 conformance/E2E suite (Day 8)

---

### 7. Day 2 Readiness

Everything needed to implement Day 2 (`ManifestLoader`, `LinksResolver`, `HoconParser`, and `NeuroSanLinter` inside `packages/dock/src/core/`) is ready:
- Verified protocol schema contract in [protocol-schemas.md](architecture/protocol-schemas.md).
- Strict TypeScript 5, ESLint, and Vite `.d.ts` library build pipeline verified end-to-end.
- Zero runtime clutter or legacy workarounds to unwind.


---

## Day 2 — Manifest, Links, Parsing & Validation

### 1. Summary of Completed Work

- Configured Vitest + V8 coverage across the `pnpm` workspace (`vitest@5.1.2`, `@vitest/coverage-v8@5.1.2`), updating `package.json`, `packages/dock/package.json`, `packages/dock/tsconfig.json`, and creating `packages/dock/vitest.config.ts`.
- Implemented bounded browser-first shared primitives (`packages/dock/src/core/diagnostics.ts`, `shared/safe-object.ts`, `shared/url-utils.ts`, `shared/safe-fetch.ts`).
- Implemented Open Agentic Web MVP 0.3 `ManifestLoader` and exact `resolveNetwork()` (`packages/dock/src/core/manifest/`).
- Implemented `LinksResolver`, `BrowserStorageAdapter`, `InMemoryStorageAdapter`, and strict peer URL validation (`packages/dock/src/core/links/`).
- Implemented CSP-safe `parseJson()` and restricted data-only `parseHocon()` (`packages/dock/src/core/parser/`) plus grammar spec in [hocon-subset.md](architecture/hocon-subset.md).
- Implemented `resolveCommondefs()`, `NeuroSanLinter`, and `NetworkValidator` (`packages/dock/src/core/validation/`) strictly separated from Site Action validation.
- Wired public exports in `packages/dock/src/core/index.ts`, `packages/dock/src/index.ts` (preserving `getDockFoundationInfo()`), and end-to-end `loadAndValidateNetwork()` in `packages/dock/src/core/pipeline.ts`.
- Added 6 automated Vitest test suites (33 tests) covering manifest loading, links resolution, JSON/HOCON parsing, Neuro SAN linting, network validation, end-to-end pipeline flows, and security edge cases.
- Updated [system-architecture.md](architecture/system-architecture.md) and root `README.md`.

---

### 2. Modules & Public APIs Created

- **Shared (`src/core/` & `src/core/shared/`):** `createDiagnostic`, `summarizeDiagnostics`, `DockDiagnostic`, `ValidationResult`, `validateHttpUrl`, `deriveSiteBase`, `resolveResourceUrl`, `safeFetchText`, `isPlainObject`, `isUnsafeObjectKey`, `safeDefineProperty`, `deepCloneSafe`, `safeDeepMerge`.
- **Manifest (`src/core/manifest/`):** `ManifestLoader`, `loadManifest()`, `resolveNetwork()`, `DEFAULT_MAX_MANIFEST_NETWORKS` (`20`), and MVP 0.3 manifest types.
- **Links (`src/core/links/`):** `LinksResolver`, `loadLinks()`, `validatePeerTargetUrl()`, `buildLinkStorageKey()`, `StorageAdapter`, `BrowserStorageAdapter`, `InMemoryStorageAdapter`.
- **Parsers (`src/core/parser/`):** `parseJson()`, `parseHocon()` with depth/byte/container bounds and 1-based line/column diagnostics.
- **Validation (`src/core/validation/`):** `resolveCommondefs()`, `NeuroSanLinter`, `lintNeuroSanSchema()`, `lintNetworkSchemas()`, `NetworkValidator`, `validateNetwork()`.
- **Pipeline (`src/core/pipeline.ts`):** `loadAndValidateNetwork()`.

---

### 3. Dependencies Added

- Added exact devDependencies to `packages/dock/package.json` (`pnpm-lock.yaml` updated cleanly):
  - `vitest`: `5.1.2` (compatible with Vite `7.3.8`)
  - `@vitest/coverage-v8`: `5.1.2`
- Runtime dependencies of `@agentic-web/dock` remain unchanged (`lit`: `3.3.3` only; zero Node dependencies).

---

### 4. Protocol & Architecture Decisions

- **Subpath-Safe Base Resolution:** Leading `/` in `agent-manifest.json` resource paths (e.g., `/harbor_tours.network.json`) resolves relative to the manifest's `siteBaseUrl` (preserving subpath deployments) and rejects `..` traversal above the site base, matching `nsdeploy` reference behavior without silent domain-root hijacking.
- **Override Precedence in `LinksResolver`:** Enforced strict resolution order `caller localStorage override > published links.json > inline network.links > unresolved slot` without mutating the frozen published `LinksDocument`.
- **CORS & HTTP Defaults:** Loopback HTTP (`localhost`, `127.0.0.1`, `[::1]`) is permitted by default for local dual-origin testing; non-loopback `http://` URLs and cross-origin HTTP redirects are blocked by default unless explicitly opted in.
- **HOCON Parser Loop-Safety & Grammar:** Replaced regex/line-scanner ambiguity with a single-pass tokenizer tracking exact 1-based `line`/`column` locations, fixing bracket mismatch stalls (`}` closing `[`) and rejecting `include`, `${...}`, `${?...}`, `+=`, and value concatenation.
- **Commondefs & JSON Examples Compatibility:** `commondefs` placeholder matching targets pure identifier braces (`\{([A-Za-z_][A-Za-z0-9_.-]*)\}`) so literal JSON snippets embedded inside LLM prompt strings (e.g., `{"ok": true}`) do not trigger false placeholder errors.

---

### 5. Security Considerations Verified

- **Strict CSP Safety:** Zero `eval()`, `new Function()`, string timers, or script injection; enforced both by manual audit and workspace ESLint rules (`no-eval`, `no-implied-eval`, `no-new-func`, `no-script-url`).
- **Prototype Pollution Guards:** `parseJson()`, `parseHocon()`, `loadManifest()`, `loadLinks()`, `resolveCommondefs()`, and `safeDeepMerge()` reject/skip `__proto__`, `constructor`, and `prototype` keys and assign properties using `Object.defineProperty`.
- **Bounded Resources:** Enforced UTF-8 payload size caps (`maxBytes`), container depth caps (`maxDepth`), array/key caps, request `AbortSignal` support, and streaming `Response.body` cancellation on oversized downloads or disallowed redirects.
- **Browser Purity & Zero Side Effects:** Importing `@agentic-web/dock` performs zero automatic `fetch` calls and zero automatic `localStorage` access; zero `node:*` imports exist under `packages/dock/src/`.

---

### 6. Known Limitations & Deferred Work

- **Runtime Execution Not Implemented Yet:** Agent execution loops, tool invocation, `sly_data` runtime filtering, origin consent prompts, cross-origin bridges, Site Action execution, MCP/WebMCP clients, inference adapters (Otari, BYOK, WebGPU), CRUSE UI rendering, `<agentic-dock>` / `<agentic-slot>`, and Trust X-Ray remain deferred to Days 3–8.
- **Line/Column Localization Fallback Scope in `parseJson`:** When JS engines (such as V8 in Node 24) omit byte offset from JSON `SyntaxError.message`, a deterministic JSON lexical scanner locates the error line and column.
- **Coverage Gaps:** Optional error paths for `BrowserStorageAdapter` missing global `localStorage` and certain non-error warning branches remain candidates for additional branch tests in Day 3+.

---

### 7. Day 3 Readiness

Day 2 established the validated static loading foundation required by Day 3's execution engine:
- `loadAndValidateNetwork()` produces verified `ValidatedNetworkPayload` objects with resolved `commondefs`, typed tool classifications (`llm_agent`, `coded_tool`, `toolbox`), verified `front_man`, validated `function.parameters` / `sly_data_schema`, and structured `allow.* .sly_data` rules ready for the Day 3 execution loop and `sly_data` runtime firewall.

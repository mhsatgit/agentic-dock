# Day 01 — Official Reference Repository Audit

**Date:** 2026-12-23  
**Specification Target:** Open Agentic Web MVP Profile 0.3 (`18 November 2026`)  
**Audited Repositories (Cloned Outside Workspace at `%TEMP%\agentic-dock-ref`):**
- **Repository A (`agentic-web`):** `https://github.com/cognizant-ai-labs/agentic-web`
- **Repository B (`nsdeploy`):** `https://github.com/cognizant-ai-lab/nsdeploy`
- **Normative Data Model Reference (`neuro-san`):** `https://github.com/cognizant-ai-lab/neuro-san`

---

## 1. Audited Files Inventory

### 1.1 `cognizant-ai-labs/agentic-web`
| File | Role & Inspection Scope |
|---|---|
| `docs/worldwide_agentic_web_mvp_spec.md` | Normative MVP Profile 0.3 specification (lines 1–519) |
| `conformance/check_site.mjs` | Conformance CLI entrypoint and Stage 1 check coordinator (lines 1–1011) |
| `conformance/site_check.mjs` | Manifest resolution, HTTPS/CORS checks, site timeout & secret-scan orchestration |
| `conformance/manifest_rules.mjs` | Required `networks` rules, `llm_router` funding/BYOK checks, `allowed_peers` / `peer_policy` rules (lines 1–576) |
| `conformance/network_rules.mjs` | Data-only validation, front agent checks, tool classification, reachability, grounding, `sly_data` checks, reference runtime caveats (lines 1–2110) |
| `conformance/network_parser.mjs` | Sandboxed JSON-first + HOCON child-process parser with timeout/memory caps (lines 1–345) |
| `conformance/page_links.mjs` | Single-pass HTML `<link rel="agent-manifest">` and manifest discovery (lines 1–450) |
| `conformance/action_catalog.mjs` | Manifest site-action discovery & `actions.agentTools` semantics (lines 1–538) |
| `conformance/tool_arguments.mjs` | Scripted conformance tool argument synthesis from JSON Schema (lines 1–1225) |
| `conformance/how_it_works.md` | Stage 1 page-check flow, `data-agent-check` marks, key-vault substitution proxy (lines 1–420) |
| `docs/providers/otari.md`, `docs/providers/providers.md` | Otari US/EU (`otk_`, `otk_v1_eu_`), OpenAI, OpenRouter, Anthropic browser header, Ollama, LiteLLM |
| `examples/guesthouse_agentified/*` | Verified `agent-manifest.json`, `links.json`, `tidewhistle_guesthouse.network.json`, `.well-known/*`, `runtime/README.md` |
| `examples/harbor_tours_agentified/*`, `examples/marrow_point_pizza_agentified/*` | Multi-site peer composition manifests, network definitions, and `links.json` |
| `tests/linking/fixtures/caller_site/*` | Linking fixtures (`agent-manifest.json`, `links.json`, `marrow_point_visitor_desk.network.json`) |
| `skills/agentify-website/runtime/{kernel.js,runner.js,byok.js,generated/*}` | Evolved `agentic-web` browser runtime fork |
| `skills/agentify-website/scripts/build_network.mjs` & `references/{linking.md,network_design.md}` | Network authoring constraints, toolbox-agent expansion, instruction character budgets |

### 1.2 `cognizant-ai-lab/nsdeploy`
| File | Role & Inspection Scope |
|---|---|
| `nsdeploy/runtime/engine.js` | Original runtime top-level orchestration, router selection, peer resolution, action integration (lines 1–602) |
| `nsdeploy/runtime/runner.js` | Original manual & LangGraph loop, tool table builder, tool dispatch, composition limits (lines 1–549) |
| `nsdeploy/runtime/kernel.js` | Config filter chain (`commondefs`, `DEFAULT_KEYS`, name trimming), `AgentNetwork`, `sly_data` helpers (lines 1–436) |
| `nsdeploy/runtime/remote.js` | `fetchManifest`, `fetchText`, `resolveUrl`, `RemoteRegistry` cycle/depth enforcement (lines 1–61) |
| `nsdeploy/runtime/ts-package/composition.js` | Relocated composition module (see Path Finding below) — budgets, consent checks, cost estimation (lines 1–128) |
| `nsdeploy/runtime/ts-package/engine.js` | Newer `@cognizant-ai-lab/neuro-san` (`DirectAgentSession`) loop wrapper, SSE/Responses observation, steering (lines 1–1527) |
| `nsdeploy/runtime/ts-package/agent-network.js` | Adapter over `@cognizant-ai-lab/neuro-san` network utilities (`filterNetworkConfig`, `validateNetwork`, `linkSlots`) |
| `nsdeploy/runtime/ts-package/TO_REMOVE_FEATURE_SWITCH.md` | Explains transition from original runtime (`engine.js`/`runner.js`) to `ts-package/` |
| `nsdeploy/runtime/{llm.js,mcp.js,actions.js,action-transport.js,cruse.js,cruse-render.js,hocon.js,sandbox.js,sandbox-worker.js,byok.js}` | Inference, MCP JSON-RPC, Site Action validation/bridge, CRUSE protocol & safe DOM renderer, CSP sandbox worker |
| `docs/actions.md`, `docs/cruse.md` | Site Actions & CRUSE specifications |
| `nsdeploy/bundle/{manifest_builder.py,network_config_builder.py,linking_metadata.py}` | Build-time manifest, network JSON, and `.well-known` generation |
| `cailville/harbor_guide.links.json`, `tests/bundle/golden/static_full/golden_full/*` | Populated `links.json` and full manifest golden fixtures |

> **Path Discrepancy Note:** The Day 1 audit list references `nsdeploy/runtime/composition.js`, which returns `404` on `HEAD` in `cognizant-ai-lab/nsdeploy`. Its logic lives in [`nsdeploy/runtime/ts-package/composition.js`](https://github.com/cognizant-ai-lab/nsdeploy/blob/HEAD/nsdeploy/runtime/ts-package/composition.js) (for the `@cognizant-ai-lab/neuro-san` engine) and inside [`nsdeploy/runtime/runner.js`](https://github.com/cognizant-ai-lab/nsdeploy/blob/HEAD/nsdeploy/runtime/runner.js) (lines 41–125, for the original engine).

### 1.3 `cognizant-ai-lab/neuro-san` (Schema & Parameter Constraints)
- `docs/agent_hocon_reference.md` (lines 1–1288)
- `docs/agent_hocon_schema.md` (lines 1–55) & `docs/agent_network_schema.hocon` (lines 1–344)
- `docs/hocon_validator_cli.md` (lines 1–200)
- `neuro_san/internals/validation/network/{parameters_schema_network_validator.py,pydantic_parameters_network_validator.py,semantic_parameters_network_validator.py,tool_name_network_validator.py,cycles_network_validator.py,structure_network_validator.py}`
- `neuro_san/internals/run_context/langchain/core/base_model_dictionary_converter.py` (lines 1–349)

---

## 2. Important Protocol Findings (MVP Profile 0.3)

### 2.1 Core Tenets & Architecture (`worldwide_agentic_web_mvp_spec.md` §1–§4)
1. **Declarative, Data-Only Portable Network (§2, §2.2):** Published agent definitions follow the Neuro SAN data model as resolved JSON (or resolved HOCON subset without `include` directives, `${...}` substitutions, or local file paths; `network_rules.mjs:226-378`).
2. **Fetch-and-Run-Locally Browser Composition (§3, §3.2):** Peer sites are NOT executed remotely on peer servers. Instead, a peer URL (whose final path segment is the network name, with the preceding path as the site base; §3.2 lines 222–227) resolves `<base>/agent-manifest.json`, matches `networks[].name` **exactly** (fail closed; never fall back to `networks[0]`; §3.2 lines 243–246, `engine.js:399-402`), fetches the declared `hocon` network JSON, validates it, and runs it inside the **caller's browser** using the **caller's active LLM router, model policy, and BYOK credential** (§3.2 lines 229–232, §4 lines 357–359).
3. **Manifest Discovery (§3.3, `page_links.mjs:66-115`):** Sites expose `agent-manifest.json` from the site base with `Access-Control-Allow-Origin: *` for cross-origin GET (`docs/actions.md:151-154`). HTML pages may advertise manifests via `<link rel="agent-manifest" href="...">` or direct links ending in `/agent-manifest.json`.
4. **Named Links (`links.json`) vs. Direct Peer URLs (§3.3, `network_rules.mjs:1047-1053`):**
   - `links.json` maps symbolic tool names per network (`version: 1`, `networks.<network>.<ref> = "<url>"`).
   - Caller-supplied bindings entered at runtime MUST be stored only in caller browser storage (`nsdeploy-link-v1::<base>::<network>::<ref>` in `localStorage`) and MUST NOT overwrite the publisher's `links.json` (§3.3 lines 304–308).
   - **Important Divergence (`nsdeploy` vs. `agentic-web` skill):** In `ts-package/agent-network.js`, unresolved symbolic links require `link_slots` in the network config so Neuro SAN's `validateNetwork` does not fail on `missing tool` (`agent-network.js:108-113`), whereas `agentic-web/skills/agentify-website/references/linking.md:211-212` explicitly discourages `link_slots` for fixed partner sites and instructs authors to put the full partner URL directly in `agent.tools` + `link_labels` + `allowed_peers`.
5. **Pluggable Inference & Credential Isolation (§4):**
   - Top site manifest declares `llm_router` (`base_url`, `mock`, `byok_router`, optional `publisher_funded`).
   - Visitor keys are sent **only** to the active LLM router (`engine.js` `_observeModelCalls` lines 746–765 blocks any request carrying `byokKey` outside `routerBase/`).
   - Peer manifests' `llm_router` fields are informational only during composition and MUST NEVER override the caller's active router or receive the visitor's key (§4 lines 357–359).
   - **Localhost BYOK Cookie Pitfall (`byok.js:103-107`, `docs/providers/otari.md:216`):** `nsdeploy` mirrors BYOK profiles to a host cookie (`nsweb_byok_profiles_v1`) on loopback hosts (`localhost`, `127.0.0.1`, `[::1]`). Testing two sites on the same hostname across different ports leaks the cookie unless different hostnames (`127.0.0.1` vs `localhost` vs `[::1]`) or tab-scoped `sessionStorage` isolation (`loadTabByokSetup`) are used! AgenticDock should avoid silent cross-port cookie leakage or document/scope storage cleanly by origin.

---

## 3. Execution Architecture Findings (`nsdeploy` vs. `agentic-web` Runtime)

### 3.1 Two Runtime Generations in `nsdeploy`
`nsdeploy` contains two co-existing browser runtimes (`nsdeploy/runtime/ts-package/TO_REMOVE_FEATURE_SWITCH.md`):
1. **Original Dependency-Free Runtime (`nsdeploy/runtime/engine.js` + `runner.js` + `kernel.js`):**
   - Zero framework requirement in default mode (`runAgentManual`, `runner.js:765-854`), optional LangGraph bundle (`agent-runner.bundle.js`).
   - Implements `parseHocon` (`hocon.js`), `filterConfig` (`commondefs.replacement_strings` & `replacement_values`, `DEFAULT_KEYS` push-down, name trimming), `validate_network` (transpiled from Python `neuro_san/kernel/validation.py` into `generated/validation.gen.mjs`), `LlmClient` SSE streaming (`llm.js`), `McpClient` JSON-RPC 2.0 + SSE (`mcp.js`), `ToolSandbox` Web Worker (`sandbox.js`), and `ActionRegistry` (`actions.js`).
2. **New `ts-package` Runtime (`nsdeploy/runtime/ts-package/engine.js` + `composition.js` + `agent-network.js`):**
   - Wraps `@cognizant-ai-lab/neuro-san` (`DirectAgentSession`) bundled via Vite (`runtime-build/`).
   - Uses global `fetch` interception (`_observeModelCalls`, `ts-package/engine.js:742-800`) to enforce key-routing boundaries, inject `anthropic-dangerous-direct-browser-access: true`, parse SSE/Responses tool batches for concurrency control (`MAX_PARALLEL_TOOLS = 4`), support live user steering (`TurnControl` abort + retry), and emit TraceBus spans.

### 3.2 Critical Differences in `agentic-web/skills/agentify-website/runtime/`
Per `examples/guesthouse_agentified/runtime/README.md` (lines 1–120), `agentic-web` forked `nsdeploy`'s original runtime (at commit `53a787c`) to add features required for MVP 0.3 conformance:
- **Peer Model & Step Cap Inheritance (`README.md:27-32`, `runner.js:801-805`):** In `nsdeploy`, a peer network picked its own `llm_config.model_name` and `max_steps`; in `agentic-web`, a peer runs on the visitor's `modelOverride` (or caller's front-agent model) and is capped by `ctx.maxSteps`.
- **Site Action Toolbox Exposure (`README.md:35-44`, `runner.js:333-366`):** Site actions listed in `agent-manifest.json` (`actions.agentTools`) are exposed to LLM agents as `website_<action>` toolbox entries; only `effect: "irreversible"` triggers confirmation for local-only actions (`runner.js:572-573`), whereas `nsdeploy`'s `actions.js` required confirmation on all widget submissions (`docs/actions.md:201`).
- **`render_cruse` Tool Injection (`runner.js:367-384`):** Instead of relying solely on fenced ```` ```cruse-ui ```` markdown blocks, `agentic-web` injects a `render_cruse` function tool when `network.config.cruse` is truthy.
- **Full `sly_data` Rule Support (`kernel.js:46-88`):** `agentic-web` fixed `nsdeploy`'s original `filterSlyData` (which only handled arrays) to support all 3 Neuro SAN forms (array, dict `{key: true|false|newName}`, boolean `true`/`false`), plus added `allow.from_downstream.sly_data` and `allow.to_upstream.sly_data` enforcement (`runner.js:691-706`).
- **Budget & Deadline Clock Fixes (`runner.js:68-159`):** Visitor interaction time (consent cards, confirmation dialogs, link prompts) pauses `DeadlineClock`; declined consent returns budget via `releaseRemoteBudget` rather than burning a remote call slot.
- **HOCON Parser Infinite Loop Fix (`examples/guesthouse_agentified/runtime/README.md:98-100`):** Fixed `hocon.js` hanging when encountering `}` inside an unterminated `[` array.

---

## 4. Agent Composition, Budgets & `sly_data` Findings

### 4.1 Hard Execution & Composition Limits
| Limit | `nsdeploy/runtime/ts-package/engine.js` | `agentic-web/skills/agentify-website/runtime/` |
|---|---|---|
| Max Composition Depth | `5` (`remote.js:29` `RemoteRegistry.maxDepth`) | `5` (`linking.md:48`) |
| Max Remote Calls / Turn | `12` (`ts-package/engine.js:1162`) | `4` (`linking.md:39`) |
| Max Calls Per Peer / Turn | `3` (`ts-package/engine.js:1163`) | `1` (`linking.md:39`) |
| Max Agent Invocations / Turn | `48` (`ts-package/engine.js:141,1165`) | `24` (`linking.md:39`) |
| Query Wall-Clock Deadline | `180s` (`ts-package/engine.js:1166-1167`) | `90s` (`runner.js:92,108`, paused during dialogs) |
| Agent Step Cap | `max_steps` (default `12`, `network_rules.mjs:103`) | `Math.min(agent, network, caller.maxSteps)` |
| Max Parallel Tool Calls | `4` (`ts-package/engine.js:1421`) | `4` (`runner.js:490`), serialized if `parallel_safe === false` or non-GET REST |
| Chat History Cap | `12` user turns per agent (`ts-package/engine.js:1284`) | `24` entries (`engine.js:525`) |

> **Design Note for AgenticDock:** AgenticDock should make these composition budgets configurable within safe runtime maximums (§3.1 lines 212–215), default safely (e.g., depth `5`, deadline `90s`–`180s` paused on interactive prompts), and enforce cycle detection via `${origin}::${networkName}` chain tracking while allowing repeated sibling calls where spec §3.1 permits (`"repeated invocation of the same agent MUST NOT, by itself, be treated as a cycle"`, §3.1 lines 214–215).

### 4.2 `sly_data` Privacy Boundaries
- **Deny-by-default (§2.1, §5, `kernel.js:46-88`):** Crossing an origin/network boundary strips all `sly_data` unless explicitly permitted by `allow.to_downstream.sly_data` (or legacy `allow.sly_data` fallback when `allow.to_downstream` omits `sly_data`).
- **Return Filtering:** Peer results return only `sly_data` keys permitted by **both** the peer front agent's `allow.to_upstream.sly_data` and the caller agent's `allow.from_downstream.sly_data` (`README.md:107-116`).
- **Wildcard Semantics (`network_rules.mjs:128-131,1496-1522`):** In Neuro SAN / MVP 0.3 conformance, `"*"` inside a list `["*"]` matches a literal key named `"*"`, NOT all keys! Boolean `true` enables all keys in Neuro SAN, **but** conformance `NetworkRules.ruleProblem` (`network_rules.mjs:1496-1498`) **FAILs** `sly_data: true` and requires explicitly named fields!
- **Trace Redaction (`kernel.js:37-42`):** Tracing (`to_tracing`) replaces `sly_data` values with `"<redacted>"`, preserving only key names unless explicitly allowlisted.
- **Prototype Pollution Defense (`runner.js:703`, `actions.js:3,8`):** Guard against `__proto__`, `prototype`, and `constructor` keys when merging `sly_data` or cloning action payloads.

---

## 5. Site Actions Findings (`docs/actions.md`, `actions.js`, `action-transport.js`)

1. **Registration & Schema (`actions.js:15-53,69-83`):**
   - `registerActions(actions)` registers `{ name, description, inputSchema, outputSchema?, effect?, availability?, callerOrigins?, timeoutMs?, execute }`.
   - `name` regex: `/^[A-Za-z][\w-]{0,79}$/`; `effect`: `"read" | "write" | "irreversible"` (default `"write"`); `availability`: `"local-only" | "bridge" | "top-level"` (default `"local-only"`); `timeoutMs`: `100..300000` (default `180000`).
   - Action payloads are strictly bounded: `<= 64 KB`, nesting depth `<= 8`, `additionalProperties` always rejected on objects, forbidden keys `__proto__ | prototype | constructor` rejected.
2. **Cross-Origin Bridge (`action-transport.js:69-222`):**
   - Protocol `"nsdeploy-actions-v1"` over `MessageChannel` (`port1`/`port2`) verified against `event.source === peer`, exact `event.origin !== "null"`, and `callerOrigins` allowlist (`"*"` permitted only for reads, never writes; `linking.md:107,138`).
   - Hidden `iframe` (`sandbox="allow-scripts allow-same-origin"`) for `"read"` actions; mandatory top-level user-opened `window.open` popup (`"write"` / `"irreversible"` / `"top-level"`) so first-party confirmation and authentication stay on the owning origin without exposing credentials or form data to the caller.
3. **Unknown-Outcome & Idempotency Rules (§3.1, `docs/actions.md:123-128,217-223`):**
   - Each submission gets a deterministic `requestId` (`${invocationId}:${index}`).
   - HTTP errors, redirects, disconnects, invalid output, or timeouts yield `status: "unknown"` (never silently retried by the browser runtime). Subsequent actions in a multi-action batch become `"not_started"`.

---

## 6. CRUSE Generative UI Findings (`docs/cruse.md`, `cruse.js`, `cruse-render.js`)

1. **Envelope & Fences (`cruse.js:12-118`):**
   - Agents output Markdown plus optional ```` ```cruse-ui ```` JSON blocks (or `render_cruse` tool calls in `agentic-web`) matching `{ version: 1, components: [...] }`.
   - Supported component `kind`s (`9` total): `form`, `choice`, `confirm`, `info`, `report`, `table`, `chart`, `html`, `action`.
   - AAOSA envelopes (`Mode` + `Name`/`Inquiry`) are unwrapped while preserving `protocol` metadata for parent agents.
2. **Proposal Consolidation (`docs/cruse.md:11-27`):**
   - Child agents never render directly to the user; their parsed `{ cruse: 1, text, presentation, source }` flows to the parent as tool output. Only the top front agent's final composition renders.
   - Exact structural duplicates are stripped deterministically (`canonical()` deduplication, `cruse.js:47-68`).
   - Action proposals (`kind: "action"` or `form.submit.actions` up to 12 bindings) are bound by `(turnId, componentId)` in memory and validated at every agent boundary (`engine.js:1084-1124`).
3. **XSS & Resource Hardening (`cruse-render.js:104-206`):**
   - `renderSafeHtml` parses into an inert `<template>`, drops `script`, `style`, `iframe`, `object`, `embed`, `svg`, `math`, `form`, `input`, `button`, `img`, `link`, `meta`, `base`, strips inline event handlers/styles, and restricts `<a>` links to safe `http(s):`/`mailto:` schemes with `rel="noopener noreferrer"`.
   - `chart` draws SVG programmatically (max `8` series, `120` labels, finite numbers only); model-authored SVG is rejected.

---

## 7. Security Implications & CSP Requirements

1. **Strict CSP Without `unsafe-eval`:**
   - AgenticDock must NEVER use `eval()`, `new Function()`, dynamic `import()` of unverified user code on the main thread, or string timers.
   - `sandbox-worker.js:38-75` proves CSP enforcement by probing `(function(){}).constructor("return 1")()` and **refusing to run** untrusted coded tools if `unsafe-eval` is permitted by the host!
   - Worker CSP required for future coded-tool support: `default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`, plus SRI (`coded_tools.integrity`) verification (`sandbox.js:117-125`).
2. **Prompt Injection & Untrusted Definitions (§5):**
   - Peer instructions and tool results are untrusted prompt data.
   - Model calls cannot supply URLs to REST `toolbox` tools (`runner.js:860-866`) or bypass `allowed_peers` / `callerOrigins` / `confirmWebsiteActions`.
3. **Key Isolation (§4):**
   - Never include BYOK keys in URLs, traces, manifests, `sly_data`, peer requests, or Site Action arguments.
   - Intercept/guard outbound calls so credentials only attach to the user's selected router origin.
4. **Shadow DOM & Conformance Compatibility (`conformance/how_it_works.md:88-102`):**
   - Conformance checks inspect open DOM or **open** shadow roots (`attachShadow({ mode: "open" })`); **closed** shadow roots block conformance tooling. Lit 3's default `open` shadow root (combined with `data-agent-check` attributes or standard accessible roles) works seamlessly with Stage 1 checks!

---

## 8. Compatibility Requirements & Unresolved Questions

### 8.1 Compatibility Matrix for AgenticDock
- **Must consume** standard `agent-manifest.json`, `*.network.json` (and HOCON data subset), `links.json`, `.well-known` discovery metadata (optional), `render_cruse` + ```` ```cruse-ui ```` fences, `nsdeploy-actions-v1` bridge protocol, and MCP `2025-06-18` Streamable HTTP/SSE JSON-RPC.
- **Must enforce** Neuro SAN validation (`ParametersSchemaNetworkValidator` + `SemanticParametersNetworkValidator` + `validate_network`), exact peer network name matching, per-hop `allowed_peers` / `peer_policy`, `sly_data` allow-filtering, and non-`unsafe-eval` CSP compliance.

### 8.2 Unresolved Ambiguities & Recorded Decisions
1. **Conforming Network Tool Naming for Site Actions (`network_rules.mjs:655-657`, `runner.js:333-366`):** MVP 0.3 §2.1 leaves exact site-action naming unspecified; `agentic-web` uses `website_<name>` toolbox entries + `actions.agentTools`, while `conformance/action_catalog.mjs` also accepts `action:`, `site_action:`, `site_action_`. *Decision:* Support `website_<name>` + `actions.agentTools` as canonical while documenting aliases in our schema reference.
2. **Router Metadata & Peer Policy Key Names (`manifest_rules.mjs:9-12`):** MVP 0.3 §3.3 requires router metadata and peer policy conceptually without mandating JSON keys; reference runtimes use `llm_router`, `allowed_peers`, and `peer_policy` (or `web_policy`). *Decision:* Standardize on `llm_router`, `allowed_peers`, and `peer_policy` (`mode: "closed" | "open"`), reading `web_policy` as a fallback alias.
3. **`link_slots` vs. Direct Peer URLs:** `nsdeploy`'s `ts-package` supports interactive `link_slots`, whereas `agentic-web`'s `build_network.mjs` warns against `link_slots` in favor of explicit URLs + `link_labels`. *Decision:* Support both `links.json` bindings / `link_slots` and direct URLs in the resolver (Day 2), defaulting showcase examples to explicit URLs + `links.json` overrides.
4. **WebGPU & WebMCP Extensions (§7):** Listed as future extensions in MVP 0.3 §7 lines 484–497. AgenticDock must design its `LlmProvider` interface (Day 5) and tool/MCP registry (Day 6) so WebGPU (`@mlc-ai/web-llm` / browser inference) and `navigator.modelContext` (WebMCP) plug in cleanly without breaking MVP 0.3 network portability.
5. **Conforming Runtime Loop Strategy:** `nsdeploy` moved toward bundling `@cognizant-ai-lab/neuro-san` (`ts-package`), while `agentic-web` evolved the lightweight dependency-free JS loop (`runner.js` + `kernel.js`). *Decision:* Implement a clean, pure TypeScript MVP 0.3 execution & validation engine in `packages/dock/src/core/` (zero LangChain dependency, strict CSP safe, full parity with `neuro-san` validation rules and `agentic-web` conformance).

---

## 9. Implementation Notes for Days 2–8

- **Day 2 (Manifest, Links & Neuro SAN Linter):** Implement strict TypeScript parsers/validators for `agent-manifest.json`, `links.json`, HOCON subset (`hocon.js` with unterminated-array fix), and the Neuro SAN schema linter matching `BaseModelDictionaryConverter` + `SemanticParametersNetworkValidator` + `NetworkRules` checks (`network.data_only`, `network.agents`, `network.front_agent`, `network.references`, `network.private_context`).
- **Day 3 (Execution Engine & `sly_data` Firewall):** Implement deterministic multi-agent orchestration with `DeadlineClock` (pausing during interactive prompts), `AbortSignal` steering, concurrency limiter (`MAX_PARALLEL_TOOLS = 4`, serialized writes), and full `sly_data` directional filtering (`to_downstream`, `from_downstream`, `to_upstream`, `to_tracing` redaction).
- **Day 4 (Cross-Origin Composition & Consent):** Implement `OriginConsentManager` (per-origin session memory, serialized modal queue, `140`-char request preview), `RemoteRegistry` cycle/depth enforcement, and `nsdeploy-actions-v1` `MessageChannel` bridge client/host.
- **Day 5 (Pluggable Inference: Otari, BYOK, WebGPU):** Implement unified provider router enforcing `byokKey` origin isolation, Otari US/EU endpoint detection (`otk_` / `otk_v1_eu_`), Anthropic browser header, OpenAI/OpenRouter/Ollama compatibility, and zero-key WebGPU inference adapter.
- **Day 6 (MCP & WebMCP):** Implement JSON-RPC 2.0 Streamable HTTP/SSE `McpClient` (`2025-06-18`) with consent-before-discovery and consent-before-call, plus WebMCP browser tool bridge.
- **Day 7 (CRUSE Renderer, `<agentic-dock>`, `<agentic-slot>`, Trust X-Ray):** Build Lit 3 Web Components with `mode: "open"` shadow roots, `data-agent-check` conformance hooks, safe DOM/SVG CRUSE renderer (`9` component kinds), and live TraceBus Trust X-Ray inspector.
- **Day 8 (Showcase & Cross-Origin E2E):** Build `apps/showcase` (AgenticDock Studio) and `apps/peer-site` (TemplateCraft Peer) across distinct origins, running conformance and E2E verification.

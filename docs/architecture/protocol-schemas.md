# Open Agentic Web MVP 0.3 — Official Protocol JSON Schemas

**Status:** Day 1 Reference Schema Specification (for Day 2+ Loader, Links Resolver & Neuro SAN Linter implementation)  
**Sources Verified:**
- `cognizant-ai-labs/agentic-web`: `docs/worldwide_agentic_web_mvp_spec.md`, `conformance/manifest_rules.mjs`, `conformance/network_rules.mjs`, `conformance/page_links.mjs`, `conformance/action_catalog.mjs`, `examples/*_agentified/*`, `tests/linking/fixtures/caller_site/*`
- `cognizant-ai-lab/nsdeploy`: `nsdeploy/bundle/{manifest_builder.py,network_config_builder.py,linking_metadata.py}`, `nsdeploy/runtime/{kernel.js,actions.js}`, `cailville/harbor_guide.links.json`, `tests/bundle/golden/static_full/golden_full/*`
- `cognizant-ai-lab/neuro-san`: `docs/agent_hocon_reference.md`, `docs/agent_hocon_schema.md`, `docs/agent_network_schema.hocon`, `neuro_san/internals/run_context/langchain/core/base_model_dictionary_converter.py`, `neuro_san/internals/validation/network/*.py`

> **Field Classification Legend:** Every field below is explicitly classified as:
> - **Officially Verified (Normative / Required):** Required by MVP 0.3 spec, conformance checks, or Neuro SAN core.
> - **Officially Verified (Optional):** Specified or consumed by reference runtimes/builders (`agentic-web` / `nsdeploy` / `neuro-san`) when present.
> - **Illustrative:** Example domain values shown for clarity.
> - **AgenticDock Extension:** Planned Day 2–8 AgenticDock capability metadata, kept strictly non-breaking and clearly separated from MVP 0.3 fields.

---

## 1. `agent-manifest.json` (Section C1)

### 1.1 Discovery & Resolution Rules
1. **Site Base Derivation (`worldwide_agentic_web_mvp_spec.md` §3.2–§3.3, `site_check.mjs`, `engine.js:378-402`):**
   - A network URL is `<site_base>/<network_name>` (the final path segment is `<network_name>`, and the preceding folder path is `<site_base>`).
   - `agent-manifest.json` MUST be served via public `GET` at `<site_base>/agent-manifest.json` with `Access-Control-Allow-Origin: *` for cross-origin callers.
   - An HTML page may also declare `<link rel="agent-manifest" href="...">` (`page_links.mjs:78-81`).
2. **Exact Network Selection (§3.2, `engine.js:399-402`):**
   - Top-site boot typically loads `manifest.networks[0]` (or a selected named network).
   - Cross-origin peer resolution MUST locate the entry in `manifest.networks` where `entry.name === requestedNetworkName`. If no exact match exists, the runtime MUST fail closed and MUST NOT fall back to `networks[0]`.
3. **Referenced Network Resolution (§3.2):**
   - `entry.hocon` is resolved against `<site_base>` (`resolveUrl(base, entry.hocon)`). It may be a relative path (conventionally `./<network>.network.json`) or an absolute `http(s):` URL.

### 1.2 Root Properties

| Field | Classification | Type | Validity & Semantics |
|---|---|---|---|
| `networks` | **Officially Verified (Required)** | `ManifestNetworkEntry[]` | Non-empty array (`manifest_rules.mjs:65-95`); max 20 networks in Stage 1 conformance (`site_check.mjs:71`). Each `name` must be unique within the manifest. |
| `llm_router` | **Officially Verified (Optional, Recommended)** | `LlmRouterConfig` | Top-site inference router metadata (`manifest_rules.mjs:255-302`). Ignored during peer composition (informational only; §4). |
| `allowed_peers` | **Officially Verified (Optional)** | `string[]` | Exact origin allowlist (scheme + host + optional port, no wildcard `*` hosts; `manifest_rules.mjs:496-505,557-573`). |
| `peer_policy` | **Officially Verified (Optional)** | `PeerPolicyConfig` | Also accepts `web_policy` alias (`manifest_rules.mjs:488`). `mode: "closed" | "open"`, `deny_origins?: string[]`, `note?: string`. Reference runtime skips `peer_policy.allowed_origins` unless `mode === "open"` (`manifest_rules.mjs:506-516`). |
| `brand` | **Officially Verified (Optional)** | `string` | Human-readable display title for the site/assistant. |
| `actions` | **Officially Verified (Optional)** | `ManifestActionsConfig` | Declares browser Site Actions (`version: 1`, `module`/`modules`, `bridge`, `agentTools`, `pages`, `hostPage`, `callerOrigins`, `catalog`). |
| `linking` | **Officially Verified (Optional)** | `LinkingMetadata` | `nsdeploy-link/v1` export/import metadata mirroring `.well-known/nsdeploy.json`. |
| `agent_mcp` | **Officially Verified (Optional)** | `AgentMcpMetadata` | `nsdeploy-agent-mcp/v1` metadata mirroring `agent-mcp.json` and `.well-known/nsdeploy-agent.json`. |
| `deployment` | **Officially Verified (Optional)** | `DeploymentMetadata` | `{ mode: "static" | "served", self_contained_runtime?, browser_mock?, direct_byok?, direct_mcp_requires_cors?, public_mcp_facade? }`. |
| `coded_tools` | **Officially Verified (Optional)** | `{ bundle: string; integrity?: string }` | Self-contained Web Worker JS bundle and optional SRI digest (`sha256-`/`sha384-`/`sha512-`; §3.3, `sandbox.js:117-125`). |
| `theme` | **Officially Verified (Optional)** | `{ primary?: string; [key: string]: unknown }` | Theme styling hints (e.g., `primary: "#1b5e73"`). |
| `welcome` | **Officially Verified (Optional)** | `{ message?: string; widget?: object }` | Landing message/intake widget (`tests/bundle/golden/static_full/golden_full/agent-manifest.json:89-107`). |
| `x-agentic-dock` | **AgenticDock Extension (Optional)** | `object` | Reserved namespaced extension block for future AgenticDock metadata (e.g., WebGPU/WebMCP hints) so standard fields remain unpolluted. |

### 1.3 `networks[]` Entry Schema (`manifest_rules.mjs:168-183`)

| Field | Classification | Type | Validity & Semantics |
|---|---|---|---|
| `name` | **Officially Verified (Required)** | `string` | Non-empty, unique across `networks[]`. Should fit URL path segment cleanly (`^[A-Za-z0-9_.-]+$`; `network_rules.mjs:1653,1761-1774`). |
| `front_man` | **Officially Verified (Required)** | `string` | Non-empty string naming an LLM agent (NOT a coded or toolbox tool) inside the referenced network (`network_rules.mjs:578-593`). |
| `hocon` | **Officially Verified (Required)** | `string` | Non-empty relative path or HTTP(S) URL to the resolved JSON/HOCON network file (`manifest_rules.mjs:177`). |
| `description` | **Officially Verified (Optional)** | `string` | Short description shown in UI and discovery. |
| `tags` | **Officially Verified (Optional)** | `string[]` | Classification tags (e.g., `["agentified-website"]`). |
| `sample_queries` | **Officially Verified (Optional)** | `string[]` | Must match `metadata.sample_queries` in the network file when built via `build_network.mjs:823-826`. |

### 1.4 `llm_router` Sub-Schema (`manifest_rules.mjs:255-478`)

| Field | Classification | Type | Validity & Semantics |
|---|---|---|---|
| `base_url` | **Officially Verified (Optional)** | `string` | Default router endpoint URL (`https://...` or site-relative `/...` path; `http://` only valid on loopback). |
| `mock` | **Officially Verified (Optional)** | `boolean` | If `true`, default router executes without visitor key (or uses `browser://mock` in static bundles). Must not be `true` when pointing directly at a keyed public provider (`manifest_rules.mjs:295-298`). |
| `byok_router` | **Officially Verified (Optional)** | `string` | HTTPS URL (never loopback in production) or site-relative path where visitor BYOK requests route (`manifest_rules.mjs:368-387`). |
| `publisher_funded` | **Officially Verified (Optional)** | `boolean` | Indicates publisher-funded default endpoint without visitor key (`manifest_rules.mjs:299-301,470-476`). Must differ from `byok_router` so visitor keys never go to the site's paid proxy (`build_network.mjs:834-841`). |

### 1.5 Verified Example (`agent-manifest.json`)
*Source: Adapted directly from `agentic-web/examples/guesthouse_agentified/agent-manifest.json` (with `allowed_peers` showing HTTPS origin formatting alongside loopback notes):*

```json
{
  "brand": "Tidewhistle Guesthouse Assistant",
  "networks": [
    {
      "name": "tidewhistle_guesthouse",
      "front_man": "tidewhistle_assistant",
      "hocon": "./tidewhistle_guesthouse.network.json",
      "description": "Ask about rooms, prices and house policies, check availability, and book or cancel a stay.",
      "tags": ["agentified-website"],
      "sample_queries": [
        "Which room is step-free, and can I bring my dog?"
      ]
    }
  ],
  "llm_router": {
    "base_url": "https://api.otari.ai/api/v1",
    "mock": false,
    "byok_router": "https://api.otari.ai/api/v1"
  },
  "allowed_peers": [
    "https://peer.example"
  ],
  "peer_policy": {
    "mode": "closed",
    "deny_origins": [],
    "note": "Calls only the partner sites in allowed_peers, after the visitor agrees."
  },
  "deployment": {
    "mode": "static",
    "self_contained_runtime": true,
    "browser_mock": false,
    "direct_byok": true,
    "direct_mcp_requires_cors": true,
    "public_mcp_facade": false
  },
  "actions": {
    "version": 1,
    "module": "./site-actions.js",
    "bridge": "./bridge/action-bridge.html",
    "agentTools": ["get_guesthouse_state", "search_rooms"]
  }
}
```
*(In the example above, `brand`, `tags`, `sample_queries`, `deployment`, `actions`, and `https://peer.example` are verified optional/illustrative values matching the reference fixture.)*

---

## 2. `*.network.json` — Resolved Agent Network Definition (Section C2)

### 2.1 Root Properties (`agent_network_schema.hocon`, `network_rules.mjs`, `kernel.js`)

| Field | Classification | Type | Validity & Semantics |
|---|---|---|---|
| `tools` | **Officially Verified (Required)** | `AgentOrToolSpec[]` | Non-empty array of agent/tool entries (`validation.gen.mjs:8-18`). Must contain at least one LLM agent (`network_rules.mjs:453-456`). |
| `llm_config` | **Officially Verified (Optional, Recommended)** | `LlmConfig` | Network-level defaults pushed down onto agents (`DEFAULT_KEYS`, `kernel.js:96-105`). `model_name` recommended for BYOK fallback (`build_network.mjs:523-536`). |
| `metadata` | **Officially Verified (Optional)** | `{ description?: string; tags?: string[]; sample_queries?: string[] }` | Informational metadata; `description` recommended by §2.1. |
| `commondefs` | **Officially Verified (Optional)** | `{ replacement_strings?: Record<string, string>; replacement_values?: Record<string, unknown> }` | Single-pass `{token}` string and exact-value expansion (`kernel.js:107-123`). Nested `{placeholder}` inside replacement strings is rejected (`build_network.mjs:543-554`). |
| `max_steps` | **Officially Verified (Optional)** | `number` (`>= 1`) | Positive integer step budget per agent turn (browser runtime default: `12`; `network_rules.mjs:103`). |
| `max_iterations` / `max_execution_seconds` / `max_attempts` / `verbose` | **Officially Verified (Optional)** | `number \| boolean \| string` | Neuro SAN defaults pushed down via `DEFAULT_KEYS` (`kernel.js:96-105`). |
| `cruse` | **Officially Verified (Optional)** | `{ version: 1 }` | Enables CRUSE presentation tool (`render_cruse`) and agent presentation instructions (`cruse.js:122`, `runner.js:367`). |
| `link_labels` | **Officially Verified (Optional)** | `Record<string, string>` | Maps exact peer network URLs to consent-card display names (`engine.js:660`). |
| `link_slots` | **Officially Verified (Optional)** | `Record<string, { callers?: string[] }>` | Symbolic peer names permitted to be unbound until resolved via `links.json` or runtime prompt (`agent-network.js:60,108-113`). Note: `agentic-web` skill warns against `link_slots` for static partner URLs (`build_network.mjs:1079-1081`). |
| `links` | **Officially Verified (Optional)** | `Record<string, string>` | Merged at runtime from `links.json` (`engine.js:196-197`). |
| `sly_data_schema` | **Officially Verified (Optional)** | `NeuroSanJsonSchema` | Global `sly_data` input schema merged with front-man `sly_data_schema` (`agent_hocon_reference.md:470-482`). |

### 2.2 Agent & Tool Entries (`tools[]`) & Classification (`graph.gen.mjs:51-70`)
Every entry inside root `tools[]` MUST be an object with a unique non-empty `name` matching `^[A-Za-z0-9_-]+$` (`ToolNameNetworkValidator`, `network_rules.mjs:422-431`).

Entries fall into **3 mutually exclusive entry types**:
1. **LLM Agent:** Has `instructions` (non-empty string) and neither `class` nor `toolbox`.
   - **`front_man` Resolution Rule (`graph.gen.mjs:19-34`, `network_rules.mjs:1639-1652,1782-1793`):**
     Neuro SAN's `find_front_man(config)` selects the **first entry in `tools[]` that has truthy `instructions` and neither `class` nor `toolbox`** (falling back to `tools[0].name` if none has instructions). Therefore, the manifest's `front_man` SHOULD always be placed **first** in `tools[]`!
   - **Description (`network_rules.mjs:535-561`):** Required via `function.description` or top-level `description` (unless top-level `parameters` exists, which causes Neuro SAN to ignore top-level `description`).
   - **Agent `tools[]` References (`graph.gen.mjs:51-70`, `network_rules.mjs:691-778`):** Each element in an agent's `tools[]` is classified in order as:
     1. **MCP Server:** Either an object `{ url: string, tools?: string[] }` (every plain object in `tools[]` is treated as an MCP descriptor by Neuro SAN; `network_rules.mjs:782`) OR a string `http(s)://...` containing `/mcp/`, ending in `/mcp`, or containing `//mcp.` / `.mcp.` (`graph.gen.mjs:11-17`).
     2. **External / Peer Network URL:** String starting with `http://`, `https://`, or `/` (same-origin network `/<name>`), not already matching a local entry name or MCP pattern (`graph.gen.mjs:7-9,56-58`).
     3. **Local Reference:** String matching an entry `name` in root `tools[]` (`agent`, `coded`, or `toolbox`).
     4. **Link Slot (`nsdeploy` / `agentic-web`):** Unmatched string listed in `link_slots` or bound in `links.json` (`agent-network.js:84`).
     5. **Site Action (Extension):** Unmatched string matching `website_<name>`, `action:<name>`, `site_action:<name>`, or declared in `manifest.actions.agentTools` (canonical form compiles as a `{ name: "website_<name>", toolbox: "website_<name>" }` entry in `tools[]`; `build_network.mjs:632-659`).
2. **Coded Tool:** Entry with `class` (non-empty string) identifying a class inside `manifest.coded_tools.bundle`. Cannot be `front_man`.
3. **Toolbox Tool:** Entry with `toolbox` (non-empty string) and no `class`. Used either for `website_<action>` browser Site Actions or backend REST tools (`args: { url, method? }`). Cannot be `front_man` and SHOULD NOT declare `tools[]` (`network_rules.mjs:668-677`).

### 2.3 `allow` Privacy Rules (`kernel.js:46-88`, `network_rules.mjs:1420-1579`, `agent_network_schema.hocon:180-241`)
- Directions: `allow.to_downstream.sly_data` (with legacy `allow.sly_data` fallback when `allow.to_downstream.sly_data` is absent), `allow.from_downstream.sly_data`, `allow.to_upstream.sly_data` (front man only), `allow.to_tracing.sly_data` (front man only).
- **Valid Conforming Value Shapes:**
  - `string[]` (explicit field names; `null` elements tolerated; `"*"` denotes literal key `"*"`, NOT wildcard!).
  - `Record<string, boolean | string>` (maps source key to `true`, `false`, or renamed target key string).
  - `false` (deny all).
  - *(Note: Boolean `true` is syntactically accepted by Neuro SAN runtime, but **FAILs** MVP 0.3 conformance `network.private_context` because §2.1 requires explicitly named fields; `network_rules.mjs:1496-1498`.)*

### 2.4 Data-Only Purity Constraints (`network_rules.mjs:226-378`, MVP §2)
Published `*.network.json` artifacts MUST NOT contain:
- Unresolved HOCON substitutions matching `/^\$\{\??[^}]+\}$/` or partial `${...}` inside tool refs/URLs.
- Local filesystem paths matching `/^(file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\)/`.
- HOCON `include` directives (browser runtime does not execute filesystem includes).

### 2.5 Verified Example (`*.network.json`)
*Source: Adapted directly from `agentic-web/tests/linking/fixtures/caller_site/marrow_point_visitor_desk.network.json`:*

```json
{
  "metadata": {
    "description": "Helps a visitor plan a stay in Marrow Point via a partner guesthouse.",
    "sample_queries": [
      "Can you ask Tidewhistle Guesthouse whether a step-free room is free?"
    ]
  },
  "llm_config": {
    "model_name": "alibaba/qwen3.8-flash"
  },
  "max_steps": 12,
  "cruse": {
    "version": 1
  },
  "link_labels": {
    "https://guesthouse.example/tidewhistle_guesthouse": "Tidewhistle Guesthouse"
  },
  "commondefs": {
    "replacement_strings": {
      "site_name": "Marrow Point Visitor Desk"
    }
  },
  "tools": [
    {
      "name": "visitor_desk_assistant",
      "function": {
        "description": "Helps a visitor plan a stay in Marrow Point and asks Tidewhistle Guesthouse about rooms.",
        "parameters": {
          "type": "object",
          "properties": {
            "request": {
              "type": "string",
              "description": "The request in plain language."
            }
          },
          "required": ["request"]
        }
      },
      "instructions": "You are the assistant on {site_name}.",
      "allow": {
        "to_downstream": { "sly_data": ["preferred_currency"] },
        "from_downstream": { "sly_data": ["quote_id"] },
        "to_upstream": { "sly_data": ["quote_id"] }
      },
      "tools": [
        "website_get_desk_state",
        "https://guesthouse.example/tidewhistle_guesthouse",
        {
          "url": "https://tools.example/mcp",
          "tools": ["search"]
        }
      ]
    },
    {
      "name": "website_get_desk_state",
      "toolbox": "website_get_desk_state"
    }
  ]
}
```
*(In the example above, `tools[].name`, `function`, `instructions`, `allow`, `tools[]` references, `metadata`, `llm_config`, and `commondefs` are officially verified; `max_steps`, `cruse`, and `link_labels` are verified runtime fields; `preferred_currency`, `quote_id`, and `https://guesthouse.example/...` are illustrative domain values.)*

---

## 3. `links.json` — Peer-Network Link Map (Section C3)

### 3.1 Structure & Resolution Rules (§3.3, `engine.js:240-337`, `network_rules.mjs:1047-1135`)
- **Location:** `<site_base>/links.json` (served public GET with CORS enabled).
  *(Note: `nsdeploy/runtime/engine.js:242` uses `resolveUrl(base, "/links.json")` — note `resolveUrl` treats `"/links.json"` as `<base>/links.json` in `remote.js:24` rather than origin root!)*
- **Root Structure:**
  - `version` (**Officially Verified / Required**): `1` (integer).
  - `networks` (**Officially Verified / Required**): `Record<string, Record<string, string>>` mapping each published `networkName` to `{ "<symbolic_ref>": "<full_http_or_https_peer_network_url>" }`.
- **Merge & Override Precedence (`engine.js:196-197,302-337`):**
  1. Network's inline `config.links` (if any) is overridden by published `links.json` `doc.networks[networkName]`.
  2. Browser-local user overrides are stored separately in caller-origin `localStorage` under key `nsdeploy-link-v1::<base>::<networkName>::<reference>` and MUST NEVER mutate the publisher's static `links.json` (§3.3 lines 304–308).
  3. On dynamic `served` deployments (`deployment.mode !== "static"`), `engine.js:264` optionally `POST`s updates to `<base>/_nsdeploy/links`.
  4. **Target Normalization & Peer Policy:** Reference runtime calls bound targets only at full `http(s)` URLs ending in a network name (`network_rules.mjs:1131-1133`) and verifies runtime-entered link origins against the calling network's `peer_policy` / `allowed_peers` before contacting (`examples/guesthouse_agentified/runtime/README.md:61-65`).

### 3.2 Verified Example (`links.json`)
*Source: Structure verified from `agentic-web` §3.3 (lines 285–294) and `nsdeploy/cailville/harbor_guide.links.json`:*

```json
{
  "version": 1,
  "networks": {
    "harbor_guide": {
      "seabreeze_inn": "https://inn.example/seabreeze_inn",
      "harbor_tours": "https://tours.example/marrow_point_harbor_tours"
    }
  }
}
```
*(In the example above, `version` and `networks` are officially verified; `harbor_guide`, `seabreeze_inn`, `harbor_tours`, and the `.example` URLs are illustrative.)*

---

## 4. Neuro SAN Parameter & Schema Constraints (Section C4)

This section documents the exact schema subset and validation rules enforced by Neuro SAN's `BaseModelDictionaryConverter`, `ParametersSchemaNetworkValidator`, and `SemanticParametersNetworkValidator` — which Day 2's Neuro SAN linter in `@agentic-web/dock` MUST enforce prior to model execution.

### 4.1 Supported Structure for `function.parameters` / `sly_data_schema` / `sly_data_output_schema`
*Sources: `agent_hocon_reference.md:567-649`, `agent_network_schema.hocon:120-163`, `base_model_dictionary_converter.py:37-349`.*

1. **Top-Level Object Rule:**
   - `parameters` MUST be an object (`dict`), NEVER `null` (`'parameters' is null - use {} or remove the key`, `pydantic_parameters_network_validator.py:73-77`) and NEVER a primitive/array.
   - `type` MUST be `"object"` (when properties are specified; omitted `parameters` on an LLM sub-agent defaults to `{ type: "object", properties: { inquiry: { type: "string", description: "..." } }, required: ["inquiry"] }`; `agent_hocon_reference.md:575-591`).
   - `parameters` MUST live inside `agent.function.parameters` — placing `parameters` directly at top level of an agent entry is a misconfiguration (`agent_hocon_reference.md:592-594`, `network_rules.mjs:557-560`).
2. **Supported `properties` Field Keys & Types (`base_model_dictionary_converter.py:37-88,301-349`):**
   - `type` MUST be a **single string** from the exact `TYPE_LOOKUP` table:
     - `"string"`
     - `"int"` or `"integer"`
     - `"float"` or `"number"`
     - `"bool"` or `"boolean"`
     - `"array"` (MUST declare `"items"` as a property object describing the element type!)
     - `"object"` (nested `"properties"` + optional `"required"` creates nested schemas; bare `"object"` without `"properties"` maps to `Dict[str, Any]`)
   - Supported metadata keys inside a property object: `description`, `default`, `enum` (informational / JSON Schema hint, though bare `enum` without `type` fails!), `properties` (for `object`), `required` (for `object`), `items` (for `array`).
3. **Field Name Restrictions (`base_model_dictionary_converter.py:251-290`):**
   - MUST NOT start with `_` (e.g., `_internal`, `__proto__`).
   - MUST NOT equal `"model_config"`.
   - MUST NOT start with `"model_dump"` or `"model_validate"` colliding with Pydantic `BaseModel` methods.
4. **`required` Semantics (`semantic_parameters_network_validator.py:114-147`, `base_model_dictionary_converter.py:157-170`):**
   - `required` MUST be `string[]` (never a single string or containing non-strings).
   - Every entry in `required` MUST exist in the sibling `properties` dictionary (`parameters.required has undefined props [...]`), checked recursively through nested `object.properties` and `array.items`!

### 4.2 Unsupported or Restricted JSON Schema Constructs
*Sources: `agent_hocon_reference.md:569-574`, `base_model_dictionary_converter.py:299-316`, `semantic_parameters_network_validator.py:72-86`.*

| Construct | Neuro SAN Behavior | Day 2 Linter Action |
|---|---|---|
| Missing `type` (e.g., bare `anyOf` / `oneOf` / `$ref` / `enum` without `type`) | **Throws `ToolSpecError`:** `"Composite schemas (anyOf/oneOf/enum/$ref) are not supported."` | **ERROR** |
| Union `type` arrays (e.g., `"type": ["string", "null"]`) | **Throws `ToolSpecError`:** `"Union type lists are not supported; use a single type name."` | **ERROR** |
| Unrecognized `type` string (e.g., `"date"`, `"null"`, `"any"`, `"record"`) | **Throws `ToolSpecError`:** `"Unrecognized type '...' for field '...'"` | **ERROR** |
| `"type": "array"` missing `"items"` object | **Throws `ToolSpecError`:** `"Array field '...' needs an 'items' object"` | **ERROR** |
| Nested `"parameters"` key inside a schema tree | **Rejected by `SemanticParametersNetworkValidator`:** `"contains a nested 'parameters' key"` | **ERROR** |
| `required` referencing missing key in `properties` | **Rejected by `SemanticParametersNetworkValidator`:** `"required has undefined props"` | **ERROR** |
| `additionalProperties`, `allOf`, `anyOf`, `oneOf`, `$ref`, `pattern`, `format` alongside `properties` | **Ignored silently** by `BaseModelDictionaryConverter` (`agent_hocon_reference.md:571-574`) | **WARNING** (note: `ActionRegistry` Site Actions use a separate strict validator `actions.js:15-32` that rejects unknown keywords and enforces `additionalProperties !== true`, `format: "date" | "email"`, `min/max`, depth `<= 8`!) |
| Raw `type: "object"` without `properties` on top-level `parameters` | Valid for zero-arg/flat functions, but may degrade provider tool-calling behavior | **INFO / WARNING** when properties expected |

### 4.3 Parameter & Reference Resolution Rules
1. **`commondefs` Resolution Before Validation (`ParametersSchemaNetworkValidator.validate`):**
   - `commondefs.replacement_values` (exact whole-string replacements, e.g., `"items": "cao_item"` -> schema object) and `commondefs.replacement_strings` (`{token}`) MUST be resolved **before** running the Neuro SAN parameter linter (`base_model_dictionary_converter.py:338-341`).
2. **Site Action vs. Neuro SAN Schema Boundary (`actions.js:15-32` vs. `agent_hocon_reference.md`):**
   - AgenticDock MUST keep these two schema validators cleanly separated in Day 2:
     - **Neuro SAN Network Linter:** validates `agent.function.parameters` / `sly_data_schema` against the Neuro SAN subset above.
     - **Site Action / CRUSE Validator:** enforces `ActionRegistry.checkSchema` (`object|array|string|integer|number|boolean`, `enum`, `format: "date"|"email"`, `minimum`/`maximum`, `minLength`/`maxLength`, `minItems`/`maxItems`, `additionalProperties: false`, max depth `8`, max `64 KB`).
3. **Agent & External Reference Resolution (`graph.gen.mjs`, `network_rules.mjs`, `remote.js`):**
   - Internal agent refs resolve against `tools[].name` in the same network.
   - Relative paths `/<network>` resolve against the current site base (`origin + ref`), whereas full `http(s)://...` non-MCP URLs parse `<site_base> = new URL("./", target)` and `<network_name> = last path segment`.
   - Symbolic link names resolve via `links.json` (`networks[networkName][ref]`), then caller `localStorage` override, then `link_slots` interactive prompt.
   - Note: `agentic-web` `NetworkRules` warns when `agent.function.parameters` uses a field name other than `request`, `input`, or `input_string` because browser runtimes stringify non-matching parameter maps to raw JSON (`build_network.mjs:597-600`).

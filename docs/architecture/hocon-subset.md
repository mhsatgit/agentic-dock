# AgenticDock Restricted HOCON Subset (`parseHocon`)

**Status:** Implemented in `packages/dock/src/core/parser/hocon-parser.ts`  
**Security Posture:** Strict CSP safe — pure data parser with zero `eval()`, `new Function()`, code execution, filesystem reads, or network calls.

---

## 1. Purpose

Open Agentic Web MVP Profile 0.3 websites commonly publish agent networks as `.network.json` or `.hocon` files. While JSON is preferred for minimal strictness, the reference ecosystem (`agentic-web`, `nsdeploy`, `neuro-san`) uses a **restricted, pre-resolved data-only subset of HOCON**.

`parseHocon()` implements that safe data subset deterministically and rejects dynamic or filesystem-coupled Lightbend HOCON features cleanly.

---

## 2. Supported Syntax

| Construct | Example | Behavior |
|---|---|---|
| Braced objects | `{ a: 1, b: 2 }` | Plain object root or nested value |
| Unbraced root object | `front_man: "host"\ntools: []` | Parsed as root object |
| Object merge shorthand | `meta { a: 1 }\nmeta { b: 2 }` | Deep-merges duplicate object blocks safely |
| Separators | `:`, `=`, `,`, `\n`, trailing commas | Standard HOCON object & array delimiters |
| Arrays | `["a", "b"]` or multiline `[ "a"\n "b" ]` | Standard JS arrays |
| Quoted strings | `"hello\n\"dock\"\u0041"` | Standard JSON escapes (`\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, `\uXXXX`) |
| Triple-quoted strings | `"""Line 1\nLine 2"""` | Preserves literal newlines and backslashes; trailing `> 3` quotes keep extra `"` |
| Unquoted keys | `front_man = concierge` | Simple identifier keys (no speculative dotted path expansion) |
| Unquoted scalars | `concierge`, `true`, `false`, `null`, `42`, `1.5e2` | Booleans, null, finite JSON numbers, otherwise literal string |
| Line comments | `# comment` and `// comment` | Outside strings only (`https://...` inside quotes preserves `//`) |

---

## 3. Explicitly Rejected Constructs

| Construct | Example | Diagnostic Code | Reason |
|---|---|---|---|
| `include` directives | `include "shared.hocon"`, `include file(...)` | `HOCON_UNSUPPORTED_INCLUDE` | No dynamic file/URL includes in browser data mode |
| Substitutions | `${API_KEY}`, `${?OPTIONAL}`, `a${B}` | `HOCON_UNSUPPORTED_SUBSTITUTION` | Substitutions must be resolved cleanly before serving |
| External directives | `file(...)`, `url(...)`, `classpath(...)` | `HOCON_UNSUPPORTED_DIRECTIVE` | Disallowed filesystem/classpath access |
| Append operator | `tools += "helper"` | `HOCON_UNSUPPORTED_OPERATOR` | Provide a complete explicit array literal |
| Value concatenation | `"hello" "world"`, `[1] [2]` | `HOCON_UNSUPPORTED_CONCATENATION` | Explicit single values prevent ambiguity |
| Block comments | `/* comment */` | `HOCON_UNSUPPORTED_COMMENT` | Not standard HOCON |
| Prototype keys | `"__proto__": ...`, `constructor: ...`, `prototype: ...` | `HOCON_UNSAFE_KEY` | Prototype pollution defense (configurable, enabled by default) |
| Non-finite numbers | `1e999` | `HOCON_INVALID_NUMBER` | Numbers must fit finite IEEE-754 range |
| Unquoted `:` / `=` / forbidden chars | `url: https://example.com` | `HOCON_SYNTAX_ERROR` | Quote URLs explicitly so `//` is not parsed as a comment |

Note: A quoted key named `"include"` followed by `:` or `=` (e.g., `"include": true`) is treated as a normal data property, not an include directive.

---

## 4. Resource Bounds & Non-Stalling Diagnostics

Defaults enforced on every call (overrideable via `HoconParseOptions`):

- **`maxBytes`:** `2_097_152` (2 MiB UTF-8 byte limit -> `HOCON_INPUT_TOO_LARGE`)
- **`maxDepth`:** `64` (`HOCON_MAX_DEPTH_EXCEEDED`)
- **`maxArrayLength`:** `10_000` (`HOCON_MAX_ARRAY_LENGTH`)
- **`maxObjectKeys`:** `10_000` (`HOCON_MAX_OBJECT_KEYS`)
- **`rejectUnsafeKeys`:** `true` (`HOCON_UNSAFE_KEY`)

Unlike reference line parsers that could stall on mismatched containers (for example `}` closing `[` in `{ "tools": [ "a" }`), `HoconScanner` verifies forward progress on every token and fails immediately with 1-based `line` and `column` metadata (`HOCON_SYNTAX_ERROR`, `HOCON_UNTERMINATED_STRING`, `HOCON_UNTERMINATED_ARRAY`, `HOCON_UNTERMINATED_OBJECT`).

---

## 5. Example

```ts
import { parseHocon } from "@agentic-web/dock";

const result = parseHocon(`
  # Multi-line prompt with triple quotes
  front_man: concierge
  tools: [
    {
      name: concierge
      instructions = """
      Greet visitors and check booking availability.
      """
    }
  ]
`, { requireObjectRoot: true });
```

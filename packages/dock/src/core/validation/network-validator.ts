/**
 * Open Agentic Web MVP 0.3 / Neuro SAN structural network validator.
 */

import { createDiagnostic, summarizeDiagnostics, type DockDiagnostic } from "../diagnostics.js";
import { validatePeerTargetUrl } from "../links/links-resolver.js";
import { deepCloneSafe, hasOwnKey, isPlainObject } from "../shared/safe-object.js";
import { resolveCommondefs } from "./commondefs.js";
import { lintNeuroSanSchema } from "./neuro-san-linter.js";
import type {
  ClassifiedToolEntry,
  NetworkValidationResult,
  NetworkValidatorOptions,
} from "./validation-types.js";

const VALID_IDENTIFIER_RE = /^[A-Za-z0-9_-]+$/;
const ACTION_REF_RE = /^action:[A-Za-z0-9_.-]+$/;
const MCP_REF_RE = /^mcp:[A-Za-z0-9_.:/-]+$/;
const SYMBOLIC_LINK_REF_RE = /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;
const HTTP_URL_PREFIX_RE = /^https?:\/\//i;
const HOCON_SUBSTITUTION_RE = /\$\{\??[^}]*\}/;
const EMBEDDED_INCLUDE_RE = /(?:^|\n)\s*include\s+(?:"[^"]*"|file\s*\(|url\s*\(|classpath\s*\()/i;
const LOCAL_FS_PATH_RE =
  /^(?:[A-Za-z]:[/\\]|file:\/\/|\\\\|\/(?:Users|home|etc|var|tmp|opt|usr|System|Library|Windows|Program Files)(?:\/|$))/i;

const CANONICAL_ALLOW_DIRECTIONS = [
  "to_downstream",
  "from_downstream",
  "to_upstream",
  "to_tracing",
] as const;

const KNOWN_ALLOW_TOP_KEYS = new Set<string>([
  ...CANONICAL_ALLOW_DIRECTIONS,
  "sly_data",
]);

function checkDataPurityNode(
  node: unknown,
  path: string,
  parentKey: string | undefined,
  diagnostics: DockDiagnostic[],
): void {
  if (typeof node === "string") {
    if (HOCON_SUBSTITUTION_RE.test(node)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_UNRESOLVED_SUBSTITUTION",
          message: `Unresolved HOCON substitution found in data-only network config at "${path}".`,
          path,
          suggestion: "Pre-resolve all ${...} substitutions into concrete values.",
        }),
      );
    }

    if (EMBEDDED_INCLUDE_RE.test(node)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_UNSUPPORTED_INCLUDE",
          message: `Embedded HOCON include directive found at "${path}".`,
          path,
        }),
      );
    }

    if (
      LOCAL_FS_PATH_RE.test(node.trim()) ||
      ((parentKey === "class" || parentKey === "toolbox" || parentKey === "module") &&
        (node.trim().startsWith("./") || node.trim().startsWith("../") || node.trim().startsWith("/")))
    ) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_LOCAL_FILESYSTEM_PATH",
          message: `Local filesystem path "${node}" is disallowed in browser-portable MVP 0.3 networks ("${path}").`,
          path,
        }),
      );
    }
    return;
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      checkDataPurityNode(node[i], `${path}[${String(i)}]`, parentKey, diagnostics);
    }
    return;
  }

  if (isPlainObject(node)) {
    for (const key of Object.keys(node)) {
      const childPath = path === "$" ? `$.${key}` : `${path}.${key}`;
      checkDataPurityNode(node[key], childPath, key, diagnostics);
    }
  }
}

function validateSlyDataRuleValue(
  value: unknown,
  path: string,
  diagnostics: DockDiagnostic[],
): void {
  if (value === false) {
    return;
  }

  if (value === true) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NETWORK_ALLOW_WILDCARD_FORBIDDEN",
        message: `Boolean "true" is forbidden at "${path}". Explicit sly_data field names or "false" are required by MVP 0.3.`,
        path,
        suggestion: 'Replace `true` with an explicit list of allowed field names, e.g. ["field_name"] or { field_name: true }.',
      }),
    );
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const item: unknown = value[i];
      const itemPath = `${path}[${String(i)}]`;
      if (typeof item !== "string" || item.trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_INVALID_ALLOW_CONFIG",
            message: `Allowlist entry at "${itemPath}" must be a non-empty string field name.`,
            path: itemPath,
          }),
        );
        continue;
      }
      if (item.trim() === "*") {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_ALLOW_WILDCARD_FORBIDDEN",
            message: `Wildcard "*" is forbidden in sly_data allowlist at "${itemPath}".`,
            path: itemPath,
          }),
        );
      }
    }
    return;
  }

  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      const entryPath = `${path}.${key}`;
      if (key.trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_INVALID_ALLOW_CONFIG",
            message: `Empty key in sly_data allow mapping at "${path}".`,
            path: entryPath,
          }),
        );
        continue;
      }
      if (key.trim() === "*") {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_ALLOW_WILDCARD_FORBIDDEN",
            message: `Wildcard key "*" is forbidden in sly_data allow mapping at "${entryPath}".`,
            path: entryPath,
          }),
        );
        continue;
      }
      const mapped = value[key];
      if (typeof mapped !== "boolean" && (typeof mapped !== "string" || mapped.trim().length === 0)) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_INVALID_ALLOW_CONFIG",
            message: `Allow mapping value at "${entryPath}" must be a boolean or non-empty target field alias string.`,
            path: entryPath,
          }),
        );
      }
    }
    return;
  }

  diagnostics.push(
    createDiagnostic({
      severity: "error",
      code: "NETWORK_INVALID_ALLOW_CONFIG",
      message: `Invalid sly_data allow value at "${path}". Expected false, string[], or Record<string, boolean | string>.`,
      path,
    }),
  );
}

function validateAllowConfig(
  rawAllow: unknown,
  path: string,
  diagnostics: DockDiagnostic[],
): void {
  if (!isPlainObject(rawAllow)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NETWORK_INVALID_ALLOW_CONFIG",
        message: `"allow" at "${path}" must be a plain object.`,
        path,
      }),
    );
    return;
  }

  for (const key of Object.keys(rawAllow)) {
    if (!KNOWN_ALLOW_TOP_KEYS.has(key)) {
      diagnostics.push(
        createDiagnostic({
          severity: "warning",
          code: "NETWORK_UNKNOWN_ALLOW_KEY",
          message: `Unrecognized "allow" configuration key "${key}" at "${path}.${key}".`,
          path: `${path}.${key}`,
        }),
      );
    }
  }

  let hasCanonicalToDownstream = false;
  for (const dir of CANONICAL_ALLOW_DIRECTIONS) {
    if (!hasOwnKey(rawAllow, dir) || rawAllow[dir] === undefined) {
      continue;
    }
    const dirPath = `${path}.${dir}`;
    const dirObj = rawAllow[dir];
    if (!isPlainObject(dirObj)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_ALLOW_CONFIG",
          message: `Allow direction block "${dirPath}" must be a plain object.`,
          path: dirPath,
        }),
      );
      continue;
    }

    if (hasOwnKey(dirObj, "sly_data") && dirObj["sly_data"] !== undefined) {
      if (dir === "to_downstream") {
        hasCanonicalToDownstream = true;
      }
      validateSlyDataRuleValue(dirObj["sly_data"], `${dirPath}.sly_data`, diagnostics);
    }
  }

  if (hasOwnKey(rawAllow, "sly_data") && rawAllow["sly_data"] !== undefined) {
    const legacyPath = `${path}.sly_data`;
    validateSlyDataRuleValue(rawAllow["sly_data"], legacyPath, diagnostics);
    if (hasCanonicalToDownstream) {
      diagnostics.push(
        createDiagnostic({
          severity: "warning",
          code: "NETWORK_LEGACY_ALLOW_SHADOWED",
          message: `Legacy "${legacyPath}" is ignored when canonical "${path}.to_downstream.sly_data" is present.`,
          path: legacyPath,
        }),
      );
    } else {
      diagnostics.push(
        createDiagnostic({
          severity: "info",
          code: "NETWORK_LEGACY_ALLOW_SLY_DATA",
          message: `Legacy "${legacyPath}" resolved as fallback for canonical "to_downstream.sly_data".`,
          path: legacyPath,
          suggestion: 'Migrate "allow.sly_data" to "allow.to_downstream.sly_data".',
        }),
      );
    }
  }
}

function validateOptionalToolSchemas(
  tool: Record<string, unknown>,
  toolPath: string,
  options: NetworkValidatorOptions,
  diagnostics: DockDiagnostic[],
): void {
  const fn = tool["function"];
  if (fn !== undefined) {
    if (!isPlainObject(fn)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_FUNCTION",
          message: `"function" at "${toolPath}.function" must be a plain object.`,
          path: `${toolPath}.function`,
        }),
      );
    } else {
      if (
        hasOwnKey(fn, "description") &&
        fn["description"] !== undefined &&
        (typeof fn["description"] !== "string" || fn["description"].trim().length === 0)
      ) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_INVALID_FUNCTION_DESCRIPTION",
            message: `"function.description" at "${toolPath}.function.description" must be a non-empty string when present.`,
            path: `${toolPath}.function.description`,
          }),
        );
      }
      if (hasOwnKey(fn, "parameters") && fn["parameters"] !== undefined) {
        diagnostics.push(
          ...lintNeuroSanSchema(fn["parameters"], {
            ...options.neuroSanOptions,
            pathPrefix: `${toolPath}.function.parameters`,
          }).diagnostics,
        );
      }
      if (hasOwnKey(fn, "sly_data_schema") && fn["sly_data_schema"] !== undefined) {
        diagnostics.push(
          ...lintNeuroSanSchema(fn["sly_data_schema"], {
            ...options.neuroSanOptions,
            pathPrefix: `${toolPath}.function.sly_data_schema`,
          }).diagnostics,
        );
      }
    }
  }

  if (hasOwnKey(tool, "sly_data_schema") && tool["sly_data_schema"] !== undefined) {
    diagnostics.push(
      ...lintNeuroSanSchema(tool["sly_data_schema"], {
        ...options.neuroSanOptions,
        pathPrefix: `${toolPath}.sly_data_schema`,
      }).diagnostics,
    );
  }

  if (hasOwnKey(tool, "sly_data_output_schema") && tool["sly_data_output_schema"] !== undefined) {
    diagnostics.push(
      ...lintNeuroSanSchema(tool["sly_data_output_schema"], {
        ...options.neuroSanOptions,
        pathPrefix: `${toolPath}.sly_data_output_schema`,
      }).diagnostics,
    );
  }
}

function detectLocalCycles(
  edges: ReadonlyMap<string, readonly string[]>,
  diagnostics: DockDiagnostic[],
): void {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map<string, number>();
  const reportedCycles = new Set<string>();

  function dfs(node: string, stack: string[]): void {
    color.set(node, GRAY);
    stack.push(node);

    const neighbors = edges.get(node) ?? [];
    for (const next of neighbors) {
      const nextColor = color.get(next) ?? WHITE;
      if (nextColor === GRAY) {
        const startIdx = stack.indexOf(next);
        const cycle = [...stack.slice(startIdx >= 0 ? startIdx : 0), next];
        const key = cycle.join(" -> ");
        if (!reportedCycles.has(key)) {
          reportedCycles.add(key);
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NETWORK_CYCLIC_REFERENCE",
              message: `Circular local agent delegation cycle detected: ${key}.`,
              path: "$.tools",
            }),
          );
        }
      } else if (nextColor === WHITE) {
        dfs(next, stack);
      }
    }

    stack.pop();
    color.set(node, BLACK);
  }

  for (const node of edges.keys()) {
    if ((color.get(node) ?? WHITE) === WHITE) {
      dfs(node, []);
    }
  }
}

/**
 * Validates the structural integrity, tool classifications, references,
 * privacy allow-rules, data-only purity, and Neuro SAN parameter schemas
 * of an Open Agentic Web MVP 0.3 network document.
 */
export function validateNetwork(
  network: unknown,
  options: NetworkValidatorOptions = {},
): NetworkValidationResult {
  const diagnostics: DockDiagnostic[] = [];

  if (!isPlainObject(network)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NETWORK_INVALID_ROOT",
        message: "Network document root must be a plain object.",
        path: "$",
      }),
    );
    return {
      ...summarizeDiagnostics(diagnostics),
      tools: [],
    };
  }

  let workingNetwork: Record<string, unknown>;
  if (options.resolveCommondefsFirst !== false) {
    const commondefsResult = resolveCommondefs(network, options.commondefsOptions);
    diagnostics.push(...commondefsResult.diagnostics);
    workingNetwork = commondefsResult.resolvedNetwork;
  } else {
    workingNetwork = deepCloneSafe(network) as Record<string, unknown>;
  }

  // Verify data-only purity across resolved payload
  checkDataPurityNode(workingNetwork, "$", undefined, diagnostics);

  // Root `sly_data_schema` and `sly_data_output_schema`
  if (hasOwnKey(workingNetwork, "sly_data_schema") && workingNetwork["sly_data_schema"] !== undefined) {
    diagnostics.push(
      ...lintNeuroSanSchema(workingNetwork["sly_data_schema"], {
        ...options.neuroSanOptions,
        pathPrefix: "$.sly_data_schema",
      }).diagnostics,
    );
  }

  if (
    hasOwnKey(workingNetwork, "sly_data_output_schema") &&
    workingNetwork["sly_data_output_schema"] !== undefined
  ) {
    diagnostics.push(
      ...lintNeuroSanSchema(workingNetwork["sly_data_output_schema"], {
        ...options.neuroSanOptions,
        pathPrefix: "$.sly_data_output_schema",
      }).diagnostics,
    );
  }

  // Root `allow` config
  if (hasOwnKey(workingNetwork, "allow") && workingNetwork["allow"] !== undefined) {
    validateAllowConfig(workingNetwork["allow"], "$.allow", diagnostics);
  }

  // Validate `tools` array
  if (!hasOwnKey(workingNetwork, "tools") || workingNetwork["tools"] === undefined) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NETWORK_MISSING_TOOLS",
        message: 'Network document must declare a non-empty "tools" array.',
        path: "$.tools",
      }),
    );
    return {
      ...summarizeDiagnostics(diagnostics),
      resolvedNetwork: workingNetwork,
      tools: [],
    };
  }

  const rawTools = workingNetwork["tools"];
  if (!Array.isArray(rawTools)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NETWORK_INVALID_TOOLS",
        message: 'Network field "tools" must be an array.',
        path: "$.tools",
      }),
    );
    return {
      ...summarizeDiagnostics(diagnostics),
      resolvedNetwork: workingNetwork,
      tools: [],
    };
  }

  if (rawTools.length === 0) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NETWORK_EMPTY_TOOLS",
        message: 'Network "tools" array must contain at least one tool or agent.',
        path: "$.tools",
      }),
    );
  }

  const classifiedTools: ClassifiedToolEntry[] = [];
  const toolsByName = new Map<string, ClassifiedToolEntry>();

  for (let i = 0; i < rawTools.length; i += 1) {
    const toolPath = `$.tools[${String(i)}]`;
    const tool: unknown = rawTools[i];

    if (!isPlainObject(tool)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_TOOL_ENTRY",
          message: `Tool entry at "${toolPath}" must be a plain object.`,
          path: toolPath,
        }),
      );
      continue;
    }

    const rawName = tool["name"];
    if (typeof rawName !== "string" || rawName.trim().length === 0) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_TOOL_NAME",
          message: `Tool entry at "${toolPath}" must have a non-empty string "name".`,
          path: `${toolPath}.name`,
        }),
      );
      continue;
    }

    if (!VALID_IDENTIFIER_RE.test(rawName)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_TOOL_NAME",
          message: `Tool name "${rawName}" at "${toolPath}.name" must match ^[A-Za-z0-9_-]+$.`,
          path: `${toolPath}.name`,
        }),
      );
    }

    const isDuplicateName = toolsByName.has(rawName);
    if (isDuplicateName) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_DUPLICATE_TOOL_NAME",
          message: `Duplicate tool name "${rawName}" at "${toolPath}.name". Tool names must be unique within a network.`,
          path: `${toolPath}.name`,
        }),
      );
    }

    const hasInstructions =
      hasOwnKey(tool, "instructions") && tool["instructions"] !== undefined;
    const hasClass = hasOwnKey(tool, "class") && tool["class"] !== undefined;
    const hasToolbox = hasOwnKey(tool, "toolbox") && tool["toolbox"] !== undefined;

    const kindFlags =
      (hasInstructions ? 1 : 0) + (hasClass ? 1 : 0) + (hasToolbox ? 1 : 0);

    if (kindFlags > 1) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_AMBIGUOUS_TOOL_KIND",
          message: `Tool "${rawName}" mixes multiple tool kinds (instructions / class / toolbox).`,
          path: toolPath,
        }),
      );
    }

    const kind: ClassifiedToolEntry["kind"] = hasClass
      ? "coded_tool"
      : hasToolbox
        ? "toolbox"
        : "llm_agent";

    if (kind === "coded_tool") {
      if (typeof tool["class"] !== "string" || tool["class"].trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_INVALID_CODED_CLASS",
            message: `Coded tool "${rawName}" must specify a non-empty string "class" module path.`,
            path: `${toolPath}.class`,
          }),
        );
      }
      if (hasOwnKey(tool, "tools") && tool["tools"] !== undefined) {
        diagnostics.push(
          createDiagnostic({
            severity: "warning",
            code: "NETWORK_CODED_TOOL_HAS_TOOLS",
            message: `Coded tool "${rawName}" declares child "tools", which is typically unused for coded tools.`,
            path: `${toolPath}.tools`,
          }),
        );
      }
    } else if (kind === "toolbox") {
      if (typeof tool["toolbox"] !== "string" || tool["toolbox"].trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_INVALID_TOOLBOX",
            message: `Toolbox entry "${rawName}" must specify a non-empty string "toolbox" identifier.`,
            path: `${toolPath}.toolbox`,
          }),
        );
      }
    } else {
      const instr = tool["instructions"];
      if (typeof instr !== "string" || instr.trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_AGENT_MISSING_INSTRUCTIONS",
            message: `LLM agent "${rawName}" at "${toolPath}" must declare non-empty string "instructions".`,
            path: `${toolPath}.instructions`,
          }),
        );
      }
    }

    validateOptionalToolSchemas(tool, toolPath, options, diagnostics);

    if (hasOwnKey(tool, "allow") && tool["allow"] !== undefined) {
      validateAllowConfig(tool["allow"], `${toolPath}.allow`, diagnostics);
    }

    const classified: ClassifiedToolEntry = {
      index: i,
      name: rawName,
      kind,
      entry: tool,
    };
    classifiedTools.push(classified);
    if (!isDuplicateName) {
      toolsByName.set(rawName, classified);
    }
  }

  // Validate front_man semantics
  let resolvedFrontMan: string | undefined;
  const declaredFrontMan = workingNetwork["front_man"];

  if (declaredFrontMan !== undefined) {
    if (typeof declaredFrontMan !== "string" || declaredFrontMan.trim().length === 0) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_FRONT_MAN",
          message: '"front_man" at "$.front_man" must be a non-empty string tool name.',
          path: "$.front_man",
        }),
      );
    } else {
      resolvedFrontMan = declaredFrontMan;
    }
  }

  if (options.expectedFrontMan !== undefined) {
    if (resolvedFrontMan !== undefined && resolvedFrontMan !== options.expectedFrontMan) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_FRONT_MAN_MISMATCH",
          message: `Network "front_man" ("${resolvedFrontMan}") does not match manifest entry front_man ("${options.expectedFrontMan}").`,
          path: "$.front_man",
        }),
      );
    }
    resolvedFrontMan = resolvedFrontMan ?? options.expectedFrontMan;
  }

  if (resolvedFrontMan === undefined) {
    const first = classifiedTools[0];
    if (first !== undefined) {
      resolvedFrontMan = first.name;
      if (first.kind !== "llm_agent") {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_FRONT_MAN_NOT_LLM_AGENT",
            message: `Implicit front_man "${first.name}" at "$.tools[0]" must be an LLM agent, found "${first.kind}".`,
            path: "$.tools[0]",
          }),
        );
      }
    }
  } else {
    const target = toolsByName.get(resolvedFrontMan);
    if (target === undefined) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_FRONT_MAN_NOT_FOUND",
          message: `Declared front_man "${resolvedFrontMan}" was not found in "tools".`,
          path: declaredFrontMan !== undefined ? "$.front_man" : "$.tools",
        }),
      );
    } else if (target.kind !== "llm_agent") {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_FRONT_MAN_NOT_LLM_AGENT",
          message: `Designated front_man "${resolvedFrontMan}" must be an LLM agent, found "${target.kind}".`,
          path: `$.tools[${String(target.index)}]`,
        }),
      );
    } else if (classifiedTools[0] !== undefined && classifiedTools[0].name !== resolvedFrontMan) {
      diagnostics.push(
        createDiagnostic({
          severity: "warning",
          code: "NETWORK_FRONT_MAN_NOT_FIRST",
          message: `front_man "${resolvedFrontMan}" appears at tools[${String(target.index)}] rather than tools[0]. Canonical MVP 0.3 lists the front_man first.`,
          path: `$.tools[${String(target.index)}]`,
        }),
      );
    }
  }

  // Warn if callable downstream LLM agents lack function.description
  for (const item of classifiedTools) {
    if (item.kind === "llm_agent" && item.name !== resolvedFrontMan) {
      const fn = item.entry["function"];
      const hasDesc =
        isPlainObject(fn) &&
        typeof fn["description"] === "string" &&
        fn["description"].trim().length > 0;
      if (!hasDesc) {
        diagnostics.push(
          createDiagnostic({
            severity: "warning",
            code: "NETWORK_AGENT_MISSING_DESCRIPTION",
            message: `Downstream LLM agent "${item.name}" is missing "function.description", which parent agents rely on to route calls.`,
            path: `$.tools[${String(item.index)}].function.description`,
          }),
        );
      }
    }
  }

  // Validate tool references & build local delegation graph for cycle detection
  const localGraph = new Map<string, string[]>();

  for (const item of classifiedTools) {
    const toolPath = `$.tools[${String(item.index)}]`;
    if (!hasOwnKey(item.entry, "tools") || item.entry["tools"] === undefined) {
      continue;
    }

    const refs = item.entry["tools"];
    if (!Array.isArray(refs)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_TOOL_REFERENCES",
          message: `"${toolPath}.tools" must be an array of tool/agent reference strings.`,
          path: `${toolPath}.tools`,
        }),
      );
      continue;
    }

    const targets: string[] = [];
    for (let j = 0; j < refs.length; j += 1) {
      const ref: unknown = refs[j];
      const refPath = `${toolPath}.tools[${String(j)}]`;

      if (typeof ref !== "string" || ref.trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_INVALID_TOOL_REFERENCE",
            message: `Tool reference at "${refPath}" must be a non-empty string.`,
            path: refPath,
          }),
        );
        continue;
      }

      if (ref === item.name) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "NETWORK_SELF_REFERENCE",
            message: `Agent "${item.name}" cannot reference itself in "${refPath}".`,
            path: refPath,
          }),
        );
        continue;
      }

      if (toolsByName.has(ref)) {
        targets.push(ref);
        continue;
      }

      if (ref.startsWith("action:")) {
        if (!ACTION_REF_RE.test(ref)) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NETWORK_INVALID_ACTION_REFERENCE",
              message: `Invalid Site Action reference "${ref}" at "${refPath}".`,
              path: refPath,
            }),
          );
        }
        continue;
      }

      if (ref.startsWith("mcp:")) {
        if (!MCP_REF_RE.test(ref)) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NETWORK_INVALID_MCP_REFERENCE",
              message: `Invalid MCP tool reference "${ref}" at "${refPath}".`,
              path: refPath,
            }),
          );
        }
        continue;
      }

      if (ref.startsWith("/")) {
        if (!SYMBOLIC_LINK_REF_RE.test(ref)) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NETWORK_INVALID_TOOL_REFERENCE",
              message: `Malformed external symbolic peer reference "${ref}" at "${refPath}".`,
              path: refPath,
            }),
          );
        } else if (
          options.knownLinks !== undefined &&
          !hasOwnKey(options.knownLinks, ref) &&
          !hasOwnKey(options.knownLinks, ref.slice(1))
        ) {
          diagnostics.push(
            createDiagnostic({
              severity: "warning",
              code: "NETWORK_UNRESOLVED_LINK_REFERENCE",
              message: `Symbolic peer reference "${ref}" at "${refPath}" is not present in resolved links.`,
              path: refPath,
            }),
          );
        }
        continue;
      }

      if (HTTP_URL_PREFIX_RE.test(ref)) {
        const peerCheck = validatePeerTargetUrl(ref, {
          allowLoopbackHttp: options.allowLoopbackHttp,
          allowInsecureHttp: options.allowInsecureHttp,
        });
        if (!peerCheck.ok) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NETWORK_INVALID_PEER_REFERENCE",
              message: `Invalid peer URL reference "${ref}" at "${refPath}": ${peerCheck.message}`,
              path: refPath,
            }),
          );
        }
        continue;
      }

      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NETWORK_INVALID_TOOL_REFERENCE",
          message: `Unknown tool or agent reference "${ref}" at "${refPath}".`,
          path: refPath,
          suggestion: `Declare "${ref}" in "tools", prefix external peer links with "/", or use a valid action:/mcp: target.`,
        }),
      );
    }

    localGraph.set(item.name, targets);
  }

  detectLocalCycles(localGraph, diagnostics);

  const summary = summarizeDiagnostics(diagnostics);
  const result: {
    valid: boolean;
    errors: readonly DockDiagnostic[];
    warnings: readonly DockDiagnostic[];
    info: readonly DockDiagnostic[];
    diagnostics: readonly DockDiagnostic[];
    resolvedNetwork: Record<string, unknown>;
    frontMan?: string;
    tools: readonly ClassifiedToolEntry[];
  } = {
    ...summary,
    resolvedNetwork: workingNetwork,
    tools: classifiedTools,
  };

  if (resolvedFrontMan !== undefined) {
    result.frontMan = resolvedFrontMan;
  }

  return result;
}

export class NetworkValidator {
  private readonly defaultOptions: NetworkValidatorOptions;

  constructor(defaultOptions: NetworkValidatorOptions = {}) {
    this.defaultOptions = defaultOptions;
  }

  validate(
    network: unknown,
    options: NetworkValidatorOptions = {},
  ): NetworkValidationResult {
    return validateNetwork(network, { ...this.defaultOptions, ...options });
  }
}

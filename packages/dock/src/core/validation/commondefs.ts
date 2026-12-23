/**
 * Safe resolution of `commondefs.replacement_values` and `commondefs.replacement_strings`
 * with cycle detection, missing-definition checks, and substitution depth bounds.
 */

import { createDiagnostic, type DockDiagnostic } from "../diagnostics.js";
import {
  deepCloneSafe,
  hasOwnKey,
  isPlainObject,
  isUnsafeObjectKey,
  safeDefineProperty,
} from "../shared/safe-object.js";
import type {
  CommondefsResolutionOptions,
  CommondefsResolutionResult,
} from "./validation-types.js";

const DEFAULT_MAX_SUBSTITUTION_DEPTH = 16;
const EXACT_PLACEHOLDER_RE = /^\{([A-Za-z_][A-Za-z0-9_.-]*)\}$/;
const INLINE_PLACEHOLDER_RE = /\{([A-Za-z_][A-Za-z0-9_.-]*)\}/g;

const PROSE_FIELD_KEYS = new Set([
  "instructions",
  "instructions_prefix",
  "description",
  "display_name",
  "sample_queries",
]);

interface CommondefsTables {
  readonly hasCommondefs: boolean;
  readonly replacementStrings: Record<string, string>;
  readonly replacementValues: Record<string, unknown>;
}

function resolveStringEntry(
  key: string,
  rawStrings: Record<string, string>,
  resolvedCache: Map<string, string>,
  visiting: Set<string>,
  stack: string[],
  depth: number,
  maxDepth: number,
  diagnostics: DockDiagnostic[],
): string {
  const cached = resolvedCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  if (depth > maxDepth) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "COMMONDEFS_MAX_DEPTH_EXCEEDED",
        message: `commondefs substitution exceeded maximum depth (${String(maxDepth)}) at "${key}".`,
        path: `$.commondefs.replacement_strings.${key}`,
      }),
    );
    return rawStrings[key] ?? "";
  }

  visiting.add(key);
  stack.push(key);

  const raw = rawStrings[key] ?? "";
  const resolved = raw.replace(INLINE_PLACEHOLDER_RE, (fullMatch: string, refKey: string) => {
    if (visiting.has(refKey)) {
      const cycleStart = stack.indexOf(refKey);
      const cyclePath = [...stack.slice(cycleStart >= 0 ? cycleStart : 0), refKey].join(" -> ");
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "COMMONDEFS_CYCLE",
          message: `Recursive replacement cycle detected in commondefs.replacement_strings: ${cyclePath}.`,
          path: `$.commondefs.replacement_strings.${key}`,
        }),
      );
      return fullMatch;
    }

    if (!hasOwnKey(rawStrings, refKey)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "COMMONDEFS_MISSING_DEFINITION",
          message: `Missing replacement_strings definition for placeholder "{${refKey}}" referenced by "${key}".`,
          path: `$.commondefs.replacement_strings.${key}`,
        }),
      );
      return fullMatch;
    }

    return resolveStringEntry(
      refKey,
      rawStrings,
      resolvedCache,
      visiting,
      stack,
      depth + 1,
      maxDepth,
      diagnostics,
    );
  });

  stack.pop();
  visiting.delete(key);
  resolvedCache.set(key, resolved);
  return resolved;
}

function resolveValueEntry(
  key: string,
  tables: CommondefsTables,
  resolvedStrings: Map<string, string>,
  resolvedValues: Map<string, unknown>,
  visiting: Set<string>,
  stack: string[],
  depth: number,
  maxDepth: number,
  diagnostics: DockDiagnostic[],
): unknown {
  if (resolvedValues.has(key)) {
    return deepCloneSafe(resolvedValues.get(key));
  }

  if (depth > maxDepth) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "COMMONDEFS_MAX_DEPTH_EXCEEDED",
        message: `commondefs.replacement_values exceeded maximum depth (${String(maxDepth)}) at "${key}".`,
        path: `$.commondefs.replacement_values.${key}`,
      }),
    );
    return deepCloneSafe(tables.replacementValues[key]);
  }

  visiting.add(key);
  stack.push(key);

  const resolved = resolveNodeWithTables(
    tables.replacementValues[key],
    `$.commondefs.replacement_values.${key}`,
    tables,
    resolvedStrings,
    resolvedValues,
    visiting,
    stack,
    depth,
    maxDepth,
    false,
    true,
    diagnostics,
  );

  stack.pop();
  visiting.delete(key);
  resolvedValues.set(key, deepCloneSafe(resolved));
  return resolved;
}

function interpolateStringWithTables(
  value: string,
  path: string,
  tables: CommondefsTables,
  resolvedStrings: Map<string, string>,
  resolvedValues: Map<string, unknown>,
  visiting: Set<string>,
  stack: string[],
  depth: number,
  maxDepth: number,
  isProse: boolean,
  strictPlaceholders: boolean,
  diagnostics: DockDiagnostic[],
): unknown {
  if (depth > maxDepth) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "COMMONDEFS_MAX_DEPTH_EXCEEDED",
        message: `commondefs substitution depth exceeded maximum (${String(maxDepth)}) at "${path}".`,
        path,
      }),
    );
    return value;
  }

  const exactMatch = EXACT_PLACEHOLDER_RE.exec(value);
  if (exactMatch?.[1] !== undefined) {
    const refKey = exactMatch[1];
    if (hasOwnKey(tables.replacementValues, refKey)) {
      if (visiting.has(refKey)) {
        const cycleStart = stack.indexOf(refKey);
        const cyclePath = [...stack.slice(cycleStart >= 0 ? cycleStart : 0), refKey].join(" -> ");
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "COMMONDEFS_CYCLE",
            message: `Recursive replacement cycle detected in commondefs.replacement_values: ${cyclePath}.`,
            path,
          }),
        );
        return value;
      }
      return resolveValueEntry(
        refKey,
        tables,
        resolvedStrings,
        resolvedValues,
        visiting,
        stack,
        depth + 1,
        maxDepth,
        diagnostics,
      );
    }
  }

  let didReportUnresolved = false;
  const replaced = value.replace(INLINE_PLACEHOLDER_RE, (fullMatch: string, refKey: string) => {
    if (hasOwnKey(tables.replacementStrings, refKey)) {
      return (
        resolvedStrings.get(refKey) ??
        resolveStringEntry(
          refKey,
          tables.replacementStrings,
          resolvedStrings,
          visiting,
          stack,
          depth + 1,
          maxDepth,
          diagnostics,
        )
      );
    }

    if (hasOwnKey(tables.replacementValues, refKey)) {
      const replacementVal = resolveValueEntry(
        refKey,
        tables,
        resolvedStrings,
        resolvedValues,
        visiting,
        stack,
        depth + 1,
        maxDepth,
        diagnostics,
      );
      if (
        typeof replacementVal === "string" ||
        typeof replacementVal === "number" ||
        typeof replacementVal === "boolean"
      ) {
        return String(replacementVal);
      }
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "COMMONDEFS_NON_SCALAR_INTERPOLATION",
          message: `Cannot interpolate non-scalar replacement_values entry "${refKey}" into string at "${path}".`,
          path,
        }),
      );
      return fullMatch;
    }

    if (!didReportUnresolved) {
      didReportUnresolved = true;
      const shouldError = tables.hasCommondefs || !isProse || strictPlaceholders;
      diagnostics.push(
        createDiagnostic({
          severity: shouldError ? "error" : "warning",
          code: tables.hasCommondefs
            ? "COMMONDEFS_UNRESOLVED_PLACEHOLDER"
            : "COMMONDEFS_MISSING_DEFINITION",
          message: `Unresolved commondefs placeholder "{${refKey}}" at "${path}".`,
          path,
          suggestion: `Define "${refKey}" in commondefs.replacement_strings or commondefs.replacement_values.`,
        }),
      );
    }
    return fullMatch;
  });

  return replaced;
}

function resolveNodeWithTables(
  node: unknown,
  path: string,
  tables: CommondefsTables,
  resolvedStrings: Map<string, string>,
  resolvedValues: Map<string, unknown>,
  visiting: Set<string>,
  stack: string[],
  depth: number,
  maxDepth: number,
  isProse: boolean,
  strictPlaceholders: boolean,
  diagnostics: DockDiagnostic[],
): unknown {
  if (typeof node === "string") {
    return interpolateStringWithTables(
      node,
      path,
      tables,
      resolvedStrings,
      resolvedValues,
      visiting,
      stack,
      depth,
      maxDepth,
      isProse,
      strictPlaceholders,
      diagnostics,
    );
  }

  if (Array.isArray(node)) {
    const out: unknown[] = [];
    for (let i = 0; i < node.length; i += 1) {
      out.push(
        resolveNodeWithTables(
          node[i],
          `${path}[${String(i)}]`,
          tables,
          resolvedStrings,
          resolvedValues,
          visiting,
          stack,
          depth,
          maxDepth,
          isProse,
          strictPlaceholders,
          diagnostics,
        ),
      );
    }
    return out;
  }

  if (isPlainObject(node)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(node)) {
      if (isUnsafeObjectKey(key) || (path === "$" && key === "commondefs")) {
        continue;
      }
      const childPath = path === "$" ? `$.${key}` : `${path}.${key}`;
      const childIsProse = isProse || PROSE_FIELD_KEYS.has(key);
      const resolvedChild = resolveNodeWithTables(
        node[key],
        childPath,
        tables,
        resolvedStrings,
        resolvedValues,
        visiting,
        stack,
        depth,
        maxDepth,
        childIsProse,
        strictPlaceholders,
        diagnostics,
      );
      safeDefineProperty(out, key, resolvedChild);
    }
    return out;
  }

  return node;
}

export function resolveCommondefs(
  network: Record<string, unknown>,
  options: CommondefsResolutionOptions = {},
): CommondefsResolutionResult {
  const maxDepth = options.maxSubstitutionDepth ?? DEFAULT_MAX_SUBSTITUTION_DEPTH;
  const strictPlaceholders = options.strictUnresolvedPlaceholders ?? false;
  const diagnostics: DockDiagnostic[] = [];

  const hasCommondefs =
    hasOwnKey(network, "commondefs") && network["commondefs"] !== undefined;
  const replacementStrings: Record<string, string> = {};
  const replacementValues: Record<string, unknown> = {};

  if (hasCommondefs) {
    const rawCommondefs = network["commondefs"];
    if (!isPlainObject(rawCommondefs)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "COMMONDEFS_INVALID_STRUCTURE",
          message: '"commondefs" must be a plain object.',
          path: "$.commondefs",
        }),
      );
      return {
        ok: false,
        resolvedNetwork: deepCloneSafe(network) as Record<string, unknown>,
        diagnostics,
      };
    }

    if (
      hasOwnKey(rawCommondefs, "replacement_strings") &&
      rawCommondefs["replacement_strings"] !== undefined
    ) {
      const rawStrings = rawCommondefs["replacement_strings"];
      if (!isPlainObject(rawStrings)) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "COMMONDEFS_INVALID_STRUCTURE",
            message: '"commondefs.replacement_strings" must be a plain object.',
            path: "$.commondefs.replacement_strings",
          }),
        );
      } else {
        for (const key of Object.keys(rawStrings)) {
          if (isUnsafeObjectKey(key)) {
            diagnostics.push(
              createDiagnostic({
                severity: "error",
                code: "COMMONDEFS_UNSAFE_KEY",
                message: `Disallowed key "${key}" in commondefs.replacement_strings.`,
                path: `$.commondefs.replacement_strings.${key}`,
              }),
            );
            continue;
          }
          const val = rawStrings[key];
          if (typeof val !== "string") {
            diagnostics.push(
              createDiagnostic({
                severity: "error",
                code: "COMMONDEFS_INVALID_REPLACEMENT_STRING",
                message: `commondefs.replacement_strings["${key}"] must be a string.`,
                path: `$.commondefs.replacement_strings.${key}`,
              }),
            );
            continue;
          }
          safeDefineProperty(replacementStrings, key, val);
        }
      }
    }

    if (
      hasOwnKey(rawCommondefs, "replacement_values") &&
      rawCommondefs["replacement_values"] !== undefined
    ) {
      const rawValues = rawCommondefs["replacement_values"];
      if (!isPlainObject(rawValues)) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "COMMONDEFS_INVALID_STRUCTURE",
            message: '"commondefs.replacement_values" must be a plain object.',
            path: "$.commondefs.replacement_values",
          }),
        );
      } else {
        for (const key of Object.keys(rawValues)) {
          if (isUnsafeObjectKey(key)) {
            diagnostics.push(
              createDiagnostic({
                severity: "error",
                code: "COMMONDEFS_UNSAFE_KEY",
                message: `Disallowed key "${key}" in commondefs.replacement_values.`,
                path: `$.commondefs.replacement_values.${key}`,
              }),
            );
            continue;
          }
          safeDefineProperty(replacementValues, key, rawValues[key]);
        }
      }
    }
  }

  const tables: CommondefsTables = {
    hasCommondefs,
    replacementStrings,
    replacementValues,
  };

  const resolvedStrings = new Map<string, string>();
  const resolvedValues = new Map<string, unknown>();

  // Pre-resolve and check all defined entries so unused cycles or missing keys are surfaced.
  for (const key of Object.keys(replacementStrings)) {
    resolveStringEntry(
      key,
      replacementStrings,
      resolvedStrings,
      new Set<string>(),
      [],
      0,
      maxDepth,
      diagnostics,
    );
  }

  for (const key of Object.keys(replacementValues)) {
    resolveValueEntry(
      key,
      tables,
      resolvedStrings,
      resolvedValues,
      new Set<string>(),
      [],
      0,
      maxDepth,
      diagnostics,
    );
  }

  const resolvedNetwork = resolveNodeWithTables(
    network,
    "$",
    tables,
    resolvedStrings,
    resolvedValues,
    new Set<string>(),
    [],
    0,
    maxDepth,
    false,
    strictPlaceholders,
    diagnostics,
  ) as Record<string, unknown>;

  if (hasCommondefs) {
    safeDefineProperty(resolvedNetwork, "commondefs", deepCloneSafe(network["commondefs"]));
  }

  return {
    ok: !diagnostics.some((d) => d.severity === "error"),
    resolvedNetwork,
    diagnostics,
  };
}

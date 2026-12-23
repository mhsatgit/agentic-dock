/**
 * Safe browser-first JSON parser with size bounds, nesting limits,
 * prototype-pollution checks, and line/column syntax diagnostics.
 */

import { createDiagnostic, type DockDiagnostic } from "../diagnostics.js";
import { hasOwnKey, isPlainObject, isUnsafeObjectKey, safeDefineProperty } from "../shared/safe-object.js";

export const DEFAULT_MAX_PARSE_BYTES = 2_097_152; // 2 MiB
export const DEFAULT_MAX_PARSE_DEPTH = 64;
export const DEFAULT_MAX_ARRAY_LENGTH = 10_000;
export const DEFAULT_MAX_OBJECT_KEYS = 10_000;

export interface JsonParseOptions {
  /** Maximum UTF-8 byte length accepted before parsing. Default: 2 MiB. */
  readonly maxBytes?: number | undefined;
  /** Maximum container nesting depth. Default: 64. */
  readonly maxDepth?: number | undefined;
  /** Maximum number of items in any single array. Default: 10000. */
  readonly maxArrayLength?: number | undefined;
  /** Maximum number of own properties in any single object. Default: 10000. */
  readonly maxObjectKeys?: number | undefined;
  /** Require root value to be a plain JSON object (`{...}`). Default: false. */
  readonly requirePlainObjectRoot?: boolean | undefined;
  /** Reject `__proto__`, `constructor`, and `prototype` keys anywhere in payload. Default: true. */
  readonly rejectUnsafeKeys?: boolean | undefined;
}

export type JsonParseResult<T = unknown> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly diagnostics: readonly DockDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly diagnostics: readonly DockDiagnostic[];
    };

function indexToLineColumn(text: string, index: number): { readonly line: number; readonly column: number } {
  const clamped = Math.max(0, Math.min(index, text.length));
  let line = 1;
  let column = 1;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function locateJsonSyntaxError(text: string): { readonly line: number; readonly column: number } {
  let pos = 0;
  let line = 1;
  let column = 1;
  const here = (): { readonly line: number; readonly column: number } => ({ line, column });
  const advance = (): string => {
    const ch = text.charAt(pos);
    pos += 1;
    if (ch === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return ch;
  };
  const skipWs = (): void => {
    while (pos < text.length) {
      const ch = text.charAt(pos);
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        advance();
      } else {
        break;
      }
    }
  };
  const scanString = (): boolean => {
    advance();
    while (pos < text.length) {
      const ch = advance();
      if (ch === '"') {
        return true;
      }
      if (ch === "\\" && pos < text.length) {
        advance();
        continue;
      }
      if (ch === "\n" || ch === "\r") {
        return false;
      }
    }
    return false;
  };
  const scanValue = (depth: number): { readonly line: number; readonly column: number } | null => {
    if (depth > 256) {
      return here();
    }
    skipWs();
    if (pos >= text.length) {
      return here();
    }
    const ch = text.charAt(pos);
    if (ch === '"') {
      return scanString() ? null : here();
    }
    if (ch === "{") {
      advance();
      skipWs();
      if (text.charAt(pos) === "}") {
        advance();
        return null;
      }
      while (pos < text.length) {
        skipWs();
        if (text.charAt(pos) !== '"') {
          return here();
        }
        if (!scanString()) {
          return here();
        }
        skipWs();
        if (text.charAt(pos) !== ":") {
          return here();
        }
        advance();
        const valErr = scanValue(depth + 1);
        if (valErr !== null) {
          return valErr;
        }
        skipWs();
        const sep = text.charAt(pos);
        if (sep === "}") {
          advance();
          return null;
        }
        if (sep === ",") {
          advance();
          continue;
        }
        return here();
      }
      return here();
    }
    if (ch === "[") {
      advance();
      skipWs();
      if (text.charAt(pos) === "]") {
        advance();
        return null;
      }
      while (pos < text.length) {
        const valErr = scanValue(depth + 1);
        if (valErr !== null) {
          return valErr;
        }
        skipWs();
        const sep = text.charAt(pos);
        if (sep === "]") {
          advance();
          return null;
        }
        if (sep === ",") {
          advance();
          continue;
        }
        return here();
      }
      return here();
    }
    if (text.startsWith("true", pos)) {
      for (let i = 0; i < 4; i += 1) advance();
      return null;
    }
    if (text.startsWith("false", pos)) {
      for (let i = 0; i < 5; i += 1) advance();
      return null;
    }
    if (text.startsWith("null", pos)) {
      for (let i = 0; i < 4; i += 1) advance();
      return null;
    }
    const numMatch = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(pos));
    if (numMatch !== null) {
      for (let i = 0; i < numMatch[0].length; i += 1) advance();
      return null;
    }
    return here();
  };
  const err = scanValue(0);
  if (err !== null) {
    return err;
  }
  skipWs();
  return here();
}

function extractJsonErrorLocation(
  text: string,
  error: unknown,
): { readonly line?: number; readonly column?: number } {
  if (error instanceof Error) {
    const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(error.message);
    if (lineColMatch?.[1] !== undefined && lineColMatch[2] !== undefined) {
      return {
        line: Number(lineColMatch[1]),
        column: Number(lineColMatch[2]),
      };
    }
    const posMatch = /position\s+(\d+)/i.exec(error.message);
    if (posMatch?.[1] !== undefined) {
      return indexToLineColumn(text, Number(posMatch[1]));
    }
  }
  return locateJsonSyntaxError(text);
}

interface SanitizeLimits {
  readonly maxDepth: number;
  readonly maxArrayLength: number;
  readonly maxObjectKeys: number;
  readonly rejectUnsafeKeys: boolean;
}

function sanitizeJsonValue(
  value: unknown,
  path: string,
  depth: number,
  limits: SanitizeLimits,
  diagnostics: DockDiagnostic[],
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string } {
  if (depth > limits.maxDepth) {
    const message = `JSON nesting depth exceeded maximum allowed depth (${String(limits.maxDepth)}) at "${path}".`;
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "JSON_MAX_DEPTH_EXCEEDED",
        message,
        path,
      }),
    );
    return { ok: false, message };
  }

  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return { ok: true, value };
  }

  if (Array.isArray(value)) {
    if (value.length > limits.maxArrayLength) {
      const message = `JSON array length (${String(value.length)}) exceeded maximum allowed (${String(limits.maxArrayLength)}) at "${path}".`;
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "JSON_MAX_ARRAY_LENGTH",
          message,
          path,
        }),
      );
      return { ok: false, message };
    }

    const out: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const child = sanitizeJsonValue(value[i], `${path}[${String(i)}]`, depth + 1, limits, diagnostics);
      if (!child.ok) {
        return child;
      }
      out.push(child.value);
    }
    return { ok: true, value: out };
  }

  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length > limits.maxObjectKeys) {
      const message = `JSON object key count (${String(keys.length)}) exceeded maximum allowed (${String(limits.maxObjectKeys)}) at "${path}".`;
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "JSON_MAX_OBJECT_KEYS",
          message,
          path,
        }),
      );
      return { ok: false, message };
    }

    const out: Record<string, unknown> = {};
    for (const key of keys) {
      if (!hasOwnKey(value, key)) {
        continue;
      }
      const childPath = path === "$" ? `$.${key}` : `${path}.${key}`;
      if (isUnsafeObjectKey(key)) {
        if (limits.rejectUnsafeKeys) {
          const message = `Disallowed prototype-related object key "${key}" at "${childPath}".`;
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "JSON_UNSAFE_KEY",
              message,
              path: childPath,
              suggestion: `Remove or rename the "${key}" key.`,
            }),
          );
          return { ok: false, message };
        }
        continue;
      }

      const child = sanitizeJsonValue(value[key], childPath, depth + 1, limits, diagnostics);
      if (!child.ok) {
        return child;
      }
      safeDefineProperty(out, key, child.value);
    }
    return { ok: true, value: out };
  }

  return { ok: true, value };
}

export function parseJson<T = unknown>(
  input: string,
  options: JsonParseOptions = {},
): JsonParseResult<T> {
  if (typeof input !== "string") {
    const message = "JSON input must be a string.";
    return {
      ok: false,
      error: message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "JSON_INVALID_INPUT",
          message,
          path: "$",
        }),
      ],
    };
  }

  const maxBytes = options.maxBytes ?? DEFAULT_MAX_PARSE_BYTES;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_PARSE_DEPTH;
  const maxArrayLength = options.maxArrayLength ?? DEFAULT_MAX_ARRAY_LENGTH;
  const maxObjectKeys = options.maxObjectKeys ?? DEFAULT_MAX_OBJECT_KEYS;
  const rejectUnsafeKeys = options.rejectUnsafeKeys ?? true;

  const byteLength = new TextEncoder().encode(input).byteLength;
  if (byteLength > maxBytes) {
    const message = `JSON input (${String(byteLength)} bytes) exceeds maximum allowed limit (${String(maxBytes)} bytes).`;
    return {
      ok: false,
      error: message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "JSON_INPUT_TOO_LARGE",
          message,
          path: "$",
        }),
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch (error) {
    const loc = extractJsonErrorLocation(input, error);
    const detail = error instanceof Error ? error.message : String(error);
    const message = `Invalid JSON syntax: ${detail}`;
    return {
      ok: false,
      error: message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "JSON_SYNTAX_ERROR",
          message,
          path: "$",
          line: loc.line,
          column: loc.column,
        }),
      ],
    };
  }

  const diagnostics: DockDiagnostic[] = [];
  const sanitized = sanitizeJsonValue(
    parsed,
    "$",
    0,
    { maxDepth, maxArrayLength, maxObjectKeys, rejectUnsafeKeys },
    diagnostics,
  );
  if (!sanitized.ok) {
    return {
      ok: false,
      error: sanitized.message,
      diagnostics,
    };
  }

  if (options.requirePlainObjectRoot === true && !isPlainObject(sanitized.value)) {
    const message = "JSON root value must be a plain object.";
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "JSON_ROOT_NOT_OBJECT",
        message,
        path: "$",
      }),
    );
    return {
      ok: false,
      error: message,
      diagnostics,
    };
  }

  return {
    ok: true,
    value: sanitized.value as T,
    diagnostics,
  };
}

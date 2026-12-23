/**
 * Neuro SAN parameter and `sly_data` JSON Schema subset linter.
 */

import { createDiagnostic, summarizeDiagnostics, type DockDiagnostic, type ValidationResult } from "../diagnostics.js";
import { hasOwnKey, isPlainObject, isUnsafeObjectKey } from "../shared/safe-object.js";
import { resolveCommondefs } from "./commondefs.js";
import { NEURO_SAN_SUPPORTED_TYPES, type NeuroSanLinterOptions } from "./validation-types.js";

const SUPPORTED_TYPE_SET: ReadonlySet<string> = new Set<string>(NEURO_SAN_SUPPORTED_TYPES);
const FIELD_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const UNSUPPORTED_COMPOSITE_KEYWORDS = ["anyOf", "oneOf", "allOf", "$ref", "not"] as const;
const IGNORED_SCHEMA_KEYWORDS = [
  "additionalProperties",
  "format",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "uniqueItems",
  "$schema",
  "$id",
] as const;

const RESERVED_PYDANTIC_EXACT = new Set(["model_config", "parameters"]);
const RESERVED_PYDANTIC_PREFIXES = ["model_dump", "model_validate"] as const;

export function isReservedNeuroSanFieldName(name: string): boolean {
  if (RESERVED_PYDANTIC_EXACT.has(name) || isUnsafeObjectKey(name)) {
    return true;
  }
  return RESERVED_PYDANTIC_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function checkUnsupportedAndIgnoredKeywords(
  node: Record<string, unknown>,
  path: string,
  diagnostics: DockDiagnostic[],
): void {
  for (const kw of UNSUPPORTED_COMPOSITE_KEYWORDS) {
    if (hasOwnKey(node, kw) && node[kw] !== undefined) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NEUROSAN_UNSUPPORTED_COMPOSITE_SCHEMA",
          message: `Unsupported JSON Schema composite keyword "${kw}" at "${path}". Neuro SAN requires concrete explicit types without composition keywords.`,
          path: `${path}.${kw}`,
        }),
      );
    }
  }

  for (const kw of IGNORED_SCHEMA_KEYWORDS) {
    if (hasOwnKey(node, kw) && node[kw] !== undefined) {
      diagnostics.push(
        createDiagnostic({
          severity: "warning",
          code: "NEUROSAN_IGNORED_SCHEMA_KEYWORD",
          message: `JSON Schema keyword "${kw}" at "${path}" is not enforced by Neuro SAN runtime models.`,
          path: `${path}.${kw}`,
        }),
      );
    }
  }
}

function validateRequiredArray(
  node: Record<string, unknown>,
  propertiesObj: Record<string, unknown> | undefined,
  path: string,
  diagnostics: DockDiagnostic[],
): void {
  if (!hasOwnKey(node, "required") || node["required"] === undefined) {
    return;
  }

  const required = node["required"];
  const reqPath = `${path}.required`;
  if (!Array.isArray(required)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_INVALID_REQUIRED",
        message: `"required" at "${reqPath}" must be an array of property names.`,
        path: reqPath,
      }),
    );
    return;
  }

  const seen = new Set<string>();
  for (let i = 0; i < required.length; i += 1) {
    const item: unknown = required[i];
    const itemPath = `${reqPath}[${String(i)}]`;
    if (typeof item !== "string" || item.length === 0) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NEUROSAN_INVALID_REQUIRED",
          message: `Entry at "${itemPath}" must be a non-empty string property name.`,
          path: itemPath,
        }),
      );
      continue;
    }

    if (item === "parameters") {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NEUROSAN_NESTED_PARAMETERS_FORBIDDEN",
          message: `Required field name "parameters" at "${itemPath}" is forbidden.`,
          path: itemPath,
        }),
      );
    }

    if (seen.has(item)) {
      diagnostics.push(
        createDiagnostic({
          severity: "warning",
          code: "NEUROSAN_DUPLICATE_REQUIRED",
          message: `Duplicate required property "${item}" at "${itemPath}".`,
          path: itemPath,
        }),
      );
    }
    seen.add(item);

    if (propertiesObj === undefined || !hasOwnKey(propertiesObj, item)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NEUROSAN_MISSING_REQUIRED_PROPERTY",
          message: `Required property "${item}" at "${itemPath}" is not defined in sibling "properties".`,
          path: itemPath,
          suggestion: `Define "${item}" inside "${path}.properties" or remove it from "required".`,
        }),
      );
    }
  }
}

function validatePropertiesMap(
  node: Record<string, unknown>,
  path: string,
  depth: number,
  maxDepth: number,
  diagnostics: DockDiagnostic[],
): void {
  let propertiesObj: Record<string, unknown> | undefined;

  if (hasOwnKey(node, "properties") && node["properties"] !== undefined) {
    const rawProps = node["properties"];
    const propsPath = `${path}.properties`;
    if (!isPlainObject(rawProps)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NEUROSAN_PROPERTIES_NOT_OBJECT",
          message: `"properties" at "${propsPath}" must be a plain object.`,
          path: propsPath,
        }),
      );
    } else {
      propertiesObj = rawProps;
      for (const propName of Object.keys(rawProps)) {
        const propPath = `${propsPath}.${propName}`;
        if (propName === "parameters") {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NEUROSAN_NESTED_PARAMETERS_FORBIDDEN",
              message: `Nested property named "parameters" at "${propPath}" is forbidden by Neuro SAN.`,
              path: propPath,
            }),
          );
          continue;
        }

        if (isReservedNeuroSanFieldName(propName)) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NEUROSAN_RESERVED_FIELD_NAME",
              message: `Property name "${propName}" at "${propPath}" uses a reserved Pydantic/runtime identifier.`,
              path: propPath,
            }),
          );
        } else if (propName.startsWith("_") || !FIELD_NAME_RE.test(propName)) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "NEUROSAN_INVALID_FIELD_NAME",
              message: `Invalid parameter field name "${propName}" at "${propPath}". Names must start with an ASCII letter and contain only letters, digits, or underscores.`,
              path: propPath,
            }),
          );
        }

        validatePropertySchema(rawProps[propName], propPath, depth + 1, maxDepth, diagnostics);
      }
    }
  }

  validateRequiredArray(node, propertiesObj, path, diagnostics);
}

function validatePropertySchema(
  rawNode: unknown,
  path: string,
  depth: number,
  maxDepth: number,
  diagnostics: DockDiagnostic[],
): void {
  if (depth > maxDepth) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_MAX_DEPTH_EXCEEDED",
        message: `Schema nesting depth exceeded maximum allowed (${String(maxDepth)}) at "${path}".`,
        path,
      }),
    );
    return;
  }

  if (!isPlainObject(rawNode)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_PROPERTY_NOT_OBJECT",
        message: `Property definition at "${path}" must be a plain object.`,
        path,
      }),
    );
    return;
  }

  if (hasOwnKey(rawNode, "parameters")) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_NESTED_PARAMETERS_FORBIDDEN",
        message: `Nested "parameters" key at "${path}.parameters" is forbidden by Neuro SAN.`,
        path: `${path}.parameters`,
      }),
    );
  }

  checkUnsupportedAndIgnoredKeywords(rawNode, path, diagnostics);

  const rawType = rawNode["type"];
  if (Array.isArray(rawType)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_UNION_TYPE_UNSUPPORTED",
        message: `Union type arrays (${JSON.stringify(rawType)}) at "${path}.type" are unsupported by Neuro SAN.`,
        path: `${path}.type`,
        suggestion: `Use a single type from: ${NEURO_SAN_SUPPORTED_TYPES.join(", ")}.`,
      }),
    );
    return;
  }

  if (rawType === undefined) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_MISSING_TYPE",
        message: `Property schema at "${path}" is missing a required "type" field.`,
        path: `${path}.type`,
        suggestion: `Set "type" to one of: ${NEURO_SAN_SUPPORTED_TYPES.join(", ")}.`,
      }),
    );
    return;
  }

  if (typeof rawType !== "string" || !SUPPORTED_TYPE_SET.has(rawType)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_UNSUPPORTED_TYPE",
        message: `Unsupported schema type ${JSON.stringify(rawType)} at "${path}.type".`,
        path: `${path}.type`,
        suggestion: `Supported types: ${NEURO_SAN_SUPPORTED_TYPES.join(", ")}.`,
      }),
    );
    return;
  }

  if (rawType === "array") {
    if (!hasOwnKey(rawNode, "items") || !isPlainObject(rawNode["items"])) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "NEUROSAN_ARRAY_MISSING_ITEMS",
          message: `Array property at "${path}" must define a valid "items" schema object.`,
          path: `${path}.items`,
        }),
      );
      return;
    }
    validatePropertySchema(rawNode["items"], `${path}.items`, depth + 1, maxDepth, diagnostics);
    return;
  }

  if (rawType === "object") {
    validatePropertiesMap(rawNode, path, depth, maxDepth, diagnostics);
    return;
  }

  if (hasOwnKey(rawNode, "properties") && rawNode["properties"] !== undefined) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_PROPERTIES_ON_NON_OBJECT",
        message: `Schema of type "${rawType}" at "${path}" cannot declare "properties".`,
        path: `${path}.properties`,
      }),
    );
  }
}

/**
 * Validates a standalone Neuro SAN object schema (`function.parameters`,
 * `sly_data_schema`, or `sly_data_output_schema`).
 */
export function lintNeuroSanSchema(
  schema: unknown,
  options: NeuroSanLinterOptions & { readonly pathPrefix?: string } = {},
): ValidationResult {
  const path = options.pathPrefix ?? "$";
  const maxDepth = options.maxSchemaDepth ?? 32;
  const requireRootTypeObject = options.requireRootTypeObject ?? true;
  const diagnostics: DockDiagnostic[] = [];

  if (!isPlainObject(schema)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_SCHEMA_NOT_OBJECT",
        message: `Neuro SAN schema at "${path}" must be a plain object.`,
        path,
      }),
    );
    return summarizeDiagnostics(diagnostics);
  }

  if (hasOwnKey(schema, "parameters")) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_NESTED_PARAMETERS_FORBIDDEN",
        message: `Nested "parameters" key at "${path}.parameters" is forbidden by Neuro SAN.`,
        path: `${path}.parameters`,
      }),
    );
  }

  checkUnsupportedAndIgnoredKeywords(schema, path, diagnostics);

  const rootType = schema["type"];
  if (Array.isArray(rootType)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_UNION_TYPE_UNSUPPORTED",
        message: `Top-level union type at "${path}.type" is unsupported; expected "object".`,
        path: `${path}.type`,
      }),
    );
  } else if (requireRootTypeObject && rootType !== "object") {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_ROOT_TYPE_NOT_OBJECT",
        message: `Top-level schema at "${path}" must declare "type": "object".`,
        path: `${path}.type`,
      }),
    );
  } else if (!requireRootTypeObject && rootType !== undefined && rootType !== "object") {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_ROOT_TYPE_NOT_OBJECT",
        message: `Top-level schema type at "${path}" must be "object" when specified.`,
        path: `${path}.type`,
      }),
    );
  }

  validatePropertiesMap(schema, path, 0, maxDepth, diagnostics);
  return summarizeDiagnostics(diagnostics);
}

/**
 * Resolves `commondefs` (if present) and runs `lintNeuroSanSchema` on every
 * `function.parameters`, `sly_data_schema`, and `sly_data_output_schema` in a network.
 */
export function lintNetworkSchemas(
  network: unknown,
  options: NeuroSanLinterOptions = {},
): ValidationResult {
  const diagnostics: DockDiagnostic[] = [];
  if (!isPlainObject(network)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "NEUROSAN_NETWORK_NOT_OBJECT",
        message: "Network document passed to NeuroSanLinter must be a plain object.",
        path: "$",
      }),
    );
    return summarizeDiagnostics(diagnostics);
  }

  const commondefsResult = resolveCommondefs(network);
  diagnostics.push(...commondefsResult.diagnostics);
  const resolved = commondefsResult.resolvedNetwork;

  if (hasOwnKey(resolved, "sly_data_schema") && resolved["sly_data_schema"] !== undefined) {
    diagnostics.push(
      ...lintNeuroSanSchema(resolved["sly_data_schema"], {
        ...options,
        pathPrefix: "$.sly_data_schema",
      }).diagnostics,
    );
  }

  if (
    hasOwnKey(resolved, "sly_data_output_schema") &&
    resolved["sly_data_output_schema"] !== undefined
  ) {
    diagnostics.push(
      ...lintNeuroSanSchema(resolved["sly_data_output_schema"], {
        ...options,
        pathPrefix: "$.sly_data_output_schema",
      }).diagnostics,
    );
  }

  const tools = resolved["tools"];
  if (Array.isArray(tools)) {
    for (let i = 0; i < tools.length; i += 1) {
      const tool: unknown = tools[i];
      if (!isPlainObject(tool)) {
        continue;
      }
      const toolPath = `$.tools[${String(i)}]`;
      const fn = tool["function"];
      if (isPlainObject(fn) && hasOwnKey(fn, "parameters") && fn["parameters"] !== undefined) {
        diagnostics.push(
          ...lintNeuroSanSchema(fn["parameters"], {
            ...options,
            pathPrefix: `${toolPath}.function.parameters`,
          }).diagnostics,
        );
      }
      if (isPlainObject(fn) && hasOwnKey(fn, "sly_data_schema") && fn["sly_data_schema"] !== undefined) {
        diagnostics.push(
          ...lintNeuroSanSchema(fn["sly_data_schema"], {
            ...options,
            pathPrefix: `${toolPath}.function.sly_data_schema`,
          }).diagnostics,
        );
      }
      if (hasOwnKey(tool, "sly_data_schema") && tool["sly_data_schema"] !== undefined) {
        diagnostics.push(
          ...lintNeuroSanSchema(tool["sly_data_schema"], {
            ...options,
            pathPrefix: `${toolPath}.sly_data_schema`,
          }).diagnostics,
        );
      }
      if (
        hasOwnKey(tool, "sly_data_output_schema") &&
        tool["sly_data_output_schema"] !== undefined
      ) {
        diagnostics.push(
          ...lintNeuroSanSchema(tool["sly_data_output_schema"], {
            ...options,
            pathPrefix: `${toolPath}.sly_data_output_schema`,
          }).diagnostics,
        );
      }
    }
  }

  return summarizeDiagnostics(diagnostics);
}

export class NeuroSanLinter {
  private readonly defaultOptions: NeuroSanLinterOptions;

  constructor(defaultOptions: NeuroSanLinterOptions = {}) {
    this.defaultOptions = defaultOptions;
  }

  lintSchema(
    schema: unknown,
    options: NeuroSanLinterOptions & { readonly pathPrefix?: string } = {},
  ): ValidationResult {
    return lintNeuroSanSchema(schema, { ...this.defaultOptions, ...options });
  }

  lintNetwork(network: unknown, options: NeuroSanLinterOptions = {}): ValidationResult {
    return lintNetworkSchemas(network, { ...this.defaultOptions, ...options });
  }
}

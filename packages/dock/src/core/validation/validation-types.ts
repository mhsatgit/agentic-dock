/**
 * Validation types for Neuro SAN schemas, commondefs resolution,
 * and Open Agentic Web MVP 0.3 network structural validation.
 */

export type {
  DiagnosticInput,
  DiagnosticSeverity,
  DockDiagnostic,
  ValidationResult,
} from "../diagnostics.js";
export { createDiagnostic, summarizeDiagnostics } from "../diagnostics.js";
import type { DockDiagnostic, ValidationResult } from "../diagnostics.js";

export const NEURO_SAN_SUPPORTED_TYPES = [
  "string",
  "int",
  "integer",
  "float",
  "number",
  "bool",
  "boolean",
  "array",
  "object",
] as const;

export type NeuroSanType = (typeof NEURO_SAN_SUPPORTED_TYPES)[number];

export type ToolKind = "llm_agent" | "coded_tool" | "toolbox";

export interface ClassifiedToolEntry {
  readonly index: number;
  readonly name: string;
  readonly kind: ToolKind;
  readonly entry: Readonly<Record<string, unknown>>;
}

export interface CommondefsResolutionOptions {
  /** Maximum depth for chained commondefs substitutions. Default: 16. */
  readonly maxSubstitutionDepth?: number | undefined;
  /** Treat unresolved `{identifier}` tokens in prose fields even without `commondefs` as errors. Default: false. */
  readonly strictUnresolvedPlaceholders?: boolean | undefined;
}

export interface CommondefsResolutionResult {
  readonly ok: boolean;
  readonly resolvedNetwork: Record<string, unknown>;
  readonly diagnostics: readonly DockDiagnostic[];
}

export interface NeuroSanLinterOptions {
  /** Require top-level schema `type` to be `"object"`. Default: true. */
  readonly requireRootTypeObject?: boolean | undefined;
  /** Maximum nested schema recursion depth. Default: 32. */
  readonly maxSchemaDepth?: number | undefined;
}

export interface NetworkValidatorOptions {
  /** Expected front-man name declared in `agent-manifest.json`, if known. */
  readonly expectedFrontMan?: string | undefined;
  /** Resolved links map for verifying symbolic `/peer` references when available. */
  readonly knownLinks?: Readonly<Record<string, unknown>> | undefined;
  /** Whether to resolve `commondefs` before schema and network checks. Default: true. */
  readonly resolveCommondefsFirst?: boolean | undefined;
  /** Options forwarded to `commondefs` resolution. */
  readonly commondefsOptions?: CommondefsResolutionOptions | undefined;
  /** Options forwarded to `NeuroSanLinter`. */
  readonly neuroSanOptions?: NeuroSanLinterOptions | undefined;
  /** Allow loopback `http://` URLs in peer tool references. Default: true. */
  readonly allowLoopbackHttp?: boolean | undefined;
  /** Allow non-loopback `http://` URLs in peer tool references. Default: false. */
  readonly allowInsecureHttp?: boolean | undefined;
}

export interface NetworkValidationResult extends ValidationResult {
  readonly resolvedNetwork?: Record<string, unknown>;
  readonly frontMan?: string;
  readonly tools: readonly ClassifiedToolEntry[];
}

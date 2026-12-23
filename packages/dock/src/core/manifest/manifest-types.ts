/**
 * Type definitions for Open Agentic Web MVP Profile 0.3 `agent-manifest.json`.
 */

import type { DockDiagnostic } from "../diagnostics.js";
import type { SafeFetchOptions } from "../shared/safe-fetch.js";

export interface ManifestNetworkEntry {
  readonly name: string;
  readonly front_man: string;
  readonly hocon: string;
  readonly description?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly sample_queries?: readonly string[] | undefined;
  readonly [key: string]: unknown;
}

export interface ManifestLlmRouterConfig {
  readonly provider?: string | undefined;
  readonly model?: string | undefined;
  readonly endpoint?: string | undefined;
  readonly [key: string]: unknown;
}

export interface ManifestPeerPolicyConfig {
  readonly mode?: string | undefined;
  readonly allow_cross_origin?: boolean | undefined;
  readonly [key: string]: unknown;
}

export interface AgentManifest {
  readonly networks: readonly ManifestNetworkEntry[];
  readonly llm_router?: ManifestLlmRouterConfig | undefined;
  readonly allowed_peers?: readonly string[] | undefined;
  readonly peer_policy?: ManifestPeerPolicyConfig | undefined;
  readonly brand?: Readonly<Record<string, unknown>> | undefined;
  readonly actions?: Readonly<Record<string, unknown>> | undefined;
  readonly linking?: Readonly<Record<string, unknown>> | undefined;
  readonly agent_mcp?: Readonly<Record<string, unknown>> | undefined;
  readonly deployment?: Readonly<Record<string, unknown>> | undefined;
  readonly coded_tools?: Readonly<Record<string, unknown>> | undefined;
  readonly theme?: Readonly<Record<string, unknown>> | undefined;
  readonly welcome?: Readonly<Record<string, unknown>> | undefined;
  readonly [key: string]: unknown;
}

export interface ManifestLoadOptions extends SafeFetchOptions {
  /** Maximum number of networks accepted in a manifest. Official MVP 0.3 Stage 1 limit: 20. */
  readonly maxNetworks?: number | undefined;
  /** Maximum JSON nesting depth. Default: 64. */
  readonly maxJsonDepth?: number | undefined;
}

export interface ManifestLoadSuccess {
  readonly ok: true;
  readonly manifestUrl: string;
  readonly siteBaseUrl: string;
  readonly manifest: AgentManifest;
  readonly resolvedHoconUrls: Readonly<Record<string, string>>;
  readonly diagnostics: readonly DockDiagnostic[];
}

export interface ManifestLoadFailure {
  readonly ok: false;
  readonly manifestUrl: string;
  readonly error: string;
  readonly diagnostics: readonly DockDiagnostic[];
}

export type ManifestLoadResult = ManifestLoadSuccess | ManifestLoadFailure;

export interface ResolveNetworkOptions {
  /** Optional site base URL used to resolve `network.hocon` when passing a raw manifest directly. */
  readonly siteBaseUrl?: string | undefined;
  /** Whether omitting `networkName` may select `manifest.networks[0]`. Default: true. */
  readonly allowDefaultFirst?: boolean | undefined;
  /** Allow loopback `http://` URLs during resolution. Default: true. */
  readonly allowLoopbackHttp?: boolean | undefined;
  /** Allow non-loopback `http://` URLs during resolution. Default: false. */
  readonly allowInsecureHttp?: boolean | undefined;
}

export type ResolveNetworkResult =
  | {
      readonly ok: true;
      readonly network: ManifestNetworkEntry;
      readonly resolvedHoconUrl?: string | undefined;
      readonly selectionMode: "explicit" | "default-first";
      readonly diagnostics: readonly DockDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly diagnostics: readonly DockDiagnostic[];
    };

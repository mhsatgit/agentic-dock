/**
 * High-level loading and pre-execution validation pipeline:
 * ManifestLoader -> Network selection -> URL resolution -> (optional LinksResolver)
 * -> Bounded fetch -> JSON/HOCON parse -> Commondefs resolution -> NetworkValidator + NeuroSanLinter.
 */

import { summarizeDiagnostics, type DockDiagnostic, type ValidationResult } from "./diagnostics.js";
import { LinksResolver, loadLinks } from "./links/links-resolver.js";
import type {
  LinksLoadOptions,
  LinksResolverOptions,
  ResolvedNetworkLinks,
} from "./links/links-types.js";
import { loadManifest, resolveNetwork } from "./manifest/manifest-loader.js";
import type {
  AgentManifest,
  ManifestLoadOptions,
  ManifestNetworkEntry,
} from "./manifest/manifest-types.js";
import { parseHocon, type HoconParseOptions } from "./parser/hocon-parser.js";
import { parseJson, type JsonParseOptions } from "./parser/json-parser.js";
import { safeFetchText, type SafeFetchOptions } from "./shared/safe-fetch.js";
import { hasOwnKey, isPlainObject, safeDefineProperty } from "./shared/safe-object.js";
import { validateNetwork } from "./validation/network-validator.js";
import type {
  ClassifiedToolEntry,
  NetworkValidationResult,
  NetworkValidatorOptions,
} from "./validation/validation-types.js";

export type PipelineFailureStage =
  | "manifest"
  | "network-selection"
  | "links"
  | "fetch"
  | "parse"
  | "validation";

export interface LoadAndValidateNetworkOptions extends SafeFetchOptions {
  /** Override options specifically for manifest loading. */
  readonly manifestOptions?: ManifestLoadOptions | undefined;
  /** Whether to also load `links.json` and resolve peer references. Default: false. */
  readonly resolveLinks?: boolean | undefined;
  /** When `resolveLinks` is true, fail if `links.json` returns HTTP 404. Default: false. */
  readonly requireLinks?: boolean | undefined;
  /** Override options for `LinksResolver` / `loadLinks`. */
  readonly linksOptions?: (LinksLoadOptions & LinksResolverOptions) | undefined;
  /** Explicit parser format override (`"auto"` tries JSON first unless path ends in `.hocon`). */
  readonly parseFormat?: "auto" | "json" | "hocon" | undefined;
  /** Options forwarded to `parseJson` / `parseHocon`. */
  readonly parseOptions?: (JsonParseOptions & HoconParseOptions) | undefined;
  /** Options forwarded to `validateNetwork`. */
  readonly validatorOptions?: NetworkValidatorOptions | undefined;
}

export interface ValidatedNetworkPayload {
  readonly manifest: AgentManifest;
  readonly siteBaseUrl: string;
  readonly networkEntry: ManifestNetworkEntry;
  readonly networkUrl: string;
  readonly format: "json" | "hocon";
  readonly rawNetwork: Record<string, unknown>;
  readonly resolvedNetwork: Record<string, unknown>;
  readonly frontMan?: string;
  readonly tools: readonly ClassifiedToolEntry[];
  readonly links?: ResolvedNetworkLinks;
}

export interface LoadAndValidateNetworkSuccess {
  readonly ok: true;
  readonly data: ValidatedNetworkPayload;
  readonly validation: NetworkValidationResult;
  readonly diagnostics: readonly DockDiagnostic[];
}

export interface LoadAndValidateNetworkFailure {
  readonly ok: false;
  readonly stage: PipelineFailureStage;
  readonly error: string;
  readonly manifest?: AgentManifest;
  readonly networkEntry?: ManifestNetworkEntry;
  readonly networkUrl?: string;
  readonly format?: "json" | "hocon";
  readonly rawNetwork?: Record<string, unknown>;
  readonly links?: ResolvedNetworkLinks;
  readonly validation?: ValidationResult;
  readonly diagnostics: readonly DockDiagnostic[];
}

export type LoadAndValidateNetworkResult =
  | LoadAndValidateNetworkSuccess
  | LoadAndValidateNetworkFailure;

function parseNetworkPayload(
  rawText: string,
  networkUrl: string,
  parseFormat: "auto" | "json" | "hocon",
  parseOptions: JsonParseOptions & HoconParseOptions = {},
):
  | { readonly ok: true; readonly format: "json" | "hocon"; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly error: string; readonly diagnostics: readonly DockDiagnostic[] } {
  const pathWithoutQuery = networkUrl.split("?")[0]?.split("#")[0] ?? networkUrl;
  const isHoconExtension = /\.hocon$/i.test(pathWithoutQuery);

  if (parseFormat === "hocon" || (parseFormat === "auto" && isHoconExtension)) {
    const hoconResult = parseHocon<Record<string, unknown>>(rawText, {
      ...parseOptions,
      requireObjectRoot: true,
    });
    if (!hoconResult.ok) {
      return hoconResult;
    }
    return { ok: true, format: "hocon", value: hoconResult.value };
  }

  const jsonResult = parseJson<Record<string, unknown>>(rawText, {
    ...parseOptions,
    requirePlainObjectRoot: true,
  });
  if (jsonResult.ok) {
    return { ok: true, format: "json", value: jsonResult.value };
  }

  const primaryJsonCode = jsonResult.diagnostics[0]?.code;
  if (
    parseFormat === "json" ||
    primaryJsonCode === "JSON_INPUT_TOO_LARGE" ||
    primaryJsonCode === "JSON_MAX_DEPTH_EXCEEDED" ||
    primaryJsonCode === "JSON_UNSAFE_KEY" ||
    primaryJsonCode === "JSON_ROOT_NOT_OBJECT"
  ) {
    return jsonResult;
  }

  const fallbackHocon = parseHocon<Record<string, unknown>>(rawText, {
    ...parseOptions,
    requireObjectRoot: true,
  });
  if (fallbackHocon.ok) {
    return { ok: true, format: "hocon", value: fallbackHocon.value };
  }

  const hoconCode = fallbackHocon.diagnostics[0]?.code;
  if (
    hoconCode === "HOCON_UNSUPPORTED_INCLUDE" ||
    hoconCode === "HOCON_UNSUPPORTED_SUBSTITUTION" ||
    hoconCode === "HOCON_UNSUPPORTED_OPERATOR" ||
    hoconCode === "HOCON_UNSUPPORTED_DIRECTIVE" ||
    hoconCode === "HOCON_UNSAFE_KEY"
  ) {
    return fallbackHocon;
  }

  return fallbackHocon;
}

/**
 * Executes the complete Day 2 pre-execution pipeline for an agent network:
 * loads `agent-manifest.json`, resolves the requested network, fetches and parses
 * its JSON/HOCON network definition, resolves `commondefs`, and validates both
 * network structure and Neuro SAN parameter schemas.
 */
export async function loadAndValidateNetwork(
  manifestUrl: string,
  networkName?: string,
  options: LoadAndValidateNetworkOptions = {},
): Promise<LoadAndValidateNetworkResult> {
  const sharedFetchOptions: SafeFetchOptions = {
    fetchFn: options.fetchFn,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
    maxBytes: options.maxBytes,
    redirectPolicy: options.redirectPolicy,
    allowLoopbackHttp: options.allowLoopbackHttp,
    allowInsecureHttp: options.allowInsecureHttp,
  };

  const manifestResult = await loadManifest(manifestUrl, {
    ...sharedFetchOptions,
    ...options.manifestOptions,
  });

  if (!manifestResult.ok) {
    return {
      ok: false,
      stage: "manifest",
      error: manifestResult.error,
      diagnostics: manifestResult.diagnostics,
    };
  }

  const diagnostics: DockDiagnostic[] = [...manifestResult.diagnostics];

  const selection = resolveNetwork(manifestResult, networkName, {
    allowLoopbackHttp: options.allowLoopbackHttp,
    allowInsecureHttp: options.allowInsecureHttp,
  });

  if (!selection.ok || selection.resolvedHoconUrl === undefined) {
    const error = selection.ok
      ? "Resolved network is missing a valid HOCON/network URL."
      : selection.error;
    diagnostics.push(...selection.diagnostics);
    return {
      ok: false,
      stage: "network-selection",
      error,
      manifest: manifestResult.manifest,
      diagnostics,
    };
  }

  const networkEntry = selection.network;
  const networkUrl = selection.resolvedHoconUrl;

  let resolvedLinks: ResolvedNetworkLinks | undefined;
  let knownLinksMap: Record<string, unknown> | undefined;
  let activeLinksResolver: LinksResolver | undefined;

  if (options.resolveLinks === true) {
    const linksResult = await loadLinks(manifestResult.siteBaseUrl, {
      ...sharedFetchOptions,
      siteBaseUrl: manifestResult.siteBaseUrl,
      optional: options.requireLinks !== true,
      ...options.linksOptions,
    });

    if (!linksResult.ok) {
      diagnostics.push(...linksResult.diagnostics);
      return {
        ok: false,
        stage: "links",
        error: linksResult.error,
        manifest: manifestResult.manifest,
        networkEntry,
        networkUrl,
        diagnostics,
      };
    }

    diagnostics.push(...linksResult.diagnostics);
    activeLinksResolver = new LinksResolver({
      siteBaseUrl: manifestResult.siteBaseUrl,
      storage: options.linksOptions?.storage,
      allowRelativeTargets: options.linksOptions?.allowRelativeTargets,
      allowLoopbackHttp: options.allowLoopbackHttp,
      allowInsecureHttp: options.allowInsecureHttp,
    });
    activeLinksResolver.setPublishedDocument(linksResult.document, linksResult.siteBaseUrl);
    resolvedLinks = activeLinksResolver.resolveAll(networkEntry.name);
    diagnostics.push(...resolvedLinks.diagnostics);

    knownLinksMap = {};
    for (const ref of Object.keys(resolvedLinks.links)) {
      if (resolvedLinks.links[ref]?.resolved === true) {
        safeDefineProperty(knownLinksMap, ref, true);
      }
    }
  }

  const networkFetch = await safeFetchText(networkUrl, sharedFetchOptions);
  if (!networkFetch.ok) {
    diagnostics.push({
      severity: "error",
      code:
        networkFetch.code === "FETCH_HTTP_ERROR"
          ? "NETWORK_FETCH_HTTP_ERROR"
          : networkFetch.code,
      message: networkFetch.message,
      path: "$",
    });
    return {
      ok: false,
      stage: "fetch",
      error: networkFetch.message,
      manifest: manifestResult.manifest,
      networkEntry,
      networkUrl,
      ...(resolvedLinks !== undefined ? { links: resolvedLinks } : {}),
      diagnostics,
    };
  }

  const parseResult = parseNetworkPayload(
    networkFetch.text,
    networkFetch.url,
    options.parseFormat ?? "auto",
    options.parseOptions,
  );

  if (!parseResult.ok) {
    diagnostics.push(...parseResult.diagnostics);
    return {
      ok: false,
      stage: "parse",
      error: parseResult.error,
      manifest: manifestResult.manifest,
      networkEntry,
      networkUrl: networkFetch.url,
      ...(resolvedLinks !== undefined ? { links: resolvedLinks } : {}),
      diagnostics,
    };
  }

  const rawNetwork = parseResult.value;

  // Re-resolve including any inline links declared on the network itself
  if (
    activeLinksResolver !== undefined &&
    knownLinksMap !== undefined &&
    hasOwnKey(rawNetwork, "links") &&
    isPlainObject(rawNetwork["links"])
  ) {
    resolvedLinks = activeLinksResolver.resolveAll(
      networkEntry.name,
      rawNetwork["links"],
    );
    for (const ref of Object.keys(resolvedLinks.links)) {
      if (resolvedLinks.links[ref]?.resolved === true) {
        safeDefineProperty(knownLinksMap, ref, true);
      }
    }
  }

  const validation = validateNetwork(rawNetwork, {
    expectedFrontMan: networkEntry.front_man,
    knownLinks: knownLinksMap,
    allowLoopbackHttp: options.allowLoopbackHttp,
    allowInsecureHttp: options.allowInsecureHttp,
    ...options.validatorOptions,
  });

  diagnostics.push(...validation.diagnostics);

  if (!validation.valid) {
    const combinedValidation = summarizeDiagnostics(diagnostics);
    return {
      ok: false,
      stage: "validation",
      error: validation.errors[0]?.message ?? "Network validation failed.",
      manifest: manifestResult.manifest,
      networkEntry,
      networkUrl: networkFetch.url,
      format: parseResult.format,
      rawNetwork,
      ...(resolvedLinks !== undefined ? { links: resolvedLinks } : {}),
      validation: combinedValidation,
      diagnostics,
    };
  }

  const data: {
    manifest: AgentManifest;
    siteBaseUrl: string;
    networkEntry: ManifestNetworkEntry;
    networkUrl: string;
    format: "json" | "hocon";
    rawNetwork: Record<string, unknown>;
    resolvedNetwork: Record<string, unknown>;
    frontMan?: string;
    tools: readonly ClassifiedToolEntry[];
    links?: ResolvedNetworkLinks;
  } = {
    manifest: manifestResult.manifest,
    siteBaseUrl: manifestResult.siteBaseUrl,
    networkEntry,
    networkUrl: networkFetch.url,
    format: parseResult.format,
    rawNetwork,
    resolvedNetwork: validation.resolvedNetwork ?? rawNetwork,
    tools: validation.tools,
  };

  if (validation.frontMan !== undefined) {
    data.frontMan = validation.frontMan;
  }
  if (resolvedLinks !== undefined) {
    data.links = resolvedLinks;
  }

  return {
    ok: true,
    data,
    validation,
    diagnostics,
  };
}

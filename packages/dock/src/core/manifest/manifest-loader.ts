/**
 * Open Agentic Web MVP 0.3 `agent-manifest.json` loader and exact network resolver.
 */

import { createDiagnostic, type DockDiagnostic } from "../diagnostics.js";
import { parseJson } from "../parser/json-parser.js";
import { safeFetchText } from "../shared/safe-fetch.js";
import { hasOwnKey, isPlainObject, isUnsafeObjectKey, safeDefineProperty } from "../shared/safe-object.js";
import {
  deriveSiteBase,
  resolveResourceUrl,
  validateHttpUrl,
  type UrlValidationOptions,
} from "../shared/url-utils.js";
import type {
  AgentManifest,
  ManifestLoadOptions,
  ManifestLoadResult,
  ManifestLoadSuccess,
  ManifestNetworkEntry,
  ResolveNetworkOptions,
  ResolveNetworkResult,
} from "./manifest-types.js";

export const DEFAULT_MAX_MANIFEST_NETWORKS = 20;
const NETWORK_NAME_RE = /^[A-Za-z0-9_-]+$/;
const KNOWN_OBJECT_MANIFEST_FIELDS = [
  "llm_router",
  "peer_policy",
  "brand",
  "actions",
  "linking",
  "agent_mcp",
  "deployment",
  "coded_tools",
  "theme",
  "welcome",
] as const;

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function validateOptionalManifestFields(
  root: Record<string, unknown>,
  urlOptions: UrlValidationOptions,
  diagnostics: DockDiagnostic[],
): void {
  for (const field of KNOWN_OBJECT_MANIFEST_FIELDS) {
    if (!hasOwnKey(root, field) || root[field] === undefined) {
      continue;
    }
    const fieldValue = root[field];
    if (!isPlainObject(fieldValue)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_FIELD_TYPE",
          message: `Manifest field "${field}" must be a plain object when present.`,
          path: `$.${field}`,
        }),
      );
      continue;
    }

    if (field === "llm_router") {
      for (const endpointKey of ["endpoint", "url", "base_url"] as const) {
        const endpointVal = fieldValue[endpointKey];
        if (endpointVal !== undefined) {
          if (typeof endpointVal !== "string") {
            diagnostics.push(
              createDiagnostic({
                severity: "error",
                code: "MANIFEST_INVALID_FIELD_TYPE",
                message: `Manifest field "llm_router.${endpointKey}" must be a string.`,
                path: `$.llm_router.${endpointKey}`,
              }),
            );
          } else {
            const urlCheck = validateHttpUrl(endpointVal, urlOptions);
            if (!urlCheck.ok) {
              diagnostics.push(
                createDiagnostic({
                  severity: "error",
                  code: "MANIFEST_UNSAFE_URL",
                  message: `Invalid URL in "llm_router.${endpointKey}": ${urlCheck.message}`,
                  path: `$.llm_router.${endpointKey}`,
                }),
              );
            }
          }
        }
      }
    }
  }

  if (hasOwnKey(root, "allowed_peers") && root["allowed_peers"] !== undefined) {
    const peers = root["allowed_peers"];
    if (!isStringArray(peers)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_FIELD_TYPE",
          message: 'Manifest field "allowed_peers" must be an array of strings.',
          path: "$.allowed_peers",
        }),
      );
    } else {
      for (let i = 0; i < peers.length; i += 1) {
        const peer = peers[i];
        if (peer === undefined || peer.trim().length === 0) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "MANIFEST_INVALID_PEER_ENTRY",
              message: `Manifest "allowed_peers[${String(i)}]" must be a non-empty origin or peer URL.`,
              path: `$.allowed_peers[${String(i)}]`,
            }),
          );
          continue;
        }
        const peerUrlCheck = validateHttpUrl(peer, urlOptions);
        if (!peerUrlCheck.ok) {
          diagnostics.push(
            createDiagnostic({
              severity: "error",
              code: "MANIFEST_UNSAFE_PEER_URL",
              message: `Invalid peer entry at "allowed_peers[${String(i)}]": ${peerUrlCheck.message}`,
              path: `$.allowed_peers[${String(i)}]`,
            }),
          );
        }
      }
    }
  }
}

function validateAndNormalizeManifestObject(
  root: Record<string, unknown>,
  siteBaseUrl: string,
  options: ManifestLoadOptions,
): {
  readonly manifest?: AgentManifest;
  readonly resolvedHoconUrls?: Readonly<Record<string, string>>;
  readonly diagnostics: readonly DockDiagnostic[];
} {
  const diagnostics: DockDiagnostic[] = [];
  const maxNetworks = options.maxNetworks ?? DEFAULT_MAX_MANIFEST_NETWORKS;
  const urlOptions: UrlValidationOptions = {
    allowLoopbackHttp: options.allowLoopbackHttp,
    allowInsecureHttp: options.allowInsecureHttp,
  };

  if (!hasOwnKey(root, "networks") || root["networks"] === undefined) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "MANIFEST_MISSING_NETWORKS",
        message: 'Manifest must declare a non-empty "networks" array.',
        path: "$.networks",
      }),
    );
    return { diagnostics };
  }

  const rawNetworks = root["networks"];
  if (!Array.isArray(rawNetworks)) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "MANIFEST_INVALID_NETWORKS",
        message: 'Manifest field "networks" must be an array.',
        path: "$.networks",
      }),
    );
    return { diagnostics };
  }

  if (rawNetworks.length === 0) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "MANIFEST_EMPTY_NETWORKS",
        message: 'Manifest "networks" array must contain at least one network.',
        path: "$.networks",
      }),
    );
  }

  if (rawNetworks.length > maxNetworks) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "MANIFEST_TOO_MANY_NETWORKS",
        message: `Manifest declares ${String(rawNetworks.length)} networks, exceeding maximum allowed (${String(maxNetworks)}).`,
        path: "$.networks",
      }),
    );
  }

  const seenNames = new Set<string>();
  const resolvedHoconUrls: Record<string, string> = {};
  const validNetworks: ManifestNetworkEntry[] = [];

  for (let i = 0; i < rawNetworks.length; i += 1) {
    const entryPath = `$.networks[${String(i)}]`;
    const entry: unknown = rawNetworks[i];

    if (!isPlainObject(entry)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_NETWORK_ENTRY",
          message: `Network entry at ${entryPath} must be an object.`,
          path: entryPath,
        }),
      );
      continue;
    }

    const rawName = entry["name"];
    if (typeof rawName !== "string" || rawName.trim().length === 0) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_NETWORK_NAME",
          message: `Network entry at ${entryPath} must have a non-empty string "name".`,
          path: `${entryPath}.name`,
        }),
      );
    } else if (!NETWORK_NAME_RE.test(rawName)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_NETWORK_NAME",
          message: `Network name "${rawName}" contains invalid characters. Use only letters, digits, underscores, or hyphens.`,
          path: `${entryPath}.name`,
        }),
      );
    } else if (seenNames.has(rawName)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_DUPLICATE_NETWORK_NAME",
          message: `Duplicate network name "${rawName}" at ${entryPath}. Network names must be unique.`,
          path: `${entryPath}.name`,
        }),
      );
    } else {
      seenNames.add(rawName);
    }

    const rawFrontMan = entry["front_man"];
    if (typeof rawFrontMan !== "string" || rawFrontMan.trim().length === 0) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_FRONT_MAN",
          message: `Network entry at ${entryPath} must have a non-empty string "front_man".`,
          path: `${entryPath}.front_man`,
        }),
      );
    }

    const rawHocon = entry["hocon"];
    if (typeof rawHocon !== "string" || rawHocon.trim().length === 0) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_HOCON_URL",
          message: `Network entry at ${entryPath} must have a non-empty string "hocon" URL or relative path.`,
          path: `${entryPath}.hocon`,
        }),
      );
    } else {
      const hoconCheck = resolveResourceUrl(siteBaseUrl, rawHocon, urlOptions);
      if (!hoconCheck.ok) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "MANIFEST_UNSAFE_HOCON_URL",
            message: `Invalid "hocon" URL for network at ${entryPath}: ${hoconCheck.message}`,
            path: `${entryPath}.hocon`,
          }),
        );
      } else if (typeof rawName === "string" && rawName.length > 0 && !isUnsafeObjectKey(rawName)) {
        safeDefineProperty(resolvedHoconUrls, rawName, hoconCheck.href);
      }
    }

    if (hasOwnKey(entry, "description") && entry["description"] !== undefined && typeof entry["description"] !== "string") {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_FIELD_TYPE",
          message: `Network field "${entryPath}.description" must be a string when present.`,
          path: `${entryPath}.description`,
        }),
      );
    }

    if (hasOwnKey(entry, "tags") && entry["tags"] !== undefined && !isStringArray(entry["tags"])) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_FIELD_TYPE",
          message: `Network field "${entryPath}.tags" must be an array of strings when present.`,
          path: `${entryPath}.tags`,
        }),
      );
    }

    if (
      hasOwnKey(entry, "sample_queries") &&
      entry["sample_queries"] !== undefined &&
      !isStringArray(entry["sample_queries"])
    ) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_INVALID_FIELD_TYPE",
          message: `Network field "${entryPath}.sample_queries" must be an array of strings when present.`,
          path: `${entryPath}.sample_queries`,
        }),
      );
    }

    if (
      typeof rawName === "string" &&
      typeof rawFrontMan === "string" &&
      typeof rawHocon === "string"
    ) {
      validNetworks.push(entry as unknown as ManifestNetworkEntry);
    }
  }

  validateOptionalManifestFields(root, urlOptions, diagnostics);

  const hasErrors = diagnostics.some((d) => d.severity === "error");
  if (hasErrors) {
    return { diagnostics };
  }

  const manifest: Record<string, unknown> = {};
  for (const key of Object.keys(root)) {
    if (key === "networks" || isUnsafeObjectKey(key)) {
      continue;
    }
    safeDefineProperty(manifest, key, root[key]);
  }
  safeDefineProperty(manifest, "networks", validNetworks);

  return {
    manifest: manifest as unknown as AgentManifest,
    resolvedHoconUrls,
    diagnostics,
  };
}

/**
 * Loads and validates an Open Agentic Web MVP 0.3 `agent-manifest.json` file.
 */
export async function loadManifest(
  url: string,
  options: ManifestLoadOptions = {},
): Promise<ManifestLoadResult> {
  const urlOptions: UrlValidationOptions = {
    allowLoopbackHttp: options.allowLoopbackHttp,
    allowInsecureHttp: options.allowInsecureHttp,
  };

  const manifestUrlCheck = validateHttpUrl(url, urlOptions);
  if (!manifestUrlCheck.ok) {
    return {
      ok: false,
      manifestUrl: url,
      error: manifestUrlCheck.message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: manifestUrlCheck.code,
          message: manifestUrlCheck.message,
          path: "$",
        }),
      ],
    };
  }

  const fetchResult = await safeFetchText(manifestUrlCheck.href, options);
  if (!fetchResult.ok) {
    const code =
      fetchResult.code === "FETCH_HTTP_ERROR"
        ? "MANIFEST_HTTP_ERROR"
        : fetchResult.code;
    return {
      ok: false,
      manifestUrl: manifestUrlCheck.href,
      error: fetchResult.message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code,
          message: fetchResult.message,
          path: "$",
        }),
      ],
    };
  }

  const siteBaseCheck = deriveSiteBase(fetchResult.url, urlOptions);
  if (!siteBaseCheck.ok) {
    return {
      ok: false,
      manifestUrl: fetchResult.url,
      error: siteBaseCheck.message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: siteBaseCheck.code,
          message: siteBaseCheck.message,
          path: "$",
        }),
      ],
    };
  }

  const parsed = parseJson<Record<string, unknown>>(fetchResult.text, {
    maxBytes: options.maxBytes,
    maxDepth: options.maxJsonDepth,
    requirePlainObjectRoot: true,
    rejectUnsafeKeys: true,
  });

  if (!parsed.ok) {
    return {
      ok: false,
      manifestUrl: fetchResult.url,
      error: parsed.error,
      diagnostics: parsed.diagnostics,
    };
  }

  const validated = validateAndNormalizeManifestObject(
    parsed.value,
    siteBaseCheck.href,
    options,
  );

  if (validated.manifest === undefined || validated.resolvedHoconUrls === undefined) {
    const firstError = validated.diagnostics.find((d) => d.severity === "error");
    return {
      ok: false,
      manifestUrl: fetchResult.url,
      error: firstError?.message ?? "Manifest validation failed.",
      diagnostics: validated.diagnostics,
    };
  }

  return {
    ok: true,
    manifestUrl: fetchResult.url,
    siteBaseUrl: siteBaseCheck.href,
    manifest: validated.manifest,
    resolvedHoconUrls: validated.resolvedHoconUrls,
    diagnostics: validated.diagnostics,
  };
}

function isManifestLoadSuccess(
  source: AgentManifest | ManifestLoadSuccess,
): source is ManifestLoadSuccess {
  const candidate = source as { readonly ok?: unknown; readonly manifest?: unknown; readonly siteBaseUrl?: unknown };
  return (
    candidate.ok === true &&
    typeof candidate.siteBaseUrl === "string" &&
    isPlainObject(candidate.manifest)
  );
}

/**
 * Selects a network from a loaded manifest using exact case-sensitive matching.
 * Never silently falls back to `networks[0]` when `networkName` is explicitly provided.
 */
export function resolveNetwork(
  source: AgentManifest | ManifestLoadSuccess,
  networkName?: string,
  options: ResolveNetworkOptions = {},
): ResolveNetworkResult {
  let manifest: AgentManifest;
  let baseUrl: string | undefined = options.siteBaseUrl;
  let preResolvedUrls: Readonly<Record<string, string>> | undefined;

  if (isManifestLoadSuccess(source)) {
    manifest = source.manifest;
    baseUrl = baseUrl ?? source.siteBaseUrl;
    preResolvedUrls = source.resolvedHoconUrls;
  } else {
    manifest = source;
  }

  const rawNetworksList: unknown = manifest.networks;
  if (!Array.isArray(rawNetworksList) || manifest.networks.length === 0) {
    const message = "Manifest contains no networks to resolve.";
    return {
      ok: false,
      error: message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_EMPTY_NETWORKS",
          message,
          path: "$.networks",
        }),
      ],
    };
  }

  let selected: ManifestNetworkEntry | undefined;
  let selectionMode: "explicit" | "default-first";

  if (networkName !== undefined) {
    selectionMode = "explicit";
    if (typeof networkName !== "string" || networkName.trim().length === 0) {
      const message = "Requested network name cannot be empty.";
      return {
        ok: false,
        error: message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: "MANIFEST_INVALID_NETWORK_SELECTION",
            message,
            path: "$.networks",
          }),
        ],
      };
    }

    selected = manifest.networks.find((entry) => entry.name === networkName);
    if (selected === undefined) {
      const available = manifest.networks.map((entry) => entry.name).join(", ");
      const message = `Network "${networkName}" was not found in manifest.`;
      return {
        ok: false,
        error: message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: "MANIFEST_NETWORK_NOT_FOUND",
            message,
            path: "$.networks",
            suggestion: available.length > 0 ? `Available networks: ${available}` : undefined,
          }),
        ],
      };
    }
  } else {
    if (options.allowDefaultFirst === false) {
      const message = "Explicit network name is required (default-first selection disabled).";
      return {
        ok: false,
        error: message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: "MANIFEST_NETWORK_NAME_REQUIRED",
            message,
            path: "$.networks",
          }),
        ],
      };
    }
    selectionMode = "default-first";
    selected = manifest.networks[0];
  }

  if (selected === undefined) {
    const message = "Failed to select a network from manifest.";
    return {
      ok: false,
      error: message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "MANIFEST_NETWORK_NOT_FOUND",
          message,
          path: "$.networks",
        }),
      ],
    };
  }

  let resolvedHoconUrl: string | undefined;
  if (preResolvedUrls !== undefined && hasOwnKey(preResolvedUrls, selected.name)) {
    resolvedHoconUrl = preResolvedUrls[selected.name];
  } else if (baseUrl !== undefined) {
    const urlCheck = resolveResourceUrl(baseUrl, selected.hocon, {
      allowLoopbackHttp: options.allowLoopbackHttp,
      allowInsecureHttp: options.allowInsecureHttp,
    });
    if (!urlCheck.ok) {
      return {
        ok: false,
        error: urlCheck.message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: "MANIFEST_UNSAFE_HOCON_URL",
            message: urlCheck.message,
            path: "$.networks",
          }),
        ],
      };
    }
    resolvedHoconUrl = urlCheck.href;
  }

  return {
    ok: true,
    network: selected,
    resolvedHoconUrl,
    selectionMode,
    diagnostics: [],
  };
}

/**
 * Class wrapper around manifest loading and network resolution for stateful or DI usage.
 */
export class ManifestLoader {
  private readonly defaultOptions: ManifestLoadOptions;

  constructor(defaultOptions: ManifestLoadOptions = {}) {
    this.defaultOptions = defaultOptions;
  }

  async loadManifest(
    url: string,
    options: ManifestLoadOptions = {},
  ): Promise<ManifestLoadResult> {
    return loadManifest(url, { ...this.defaultOptions, ...options });
  }

  resolveNetwork(
    source: AgentManifest | ManifestLoadSuccess,
    networkName?: string,
    options: ResolveNetworkOptions = {},
  ): ResolveNetworkResult {
    return resolveNetwork(source, networkName, {
      allowLoopbackHttp: this.defaultOptions.allowLoopbackHttp,
      allowInsecureHttp: this.defaultOptions.allowInsecureHttp,
      ...options,
    });
  }
}

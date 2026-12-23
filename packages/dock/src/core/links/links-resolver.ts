/**
 * Open Agentic Web MVP 0.3 `links.json` loader, peer URL validator,
 * and override-aware symbolic link resolver.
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
  LinkOverrideMutationResult,
  LinksDocument,
  LinksLoadOptions,
  LinksLoadResult,
  LinksResolverOptions,
  ParsedPeerTarget,
  ResolvedLinkResult,
  ResolvedNetworkLinks,
  StorageAdapter,
  StorageLike,
} from "./links-types.js";

export const LINK_OVERRIDE_KEY_PREFIX = "nsdeploy-link-v1" as const;
const NETWORK_SEGMENT_RE = /^[A-Za-z0-9_-]+$/;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/**
 * Deterministic in-memory storage adapter suitable for tests and non-DOM runtimes.
 */
export class InMemoryStorageAdapter implements StorageAdapter {
  private readonly entries = new Map<string, string>();

  get(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  set(key: string, value: string): void {
    this.entries.set(key, value);
  }

  remove(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}

/**
 * Browser `localStorage` adapter. Looks up `globalThis.localStorage` lazily
 * when methods are invoked so importing the package never touches browser storage.
 */
export class BrowserStorageAdapter implements StorageAdapter {
  private readonly customStorage?: StorageLike | undefined;

  constructor(storage?: StorageLike) {
    this.customStorage = storage;
  }

  private getStorage(): StorageLike {
    if (this.customStorage !== undefined) {
      return this.customStorage;
    }
    const maybeStorage: unknown = (globalThis as { localStorage?: unknown }).localStorage;
    if (
      typeof maybeStorage === "object" &&
      maybeStorage !== null &&
      typeof (maybeStorage as StorageLike).getItem === "function" &&
      typeof (maybeStorage as StorageLike).setItem === "function" &&
      typeof (maybeStorage as StorageLike).removeItem === "function"
    ) {
      return maybeStorage as StorageLike;
    }
    throw new Error("Browser localStorage is unavailable in the current environment.");
  }

  get(key: string): string | null {
    return this.getStorage().getItem(key);
  }

  set(key: string, value: string): void {
    this.getStorage().setItem(key, value);
  }

  remove(key: string): void {
    this.getStorage().removeItem(key);
  }
}

/**
 * Builds the reference nsdeploy/MVP 0.3 storage key for caller-origin link overrides:
 * `nsdeploy-link-v1::<base>::<networkName>::<reference>`.
 */
export function buildLinkStorageKey(
  siteBaseUrl: string,
  networkName: string,
  reference: string,
): string {
  const normalizedBase = siteBaseUrl.trim().replace(/\/+$/, "");
  return `${LINK_OVERRIDE_KEY_PREFIX}::${normalizedBase}::${networkName}::${reference}`;
}

export interface ValidatePeerUrlOptions extends UrlValidationOptions {
  readonly baseUrl?: string | undefined;
  readonly allowRelativeTargets?: boolean | undefined;
}

export type ValidatePeerUrlResult =
  | { readonly ok: true; readonly target: ParsedPeerTarget }
  | { readonly ok: false; readonly code: string; readonly message: string };

/**
 * Strictly validates a symbolic link target URL without making any network requests.
 */
export function validatePeerTargetUrl(
  rawTarget: string,
  options: ValidatePeerUrlOptions = {},
): ValidatePeerUrlResult {
  if (typeof rawTarget !== "string" || rawTarget.trim().length === 0) {
    return {
      ok: false,
      code: "LINKS_INVALID_TARGET",
      message: "Peer target URL must be a non-empty string.",
    };
  }

  const trimmed = rawTarget.trim();
  const isAbsolute = SCHEME_PREFIX_RE.test(trimmed);
  const isRelative = !isAbsolute;

  let validatedUrl: URL;
  if (isAbsolute) {
    const absCheck = validateHttpUrl(trimmed, options);
    if (!absCheck.ok) {
      return {
        ok: false,
        code: absCheck.code,
        message: absCheck.message,
      };
    }
    validatedUrl = absCheck.url;
  } else {
    if (options.allowRelativeTargets === false) {
      return {
        ok: false,
        code: "LINKS_RELATIVE_TARGET_DISALLOWED",
        message: `Relative peer target "${trimmed}" is disallowed when allowRelativeTargets is false.`,
      };
    }
    if (options.baseUrl === undefined) {
      return {
        ok: false,
        code: "LINKS_MISSING_BASE_URL",
        message: `Relative peer target "${trimmed}" requires a valid site base URL for resolution.`,
      };
    }
    const relCheck = resolveResourceUrl(options.baseUrl, trimmed, options);
    if (!relCheck.ok) {
      return {
        ok: false,
        code: relCheck.code,
        message: relCheck.message,
      };
    }
    validatedUrl = relCheck.url;
  }

  if (validatedUrl.search !== "" || validatedUrl.hash !== "") {
    return {
      ok: false,
      code: "LINKS_TARGET_HAS_QUERY_OR_HASH",
      message: `Peer target URL "${trimmed}" must not contain query parameters or fragments.`,
    };
  }

  const segments = validatedUrl.pathname.split("/").filter((seg) => seg.length > 0);
  const peerNetworkName = segments[segments.length - 1];
  if (peerNetworkName === undefined) {
    return {
      ok: false,
      code: "LINKS_MISSING_PEER_NETWORK_NAME",
      message: `Peer target URL "${trimmed}" must end with a network name path segment.`,
    };
  }

  if (!NETWORK_SEGMENT_RE.test(peerNetworkName)) {
    return {
      ok: false,
      code: "LINKS_INVALID_PEER_NETWORK_NAME",
      message: `Final path segment "${peerNetworkName}" in peer URL "${trimmed}" is not a valid network identifier.`,
    };
  }

  const baseSegments = segments.slice(0, -1);
  const peerSiteBase =
    baseSegments.length > 0
      ? `${validatedUrl.origin}/${baseSegments.join("/")}`
      : validatedUrl.origin;

  const resolvedUrl = `${peerSiteBase}/${peerNetworkName}`;
  const peerManifestUrl = `${peerSiteBase}/agent-manifest.json`;

  return {
    ok: true,
    target: {
      rawTarget: trimmed,
      resolvedUrl,
      peerNetworkName,
      peerSiteBase,
      peerManifestUrl,
      isRelative,
    },
  };
}

function freezeLinksDocument(networks: Record<string, Record<string, string>>): LinksDocument {
  const frozenNetworks: Record<string, Readonly<Record<string, string>>> = {};
  for (const netName of Object.keys(networks)) {
    const netMap = networks[netName];
    if (netMap !== undefined) {
      safeDefineProperty(frozenNetworks, netName, Object.freeze({ ...netMap }));
    }
  }
  return Object.freeze({
    version: 1 as const,
    networks: Object.freeze(frozenNetworks),
  });
}

function validateLinksDocumentObject(
  root: Record<string, unknown>,
  siteBaseUrl: string,
  options: LinksLoadOptions,
): { readonly document?: LinksDocument; readonly diagnostics: readonly DockDiagnostic[] } {
  const diagnostics: DockDiagnostic[] = [];

  if (!hasOwnKey(root, "version") || root["version"] !== 1) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "LINKS_INVALID_VERSION",
        message: 'links.json "version" must be strictly equal to 1.',
        path: "$.version",
      }),
    );
  }

  if (!hasOwnKey(root, "networks") || !isPlainObject(root["networks"])) {
    diagnostics.push(
      createDiagnostic({
        severity: "error",
        code: "LINKS_INVALID_NETWORKS",
        message: 'links.json "networks" must be a plain object mapping network names to symbolic link maps.',
        path: "$.networks",
      }),
    );
    return { diagnostics };
  }

  const rawNetworks = root["networks"];
  const normalizedNetworks: Record<string, Record<string, string>> = {};

  for (const networkName of Object.keys(rawNetworks)) {
    if (isUnsafeObjectKey(networkName)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "LINKS_UNSAFE_KEY",
          message: `Disallowed network key "${networkName}" in links.json.`,
          path: `$.networks.${networkName}`,
        }),
      );
      continue;
    }

    const netPath = `$.networks.${networkName}`;
    if (networkName.trim().length === 0) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "LINKS_INVALID_NETWORK_NAME",
          message: "links.json network name cannot be empty.",
          path: netPath,
        }),
      );
      continue;
    }

    const rawRefMap = rawNetworks[networkName];
    if (!isPlainObject(rawRefMap)) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "LINKS_INVALID_NETWORK_ENTRY",
          message: `links.json entry at "${netPath}" must be an object mapping symbolic references to target URLs.`,
          path: netPath,
        }),
      );
      continue;
    }

    const refMap: Record<string, string> = {};
    for (const reference of Object.keys(rawRefMap)) {
      const refPath = `${netPath}.${reference}`;
      if (isUnsafeObjectKey(reference)) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "LINKS_UNSAFE_KEY",
            message: `Disallowed symbolic reference key "${reference}" at "${refPath}".`,
            path: refPath,
          }),
        );
        continue;
      }

      if (reference.trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "LINKS_INVALID_REFERENCE_NAME",
            message: `Symbolic reference name cannot be empty under "${netPath}".`,
            path: refPath,
          }),
        );
        continue;
      }

      const targetVal = rawRefMap[reference];
      if (typeof targetVal !== "string" || targetVal.trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "LINKS_INVALID_TARGET",
            message: `Link target at "${refPath}" must be a non-empty string URL.`,
            path: refPath,
          }),
        );
        continue;
      }

      const urlCheck = validatePeerTargetUrl(targetVal, {
        baseUrl: siteBaseUrl,
        allowRelativeTargets: options.allowRelativeTargets,
        allowLoopbackHttp: options.allowLoopbackHttp,
        allowInsecureHttp: options.allowInsecureHttp,
      });

      if (!urlCheck.ok) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: urlCheck.code,
            message: `Invalid link target at "${refPath}": ${urlCheck.message}`,
            path: refPath,
          }),
        );
        continue;
      }

      safeDefineProperty(refMap, reference, urlCheck.target.rawTarget);
    }

    safeDefineProperty(normalizedNetworks, networkName, refMap);
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { diagnostics };
  }

  return {
    document: freezeLinksDocument(normalizedNetworks),
    diagnostics,
  };
}

function buildLinksTargetUrl(
  baseUrl: string,
  options: UrlValidationOptions,
): { readonly ok: true; readonly linksUrl: string; readonly siteBaseUrl: string } | { readonly ok: false; readonly code: string; readonly message: string } {
  const checked = validateHttpUrl(baseUrl, options);
  if (!checked.ok) {
    return checked;
  }

  const baseCheck = deriveSiteBase(checked.href, options);
  if (!baseCheck.ok) {
    return baseCheck;
  }

  const cleanHref = checked.href.split("?")[0]?.split("#")[0] ?? checked.href;
  const linksUrl = /\/links\.json$/i.test(cleanHref)
    ? checked.href
    : `${baseCheck.href}/links.json`;

  return {
    ok: true,
    linksUrl,
    siteBaseUrl: baseCheck.href,
  };
}

/**
 * Resolves symbolic peer network references across:
 * 1. Caller-origin browser/storage user overrides
 * 2. Published `links.json` bindings
 * 3. Inline network links
 * 4. Unresolved symbolic slot fallback
 */
export class LinksResolver {
  private siteBaseUrl: string;
  private readonly storage: StorageAdapter;
  private readonly urlOptions: UrlValidationOptions;
  private readonly allowRelativeTargets: boolean;
  private publishedDocument: LinksDocument = freezeLinksDocument({});

  constructor(options: LinksResolverOptions = {}) {
    this.urlOptions = {
      allowLoopbackHttp: options.allowLoopbackHttp,
      allowInsecureHttp: options.allowInsecureHttp,
    };
    this.allowRelativeTargets = options.allowRelativeTargets ?? true;
    this.storage = options.storage ?? new BrowserStorageAdapter();

    if (options.siteBaseUrl !== undefined) {
      const baseCheck = deriveSiteBase(options.siteBaseUrl, this.urlOptions);
      if (!baseCheck.ok) {
        throw new Error(`Invalid LinksResolver siteBaseUrl: ${baseCheck.message}`);
      }
      this.siteBaseUrl = baseCheck.href;
    } else {
      this.siteBaseUrl = "https://localhost";
    }
  }

  getSiteBaseUrl(): string {
    return this.siteBaseUrl;
  }

  getPublishedDocument(): LinksDocument {
    return this.publishedDocument;
  }

  setPublishedDocument(document: LinksDocument, siteBaseUrl?: string): void {
    if (siteBaseUrl !== undefined) {
      const baseCheck = deriveSiteBase(siteBaseUrl, this.urlOptions);
      if (!baseCheck.ok) {
        throw new Error(`Invalid siteBaseUrl: ${baseCheck.message}`);
      }
      this.siteBaseUrl = baseCheck.href;
    }

    const cloned: Record<string, Record<string, string>> = {};
    for (const netName of Object.keys(document.networks)) {
      if (isUnsafeObjectKey(netName)) {
        continue;
      }
      const refMap = document.networks[netName];
      if (!isPlainObject(refMap)) {
        continue;
      }
      const cleanMap: Record<string, string> = {};
      for (const ref of Object.keys(refMap)) {
        if (!isUnsafeObjectKey(ref) && typeof refMap[ref] === "string") {
          safeDefineProperty(cleanMap, ref, refMap[ref]);
        }
      }
      safeDefineProperty(cloned, netName, cleanMap);
    }
    this.publishedDocument = freezeLinksDocument(cloned);
  }

  async loadLinks(baseUrl: string, options: LinksLoadOptions = {}): Promise<LinksLoadResult> {
    const mergedUrlOptions: UrlValidationOptions = {
      allowLoopbackHttp: options.allowLoopbackHttp ?? this.urlOptions.allowLoopbackHttp,
      allowInsecureHttp: options.allowInsecureHttp ?? this.urlOptions.allowInsecureHttp,
    };

    const urlTarget = buildLinksTargetUrl(baseUrl, mergedUrlOptions);
    if (!urlTarget.ok) {
      return {
        ok: false,
        linksUrl: baseUrl,
        error: urlTarget.message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: urlTarget.code,
            message: urlTarget.message,
            path: "$",
          }),
        ],
      };
    }

    const fetchResult = await safeFetchText(urlTarget.linksUrl, {
      ...options,
      ...mergedUrlOptions,
    });

    if (!fetchResult.ok) {
      if (
        options.optional === true &&
        fetchResult.code === "FETCH_HTTP_ERROR" &&
        fetchResult.status === 404
      ) {
        this.siteBaseUrl = urlTarget.siteBaseUrl;
        const emptyDoc = freezeLinksDocument({});
        this.publishedDocument = emptyDoc;
        return {
          ok: true,
          linksUrl: urlTarget.linksUrl,
          siteBaseUrl: urlTarget.siteBaseUrl,
          document: emptyDoc,
          diagnostics: [
            createDiagnostic({
              severity: "info",
              code: "LINKS_OPTIONAL_NOT_FOUND",
              message: `No links.json published at "${urlTarget.linksUrl}"; continuing without published peer bindings.`,
              path: "$",
            }),
          ],
        };
      }

      const code =
        fetchResult.code === "FETCH_HTTP_ERROR"
          ? "LINKS_HTTP_ERROR"
          : fetchResult.code;
      return {
        ok: false,
        linksUrl: urlTarget.linksUrl,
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

    const baseAfterRedirect = deriveSiteBase(fetchResult.url, mergedUrlOptions);
    const resolvedSiteBase = baseAfterRedirect.ok ? baseAfterRedirect.href : urlTarget.siteBaseUrl;

    const parsed = parseJson<Record<string, unknown>>(fetchResult.text, {
      maxBytes: options.maxBytes,
      maxDepth: options.maxJsonDepth,
      requirePlainObjectRoot: true,
      rejectUnsafeKeys: true,
    });

    if (!parsed.ok) {
      return {
        ok: false,
        linksUrl: fetchResult.url,
        error: parsed.error,
        diagnostics: parsed.diagnostics,
      };
    }

    const validated = validateLinksDocumentObject(
      parsed.value,
      resolvedSiteBase,
      {
        ...options,
        allowRelativeTargets: options.allowRelativeTargets ?? this.allowRelativeTargets,
        ...mergedUrlOptions,
      },
    );

    if (validated.document === undefined) {
      const firstError = validated.diagnostics.find((d) => d.severity === "error");
      return {
        ok: false,
        linksUrl: fetchResult.url,
        error: firstError?.message ?? "links.json validation failed.",
        diagnostics: validated.diagnostics,
      };
    }

    this.siteBaseUrl = resolvedSiteBase;
    this.publishedDocument = validated.document;

    return {
      ok: true,
      linksUrl: fetchResult.url,
      siteBaseUrl: resolvedSiteBase,
      document: validated.document,
      diagnostics: validated.diagnostics,
    };
  }

  getStorageKey(networkName: string, reference: string): string {
    return buildLinkStorageKey(this.siteBaseUrl, networkName, reference);
  }

  setUserOverride(
    networkName: string,
    reference: string,
    targetUrl: string,
  ): LinkOverrideMutationResult {
    const storageKey = this.getStorageKey(networkName, reference);
    if (networkName.trim().length === 0 || reference.trim().length === 0) {
      const message = "Network name and reference cannot be empty when storing a link override.";
      return {
        ok: false,
        storageKey,
        error: message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: "LINKS_INVALID_OVERRIDE_ARGS",
            message,
            path: "$",
          }),
        ],
      };
    }

    const check = validatePeerTargetUrl(targetUrl, {
      baseUrl: this.siteBaseUrl,
      allowRelativeTargets: this.allowRelativeTargets,
      ...this.urlOptions,
    });
    if (!check.ok) {
      return {
        ok: false,
        storageKey,
        error: check.message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: check.code,
            message: check.message,
            path: `$.networks.${networkName}.${reference}`,
          }),
        ],
      };
    }

    try {
      this.storage.set(storageKey, check.target.rawTarget);
      return {
        ok: true,
        storageKey,
        target: check.target,
        diagnostics: [],
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const message = `Failed to persist link override "${storageKey}": ${detail}`;
      return {
        ok: false,
        storageKey,
        error: message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: "LINKS_STORAGE_WRITE_ERROR",
            message,
            path: `$.networks.${networkName}.${reference}`,
          }),
        ],
      };
    }
  }

  removeUserOverride(networkName: string, reference: string): LinkOverrideMutationResult {
    const storageKey = this.getStorageKey(networkName, reference);
    try {
      this.storage.remove(storageKey);
      return {
        ok: true,
        storageKey,
        diagnostics: [],
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const message = `Failed to remove link override "${storageKey}": ${detail}`;
      return {
        ok: false,
        storageKey,
        error: message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: "LINKS_STORAGE_WRITE_ERROR",
            message,
            path: `$.networks.${networkName}.${reference}`,
          }),
        ],
      };
    }
  }

  resolveLink(
    networkName: string,
    reference: string,
    inlineLinks?: Readonly<Record<string, unknown>>,
  ): ResolvedLinkResult {
    const diagnostics: DockDiagnostic[] = [];
    const storageKey = this.getStorageKey(networkName, reference);
    const refPath = `$.networks.${networkName}.${reference}`;

    if (
      networkName.trim().length === 0 ||
      reference.trim().length === 0 ||
      isUnsafeObjectKey(networkName) ||
      isUnsafeObjectKey(reference)
    ) {
      diagnostics.push(
        createDiagnostic({
          severity: "error",
          code: "LINKS_INVALID_REFERENCE_ARGS",
          message: `Invalid network name or symbolic reference ("${networkName}", "${reference}").`,
          path: refPath,
        }),
      );
      return {
        resolved: false,
        source: "unresolved",
        networkName,
        reference,
        storageKey,
        diagnostics,
      };
    }

    // Precedence 1: Caller-origin local user override
    let storedOverride: string | null = null;
    try {
      storedOverride = this.storage.get(storageKey);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      diagnostics.push(
        createDiagnostic({
          severity: "warning",
          code: "LINKS_STORAGE_READ_ERROR",
          message: `Could not read local override for "${reference}": ${detail}`,
          path: refPath,
        }),
      );
    }

    if (storedOverride !== null && storedOverride.trim().length > 0) {
      const overrideCheck = validatePeerTargetUrl(storedOverride, {
        baseUrl: this.siteBaseUrl,
        allowRelativeTargets: this.allowRelativeTargets,
        ...this.urlOptions,
      });

      if (!overrideCheck.ok) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "LINKS_INVALID_OVERRIDE_TARGET",
            message: `Stored link override for "${reference}" is invalid: ${overrideCheck.message}`,
            path: refPath,
          }),
        );
        return {
          resolved: false,
          source: "override",
          networkName,
          reference,
          storageKey,
          diagnostics,
        };
      }

      return {
        resolved: true,
        source: "override",
        networkName,
        reference,
        storageKey,
        target: overrideCheck.target,
        diagnostics,
      };
    }

    // Precedence 2: Published links.json binding
    if (hasOwnKey(this.publishedDocument.networks, networkName)) {
      const netLinks = this.publishedDocument.networks[networkName];
      if (netLinks !== undefined && hasOwnKey(netLinks, reference)) {
        const publishedTarget = netLinks[reference];
        if (publishedTarget !== undefined) {
          const check = validatePeerTargetUrl(publishedTarget, {
            baseUrl: this.siteBaseUrl,
            allowRelativeTargets: this.allowRelativeTargets,
            ...this.urlOptions,
          });
          if (!check.ok) {
            diagnostics.push(
              createDiagnostic({
                severity: "error",
                code: check.code,
                message: `Published link target for "${reference}" is invalid: ${check.message}`,
                path: refPath,
              }),
            );
            return {
              resolved: false,
              source: "published",
              networkName,
              reference,
              storageKey,
              diagnostics,
            };
          }
          return {
            resolved: true,
            source: "published",
            networkName,
            reference,
            storageKey,
            target: check.target,
            diagnostics,
          };
        }
      }
    }

    // Precedence 3: Inline network links fallback
    if (inlineLinks !== undefined && hasOwnKey(inlineLinks, reference)) {
      const inlineTarget = inlineLinks[reference];
      if (typeof inlineTarget !== "string" || inlineTarget.trim().length === 0) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: "LINKS_INVALID_INLINE_TARGET",
            message: `Inline link for "${reference}" must be a non-empty string peer URL.`,
            path: refPath,
          }),
        );
        return {
          resolved: false,
          source: "inline",
          networkName,
          reference,
          storageKey,
          diagnostics,
        };
      }

      const inlineCheck = validatePeerTargetUrl(inlineTarget, {
        baseUrl: this.siteBaseUrl,
        allowRelativeTargets: this.allowRelativeTargets,
        ...this.urlOptions,
      });
      if (!inlineCheck.ok) {
        diagnostics.push(
          createDiagnostic({
            severity: "error",
            code: inlineCheck.code,
            message: `Inline link target for "${reference}" is invalid: ${inlineCheck.message}`,
            path: refPath,
          }),
        );
        return {
          resolved: false,
          source: "inline",
          networkName,
          reference,
          storageKey,
          diagnostics,
        };
      }

      return {
        resolved: true,
        source: "inline",
        networkName,
        reference,
        storageKey,
        target: inlineCheck.target,
        diagnostics,
      };
    }

    // Precedence 4: Unresolved symbolic slot
    diagnostics.push(
      createDiagnostic({
        severity: "warning",
        code: "LINKS_UNRESOLVED_REFERENCE",
        message: `Symbolic link reference "${reference}" in network "${networkName}" has no bound peer target.`,
        path: refPath,
      }),
    );
    return {
      resolved: false,
      source: "unresolved",
      networkName,
      reference,
      storageKey,
      diagnostics,
    };
  }

  resolveAll(
    networkName: string,
    inlineLinks?: Readonly<Record<string, unknown>>,
    extraReferences: readonly string[] = [],
  ): ResolvedNetworkLinks {
    const referenceNames = new Set<string>();
    if (hasOwnKey(this.publishedDocument.networks, networkName)) {
      const netLinks = this.publishedDocument.networks[networkName];
      if (netLinks !== undefined) {
        for (const key of Object.keys(netLinks)) {
          referenceNames.add(key);
        }
      }
    }
    if (inlineLinks !== undefined) {
      for (const key of Object.keys(inlineLinks)) {
        referenceNames.add(key);
      }
    }
    for (const ref of extraReferences) {
      referenceNames.add(ref);
    }

    const links: Record<string, ResolvedLinkResult> = {};
    const diagnostics: DockDiagnostic[] = [];

    for (const ref of [...referenceNames].sort()) {
      if (isUnsafeObjectKey(ref)) {
        continue;
      }
      const result = this.resolveLink(networkName, ref, inlineLinks);
      safeDefineProperty(links, ref, result);
      diagnostics.push(...result.diagnostics);
    }

    return {
      networkName,
      links,
      diagnostics,
    };
  }
}

export async function loadLinks(
  baseUrl: string,
  options: LinksLoadOptions & LinksResolverOptions = {},
): Promise<LinksLoadResult> {
  const resolver = new LinksResolver(options);
  return resolver.loadLinks(baseUrl, options);
}

/**
 * Type definitions for Open Agentic Web MVP 0.3 `links.json` and browser link overrides.
 */

import type { DockDiagnostic } from "../diagnostics.js";
import type { SafeFetchOptions } from "../shared/safe-fetch.js";
import type { UrlValidationOptions } from "../shared/url-utils.js";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StorageAdapter {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export type LinksNetworkMap = Readonly<Record<string, Readonly<Record<string, string>>>>;

export interface LinksDocument {
  readonly version: 1;
  readonly networks: LinksNetworkMap;
}

export interface ParsedPeerTarget {
  readonly rawTarget: string;
  readonly resolvedUrl: string;
  readonly peerNetworkName: string;
  readonly peerSiteBase: string;
  readonly peerManifestUrl: string;
  readonly isRelative: boolean;
}

export type LinkResolutionSource = "override" | "published" | "inline" | "unresolved";

export interface ResolvedLinkResult {
  readonly resolved: boolean;
  readonly source: LinkResolutionSource;
  readonly networkName: string;
  readonly reference: string;
  readonly storageKey: string;
  readonly target?: ParsedPeerTarget;
  readonly diagnostics: readonly DockDiagnostic[];
}

export interface ResolvedNetworkLinks {
  readonly networkName: string;
  readonly links: Readonly<Record<string, ResolvedLinkResult>>;
  readonly diagnostics: readonly DockDiagnostic[];
}

export interface LinkOverrideMutationResult {
  readonly ok: boolean;
  readonly storageKey: string;
  readonly target?: ParsedPeerTarget;
  readonly error?: string;
  readonly diagnostics: readonly DockDiagnostic[];
}

export interface LinksLoadOptions extends SafeFetchOptions {
  /** Allow relative peer URLs to be resolved against the caller's site base. Default: true. */
  readonly allowRelativeTargets?: boolean | undefined;
  /** Maximum JSON nesting depth. Default: 64. */
  readonly maxJsonDepth?: number | undefined;
  /** Treat HTTP 404 as an empty links document rather than a load failure. Default: false. */
  readonly optional?: boolean | undefined;
}

export interface LinksLoadSuccess {
  readonly ok: true;
  readonly linksUrl: string;
  readonly siteBaseUrl: string;
  readonly document: LinksDocument;
  readonly diagnostics: readonly DockDiagnostic[];
}

export interface LinksLoadFailure {
  readonly ok: false;
  readonly linksUrl: string;
  readonly error: string;
  readonly diagnostics: readonly DockDiagnostic[];
}

export type LinksLoadResult = LinksLoadSuccess | LinksLoadFailure;

export interface LinksResolverOptions extends UrlValidationOptions {
  /** Caller site base URL used for key scoping and relative URL resolution. */
  readonly siteBaseUrl?: string | undefined;
  /** Storage adapter for caller-origin user overrides. Defaults to `BrowserStorageAdapter`. */
  readonly storage?: StorageAdapter | undefined;
  /** Allow relative peer URLs inside `links.json` / overrides. Default: true. */
  readonly allowRelativeTargets?: boolean | undefined;
}

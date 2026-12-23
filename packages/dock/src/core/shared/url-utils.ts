/**
 * URL validation and Open Agentic Web MVP 0.3 site-base resolution helpers.
 */

export interface UrlValidationOptions {
  /** Allow `http://` for local loopback hosts (`localhost`, `127.0.0.1`, `[::1]`). Default: `true`. */
  readonly allowLoopbackHttp?: boolean | undefined;
  /** Allow `http://` for non-loopback hosts (discouraged in production). Default: `false`. */
  readonly allowInsecureHttp?: boolean | undefined;
}

export type UrlResult =
  | { readonly ok: true; readonly url: URL; readonly href: string }
  | { readonly ok: false; readonly code: string; readonly message: string };

const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
// Control characters (C0 + DEL) rejected cleanly without regex control-char lint errors.
function containsControlOrInvalidChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return value.includes("\\");
}

export function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "[::1]" ||
    lower === "::1" ||
    lower.endsWith(".localhost")
  );
}

/**
 * Validates an absolute HTTP(S) URL according to AgenticDock browser security rules:
 * - Rejects empty/malformed URLs, control chars, and backslashes
 * - Rejects non-HTTP(S) schemes (e.g. `javascript:`, `data:`, `file:`, `blob:`)
 * - Rejects embedded URL credentials (`username` or `password`)
 * - Restricts `http:` to loopback hosts unless `allowInsecureHttp` is enabled
 */
export function validateHttpUrl(
  rawUrl: string,
  options: UrlValidationOptions = {},
): UrlResult {
  const allowLoopbackHttp = options.allowLoopbackHttp ?? true;
  const allowInsecureHttp = options.allowInsecureHttp ?? false;

  if (typeof rawUrl !== "string") {
    return {
      ok: false,
      code: "URL_INVALID_TYPE",
      message: "URL must be a string.",
    };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      code: "URL_EMPTY",
      message: "URL cannot be empty.",
    };
  }

  if (containsControlOrInvalidChars(trimmed)) {
    return {
      ok: false,
      code: "URL_INVALID_CHARACTERS",
      message: `URL contains disallowed control characters or backslashes: "${trimmed}".`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      code: "URL_MALFORMED",
      message: `Malformed URL: "${trimmed}".`,
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      code: "URL_UNSAFE_SCHEME",
      message: `Unsupported URL scheme "${parsed.protocol}" in "${trimmed}". Only HTTPS (or loopback HTTP) URLs are allowed.`,
    };
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      code: "URL_EMBEDDED_CREDENTIALS",
      message: `Embedded username/password credentials are not allowed in URL "${trimmed}".`,
    };
  }

  if (parsed.protocol === "http:") {
    const isLoopback = isLoopbackHostname(parsed.hostname);
    if (isLoopback && !allowLoopbackHttp) {
      return {
        ok: false,
        code: "URL_INSECURE_HTTP",
        message: `Insecure HTTP loopback URL "${trimmed}" is disabled by configuration.`,
      };
    }
    if (!isLoopback && !allowInsecureHttp) {
      return {
        ok: false,
        code: "URL_INSECURE_HTTP",
        message: `Insecure HTTP URL "${trimmed}" is disallowed for non-loopback hosts. Use HTTPS or local loopback HTTP.`,
      };
    }
  }

  return {
    ok: true,
    url: parsed,
    href: parsed.href,
  };
}

/**
 * Derives the site base URL (without trailing slash) from a manifest URL or site root URL.
 * Example: `https://example.com/subpath/agent-manifest.json` -> `https://example.com/subpath`
 */
export function deriveSiteBase(
  manifestOrBaseUrl: string,
  options: UrlValidationOptions = {},
): UrlResult {
  const checked = validateHttpUrl(manifestOrBaseUrl, options);
  if (!checked.ok) {
    return checked;
  }

  const normalized = new URL(checked.url.href);
  normalized.search = "";
  normalized.hash = "";

  let pathname = normalized.pathname;
  if (/\.json$/i.test(pathname)) {
    const lastSlash = pathname.lastIndexOf("/");
    pathname = lastSlash >= 0 ? pathname.slice(0, lastSlash) : "";
  } else {
    pathname = pathname.replace(/\/+$/, "");
  }

  const baseHref = `${normalized.origin}${pathname}`;
  return {
    ok: true,
    url: new URL(baseHref === normalized.origin ? `${normalized.origin}/` : baseHref),
    href: baseHref,
  };
}

/**
 * Resolves a manifest resource reference (`hocon`, `links.json`, etc.) against a site base URL
 * following MVP 0.3 / nsdeploy reference semantics:
 * - Absolute `http(s)://...` URLs are validated and returned directly.
 * - Protocol-relative `//host/...` URLs are rejected to prevent open-origin confusion.
 * - Leading `/` paths resolve relative to `siteBase` (preserving subpath hosting), NOT domain root.
 * - Relative `./` and `../` paths are resolved within `siteBase` and blocked from traversing above it.
 */
export function resolveResourceUrl(
  siteBaseUrl: string,
  target: string,
  options: UrlValidationOptions = {},
): UrlResult {
  const baseChecked = deriveSiteBase(siteBaseUrl, options);
  if (!baseChecked.ok) {
    return baseChecked;
  }

  if (typeof target !== "string") {
    return {
      ok: false,
      code: "URL_INVALID_TYPE",
      message: "Resource path must be a string.",
    };
  }

  const trimmed = target.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      code: "URL_EMPTY",
      message: "Resource path cannot be empty.",
    };
  }

  if (containsControlOrInvalidChars(trimmed)) {
    return {
      ok: false,
      code: "URL_INVALID_CHARACTERS",
      message: `Resource path contains disallowed control characters or backslashes: "${trimmed}".`,
    };
  }

  if (trimmed.startsWith("//")) {
    return {
      ok: false,
      code: "URL_UNSAFE_PROTOCOL_RELATIVE",
      message: `Protocol-relative URL "${trimmed}" is not permitted. Use an explicit HTTPS URL or site-relative path.`,
    };
  }

  if (SCHEME_PREFIX_RE.test(trimmed)) {
    return validateHttpUrl(trimmed, options);
  }

  const baseDirHref = baseChecked.href.endsWith("/")
    ? baseChecked.href
    : `${baseChecked.href}/`;
  const siteBaseDir = new URL(baseDirHref);
  const relativeTarget = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;

  if (relativeTarget.length === 0) {
    return {
      ok: false,
      code: "URL_EMPTY_PATH",
      message: `Resource path "${trimmed}" does not name a file or endpoint.`,
    };
  }

  let resolved: URL;
  try {
    resolved = new URL(relativeTarget, siteBaseDir);
  } catch {
    return {
      ok: false,
      code: "URL_MALFORMED",
      message: `Failed to resolve resource path "${trimmed}" against "${baseChecked.href}".`,
    };
  }

  if (
    resolved.origin !== siteBaseDir.origin ||
    !resolved.pathname.startsWith(siteBaseDir.pathname)
  ) {
    return {
      ok: false,
      code: "URL_PATH_TRAVERSAL",
      message: `Relative path "${trimmed}" escapes the manifest site base "${baseChecked.href}".`,
    };
  }

  return validateHttpUrl(resolved.href, options);
}

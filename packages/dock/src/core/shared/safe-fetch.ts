/**
 * Bounded browser-first fetch helper with timeout, AbortSignal, redirect check,
 * and streaming size-cap enforcement.
 */

import { validateHttpUrl, type UrlValidationOptions } from "./url-utils.js";

export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_FETCH_BYTES = 1_048_576; // 1 MiB

export type FetchFunction = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type RedirectPolicy = "same-origin" | "follow" | "error";

export interface SafeFetchOptions extends UrlValidationOptions {
  /** Custom fetch implementation (defaults to `globalThis.fetch` at call time). */
  readonly fetchFn?: FetchFunction | undefined;
  /** External cancellation signal. */
  readonly signal?: AbortSignal | undefined;
  /** Timeout in milliseconds. Default: 15000. */
  readonly timeoutMs?: number | undefined;
  /** Maximum accepted UTF-8 response body size in bytes. Default: 1048576 (1 MiB). */
  readonly maxBytes?: number | undefined;
  /** Redirect handling policy. Default: "same-origin". */
  readonly redirectPolicy?: RedirectPolicy | undefined;
}

export type SafeFetchResult =
  | {
      readonly ok: true;
      readonly url: string;
      readonly status: number;
      readonly contentType: string;
      readonly text: string;
      readonly byteLength: number;
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly status?: number;
    };

function resolveFetchImpl(customFetch?: FetchFunction): FetchFunction | null {
  if (customFetch !== undefined) {
    return customFetch;
  }
  if (typeof globalThis.fetch === "function") {
    return globalThis.fetch.bind(globalThis);
  }
  return null;
}

async function readBoundedText(
  response: Response,
  maxBytes: number,
): Promise<{ readonly ok: true; readonly text: string; readonly byteLength: number } | { readonly ok: false; readonly message: string }> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader !== null && /^\d+$/.test(contentLengthHeader.trim())) {
    const declaredLength = Number(contentLengthHeader.trim());
    if (declaredLength > maxBytes) {
      if (response.body !== null) {
        await response.body.cancel().catch(() => undefined);
      }
      return {
        ok: false,
        message: `Response Content-Length (${String(declaredLength)} bytes) exceeds maximum allowed limit of ${String(maxBytes)} bytes.`,
      };
    }
  }

  if (response.body !== null) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const chunks: string[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const step = await reader.read();
        if (step.done) {
          break;
        }
        const chunk = step.value;
        totalBytes += chunk.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return {
            ok: false,
            message: `Response body exceeded maximum allowed limit of ${String(maxBytes)} bytes.`,
          };
        }
        chunks.push(decoder.decode(chunk, { stream: true }));
      }
      chunks.push(decoder.decode());
      return {
        ok: true,
        text: chunks.join(""),
        byteLength: totalBytes,
      };
    } finally {
      reader.releaseLock();
    }
  }

  const text = await response.text();
  const byteLength = new TextEncoder().encode(text).byteLength;
  if (byteLength > maxBytes) {
    return {
      ok: false,
      message: `Response body (${String(byteLength)} bytes) exceeded maximum allowed limit of ${String(maxBytes)} bytes.`,
    };
  }
  return { ok: true, text, byteLength };
}

function isSignalAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true;
}

export async function safeFetchText(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const urlCheck = validateHttpUrl(rawUrl, options);
  if (!urlCheck.ok) {
    return urlCheck;
  }

  const fetchImpl = resolveFetchImpl(options.fetchFn);
  if (fetchImpl === null) {
    return {
      ok: false,
      code: "FETCH_UNAVAILABLE",
      message: "No fetch implementation is available in the current runtime environment.",
    };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_FETCH_BYTES;
  const redirectPolicy = options.redirectPolicy ?? "same-origin";

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return {
      ok: false,
      code: "FETCH_INVALID_CONFIG",
      message: `Invalid timeoutMs (${String(timeoutMs)}). Must be a positive finite number.`,
    };
  }

  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    return {
      ok: false,
      code: "FETCH_INVALID_CONFIG",
      message: `Invalid maxBytes (${String(maxBytes)}). Must be a positive finite number.`,
    };
  }

  if (isSignalAborted(options.signal)) {
    return {
      ok: false,
      code: "FETCH_ABORTED",
      message: `Request to "${urlCheck.href}" was aborted before execution.`,
    };
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = (): void => {
    controller.abort();
  };

  if (options.signal !== undefined) {
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timerId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetchImpl(urlCheck.href, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain, */*",
        },
        signal: controller.signal,
        redirect: redirectPolicy === "error" ? "error" : "follow",
      });
    } catch (error) {
      if (timedOut) {
        return {
          ok: false,
          code: "FETCH_TIMEOUT",
          message: `Request to "${urlCheck.href}" timed out after ${String(timeoutMs)}ms.`,
        };
      }
      if (isSignalAborted(options.signal) || controller.signal.aborted) {
        return {
          ok: false,
          code: "FETCH_ABORTED",
          message: `Request to "${urlCheck.href}" was aborted.`,
        };
      }
      const detail = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        code: "FETCH_NETWORK_ERROR",
        message: `Network request to "${urlCheck.href}" failed: ${detail}`,
      };
    }

    if (response.redirected && response.url !== "") {
      if (redirectPolicy === "error") {
        if (response.body !== null) {
          await response.body.cancel().catch(() => undefined);
        }
        return {
          ok: false,
          code: "FETCH_REDIRECT_DISALLOWED",
          message: `Redirects are disabled for request "${urlCheck.href}".`,
        };
      }
      const redirectUrlCheck = validateHttpUrl(response.url, options);
      if (!redirectUrlCheck.ok) {
        if (response.body !== null) {
          await response.body.cancel().catch(() => undefined);
        }
        return {
          ok: false,
          code: "FETCH_UNSAFE_REDIRECT",
          message: `Redirect target "${response.url}" failed security validation: ${redirectUrlCheck.message}`,
        };
      }
      if (
        redirectPolicy === "same-origin" &&
        redirectUrlCheck.url.origin !== urlCheck.url.origin
      ) {
        if (response.body !== null) {
          await response.body.cancel().catch(() => undefined);
        }
        return {
          ok: false,
          code: "FETCH_CROSS_ORIGIN_REDIRECT",
          message: `Cross-origin redirect from "${urlCheck.url.origin}" to "${redirectUrlCheck.url.origin}" is blocked by policy.`,
        };
      }
    }

    if (!response.ok) {
      if (response.body !== null) {
        await response.body.cancel().catch(() => undefined);
      }
      return {
        ok: false,
        code: "FETCH_HTTP_ERROR",
        status: response.status,
        message: `HTTP ${String(response.status)} ${response.statusText || "Error"} when fetching "${urlCheck.href}".`,
      };
    }

    const bodyResult = await readBoundedText(response, maxBytes);
    if (!bodyResult.ok) {
      return {
        ok: false,
        code: "FETCH_RESPONSE_TOO_LARGE",
        message: `${bodyResult.message} (URL: "${urlCheck.href}")`,
      };
    }

    const finalUrl = response.url !== "" ? response.url : urlCheck.href;
    const contentType = response.headers.get("content-type") ?? "";

    return {
      ok: true,
      url: finalUrl,
      status: response.status,
      contentType,
      text: bodyResult.text,
      byteLength: bodyResult.byteLength,
    };
  } finally {
    globalThis.clearTimeout(timerId);
    if (options.signal !== undefined) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

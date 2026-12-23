import { describe, expect, it } from "vitest";
import {
  ManifestLoader,
  deriveSiteBase,
  loadManifest,
  resolveNetwork,
  resolveResourceUrl,
  type AgentManifest,
  type FetchFunction,
} from "../src/index.js";

function createJsonFetch(
  routes: Readonly<Record<string, () => Response>>,
): FetchFunction {
  return (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const handler = routes[url];
    if (handler === undefined) {
      return Promise.resolve(new Response("Not Found", { status: 404, statusText: "Not Found" }));
    }
    return Promise.resolve(handler());
  };
}

describe("URL resolution & ManifestLoader", () => {
  it("loads a valid manifest with optional and custom extension fields", async () => {
    const fetchFn = createJsonFetch({
      "https://site.example/agents/agent-manifest.json": () =>
        new Response(
          JSON.stringify({
            networks: [
              {
                name: "harbor_tours",
                front_man: "concierge",
                hocon: "/harbor_tours.network.json",
                description: "Harbor tours booking agent",
                tags: ["travel", "tours"],
                sample_queries: ["What tours run tomorrow?"],
              },
            ],
            llm_router: {
              provider: "otari",
              endpoint: "https://router.example/v1",
            },
            allowed_peers: ["https://peer.example/template_craft"],
            peer_policy: { mode: "explicit_consent" },
            brand: { title: "Harbor Studio" },
            theme: { accent: "#0055ff" },
            welcome: { greeting: "Welcome aboard" },
            x_custom_extension: { featureFlag: true },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });

    const result = await loadManifest("https://site.example/agents/agent-manifest.json", {
      fetchFn,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.siteBaseUrl).toBe("https://site.example/agents");
    expect(result.resolvedHoconUrls["harbor_tours"]).toBe(
      "https://site.example/agents/harbor_tours.network.json",
    );
    expect(result.manifest["x_custom_extension"]).toEqual({ featureFlag: true });
    expect(result.manifest.networks[0]?.hocon).toBe("/harbor_tours.network.json");
  });

  it("treats leading slashes as site-base relative and blocks path traversal", () => {
    const base = deriveSiteBase("https://multi.example/tenants/acme/agent-manifest.json");
    expect(base.ok).toBe(true);
    if (!base.ok) {
      return;
    }
    expect(base.href).toBe("https://multi.example/tenants/acme");

    const leadingSlash = resolveResourceUrl(base.href, "/networks/main.network.json");
    expect(leadingSlash.ok).toBe(true);
    if (leadingSlash.ok) {
      expect(leadingSlash.href).toBe(
        "https://multi.example/tenants/acme/networks/main.network.json",
      );
    }

    const relativeDot = resolveResourceUrl(base.href, "./main.network.json");
    expect(relativeDot.ok).toBe(true);
    if (relativeDot.ok) {
      expect(relativeDot.href).toBe("https://multi.example/tenants/acme/main.network.json");
    }

    const traversal = resolveResourceUrl(base.href, "../secret.network.json");
    expect(traversal.ok).toBe(false);
    if (!traversal.ok) {
      expect(traversal.code).toBe("URL_PATH_TRAVERSAL");
    }

    const protoRelative = resolveResourceUrl(base.href, "//evil.example/net.json");
    expect(protoRelative.ok).toBe(false);
    if (!protoRelative.ok) {
      expect(protoRelative.code).toBe("URL_UNSAFE_PROTOCOL_RELATIVE");
    }
  });

  it("permits loopback HTTP development URLs and rejects unsafe schemes and credentials", async () => {
    const fetchFn = createJsonFetch({
      "http://localhost:4173/agent-manifest.json": () =>
        new Response(
          JSON.stringify({
            networks: [
              {
                name: "local_dev",
                front_man: "agent_main",
                hocon: "./local.network.json",
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const localOk = await loadManifest("http://localhost:4173/agent-manifest.json", { fetchFn });
    expect(localOk.ok).toBe(true);

    const jsScheme = await loadManifest(["java", "script:alert(1)"].join(""), { fetchFn });
    expect(jsScheme.ok).toBe(false);
    if (!jsScheme.ok) {
      expect(jsScheme.diagnostics[0]?.code).toBe("URL_UNSAFE_SCHEME");
    }

    const creds = await loadManifest("https://user:secret@site.example/agent-manifest.json", {
      fetchFn,
    });
    expect(creds.ok).toBe(false);
    if (!creds.ok) {
      expect(creds.diagnostics[0]?.code).toBe("URL_EMBEDDED_CREDENTIALS");
    }

    const remoteHttp = await loadManifest("http://remote.example/agent-manifest.json", { fetchFn });
    expect(remoteHttp.ok).toBe(false);
    if (!remoteHttp.ok) {
      expect(remoteHttp.diagnostics[0]?.code).toBe("URL_INSECURE_HTTP");
    }
  });

  it("rejects missing, empty, duplicate, invalid-type, >20 networks, and unsafe hocon URLs", async () => {
    const loader = new ManifestLoader();

    const runPayload = async (payload: unknown) =>
      loader.loadManifest("https://site.example/agent-manifest.json", {
        fetchFn: () => Promise.resolve(new Response(JSON.stringify(payload), { status: 200 })),
      });

    const missing = await runPayload({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.diagnostics.some((d) => d.code === "MANIFEST_MISSING_NETWORKS")).toBe(true);
    }

    const empty = await runPayload({ networks: [] });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.diagnostics.some((d) => d.code === "MANIFEST_EMPTY_NETWORKS")).toBe(true);
    }

    const duplicate = await runPayload({
      networks: [
        { name: "dup", front_man: "a", hocon: "a.json" },
        { name: "dup", front_man: "b", hocon: "b.json" },
      ],
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.diagnostics.some((d) => d.code === "MANIFEST_DUPLICATE_NETWORK_NAME")).toBe(
        true,
      );
    }

    const tooMany = await runPayload({
      networks: Array.from({ length: 21 }, (_, idx) => ({
        name: `net_${String(idx)}`,
        front_man: "fm",
        hocon: `net_${String(idx)}.network.json`,
      })),
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) {
      expect(tooMany.diagnostics.some((d) => d.code === "MANIFEST_TOO_MANY_NETWORKS")).toBe(true);
    }

    const unsafeHocon = await runPayload({
      networks: [
        { name: "bad_url", front_man: "fm", hocon: "data:application/json,{}" },
      ],
    });
    expect(unsafeHocon.ok).toBe(false);
    if (!unsafeHocon.ok) {
      expect(unsafeHocon.diagnostics.some((d) => d.code === "MANIFEST_UNSAFE_HOCON_URL")).toBe(true);
    }

    const badTypes = await runPayload({
      networks: [
        {
          name: "bad_types",
          front_man: "",
          hocon: "ok.json",
          tags: "not-an-array",
        },
      ],
    });
    expect(badTypes.ok).toBe(false);
    if (!badTypes.ok) {
      expect(badTypes.diagnostics.some((d) => d.code === "MANIFEST_INVALID_FRONT_MAN")).toBe(true);
      expect(badTypes.diagnostics.some((d) => d.code === "MANIFEST_INVALID_FIELD_TYPE")).toBe(true);
    }
  });

  it("handles HTTP errors, invalid JSON, timeout, aborted fetch, and oversized responses", async () => {
    const httpErr = await loadManifest("https://site.example/agent-manifest.json", {
      fetchFn: () => Promise.resolve(new Response("Server Error", { status: 503 })),
    });
    expect(httpErr.ok).toBe(false);
    if (!httpErr.ok) {
      expect(httpErr.diagnostics[0]?.code).toBe("MANIFEST_HTTP_ERROR");
    }

    const badJson = await loadManifest("https://site.example/agent-manifest.json", {
      fetchFn: () => Promise.resolve(new Response('{\n  "networks": [\n}', { status: 200 })),
    });
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.diagnostics[0]?.code).toBe("JSON_SYNTAX_ERROR");
    }

    const abortCtrl = new AbortController();
    abortCtrl.abort();
    const preAborted = await loadManifest("https://site.example/agent-manifest.json", {
      signal: abortCtrl.signal,
      fetchFn: () => Promise.resolve(new Response("{}", { status: 200 })),
    });
    expect(preAborted.ok).toBe(false);
    if (!preAborted.ok) {
      expect(preAborted.diagnostics[0]?.code).toBe("FETCH_ABORTED");
    }

    const timedOut = await loadManifest("https://site.example/agent-manifest.json", {
      timeoutMs: 15,
      fetchFn: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    });
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.diagnostics[0]?.code).toBe("FETCH_TIMEOUT");
    }

    const oversized = await loadManifest("https://site.example/agent-manifest.json", {
      maxBytes: 64,
      fetchFn: () =>
        Promise.resolve(
          new Response("x".repeat(200), {
            status: 200,
            headers: { "content-length": "200" },
          }),
        ),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.diagnostics[0]?.code).toBe("FETCH_RESPONSE_TOO_LARGE");
    }

    // Stream exceeding maxBytes without content-length header
    const streamOversized = await loadManifest("https://site.example/agent-manifest.json", {
      maxBytes: 32,
      fetchFn: () =>
        Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new Uint8Array(20).fill(65));
                controller.enqueue(new Uint8Array(20).fill(66));
                controller.close();
              },
            }),
            { status: 200 },
          ),
        ),
    });
    expect(streamOversized.ok).toBe(false);
    if (!streamOversized.ok) {
      expect(streamOversized.diagnostics[0]?.code).toBe("FETCH_RESPONSE_TOO_LARGE");
    }
  });

  it("enforces exact case-sensitive network selection without falling back to networks[0]", () => {
    const manifest: AgentManifest = {
      networks: [
        { name: "PrimaryNet", front_man: "fm1", hocon: "primary.network.json" },
        { name: "SecondaryNet", front_man: "fm2", hocon: "secondary.network.json" },
      ],
    };

    const exact = resolveNetwork(manifest, "SecondaryNet", {
      siteBaseUrl: "https://site.example",
    });
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.network.name).toBe("SecondaryNet");
      expect(exact.selectionMode).toBe("explicit");
      expect(exact.resolvedHoconUrl).toBe("https://site.example/secondary.network.json");
    }

    const wrongCase = resolveNetwork(manifest, "secondarynet");
    expect(wrongCase.ok).toBe(false);
    if (!wrongCase.ok) {
      expect(wrongCase.diagnostics[0]?.code).toBe("MANIFEST_NETWORK_NOT_FOUND");
    }

    const missingExplicit = resolveNetwork(manifest, "non_existent");
    expect(missingExplicit.ok).toBe(false);
    if (!missingExplicit.ok) {
      expect(missingExplicit.diagnostics[0]?.code).toBe("MANIFEST_NETWORK_NOT_FOUND");
    }

    const emptyExplicit = resolveNetwork(manifest, "   ");
    expect(emptyExplicit.ok).toBe(false);
    if (!emptyExplicit.ok) {
      expect(emptyExplicit.diagnostics[0]?.code).toBe("MANIFEST_INVALID_NETWORK_SELECTION");
    }

    const defaultFirst = resolveNetwork(manifest);
    expect(defaultFirst.ok).toBe(true);
    if (defaultFirst.ok) {
      expect(defaultFirst.network.name).toBe("PrimaryNet");
      expect(defaultFirst.selectionMode).toBe("default-first");
    }
  });
});

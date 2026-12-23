import { describe, expect, it, vi } from "vitest";
import {
  InMemoryStorageAdapter,
  LinksResolver,
  getDockFoundationInfo,
  loadAndValidateNetwork,
  loadLinks,
  loadManifest,
  parseHocon,
  parseJson,
  resolveCommondefs,
  validatePeerTargetUrl,
  type FetchFunction,
} from "../src/index.js";

function createRoutedFetch(
  routes: Readonly<Record<string, () => Response>>,
): FetchFunction {
  return (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const fn = routes[url];
    if (fn === undefined) {
      return Promise.resolve(new Response("Not Found", { status: 404, statusText: "Not Found" }));
    }
    return Promise.resolve(fn());
  };
}

describe("Integration Pipeline (loadAndValidateNetwork) & Security Review", () => {
  it("completes the end-to-end JSON loading and validation pipeline", async () => {
    const fetchFn = createRoutedFetch({
      "https://studio.example/app/agent-manifest.json": () =>
        new Response(
          JSON.stringify({
            networks: [
              {
                name: "pizza_shop",
                front_man: "order_taker",
                hocon: "/networks/pizza_shop.network.json",
              },
            ],
          }),
          { status: 200 },
        ),
      "https://studio.example/app/networks/pizza_shop.network.json": () =>
        new Response(
          JSON.stringify({
            commondefs: {
              replacement_strings: {
                shop_name: "Marrow Point Pizza",
              },
              replacement_values: {
                order_schema: {
                  type: "object",
                  properties: {
                    size: { type: "string" },
                    slices: { type: "integer" },
                  },
                  required: ["size"],
                },
              },
            },
            tools: [
              {
                name: "order_taker",
                instructions: "Take pizza orders for {shop_name}.",
                function: {
                  description: "Place a pizza order",
                  parameters: "{order_schema}",
                },
                tools: ["price_calculator"],
              },
              {
                name: "price_calculator",
                class: "pizza.PriceCalculator",
                function: {
                  description: "Calculate tax and total",
                },
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const result = await loadAndValidateNetwork(
      "https://studio.example/app/agent-manifest.json",
      "pizza_shop",
      { fetchFn },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.data.format).toBe("json");
    expect(result.data.frontMan).toBe("order_taker");
    expect(result.data.networkUrl).toBe(
      "https://studio.example/app/networks/pizza_shop.network.json",
    );
    const resolvedTools = result.data.resolvedNetwork["tools"] as Array<Record<string, unknown>>;
    expect(resolvedTools[0]?.["instructions"]).toBe(
      "Take pizza orders for Marrow Point Pizza.",
    );
  });

  it("completes end-to-end HOCON + links.json pipeline cleanly", async () => {
    const storage = new InMemoryStorageAdapter();
    storage.set(
      "nsdeploy-link-v1::https://studio.example::concierge::/template_craft",
      "https://override.example/template_craft",
    );

    const fetchFn = createRoutedFetch({
      "https://studio.example/agent-manifest.json": () =>
        new Response(
          JSON.stringify({
            networks: [
              {
                name: "concierge",
                front_man: "host",
                hocon: "./concierge.hocon",
              },
            ],
          }),
          { status: 200 },
        ),
      "https://studio.example/links.json": () =>
        new Response(
          JSON.stringify({
            version: 1,
            networks: {
              concierge: {
                "/template_craft": "https://peer.example/template_craft",
              },
            },
          }),
          { status: 200 },
        ),
      "https://studio.example/concierge.hocon": () =>
        new Response(
          `
            # Restricted HOCON network definition
            tools: [
              {
                name: host
                instructions: "Delegate page layouts to template_craft."
                tools: ["/template_craft"]
              }
            ]
          `,
          { status: 200 },
        ),
    });

    const result = await loadAndValidateNetwork(
      "https://studio.example/agent-manifest.json",
      "concierge",
      {
        fetchFn,
        resolveLinks: true,
        linksOptions: { storage },
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.data.format).toBe("hocon");
    expect(result.data.links?.links["/template_craft"]?.source).toBe("override");
    expect(result.data.links?.links["/template_craft"]?.target?.resolvedUrl).toBe(
      "https://override.example/template_craft",
    );
  });

  it("reports accurate failure stages for missing network, HOCON errors, and Neuro SAN errors", async () => {
    const fetchFn = createRoutedFetch({
      "https://site.example/agent-manifest.json": () =>
        new Response(
          JSON.stringify({
            networks: [
              { name: "net_ok", front_man: "a", hocon: "./ok.network.json" },
              { name: "net_bad_hocon", front_man: "a", hocon: "./bad.hocon" },
              { name: "net_bad_schema", front_man: "a", hocon: "./bad_schema.network.json" },
            ],
          }),
        ),
      "https://site.example/bad.hocon": () =>
        new Response('front_man: "a"\nendpoint: ${ENV_URL}', { status: 200 }),
      "https://site.example/bad_schema.network.json": () =>
        new Response(
          JSON.stringify({
            tools: [
              {
                name: "a",
                instructions: "Bad param schema",
                function: {
                  parameters: {
                    type: "object",
                    properties: {
                      bad: { type: ["string", "null"] },
                    },
                  },
                },
              },
            ],
          }),
        ),
    });

    const missingSelection = await loadAndValidateNetwork(
      "https://site.example/agent-manifest.json",
      "does_not_exist",
      { fetchFn },
    );
    expect(missingSelection.ok).toBe(false);
    if (!missingSelection.ok) {
      expect(missingSelection.stage).toBe("network-selection");
    }

    const badParse = await loadAndValidateNetwork(
      "https://site.example/agent-manifest.json",
      "net_bad_hocon",
      { fetchFn },
    );
    expect(badParse.ok).toBe(false);
    if (!badParse.ok) {
      expect(badParse.stage).toBe("parse");
      expect(badParse.diagnostics.some((d) => d.code === "HOCON_UNSUPPORTED_SUBSTITUTION")).toBe(
        true,
      );
    }

    const badSchema = await loadAndValidateNetwork(
      "https://site.example/agent-manifest.json",
      "net_bad_schema",
      { fetchFn },
    );
    expect(badSchema.ok).toBe(false);
    if (!badSchema.ok) {
      expect(badSchema.stage).toBe("validation");
      expect(badSchema.diagnostics.some((d) => d.code === "NEUROSAN_UNION_TYPE_UNSUPPORTED")).toBe(
        true,
      );
    }
  });

  it("defends against prototype pollution across parsers, manifest, links, and commondefs", async () => {
    const protoJson = parseJson('{"__proto__": {"polluted": true}}');
    expect(protoJson.ok).toBe(false);
    if (!protoJson.ok) {
      expect(protoJson.diagnostics[0]?.code).toBe("JSON_UNSAFE_KEY");
    }

    const ctorJson = parseJson('{"constructor": {"prototype": {"polluted": true}}}');
    expect(ctorJson.ok).toBe(false);
    if (!ctorJson.ok) {
      expect(ctorJson.diagnostics[0]?.code).toBe("JSON_UNSAFE_KEY");
    }

    const protoHocon = parseHocon('__proto__: { polluted: true }');
    expect(protoHocon.ok).toBe(false);
    if (!protoHocon.ok) {
      expect(protoHocon.diagnostics[0]?.code).toBe("HOCON_UNSAFE_KEY");
    }

    // Even when rejectUnsafeKeys is disabled, safeDefineProperty prevents prototype mutation
    const stripped = parseJson<Record<string, unknown>>(
      '{"__proto__": {"polluted": true}, "safe": 1}',
      { rejectUnsafeKeys: false },
    );
    expect(stripped.ok).toBe(true);
    if (stripped.ok) {
      expect(stripped.value["safe"]).toBe(1);
    }
    expect((Object.prototype as Record<string, unknown>)["polluted"]).toBeUndefined();

    const ctorCommondefs = resolveCommondefs({
      commondefs: {
        replacement_values: Object.defineProperty({}, "constructor", {
          value: { evil: true },
          enumerable: true,
        }) as Record<string, unknown>,
      },
      tools: [{ name: "a", instructions: "ok" }],
    });
    expect(ctorCommondefs.ok).toBe(false);
    expect((Object.prototype as Record<string, unknown>)["evil"]).toBeUndefined();

    const badManifest = await loadManifest("https://site.example/agent-manifest.json", {
      fetchFn: () =>
        Promise.resolve(
          new Response('{"networks":[{"name":"n","front_man":"a","hocon":"a.json"}],"__proto__":{"p":1}}'),
        ),
    });
    expect(badManifest.ok).toBe(false);
    expect((Object.prototype as Record<string, unknown>)["p"]).toBeUndefined();
  });

  it("blocks unexpected cross-origin redirects by default", async () => {
    const redirectedResp = new Response('{"networks":[]}', { status: 200 });
    Object.defineProperty(redirectedResp, "redirected", { value: true });
    Object.defineProperty(redirectedResp, "url", {
      value: "https://attacker.example/evil-manifest.json",
    });

    const manifestRes = await loadManifest("https://trusted.example/agent-manifest.json", {
      fetchFn: () => Promise.resolve(redirectedResp),
    });
    expect(manifestRes.ok).toBe(false);
    if (!manifestRes.ok) {
      expect(manifestRes.diagnostics[0]?.code).toBe("FETCH_CROSS_ORIGIN_REDIRECT");
    }

    const redirectedLinks = new Response('{"version":1,"networks":{}}', { status: 200 });
    Object.defineProperty(redirectedLinks, "redirected", { value: true });
    Object.defineProperty(redirectedLinks, "url", {
      value: "https://attacker.example/links.json",
    });

    const linksRes = await loadLinks("https://trusted.example", {
      storage: new InMemoryStorageAdapter(),
      fetchFn: () => Promise.resolve(redirectedLinks),
    });
    expect(linksRes.ok).toBe(false);
    if (!linksRes.ok) {
      expect(linksRes.diagnostics[0]?.code).toBe("FETCH_CROSS_ORIGIN_REDIRECT");
    }
  });

  it("preserves Day 1 foundation metadata and performs zero network requests during basic link resolution", () => {
    const info = getDockFoundationInfo();
    expect(info.packageName).toBe("@agentic-web/dock");
    expect(info.strictCspSafe).toBe(true);

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const peerCheck = validatePeerTargetUrl("https://peer.example/template_craft");
    expect(peerCheck.ok).toBe(true);

    const resolver = new LinksResolver({
      siteBaseUrl: "https://caller.example",
      storage: new InMemoryStorageAdapter(),
    });
    resolver.setPublishedDocument({
      version: 1,
      networks: { main: { craft: "https://peer.example/template_craft" } },
    });
    const linkRes = resolver.resolveLink("main", "craft");
    expect(linkRes.resolved).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";
import {
  BrowserStorageAdapter,
  InMemoryStorageAdapter,
  LinksResolver,
  buildLinkStorageKey,
  loadLinks,
  validatePeerTargetUrl,
  type StorageAdapter,
  type StorageLike,
} from "../src/index.js";

describe("LinksResolver & Peer URL validation", () => {
  it("loads and validates a multi-network links.json document without mutating it", async () => {
    const resolver = new LinksResolver({
      siteBaseUrl: "https://caller.example/studio",
      storage: new InMemoryStorageAdapter(),
    });

    const loadRes = await resolver.loadLinks("https://caller.example/studio", {
      fetchFn: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              version: 1,
              networks: {
                concierge: {
                  craft_peer: "https://peer.example/template_craft",
                  local_helper: "/sub_agent",
                },
                billing: {
                  invoice_peer: "https://billing.example/orgs/fin/invoice_agent",
                },
              },
            }),
            { status: 200 },
          ),
        ),
    });

    expect(loadRes.ok).toBe(true);
    if (!loadRes.ok) {
      return;
    }

    expect(loadRes.linksUrl).toBe("https://caller.example/studio/links.json");
    expect(loadRes.document.version).toBe(1);
    expect(Object.isFrozen(loadRes.document.networks)).toBe(true);

    const conciergeLinks = resolver.resolveAll("concierge");
    expect(conciergeLinks.links["craft_peer"]?.resolved).toBe(true);
    expect(conciergeLinks.links["craft_peer"]?.target?.peerNetworkName).toBe("template_craft");
    expect(conciergeLinks.links["craft_peer"]?.target?.peerSiteBase).toBe("https://peer.example");
    expect(conciergeLinks.links["craft_peer"]?.target?.peerManifestUrl).toBe(
      "https://peer.example/agent-manifest.json",
    );

    expect(conciergeLinks.links["local_helper"]?.target?.isRelative).toBe(true);
    expect(conciergeLinks.links["local_helper"]?.target?.resolvedUrl).toBe(
      "https://caller.example/studio/sub_agent",
    );

    const billingLinks = resolver.resolveAll("billing");
    expect(billingLinks.links["invoice_peer"]?.target?.peerSiteBase).toBe(
      "https://billing.example/orgs/fin",
    );
    expect(billingLinks.links["invoice_peer"]?.target?.peerNetworkName).toBe("invoice_agent");
  });

  it("rejects invalid version, missing networks, and malformed or unsafe target URLs", async () => {
    const badVersion = await loadLinks("https://site.example", {
      storage: new InMemoryStorageAdapter(),
      fetchFn: () => Promise.resolve(new Response(JSON.stringify({ version: 2, networks: {} }))),
    });
    expect(badVersion.ok).toBe(false);
    if (!badVersion.ok) {
      expect(badVersion.diagnostics.some((d) => d.code === "LINKS_INVALID_VERSION")).toBe(true);
    }

    const missingNetworks = await loadLinks("https://site.example", {
      storage: new InMemoryStorageAdapter(),
      fetchFn: () => Promise.resolve(new Response(JSON.stringify({ version: 1 }))),
    });
    expect(missingNetworks.ok).toBe(false);
    if (!missingNetworks.ok) {
      expect(missingNetworks.diagnostics.some((d) => d.code === "LINKS_INVALID_NETWORKS")).toBe(true);
    }

    const badTarget = await loadLinks("https://site.example", {
      storage: new InMemoryStorageAdapter(),
      fetchFn: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              version: 1,
              networks: {
                main: {
                  bad_peer: "https://peer.example/",
                },
              },
            }),
          ),
        ),
    });
    expect(badTarget.ok).toBe(false);
    if (!badTarget.ok) {
      expect(
        badTarget.diagnostics.some((d) => d.code === "LINKS_MISSING_PEER_NETWORK_NAME"),
      ).toBe(true);
    }

    expect(validatePeerTargetUrl(["java", "script:alert(1)"].join("")).ok).toBe(false);
    expect(validatePeerTargetUrl("https://user:pass@peer.example/net").ok).toBe(false);
    expect(validatePeerTargetUrl("https://peer.example/net?token=abc").ok).toBe(false);
    expect(
      validatePeerTargetUrl("./rel_peer", {
        baseUrl: "https://site.example",
        allowRelativeTargets: false,
      }).ok,
    ).toBe(false);
  });

  it("enforces exact precedence: local override > published links.json > inline > unresolved", async () => {
    const storage = new InMemoryStorageAdapter();
    const resolver = new LinksResolver({
      siteBaseUrl: "https://caller.example/studio/",
      storage,
    });

    await resolver.loadLinks("https://caller.example/studio", {
      fetchFn: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              version: 1,
              networks: {
                planner: {
                  design_peer: "https://published.example/template_craft",
                },
              },
            }),
          ),
        ),
    });

    const inlineLinks = {
      design_peer: "https://inline.example/ignored_craft",
      fallback_peer: "https://inline.example/inline_only",
    };

    // Published beats inline
    const publishedWins = resolver.resolveLink("planner", "design_peer", inlineLinks);
    expect(publishedWins.resolved).toBe(true);
    expect(publishedWins.source).toBe("published");
    expect(publishedWins.target?.resolvedUrl).toBe("https://published.example/template_craft");

    // Inline used when published binding absent
    const inlineFallback = resolver.resolveLink("planner", "fallback_peer", inlineLinks);
    expect(inlineFallback.resolved).toBe(true);
    expect(inlineFallback.source).toBe("inline");
    expect(inlineFallback.target?.resolvedUrl).toBe("https://inline.example/inline_only");

    // Override wins over both published and inline without mutating published document
    const setRes = resolver.setUserOverride(
      "planner",
      "design_peer",
      "https://override.example/custom_craft",
    );
    expect(setRes.ok).toBe(true);
    expect(setRes.storageKey).toBe(
      "nsdeploy-link-v1::https://caller.example/studio::planner::design_peer",
    );

    const overrideWins = resolver.resolveLink("planner", "design_peer", inlineLinks);
    expect(overrideWins.resolved).toBe(true);
    expect(overrideWins.source).toBe("override");
    expect(overrideWins.target?.resolvedUrl).toBe("https://override.example/custom_craft");
    expect(resolver.getPublishedDocument().networks["planner"]?.["design_peer"]).toBe(
      "https://published.example/template_craft",
    );

    // Removing override restores published link
    resolver.removeUserOverride("planner", "design_peer");
    const restored = resolver.resolveLink("planner", "design_peer", inlineLinks);
    expect(restored.source).toBe("published");

    // Unresolved slot returns structured diagnostic
    const unresolved = resolver.resolveLink("planner", "missing_peer", inlineLinks);
    expect(unresolved.resolved).toBe(false);
    expect(unresolved.source).toBe("unresolved");
    expect(unresolved.diagnostics[0]?.code).toBe("LINKS_UNRESOLVED_REFERENCE");
  });

  it("isolates overrides by site base, network name, and reference key", () => {
    const storage = new InMemoryStorageAdapter();
    const resolverA = new LinksResolver({ siteBaseUrl: "https://a.example/app", storage });
    const resolverB = new LinksResolver({ siteBaseUrl: "https://b.example/app", storage });

    expect(buildLinkStorageKey("https://a.example/app/", "net1", "peer")).toBe(
      "nsdeploy-link-v1::https://a.example/app::net1::peer",
    );

    resolverA.setUserOverride("net1", "peer", "https://peer-a.example/target_a");
    resolverA.setUserOverride("net2", "peer", "https://peer-a2.example/target_a2");
    resolverB.setUserOverride("net1", "peer", "https://peer-b.example/target_b");

    expect(resolverA.resolveLink("net1", "peer").target?.resolvedUrl).toBe(
      "https://peer-a.example/target_a",
    );
    expect(resolverA.resolveLink("net2", "peer").target?.resolvedUrl).toBe(
      "https://peer-a2.example/target_a2",
    );
    expect(resolverB.resolveLink("net1", "peer").target?.resolvedUrl).toBe(
      "https://peer-b.example/target_b",
    );
  });

  it("degrades gracefully on storage read failures and surfaces storage write errors", async () => {
    const failingStorage: StorageAdapter = {
      get: () => {
        throw new Error("SecurityError: storage denied");
      },
      set: () => {
        throw new Error("QuotaExceededError");
      },
      remove: () => {
        throw new Error("QuotaExceededError");
      },
    };

    const resolver = new LinksResolver({
      siteBaseUrl: "https://caller.example",
      storage: failingStorage,
    });

    await resolver.loadLinks("https://caller.example", {
      fetchFn: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              version: 1,
              networks: { main: { peer: "https://peer.example/main_peer" } },
            }),
          ),
        ),
    });

    const readFallback = resolver.resolveLink("main", "peer");
    expect(readFallback.resolved).toBe(true);
    expect(readFallback.source).toBe("published");
    expect(readFallback.diagnostics.some((d) => d.code === "LINKS_STORAGE_READ_ERROR")).toBe(true);

    const writeErr = resolver.setUserOverride("main", "peer", "https://other.example/alt");
    expect(writeErr.ok).toBe(false);
    expect(writeErr.diagnostics[0]?.code).toBe("LINKS_STORAGE_WRITE_ERROR");

    // Verify BrowserStorageAdapter delegates cleanly to injected StorageLike
    const storeMap = new Map<string, string>();
    const domStorageStub: StorageLike = {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => {
        storeMap.set(k, v);
      },
      removeItem: (k) => {
        storeMap.delete(k);
      },
    };
    const browserAdapter = new BrowserStorageAdapter(domStorageStub);
    browserAdapter.set("k1", "v1");
    expect(browserAdapter.get("k1")).toBe("v1");
    browserAdapter.remove("k1");
    expect(browserAdapter.get("k1")).toBeNull();
  });
});

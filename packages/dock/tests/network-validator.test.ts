import { describe, expect, it } from "vitest";
import { NetworkValidator, validateNetwork } from "../src/index.js";

describe("NetworkValidator", () => {
  it("validates a multi-agent network including coded tools, toolbox, peer links, action/mcp refs, and sly_data allow rules", () => {
    const validator = new NetworkValidator();
    const network = {
      front_man: "concierge",
      allow: {
        to_downstream: {
          sly_data: ["tenant_id", "locale"],
        },
        from_downstream: {
          sly_data: { reservation_code: "booking_ref", verified: true },
        },
        to_upstream: {
          sly_data: false,
        },
        to_tracing: {
          sly_data: false,
        },
      },
      tools: [
        {
          name: "concierge",
          instructions: "Coordinate user travel and delegate appropriately.",
          function: {
            description: "Primary hospitality concierge",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string" },
              },
              required: ["query"],
            },
          },
          tools: [
            "itinerary_specialist",
            "date_formatter",
            "web_search",
            "/template_craft",
            "https://peer.example/weather_agent",
            "action:book_slot",
            "mcp:calendar/create_event",
          ],
        },
        {
          name: "itinerary_specialist",
          instructions: "Plan custom daily itineraries.",
          function: {
            description: "Generate structured day-by-day travel plans.",
          },
        },
        {
          name: "date_formatter",
          class: "dock.tools.DateFormatter",
          function: {
            description: "Normalize ISO dates cleanly.",
            parameters: {
              type: "object",
              properties: {
                iso_date: { type: "string" },
              },
              required: ["iso_date"],
            },
          },
        },
        {
          name: "web_search",
          toolbox: "builtin.search",
        },
      ],
    };

    const result = validator.validate(network, {
      expectedFrontMan: "concierge",
      knownLinks: { "/template_craft": true },
    });

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.frontMan).toBe("concierge");
    expect(result.tools.map((t) => [t.name, t.kind])).toEqual([
      ["concierge", "llm_agent"],
      ["itinerary_specialist", "llm_agent"],
      ["date_formatter", "coded_tool"],
      ["web_search", "toolbox"],
    ]);
  });

  it("rejects non-object roots, missing/empty tools, duplicate tool names, and ambiguous tool definitions", () => {
    expect(validateNetwork("invalid").errors[0]?.code).toBe("NETWORK_INVALID_ROOT");
    expect(validateNetwork({}).errors[0]?.code).toBe("NETWORK_MISSING_TOOLS");
    expect(validateNetwork({ tools: [] }).errors[0]?.code).toBe("NETWORK_EMPTY_TOOLS");

    const dupAndAmbiguous = validateNetwork({
      tools: [
        { name: "agent_a", instructions: "First" },
        { name: "agent_a", instructions: "Duplicate" },
        { name: "hybrid", instructions: "Mixed", class: "foo.Bar" },
      ],
    });
    expect(dupAndAmbiguous.valid).toBe(false);
    expect(
      dupAndAmbiguous.errors.some((e) => e.code === "NETWORK_DUPLICATE_TOOL_NAME"),
    ).toBe(true);
    expect(
      dupAndAmbiguous.errors.some((e) => e.code === "NETWORK_AMBIGUOUS_TOOL_KIND"),
    ).toBe(true);
  });

  it("enforces valid front_man resolution and LLM-agent requirement", () => {
    const missingFm = validateNetwork(
      {
        tools: [{ name: "worker", instructions: "Do work" }],
      },
      { expectedFrontMan: "concierge" },
    );
    expect(missingFm.valid).toBe(false);
    expect(missingFm.errors.some((e) => e.code === "NETWORK_FRONT_MAN_NOT_FOUND")).toBe(true);

    const codedFm = validateNetwork({
      front_man: "helper",
      tools: [{ name: "helper", class: "site.Helper" }],
    });
    expect(codedFm.valid).toBe(false);
    expect(codedFm.errors.some((e) => e.code === "NETWORK_FRONT_MAN_NOT_LLM_AGENT")).toBe(true);

    const mismatchFm = validateNetwork(
      {
        front_man: "agent_a",
        tools: [
          { name: "agent_a", instructions: "A" },
          { name: "agent_b", instructions: "B" },
        ],
      },
      { expectedFrontMan: "agent_b" },
    );
    expect(mismatchFm.valid).toBe(false);
    expect(mismatchFm.errors.some((e) => e.code === "NETWORK_FRONT_MAN_MISMATCH")).toBe(true);
  });

  it("rejects invalid references, self-references, and delegation cycles", () => {
    const refs = validateNetwork({
      front_man: "a",
      tools: [
        {
          name: "a",
          instructions: "A",
          tools: ["a", "b", "unknown_local_tool", ["java", "script:alert(1)"].join("")],
        },
        {
          name: "b",
          instructions: "B",
          function: { description: "B helper" },
          tools: ["a"],
        },
      ],
    });

    expect(refs.valid).toBe(false);
    expect(refs.errors.some((e) => e.code === "NETWORK_SELF_REFERENCE")).toBe(true);
    expect(refs.errors.some((e) => e.code === "NETWORK_INVALID_TOOL_REFERENCE")).toBe(true);
    expect(refs.errors.some((e) => e.code === "NETWORK_CYCLIC_REFERENCE")).toBe(true);
  });

  it("enforces sly_data allowlist rules, rejects true/wildcard shortcuts, and handles legacy fallback", () => {
    const forbiddenWildcards = validateNetwork({
      allow: {
        to_downstream: { sly_data: true },
        from_downstream: { sly_data: ["*"] },
        to_upstream: { sly_data: { "*": true } },
      },
      tools: [{ name: "a", instructions: "Hi" }],
    });

    expect(forbiddenWildcards.valid).toBe(false);
    expect(
      forbiddenWildcards.errors.filter((e) => e.code === "NETWORK_ALLOW_WILDCARD_FORBIDDEN"),
    ).toHaveLength(3);

    const legacyOnly = validateNetwork({
      allow: {
        sly_data: ["session_id"],
      },
      tools: [{ name: "a", instructions: "Hi" }],
    });
    expect(legacyOnly.valid).toBe(true);
    expect(legacyOnly.info.some((d) => d.code === "NETWORK_LEGACY_ALLOW_SLY_DATA")).toBe(true);

    const shadowedLegacy = validateNetwork({
      allow: {
        sly_data: ["old_field"],
        to_downstream: { sly_data: ["new_field"] },
      },
      tools: [{ name: "a", instructions: "Hi" }],
    });
    expect(shadowedLegacy.valid).toBe(true);
    expect(shadowedLegacy.warnings.some((d) => d.code === "NETWORK_LEGACY_ALLOW_SHADOWED")).toBe(
      true,
    );
  });

  it("rejects data-only purity violations such as unresolved substitutions, includes, and local filesystem paths", () => {
    const impure = validateNetwork({
      tools: [
        {
          name: "bad_agent",
          instructions: 'include "/etc/shared.conf"\nUse endpoint ${API_HOST}',
        },
        {
          name: "bad_coded",
          class: "/Users/dev/secret_tool.py",
        },
      ],
    });

    expect(impure.valid).toBe(false);
    expect(impure.errors.some((e) => e.code === "NETWORK_UNRESOLVED_SUBSTITUTION")).toBe(true);
    expect(impure.errors.some((e) => e.code === "NETWORK_UNSUPPORTED_INCLUDE")).toBe(true);
    expect(impure.errors.some((e) => e.code === "NETWORK_LOCAL_FILESYSTEM_PATH")).toBe(true);
  });
});

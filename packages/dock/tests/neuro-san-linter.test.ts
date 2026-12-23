import { describe, expect, it } from "vitest";
import {
  NEURO_SAN_SUPPORTED_TYPES,
  NeuroSanLinter,
  lintNetworkSchemas,
  lintNeuroSanSchema,
  resolveCommondefs,
} from "../src/index.js";

describe("NeuroSanLinter & commondefs", () => {
  it("accepts all supported primitive and container types, nested objects, and typed arrays", () => {
    const linter = new NeuroSanLinter();

    const schema = {
      type: "object",
      properties: {
        s: { type: "string" },
        i1: { type: "int" },
        i2: { type: "integer" },
        f: { type: "float" },
        n: { type: "number" },
        b1: { type: "bool" },
        b2: { type: "boolean" },
        freeObj: { type: "object" },
        itemsList: {
          type: "array",
          items: {
            type: "object",
            properties: {
              itemId: { type: "string" },
              qty: { type: "integer" },
            },
            required: ["itemId"],
          },
        },
      },
      required: ["s", "itemsList"],
    };

    expect(NEURO_SAN_SUPPORTED_TYPES).toHaveLength(9);
    const result = linter.lintSchema(schema);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("rejects non-object schemas, wrong root types, union types, unsupported types, and missing array items", () => {
    expect(lintNeuroSanSchema(null).diagnostics[0]?.code).toBe("NEUROSAN_SCHEMA_NOT_OBJECT");

    const wrongRoot = lintNeuroSanSchema({ type: "string" });
    expect(wrongRoot.valid).toBe(false);
    expect(wrongRoot.diagnostics[0]?.code).toBe("NEUROSAN_ROOT_TYPE_NOT_OBJECT");

    const unionProp = lintNeuroSanSchema({
      type: "object",
      properties: {
        mixed: { type: ["string", "null"] },
      },
    });
    expect(unionProp.valid).toBe(false);
    expect(unionProp.errors.some((e) => e.code === "NEUROSAN_UNION_TYPE_UNSUPPORTED")).toBe(true);

    const unsupportedType = lintNeuroSanSchema({
      type: "object",
      properties: {
        createdAt: { type: "date" },
      },
    });
    expect(unsupportedType.valid).toBe(false);
    expect(unsupportedType.errors.some((e) => e.code === "NEUROSAN_UNSUPPORTED_TYPE")).toBe(true);

    const missingItems = lintNeuroSanSchema({
      type: "object",
      properties: {
        tags: { type: "array" },
      },
    });
    expect(missingItems.valid).toBe(false);
    expect(missingItems.errors.some((e) => e.code === "NEUROSAN_ARRAY_MISSING_ITEMS")).toBe(true);
  });

  it("rejects missing required fields, nested parameters keys, invalid names, and reserved Pydantic fields", () => {
    const missingRequired = lintNeuroSanSchema({
      type: "object",
      properties: {
        nested: {
          type: "object",
          properties: { a: { type: "string" } },
          required: ["missing_nested"],
        },
      },
      required: ["missing_top"],
    });
    expect(missingRequired.valid).toBe(false);
    expect(
      missingRequired.errors.filter((e) => e.code === "NEUROSAN_MISSING_REQUIRED_PROPERTY"),
    ).toHaveLength(2);

    const nestedParams = lintNeuroSanSchema({
      type: "object",
      properties: {
        parameters: { type: "string" },
        orders: {
          type: "array",
          items: {
            type: "object",
            properties: {
              parameters: { type: "string" },
            },
          },
        },
      },
    });
    expect(nestedParams.valid).toBe(false);
    expect(
      nestedParams.errors.filter((e) => e.code === "NEUROSAN_NESTED_PARAMETERS_FORBIDDEN"),
    ).toHaveLength(2);

    const invalidAndReservedNames = lintNeuroSanSchema({
      type: "object",
      properties: {
        _privateField: { type: "string" },
        "bad-hyphen": { type: "string" },
        model_config: { type: "string" },
        model_dump_json: { type: "string" },
        model_validate_strings: { type: "string" },
      },
    });
    expect(invalidAndReservedNames.valid).toBe(false);
    expect(
      invalidAndReservedNames.errors.filter((e) => e.code === "NEUROSAN_INVALID_FIELD_NAME"),
    ).toHaveLength(2);
    expect(
      invalidAndReservedNames.errors.filter((e) => e.code === "NEUROSAN_RESERVED_FIELD_NAME"),
    ).toHaveLength(3);
  });

  it("rejects unsupported composite schema keywords and emits warnings for ignored keywords", () => {
    const composite = lintNeuroSanSchema({
      type: "object",
      properties: {
        choice: {
          anyOf: [{ type: "string" }, { type: "integer" }],
        },
      },
    });
    expect(composite.valid).toBe(false);
    expect(
      composite.errors.some((e) => e.code === "NEUROSAN_UNSUPPORTED_COMPOSITE_SCHEMA"),
    ).toBe(true);

    const ignoredKw = lintNeuroSanSchema({
      type: "object",
      additionalProperties: false,
      properties: {
        email: { type: "string", format: "email" },
      },
    });
    expect(ignoredKw.valid).toBe(true);
    expect(ignoredKw.warnings.filter((w) => w.code === "NEUROSAN_IGNORED_SCHEMA_KEYWORD")).toHaveLength(2);
  });

  it("resolves commondefs and validates sly_data_schema and sly_data_output_schema", () => {
    const network = {
      commondefs: {
        replacement_strings: {
          brand: "Harbor Tours",
        },
        replacement_values: {
          booking_params: {
            type: "object",
            properties: {
              tour_id: { type: "string" },
              guests: { type: "integer" },
            },
            required: ["tour_id"],
          },
        },
      },
      tools: [
        {
          name: "concierge",
          instructions: 'Welcome to {brand}. Return JSON like {"ok": true}.',
          function: {
            description: "Book a harbor tour",
            parameters: "{booking_params}",
          },
          sly_data_schema: {
            type: "object",
            properties: {
              auth_token: { type: "string" },
            },
          },
          sly_data_output_schema: {
            type: "object",
            properties: {
              reservation_id: { type: "string" },
            },
          },
        },
      ],
    };

    const linterResult = lintNetworkSchemas(network);
    expect(linterResult.valid).toBe(true);
    expect(linterResult.errors).toHaveLength(0);

    const resolved = resolveCommondefs(network);
    expect(resolved.ok).toBe(true);
    const resolvedTools = resolved.resolvedNetwork["tools"] as Array<Record<string, unknown>>;
    expect(resolvedTools[0]?.["instructions"]).toBe(
      'Welcome to Harbor Tours. Return JSON like {"ok": true}.',
    );
  });

  it("detects commondefs cycles, missing definitions, and excessive substitution depth", () => {
    const strCycle = resolveCommondefs({
      commondefs: {
        replacement_strings: {
          a: "hi {b}",
          b: "bye {a}",
        },
      },
      tools: [{ name: "t", instructions: "{a}" }],
    });
    expect(strCycle.ok).toBe(false);
    expect(strCycle.diagnostics.some((d) => d.code === "COMMONDEFS_CYCLE")).toBe(true);

    const valCycle = resolveCommondefs({
      commondefs: {
        replacement_values: {
          x: "{y}",
          y: "{x}",
        },
      },
      tools: [{ name: "t", function: { parameters: "{x}" } }],
    });
    expect(valCycle.ok).toBe(false);
    expect(valCycle.diagnostics.some((d) => d.code === "COMMONDEFS_CYCLE")).toBe(true);

    const missing = resolveCommondefs({
      commondefs: { replacement_strings: {} },
      tools: [{ name: "t", instructions: "Hello {missing_key}" }],
    });
    expect(missing.ok).toBe(false);
    expect(
      missing.diagnostics.some((d) => d.code === "COMMONDEFS_UNRESOLVED_PLACEHOLDER"),
    ).toBe(true);

    const deepChain = resolveCommondefs(
      {
        commondefs: {
          replacement_strings: {
            k1: "{k2}",
            k2: "{k3}",
            k3: "{k4}",
            k4: "done",
          },
        },
        tools: [{ name: "t", instructions: "{k1}" }],
      },
      { maxSubstitutionDepth: 2 },
    );
    expect(deepChain.ok).toBe(false);
    expect(deepChain.diagnostics.some((d) => d.code === "COMMONDEFS_MAX_DEPTH_EXCEEDED")).toBe(
      true,
    );
  });
});

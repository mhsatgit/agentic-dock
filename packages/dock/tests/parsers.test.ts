import { describe, expect, it } from "vitest";
import { parseHocon, parseJson } from "../src/index.js";

describe("JSON & Restricted HOCON Parsers", () => {
  it("parses valid JSON and enforces syntax, size, depth, and root checks", () => {
    const ok = parseJson<{ hello: string; nums: number[] }>('{"hello": "world", "nums": [1, 2]}');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value).toEqual({ hello: "world", nums: [1, 2] });
    }

    const syntaxErr = parseJson('{\n  "a": 1,\n  "b": \n}');
    expect(syntaxErr.ok).toBe(false);
    if (!syntaxErr.ok) {
      expect(syntaxErr.diagnostics[0]?.code).toBe("JSON_SYNTAX_ERROR");
      expect(syntaxErr.diagnostics[0]?.line).toBeDefined();
    }

    const tooLarge = parseJson('{"k":"value"}', { maxBytes: 5 });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.diagnostics[0]?.code).toBe("JSON_INPUT_TOO_LARGE");
    }

    const deepJson = `${"[".repeat(10)}1${"]".repeat(10)}`;
    const tooDeep = parseJson(deepJson, { maxDepth: 5 });
    expect(tooDeep.ok).toBe(false);
    if (!tooDeep.ok) {
      expect(tooDeep.diagnostics[0]?.code).toBe("JSON_MAX_DEPTH_EXCEEDED");
    }

    const rootNotObj = parseJson("[1, 2, 3]", { requirePlainObjectRoot: true });
    expect(rootNotObj.ok).toBe(false);
    if (!rootNotObj.ok) {
      expect(rootNotObj.diagnostics[0]?.code).toBe("JSON_ROOT_NOT_OBJECT");
    }
  });

  it("parses valid restricted HOCON objects, arrays, scalars, comments, merges, and escaping", () => {
    const hocon = `
      # Top comment
      front_man = "concierge"
      retry_limit: 3
      ratio = 1.25e2
      enabled = true
      disabled: false
      nothing = null
      "url": "https://site.example/sub#anchor//not-comment"
      "include": "valid-quoted-key-name"

      meta {
        author: "Team \\"Dock\\""
      }
      meta {
        unicode: "\\u0041B\\nC\\tD"
      }

      tools: [
        {
          name: concierge
          instructions = """
          Line 1
          Line 2 with "quotes"
          """
          tags = [
            alpha
            beta,
          ]
        }
      ] // trailing comment
    `;

    const res = parseHocon<Record<string, unknown>>(hocon, { requireObjectRoot: true });
    expect(res.ok).toBe(true);
    if (!res.ok) {
      return;
    }

    expect(res.value["front_man"]).toBe("concierge");
    expect(res.value["retry_limit"]).toBe(3);
    expect(res.value["ratio"]).toBe(125);
    expect(res.value["enabled"]).toBe(true);
    expect(res.value["disabled"]).toBe(false);
    expect(res.value["nothing"]).toBeNull();
    expect(res.value["url"]).toBe("https://site.example/sub#anchor//not-comment");
    expect(res.value["include"]).toBe("valid-quoted-key-name");
    expect(res.value["meta"]).toEqual({
      author: 'Team "Dock"',
      unicode: "AB\nC\tD",
    });

    const tools = res.value["tools"] as Array<Record<string, unknown>>;
    expect(tools).toHaveLength(1);
    expect(tools[0]?.["name"]).toBe("concierge");
    expect(String(tools[0]?.["instructions"])).toContain("Line 1");
    expect(String(tools[0]?.["instructions"])).toContain('Line 2 with "quotes"');
    expect(tools[0]?.["tags"]).toEqual(["alpha", "beta"]);
  });

  it("rejects include directives, substitutions, append operators, and concatenation", () => {
    const inc1 = parseHocon('include "shared.hocon"\ntools: []');
    expect(inc1.ok).toBe(false);
    if (!inc1.ok) {
      expect(inc1.diagnostics[0]?.code).toBe("HOCON_UNSUPPORTED_INCLUDE");
    }

    const inc2 = parseHocon('include file("/etc/secret.conf")');
    expect(inc2.ok).toBe(false);
    if (!inc2.ok) {
      expect(inc2.diagnostics[0]?.code).toBe("HOCON_UNSUPPORTED_INCLUDE");
    }

    const sub = parseHocon("front_man: ${FRONT_MAN}");
    expect(sub.ok).toBe(false);
    if (!sub.ok) {
      expect(sub.diagnostics[0]?.code).toBe("HOCON_UNSUPPORTED_SUBSTITUTION");
    }

    const optSub = parseHocon("endpoint: ${?OPTIONAL_ENDPOINT}");
    expect(optSub.ok).toBe(false);
    if (!optSub.ok) {
      expect(optSub.diagnostics[0]?.code).toBe("HOCON_UNSUPPORTED_SUBSTITUTION");
    }

    const inlineSub = parseHocon("path: prefix${VAR}");
    expect(inlineSub.ok).toBe(false);
    if (!inlineSub.ok) {
      expect(inlineSub.diagnostics[0]?.code).toBe("HOCON_UNSUPPORTED_SUBSTITUTION");
    }

    const appendOp = parseHocon('tools += "extra_agent"');
    expect(appendOp.ok).toBe(false);
    if (!appendOp.ok) {
      expect(appendOp.diagnostics[0]?.code).toBe("HOCON_UNSUPPORTED_OPERATOR");
    }

    const concat = parseHocon('greeting: "hello" "world"');
    expect(concat.ok).toBe(false);
    if (!concat.ok) {
      expect(concat.diagnostics[0]?.code).toBe("HOCON_UNSUPPORTED_CONCATENATION");
    }
  });

  it("handles malformed brackets cleanly without hanging and enforces resource limits", () => {
    // Regression test for nsdeploy bracket stall bug (`}` inside array)
    const mismatched = parseHocon('{ "tools": [ "a" }');
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) {
      expect(mismatched.diagnostics[0]?.code).toBe("HOCON_SYNTAX_ERROR");
      expect(mismatched.diagnostics[0]?.line).toBeDefined();
      expect(mismatched.diagnostics[0]?.column).toBeDefined();
    }

    const unterminatedTriple = parseHocon('instructions: """missing close');
    expect(unterminatedTriple.ok).toBe(false);
    if (!unterminatedTriple.ok) {
      expect(unterminatedTriple.diagnostics[0]?.code).toBe("HOCON_UNTERMINATED_STRING");
    }

    const unquotedUrl = parseHocon("url: https://example.com");
    expect(unquotedUrl.ok).toBe(false);

    const deepObj = `${"{ a: ".repeat(12)}1${" }".repeat(12)}`;
    const tooDeep = parseHocon(deepObj, { maxDepth: 8 });
    expect(tooDeep.ok).toBe(false);
    if (!tooDeep.ok) {
      expect(tooDeep.diagnostics[0]?.code).toBe("HOCON_MAX_DEPTH_EXCEEDED");
    }

    const oversized = parseHocon('a: "1234567890"', { maxBytes: 8 });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.diagnostics[0]?.code).toBe("HOCON_INPUT_TOO_LARGE");
    }
  });
});

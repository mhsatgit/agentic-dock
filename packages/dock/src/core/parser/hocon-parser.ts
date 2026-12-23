/**
 * Restricted, browser-safe, CSP-compliant HOCON parser for Open Agentic Web MVP 0.3.
 *
 * Implements strictly the verified data-only HOCON subset without `include`,
 * `${...}` / `${?...}` substitutions, concatenation, or code execution.
 */

import { createDiagnostic, type DockDiagnostic } from "../diagnostics.js";
import { hasOwnKey, isPlainObject, isUnsafeObjectKey, safeDeepMerge, safeDefineProperty } from "../shared/safe-object.js";
import {
  DEFAULT_MAX_ARRAY_LENGTH,
  DEFAULT_MAX_OBJECT_KEYS,
  DEFAULT_MAX_PARSE_BYTES,
  DEFAULT_MAX_PARSE_DEPTH,
} from "./json-parser.js";

export interface HoconParseOptions {
  /** Maximum UTF-8 byte length accepted before parsing. Default: 2 MiB. */
  readonly maxBytes?: number | undefined;
  /** Maximum container nesting depth. Default: 64. */
  readonly maxDepth?: number | undefined;
  /** Maximum number of items in any single array. Default: 10000. */
  readonly maxArrayLength?: number | undefined;
  /** Maximum number of own properties in any single object. Default: 10000. */
  readonly maxObjectKeys?: number | undefined;
  /** Require root value to be an object (`{...}` or unbraced key/value pairs). Default: false. */
  readonly requireObjectRoot?: boolean | undefined;
  /** Reject `__proto__`, `constructor`, and `prototype` keys anywhere in input. Default: true. */
  readonly rejectUnsafeKeys?: boolean | undefined;
}

export type HoconParseResult<T = unknown> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly diagnostics: readonly DockDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly diagnostics: readonly DockDiagnostic[];
    };

class HoconSyntaxError extends Error {
  readonly code: string;
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly suggestion?: string | undefined;

  constructor(params: {
    readonly code: string;
    readonly message: string;
    readonly path: string;
    readonly line: number;
    readonly column: number;
    readonly suggestion?: string | undefined;
  }) {
    super(params.message);
    this.name = "HoconSyntaxError";
    this.code = params.code;
    this.path = params.path;
    this.line = params.line;
    this.column = params.column;
    this.suggestion = params.suggestion;
  }
}

const FORBIDDEN_UNQUOTED_CHARS = new Set([
  "$",
  '"',
  "{",
  "}",
  "[",
  "]",
  ":",
  "=",
  ",",
  "+",
  "#",
  "`",
  "^",
  "?",
  "!",
  "@",
  "*",
  "&",
  "\\",
]);

const JSON_NUMBER_RE = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;

function isHorizontalWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\r" || ch === "\v" || ch === "\f" || ch === "\u00a0" || ch === "\ufeff";
}

interface Limits {
  readonly maxDepth: number;
  readonly maxArrayLength: number;
  readonly maxObjectKeys: number;
  readonly rejectUnsafeKeys: boolean;
}

class HoconScanner {
  private readonly input: string;
  private readonly limits: Limits;
  private pos = 0;
  private line = 1;
  private column = 1;

  constructor(input: string, limits: Limits) {
    this.input = input;
    this.limits = limits;
  }

  private isEof(): boolean {
    return this.pos >= this.input.length;
  }

  private peek(offset = 0): string {
    return this.input.charAt(this.pos + offset);
  }

  private startsWith(prefix: string): boolean {
    return this.input.startsWith(prefix, this.pos);
  }

  private advance(): string {
    const ch = this.input.charAt(this.pos);
    this.pos += 1;
    if (ch === "\n") {
      this.line += 1;
      this.column = 1;
    } else {
      this.column += 1;
    }
    return ch;
  }

  private failHere(
    code: string,
    message: string,
    path: string,
    suggestion?: string,
  ): never {
    throw new HoconSyntaxError({
      code,
      message,
      path,
      line: this.line,
      column: this.column,
      suggestion,
    });
  }

  private skipComment(): boolean {
    if (this.peek() === "#") {
      while (!this.isEof() && this.peek() !== "\n") {
        this.advance();
      }
      return true;
    }
    if (this.startsWith("//")) {
      while (!this.isEof() && this.peek() !== "\n") {
        this.advance();
      }
      return true;
    }
    if (this.startsWith("/*")) {
      this.failHere(
        "HOCON_UNSUPPORTED_COMMENT",
        'C-style "/* ... */" block comments are not part of standard HOCON. Use "#" or "//" line comments.',
        "$",
      );
    }
    return false;
  }

  /**
   * Skips whitespace and `#` / `//` comments.
   * Returns `true` if at least one newline was consumed.
   */
  private skipWhitespaceAndComments(consumeNewlines: boolean): boolean {
    let sawNewline = false;
    while (!this.isEof()) {
      const ch = this.peek();
      if (isHorizontalWhitespace(ch)) {
        this.advance();
        continue;
      }
      if (ch === "\n") {
        if (!consumeNewlines) {
          break;
        }
        sawNewline = true;
        this.advance();
        continue;
      }
      if (this.skipComment()) {
        continue;
      }
      break;
    }
    return sawNewline;
  }

  private checkDepth(depth: number, path: string): void {
    if (depth > this.limits.maxDepth) {
      this.failHere(
        "HOCON_MAX_DEPTH_EXCEEDED",
        `HOCON nesting depth exceeded maximum allowed (${String(this.limits.maxDepth)}) at "${path}".`,
        path,
      );
    }
  }

  private parseTripleQuotedString(path: string): string {
    const startLine = this.line;
    const startCol = this.column;
    // Consume opening `"""`
    this.advance();
    this.advance();
    this.advance();

    const parts: string[] = [];
    while (!this.isEof()) {
      if (this.startsWith('"""')) {
        let quoteRun = 0;
        while (!this.isEof() && this.peek() === '"') {
          quoteRun += 1;
          this.advance();
        }
        const extraQuotes = quoteRun - 3;
        for (let i = 0; i < extraQuotes; i += 1) {
          parts.push('"');
        }
        return parts.join("");
      }
      parts.push(this.advance());
    }

    throw new HoconSyntaxError({
      code: "HOCON_UNTERMINATED_STRING",
      message: 'Unterminated triple-quoted string (missing closing """).',
      path,
      line: startLine,
      column: startCol,
    });
  }

  private parseQuotedString(path: string): string {
    if (this.startsWith('"""')) {
      return this.parseTripleQuotedString(path);
    }

    const startLine = this.line;
    const startCol = this.column;
    this.advance(); // opening '"'

    const chars: string[] = [];
    while (!this.isEof()) {
      const ch = this.advance();
      if (ch === '"') {
        return chars.join("");
      }
      if (ch === "\n" || ch === "\r") {
        throw new HoconSyntaxError({
          code: "HOCON_UNTERMINATED_STRING",
          message: 'Unescaped newline inside double-quoted string. Use "\\n" or """...""".',
          path,
          line: startLine,
          column: startCol,
        });
      }
      if (ch === "\\") {
        if (this.isEof()) {
          throw new HoconSyntaxError({
            code: "HOCON_UNTERMINATED_STRING",
            message: "Unterminated escape sequence in quoted string.",
            path,
            line: startLine,
            column: startCol,
          });
        }
        const esc = this.advance();
        switch (esc) {
          case '"':
            chars.push('"');
            break;
          case "\\":
            chars.push("\\");
            break;
          case "/":
            chars.push("/");
            break;
          case "b":
            chars.push("\b");
            break;
          case "f":
            chars.push("\f");
            break;
          case "n":
            chars.push("\n");
            break;
          case "r":
            chars.push("\r");
            break;
          case "t":
            chars.push("\t");
            break;
          case "u": {
            let hex = "";
            for (let i = 0; i < 4; i += 1) {
              if (this.isEof()) {
                this.failHere("HOCON_INVALID_ESCAPE", "Incomplete \\uXXXX unicode escape.", path);
              }
              hex += this.advance();
            }
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              this.failHere("HOCON_INVALID_ESCAPE", `Invalid unicode escape "\\u${hex}".`, path);
            }
            chars.push(String.fromCharCode(Number.parseInt(hex, 16)));
            break;
          }
          default:
            this.failHere("HOCON_INVALID_ESCAPE", `Invalid string escape sequence "\\${esc}".`, path);
        }
        continue;
      }
      chars.push(ch);
    }

    throw new HoconSyntaxError({
      code: "HOCON_UNTERMINATED_STRING",
      message: "Unterminated quoted string (missing closing '\"').",
      path,
      line: startLine,
      column: startCol,
    });
  }

  private parseUnquotedKey(path: string): string {
    const startLine = this.line;
    const startCol = this.column;
    const chars: string[] = [];

    while (!this.isEof()) {
      const ch = this.peek();
      if (
        isHorizontalWhitespace(ch) ||
        ch === "\n" ||
        ch === ":" ||
        ch === "=" ||
        ch === "{" ||
        ch === "}" ||
        ch === "#" ||
        this.startsWith("//")
      ) {
        break;
      }
      if (ch === "+" && this.peek(1) === "=") {
        break;
      }
      if (FORBIDDEN_UNQUOTED_CHARS.has(ch)) {
        if (this.startsWith("${")) {
          this.failHere(
            "HOCON_UNSUPPORTED_SUBSTITUTION",
            "HOCON substitutions (${...}) are not supported in keys or data-only mode.",
            path,
          );
        }
        this.failHere(
          "HOCON_SYNTAX_ERROR",
          `Unexpected character "${ch}" in unquoted object key.`,
          path,
        );
      }
      chars.push(this.advance());
    }

    const key = chars.join("");
    if (key.length === 0) {
      throw new HoconSyntaxError({
        code: "HOCON_SYNTAX_ERROR",
        message: "Expected object key.",
        path,
        line: startLine,
        column: startCol,
      });
    }
    return key;
  }

  private parseUnquotedScalar(path: string): string | number | boolean | null {
    const startLine = this.line;
    const startCol = this.column;
    const raw: string[] = [];

    while (!this.isEof()) {
      const ch = this.peek();
      if (
        ch === "\n" ||
        ch === "," ||
        ch === "}" ||
        ch === "]" ||
        ch === "#" ||
        this.startsWith("//")
      ) {
        break;
      }
      if (this.startsWith("${")) {
        this.failHere(
          "HOCON_UNSUPPORTED_SUBSTITUTION",
          "HOCON substitutions (${...} / ${?...}) are unsupported in data-only mode.",
          path,
          "Resolve substitutions cleanly before serving the network file.",
        );
      }
      if (ch === '"' || ch === "{" || ch === "[" || ch === ":" || ch === "=") {
        if (ch === '"' || ch === "{" || ch === "[") {
          this.failHere(
            "HOCON_UNSUPPORTED_CONCATENATION",
            `Unexpected "${ch}" while reading unquoted value (HOCON string/value concatenation is unsupported).`,
            path,
          );
        }
        this.failHere(
          "HOCON_SYNTAX_ERROR",
          `Forbidden unquoted character "${ch}". Wrap URLs or values containing ":" or "=" in quotes.`,
          path,
        );
      }
      if (FORBIDDEN_UNQUOTED_CHARS.has(ch)) {
        this.failHere(
          "HOCON_SYNTAX_ERROR",
          `Forbidden unquoted character "${ch}". Quote the value explicitly if literal text is intended.`,
          path,
        );
      }
      raw.push(this.advance());
    }

    const text = raw.join("").trim();
    if (text.length === 0) {
      throw new HoconSyntaxError({
        code: "HOCON_SYNTAX_ERROR",
        message: "Expected a value.",
        path,
        line: startLine,
        column: startCol,
      });
    }

    if (/^(?:file|url|classpath)\s*\(/i.test(text)) {
      this.failHere(
        "HOCON_UNSUPPORTED_DIRECTIVE",
        `External resource directive "${text}" is disallowed in browser data-only mode.`,
        path,
      );
    }

    if (text === "include") {
      this.failHere(
        "HOCON_UNSUPPORTED_INCLUDE",
        'HOCON "include" directives are unsupported in browser data-only mode.',
        path,
      );
    }

    if (text === "true") {
      return true;
    }
    if (text === "false") {
      return false;
    }
    if (text === "null") {
      return null;
    }

    if (JSON_NUMBER_RE.test(text)) {
      const num = Number(text);
      if (!Number.isFinite(num)) {
        throw new HoconSyntaxError({
          code: "HOCON_INVALID_NUMBER",
          message: `Numeric value "${text}" is out of finite IEEE-754 range.`,
          path,
          line: startLine,
          column: startCol,
        });
      }
      return num;
    }

    return text;
  }

  private assertNoValueConcatenation(path: string, terminatorSet: string): void {
    this.skipWhitespaceAndComments(false);
    if (this.isEof()) {
      return;
    }
    const next = this.peek();
    if (
      next === "\n" ||
      next === "," ||
      next === "}" ||
      next === "]" ||
      terminatorSet.includes(next)
    ) {
      return;
    }
    if (this.startsWith("${")) {
      this.failHere(
        "HOCON_UNSUPPORTED_SUBSTITUTION",
        "HOCON substitutions (${...} / ${?...}) are unsupported in data-only mode.",
        path,
      );
    }
    this.failHere(
      "HOCON_UNSUPPORTED_CONCATENATION",
      `Unexpected token "${next}" immediately following value. Value concatenation is unsupported in restricted HOCON.`,
      path,
    );
  }

  private parseValue(depth: number, path: string): unknown {
    this.checkDepth(depth, path);
    this.skipWhitespaceAndComments(true);

    if (this.isEof()) {
      this.failHere("HOCON_SYNTAX_ERROR", "Unexpected end of input while expecting a value.", path);
    }

    const ch = this.peek();
    if (this.startsWith("${")) {
      this.failHere(
        "HOCON_UNSUPPORTED_SUBSTITUTION",
        "HOCON substitutions (${...} / ${?...}) are unsupported in data-only mode.",
        path,
        "Pre-resolve all substitutions cleanly into concrete JSON/HOCON data.",
      );
    }
    if (ch === "{") {
      return this.parseObject(true, depth, path);
    }
    if (ch === "[") {
      return this.parseArray(depth, path);
    }
    if (ch === '"') {
      return this.parseQuotedString(path);
    }
    if (ch === "}" || ch === "]" || ch === ",") {
      this.failHere("HOCON_SYNTAX_ERROR", `Unexpected "${ch}" while expecting a value.`, path);
    }
    return this.parseUnquotedScalar(path);
  }

  private parseArray(depth: number, path: string): unknown[] {
    this.checkDepth(depth, path);
    this.advance(); // '['
    const items: unknown[] = [];

    this.skipWhitespaceAndComments(true);
    if (!this.isEof() && this.peek() === "]") {
      this.advance();
      return items;
    }

    while (true) {
      this.skipWhitespaceAndComments(true);
      if (this.isEof()) {
        this.failHere("HOCON_UNTERMINATED_ARRAY", 'Unterminated array (missing closing "]").', path);
      }
      if (this.peek() === "]") {
        this.advance();
        return items;
      }

      if (items.length >= this.limits.maxArrayLength) {
        this.failHere(
          "HOCON_MAX_ARRAY_LENGTH",
          `Array length exceeded maximum allowed (${String(this.limits.maxArrayLength)}) at "${path}".`,
          path,
        );
      }

      const itemIndex = items.length;
      const itemPath = `${path}[${String(itemIndex)}]`;
      const beforePos = this.pos;
      const value = this.parseValue(depth + 1, itemPath);
      if (this.pos === beforePos) {
        this.failHere("HOCON_SYNTAX_ERROR", "Parser failed to advance inside array.", itemPath);
      }
      items.push(value);

      this.assertNoValueConcatenation(itemPath, "]");

      const sawNewline = this.skipWhitespaceAndComments(true);
      if (this.isEof()) {
        this.failHere("HOCON_UNTERMINATED_ARRAY", 'Unterminated array (missing closing "]").', path);
      }
      const sep = this.peek();
      if (sep === "]") {
        this.advance();
        return items;
      }
      if (sep === ",") {
        this.advance();
        this.skipWhitespaceAndComments(true);
        if (!this.isEof() && this.peek() === ",") {
          this.failHere("HOCON_SYNTAX_ERROR", 'Unexpected consecutive commas ",," in array.', path);
        }
        continue;
      }
      if (sawNewline) {
        continue;
      }
      this.failHere(
        "HOCON_SYNTAX_ERROR",
        `Expected ",", newline, or "]" after array item at "${itemPath}", found "${sep}".`,
        itemPath,
      );
    }
  }

  private assignObjectEntry(
    obj: Record<string, unknown>,
    key: string,
    incoming: unknown,
    keyPath: string,
  ): void {
    if (isUnsafeObjectKey(key)) {
      if (this.limits.rejectUnsafeKeys) {
        this.failHere(
          "HOCON_UNSAFE_KEY",
          `Disallowed prototype-related key "${key}" at "${keyPath}".`,
          keyPath,
        );
      }
      return;
    }

    const existing = hasOwnKey(obj, key) ? obj[key] : undefined;
    if (isPlainObject(existing) && isPlainObject(incoming)) {
      const merged = safeDeepMerge(existing, incoming, this.limits.maxDepth);
      if (Object.keys(merged).length > this.limits.maxObjectKeys) {
        this.failHere(
          "HOCON_MAX_OBJECT_KEYS",
          `Merged object key count exceeded maximum allowed (${String(this.limits.maxObjectKeys)}) at "${keyPath}".`,
          keyPath,
        );
      }
      safeDefineProperty(obj, key, merged);
      return;
    }

    if (!hasOwnKey(obj, key) && Object.keys(obj).length >= this.limits.maxObjectKeys) {
      this.failHere(
        "HOCON_MAX_OBJECT_KEYS",
        `Object key count exceeded maximum allowed (${String(this.limits.maxObjectKeys)}) at "${keyPath}".`,
        keyPath,
      );
    }
    safeDefineProperty(obj, key, incoming);
  }

  private parseObject(
    braced: boolean,
    depth: number,
    path: string,
  ): Record<string, unknown> {
    this.checkDepth(depth, path);
    if (braced) {
      this.advance(); // '{'
    }

    const obj: Record<string, unknown> = {};

    while (true) {
      this.skipWhitespaceAndComments(true);
      if (this.isEof()) {
        if (braced) {
          this.failHere("HOCON_UNTERMINATED_OBJECT", 'Unterminated object (missing closing "}").', path);
        }
        return obj;
      }

      const next = this.peek();
      if (next === "}") {
        if (!braced) {
          this.failHere("HOCON_SYNTAX_ERROR", 'Unexpected closing "}" in unbraced root object.', path);
        }
        this.advance();
        return obj;
      }
      if (next === "]" || next === ",") {
        this.failHere("HOCON_SYNTAX_ERROR", `Unexpected "${next}" while expecting an object key.`, path);
      }

      const beforePos = this.pos;
      let key: string;
      let keyWasQuoted = false;
      if (next === '"') {
        keyWasQuoted = true;
        key = this.parseQuotedString(path);
      } else {
        key = this.parseUnquotedKey(path);
      }

      if (this.pos === beforePos) {
        this.failHere("HOCON_SYNTAX_ERROR", "Parser failed to advance while reading object key.", path);
      }

      const keyPath = path === "$" ? `$.${key}` : `${path}.${key}`;
      this.skipWhitespaceAndComments(false);

      if (!keyWasQuoted && key === "include") {
        const afterKey = this.peek();
        if (afterKey !== ":" && afterKey !== "=" && afterKey !== "{") {
          this.failHere(
            "HOCON_UNSUPPORTED_INCLUDE",
            'HOCON "include" directives are unsupported in browser data-only mode.',
            path,
            "Inline the network definition into a single self-contained document.",
          );
        }
      }

      if (this.startsWith("+=")) {
        this.failHere(
          "HOCON_UNSUPPORTED_OPERATOR",
          `Unsupported "+=" append operator at "${keyPath}". Provide a complete array literal instead.`,
          keyPath,
        );
      }

      let value: unknown;
      const sepOrBrace = this.peek();
      if (sepOrBrace === ":" || sepOrBrace === "=") {
        this.advance();
        value = this.parseValue(depth + 1, keyPath);
      } else if (sepOrBrace === "{") {
        value = this.parseObject(true, depth + 1, keyPath);
      } else {
        this.failHere(
          "HOCON_SYNTAX_ERROR",
          `Expected ":", "=", or "{" after key "${key}" at "${keyPath}".`,
          keyPath,
        );
      }

      this.assignObjectEntry(obj, key, value, keyPath);
      this.assertNoValueConcatenation(keyPath, braced ? "}" : "");

      const sawNewline = this.skipWhitespaceAndComments(true);
      if (this.isEof()) {
        if (braced) {
          this.failHere("HOCON_UNTERMINATED_OBJECT", 'Unterminated object (missing closing "}").', path);
        }
        return obj;
      }

      const post = this.peek();
      if (post === "}") {
        if (!braced) {
          this.failHere("HOCON_SYNTAX_ERROR", 'Unexpected closing "}" in unbraced root object.', path);
        }
        this.advance();
        return obj;
      }
      if (post === ",") {
        this.advance();
        this.skipWhitespaceAndComments(true);
        if (!this.isEof() && this.peek() === ",") {
          this.failHere("HOCON_SYNTAX_ERROR", 'Unexpected consecutive commas ",," in object.', path);
        }
        continue;
      }
      if (sawNewline) {
        continue;
      }
      this.failHere(
        "HOCON_SYNTAX_ERROR",
        `Expected ",", newline, or "}" after property "${key}" at "${keyPath}", found "${post}".`,
        keyPath,
      );
    }
  }

  parseRoot(requireObjectRoot: boolean): unknown {
    this.skipWhitespaceAndComments(true);
    if (this.isEof()) {
      this.failHere("HOCON_EMPTY_INPUT", "HOCON document cannot be empty.", "$");
    }

    const first = this.peek();
    let result: unknown;

    if (first === "{") {
      result = this.parseObject(true, 1, "$");
    } else if (first === "[") {
      if (requireObjectRoot) {
        this.failHere(
          "HOCON_ROOT_NOT_OBJECT",
          "HOCON root value must be an object, not an array.",
          "$",
        );
      }
      result = this.parseArray(1, "$");
    } else if (this.startsWith("${")) {
      this.failHere(
        "HOCON_UNSUPPORTED_SUBSTITUTION",
        "HOCON substitutions (${...} / ${?...}) are unsupported in data-only mode.",
        "$",
      );
    } else {
      result = this.parseObject(false, 1, "$");
    }

    this.skipWhitespaceAndComments(true);
    if (!this.isEof()) {
      this.failHere(
        "HOCON_TRAILING_CONTENT",
        `Unexpected trailing token "${this.peek()}" after root HOCON value.`,
        "$",
      );
    }

    return result;
  }
}

export function parseHocon<T = unknown>(
  input: string,
  options: HoconParseOptions = {},
): HoconParseResult<T> {
  if (typeof input !== "string") {
    const message = "HOCON input must be a string.";
    return {
      ok: false,
      error: message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "HOCON_INVALID_INPUT",
          message,
          path: "$",
        }),
      ],
    };
  }

  const maxBytes = options.maxBytes ?? DEFAULT_MAX_PARSE_BYTES;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_PARSE_DEPTH;
  const maxArrayLength = options.maxArrayLength ?? DEFAULT_MAX_ARRAY_LENGTH;
  const maxObjectKeys = options.maxObjectKeys ?? DEFAULT_MAX_OBJECT_KEYS;
  const rejectUnsafeKeys = options.rejectUnsafeKeys ?? true;
  const requireObjectRoot = options.requireObjectRoot ?? false;

  const byteLength = new TextEncoder().encode(input).byteLength;
  if (byteLength > maxBytes) {
    const message = `HOCON input (${String(byteLength)} bytes) exceeds maximum allowed limit (${String(maxBytes)} bytes).`;
    return {
      ok: false,
      error: message,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "HOCON_INPUT_TOO_LARGE",
          message,
          path: "$",
        }),
      ],
    };
  }

  const scanner = new HoconScanner(input, {
    maxDepth,
    maxArrayLength,
    maxObjectKeys,
    rejectUnsafeKeys,
  });

  try {
    const value = scanner.parseRoot(requireObjectRoot);
    return {
      ok: true,
      value: value as T,
      diagnostics: [],
    };
  } catch (error) {
    if (error instanceof HoconSyntaxError) {
      return {
        ok: false,
        error: error.message,
        diagnostics: [
          createDiagnostic({
            severity: "error",
            code: error.code,
            message: error.message,
            path: error.path,
            line: error.line,
            column: error.column,
            suggestion: error.suggestion,
          }),
        ],
      };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: detail,
      diagnostics: [
        createDiagnostic({
          severity: "error",
          code: "HOCON_PARSE_ERROR",
          message: detail,
          path: "$",
        }),
      ],
    };
  }
}

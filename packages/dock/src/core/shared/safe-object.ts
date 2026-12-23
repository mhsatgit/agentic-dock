/**
 * Safe object inspection and prototype-pollution guards.
 */

export const UNSAFE_OBJECT_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

export function isUnsafeObjectKey(key: string): boolean {
  return UNSAFE_OBJECT_KEYS.has(key);
}

export function hasOwnKey(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Safely defines an enumerable own data property on an object without invoking
 * prototype setters (such as Object.prototype.__proto__).
 */
export function safeDefineProperty(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/**
 * Deep-clones JSON-compatible values while skipping prototype-polluting keys
 * and enforcing a strict recursion depth bound.
 */
export function deepCloneSafe(value: unknown, maxDepth = 64, depth = 0): unknown {
  if (depth > maxDepth) {
    throw new RangeError(`Maximum clone depth (${String(maxDepth)}) exceeded.`);
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    const cloned: unknown[] = [];
    for (const item of value) {
      cloned.push(deepCloneSafe(item, maxDepth, depth + 1));
    }
    return cloned;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (isUnsafeObjectKey(key)) {
        continue;
      }
      safeDefineProperty(out, key, deepCloneSafe(value[key], maxDepth, depth + 1));
    }
    return out;
  }
  return value;
}

/**
 * Safely merges plain objects in HOCON object-merge style while preserving
 * prototype isolation and guarding against unsafe keys.
 */
export function safeDeepMerge(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  maxDepth = 64,
  depth = 0,
): Record<string, unknown> {
  if (depth > maxDepth) {
    throw new RangeError(`Maximum merge depth (${String(maxDepth)}) exceeded.`);
  }

  for (const key of Object.keys(source)) {
    if (isUnsafeObjectKey(key)) {
      continue;
    }
    const incoming = source[key];
    const existing = hasOwnKey(target, key) ? target[key] : undefined;

    if (isPlainObject(existing) && isPlainObject(incoming)) {
      const merged = safeDeepMerge(existing, incoming, maxDepth, depth + 1);
      safeDefineProperty(target, key, merged);
    } else {
      safeDefineProperty(target, key, deepCloneSafe(incoming, maxDepth, depth + 1));
    }
  }

  return target;
}

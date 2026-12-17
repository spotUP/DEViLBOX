/** Dot-path helpers shared by the layout panel (DOMSynthPanel) and the drawn hardware panels. */

/** Deep-get a value from a nested object using a dot-notation path. */
export const deepGet = (obj: unknown, path: string): unknown => {
  const parts = path.split('.');
  let current = obj;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
};

/** Deep-set a value at a dot-notation path, returning shallow copies along the path. */
export const deepSet = (container: unknown, pathParts: string[], value: unknown): unknown => {
  if (pathParts.length === 0) return value;
  const [k, ...rest] = pathParts;
  const copy = { ...(container as Record<string, unknown>) };
  copy[k] = deepSet(copy[k], rest, value);
  return copy;
};

/** Flatten a nested config into dot-path numbers (booleans become 0/1; strings and arrays are skipped). */
export const flattenNumeric = (obj: unknown, prefix = '', out: Record<string, number> = {}): Record<string, number> => {
  if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'number') out[key] = v;
    else if (typeof v === 'boolean') out[key] = v ? 1 : 0;
    else if (v && typeof v === 'object') flattenNumeric(v, key, out);
  }
  return out;
};

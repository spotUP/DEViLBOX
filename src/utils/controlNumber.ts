/**
 * The number an engine gets for a control value. Layout toggles store true/false and layout selects store
 * their option as a string ('3'); undefined means the value is not a number for the engine.
 */
export function controlNumber(raw: unknown): number | undefined {
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

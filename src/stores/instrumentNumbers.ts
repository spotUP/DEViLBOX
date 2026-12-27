/**
 * What an instrument number stood for when notes were copied, and which sample urls a copy still needs.
 * Also the next free number. Leaf module: useInstrumentStore writes it, the clipboard (tracker/clipboardInstruments) reads it.
 */
let list = 0;
const released = new Map<number, number>();
const heldUrls = new Set<string>();

/** Equal tokens: the number still stands for the same instrument of the same song, edited or not. */
export const numberToken = (id: number): string => `${list}:${released.get(id) ?? 0}`;

/** These numbers no longer stand for the instruments they stood for (deleted, moved, renumbered). */
export function releaseNumbers(ids: readonly number[]): void {
  for (const id of ids) released.set(id, (released.get(id) ?? 0) + 1);
}

/** Another song's instruments took the place of the list. */
export function releaseAllNumbers(): void { list++; }

/** A copied instrument outlives its song: its session urls must not be revoked with it. */
// shortcut: held until the page closes, release them with the clipboard if copied sample kits ever cost memory
export function holdUrl(url: string | undefined): void { if (url?.startsWith('blob:')) heldUrls.add(url); }

/** URL.revokeObjectURL, unless a copy still needs the url. */
export function revokeUrl(url: string): void { if (!heldUrls.has(url)) URL.revokeObjectURL(url); }

/**
 * Next instrument ID (1-128): one past the highest used slot, so a new
 * instrument is appended last. Only when 128 is taken does it fall back to
 * the lowest free gap.
 */
export function findNextId(existingIds: number[]): number | undefined {
  const next = existingIds.reduce((m, id) => Math.max(m, id), 0) + 1;
  if (next <= 128) return next;
  for (let id = 1; id <= 128; id++) {
    if (!existingIds.includes(id)) return id;
  }
  return undefined;
}

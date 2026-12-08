/**
 * Two formats share the `.adsc` extension.
 *
 * StarTrekker AM keeps its synth parameters in `<name>.nt` and plays on the
 * native engine. Audio Sculpture — the same family, a different player —
 * keeps its samples in `<name>.as` and plays on UADE, which asks for that
 * file by name at init. The `.adsc` branch sent everything to the
 * StarTrekker parser and looked only for `.nt`, so an Audio Sculpture module
 * arrived at UADE with its `.as` dropped on the floor and UADE refused it
 * (`ret=-1`) — measured 2026-09-22 with popelich-brutalo.adsc + .adsc.as
 * through the MCP `load_file` path, companion present, none registered.
 *
 * The companion the module CAME WITH decides the route.
 */
export type AdscRoute = 'startrekker' | 'uade';

export function adscRouteFor(companionKeys: Iterable<string>): AdscRoute {
  let hasNt = false;
  let hasAs = false;
  for (const key of companionKeys) {
    const base = (key.split('/').pop() ?? key).toLowerCase();
    if (base.endsWith('.nt')) hasNt = true;
    if (base.endsWith('.as')) hasAs = true;
  }
  if (hasAs && !hasNt) return 'uade';
  return 'startrekker';
}

/**
 * A plain `.mod` that arrived WITH its AM bank is an AM module, and the bank
 * is the marker: `<name>.mod.nt` is StarTrekker AM, `<name>.mod.as` is Audio
 * Sculpture (Forni/m.mod + m.mod.as, an FLT4 module with an ST1.2 bank,
 * 2026-12-08). The AM synth instruments live in the bank, and the TS tracker
 * engine (which sees only the sample table) plays it silent. UADE plays the
 * pair (amsyntdemo.mod + .nt: rms 0.156, 2026-10-05). The companion the
 * module came with decides, as for `.adsc`. Returns that companion's key.
 */
export function modAMBankKey(filename: string, companionKeys: Iterable<string>): string | undefined {
  if (!/\.mod$/i.test(filename)) return undefined;
  const base = (filename.split('/').pop() ?? filename).toLowerCase();
  for (const key of companionKeys) {
    const name = (key.split('/').pop() ?? key).toLowerCase();
    if (name === `${base}.nt` || name === `${base}.as`) return key;
  }
  return undefined;
}

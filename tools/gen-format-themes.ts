/**
 * Generate src/generated/formatThemePalettes.ts from the editor palette sheet.
 *
 *   nice -n 19 npx tsx tools/gen-format-themes.ts
 *
 * Source of truth: thoughts/shared/design/editor-palettes/palettes.json (schema 3).
 * Each editor with at least one measured role becomes a `platforms` entry; each
 * of its format names that matches a FORMAT_REGISTRY label becomes a `formats`
 * entry pointing at it. Unmatched names are printed, not guessed.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { FurnaceDispatchPlatform } from '../src/engine/furnace-dispatch/platforms';
import { FORMAT_REGISTRY } from '../src/lib/import/formatRegistryData';
import { look, type DeviceCard } from '../src/stores/deviceLooks';

interface Chrome { panel?: string; bevelLight?: string; bevelDark?: string; text?: string; font?: string; frame?: 'raised' | 'sunken'; textShadow?: string }
interface Editor { editor: string; formats: string[]; status: string; roles: Record<string, string | null>; chrome?: Chrome }
const sheet = JSON.parse(readFileSync('thoughts/shared/design/editor-palettes/palettes.json', 'utf8')) as { schema: number; editors: Editor[] };
if (sheet.schema !== 3) throw new Error(`palettes.json schema ${sheet.schema}, expected 3`);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const keyByLabel = new Map(FORMAT_REGISTRY.map((f) => [norm(f.label), f.key.toLowerCase()]));

// A name that is no label but a file extension of one format: key `<format key>.<extension>` (AHX inside hvl).
const extensionKey = (name: string) => {
  const hit = FORMAT_REGISTRY.filter((f) => f.extRegex?.test(`x.${norm(name)}`));
  return hit.length === 1 ? `${hit[0].key.toLowerCase()}.${norm(name)}` : undefined;
};

// Platform logos come from the design cards (index.html): `logo:` per card, plus the
// Amiga checkmark on every `hud:'amiga'` card. Card names drop their "Amiga: " prefix.
// Emitted as CARD_LOGOS for every card (editor, platform and device cards alike); the
// registry lays them over its platforms by slug (src/stores/cardLooks.ts withCardLooks).
const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cardLogos: Record<string, string[]> = {};
for (const line of readFileSync('thoughts/shared/design/editor-palettes/index.html', 'utf8').split('\n')) {
  const name = line.match(/\{ ?name:'([^']+)'/)?.[1];
  const logo = line.match(/logo:'logos\/([^']+)'/)?.[1];
  if (!name || !logo) continue;
  cardLogos[slugOf(name.replace(/^Amiga: /, ''))] = [logo, ...(/hud:'amiga'/.test(line) ? ['amiga-checkmark.svg'] : [])];
}
// Canvas and list keys the palettes do not carry: `numBg` (row number column), `listSel` / `listSelText`
// (selected list line). A card spans several lines, so the card name carries down to its key lines.
// Black is #1c1c1c on a card that is not `rawBlack`, as the mock draws it (cards with a palette are raw).
const cardKeyLines: Record<string, string> = {};
{
  let slug = '';
  for (const line of readFileSync('thoughts/shared/design/editor-palettes/index.html', 'utf8').split('\n')) {
    const name = line.match(/\{ ?name:'([^']+)'/)?.[1];
    if (name) slug = slugOf(name.replace(/^Amiga: /, ''));
    if (slug && /(numBg|listSel|listSelText|rawBlack):/.test(line)) cardKeyLines[slug] = (cardKeyLines[slug] ?? '') + line;
  }
}
// The app serves the files the cards name.
mkdirSync('public/images/platform-logos', { recursive: true });
for (const file of new Set(Object.values(cardLogos).flat())) {
  copyFileSync(`thoughts/shared/design/editor-palettes/logos/${file}`, `public/images/platform-logos/${file}`);
}

const platforms: Record<string, { roles: Record<string, string>; chrome?: Chrome }> = {};
const formats: Record<string, { platform: string }> = {};
const noRoles: string[] = [];
const noFormat: string[] = [];

for (const e of sheet.editors) {
  const roles = Object.fromEntries(Object.entries(e.roles).filter((r): r is [string, string] => typeof r[1] === 'string'));
  if (!Object.keys(roles).length) { noRoles.push(`${e.editor} (${e.status})`); continue; }
  const slug = slugOf(e.editor);
  const keys = e.formats.flatMap((name) => {
    const key = keyByLabel.get(norm(name)) ?? extensionKey(name);
    if (!key) noFormat.push(`${e.editor}: ${name}`);
    return key ? [key] : [];
  });
  if (!keys.length) continue;
  const { panel, bevelLight, bevelDark, text } = e.chrome ?? {};
  platforms[slug] = { roles, ...(e.chrome ? { chrome: { panel, bevelLight, bevelDark, text } } : {}) };
  for (const key of keys) {
    if (formats[key]) throw new Error(`format ${key} claimed by ${formats[key].platform} and ${slug}`);
    formats[key] = { platform: slug };
  }
}

// Fallback cards: every card of the sheet whose look the palettes above do not give (an editor with no
// measured role, a draft card, a platform card). The card's own colours and structure, as the mock draws
// them: palettes.json `chrome` under the card's keys, black as #1c1c1c unless `rawBlack`.
// src/stores/cardLooks.ts registers each one whose slug has no look yet.
type Card = Record<string, unknown> & { name: string };
const html = readFileSync('thoughts/shared/design/editor-palettes/index.html', 'utf8').split('\n');
const tStart = html.findIndex((l) => /^\s*const T = \[/.test(l));
const tEnd = html.findIndex((l, i) => i > tStart && /^\s*\];/.test(l));
if (tStart < 0 || tEnd < 0) throw new Error('index.html: card array `const T = [` not found');
const cards = new Function(`${html.slice(tStart, tEnd + 1).join('\n')}\nreturn T;`)() as Card[];
const STRUCTURE = { grid: 'grid', grad: 'grad', font: 'font', bevel: 'bevel', btnBevel: 'btnBevel', btnBg: 'btnBg', btnBorder: 'btnBorder', btnText: 'btnText', flat: 'flat', echo: 'echo', inBevel: 'inBevel', dkin: 'darkInput', labelText: 'labelText', scope: 'scope', sideBg: 'sideBg', sideText: 'sideText', panelGap: 'panelGap' } as const;
/** Chrome `frame` (the mock's chromeKeys): bars raised, the pattern frame raised (light over dark) or sunken, and the `cb` rules. */
const frameKeys = (ch: Chrome) => (ch.frame && ch.bevelLight && ch.bevelDark ? {
  barBevel: [ch.bevelLight, ch.bevelDark], cb: true,
  panelBevel: ch.frame === 'raised' ? [ch.bevelLight, ch.bevelDark] : [ch.bevelDark, ch.bevelLight],
} : {});
/** Chrome font classes of the mock to the app's font keys (cardLooks FONTS): the three Topaz classes share one file. */
const chromeFont = (f?: string) => (f?.startsWith('topaz') ? 'topaz' : f);
// Measured cards: chrome font, bevel, frame and text shadow, `grid`, `grad`, and the card-only STRUCTURE keys (cardLooks.ts EDITOR_STRUCTURE overrides by hand).
const cardStructures: Record<string, Record<string, unknown>> = {};
const cardFallbacks: Record<string, { card: Record<string, unknown>; structure: Record<string, unknown>; formats: string[] }> = {};
const claimed: string[] = [];
for (const raw of cards) {
  const editorName = raw.name.replace(/^Amiga: /, '');
  const slug = slugOf(editorName);
  if (raw.chromeOf) continue; // the ProTracker 2.3 layout card, src/stores/pt23Look.ts
  const e = sheet.editors.find((x) => x.editor === editorName);
  const ch: Chrome = e?.chrome ?? {};
  if (platforms[slug]) {
    // Card wins (owner 2026-12-07): the card's colours fill the roles palettes.json leaves unmeasured
    // (beat row, cursor row, volume, beat number), mapped as device cards map (deviceLooks look). Raw
    // black: a measured palette keeps #000000. Measured roles stay; cdbc3f952f synced them to the cards.
    const head = raw.head ?? raw.chrome ?? raw.bg, headText = raw.headText ?? raw.chromeText ?? raw.note;
    const cardRoles = look('dmg', { ...raw, head, headText } as unknown as DeviceCard).roles ?? {};
    for (const [role, v] of Object.entries(cardRoles)) if (typeof v === 'string') platforms[slug].roles[role] ??= v;
    // ProTracker 2.3 has its own frame, bars and shadow (pt23Look.ts); a frame pair here would raise its sunken pattern.
    const keys = { ...(raw.grid ? { grid: raw.grid } : {}), ...(raw.grad ? { grad: raw.grad } : {}), ...(slug === 'protracker-2-3' ? {} : { ...(ch.font ? { font: chromeFont(ch.font) } : {}), ...(ch.bevelLight && ch.bevelDark ? { bevel: [ch.bevelLight, ch.bevelDark] } : {}), ...frameKeys(ch), ...(raw.shadow ?? ch.textShadow ? { shadow: raw.shadow ?? ch.textShadow } : {}),
      // Card-only keys (buttons, labels, side panel, scope); grid, grad, font and bevel come from above.
      ...Object.fromEntries(Object.entries(STRUCTURE).flatMap(([from, to]) => (!['grid', 'grad', 'font', 'bevel'].includes(from) && raw[from] !== undefined ? [[to, raw[from]]] : []))) }) };
    if (Object.keys(keys).length) cardStructures[slug] = keys;
    continue;
  }
  const merged: Record<string, unknown> = {
    ...(ch.panel ? { chrome: ch.panel } : {}), ...(ch.text ? { chromeText: ch.text } : {}), ...(ch.font ? { font: chromeFont(ch.font) } : {}),
    ...(ch.bevelLight && ch.bevelDark ? { bevel: [ch.bevelLight, ch.bevelDark] } : {}),
    ...raw,
  };
  const t = Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, v === '#000000' && !merged.rawBlack ? '#1c1c1c' : v]));
  const head = t.head ?? t.chrome ?? t.bg, headText = t.headText ?? t.chromeText ?? t.note;
  const card = {
    chrome: t.chrome ?? head, chromeText: t.chromeText ?? headText,
    bg: t.bg, alt: t.alt, beat: t.beat, cur: t.cur, curText: t.curText,
    note: t.note, ins: t.ins, vol: t.vol, fx: t.fx, num: t.num, numBeat: t.numBeat, head, headText,
    ...(t.strict ? { strict: true } : {}),
  };
  const missing = Object.entries(card).filter(([, v]) => v === undefined).map(([k]) => k);
  if (missing.length) throw new Error(`card ${raw.name}: no ${missing.join(', ')}`);
  const structure: Record<string, unknown> = {
    ...Object.fromEntries(Object.entries(STRUCTURE).flatMap(([from, to]) => (t[from] ? [[to, t[from]]] : []))),
    // No font key: the mock draws the card in its default face (`.te { font: 12px ui-monospace, Menlo, monospace }`).
    ...(t.font ? {} : { font: 'mono' }),
    ...(t.screen === 'vector' ? { vector: true } : {}),
    // Text shadow colour: the card's `shadow`, else the chrome's `textShadow` (the mock's chromeKeys).
    ...(t.shadow ?? ch.textShadow ? { shadow: t.shadow ?? ch.textShadow } : {}),
    ...frameKeys(ch),
  };
  // Format keys: the editor's format names; a card outside palettes.json is tried by its own name.
  const keys = (e?.formats ?? [editorName]).flatMap((name) => {
    const key = keyByLabel.get(norm(name)) ?? (e ? extensionKey(name) : undefined);
    if (key && formats[key]) claimed.push(`${raw.name}: ${key} stays with ${formats[key].platform}`);
    return key && !formats[key] && !Object.values(cardFallbacks).some((f) => f.formats.includes(key)) ? [key] : [];
  });
  cardFallbacks[slug] = { card, structure, formats: keys };
}

// Cards whose name is no registry label (platform cards, drafts) get their format keys from card-formats.json.
// Every key is checked against its source: FORMAT_REGISTRY, or the Furnace system enum for `fur:<name>`.
const registryKeys = new Set(FORMAT_REGISTRY.map((f) => f.key.toLowerCase()));
const cardFormats = JSON.parse(readFileSync('thoughts/shared/design/editor-palettes/card-formats.json', 'utf8')) as Record<string, string[] | string>;
const explicit = new Set<string>();
for (const [slug, names] of Object.entries(cardFormats)) {
  if (!Array.isArray(names)) continue; // the `_` note
  const fallback = cardFallbacks[slug];
  if (!fallback) throw new Error(`card-formats.json: ${slug} is no fallback card`);
  for (const name of names) {
    const chip = name.startsWith('fur:') ? (FurnaceDispatchPlatform as Record<string, number>)[name.slice(4)] : undefined;
    const key = name.startsWith('fur:') ? `fur.chip${chip}` : name;
    // `<registry key>.<variant>`: the extension, prefix or header key useFormatStore puts before the plain key.
    if (name.startsWith('fur:') ? chip === undefined : !registryKeys.has(key.split('.')[0])) throw new Error(`card-formats.json: ${slug}: ${name} is no registry format and no Furnace system`);
    // A key another card took from its format labels moves here: this map is the explicit one.
    const labelOwner = explicit.has(key) ? undefined : Object.values(cardFallbacks).find((f) => f.formats.includes(key));
    if (labelOwner) labelOwner.formats.splice(labelOwner.formats.indexOf(key), 1);
    explicit.add(key);
    const owner = formats[key]?.platform ?? Object.entries(cardFallbacks).find(([, f]) => f.formats.includes(key))?.[0];
    if (owner) throw new Error(`card-formats.json: ${slug}: ${key} is claimed by ${owner}`);
    fallback.formats.push(key);
  }
}

const cardKeys: Record<string, Record<string, string>> = {};
for (const [slug, text] of Object.entries(cardKeyLines)) {
  const raw = /rawBlack:\s*true/.test(text) || slug in platforms;
  const keys: Record<string, string> = {};
  for (const key of ['numBg', 'listSel', 'listSelText']) {
    const value = text.match(new RegExp(`\\b${key}:'(#[0-9a-fA-F]{3,8})'`))?.[1];
    if (value) keys[key] = value === '#000000' && !raw ? '#1c1c1c' : value;
  }
  if (Object.keys(keys).length) cardKeys[slug] = keys;
}

writeFileSync('src/generated/formatThemePalettes.ts', `// GENERATED by tools/gen-format-themes.ts from thoughts/shared/design/editor-palettes/palettes.json. Do not edit.
import type { CardStructure } from '@stores/cardLooks';
import type { DeviceCard } from '@stores/deviceLooks';
import type { FormatThemeRegistry } from '@stores/formatTheme';

export const FORMAT_THEME_PALETTES: FormatThemeRegistry = ${JSON.stringify({ formats, platforms }, null, 2)};

/** Canvas and list keys of the design cards (index.html \`numBg\`, \`listSel\`, \`listSelText\`), keyed by card slug. */
export const CARD_KEYS: Readonly<Record<string, { readonly numBg?: string; readonly listSel?: string; readonly listSelText?: string }>> = ${JSON.stringify(cardKeys, null, 2)};

/** Cards with no look from the palettes: their own colours, structure and format keys, as the mock draws them. */
export const CARD_FALLBACKS: Readonly<Record<string, { readonly card: DeviceCard; readonly structure: CardStructure; readonly formats: readonly string[] }>> = ${JSON.stringify(cardFallbacks, null, 2)};

/** Structure keys of the measured cards that come from the sheet (chrome frame, \`grid\`, \`grad\`), keyed by platform slug. */
export const CARD_STRUCTURES: Readonly<Record<string, CardStructure>> = ${JSON.stringify(cardStructures, null, 2)};

/** Logos of the design cards (index.html \`logo:\`), keyed by card slug; files in public/images/platform-logos. */
export const CARD_LOGOS: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(cardLogos, null, 2)};
`);

console.log(`editors ${sheet.editors.length}: wired ${Object.keys(platforms).length}, no roles ${noRoles.length}; formats wired ${Object.keys(formats).length}, format names without a registry label ${noFormat.length}`);
console.log(`fallback cards ${Object.keys(cardFallbacks).length}, with a format key ${Object.values(cardFallbacks).filter((f) => f.formats.length).length}`);
console.log('FALLBACK CARDS WITHOUT A FORMAT KEY\n' + Object.entries(cardFallbacks).filter(([, f]) => !f.formats.length).map(([s]) => s).join(' '));
console.log('FALLBACK KEY ALREADY CLAIMED\n' + claimed.join('\n'));
console.log('NO ROLES\n' + noRoles.join('\n'));
console.log('NO REGISTRY LABEL\n' + noFormat.join('\n'));

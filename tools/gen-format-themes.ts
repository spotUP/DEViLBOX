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
import { FORMAT_REGISTRY } from '../src/lib/import/formatRegistryData';

interface Chrome { panel?: string; bevelLight?: string; bevelDark?: string; text?: string }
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
import type { FormatThemeRegistry } from '@stores/formatTheme';

export const FORMAT_THEME_PALETTES: FormatThemeRegistry = ${JSON.stringify({ formats, platforms }, null, 2)};

/** Canvas and list keys of the design cards (index.html \`numBg\`, \`listSel\`, \`listSelText\`), keyed by card slug. */
export const CARD_KEYS: Readonly<Record<string, { readonly numBg?: string; readonly listSel?: string; readonly listSelText?: string }>> = ${JSON.stringify(cardKeys, null, 2)};

/** Logos of the design cards (index.html \`logo:\`), keyed by card slug; files in public/images/platform-logos. */
export const CARD_LOGOS: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(cardLogos, null, 2)};
`);

console.log(`editors ${sheet.editors.length}: wired ${Object.keys(platforms).length}, no roles ${noRoles.length}; formats wired ${Object.keys(formats).length}, format names without a registry label ${noFormat.length}`);
console.log('NO ROLES\n' + noRoles.join('\n'));
console.log('NO REGISTRY LABEL\n' + noFormat.join('\n'));

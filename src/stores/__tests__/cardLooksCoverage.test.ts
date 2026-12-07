/**
 * Coverage of the design cards (thoughts/shared/design/editor-palettes/index.html, inline `T` array):
 * every chrome and style key a card sets in the mock is carried by the look the app registers for it.
 * The cards are read as the mock reads them: the editor's palettes.json chrome under the card's own keys.
 * `grid` (pattern column layout) is not checked here: src/stores/__tests__/cardLooks.test.ts and the channel layout own it.
 * CARD_GAP_OUT=<file> writes the per-card result as JSON (used for the gap census).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatThemeRegistry } from '../formatTheme';

type Card = Record<string, unknown> & { name: string };
interface Chrome { panel?: string; text?: string; textShadow?: string; bevelLight?: string; bevelDark?: string; font?: string; frame?: 'raised' | 'sunken' }

const DIR = 'thoughts/shared/design/editor-palettes';
const html = readFileSync(`${DIR}/index.html`, 'utf8').split('\n');
const tStart = html.findIndex((l) => /^\s*const T = \[/.test(l));
const tEnd = html.findIndex((l, i) => i > tStart && /^\s*\];/.test(l));
const cards = new Function(`${html.slice(tStart, tEnd + 1).join('\n')}\nreturn T;`)() as Card[];
const sheet = JSON.parse(readFileSync(`${DIR}/palettes.json`, 'utf8')) as { editors: { editor: string; chrome?: Chrome }[] };

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** The mock's chromeKeys: the style keys a palettes.json chrome block gives its card. */
const chromeKeys = (c: Chrome): Record<string, unknown> => {
  const up = [c.bevelLight, c.bevelDark], down = [c.bevelDark, c.bevelLight];
  return Object.fromEntries(Object.entries({
    shadow: c.textShadow, bevel: c.bevelLight && c.bevelDark ? up : undefined, font: c.font,
    ...(c.frame ? { textShadow: !!c.textShadow, barBevel: up, panelBevel: c.frame === 'raised' ? up : down, cb: true } : {}),
  }).filter(([, v]) => v != null && v !== false));
};
/** Black is drawn as #1c1c1c on a card that is not `rawBlack`; the app may hold either. */
const same = (a: unknown, b: unknown) => {
  const n = (v: unknown) => String(v).toLowerCase().replace(/^#000000$/, '#1c1c1c');
  return n(a) === n(b);
};
const pair = (v: unknown) => v as [string, string];

/** Mock keys of one card that its registered look does not carry. */
function missingKeys(raw: Card): string[] {
  const editor = raw.name.replace(/^Amiga: /, '');
  const look = formatThemeRegistry.platforms[slugOf(editor)];
  if (!look) return ['(no look registered)'];
  const t: Record<string, unknown> = { ...chromeKeys(sheet.editors.find((e) => e.editor === editor)?.chrome ?? {}), ...raw };
  const layers = look.layers ?? {};
  const v = (layers.cssVars ?? {}) as Record<string, string | undefined>;
  const has = (name: string) => (layers.treatments as readonly string[] | undefined)?.includes(name) ?? false;
  const bevel = t.btnBevel ?? t.bevel;
  const checks: Record<string, boolean> = {
    logo: !t.logo || layers.logos?.[0] === String(t.logo).replace(/^logos\//, ''),
    hud: t.hud !== 'amiga' || (layers.logos?.includes('amiga-checkmark.svg') ?? false),
    device: !t.device || layers.device === t.device,
    font: !t.font || !!layers.font || /monospace/.test(String(look.colors?.fontFamily ?? '')),
    numBg: !t.numBg || same(v['--ft-num-bg'], t.numBg),
    sideBg: !t.sideBg || (has('sideList') && same(v['--ft-side-bg'], t.sideBg)),
    sideText: !t.sideText || (has('sideList') && same(v['--ft-side-text'], t.sideText)),
    btnBg: !t.btnBg || (has('buttonFace') && same(v['--ft-btn-bg'], t.btnBg)),
    btnBorder: !t.btnBorder || (has('buttonFace') && same(v['--ft-btn-border'], t.btnBorder)),
    btnText: !t.btnText || (has('buttonFace') && same(v['--ft-btn-text'], t.btnText)),
    bevel: !bevel || (has('bevel') && same(v['--ft-bevel-light'], pair(bevel)[0]) && same(v['--ft-bevel-dark'], pair(bevel)[1])),
    scope: !t.scope || same(v['--ft-scope-trace'], t.scope),
    labelText: !t.labelText || (has('labelText') && same(v['--ft-label-text'], t.labelText)),
    flat: !t.flat || has('flat'),
    echo: !t.echo || has('echo'),
    textShadow: !t.textShadow || has('textShadow'),
    shadow: !t.shadow || (has('textShadow') && same(v['--ft-text-shadow'], t.shadow)),
    inBevel: !t.inBevel || has('insetInput'),
    dkin: !t.dkin || has('darkInput'),
    screen: t.screen !== 'vector' || has('vector'),
    strict: !t.strict || has('strict'),
    grad: !t.grad || JSON.stringify(layers.rowGrad) === JSON.stringify(t.grad),
    panelBevel: !t.panelBevel || (has('panelFrame') && same(v['--ft-panel-light'], pair(t.panelBevel)[0]) && same(v['--ft-panel-dark'], pair(t.panelBevel)[1])),
    barBevel: !t.barBevel || (has('barBevel') && same(v['--ft-bar-light'], pair(t.barBevel)[0])),
    cb: !t.cb || has('chromeBlock'),
    panelGap: !t.panelGap || (has('panelGap') && same(v['--ft-panel-gap'], t.panelGap)),
    listSel: !t.listSel || (has('listSel') && same(v['--ft-list-sel'], t.listSel) && same(v['--ft-list-sel-text'], t.listSelText ?? '#ffffff')),
  };
  return Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
}

// The ProTracker 2.3 cards have their own look module (src/stores/pt23Look.ts, pt23Look.test.ts).
const checked = cards.filter((c) => !c.chromeOf && slugOf(c.name.replace(/^Amiga: /, '')) !== 'protracker-2-3');

describe('design card coverage', () => {
  it('reads the whole card array', () => {
    expect(cards.length).toBeGreaterThan(140);
    expect(checked.filter((c) => c.draft).length).toBeGreaterThan(40);
  });

  it('carries every chrome and style key of every card', () => {
    const gaps = Object.fromEntries(checked.map((c) => [c.name, missingKeys(c)] as const).filter(([, m]) => m.length));
    if (process.env.CARD_GAP_OUT) {
      writeFileSync(process.env.CARD_GAP_OUT, JSON.stringify({ cards: checked.map((c) => ({ name: c.name, draft: !!c.draft, missing: gaps[c.name] ?? [] })) }, null, 1));
    }
    expect(gaps).toEqual({});
  });
});

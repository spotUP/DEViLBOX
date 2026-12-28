/**
 * Owner 2026-12-17: a button with a bright outline over a half-transparent fill is forbidden in every theme. Owner
 * 2026-12-29: the preset key of the effect editors still had one ("AMIGA RESTORATION"), and its inline background also
 * kept the Silver looks from painting it as a key (NOT_KEY skips keys that paint themselves inline).
 * The keys below show their state with the design system's solid `.btn-selected` instead.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FILES = ['effects/editors/EffectPresetSelector.tsx', 'effects/editors/NeuralEditor.tsx', 'effects/EffectChainCard.tsx'];

describe('effect keys have solid fills', () => {
  it.each(FILES)('%s: no Button paints a see-through fill or outline in its own style', (file) => {
    const source = readFileSync(resolve(__dirname, '../..', file), 'utf8');
    const buttons = source.match(/<Button\b[\s\S]*?\n\s*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    for (const tag of buttons) expect(tag, tag.slice(0, 120)).not.toMatch(/style=\{[\s\S]*(background|borderColor)[\s\S]*transparent/);
  });
});

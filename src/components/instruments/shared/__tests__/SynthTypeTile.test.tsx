/** SYNTH-PANEL-GRADIENTS: a synth panel's tile and title carry the synth's own NKS category colour. */
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { SynthTypeTile, SynthTypeTitle } from '../SynthTypeTile';
import { synthTypeColor } from '@stores/instrumentCategoryColors';
import { useThemeStore } from '@stores/useThemeStore';
import { synthCardStyle } from '@hooks/useInstrumentCategoryColor';

describe('synth panel header colour', () => {
  it('follows the synth type', () => {
    const theme = useThemeStore.getState().getCurrentTheme();
    const seen = new Set<string>();
    for (const type of ['TB303', 'TR808', 'DX7'] as const) {
      // Static markup: happy-dom drops a gradient that holds color-mix.
      const tile = renderToStaticMarkup(<SynthTypeTile synthType={type}>x</SynthTypeTile>);
      const title = renderToStaticMarkup(<SynthTypeTitle synthType={type} className="t">y</SynthTypeTitle>);
      const color = synthTypeColor(type, theme);
      seen.add(color);
      expect(tile).toContain(`linear-gradient(to bottom right, ${color}`);
      expect(title).toContain(`color:${color}`);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('lights only the edges of a synth browser card in the synth type colour', () => {
    const color = synthTypeColor('TB303', useThemeStore.getState().getCurrentTheme());
    const card = renderToStaticMarkup(<div style={synthCardStyle(color)} />);
    expect(card).toContain(`box-shadow:inset 0 1px 0 color-mix(in srgb, ${color}`);
    expect(card).not.toContain('background');
    for (const file of ['shared/CategorizedSynthSelector.tsx', 'SynthTypeSelector.tsx']) {
      expect(readFileSync(`src/components/instruments/${file}`, 'utf8'), file).toContain('synthCardStyle(');
    }
  });

  it('no converted panel paints its tile in a fixed accent', () => {
    for (const file of ['editors/SynthTypeDispatcher.tsx', 'editors/InstrumentPresetManager.tsx', 'controls/SynareControls.tsx', 'shared/EditorHeader.tsx',
      ...['Drum', 'FM', 'FX', 'Oscillator'].map((name) => `editors/jeskola/${name}Editors.tsx`)]) {
      expect(readFileSync(`src/components/instruments/${file}`, 'utf8'), file).not.toMatch(/p-2 rounded-lg bg-gradient[^"`]*from-/);
    }
  });
});

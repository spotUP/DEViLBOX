/** The quick panels of TAL-NoiseMaker and ZynAddSubFX wrote item numbers where the engine reads a 0..1 position, so most choices did nothing. */
import { expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_TAL_NOIZEMAKER } from '@/engine/tal-noizemaker/TalNoizeMakerSynth';
import { DEFAULT_ZYNADDSUBFX } from '@/engine/zynaddsubfx/ZynAddSubFXSynth';
import { TalNoizeMakerControls } from '../TalNoizeMakerControls';
import { ZynAddSubFXControls } from '../ZynAddSubFXControls';

interface Choice { label: string; value: number; options: string[]; onChange: (v: number) => void }
interface Dial { label: string; value: number; onChange: (v: number) => void }
const choices: Choice[] = [];
const dials: Dial[] = [];
vi.mock('@components/instruments/shared', async (original) => ({
  ...(await original<object>()), SelectControl: (p: Choice) => { choices.push(p); return null; },
}));
vi.mock('@components/controls/Knob', () => ({ Knob: (p: Dial) => { dials.push(p); return null; } }));

/** Item counts of AudioUtils::getNumComboBoxItems, and the item calcComboBoxValue reads (1-based). */
const ITEMS: Record<string, number> = {
  osc1Waveform: 3, osc2Waveform: 5, filterType: 12, freeAdDestination: 6, lfo1Destination: 8, lfo2Destination: 8, portamentoMode: 3,
};

it('every TAL-NoiseMaker choice selects the item it names', () => {
  const onChange = vi.fn();
  render(<TalNoizeMakerControls config={DEFAULT_TAL_NOIZEMAKER} onChange={onChange} />);
  const seen = new Set<string>();
  for (const choice of [...choices]) {
    // The panel hands over its whole config: the key this choice writes is the one that changes with the item.
    const written = choice.options.map((_, i) => {
      onChange.mockClear();
      choice.onChange(i);
      return onChange.mock.calls[0][0] as Record<string, number>;
    });
    const keys = Object.keys(written[0]).filter((k) => new Set(written.map((w) => w[k])).size > 1);
    expect(keys.length, choice.options.join()).toBe(1);
    const key = keys[0];
    seen.add(key);
    if (key in ITEMS) expect(choice.options.length, key).toBe(ITEMS[key]);
    written.forEach((w, i) => {
      if (key in ITEMS) expect(Math.floor(w[key] * (ITEMS[key] - 1) + 1.5), `${key} ${i}`).toBe(i + 1);
      else expect(Math.trunc(w[key] * 5.000001), `${key} ${i}`).toBe(i); // LfoHandler::setWaveform
    });
  }
  expect([...seen].sort()).toEqual([...Object.keys(ITEMS), 'lfo1Waveform', 'lfo2Waveform'].sort());
  cleanup();
});

it('the ZynAddSubFX effect knobs write the type and preset they show', () => {
  const onChange = vi.fn();
  render(<ZynAddSubFXControls config={DEFAULT_ZYNADDSUBFX} onChange={onChange} />);
  dials.length = 0;
  fireEvent.click(screen.getByRole('button', { name: 'Effects' }));
  const numbered = dials.filter((d) => d.label === 'Type' || d.label === 'Preset');
  expect(numbered.length).toBe(5);
  for (const dial of numbered) {
    onChange.mockClear();
    dial.onChange(3);
    const config = onChange.mock.calls[0][0] as Record<string, number>;
    const base = DEFAULT_ZYNADDSUBFX as unknown as Record<string, number>;
    const key = Object.keys(config).find((k) => config[k] !== base[k])!;
    expect(Math.round(config[key] * 7), key).toBe(3); // the worklet's 'raw8'
  }
  cleanup();
});

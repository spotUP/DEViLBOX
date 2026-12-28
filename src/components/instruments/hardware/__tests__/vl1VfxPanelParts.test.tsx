/**
 * VL-1 and VFX panels say what the engine does.
 *
 * VL-1: the panel had its own rhythm list with Swing and 4 Beat swapped, so the button named Swing played 4 Beat;
 * and an unset Tune showed another place than the engine plays (now the middle: 0 cents, vl1TuneSchema41.test.ts).
 * VFX: sixteen drawn buttons did nothing and said nothing; they now carry the reason, as on the D-50 panel.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import VL1Hardware from '../VL1Hardware';
import { VFXHardware } from '../VFXHardware';
import { VL1_LAYOUT } from '@/constants/synthLayouts/vl1';
import { VL1_RHYTHM_NAMES, VL1_SOUND_NAMES } from '@/engine/vl1/VL1Synth';

afterEach(cleanup);

/** What VL1.worklet.js makes of a stored value: `Math.round(value * 9)` for rhythm, tenths for sound. */
const rhythmOf = (value: number) => VL1_RHYTHM_NAMES[Math.min(9, Math.round(value * 9))];
const soundOf = (value: number) => VL1_SOUND_NAMES[Math.min(9, Math.floor(value * 10 + 1e-9))];

describe('VL-1 panel', () => {
  it('every rhythm and sound button writes the value the engine plays under that name', () => {
    const onParamChange = vi.fn();
    const { getByText } = render(<VL1Hardware parameters={{}} onParamChange={onParamChange} />);
    for (const name of VL1_RHYTHM_NAMES) {
      onParamChange.mockClear();
      fireEvent.click(getByText(name));
      const written = onParamChange.mock.calls.find(([key]) => key === 'rhythm')?.[1] as number;
      expect(rhythmOf(written)).toBe(name);
      // saved with the song: a plain number in the config survives the song file
      expect(rhythmOf(JSON.parse(JSON.stringify({ rhythm: written })).rhythm)).toBe(name);
    }
    for (const name of VL1_SOUND_NAMES.slice(1)) {
      onParamChange.mockClear();
      fireEvent.click(getByText(name));
      expect(soundOf(onParamChange.mock.calls[0][1] as number)).toBe(name);
    }
  });

  it('shows an unset Tune where the engine plays it', () => {
    const { getByLabelText } = render(<VL1Hardware parameters={{}} onParamChange={() => {}} />);
    expect(getByLabelText('Tune').getAttribute('aria-valuetext')).toBe('0 cents');
  });

  it('the knob editor names the same rhythms and sounds', () => {
    const selects = VL1_LAYOUT.sections!.flatMap((s) => s.controls).filter((c) => c.type === 'select');
    const options = (key: string) => (selects.find((c) => c.key === key) as { options: { value: string; label: string }[] }).options;
    for (const o of options('rhythm')) expect(rhythmOf(Number(o.value))).toBe(o.label);
    for (const o of options('sound')) expect(soundOf(Number(o.value))).toBe(o.label);
  });
});

describe('VFX panel', () => {
  it('marks every button the engine cannot serve with its reason, and those write nothing', () => {
    const onParamChange = vi.fn();
    const { container } = render(<VFXHardware parameters={{}} onParamChange={onParamChange} />);
    const buttons = [...container.querySelectorAll('[data-inactive]')];
    expect(buttons.length).toBe(16);
    for (const b of buttons) {
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(b.querySelector('title')!.textContent).toContain(b.getAttribute('data-inactive'));
      fireEvent.click(b);
    }
    expect(onParamChange).not.toHaveBeenCalled();
  });
});

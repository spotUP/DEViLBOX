// The dedicated ProTrekkr editor mounts with the original editor's sections and every control
// writes through instrument.parameters (the path the instrument store forwards to the engine).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { ProTrekkrControls } from '../ProTrekkrControls';
import type { InstrumentConfig } from '@/types';

// Stand-in knob: one click sends the knob's maximum.
vi.mock('@components/controls/Knob', () => ({
  Knob: ({ title, max, value, onChange, formatValue }: {
    title: string; max: number; value: number; onChange: (v: number) => void; formatValue: (v: number) => string;
  }) => <div data-testid={`knob ${title}`} onClick={() => onChange(max)}>{formatValue(value)}</div>,
}));

afterEach(cleanup);

const mount = (parameters: Record<string, number>) => {
  const onChange = vi.fn();
  const instrument = { id: 3, name: 'Pad', synthType: 'ProTrekkrSynth', parameters } as unknown as InstrumentConfig;
  render(<ProTrekkrControls instrument={instrument} onChange={onChange} />);
  return onChange;
};
const lastParameters = (onChange: ReturnType<typeof vi.fn>) =>
  (onChange.mock.calls.at(-1)![0] as { parameters: Record<string, number> }).parameters;

describe('ProTrekkrControls', () => {
  it('shows the sections of the original synth editor', () => {
    mount({});
    for (const title of ['Oscillator 1', 'Oscillator 2', 'Filter', 'LFO 1', 'LFO 2', 'Envelope 1', 'Envelope 2', 'Miscellaneous', 'Sample']) {
      expect(screen.getByText(title)).toBeTruthy();
    }
  });

  it('writes a knob change into instrument.parameters and keeps the other parameters', () => {
    const onChange = mount({ vcf_cutoff: 10, disto: 64 });
    fireEvent.click(screen.getByTestId('knob Cutoff'));
    expect(lastParameters(onChange)).toEqual({ vcf_cutoff: 127, disto: 64 });
  });

  it('stores envelope times in the original units (slider step = 512) and pulse phase in steps of 4', () => {
    const onChange = mount({});
    fireEvent.click(screen.getAllByTestId('knob Attack')[0]);
    expect(lastParameters(onChange).env_1_attack).toBe(65536);
    fireEvent.click(screen.getAllByTestId('knob Pulse Phase')[0]);
    expect(lastParameters(onChange)).toMatchObject({ env_1_attack: 65536, osc_1_pw: 512 });
  });

  it('shows values the way the original does', () => {
    mount({ vcf_cutoff: 100, osc_1_pw: 256, env_1_osc_1_volume: 64, lfo_1_period: 32, basenote_0: 48 });
    expect(screen.getByTestId('knob Cutoff').textContent).toBe('17200 Hz');
    expect(screen.getAllByTestId('knob Pulse Phase')[0].textContent).toBe('Off');
    expect(screen.getAllByTestId('knob To Oscillator 1 Volume')[2].textContent).toBe('Off');
    expect(screen.getAllByTestId('knob Period')[0].textContent).toBe('64.0 ticks');
    expect(screen.getByTestId('knob Split 0 Base Note').textContent).toBe('C-4');
  });

  it('writes a waveform pick and the Center button', () => {
    const onChange = mount({ vcf_cutoff: 3, vcf_resonance: 9 });
    fireEvent.click(screen.getAllByText('Triangle')[0]);
    expect(lastParameters(onChange).osc_1_waveform).toBe(6);
    fireEvent.click(screen.getByTitle('Center every Filter parameter'));
    expect(lastParameters(onChange)).toMatchObject({ vcf_cutoff: 64, vcf_resonance: 64, osc_1_waveform: 6 });
  });
});

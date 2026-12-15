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

// Stand-in visualizers (jsdom has no canvas): each prints the props it was given.
vi.mock('@components/instruments/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@components/instruments/shared')>()),
  EnvelopeVisualization: (p: { attack: number; sustain: number }) => <div data-testid="envelope">{`${p.attack} ${p.sustain}`}</div>,
  FilterFrequencyResponse: (p: { filterType: string; poles: number; cutoff: number }) => <div data-testid="filter curve">{`${p.filterType} ${p.poles} ${p.cutoff}`}</div>,
  WaveformThumbnail: (p: { type: string }) => <div data-testid="waveform">{p.type}</div>,
}));
vi.mock('@components/visualization', () => ({
  LFOVisualizer: (p: { label: string; waveform: string }) => <div data-testid="lfo">{`${p.label} ${p.waveform}`}</div>,
}));

afterEach(cleanup);

const mount = (parameters: Record<string, number>) => {
  const onChange = vi.fn();
  // Synth source on unless the test sets it (synth source Off hides the synth sections).
  const instrument = { id: 3, name: 'Pad', synthType: 'ProTrekkrSynth', parameters: { synthprg: 1, ...parameters } } as unknown as InstrumentConfig;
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

  it('hides the synth sections of a sample-only slot (synth source Off) and keeps the sample page', () => {
    mount({ synthprg: 0, sample_type_0: 1 });
    for (const title of ['Oscillator 1', 'Filter', 'LFO 1', 'Envelope 1', 'Miscellaneous']) expect(screen.queryByText(title)).toBeNull();
    expect(screen.getByText('Sample')).toBeTruthy();
    expect(screen.queryByTestId('knob Cutoff')).toBeNull();
  });

  it('writes a knob change into instrument.parameters and keeps the other parameters', () => {
    const onChange = mount({ vcf_cutoff: 10, disto: 64 });
    fireEvent.click(screen.getByTestId('knob Cutoff'));
    expect(lastParameters(onChange)).toEqual({ synthprg: 1, vcf_cutoff: 127, disto: 64 });
  });

  it('stores envelope times in the original units (slider step = 512) and pulse phase in steps of 4', () => {
    const onChange = mount({});
    fireEvent.click(screen.getAllByTestId('knob Attack')[0]);
    expect(lastParameters(onChange).env_1_attack).toBe(65536);
    fireEvent.click(screen.getAllByTestId('knob Pulse Phase')[0]);
    expect(lastParameters(onChange)).toMatchObject({ env_1_attack: 65536, osc_1_pw: 512 });
  });

  it('shows values the way the original does', () => {
    mount({ vcf_cutoff: 100, osc_1_pw: 256, env_1_osc_1_volume: 64, lfo_1_period: 32, basenote_0: 48, sample_type_0: 1 });
    expect(screen.getByTestId('knob Cutoff').textContent).toBe('17200 Hz');
    expect(screen.getAllByTestId('knob Pulse Phase')[0].textContent).toBe('Off');
    expect(screen.getAllByTestId('knob To Oscillator 1 Volume')[2].textContent).toBe('Off');
    expect(screen.getAllByTestId('knob Period')[0].textContent).toBe('64.0 ticks');
    expect(screen.getByTestId('knob Base Note').textContent).toBe('C-4');
  });

  it('sample page edits the picked split through sample.<field>.<split> keys', () => {
    const onChange = mount({ sample_type_0: 1, sample_type_2: 1, 'sample.length.2': 1000, 'sample.loop_type.2': 1, 'sample.loop_end.2': 10 });
    // Splits without a sample have no button.
    expect(screen.queryByTitle(/^Split 1:/)).toBeNull();
    fireEvent.click(screen.getByTitle(/^Split 2:/));
    fireEvent.click(screen.getByTestId('knob Loop End'));
    expect(lastParameters(onChange)['sample.loop_end.2']).toBe(1000);
    fireEvent.click(screen.getAllByTestId('knob Finetune').at(-1)!); // the synth page has its own Finetune
    expect(lastParameters(onChange)).toMatchObject({ 'sample.loop_end.2': 1000, 'sample.finetune.2': 127 });
    expect(screen.getByText('Length 1000 samples')).toBeTruthy();
  });

  it('writes a waveform pick and the Center button', () => {
    const onChange = mount({ vcf_cutoff: 3, vcf_resonance: 9 });
    fireEvent.click(screen.getAllByText('Triangle')[0]);
    expect(lastParameters(onChange).osc_1_waveform).toBe(6);
    fireEvent.click(screen.getByTitle('Center every Filter parameter'));
    expect(lastParameters(onChange)).toMatchObject({ vcf_cutoff: 64, vcf_resonance: 64, osc_1_waveform: 6 });
  });

  it('draws the waveform, envelope, filter and LFO pictures from the same parameters the knobs edit', () => {
    mount({ osc_1_waveform: 6, osc_2_waveform: 4, env_1_attack: 32768, env_1_sustain: 64, vcf_type: 3, vcf_cutoff: 127 });
    // Oscillator 2 is Off: no waveform picture.
    expect(screen.getAllByTestId('waveform').map((e) => e.textContent)).toEqual(['triangle']);
    // Oscillator 1, Oscillator 2, LFO 1, LFO 2 envelopes.
    const envelopes = screen.getAllByTestId('envelope');
    expect(envelopes).toHaveLength(4);
    expect(envelopes[0].textContent).toBe('0.5 0.5');
    expect(screen.getByTestId('filter curve').textContent).toBe('lowpass 4 1');
    expect(screen.getAllByTestId('lfo').map((e) => e.textContent)).toEqual(['LFO 1 sine', 'LFO 2 sine']);
  });

  it('draws no filter curve for No Filter', () => {
    mount({ vcf_type: 2 });
    expect(screen.queryByTestId('filter curve')).toBeNull();
  });
});

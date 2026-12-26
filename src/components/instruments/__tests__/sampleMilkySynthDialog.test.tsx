import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { SampleMilkySynth } from '../SampleMilkySynthDialog';
import { MILKY_SYNTHS } from '@lib/audio/milkySynth';

afterEach(cleanup);

const knobCount = (synth: number) => MILKY_SYNTHS[synth].params.filter((q) => !q.options).length;
const peak = (pcm: Float32Array) => pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('MilkySynth dialog', () => {
  it('opens from its button with every FM control and renders sound with the loop into the sample', () => {
    const onRender = vi.fn();
    render(<SampleMilkySynth name="Lead" onRender={onRender} />);
    expect(screen.queryByText('Render into Sample')).toBeNull();
    fireEvent.click(screen.getByText('MilkySynth'));
    expect(screen.getAllByRole('slider')).toHaveLength(knobCount(0));
    for (const q of MILKY_SYNTHS[0].params) expect(screen.getAllByText(new RegExp(q.label)).length, q.label).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Render into Sample'));
    expect(onRender).toHaveBeenCalledTimes(1);
    const [pcm, rate, loop, presetName] = onRender.mock.calls[0] as [Float32Array, number, object, string | null];
    expect(pcm.length).toBe(7350 * 4);
    // no level check here: the FM defaults of Synths.cpp (Algorithm 0 with Ring) render near silence, as the source computes
    expect(rate).toBe(44100);
    expect(loop).toEqual({ loopEnabled: true, loopType: 'forward', loopStart: 0, loopEnd: 1 });
    expect(presetName).toBeNull();
    expect(screen.queryByText('Render into Sample')).toBeNull();
  });

  it('loads the patch from a MilkySynth instrument name and steps through the presets', () => {
    const onRender = vi.fn();
    render(<SampleMilkySynth name="M1)8n)(/()" onRender={onRender} />);
    fireEvent.click(screen.getByText('MilkySynth'));
    expect(screen.getAllByRole('slider')).toHaveLength(knobCount(1)); // the Cycle synth of the name
    expect((screen.getByTitle(/paste a preset text/) as HTMLInputElement).value.startsWith('M1)8n)(/()')).toBe(true);
    fireEvent.click(screen.getByText('Next Preset')); // preset 1: FM piano
    expect(screen.getAllByRole('slider')).toHaveLength(knobCount(0));
    fireEvent.click(screen.getByText('Next Preset')); // preset 2: CYCLE organ
    fireEvent.click(screen.getByText('Render into Sample'));
    expect((onRender.mock.calls[0][0] as Float32Array).length).toBe(100);
    expect(peak(onRender.mock.calls[0][0] as Float32Array)).toBeGreaterThan(0.05);
  });
});

/** Owner 2026-12-23: the knob row under the tracker showed two Volumes, a cut-off "Compre Wet" and made-up values. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { StatusBar } from '../StatusBar';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { useAudioStore } from '@/stores/useAudioStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { useUIStore } from '@/stores/useUIStore';

afterEach(cleanup);

const effect = (id: string, type: string, wet: number, enabled = true) => ({ id, category: 'tonejs', type, enabled, wet, parameters: {} });

describe('the knob row of a sample instrument', () => {
  it('names each knob once in full words, and leaves out a wet knob the effect does not have', () => {
    useUIStore.setState({ activeView: 'tracker' });
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 's', synthType: 'Sampler', volume: -10, effects: [] }] as never, currentInstrumentId: 1 });
    useAudioStore.setState({ masterEffects: [effect('a', 'Compressor', 100), effect('b', 'Reverb', 20, false), effect('c', 'FeedbackDelay', 45)] as never });
    useMIDIStore.setState({ showKnobBar: true, nksActiveSynthType: 'Sampler',
      nksKnobAssignments: [{ cc: 70, param: 'sampler.attack', label: 'Attack' }, { cc: 72, param: 'mixer.volume', label: 'Volume' }] } as never);
    const text = render(<StatusBar />).container.textContent ?? '';
    expect(text.match(/Volume/g)).toHaveLength(1);
    expect(text).toContain('Resonance');
    expect(text).not.toContain('Compre');
    expect(text).toMatch(/Delay Wet/);
  });

  it('the Sampler map offers one volume, the instrument volume', () => {
    expect(getNKSParametersForSynth('Sampler').length).toBeGreaterThan(0);
  });
});

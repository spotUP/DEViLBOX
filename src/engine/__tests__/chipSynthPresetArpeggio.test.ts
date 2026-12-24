/**
 * Picking a ChipSynth preset (PresetDropdown -> store updateInstrument ->
 * engine.updateComplexSynthParameters -> voice.applyConfig) must switch the
 * arpeggio on even when the voice was built with it off, and a live key must
 * then arpeggiate instead of plucking once.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const clocks: Array<{ cb: () => void; started: boolean }> = [];
const attacks: string[] = [];

vi.mock('tone', () => {
  class Clock {
    frequency = { value: 0 };
    private entry: { cb: () => void; started: boolean };
    constructor(opts: { callback: () => void; frequency: number }) {
      this.entry = { cb: opts.callback, started: false };
      clocks.push(this.entry);
    }
    start() { this.entry.started = true; return this; }
    stop() { this.entry.started = false; return this; }
    dispose() { return this; }
  }
  const context = { rawContext: {}, isOffline: false, currentTime: 0, setTimeout: () => 0 };
  class Gain {
    context = context;
    connect() { return this; }
    disconnect() { return this; }
    now() { return 0; }
    dispose() { return this; }
  }
  class Vibrato extends Gain {
    depth = { setValueAtTime() {}, cancelAndHoldAtTime() {}, linearRampToValueAtTime() {} };
  }
  class PolySynth {
    volume = { value: 0, setValueAtTime(v: number) { this.value = v; } };
    toSeconds(t?: number) { return t ?? 0; }
    constructor(_v: unknown, _o: unknown) {}
    connect() { return this; }
    set() {}
    triggerAttack(n: string) { attacks.push(n); }
    triggerRelease() {}
    releaseAll() {}
    dispose() {}
  }
  class BitCrusher {
    bits = { value: 8 };
    constructor(_b: number) {}
    connect() { return this; }
    disconnect() { return this; }
    dispose() {}
  }
  return {
    Clock, Gain, ToneAudioNode: Gain, PolySynth, BitCrusher, Vibrato,
    Synth: class {},
    Filter: class {}, // base class of the SuperSaw filter in the same factory file
    NoiseSynth: class {},
    Time: (v: number | string) => ({ toSeconds: () => (typeof v === 'number' ? v : 0.25) }),
    now: () => 0,
    getContext: () => context,
    getTransport: () => ({ bpm: { value: 120 }, state: 'stopped' }),
  };
});

import { createChipSynth } from '../factories/ToneJSSynthFactory';
import { updateComplexSynthParameters } from '../tone/SynthParameterUpdates';
import { CHIP_PRESETS } from '@constants/factoryPresets/chip';
import { DEFAULT_CHIP_SYNTH } from '@typedefs/instrument';
import type { InstrumentConfig } from '@typedefs/instrument';

beforeEach(() => { clocks.length = 0; attacks.length = 0; });

describe('ChipSynth preset apply enables the arpeggio', () => {
  it('a voice built with the arpeggio off arpeggiates after a preset enables it', () => {
    const preset = CHIP_PRESETS.find((p) => p.chipSynth?.arpeggio?.enabled && (p.chipSynth.arpeggio.steps?.length ?? 0) > 1)!;
    expect(preset).toBeDefined();

    const built = {
      synthType: 'ChipSynth',
      volume: -12,
      chipSynth: { ...DEFAULT_CHIP_SYNTH, arpeggio: { ...(DEFAULT_CHIP_SYNTH.arpeggio ?? preset.chipSynth!.arpeggio!), enabled: false } },
    } as unknown as InstrumentConfig;
    const voice = createChipSynth(built) as unknown as { triggerAttack: (n: string) => void };

    // What the store hands the engine after PresetDropdown.applyPreset.
    updateComplexSynthParameters({
      instruments: new Map([[1 << 16, voice]]),
      instrumentIdFromKey: (k: number) => k >> 16,
    } as unknown as Parameters<typeof updateComplexSynthParameters>[0], 1, preset.chipSynth);

    voice.triggerAttack('C4');
    expect(clocks).toHaveLength(1);
    expect(clocks[0].started).toBe(true);
    // a plain pluck would have attacked at the key press, once; the arp steps attack from the clock
    const atKeyPress = attacks.length;
    clocks[0].cb();
    const afterOneStep = attacks.length;
    clocks[0].cb();
    expect(atKeyPress).toBe(0);
    expect(afterOneStep).toBeGreaterThan(atKeyPress);
    expect(attacks.length).toBeGreaterThan(afterOneStep);
  });
});

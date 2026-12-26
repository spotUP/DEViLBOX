/** bambam: the softsynth patch per module sample. Figures: thoughts/spot/2026-12-26-riddim-softsynths.md. */
const base = (name, synthType, volume, more) => ({ id: 1, name, type: 'synth', synthType, effects: [], pan: 0, ...more, volume });
const env = (attack, decay, sustain, release) => ({ attack, decay, sustain, release });
const noVibrato = { speed: 0, depth: 0, delay: 0 };
const mono = (name, volume, type, octave, detune, envelope, cutoff, Q = 0.5) => base(name, 'MonoSynth', volume, { oscillator: { type, detune, octave }, envelope, filter: { type: 'lowpass', Q, rolloff: -12 }, filterEnvelope: { ...env(1, 10, 100, 20), baseFrequency: cutoff, octaves: 0 } });
const noise = (name, volume, sampleRate, envelope) => base(name, 'ChipSynth', volume, { chipSynth: { channel: 'noise', bitDepth: 8, sampleRate, envelope, vibrato: noVibrato } });
const kick = (name, volume, pitch, decay) => base(name, 'DrumMachine', volume, { drumMachine: { drumType: 'kick', machineType: '909', kick: { pitch, pitchDecay: 50, tone: 50, toneDecay: 20, decay, drive: 0, envAmount: 2, envDuration: 5, filterFreq: 3000 } } });
const snare = (name, volume, pitch, decay, toneDecay, snappy, tone = 25) => base(name, 'DrumMachine', volume, { drumMachine: { drumType: 'snare', machineType: '909', snare: { pitch, tone, toneDecay, snappy, decay, envAmount: 1.2, envDuration: 10, filterType: 'lowpass', filterFreq: 4000 } } });

export default {
  file: 'bambammm (1).mod',
  // Synth notes get no Amiga panning from the module player. The app narrows channel pans to a fifth, so full left and
  // right give about 3 dB between the sides; the original has 4.4 dB.
  pans: [-100, 100, 100, -100],
  instruments: {
    // Sub kick: a click, then a held 44.6 Hz sine (the loop holds two cycles).
    3: { seconds: 0.6, config: mono('Sub kick', -5.7, 'sine', -1, -663, env(1, 40, 50, 30), 300) },
    // Tom-like hit: 147 Hz falling to 137 Hz with noise, 80 ms flat, then gone.
    4: { tonal: false, seconds: 0.4, config: snare('Tom hit', -24.8, 147, 80, 100, 30, 60) },
    // Short quiet noise burst.
    5: { tonal: false, seconds: 0.4, config: noise('Noise hit', -15.4, 8287, env(1, 100, 0, 20)) },
    // Held tone, 153 Hz at D-3, two cycles in the loop.
    6: { seconds: 0.6, config: mono('Tone', -12.6, 'square', 0, 72, env(2, 50, 100, 20), 1000) },
    // A recorded phrase of two bursts that loops every 281 ms; only its rhythm and brightness are followed.
    7: { tonal: false, seconds: 1.0, config: base('Looping bursts', 'ChipSynth', -17, { chipSynth: { channel: 'pulse1', pulse: { duty: 50 }, bitDepth: 8, sampleRate: 9306, envelope: env(1, 150, 10, 10), vibrato: noVibrato,
      arpeggio: { enabled: true, speed: 3.56, speedUnit: 'hz', mode: 'loop', steps: [{ noteOffset: 24 }, { noteOffset: 24 }] } } }) },
  },
};

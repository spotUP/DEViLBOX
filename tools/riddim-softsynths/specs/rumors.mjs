/** rumors: the softsynth patch per module sample. Figures: thoughts/spot/2026-12-26-riddim-softsynths.md. */
const base = (name, synthType, volume, more) => ({ id: 1, name, type: 'synth', synthType, effects: [], pan: 0, ...more, volume });
const env = (attack, decay, sustain, release) => ({ attack, decay, sustain, release });
const noVibrato = { speed: 0, depth: 0, delay: 0 };
const mono = (name, volume, type, octave, detune, envelope, cutoff, Q = 0.5) => base(name, 'MonoSynth', volume, { oscillator: { type, detune, octave }, envelope, filter: { type: 'lowpass', Q, rolloff: -12 }, filterEnvelope: { ...env(1, 10, 100, 20), baseFrequency: cutoff, octaves: 0 } });
const noise = (name, volume, sampleRate, envelope) => base(name, 'ChipSynth', volume, { chipSynth: { channel: 'noise', bitDepth: 8, sampleRate, envelope, vibrato: noVibrato } });
const kick = (name, volume, pitch, decay) => base(name, 'DrumMachine', volume, { drumMachine: { drumType: 'kick', machineType: '909', kick: { pitch, pitchDecay: 50, tone: 50, toneDecay: 20, decay, drive: 0, envAmount: 2, envDuration: 5, filterFreq: 3000 } } });
const snare = (name, volume, pitch, decay, toneDecay, snappy, tone = 25) => base(name, 'DrumMachine', volume, { drumMachine: { drumType: 'snare', machineType: '909', snare: { pitch, tone, toneDecay, snappy, decay, envAmount: 1.2, envDuration: 10, filterType: 'lowpass', filterFreq: 4000 } } });

export default {
  file: 'rumors riddim (1).mod',
  // Synth notes get no Amiga panning from the module player. The app narrows channel pans to a fifth, so full left and
  // right give about 3 dB between the sides; the original has 4.4 dB.
  pans: [-100, 100, 100, -100],
  instruments: {
    // Kick: 85 Hz, 90 ms.
    1: { tonal: false, seconds: 0.4, config: kick('Kick', -22.9, 85, 80) },
    // Hat: 70 ms of noise at the sample's rate at D-3.
    2: { tonal: false, seconds: 0.4, config: noise('Hat', -24.6, 18668, env(1, 120, 0, 20)) },
    // Snare: 229 Hz body, 90 ms.
    3: { tonal: false, seconds: 0.4, config: snare('Snare', -32.1, 229, 60, 60, 40) },
    // Bass: a held near-sine, 49.5 Hz at G-1 (finetune -2).
    5: { seconds: 0.6, config: mono('Bass', -6.3, 'sine', 0, 16, env(2, 50, 100, 20), 300) },
    // Noise that falls 20 dB in 150 ms and then holds (a looped tail).
    6: { tonal: false, seconds: 0.8, config: noise('Noise tail', -4.7, 5000, env(1, 180, 10, 20)) },
    // 7, 9, 10, 11: recorded chord stabs. One voice cannot hold a chord: each patch plays the stab's strongest pitch.
    7: { tonal: false, seconds: 0.6, config: mono('Stab 1', -5.4, 'sawtooth', 1, 388, env(1, 330, 0, 20), 2500, 1) },
    9: { tonal: false, seconds: 0.6, config: mono('Stab 2', -6.6, 'sawtooth', 0, 26, env(1, 330, 0, 20), 2500, 1) },
    10: { tonal: false, seconds: 0.6, config: mono('Stab 3', -6.4, 'sawtooth', 0, -174, env(1, 330, 0, 20), 2500, 1) },
    11: { tonal: false, seconds: 0.6, config: mono('Stab 4', -6.2, 'sawtooth', 0, -171, env(1, 330, 0, 20), 2500, 1) },
  },
};

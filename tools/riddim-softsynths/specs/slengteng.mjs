/** slengteng: the softsynth patch per module sample. Figures: thoughts/spot/2026-12-26-riddim-softsynths.md. */
import lickaget from './lickaget.mjs';
const base = (name, synthType, volume, more) => ({ id: 1, name, type: 'synth', synthType, effects: [], pan: 0, ...more, volume });
const env = (attack, decay, sustain, release) => ({ attack, decay, sustain, release });
const noVibrato = { speed: 0, depth: 0, delay: 0 };
const mono = (name, volume, type, octave, detune, envelope, cutoff, Q = 0.5) => base(name, 'MonoSynth', volume, { oscillator: { type, detune, octave }, envelope, filter: { type: 'lowpass', Q, rolloff: -12 }, filterEnvelope: { ...env(1, 10, 100, 20), baseFrequency: cutoff, octaves: 0 } });
const noise = (name, volume, sampleRate, envelope) => base(name, 'ChipSynth', volume, { chipSynth: { channel: 'noise', bitDepth: 8, sampleRate, envelope, vibrato: noVibrato } });
const kick = (name, volume, pitch, decay) => base(name, 'DrumMachine', volume, { drumMachine: { drumType: 'kick', machineType: '909', kick: { pitch, pitchDecay: 50, tone: 50, toneDecay: 20, decay, drive: 0, envAmount: 2, envDuration: 5, filterFreq: 3000 } } });
const snare = (name, volume, pitch, decay, toneDecay, snappy, tone = 25) => base(name, 'DrumMachine', volume, { drumMachine: { drumType: 'snare', machineType: '909', snare: { pitch, tone, toneDecay, snappy, decay, envAmount: 1.2, envDuration: 10, filterType: 'lowpass', filterFreq: 4000 } } });

export default {
  file: 'mod.slengtengting (2).mod',
  // Synth notes get no Amiga panning from the module player. The app narrows channel pans to a fifth, so full left and
  // right give about 3 dB between the sides; the original has 4.4 dB.
  pans: [-100, 100, 100, -100],
  instruments: {
    // BD2: the lickaget kick stored at twice the rate and played an octave up (measured: envelope 0.1 dB apart). Same patch.
    1: lickaget.instruments[1],
    // Snare4: not the lickaget sample (5044 bytes against 2314, no loop): 275 Hz body, 300 ms noise.
    2: { tonal: false, seconds: 0.5, config: snare('Snare4', -31.2, 275, 110, 320, 30) },
    // HiHat: 120 ms of noise at the sample's rate at C-3.
    3: { tonal: false, seconds: 0.4, config: noise('HiHat', -23.3, 16574, env(1, 130, 0, 20)) },
    // Sub bass: the same one-cycle rounded square as lickaget 4, at volume 30.
    4: { seconds: 0.6, config: mono('Sub bass', -12.1, 'square', -1, -17, env(2, 50, 100, 20), 300) },
    // Bass: a held tone with a cycle of 161 bytes (51.5 Hz at C-2), rich in harmonics.
    7: { seconds: 0.6, config: mono('Bass', -9.9, 'sawtooth', 0, -414, env(2, 50, 100, 20), 500) },
  },
};

/** lickaget: the softsynth patch per module sample. Figures: thoughts/spot/2026-12-26-riddim-softsynths.md. */
const base = (name, synthType, volume, more) => ({ id: 1, name, type: 'synth', synthType, effects: [], pan: 0, ...more, volume });
const env = (attack, decay, sustain, release) => ({ attack, decay, sustain, release });

export default {
  file: 'lickaget (1).mod',
  // Synth notes get no Amiga panning from the module player. The app narrows channel pans to a fifth, so full left and
  // right give about 3 dB between the sides; the original has 4.4 dB.
  pans: [-100, 100, 100, -100],
  instruments: {
    // BD2: a sine that falls from about 150 Hz to 53 Hz in the first 6 ms, then dies in 160 ms.
    1: { tonal: false, seconds: 0.4, config: base('BD2', 'DrumMachine', -28, { drumMachine: { drumType: 'kick', machineType: '909', kick: { pitch: 53, pitchDecay: 50, tone: 50, toneDecay: 20, decay: 150, drive: 0, envAmount: 2, envDuration: 5, filterFreq: 3000 } } }) },
    // Snare4: a 255 Hz body under white noise.
    2: { tonal: false, seconds: 0.4, config: base('Snare4', 'DrumMachine', -29.4, { drumMachine: { drumType: 'snare', machineType: '909', snare: { pitch: 255, tone: 25, toneDecay: 320, snappy: 30, decay: 60, envAmount: 1.2, envDuration: 10, filterType: 'lowpass', filterFreq: 4000 } } }) },
    // HiHat: white noise at the sample's own rate (8287 Hz at C-2), 8 bit, 60 ms.
    3: { tonal: false, seconds: 0.4, config: base('HiHat', 'ChipSynth', -25.8, { chipSynth: { channel: 'noise', bitDepth: 8, sampleRate: 8287, envelope: env(1, 120, 3, 20), vibrato: { speed: 0, depth: 0, delay: 0 } } }) },
    // Sub bass: a rounded square, one cycle of 256 bytes.
    4: { seconds: 0.6, config: base('Sub bass', 'MonoSynth', -9.3, { oscillator: { type: 'square', detune: -17, octave: -1 }, envelope: env(2, 50, 100, 20), filter: { type: 'lowpass', Q: 0.5, rolloff: -12 }, filterEnvelope: { ...env(1, 10, 100, 20), baseFrequency: 300, octaves: 0 } }) },
    // Two plucks an octave apart, looping: the sample is a recorded two-note figure.
    5: { seconds: 0.6, tonal: false, config: base('Octave plucks', 'ChipSynth', -20.5, { chipSynth: { channel: 'pulse1', pulse: { duty: 25 }, bitDepth: 8, sampleRate: 22050, envelope: env(1, 70, 5, 10), vibrato: { speed: 0, depth: 0, delay: 0 },
      arpeggio: { enabled: true, speed: 14.7, speedUnit: 'hz', mode: 'loop', steps: [{ noteOffset: 24 }, { noteOffset: 12 }] } } }) },
    // Lead: a dull saw, 40 ms decay to a quarter, then held.
    6: { seconds: 0.6, config: base('Saw lead', 'MonoSynth', -2.9, { oscillator: { type: 'sawtooth', detune: -13, octave: 2 }, envelope: env(1, 60, 12, 20), filter: { type: 'lowpass', Q: 1, rolloff: -12 }, filterEnvelope: { ...env(1, 10, 100, 20), baseFrequency: 800, octaves: 0 } }) },
  },
  // Live proof per synth type: the parameter is changed while the note sounds (fit.mjs proof / proved).
  proofs: [
    { inst: 1, path: 'drumMachine.kick.pitch', value: 90, again: true },
    { inst: 1, path: 'drumMachine.kick.decay', value: 400, again: true },
    { inst: 2, path: 'drumMachine.snare.snappy', value: 90, again: true },
    { inst: 2, path: 'drumMachine.snare.filterFreq', value: 9000, again: true },
    { inst: 3, path: 'chipSynth.sampleRate', value: 3000, again: true },
    { inst: 3, path: 'chipSynth.envelope.decay', value: 500, again: true },
    { inst: 4, path: 'filterEnvelope.baseFrequency', value: 2000 },
    { inst: 4, path: 'oscillator.detune', value: 300 },
    { inst: 5, path: 'chipSynth.arpeggio.speed', value: 5 },
    { inst: 5, path: 'chipSynth.bitDepth', value: 3 },
    { inst: 6, path: 'envelope.sustain', value: 80 },
    { inst: 6, path: 'oscillator.type', value: 'square' },
  ],
};

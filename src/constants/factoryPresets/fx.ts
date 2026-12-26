import type { InstrumentPreset } from '../../types/instrument';

// ============================================================================
// FX PRESETS (4)
// ============================================================================

export const FX_PRESETS: InstrumentPreset['config'][] = [
  {
    type: 'synth' as const,
    name: 'Riser',
    synthType: 'NoiseSynth',
    oscillator: { type: 'sine', detune: 0, octave: 0 }, // NoiseSynth doesn't use waveform type
    envelope: { attack: 2000, decay: 100, sustain: 0, release: 100 },
    filter: { type: 'lowpass', frequency: 200, Q: 5, rolloff: -24 },
    effects: [],
    volume: -16,
    pan: 0,
  },
  {
    type: 'synth' as const,
    name: 'Downlifter',
    synthType: 'MonoSynth',
    oscillator: { type: 'sawtooth', detune: 0, octave: 0 },
    envelope: { attack: 10, decay: 2000, sustain: 0, release: 100 },
    filter: { type: 'lowpass', frequency: 5000, Q: 3, rolloff: -24 },
    // a MonoSynth's cutoff is its filter envelope's sweep: a static cutoff at 5000 Hz is a sweep of 0 octaves from it
    filterEnvelope: { baseFrequency: 5000, octaves: 0 },
    effects: [],
    volume: -9,
    pan: 0,
  },
  {
    type: 'synth' as const,
    name: 'Impact',
    synthType: 'NoiseSynth',
    oscillator: { type: 'sine', detune: 0, octave: 0 }, // NoiseSynth doesn't use waveform type
    envelope: { attack: 1, decay: 500, sustain: 0, release: 200 },
    filter: { type: 'lowpass', frequency: 300, Q: 2, rolloff: -24 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth' as const,
    name: 'Laser Zap',
    synthType: 'FMSynth',
    oscillator: { type: 'sine', detune: 0, octave: 0 },
    envelope: { attack: 1, decay: 300, sustain: 0, release: 100 },
    // without its own modulation envelope Tone's default (half a second up) left a bare sine, which the band at 2 kHz removed
    modulationIndex: 18,
    harmonicity: 0.5,
    modulationEnvelope: { attack: 1, decay: 200, sustain: 0, release: 100 },
    pitchEnvelope: { enabled: true, amount: 24, attack: 0, decay: 220, sustain: 0, release: 50 },
    filter: { type: 'bandpass', frequency: 1200, Q: 1, rolloff: -24 }, // the band at 2 kHz, Q 2, left it 12 dB under its neighbours at full volume
    effects: [],
    volume: 0,
    pan: 0,
  },
];

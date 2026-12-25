/**
 * Sounds with one part of the synth switched on, for the dead-control probe: a control of a part that the default
 * sound leaves off is heard here. A control that stays dead in its own part's sound is broken.
 */
export interface PartOnSound { name: string; set: Record<string, number | string[]>; keys: RegExp; releaseAt?: number }

/** `count` table bytes as set paths: `table('adsrTable', 64, (i) => i)` gives adsrTable.0 to adsrTable.63. */
const table = (key: string, count: number, value: (index: number) => number): Record<string, number> =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`${key}.${i}`, value(i)]));

export const PART_ON_SOUNDS: Record<string, { root: string; sounds: PartOnSound[] }> = {
  TalNoizeMaker: { root: 'talNoizeMaker', sounds: [
    { name: 'pulse', set: { osc1Waveform: 0.5 }, keys: /^osc1/ },
    { name: 'two oscillators', set: { osc1Waveform: 0.5, osc2Volume: 0.8, osc2Tune: 0.7 }, keys: /^osc[23S]|ringmod|detune|masterFine|transpose/i },
    { name: 'filter envelope', set: { cutoff: 0.3, resonance: 0.4, filterContour: 0.9, filterSustain: 0.3, filterDecay: 0.4 }, keys: /cutoff|reso|filter|keyfollow|velocity|highpass/i },
    { name: 'amp decay', set: { ampSustain: 0.3, ampDecay: 0.4 }, keys: /^amp|velocity/i },
    { name: 'filter release', set: { cutoff: 0.3, filterContour: 0.9, filterSustain: 0.8, ampRelease: 0.6 }, keys: /release/i, releaseAt: 0.4 },
    { name: 'LFO 1 on pitch', set: { lfo1Amount: 1, lfo1Destination: 1, lfo1Rate: 0.5 }, keys: /^lfo1/ },
    { name: 'LFO 2 on pitch', set: { lfo2Amount: 1, lfo2Destination: 1, lfo2Rate: 0.5 }, keys: /^lfo2/ },
    { name: 'free envelope on pitch', set: { freeAdAmount: 1, freeAdDestination: 0.4, freeAdAttack: 0.3, freeAdDecay: 0.5 }, keys: /^freeAd/ },
    { name: 'reverb', set: { reverbWet: 0.8 }, keys: /^reverb/ },
    { name: 'delay', set: { delayWet: 0.8, delayFeedback: 0.6, delayTime: 0.3 }, keys: /^delay/ },
  ] },
  ZynAddSubFX: { root: 'zynaddsubfx', sounds: [
    { name: 'filter envelope', set: { addVoice1Wave: 3, filterCutoff: 0.4, filterResonance: 0.5, filterEnvAmount: 0.8, filterSustain: 0.3 }, keys: /^filter/ },
    { name: 'voice 2', set: { addVoice2Volume: 1, addVoice2Wave: 3 }, keys: /^addVoice2/ },
    { name: 'voice 3', set: { addVoice3Volume: 1, addVoice3Wave: 3 }, keys: /^addVoice3/ },
    { name: 'voice 4', set: { addVoice4Volume: 1, addVoice4Wave: 3 }, keys: /^addVoice4/ },
    { name: 'amp decay', set: { ampSustain: 0.3, ampDecay: 0.4 }, keys: /^amp/ },
    // Type 2 is the 2-pole low pass; the default type 0 is one pole and has no resonance.
    { name: 'resonant filter', set: { addVoice1Wave: 3, filterCutoff: 0.4, filterType: 2 }, keys: /^filterResonance/ },
    { name: 'release', set: { addVoice1Wave: 3, filterCutoff: 0.4, filterEnvAmount: 0.8, filterSustain: 1, ampRelease: 0.8 }, keys: /release/i, releaseAt: 0.4 },
    { name: 'SUB', set: { addEnable: 0, subEnable: 1 }, keys: /^sub/ },
    { name: 'PAD', set: { addEnable: 0, padEnable: 1 }, keys: /^pad/ },
    { name: 'reverb', set: { reverbWet: 0.8 }, keys: /^reverb/ },
    { name: 'chorus', set: { chorusWet: 3 / 7, addVoice1Wave: 3 }, keys: /^chorus/ },
    { name: 'distortion', set: { distortionWet: 6 / 7 }, keys: /^distortion/ },
  ] },
  SonicArrangerSynth: { root: 'sonicArranger', sounds: [
    { name: 'vibrato', set: { vibratoDelay: 0, vibratoSpeed: 20, vibratoLevel: 40 }, keys: /^vibrato/ },
    { name: 'volume table', set: { adsrLength: 8, adsrRepeat: 8, ...table('adsrTable', 64, (i) => 255 - (i % 16) * 15) }, keys: /^(adsr|volume)/i },
    { name: 'volume table, released', set: { adsrLength: 8, adsrRepeat: 8, sustainPoint: 4, sustainDelay: 1, ...table('adsrTable', 64, (i) => 255 - (i % 16) * 15) }, keys: /^sustain/, releaseAt: 0.4 },
    { name: 'pitch table', set: { amfLength: 8, amfRepeat: 8, ...table('amfTable', 64, (i) => (i % 8 < 4 ? 20 : 0)) }, keys: /^amf/ },
    { name: 'wave negator', set: { effect: 1, effectArg1: 0, effectArg2: 0, effectArg3: 127, effectDelay: 1 }, keys: /^effect/ },
  ] },
  FutureComposerWasmSynth: { root: 'fc', sounds: [
    { name: 'vibrato', set: { vibDelay: 0, vibSpeed: 8, vibDepth: 32 }, keys: /^vib/ },
  ] },
  SoundMonSynth: { root: 'soundMon', sounds: [
    { name: 'vibrato', set: { vibratoDelay: 0, vibratoSpeed: 8, vibratoDepth: 32 }, keys: /^vibrato/ },
  ] },
  SonixSynth: { root: 'parameters.sonix', sounds: [
    { name: 'envelope on volume', set: { envVolScale: 255, envScanRate: 200, ...table('envTable', 128, (i) => (i < 64 ? 100 : -100)) }, keys: /^env/ },
    { name: 'envelope on pitch', set: { envPitchScale: 255, envScanRate: 200, ...table('envTable', 128, (i) => (i < 64 ? 100 : -100)) }, keys: /^envPitch/ },
    { name: 'filter', set: { filterBase: 20, filterRange: 255, filterEnvSens: 255, envScanRate: 200, ...table('envTable', 128, (i) => (i < 64 ? 100 : -100)) }, keys: /^filter/ },
  ] },
  V2Speech: { root: 'v2Speech', sounds: [
    { name: 'vowel sequence', set: { vowelSequence: ['AA', 'IY'] }, keys: /^vowel/ },
  ] },
};

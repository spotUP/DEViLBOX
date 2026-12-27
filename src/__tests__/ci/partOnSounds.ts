/**
 * Sounds with one part of the synth switched on, for the dead-control probe: a control of a part that the default
 * sound leaves off is heard here. A control that stays dead in its own part's sound is broken.
 */
/** `slideTo` (with `note`): the second note, struck as a slide from the first. `values`: tried instead of the probe's own. */
export interface PartOnSound { name: string; set: Record<string, number | string[] | Uint8Array>; keys: RegExp; releaseAt?: number; note?: string; slideTo?: string; values?: number[] }

/** `count` table bytes as set paths: `table('adsrTable', 64, (i) => i)` gives adsrTable.0 to adsrTable.63. */
const table = (key: string, count: number, value: (index: number) => number): Record<string, number> =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`${key}.${i}`, value(i)]));

/** An OctaMED command table: these bytes, then FF (end, hold) to its 128. */
const octamedTable = (...bytes: number[]): Uint8Array => { const t = new Uint8Array(128).fill(0xff); t.set(bytes); return t; };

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
  WaveSabreSlaughter: { root: 'wavesabre.slaughter', sounds: [
    // Waveform 0 is a plain saw: the pulse part that has a width is multiplied by the waveform value.
    { name: 'pulse', set: { waveform: 1 }, keys: /^pulseWidth/ },
    // Voice detune is multiplied by the voice's place in the stack, which is 0 for a single voice.
    { name: 'stacked voices', set: { voices: 0.3 }, keys: /^detune/ },
  ] },
  WaveSabreFalcon: { root: 'wavesabre.falcon', sounds: [
    { name: 'stacked voices', set: { voices: 0.3 }, keys: /^detune/ },
  ] },
  Cinter4Synth: { root: 'parameters', sounds: [
    // Every version but 3 is played as 4, so 0 and 8 are only heard from a version 3 sound.
    { name: 'version 3', set: { version: 3 }, keys: /^version/ },
    // The default sample is longer than the measured note, so its loop is never reached. The loop is the whole sample:
    // node-web-audio-api 2.2.0 reads past a buffer of another rate once a loop that starts later wraps, and drops the node.
    // Browsers play such a loop.
    { name: 'whole loop', set: { lengthWords: 400, replenWords: 400 }, keys: /^replenWords/, values: [0] },
  ] },
  DeltaMusic1Synth: { root: 'deltaMusic1', sounds: [
    // The attack always climbs to 64; Volume is the level the decay falls to.
    { name: 'decay', set: { attackStep: 64, attackDelay: 0, decayStep: 4, decayDelay: 2, volume: 16 }, keys: /^(volume|decay)/ },
    // Sustain counts from the key-up.
    { name: 'sustain', set: { attackStep: 64, attackDelay: 0, decayStep: 64, decayDelay: 0, volume: 48, sustain: 10, releaseStep: 8, releaseDelay: 1 }, keys: /^sustain/, releaseAt: 0.36 },
    { name: 'release', set: { attackStep: 64, attackDelay: 0, decayStep: 64, decayDelay: 0, volume: 48, sustain: 0, releaseStep: 8, releaseDelay: 1 }, keys: /^release/, releaseAt: 0.36 },
    { name: 'vibrato', set: { vibratoWait: 10, vibratoStep: 8, vibratoLength: 8 }, keys: /^vibrato/ },
    // A glide needs a second note of another pitch.
    { name: 'glide', set: { portamento: 4 }, keys: /^portamento/, note: 'C3', slideTo: 'C4' },
  ] },
  OctaMEDSynth: { root: 'octamed', sounds: [
    // Speed 0 and 1 play the same, so a table's base speed is 4.
    { name: 'falling volume table', set: { voltblSpeed: 4, voltbl: octamedTable(...Array.from({ length: 16 }, (_, i) => 64 - 4 * i)) }, keys: /^voltblSpeed/ },
    // Three plain steps, then the period slides: the speed sets when the slide starts.
    { name: 'late period slide', set: { wfSpeed: 4, wftbl: octamedTable(0, 0, 0, 0xf2, 16) }, keys: /^wfSpeed/ },
    { name: 'vibrato', set: { vibratoSpeed: 8, wftbl: octamedTable(0, 0xf4, 32) }, keys: /^vibratoSpeed/ },
  ] },
  V2Speech: { root: 'v2Speech', sounds: [
    { name: 'vowel sequence', set: { vowelSequence: ['AA', 'IY'] }, keys: /^vowel/ },
  ] },
};

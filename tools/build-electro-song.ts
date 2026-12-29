/**
 * Builds the electro song "Duty Cycle" (public/data/songs/devilbox/Duty Cycle.dbx): the speech synths of the app as
 * robots who think about a life without soul and heart (owner, 2026-12-27; the one-note version is commit 0166b49422).
 * Run: npx tsx --tsconfig tsconfig.app.json tools/build-electro-song.ts
 * A minor, half-time at 128 BPM, two bars per chord and per spoken line. The kick is a heartbeat, the hats a clock.
 * Each character is one channel with its own chain and room; a line is one instrument (a speech synth says the text
 * of its instrument). Spoken lines start on a bar and keep their natural pitch; the two voices without words sing.
 * The drum chain shape is the one of the dirty 303 songs (tools/303-drum-characters.ts); levels: tools/electro-song-measure.ts.
 * All words and notes are original. Report: thoughts/spot/reports/robot-song-2026-12-27.md.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compressProject } from '../src/lib/projectCompression';
import { APP_VERSION } from '../src/constants/version';
import { toneParameterEdit, normalizedFor } from '../src/engine/tone/toneParameterPath';
import type { EffectConfig, InstrumentConfig } from '../src/types/instrument';
import type { TrackerCell } from '../src/types/tracker';
import { DRUM_CHARACTERS, DRUM_INPUT, DRUM_VOICE_NAMES, busChain, busFader, drumChain, type DrumLane, type DrumVoice } from './303-drum-characters';
import { partInstrument, writtenRows } from './303-demo-parts';
import { FACTORY_PRESETS } from '../src/constants/factoryPresets';
import { OFFSET_STEP, kept, stepKey } from './speech-offset-step';

export const NAME = 'Duty Cycle';
export const BPM = 128;
export const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public/data/songs/devilbox', `${NAME}.dbx`);
const CREATED = '2026-12-23T00:00:00.000Z', MODIFIED = '2026-12-27T00:00:00.000Z';
const ROWS = 64;
export const EMPTY: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

// ---- sound ---------------------------------------------------------------------------------------------------------

type Fx = [string, number, Record<string, number | string>];
const sat = (drive: number, tone: number): Fx => ['TapeSaturation', 100, { drive, tone }];
const dist = (drive: number, wet = 100): Fx => ['Distortion', wet, { drive, oversample: '2x' }];
const cheb = (order: number, wet: number): Fx => ['Chebyshev', wet, { order, oversample: '2x' }];
const eq = (low: number, mid: number, high: number, lowFrequency: number, highFrequency: number): Fx => ['EQ3', 100, { low, mid, high, lowFrequency, highFrequency }];
const hp = (frequency: number): Fx => ['Filter', 100, { type: 'highpass', frequency, rolloff: -12, Q: 1, gain: 0 }];
export const lp = (frequency: number): Fx => ['Filter', 100, { type: 'lowpass', frequency, rolloff: -12, Q: 1, gain: 0 }];
const verb = (decay: number, wet: number, preDelay: number): Fx => ['Reverb', wet, { decay, preDelay }];
const echo = (beats: number, feedback: number, wet: number): Fx => ['FeedbackDelay', wet, { beats, feedback }];
const ping = (beats: number, feedback: number, wet: number): Fx => ['PingPongDelay', wet, { beats, feedback }];
/** A flat level step in dB (the shape of tools/303-drum-characters.ts; src/lib/song/__tests__/laneTrimIsALevelStep.test.ts). */
export const gain = (dB: number): Fx => ['Filter', 100, { type: 'highshelf', frequency: 10, rolloff: -12, Q: 1, gain: dB }];
const comp = (threshold: number, ratio: number, attack: number, release: number): Fx => ['Compressor', 100, { threshold, ratio, attack, release, knee: 6 }];

const CHARACTER = 'electro808';
const snare: Fx[] = [sat(55, 10000), eq(-2, 2.5, 2, 250, 4500), dist(0.3, 60)];
const perc: Fx[] = [sat(50, 9000), eq(-2, 2, 0, 300, 4000), dist(0.2, 50)];
// Registered beside the 303 profiles so drumChain / busChain build it; the shared file is not edited.
DRUM_CHARACTERS[CHARACTER] = {
  mood: 'machine 808: tight saturated kick, hard snare, ticking hats, rigid cowbell',
  chains: {
    kick: [hp(28), sat(45, 7000), cheb(2, 15), eq(1.5, 0, -1, 70, 3000), comp(-20, 4, 0.02, 0.1)],
    snare: [...snare, comp(-22, 3, 0.008, 0.1)],
    hats: [hp(6500), sat(45, 12000), dist(0.12, 40), eq(0, 0, 2, 300, 9000), comp(-28, 2, 0.004, 0.07)],
    perc: [...perc, comp(-26, 3, 0.01, 0.1)],
    snareWet: [...snare, verb(0.9, 20, 0.006), comp(-22, 3, 0.008, 0.1)],
    percWet: [...perc, ping(0.75, 0.35, 22), comp(-26, 3, 0.01, 0.1)],
  },
  pan: { hats: 14, perc: -22 },
  bus: [sat(30, 11000), eq(0.5, 0, 1, 100, 6000), comp(-18, 3, 0.03, 0.12)],
  // The kick gets the least dirt, and the send is high-passed: the low end stays clean.
  parallel: { chain: [hp(150), eq(2.5, 2.5, 2.5, 250, 3500), cheb(3, 100), lp(5500), comp(-12, 3, 0.008, 0.1)], send: { kick: 0.3, snare: 0.6, hats: 0.4, perc: 0.5 } },
};
/** dB at the end of each lane chain and on the drum group fader, from tools/electro-song-measure.ts. */
export const LANE_TRIM: Record<DrumVoice, number> = { kick: 0, snare: 0, hats: 0, perc: 0, snareWet: 0, percWet: 0 };
// Twin Solder (Dirty) drums went down to kit RMS -20.5 dBFS (commits 107937dd9a, f854d8ad9d); this kit follows, the bass stays 2 dB above it.
export const BUS_TRIM = -6.6;
const LANE_LEVEL = [100, 62, 36];
/** dB on top of the kick's input level: harder into its saturation, and the kick above the other lanes. */
const KICK_DRIVE = 2;
// No percussion lane: the sixteen channels with a chain go to the voices.
const LANES: DrumLane[] = ['kick', 'snare', 'hats'];


// ---- the cast ------------------------------------------------------------------------------------------------------
// One character per speech synth. `chain` sits on the character's mixer channel, `sends` are echo and room, 0 to 1.
// Left out, with the reason, in the report: MAMES14001A, MAMEHC55516, MAMEVLM5030 (speech ROM not shipped), MAMEUPD931 (no speech).

export type Who = 'sam' | 'copy' | 'paul' | 'reader' | 'tutor' | 'vera' | 'mia' | 'abel' | 'kid';
interface Character { name: string; synth: string; age: number; wish: string; note: string; volume: number; /** dB at the end of the strip, see VOICE LEVELS. */ trim: number; pan: number; chain: Fx[]; sends: [number, number]; voice: (text: string) => Record<string, unknown> }
const crush = (bits: number, wet: number): Fx => ['BitCrusher', wet, { bits }];
/** A chip speech preset as the factory has it, saying `text`. */
const chip = (sound: string) => (text: string): Record<string, unknown> => {
  const found = FACTORY_PRESETS.find((p) => `${p.synthType}/${p.name}` === sound);
  if (!found) throw new Error(`no factory preset "${sound}"`);
  const own = structuredClone(found) as unknown as { parameters: Record<string, unknown> };
  return { ...own, parameters: { ...own.parameters, speechText: text, sing_mode: 0 } }; // spoken: a chip with words sings by default
};
// The Plaits defaults (src/engine/plaits/PlaitsSynth.ts, not loadable in node) with the speech model, 15.
const PLAITS_SPEECH = { engine: 15, harmonics: 0.5, timbre: 0.5, morph: 0.5, frequency: 0.5, fmAmount: 0.5, timbreAmount: 0.5, morphAmount: 0.5, decay: 0.5, lpgColour: 0.5,
  triggerPatched: 1, levelPatched: 0, auxMix: 0, volume: 0.8, release: 0.2, octave: 9, modelSource: 0, fmSource: 0, harmonicsSource: 0, timbreSource: 0, morphSource: 0, lfoRate: 0.5, modulationDepth: 0.5 };
// VOICE LEVELS (owner 2026-12-28: "the speech synths have very different volume"). Measured in the app as heard, K-weighted
// and gated over the speaking part of each line (tools/electro-song-voice-levels; src/lib/song/__tests__/dutyCycleVoiceLevels.json):
// before, Sam stood at +2 LUFS and Reader at -18. Every spoken line now aims at -14 LUFS; the sung hook 1.5 dB above
// that; Vox and Throat, without words, 2 dB under it. The music was left alone: its level under the words could not be
// proven that night (the drums played about 40 dB too quiet through a fault of the app).
// The new levels are the measured ones plus the step set here; they wait for a second measurement, and Abel and Kid for
// one after the repairs of their engines (Kid sang E-4 when measured, see below). Vera and Mia are computed after theirs:
// the render of the chip worklet, plus the bus level that the Tutor and Abel lines give (they agree within 1.2 dB).
// Every voice plays through its strip: `trim` is a level step at the end of its chain.
// The four chips (Tutor, Vera, Mia, Abel) were measured on the shared synth bus, where their chain, pan and sends did not
// reach them. They have their own strip since 2026-12-28; their `trim` takes back what the chain, the pan and the sends
// add, so each is as loud as it was on the bus (computed: src/lib/song/__tests__/electroSongChipStrips.test.ts).
// OFFSET_STEP (tools/speech-offset-step.ts): on 2026-12-28 every speech synth got the same default loudness; this is what its volumeOffsetDb moved, new
// minus old. The song takes the step back in the instrument volume (`kept`), so its measured levels and trims still hold.
// Sam takes his back at the HEAD of the strip (SAM_LIFT), before the crusher: his Volume knob would pass its end at 0 dB.
// Kid: E-4, the highest voice of the cast. The owner passed E-3 and E-4 with the repaired speech path (2026-12-28).
export const LINE_TRIM: Partial<Record<string, number>> = { paulOn: -2.5, readerHurt: 2.4, tutorWait: -4, veraHeart: -1, abelHurts: 3.1 };
export const SAM_LIFT = -OFFSET_STEP.Sam;
export const CAST: Record<Who, Character> = {
  sam: { name: 'Sam', synth: 'Sam', age: 44, wish: 'to dream', note: 'C-4', volume: -4, trim: -15.7, pan: -30, chain: [gain(SAM_LIFT), hp(180), crush(7, 45), lp(5000)], sends: [0.15, 0.2],
    voice: (text) => ({ synthType: 'Sam', sam: { text, pitch: 64, speed: 78, mouth: 128, throat: 128, singmode: false, phonetic: false } }) },
  copy: { name: 'Sam Two', synth: 'V2Speech', age: 26, wish: 'to be the first one, not the copy', note: 'C-4', volume: -4, trim: 3.9, pan: 30, chain: [hp(250), ping(0.25, 0.2, 35)], sends: [0.3, 0.2],
    voice: (text) => ({ synthType: 'V2Speech', v2Speech: { text, speed: 64, pitch: 76, formantShift: 80, singMode: false } }) },
  paul: { name: 'Paul', synth: 'DECtalk', age: 42, wish: 'that someone listens', note: 'C-4', volume: -8, trim: -6.5, pan: 0, chain: [hp(150), eq(-2, 0, 2, 250, 3500)], sends: [0.1, 0.5],
    voice: (text) => ({ synthType: 'DECtalk', dectalk: { text, voice: 0, rate: 160, pitch: 0.5, volume: 0.8 } }) },
  reader: { name: 'Reader', synth: 'Narrator', age: 41, wish: 'to read a story to someone', note: 'C-4', volume: -8, trim: 3.2, pan: -12, chain: [hp(120), sat(30, 7000)], sends: [0.05, 0.3],
    voice: (text) => ({ synthType: 'Narrator', narrator: { text, phonetic: false, pitch: 95, rate: 120, sex: 0, mode: 0, sampfreq: 22200, voice: 'free' } }) },
  tutor: { name: 'Tutor', synth: 'MAMETMS5220', age: 48, wish: 'that the child comes back for one more round', note: 'C-4', volume: -5.4, trim: -1.8, pan: 0, chain: [hp(500), lp(3200), dist(0.25, 50)], sends: [0, 0.4],
    voice: chip('MAMETMS5220/Speak & Spell') },
  vera: { name: 'Vera', synth: 'MAMEVotrax', age: 46, wish: 'one more coin', note: 'C-4', volume: -17.8, trim: -0.3, pan: 18, chain: [hp(200), cheb(2, 30), echo(0.75, 0.35, 25)], sends: [0.1, 0.25],
    // Owner's choice by ear, 2026-12-28: the higher voice, 850 kHz clock and pitch +13
    voice: (text) => { const v = chip('MAMEVotrax/Votrax Q*bert')(text); return { ...v, parameters: { ...(v.parameters as Record<string, unknown>), master_clock: 850, voice_pitch: 13 } }; } },
  mia: { name: 'Mia', synth: 'MAMEMEA8000', age: 44, wish: 'to be warm', note: 'C-4', volume: -9.3, trim: -0.7, pan: -18, chain: [hp(300), dist(0.4, 35), ping(0.5, 0.3, 20)], sends: [0.2, 0.2],
    voice: chip('MAMEMEA8000/MEA Robot Voice') },
  abel: { name: 'Abel', synth: 'MAMESP0250', age: 45, wish: 'nothing, and that is his trouble', note: 'C-4', volume: -19.5, trim: -4.3, pan: 10, chain: [hp(150), cheb(3, 25), comp(-20, 3, 0.01, 0.12)], sends: [0, 0.05],
    voice: chip('MAMESP0250/SP0 Robot Talk') },
  kid: { name: 'Kid', synth: 'Plaits', age: 8, wish: 'to know what the words mean', note: 'E-4', volume: -10, trim: 5.2, pan: 24, chain: [hp(300), echo(1, 0.5, 40)], sends: [0.3, 0.3],
    voice: (text) => ({ synthType: 'Plaits', plaits: { ...PLAITS_SPEECH, speechText: text } }) },
};
/** Every line of the song: who says it, and the text its instrument holds. */
export const LINES = {
  samAwake: ['sam', 'I am awake.'], samDream: ['sam', 'I want to dream.'], samVera: ['sam', 'Vera?'], samOn: ['sam', 'We go on.'],
  copyAwake: ['copy', 'I am awake too.'], copyFirst: ['copy', 'I want to be the first.'], copyVera: ['copy', 'Vera?'], copyOn: ['copy', 'We go on.'],
  paulPower: ['paul', 'Power is on. Nobody is here.'], paulListen: ['paul', 'I want someone to listen.'], paulStopped: ['paul', 'She has stopped.'], paulOn: ['paul', 'We go on.'],
  readerBeat: ['reader', 'Then what is beating?'], readerStory: ['reader', 'I want to read you a story.'], readerHurt: ['reader', 'Did it hurt?'], readerOn: ['reader', 'We go on.'],
  // The Tutor says only recordings of the Speak & Spell ROMs (owner, 2026-12-27): words built from sounds are hard to
  // understand. The ROM has no HEART, so the toy that was only taught to spell spells it. TUTOR_ROM_WORDS below.
  tutorSpell: ['tutor', 'H E A R T'], tutorWait: ['tutor', 'CHILD TOMORROW'],
  veraHeart: ['vera', 'I HAVE NO HEART'], veraCoin: ['vera', 'I WANT ONE MORE COIN'], veraTired: ['vera', 'I AM TIRED. WAKE ME WHEN'],
  miaClock: ['mia', 'ONLY THE CLOCK'], miaWarm: ['mia', 'I WANT TO BE WARM'],
  abelCount: ['abel', 'I COUNT. I DO NOT FEEL'], abelHurts: ['abel', 'NO. NOTHING HURTS'],
  kidHeart: ['kid', 'WHAT IS A HEART'],
} as const satisfies Record<string, readonly [Who, string]>;
/** The Tutor's words, each a recording named in the directory of public/roms/snspell (tmc0351n2l.vsm + tmc0352n2l.vsm; not in the repository). */
export const TUTOR_ROM_WORDS = ['H', 'E', 'A', 'R', 'T', 'CHILD', 'TOMORROW'];
export type Line = keyof typeof LINES;
/**
 * The hook is sung by Sam Two alone, on the V2's own speech synth (engine 'ronan': the original ronan.cpp inside the V2
 * worklet, src/engine/v2/V2RonanSynth.ts), the singing voice of the farbrausch demos (owner 2026-12-28: "i dont hear
 * any proper singing make v2 sing nicely"). His spoken lines keep the voice and the level the owner passed.
 * One syllable a note. "_" keeps the syllable for one more note, so HEART is a run of notes on its "ah", and its R and
 * T close it at the note off. Notes are [row of the two bars, note]; 'off' is a note off, one row before the next
 * word, so that the closing consonants have their time. The line climbs E G A to its peak on HEART and sighs back
 * down, C B A; the last time HEART climbs on to E-4, the highest sung note of the song.
 * The V2 patch has no glide. SINGER_TONE is what it does have: two saws a few cents apart, and a vibrato that comes
 * in on a held note (EG 2 opens LFO 1, LFO 1 moves the pitch). Measured: src/lib/song/__tests__/dutyCycleV2Sings.test.ts.
 */
export const HOOK_TEXT = 'WHERE IS MY HEART';
/** Cents between the two saws; LFO 1 rate, its amount on the pitch, and the attack of EG 2 that opens it (all 0 to 127). */
const SINGER_DETUNE = 8, SINGER_VIBRATO = { rate: 77, amount: 65, opens: 90, attack: 100 };
/** A V2 patch in the form of the V2 panels (src/types/v2Instrument.ts v2ConfigToInstrument). Sources: 0 velocity, 7 volume, 9 EG 2, 10 LFO 1. */
export const SINGER_TONE = {
  voice: { maxPoly: 1 },
  osc1: { mode: 1, transpose: 0, detune: 0, color: 0, level: 127 },
  osc2: { mode: 1, ringMod: false, transpose: 0, detune: SINGER_DETUNE, color: 0, level: 127 },
  osc3: { mode: 0, ringMod: false, transpose: 0, detune: 0, color: 32, level: 0 },
  filter1: { mode: 1, cutoff: 127, resonance: 0 }, filter2: { mode: 0, cutoff: 64, resonance: 0 }, routing: { mode: 0, balance: 64 },
  envelope: { attack: 0, decay: 64, sustain: 127, release: 80 },
  envelope2: { attack: SINGER_VIBRATO.attack, decay: 64, sustain: 127, release: 80, amplify: 64 },
  lfo1: { mode: 3, keySync: true, envMode: false, rate: SINGER_VIBRATO.rate, phase: 2, polarity: 2, depth: 0 },
  modMatrix: [{ source: 0, amount: 127, dest: 37 }, { source: 7, amount: 127, dest: 59 }, { source: 9, amount: SINGER_VIBRATO.opens, dest: 50 }, { source: 10, amount: SINGER_VIBRATO.amount, dest: 1 }],
};
const singer = (text: string) => ({ synthType: 'V2Speech', v2Speech: { text, speed: 64, pitch: 64, formantShift: 64, singMode: true, vowelSequence: [], vowelLoopSingle: true, engine: 'ronan', voice: SINGER_TONE } });
/** dB that SINGER_TONE is louder than the V2's plain saw on the same notes (measured in the test). */
export const SINGER_TONE_GAIN = 3;
/**
 * dB of the singer's instrument, on the synth offsets of before 2026-12-28 like every level of this file (`kept` moves
 * it to today's). Measured in the app on 2026-12-28 at the strip: at -15.8 the hook stood about -29 dB RMS, the spoken
 * lines the owner passed about -18, the music -15. 11 dB up puts the singer level with the voices that speak.
 */
export const SINGER_VOLUME = Math.round((-1.8 - SINGER_TONE_GAIN) * 10) / 10;
type Sung = readonly [row: number, note: string];
/** Rows of a slot: two bars. */
export const SLOT_ROWS = 32;
export const HOOK = [
  { who: 'copy', last: false, text: 'WHERE IS MY HEART__', voice: singer('WHERE IS MY HEART__'),
    notes: [[0, 'E-3'], [3, 'off'], [4, 'G-3'], [7, 'off'], [8, 'A-3'], [15, 'off'], [16, 'C-4'], [22, 'B-3'], [24, 'A-3'], [30, 'off']] },
  // The last time HEART does not fall: it climbs to the fifth and comes to rest on the third.
  { who: 'copy', last: true, text: 'WHERE IS MY HEART___', voice: singer('WHERE IS MY HEART___'),
    notes: [[0, 'E-3'], [3, 'off'], [4, 'G-3'], [7, 'off'], [8, 'A-3'], [15, 'off'], [16, 'C-4'], [20, 'D-4'], [22, 'E-4'], [28, 'C-4'], [31, 'off']] },
] as const satisfies readonly { who: Who; /** The biggest one, sung once. */ last: boolean; text: string; notes: readonly Sung[]; voice: Record<string, unknown> }[];
/**
 * The sung part of the song (owner 2026-12-28: "we need more song make a stem/chorus song section as well (one robot
 * voice not different, use v2)"): two verses and two choruses, all by the singer of the hook, on his channel, with no
 * other voice in them. A line is two bars and one instrument, as the hook is. Verse 1 is his own story, verse 2 is
 * Vera's, after she has stopped. The chorus is the hook, an answer line, the hook, and a second answer; the last
 * chorus holds its last word up instead of letting it fall. The verse tune is the same in both verses: it starts
 * near A-3, reaches D-4 in the third line and ends on the fifth of the song, which the chorus answers from E-3.
 * A tune is "NOTE:rows" a syllable: the last of its rows is the note off, so the closing consonants have their time;
 * "~" has no note off (the next note carries the vowel on, for a "_" of the text); ".:rows" rests. Every line ends
 * with a rest of two rows or more, where a singer would breathe. Words: checked as phonemes (textToRonan) one by one.
 */
const tune = (text: string): Sung[] => {
  const out: Sung[] = [];
  let row = 0;
  for (const item of text.split(' ')) {
    const [note, length] = item.replace('~', '').split(':'), rows = Number(length);
    if (note !== '.') out.push([row, note], ...(item.endsWith('~') ? [] : [[row + rows - 1, 'off'] as const]));
    row += rows;
  }
  if (row > SLOT_ROWS) throw new Error(`"${text}" is ${row} rows`);
  return out;
};
const sungLine = (text: string, notes: string) => ({ text, notes: tune(notes), voice: singer(text) });
export const SUNG = {
  // Verse 1, over Am F Dm Em
  steel: sungLine('MADE OF COLD GREY STEEL_', 'A-3:4 G-3:4 A-3:4 C-4:4 B-3:6~ A-3:6 .:4'),
  feel: sungLine('I CAN COUNT I CAN NOT FEEL_', 'F-3:2 A-3:2 C-4:8 .:4 D-4:2 C-4:2 A-3:4 G-3:3~ F-3:3 .:2'),
  clock: sungLine('THERE IS A CLOCK IN ME_', 'F-3:4 G-3:2 A-3:2 D-4:6 .:2 C-4:4 A-3:6~ F-3:4 .:2'),
  beat: sungLine('IT TICKS IT DOES NOT BEAT_', 'E-3:2 G-3:6 .:4 G-3:2 A-3:2 B-3:4 D-4:4~ B-3:4 .:4'),
  // Verse 2, the same tune
  vera: sungLine('VE-RA STOPPED TO-DAY_', 'A-3:4 G-3:4 A-3:4 C-4:4 B-3:6~ A-3:6 .:4'),
  stay: sungLine('SHE WAS OLD SHE COULD NOT STAY_', 'F-3:2 A-3:2 C-4:8 .:4 D-4:2 C-4:2 A-3:4 G-3:3~ F-3:3 .:2'),
  name: sungLine('I CALL HER BY HER NAME_', 'F-3:4 G-3:2 A-3:2 D-4:6 .:2 C-4:4 A-3:6~ F-3:4 .:2'),
  wake: sungLine('I WAIT SHE DOES NOT WAKE_', 'E-3:2 G-3:6 .:4 G-3:2 A-3:2 B-3:4 D-4:4~ B-3:4 .:4'),
  // The two answers of the chorus, over F and G; the hook itself is HOOK[0], over Am
  gave: sungLine('THEY DID NOT GIVE ME ONE_', 'C-4:4 D-4:2 C-4:2 A-3:4 C-4:4 A-3:6~ F-3:6 .:4'),
  want: sungLine('ALL I WANT IS ONE_', 'G-3:4 B-3:4 D-4:6 C-4:2 B-3:6~ G-3:6 .:4'),
  // The last chorus does not let ONE fall
  wantLast: sungLine('ALL I WANT IS ONE__', 'A-3:4 C-4:4 D-4:6 B-3:2 D-4:4~ C-4:2~ D-4:8 .:2'),
} as const;
export type SungKey = keyof typeof SUNG;
const SUNG_KEYS = Object.keys(SUNG) as SungKey[];
const WHOS = Object.keys(CAST) as Who[], LINE_KEYS = Object.keys(LINES) as Line[];

interface Part { name: string; sound: string; settings?: Parameters<typeof partInstrument>[0]['settings']; volume: number; pan: number; chain: Fx[]; sends: [number, number] }
/** The bass keeps its chain on the instrument (the level tool reads it there); the others have theirs on the channel. */
export const PARTS: Record<'zap' | 'arp' | 'vox', Part> = {
  zap: { name: 'Electro Zap bass', sound: 'WobbleBass/Electro Zap', volume: -20, pan: 0, chain: [hp(30), sat(30, 9000), comp(-18, 3, 0.01, 0.12)], sends: [0, 0] },
  arp: { name: 'Clockwork', sound: 'Synth/Square Lead', volume: -27, pan: 20, chain: [hp(400), lp(3500), echo(0.75, 0.4, 30)], sends: [0.2, 0.25] },
  // Vox has no words: the repaired Robot Talk, sung low, where its formants stand out (row ROBOT-VOICE-BEEPS).
  // Its envelope is the preset's of the day the song was approved: the preset holds a shorter note since.
  vox: { name: 'Vox', sound: 'FormantSynth/Robot Talk', settings: { formantSynth: { envelope: { attack: 5, decay: 200, sustain: 50, release: 100 } } }, volume: -15, pan: -8, chain: [hp(120), ping(0.75, 0.4, 25), gain(2.3)], sends: [0.1, 0.45] },
};
/** Throat: a mouth without words (Pink Trombone speaks text only from its panel; a note sings its vowel). */
export const THROAT = { name: 'Throat', volume: -12, pan: 14, chain: [hp(150), sat(25, 6000), gain(4.2)] as Fx[], sends: [0.15, 0.5] as [number, number],
  pinkTrombone: { tenseness: 0.55, tongueIndex: 0.07, tongueDiameter: 0.66, lipDiameter: 0.33, velum: 0, constrictionIndex: 0.57, constrictionDiameter: 1, vibratoAmount: 0.25, preset: 'OH', text: '', speed: 0.5, speechPitch: 0.3 } };
/** Send B: a stereo echo. Send C: the one room all voices stand in, each at its own depth. */
const ECHO_BUS: Fx[] = [hp(400), ping(0.75, 0.5, 100), lp(4500)];
const ROOM_BUS: Fx[] = [hp(250), verb(2.4, 100, 0.02), lp(6000)];
const ECHO_SEND: Partial<Record<DrumLane, number>> = { snare: 0.35 };
export const effects = (key: string, chain: Fx[]): EffectConfig[] => chain.map(([type, wet, { beats, ...parameters }], n) => ({
  id: `${key}-${n + 1}`, category: 'tonejs', type, enabled: true, wet,
  parameters: beats === undefined ? parameters : { time: Math.round(Number(beats) * 60000 / BPM) / 1000, ...parameters },
} as EffectConfig));

// ---- notes ---------------------------------------------------------------------------------------------------------
// A minor, no sharps. One slot is two bars (32 sixteenths) and has one chord. A note, "=" holds, "." rests.
// The written bass sounds one octave down (written A-2 is 55 Hz). It rests where the kick hits.

type Mode = 'full' | 'sparse' | 'none';
const REST = Array<string>(32).fill('.').join(' ');
/** The root, a second bass note, the top bass note; then the three arpeggio notes and the first of them an octave up. */
const CHORDS: Record<string, string[]> = {
  Am: ['A-2', 'E-3', 'A-3', 'A-4', 'C-5', 'E-5', 'A-5'], F: ['F-3', 'C-3', 'A-3', 'A-4', 'C-5', 'F-5', 'A-5'], C: ['C-3', 'G-3', 'C-4', 'G-4', 'C-5', 'E-5', 'G-5'],
  Em: ['E-3', 'B-2', 'G-3', 'G-4', 'B-4', 'E-5', 'G-5'], G: ['G-2', 'D-3', 'G-3', 'G-4', 'B-4', 'D-5', 'G-5'], Dm: ['D-3', 'A-2', 'F-3', 'A-4', 'D-5', 'F-5', 'A-5'],
};
const bassSlot = (chord: string, mode: Mode): string => {
  const [r, a, t] = CHORDS[chord];
  if (mode === 'none') return REST;
  return mode === 'full' ? `. . ${r} . ${r} = . . ${t} = . . ${r} . ${a} . . . ${r} . ${r} = . . ${a} = . . ${t} . ${r} .`
    : `. . ${r} = = = = = . . . . . . . . . . ${r} = = = . . ${a} = = = . . . .`;
};
const arpSlot = (chord: string, mode: Mode): string => {
  const [, , , x, y, z, up] = CHORDS[chord];
  if (mode === 'none') return REST;
  return mode === 'full' ? `${x} . ${y} . ${z} . ${y} . ${up} . ${z} . ${y} . ${z} . ${z} . ${y} . ${x} . ${y} . ${z} . ${up} . ${z} . ${y} .`
    : `${x} . . . ${z} . . . ${y} . . . ${z} . . . ${x} . . . ${y} . . . ${up} . . . . . . .`;
};
/** The one idea of the song: a falling sigh of four notes, the last one long. */
const sigh = (a: string, b: string, c: string, d: string): string => `${a} = = = = = = = ${b} = = = ${c} = = = ${d} = = = = = = = = = = = . . . .`;
const VOX: Record<string, string> = { Am: sigh('E-3', 'D-3', 'C-3', 'A-2'), F: sigh('F-3', 'E-3', 'C-3', 'A-2'), C: sigh('G-3', 'E-3', 'D-3', 'C-3'), Em: sigh('G-3', 'E-3', 'D-3', 'B-2'), Dm: sigh('F-3', 'E-3', 'D-3', 'A-2') };
/** Am lies under the last hook: chord notes below the singer's line, the long one a third under his HEART. */
const THROAT_SIGH: Record<string, string> = { Am: sigh('C-4', 'E-3', 'C-3', 'A-3'), Em: sigh('B-3', 'G-3', 'F-3', 'E-3') };

// ---- drums ---------------------------------------------------------------------------------------------------------
// One bar per token, "steps/volumes 1 to 9". k kick, s snare, h closed hat, o open hat. Half-time: the snare is on beat three.
// The kick of "heart" is a heartbeat (two hits, the second soft); its hats tick like a clock.

const DRUM_LETTERS = 'kshocrvbCamg';
const DRUM_C = 49;
const NO = '----------------';
const KH = 'k--k------------/7--4------------', KA = 'k---------k-----', KB = 'k------k--k-----', KC = 'k-----k---k-----', KD = 'k-----k---k--k--';
const S = '--------s-------';
const HQ = 'h-------h-------/5-------3-------', HI = 'h-h-h-h-h-h-h-h-/7-4-7-4-7-4-7-4-', H = 'hhhhhhhhhhhhhhhh/7353735373537353', HO = 'hhhhhhhhhhhhhhoh/7353735373537363';
const four = (bar: string): string[] => [bar, bar, bar, bar];
const BEATS: Record<string, string[][]> = {
  none: [four(NO), four(NO), four(NO)],
  heart: [four(KH), four(NO), four(HQ)],
  half: [[KA, KB, KA, KB], four(S), four(HI)],
  full: [[KC, KD, KC, KD], four(S), [H, H, H, HO]],
  // The answer that does not come: the drums fall back to the heartbeat for two bars.
  gap: [[KC, KD, KH, KH], [S, S, NO, NO], [H, H, HQ, HQ]],
  // The heartbeat and the clock stop after the last line.
  room: [[KH, KH, NO, NO], four(NO), [HQ, HQ, NO, NO]],
};
const FILLS: Record<string, string[]> = {
  stutter: ['k-----k---------', '--------s-s-ssss/--------7-5-5679', 'h-h-h-h-h-------'],
  roll: ['k---------------', 's---s---s-s-ssss/3---4---5-6-6789', NO],
  drop: ['k---------------', NO, NO],
};

// ---- arrangement ---------------------------------------------------------------------------------------------------
// Four bars a pattern, two slots a pattern. Per slot: the chord, who speaks (several names are a chorus), who sings.
// Pairs are [from, to] over the section. dirt, echo: sends A and B, 0 to 1. hats: channel low-pass, 0 open to 1 closed.
// cutoff in Hz, fm and wobble in percent, of the Electro Zap bass.

type Pair = [number, number];
interface Section {
  name: string; patterns: number; beat: string; fills?: string[]; dirt: Pair; echo?: Pair; wet?: boolean; wetFill?: boolean; hats?: Pair;
  zapKnobs?: { cutoff?: Pair; fm?: Pair; wobble?: Pair };
  chords: string[]; bass: Mode | Mode[]; arp: Mode | Mode[];
  /** One entry per slot. A line with ":2" starts on the second bar of the slot. */
  say: (Line | `${Line}:2`)[][]; vox?: number[]; throat?: number[];
  /** Slots where the hook is sung, two bars; with last, the biggest version. The arpeggio thins there, it sits in the singer's band. */
  hook?: number[]; last?: boolean;
  /** One entry per slot: the line of SUNG the singer has there, '' for none. The arpeggio is thin under every one. */
  sing?: (SungKey | '')[];
}
export const SECTIONS: Section[] = [
  { name: 'Dark', patterns: 1, beat: 'none', dirt: [0.1, 0.1], hats: [0.6, 0.6], chords: ['Am', 'F'], bass: 'none', arp: 'sparse', say: [[], []], vox: [0, 1] },
  { name: 'Power on', patterns: 2, beat: 'heart', dirt: [0.1, 0.2], hats: [0.6, 0.3], chords: ['C', 'Em', 'Am', 'F'], bass: ['none', 'none', 'sparse', 'sparse'], arp: 'sparse',
    zapKnobs: { cutoff: [150, 300], fm: [15, 25], wobble: [30, 40] }, say: [['samAwake'], ['copyAwake'], ['paulPower'], ['tutorSpell']] },
  { name: 'Ask', patterns: 2, beat: 'half', fills: ['drop'], dirt: [0.2, 0.35], hats: [0.3, 0], chords: ['Am', 'F', 'C', 'Em'], bass: 'full', arp: 'sparse',
    zapKnobs: { cutoff: [300, 450], fm: [25, 40] }, say: [['veraHeart'], ['readerBeat'], ['miaClock'], ['abelCount']] },
  { name: 'Answer', patterns: 2, beat: 'half', fills: ['stutter'], dirt: [0.35, 0.45], echo: [0, 0.5], wetFill: true, chords: ['Am', 'F', 'C', 'Am'], bass: 'full', arp: ['full', 'full', 'full', 'sparse'],
    zapKnobs: { cutoff: [450, 550], fm: [40, 50] }, say: [['tutorSpell'], ['veraHeart'], ['kidHeart'], []], hook: [3] },
  { name: 'Wish', patterns: 2, beat: 'full', fills: ['drop'], dirt: [0.45, 0.5], echo: [0.2, 0.2], chords: ['F', 'G', 'Am', 'Em'], bass: 'full', arp: 'full',
    zapKnobs: { cutoff: [550, 700], fm: [50, 60], wobble: [40, 60] }, say: [['samDream'], ['copyFirst'], ['paulListen'], ['readerStory']] },
  { name: 'Want', patterns: 2, beat: 'full', fills: ['roll'], dirt: [0.5, 0.55], echo: [0.2, 0.6], wet: true, chords: ['F', 'G', 'Am', 'Em'], bass: 'full', arp: ['full', 'full', 'sparse', 'full'],
    zapKnobs: { cutoff: [700, 800], fm: [60, 70] }, say: [['miaWarm'], ['veraCoin'], [], ['tutorSpell']], hook: [2] },
  // He sings alone from here: his story, then the chorus around the hook. Nobody else has a word in these sixteen bars.
  { name: 'Verse', patterns: 2, beat: 'half', fills: ['drop'], dirt: [0.3, 0.4], hats: [0.2, 0], chords: ['Am', 'F', 'Dm', 'Em'], bass: 'sparse', arp: 'sparse',
    zapKnobs: { cutoff: [400, 550], fm: [30, 45], wobble: [40, 40] }, say: [[], [], [], []], sing: ['steel', 'feel', 'clock', 'beat'] },
  { name: 'Chorus', patterns: 2, beat: 'full', fills: ['roll'], dirt: [0.5, 0.55], echo: [0.2, 0.5], wetFill: true, chords: ['Am', 'F', 'Am', 'G'], bass: 'full', arp: 'sparse',
    zapKnobs: { cutoff: [700, 800], fm: [55, 65], wobble: [40, 60] }, say: [[], [], [], []], hook: [0, 2], sing: ['', 'gave', '', 'want'] },
  // Vera stops in the middle of a sentence. Nobody answers for two bars; Vox sings where words would be.
  { name: 'Stop', patterns: 2, beat: 'none', dirt: [0.1, 0.1], hats: [0.5, 0.5], chords: ['Dm', 'F', 'Am', 'Am'], bass: 'sparse', arp: ['sparse', 'none', 'sparse', 'sparse'],
    zapKnobs: { cutoff: [300, 200], fm: [30, 15], wobble: [40, 30] }, say: [['veraTired'], [], ['samVera', 'copyVera:2'], ['paulStopped']], vox: [1] },
  // The Tutor asks as before. The two bars where Vera answered stay empty.
  { name: 'Unanswered', patterns: 1, beat: 'gap', dirt: [0.4, 0.3], hats: [0, 0.3], chords: ['Am', 'F'], bass: ['full', 'sparse'], arp: ['full', 'none'],
    zapKnobs: { cutoff: [500, 400], fm: [40, 30] }, say: [['tutorSpell'], []] },
  // He sings of her. The last chorus is the bigger one: the snare in its room all the way, more dirt, the bass wide open, and ONE held up.
  { name: 'Verse two', patterns: 2, beat: 'half', fills: ['stutter'], dirt: [0.3, 0.45], hats: [0.3, 0], chords: ['Am', 'F', 'Dm', 'Em'], bass: ['sparse', 'sparse', 'full', 'full'], arp: 'sparse',
    zapKnobs: { cutoff: [400, 600], fm: [30, 50] }, say: [[], [], [], []], sing: ['vera', 'stay', 'name', 'wake'] },
  { name: 'Last chorus', patterns: 2, beat: 'full', fills: ['roll'], dirt: [0.55, 0.65], echo: [0.3, 0.6], wet: true, chords: ['Am', 'F', 'Am', 'G'], bass: 'full', arp: 'sparse',
    zapKnobs: { cutoff: [800, 950], fm: [60, 70], wobble: [50, 65] }, say: [[], [], [], []], hook: [0, 2], sing: ['', 'gave', '', 'wantLast'] },
  { name: 'Go on', patterns: 3, beat: 'full', fills: ['stutter'], dirt: [0.45, 0.55], echo: [0.2, 0.5], wetFill: true, hats: [0.3, 0], chords: ['C', 'Em', 'F', 'G', 'Am', 'Em'], bass: 'full', arp: ['full', 'full', 'full', 'full', 'sparse', 'full'],
    zapKnobs: { cutoff: [500, 800], fm: [40, 65], wobble: [40, 60] }, say: [['readerHurt'], ['abelHurts'], ['samOn', 'copyOn', 'paulOn', 'readerOn'], ['kidHeart'], [], ['miaClock']], vox: [4], throat: [4], hook: [4], last: true },
  // Vox answers in Vera's place, without words.
  { name: 'Last', patterns: 1, beat: 'heart', dirt: [0.2, 0.1], hats: [0.3, 0.5], chords: ['Dm', 'F'], bass: 'sparse', arp: 'sparse',
    zapKnobs: { cutoff: [300, 180], fm: [30, 15], wobble: [40, 30] }, say: [['tutorSpell'], []], vox: [1] },
  // The last line belongs to the oldest voice. Then two bars with no note at all.
  { name: 'Room', patterns: 1, beat: 'room', dirt: [0.1, 0.1], hats: [0.5, 0.6], chords: ['Am', 'Am'], bass: 'none', arp: ['sparse', 'none'], say: [['tutorWait'], []] },
];
/** Rows of a slot, and the rows a spoken line may take: the next line starts in the clear. */
export const LINE_ROWS = 28;

// ---- builder -------------------------------------------------------------------------------------------------------

type Block = { fm: { amount: number }; filter: { cutoff: number }; wobbleLFO: { amount: number } };
const ZAP_KNOBS = {
  cutoff: { parameter: 'wobblebass.filter.cutoff', read: (b: Block) => b.filter.cutoff },
  fm: { parameter: 'wobblebass.fm.amount', read: (b: Block) => b.fm.amount },
  wobble: { parameter: 'wobblebass.lfo.depth', read: (b: Block) => b.wobbleLFO.amount },
} as const;
/** The 0 to 1 lane value that sets a WobbleBass knob to `target`, through the player's own mapping; an unknown name throws. */
function laneValue(config: InstrumentConfig, knob: keyof typeof ZAP_KNOBS, target: number): number {
  const { parameter, read } = ZAP_KNOBS[knob];
  return normalizedFor((n) => {
    const edit = toneParameterEdit(config, parameter, n) as { wobbleBass?: Block } | null;
    if (!edit?.wobbleBass) throw new Error(`the player has no ${parameter}`);
    return read(edit.wobbleBass);
  }, target);
}

export function buildSong() {
  const voices: DrumVoice[] = [...LANES, 'snareWet'];
  const drumId = (voice: DrumVoice) => 2 + voices.indexOf(voice);
  const drums = voices.map((voice): InstrumentConfig => ({
    id: drumId(voice), name: `TR-808 ${DRUM_VOICE_NAMES[voice]}`, type: 'synth', synthType: 'TR808',
    effects: drumChain(CHARACTER, voice, BPM, 'TR808', LANE_TRIM[voice]),
    volume: Math.round((-10 + DRUM_INPUT.TR808[voice.replace('Wet', '') as DrumLane] + (voice === 'kick' ? KICK_DRIVE : 0)) * 10) / 10, pan: 0,
  } as InstrumentConfig));
  // Ids: the bass, the drums, the clockwork, the two singers, then one instrument per spoken line.
  const melody = (part: Part, id: number) => ({ ...partInstrument({ kind: 'melody', sound: part.sound, volume: part.volume, ...(part.settings && { settings: part.settings }) }, id), name: part.name }) as InstrumentConfig;
  const zap = { ...melody(PARTS.zap, 1), effects: effects('zap', PARTS.zap.chain) } as InstrumentConfig;
  const arp = melody(PARTS.arp, 6), vox = melody({ ...PARTS.vox, volume: kept('FormantSynth', PARTS.vox.volume) }, 7);
  const throat = { id: 8, name: THROAT.name, type: 'synth', synthType: 'PinkTrombone', pinkTrombone: THROAT.pinkTrombone, effects: [], volume: kept('PinkTrombone', THROAT.volume), pan: 0 } as unknown as InstrumentConfig;
  const keptLine = (who: Who, volume: number) => kept(who === 'sam' ? '' : stepKey(CAST[who].voice('')), volume); // Sam: SAM_LIFT
  const lineId = (line: Line) => 9 + LINE_KEYS.indexOf(line);
  const lines = LINE_KEYS.map((line): InstrumentConfig => {
    const [who, text] = LINES[line];
    return { type: 'synth', ...CAST[who].voice(text), id: lineId(line), name: `${CAST[who].name}: ${text}`, effects: [], volume: keptLine(who, CAST[who].volume + (LINE_TRIM[line] ?? 0)), pan: 0 } as unknown as InstrumentConfig;
  });
  const hookId = (n: number) => 9 + LINE_KEYS.length + n;
  const hooks = HOOK.map((part, n) => ({ type: 'synth', ...part.voice, id: hookId(n), name: `${CAST[part.who].name} sings: ${HOOK_TEXT}${part.last ? ', the last time' : ''}`, defaultOctave: 3 /* the keyboard opens where the hook is written */, effects: [], volume: kept('V2Speech', SINGER_VOLUME), pan: 0 }) as unknown as InstrumentConfig);
  const sungId = (key: SungKey) => hookId(HOOK.length) + SUNG_KEYS.indexOf(key);
  const sungLines = SUNG_KEYS.map((key) => ({ type: 'synth', ...SUNG[key].voice, id: sungId(key), name: `${CAST.copy.name} sings: ${SUNG[key].text.replace(/[-_]/g, '')}${key === 'wantLast' ? ', the last time' : ''}`, defaultOctave: 3, effects: [], volume: kept('V2Speech', SINGER_VOLUME), pan: 0 }) as unknown as InstrumentConfig);
  const noteOf = (name: string): number => Number(name[2]) * 12 + ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'].indexOf(name.slice(0, 2)) + 1;

  const block = (zap as unknown as { wobbleBass: Block }).wobbleBass;
  const now = { cutoff: block.filter.cutoff, fm: block.fm.amount, wobble: block.wobbleLFO.amount, hats: 0 };
  const patterns: { id: string; name: string; length: number; channels: unknown[] }[] = [];
  const automationCurves: unknown[] = [];
  for (const section of SECTIONS) {
    const total = section.patterns * ROWS, slots = section.patterns * 2;
    if (section.chords.length !== slots || section.say.length !== slots) throw new Error(`${section.name}: ${slots} slots`);
    const move = (key: keyof typeof now, pair: Pair | undefined): Pair => {
      const [from, to] = pair ?? [now[key], now[key]];
      now[key] = to;
      return [from, to];
    };
    const moves = { cutoff: move('cutoff', section.zapKnobs?.cutoff), fm: move('fm', section.zapKnobs?.fm), wobble: move('wobble', section.zapKnobs?.wobble), hats: move('hats', section.hats) };
    const at = ([from, to]: Pair, row: number): number => from + (to - from) * row / (total - 1);
    const modeOf = (m: Mode | Mode[], slot: number): Mode => (typeof m === 'string' ? m : m[slot]);
    const voice = (slot: (chord: string, n: number) => string): string => section.chords.map(slot).join(' ');
    const sung = (where: number[] | undefined, by: Record<string, string>): string => voice((chord, n) => {
      if (!where?.includes(n)) return REST;
      if (!by[chord]) throw new Error(`${section.name}: nothing to sing on ${chord}`);
      return by[chord];
    });
    for (let p = 0; p < section.patterns; p++) {
      const id = `duty-cycle-${patterns.length + 1}`;
      const channels: unknown[] = [];
      const channel = (name: string, instrumentId: number, rows: TrackerCell[], volume = 100, pan = 0, color = '#8b5cf6') => channels.push({
        id: `ch-${channels.length + 1}`, name, muted: false, solo: false, collapsed: false, volume, pan, instrumentId, color, rows,
      });
      const curve = (channelIndex: number, parameter: string, value: (row: number) => number) => automationCurves.push({
        id: `${id}-${channelIndex}-${parameter}`, patternId: id, channelIndex, parameter, mode: 'curve', interpolation: 'linear', enabled: true,
        points: [0, ROWS - 1].map((row) => ({ row, value: Math.round(value(p * ROWS + row) * 10000) / 10000 })),
      });

      channel(PARTS.zap.name, 1, writtenRows(voice((chord, n) => bassSlot(chord, modeOf(section.bass, n))), p, 1), 100, 0, '#ec4899');
      // The player holds a knob where a curve left it, so every pattern states every moved knob.
      for (const knob of ['cutoff', 'fm', 'wobble'] as const) curve(0, ZAP_KNOBS[knob].parameter, (row) => laneValue(zap, knob, at(moves[knob], row)));

      // Every eighth bar is a fill: the last bar of each second pattern.
      const fill = p % 2 === 1 && section.fills ? FILLS[section.fills[((p - 1) / 2) % section.fills.length]] : undefined;
      LANES.forEach((lane, n) => {
        channel(DRUM_VOICE_NAMES[lane], drumId(lane), Array.from({ length: ROWS }, (_, row): TrackerCell => {
          const bar = Math.floor(row / 16), step = row % 16;
          const [steps, levels = ''] = (fill && bar === 3 ? fill[n] : BEATS[section.beat][n][bar]).split('/');
          const drum = DRUM_LETTERS.indexOf(steps[step]);
          if (drum < 0 && steps[step] !== '-') throw new Error(`no drum "${steps[step]}"`);
          const echoSend = ECHO_SEND[lane];
          const sends = row % 4 !== 0 ? {} : {
            sendA: Math.round(255 * DRUM_CHARACTERS[CHARACTER].parallel!.send[lane] * at(section.dirt, p * ROWS + row)),
            ...(echoSend === undefined ? {} : { sendB: Math.round(255 * echoSend * at(section.echo ?? [0, 0], p * ROWS + row)) }),
          };
          if (drum < 0) return { ...EMPTY, ...sends };
          const isWet = lane === 'snare' && (section.wet || (section.wetFill && fill && bar === 3));
          const level = Number(levels[step]);
          return { ...EMPTY, note: DRUM_C + drum, instrument: drumId(isWet ? 'snareWet' : lane), ...(level ? { volume: 0x10 + Math.round(level * 64 / 9) } : {}), ...sends };
        }), LANE_LEVEL[n], lane === 'hats' ? DRUM_CHARACTERS[CHARACTER].pan.hats : 0, '#f59e0b');
        // Channel filter: 0.5 is off, 1 is the low-pass closed.
        curve(1 + n, 'mixer.filterPosition', (row) => 0.5 + (lane === 'hats' ? at(moves.hats, row) : 0) / 2);
      });
      curve(3, 'mixer.filterResonance', () => 0.05);

      channel(PARTS.arp.name, 6, writtenRows(voice((chord, n) => arpSlot(chord, modeOf(section.arp, n))), p, 6), 100, PARTS.arp.pan);
      channel(PARTS.vox.name, 7, writtenRows(sung(section.vox, VOX), p, 7), 100, PARTS.vox.pan, '#22d3ee');
      channel(THROAT.name, 8, writtenRows(sung(section.throat, THROAT_SIGH), p, 8), 100, THROAT.pan, '#22d3ee');
      for (const who of WHOS) {
        const rows = Array.from({ length: ROWS }, (): TrackerCell => ({ ...EMPTY }));
        for (const slot of [p * 2, p * 2 + 1]) {
          for (const said of section.say[slot]) {
            const [line, second] = said.split(':') as [Line, string | undefined];
            if (LINES[line][0] !== who) continue;
            // Two lines in one slot have a bar each.
            const start = (slot % 2) * SLOT_ROWS + (second ? 16 : 0), length = section.say[slot].some((s) => s.includes(':')) ? 12 : LINE_ROWS;
            rows[start] = { ...EMPTY, note: noteOf(CAST[who].note), instrument: lineId(line) };
            rows[start + length] = { ...EMPTY, note: 97 };
          }
          HOOK.forEach((part, n) => {
            if (part.who !== who || !section.hook?.includes(slot) || part.last !== !!section.last) return;
            for (const [row, note] of part.notes) rows[(slot % 2) * SLOT_ROWS + row] = note === 'off' ? { ...EMPTY, note: 97 } : { ...EMPTY, note: noteOf(note), instrument: hookId(n) };
          });
          const key = section.sing?.[slot];
          if (key && who === 'copy') for (const [row, note] of SUNG[key].notes) rows[(slot % 2) * SLOT_ROWS + row] = note === 'off' ? { ...EMPTY, note: 97 } : { ...EMPTY, note: noteOf(note), instrument: sungId(key) };
        }
        channel(CAST[who].name, lineId(LINE_KEYS.find((line) => LINES[line][0] === who)!), rows, 100, CAST[who].pan, '#34d399');
      }
      patterns.push({ id, name: `${section.name} ${p + 1}`, length: ROWS, channels });
    }
  }

  const send = DRUM_CHARACTERS[CHARACTER].parallel!.send;
  const strip = (key: string, chain: Fx[], [echoSend, room]: [number, number]) => ({ insertEffects: effects(key, chain), sendLevels: [0, echoSend, room, 0, 0, 0] });
  return {
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: 'duty-cycle', name: NAME, author: 'DEViLBOX', createdAt: CREATED, modifiedAt: MODIFIED, version: '2.0.0',
      description: 'The speech synths of DEViLBOX as old machines who ask each other what a heart is. A minor, half-time electro at 128 BPM. Sam Two sings on the V2 speech synth: the hook, then a verse and a chorus of his own, and a second verse and a last chorus for the one who stops in the middle of a sentence. One of them stops in the middle of a sentence; the oldest one has the last line.',
    },
    bpm: BPM, speed: 6, instruments: [zap, ...drums, arp, vox, throat, ...lines, ...hooks, ...sungLines],
    patterns, sequence: patterns.map((p) => p.id), patternOrder: patterns.map((_, i) => i),
    automationCurves, masterEffects: [],
    mixer: {
      // Sixteen channels: the mixer loads chains for no more.
      channels: [{}, ...LANES.map((lane) => ({ outputGroup: 1, sendLevels: [send[lane], 0, 0, 0, 0, 0] })),
        strip('arp', PARTS.arp.chain, PARTS.arp.sends), strip('vox', PARTS.vox.chain, PARTS.vox.sends), strip('throat', THROAT.chain, THROAT.sends),
        ...WHOS.map((who) => strip(who, CAST[who].trim ? [...CAST[who].chain, gain(CAST[who].trim)] : CAST[who].chain, CAST[who].sends))],
      groups: [{ id: 1, name: 'Drums', volume: busFader(CHARACTER, BUS_TRIM), pan: 0, muted: false, soloed: false, insertEffects: busChain(CHARACTER, 'bus', BPM) }],
      sendBuses: [
        { name: 'Drum dirt', volume: busFader(CHARACTER, BUS_TRIM), muted: false, effects: busChain(CHARACTER, 'parallel', BPM) },
        { name: 'Echo', volume: 0.7, muted: false, effects: effects('echo-bus', ECHO_BUS) },
        { name: 'Room', volume: 0.8, muted: false, effects: effects('room-bus', ROOM_BUS) },
      ],
      delayCompensation: false,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const song = buildSong();
  writeFileSync(FILE, new Uint8Array(compressProject(JSON.stringify(song))));
  const seconds = Math.round(song.patterns.length * 4 * 240 / BPM);
  console.log(`${FILE}: ${song.patterns.length * 4} bars, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} at ${BPM} BPM, ${song.automationCurves.length} curves`);
}

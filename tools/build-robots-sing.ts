/**
 * Builds "Robots Sing" (public/data/songs/devilbox/Robots Sing.dbx): the proof that the speech synths sing (owner,
 * 2026-12-28: "i still see no robots singing only talking"). One synth after the other sings the first line of
 * "Daisy Bell" (Harry Dacre, 1892, public domain; the first song a computer sang), alone over a very quiet pad.
 * Run: npx tsx --tsconfig tsconfig.app.json tools/build-robots-sing.ts
 * Per synth two patterns: "vowels" (the vowel sequence, one new vowel a note, each held for its whole note, the long
 * notes two seconds) and "words" (sing mode with One Syllable a Note: the ten syllables of the text on the ten notes, at
 * half the note lengths; every note ends one row before the next one, so that the closing consonants have their time).
 * Pink Trombone and FormantSynth have no vowel sequence and no words pattern: there every vowel is an instrument.
 * Left out: S14001A, HC55516 and VLM5030 (their speech ROMs are not shipped), Narrator (it cannot follow notes).
 * Measured from the rendered sound in src/lib/song/__tests__/robotsSing.test.ts; table: the report of 2026-12-28.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compressProject } from '../src/lib/projectCompression';
import { APP_VERSION } from '../src/constants/version';
import type { InstrumentConfig } from '../src/types/instrument';
import type { TrackerCell } from '../src/types/tracker';
import { CAST, EMPTY, THROAT, effects, lp, type Who } from './build-electro-song';
import { kept, stepKey } from './speech-offset-step';
import { partInstrument } from './303-demo-parts';

export const NAME = 'Robots Sing';
export const BPM = 90;
export const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public/data/songs/devilbox', `${NAME}.dbx`);
/** Rows of the vowel pattern; the words pattern has half the note lengths. A row is a sixteenth: 12 rows are 2 s. */
export const VOWEL_ROWS = 96, WORD_ROWS = 64;
/** [MIDI note, rows]: "Dai-sy, Dai-sy, give me your an-swer, do", in C, G-2 to G-3: inside the Speak & Spell chip's G#1 to G3. */
export const MELODY: [number, number][] = [[55, 12], [52, 12], [48, 12], [43, 12], [45, 4], [47, 4], [48, 4], [45, 8], [48, 4], [43, 16]];
/** One vowel a note, no two neighbours alike on any chip (the SP0250 has one filter set for IH and EH, one for AE, AA and AH). */
export const VOWELS = ['AE', 'IY', 'AA', 'IH', 'AO', 'EH', 'IY', 'AA', 'AO', 'UH'];
const THROAT_VOWELS = ['AE', 'EE', 'AH', 'EE', 'OH', 'ER', 'EE', 'AH', 'OH', 'OO'];
const FORMANT_VOWELS = ['A', 'I', 'A', 'E', 'O', 'E', 'I', 'A', 'O', 'U'];
/** Robot Talk as it was when the owner heard this song: the preset's own envelope has changed since, the song keeps its sound. */
const ROBOT_TALK_ENVELOPE = { attack: 5, decay: 200, sustain: 50, release: 100 };
export const TEXT = 'DAISY DAISY GIVE ME YOUR ANSWER DO';
/** The pad's root for each bar of twelve rows, an octave under the voice. */
const PAD_ROOTS = [36, 36, 36, 36, 29, 29, 36, 36];
const PAD = { name: 'Pad', sound: 'Synth/Square Lead', volume: -34 };
/** The mouth shapes of PINK_TROMBONE_PRESETS, copied so the builder does not load the synth; the test holds them equal. */
const MOUTHS: Record<string, Record<string, number>> = {
  AH: { tongueIndex: 0.21, tongueDiameter: 0.52, lipDiameter: 0.6, velum: 0, constrictionDiameter: 1, tenseness: 0.6 },
  EE: { tongueIndex: 0.71, tongueDiameter: 0.1, lipDiameter: 0.47, velum: 0, constrictionDiameter: 1, tenseness: 0.7 },
  OH: { tongueIndex: 0.07, tongueDiameter: 0.66, lipDiameter: 0.33, velum: 0, constrictionDiameter: 1, tenseness: 0.6 },
  OO: { tongueIndex: 0.07, tongueDiameter: 0.1, lipDiameter: 0.2, velum: 0, constrictionDiameter: 1, tenseness: 0.6 },
  AE: { tongueIndex: 0.36, tongueDiameter: 0.79, lipDiameter: 0.67, velum: 0, constrictionDiameter: 1, tenseness: 0.7 },
  ER: { tongueIndex: 0.29, tongueDiameter: 0.38, lipDiameter: 0.4, velum: 0, constrictionDiameter: 1, tenseness: 0.5 },
};

type Sound = Record<string, unknown>;
/** A voice of the electro song's cast with one of its blocks changed. */
const voice = (who: Who, block: string, over: Sound): Sound => {
  const base = CAST[who].voice(TEXT);
  return { ...base, [block]: { ...(base[block] as Sound), ...over } };
};
/** A speech chip in sing mode: with a vowel sequence, or with the words. */
const chip = (who: Who) => ({
  vowels: () => voice(who, 'parameters', { sing_mode: 1, vowelSequence: VOWELS.join(','), vowelLoopSingle: 1 }),
  words: voice(who, 'parameters', { sing_mode: 1, syllable_mode: 1 }),
});
/**
 * `transpose` in semitones puts the melody in the synth's range; `volume` in dB levels the vowel patterns (measured,
 * see the test) on the offsets from before 2026-12-28: `kept` moves them to the present ones. `vowels(n)` is the
 * instrument of note n; `label(n)` names it when every vowel has its own.
 * Sam and V2 Speech play their rendered vowels at 2^((note - C-3) / 12): pitch 52 (26 on V2) puts a C-3 cell on C-3.
 * DECtalk makes every note itself, on the cell's pitch; Paul is the voice of the electro song.
 * The words voices are those of "Robots Sing The Same Words" (V2 Speech on its Ronan engine, which sings syllables).
 */
interface Singer { name: string; transpose: number; volume: number; wordsVolume?: number; vowels: (n: number) => Sound; label?: (n: number) => string; words?: Sound }
export const SINGERS: Singer[] = [
  { name: 'Sam', transpose: 0, volume: -25.3, wordsVolume: -23.1,
    vowels: () => voice('sam', 'sam', { pitch: 52, singmode: true, vowelSequence: VOWELS, vowelLoopSingle: true }), words: voice('sam', 'sam', { text: TEXT, pitch: 52, speed: 72, singmode: true, syllableMode: true }) },
  { name: 'V2Speech', transpose: 0, volume: -9.4, wordsVolume: 0.7,
    vowels: () => voice('copy', 'v2Speech', { pitch: 26, singMode: true, vowelSequence: VOWELS, vowelLoopSingle: true }), words: { synthType: 'V2Speech', v2Speech: { text: TEXT, speed: 64, pitch: 64, formantShift: 64, singMode: true, vowelSequence: [], vowelLoopSingle: true, engine: 'ronan' } } },
  { name: 'Votrax', transpose: 5, volume: -29, wordsVolume: -23.5, ...chip('vera') },
  { name: 'MEA8000', transpose: 5, volume: -16.3, wordsVolume: -15.8, ...chip('mia') },
  { name: 'SP0250', transpose: 5, volume: -28.1, wordsVolume: -27.1, ...chip('abel') },
  { name: 'TMS5220', transpose: 0, volume: -5.5, wordsVolume: -12.2, ...chip('tutor') },
  { name: 'Pink Trombone', transpose: 0, volume: -7.1, label: (n) => THROAT_VOWELS[n],
    vowels: (n) => ({ synthType: 'PinkTrombone', pinkTrombone: { ...THROAT.pinkTrombone, vibratoAmount: 0.1, ...MOUTHS[THROAT_VOWELS[n]], preset: THROAT_VOWELS[n] } }) },
  { name: 'FormantSynth', transpose: 0, volume: -17.6, label: (n) => FORMANT_VOWELS[n],
    vowels: (n) => ({ ...partInstrument({ kind: 'melody', sound: 'FormantSynth/Robot Talk', volume: 0, settings: { formantSynth: { envelope: ROBOT_TALK_ENVELOPE, vowel: FORMANT_VOWELS[n], vowelMorph: { target: FORMANT_VOWELS[n], amount: 0, rate: 0, mode: 'manual' } } } as never }, 0) }) },
  { name: 'DECtalk', transpose: 0, volume: -26, wordsVolume: -24.7,
    vowels: () => voice('paul', 'dectalk', { singMode: true, vowelSequence: VOWELS, vowelLoopSingle: true }), words: voice('paul', 'dectalk', { singMode: true, syllableMode: true }) },
];
/** Tracker cell of a MIDI note: C-3 is cell 37 and MIDI 48. */
const cellOf = (midi: number): number => midi - 11;

export function buildSong() {
  const instruments: InstrumentConfig[] = [{ ...partInstrument({ kind: 'melody', sound: PAD.sound, volume: PAD.volume }, 1), name: PAD.name } as InstrumentConfig];
  const idOf = (name: string, sound: Sound, volume: number): number => {
    const found = instruments.find((i) => i.name === name);
    if (found) return found.id;
    instruments.push({ type: 'synth', ...sound, id: instruments.length + 1, name, defaultOctave: 3, effects: [], volume: kept(stepKey(sound), volume), pan: 0 } as unknown as InstrumentConfig);
    return instruments.length;
  };
  const patterns: { id: string; name: string; length: number; channels: unknown[] }[] = [];
  for (const singer of SINGERS) {
    for (const part of ['vowels', 'words'] as const) {
      if (part === 'words' && !singer.words) continue;
      const scale = part === 'vowels' ? 1 : 2, length = part === 'vowels' ? VOWEL_ROWS : WORD_ROWS;
      const empty = (): TrackerCell[] => Array.from({ length }, () => ({ ...EMPTY }));
      const sung = empty(), pad = empty();
      let row = 0;
      MELODY.forEach(([midi, rows], n) => {
        const name = part === 'words' ? `${singer.name} words` : singer.label ? `${singer.name} ${singer.label(n)}` : `${singer.name} vowels`;
        const instrument = idOf(name, part === 'words' ? singer.words! : singer.vowels(n), part === 'words' ? singer.wordsVolume ?? singer.volume : singer.volume);
        sung[row / scale] = { ...EMPTY, note: cellOf(midi + singer.transpose), instrument };
        row += rows;
        if (part === 'words') sung[row / scale - 1] = { ...EMPTY, note: 97 };
      });
      if (part === 'vowels') sung[row / scale] = { ...EMPTY, note: 97 };
      pad[row / scale] = { ...EMPTY, note: 97 };
      PAD_ROOTS.forEach((root, bar) => {
        if (bar * 12 < row) pad[bar * 12 / scale] = { ...EMPTY, note: cellOf(root + singer.transpose), instrument: 1 };
      });
      const channel = (name: string, instrumentId: number, rows: TrackerCell[], n: number) => ({ id: `ch-${n + 1}`, name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId, color: n ? '#34d399' : '#8b5cf6', rows });
      patterns.push({
        id: `robots-sing-${patterns.length + 1}`, name: `${singer.name} ${part}`, length,
        channels: [channel(PAD.name, 1, pad, 0), ...SINGERS.map((s, n) => channel(s.name, instruments.find((i) => i.name.startsWith(`${s.name} `))?.id ?? 1, s === singer ? sung : empty(), n + 1))],
      });
    }
  }
  return {
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: 'robots-sing', name: NAME, author: 'DEViLBOX', createdAt: '2026-12-28T00:00:00.000Z', modifiedAt: '2026-12-28T00:00:00.000Z', version: '1.0.0',
      description: 'Nine speech synths sing the first line of Daisy Bell (Harry Dacre, 1892), one after the other: first a vowel on every note, then the words, one syllable a note.',
    },
    bpm: BPM, speed: 6, instruments,
    patterns, sequence: patterns.map((p) => p.id), patternOrder: patterns.map((_, i) => i),
    automationCurves: [], masterEffects: [],
    // The voices stand free: no chain, no room. Only the pad is filtered.
    mixer: { channels: [{ insertEffects: effects('pad', [lp(900)]), sendLevels: [0, 0, 0, 0, 0, 0] }, ...SINGERS.map(() => ({}))], groups: [], sendBuses: [], delayCompensation: false },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const song = buildSong();
  writeFileSync(FILE, new Uint8Array(compressProject(JSON.stringify(song))));
  const seconds = Math.round(song.patterns.reduce((sum, p) => sum + p.length, 0) * 15 / BPM);
  console.log(`${FILE}: ${song.patterns.length} patterns, ${song.instruments.length} instruments, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} at ${BPM} BPM`);
}

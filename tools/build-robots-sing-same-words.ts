/**
 * Builds "Robots Sing The Same Words" (public/data/songs/devilbox/): seven speech synths, one after the other, sing the
 * first line of "Daisy Bell" from the same typed words with one syllable a note (src/engine/speech/sungSyllables.ts).
 * Owner, 2026-12-28: "some glide between the notes, some hard cut, some sing a sentence some say one word".
 * Run: npx tsx --tsconfig tsconfig.app.json tools/build-robots-sing-same-words.ts
 * The melody, the ranges and the voices are those of "Robots Sing"; that song keeps its own file.
 * Every note ends one row before the next one, so that the closing consonants have their time.
 * Measured from the rendered sound in src/lib/song/__tests__/robotsSingSameWords.test.ts.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compressProject } from '../src/lib/projectCompression';
import { APP_VERSION } from '../src/constants/version';
import type { TrackerCell } from '../src/types/tracker';
import { EMPTY, THROAT } from './build-electro-song';
import { BPM, MELODY, SINGERS, TEXT, VOWEL_ROWS } from './build-robots-sing';
import { kept, stepKey } from './speech-offset-step';

export const NAME = 'Robots Sing The Same Words';
export const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public/data/songs/devilbox', `${NAME}.dbx`);

type Sound = Record<string, unknown>;
const singerOf = (name: string) => SINGERS.find((s) => s.name === name)!;
/** The words voice of "Robots Sing" with the switch on. */
const switched = (name: string, block: string, over: Sound): Sound => {
  const words = singerOf(name).words!;
  return { ...words, [block]: { ...(words[block] as Sound), ...over } };
};
const chip = (name: string, volume: number) =>
  ({ name, volume, transpose: singerOf(name).transpose, sound: switched(name, 'parameters', { syllable_mode: 1 }) });

/** `volume` in dB levels the voices, measured in the test, on the synth offsets of before 2026-12-28: `kept` moves it to the present ones. */
export const VOICES: Array<{ name: string; transpose: number; volume: number; sound: Sound }> = [
  chip('Votrax', -21.9), chip('MEA8000', -14.4), chip('SP0250', -25.7), chip('TMS5220', -11),
  { name: 'Sam', transpose: 0, volume: -21.7, sound: switched('Sam', 'sam', { text: TEXT, speed: 72, syllableMode: true }) },
  { name: 'Pink Trombone', transpose: 0, volume: -5, sound: { synthType: 'PinkTrombone', pinkTrombone: { ...THROAT.pinkTrombone, vibratoAmount: 0.1, text: TEXT, singMode: true, syllableMode: true } } },
  { name: 'V2 Speech', transpose: 0, volume: 2.3, sound: { synthType: 'V2Speech', v2Speech: { text: TEXT, speed: 64, pitch: 64, formantShift: 64, singMode: true, vowelSequence: [], vowelLoopSingle: true, engine: 'ronan' } } },
];

export function buildSong() {
  const empty = (): TrackerCell[] => Array.from({ length: VOWEL_ROWS }, () => ({ ...EMPTY }));
  const patterns = VOICES.map((voice, v) => {
    const sung = empty();
    let row = 0;
    for (const [midi, rows] of MELODY) {
      sung[row] = { ...EMPTY, note: midi + voice.transpose - 11, instrument: v + 1 };
      sung[row + rows - 1] = { ...EMPTY, note: 97 };
      row += rows;
    }
    return {
      id: `same-words-${v + 1}`, name: voice.name, length: VOWEL_ROWS,
      channels: VOICES.map((other, n) => ({
        id: `ch-${n + 1}`, name: other.name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
        instrumentId: n + 1, color: '#34d399', rows: n === v ? sung : empty(),
      })),
    };
  });
  return {
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: 'robots-sing-same-words', name: NAME, author: 'DEViLBOX', createdAt: '2026-12-28T00:00:00.000Z', modifiedAt: '2026-12-28T00:00:00.000Z', version: '1.0.0',
      description: 'Seven speech synths sing the first line of Daisy Bell (Harry Dacre, 1892) from the same typed words, one syllable a note.',
    },
    bpm: BPM, speed: 6,
    instruments: VOICES.map(({ name, volume, sound }, n) => ({ type: 'synth', ...sound, id: n + 1, name, defaultOctave: 3, effects: [], volume: kept(stepKey(sound), volume), pan: 0 })),
    patterns, sequence: patterns.map((p) => p.id), patternOrder: patterns.map((_, i) => i),
    automationCurves: [], masterEffects: [],
    mixer: { channels: VOICES.map(() => ({})), groups: [], sendBuses: [], delayCompensation: false },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(FILE, new Uint8Array(compressProject(JSON.stringify(buildSong()))));
  console.log(FILE);
}

/**
 * Higher State Of Consciousness as a song for two 303s (Josh Wink, Mixmag 2018: "two original, non-modified 303s").
 * A TD-3 .seq holds one 303, so this is a .dbx: channel 1 plays the .seq, channel 2 the owner's pattern sheet.
 * They take turns, half the song each (owner's choice): no source gives the record's own arrangement.
 * Usage: npx tsx --tsconfig tsconfig.app.json tools/build-higher-state-dbx.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TD3Step } from '../src/midi/types';
import type { InstrumentConfig } from '../src/types/instrument';
import type { InstrumentExport } from '../src/lib/export/exporters';
import { APP_VERSION } from '../src/constants/version';
import { compressProject } from '../src/lib/projectCompression';
import { parseTD3File, TD3_FILE_BASE_OCTAVE } from '../src/lib/import/TD3PatternLoader';
import { td3StepsToTrackerCells } from '../src/midi/sysex/TD3PatternTranslator';

const SONGS = path.resolve(import.meta.dirname, '../public/data/songs');
const SOURCE = path.join(SONGS, 'behringer-td-3/Josh Wink - Higher State Of Consciousness');

// The sheet as drawn, square wave circled: note, then /A accent, /S slide. Its octave and time rows are blank,
// so every step is a played note in the middle octave.
const SHEET = 'G/AS E G/AS G/S E G B G B G/AS G B G/AS G/S E B';
const SEMITONE: Record<string, number> = { E: 4, G: 7, B: 11 };
const sheetSteps: TD3Step[] = SHEET.split(' ').map((cell) => {
  const [note, flags = ''] = cell.split('/');
  return { note: { value: SEMITONE[note], octave: 1, upperC: false }, accent: flags.includes('A'), slide: flags.includes('S'), tie: false };
});

const seq = readFileSync(`${SOURCE}.seq`);
const { patterns } = await parseTD3File(new Uint8Array(seq).buffer);
const { instrument, song } = JSON.parse(readFileSync(`${SOURCE}.dbi`, 'utf8')) as InstrumentExport;
const tb303 = instrument.tb303!;
const instruments: InstrumentConfig[] = [
  { ...instrument, id: 1, name: 'TB-303 1' },
  { ...instrument, id: 2, name: 'TB-303 2', tb303: { ...tb303, oscillator: { ...tb303.oscillator, type: 'square', waveformBlend: 1 } } },
];

const REST: TD3Step = { note: null, accent: false, slide: false, tie: false };
const lines = [patterns[0].steps, sheetSteps];
const songPatterns = lines.map((_, playing) => ({
  id: `higher-state-${playing + 1}`, name: `Pattern ${playing + 1}`, length: 16,
  channels: lines.map((steps, i) => ({
    id: `ch-${i + 1}`, name: instruments[i].name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
    instrumentId: i + 1, color: ['#ec4899', '#22d3ee'][i],
    rows: td3StepsToTrackerCells(i === playing ? steps : steps.map(() => REST), TD3_FILE_BASE_OCTAVE)
      .map((cell) => ({ ...cell, instrument: cell.note ? i + 1 : 0 })),
  })),
}));
const patternOrder = [0, 0, 0, 0, 1, 1, 1, 1];

const date = '2026-12-22T00:00:00.000Z';
const name = 'Josh Wink - Higher State Of Consciousness (Two 303s)';
const file = path.join(SONGS, 'devilbox', `${name}.dbx`);
writeFileSync(file, new Uint8Array(compressProject(JSON.stringify({
  format: 'devilbox-song', version: APP_VERSION,
  metadata: {
    id: 'higher-state-two-303s', name: song!.title, author: song!.author, createdAt: date, modifiedAt: date, version: '1.0.0',
    description: 'Channel 1: the TD-3 pattern. Channel 2: the pattern sheet "Tweekin Acid Funk". The two take turns, four rounds each; this is not the arrangement of the record. Knobs tuned by ear.',
  },
  bpm: song!.bpm, speed: 6, instruments,
  patterns: songPatterns,
  sequence: patternOrder.map((i) => songPatterns[i].id), patternOrder, masterEffects: [],
}))));
console.log(file);

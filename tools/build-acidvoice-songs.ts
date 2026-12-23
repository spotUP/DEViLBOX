/**
 * One plain 303 song (.dbx) per acidvoice.com pattern sheet we do not hold, for finding out which record it is from.
 * No drums and no effects. The sheets state no tempo and no knobs: 126 BPM and the default 303 are ours.
 * Input: Table B of thoughts/shared/research/acid-pattern-names-2026-12-23.md
 * Usage: npx tsx --tsconfig tsconfig.app.json tools/build-acidvoice-songs.ts <output folder>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TD3Step } from '../src/midi/types';
import { APP_VERSION } from '../src/constants/version';
import { TD3_FILE_BASE_OCTAVE } from '../src/lib/import/TD3PatternLoader';
import { compressProject } from '../src/lib/projectCompression';
import { td3StepsToTrackerCells } from '../src/midi/sysex/TD3PatternTranslator';
import { DEFAULT_TB303 } from '../src/types/instrument/defaults';

const BPM = 126;
const DATE = '2026-12-23T00:00:00.000Z';
const SEMITONES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NAMED: Record<string, string> = {
  '1-14': 'Josh Wink - Higher State Of Consciousness (likely)',
  '1-15': 'Hardfloor - Funalogue (part 1)',
  '1-16': 'Hardfloor - Funalogue (part 2, likely)',
};

function step(cell: string): TD3Step {
  if (cell === '-:2' || cell === '-:3') return { note: null, accent: false, slide: false, tie: cell === '-:2' };
  const m = /^([A-G]#?)(2?)([UD]?)(?:\/(A?)(S?))?:1$/.exec(cell);
  if (!m) throw new Error(`Unknown step ${cell}`);
  const octave = (m[3] === 'U' ? 2 : m[3] === 'D' ? 0 : 1) + (m[2] ? 1 : 0);
  return { note: { value: SEMITONES.indexOf(m[1]), octave, upperC: false }, accent: !!m[4], slide: !!m[5], tie: false };
}

const out = process.argv[2];
if (!out) throw new Error('Name the output folder');
mkdirSync(out, { recursive: true });
const table = readFileSync(path.resolve(import.meta.dirname, '../thoughts/shared/research/acid-pattern-names-2026-12-23.md'), 'utf8').split('## Table B')[1];
const sheets = [...table.matchAll(/^\| (\d-\d\d[AB]?) \| (\S+) \| (\d+) \| `([^`]+)`/gm)];
if (sheets.length !== 71) throw new Error(`${sheets.length} sheets in Table B, not 71`);

for (const [, sheet, id, count, text] of sheets) {
  const steps = text.split(' ').map(step);
  if (steps.length !== Number(count)) throw new Error(`${sheet} ${id}: ${steps.length} steps, not ${count}`);
  const line = td3StepsToTrackerCells(steps, TD3_FILE_BASE_OCTAVE).map((c) => ({ ...c, instrument: c.note ? 1 : 0 }));
  steps.forEach((s, i) => {
    const want = s.note ? 13 + 12 * s.note.octave + s.note.value : 0; // 25 is C-2, the TD-3's normal C
    if (s.note ? line[i].note !== want : line[i].note > 0 && line[i].note < 97) throw new Error(`${sheet} ${id} step ${i + 1}: note ${line[i].note}, not ${want}`);
  });
  const rows = Array.from({ length: Math.floor(64 / line.length) * line.length }, (_, row) => ({ ...line[row % line.length] }));
  const name = NAMED[sheet] ?? `Acidvoice ${sheet} ${id}`;
  const song = {
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: `acidvoice-${sheet}-${id}`, name, author: '', createdAt: DATE, modifiedAt: DATE, version: '1.0.0',
      description: `Pattern sheet ${sheet} "${id}" from acidvoice.com. The sheet gives no tempo and no sound settings: ${BPM} BPM and the 303 sound are ours.`,
    },
    bpm: BPM, speed: 6,
    instruments: [{ id: 1, name: 'TB-303', type: 'synth', synthType: 'TB303', tb303: DEFAULT_TB303, defaultOctave: 2, effects: [], volume: -6, pan: 0 }],
    patterns: [{ id: 'p1', name: id, length: rows.length, channels: [{ id: 'ch-1', name: 'TB-303', muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: 1, color: '#ec4899', rows }] }],
    sequence: ['p1'], patternOrder: [0], automationCurves: [], masterEffects: [],
  };
  const file = path.join(out, `${NAMED[sheet] ? `${sheet} ${name}` : name}.dbx`);
  writeFileSync(file, new Uint8Array(compressProject(JSON.stringify(song))));
}
console.log(`${sheets.length} songs in ${out}`);

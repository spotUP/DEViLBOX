/**
 * Builds the 303 demo songs: one .dbx per spec in tools/303-demo-songs/*.json, from a TD-3 .seq (and its .dbi
 * when there is one) in public/data/songs/behringer-td-3. The bassline is the file's; drums, arrangement and
 * knob sweeps come from the spec, the notes of the other parts from 303-demo-parts.ts. How to write a spec: thoughts/spot/briefs/303-demo-songs-howto.md.
 * Usage: npx tsx --tsconfig tsconfig.app.json tools/build-303-demo-songs.ts [--only <spec file name or part of it>]
 * Test: src/lib/song/__tests__/demo303Songs.test.ts
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TD3Step } from '../src/midi/types';
import type { TrackerCell } from '../src/types';
import type { AutomationCurve } from '../src/types/automation';
import type { EffectConfig, InstrumentConfig, TB303Config } from '../src/types/instrument';
import type { InstrumentExport } from '../src/lib/export/exporters';
import { DEFAULT_TB303 } from '../src/types/instrument/defaults';
import { APP_VERSION } from '../src/constants/version';
import { compressProject } from '../src/lib/projectCompression';
import { parseTD3File, TD3_FILE_BASE_OCTAVE } from '../src/lib/import/TD3PatternLoader';
import { td3StepsToTrackerCells } from '../src/midi/sysex/TD3PatternTranslator';
import { harmonyOf, partInstrument, partRows, sectionsOf, voicesOf, writtenRows, type PartSpec } from './303-demo-parts';

type Knob = 'cutoff' | 'resonance' | 'envMod' | 'decay' | 'accent' | 'volume';
interface Line {
  name: string;
  /** This line's own .seq (base name in behringer-td-3) in place of the spec's: several files joined as lines of one song. */
  source?: string;
  /** A pattern sheet in place of the .seq: one cell per step, note name then /A accent, /S slide; "." is a rest. */
  sheet?: string;
  /** Laid over the .dbi's (or the default) 303, one level deep: { "oscillator": { "type": "square" } }. */
  tb303?: Record<string, Record<string, unknown>>;
  /** In place of the .dbi's effects, for a song whose sourced effects the .dbi lacks. */
  effects?: EffectConfig[];
}
interface Section {
  name: string;
  /** A multiple of 4: one song pattern is 4 bars (64 rows). */
  bars: number;
  /** Which line plays (index into lines), or null for no 303. Only one line plays at a time. */
  line: number | null;
  transpose?: number;
  beat?: string;
  /** A one-bar beat that replaces the section's last bar. */
  fill?: string;
  /** For the line that plays: a number sets and holds, [from, to] sweeps over the whole section. A knob left out holds. */
  knobs?: Partial<Record<Knob, number | [number, number]>>;
}
interface Spec {
  name: string;
  id: string;
  source: string;
  title?: string;
  author?: string;
  bpm?: number;
  bpmEstimate?: boolean;
  description: string;
  kit: 'TR909' | 'TR808';
  /** What plays beside the 303 and the drums, each with its own sound, figure and sections (303-demo-parts.ts). */
  parts: PartSpec[];
  drumVolume?: number;
  /** Channel volume 0 to 100 of the four drum lanes. */
  drumLevels?: number[];
  lines: Line[];
  /** Up to four lanes (kick, snare, hats, percussion) of 16 steps a bar; a lane repeats over the section. */
  beats: Record<string, string[]>;
  sections: Section[];
}

const ROOT = path.resolve(import.meta.dirname, '..');
const SPECS = path.join(ROOT, 'tools/303-demo-songs');
const SONGS = path.join(ROOT, 'public/data/songs');
const DATE = '2026-12-22T00:00:00.000Z';
const ROWS = 64;
const DRUM_LANES = ['Kick', 'Snare', 'Hats', 'Percussion'];
// One letter per drum, in the order of the kit's note map (src/engine/drumNoteMap.ts): the position is the semitone.
const DRUM_LETTERS = { TR909: 'kshocrlmtCR', TR808: 'kshocrvbCamg' };
const DRUM_C = 49; // C-4: the kits play at their own pitch in octave 4
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KNOB_OF: Record<Knob, (tb: TB303Config) => number> = {
  cutoff: (tb) => tb.filter.cutoff, resonance: (tb) => tb.filter.resonance,
  envMod: (tb) => tb.filterEnvelope.envMod, decay: (tb) => tb.filterEnvelope.decay, accent: (tb) => tb.accent.amount,
  volume: (tb) => tb.volume ?? 1, // before the effects: how hard the 303 drives a distortion
};
// Every 303 is driven and echoed: what a song's sourced effects lack of the two is added, ours.
const DIRT: EffectConfig = { id: 'drive', category: 'tonejs', type: 'Distortion', enabled: true, wet: 100, parameters: { drive: 0.7, oversample: '2x' } };
const ECHO: EffectConfig = { id: 'echo', category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 40, parameters: { mode: 4, rate: 336, intensity: 0.5, echoVolume: 0.8, reverbVolume: 0.5, bass: 0, treble: 0, bpmSync: 1, syncDivision: '1/8d' } };
const VOLUME_303 = -3;
const chain303 = (effects: EffectConfig[]): EffectConfig[] => [
  ...(effects.some((e) => e.type === 'Distortion') ? [] : [DIRT]),
  ...effects,
  ...(effects.some((e) => ['SpaceEcho', 'FeedbackDelay', 'PingPongDelay'].includes(e.type)) ? [] : [ECHO]),
];
const EMPTY: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

function sheetSteps(sheet: string): TD3Step[] {
  return sheet.split(' ').map((cell) => {
    const [note, flags = ''] = cell.split('/');
    if (note === '.') return { note: null, accent: false, slide: false, tie: false };
    const value = NOTE_NAMES.indexOf(note);
    if (value < 0) throw new Error(`sheet: unknown note "${note}"`);
    return { note: { value, octave: 1, upperC: false }, accent: flags.includes('A'), slide: flags.includes('S'), tie: false };
  });
}

async function build(spec: Spec): Promise<string> {
  const source = path.join(SONGS, 'behringer-td-3', spec.source);
  // The .seq's own step count is the loop: Acid Tracks is 8 steps, twice a bar.
  const seqSteps = async (name: string): Promise<TD3Step[]> => {
    const { patterns } = await parseTD3File(new Uint8Array(readFileSync(path.join(SONGS, 'behringer-td-3', `${name}.seq`))).buffer);
    return patterns.flatMap((p) => p.steps.slice(0, p.length)); // several patterns chain in file order
  };
  const seqs = await Promise.all(spec.lines.map((line) => (line.sheet ? [] : seqSteps(line.source ?? spec.source))));
  const dbi = existsSync(`${source}.dbi`) ? JSON.parse(readFileSync(`${source}.dbi`, 'utf8')) as InstrumentExport : null;
  const bpm = spec.bpm ?? dbi?.song?.bpm; // a sourced tempo in the spec beats the .dbi's, which is often the editor's default 120
  if (!bpm) throw new Error(`${spec.name}: no .dbi tempo and no "bpm" in the spec`);

  const base: InstrumentConfig = dbi?.instrument
    ?? { id: 1, name: 'TB-303', type: 'synth', synthType: 'TB303', tb303: DEFAULT_TB303, effects: [], volume: -6, pan: 0 };
  const lines = spec.lines.map((line, i) => {
    const tb303 = structuredClone(base.tb303!) as unknown as Record<string, Record<string, unknown>>;
    for (const [group, values] of Object.entries(line.tb303 ?? {})) tb303[group] = { ...tb303[group], ...values };
    const instrument = {
      ...base, id: i + 1, name: line.name, tb303: tb303 as unknown as TB303Config,
      volume: VOLUME_303,
      effects: structuredClone(chain303(line.effects ?? base.effects)).map((e) => ({ ...e, id: `${e.id}-${i + 1}` })),
    };
    const steps = line.sheet ? sheetSteps(line.sheet) : seqs[i];
    const cells = td3StepsToTrackerCells(steps, TD3_FILE_BASE_OCTAVE).map((cell) => ({ ...cell, instrument: cell.note ? i + 1 : 0 }));
    return { instrument, cells, knobs: Object.fromEntries(Object.entries(KNOB_OF).map(([k, read]) => [k, read(instrument.tb303)])) as Record<Knob, number> };
  });
  const drumId = lines.length + 1;
  const drums: InstrumentConfig = { id: drumId, name: spec.kit === 'TR909' ? 'TR-909' : 'TR-808', type: 'synth', synthType: spec.kit, effects: [], volume: spec.drumVolume ?? -10, pan: 0 };

  const parts = spec.parts.map((part, i) => partInstrument(part, drumId + 1 + i));
  for (const part of spec.parts) for (const name of sectionsOf(part)) if (!spec.sections.some((s) => s.name === name)) throw new Error(`${spec.name}: ${part.sound} names no section "${name}"`);
  const harmonies = lines.map((line) => harmonyOf(line.cells));
  const playing = spec.sections.filter((s) => s.line !== null);

  const moved = [...new Set(spec.sections.flatMap((s) => Object.keys(s.knobs ?? {})))] as Knob[];
  for (const knob of moved) if (!(knob in KNOB_OF)) throw new Error(`${spec.name}: "${knob}" is not a 303 knob the player automates`);
  const beat = (name: string | undefined): string[] => {
    if (name === undefined) return [];
    if (!spec.beats[name]) throw new Error(`${spec.name}: no beat "${name}"`);
    return spec.beats[name];
  };

  const songPatterns: unknown[] = [];
  const automationCurves: AutomationCurve[] = [];
  for (const [index, section] of spec.sections.entries()) {
    if (section.bars % 4) throw new Error(`${spec.name}: section "${section.name}" is not a multiple of 4 bars`);
    const total = section.bars * 16;
    const lanes = beat(section.beat);
    const fill = beat(section.fill);
    const sweeps = lines.map((line, i) => moved.map((knob) => {
      const to = i === section.line ? section.knobs?.[knob] : undefined;
      const range: [number, number] = Array.isArray(to) ? to : [to ?? line.knobs[knob], to ?? line.knobs[knob]];
      line.knobs[knob] = range[1];
      return { knob, range };
    }));
    // Where no 303 plays, the parts take the coming line's chords.
    const harmony = harmonies[section.line ?? spec.sections.slice(index).find((s) => s.line !== null)?.line ?? playing[playing.length - 1].line!];
    for (let p = 0; p < section.bars / 4; p++) {
      const id = `${spec.id}-${songPatterns.length + 1}`;
      const at = (row: number) => p * ROWS + row;
      const channels = lines.map((line, i) => ({
        id: `ch-${i + 1}`, name: line.instrument.name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
        instrumentId: i + 1, color: ['#ec4899', '#22d3ee'][i % 2],
        rows: Array.from({ length: ROWS }, (_, row) => {
          if (i !== section.line) return { ...EMPTY };
          // Counted from the song start, as a running sequencer: a 6-step line does not restart with each section.
          const cell = line.cells[(songPatterns.length * ROWS + row) % line.cells.length];
          return { ...cell, note: cell.note && cell.note < 97 ? cell.note + (section.transpose ?? 0) : cell.note };
        }),
      }));
      DRUM_LANES.forEach((name, lane) => channels.push({
        id: `ch-${lines.length + lane + 1}`, name, muted: false, solo: false, collapsed: false,
        volume: (spec.drumLevels ?? [100, 80, 60, 60])[lane], pan: 0, instrumentId: drumId, color: '#f59e0b',
        rows: Array.from({ length: ROWS }, (_, row) => {
          const inFill = fill.length > 0 && at(row) >= total - 16;
          const steps = (inFill ? fill : lanes)[lane] ?? '';
          const letter = steps[(inFill ? row % 16 : at(row)) % (steps.length || 1)] ?? '-';
          const drum = DRUM_LETTERS[spec.kit].indexOf(letter);
          if (drum < 0 && !'-.'.includes(letter)) throw new Error(`${spec.name}: no ${spec.kit} drum "${letter}"`);
          return drum < 0 ? { ...EMPTY } : { ...EMPTY, note: DRUM_C + drum, instrument: drumId };
        }),
      }));
      spec.parts.forEach((part, n) => {
        const plays = sectionsOf(part).includes(section.name) && (part.play || part.kind !== 'riser' || p === section.bars / 4 - 1);
        for (let voice = 0; voice < voicesOf(part); voice++) channels.push({
          id: `ch-${channels.length + 1}`, name: `${parts[n].name}${voicesOf(part) > 1 ? ` ${voice + 1}` : ''}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
          instrumentId: parts[n].id, color: '#8b5cf6',
          rows: part.play ? writtenRows(part.play[section.name]?.[voice], p, parts[n].id) : plays ? partRows(part, voice, harmony, parts[n].id, section.transpose ?? 0) : Array.from({ length: ROWS }, () => ({ ...EMPTY })),
        });
      });
      songPatterns.push({ id, name: `${section.name} ${p + 1}`, length: ROWS, channels });
      // Two points a pattern on one straight line through the section: the next pattern carries on where this one ends.
      sweeps.forEach((knobs, channelIndex) => knobs.forEach(({ knob, range: [from, to] }) => automationCurves.push({
        id: `${id}-${channelIndex}-${knob}`, patternId: id, channelIndex, parameter: `tb303.${knob}`, mode: 'curve', interpolation: 'linear', enabled: true,
        points: [0, ROWS - 1].map((row) => ({ row, value: Math.round((from + (to - from) * at(row) / total) * 10000) / 10000 })),
      })));
    }
  }

  const bars = songPatterns.length * 4;
  const seconds = Math.round(bars * 240 / bpm);
  const file = path.join(SONGS, 'devilbox', `${spec.name}.dbx`);
  writeFileSync(file, new Uint8Array(compressProject(JSON.stringify({
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: spec.id, name: dbi?.song?.title ?? spec.title ?? spec.name, author: dbi?.song?.author ?? spec.author ?? '',
      createdAt: DATE, modifiedAt: DATE, version: '1.0.0',
      description: `${spec.description} Arrangement, drums and all other parts by DEViLBOX, not the record's.${spec.bpmEstimate ? ' The tempo is an estimate.' : ''}`,
    },
    bpm, speed: 6, instruments: [...lines.map((l) => l.instrument), drums, ...parts],
    patterns: songPatterns, sequence: songPatterns.map((p) => (p as { id: string }).id), patternOrder: songPatterns.map((_, i) => i),
    automationCurves, masterEffects: [],
  }))));
  return `${file}: ${bars} bars, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} at ${bpm} BPM, ${automationCurves.length} curves`;
}

const only = process.argv.indexOf('--only') > 0 ? process.argv[process.argv.indexOf('--only') + 1] : '';
const files = readdirSync(SPECS).filter((f) => f.endsWith('.json') && f.includes(only)).sort();
if (files.length === 0) throw new Error(`no spec matches "${only}" in ${SPECS}`);
for (const f of files) console.log(await build(JSON.parse(readFileSync(path.join(SPECS, f), 'utf8')) as Spec));

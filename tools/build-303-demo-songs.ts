/**
 * Builds the 303 demo songs: one .dbx per spec in tools/303-demo-songs/*.json, from a TD-3 .seq (and its .dbi
 * when there is one) in public/data/songs/behringer-td-3. The bassline is the file's; drums, arrangement and
 * knob sweeps come from the spec, the notes of the other parts from 303-demo-parts.ts. How to write a spec: thoughts/spot/briefs/303-demo-songs-howto.md.
 * Alternative versions (tools/303-demo-songs-alt, thoughts/spot/briefs/303-alt-fable.md) also use `voices`, `variations`,
 * knob points, drum velocity and `drumSwing`.
 * Our own songs (tools/303-own-songs, --own) use the same, with every line a `sheet` and no `source`.
 * Usage: npx tsx --tsconfig tsconfig.app.json tools/build-303-demo-songs.ts [--alt | --own] [--only <spec file name or part of it>] [--steps]
 * --steps writes nothing: it prints each line's steps, numbered as `variations` counts them.
 * Test: src/lib/song/__tests__/demo303Songs.test.ts
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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

type Knob = 'cutoff' | 'resonance' | 'envMod' | 'decay' | 'accent' | 'volume' | 'delayMix';
/** [bar, value] with the bar counted from the section's start (0.25 is one beat); "jump" holds the value before it until this point. */
type KnobPoint = [number, number] | [number, number, 'jump'];
/** A number sets and holds, [from, to] sweeps over the whole section, points are joined by straight lines and the last one holds. */
type KnobMove = number | [number, number] | KnobPoint[];
interface Voice { line: number; vary?: string; transpose?: number; knobs?: Partial<Record<Knob, KnobMove>> }
/** `steps` changes single steps of a line played `repeat` times over: "2.15" is step 15 of the second time. "." rests, "C#2/AS" plays. */
interface Variation { repeat: number; steps: Record<string, string> }
interface Line {
  name: string;
  /** This line's own .seq (base name in behringer-td-3) in place of the spec's: several files joined as lines of one song. */
  source?: string;
  /** A pattern sheet in place of the .seq: one cell per step, note name ("C" is C2, or with its octave: "C3") then /A accent, /S slide, /T held through the next step; "." is a rest. */
  sheet?: string;
  /** Laid over the .dbi's (or the default) 303, one level deep: { "oscillator": { "type": "square" } }. */
  tb303?: Record<string, Record<string, unknown>>;
  /** In place of the .dbi's effects, for a song whose sourced effects the .dbi lacks. */
  effects?: EffectConfig[];
  variations?: Record<string, Variation>;
}
interface Section {
  name: string;
  /** A multiple of 4: one song pattern is 4 bars (64 rows). */
  bars: number;
  /** Which line plays (index into lines), or null for no 303. */
  line?: number | null;
  /** In place of line, transpose and knobs: every 303 that plays, each on its own. */
  voices?: Voice[];
  transpose?: number;
  beat?: string;
  /** A one-bar beat that replaces the section's last bar. */
  fill?: string;
  /** For the line that plays. A knob left out holds. */
  knobs?: Partial<Record<Knob, KnobMove>>;
}
interface Spec {
  name: string;
  id: string;
  /** Left out in our own songs. */
  source?: string;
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
  /** Ticks (0 to 3, a step has 6) by which every second step of a drum lane comes late. */
  drumSwing?: number[];
  lines: Line[];
  /** Up to four lanes (kick, snare, hats, percussion) of 16 steps a bar; a lane repeats over the section. "kkkk/9595" adds a volume 1 to 9 per step. */
  beats: Record<string, string[]>;
  sections: Section[];
}

const ROOT = path.resolve(import.meta.dirname, '..');
const [SPEC_DIR, SONG_DIR] = process.argv.includes('--own') ? ['tools/303-own-songs', 'devilbox/303-own']
  : process.argv.includes('--alt') ? ['tools/303-demo-songs-alt', 'devilbox/303-alt'] : ['tools/303-demo-songs', 'devilbox'];
const SPECS = path.join(ROOT, SPEC_DIR);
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
  delayMix: (tb) => (tb.delay?.enabled ? tb.delay.mix ?? 0 : 0), // the 303's own echo, for throws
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
  const cells = sheet.split(' ');
  return cells.map((cell, i) => {
    const tie = /\/.*T/.test(cells[i - 1] ?? '');
    if (cell === '.') return { note: null, accent: false, slide: false, tie };
    const [, name, octave = '2', flags = ''] = /^([A-G]#?)([1-5])?(?:\/([AST]+))?$/.exec(cell) ?? [];
    const value = NOTE_NAMES.indexOf(name);
    if (value < 0 || tie || (flags.includes('T') && i === cells.length - 1)) throw new Error(`sheet: "${cell}" at step ${i + 1}`);
    return { note: { value, octave: Number(octave) - TD3_FILE_BASE_OCTAVE, upperC: false }, accent: flags.includes('A'), slide: flags.includes('S'), tie: false };
  });
}

const voicesIn = (s: Section): Voice[] => s.voices ?? (s.line == null ? [] : [{ line: s.line, transpose: s.transpose, knobs: s.knobs }]);

/** The line's cells with a variation's changes, `repeat` times as long. */
function variedCells(cells: TrackerCell[], { repeat, steps }: Variation, instrument: number): TrackerCell[] {
  const out = Array.from({ length: cells.length * repeat }, (_, i) => ({ ...cells[i % cells.length] }));
  for (const [at, text] of Object.entries(steps)) {
    const [time, step] = at.split('.').map(Number);
    const index = (time - 1) * cells.length + step - 1;
    const [, name, octave, flags] = /^([A-G]#?)-?([0-7])(?:\/([AST]+))?$/.exec(text) ?? [];
    if (!(time >= 1 && time <= repeat && step >= 1 && step <= cells.length) || (text !== '.' && !name)) throw new Error(`variation: "${at}": "${text}"`);
    out[index] = text === '.' ? { ...EMPTY } : {
      ...EMPTY, note: Number(octave) * 12 + NOTE_NAMES.indexOf(name) + 1, instrument,
      flag1: flags?.includes('A') ? 1 : 0, flag2: flags?.includes('S') ? 2 : 0, flag3: flags?.includes('T') ? 5 : 0,
    };
  }
  return out;
}

const knobRow = ([bar]: KnobPoint): number => Math.round(bar * 16);
function knobAt(points: KnobPoint[], row: number): number {
  const next = points.findIndex((point) => knobRow(point) > row);
  if (next === 0) return points[0][1];
  if (next < 0) return points[points.length - 1][1];
  const [a, b] = [points[next - 1], points[next]];
  return b[2] === 'jump' ? a[1] : a[1] + (b[1] - a[1]) * (row - knobRow(a)) / (knobRow(b) - knobRow(a));
}
const isPoints = (move: KnobMove): move is KnobPoint[] => Array.isArray(move) && Array.isArray(move[0]);

const stepName = (cell: TrackerCell): string => (cell.note
  ? `${NOTE_NAMES[(cell.note - 1) % 12]}${Math.floor((cell.note - 1) / 12)}${[cell.flag1, cell.flag2, cell.flag3].some(Boolean) ? '/' : ''}${cell.flag1 ? 'A' : ''}${cell.flag2 ? 'S' : ''}${cell.flag3 ? 'T' : ''}`
  : '.');

async function build(spec: Spec): Promise<string> {
  const source = spec.source && path.join(SONGS, 'behringer-td-3', spec.source);
  // The .seq's own step count is the loop: Acid Tracks is 8 steps, twice a bar.
  const seqSteps = async (name: string): Promise<TD3Step[]> => {
    const { patterns } = await parseTD3File(new Uint8Array(readFileSync(path.join(SONGS, 'behringer-td-3', `${name}.seq`))).buffer);
    return patterns.flatMap((p) => p.steps.slice(0, p.length)); // several patterns chain in file order
  };
  const seqs = await Promise.all(spec.lines.map((line) => {
    if (line.sheet) return [];
    const name = line.source ?? spec.source;
    if (!name) throw new Error(`${spec.name}: line "${line.name}" has no sheet and no source`);
    return seqSteps(name);
  }));
  const dbi = source && existsSync(`${source}.dbi`) ? JSON.parse(readFileSync(`${source}.dbi`, 'utf8')) as InstrumentExport : null;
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
  if (process.argv.includes('--steps')) {
    return `${spec.name}, ${bpm} BPM\n${lines.map((line) => `  ${line.instrument.name}: ${line.cells.map((cell, i) => `${i + 1}:${stepName(cell)}`).join(' ')}`).join('\n')}`;
  }
  const varied = lines.map((line, i) => Object.fromEntries(Object.entries(spec.lines[i].variations ?? {}).map(([name, v]) => [name, variedCells(line.cells, v, i + 1)])));
  const drumId = lines.length + 1;
  const drums: InstrumentConfig = { id: drumId, name: spec.kit === 'TR909' ? 'TR-909' : 'TR-808', type: 'synth', synthType: spec.kit, effects: [], volume: spec.drumVolume ?? -10, pan: 0 };

  const parts = spec.parts.map((part, i) => partInstrument(part, drumId + 1 + i));
  for (const part of spec.parts) for (const name of sectionsOf(part)) if (!spec.sections.some((s) => s.name === name)) throw new Error(`${spec.name}: ${part.sound} names no section "${name}"`);
  const harmonies = lines.map((line) => harmonyOf(line.cells));
  const playing = spec.sections.filter((s) => voicesIn(s).length > 0);

  const moved = [...new Set(spec.sections.flatMap((s) => voicesIn(s).flatMap((v) => Object.keys(v.knobs ?? {}))))] as Knob[];
  for (const knob of moved) if (!(knob in KNOB_OF)) throw new Error(`${spec.name}: "${knob}" is not a 303 knob the player automates`);
  const beat = (name: string | undefined): string[] => {
    if (name === undefined) return [];
    if (!spec.beats[name]) throw new Error(`${spec.name}: no beat "${name}"`);
    return spec.beats[name];
  };

  const songPatterns: unknown[] = [];
  const count = { rows: 0, changed: 0, together: 0 };
  const automationCurves: AutomationCurve[] = [];
  for (const [index, section] of spec.sections.entries()) {
    if (section.bars % 4) throw new Error(`${spec.name}: section "${section.name}" is not a multiple of 4 bars`);
    const total = section.bars * 16;
    const lanes = beat(section.beat);
    const fill = beat(section.fill);
    const voices = voicesIn(section);
    for (const { line, vary } of voices) if (vary && !varied[line][vary]) throw new Error(`${spec.name}: line ${line} has no variation "${vary}"`);
    const sweeps = lines.map((line, i) => moved.map((knob) => {
      const to = voices.find((v) => v.line === i)?.knobs?.[knob];
      if (to !== undefined && isPoints(to)) {
        if (to.some((point, n) => knobRow(point) < 0 || knobRow(point) >= total || (n > 0 && knobRow(point) <= knobRow(to[n - 1])))) throw new Error(`${spec.name}: ${knob} points in "${section.name}" are out of order or outside it`);
        line.knobs[knob] = to[to.length - 1][1];
        return { knob, points: to, value: (row: number) => knobAt(to, row) };
      }
      const [from, end] = Array.isArray(to) ? to as [number, number] : [to ?? line.knobs[knob], to ?? line.knobs[knob]];
      line.knobs[knob] = end;
      return { knob, points: [] as KnobPoint[], value: (row: number) => from + (end - from) * row / total };
    }));
    const sectionRow = songPatterns.length * ROWS;
    if (new Set(voices.map((v) => v.line)).size < voices.length) throw new Error(`${spec.name}: "${section.name}" plays one line twice; give the second its own entry in lines`);
    if (voices.length > 1) count.together += section.bars;
    // Where no 303 plays, the parts take the coming line's chords.
    const harmony = harmonies[voicesIn(spec.sections.slice(index).find((s) => voicesIn(s).length > 0) ?? playing[playing.length - 1])[0].line];
    for (let p = 0; p < section.bars / 4; p++) {
      const id = `${spec.id}-${songPatterns.length + 1}`;
      const at = (row: number) => p * ROWS + row;
      const channels = lines.map((line, i) => ({
        id: `ch-${i + 1}`, name: line.instrument.name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
        instrumentId: i + 1, color: ['#ec4899', '#22d3ee'][i % 2],
        rows: Array.from({ length: ROWS }, (_, row) => {
          const voice = voices.find((v) => v.line === i);
          if (!voice) return { ...EMPTY };
          // Counted from the song start, as a running sequencer: a 6-step line does not restart with each section.
          const songRow = songPatterns.length * ROWS + row;
          const length = line.cells.length;
          // A variation starts with its first time round in the section.
          const cells = voice.vary ? varied[i][voice.vary] : line.cells;
          const cell = cells[(songRow - Math.floor(sectionRow / length) * length) % cells.length];
          count.rows++;
          if (stepName(cell) !== stepName(line.cells[songRow % length])) count.changed++;
          return { ...cell, note: cell.note && cell.note < 97 ? cell.note + (voice.transpose ?? 0) : cell.note };
        }),
      }));
      DRUM_LANES.forEach((name, lane) => channels.push({
        id: `ch-${lines.length + lane + 1}`, name, muted: false, solo: false, collapsed: false,
        volume: (spec.drumLevels ?? [100, 80, 60, 60])[lane], pan: 0, instrumentId: drumId, color: '#f59e0b',
        rows: Array.from({ length: ROWS }, (_, row) => {
          const inFill = fill.length > 0 && at(row) >= total - 16;
          const [steps, levels = ''] = ((inFill ? fill : lanes)[lane] ?? '').split('/');
          const step = inFill ? row % 16 : at(row);
          const letter = steps[step % (steps.length || 1)] ?? '-';
          const drum = DRUM_LETTERS[spec.kit].indexOf(letter);
          if (drum < 0 && !'-.'.includes(letter)) throw new Error(`${spec.name}: no ${spec.kit} drum "${letter}"`);
          if (drum < 0) return { ...EMPTY };
          const level = Number(levels[step % (levels.length || 1)] ?? 0);
          if (levels && !(level >= 1 && level <= 9)) throw new Error(`${spec.name}: drum volumes "${levels}" are not 1 to 9`);
          const late = row % 2 ? spec.drumSwing?.[lane] ?? 0 : 0;
          return { ...EMPTY, note: DRUM_C + drum, instrument: drumId, ...(levels ? { volume: 0x10 + Math.round(level * 64 / 9) } : {}), ...(late ? { effTyp: 0xe, eff: 0xd0 + late } : {}) };
        }),
      }));
      spec.parts.forEach((part, n) => {
        const plays = sectionsOf(part).includes(section.name) && (part.play || part.kind !== 'riser' || p === section.bars / 4 - 1);
        for (let voice = 0; voice < voicesOf(part); voice++) channels.push({
          id: `ch-${channels.length + 1}`, name: `${parts[n].name}${voicesOf(part) > 1 ? ` ${voice + 1}` : ''}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
          instrumentId: parts[n].id, color: '#8b5cf6',
          rows: part.play ? writtenRows(part.play[section.name]?.[voice], p, parts[n].id) : plays ? partRows(part, voice, harmony, parts[n].id, voices[0]?.transpose ?? 0) : Array.from({ length: ROWS }, () => ({ ...EMPTY })),
        });
      });
      songPatterns.push({ id, name: `${section.name} ${p + 1}`, length: ROWS, channels });
      // A pattern's first and last row, so the next pattern carries on where this one ends, and the points between.
      sweeps.forEach((knobs, channelIndex) => knobs.forEach(({ knob, points, value }) => {
        const between = points.flatMap((point) => (point[2] === 'jump' ? [knobRow(point) - 1, knobRow(point)] : [knobRow(point)])).map((row) => row - p * ROWS);
        const rows = [...new Set([0, ...between.filter((row) => row > 0 && row < ROWS - 1), ROWS - 1])].sort((a, b) => a - b);
        automationCurves.push({
          id: `${id}-${channelIndex}-${knob}`, patternId: id, channelIndex, parameter: `tb303.${knob}`, mode: 'curve', interpolation: 'linear', enabled: true,
          points: rows.map((row) => ({ row, value: Math.round(value(at(row)) * 10000) / 10000 })),
        });
      }));
    }
  }

  const bars = songPatterns.length * 4;
  const seconds = Math.round(bars * 240 / bpm);
  const file = path.join(SONGS, SONG_DIR, `${spec.name}.dbx`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, new Uint8Array(compressProject(JSON.stringify({
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: spec.id, name: dbi?.song?.title ?? spec.title ?? spec.name, author: dbi?.song?.author ?? spec.author ?? '',
      createdAt: DATE, modifiedAt: DATE, version: '1.0.0',
      description: `${spec.description}${spec.source ? ' Arrangement, drums and all other parts by DEViLBOX, not the record\'s.' : ''}${spec.bpmEstimate ? ' The tempo is an estimate.' : ''}`,
    },
    bpm, speed: 6, instruments: [...lines.map((l) => l.instrument), drums, ...parts],
    patterns: songPatterns, sequence: songPatterns.map((p) => (p as { id: string }).id), patternOrder: songPatterns.map((_, i) => i),
    automationCurves, masterEffects: [],
  }))));
  return `${file}: ${bars} bars, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} at ${bpm} BPM, ${automationCurves.length} curves${SONG_DIR !== 'devilbox' ? `, ${Math.round(100 * count.changed / (count.rows || 1))}% of the 303 steps changed, ${count.together} bars with several 303s` : ''}`;
}

const only = process.argv.indexOf('--only') > 0 ? process.argv[process.argv.indexOf('--only') + 1] : '';
const files = readdirSync(SPECS).filter((f) => f.endsWith('.json') && f.includes(only)).sort();
if (files.length === 0) throw new Error(`no spec matches "${only}" in ${SPECS}`);
for (const f of files) console.log(await build(JSON.parse(readFileSync(path.join(SPECS, f), 'utf8')) as Spec));

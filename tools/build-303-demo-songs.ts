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
import { DRUM_CHARACTERS, DRUM_LANE_KEYS, DRUM_VOICE_NAMES, busChain, busFader, channelChain, laneTrim, type DrumLane, type DrumVoice } from './303-drum-characters';
import { PASSED_BEFORE_PLAN_RULES, planFaults, voiceLanes, type VoiceSpec } from './303-voice-lanes';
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
/** A number sets and holds; several values are spread evenly over the section and joined by straight lines. A lane left out holds. */
type LaneMove = number | number[];
/**
 * What the drums do in one section. kick, snare, hats, perc: the lane's channel filter, 0 open to 1 closed (a low-pass,
 * 0.3 is about 4 kHz, 0.5 about 1.4 kHz); the hats close only LANE_CLOSES of it. hatsRes: that filter's resonance on the
 * hats, 0 to 1. wet: lanes (snare, perc) that play on their wet channel through the section; wetFill: only in its last bar.
 */
type DrumMove = Partial<Record<DrumLane | 'hatsRes', LaneMove>> & { wet?: DrumLane[]; wetFill?: DrumLane[]; dirt?: LaneMove };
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
  /** One effect chain per drum lane, on its mixer channel (303-drum-characters.ts), and its moves, by section name. Left out: one bare drum machine. */
  drums?: { character: string; kits?: Partial<Record<DrumLane, 'TR909' | 'TR808'>>; moves?: Record<string, DrumMove> };
  /** Channel volume 0 to 100 of the four drum lanes. */
  drumLevels?: number[];
  /** Ticks (0 to 3, a step has 6) by which every second step of a drum lane comes late. */
  drumSwing?: number[];
  lines: Line[];
  /** Up to four lanes (kick, snare, hats, percussion) of 16 steps a bar; a lane repeats over the section. "kkkk/9595" adds a volume 1 to 9 per step. */
  beats: Record<string, string[]>;
  sections: Section[];
  /** Voice and scratch samples placed by hand (303-voice-lanes.ts). */
  voices?: VoiceSpec;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const [SPEC_DIR, SONG_DIR] = process.argv.includes('--dirty') ? ['tools/303-dirty-songs', 'devilbox/303-dirty']
  : process.argv.includes('--own') ? ['tools/303-own-songs', 'devilbox/303-own']
  : process.argv.includes('--voices') ? ['tools/303-voice-songs', 'devilbox/303-alt']
  : process.argv.includes('--alt') ? ['tools/303-demo-songs-alt', 'devilbox/303-alt'] : ['tools/303-demo-songs', 'devilbox'];
let songDir = SONG_DIR; // a voices spec is written next to its base song
const SPECS = path.join(ROOT, SPEC_DIR);
const SONGS = path.join(ROOT, 'public/data/songs');
const DATE = '2026-12-22T00:00:00.000Z';
const ROWS = 64;
const DRUM_LANES = ['Kick', 'Snare', 'Hats', 'Percussion'];
/**
 * How much of a spec's closed amount a lane's channel low-pass really closes. Hats: owner 2026-12-23, Tidal Lathe (Dirty):
 * at 0.70 closed (about 500 Hz) the hats were "super quiet", at 0.28 "right all the way" (thoughts/spot/hats-level-owner-2026-12-23.md).
 * The TR-808 hats sit higher up, so the same filter takes more of them: measured (tools/303-lane-measure.ts, `filterLoss`)
 * the TR-909 hats lose 2.9 dB at 0.28 and 3.7 dB at 0.30, the TR-808 hats 9.2 dB at 0.28 and 2.5 dB at 0.20. So the
 * TR-808 hats close less, to the same loss. Kick and percussion lose nothing down to 0.65, the snare under 3 dB at 0.5.
 */
const LANE_CLOSES: Record<'TR808' | 'TR909', Record<DrumLane, number>> = {
  TR909: { kick: 1, snare: 1, hats: 0.4, perc: 1 },
  TR808: { kick: 1, snare: 1, hats: 0.27, perc: 1 },
};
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
  const kitName = spec.kit === 'TR909' ? 'TR-909' : 'TR-808';
  const character = spec.drums?.character;
  const moves = spec.drums?.moves ?? {};
  if (character && spec.drumVolume !== undefined) throw new Error(`${spec.name}: drumVolume does nothing beside drums.character (the chains set the level); use drumLevels`);
  if (character && !DRUM_CHARACTERS[character]) throw new Error(`${spec.name}: no drum character "${character}"`);
  for (const name of Object.keys(moves)) if (!spec.sections.some((s) => s.name === name)) throw new Error(`${spec.name}: drums name no section "${name}"`);
  // One drum machine for all lanes (owner 2026-12-23), two when lanes play the other machine (drums.kits). Each lane's
  // chain is on its mixer channel. A snare or percussion lane that a section opens up has a second, wet channel.
  const laneUsed = DRUM_LANE_KEYS.map((_, lane) => Object.values(spec.beats).some((b) => /[a-zA-Z]/.test((b[lane] ?? '').split('/')[0])));
  // Whether a section opens a lane up on this step, and whether any hit of the song lands there: a wet channel without a hit is not made.
  const opensAt = (move: DrumMove, lane: DrumLane, step: number, total: number) => Boolean(move.wet?.includes(lane) || (move.wetFill?.includes(lane) && step >= total - 16));
  const hitsWet = (lane: DrumLane) => spec.sections.some((section) => {
    const total = section.bars * 16, n = DRUM_LANE_KEYS.indexOf(lane);
    const text = (name: string | undefined) => ((name === undefined ? undefined : spec.beats[name])?.[n] ?? '').split('/')[0];
    const [steps, fill] = [text(section.beat), section.fill === undefined ? undefined : text(section.fill)];
    return Array.from({ length: total }, (_, step) => step).some((step) => {
      const inFill = fill !== undefined && step >= total - 16;
      const line = inFill ? fill : steps;
      return /[a-zA-Z]/.test(line[(inFill ? step % 16 : step) % (line.length || 1)] ?? '-') && opensAt(moves[section.name] ?? {}, lane, step, total);
    });
  });
  const wetLanes = !character ? [] : (['snare', 'perc'] as const).filter(hitsWet);
  const laneKit = (lane: DrumLane) => spec.drums?.kits?.[lane] ?? spec.kit;
  const kits = [...new Set([spec.kit, ...DRUM_LANE_KEYS.filter((_, lane) => laneUsed[lane]).map(laneKit)])];
  // The first keeps the drum machine's place after the 303s; a second follows the parts, whose ids stay.
  const kitId = new Map(kits.map((kit, n) => [kit, n === 0 ? drumId : drumId + spec.parts.length + n]));
  // The shared drum group and the parallel dirt send of a character that has them (mixer groups and send bus A).
  const dirty = character && DRUM_CHARACTERS[character].bus && DRUM_CHARACTERS[character].parallel ? DRUM_CHARACTERS[character] : undefined;
  let dirtNow = 1;
  const drums: InstrumentConfig[] = kits.map((kit) => ({ id: kitId.get(kit)!, name: kit === 'TR909' ? 'TR-909' : 'TR-808', type: 'synth', synthType: kit, effects: [], volume: spec.drumVolume ?? -10, pan: 0 }));
  // The drum channels in order: the four lanes, then the wet ones. A wet channel is its lane over again (level, pan, group, send, filter) with the wet chain.
  const drumChannels: { voice: DrumVoice; lane: DrumLane }[] = [...DRUM_LANE_KEYS.map((lane) => ({ voice: lane as DrumVoice, lane })), ...wetLanes.map((lane) => ({ voice: `${lane}Wet` as DrumVoice, lane }))];
  // The channel filter of a drum lane (AutomationPlayer "mixer." targets). The filter keeps its place after a stop,
  // so every lane that plays has its curves in every pattern, moved or not.
  const DRUM_TARGET = { kick: 'mixer.filterPosition', snare: 'mixer.filterPosition', hats: 'mixer.filterPosition', perc: 'mixer.filterPosition', hatsRes: 'mixer.filterResonance' } as const;
  type DrumKey = keyof typeof DRUM_TARGET;
  const laneOf = (key: DrumKey) => DRUM_LANE_KEYS.indexOf(key === 'hatsRes' ? 'hats' : key);
  const drumMoved = !character ? [] : (Object.keys(DRUM_TARGET) as DrumKey[]).filter((key) => laneUsed[laneOf(key)]);
  for (const [name, m] of Object.entries(moves)) for (const key of Object.keys(m)) {
    if (key !== 'wet' && key !== 'wetFill' && !(key === 'dirt' && dirty) && !drumMoved.includes(key as DrumKey)) throw new Error(`${spec.name}: drums in "${name}" move "${key}", which is no lane that plays`);
  }
  const drumNow = Object.fromEntries(drumMoved.map((key) => [key, key === 'hatsRes' ? 0.05 : 0])) as Record<DrumKey, number>; // 0.05 is the filter's resting Q of 1

  const parts = spec.parts.map((part, i) => partInstrument(part, drumId + 1 + i));
  const faults = spec.voices && !PASSED_BEFORE_PLAN_RULES.includes(spec.name) ? planFaults(spec.voices, bpm) : [];
  if (faults.length) throw new Error(`${spec.name}: voices and scratches break the plan rules:\n  ${faults.join('\n  ')}`);
  const voice = spec.voices && voiceLanes(spec.voices, drumId + spec.parts.length + kits.length, bpm);
  for (const part of spec.parts) for (const name of sectionsOf(part)) if (!spec.sections.some((s) => s.name === name)) throw new Error(`${spec.name}: ${part.sound} names no section "${name}"`);
  const harmonies = lines.map((line) => harmonyOf(line.cells));
  const playing = spec.sections.filter((s) => voicesIn(s).length > 0);

  const moved = [...new Set([...spec.sections.flatMap((s) => voicesIn(s).flatMap((v) => Object.keys(v.knobs ?? {}))), ...(voice?.roomTurns.length ? ['volume'] : [])])] as Knob[];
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
    const sectionStart = songPatterns.length * ROWS;
    // The 303 makes room for the voice hook: its volume steps back while the hook plays (303-voice-lanes.ts).
    const withRoom = <T extends { knob: Knob; value: (row: number) => number }>(sweep: T) => (sweep.knob !== 'volume' || !voice?.roomTurns.length ? { ...sweep, turns: [] as number[] }
      : { ...sweep, value: (row: number) => sweep.value(row) * voice.roomAt(sectionStart + row), turns: voice.roomTurns.map((row) => row - sectionStart) });
    const sweeps = lines.map((line, i) => moved.map((knob) => withRoom((() => {
      const to = voices.find((v) => v.line === i)?.knobs?.[knob];
      if (to !== undefined && isPoints(to)) {
        if (to.some((point, n) => knobRow(point) < 0 || knobRow(point) >= total || (n > 0 && knobRow(point) <= knobRow(to[n - 1])))) throw new Error(`${spec.name}: ${knob} points in "${section.name}" are out of order or outside it`);
        line.knobs[knob] = to[to.length - 1][1];
        return { knob, points: to, value: (row: number) => knobAt(to, row) };
      }
      const [from, end] = Array.isArray(to) ? to as [number, number] : [to ?? line.knobs[knob], to ?? line.knobs[knob]];
      line.knobs[knob] = end;
      return { knob, points: [] as KnobPoint[], value: (row: number) => from + (end - from) * row / total };
    })())));
    const move = moves[section.name] ?? {};
    // The parallel dirt amount of the section, written as send A values on the drum lanes (the pattern mix column).
    const dirtTo = move.dirt ?? dirtNow;
    const dirtValues = Array.isArray(dirtTo) ? dirtTo : [dirtTo, dirtTo];
    if (dirtValues.length < 2 || dirtValues.some((v) => !(v >= 0 && v <= 1))) throw new Error(`${spec.name}: drums dirt in "${section.name}" is not 0 to 1`);
    dirtNow = dirtValues[dirtValues.length - 1];
    const dirtAt = (row: number): number => {
      const x = Math.min(dirtValues.length - 1, row * (dirtValues.length - 1) / total), n = Math.min(dirtValues.length - 2, Math.floor(x));
      return dirtValues[n] + (dirtValues[n + 1] - dirtValues[n]) * (x - n);
    };
    const drumSweeps = drumMoved.map((key) => {
      const to = move[key];
      const values = to === undefined ? [drumNow[key], drumNow[key]] : Array.isArray(to) ? to : [to, to];
      if (values.length < 2 || values.some((v) => !(v >= 0 && v <= 1))) throw new Error(`${spec.name}: drums ${key} in "${section.name}" is not 0 to 1`);
      drumNow[key] = values[values.length - 1];
      const turns = values.map((_, n) => Math.round(n * total / (values.length - 1)));
      const value = (row: number): number => {
        const n = Math.min(values.length - 2, Math.max(0, turns.findIndex((turn) => turn > row) - 1));
        return values[n] + (values[n + 1] - values[n]) * (row - turns[n]) / (turns[n + 1] - turns[n]);
      };
      return { key, lane: laneOf(key), turns, value };
    });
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
      drumChannels.forEach(({ voice: drumVoice, lane: key }, n) => {
        const lane = DRUM_LANE_KEYS.indexOf(key);
        channels.push({
          id: `ch-${lines.length + n + 1}`, name: n < 4 ? DRUM_LANES[lane] : DRUM_VOICE_NAMES[drumVoice], muted: false, solo: false, collapsed: false,
          volume: (spec.drumLevels ?? [100, 80, 60, 60])[lane], pan: Math.round((character && DRUM_CHARACTERS[character].pan[key as 'hats' | 'perc']) || 0), instrumentId: kitId.get(laneKit(key))!, color: '#f59e0b',
          rows: Array.from({ length: ROWS }, (_, row) => {
            const inFill = fill.length > 0 && at(row) >= total - 16;
            const [steps, levels = ''] = ((inFill ? fill : lanes)[lane] ?? '').split('/');
            const step = inFill ? row % 16 : at(row);
            const letter = steps[step % (steps.length || 1)] ?? '-';
            const drum = DRUM_LETTERS[laneKit(key)].indexOf(letter);
            if (drum < 0 && !'-.'.includes(letter)) throw new Error(`${spec.name}: no ${spec.kit} drum "${letter}"`);
            if (drum < 0) return { ...EMPTY };
            const level = Number(levels[step % (levels.length || 1)] ?? 0);
            if (levels && !(level >= 1 && level <= 9)) throw new Error(`${spec.name}: drum volumes "${levels}" are not 1 to 9`);
            const late = row % 2 ? spec.drumSwing?.[lane] ?? 0 : 0;
            // A hit plays on the lane's wet channel where the section opens it up, else on the lane's own.
            const wet = wetLanes.includes(key as 'snare' | 'perc') && opensAt(move, key, at(row), total);
            if (wet !== n >= 4) return { ...EMPTY };
            return { ...EMPTY, note: DRUM_C + drum, instrument: kitId.get(laneKit(key))!, ...(levels ? { volume: 0x10 + Math.round(level * 64 / 9) } : {}), ...(late ? { effTyp: 0xe, eff: 0xd0 + late } : {}) };
          }).map((cell, row) => (dirty && row % 4 === 0 ? { ...cell, sendA: Math.round(255 * dirty.parallel!.send[key] * dirtAt(at(row))) } : cell)),
        });
      });
      spec.parts.forEach((part, n) => {
        const plays = sectionsOf(part).includes(section.name) && (part.play || part.kind !== 'riser' || p === section.bars / 4 - 1);
        for (let voice = 0; voice < voicesOf(part); voice++) channels.push({
          id: `ch-${channels.length + 1}`, name: `${parts[n].name}${voicesOf(part) > 1 ? ` ${voice + 1}` : ''}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
          instrumentId: parts[n].id, color: '#8b5cf6',
          rows: part.play ? writtenRows(part.play[section.name]?.[voice], p, parts[n].id) : plays ? partRows(part, voice, harmony, parts[n].id, voices[0]?.transpose ?? 0) : Array.from({ length: ROWS }, () => ({ ...EMPTY })),
        });
      });
      for (const lane of voice?.rows(songPatterns.length) ?? []) channels.push({
        id: `ch-${channels.length + 1}`, name: lane.name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
        instrumentId: voice!.instruments[0].id, color: '#8b5cf6', rows: lane.rows,
      });
      songPatterns.push({ id, name: `${section.name} ${p + 1}`, length: ROWS, channels });
      // A pattern's first and last row, so the next pattern carries on where this one ends, and the points between.
      sweeps.forEach((knobs, channelIndex) => knobs.forEach(({ knob, points, value, turns }) => {
        const between = [...points.flatMap((point) => (point[2] === 'jump' ? [knobRow(point) - 1, knobRow(point)] : [knobRow(point)])), ...turns].map((row) => row - p * ROWS);
        const rows = [...new Set([0, ...between.filter((row) => row > 0 && row < ROWS - 1), ROWS - 1])].sort((a, b) => a - b);
        automationCurves.push({
          id: `${id}-${channelIndex}-${knob}`, patternId: id, channelIndex, parameter: `tb303.${knob}`, mode: 'curve', interpolation: 'linear', enabled: true,
          points: rows.map((row) => ({ row, value: Math.round(value(at(row)) * 10000) / 10000 })),
        });
      }));
      // Effect knobs of the voices (VoiceSample.lanes), on the channel of the lane that plays the sample. Lane bars are song bars.
      for (const { parameter, lane, turns, value } of voice?.fxLanes ?? []) {
        const rows = [...new Set([0, ...turns.map((turn) => turn - sectionRow - p * ROWS).filter((row) => row > 0 && row < ROWS - 1), ROWS - 1])].sort((a, b) => a - b);
        automationCurves.push({
          id: `${id}-${parameter}`, patternId: id, channelIndex: channels.length - Object.keys(spec.voices!.lanes).length + lane, parameter, mode: 'curve', interpolation: 'linear', enabled: true,
          points: rows.map((row) => ({ row, value: Math.round(value(sectionRow + at(row)) * 10000) / 10000 })),
        });
      }
      const drumCurve = (channel: number, parameter: string, points: Array<{ row: number; value: number }>) => automationCurves.push({
        id: `${id}-drum${channel}-${parameter.split('.')[1]}`, patternId: id, channelIndex: lines.length + channel, parameter, mode: 'curve', interpolation: 'linear', enabled: true, points,
      });
      for (const { key, lane, turns, value } of drumSweeps) {
        const rows = [...new Set([0, ...turns.map((turn) => turn - p * ROWS).filter((row) => row > 0 && row < ROWS - 1), ROWS - 1])].sort((a, b) => a - b);
        const points = rows.map((row) => {
          const closed = Math.round(value(at(row)) * 10000) / 10000;
          // A filter lane is 0 high-pass, 0.5 off, 1 low-pass; the specs only close the low-pass.
          return { row, value: DRUM_TARGET[key] === 'mixer.filterPosition' ? Math.round((0.5 + closed * LANE_CLOSES[laneKit(key as DrumLane)][key as DrumLane] / 2) * 100000) / 100000 : closed };
        });
        // The lane's channel and, for its filter, the lane's wet channel.
        drumChannels.forEach((c, channel) => { if (c.lane === DRUM_LANE_KEYS[lane] && (channel < 4 || key !== 'hatsRes')) drumCurve(channel, DRUM_TARGET[key], points); });
      }
    }
  }

  const bars = songPatterns.length * 4;
  const seconds = Math.round(bars * 240 / bpm);
  const file = path.join(SONGS, songDir, `${spec.name}.dbx`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, new Uint8Array(compressProject(JSON.stringify({
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: spec.id, name: dbi?.song?.title ?? spec.title ?? spec.name, author: dbi?.song?.author ?? spec.author ?? '',
      createdAt: DATE, modifiedAt: DATE, version: '1.0.0',
      description: `${spec.description}${spec.source ? ' Arrangement, drums and all other parts by DEViLBOX, not the record\'s.' : ''}${spec.bpmEstimate ? ' The tempo is an estimate.' : ''}`,
    },
    bpm, speed: 6, instruments: [...lines.map((l) => l.instrument), drums[0], ...parts, ...drums.slice(1), ...(voice?.instruments ?? [])],
    patterns: songPatterns, sequence: songPatterns.map((p) => (p as { id: string }).id), patternOrder: songPatterns.map((_, i) => i),
    automationCurves, masterEffects: [],
    ...(character ? { mixer: {
      channels: [...lines.map(() => ({})), ...drumChannels.map(({ voice: drumVoice, lane }) => ({
        ...(dirty ? { outputGroup: 1, sendLevels: [dirty.parallel!.send[lane], 0, 0, 0, 0, 0] } : {}),
        insertEffects: laneUsed[DRUM_LANE_KEYS.indexOf(lane)] ? channelChain(character, drumVoice, bpm, laneKit(lane), laneTrim(character, drumVoice, laneKit(lane), spec.kit)) : [],
      }))],
      groups: dirty ? [{ id: 1, name: 'Drums', volume: busFader(character), pan: 0, muted: false, soloed: false, insertEffects: busChain(character, 'bus', bpm) }] : [],
      sendBuses: dirty ? [{ name: 'Drum dirt', volume: busFader(character), muted: false, effects: busChain(character, 'parallel', bpm) }] : [],
      delayCompensation: false,
    } } : {}),
  }))));
  return `${file}: ${bars} bars, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} at ${bpm} BPM, ${automationCurves.length} curves${SONG_DIR !== 'devilbox' ? `, ${Math.round(100 * count.changed / (count.rows || 1))}% of the 303 steps changed, ${count.together} bars with several 303s` : ''}`;
}

const only = process.argv.indexOf('--only') > 0 ? process.argv[process.argv.indexOf('--only') + 1] : '';
const files = readdirSync(SPECS).filter((f) => f.endsWith('.json') && f.includes(only)).sort();
if (files.length === 0) throw new Error(`no spec matches "${only}" in ${SPECS}`);
// A spec with "base" (a path under tools/) is that spec with its own fields on top: the same 303 lines, drums and sections.
const read = (file: string): Spec & { base?: string } => JSON.parse(readFileSync(file, 'utf8'));
for (const f of files) {
  const { base, ...own } = read(path.join(SPECS, f));
  if (base && SPEC_DIR === 'tools/303-voice-songs') songDir = base.startsWith('303-own-songs/') ? 'devilbox/303-own' : 'devilbox/303-alt';
  console.log(await build(base ? { ...read(path.join(ROOT, 'tools', base)), ...own } : own));
}

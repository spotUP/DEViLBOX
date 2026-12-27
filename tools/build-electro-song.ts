/**
 * Builds the electro demo song "Duty Cycle" (public/data/songs/devilbox/Duty Cycle.dbx): robotic and monotonic. One root
 * note (D) for the whole song; the WobbleBass preset "Electro Zap" plays one two-bar riff over a TR-808, and the
 * arrangement is layers, filter and FM sweeps, dirt and echo sends. No chords, no melody (owner, 2026-12-23).
 * Run: npx tsx --tsconfig tsconfig.app.json tools/build-electro-song.ts
 * The song is the data below. The drum chain shape (lane chains, drum group, parallel dirt on send A, section moves)
 * is the one of the dirty 303 songs (tools/303-drum-characters.ts); levels are measured by tools/electro-song-measure.ts.
 * All material is original.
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

export const NAME = 'Duty Cycle';
export const BPM = 128;
export const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public/data/songs/devilbox', `${NAME}.dbx`);
const DATE = '2026-12-23T00:00:00.000Z';
const ROWS = 64;
const EMPTY: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

// ---- sound ---------------------------------------------------------------------------------------------------------

type Fx = [string, number, Record<string, number | string>];
const sat = (drive: number, tone: number): Fx => ['TapeSaturation', 100, { drive, tone }];
const dist = (drive: number, wet = 100): Fx => ['Distortion', wet, { drive, oversample: '2x' }];
const cheb = (order: number, wet: number): Fx => ['Chebyshev', wet, { order, oversample: '2x' }];
const eq = (low: number, mid: number, high: number, lowFrequency: number, highFrequency: number): Fx => ['EQ3', 100, { low, mid, high, lowFrequency, highFrequency }];
const hp = (frequency: number): Fx => ['Filter', 100, { type: 'highpass', frequency, rolloff: -12, Q: 1, gain: 0 }];
const lp = (frequency: number): Fx => ['Filter', 100, { type: 'lowpass', frequency, rolloff: -12, Q: 1, gain: 0 }];
const verb = (decay: number, wet: number, preDelay: number): Fx => ['Reverb', wet, { decay, preDelay }];
const echo = (beats: number, feedback: number, wet: number): Fx => ['FeedbackDelay', wet, { beats, feedback }];
const ping = (beats: number, feedback: number, wet: number): Fx => ['PingPongDelay', wet, { beats, feedback }];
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
const LANE_LEVEL = [100, 62, 36, 40];
/** dB on top of the kick's input level: harder into its saturation, and the kick above the other lanes. */
const KICK_DRIVE = 2;
const LANES: DrumLane[] = ['kick', 'snare', 'hats', 'perc'];

interface Part { name: string; sound: string; volume: number; pan?: number; chain: Fx[] }
/** In channel order: the bass, then the four drum lanes, then the three machine voices. The bass volume is measured against the kick. */
export const PARTS: Record<'zap' | 'robot' | 'blip' | 'laser', Part> = {
  zap: { name: 'Electro Zap bass', sound: 'WobbleBass/Electro Zap', volume: -20, chain: [hp(30), sat(30, 9000), comp(-18, 3, 0.01, 0.12)] },
  robot: { name: 'Robot voice', sound: 'FormantSynth/Robot Talk', volume: -18.5, chain: [hp(250), dist(0.2, 40), ping(0.75, 0.3, 18)] },
  blip: { name: 'Blip', sound: 'Synth/Square Lead', volume: -24.5, pan: 24, chain: [hp(400), echo(0.75, 0.45, 30)] },
  laser: { name: 'Laser zap', sound: 'FMSynth/Laser Zap', volume: -21.5, pan: -26, chain: [echo(0.5, 0.55, 40)] },
};
/** Send B: a stereo echo for snare and percussion, opened and closed per section. */
const ECHO_BUS: Fx[] = [hp(400), ping(0.75, 0.5, 100), lp(4500)];
const ECHO_SEND: Partial<Record<DrumLane, number>> = { snare: 0.35, perc: 0.5 };
const effects = (key: string, chain: Fx[]): EffectConfig[] => chain.map(([type, wet, { beats, ...parameters }], n) => ({
  id: `${key}-${n + 1}`, category: 'tonejs', type, enabled: true, wet,
  parameters: beats === undefined ? parameters : { time: Math.round(Number(beats) * 60000 / BPM) / 1000, ...parameters },
} as EffectConfig));

// ---- notes ---------------------------------------------------------------------------------------------------------
// One string per voice, 16 steps a bar: a note, "=" holds, "." rests, "|" is for the eye (tools/303-demo-parts.ts).
// Every part stays on D; the bass alone touches C once every two bars. The bass rests where the kick hits.
// Written D-3 sounds at 73 Hz (the preset plays one octave down, its sub two).

const R = '. . . . . . . . . . . . . . . .';
/** Eight bars: the two-bar riff, with the eighth bar replaced (a stutter, or a rest for a drop-out). */
const eight = (a: string, b: string, last: string): string => [a, b, a, b, a, b, a, last].join(' | ');
const B1 = '. . D-3 . D-3 = . D-4 . D-3 . D-3 = . D-3 D-4', B2 = '. . D-3 . D-3 = . D-4 . D-3 . D-3 . . C-3 .';
const H1 = '. . D-3 . D-3 D-4 . D-4 . D-3 . D-3 D-4 . D-3 D-4', H2 = '. . D-3 . D-3 D-4 . D-4 . D-3 . D-3 . . C-3 .';
const GALLOP = '. D-3 D-3 . D-3 D-3 . D-3 . D-3 . D-3 D-3 . D-3 .';
const STUTTER = '. . D-3 . D-3 . . D-3 D-3 . D-3 D-3 D-3 D-3 D-3 .';
const ZAP = {
  enter: '. . D-3 . D-3 = . . . . . D-3 = . . .',
  riff: `${eight(B1, B2, STUTTER)} | ${eight(B1, B2, R)}`,
  talk: `${eight(B1, B2, STUTTER)} | ${eight(B1, B2, STUTTER)}`,
  gallop: `${eight(GALLOP, GALLOP, R)} | ${eight(GALLOP, GALLOP, STUTTER)}`,
  gallopEnd: eight(GALLOP, GALLOP, STUTTER),
  pulse: 'D-3 . D-3 . D-3 . D-3 . D-3 . D-3 . D-3 . D-3 .',
  hard: `${eight(H1, H2, STUTTER)} | ${eight(H1, H2, R)}`,
  hardEnd: eight(H1, H2, STUTTER),
  out: `${B1} | ${B2}`,
};
const SAY = 'D-4 = . D-4 . D-4 = . . . . . . . . .';
const ROBOT = { call: `${R} | ${SAY}`, every: SAY, hard: `${R} | D-4 = . D-4 . D-4 = . . . D-4 . D-4 . . .` };
const BLIP = '. . . D-6 . . . . . . . D-6 . . D-6 .';
const LASER = `${R} | ${R} | ${R} | . . . . . . . . . . . . D-6 . D-6 .`;
/** A sixteen-bar section: the voice enters at bar nine, so the layers change every eight bars. */
const late = (voice: string): string => {
  const steps = voice.split(/[\s|]+/).filter(Boolean);
  return [...Array<string>(128).fill('.'), ...Array.from({ length: 128 }, (_, i) => steps[i % steps.length])].join(' ');
};

// ---- drums ---------------------------------------------------------------------------------------------------------
// One bar per token, "steps/volumes 1 to 9". k kick, s snare, h closed hat, o open hat, c clap, r rimshot, b cowbell.
// A beat is four bars; every eighth bar is a fill (stutter, roll or drop-out).

const DRUM_LETTERS = 'kshocrvbCamg';
const DRUM_C = 49;
const KA = 'k--k------k-----', KB = 'k-----k---k--k--', KC = 'k-----k---k-----', KD = 'k--k------k--k--';
const S = '----s-------s---', NO = '----------------';
const H = 'hhhhhhhhhhhhhhhh/7353735373537353', HO = 'hhhhhhhhhhhhhhoh/7353735373537363', HI = 'h-h-h-h-h-h-h-h-/7-4-7-4-7-4-7-4-';
const P = '--b----b--b---b-', PC = '--b-c--b--b-c-b-', PI = '------r------r--', PR = 'r--r--r--r--r--r/7--5--5--7--5--5';
const four = (bar: string): string[] => [bar, bar, bar, bar];
const BEATS: Record<string, string[][]> = {
  intro: [[KA, KB, KA, KB], four(NO), four(HI), four(PI)],
  half: [[KA, KB, KA, KB], four(S), four(HI), four(P)],
  main: [[KA, KB, KA, KB], four(S), [H, H, H, HO], [P, PC, P, PC]],
  big: [[KA, KB, KA, KB], four(S), [H, HO, H, HO], four(PC)],
  b: [[KC, KD, KC, KD], four(S), [H, H, H, HO], four(PR)],
  break: [four(NO), four(NO), four(HI), four(PR)],
  out: [[KA, KB, KA, NO], [S, S, S, NO], [HI, HI, HI, NO], [PI, PI, PI, NO]],
};
const FILLS: Record<string, string[]> = {
  stutter: ['k-----k---------', '----s-----s-ssss/----9-----7-5679', 'h-h-h-h-h-------', '--b---b-bb-b-bbb/--7---7-56-7-579'],
  roll: ['k---------------', 's-s-s-s-ssssssss/3-4-5-6-56677899', NO, '------------c-c-'],
  drop: ['k---------------', NO, NO, '--------b-b-bbbb/--------5-6-6789'],
};

// ---- arrangement ---------------------------------------------------------------------------------------------------
// Four bars a pattern. Pairs are [from, to] over the section. dirt, echo: sends A and B, 0 to 1. hats: channel
// low-pass, 0 open to 1 closed. cutoff in Hz, fm and wobble in percent, of the Electro Zap bass.
// fills: one per eight bars, in turn; the bass line of the section is written to match (stutter or rest).

type Pair = [number, number];
interface Section {
  name: string; patterns: number; beat: string; fills?: string[]; dirt: Pair; echo?: Pair;
  wet?: DrumLane[]; wetFill?: DrumLane[]; hats?: Pair;
  zapKnobs?: { cutoff?: Pair; fm?: Pair; wobble?: Pair };
  zap?: string; robot?: string; blip?: string; laser?: string;
}
export const SECTIONS: Section[] = [
  { name: 'Boot', patterns: 2, beat: 'intro', fills: ['drop'], dirt: [0.2, 0.3], wet: ['perc'], hats: [0.7, 0.2], blip: BLIP, laser: LASER },
  { name: 'Bass on', patterns: 2, beat: 'half', fills: ['stutter'], dirt: [0.3, 0.6], wetFill: ['snare'], hats: [0.2, 0], zapKnobs: { cutoff: [180, 500], fm: [35, 70] }, zap: ZAP.enter },
  { name: 'Riff', patterns: 4, beat: 'main', fills: ['stutter', 'drop'], dirt: [0.6, 0.6], wetFill: ['snare'], zapKnobs: { cutoff: [500, 650] }, zap: ZAP.riff, blip: late(BLIP) },
  { name: 'Robot', patterns: 4, beat: 'main', fills: ['stutter', 'roll'], dirt: [0.6, 0.8], echo: [0, 0.6], wetFill: ['snare', 'perc'], zapKnobs: { cutoff: [650, 800], fm: [70, 85] }, zap: ZAP.talk, robot: ROBOT.call, laser: late(LASER) },
  { name: 'Gallop', patterns: 4, beat: 'b', fills: ['drop', 'stutter'], dirt: [0.5, 0.6], echo: [0.2, 0.2], wet: ['snare'], zapKnobs: { cutoff: [400, 700], fm: [50, 90], wobble: [70, 95] }, zap: ZAP.gallop, laser: late(LASER) },
  { name: 'Gallop talk', patterns: 2, beat: 'b', fills: ['roll'], dirt: [0.6, 0.75], echo: [0.3, 0.8], wet: ['snare'], zapKnobs: { cutoff: [700, 900], fm: [90, 95] }, zap: ZAP.gallopEnd, robot: ROBOT.call, blip: BLIP },
  { name: 'Breakdown', patterns: 2, beat: 'break', fills: ['roll'], dirt: [0.2, 0.8], echo: [0.8, 0.4], wet: ['perc'], hats: [0.8, 0.1], zapKnobs: { cutoff: [150, 900], fm: [20, 90], wobble: [40, 90] }, zap: ZAP.pulse, robot: ROBOT.every },
  { name: 'Return', patterns: 4, beat: 'big', fills: ['stutter', 'drop'], dirt: [0.75, 0.75], echo: [0.3, 0.3], wetFill: ['snare', 'perc'], zapKnobs: { cutoff: [650, 900], fm: [85, 85], wobble: [85, 85] }, zap: ZAP.hard, robot: ROBOT.hard, blip: late(BLIP) },
  { name: 'Overload', patterns: 2, beat: 'big', fills: ['roll'], dirt: [0.75, 0.75], echo: [0.3, 0.7], wet: ['snare'], zapKnobs: { cutoff: [900, 1000], fm: [85, 95] }, zap: ZAP.hardEnd, robot: ROBOT.hard, blip: BLIP, laser: LASER },
  { name: 'Shutdown', patterns: 2, beat: 'out', dirt: [0.6, 0.2], wet: ['perc'], hats: [0, 0.8], zapKnobs: { cutoff: [600, 120], fm: [70, 20], wobble: [70, 40] }, zap: ZAP.out, laser: LASER },
];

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
  const keys = Object.keys(PARTS) as (keyof typeof PARTS)[];
  // Ids: the bass, the four drum lanes, the two wet drum voices, then the machine voices.
  const partId = (key: keyof typeof PARTS) => (key === 'zap' ? 1 : keys.indexOf(key) + 7);
  const part = Object.fromEntries(keys.map((key) => [key, {
    ...partInstrument({ kind: 'melody', sound: PARTS[key].sound, volume: PARTS[key].volume }, partId(key)), name: PARTS[key].name, effects: effects(key, PARTS[key].chain),
  }])) as Record<keyof typeof PARTS, InstrumentConfig>;
  const voices: DrumVoice[] = [...LANES, 'snareWet', 'percWet'];
  const drumId = (voice: DrumVoice) => 2 + voices.indexOf(voice);
  const drums = voices.map((voice): InstrumentConfig => ({
    id: drumId(voice), name: `TR-808 ${DRUM_VOICE_NAMES[voice]}`, type: 'synth', synthType: 'TR808',
    effects: drumChain(CHARACTER, voice, BPM, 'TR808', LANE_TRIM[voice]),
    volume: Math.round((-10 + DRUM_INPUT.TR808[voice.replace('Wet', '') as DrumLane] + (voice === 'kick' ? KICK_DRIVE : 0)) * 10) / 10, pan: 0,
  } as InstrumentConfig));

  const preset = (part.zap as unknown as { wobbleBass: Block }).wobbleBass;
  const now = { cutoff: preset.filter.cutoff, fm: preset.fm.amount, wobble: preset.wobbleLFO.amount, hats: 0 };
  const patterns: { id: string; name: string; length: number; channels: unknown[] }[] = [];
  const automationCurves: unknown[] = [];
  for (const section of SECTIONS) {
    const total = section.patterns * ROWS;
    const move = (key: keyof typeof now, pair: Pair | undefined): Pair => {
      const [from, to] = pair ?? [now[key], now[key]];
      now[key] = to;
      return [from, to];
    };
    const moves = { cutoff: move('cutoff', section.zapKnobs?.cutoff), fm: move('fm', section.zapKnobs?.fm), wobble: move('wobble', section.zapKnobs?.wobble), hats: move('hats', section.hats) };
    const at = ([from, to]: Pair, row: number): number => from + (to - from) * row / (total - 1);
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
      const written = (key: keyof typeof PARTS, voice: string | undefined) => channel(PARTS[key].name, partId(key), writtenRows(voice, p, partId(key)), 100, PARTS[key].pan ?? 0, key === 'zap' ? '#ec4899' : '#8b5cf6');

      written('zap', section.zap);
      // The player holds a knob where a curve left it, so every pattern states every moved knob.
      for (const knob of ['cutoff', 'fm', 'wobble'] as const) curve(0, ZAP_KNOBS[knob].parameter, (row) => laneValue(part.zap, knob, at(moves[knob], row)));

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
          const isWet = (lane === 'snare' || lane === 'perc') && (section.wet?.includes(lane) || (section.wetFill?.includes(lane) && fill && bar === 3));
          const level = Number(levels[step]);
          return { ...EMPTY, note: DRUM_C + drum, instrument: drumId(isWet ? `${lane}Wet` as DrumVoice : lane), ...(level ? { volume: 0x10 + Math.round(level * 64 / 9) } : {}), ...sends };
        }), LANE_LEVEL[n], lane === 'hats' || lane === 'perc' ? DRUM_CHARACTERS[CHARACTER].pan[lane] : 0, '#f59e0b');
        // Channel filter: 0.5 is off, 1 is the low-pass closed.
        curve(1 + n, 'mixer.filterPosition', (row) => 0.5 + (lane === 'hats' ? at(moves.hats, row) : 0) / 2);
      });
      curve(3, 'mixer.filterResonance', () => 0.05);

      written('robot', section.robot);
      written('blip', section.blip);
      written('laser', section.laser);
      patterns.push({ id, name: `${section.name} ${p + 1}`, length: ROWS, channels });
    }
  }

  const send = DRUM_CHARACTERS[CHARACTER].parallel!.send;
  return {
    format: 'devilbox-song', version: APP_VERSION,
    metadata: {
      id: 'duty-cycle', name: NAME, author: 'DEViLBOX', createdAt: DATE, modifiedAt: DATE, version: '1.0.0',
      description: 'Robotic one-note electro on D at 128 BPM. The WobbleBass preset Electro Zap plays one riff over a TR-808 with its own drum group, parallel dirt and an echo send; layers, filter and FM make the arrangement.',
    },
    bpm: BPM, speed: 6, instruments: [part.zap, ...drums, part.robot, part.blip, part.laser],
    patterns, sequence: patterns.map((p) => p.id), patternOrder: patterns.map((_, i) => i),
    automationCurves, masterEffects: [],
    mixer: {
      channels: [{}, ...LANES.map((lane) => ({ outputGroup: 1, sendLevels: [send[lane], 0, 0, 0, 0, 0] })), {}, {}, {}],
      groups: [{ id: 1, name: 'Drums', volume: busFader(CHARACTER, BUS_TRIM), pan: 0, muted: false, soloed: false, insertEffects: busChain(CHARACTER, 'bus', BPM) }],
      sendBuses: [
        { name: 'Drum dirt', volume: busFader(CHARACTER, BUS_TRIM), muted: false, effects: busChain(CHARACTER, 'parallel', BPM) },
        { name: 'Echo', volume: 0.7, muted: false, effects: effects('echo-bus', ECHO_BUS) },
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

/**
 * writeFm1DubSong - the DUB-1 generator's piece as an ordinary tracker song: DUB-1 instruments (one per engine
 * voice, each carrying the piece's parameter vector and chord pool) and the generator's events quantized into
 * pattern cells. Playback is the normal tracker path; there is no DUB-1 song player.
 *
 * Timing: a note sits on the row at or before its frame, with an EDx note delay for the ticks after the row start
 * (swing and late hats keep their offset to one tick, SPEED 6). Note-offs have no delay form and take the
 * nearest row. The song is long enough to hold its last event (the outro's tail included).
 *
 * Song faders: the generator taps the engine's six part faders (intro/main/outro builds and fades). Each lane's
 * volume column carries its part's fader: note volumes are velocity x fader, and a fader move during a note's life
 * (up to the channel's next note or OFF) writes the note's velocity x the new fader on that row, which the engine
 * applies to the held note. The tracker plays the voices outside Song mode, so the engine applies no fader of its
 * own. A DUB-1 note carries its volume as velocity and later cells scale it (gain = cell / note volume), so a note
 * struck at fader 0 that the fader raises later is written at volume 01 (a note at 00 could never be raised); a
 * note silent for its whole life is not written. No note cell has volume 00.
 *
 * The sidechain duck: each instrument runs its own engine (one per channel, for the channel strips), and the
 * worklet forwards every kick to the other DUB-1 engines, so the chord, pings and bass duck as in one engine.
 *
 * Two notes of one lane inside one row (a chord restruck within a sixteenth, a ping and its echo-loop retrigger):
 * the later note goes to an extra channel of that lane ("Chord 2"), made only when a row needs it, with its own
 * EDx delay. Both notes start at their own tick and the earlier one keeps ringing, as in the machine, where each
 * voice rings on in the engine; an EDx-delayed copy on the next free row would move the note in time, and keeping
 * one cell would drop a note.
 *
 * Note-offs: only the bass gate writes OFFs. The generator's chord OFFs (Song mode's stab ends) are not written:
 * a DUB-1 stab rings out on the device, and a tracker OFF cuts it. An OFF typed by hand still cuts.
 *
 * The song state: what Song mode moves besides notes and faders is tapped as parameter moves and written as step
 * automation lanes `fm1dub.<index>`, which the channel's instrument (every channel names its own) applies to its
 * engine before the row's notes. The Song params (index.songFirst on) are the engine's song terms as knobs:
 * - Song Cutoff (song_co, the intro's filter opening) and Song Throw (a stab thrown into the echo, per stab: the
 *   machine's own throws and the outro's) and Song Throw Level (ours: the throw's echo scaled, written at
 *   the piece's FM1DUB_THROW_LEVEL so a throw lands ~+2.5 dB over an unthrown stab, not the firmware's 9-13) on the
 *   chord channels.
 * - Song Noise Echo (song_nthr, the outro's noise into the echo) on the Noise channel.
 * - Song Echo Send (song_wet), Song Arc and Song Arc Depth (arc and its depth sl_ds: the chord filter, reverb send,
 *   cloud density, echo colour, wow) on every channel.
 * The 1.6.0 glides are written as lanes on the knob each glide moves (the piece's own value + the glide), on every
 * channel. A lane holds its value until the next point; before the first move it is the knob's own value.
 *
 * The noise part: one held note on the Noise lane from row 0 plays the engine's noise voice (the shim runs the
 * sequencer's sixteenth clock and gate for it, as PLAY does); its fader rides on the lane's volume column like the
 * other parts'.
 * */

import type { InstrumentConfig } from '@typedefs/instrument';
import type { ChannelData, Pattern, TrackerCell } from '@typedefs/tracker';
import type { AutomationCurve } from '@typedefs/automation';
import type { SongToApply } from '@/lib/song/applySong';
import { openSavedSong } from '@/lib/song/openSong';
import { midiToXMNote } from '@/lib/xmConversions';
import { emptyCell } from '@/lib/uprough/songFile';
import { FM1DUB_EV, loadFm1DubWasmData, type Fm1DubSong, type Fm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import { FM1DUB_KIT_NOTES, FM1DUB_VOICE, FM1DUB_VOICES } from '@/engine/fm1dub/fm1dubParams';

const ROWS = 64;
const SPEED = 6;
const ROWS_PER_BEAT = 4;
const RATE = 44100;
const NOTE_OFF = 97;
const VOLUME_BASE = 0x10; // XM volume column: 0x10-0x50 = volume 0-64

/** Instrument ids (1-based) */
const INST = { chord: 1, ping1: 2, bass: 6, kit: 7, noise: 8 } as const;
const DRUM_LANES = ['Kick', 'Shaker', 'Open Hat', 'Rim', 'Clap'] as const;
const LANES = ['Chord', 'Ping 1', 'Ping 2', 'Ping 3', 'Ping 4', 'Bass', ...DRUM_LANES, 'Noise'] as const;
const LANE = { chord: 0, ping1: 1, bass: 5, drum0: 6, noise: 11 } as const;
/** The engine's fader parts (chord, pings, bass, kick, hats+rim+clap, noise) -> their lanes */
const PART_LANES: readonly (readonly number[])[] = [[0], [1, 2, 3, 4], [5], [6], [7, 8, 9, 10], [11]];
const LANE_PART = LANES.map((_, l) => PART_LANES.findIndex((lanes) => lanes.includes(l)));
/** Each lane's instrument */
const LANE_INST = LANES.map((_, l) => l === LANE.chord ? INST.chord : l < LANE.bass ? INST.ping1 + l - LANE.ping1 :
  l === LANE.bass ? INST.bass : l === LANE.noise ? INST.noise : INST.kit);
const ALL_LANES = LANES.map((_, l) => l);
/** The lanes a parameter move reaches, by its offset from the first Song param (cutoff, echo send, noise echo, arc,
 * arc depth, throw; below 0 a glide's knob) */
const paramLanes = (song: number): readonly number[] =>
  song === 0 || song === 5 || song === 6 ? [LANE.chord] : song === 2 ? [LANE.noise] : ALL_LANES;
/** The generator's Song Throw Level per piece (hundredths of the firmware's throw; 100 = the firmware): each puts the
 * main section's thrown stabs a median +2.5..+2.8 dB over its unthrown ones (offline, seeds 1-3 per piece, chord voice,
 * 16-row peak; thoughts/shared/research/2026-12-16-dub1-throw-level.md). Piece 1's throw rises much faster with level. */
export const FM1DUB_THROW_LEVEL: readonly number[] = [55, 18, 60, 40];
/** Level for a piece past the table (none yet: the firmware has four) */
const THROW_LEVEL_FALLBACK = 40;
const EFFECT_E = 0xe;
const NOTE_DELAY = 0xd0;

function instrument(id: number, voice: number, data: Fm1DubWasmData, piece: number): InstrumentConfig {
  const p = data.pieces[piece]!;
  return {
    id, name: `DUB-1 ${FM1DUB_VOICES[voice]}`, type: 'synth', synthType: 'Fm1Dub', effects: [], volume: -6, pan: 0,
    fm1dub: { voice, params: [...p.params], pool: p.pool },
  } as InstrumentConfig;
}

const vol = (vel: number) => VOLUME_BASE + Math.round((Math.max(0, Math.min(127, vel)) * 64) / 127);

/** Generator events -> song. Pure: the dialog and the tests share it. */
export function fm1DubSongToTracker(data: Fm1DubWasmData, piece: number, song: Fm1DubSong, name: string): SongToApply {
  const bpm = data.pieces[piece]!.params[data.index.tempo]!;
  const rowFrames = (RATE * 60) / (bpm * ROWS_PER_BEAT);
  const events = [...song.events].sort((a, b) => a.time - b.time);
  /** A note's row (at or before its frame) and its EDx delay in ticks */
  const place = (time: number) => {
    const pos = time / rowFrames;
    let row = Math.floor(pos);
    let tick = Math.round((pos - row) * SPEED);
    if (tick >= SPEED) { row++; tick = 0; }
    return { row, tick };
  };
  const nearest = (time: number) => Math.round(time / rowFrames);
  const lastRow = events.reduce((m, e) => Math.max(m, e.kind === FM1DUB_EV.fader ? 0 : place(e.time).row), 0);
  const totalRows = Math.max(ROWS, Math.ceil(Math.max(nearest(song.frames), lastRow + 1) / ROWS) * ROWS);
  /** One tracker channel: a lane, or a lane's extra channel for a second note in one row */
  interface Chan { lane: number; cells: TrackerCell[]; noteVel: number[]; sounding: boolean }
  const newChan = (lane: number): Chan =>
    ({ lane, cells: Array.from({ length: totalRows }, emptyCell), noteVel: new Array<number>(totalRows).fill(-1), sounding: false });
  const chans: Chan[] = LANES.map((_, l) => newChan(l));
  const laneChans = (lane: number) => chans.filter((c) => c.lane === lane);

  // The part faders per row: a move lands on its nearest row, the last move of a row wins, 1 until the first move
  const fader: number[][] = PART_LANES.map(() => new Array<number>(totalRows).fill(-1));
  for (const e of events) {
    const row = nearest(e.time);
    if (e.kind === FM1DUB_EV.fader && e.note < fader.length && row < totalRows) fader[e.note]![row] = e.vel / 127;
  }
  for (const f of fader) for (let r = 0, g = 1; r < totalRows; r++) f[r] = g = f[r]! < 0 ? g : f[r]!;
  const laneVol = (lane: number, row: number, vel: number) =>
    vol(vel * (LANE_PART[lane]! >= 0 ? fader[LANE_PART[lane]!]![row]! : 1));

  const put = (c: Chan, row: number, cell: Partial<TrackerCell>) => {
    if (row < 0 || row >= totalRows) return;
    c.cells[row] = { ...emptyCell(), ...cell };
    c.noteVel[row] = -1;
  };
  /** A lane's note into its first channel with no note on that row (a new channel if all have one) */
  const putNote = (lane: number, time: number, note: number, instrument: number, vel: number) => {
    const { row, tick } = place(time);
    if (row < 0 || row >= totalRows) return undefined;
    let c = laneChans(lane).find((ch) => ch.noteVel[row]! < 0);
    if (!c) chans.push(c = newChan(lane));
    put(c, row, { note: midiToXMNote(note), instrument, volume: laneVol(lane, row, vel),
      ...(tick > 0 ? { effTyp: EFFECT_E, eff: NOTE_DELAY | tick } : {}) });
    c.noteVel[row] = vel;
    c.sounding = true;
    return { c, row };
  };
  const putOff = (c: Chan, row: number) => {
    if (c.sounding && row < totalRows && c.cells[row]?.note === 0) { put(c, row, { note: NOTE_OFF }); c.sounding = false; }
  };

  // Bass offs come doubled (one at the gate end, one on the next on's row): keep only the off that ends the note
  // sounding; an on written later on the same row overwrites an off there, and an off on the on's own row is skipped.
  let bassNote = -1;
  let bassOn: { c: Chan; row: number } | undefined;
  putNote(LANE.noise, 0, 60, INST.noise, 127); // the noise holds for the whole song (the voice ignores the pitch)
  /** Parameter moves: per parameter, its value per row (NaN where the row has no move; the last move of a row wins) */
  const moves = new Map<number, number[]>();
  const move = (param: number, row: number, value: number) => {
    if (row < 0 || row >= totalRows) return;
    let m = moves.get(param);
    if (!m) moves.set(param, m = new Array<number>(totalRows).fill(NaN));
    m[row] = value;
  };
  const throwParam = data.index.songFirst + 5;
  // Song Throw Level (songFirst + 6, ours): the firmware's throw peaks 9-13 dB over an unthrown stab; the piece's level
  // puts it ~+2.5 dB over. One lane point, editable like the Throw lane.
  move(data.index.songFirst + 6, 0, FM1DUB_THROW_LEVEL[piece] ?? THROW_LEVEL_FALLBACK);
  for (const e of events) {
    const row = nearest(e.time);
    switch (e.kind) {
      case FM1DUB_EV.chord:
        putNote(LANE.chord, e.time, e.note, INST.chord, e.vel);
        move(throwParam, place(e.time).row, e.arg ? 1 : 0);
        break;
      case FM1DUB_EV.ping: {
        const loop = Math.max(0, Math.min(3, e.arg));
        putNote(LANE.ping1 + loop, e.time, e.note, INST.ping1 + loop, e.vel);
        break;
      }
      case FM1DUB_EV.bassOn:
        bassOn = putNote(LANE.bass, e.time, e.note, INST.bass, e.vel);
        bassNote = e.note;
        break;
      case FM1DUB_EV.bassOff:
        if (bassOn && e.note === bassNote && row !== bassOn.row) {
          putOff(bassOn.c, row);
          if (!bassOn.c.sounding) bassNote = -1;
        }
        break;
      case FM1DUB_EV.drum: {
        const d = Math.max(0, Math.min(DRUM_LANES.length - 1, e.arg));
        putNote(LANE.drum0 + d, e.time, FM1DUB_KIT_NOTES[d]!, INST.kit, e.vel);
        break;
      }
      case FM1DUB_EV.param:
        move(e.note, row, e.arg);
        break;
    }
  }

  // Each note's life (to the channel's next note or OFF): silent throughout -> not written; else struck at volume
  // 01 or more, and every fader move inside the life is the note's velocity x the new fader on that row
  for (const c of chans) {
    const part = LANE_PART[c.lane]!;
    if (part < 0) continue;
    for (let r = 0; r < totalRows; r++) {
      const vel = c.noteVel[r]!;
      if (vel < 0) continue;
      let end = r + 1;
      while (end < totalRows && c.noteVel[end]! < 0 && c.cells[end]!.note !== NOTE_OFF) end++;
      let audible = false;
      for (let k = r; k < end && !audible; k++) audible = laneVol(c.lane, k, vel) > VOLUME_BASE;
      if (!audible) {
        c.cells[r] = emptyCell();
        c.noteVel[r] = -1;
        if (end < totalRows && c.cells[end]!.note === NOTE_OFF) c.cells[end] = emptyCell(); // its OFF ends nothing now
        continue;
      }
      c.cells[r]!.volume = Math.max(VOLUME_BASE + 1, c.cells[r]!.volume);
      for (let k = r + 1; k < end; k++) {
        if (fader[part]![k] !== fader[part]![k - 1]) c.cells[k] = { ...c.cells[k]!, volume: laneVol(c.lane, k, vel) };
      }
    }
  }

  const patterns: Pattern[] = [];
  for (let start = 0, n = 0; start < totalRows; start += ROWS, n++) {
    const channels: ChannelData[] = chans.map((c, i) => {
      const extra = laneChans(c.lane).indexOf(c);
      return {
        id: `fm1dub-${i}`, name: extra ? `${LANES[c.lane]} ${extra + 1}` : LANES[c.lane]!, rows: c.cells.slice(start, start + ROWS),
        muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
        // every channel names its instrument: a lane reaches the synth through the channel's instrument
        instrumentId: LANE_INST[c.lane]!, color: null,
        channelMeta: { importedFromMOD: false, alwaysShow: true },
      };
    });
    patterns.push({ id: `fm1dub-${n}`, name: `${name} ${String(n).padStart(2, '0')}`, length: ROWS, channels });
  }

  // The song state lanes: per parameter the value per row (the knob's own until the first move), per pattern a
  // point at row 0 and at every change, on the channels the parameter reaches
  const automation: AutomationCurve[] = [];
  const own = data.pieces[piece]!.params;
  for (const [param, m] of moves) {
    const def = data.params[param];
    if (!def || def.max <= def.min) continue;
    const base = own[param] ?? def.def;
    for (let r = 0, v = base; r < totalRows; r++) m[r] = v = Number.isNaN(m[r]!) ? v : m[r]!;
    if (m.every((v) => v === base)) continue;
    const norm = (v: number) => (Math.max(def.min, Math.min(def.max, v)) - def.min) / (def.max - def.min);
    const lanes = paramLanes(param - data.index.songFirst);
    patterns.forEach((pat, n) => {
      const points: AutomationCurve['points'] = [];
      for (let r = 0; r < ROWS; r++) {
        const at = n * ROWS + r;
        if (r === 0 || m[at] !== m[at - 1]) points.push({ row: r, value: norm(m[at]!) });
      }
      chans.forEach((c, i) => {
        if (!lanes.includes(c.lane)) return;
        automation.push({ id: `fm1dub-param-${param}-${n}-${i}`, patternId: pat.id, channelIndex: i,
          parameter: `fm1dub.${param}`, mode: 'steps', interpolation: 'linear', points, enabled: true });
      });
    });
  }

  const instruments = [
    instrument(INST.chord, FM1DUB_VOICE.chord, data, piece),
    ...[0, 1, 2, 3].map((k) => instrument(INST.ping1 + k, FM1DUB_VOICE.ping1 + k, data, piece)),
    instrument(INST.bass, FM1DUB_VOICE.bass, data, piece),
    instrument(INST.kit, FM1DUB_VOICE.kit, data, piece),
    instrument(INST.noise, FM1DUB_VOICE.noise, data, piece),
  ];

  return {
    instruments, patterns, order: patterns.map((_, i) => i), bpm, speed: SPEED,
    metadata: { name }, originalModuleData: null, engine: {},
    ...(automation.length ? { extras: { automation } } : {}),
  };
}

/**
 * Generate a piece and open it through the one open path: the outgoing song is saved as a revision before it is
 * replaced (withSongLoad), the same as a file open or an Up Rough generate.
 */
export async function generateFm1DubSong(piece: number, seed: number, bars: number, intro?: number): Promise<void> {
  const data = await loadFm1DubWasmData();
  const p = data.pieces[piece];
  if (!p) throw new Error(`DUB-1 has no piece ${piece}`);
  const song = await data.generate(piece, seed, bars, intro);
  const name = `DUB-1 ${p.name} ${seed}`;
  await openSavedSong({ name, source: 'import', song: () => fm1DubSongToTracker(data, piece, song, name) });
}

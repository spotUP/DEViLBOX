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
 * volume column carries its part's fader: note volumes are velocity x fader, and a fader move on a row without a
 * note writes the lane's last velocity x the new fader there. The tracker plays the voices outside Song mode, so
 * the engine applies no fader of its own.
 *
 * The sidechain duck: each instrument runs its own engine (one per channel, for the channel strips), and the
 * worklet forwards every kick to the other DUB-1 engines, so the chord, pings and bass duck as in one engine.
 *
 * Not written:
 * - The Song-mode filter sweep (amb.c `arc`): it moves the chord filter, the reverb send, density and the cloud
 *   together and no instrument parameter or effect column reaches it.
 * - The noise part's fader: the crackle has no lane.
 * - Two notes of one lane inside one row: one cell holds one note, so the later one is kept.
 */

import type { InstrumentConfig } from '@typedefs/instrument';
import type { ChannelData, Pattern, TrackerCell } from '@typedefs/tracker';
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
const INST = { chord: 1, ping1: 2, bass: 6, kit: 7 } as const;
const DRUM_LANES = ['Kick', 'Shaker', 'Open Hat', 'Rim', 'Clap'] as const;
const LANES = ['Chord', 'Ping 1', 'Ping 2', 'Ping 3', 'Ping 4', 'Bass', ...DRUM_LANES] as const;
const LANE = { chord: 0, ping1: 1, bass: 5, drum0: 6 } as const;
/** The engine's fader parts (chord, pings, bass, kick, hats+rim+clap, noise) -> their lanes */
const PART_LANES: readonly (readonly number[])[] = [[0], [1, 2, 3, 4], [5], [6], [7, 8, 9, 10], []];
const LANE_PART = LANES.map((_, l) => PART_LANES.findIndex((lanes) => lanes.includes(l)));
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
  const lanes: TrackerCell[][] = LANES.map(() => Array.from({ length: totalRows }, emptyCell));
  /** Each lane's note velocity (0..127) per row, -1 where the row has no note */
  const noteVel: number[][] = LANES.map(() => new Array<number>(totalRows).fill(-1));

  // The part faders per row: a move lands on its nearest row, the last move of a row wins, 1 until the first move
  const fader: number[][] = PART_LANES.map(() => new Array<number>(totalRows).fill(-1));
  for (const e of events) {
    const row = nearest(e.time);
    if (e.kind === FM1DUB_EV.fader && e.note < fader.length && row < totalRows) fader[e.note]![row] = e.vel / 127;
  }
  for (const f of fader) for (let r = 0, g = 1; r < totalRows; r++) f[r] = g = f[r]! < 0 ? g : f[r]!;
  const laneVol = (lane: number, row: number, vel: number) =>
    vol(vel * (LANE_PART[lane]! >= 0 ? fader[LANE_PART[lane]!]![row]! : 1));

  const put = (lane: number, row: number, cell: Partial<TrackerCell>) => {
    if (row < 0 || row >= totalRows) return;
    lanes[lane]![row] = { ...emptyCell(), ...cell };
    noteVel[lane]![row] = -1;
  };
  const putNote = (lane: number, time: number, note: number, instrument: number, vel: number) => {
    const { row, tick } = place(time);
    if (row < 0 || row >= totalRows) return;
    put(lane, row, { note: midiToXMNote(note), instrument, volume: laneVol(lane, row, vel),
      ...(tick > 0 ? { effTyp: EFFECT_E, eff: NOTE_DELAY | tick } : {}) });
    noteVel[lane]![row] = vel;
    return row;
  };

  // Bass offs come doubled (one at the gate end, one on the next on's row): keep only the off that ends the note
  // sounding; an on written later on the same row overwrites an off there, and an off on the on's own row is skipped.
  let bassNote = -1;
  let bassOnRow = -1;
  for (const e of events) {
    const row = nearest(e.time);
    switch (e.kind) {
      case FM1DUB_EV.chord:
        putNote(LANE.chord, e.time, e.note, INST.chord, e.vel);
        break;
      case FM1DUB_EV.chordOff:
        if (lanes[LANE.chord]![row]?.note === 0) put(LANE.chord, row, { note: NOTE_OFF });
        break;
      case FM1DUB_EV.ping: {
        const loop = Math.max(0, Math.min(3, e.arg));
        putNote(LANE.ping1 + loop, e.time, e.note, INST.ping1 + loop, e.vel);
        break;
      }
      case FM1DUB_EV.bassOn:
        bassOnRow = putNote(LANE.bass, e.time, e.note, INST.bass, e.vel) ?? -1;
        bassNote = e.note;
        break;
      case FM1DUB_EV.bassOff:
        if (e.note === bassNote && row !== bassOnRow && lanes[LANE.bass]![row]?.note === 0) {
          put(LANE.bass, row, { note: NOTE_OFF });
          bassNote = -1;
        }
        break;
      case FM1DUB_EV.drum: {
        const d = Math.max(0, Math.min(DRUM_LANES.length - 1, e.arg));
        putNote(LANE.drum0 + d, e.time, FM1DUB_KIT_NOTES[d]!, INST.kit, e.vel);
        break;
      }
    }
  }

  // A fader move between notes: the lane's last velocity at the new fader level, on the row it moves
  lanes.forEach((cells, l) => {
    const part = LANE_PART[l]!;
    if (part < 0) return;
    let vel = -1;
    for (let r = 0; r < totalRows; r++) {
      if (noteVel[l]![r]! >= 0) { vel = noteVel[l]![r]!; continue; }
      if (vel >= 0 && r > 0 && fader[part]![r] !== fader[part]![r - 1]) cells[r] = { ...cells[r]!, volume: laneVol(l, r, vel) };
    }
  });

  const patterns: Pattern[] = [];
  for (let start = 0, n = 0; start < totalRows; start += ROWS, n++) {
    const channels: ChannelData[] = LANES.map((laneName, l) => ({
      id: `fm1dub-${l}`, name: laneName, rows: lanes[l]!.slice(start, start + ROWS), muted: false, solo: false,
      collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      channelMeta: { importedFromMOD: false, alwaysShow: true },
    }));
    patterns.push({ id: `fm1dub-${n}`, name: `${name} ${String(n).padStart(2, '0')}`, length: ROWS, channels });
  }

  const instruments = [
    instrument(INST.chord, FM1DUB_VOICE.chord, data, piece),
    ...[0, 1, 2, 3].map((k) => instrument(INST.ping1 + k, FM1DUB_VOICE.ping1 + k, data, piece)),
    instrument(INST.bass, FM1DUB_VOICE.bass, data, piece),
    instrument(INST.kit, FM1DUB_VOICE.kit, data, piece),
  ];

  return {
    instruments, patterns, order: patterns.map((_, i) => i), bpm, speed: SPEED,
    metadata: { name }, originalModuleData: null, engine: {},
  };
}

/**
 * Generate a piece and open it through the one open path: the outgoing song is saved as a revision before it is
 * replaced (withSongLoad), the same as a file open or an Up Rough generate.
 */
export async function generateFm1DubSong(piece: number, seed: number, bars: number): Promise<void> {
  const data = await loadFm1DubWasmData();
  const p = data.pieces[piece];
  if (!p) throw new Error(`DUB-1 has no piece ${piece}`);
  const song = await data.generate(piece, seed, bars);
  const name = `DUB-1 ${p.name} ${seed}`;
  await openSavedSong({ name, source: 'import', song: () => fm1DubSongToTracker(data, piece, song, name) });
}

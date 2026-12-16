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
 * The Song-mode filter sweep: the chord filter's Song-mode terms (the arc, 1.6 x arcm, and the intro's opening,
 * song_co) are tapped as an offset in steps of the Chord Cutoff knob (P_CCUT, 0.055 octave a step, the piece's
 * own value + the offset) and written as a step automation lane `fm1dub.<P_CCUT index>` on each chord channel.
 *
 * The noise part: one held note on the Noise lane from row 0 plays the engine's noise voice (the shim runs the
 * sequencer's sixteenth clock and gate for it, as PLAY does); its fader rides on the lane's volume column like the
 * other parts'.
 *
 * Not written:
 * - The arc's other targets (reverb send, cloud density, wind): no instrument knob is the arc's own term there.
 */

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
  /** The Song-mode chord filter offset in Chord Cutoff steps per row (-Infinity until the first tap) */
  const filter = new Array<number>(totalRows).fill(-Infinity);
  for (const e of events) {
    const row = nearest(e.time);
    switch (e.kind) {
      case FM1DUB_EV.chord:
        putNote(LANE.chord, e.time, e.note, INST.chord, e.vel);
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
      case FM1DUB_EV.filter:
        if (row < totalRows) filter[row] = e.vel - 64;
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
        // the chord channels name their instrument: the filter lane reaches the synth through the channel's instrument
        instrumentId: c.lane === LANE.chord ? INST.chord : null, color: null,
        channelMeta: { importedFromMOD: false, alwaysShow: true },
      };
    });
    patterns.push({ id: `fm1dub-${n}`, name: `${name} ${String(n).padStart(2, '0')}`, length: ROWS, channels });
  }

  // The filter sweep: the piece's Chord Cutoff + the Song-mode offset, normalized to the knob's range, per pattern
  const automation: AutomationCurve[] = [];
  const cut = data.index.chordCutoff;
  const def = data.params[cut];
  if (def && def.max > def.min && filter.some((f) => f > -Infinity)) {
    const own = data.pieces[piece]!.params[cut] ?? def.def;
    const norm = (q: number) => (Math.max(def.min, Math.min(def.max, own + q)) - def.min) / (def.max - def.min);
    for (let r = 0, q = 0; r < totalRows; r++) filter[r] = q = filter[r]! > -Infinity ? filter[r]! : q;
    patterns.forEach((pat, n) => {
      const points: AutomationCurve['points'] = [];
      for (let r = 0; r < ROWS; r++) {
        const at = n * ROWS + r;
        if (r === 0 || filter[at] !== filter[at - 1]) points.push({ row: r, value: norm(filter[at]!) });
      }
      chans.forEach((c, i) => {
        if (c.lane !== LANE.chord) return;
        automation.push({ id: `fm1dub-filter-${n}-${i}`, patternId: pat.id, channelIndex: i, parameter: `fm1dub.${cut}`,
          mode: 'steps', interpolation: 'linear', points, enabled: true });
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

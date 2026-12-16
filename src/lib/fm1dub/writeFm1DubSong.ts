/**
 * writeFm1DubSong - the DUB-1 generator's piece as an ordinary tracker song: DUB-1 instruments (one per engine
 * voice, each carrying the piece's parameter vector and chord pool) and the generator's events quantized into
 * pattern cells. Playback is the normal tracker path; there is no DUB-1 song player.
 *
 * Quantize gaps (the generator runs on a free 44.1 kHz clock, the grid on 16th-note rows):
 * - Swing, late hats and other sub-row offsets snap to the nearest row (mean offset about 0.1 row).
 * - Two events of one lane on the same row keep the later one.
 * - Events that round onto the row after the song's last row (the outro's final tail) are dropped.
 * - The engine's song faders and filter moves (intro/main/outro automation) are not written; each instrument
 *   holds the piece's static parameters.
 * - Each instrument is its own engine, so the sidechain duck only hears kicks of its own instance: the chord,
 *   pings and bass are not ducked by the kick channel.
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
  const totalRows = Math.max(ROWS, Math.ceil(Math.round(song.frames / rowFrames) / ROWS) * ROWS);
  const lanes: TrackerCell[][] = LANES.map(() => Array.from({ length: totalRows }, emptyCell));
  const put = (lane: number, row: number, cell: Partial<TrackerCell>) => {
    if (row < 0 || row >= totalRows) return;
    lanes[lane]![row] = { ...emptyCell(), ...cell };
  };

  // Bass offs come doubled (one at the gate end, one on the next on's row): keep only the off that ends the note
  // sounding; an on written later on the same row overwrites an off there, and an off on the on's own row is skipped.
  let bassNote = -1;
  let bassOnRow = -1;
  const events = [...song.events].sort((a, b) => a.time - b.time);
  for (const e of events) {
    const row = Math.round(e.time / rowFrames);
    switch (e.kind) {
      case FM1DUB_EV.chord:
        put(LANE.chord, row, { note: midiToXMNote(e.note), instrument: INST.chord, volume: vol(e.vel) });
        break;
      case FM1DUB_EV.chordOff:
        if (lanes[LANE.chord]![row]?.note === 0) put(LANE.chord, row, { note: NOTE_OFF });
        break;
      case FM1DUB_EV.ping: {
        const loop = Math.max(0, Math.min(3, e.arg));
        put(LANE.ping1 + loop, row, { note: midiToXMNote(e.note), instrument: INST.ping1 + loop, volume: vol(e.vel) });
        break;
      }
      case FM1DUB_EV.bassOn:
        put(LANE.bass, row, { note: midiToXMNote(e.note), instrument: INST.bass, volume: vol(e.vel) });
        bassNote = e.note;
        bassOnRow = row;
        break;
      case FM1DUB_EV.bassOff:
        if (e.note === bassNote && row !== bassOnRow && lanes[LANE.bass]![row]?.note === 0) {
          put(LANE.bass, row, { note: NOTE_OFF });
          bassNote = -1;
        }
        break;
      case FM1DUB_EV.drum: {
        const d = Math.max(0, Math.min(DRUM_LANES.length - 1, e.arg));
        put(LANE.drum0 + d, row, { note: midiToXMNote(FM1DUB_KIT_NOTES[d]), instrument: INST.kit, volume: vol(e.vel) });
        break;
      }
    }
  }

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

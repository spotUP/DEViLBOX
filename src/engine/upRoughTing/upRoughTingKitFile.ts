/**
 * upRoughTingKitFile.ts - the instrument and the song as the kit file that the Amiga player opens.
 *
 * The file is made in C (up-rough-ting/core/ur_song_kit.c); this only hands it the project as the app plays it: the values of the
 * controls, the samples, and the rows in the order of the song. The numbers and their order are those of ur_song_kit.h.
 */
import type { TrackerCell } from '@/types/tracker';
import { base64ToBytes } from '@/lib/persistence/typedJson';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { isPitchedNote, noteValueToMidi } from '@/lib/tracker/noteValue';
import { decodeVolumeColumn } from '@/lib/tracker/volumeColumn';
import { rowChannelVolume, rowWrittenVolume } from '@engine/replayer/rowVolume';
import { songBeatBpm } from '@engine/songClock';
import { td3StepFlags } from '@engine/td3Step';
import { useAudioStore } from '@stores/useAudioStore';
import { useAutomationStore } from '@stores/useAutomationStore';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { tingNoRoom } from './upRoughTingKit';
import { getUpRoughTingWasm } from './upRoughTingPacks';
import type { UpRoughTingSound } from './upRoughTingParams';
import { playedValues } from './UpRoughTingSynth';

export interface TingKitRow { tick: number; first: boolean; cells: readonly (TrackerCell | undefined)[] }
export interface TingKitProject {
  controls: readonly (readonly number[])[];
  sounds: readonly UpRoughTingSound[];
  /** One for each channel. */
  muted: readonly boolean[];
  rows: readonly TingKitRow[];
  endTick: number;
  beatTicks: number;
  /** What a note with an instrument sets the channel to, 0 to 64. */
  volume: number;
  /** 1/100 BPM. */
  tempo: number;
  tempos: number;
  swing: boolean;
  loopsInside: boolean;
  /** 1 = this kit, 2 = another instrument, 0 = none. */
  instrument(number: number): number;
}
export interface TingKitFile { bytes: Uint8Array; notices: string[] }

const NOTE_OFF = 97, KIT_NOTE_OFF = 200, KIT_NOTE_OTHER = 201, KIT_COLUMN_EFFECT = 66;

const noteNumber = (note: number): number => {
  if (!note) return 0;
  if (!isPitchedNote(note)) return note === NOTE_OFF ? KIT_NOTE_OFF : KIT_NOTE_OTHER;
  return 1 + Math.min(127, Math.max(0, noteValueToMidi(note) ?? 0));
};

const columnNumber = (volume: number | undefined): number =>
  (volume && decodeVolumeColumn(volume, useFormatStore.getState().editorMode) === null ? KIT_COLUMN_EFFECT : 0);

/**
 * The volume each cell of a channel writes for the notes from it on, 1 + 0 to 64, or 0. The kit writer reads volumes
 * on note rows only, so a volume written on a row without a note goes to the next note without an instrument number,
 * as the replayer plays it (rowVolume.ts). Two passes: the song loops, and the volume with it.
 */
function noteVolumes(rows: readonly TingKitRow[], channel: number, instrumentVolume: number): number[] {
  const { editorMode } = useFormatStore.getState(), made = rows.map(() => 0);
  let carried: number | null = null, tied = false;
  for (const looped of [false, true]) rows.forEach(({ cells }, i) => {
    const cell = cells[channel];
    const flags = td3StepFlags(cell?.flag1, cell?.flag2, cell?.flag3, cell?.flag4), held = tied;
    tied = flags.tie;
    if (!cell || flags.mute) return;
    if (held || !isPitchedNote(cell.note)) {
      carried = rowChannelVolume(isPitchedNote(cell.note) ? { ...cell, instrument: 0 } : cell, instrumentVolume, editorMode) ?? carried;
      return;
    }
    const written = rowWrittenVolume(cell, editorMode) ?? (cell.instrument ? null : carried);
    if (looped && written !== null) made[i] = 1 + written;
    carried = null;
  });
  return made;
}

function cellNumbers(cell: TrackerCell | undefined, volume: number, instrument: TingKitProject['instrument']): number[] {
  if (!cell) return new Array<number>(21).fill(0);
  const { accent, slide, mute, hammer, tie } = td3StepFlags(cell.flag1, cell.flag2, cell.flag3, cell.flag4);
  return [
    noteNumber(cell.note ?? 0), instrument(cell.instrument ?? 0), (mute ? 1 : 0) | (accent || slide || hammer || tie ? 2 : 0) | (tie ? 4 : 0),
    cell.probability ?? 0, volume || columnNumber(cell.volume),
    // The old way to write the first effect, read as TrackerReplayer.processHybridRow does
    cell.effTyp ?? (cell.effect ? parseInt(cell.effect[0], 16) : 0), cell.eff ?? (cell.effect ? parseInt(cell.effect.substring(1), 16) : 0),
    cell.effTyp2 ?? 0, cell.eff2 ?? 0, cell.effTyp3 ?? 0, cell.eff3 ?? 0, cell.effTyp4 ?? 0, cell.eff4 ?? 0, cell.effTyp5 ?? 0, cell.eff5 ?? 0,
    cell.effTyp6 ?? 0, cell.eff6 ?? 0, cell.effTyp7 ?? 0, cell.eff7 ?? 0, cell.effTyp8 ?? 0, cell.eff8 ?? 0,
  ];
}

export async function writeTingKit(p: TingKitProject): Promise<TingKitFile> {
  const m = await getUpRoughTingWasm();
  const pcm = p.sounds.map((s) => base64ToBytes(s.pcm));
  const volumes = p.muted.map((_, c) => noteVolumes(p.rows, c, p.volume));
  const numbers = Int32Array.from([
    p.controls.length, p.sounds.length, p.muted.length, p.rows.length, p.endTick, p.beatTicks, p.volume, p.tempo, p.tempos, p.swing ? 1 : 0, p.loopsInside ? 1 : 0,
    ...p.controls.flat(),
    ...p.sounds.flatMap((s, i) => [s.number, s.rate, s.channels, Math.floor(pcm[i].length / 2 / s.channels)]),
    ...p.muted.map(Number),
  ].concat(...p.rows.map((r, i) => [r.tick, r.first ? 1 : 0, ...p.muted.flatMap((_, c) => cellNumbers(r.cells[c], volumes[c][i], p.instrument))])));
  const project = m._malloc(numbers.byteLength), samples = m._malloc(pcm.reduce((n, b) => n + b.length, 1));
  let file = 0;
  try {
    if (project && samples) {
      m.HEAPU8.set(new Uint8Array(numbers.buffer), project);
      let at = samples;
      p.sounds.forEach((s, i) => {
        const whole = pcm[i].subarray(0, Math.floor(pcm[i].length / 2 / s.channels) * 2 * s.channels);
        m.HEAPU8.set(whole, at);
        at += whole.length;
      });
      file = m._ur_wasm_kit_file(project, samples);
    }
    if (!file) throw new Error('Up Rough Ting: not enough memory for the Amiga kit');
    return { bytes: m.HEAPU8.slice(file, file + m._ur_wasm_kit_length()), notices: m.UTF8ToString(m._ur_wasm_kit_notices()).split('\n').filter(Boolean) };
  } finally {
    for (const at of [file, samples, project]) if (at) m._free(at);
  }
}

/** What sounds in the app outside of the instrument and its notes. The Amiga player has the instrument alone. */
function aroundTheKit(instrumentId: number, channels: number): string[] {
  const kit = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  const audio = useAudioStore.getState();
  const mixer = useMixerStore.getState().channels.slice(0, channels);
  const curves = useAutomationStore.getState().curves.filter((c) => c.enabled && c.points.length);
  const told: [boolean, string][] = [
    [!audio.masterEffectsBypassed && audio.masterEffects.some((e) => e.enabled), 'The master effects of the song are left out.'],
    [!!kit?.effects?.some((e) => e.enabled), 'The effects of the instrument are left out: its own effects are in the file.'],
    [!!kit?.pan, 'The pan of the instrument is left out.'],
    [mixer.some((c) => c.volume !== 1 || c.pan || c.insertEffects?.some((e) => e.enabled)), 'Volume, pan and effects of the mixer channels are left out.'],
    [useDrumPadStore.getState().dubBus.enabled && mixer.some((c) => c.dubSend), 'The dub sends are left out.'],
    [curves.length > 0, 'The automation of the song is left out: the controls stay where they are now.'],
    [!!kit?.upRoughTing?.voice, 'The voice section is left out: the Amiga player has none.'],
  ];
  return told.flatMap(([yes, text]) => (yes ? [text] : []));
}

/** The kit file of a stored instrument with the song as it is now. */
export async function tingKitFile(instrumentId: number): Promise<TingKitFile> {
  const { instruments } = useInstrumentStore.getState(), kit = instruments.find((i) => i.id === instrumentId);
  const config = kit?.upRoughTing ?? {}, sounds = config.sounds ?? [];
  const { bpm, beatTicks, swing, grooveTemplateId } = useTransportStore.getState(), mixer = useMixerStore.getState().channels;
  const song = liveTrackerSong(), walk = timeOrderPositions(song);
  const channels = Math.max(0, ...walk.positions.map((p) => song.patterns[p.patternIndex]?.channels.length ?? 0));
  const solo = mixer.some((c) => c.soloed), known = new Set(instruments.map((i) => i.id));
  const { bytes, notices } = await writeTingKit({
    controls: playedValues(config), sounds,
    muted: Array.from({ length: channels }, (_, c) => !!mixer[c]?.muted || (solo && !mixer[c]?.soloed)),
    rows: walk.positions.flatMap((p, i) => walk.rowTicks[i].map((tick, row) => ({
      tick, first: row === 0, cells: song.patterns[p.patternIndex].channels.map((c) => c.rows[p.startRow + row]),
    }))),
    endTick: walk.endTick, beatTicks, volume: kit?.metadata?.modPlayback?.defaultVolume ?? 64,
    tempo: Math.round(songBeatBpm(bpm) * 100), tempos: new Set(walk.tempoSeconds.map((t) => t.bpm)).size,
    swing: swing !== 0 || grooveTemplateId !== 'straight', loopsInside: !!walk.loopTo && (walk.loopTo.pos > 0 || walk.loopTo.row > 0),
    instrument: (number) => (number === instrumentId ? 1 : known.has(number) ? 2 : 0),
  });
  const noRoom = tingNoRoom(sounds.map((s) => ({ name: s.name, rate: s.rate, frames: Math.floor(base64ToBytes(s.pcm).length / 2 / s.channels) })));
  return { bytes, notices: [...notices, ...(noRoom ? [noRoom] : []), ...aroundTheKit(instrumentId, channels)] };
}

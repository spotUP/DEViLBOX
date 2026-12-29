/**
 * ting-song-messages.ts - what the app sends the Up Rough Ting instruments of a .dbx song while the song plays.
 *
 * The song goes through the app's own reader, TrackerReplayer, songClock and UpRoughTingSynth; only the ToneEngine between
 * them is a stand-in, and the worklet's port a list. Nothing here decides which note plays or when.
 *
 * Tone needs the bundler's module resolution: load this file with Vitest or, as render-song-offline.ts does, through Vite.
 */
import type { TrackerCell } from '@/types';
import { TrackerReplayer } from '@engine/TrackerReplayer';
import { ToneEngine } from '@engine/ToneEngine';
import { songRow } from '@engine/songClock';
import { UpRoughTingSynth } from '@engine/upRoughTing/UpRoughTingSynth';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { savedSongToApply } from '@/lib/song/savedSong';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { decodeVolumeColumn } from '@/lib/tracker/volumeColumn';
import { decompressProject } from '@/lib/projectCompression';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';

/** A message for the worklet; `at`: the song second it is sent at. A note's own `time` is the second it sounds. */
export interface TingMessage { at: number; message: Record<string, unknown> }
export interface TingPart { name: string; gainDb: number; messages: TingMessage[] }
export interface TingSongMessages { parts: TingPart[]; passSeconds: number; passes: number; seconds: number; notes: number; info: string[]; notPlayed: string[] }

const RATE = 48000; // of workletHarness.ts, which plays the messages
/** What the replayer plays by itself: Cxx, the levels of the volume column, the flow commands, the key of a pad. The rest acts on nodes that are not here. */
const PLAYED = new Set<number>([0x0b, 0x0c, 0x0d, 0x0f, TING_FX.key]);
const isPlayed = (type: number, value: number): boolean => PLAYED.has(type) || (type === 0x0e && (value >> 4 === 0x6 || value >> 4 === 0xe));

const columns = (cell: TrackerCell): [number, number][] => {
  const c = cell as unknown as Record<string, number | undefined>;
  return ['', '2', '3', '4', '5', '6', '7', '8'].flatMap((n): [number, number][] => (c[`effTyp${n}`] || c[`eff${n}`] ? [[c[`effTyp${n}`] ?? 0, c[`eff${n}`] ?? 0]] : []));
};

/** Plays the song `passes` times, none: as often as fits `seconds`, at least once. */
export async function tingSongMessages(file: ArrayBuffer, seconds: number, passes?: number): Promise<TingSongMessages> {
  const data = JSON.parse(decompressProject(file)), song = savedSongToApply(data);
  const kits = song.instruments.filter((i) => i.synthType === 'UpRoughTing'), kitOf = new Map(kits.map((i) => [i.id, i]));
  if (!kits.length) throw new Error('the song has no Up Rough Ting');
  const order = song.order.length ? song.order : song.patterns.map((_, i) => i);
  if (song.originalModuleData || Object.keys(data.nativeEngineData ?? {}).length) throw new Error('the song plays on the engine of a module file, not on the tracker');

  const notPlayed: string[] = [], played = order.map((p) => song.patterns[p]);
  const cells = [...new Set(played)].flatMap((p) => p.channels.flatMap((c, ch) => c.rows.map((cell, row) => ({ cell, place: `${p.name} channel ${ch + 1} row ${row}` }))));
  const tell = (what: string, places: { place: string }[]): void => { if (places.length) notPlayed.push(`${what}: ${places.length} cells, first ${places[0].place}`); };
  for (const i of song.instruments) if (!kitOf.has(i.id)) tell(`instrument ${i.id} ${i.name} (${i.synthType})`, cells.filter(({ cell }) => cell.instrument === i.id));
  const others = new Map<string, { place: string }[]>();
  for (const { cell, place } of cells) for (const [type, value] of columns(cell)) if (!isPlayed(type, value)) {
    const name = `effect ${type.toString(16).toUpperCase()}`;
    others.set(name, [...(others.get(name) ?? []), { place }]);
  }
  for (const [name, places] of others) tell(name, places);
  tell('volume column effect', cells.filter(({ cell }) => cell.volume && decodeVolumeColumn(cell.volume, useFormatStore.getState().editorMode) === null));
  tell('accent, slide and the other 303 flags', cells.filter(({ cell }) => cell.flag1 || cell.flag2 || cell.flag3 || cell.flag4));
  const list = (what: string, items: unknown): void => { const n = Array.isArray(items) ? items.filter(Boolean).length : 0; if (n) notPlayed.push(`${what}: ${n}`); };
  list('master effects', song.extras?.masterEffects);
  list('automation curves', song.extras?.automation);
  for (const kit of kits) list(`effects of ${kit.name}`, kit.effects);
  if (song.extras?.dubBus?.enabled) notPlayed.push('dub bus');
  const mixer = (song.extras?.mixer?.channels ?? []) as { volume?: number; pan?: number; insertEffects?: unknown[]; dubSend?: number; muted?: boolean; soloed?: boolean }[];
  const moved = mixer.filter((c) => (c.volume ?? 1) !== 1 || c.pan || c.insertEffects?.length || c.dubSend).length;
  if (moved) notPlayed.push(`mixer settings of ${moved} channels`);

  // The stores hold the song, as applySong leaves them: the replayer and the clock read it there.
  useInstrumentStore.setState({ instruments: song.instruments });
  useTrackerStore.setState({ patterns: song.patterns, patternOrder: order });
  const transport = useTransportStore.getState();
  if (song.extras?.grooveTemplateId) transport.setGrooveTemplate(song.extras.grooveTemplateId);
  transport.setBPM(song.bpm);
  transport.setSpeed(song.speed);

  let now = 0, notes = 0;
  const parts = new Map<number, TingPart & { synth: UpRoughTingSynth }>();
  const realNode = globalThis.AudioWorkletNode, realFetch = globalThis.fetch;
  setDevilboxAudioContext({ sampleRate: RATE, audioWorklet: { addModule: async () => {} }, createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) } as unknown as AudioContext);
  try {
    for (const kit of kits) {
      const messages: TingMessage[] = [];
      const port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (message: Record<string, unknown>) => { messages.push({ at: now, message }); } };
      globalThis.AudioWorkletNode = class { port = port; connect(): void {} disconnect(): void {} } as unknown as typeof AudioWorkletNode;
      globalThis.fetch = (async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' })) as unknown as typeof fetch;
      const synth = new UpRoughTingSynth(kit.upRoughTing ?? {});
      await synth.ensureInitialized();
      messages.length = 0; // its init: the renderer starts the worklet itself
      port.onmessage!({ data: { type: 'ready' } });
      parts.set(kit.id, { name: kit.name, gainDb: getNormalizedVolume('UpRoughTing', kit.volume), messages, synth });
    }
  } finally { globalThis.AudioWorkletNode = realNode; globalThis.fetch = realFetch; }

  // The calls ToneEngine makes on a synth with songAttack (triggerNote, releaseOneKey).
  const release = (id: number, note: string, time: number, _config: unknown, channel?: number): void => { parts.get(id)?.synth.releaseNote(note, time, channel); };
  const calls: Record<string, unknown> = {
    triggerNote: (id: number, note: string, _length: number, time: number, velocity: number, _config: unknown, _accent: unknown, _slide: unknown, channel?: number, _period?: number, _offset?: number, _nna?: number, _hammer?: boolean, keyPitch?: number) => {
      const part = parts.get(id);
      if (part) { notes++; part.synth.songAttack(note, time, velocity, keyPitch, channel); }
    },
    triggerNoteRelease: release, triggerNoteCut: release,
    isChannelMuted: (channel: number) => !!mixer[channel]?.muted || (mixer.some((c) => c.soloed) && !mixer[channel]?.soloed),
  };
  const engine = new Proxy(calls, { get: (own, key) => (key in own ? own[key as string] : () => undefined) });
  const holder = ToneEngine as unknown as { instance: unknown }, before = holder.instance;
  holder.instance = engine;
  try {
    const replayer = new TrackerReplayer();
    replayer.loadSong(liveTrackerSong());
    replayer.onRowAudio = songRow; // as usePatternPlayback
    let ended = 0;
    replayer.onSongEnd = () => { ended++; };
    const drive = replayer as unknown as { playing: boolean; bpm: number; _songEndFiredThisBatch: boolean; processTick(time: number): void };
    drive.playing = true;
    let passSeconds = 0, wanted = passes ?? Infinity;
    // The loop of TrackerReplayer.startScheduler without its look-ahead
    while (drive.playing && ended < wanted && (passSeconds || now < seconds)) {
      drive._songEndFiredThisBatch = false;
      drive.processTick(now);
      now += 2.5 / drive.bpm;
      if (ended === 1 && !passSeconds) { passSeconds = now; wanted = passes ?? Math.max(1, Math.floor(seconds / now)); }
    }
    replayer.stop(false);
    return {
      parts: [...parts.values()].map(({ name, gainDb, messages }) => ({ name, gainDb, messages: messages.filter((m) => m.at < now) })),
      passSeconds, passes: ended, seconds: now, notes,
      info: [
        `${song.bpm} BPM, speed ${song.speed}, order ${order.join(' ')}, ${played.map((p) => p.length).join(' + ')} rows, ${cells.filter(({ cell }) => cell.note && cell.note !== 97 && kitOf.has(cell.instrument)).length} pad notes in the patterns`,
        ended ? `one pass ${passSeconds.toFixed(2)} s, played ${ended} times` : `cut at ${now.toFixed(1)} s, before the song ends`,
      ],
      notPlayed,
    };
  } finally {
    holder.instance = before;
    for (const { synth } of parts.values()) synth.dispose();
  }
}

/**
 * upRoughTingPackMaker.ts - makes a sound pack file out of a kit: one zip that Load Pack opens with the same sounds on the same pads.
 *
 * The file is what the reader reads (up-rough-ting/core/ur_pack.c), nothing more: one WAV a pad, 16 bit, with the pad's
 * settings in the TNGE text of its LIST INFO chunk, under the names the reader knows. The pad stands at the start of the
 * file name ("A01 " to "D12 ", `tingPadPrefix`), the tempo of the pack in the name of the zip.
 * A trim is cut into the WAV, since the reader has no place for one.
 */
import JSZip from 'jszip';
import { base64ToBytes } from '@/lib/persistence/typedJson';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { UP_ROUGH_TING_BLOCKS, type UpRoughTingConfig, type UpRoughTingSound } from './upRoughTingParams';
import { littleEndianBase64, tingFrames, tingNoRoom, tingPadPrefix, tingSoundOf, tingValue, withoutTingPadPrefix, withTingSound, TING_PLAY_LOOP } from './upRoughTingKit';

const BEATS_A_BAR = 4;
const TIME_TEMPO = 1, TIME_BARS = 2;
/** The reader's names of the play modes, by the value of Play Mode. */
const MODES = ['oneshot', 'key', 'legato', 'loop'] as const;

/** The tempo at which `frames` are `bars` bars. */
export const tingBarsTempo = (frames: number, rate: number, bars: number): number => bars * BEATS_A_BAR * 60 * rate / frames;

/** What a sample pad plays of its sound: frames `from` up to `to`. A synth pad and an empty pad have none. */
export function tingPadRegion(config: UpRoughTingConfig, pad: number): { sound: UpRoughTingSound; from: number; to: number } | undefined {
  const sound = tingValue(config, 'pad', pad, 'source') === 1 ? undefined : tingSoundOf(config, pad);
  if (!sound) return undefined;
  const frames = tingFrames(sound), from = Math.min(tingValue(config, 'pad', pad, 'trimStart'), frames);
  const to = from + Math.min(tingValue(config, 'pad', pad, 'trimLength') || frames - from, frames - from);
  return to > from ? { sound, from, to } : undefined;
}

/**
 * The tempo a loop pad was made at, in BPM, as the file says it: its bars over its length, its own Sample Tempo, or
 * the tempo of the pack when it has none. Not a loop, or a loop that does not follow the tempo: undefined.
 */
export function tingLoopTempo(config: UpRoughTingConfig, pad: number, packTempo: number): number | undefined {
  const region = tingPadRegion(config, pad);
  if (!region || tingValue(config, 'pad', pad, 'playMode') !== TING_PLAY_LOOP) return undefined;
  const time = tingValue(config, 'pad', pad, 'timeMode');
  if (time === TIME_BARS) return tingBarsTempo(region.to - region.from, region.sound.rate, tingValue(config, 'pad', pad, 'bars'));
  return time === TIME_TEMPO ? (config.pad?.[pad]?.sampleTempo ?? packTempo * 100) / 100 : undefined;
}

/** The name of a sound without what a pack file puts around it: the pad in front and .wav behind. */
const plainName = (name: string): string => withoutTingPadPrefix(name).replace(/\.wav$/i, '');

/** The kit a pack is made of: the sample pads and their sounds only. A loop keeps the tempo the instrument plays it at. */
export function tingKitForPack(config: UpRoughTingConfig): UpRoughTingConfig {
  const pad: Record<number, Record<string, number>> = {};
  for (let p = 0; p < UP_ROUGH_TING_BLOCKS.pad; p++) {
    if (!tingPadRegion(config, p)) continue;
    pad[p] = { ...config.pad?.[p] };
    if (pad[p].playMode === TING_PLAY_LOOP && pad[p].sampleTempo === undefined && tingValue(config, 'pad', p, 'timeMode') === TIME_TEMPO) {
      pad[p].sampleTempo = tingValue(config, 'pad', p, 'sampleTempo');
    }
  }
  const used = new Set(Object.values(pad).map((p) => p.sound));
  return { pad, sounds: (config.sounds ?? []).filter((s) => used.has(s.number)).map((s) => ({ ...s, name: plainName(s.name) })) };
}

/** A new sound on a pad, which starts with fresh settings. No sound number left: the kit as it was. */
export function withTingMadeSound(config: UpRoughTingConfig, pad: number, made: { name: string; rate: number; channels: 1 | 2; frames: Int16Array }): UpRoughTingConfig {
  const taken = new Set((config.sounds ?? []).map((s) => s.number));
  let number = 1;
  while (taken.has(number)) number++;
  if (number > 999) return config;
  const { name, rate, channels, frames } = made;
  const cleared = withoutTingPad(config, pad);
  return withTingSound({ ...cleared, sounds: [...(cleared.sounds ?? []), { number, name, rate, channels, pcm: littleEndianBase64(frames) }] }, pad, number);
}

/** The pad empty; a sound no pad plays goes with it. */
export function withoutTingPad(config: UpRoughTingConfig, pad: number): UpRoughTingConfig {
  const { [pad]: _gone, ...pads } = config.pad ?? {};
  const used = new Set(Object.values(pads).map((p) => p.sound));
  return { ...config, pad: pads, sounds: (config.sounds ?? []).filter((s) => used.has(s.number)) };
}

/** Moves a pad with all its settings; what was on the other pad comes back in its place. */
export function withTingPadMoved(config: UpRoughTingConfig, from: number, to: number): UpRoughTingConfig {
  const { [from]: a, [to]: b, ...pads } = config.pad ?? {};
  return from === to ? config : { ...config, pad: { ...pads, ...(a && { [to]: a }), ...(b && { [from]: b }) } };
}

export const withTingSoundName = (config: UpRoughTingConfig, number: number, name: string): UpRoughTingConfig =>
  ({ ...config, sounds: (config.sounds ?? []).map((s) => (s.number === number ? { ...s, name } : s)) });

const u16 = (v: number): number[] => [v & 255, v >> 8 & 255];
const u32 = (v: number): number[] => [...u16(v & 0xffff), ...u16(v >>> 16)];
const ascii = (text: string): number[] => Array.from(new TextEncoder().encode(text));
const chunk = (id: string, body: readonly number[]): number[] => [...ascii(id), ...u32(body.length), ...body, ...(body.length & 1 ? [0] : [])];

/** A 16 bit WAV with the settings text in front of the frames, where the reader finds it in its first look. */
function wavFile(rate: number, channels: number, data: Uint8Array, settings: string): Uint8Array {
  const head = [
    ...chunk('fmt ', [...u16(1), ...u16(channels), ...u32(rate), ...u32(rate * channels * 2), ...u16(channels * 2), ...u16(16)]),
    ...chunk('LIST', [...ascii('INFO'), ...chunk('TNGE', ascii(settings))]),
    ...ascii('data'), ...u32(data.length),
  ];
  const out = new Uint8Array(12 + head.length + data.length + (data.length & 1));
  out.set([...ascii('RIFF'), ...u32(out.length - 8), ...ascii('WAVE'), ...head]);
  out.set(data, 12 + head.length);
  return out;
}

/** A file name any system takes, short enough for the reader's 64 characters with the pad in front. */
const fileName = (name: string): string => [...name].map((c) => (c < ' ' || '\\/:*?"<>|'.includes(c) ? ' ' : c)).join('').replace(/\s+/g, ' ').trim().slice(0, 48) || 'sound';

/** The kit file of the Amiga player. */
export const tingKitFileName = (name: string): string => `${fileName(name)}.kit`;

/** "name 88 BPM.zip", as the packs of loops are named. */
export const tingPackFileName = (name: string, tempo: number): string => `${fileName(name)} ${Math.round(tempo * 100) / 100} BPM.zip`;

/** The name and the tempo a pack file name gives: "baby 71 BPM.zip" is baby at 71. */
export function tingPackNameOf(file: string): { name: string; tempo?: number } {
  const plain = file.replace(/\.(zip|pak)$/i, ''), found = /^(.*?)\s+(\d+(?:\.\d+)?)\s*BPM$/i.exec(plain);
  return found ? { name: found[1], tempo: Number(found[2]) } : { name: plain };
}

/** What the user is told when the instrument has no memory for some samples of the pack, counted as they are saved: trimmed. '' when all fit. */
export const tingPackNoRoom = (config: UpRoughTingConfig): string => tingNoRoom(Array.from({ length: UP_ROUGH_TING_BLOCKS.pad }, (_, pad) => tingPadRegion(config, pad))
  .flatMap((region) => (region ? [{ name: region.sound.name, rate: region.sound.rate, frames: region.to - region.from }] : [])));

/** The pack file of a kit: every sample pad as one WAV. Group, master, voice and synth settings are not in a pack. */
export async function makeTingPack(config: UpRoughTingConfig, tempo: number): Promise<Uint8Array> {
  const zip = new JSZip();
  let files = 0;
  for (let pad = 0; pad < UP_ROUGH_TING_BLOCKS.pad; pad++) {
    const region = tingPadRegion(config, pad);
    if (!region) continue;
    const { sound, from, to } = region, frame = sound.channels * 2;
    const value = (key: string): number => tingValue(config, 'pad', pad, key), loop = tingLoopTempo(config, pad, tempo);
    const settings = {
      'sound.playmode': MODES[value('playMode')], 'sound.rootnote': value('rootNote'), 'sound.amplitude': value('amplitude'),
      'sound.pitch': value('pitch') / 100, 'sound.pan': value('pan'), 'envelope.attack': value('attack'), 'envelope.release': value('release'),
      'time.mode': loop ? 'bpm' : 'off', ...(loop && { 'sound.bpm': Math.round(loop * 100) / 100 }),
      // our own key: the box has no slices
      ...(value('playMode') === TING_PLAY_LOOP && value('slices') && { 'sound.slices': value('slices') }),
    };
    // the stored frames are little-endian 16 bit already
    const data = base64ToBytes(sound.pcm).slice(from * frame, to * frame);
    zip.file(`${tingPadPrefix(pad)}${fileName(plainName(sound.name))}.wav`, wavFile(sound.rate, sound.channels, data, JSON.stringify(settings)));
    files++;
  }
  if (!files) throw new Error('The pack has no sound yet: put a sample on a pad first.');
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Any audio file the browser reads, as 16 bit frames at the rate of the audio output. More than two channels: the first two. */
export async function decodeTingSample(bytes: ArrayBuffer): Promise<{ rate: number; channels: 1 | 2; frames: Int16Array }> {
  const audio = await getDevilboxAudioContext().decodeAudioData(bytes.slice(0));
  const channels = audio.numberOfChannels > 1 ? 2 : 1, frames = new Int16Array(audio.length * channels);
  for (let c = 0; c < channels; c++) {
    const from = audio.getChannelData(c);
    for (let i = 0; i < from.length; i++) frames[i * channels + c] = Math.round(Math.max(-1, Math.min(1, from[i])) * 32767);
  }
  return { rate: audio.sampleRate, channels, frames };
}

/**
 * Listen: the region of a pad at its level and pitch, a loop until it is stopped. Gives back the stop.
 * shortcut: plain playback, not the instrument's voice (no envelope, no stretch to the tempo); play the pack through Load Pack to hear it as it will sound.
 */
export function listenToTingPad(config: UpRoughTingConfig, pad: number, ended?: () => void): () => void {
  const region = tingPadRegion(config, pad);
  if (!region) return () => {};
  const context = getDevilboxAudioContext(), { sound, from, to } = region;
  const pcm = base64ToBytes(sound.pcm), view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const buffer = context.createBuffer(sound.channels, to - from, sound.rate);
  for (let c = 0; c < sound.channels; c++) {
    const out = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] = view.getInt16(((from + i) * sound.channels + c) * 2, true) / 32768;
  }
  const source = context.createBufferSource(), gain = context.createGain();
  source.buffer = buffer;
  source.loop = tingValue(config, 'pad', pad, 'playMode') === TING_PLAY_LOOP;
  source.playbackRate.value = 2 ** (tingValue(config, 'pad', pad, 'pitch') / 1200);
  gain.gain.value = tingValue(config, 'pad', pad, 'amplitude') / 100;
  source.connect(gain).connect(context.destination);
  source.onended = () => { gain.disconnect(); ended?.(); };
  source.start();
  return () => { try { source.stop(); } catch { /* ended already */ } };
}

/** The lowest and highest value (-1 to 1) of each of `columns` equal parts of a sound, for a drawing of it. */
export function tingPeaks(sound: UpRoughTingSound, columns: number): [low: number, high: number][] {
  const pcm = base64ToBytes(sound.pcm), view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength), values = Math.floor(pcm.length / 2);
  return Array.from({ length: columns }, (_, c) => {
    const from = Math.floor(c * values / columns), to = Math.max(from + 1, Math.floor((c + 1) * values / columns));
    let low = 0, high = 0;
    // shortcut: at most 64 values a column are looked at, enough for a drawing; look at all when a peak must be exact
    for (let i = from, step = Math.max(1, Math.floor((to - from) / 64)); i < to && i < values; i += step) {
      const v = view.getInt16(i * 2, true) / 32768;
      if (v < low) low = v; else if (v > high) high = v;
    }
    return [low, high];
  });
}

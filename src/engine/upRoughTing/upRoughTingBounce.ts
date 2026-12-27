/**
 * upRoughTingBounce.ts - Bounce to Pad: a pad printed with the main effects and their tails.
 *
 * The print is made by the real worklet and wasm, run outside the audio thread (as uadeWorkletHost.ts does for UADE): the same
 * UpRoughTing.worklet.js gets the same messages the synth sends and its process() is called block by block. No sound code is copied.
 */
import { base64ToBytes } from '@/lib/persistence/typedJson';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, type UpRoughTingConfig } from './upRoughTingParams';
import { TING_GROUP_PADS, TING_PLAY_LOOP, tingFrames, tingSoundOf, tingValue, type TingPrint } from './upRoughTingKit';
import { TING_LEVEL } from './upRoughTingTables';
import { playedValues } from './UpRoughTingSynth';

type Posted = { type?: string; groups?: number[]; message?: string };
/** The worklet's processor off the audio thread: `send` is a message to its port, `process` renders one block into [left, right]. */
export interface TingOfflineHost { rate: number; posted: Posted[]; send(message: unknown): Promise<void>; process(out: Float32Array[]): void }
interface Processor { handleMessage(data: unknown): Promise<void>; process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean }

/** `source`: UpRoughTing.worklet.js with its imports already in it as text. `jsCode`: UpRoughTing.js. */
export async function hostTingWorklet(source: string, jsCode: string, wasmBinary: ArrayBuffer | Uint8Array, rate: number): Promise<TingOfflineHost> {
  let Made: (new () => Processor) | undefined;
  const posted: Posted[] = [];
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: (m: Posted) => { posted.push(m); }, onmessage: null }; },
    registerProcessor: (_name: string, cls: new () => Processor) => { Made = cls; },
    sampleRate: rate, currentTime: 0,
  };
  new Function(...Object.keys(scope), source)(...Object.values(scope));
  const Registered = Made as (new () => Processor) | undefined; // set inside the worklet script, which the compiler cannot see
  if (!Registered) throw new Error('UpRoughTing.worklet.js registered no processor');
  const processor = new Registered();
  await processor.handleMessage({ type: 'init', sampleRate: rate, wasmBinary, jsCode });
  if (!posted.some((m) => m.type === 'ready')) throw new Error(`Up Rough Ting did not start: ${posted.find((m) => m.type === 'error')?.message ?? 'no answer'}`);
  return { rate, posted, send: (message) => processor.handleMessage(message), process: (out) => { processor.process([], [out]); } };
}

/** The host in the page, from the files the synth loads, at the rate the synth plays at. */
export async function tingOfflineHost(rate = getDevilboxAudioContext().sampleRate): Promise<TingOfflineHost> {
  const base = new URL(`${import.meta.env.BASE_URL || '/'}up-rough-ting/UpRoughTing`, location.href).href;
  const load = async (file: string): Promise<Response> => {
    const response = await fetch(file);
    if (!response.ok) throw new Error(`Failed to load ${file}: ${response.status}`);
    return response;
  };
  const [worklet, jsCode, wasmBinary] = await Promise.all([
    load(`${base}.worklet.js`).then((r) => r.text()), load(`${base}.js`).then((r) => r.text()), load(`${base}.wasm`).then((r) => r.arrayBuffer()),
  ]);
  // A Function has no module loader: what the worklet imports goes in as text
  let source = worklet;
  for (const [line, path] of worklet.matchAll(/^import \{[^}]*\} from '([^']+)';$/gm)) {
    const text = (await (await load(new URL(path, `${base}.worklet.js`).href)).text()).replace(/^export /gm, '');
    source = source.replace(line, () => text);
  }
  return hostTingWorklet(source, jsCode, wasmBinary, rate);
}

const BLOCK = 128;
/** Below this the tail counts as over: 72 dB under full level. */
const QUIET = 1 / 4096;
const QUIET_SECONDS = 0.25;
/** What the core gives for a full sample at Amplitude 100. */
const UNITY = 0.5;
/** The longest print. A delay that feeds itself for ever ends here. */
export const TING_BOUNCE_MOST_SECONDS = 30;

/**
 * Plays `pad` once on a fresh core with the kit as it is and gives what came out, to the end of the effect tails. Nothing: silence.
 * The note is held for one pass of the sound (a Loop in Time Mode Bars: its bars; a synth pad: one bar), or shorter when the pad ends by itself.
 * Master volume, master compressor and ducking are left out of the print: they act again when the new pad plays. So is the pan, which the new pad gets.
 * The core keeps a sample as 8 bit mono. So the print is one channel as loud as it goes, `amplitude` takes it back to the level of the pad,
 * and it ends where the core would hold only silence, about 48 dB under its peak.
 * shortcut: runs in the calling thread and the hold of a loop is not read from the core, move it to a Worker / ask the core when a print stalls the page or a stretched loop is cut short.
 */
export async function printTingPad(host: TingOfflineHost, config: UpRoughTingConfig, pad: number): Promise<TingPrint | null> {
  const id = (key: string, block: 'pad' | 'group' | 'master' = 'master'): number => UP_ROUGH_TING_PARAMS[block].findIndex((p) => p.key === key);
  const values = playedValues(config), master = (key: string, value: number): number[] => [2, 0, id(key), value], group = Math.floor(pad / TING_GROUP_PADS);
  await host.send({ type: 'set', values: [...values, master('volume', 255), master('masterDrive', 0), master('duckSource', 0), [0, pad, id('pan', 'pad'), 0], [1, group, id('pan', 'group'), 0]] });
  await host.send({
    type: 'sounds', sounds: (config.sounds ?? []).map(({ number, rate, channels, pcm }) => {
      const bytes = base64ToBytes(pcm);
      return { number, rate, channels, pcm: new Int16Array(bytes.buffer, 0, bytes.length >> 1) };
    }),
  });
  const bar = 240 / ((values.find((v) => v[0] === 2 && v[2] === id('tempo'))?.[3] ?? 12000) / 100);
  const sound = tingSoundOf(config, pad), value = (key: string): number => tingValue(config, 'pad', pad, key);
  let seconds = bar;
  if (value('source') !== 1 && sound) {
    const from = value('trimStart'), left = tingFrames(sound) - from;
    seconds = value('playMode') === TING_PLAY_LOOP && value('timeMode') === 2 ? value('bars') * bar
      : Math.min(value('trimLength') || left, left) / sound.rate / 2 ** (value('pitch') / 1200);
  }
  const blocks: Float32Array[][] = [];
  const render = (): number => {
    const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    host.process(out);
    blocks.push(out);
    return out.reduce((most, side) => side.reduce((m, v) => Math.max(m, Math.abs(v)), most), 0);
  };
  const sounds = (): boolean => {
    const groups = host.posted.filter((m) => m.type === 'sounding').at(-1)?.groups;
    return !!groups && (groups[group] >> (pad % TING_GROUP_PADS) & 1) === 1;
  };
  const note = UP_ROUGH_TING_FIRST_NOTE + pad, hold = Math.ceil((seconds * host.rate) / BLOCK), most = Math.ceil((TING_BOUNCE_MOST_SECONDS * host.rate) / BLOCK);
  // as a note of the song: a Loop pad starts from its beginning and ends with the release
  await host.send({ type: 'noteOn', note, velocity: 127, song: true });
  let loud = 0, last = 0;
  const count = (): void => { if (render() >= QUIET) { loud++; last = blocks.length; } };
  do count(); while (blocks.length < hold && blocks.length < most && sounds());
  await host.send({ type: 'noteOff', note });
  const rest = Math.ceil((QUIET_SECONDS * host.rate) / BLOCK);
  while (blocks.length < most && (sounds() || blocks.length - last < rest)) count();
  if (!loud) return null;
  const sum = blocks.slice(0, last).flatMap(([l, r]) => Array.from(l, (v, i) => (v + r[i]) / 2)), peak = sum.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const full = (amplitude: number): number => (UNITY * TING_LEVEL[amplitude]) / TING_LEVEL[100]; // what a full sample gives there
  const fits = TING_LEVEL.findIndex((_, a) => a > 0 && full(a) >= peak), amplitude = fits < 0 ? TING_LEVEL.length - 1 : fits;
  const scale = 32767 / Math.max(full(amplitude), peak); // over the top of Amplitude a print is a little quieter, not clipped
  const frames = Int16Array.from(sum, (v) => Math.round(v * scale));
  const pan = Math.max(-16, Math.min(16, Math.round(value('pan') + tingValue(config, 'group', group, 'pan') / 8)));
  let end = frames.length;
  while (end && Math.abs(frames[end - 1]) < 128) end--; // half a step of 8 bit
  return end ? { rate: host.rate, channels: 1, frames: frames.slice(0, end), amplitude, pan } : null;
}

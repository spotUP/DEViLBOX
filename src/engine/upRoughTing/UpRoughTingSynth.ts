/**
 * UpRoughTingSynth.ts - Up Rough Ting in DEViLBOX: 48 pads on notes 36 to 83, played by the Amiga Hybrid's 68k core.
 *
 * Sound: up-rough-ting/core over amiga-hybrid/core/hy_core.s in up-rough-ting-wasm. Worklet: public/up-rough-ting/UpRoughTing.worklet.js.
 * Integration pattern: ChordismSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';
import { base64ToBytes } from '@/lib/persistence/typedJson';
import { UP_ROUGH_TING_BLOCKS, UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, type UpRoughTingBlock, type UpRoughTingConfig, type UpRoughTingSound } from './upRoughTingParams';
import { tingFrames, tingNoRoom, tingPlayed, tingValue, withTingValue } from './upRoughTingKit';
import { tingSynthValues } from './upRoughTingSynths';
import { tingVoiceSlots, tingVoiceState, tingVoiceValue, type TingVoiceSlot } from './upRoughTingVoice';
import { getMicStream } from '@/lib/voice/micCapture';
import { notify } from '@/stores/useNotificationStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { onSongRow, songBeatBpm } from '../songClock';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

/** Block, index, number of the control, value. The order of the blocks is UR_BLOCK_* in ur_core.h. */
type ControlValue = [block: number, index: number, id: number, value: number];
const PLAYED: readonly UpRoughTingBlock[] = ['pad', 'group', 'master'];

/** Every control the core has, with what the instrument stores or the start value. */
export function upRoughTingValues(config: UpRoughTingConfig): ControlValue[] {
  // The synth presets (block 3) have their own numbers: the patch bytes, upRoughTingSynths.ts
  const presets = tingSynthValues(config).map(([index, id, value]): ControlValue => [PLAYED.length, index, id, value]);
  return [...PLAYED.flatMap((block, b) => Array.from({ length: UP_ROUGH_TING_BLOCKS[block] }, (_, index) =>
    UP_ROUGH_TING_PARAMS[block].map((p, id): ControlValue => {
      const stored = config[block]?.[index]?.[p.key];
      return [b, index, id, stored === undefined ? tingValue(config, block, index, p.key) : Number.isFinite(stored) ? Math.round(stored) : p.def];
    })).flat()), ...presets];
}

const TEMPO = UP_ROUGH_TING_PARAMS.master.findIndex((p) => p.key === 'tempo');

/** The same with the tempo of the song: the tracker's, never a stored one. */
export function playedValues(config: UpRoughTingConfig): ControlValue[] {
  const { min, max } = UP_ROUGH_TING_PARAMS.master[TEMPO];
  const tempo = Math.min(max, Math.max(min, Math.round(songBeatBpm(useTransportStore.getState().bpm) * 100)));
  return upRoughTingValues(config).map((v) => (v[0] === PLAYED.indexOf('master') && v[2] === TEMPO ? [v[0], v[1], v[2], tempo] : v));
}

const sameSounds = (a: readonly UpRoughTingSound[], b: readonly UpRoughTingSound[]): boolean =>
  a === b || (a.length === b.length && a.every((s, i) => s === b[i] || (s.number === b[i].number && s.rate === b[i].rate && s.channels === b[i].channels && s.pcm === b[i].pcm)));

const sameSlots = (a: readonly TingVoiceSlot[], b: readonly TingVoiceSlot[]): boolean =>
  a.every((s, i) => s.mode === b[i].mode && s.loop === b[i].loop && s.duck === b[i].duck && sameSounds(s.sound ? [s.sound] : [], b[i].sound ? [b[i].sound as UpRoughTingSound] : []));

/**
 * `pitch`: the key the pad plays at (a MIDI number read against the pad's root note). None: the pad's own pitch.
 * `id`: the attack; its release carries the same one, and the worklet ends that note only while it still has its voice.
 * `key`: `pitch`, or the root note the pad had at the attack. `single`: the pad has one voice for all its keys.
 */
type NoteMessage = { type: 'noteOn' | 'noteOff'; note: number; id: number; pitch?: number; key?: number; single?: boolean; velocity?: number; time?: number; song?: boolean; keys?: boolean };
/** `playMode` of a pad that has a voice for each key. */
const PLAY_KEY = 1;
/** The owner of the notes that no tracker channel plays: keyboard, front and MIDI. */
const HAND = 'hand';

export class UpRoughTingSynth implements DevilboxSynth {
  readonly name = 'UpRoughTingSynth';
  readonly output: GainNode;

  private worklet: AudioWorkletNode | null = null;
  private config: UpRoughTingConfig;
  private values: ControlValue[];
  private ready = false;
  private disposed = false;
  private pendingNotes: NoteMessage[] = [];
  /** The last note each owner (the hand, or a channel of the song) began at each key, so its release ends that note and no other. */
  private begun = new Map<string, Pick<NoteMessage, 'note' | 'pitch' | 'id'>>();
  private attacks = 0;
  private initPromise: Promise<void>;
  /** Which pads sound now, 12 bits a group, lowest pad in bit 0. A loop that is switched off does not sound. */
  sounding: readonly number[] = [0, 0, 0, 0];
  /** Called when `sounding`, `waiting`, `voicePlaying`, `liveState` or `microphoneOpen` changes: each open front has its own. */
  readonly watchers = new Set<() => void>();
  /** Loops pressed by hand that wait for the bar, as `sounding`: these pads blink. */
  waiting: readonly number[] = [0, 0, 0, 0];
  /** The voice slot that plays, 1 to 4; 0 = none. */
  voicePlaying = 0;
  /** The live loop: 0 = none, 1 = it plays, 2 = it plays until the next bar line, 3 = the catch waits for a full bar. */
  liveState: 0 | 1 | 2 | 3 = 0;
  private liveSize = 0;
  private liveStart = 0;
  private voice = '';
  /** The sounds the core has in its memory; more than the kit when one was dropped. */
  private loaded: UpRoughTingSound[] = [];
  private slots: TingVoiceSlot[] = [];
  private microphone: { stream: MediaStream; node: MediaStreamAudioSourceNode } | null = null;
  private microphoneAsked = false;
  private unsubscribeTempo: () => void;
  private unsubscribeRows: () => void;
  private songRuns = false;
  private stoppedAt = -Infinity;
  private silence: ReturnType<typeof setTimeout> | undefined;

  constructor(config: UpRoughTingConfig = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = config;
    this.values = playedValues(config);
    this.unsubscribeTempo = useTransportStore.subscribe((state, before) => {
      if (state.bpm !== before.bpm || state.beatTicks !== before.beatTicks) this.applyConfig(this.config);
    });
    this.unsubscribeRows = onSongRow((row) => {
      this.songRuns = true;
      clearTimeout(this.silence);
      if (this.ready) this.worklet?.port.postMessage({ type: 'clock', ...row });
    });
    this.initPromise = this.initialize();
  }

  ensureInitialized(): Promise<void> {
    return this.initPromise;
  }

  private async initialize(): Promise<void> {
    const context = getDevilboxAudioContext();
    const base = `${import.meta.env.BASE_URL || '/'}up-rough-ting/UpRoughTing`;
    const load = async (file: string): Promise<Response> => {
      const response = await fetch(file);
      if (!response.ok) throw new Error(`Failed to load ${file}: ${response.status}`);
      return response;
    };
    const [, wasmBinary, js] = await Promise.all([
      addWorkletModuleOnce(context, `${base}.worklet.js`),
      load(`${base}.wasm`).then((r) => r.arrayBuffer()),
      load(`${base}.js`).then((r) => r.text()),
    ]);
    if (this.disposed) return;

    // The worklet scope has no URL; Emscripten only needs it to exist
    const jsCode = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n' + js;
    const worklet = new AudioWorkletNode(context, 'up-rough-ting-processor', { outputChannelCount: [2], numberOfInputs: 1, numberOfOutputs: 1 });
    this.worklet = worklet;
    worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.ready = true;
        worklet.port.postMessage({ type: 'set', values: this.values });
        this.sendSounds();
        this.sendVoice();
        if (this.microphone) this.microphone.node.connect(worklet);
        for (const message of this.pendingNotes) worklet.port.postMessage(message);
        this.pendingNotes = [];
      } else if (event.data.type === 'sounding') {
        this.sounding = event.data.groups;
        this.tellWatchers();
      } else if (event.data.type === 'waiting') {
        this.waiting = event.data.groups;
        this.tellWatchers();
      } else if (event.data.type === 'voicePlaying') {
        this.voicePlaying = event.data.slot;
        this.tellWatchers();
      } else if (event.data.type === 'live') {
        this.liveState = event.data.state;
        this.tellWatchers();
      } else if (event.data.type === 'voiceShort') {
        console.error('Up Rough Ting: no memory for the whole voice chain');
      } else if (event.data.type === 'soundsMissing' && event.data.added) {
        this.sendSounds(); // the memory is full of dropped sounds: the whole kit again, which ends what plays
      } else if (event.data.type === 'soundsMissing') {
        this.tellMissing(event.data.numbers);
      } else if (event.data.type === 'error') {
        console.error('Up Rough Ting error:', event.data.message);
      }
    };
    worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: context.sampleRate });
    worklet.connect(this.output);
    try {
      connectKeepalive(worklet, context);
    } catch { /* keepalive failed */ }
  }

  /** The core refused these sounds: the user is told which, and how much fits. */
  private tellMissing(numbers: readonly (number | string)[]): void {
    const sounds = this.config.sounds ?? [];
    // The count says how much fits; the core has the last word on what is missing
    const counted = tingNoRoom(sounds.map((s) => ({ name: s.name, rate: s.rate, frames: tingFrames(s) })));
    const names = numbers.map((n) => sounds.find((s) => s.number === n)?.name ?? String(n));
    notify.error(typeof numbers[0] === 'number' && counted || `No memory for ${names.join(', ')}. ${names.length === 1 ? 'It does' : 'They do'} not play. Make the sounds shorter.`);
  }

  /**
   * With the kit `before`: when one sound came or went, only the new one goes to the core and the loops that run play on.
   * Otherwise the whole kit, for which the core clears its memory and ends every voice.
   */
  private sendSounds(before?: readonly UpRoughTingSound[]): void {
    const kit = this.config.sounds ?? [], holds = (list: readonly UpRoughTingSound[], s: UpRoughTingSound) => list.some((l) => sameSounds([l], [s]));
    const fresh = kit.filter((s) => !holds(this.loaded, s));
    const added = !!before && fresh.length <= 1 && before.filter((s) => !holds(kit, s)).length <= 1 && !fresh.some((s) => this.loaded.some((l) => l.number === s.number));
    this.loaded = added ? [...this.loaded, ...fresh] : [...kit];
    if (added && !fresh.length) return;
    const sounds = (added ? fresh : kit).map(({ number, rate, channels, pcm }) => {
      const bytes = base64ToBytes(pcm);
      return { number, rate, channels, pcm: new Int16Array(bytes.buffer, 0, bytes.length >> 1) };
    });
    this.worklet?.port.postMessage({ type: 'sounds', sounds, added }, sounds.map((s) => s.pcm.buffer));
  }

  /** The chain and its values when they changed, and the slots whose sound or settings changed. */
  private sendVoice(): void {
    if (!this.ready || !this.worklet) return;
    const state = tingVoiceState(this.config), text = `${state.rows} ${state.gain} ${state.level} ${state.send} ${state.table.join()}`;
    if (text !== this.voice) {
      this.voice = text;
      this.worklet.port.postMessage({ type: 'voice', ...state });
    }
    const slots = tingVoiceSlots(this.config), before = this.slots;
    if (before.length && sameSlots(slots, before)) return;
    this.slots = slots;
    const changed = slots.flatMap((s) => {
      const old = before[s.slot], { slot, sound, mode, loop, duck } = s;
      if (old && sameSlots([s], [old])) return [];
      const settings = { slot, rate: sound?.rate ?? 0, channels: sound?.channels ?? 1, mode, loop, duck };
      // the same sound with a new setting: the worklet keeps its frames
      if (sound && old?.sound && sameSounds([sound], [old.sound])) return [settings];
      const bytes = sound ? base64ToBytes(sound.pcm) : new Uint8Array(0);
      return [{ ...settings, pcm: new Int16Array(bytes.buffer, 0, bytes.length >> 1) }];
    });
    this.worklet.port.postMessage({ type: 'voiceSlots', slots: changed });
  }

  /** Starts or lets go the sample of a voice slot (0 to 3; none = the chosen one). What that does is the slot's play mode. */
  voicePlay(on: boolean, slot = tingVoiceValue(this.config, 'slot') - 1): void {
    if (this.ready) this.worklet?.port.postMessage({ type: 'voicePlay', slot, on });
  }

  /** The last channel pressure of the keyboard, 0 to 255. */
  aftertouch = 0;
  /** Key pressure of a keyboard by MIDI note, 1 to 255. */
  private readonly keyPressure = new Map<number, number>();
  /** The punch effects that are held, with the pressure they were held with. */
  private readonly punches = new Map<number, number>();

  /** Hold a punch effect, 0 to 9 in the order of the front. Pressure 1 to 255; 0 lets go. A pressed keyboard gives the pressure instead. */
  punch(punch: number, pressure: number): void {
    if (!this.ready) return;
    if (pressure) this.punches.set(punch, pressure); else this.punches.delete(punch);
    this.worklet?.port.postMessage({ type: 'punch', punch, pressure: pressure && (this.aftertouch || pressure) });
  }

  /** The live loop: 1 catches the last bar of the output, 0 lets go at once, 2 on the next bar line. A new catch is the whole bar;
   *  within a bar after another loop it waits until that bar is full. */
  live(state: 0 | 1 | 2): void {
    if (!this.ready) return;
    if (state === 1 && !this.liveState) this.liveSize = this.liveStart = 0;
    if (state === 0 || !this.liveState) this.liveState = state === 1 ? 1 : 0; // the core's answer comes later and corrects it
    this.worklet?.port.postMessage({ type: 'live', state });
  }

  /** The piece of the caught bar that plays. Size 0 to 4 = the bar, 1/2, 1/4, 1/8, 1/16; start 0 to 255 of the bar, not used for a whole bar. */
  liveWindow({ size = this.liveSize, start = this.liveStart }: { size?: number; start?: number }): void {
    if (!this.ready) return;
    this.liveSize = size;
    this.liveStart = start;
    this.worklet?.port.postMessage({ type: 'liveWindow', size, start });
  }

  /** The pitch wheel, -1 to 1: two semitones each way. Loops that lie on the clock by their pitch do not bend. */
  pitchBend(bend: number): void {
    if (this.ready) this.worklet?.port.postMessage({ type: 'pitchBend', value: Math.round(bend * (bend < 0 ? 8192 : 8191)) });
  }

  /** The pressure on one pad, 0 to 255: what the synth preset of the pad says it moves (pitch, rate, cutoff). A sample ignores it. */
  padPressure(pad: number, value: number): void {
    if (this.ready && pad >= 0 && pad < UP_ROUGH_TING_BLOCKS.pad) this.worklet?.port.postMessage({ type: 'pressure', pad, value });
  }

  /** The pressure of one key, for the pad it plays. With Keys on all keys play one pad, which has one pressure: the greatest. */
  private pressKey(midi: number, value: number): void {
    if (value) this.keyPressure.set(midi, value); else if (!this.keyPressure.delete(midi)) return;
    const keys = tingPlayed(this.config, midi);
    this.padPressure(keys ? keys.pad : midi - UP_ROUGH_TING_FIRST_NOTE, keys ? Math.max(0, ...this.keyPressure.values()) : value);
  }

  /** Raw MIDI of the keyboard: key pressure (the pad of that key), channel pressure (sirens, held punch effects, repeated notes), the modulation wheel (controller 1) and the sustain pedal (64). */
  midiIn(status: number, d1: number, d2: number): void {
    if (!this.ready) return;
    const kind = status & 0xf0, port = this.worklet?.port, byte = (v: number) => Math.round((v * 255) / 127);
    if (kind === 0xa0) this.pressKey(d1, byte(d2));
    else if (kind === 0xd0) {
      this.aftertouch = byte(d1);
      port?.postMessage({ type: 'pressure', value: this.aftertouch });
      for (const [punch, pressure] of this.punches) this.punch(punch, pressure);
    }
    else if (kind === 0xb0 && d1 === 1) port?.postMessage({ type: 'modulation', value: byte(d2) });
    else if (kind === 0xb0 && d1 === 64) port?.postMessage({ type: 'sustain', on: d2 >= 64 });
  }

  get microphoneOpen(): boolean {
    return this.microphone !== null;
  }

  /** Asks for the microphone and plays it through the voice section. Only ever called from a control the user pressed. */
  async openMicrophone(): Promise<void> {
    if (this.microphone || this.microphoneAsked) return;
    this.microphoneAsked = true;
    try {
      const stream = await getMicStream();
      if (this.disposed || !this.microphoneAsked) { stream.getTracks().forEach((t) => t.stop()); return; }
      const node = getDevilboxAudioContext().createMediaStreamSource(stream);
      this.microphone = { stream, node };
      if (this.worklet) node.connect(this.worklet);
      this.tellWatchers();
    } finally {
      this.microphoneAsked = false;
    }
  }

  closeMicrophone(): void {
    this.microphoneAsked = false;
    if (!this.microphone) return;
    this.microphone.node.disconnect();
    this.microphone.stream.getTracks().forEach((t) => t.stop());
    this.microphone = null;
    this.tellWatchers();
  }

  private tellWatchers(): void { for (const tell of this.watchers) tell(); }

  applyConfig(config: UpRoughTingConfig): void {
    const before = this.values, oldSounds = this.config.sounds ?? [], newSounds = !sameSounds(oldSounds, config.sounds ?? []);
    this.config = config;
    this.values = playedValues(config);
    if (!this.ready || !this.worklet) return;
    const moved = this.values.filter((v, i) => v[3] !== before[i][3]);
    if (moved.length) this.worklet.port.postMessage({ type: 'set', values: moved });
    if (newSounds) this.sendSounds(oldSounds);
    this.sendVoice();
  }

  private send(message: NoteMessage): void {
    if (this.ready && this.worklet) this.worklet.port.postMessage(message);
    else this.pendingNotes.push({ ...message, time: undefined });
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(frequency: number | string, time?: number, velocity?: number): this {
    // Keys: a key played by hand (front, keyboard, MIDI) is the Keys pad at that key, in all twelve tones
    const midi = toMidi(frequency), key = tingPlayed(this.config, midi);
    // A key of Keys is a note, not the switch of a loop: as a note of the song it starts at once and ends with its release. A loop the hand started plays on under it
    this.begin(HAND, midi, { note: key ? UP_ROUGH_TING_FIRST_NOTE + key.pad : midi, pitch: key?.pitch, time, song: key ? true : undefined, keys: key ? true : undefined }, velocity);
    return this;
  }

  /** A pad pressed by hand that plays itself also with Keys on: the pads and bank keys of the desktop view. The hand lets it go as any note. */
  padAttack(frequency: number | string, time?: number, velocity?: number): void {
    const midi = toMidi(frequency);
    this.begin(HAND, midi, { note: midi, time }, velocity);
  }

  /**
   * A note of the song: a Loop pad starts from its beginning every time and stops with the note off. Its note names the pad, `keyPitch`
   * the key, `channel` who plays it: `releaseNote` with the same channel ends it.
   */
  songAttack(frequency: number | string, time?: number, velocity?: number, keyPitch?: number, channel = 0): void {
    const note = toMidi(frequency), before = this.begun.get(`${channel}:${note}`);
    this.begin(channel, note, { note, pitch: keyPitch, time, song: true }, velocity);
    // A channel plays one key of a pad: a slide row sends no release for the key before it. After the attack, so Legato still glides
    if (before && before.pitch !== keyPitch) this.send({ type: 'noteOff', ...before, time });
  }

  private begin(owner: number | typeof HAND, midi: number, played: Pick<NoteMessage, 'note' | 'pitch' | 'time' | 'song' | 'keys'>, velocity = 0.8): void {
    const { note, pitch } = played, pad = note - UP_ROUGH_TING_FIRST_NOTE, id = ++this.attacks;
    this.begun.set(`${owner}:${midi}`, { note, pitch, id });
    this.send({
      type: 'noteOn', ...played, id, key: pitch ?? tingValue(this.config, 'pad', pad, 'rootNote'),
      single: tingValue(this.config, 'pad', pad, 'playMode') !== PLAY_KEY, velocity: Math.max(1, Math.round(velocity * 127)),
    });
  }

  /** Ends the note that this channel (none: the hand) began at this key, and only that one. */
  releaseNote(frequency: number | string, time?: number, channel?: number): void {
    // The record stays: a cut may come after a release that was sent ahead, and the worklet does the first of the two
    const begun = this.begun.get(`${channel ?? HAND}:${toMidi(frequency)}`);
    if (begun) this.send({ type: 'noteOff', ...begun, time });
  }

  /** With a note: the hand lets it go. Without one: Stop. */
  triggerRelease(frequency?: number | string, time?: number): this {
    if (frequency !== undefined) {
      this.releaseNote(frequency, time);
      this.pressKey(toMidi(frequency), 0); // not every keyboard says that the pressure is gone
      return this;
    }
    this.begun.clear();
    this.keyPressure.clear();
    if (this.ready) this.allOff(time);
    else this.pendingNotes = [];
    return this;
  }

  /**
   * Stop ends the song and leaves the loops of the hand running; Stop again ends them too. Play stops everything first, so the
   * second Stop waits a moment and does nothing when a song has started. One Stop arrives as several calls.
   */
  private allOff(time?: number): void {
    this.worklet?.port.postMessage({ type: 'allNotesOff', loops: true, time });
    const now = performance.now(), again = !this.songRuns && now - this.stoppedAt > 100;
    this.songRuns = false;
    this.stoppedAt = now;
    if (!again) return;
    clearTimeout(this.silence);
    this.silence = setTimeout(() => {
      if (!useTransportStore.getState().isPlaying) this.worklet?.port.postMessage({ type: 'allNotesOff' });
    }, 400);
  }

  /** `param` is block.index.key, as 'pad.3.amplitude'; the master's index is 0. */
  set(param: string, value: number): void {
    const [block, index, key] = param.split('.') as [UpRoughTingBlock, string, string];
    const next = withTingValue(this.config, block, Number(index), key, value);
    if (next !== this.config) this.applyConfig(next);
  }

  get(param: string): number | undefined {
    const [block, index, key] = param.split('.') as [UpRoughTingBlock, string, string];
    return UP_ROUGH_TING_PARAMS[block]?.some((p) => p.key === key) ? tingValue(this.config, block, Number(index), key) : undefined;
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeTempo();
    this.unsubscribeRows();
    clearTimeout(this.silence);
    this.closeMicrophone();
    if (this.worklet) endWorklet(this.worklet);
    this.worklet = null;
    this.ready = false;
  }
}

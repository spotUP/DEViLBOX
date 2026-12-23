/**
 * The message protocol between NuadeEngine (main thread) and public/nuade/Nuade.worklet.js (plan D4).
 *
 * The message names are the single list both sides and the tests read: `NUADE_IN_MESSAGES` is what the worklet must
 * handle, `NUADE_OUT_MESSAGES` is all it may post. `parseNuadeOut` is the one place a posted message is validated.
 */

import type { RowClip } from '@engine/rowPreview/rowClip';

/** A companion file a player opens beside the module (samples, instrument banks), by name. */
export interface NuadeCompanion { name: string; data: ArrayBuffer }

/** Capability bits of `nw_caps()`; at the pinned upstream only StateRead can be set. */
export const NuadeCap = { StateRead: 1, CellWrite: 2, InstrumentWrite: 4, ModuleWrite: 8 } as const;

export type NuadeIn =
  | { type: 'init'; wasmBinary: ArrayBuffer | null; jsCode: string | null; sampleRate?: number }
  | { type: 'loadModule'; bytes: ArrayBuffer; playerId: string; fileName: string; subsong: number | undefined; companions: NuadeCompanion[] }
  /** latencyFrames: output latency, so `position` is read at the frame being heard. */
  | { type: 'play'; latencyFrames?: number }
  | { type: 'stop' }
  | { type: 'pause' }
  | { type: 'setSubsong'; index: number }
  /** Bit N set = voice N audible. */
  | { type: 'setMuteMask'; mask: number }
  /** Isolation slots and dub sends (worklets/channel-outputs.js). */
  /** `only` / `without`: the player's instrument numbers the slot carries / leaves out (all without them). */
  | { type: 'addIsolation'; slotIndex: number; channelMask: number; only?: number[]; without?: number[] }
  | { type: 'removeIsolation'; slotIndex: number }
  | { type: 'dubChannelEnable'; channel: number }
  | { type: 'dubChannelDisable'; channel: number }
  | { type: 'dubChannelDisableAll' }
  /** The edited module while it plays: opened, sought to the frame already played, played on. */
  | { type: 'swapModule'; bytes: ArrayBuffer }
  /** `loopStart` (Play Pattern from a row past the loop start): the song's state is saved there on the way to `frame`. */
  | { type: 'seek'; frame: number; loopStart?: number }
  /** Play Pattern: output frames [startFrame, endFrame) repeat gaplessly; null clears it. */
  | { type: 'setLoopFrames'; loop: { startFrame: number; endFrame: number } | null }
  /** A grid row rendered by the row-preview worker, played out of the engine's own output while the song is stopped. */
  | { type: 'playRowClip'; clip: RowClip }
  /** The app setting, 0-100 (%); the worklet hands it to nw_set_separation as 0..1. */
  | { type: 'setStereoSeparation'; value: number }
  /** Varispeed (tape transport): song frames per output frame, 0.001..4 (the tracker scratch, the pitch slider). */
  | { type: 'setRate'; rate: number }
  /** Read bytes of the player's typed state (answered with `state`). */
  | { type: 'requestState'; offset: number; len: number }
  /** Edit slot: forwarded to nw_cell_write / nw_instrument_write, which answer -ENOSYS until upstream publishes a write API. */
  | { type: 'cellWrite'; pattern: number; row: number; channel: number; values: number[] }
  | { type: 'instrumentWrite'; instrument: number; param: number; value: number }
  /** Keyboard voice (nw_key_*, Medley only): the song's module opened on a parked second player, played one key at a time. */
  | { type: 'keyLoad'; bytes: ArrayBuffer; playerId: string; fileName: string }
  /** `sounding` = the replayer's note value (track note + transposes) the key plays with `instrument`. */
  | { type: 'keyOn'; instrument: number; sounding: number }
  | { type: 'keyOff' };

export interface NuadeVoiceState { note: number; instrument: number; volume: number; pan: number; active: boolean }

export type NuadeOut =
  | { type: 'ready' }
  | {
      type: 'moduleLoaded';
      voices: number; subsongs: number; defaultSubsong: number;
      /** The subsong the load started (the asked one, else the default). */
      startedSubsong?: number;
      playerId: string; playerName: string;
      meta: Record<string, string>;
      instruments: { index: number; name: string }[];
      caps: number;
    }
  | { type: 'subsongStarted'; index: number }
  /** Once per tick snapshot that changed row, read at the frame being heard. */
  | { type: 'position'; frame: number; order: number; pattern: number; row: number; tick: number; speed: number; tempo: number; voices: NuadeVoiceState[] }
  /** Peak per voice, about 20 Hz. */
  | { type: 'vu'; levels: number[] }
  /** The shape EaglePlayer posts to useOscilloscopeStore.updateChannelData. */
  | { type: 'oscData'; channels: Int16Array[]; frame: number; sampleRate: number }
  | { type: 'songEnd' }
  | { type: 'swapDone'; ms: number }
  /** The answer to a cellWrite / instrumentWrite: 0 ok, negative errno (-52 = no write API). */
  | { type: 'writeResult'; op: 'cell' | 'instrument'; status: number }
  | { type: 'state'; offset: number; bytes: ArrayBuffer }
  | { type: 'stopped' }
  /** The row clip player (worklets/row-clip.js): a clip started / ran out. */
  | { type: 'rowClipStarted'; frames: number }
  | { type: 'rowClipDone' }
  | { type: 'error'; message: string };

/** Every message type the worklet handles itself (the isolation / dub kinds go through channel-outputs.js). */
export const NUADE_IN_MESSAGES = [
  'init', 'loadModule', 'play', 'stop', 'pause', 'setSubsong', 'setMuteMask',
  'swapModule', 'seek', 'setLoopFrames', 'playRowClip', 'setStereoSeparation', 'setRate', 'requestState', 'cellWrite', 'instrumentWrite',
  'keyLoad', 'keyOn', 'keyOff',
] as const satisfies readonly NuadeIn['type'][];

/** The dub / isolation kinds handled by DevilboxChannelOutputs. */
export const NUADE_CHANNEL_OUTPUT_MESSAGES = [
  'addIsolation', 'removeIsolation', 'dubChannelEnable', 'dubChannelDisable', 'dubChannelDisableAll',
] as const satisfies readonly NuadeIn['type'][];

export const NUADE_OUT_MESSAGES = [
  'ready', 'moduleLoaded', 'subsongStarted', 'position', 'vu', 'oscData', 'songEnd', 'swapDone', 'writeResult', 'state', 'stopped', 'rowClipStarted', 'rowClipDone', 'error',
] as const satisfies readonly NuadeOut['type'][];

/**
 * Voices the engine's AudioWorkletNode declares outputs for (dub sends are outputs 5..), at least the largest voice
 * count of any nuade player in the corpus (nuadeVoiceCount.test.ts measures it).
 */
export const NUADE_NODE_VOICES = 8;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** Validate a message posted by the worklet; null for anything that is not one of NuadeOut. */
export function parseNuadeOut(data: unknown): NuadeOut | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  switch (d.type) {
    case 'ready': case 'songEnd': case 'stopped':
      return { type: d.type };
    case 'moduleLoaded':
      return isNum(d.voices) && isNum(d.subsongs) && isNum(d.defaultSubsong) && isStr(d.playerId) && isStr(d.playerName)
        && isNum(d.caps) && Array.isArray(d.instruments) && d.meta !== null && typeof d.meta === 'object'
        ? (d as unknown as NuadeOut) : null;
    case 'rowClipStarted':
      return isNum(d.frames) ? { type: 'rowClipStarted', frames: d.frames } : null;
    case 'rowClipDone':
      return { type: 'rowClipDone' };
    case 'subsongStarted':
      return isNum(d.index) ? { type: 'subsongStarted', index: d.index } : null;
    case 'position':
      return ['frame', 'order', 'pattern', 'row', 'tick', 'speed', 'tempo'].every((k) => isNum(d[k])) && Array.isArray(d.voices)
        ? (d as unknown as NuadeOut) : null;
    case 'vu':
      return Array.isArray(d.levels) ? { type: 'vu', levels: d.levels as number[] } : null;
    case 'oscData':
      return Array.isArray(d.channels) && isNum(d.frame) && isNum(d.sampleRate) ? (d as unknown as NuadeOut) : null;
    case 'writeResult':
      return (d.op === 'cell' || d.op === 'instrument') && isNum(d.status) ? { type: 'writeResult', op: d.op, status: d.status } : null;
    case 'swapDone':
      return isNum(d.ms) ? { type: 'swapDone', ms: d.ms } : null;
    case 'state':
      return isNum(d.offset) && d.bytes instanceof ArrayBuffer ? { type: 'state', offset: d.offset, bytes: d.bytes } : null;
    case 'error':
      return isStr(d.message) ? { type: 'error', message: d.message } : null;
    default:
      return null;
  }
}

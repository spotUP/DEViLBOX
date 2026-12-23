/**
 * An instrument slot that sounds nothing must do no audio-thread work.
 *
 * A worklet output of zeros is not silence to Chrome: every effect behind it runs at full cost. A song with nine
 * sampler chains (reverbs, a phaser) needed more than the whole audio thread, though two of them sound at a time, and
 * went on needing it after stop (VOICES-SONG-TOO-HEAVY, 2026-12-23). A slot is taken out of the graph while its
 * instruments are silent, its tail has rung out, and no row nearby plays them.
 *
 * The song's own rows wake it ahead of the note, so no attack is lost. The signal wakes it too, for what the rows do
 * not tell: an unmute or a fade-in within a held sample.
 */
import { connectAudio } from './connectAudio';
import { endWorklet } from '../audio/endWorklet';

/** Rows before and after a note in which its slot stays awake; about 1 s at the fastest usual tempo, 2 s at 120 BPM. */
export const NEAR_ROWS = 16;

interface Cell { note?: number; instrument?: number; [field: string]: unknown }
interface RowPattern { channels: readonly { rows: readonly Cell[] }[] }
interface SlotNotes { ids: readonly number[]; channelMask: number }

/** Position jump, pattern break, pattern loop: the rows that follow are not the ones listed next. */
function jumps(cell: Cell): boolean {
  for (let i = 1; i <= 8; i++) {
    const n = i === 1 ? '' : i;
    const type = cell[`effTyp${n}`];
    if (type === 0x0b || type === 0x0d || (type === 0x0e && ((cell[`eff${n}`] as number) & 0xf0) === 0x60)) return true;
  }
  return false;
}

/** Whether a row near `row` can play one of the slot's instruments. Doubt (a jump, a missing pattern) counts as yes. */
export function notesNear(patterns: readonly RowPattern[], order: readonly number[], position: number, row: number, { ids, channelMask }: SlotNotes): boolean {
  const here = patterns[order[position]];
  const next = patterns[order[(position + 1) % order.length]];
  if (!here || !next) return true;
  const plays = (pattern: RowPattern, r: number): boolean => pattern.channels.some(({ rows }, ch) => {
    const cell = rows[r];
    if (!cell) return ch === 0; // past the end of a short pattern
    if (jumps(cell)) return true;
    // A note without an instrument number plays the channel's last instrument.
    return cell.instrument ? ids.includes(cell.instrument) : !!cell.note && (channelMask & (1 << ch)) !== 0;
  });
  const length = here.channels[0]?.rows.length ?? 0;
  for (let r = Math.max(0, row - NEAR_ROWS); r < row + NEAR_ROWS; r++) {
    // Past the end: the next pattern, or this one again when it loops.
    if (r < length ? plays(here, r) : plays(next, r - length) || plays(here, r - length)) return true;
  }
  return false;
}

export interface SlotSleeper {
  /** Whether a row near the play position plays the slot's instruments; false when stopped. */
  setNear(near: boolean): void;
  dispose(): void;
}

/**
 * Join `exit` (the end of a slot's chain) to `destination`, and part them while the slot is silent. `source` is the
 * worklet output that feeds the chain: it is listened to all the time, the chain only while it is joined.
 */
export function createSlotSleeper(ctx: BaseAudioContext, source: AudioWorkletNode, output: number, exit: GainNode, destination: Parameters<typeof connectAudio>[1]): SlotSleeper {
  connectAudio(exit, destination);
  let presence: AudioWorkletNode | null = null;
  // An offline render runs ahead of any message, so a slot there never sleeps.
  if (!('startRendering' in ctx)) {
    try {
      presence = new AudioWorkletNode(ctx, 'signal-presence', { numberOfInputs: 2, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
      source.connect(presence, output, 0);
      exit.connect(presence, 0, 1);
    } catch { presence = null; /* no idle gate on this context: the slot stays awake */ }
  }
  let awake = true;
  let near = true;
  let sounding = false;
  const sync = () => {
    if (!presence || awake === (near || sounding)) return;
    awake = !awake;
    if (awake) { connectAudio(exit, destination); exit.connect(presence, 0, 1); }
    else exit.disconnect();
  };
  if (presence) presence.port.onmessage = (e: MessageEvent<{ sounding: boolean }>) => { sounding = e.data.sounding; sync(); };
  return {
    setNear(next) { near = next; sync(); },
    dispose() {
      if (presence) { try { source.disconnect(presence, output); } catch { /* already gone */ } endWorklet(presence); presence = null; }
      try { exit.disconnect(); } catch { /* already gone */ }
    },
  };
}

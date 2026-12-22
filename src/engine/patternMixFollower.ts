/**
 * Plays the pattern's pan and send columns: each value moves the channel's mixer pan or bus send when its row is heard,
 * and holds until the next value in that column. The mixer's own settings are not written; they return on stop.
 */
import { MIX_COLUMNS, MIX_SEND_BUS, mixPanToPan, mixSendToLevel, patternMixChannels, type MixColumn } from '@/lib/tracker/mixColumns';
import { getSendBusManager } from './SendBusManager';
import { getToneEngine } from './ToneEngine';
import { getChannelRoutedEffectsManager, refreshChannelIsolation } from './tone/ChannelRoutedEffects';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { notify } from '@/stores/useNotificationStore';
import { scheduleWasmEffectRebuild } from '@/stores/storeAccess';

/** A native engine reports itself, and its slots get built, shortly after play starts. */
const ENGINE_SETTLE_MS = 800;

type Held = Partial<Record<MixColumn, number>>;

/** The last value of `column` at or before a row, looking back through the order; undefined when there is none. */
function valueBefore(order: readonly number[], songPos: number, row: number, channel: number, column: MixColumn): number | undefined {
  const { patterns } = useTrackerStore.getState();
  for (let pos = songPos; pos >= 0; pos--) {
    const pattern = patterns[order[pos]];
    const rows = pattern?.channels[channel]?.rows;
    if (!rows) continue;
    for (let r = pos === songPos ? row : Math.min(pattern.length, rows.length) - 1; r >= 0; r--) {
      const v = rows[r]?.[column];
      if (v !== undefined) return v;
    }
  }
  return undefined;
}

/** Which channels need a slot of their own, and what it must have. */
function slotSignature(): string {
  return [...patternMixChannels(useTrackerStore.getState().patterns)]
    .map(([ch, use]) => `${ch}${use.mixPan ? 'p' : ''}${use.sendA || use.sendB ? 's' : ''}`).join();
}

class PatternMixFollower {
  private held = new Map<number, Held>();
  private songPos = -1;
  private row = -1;
  private isNative: (() => boolean) | null = null;
  private signature = '';
  private refusalTimer: ReturnType<typeof setTimeout> | null = null;
  private refused = false;

  /** False while no pattern has a value and none is held: the player skips all of this. */
  needed(): boolean {
    return this.held.size > 0 || patternMixChannels(useTrackerStore.getState().patterns).size > 0;
  }

  /** Playback starts. `isNative`: a player engine renders the channels, so they do not pass the mixer strips. */
  begin(isNative: () => boolean): void {
    this.isNative = isNative;
    this.refused = false;
    this.songPos = this.row = -1;
    this.signature = slotSignature();
    if (this.signature) this.checkLater();
  }

  /** The row at `songPos` is heard now. */
  follow(order: readonly number[], songPos: number, row: number): void {
    if (!this.needed() || (songPos === this.songPos && row === this.row)) return;
    const next = (songPos === this.songPos && row === this.row + 1) || (songPos === this.songPos + 1 && row === 0 && this.row >= 0);
    this.songPos = songPos;
    this.row = row;
    this.watchSlots();

    const { patterns } = useTrackerStore.getState();
    const pattern = patterns[order[songPos]];
    const used = patternMixChannels(patterns);
    for (const ch of new Set([...used.keys(), ...this.held.keys()])) {
      for (const column of MIX_COLUMNS) {
        // The next row carries its own values only. A start, a jump or a loop looks back for what holds here.
        const v = next ? pattern?.channels[ch]?.rows[row]?.[column] : valueBefore(order, songPos, row, ch, column);
        if (v !== undefined) this.hold(ch, column, v);
        else if (!next) this.release(ch, column);
      }
    }
  }

  /** Playback stopped: every channel goes back to its mixer settings. */
  reset(): void {
    if (this.refusalTimer) clearTimeout(this.refusalTimer);
    this.refusalTimer = null;
    this.isNative = null;
    this.songPos = this.row = -1;
    for (const [ch, held] of [...this.held]) for (const column of MIX_COLUMNS) if (held[column] !== undefined) this.release(ch, column);
  }

  private hold(ch: number, column: MixColumn, value: number): void {
    const held = this.held.get(ch) ?? {};
    this.held.set(ch, held);
    if (held[column] === value) return;
    held[column] = value;
    if (column === 'mixPan') {
      const pan = mixPanToPan(value);
      getToneEngine().setMixerChannelPan(ch, pan);
      getChannelRoutedEffectsManager()?.setSlotPan(ch, pan);
    } else {
      getSendBusManager().setSendLevel(ch, MIX_SEND_BUS[column], mixSendToLevel(value));
    }
  }

  private release(ch: number, column: MixColumn): void {
    const held = this.held.get(ch);
    if (held?.[column] === undefined) return;
    delete held[column];
    if (Object.keys(held).length === 0) this.held.delete(ch);
    const strip = useMixerStore.getState().channels[ch];
    if (column === 'mixPan') {
      getToneEngine().setMixerChannelPan(ch, strip?.pan ?? 0);
      getChannelRoutedEffectsManager()?.setSlotPan(ch, 0);
    } else {
      getSendBusManager().setSendLevel(ch, MIX_SEND_BUS[column], strip?.sendLevels[MIX_SEND_BUS[column]] ?? 0);
    }
  }

  /** A first value typed into a channel during play: a native engine's channel needs a slot for it. */
  private watchSlots(): void {
    const signature = slotSignature();
    if (signature === this.signature) return;
    this.signature = signature;
    if (!this.isNative?.()) return;
    scheduleWasmEffectRebuild();
    this.checkLater();
  }

  private checkLater(): void {
    if (this.refusalTimer) clearTimeout(this.refusalTimer);
    this.refusalTimer = setTimeout(() => { this.refusalTimer = null; void this.warnIfUnheard(); }, ENGINE_SETTLE_MS);
  }

  /** Says so, once per play, when the song's player cannot give a channel its own output. */
  private async warnIfUnheard(): Promise<void> {
    if (this.refused || !this.isNative?.()) return;
    const channels = [...patternMixChannels(useTrackerStore.getState().patterns).keys()];
    if (channels.length === 0) return;
    const { engine } = await refreshChannelIsolation();
    if (this.refused || !this.isNative) return;
    if (!engine) {
      this.refused = true;
      notify.warning('The player of this song mixes its channels itself, so the pan and send columns are not heard.');
      return;
    }
    const without = useMixerStore.getState().channelsWithoutSlot;
    const unheard = channels.filter((ch) => without.includes(ch)).map((ch) => ch + 1);
    if (unheard.length === 0) return;
    this.refused = true;
    notify.warning(`The player of this song has no free channel output for the pan and send columns of channel ${unheard.join(', ')}.`);
  }
}

export const patternMixFollower = new PatternMixFollower();

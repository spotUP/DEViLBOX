/**
 * SendBusManager — send/return buses for parallel effects.
 *
 *   channel → send gain → bus insert chain → level → mute → master effects
 *
 * A bus's effects live in ChannelEffectsManager under the bus's chain key, like
 * every other insert chain. The last two buses are built when first used.
 */

import * as Tone from 'tone';
import { getChannelEffectsManager } from './ChannelEffectsManager';
import { connectAudio } from './tone/connectAudio';
import { AlignDelay } from './tone/AlignDelay';
import { NUM_SEND_BUSES, chainKey } from '@/lib/mixer/mixerRouting';

/** Buses built with the engine; the others on first use, so a song without them has no extra nodes. */
const EAGER_BUSES = 4;
const RAMP_SEC = 0.05;

interface SendBus {
  input: Tone.Gain;
  /** End of the insert chain, the return level. */
  volume: Tone.Gain;
  /** The bus mute. */
  output: Tone.Gain;
  align: AlignDelay;
}

/** Where a channel's post-insert audio can be tapped: its strip, and its isolation slot when it has one. */
export type SendSource = 'strip' | 'slot';

interface Source { channel: number; node: unknown; gains: Map<number, Tone.Gain> }

class SendBusManager {
  private master: Tone.Gain | null = null;
  private buses = new Map<number, SendBus>();
  private levels = new Map<string, number>(); // `${channel}-${bus}`
  private sources = new Map<string, Source>(); // `${source}-${channel}`

  /** @param masterEffectsInput The node the return buses feed. */
  init(masterEffectsInput: Tone.Gain): void {
    this.dispose();
    this.master = masterEffectsInput;
    for (let i = 0; i < EAGER_BUSES; i++) this.bus(i);
  }

  private bus(index: number): SendBus | null {
    const existing = this.buses.get(index);
    if (existing) return existing;
    if (!this.master || index < 0 || index >= NUM_SEND_BUSES) return null;
    const key = chainKey({ kind: 'send', bus: index });
    const input = getChannelEffectsManager().getChainInput(key);
    const volume = getChannelEffectsManager().getChainOutput(key);
    const output = new Tone.Gain(1);
    volume.connect(output);
    output.connect(this.master);
    const bus = { input, volume, output, align: new AlignDelay(output, this.master) };
    this.buses.set(index, bus);
    return bus;
  }

  setBusVolume(busIndex: number, level: number): void {
    if (level === 1 && !this.buses.has(busIndex)) return;
    this.bus(busIndex)?.volume.gain.rampTo(level, RAMP_SEC);
  }

  setBusMute(busIndex: number, muted: boolean): void {
    if (!muted && !this.buses.has(busIndex)) return;
    this.bus(busIndex)?.output.gain.rampTo(muted ? 0 : 1, RAMP_SEC);
  }

  /** Delay compensation per bus, seconds. */
  setAlignment(seconds: readonly number[]): void {
    seconds.forEach((s, i) => { if (s > 0 || this.buses.has(i)) this.bus(i)?.align.set(s); });
  }

  /** How much of a channel goes to a bus. Kept for a strip or slot that is built later. */
  setSendLevel(channel: number, busIndex: number, level: number): void {
    if (level > 0) this.levels.set(`${channel}-${busIndex}`, level);
    else this.levels.delete(`${channel}-${busIndex}`);
    for (const source of this.sources.values()) {
      if (source.channel !== channel) continue;
      const gain = source.gains.get(busIndex) ?? (level > 0 ? this.tap(source, busIndex, 0) : null);
      gain?.gain.rampTo(level, RAMP_SEC);
    }
  }

  /** A channel's strip or slot now exists: feed its sends from `node`. */
  attachSource(kind: SendSource, channel: number, node: unknown): void {
    this.detachSource(kind, channel);
    const source: Source = { channel, node, gains: new Map() };
    this.sources.set(`${kind}-${channel}`, source);
    for (let i = 0; i < NUM_SEND_BUSES; i++) {
      const level = this.levels.get(`${channel}-${i}`) ?? 0;
      if (level > 0) this.tap(source, i, level);
    }
  }

  detachSource(kind: SendSource, channel: number): void {
    const source = this.sources.get(`${kind}-${channel}`);
    if (!source) return;
    for (const gain of source.gains.values()) gain.dispose();
    this.sources.delete(`${kind}-${channel}`);
  }

  private tap(source: Source, busIndex: number, level: number): Tone.Gain | null {
    const bus = this.bus(busIndex);
    if (!bus) return null;
    const gain = new Tone.Gain(level);
    connectAudio(source.node, gain);
    gain.connect(bus.input);
    source.gains.set(busIndex, gain);
    return gain;
  }

  dispose(): void {
    for (const source of this.sources.values()) for (const gain of source.gains.values()) gain.dispose();
    this.sources.clear();
    for (const [index, bus] of this.buses) {
      bus.align.dispose();
      bus.output.dispose();
      getChannelEffectsManager().disposeChannel(chainKey({ kind: 'send', bus: index }));
    }
    this.buses.clear();
  }
}

// Singleton
let instance: SendBusManager | null = null;

export function getSendBusManager(): SendBusManager {
  if (!instance) {
    instance = new SendBusManager();
  }
  return instance;
}

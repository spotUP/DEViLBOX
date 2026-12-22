/**
 * The mixer's group buses: channels in, insert chain, level and mute, pan,
 * master effects. A bus exists exactly as long as its group does.
 *
 * Two ways in: a strip still needs the sample level that `masterInput` gives a
 * strip without a group; an isolation slot carries its engine's level already.
 */
import * as Tone from 'tone';
import { getChannelEffectsManager } from './ChannelEffectsManager';
import { AlignDelay } from './tone/AlignDelay';
import { chainKey, isGroupSilenced, type MixerGroupState } from '@/lib/mixer/mixerRouting';

const RAMP_SEC = 0.05;

interface GroupBus {
  input: Tone.Gain;
  stripInput: Tone.Gain;
  /** End of the insert chain; carries the group's level, 0 while silenced. */
  level: Tone.Gain;
  pan: Tone.Panner;
  align: AlignDelay;
  meter: Tone.Meter;
}

export class MixerGroupBuses {
  private readonly buses = new Map<number, GroupBus>();
  private readonly destination: Tone.Gain;

  private stripGain = 1;

  constructor(destination: Tone.Gain) { this.destination = destination; }

  /** The sample level (linear) strips get in front of the bus. */
  setStripGain(gain: number): void {
    this.stripGain = gain;
    for (const bus of this.buses.values()) bus.stripInput.gain.rampTo(gain, RAMP_SEC);
  }

  /** Build missing buses and set every level, mute, pan and delay. Removed groups go in `prune`. */
  sync(groups: readonly MixerGroupState[], channels: Parameters<typeof isGroupSilenced>[1], anySolo: boolean, delays: ReadonlyMap<number, number>): void {
    for (const g of groups) {
      const level = isGroupSilenced(g, channels, anySolo) ? 0 : g.volume;
      let bus = this.buses.get(g.id);
      if (!bus) {
        const key = chainKey({ kind: 'group', id: g.id });
        const input = getChannelEffectsManager().getChainInput(key);
        const out = getChannelEffectsManager().getChainOutput(key);
        // channelCount 2: Tone's default folds to mono (see ChannelRouting).
        const pan = new Tone.Panner({ pan: g.pan, channelCount: 2 });
        const meter = new Tone.Meter({ normalRange: true });
        out.gain.value = level;
        out.connect(pan);
        pan.connect(this.destination);
        pan.connect(meter);
        const stripInput = new Tone.Gain(this.stripGain);
        stripInput.connect(input);
        bus = { input, stripInput, level: out, pan, meter, align: new AlignDelay(pan, this.destination) };
        this.buses.set(g.id, bus);
      } else {
        bus.level.gain.rampTo(level, RAMP_SEC);
        bus.pan.pan.rampTo(g.pan, RAMP_SEC);
      }
      bus.align.set(delays.get(g.id) ?? 0);
    }
  }

  /** Drop the buses of groups that are gone. Call after their channels were sent elsewhere. */
  prune(groups: readonly Pick<MixerGroupState, 'id'>[]): void {
    for (const [id, bus] of [...this.buses]) {
      if (groups.some((g) => g.id === id)) continue;
      bus.stripInput.dispose();
      bus.align.dispose();
      bus.pan.dispose();
      bus.meter.dispose();
      getChannelEffectsManager().disposeChannel(chainKey({ kind: 'group', id }));
      this.buses.delete(id);
    }
  }

  /** Where an isolation slot enters the group. */
  input(id: number | null | undefined): Tone.Gain | null {
    return id == null ? null : this.buses.get(id)?.input ?? null;
  }

  /** Where a channel strip enters the group. */
  stripInput(id: number | null | undefined): Tone.Gain | null {
    return id == null ? null : this.buses.get(id)?.stripInput ?? null;
  }

  /** Current level of a group, 0..1. */
  meterLevel(id: number): number {
    const v = this.buses.get(id)?.meter.getValue() ?? 0;
    return Array.isArray(v) ? Math.max(...v) : v;
  }

  dispose(): void { this.prune([]); }
}

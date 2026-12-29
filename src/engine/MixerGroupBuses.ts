/**
 * The mixer's group buses: channels in, insert chain, level and mute, pan,
 * master effects. A bus exists exactly as long as its group does.
 *
 * Two ways in: a strip still needs the sample level that `masterInput` gives a
 * strip without a group; an isolation slot carries its engine's level already.
 *
 * The destination lies behind the master's stereo separation, so a bus applies
 * the song's separation itself, in front of its pan. Once a member channel has
 * a pan of its own the separation moves to the bus's entry, which that member passes by.
 */
import * as Tone from 'tone';
import { getChannelEffectsManager } from './ChannelEffectsManager';
import { AlignDelay } from './tone/AlignDelay';
import { SongSeparationStage } from './songSeparation';
import { tapWhileMasterIn } from './audio/masterIdle';
import { chainKey, isGroupSilenced, type MixerGroupState } from '@/lib/mixer/mixerRouting';

const RAMP_SEC = 0.05;

interface GroupBus {
  input: Tone.Gain;
  stripInput: Tone.Gain;
  /** The same two ways in for a channel with a pan of its own: its separation is applied already. */
  pannedInput: Tone.Gain;
  pannedStripInput: Tone.Gain;
  entrySeparation: SongSeparationStage;
  exitSeparation: SongSeparationStage;
  /** End of the insert chain; carries the group's level, 0 while silenced. */
  level: Tone.Gain;
  pan: Tone.Panner;
  align: AlignDelay;
  meter: Tone.Meter;
  /** Takes `meter` off the bus for good. It listens only while the master is in (tapWhileMasterIn). */
  untapMeter: () => void;
}

export class MixerGroupBuses {
  private readonly buses = new Map<number, GroupBus>();
  private readonly destination: Tone.Gain;

  private stripGain = 1;

  constructor(destination: Tone.Gain) { this.destination = destination; }

  /** The sample level (linear) strips get in front of the bus. */
  setStripGain(gain: number): void {
    this.stripGain = gain;
    for (const bus of this.buses.values()) for (const input of [bus.stripInput, bus.pannedStripInput]) input.gain.rampTo(gain, RAMP_SEC);
  }

  /** Build missing buses and set every level, mute, pan and delay. Removed groups go in `prune`. */
  sync(groups: readonly MixerGroupState[], channels: Parameters<typeof isGroupSilenced>[1], anySolo: boolean, delays: ReadonlyMap<number, number>): void {
    for (const g of groups) {
      const level = isGroupSilenced(g, channels, anySolo) ? 0 : g.volume;
      let bus = this.buses.get(g.id);
      if (!bus) {
        const key = chainKey({ kind: 'group', id: g.id });
        const pannedInput = getChannelEffectsManager().getChainInput(key);
        const out = getChannelEffectsManager().getChainOutput(key);
        // channelCount 2: Tone's default folds to mono (see ChannelRouting).
        const pan = new Tone.Panner({ pan: g.pan, channelCount: 2 });
        const meter = new Tone.Meter({ normalRange: true });
        out.gain.value = level;
        const exitSeparation = new SongSeparationStage();
        out.connect(exitSeparation.inputTone);
        exitSeparation.outputTone.connect(pan);
        pan.connect(this.destination);
        const untapMeter = tapWhileMasterIn(pan, meter);
        const entrySeparation = new SongSeparationStage(false);
        entrySeparation.outputTone.connect(pannedInput);
        const input = entrySeparation.inputTone;
        const stripInput = new Tone.Gain(this.stripGain);
        stripInput.connect(input);
        const pannedStripInput = new Tone.Gain(this.stripGain);
        pannedStripInput.connect(pannedInput);
        bus = { input, stripInput, pannedInput, pannedStripInput, entrySeparation, exitSeparation, level: out, pan, meter, untapMeter, align: new AlignDelay(pan, this.destination) };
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
      bus.pannedStripInput.dispose();
      bus.entrySeparation.dispose();
      bus.exitSeparation.dispose();
      bus.align.dispose();
      bus.untapMeter();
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

  /** Where a channel with a pan of its own enters the group: its slot, or its strip. */
  pannedInput(id: number | null | undefined, from: 'slot' | 'strip'): Tone.Gain | null {
    const bus = id == null ? undefined : this.buses.get(id);
    if (!bus) return null;
    bus.entrySeparation.setActive(true);
    bus.exitSeparation.setActive(false);
    return from === 'slot' ? bus.pannedInput : bus.pannedStripInput;
  }

  /** Current level of a group, 0..1. */
  meterLevel(id: number): number {
    const v = this.buses.get(id)?.meter.getValue() ?? 0;
    return Array.isArray(v) ? Math.max(...v) : v;
  }

  dispose(): void { this.prune([]); }
}

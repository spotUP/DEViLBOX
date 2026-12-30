import * as Tone from 'tone';

/**
 * A Tone.Filter whose `gain` is applied in decibels.
 *
 * Tone.Filter keeps `gain` as a decibel Signal that converts its value to a
 * linear factor, then connects it to each biquad's gain, which the Web Audio
 * API reads as decibels. A +6 dB shelf landed as +2 dB and every cut became a
 * small boost (FX3, the same bug as the EQ3 bands - see eq3Bands.ts). Turning
 * the conversion off makes the signal carry the dB value the biquads expect,
 * and keeps Tone.Filter's rolloff cascade, which BiquadFilter lacks.
 */
export function createDbGainFilter(options: Partial<Tone.FilterOptions>): Tone.Filter {
  const filter = new Tone.Filter(options);
  filter.gain.convert = false;
  filter.gain.value = options.gain ?? 0;
  return filter;
}

const ROLLOFFS = [-12, -24, -48, -96];

/**
 * The generic 'Filter' effect, shared by EffectFactory and the effect registry.
 *
 * Tone.Filter's sound, from plain biquads. Tone.Filter drives the frequency, Q, detune and gain of every stage from four
 * constant sources, which run in every block and make the biquad take its values sample by sample. The 303 songs hold about
 * nine of these filters each, all of them one stage. As in Tone.Filter, the rolloff is a cascade: -12, -24, -48 and -96 are
 * one to four stages.
 */
export class FilterEffect extends Tone.ToneAudioNode {
  readonly name = 'Filter';
  /** The first stage. It stays for the life of the effect; the rolloff adds the others behind it. */
  readonly input: Tone.BiquadFilter;
  readonly output = new Tone.Gain(1);
  private readonly stages: Tone.BiquadFilter[];
  private readonly values: { frequency: number; Q: number; gain: number };
  private filterType: BiquadFilterType;

  constructor(p: { type: BiquadFilterType; frequency: number; rolloff: number; Q: number; gain: number }) {
    super();
    this.filterType = p.type;
    this.values = { frequency: p.frequency, Q: p.Q, gain: p.gain };
    this.input = this.stage();
    this.stages = [this.input];
    this.setRolloff(p.rolloff);
  }

  private stage(): Tone.BiquadFilter {
    return new Tone.BiquadFilter({ type: this.filterType, ...this.values });
  }

  setType(type: BiquadFilterType): void {
    this.filterType = type;
    for (const stage of this.stages) stage.type = type;
  }

  setRolloff(rolloff: number): void {
    const count = ROLLOFFS.indexOf(Number(rolloff)) + 1;
    if (count === 0) throw new Error(`Filter rolloff can only be ${ROLLOFFS.join(', ')}`);
    this.input.disconnect();
    for (const stage of this.stages.splice(1)) stage.dispose();
    while (this.stages.length < count) this.stages.push(this.stage());
    Tone.connectSeries(...this.stages, this.output);
  }

  /** `gain` is in decibels and moves in a straight line, `frequency` in even musical steps. */
  rampTo(name: 'frequency' | 'Q' | 'gain', value: number, seconds: number): void {
    this.values[name] = value;
    for (const stage of this.stages) stage[name].rampTo(value, seconds);
  }

  /** The parameter in every stage, for a ramp the caller schedules; `end` is the value that ramp lands on. */
  laneParams(name: 'frequency' | 'Q' | 'gain', end: number): Tone.Param[] {
    this.values[name] = end;
    return this.stages.map((stage) => stage[name] as unknown as Tone.Param);
  }

  /** The cutoff offset of every stage, in cents, for a sweep an audio signal drives. They change with the rolloff. */
  detunes(): Tone.Param<'cents'>[] {
    return this.stages.map((stage) => stage.detune);
  }

  dispose(): this {
    super.dispose();
    for (const stage of this.stages.splice(1)) stage.dispose();
    return this;
  }
}

export function createFilterEffect(p: {
  type?: BiquadFilterType; frequency?: number; rolloff?: number; Q?: number; gain?: number;
}): FilterEffect {
  return new FilterEffect({
    type: p.type || 'lowpass',
    frequency: p.frequency || 5000,
    rolloff: p.rolloff || -12,
    Q: p.Q || 1,
    gain: p.gain || 0,
  });
}

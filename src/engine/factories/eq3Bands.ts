import * as Tone from 'tone';

/**
 * The master EQ3: three serial peaking bands (low, mid, high) in a Gain
 * wrapper. Shared by EffectFactory and the effect registry.
 *
 * The bands are Tone.BiquadFilter, not Tone.Filter. Tone.Filter keeps its
 * `gain` as a Signal in decibels and feeds it into the biquad's gain, which
 * Tone treats as linear: a +9 dB request landed as +2.8 dB (10^(9/20)) and a
 * -3 dB cut as +0.7 dB. Every EQ3 boost was about a third of what the knob
 * said and every cut was a small boost (owner 2026-10-08: the punchy presets
 * "don't change the audio much"). BiquadFilter.gain is the native dB value.
 */
export interface Eq3Params {
  low: number;
  mid: number;
  high: number;
  lowFrequency: number;
  highFrequency: number;
}

export function createEq3Bands(p: Eq3Params): Tone.Gain {
  const eqInput = new Tone.Gain(1);
  const lowFilter = new Tone.BiquadFilter({ type: 'peaking', frequency: p.lowFrequency, gain: p.low, Q: 0.5 });
  const midFilter = new Tone.BiquadFilter({
    type: 'peaking', frequency: Math.sqrt(p.lowFrequency * p.highFrequency), gain: p.mid, Q: 0.7,
  });
  const highFilter = new Tone.BiquadFilter({ type: 'peaking', frequency: p.highFrequency, gain: p.high, Q: 0.5 });
  const bands = [lowFilter, midFilter, highFilter];
  // The parameter engine updates the bands through this list.
  (eqInput as unknown as Record<string, unknown>)._eq3Filters = bands;
  // The chain continues from here, whichever bands are in.
  const eqOutput = new Tone.Gain(1);
  // The wrapper's own node: once its `output` is the end of the chain, eqInput.connect() leaves from there.
  const head = (eqInput as unknown as { input: AudioNode }).input;
  Object.defineProperty(eqInput, 'output', {
    value: (eqOutput as unknown as { output: unknown }).output,
    configurable: true,
  });
  const added = joinBandsInUse(head, bands, eqOutput);
  const dispose = eqInput.dispose.bind(eqInput);
  eqInput.dispose = () => {
    for (const node of [...bands, ...added, eqOutput]) node.dispose();
    return dispose();
  };
  return eqInput;
}

const GAIN_WRITES = [
  'setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'exponentialRampTo', 'linearRampTo',
  'targetRampTo', 'exponentialApproachValueAtTime', 'setTargetAtTime', 'setValueCurveAtTime', 'rampTo',
] as const;

/**
 * Only the bands that change the sound are rendered. A peaking band at 0 dB hands every sample through unchanged, yet
 * costs as much as one that is turned up (2.3 us a block in Chrome, 2026-12-30); 14 of the 27 bands in "Duty Cycle"
 * stood at 0. A band joins on the first write to its gain and stays from then on: a lane through 0 must not take it out
 * and in.
 *
 * The wire past a resting band is never cut. Chrome may render a block between two connect calls, so a rewired chain
 * can lose one or play it twice. The band adds what it changes instead: band minus wire,
 * which is nothing at 0 dB. Move the gain with a ramp, as the parameter engine does; a gain set at once meets a filter
 * without past samples.
 */
function joinBandsInUse(input: AudioNode, bands: Tone.BiquadFilter[], output: Tone.Gain): Tone.ToneAudioNode[] {
  const rests = (band: Tone.BiquadFilter | undefined) => band !== undefined && band.gain.value === 0;
  const added: Tone.ToneAudioNode[] = [];
  let before = input as AudioNode | Tone.ToneAudioNode;
  bands.forEach((band, i) => {
    if (!rests(band)) {
      if (before !== band) Tone.connect(before, band);
      before = band;
      return;
    }
    // Two resting bands in a row need a node between them, so that each can add its own part.
    let next: Tone.ToneAudioNode = bands[i + 1] ?? output;
    if (rests(bands[i + 1])) added.push(next = new Tone.Gain(1));
    Tone.connect(before, next);
    joinOnFirstWrite(before, band, next, added);
    before = next;
  });
  if (before !== output) Tone.connect(before, output);
  return added;
}

/** `before -> next` is a wire; from the first write to its gain, `band` takes its place. */
function joinOnFirstWrite(before: AudioNode | Tone.ToneAudioNode, band: Tone.BiquadFilter, next: Tone.ToneAudioNode, added: Tone.ToneAudioNode[]): void {
  let joined = false;
  const join = (): void => {
    if (joined) return;
    joined = true;
    const difference = new Tone.Gain(1);
    const wire = new Tone.Gain(-1);
    added.push(difference, wire);
    Tone.connect(before, band);
    Tone.connect(before, wire);
    band.connect(difference);
    wire.connect(difference);
    // Last, and in one call: until the gain moves the two cancel, so this changes nothing whenever Chrome sees it.
    difference.connect(next);
  };
  const param = band.gain as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of GAIN_WRITES) {
    const write = param[name];
    // The setter of Tone.Param goes through setValueAtTime.
    param[name] = (...args: unknown[]) => { join(); return write.apply(band.gain, args); };
  }
}

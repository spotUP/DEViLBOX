/**
 * A Tone.Synth voice with further oscillators beside its own, all through the one envelope: the oscillators of the
 * PWMSynth and the sections of the StringMachine. `layers` is a constructor option and a `set()` key, so a knob reaches
 * a held note; the voice's own oscillator is untouched by it.
 */
import * as Tone from 'tone';

export interface VoiceLayer {
  /** Offset from the played note. */
  cents: number;
  oscillator: { type: string; volume: number; phase?: number; width?: number };
}

type VoiceOptions = Partial<Tone.SynthOptions> & { layers?: VoiceLayer[] };

function buildVoiceClass() {
  return class LayeredVoice extends Tone.Synth {
    private readonly added: Tone.OmniOscillator<Tone.Oscillator>[] = [];
    private current: VoiceLayer[] = [];
    /** The span of the last note, for a layer added while it sounds. */
    private from = Infinity;
    private until = Infinity;

    constructor(options?: VoiceOptions) {
      super(options);
      this.layers = options?.layers ?? [];
    }

    get layers(): VoiceLayer[] { return this.current; }
    set layers(layers: VoiceLayer[]) {
      this.current = layers;
      for (const gone of this.added.splice(layers.length)) gone.dispose();
      layers.forEach(({ cents, oscillator }, i) => {
        if (this.added[i]) this.added[i].set(oscillator as never);
        else this.added[i] = this.add(oscillator);
        this.added[i].detune.value = cents;
      });
    }

    private add(options: VoiceLayer['oscillator']): Tone.OmniOscillator<Tone.Oscillator> {
      const layer = new Tone.OmniOscillator<Tone.Oscillator>({ context: this.context, ...options } as never);
      this.frequency.connect(layer.frequency);
      this.detune.connect(layer.detune);
      // Tone locks a signal that another one drives; the layer's own offset adds to the voice's detune.
      layer.detune.overridden = false;
      layer.connect(this.envelope);
      const now = this.context.currentTime;
      if (this.from < Infinity && this.until > now) {
        layer.start(Math.max(now, this.from));
        if (this.until < Infinity) layer.stop(this.until);
      }
      return layer;
    }

    protected override _triggerEnvelopeAttack(time: number, velocity: number): void {
      super._triggerEnvelopeAttack(time, velocity);
      this.from = time;
      this.until = Infinity;
      for (const layer of this.added) layer.start(time);
      if (this.envelope.sustain === 0) this.end(time + this.toSeconds(this.envelope.attack) + this.toSeconds(this.envelope.decay));
    }

    protected override _triggerEnvelopeRelease(time: number): void {
      super._triggerEnvelopeRelease(time);
      this.end(time + this.toSeconds(this.envelope.release));
    }

    private end(time: number): void {
      this.until = time;
      for (const layer of this.added) layer.stop(time);
    }

    override dispose(): this {
      super.dispose();
      for (const layer of this.added) layer.dispose();
      return this;
    }
  };
}

let voiceClass: ReturnType<typeof buildVoiceClass> | null = null;

/** Built on first use: importing this module must not touch Tone's classes (tests mock the module). */
export const layeredVoiceClass = (): typeof Tone.Synth => (voiceClass ??= buildVoiceClass()) as unknown as typeof Tone.Synth;

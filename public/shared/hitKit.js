/**
 * Plays the voices of a drum machine whose hits were rendered ahead of time (src/packages/lemus-shared/hits), inside an
 * AudioWorkletProcessor.
 *
 * The tracker runs one processor per channel, but a drum machine is one box: the closed hat on channel 4 stops the open hat on
 * channel 3. So all processors of an instrument share one kit (hitKitOf), with the samples and what is ringing. A hit sounds
 * through the processor that struck it.
 */

const kits = (globalThis.DevilboxHitKits ??= new Map());

/** `plan`: { voices: count of voices, accentBit, hits: [{ bits }], fades: { '<old voice>><new voice>': seconds } } */
export function hitKitOf(id, plan) {
  let kit = kits.get(id);
  if (!kit) kits.set(id, (kit = new HitKit(id, plan)));
  return kit;
}

class HitKit {
  constructor(id, plan) {
    this.id = id;
    this.plan = plan;
    this.members = []; // the first one leads: it runs the machine's own sequencer
    this.banks = new Map(); // hit * 2 + accent -> { generation, gains, samples, next }
    this.ringing = [];
  }

  join(member) {
    this.members.push(member);
  }

  /** The samples go with the last member. True when `member` led and another one leads now. */
  leave(member) {
    const at = this.members.indexOf(member);
    if (at < 0) return false;
    this.members.splice(at, 1);
    this.ringing = this.ringing.filter((r) => r.owner !== member);
    if (this.members.length === 0) {
      this.banks.clear();
      kits.delete(this.id);
    }
    return at === 0 && this.members.length > 0;
  }

  get leader() {
    return this.members[0];
  }

  /** Bytes of rendered sound held */
  get bytes() {
    let sum = 0;
    for (const bank of this.banks.values()) for (const s of bank.samples) sum += s.byteLength;
    return sum;
  }

  /** A rendered hit. The first of a new generation takes the place of the old ones; what rings of them rings out. */
  store({ hit, accent, generation, gains, samples }) {
    if (this.members.length === 0) return;
    const key = hit * 2 + (accent ? 1 : 0);
    const bank = this.banks.get(key);
    if (bank && bank.generation === generation) bank.samples.push(samples);
    else if (!bank || generation > bank.generation) this.banks.set(key, { generation, gains, samples: [samples], next: 0 });
  }

  /** `bits`: the voices struck together, and the accent; `gainOf(voice)`: the voice's loudness by its knob now, 0 without a way out */
  strike(bits, offset, owner, gainOf) {
    const { plan } = this;
    const accent = (bits & plan.accentBit) !== 0;
    let left = bits & ((1 << plan.voices) - 1);
    for (const old of this.ringing) {
      for (let voice = 0; voice < plan.voices; voice++) {
        if (!((left >> voice) & 1)) continue;
        const seconds = plan.fades[`${old.voice}>${voice}`];
        if (seconds === undefined || (old.fade !== 1 && old.fadeSeconds <= seconds)) continue;
        old.fade = Math.exp(-1 / (seconds * sampleRate));
        old.fadeSeconds = seconds;
        old.fadeAt = offset;
      }
    }
    // A pair that sounds different together has a hit of its own; it stands before the single voices in the plan
    for (let hit = 0; hit < plan.hits.length && left; hit++) {
      const want = plan.hits[hit].bits;
      if ((left & want) !== want) continue;
      const voices = [];
      for (let v = 0; v < plan.voices; v++) if ((want >> v) & 1) voices.push(v);
      if (voices.length > 1 && voices.some((v) => gainOf(v) === 0)) continue;
      left &= ~want;
      const bank = this.banks.get(hit * 2 + (accent ? 1 : 0));
      if (!bank) continue; // not rendered yet
      const samples = bank.samples[bank.next % bank.samples.length];
      bank.next++;
      this.ringing.push({ owner, voice: voices[0], samples, at: 0, start: offset, level: bank.gains[0], gain: -1, amp: 1, fade: 1, fadeSeconds: Infinity, fadeAt: 0 });
    }
  }

  /** Adds what `owner` struck to `out` */
  mix(owner, out, frames, gainOf) {
    let over = false;
    for (const ring of this.ringing) {
      if (ring.owner !== owner) continue;
      const now = ring.level > 1e-6 ? gainOf(ring.voice) / ring.level : gainOf(ring.voice) > 0 ? 1 : 0;
      const from = ring.gain < 0 ? now : ring.gain;
      const first = ring.start;
      const count = Math.min(frames - first, ring.samples.length - ring.at);
      let { amp } = ring;
      for (let i = 0; i < count; i++) {
        if (ring.fade !== 1 && first + i >= ring.fadeAt) amp *= ring.fade;
        out[first + i] += ring.samples[ring.at + i] * amp * (from + ((now - from) * i) / count);
      }
      ring.amp = amp;
      ring.gain = now;
      ring.at += count;
      ring.start = 0;
      ring.fadeAt = 0;
      if (ring.at >= ring.samples.length || amp < 1e-5) over = ring.at = Infinity;
    }
    if (over) this.ringing = this.ringing.filter((r) => r.at !== Infinity);
  }
}

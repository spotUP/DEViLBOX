/**
 * SunTronicNativeRender.ts — browser-safe SunTronic native render core.
 *
 * The pure (fs-free) STREAMING Paula render extracted from tools/suntronic-re/
 * native-mix.ts so the OFFLINE oracle tool and the BROWSER runtime engine share
 * ONE synth path — single source of truth for the timbre-regen grid, the
 * sampled-DMA loop, and the 0+3/1+2 stereo law. `native-mix.ts` keeps the fs
 * loaders + UADE fidelity report and re-imports this module; the Gate B.2 worklet
 * engine's main-thread pump drives `SunTronicNativeRenderer.renderInto` to
 * produce finished 44100 Hz stereo chunks (the worklet only ring-buffers +
 * sample-rate-converts to the context rate — it never re-synthesizes, so there
 * is no second copy of the Paula/timbre math to drift).
 *
 * Drives the byte-exact `SunTronicPlayer` timeline (period/outVolume/active
 * instrument per 1024-sample bucket) through `renderSynthTick` (synth timbre)
 * and a Paula wavetable resampler (sampled voices stream companion PCM off
 * "chip RAM"), one mono voice at a time, mixing 0+3 -> L / 1+2 -> R.
 *
 * The render clock is FIXED at 44100 Hz / 1024-sample buckets because the
 * player's double-position golden schedule is calibrated there; the worklet
 * converts 44100 -> ctx.sampleRate. Do NOT re-clock the player to the context
 * rate — that detunes the whole song (the golden timeline is 44100-locked).
 *
 * KNOWN APPROXIMATIONS (documented, not hidden — Gate E closes these):
 *  - Synth timbre buffer is regenerated on the emulated 882.759-sample VBLANK
 *    grid (~50 Hz chip frame), matching MEGAEFFECTS rewriting each voice's play
 *    buffer per frame (swept type-2 splice / type-6 resonator need this).
 *  - Sampled (type-B) voices stream the whole companion PCM at the EFFECTS period
 *    with loop [loopStart, +loopLen] words (one-shot when loopLenWords<=1); no
 *    per-vblank regen — the PCM IS the voice buffer, like Paula DMA off chip RAM.
 *  - RESIDUAL phase drift on SWEPT timbres is only bit-exact under a
 *    cycle-accurate Paula-DMA model (deferred Gate-2 scheduler port). The kernel
 *    math is proven byte-exact in sunTronicSynthVoice.test.ts.
 */

import {
  type SunSynthInstrument,
  type SunV13Score,
} from '../../lib/import/formats/SunTronicV13';
import { SunTronicPlayer, type SunWalkGroup } from './SunTronicPlayer';
import {
  renderSynthTick,
  createVoiceState,
  retriggerVoiceState,
  createPrng,
  type SunSynthVoiceState,
} from './SunTronicSynthVoice';
import { PAULA_CLOCK_PAL } from './SunTronicVoiceRenderer';

/** The fixed native render rate — the golden timeline is calibrated here. */
export const NATIVE_SAMPLE_RATE = 44100;
const BUCKET = 1024; // audioTick samples per player tick (calibrated at 44100)

/**
 * Paula AUDxVOL 6-bit register clamp, byte-exact vs audio.c:808
 *   int v2 = v & 64 ? 63 : v & 63;
 * The $15 volume the driver computes (env*voiceVol>>6) can reach 0x40 (64); real
 * Paula caps the AUDxVOL register at 63 (bit 6 = "max"), so a full-scale voice
 * plays at 63, not 64. Native previously used min(64,v), leaving loud voices one
 * LSB too hot vs UADE. This is the hardware clamp, applied at the Paula-register
 * boundary — the player's $15 value stays raw (golden reads $0c/$15 pre-clamp).
 * (The disasm's speculative masterVolA/B ×3 stages are NOT this: measurement shows
 * the corpus master words are identity — the only systematic native/UADE VOL delta
 * was exactly this missing 64→63 clamp, no dynamic global fade observed.)
 */
export const paulaAudxVol = (v: number): number => (v & 64 ? 63 : v & 63);

/**
 * Paula per-voice output sample, matching UADE's audio.c exactly:
 *   output = current_sample * vol   (audio.c:267)
 *   float  = output / 32768         (uade_audio_read_channel_samples scale)
 * `byte` is the signed-8-bit chip sample (-128..127), `vol` the Paula linear
 * volume (0..64). Full scale = 128*64/32768 = 0.25 — the true single-channel
 * ceiling. The earlier `(byte/128)*(vol/64)` normalizer divided by 8192 instead
 * of 32768, making every native voice 4x too loud (railing to ~1.0 and clipping
 * the 4-voice mix). This is the single source of truth for voice scaling.
 */
export function paulaVoiceSample(byte: number, vol: number): number {
  return (byte * vol) / 32768;
}

/**
 * Full-scale ceiling of a single Paula voice sample: 128*64/32768 = 0.25.
 * The audible mix and the oracle fidelity path keep this raw scaling (four
 * voices sum to ~1.0). Per-voice DISPLAY taps (scope/VU) must divide by it to
 * read full-scale — a lone voice at chip max is 0.25 here, quarter-height on a
 * scope, so the visualizer normalizes by 1/PAULA_VOICE_CEILING. Presentation
 * only; never scale the mix by this.
 */
export const PAULA_VOICE_CEILING = 0.25;

/**
 * Convert a raw per-voice Paula tap (ceiling PAULA_VOICE_CEILING) to a
 * full-scale Int16 scope window: normalize by 1/PAULA_VOICE_CEILING, clamp to
 * [-1,1], quantize. `count` samples from `src`. A single voice at chip max
 * (0.25) maps to Int16 full scale; without the normalize it would read
 * quarter-height (~8191). Display-only helper — the oracle/mix path never
 * calls this.
 */
export function voiceScopeToInt16(src: Float32Array, count: number): Int16Array {
  const gain = 1 / PAULA_VOICE_CEILING;
  const dst = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    const s = src[i] * gain;
    dst[i] = s >= 1 ? 32767 : s <= -1 ? -32768 : Math.round(s * 32767);
  }
  return dst;
}

// Emulated PAL vblank period in samples (1024*25/29 = 882.759). MEGAEFFECTS
// regenerates every voice's play buffer ONCE per vblank (~50 Hz), NOT once per
// 1024 output bucket — for a swept-arp timbre (type-2 splice whose D1=arp
// slides, type-6 whose resonator sweeps) the buffer content changes every frame,
// so regen must ride the vblank grid or the timbre freezes. Same 882.759 clock
// the player's double-position schedule is built on (SunTronicPlayer.tick).
const VBLANK = (BUCKET * 25) / 29;

/** Per-voice diagnostic summary for the fidelity report. */
export interface VoiceInfo {
  /** most-active instrument's record offset (-1 = idle, -2-slot = sampled). */
  dominantOff: number;
  /** that instrument's synthType, or -1 if none / sampled. */
  synthType: number;
  /** fraction of buckets the voice was active (flags bit7 clear). */
  activeFrac: number;
  /** true when the voice produced no audio (empty wave / sampled absent / idle). */
  silent: boolean;
}

export interface NativeMix {
  /** per-Paula-voice mono float PCM (index 0..3). */
  ch: [Float32Array, Float32Array, Float32Array, Float32Array];
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  frames: number;
  info: [VoiceInfo, VoiceInfo, VoiceInfo, VoiceInfo];
}

/** Optional per-voice destination for whole-song / oscilloscope callers. */
export interface RenderChannels {
  ch: [Float32Array, Float32Array, Float32Array, Float32Array];
  /** Test-only sink: absolute `pos` of every note-latch (one PAL vblank). When
   *  supplied, renderInto appends each latch sample offset — proves notes are
   *  latched on the ~882.76 vblank grid, not quantized to the 1024 bucket. */
  latchPos?: number[];
}

/** Per-voice mutable render state (timbre gen + resampler phase). */
interface VoiceRender {
  state: SunSynthVoiceState;
  phase: number;     // float index into the current frame buffer
  lastInstrOff: number;
  lastSlot: number;  // sampled slot of the current note (-1 = synth/idle)
}

/**
 * Stateful streaming Paula renderer. Construct once per song, then call
 * `renderInto` repeatedly — each call advances the player timeline, the vblank
 * regen grid, and every voice's resampler phase by exactly `left.length`
 * samples at 44100 Hz. The whole-song `renderSunTronicMix` below is a single
 * full-length call; the worklet pump issues many short calls with lookahead.
 */
export class SunTronicNativeRenderer {
  private readonly player: SunTronicPlayer;
  private readonly slotPcm: (Int8Array | null)[];
  private readonly byOff = new Map<number, SunSynthInstrument>();
  private readonly prng = createPrng(); // shared workspace rndnum across voices
  private readonly vr: VoiceRender[];

  // Absolute sample position (44100 grid) — drives the bucket + vblank clocks.
  // SINGLE vblank clock: notes/period AND synth timbre both advance once per PAL
  // vblank (~882.76 samples), exactly as the UADE replayer fires — one stepAll per
  // vblank via player.stepVblankOnce(). This places every note ONSET at its true
  // sub-bucket sample offset. The old dual clock latched notes on the 1024 bucket
  // (double-position tick()), which quantized onsets to bucket boundaries: measured
  // mean 10.5 ms / max 21.6 ms onset jitter (onset-schedule-diff.ts), audible as
  // "notes off" rhythmically. That error was invisible to the voiceFidelity xcorr
  // metric (it re-aligns each window), which is why the earlier Gate-E pass wrongly
  // judged the vblank grid inert. 29 vblank steps over 25 buckets == the same 29
  // stepAlls tick() bundles via 4 doubles, so the period VALUES stay byte-exact vs
  // the golden (which still tests tick() directly). The residual sub-sample synth
  // drift on swept voices is the separate deferred Paula-DMA scheduler.
  private pos = 0;
  private nextVblank = 0; // first sample latches the priming step (was VBLANK)
  private buckets = 0;    // counts vblank latches now (report denominator only)
  private readonly offCount: Array<Map<number, number>>;
  private readonly activeCount = [0, 0, 0, 0];

  // Current-bucket derived voice state (refreshed at every 1024-sample boundary).
  private readonly vActive = [false, false, false, false];
  private readonly vInst: Array<SunSynthInstrument | undefined> = [undefined, undefined, undefined, undefined];
  private readonly vInc = [0, 0, 0, 0];
  private readonly vGain = [0, 0, 0, 0];
  private readonly vSamPcm: Array<Int8Array | null> = [null, null, null, null];
  private readonly vSamByteLen = [0, 0, 0, 0];
  private readonly vLoopStartBytes = [0, 0, 0, 0];
  private readonly vLoopLenBytes = [0, 0, 0, 0]; // <=2 (one word) = one-shot
  // Paula volume-attach (ADKCON): vAttach[V] === true means voice V modulates voice
  // V+1's volume. Hardware mutes V (adk_mask=0, audio.c:269) and overwrites (V+1)->vol
  // with V's current DMA word every fetch (custom.c:508, audio.c:506) → carrier output
  // = carrier_sample × modulator_word (amplitude modulation, no 6-bit vol clamp).
  private readonly vAttach = [false, false, false, false];
  private readonly datWord = [0, 0, 0, 0]; // per-sample scratch: each voice's DMA word
  // Current play buffer per synth voice (rewritten each vblank; Paula keeps
  // streaming the last buffer written).
  private readonly curBuf: Array<Int8Array | null> = [null, null, null, null];

  // Per-voice USER gain (mute/solo/volume from the mixer). 1 = unity (the
  // default the byte-exact oracle uses — renderSunTronicMix never touches these,
  // so the fidelity path is bit-identical). 0 = muted. Applied AFTER the Paula
  // voice sample so it scales what is audible and what the scope/VU show, never
  // the timbre math itself.
  private readonly vUserGain = [1, 1, 1, 1];

  /** Set a voice's mixer gain (0 = muted). ch out of range is ignored. */
  /** Every row any voice decodes, with the sample it was decoded at (playhead). */
  setRowListener(cb: ((sample: number, group: SunWalkGroup) => void) | null): void {
    this.player.groupRecorder = cb ? (g) => cb(this.pos, g) : null;
  }

  setVoiceGain(ch: number, gain: number): void {
    if (ch >= 0 && ch < 4) this.vUserGain[ch] = gain < 0 ? 0 : gain;
  }

  constructor(score: SunV13Score, slotPcm: (Int8Array | null)[], drin?: Int8Array, subsong = 0) {
    this.slotPcm = slotPcm;
    this.player = new SunTronicPlayer(score, { sampleData: slotPcm, drin, subsong });
    for (const inst of score.synthInstruments) this.byOff.set(inst.recordOff, inst);
    this.vr = [0, 1, 2, 3].map(() => ({
      state: createVoiceState(),
      phase: 0,
      lastInstrOff: -1,
      lastSlot: -1,
    }));
    this.offCount = [0, 1, 2, 3].map(() => new Map());
  }

  /**
   * Refresh the per-voice state from one player step, on the true PAL vblank grid.
   * Called at every ~882.76-sample vblank boundary — one stepAll per vblank, which
   * is how the UADE replayer fires. This resolves note/period/volume at the moment
   * UADE would, so onsets are not quantized to the 1024 bucket. The period sequence
   * is identical to tick()'s (29 stepAlls / 25 buckets either way), so it stays
   * byte-exact vs the golden.
   */
  private deriveVblank(): void {
    const tick = this.player.stepVblankOnce();
    this.buckets++;
    for (let v = 0; v < 4; v++) {
      const vd = tick.voices[v];
      // Voice is playing when $14 bit7 is clear: 0x01 = synth active, 0x00 =
      // sampled active (GNN8 clears $14 on load); 0xff/0xfe (bit7) = note-off.
      const active = (vd.flags & 0x80) === 0;
      const inst = vd.instrOff >= 0 ? this.byOff.get(vd.instrOff) : undefined;
      const sampled = vd.sampleSlot >= 0;
      const pcm = sampled ? (this.slotPcm[vd.sampleSlot] ?? null) : null;
      const r = this.vr[v];
      if (active) this.activeCount[v]++;
      // Diagnostic "dominant instrument": synth record offset, or a synthetic
      // negative id for a sampled slot so the report attributes the voice.
      const domKey = sampled ? -2 - vd.sampleSlot : vd.instrOff;
      this.offCount[v].set(domKey, (this.offCount[v].get(domKey) ?? 0) + 1);

      // Note-on / instrument change: restart the timbre feedback + arp (matches
      // GETNEXTNOTE clearing the play buffer + latch on a retrigger). Sampled
      // voices carry instrOff=-1, so key the retrigger on the slot too.
      // `vd.retrig` covers the case instrOff-diffing misses: a NEW note on the
      // SAME instrument. Without it, repeated same-instrument notes play on from
      // the previous note's decayed envelope tail (audibly: volume degrades per
      // note and note attacks vanish = "skipped" notes).
      if (vd.retrig || vd.instrOff !== r.lastInstrOff || vd.sampleSlot !== r.lastSlot) {
        // Note-on: FULL synth voice restart (equivalent to createVoiceState) —
        // clears the play-buffer/feedback latch, the type-6 sweep, AND the
        // arp/interp index ($12). Oracle-verified: preserving arpIndex flattens
        // the bass + over-moves other voices vs UADE. See retriggerVoiceState.
        retriggerVoiceState(r.state);
        r.phase = 0;
        r.lastInstrOff = vd.instrOff;
        r.lastSlot = vd.sampleSlot;
        this.curBuf[v] = null; // force regen on the next sample
      }

      this.vInc[v] = vd.period > 0 ? PAULA_CLOCK_PAL / vd.period / NATIVE_SAMPLE_RATE : 0;
      this.vGain[v] = paulaAudxVol(vd.outVolume & 0xff); // Paula AUDxVOL clamp (64→63)
      this.vAttach[v] = vd.attachModulator;

      if (sampled) {
        // Paula streams the whole PCM once, then loops [loopStart, +loopLen].
        const byteLen = pcm ? Math.min(vd.sampleLenWords * 2, pcm.length) : 0;
        this.vSamPcm[v] = pcm;
        this.vSamByteLen[v] = byteLen;
        this.vLoopStartBytes[v] = vd.loopStartWords * 2;
        this.vLoopLenBytes[v] = vd.loopLenWords * 2;
        this.vActive[v] = active && !!pcm && byteLen > 0 && vd.period > 0;
      } else {
        this.vInst[v] = inst;
        this.vSamPcm[v] = null;
        this.vActive[v] = active && !!inst && vd.period > 0;
      }
    }
  }

  /**
   * Render the next `left.length` samples (44100 Hz) into `left`/`right`. When
   * `chans` is supplied, also write the four pre-mix mono voice buffers (for the
   * whole-song fidelity report + the oscilloscope) at the same offset.
   */
  renderInto(left: Float32Array, right: Float32Array, chans?: RenderChannels): void {
    const count = left.length;
    const ch = chans?.ch;
    const latchSink = chans?.latchPos;
    for (let i = 0; i < count; i++) {
      // Single clock: notes/period AND synth timbre (curBuf/arp) both advance once
      // per ~882.76-sample vblank — the UADE fire cadence. Latch note state first so
      // the timbre regen below uses the freshly-fired period/instrument.
      let vblankNow = false;
      if (this.pos >= this.nextVblank) {
        this.deriveVblank();
        this.nextVblank += VBLANK;
        vblankNow = true;
        if (latchSink) latchSink.push(this.pos);
      }

      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      // Per-voice raw DMA word this sample (unsigned 16), for volume-attach: a
      // carrier reads its modulator's word (audio.c:506). Ascending v means the
      // modulator (v-1) is always resolved before its carrier (v).
      const datWord = this.datWord;
      for (let v = 0; v < 4; v++) {
        if (!this.vActive[v]) continue;
        const r = this.vr[v];
        let curByte = 0;
        let buf: Int8Array | null = null;
        let idx = 0;
        let byteLen = 0;

        const pcm = this.vSamPcm[v];
        if (pcm) {
          // ── Sampled (type-B): stream the whole PCM off "chip RAM", loop the
          //    [loopStart,+loopLen] region (one-shot when loopLen<=one word).
          byteLen = this.vSamByteLen[v];
          let phase = r.phase;
          if (phase >= byteLen) {
            const loopLen = this.vLoopLenBytes[v];
            if (loopLen > 2) {
              const loopStart = this.vLoopStartBytes[v];
              // A compiled player can emit a loop descriptor whose region
              // [loopStart, loopStart+loopLen) runs PAST the DMA'd sample bytes
              // (byteLen already clamps sampleLenWords*2 to pcm.length). Paula
              // only ever reads the bytes it actually has, so wrap within the
              // AVAILABLE region [loopStart, byteLen) — an un-clamped modulo can
              // leave idx == pcm.length, and `pcm[pcm.length]` is `undefined`,
              // whose /128 is NaN. One NaN sample poisons the worklet ring for
              // good (silent-forever on a later loop). Clamp the effective loop.
              const effLoopLen = Math.min(loopLen, byteLen - loopStart);
              if (effLoopLen <= 0) continue; // degenerate loop region -> silent
              phase = loopStart + ((phase - loopStart) % effLoopLen);
            } else {
              continue; // one-shot exhausted -> silent
            }
          }
          idx = Math.floor(phase);
          buf = pcm;
          curByte = pcm[idx];
          r.phase = phase + this.vInc[v];
        } else {
          // ── Synth (type-A): regenerate the play buffer on each vblank (advances
          //    arp) — and lazily on the first active sample after a note-on.
          if (vblankNow || this.curBuf[v] === null) {
            this.curBuf[v] = renderSynthTick(this.vInst[v]!, r.state, this.prng);
          }
          buf = this.curBuf[v]!;
          byteLen = buf.length;
          if (byteLen <= 0) continue;
          let phase = r.phase;
          idx = Math.floor(phase) % byteLen;
          curByte = buf[idx];
          phase += this.vInc[v];
          if (phase >= byteLen) phase -= byteLen * Math.floor(phase / byteLen);
          r.phase = phase;
        }

        // Paula fetches sample bytes a word (2 bytes) at a time; the DMA word
        // register `dat` holds that word-aligned pair. A volume-attach modulator
        // hands this whole unsigned word to its carrier as the carrier's volume.
        const w0 = idx & ~1;
        datWord[v] = (((buf[w0 % byteLen] & 0xff) << 8) | (buf[(w0 + 1) % byteLen] & 0xff)) & 0xffff;

        let sample: number;
        if (v > 0 && this.vAttach[v - 1]) {
          // ── Volume-attach carrier: vol = modulator's raw DMA word (unsigned,
          //    NOT the 6-bit clamp). output = carrier_sample * word, clamped to
          //    int16 then /32768 — byte-exact vs audio.c:267 + write_channel_samples.
          const o = curByte * datWord[v - 1];
          const c = o > 32767 ? 32767 : o < -32768 ? -32768 : o;
          sample = c / 32768;
        } else {
          sample = paulaVoiceSample(curByte, this.vGain[v]);
        }
        // Volume-attach modulator: DMA still runs (word above feeds the carrier)
        // but adk_mask forces the channel's own output to 0 (audio.c:269).
        if (this.vAttach[v]) sample = 0;

        // Mixer gain (mute/solo/volume) — unity by default so the oracle path
        // is unchanged; scales the audible mix AND the per-voice scope/VU tap.
        const ug = this.vUserGain[v];
        if (ug !== 1) sample *= ug;
        if (v === 0) s0 = sample; else if (v === 1) s1 = sample;
        else if (v === 2) s2 = sample; else s3 = sample;
        // Chunk-local index (== absolute pos in the oracle's single full-length
        // call, so renderSunTronicMix is unchanged; correct for the streaming
        // pump's fixed CHUNK buffers, where `this.pos` grows past the buffer).
        if (ch) ch[v][i] = sample;
      }

      // Paula stereo law (matches entry.c / the oracle): ch0+ch3 -> L, ch1+ch2 -> R.
      left[i] = (s0 + s3) * 0.5;
      right[i] = (s1 + s2) * 0.5;
      this.pos++;
    }
  }

  /** Per-voice diagnostic summary (activeFrac + dominant instrument). */
  getInfo(): [VoiceInfo, VoiceInfo, VoiceInfo, VoiceInfo] {
    return [0, 1, 2, 3].map((v): VoiceInfo => {
      let dom = -1, domN = -1;
      for (const [off, cnt] of this.offCount[v]) if (off !== -1 && cnt > domN) { dom = off; domN = cnt; }
      return {
        dominantOff: dom,
        synthType: dom >= 0 ? (this.byOff.get(dom)?.synthType ?? -1) : -1,
        activeFrac: this.buckets > 0 ? this.activeCount[v] / this.buckets : 0,
        silent: true, // whole-song caller overwrites from the ch scan
      };
    }) as [VoiceInfo, VoiceInfo, VoiceInfo, VoiceInfo];
  }
}

/**
 * Whole-song convenience wrapper over the streaming renderer — one full-length
 * `renderInto`, producing per-voice ch[] + stereo + the fidelity-report info.
 * Pure (no fs / no oracle); native-mix.ts supplies the fs-loaded score + PCM.
 */
export function renderSunTronicMix(
  score: SunV13Score,
  slotPcm: (Int8Array | null)[],
  opts: { seconds?: number; drin?: Int8Array } = {},
): NativeMix {
  const sampleRate = NATIVE_SAMPLE_RATE;
  const seconds = opts.seconds ?? 10;
  const totalSamples = Math.floor(seconds * sampleRate);
  const ch = [0, 1, 2, 3].map(() => new Float32Array(totalSamples)) as NativeMix['ch'];
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const renderer = new SunTronicNativeRenderer(score, slotPcm, opts.drin);
  renderer.renderInto(left, right, { ch });

  const info = renderer.getInfo();
  for (let v = 0; v < 4; v++) {
    let silent = true;
    for (let i = 0; i < totalSamples; i++) if (ch[v][i] !== 0) { silent = false; break; }
    info[v].silent = silent;
  }

  return { ch, left, right, sampleRate, frames: totalSamples, info };
}

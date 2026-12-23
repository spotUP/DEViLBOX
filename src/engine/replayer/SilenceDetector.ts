/**
 * SilenceDetector - Monitors an audio node for sustained silence
 *
 * Uses an AnalyserNode to periodically check RMS level. When silence
 * (below threshold) persists for `silenceDuration` seconds, triggers
 * a fade-out on the connected GainNode and calls the onSilence callback.
 *
 * Designed for looping chiptune formats (KSS, GBS, NSF, HES, SC68, etc.)
 * that loop infinitely and have no song-end signal.
 */

import { dubOutputBaseOf } from '@/engine/tone/dubOutputBase';

const SILENCE_THRESHOLD = 0.0005;  // RMS below this = silence
const SILENCE_DURATION_S = 5;      // least seconds of silence before triggering
const FADE_DURATION_S = 2;         // fade-out length
const POLL_INTERVAL_MS = 250;      // check 4x per second

export class SilenceDetector {
  private analyser: AnalyserNode;
  private timeDomainData: Float32Array<ArrayBuffer>;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private silentSamples = 0;
  private triggered = false;
  private hasSeenAudio = false;
  private onSilence: (() => void) | null = null;
  private isSilencedUpstream: (() => boolean) | null = null;
  private gainNode: GainNode | null = null;
  private source: AudioNode | null = null;
  /** Worklet whose isolation outputs (1 .. dub base - 1) are tapped too. */
  private isolationNode: AudioNode | null = null;
  private isolationOutputs: number[] = [];
  /** The output's gain before the fade, for resume(). */
  private gainBeforeFade = 1;
  private sampleRate: number;
  private readonly silenceDuration: number;

  /** `longestRest`: seconds the song itself may rest (longestRestSeconds); only a longer silence is its end. */
  constructor(context: AudioContext | BaseAudioContext, longestRest = 0) {
    this.silenceDuration = Math.max(SILENCE_DURATION_S, longestRest + 1);
    this.analyser = (context as AudioContext).createAnalyser();
    this.analyser.fftSize = 2048;
    this.timeDomainData = new Float32Array(this.analyser.fftSize) as Float32Array<ArrayBuffer>;
    this.sampleRate = context.sampleRate;
  }

  /**
   * Start monitoring. Connect source → analyser (tapped, not interrupting).
   * When silence detected, fade out gainNode and call onSilence.
   */
  /**
   * `isSilencedUpstream`: true while something before this tap makes the
   * silence - the mixer muting every channel, a solo on a resting voice.
   * That is not the song ending: a mute-all stopped `fireworks ii.fred`
   * (`silence detected - stopping`, unmute stayed at 0; 2026-10-04).
   */
  /**
   * `isolationNode`: the engine's worklet. Channels routed to a per-channel
   * effect slot leave the main output for outputs 1 .. dub base - 1, so the
   * main output alone goes silent while the song plays (amsyntdemo.mod with
   * a channel-routed master FX preset stopped after 7 s, 2026-12-09).
   */
  start(source: AudioNode, gainNode: GainNode, onSilence: () => void, isSilencedUpstream?: () => boolean, isolationNode?: AudioNode | null): void {
    this.stop();
    this.source = source;
    this.gainNode = gainNode;
    this.onSilence = onSilence;
    this.isSilencedUpstream = isSilencedUpstream ?? null;
    this.silentSamples = 0;
    this.triggered = false;
    this.hasSeenAudio = false;

    // Tap the source (analyser doesn't produce output, just monitors)
    source.connect(this.analyser);
    this.isolationNode = isolationNode ?? null;
    this.isolationOutputs = [];
    if (isolationNode) {
      const last = Math.min(dubOutputBaseOf(isolationNode), isolationNode.numberOfOutputs);
      for (let i = 1; i < last; i++) {
        isolationNode.connect(this.analyser, i);
        this.isolationOutputs.push(i);
      }
    }

    this.intervalId = setInterval(() => this.poll(), POLL_INTERVAL_MS);
  }

  stop(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    // analyser.disconnect() only cuts its outputs. The tap's INPUT edge
    // (source -> analyser) is held by the source, which keeps every
    // detector's analyser alive for as long as the engine output lives.
    try { this.source?.disconnect(this.analyser); } catch { /* not connected */ }
    for (const i of this.isolationOutputs) {
      try { this.isolationNode?.disconnect(this.analyser, i); } catch { /* not connected */ }
    }
    this.isolationOutputs = [];
    try { this.analyser.disconnect(); } catch { /* already disconnected */ }
    this.silentSamples = 0;
    this.triggered = false;
  }

  private poll(): void {
    if (this.triggered) return;

    // A suspended/interrupted AudioContext (no user gesture yet, tab backgrounded, iOS
    // interrupt) reads pure silence — that is NOT song-end silence. Don't accumulate it,
    // or the engine gets stopped before audio is even unlocked and never recovers.
    if (this.analyser.context.state !== 'running') {
      this.silentSamples = 0;
      return;
    }

    this.analyser.getFloatTimeDomainData(this.timeDomainData);

    // Compute RMS
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainData.length; i++) {
      const v = this.timeDomainData[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.timeDomainData.length);

    if (rms < SILENCE_THRESHOLD) {
      // Only treat silence as song-end if real audio has already been heard. Silence from
      // the very start means the engine never actually played (autoplay-blocked context:
      // state can be 'running' yet output muted until a user gesture) — stopping there
      // would kill the engine before it's audible, and it never recovers.
      if (!this.hasSeenAudio) return;
      if (this.isSilencedUpstream?.()) { this.silentSamples = 0; return; }
      this.silentSamples += (POLL_INTERVAL_MS / 1000) * this.sampleRate;
      const silentSeconds = this.silentSamples / this.sampleRate;

      if (silentSeconds >= this.silenceDuration) {
        this.triggered = true;
        this.fadeOutAndStop();
      }
    } else {
      this.hasSeenAudio = true;
      this.silentSamples = 0;
    }
  }

  private fadeOutAndStop(): void {
    if (this.gainNode) {
      const now = this.gainNode.context.currentTime;
      this.gainBeforeFade = this.gainNode.gain.value;
      this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
      this.gainNode.gain.linearRampToValueAtTime(0, now + FADE_DURATION_S);
    }

    // Call onSilence after fade completes. Stop first: onSilence may resume().
    setTimeout(() => {
      const onSilence = this.onSilence;
      this.stop();
      onSilence?.();
    }, FADE_DURATION_S * 1000);
  }

  /**
   * The engine plays on after a silence (the next subsong of the file):
   * undo the fade and watch again. The song has been heard, so a next
   * subsong that never sounds ends too. No-op once disposed.
   */
  resume(): void {
    const { source, gainNode, onSilence } = this;
    if (!source || !gainNode || !onSilence) return;
    const now = gainNode.context.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(this.gainBeforeFade, now);
    this.start(source, gainNode, onSilence, this.isSilencedUpstream ?? undefined, this.isolationNode);
    this.hasSeenAudio = true;
  }

  dispose(): void {
    this.stop();
    this.onSilence = null;  // Prevent pending setTimeout callbacks from firing
    this.gainNode = null;
    this.source = null;
    this.isolationNode = null;
  }
}

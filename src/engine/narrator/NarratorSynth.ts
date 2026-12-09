/**
 * Amiga narrator.device speech as a one-shot sampler voice (narrator-ts renders the PCM).
 * Same shape as SAMSynth: render the text to a buffer, play it per note, pitched from C-4.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import type { NarratorConfig } from '@/types/instrument';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';
import { useNarratorVoiceStore } from '@/stores/useNarratorVoiceStore';
import { renderNarrator } from './narratorRender';

export class NarratorSynth implements DevilboxSynth {
  public readonly name = 'NarratorSynth';
  public readonly output: GainNode;

  private ctx: AudioContext;
  private gain: GainNode;
  private config: NarratorConfig;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private renderTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeVoice: () => void;

  constructor(config: NarratorConfig) {
    this.ctx = getDevilboxAudioContext();
    this.output = this.ctx.createGain();
    this.gain = this.ctx.createGain();
    this.gain.connect(this.output);
    this.config = { ...config };
    this.render();
    this.unsubscribeVoice = useNarratorVoiceStore.subscribe((s, prev) => {
      if (s.amigaVoice !== prev.amigaVoice && this.config.voice === 'amiga') this.render();
    });
  }

  public async ready(): Promise<void> {}
  public async ensureInitialized(): Promise<void> {}

  private render(): void {
    try {
      const voice = this.config.voice === 'amiga' ? useNarratorVoiceStore.getState().amigaVoice : null;
      const out = renderNarrator(this.config, voice);
      if (!out || out.pcm.length === 0) { this.buffer = null; return; }
      const buf = this.ctx.createBuffer(1, out.pcm.length, out.sampleRate);
      buf.getChannelData(0).set(out.pcm);
      this.buffer = buf;
    } catch (e) {
      console.error('[Narrator] Render failed:', e);
      this.buffer = null;
    }
  }

  public applyConfig(config: Partial<NarratorConfig>): void {
    const changed = (Object.keys(config) as (keyof NarratorConfig)[]).some((k) => config[k] !== this.config[k]);
    this.config = { ...this.config, ...config };
    if (!changed) return;
    if (this.renderTimer) clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => { this.renderTimer = null; this.render(); }, 50);
  }

  private stopSource(): void {
    if (!this.source) return;
    try { this.source.stop(); } catch { /* already stopped */ }
    this.source.disconnect();
    this.source = null;
    useSpeechActivityStore.getState().speechStop();
  }

  public triggerAttack(note: string | number, time?: number, velocity = 1): void {
    if (!this.buffer) return;
    this.stopSource();
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = Math.pow(2, (midi - 60) / 12);
    src.connect(this.gain);
    src.onended = () => {
      if (this.source !== src) return;
      this.source = null;
      useSpeechActivityStore.getState().speechStop();
    };
    this.gain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.gain.gain.value = velocity;
    this.source = src;
    src.start(time ?? this.ctx.currentTime);
    useSpeechActivityStore.getState().speechStart();
  }

  public triggerAttackRelease(note: string | number, _duration: number | string, time?: number, velocity = 1): void {
    this.triggerAttack(note, time, velocity); // one-shot: plays to the end like SAM
  }

  public triggerRelease(_time?: number): void { /* one-shot plays to completion */ }

  public releaseAll(): void { this.stopSource(); }

  public dispose(): void {
    if (this.renderTimer) clearTimeout(this.renderTimer);
    this.unsubscribeVoice();
    this.stopSource();
    this.gain.disconnect();
    this.output.disconnect();
  }
}

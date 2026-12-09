/**
 * renderNarrator - text (or phonemes) to mono PCM through the vendored narrator-ts
 * (Amiga translator.library + narrator.device 33.2). Output is what Paula would play:
 * 8-bit signed samples at PAL_CLOCK / period Hz, returned as Float32 for Web Audio.
 *
 * Voice: the free narrator-ts tables by default; the authentic Amiga voice when the user
 * has uploaded a Workbench ADF (narratorVoiceStore). Letter-to-sound always uses the free
 * NRL rules (translator.library from the ADF is not read; see vendor/README.md).
 */
import { speak, type VoiceData } from './vendor/narrator/index';
import { translate, type TranslatorTables } from './vendor/translator/index';
import { normalise } from './vendor/text/index';
import freeVoiceJson from './vendor/reference/voice-free.json';
import nrlJson from './vendor/reference/nrl-table.json';
import type { NarratorConfig } from '@/types/instrument';

const FREE_VOICE = freeVoiceJson as unknown as VoiceData;
const NRL = nrlJson as unknown as TranslatorTables;

export interface NarratorPcm {
  pcm: Float32Array;
  sampleRate: number;
}

/** Latin-1 bytes, as narrator.device reads them. */
function latin1(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** The phoneme string narrator.device would be handed for this config. */
export function narratorPhonemes(cfg: Pick<NarratorConfig, 'text' | 'phonetic'>): string {
  if (cfg.phonetic) return cfg.text;
  return translate(normalise(cfg.text), NRL).phonemes;
}

/**
 * Render `cfg` with `voice` (null = the free voice). Returns null for nothing to speak.
 * Throws the narrator's SpeakError on bad phoneme input (phonetic mode).
 */
export function renderNarrator(cfg: NarratorConfig, voice: VoiceData | null = null): NarratorPcm | null {
  if (!cfg.text.trim()) return null;
  const phonemes = narratorPhonemes(cfg);
  if (!phonemes.trim()) return null;
  const { pcm, sampleRate } = speak(latin1(phonemes), voice ?? FREE_VOICE, {
    pitch: cfg.pitch,
    rate: cfg.rate,
    sex: cfg.sex,
    mode: cfg.mode,
    sampfreq: cfg.sampfreq,
  });
  if (pcm.length === 0) return null;
  const f32 = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) f32[i] = pcm[i] / 128;
  return { pcm: f32, sampleRate };
}

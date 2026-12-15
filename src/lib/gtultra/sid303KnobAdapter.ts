/**
 * SID 303 voice knobs on the DB303 panel (JC303StyledKnobPanel), the same way the ProTrekkr 303 units reuse it
 * (protrekkr303KnobAdapter.ts). One panel per SID chip: a SID has one filter, so every SID 303 set playing on that
 * chip shares it. Cutoff and Resonance are a live shift over the song's own filter (gt_set_live_filter_offset),
 * so the sweeps baked into each set keep playing and shift together, like a real 303 knob over its sequence.
 * Knob 0.5 = the song as written. Cutoff is an octave shift (-3..+3 octaves, sent as centi-octaves) remapped in C
 * through reSID's own cutoff curve, with a ~314 Hz floor below center so the bottom stays audible. Resonance:
 * 0..0.5 lowers the nibble by 15..0, 0.5..0.7 raises it by 0..15, 0.7..0.9 = nibble 15 + low pass and band pass
 * ("squelch", level kept), 0.9..1 = nibble 15 + band pass only ("scream", quieter); the filter mode is live only. Every other DB303 control renders disabled: those values are baked into each
 * set's tables and are edited per set in Sid303Panel.
 */
import { DEFAULT_TB303, type TB303Config } from '@typedefs/instrument';
import { useGTUltraStore } from '@/stores/useGTUltraStore';

export type Sid303VoiceKnob = 'cutoff' | 'resonance';
export interface Sid303VoiceKnobs { cutoff: number; resonance: number }

/** Panel controls the voice offset drives; everything else renders disabled. */
export const SID303_VOICE_PANEL_PARAMS: ReadonlySet<string> = new Set<Sid303VoiceKnob>(['cutoff', 'resonance']);
/** Router keys, so MIDI CC on these knobs reaches the voice offset, not a TB303 instrument. */
export const SID303_VOICE_PARAM_KEYS: Readonly<Record<Sid303VoiceKnob, string>> = { cutoff: 'sid303.voiceCutoff', resonance: 'sid303.voiceResonance' };

const CENTER: Sid303VoiceKnobs = { cutoff: 0.5, resonance: 0.5 };
/** Cutoff knob span in centi-octaves each side of center (3 octaves). */
const CUTOFF_CENTI_OCT = 300;
/** Resonance engine values above the nibble offsets: 16 = nibble 15 + low pass + band pass, 17 = + band pass only. */
export const SID303_RESONANCE_SQUELCH = 16;
export const SID303_RESONANCE_SCREAM = 17;
const RES_LIFT_TOP = 0.7, RES_SCREAM_FROM = 0.9;

/** Knob 0..1 -> engine value: cutoff in centi-octaves (-300..300), resonance nibble offset -15..15 or 16 / 17 (mode). */
export function sid303VoiceOffset(key: Sid303VoiceKnob, value: number): number {
  const k = Math.max(0, Math.min(1, value));
  if (key === 'cutoff') return Math.round((k - 0.5) * 2 * CUTOFF_CENTI_OCT);
  if (k >= RES_SCREAM_FROM) return SID303_RESONANCE_SCREAM;
  if (k >= RES_LIFT_TOP) return SID303_RESONANCE_SQUELCH;
  return k <= 0.5 ? Math.round((k - 0.5) * 30) : Math.round(((k - 0.5) / (RES_LIFT_TOP - 0.5)) * 15);
}

/** Engine value -> knob 0..1 (inverse of sid303VoiceOffset; a mode value maps to the middle of its zone). */
export function sid303VoiceKnobValue(key: Sid303VoiceKnob, offset: number): number {
  if (key === 'cutoff') return 0.5 + offset / (2 * CUTOFF_CENTI_OCT);
  if (offset >= SID303_RESONANCE_SCREAM) return 0.95;
  if (offset >= SID303_RESONANCE_SQUELCH) return 0.8;
  // +15 sits just under the squelch zone so it reads back as +15, not as squelch
  return offset <= 0 ? 0.5 + offset / 30 : Math.min(0.5 + (offset / 15) * (RES_LIFT_TOP - 0.5), RES_LIFT_TOP - 0.005);
}

// Knob positions per SID chip for the session; the engine holds the offsets themselves.
const knobs: Sid303VoiceKnobs[] = [0, 1, 2, 3].map(() => ({ ...CENTER }));
let selectedSid = 0;

export const getSid303VoiceKnobs = (sid: number): Sid303VoiceKnobs => knobs[sid] ?? CENTER;
export const getSid303VoiceSid = (): number => selectedSid;
export const setSid303VoiceSid = (sid: number): void => { selectedSid = sid; };

/** A song load puts the knobs back to center; the engine resets its offsets in the same load (gt_load_sng). */
export function resetSid303VoiceKnobs(): void {
  for (const k of knobs) Object.assign(k, CENTER);
  useGTUltraStore.setState((s) => ({ sid303VoiceResets: s.sid303VoiceResets + 1 }));
}

/**
 * Turn one voice knob on SID chip `sid`. The one write path for the panel and MIDI (`sid303.voiceCutoff` /
 * `sid303.voiceResonance` through parameterRouter). In record mode while playing, the turn is written into the
 * pattern as GoatTracker command C / B instead of the offset (gt_set_live_filter_offset keeps the recorded shift),
 * so recorded rows play back as heard.
 */
export function setSid303VoiceKnob(sid: number, key: Sid303VoiceKnob, value: number): void {
  const k = knobs[sid];
  if (!k) return;
  k[key] = Math.max(0, Math.min(1, value));
  const { engine, recordMode, playing } = useGTUltraStore.getState();
  engine?.setLiveFilterOffset(sid, sid303VoiceOffset('cutoff', k.cutoff), sid303VoiceOffset('resonance', k.resonance), recordMode && playing);
}

/** The DB303 panel config for one chip's voice knobs: DB303 defaults with Cutoff / Resonance set. */
export function sid303VoicePanelConfig(k: Sid303VoiceKnobs): TB303Config {
  return { ...DEFAULT_TB303, filter: { ...DEFAULT_TB303.filter, cutoff: k.cutoff, resonance: k.resonance } };
}

/** Apply a DB303 panel change: only Cutoff / Resonance move the voice; other fields are disabled on the panel. */
export function applySid303VoicePanelChange(sid: number, updates: Partial<TB303Config>): void {
  const f = updates.filter;
  if (!f) return;
  const k = getSid303VoiceKnobs(sid);
  if (f.cutoff !== undefined && f.cutoff !== k.cutoff) setSid303VoiceKnob(sid, 'cutoff', f.cutoff);
  if (f.resonance !== undefined && f.resonance !== k.resonance) setSid303VoiceKnob(sid, 'resonance', f.resonance);
}

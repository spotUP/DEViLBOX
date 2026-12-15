/**
 * SID 303 voice knobs on the DB303 panel (JC303StyledKnobPanel), the same way the ProTrekkr 303 units reuse it
 * (protrekkr303KnobAdapter.ts). One panel per SID chip: a SID has one filter, so every SID 303 set playing on that
 * chip shares it. Cutoff and Resonance are a live offset over the song's own filter (gt_set_live_filter_offset),
 * so the sweeps baked into each set keep playing and shift together, like a real 303 knob over its sequence.
 * Knob 0.5 = the song as written. Every other DB303 control renders disabled: those values are baked into each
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
/** Register range each knob offsets: cutoff register 0..255, resonance nibble 0..15. */
const SPAN: Readonly<Record<Sid303VoiceKnob, number>> = { cutoff: 255, resonance: 15 };

/** Knob 0..1 -> register offset; 0.5 = none, 0 / 1 = the full register range down / up. */
export function sid303VoiceOffset(key: Sid303VoiceKnob, value: number): number {
  return Math.round((Math.max(0, Math.min(1, value)) - 0.5) * 2 * SPAN[key]);
}

/** Register offset -> knob 0..1 (inverse of sid303VoiceOffset). */
export function sid303VoiceKnobValue(key: Sid303VoiceKnob, offset: number): number {
  return 0.5 + offset / (2 * SPAN[key]);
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

/**
 * SID 303 voice knobs on the DB303 panel (JC303StyledKnobPanel), the same way the ProTrekkr 303 units reuse it
 * (protrekkr303KnobAdapter.ts). One panel per SID chip: a SID has one filter, so every SID 303 set playing on that
 * chip shares it. Cutoff and Resonance are a live shift over the song's own filter (gt_set_live_filter_offset),
 * so the sweeps baked into each set keep playing and shift together, like a real 303 knob over its sequence.
 * Tone (DB303 `tuning`) offsets every voice on the chip by +-50 cents at the SID frequency register (gt_set_live_tune).
 * Knob 0.5 = the song as written. Cutoff is an octave shift (-3..+3 octaves, sent as centi-octaves) remapped in C
 * through reSID's own cutoff curve, with a ~314 Hz floor below center so the bottom stays audible. Resonance:
 * 0..0.5 lowers the nibble by 15..0, 0.5..0.7 raises it by 0..15 (once it passes 15, C adds band pass to the song's
 * low pass, so a set already at nibble 15 squelches from just above center instead of dead travel), 0.7..0.9 = nibble 15 + low pass and band pass
 * ("squelch", level kept), 0.9..1 = nibble 15 + band pass only ("scream"; C squeezes the cutoff into 314..800 Hz so the bass stays audible); the filter mode is live only.
 * Above 0.95 a free voice of the chip fakes the 303 self-oscillation: a triangle at the cutoff (gt_set_live_self_osc),
 * louder up to 0.975, ring-modulated grit above (see sid303SelfOsc). No free voice in the song: no self-oscillation.
 * The per-set controls (SID303_SET_PANEL_PARAMS: Env Mod, Decay, Accent, Waveform, Pulse Width, Filter FM, Slide,
 * Soft Attack, Normal Decay, Accent Decay, LP/BP, Accent Sweep + speed) show the first SID 303 set on the chip and
 * write every set on it (sid303SetsOnChip), heard from the next note. Controls with no SID equivalent stay disabled.
 * Under SID3 every voice has its own filter (plan Phase 4, owner D3): the panel addresses one voice of the chip, its
 * Cutoff / Resonance move only that voice's filter and the per-set controls write the sets routed to that voice.
 * Tone stays per chip. Knob state is kept per voice (channel sid*3+voice); under SID the three voices of a chip
 * always hold the same values.
 */
import { DEFAULT_TB303, type TB303Config } from '@typedefs/instrument';
import { useGTUltraStore, type GTChipEngine } from '@/stores/useGTUltraStore';
import { DEVILSID_DEFAULT_FILTER_TYPE, getSid303, installSid303, setSid303Knob, sid303SetsOnChip, type DevilsidFilterType, type Sid303Config } from './sid303';
import { DEFAULT_DEVILFISH, playedSweepSpeed, type DevilFishConfig } from './sid303DevilFish';
import { DEFAULT_ACID, type AcidConfig, type AcidPassBand } from './sid303AcidModes';

export type Sid303VoiceKnob = 'cutoff' | 'resonance' | 'tuning';
export interface Sid303VoiceKnobs { cutoff: number; resonance: number; tuning: number }

/** Panel controls baked into each SID 303 set on the chip (written to every set, heard from the next note). */
export const SID303_SET_PANEL_PARAMS = ['envMod', 'decay', 'accent', 'waveform', 'pulseWidth', 'filterFmDepth', 'slideTime',
  'softAttack', 'normalDecay', 'accentDecay', 'lpBpMix', 'accentSweepEnabled', 'sweepSpeed'] as const;
/** Per-set controls only DevilSID has a register for: Filter Tracking (KEY_TRACK), Saturation (DRIVE_IN), Accent Soft
 *  Attack (ACCENT_SMOOTH; moving it switches Devil Fish mode on for the set). */
const DEVILSID_PARAMS = ['filterTracking', 'filterInputDrive', 'accentSoftAttack'] as const;
/** Panel controls the voice drives (live offset + per set); everything else renders disabled. */
export const SID303_VOICE_PANEL_PARAMS: ReadonlySet<string> = new Set<string>(['cutoff', 'resonance', 'tuning', ...SID303_SET_PANEL_PARAMS]);
const VOICE_ONLY_PARAMS: ReadonlySet<string> = new Set(['cutoff', 'resonance', 'tuning']);
const DEVILSID_PANEL_PARAMS: ReadonlySet<string> = new Set([...SID303_VOICE_PANEL_PARAMS, ...DEVILSID_PARAMS]);
const DIODE_LADDER_PARAMS: ReadonlySet<string> = new Set([...DEVILSID_PANEL_PARAMS].filter((k) => k !== 'lpBpMix'));
/**
 * The panel controls that change the sound on chip engine `chip` for the set the panel shows (sid303ChipSet); the
 * panel disables the rest. No set on the voice: only the live voice knobs. DevilSID diode ladder (filter type 3)
 * is low pass only, so Low Pass / Band Pass has nothing to switch there.
 */
export function sid303EnabledParams(chip: GTChipEngine, set: Sid303Config | undefined): ReadonlySet<string> {
  if (!set) return VOICE_ONLY_PARAMS;
  if (chip !== 'devilsid') return SID303_VOICE_PANEL_PARAMS;
  return (set.filterType ?? DEVILSID_DEFAULT_FILTER_TYPE) === 3 ? DIODE_LADDER_PARAMS : DEVILSID_PANEL_PARAMS;
}
/**
 * Router keys, so MIDI CC on these knobs reaches the SID 303, not a TB303 instrument. The per-set knobs reuse the
 * existing `sid303.<key>` routes (they write the current instrument's set); the rest have no route and no MIDI.
 */
export const SID303_VOICE_PARAM_KEYS: Readonly<Record<string, string>> = {
  cutoff: 'sid303.voiceCutoff', resonance: 'sid303.voiceResonance', tuning: 'sid303.voiceTone',
  envMod: 'sid303.envMod', decay: 'sid303.decay', normalDecay: 'sid303.decay', accent: 'sid303.accent', slideTime: 'sid303.slideTime',
};

const CENTER: Sid303VoiceKnobs = { cutoff: 0.5, resonance: 0.5, tuning: 0.5 };
/** Tone knob span in cents each side of center (the DB303 Tone knob). */
const TONE_CENTS = 50;
/** Cutoff knob span in centi-octaves each side of center (3 octaves). */
const CUTOFF_CENTI_OCT = 300;
/** Resonance engine values above the nibble offsets: 16 = nibble 15 + low pass + band pass, 17 = + band pass only. */
export const SID303_RESONANCE_SQUELCH = 16;
export const SID303_RESONANCE_SCREAM = 17;
const RES_LIFT_TOP = 0.7, RES_SCREAM_FROM = 0.9;
/** Self-oscillation: off below 0.95, sustain 1..15 over 0.95..0.975, ring-modulated grit from 0.975 up. */
export const SID303_SELF_OSC_FROM = 0.95, SID303_SELF_OSC_GRIT_FROM = 0.975;

/**
 * Resonance knob -> fake self-oscillation of the chip: sustain level 0..15 of the cutoff-tracking voice and its
 * SID waveform bits (0x10 triangle; 0x14 triangle + ring by the 303 voice, C falls back to triangle + saw 0x30
 * when the free voice's ring source is not the 303 voice).
 */
export function sid303SelfOsc(resonance: number): { level: number; wave: number } {
  if (resonance < SID303_SELF_OSC_FROM) return { level: 0, wave: 0x10 };
  const t = (resonance - SID303_SELF_OSC_FROM) / (SID303_SELF_OSC_GRIT_FROM - SID303_SELF_OSC_FROM);
  return { level: Math.max(1, Math.min(15, Math.round(t * 15))), wave: resonance >= SID303_SELF_OSC_GRIT_FROM ? 0x14 : 0x10 };
}

/** SID3 resonance zone above the nibble offsets: 16 + 0..255 = resonance 64..255, 16 + 256..510 = full resonance + drive. */
export const SID303_SID3_ZONE_BASE = 16, SID303_SID3_ZONE_SPAN = 510;

/**
 * Knob 0..1 -> engine value: cutoff in centi-octaves (-300..300), resonance nibble offset -15..15 below the top
 * 30%. The top 30% differs per engine: SID 16 / 17 (squelch / scream filter type), SID3 16 + 0..510 (resonance up
 * to the SID3 peak over 0.7..0.9, then drive over 0.9..1).
 */
export function sid303VoiceOffset(key: Sid303VoiceKnob, value: number, chip: GTChipEngine = 'sid'): number {
  const k = Math.max(0, Math.min(1, value));
  if (key === 'cutoff') return Math.round((k - 0.5) * 2 * CUTOFF_CENTI_OCT);
  if (key === 'tuning') return Math.round((k - 0.5) * 2 * TONE_CENTS);
  if (chip !== 'sid' && k >= RES_LIFT_TOP) {
    const half = SID303_SID3_ZONE_SPAN / 2;
    const amount = k < RES_SCREAM_FROM ? ((k - RES_LIFT_TOP) / (RES_SCREAM_FROM - RES_LIFT_TOP)) * half
      : half + ((k - RES_SCREAM_FROM) / (1 - RES_SCREAM_FROM)) * half;
    return SID303_SID3_ZONE_BASE + Math.round(amount);
  }
  if (k >= RES_SCREAM_FROM) return SID303_RESONANCE_SCREAM;
  if (k >= RES_LIFT_TOP) return SID303_RESONANCE_SQUELCH;
  return k <= 0.5 ? Math.round((k - 0.5) * 30) : Math.round(((k - 0.5) / (RES_LIFT_TOP - 0.5)) * 15);
}

/** Engine value -> knob 0..1 (inverse of sid303VoiceOffset; a mode value maps to the middle of its zone). */
export function sid303VoiceKnobValue(key: Sid303VoiceKnob, offset: number): number {
  if (key === 'cutoff') return 0.5 + offset / (2 * CUTOFF_CENTI_OCT);
  if (key === 'tuning') return 0.5 + offset / (2 * TONE_CENTS);
  if (offset >= SID303_RESONANCE_SCREAM) return 0.95;
  if (offset >= SID303_RESONANCE_SQUELCH) return 0.8;
  // +15 sits just under the squelch zone so it reads back as +15, not as squelch
  return offset <= 0 ? 0.5 + offset / 30 : Math.min(0.5 + (offset / 15) * (RES_LIFT_TOP - 0.5), RES_LIFT_TOP - 0.005);
}

// Knob positions per voice (channel sid*3+voice) for the session; the engine holds the offsets themselves.
const knobs: Sid303VoiceKnobs[] = Array.from({ length: 12 }, () => ({ ...CENTER }));
let selectedSid = 0, selectedVoice = 0;

export const getSid303VoiceKnobs = (sid: number, voice = 0): Sid303VoiceKnobs => knobs[sid * 3 + voice] ?? CENTER;
export const getSid303VoiceSid = (): number => selectedSid;
export const setSid303VoiceSid = (sid: number): void => { selectedSid = sid; };
/** The voice of the chip the panel addresses (SID3 only; under SID the panel is the whole chip). */
export const getSid303VoiceVoice = (): number => selectedVoice;
export const setSid303VoiceVoice = (voice: number): void => { selectedVoice = voice; };
/** The sets the panel's per-set controls address: under SID3 the sets routed to `voice`, under SID every set on the chip. */
const panelSets = (sid: number, voice: number): number[] =>
  sid303SetsOnChip(sid, useGTUltraStore.getState().chipEngine !== 'sid' ? voice : undefined);

/** A song load puts the knobs back to center; the engine resets its offsets in the same load (gt_load_sng). */
export function resetSid303VoiceKnobs(): void {
  for (const k of knobs) Object.assign(k, CENTER);
  const { engine } = useGTUltraStore.getState();
  for (let sid = 0; sid < 4; sid++) engine?.setLiveSelfOsc(sid, 0, 0x10);
  useGTUltraStore.setState((s) => ({ sid303VoiceResets: s.sid303VoiceResets + 1 }));
}

/**
 * Turn one voice knob on SID chip `sid` (under SID3 Cutoff / Resonance on voice `voice` only). The one write path
 * for the panel and MIDI (`sid303.voiceCutoff` / `sid303.voiceResonance` through parameterRouter). In record mode
 * while playing, the turn is written into the pattern as GoatTracker command C / B instead of the offset
 * (gt_set_live_filter_offset keeps the recorded shift), so recorded rows play back as heard.
 */
export function setSid303VoiceKnob(sid: number, key: Sid303VoiceKnob, value: number, voice = 0): void {
  if (voice < 0 || voice > 2) return;
  const { engine, recordMode, playing, chipEngine } = useGTUltraStore.getState();
  const perVoice = chipEngine !== 'sid' && key !== 'tuning';
  const targets = perVoice ? knobs.slice(sid * 3 + voice, sid * 3 + voice + 1) : knobs.slice(sid * 3, sid * 3 + 3);
  const k = targets[0];
  if (!k) return;
  for (const t of targets) t[key] = Math.max(0, Math.min(1, value));
  if (key === 'tuning') { engine?.setLiveTune(sid, sid303VoiceOffset('tuning', k.tuning)); return; }
  engine?.setLiveFilterOffset(sid, sid303VoiceOffset('cutoff', k.cutoff), sid303VoiceOffset('resonance', k.resonance, chipEngine),
    recordMode && playing, perVoice ? voice : -1);
  const osc = sid303SelfOsc(k.resonance);
  engine?.setLiveSelfOsc(sid, osc.level, osc.wave);
}

/** Cutoff, Resonance and Tone of one voice back to center, so a loaded preset sounds as made. Never recorded as commands. */
export function centreSid303VoiceKnobs(sid: number, voice = 0): void {
  const { engine, chipEngine } = useGTUltraStore.getState();
  const perVoice = chipEngine !== 'sid';
  knobs.slice(sid * 3, sid * 3 + 3).forEach((k, v) => { Object.assign(k, !perVoice || v === voice ? CENTER : { tuning: CENTER.tuning }); });
  engine?.setLiveTune(sid, 0);
  engine?.setLiveFilterOffset(sid, 0, 0, false, perVoice ? voice : -1);
  engine?.setLiveSelfOsc(sid, 0, 0x10);
  useGTUltraStore.setState((s) => ({ sid303VoiceResets: s.sid303VoiceResets + 1 }));
}

/**
 * Switch the song's sound chip core. The resonance knob's top zone means different things per engine, so every
 * chip's knobs are sent again. The engine flag lives in the .sng (gsong.c block 0x9d); the project keeps the song
 * as .sng bytes taken at load, so they are refreshed here or a project save / autosave would drop the switch.
 */
export async function setSid303ChipEngine(chip: GTChipEngine): Promise<void> {
  const store = useGTUltraStore.getState();
  const recompile = (store.chipEngine === 'devilsid') !== (chip === 'devilsid');
  store.setChipEngine(chip);
  // DevilSID compiles a set differently (flat filter program + voice-page writes): rebuild every set across that boundary
  if (recompile) for (let slot = 1; slot + 3 <= 63; slot++) { const set = getSid303(slot); if (set) installSid303(slot, set.cfg, set.voice); }
  for (let sid = 0; sid < 4; sid++) {
    if (chip !== 'sid') { for (let v = 0; v < 3; v++) setSid303VoiceKnob(sid, 'cutoff', knobs[sid * 3 + v].cutoff, v); continue; }
    // SID has one filter per chip: the voice the panel shows becomes the chip's knobs
    const pick = { ...getSid303VoiceKnobs(sid, sid === selectedSid ? selectedVoice : 0) };
    for (let v = 0; v < 3; v++) Object.assign(knobs[sid * 3 + v], pick);
    setSid303VoiceKnob(sid, 'cutoff', pick.cutoff);
  }
  const { engine } = store;
  if (!engine) return;
  const [{ engineSng }, { useFormatStore }, { useProjectStore }] = await Promise.all([
    import('@/lib/export/c64/c64Export'), import('@/stores/useFormatStore'), import('@/stores/useProjectStore'),
  ]);
  const sng = await engineSng(engine);
  useFormatStore.setState({ goatTrackerData: sng });
  useProjectStore.getState().markAsModified();
}

const PASS_BAND_MIX: Record<AcidPassBand, number> = { low: 0, lowBand: 0.5, band: 1 };
/**
 * The DB303 panel's Decay / Normal Decay / Accent Decay knobs (and the DB303 presets) use 200 * 10^v ms; a SID 303 set
 * uses sid303DecayMs = 20 * 100^v ms. Same milliseconds at set = (1 + panel) / 2. Without this a preset's 0.057
 * Accent Decay (228 ms) played as 26 ms and its Decay as a third of its time, so notes sounded cut off.
 * shortcut: set values under 0.5 (20..200 ms, below the panel's range) show as panel 0.
 */
export const panelDecayToSid303 = (v: number) => (1 + v) / 2;
export const sid303DecayToPanel = (v: number) => Math.max(0, 2 * v - 1);
const passBandOf = (mix: number): AcidPassBand => (mix < 1 / 3 ? 'low' : mix < 2 / 3 ? 'lowBand' : 'band');

/**
 * The DB303 panel config for one chip: Cutoff / Resonance from the voice knobs, the per-set controls from `set`
 * (the first SID 303 set on the chip; DB303 defaults when there is none). Acid pulse width 1 = 50 % duty = panel 0.
 */
export function sid303VoicePanelConfig(k: Sid303VoiceKnobs, set?: Sid303Config): TB303Config {
  const base = { ...DEFAULT_TB303, tuning: k.tuning, filter: { ...DEFAULT_TB303.filter, cutoff: k.cutoff, resonance: k.resonance } };
  if (!set) return base;
  const df = set.devilFish ?? DEFAULT_DEVILFISH, acid = set.acid ?? DEFAULT_ACID;
  return {
    ...base,
    oscillator: { ...base.oscillator, waveformBlend: set.waveform === 'square' ? 1 : 0, pulseWidth: 1 - acid.pulseWidth },
    filterEnvelope: { ...base.filterEnvelope, envMod: set.envMod, decay: sid303DecayToPanel(set.decay) },
    accent: { ...base.accent, amount: set.accent },
    slide: { ...base.slide, time: set.slideTime },
    devilFish: {
      ...DEFAULT_TB303.devilFish, normalDecay: sid303DecayToPanel(set.decay), accentDecay: sid303DecayToPanel(df.accentDecay), softAttack: df.softAttack, filterFmDepth: df.filterFm,
      lpBpMix: PASS_BAND_MIX[acid.passBand], accentSweepEnabled: df.accentSweep > 0, sweepSpeed: playedSweepSpeed(set, df),
      filterTracking: set.filterTracking ?? 0, filterInputDrive: set.filterInputDrive ?? 0,
      enabled: !!set.devilFish, accentSoftAttack: df.accentSoftAttack ?? 0.5,
    } as TB303Config['devilFish'],
  };
}

/** First instrument of the set the panel shows for this chip and voice. */
export const sid303PanelSlot = (sid: number, voice = 0): number | undefined => panelSets(sid, voice)[0];
/** The first SID 303 set the panel addresses on chip `sid` (under SID3 on voice `voice`), or undefined. */
export function sid303ChipSet(sid: number, voice = 0): Sid303Config | undefined {
  const first = sid303PanelSlot(sid, voice);
  return first ? getSid303(first)?.cfg : undefined;
}

type SetEdit = { knob: Parameters<typeof setSid303Knob>[1]; value: number } | { patch: (cfg: Sid303Config, slot: number) => Sid303Config };

// Accent Sweep amount per set slot from before the toggle went off, so on again restores the preset's own amount.
// shortcut: session memory only (the song stores off as amount 0), so after a reload on again gives the default.
const sweepBeforeOff = new Map<number, number>();
export function toggleAccentSweep(df: DevilFishConfig, slot: number, on: boolean): Partial<DevilFishConfig> {
  if (!on) { if (df.accentSweep > 0) sweepBeforeOff.set(slot, df.accentSweep); return { accentSweep: 0 }; }
  return { accentSweep: df.accentSweep > 0 ? df.accentSweep : sweepBeforeOff.get(slot) ?? DEFAULT_DEVILFISH.accentSweep };
}

/** Per-set edits in a panel update: only fields that differ from the set the panel shows. */
function setEdits(cur: TB303Config, u: Partial<TB303Config>): SetEdit[] {
  const out: SetEdit[] = [];
  const changed = <T,>(next: T | undefined, now: T | undefined): next is T => next !== undefined && next !== now;
  const fish = (c: Partial<DevilFishConfig>) => out.push({ patch: (cfg) => ({ ...cfg, devilFish: { ...(cfg.devilFish ?? DEFAULT_DEVILFISH), ...c } }) });
  const acid = (c: Partial<AcidConfig>) => out.push({ patch: (cfg) => ({ ...cfg, acid: { ...(cfg.acid ?? DEFAULT_ACID), ...c } }) });
  const fe = u.filterEnvelope, df = u.devilFish, curDf = cur.devilFish;
  if (changed(fe?.envMod, cur.filterEnvelope.envMod)) out.push({ knob: 'envMod', value: fe.envMod });
  // Decay sends filterEnvelope.decay and devilFish.normalDecay together; Normal Decay is the same knob on a 303.
  const decay = changed(fe?.decay, cur.filterEnvelope.decay) ? fe.decay : changed(df?.normalDecay, curDf?.normalDecay) ? df.normalDecay : undefined;
  if (decay !== undefined) out.push({ knob: 'decay', value: panelDecayToSid303(decay) });
  if (changed(u.accent?.amount, cur.accent.amount)) out.push({ knob: 'accent', value: u.accent.amount });
  if (changed(u.slide?.time, cur.slide?.time)) out.push({ knob: 'slideTime', value: u.slide.time });
  const blend = u.oscillator?.waveformBlend;
  if (changed(blend, cur.oscillator.waveformBlend)) out.push({ patch: (cfg) => ({ ...cfg, waveform: blend < 0.5 ? 'saw' : 'square' }) });
  if (changed(u.oscillator?.pulseWidth, cur.oscillator.pulseWidth)) acid({ pulseWidth: 1 - u.oscillator.pulseWidth });
  if (changed(df?.lpBpMix, curDf?.lpBpMix)) acid({ passBand: passBandOf(df.lpBpMix) });
  if (changed(df?.filterFmDepth, curDf?.filterFmDepth)) fish({ filterFm: df.filterFmDepth });
  if (changed(df?.softAttack, curDf?.softAttack)) fish({ softAttack: df.softAttack });
  if (changed(df?.accentDecay, curDf?.accentDecay)) fish({ accentDecay: panelDecayToSid303(df.accentDecay) });
  if (changed(df?.accentSoftAttack, curDf?.accentSoftAttack)) fish({ accentSoftAttack: df.accentSoftAttack });
  if (changed(df?.accentSweepEnabled, curDf?.accentSweepEnabled)) {
    const on = df.accentSweepEnabled;
    out.push({ patch: (cfg, slot) => { const d = cfg.devilFish ?? DEFAULT_DEVILFISH; return { ...cfg, devilFish: { ...d, ...toggleAccentSweep(d, slot, on) } }; } });
  }
  if (changed(df?.sweepSpeed, curDf?.sweepSpeed)) fish({ sweepSpeed: df.sweepSpeed, sweepRise: true });
  if (changed(df?.filterTracking, curDf?.filterTracking)) { const v = df.filterTracking; out.push({ patch: (cfg) => ({ ...cfg, filterTracking: v }) }); }
  if (changed(df?.filterInputDrive, curDf?.filterInputDrive)) { const v = df.filterInputDrive; out.push({ patch: (cfg) => ({ ...cfg, filterInputDrive: v }) }); }
  return out;
}

/**
 * Fold a forwarded panel update into the config object the panel was given. The DB303 panel builds every update
 * by spreading that object (it does not re-render on a voice knob turn), so without this the next knob turn sends
 * the previous knob's old value back and Cutoff / Resonance reset each other.
 */
export function foldSid303PanelUpdate(shown: TB303Config, updates: Partial<TB303Config>): void {
  const s = shown as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(updates)) {
    s[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(s[k] as object | undefined), ...v } : v;
  }
}

/**
 * Apply a DB303 panel change on chip `sid`: Cutoff / Resonance move the live voice offset; the per-set controls
 * are written to every SID 303 set on the chip (setSid303Knob for the 303 knobs, installSid303 for waveform,
 * Devil Fish and Acid fields, created from their defaults on first touch, as Sid303Panel does).
 */
/** DevilSID Filter Type of every SID 303 set the panel's chip and voice play; saved in the set's names and in block 0x9e. */
export function setSid303FilterType(sid: number, voice: number, filterType: DevilsidFilterType): void {
  for (const slot of panelSets(sid, voice)) {
    const known = getSid303(slot);
    if (known) installSid303(slot, { ...known.cfg, filterType }, known.voice);
  }
}

export function applySid303VoicePanelChange(sid: number, updates: Partial<TB303Config>, voice = 0): void {
  const f = updates.filter;
  const k = getSid303VoiceKnobs(sid, voice);
  if (f?.cutoff !== undefined && f.cutoff !== k.cutoff) setSid303VoiceKnob(sid, 'cutoff', f.cutoff, voice);
  if (f?.resonance !== undefined && f.resonance !== k.resonance) setSid303VoiceKnob(sid, 'resonance', f.resonance, voice);
  if (updates.tuning !== undefined && updates.tuning !== k.tuning) setSid303VoiceKnob(sid, 'tuning', updates.tuning, voice);
  const sets = panelSets(sid, voice);
  if (!sets.length) return;
  const edits = setEdits(sid303VoicePanelConfig(k, getSid303(sets[0])?.cfg), updates);
  for (const slot of sets) {
    for (const e of edits) {
      if ('knob' in e) { setSid303Knob(slot, e.knob, e.value); continue; }
      const known = getSid303(slot);
      if (known) installSid303(slot, e.patch(known.cfg, slot), known.voice);
    }
  }
}

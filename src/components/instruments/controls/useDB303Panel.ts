/**
 * State and change handlers of the DB303 panel: one copy for the desktop panel (JC303StyledKnobPanel) and the
 * phone panel (DB303PhonePanel). Handlers read the config through a ref (docs/CONTROL_PATTERNS.md), so a fast
 * knob never writes a stale copy of its group over a sibling's change.
 */
import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { TB303Config } from '@typedefs/instrument';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import { TB303_PRESETS, matchTB303Preset } from '@constants/tb303Presets';
import { useMIDIStore } from '@stores';
import { byName } from '@lib/presets/presetGroups';
import { tb303ModelHasControl } from '@engine/db303/tb303Models';
import type { CustomSelect } from '@components/common/CustomSelect';

export interface DB303PanelProps {
  config: TB303Config;
  onChange: (updates: Partial<TB303Config>) => void;
  isBuzz3o3?: boolean;
  instrumentId?: number;
  /** Optional action buttons rendered in the top-right corner of the panel */
  headerActions?: React.ReactNode;
  /** When set, only controls whose paramKey is listed stay enabled; every other control renders disabled (never removed). Used by hosts with fewer fields than DB303, e.g. the ProTrekkr 303 units. */
  enabledParams?: ReadonlySet<string>;
  /** Renames control paramKeys (MIDI routing + live knob updates) for hosts that route elsewhere, e.g. cutoff -> sid303.cutoff. */
  paramKeys?: Readonly<Record<string, string>>;
  /** Render Waveform as a Saw/Pulse switch instead of the blend knob, for hosts with only two waveforms (the SID 303). */
  waveformSwitch?: boolean;
  /** Resonance double-click value; DB303 0. Hosts whose resonance knob is centered (SID 303 voice: 0.5 = the song as written) pass 0.5. */
  resonanceDefault?: number;
  /** Panel title for hosts that are not DB303 (e.g. "SID 303 (DevilSID)"); hides the DB-303/JC-303 engine pick, which does not apply there. */
  title?: string;
  /** The host's own preset list, shown in the PRESET menu instead of the DB303 presets. */
  presetMenu?: { value: string; options: React.ComponentProps<typeof CustomSelect>['options']; onSelect: (value: string) => void };
  /** The host has the preset dropdown in its header: the panel shows no PRESET menu of its own. */
  hidePresets?: boolean;
}

// Calibration constants from db303 source truth
export const CUTOFF_MIN = 314;
export const CUTOFF_MAX = 2394;
export const DECAY_MIN = 200;
export const DECAY_MAX = 2000;
export const SLIDE_MIN = 2;
export const SLIDE_MAX = 360;
export const LFO_RATE_MIN = 0.05;
export const LFO_RATE_MAX = 20;

export type TB303Tab = 'osc' | 'mojo' | 'lfo' | 'devilfish' | 'fx';
/** Pages in KNOB_303_PAGES order: 0=Main, 1=MOJO, 2=DevilFish, 3=Korg, 4=LFO, 5=FX, 6=Oscillator. */
const TAB_KNOB_PAGE: Record<TB303Tab, number> = { osc: 6, mojo: 1, devilfish: 2, lfo: 4, fx: 5 };

export function useDB303Panel({ config: rawConfig, onChange, isBuzz3o3 = false, instrumentId, enabledParams, paramKeys, presetMenu, title }: DB303PanelProps) {
  const off = (key?: string) => !!enabledParams && (!key || !enabledParams.has(key));
  const pk = (key: string) => paramKeys?.[key] ?? key;
  // Defensive defaults — guard against partially-loaded configs from persistence
  const config: TB303Config = {
    ...DEFAULT_TB303,
    ...rawConfig,
    oscillator: { ...DEFAULT_TB303.oscillator, ...rawConfig.oscillator },
    filter: { ...DEFAULT_TB303.filter, ...rawConfig.filter },
    filterEnvelope: { ...DEFAULT_TB303.filterEnvelope, ...rawConfig.filterEnvelope },
    accent: { ...DEFAULT_TB303.accent, ...rawConfig.accent },
    slide: { ...DEFAULT_TB303.slide, ...rawConfig.slide },
  };

  // The model switch exists only where DB303Synth plays the config: the Buzz 3o3, the SID 303 and the ProTrekkr
  // units ignore the model, so they keep every control and get no switch.
  const modelled = !isBuzz3o3 && !title && !enabledParams;
  /** Whether the chosen model has the control with this panel label (tb303Models.ts: the one table, also the sound's). */
  const has = (label: string) => !modelled || tb303ModelHasControl(config.model, label);

  const [activeTab, setActiveTabRaw] = useState<TB303Tab>('osc');
  // Only a click on a tab turns the knob row to that tab's page: an opening panel leaves it on Main.
  const setKnobPage = useMIDIStore(s => s.setKnobPage);
  // The preset list shows the preset last loaded on this instrument, else the one the config still matches.
  const [loadedPreset, setLoadedPreset] = useState<{ id?: number; name: string }>();
  const shownPreset = (loadedPreset && loadedPreset.id === instrumentId ? loadedPreset.name : matchTB303Preset(rawConfig)) ?? '';

  // Clamp tab if isBuzz3o3 hides LFO/FX
  const effectiveTab = (isBuzz3o3 && (activeTab === 'lfo' || activeTab === 'fx')) ? 'osc' : activeTab;
  const setActiveTab = (tab: TB303Tab) => {
    // Prevent setting hidden tabs in Buzz3o3 mode
    if (isBuzz3o3 && (tab === 'lfo' || tab === 'fx')) return;
    setActiveTabRaw(tab);
    setKnobPage(TAB_KNOB_PAGE[tab]);
  };

  // Use ref for config to prevent stale closures in throttled callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const selectPreset = (v: string) => {
    if (presetMenu) { presetMenu.onSelect(v); return; }
    const p = TB303_PRESETS.find(pr => pr.name === v);
    if (p) { setLoadedPreset({ id: instrumentId, name: v }); if (p.tb303) onChange(p.tb303 as Partial<TB303Config>); }
  };
  const presetOptions = [...TB303_PRESETS].sort(byName).map((p) => ({ value: p.name ?? '', label: `${p.name ?? ''}${p.effects?.length ? ` [${p.effects.length} FX]` : ''}` }));

  // Update helpers - all receiving 0-1 from knobs
  const updateFilter = (key: string, value: number) => {
    onChange({ filter: { ...configRef.current.filter, [key]: value } });
  };

  const updateFilterEnvelope = (key: string, value: number) => {
    const updates: Partial<TB303Config> = {
      filterEnvelope: { ...configRef.current.filterEnvelope, [key]: value }
    };
    
    // CRITICAL: When changing decay, also update devilFish.normalDecay
    // The WASM uses normalDecay (not filterEnvelope.decay) for the actual filter envelope
    if (key === 'decay') {
      updates.devilFish = {
        ...DEFAULT_TB303.devilFish,
        ...(configRef.current.devilFish || {}),
        normalDecay: value
      } as TB303Config['devilFish'];
    }
    
    onChange(updates);
  };

  const updateAccent = (key: string, value: number) => {
    onChange({ accent: { ...configRef.current.accent, [key]: value } });
  };

  const updateDevilFish = (key: string, value: number | boolean | string) => {
    const currentDF = configRef.current.devilFish || {
      enabled: true, normalDecay: 0.5, accentDecay: 0.5, vegDecay: 0.5, vegSustain: 0,
      softAttack: 0, filterTracking: 0, filterFmDepth: 0, sweepSpeed: 'normal' as const,
      accentSweepEnabled: true, highResonance: false, muffler: 'off' as const,
    };
    onChange({ devilFish: { ...currentDF, [key]: value } as TB303Config['devilFish'] });
  };

  const updateOscillatorParam = (key: string, value: number | string) => {
    onChange({ oscillator: { ...configRef.current.oscillator, [key]: value } });
  };

  const updateSlide = (time: number) => {
    onChange({ slide: { ...configRef.current.slide, time } });
  };

  const updateTuning = (tuning: number) => {
    onChange({ tuning });
  };

  const updateLfo = (updates: Record<string, number | boolean>) => {
    const currentLfo = configRef.current.lfo || {
      waveform: 0, rate: 0, contour: 0, pitchDepth: 0, pwmDepth: 0, filterDepth: 0, stiffDepth: 0
    };
    onChange({ lfo: { ...currentLfo, ...updates } as TB303Config['lfo'] });
  };

  const updateChorus = (updates: Record<string, number | boolean>) => {
    const currentChorus = configRef.current.chorus || { enabled: false, mode: 1, mix: 0.3 };
    onChange({ chorus: { ...currentChorus, ...updates } as TB303Config['chorus'] });
  };

  const updateDelay = (key: string, value: number | boolean) => {
    const currentDelay = configRef.current.delay || { enabled: false, time: 3, feedback: 0, tone: 0.5, mix: 0, stereo: 0.75 };
    // Auto-enable delay when any param is adjusted (reference has no enable toggle)
    onChange({ delay: { ...currentDelay, enabled: true, [key]: value } as TB303Config['delay'] });
  };

  const updatePhaser = (key: string, value: number | boolean) => {
    const currentPhaser = configRef.current.phaser || { enabled: false, rate: 0.5, depth: 0.7, feedback: 0, mix: 0 };
    onChange({ phaser: { ...currentPhaser, [key]: value } as TB303Config['phaser'] });
  };

  const updateOverdrive = (key: string, value: number) => {
    const currentOD = configRef.current.overdrive || { amount: 0 };
    onChange({ overdrive: { ...currentOD, [key]: value } as TB303Config['overdrive'] });
  };

  const updateSlideMode = (mode: NonNullable<TB303Config['slide']>['mode']) => {
    onChange({ slide: { ...configRef.current.slide, mode } });
  };

  return {
    off, pk, config, modelled, has, effectiveTab, setActiveTab, shownPreset, selectPreset, presetOptions,
    updateFilter, updateFilterEnvelope, updateAccent, updateDevilFish, updateOscillatorParam, updateSlide, updateSlideMode,
    updateTuning, updateLfo, updateChorus, updateDelay, updatePhaser, updateOverdrive,
  };
}

export type DB303Panel = ReturnType<typeof useDB303Panel>;

/**
 * HardwareUIWrapper - Generic wrapper for hardware-accurate UIs
 *
 * Routes synth types to their appropriate hardware UI components.
 * Synths without one of their own have a single view, their normal controls, and no switch;
 * for the MAME chips that is the chip panel (MAME_GENERIC_TYPES in MAMEGenericHardware.tsx).
 */

import React from 'react';
import { FaceplateTouchFrame } from '../mobile/FaceplateTouchFrame';
import { lazyNoSuspend } from '@/lib/perf/lazyNoSuspend';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import type { SynthType } from '@typedefs/instrument';
import { deepGet, deepSet, flattenNumeric } from '../controls/configPath';
import { TR707Hardware } from './TR707Hardware';
import { TR808Hardware } from './TR808Hardware';
import { TR909Hardware } from './TR909Hardware';
import { SynareHardware } from './SynareHardware';
import { LEMUS_ROM_PANELS } from './lemus/LemusRomPanel';
import { Ms20HardwareUI } from './lemus/LemusHardwareUI';
import { SpeakAndSpellHardware } from './SpeakAndSpellHardware';
import { TB303Hardware } from './TB303Hardware';
import { MKS20Hardware } from './MKS20Hardware';
import { RhodesHardware } from './RhodesHardware';
import { JX10Hardware } from './JX10Hardware';
import { MelodicaHardware } from './MelodicaHardware';
import { WurlitzerHardware } from './WurlitzerHardware';
import { SetBfreeHardware, TonewheelOrganHardware } from './HammondConsole';
import { AeolusHardware } from './AeolusHardware';
import { MinimoogHardware } from './MinimoogHardware';
import { ESQ1Hardware } from './ESQ1Hardware';
import { MirageHardware } from './MirageHardware';
import { ZynAddSubFXHardware } from './ZynAddSubFXHardware';
import { D50HardwarePanel } from './D50Hardware';
import { CZ101Hardware } from './CZ101Hardware';
import { CMIHardware } from './CMIHardware';
import { VFXHardware } from './VFXHardware';

import { FZHardware } from './FZHardware';
import { PS1SPUHardware } from './PS1SPUHardware';
import { ZSG2Hardware } from './ZSG2Hardware';
import { KS0164Hardware } from './KS0164Hardware';
import { SWP00Hardware } from './SWP00Hardware';
import { SWP20Hardware } from './SWP20Hardware';
import { RolandGPHardware } from './RolandGPHardware';
import { MoniqueHardwareUI } from './MoniqueHardwareUI';
import { AmsynthHardwareUI } from './AmsynthHardwareUI';
import { DexedHardwareUI } from './DexedHardwareUI';
import { OBXfHardwareUI } from './OBXfHardwareUI';
import { Odin2HardwareUI } from './Odin2HardwareUI';
import { HelmHardwareUI } from './HelmHardwareUI';
import { SurgeHardwareUI } from './SurgeHardwareUI';
import { DX7_PICTURE, HELM_PICTURE, OBXF_PICTURE, ODIN2_PICTURE, SURGE_PICTURE, type PicturePanels } from '../mobile/pluginPanels';
import VL1Hardware from './VL1Hardware';
import { V2Hardware } from './V2Hardware';
import { TunefishHardware } from './TunefishHardware';
import { SlaughterHardware } from './SlaughterHardware';
import { FalconHardware } from './FalconHardware';
import { OidosHardware } from './OidosHardware';
import { ChordismHardwareUI } from './ChordismHardwareUI';
import { Fm1AmbHardwareUI } from './Fm1AmbHardwareUI';
import { MonkHardwareUI } from './MonkHardwareUI';
import { Fm1DubHardwareUI } from './Fm1DubHardwareUI';
import { KWasubHardwareUI } from './KWasubHardwareUI';
import { hasVibeView } from './vibeView';
import { BraidsHardwareUI } from './BraidsHardwareUI';
import { PlaitsHardwareUI } from './PlaitsHardwareUI';
import { ElementsHardwareUI } from './ElementsHardwareUI';
import { RingsHardwareUI } from './RingsHardwareUI';
import { LaceHardwareUI } from './LaceHardwareUI';
import { VibeHostHardwareUI } from './VibeHostHardwareUI';
import { TulleHardwareUI } from './TulleHardwareUI';
import { Bass303HardwareUI } from './Bass303HardwareUI';
import { DfdAcidHardwareUI } from './DfdAcidHardwareUI';
import { MiniTone303HardwareUI } from './MiniTone303HardwareUI';
import { Atek303HardwareUI } from './Atek303HardwareUI';
import { PictureKeepsNothingNotice } from './PictureKeepsNothingNotice';

// WaveSabre variant router — picks Falcon vs Slaughter based on instrument config
const WaveSabreHardwareRouter: React.FC<HWComponentProps> = ({ parameters, onParamChange }) => {
  // Check if falcon-specific params are present to choose the right UI
  if (parameters['osc1Waveform'] !== undefined || parameters['fmAmount'] !== undefined) {
    return <FalconHardware parameters={parameters} onParamChange={onParamChange} />;
  }
  return <SlaughterHardware parameters={parameters} onParamChange={onParamChange} />;
};

interface HardwareUIWrapperProps {
  synthType: SynthType;
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  /** String parameters (a chip instrument that carries its own data, e.g. the CZ-101 patch). */
  onTextParamChange?: (key: string, value: string) => void;
  instrumentId?: number;
}

type HWComponentProps = {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  onTextParamChange?: (key: string, value: string) => void;
  synthType?: SynthType;
  instrumentId?: number;
};

/**
 * Map of synth types to their dedicated hardware UI components.
 * These have custom-built UIs for specific synths.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const DEDICATED_UI_MAP: Partial<Record<SynthType, React.ComponentType<HWComponentProps>>> = {
  // Drum Machines
  MAMETR707: TR707Hardware,
  // DrumMachine is not mapped: TR808Hardware's io-808 kit keys (kick_tone, ...) do not exist in DrumMachineConfig.
  TR808: TR808Hardware,         // Roland TR-808 (io-808 synth engine)
  TR909: TR909Hardware,         // Roland TR-909: drawn panel, every knob of the engine, keys play the drums
  LemusMs20: Ms20HardwareUI as unknown as React.ComponentType<HWComponentProps>, // lemus MS-20: its own JUCE panel (juce-wasm/lemus-ui) with the patch bay and 37 keys; writes instrument.lemus
  Synare: SynareHardware,       // Star Instruments Synare 3: the pad plays, every knob of the engine around it
  MAMETMS5220: SpeakAndSpellHardware, // Texas Instruments Speak & Spell: letter keys speak through the speech chip

  // Synthesizers - Classic
  MAMECMI: CMIHardware,         // Fairlight CMI IIx (1982): the monitor with its light pen is the panel
  TB303: TB303Hardware,         // Roland TB-303 Bass Line (1981)
  CZ101: CZ101Hardware,         // Casio CZ-101 Phase Distortion (1984)
  DX7: DexedHardwareUI as unknown as React.ComponentType<HWComponentProps>,  // Yamaha DX7 FM Synthesis (1983)
  OBXf: OBXfHardwareUI as unknown as React.ComponentType<HWComponentProps>,   // Oberheim OB-X Analog (1979) — JUCE OB-Xf UI
  Odin2: Odin2HardwareUI as unknown as React.ComponentType<HWComponentProps>, // Odin2 Semi-Modular Synth — JUCE Odin2 UI
  Helm: HelmHardwareUI as unknown as React.ComponentType<HWComponentProps>,   // Helm Polyphonic Synth — JUCE Helm UI
  Surge: SurgeHardwareUI as unknown as React.ComponentType<HWComponentProps>, // Surge XT Hybrid Synth — JUCE Surge XT UI

  // Synthesizers - MAME (dedicated)
  RaffoSynth: MinimoogHardware, // Minimoog Model D clone (Raffo): drawn panel, all 32 engine parameters
  MAMERSA: MKS20Hardware,       // Roland MKS-20 SA piano module (1986): drawn rack panel, every chip parameter
  MdaEPiano: RhodesHardware,    // Rhodes-style electric piano: drawn name rail, all 12 engine parameters
  MdaJX10: JX10Hardware,        // MDA JX10 polyphonic synthesizer: drawn front, all 24 engine parameters, plots behind the glass
  Melodica: MelodicaHardware,   // drawn melodica: mouthpiece, 37 keys, all 10 engine parameters
  OpenWurli: WurlitzerHardware, // Wurlitzer 200A: drawn lid and controls, all 5 engine parameters
  Aeolus: AeolusHardware,       // pipe organ console: stop tabs by division, tremulant, swell, all 32 engine parameters
  SetBfree: SetBfreeHardware,   // Hammond B-3 console: drawbars, tablets, rotary speaker
  TonewheelOrgan: TonewheelOrganHardware, // the same console drawing with this engine's 17 parameters
  ZynAddSubFX: ZynAddSubFXHardware, // drawn after its own interface (Zyn-Fusion): every engine parameter
  D50: D50HardwarePanel,        // Roland D-50 (1987): drawn panel after the owner's reference picture; the editor opens it over the whole config
  MAMEVFX: VFXHardware,         // Ensoniq VFX Wavetable (1989)
  MAMEDOC: ESQ1Hardware,        // Ensoniq ESQ-1 (1986): drawn panel, every parameter of the ES5503 engine
  MAMEES5503: MirageHardware,   // Ensoniq Mirage (1984): drawn panel and keys, every parameter of the ES5503 engine

  // MAME PCM / Samplers (dedicated hardware UIs)

  MAMEFZPCM: FZHardware,        // Casio FZ-1 16-bit PCM Sampler (1987)
  MAMEPS1SPU: PS1SPUHardware,   // Sony PlayStation SPU ADPCM (1994)
  MAMEZSG2: ZSG2Hardware,       // ZOOM ZSG-2 48-Channel ADPCM
  MAMEKS0164: KS0164Hardware,   // Samsung KS0164 32-Voice GM Wavetable
  MAMESWP00: SWP00Hardware,     // Yamaha SWP00 AWM2 MU50 (1994)
  MAMESWP20: SWP20Hardware,     // Yamaha SWP20 AWM2 MU80 (1994)
  MAMERolandGP: RolandGPHardware, // Roland TC6116 PCM, JV-880 mode

  // Monique Monosynth — full JUCE UI via software renderer
  Monique: MoniqueHardwareUI as unknown as React.ComponentType<HWComponentProps>,

  // amsynth — bitmap skin-based JUCE UI via software renderer
  Amsynth: AmsynthHardwareUI as unknown as React.ComponentType<HWComponentProps>,

  // Open-firmware M-VAVE FM-1 synths: the VIBE FM Mk1 player panel (VibePanel: screen, knobs, keys, keybed)
  Braids: BraidsHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Plaits: PlaitsHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Elements: ElementsHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Rings: RingsHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Lace: LaceHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  VibeHost: VibeHostHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Tulle: TulleHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Bass303: Bass303HardwareUI as unknown as React.ComponentType<HWComponentProps>,
  DfdAcid: DfdAcidHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  MiniTone303: MiniTone303HardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Atek303: Atek303HardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Chordism: ChordismHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Fm1Dub: Fm1DubHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  KWasub: KWasubHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Fm1Amb: Fm1AmbHardwareUI as unknown as React.ComponentType<HWComponentProps>,
  Monk: MonkHardwareUI as unknown as React.ComponentType<HWComponentProps>,

  // Casio VL-Tone — retro calculator-style HTML UI
  VL1: VL1Hardware as unknown as React.ComponentType<HWComponentProps>,

  // Demoscene synths — custom panel UIs
  V2: V2Hardware,
  TunefishSynth: TunefishHardware,
  WaveSabreSynth: WaveSabreHardwareRouter,
  OidosSynth: OidosHardware,

  // The lemus machines with a CPU (SH-101): their own JUCE panels; they write instrument.lemus themselves
  ...(LEMUS_ROM_PANELS as Record<string, React.ComponentType<HWComponentProps>>),
  // Packaged synths (src/packages): fetched when first shown; they write their settings themselves
  ...Object.fromEntries(SynthRegistry.packages().flatMap((p) => (p.loadPanel ? [[p.id, lazyNoSuspend(p.loadPanel)]] : []))),
};

/** Synth types whose dedicated hardware UI includes a built-in keyboard or step sequencer,
 *  meaning the external TestKeyboard is redundant and should be hidden. */
const SYNTHS_WITH_BUILTIN_INPUT = new Set<string>([
  'DrumMachine',  // TR-808/909 has a 16-step sequencer
  'TR808',        // TR-808 (io-808 engine) has a 16-step sequencer
  'MAMETR707',    // TR-707 has a 16-step sequencer
  'TB303',        // TB-303 has its own note input
  // Note: Monique has a built-in keyboard only in hardware UI mode,
  // not in simple controls mode. The keyboard visibility for Monique
  // is handled by MoniqueHardwareUI rendering its own piano.
]);

/**
 * True when the editor opens on the hardware UI. The FM-1 panels show a part of the parameters (pages of four
 * knobs), so Chordism, DUB-1, Braids, Lace, Tulle, Bass303, AMB-1 and Monk open on their full knob panel and offer the hardware UI as the alternative.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function hardwareUIIsDefault(synthType: SynthType): boolean {
  return hasHardwareUI(synthType) && !hasVibeView(synthType) && !HARDWARE_UI_AS_ALTERNATIVE.has(synthType);
}

/**
 * Synths whose full knob editor stays the default; the drawn panel is offered through the toggle.
 * Their panels show a part of the parameters, or (MAMEVFX) a ROM status the panel does not show.
 */
const HARDWARE_UI_AS_ALTERNATIVE: ReadonlySet<SynthType> = new Set<SynthType>([
  'TR808', 'VL1', 'TunefishSynth', 'MAMEVFX', 'V2', 'WaveSabreSynth', 'OidosSynth', 'D50',
  'MAMETMS5220', // the editor alone has the text field, the vowel sequence, the sung presets and the ROM upload
]);

/** True when a synth has a hardware UI of its own: only then is there a second view and the Hardware UI switch */
// eslint-disable-next-line react-refresh/only-export-components
export function hasHardwareUI(synthType: SynthType): boolean {
  return synthType in DEDICATED_UI_MAP;
}

/**
 * Panels that are the window of a desktop plugin, 860 px wide and more: on a phone the editor opens with the knobs
 * instead (mobile/knobsFirstOnAPhone.ts), and the picture, asked for, opens enlarged (mobile/FaceplateTouchFrame).
 *
 * The number is the scale of the plugin's own pixels the picture opens at on a phone: the one at which the knob the
 * panel has most of is about a finger (44 px) wide. Measured on each picture, 2026-12-31:
 *   DX7    knobs of 26 px                      -> 1.7
 *   OB-Xf  knobs of 42 px                      -> 1.05
 *   Helm   knobs of 34 px (26 px the smallest) -> 1.3
 *   Surge  sliders, one row each 27 px         -> 1.6 (a row is 43 px)
 *   Odin2  knobs of 24, 32 and 46 px           -> 1.1: a module is 355 px wide and fills the width of a phone;
 *          at 44 px for the smallest knob (1.8) a phone shows a third of a module
 * and `picture` the panels a phone steps through (mobile/pluginPanels.ts)
 */
interface PluginWindow { openScale: number; picture: PicturePanels }
const PLUGIN_WINDOWS: ReadonlyMap<unknown, PluginWindow> = new Map<unknown, PluginWindow>([
  [DexedHardwareUI, { openScale: 1.7, picture: DX7_PICTURE }],
  [OBXfHardwareUI, { openScale: 1.05, picture: OBXF_PICTURE }],
  [Odin2HardwareUI, { openScale: 1.1, picture: ODIN2_PICTURE }],
  [HelmHardwareUI, { openScale: 1.3, picture: HELM_PICTURE }],
  [SurgeHardwareUI, { openScale: 1.6, picture: SURGE_PICTURE }],
]);

/** True when the synth's own panel is the window of a desktop plugin */
// eslint-disable-next-line react-refresh/only-export-components
export function panelIsPluginWindow(synthType: SynthType): boolean {
  return PLUGIN_WINDOWS.has(DEDICATED_UI_MAP[synthType]);
}

/** The scale of its own pixels a plugin's window opens at on a phone; undefined for every other panel */
// eslint-disable-next-line react-refresh/only-export-components
export function pluginWindowOpenScale(synthType: SynthType): number | undefined {
  return PLUGIN_WINDOWS.get(DEDICATED_UI_MAP[synthType])?.openScale;
}

/** The panels of a plugin's window; undefined for every other panel */
// eslint-disable-next-line react-refresh/only-export-components
export function pluginWindowPicture(synthType: SynthType): PicturePanels | undefined {
  return PLUGIN_WINDOWS.get(DEDICATED_UI_MAP[synthType])?.picture;
}

/** Check if a synth's hardware UI has a built-in keyboard/step-sequencer */
// eslint-disable-next-line react-refresh/only-export-components
export function hasBuiltInInput(synthType: SynthType): boolean {
  return SYNTHS_WITH_BUILTIN_INPUT.has(synthType);
}

/** Get the hardware UI component for a synth type (dedicated only) */
// eslint-disable-next-line react-refresh/only-export-components
export function getHardwareUI(synthType: SynthType): React.ComponentType<HWComponentProps> | null {
  return DEDICATED_UI_MAP[synthType] || null;
}

/**
 * HardwareUIWrapper component — routes to the right hardware UI
 */
const HardwareUIFaces: React.FC<HardwareUIWrapperProps> = ({
  synthType,
  parameters,
  onParamChange,
  onTextParamChange,
  instrumentId,
}) => {
  const DedicatedComponent = DEDICATED_UI_MAP[synthType];
  if (DedicatedComponent) {
    return (
      <DedicatedComponent
        parameters={parameters}
        onParamChange={onParamChange}
        onTextParamChange={onTextParamChange}
        instrumentId={instrumentId}
      />
    );
  }

  /* No hardware UI available */
  return (
    <div className="p-8 text-center text-text-muted">
      <p className="text-lg mb-2">Hardware UI not available for {synthType}</p>
      <p className="text-sm">This synth uses the standard control interface.</p>
    </div>
  );
};

/** The faceplate, scaled to the width with zoom and pan on a phone or tablet; a plugin window opens enlarged there (FaceplateTouchFrame). */
export const HardwareUIWrapper: React.FC<HardwareUIWrapperProps> = (props) => (
  <>
    {/* Outside the frame: inside it the line would be zoomed and moved with the picture */}
    <PictureKeepsNothingNotice instrumentId={props.instrumentId} />
    <FaceplateTouchFrame pluginWindow={panelIsPluginWindow(props.synthType) ? props.synthType : undefined} openScale={pluginWindowOpenScale(props.synthType)} picture={pluginWindowPicture(props.synthType)}><HardwareUIFaces {...props} /></FaceplateTouchFrame>
  </>
);

interface ConfigHardwareUIProps {
  synthType: SynthType;
  /** Nested synth config (instrument.v2, instrument.vl1, ...). Numbers reach the panel as dot-path keys. */
  config: object;
  /** Receives the whole config with the changed dot-path value set. */
  onConfigChange: (next: Record<string, unknown>) => void;
  instrumentId?: number;
}

/**
 * Drawn hardware panel bound to a nested config object: the one adapter for editors whose
 * state is a config object, not the flat instrument.parameters map.
 */
export const ConfigHardwareUI: React.FC<ConfigHardwareUIProps> = ({ synthType, config, onConfigChange, instrumentId }) => {
  const configRef = React.useRef(config);
  React.useEffect(() => { configRef.current = config; });
  const onParamChange = React.useCallback((key: string, value: number) => {
    const current = configRef.current as Record<string, unknown>;
    const isBool = typeof deepGet(current, key) === 'boolean';
    const next = deepSet(current, key.split('.'), isBool ? value >= 0.5 : value) as Record<string, unknown>;
    configRef.current = next;
    onConfigChange(next);
  }, [onConfigChange]);
  return (
    <HardwareUIWrapper
      synthType={synthType}
      parameters={flattenNumeric(config)}
      onParamChange={onParamChange}
      instrumentId={instrumentId}
    />
  );
};

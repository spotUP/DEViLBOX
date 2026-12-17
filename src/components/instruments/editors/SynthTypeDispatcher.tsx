/**
 * SynthTypeDispatcher - Routes synth types to their specific editor panels
 *
 * Extracted from UnifiedInstrumentEditor to reduce file size.
 * Contains all synth-specific change handlers and the editor mode dispatch logic.
 */

import React, { useCallback, useEffect, useRef, useState, Suspense, type ComponentType } from 'react';
import { lazyNoSuspend } from '@/lib/perf/lazyNoSuspend';
import { pushGTUltraInstrument } from '@stores/useGTUltraStore';
import { trackInstrumentEditorControlsLoad } from '@/lib/perf/instrumentEditorOpenMarks';
import type { InstrumentConfig, EffectConfig, ReBirth303Config, ReBirth808Config, ReBirth909Config } from '@typedefs/instrument';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { GTUltraConfig } from '@typedefs/instrument/exotic';
import {
  DEFAULT_FURNACE, DEFAULT_DUB_SIREN, DEFAULT_SPACE_LASER, DEFAULT_V2, DEFAULT_V2_SPEECH, DEFAULT_SYNARE, DEFAULT_REBIRTH303, DEFAULT_REBIRTH808, DEFAULT_REBIRTH909,
  DEFAULT_MAME_VFX, DEFAULT_MAME_DOC, DEFAULT_SAM, DEFAULT_NARRATOR,
  DEFAULT_HARMONIC_SYNTH as DEFAULT_HARMONIC_SYNTH_VAL,
  DEFAULT_UPROUGH_SOFTSYNTH,
  DEFAULT_HIVELY,
  DEFAULT_PRETRACKER,
  DEFAULT_STARTREKKER_AM,
  DEFAULT_SAWTEETH,
  DEFAULT_FMPLAYER,
  DEFAULT_GTULTRA,
  DEFAULT_JAMCRACKER,
  DEFAULT_SF2,
  DEFAULT_SOUNDMON, DEFAULT_SIDMON, DEFAULT_RONKLAREN, DEFAULT_DIGMUG, DEFAULT_FC, DEFAULT_DELTAMUSIC1, DEFAULT_DELTAMUSIC2, DEFAULT_FRED, DEFAULT_TFMX,
  DEFAULT_OCTAMED, DEFAULT_SIDMON1, DEFAULT_HIPPEL_COSO, DEFAULT_ROB_HUBBARD, DEFAULT_STEVE_TURNER, DEFAULT_DAVID_WHITTAKER,
  DEFAULT_SONIC_ARRANGER,
  DEFAULT_INSTEREO1, DEFAULT_INSTEREO2,
  DEFAULT_FUTUREPLAYER,
  DEFAULT_SYMPHONIE,
  DEFAULT_SUPERCOLLIDER,
  DEFAULT_WOBBLE_BASS,
  DEFAULT_PINK_TROMBONE,
  DEFAULT_DECTALK,
  DEFAULT_GRANULAR,
  DEFAULT_OPL3,
} from '@typedefs/instrument';
import { deepMerge } from '../../../lib/migration';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { EditorHeader, type VizMode } from '../shared/EditorHeader';
import { VisualizerFrame } from '@components/visualization/VisualizerFrame';
import { PresetDropdown } from '../presets/PresetDropdown';
import { ChannelOscilloscope } from '../../visualization/ChannelOscilloscope';
import { getToneEngine } from '@engine/ToneEngine';
import { getChipSynthDef, resolveChipParameters } from '@constants/chipParameters';
import { getChipCapabilities } from '@engine/mame/MAMEMacroTypes';
import { Radio, MessageSquare, Music, Mic, Monitor, Cpu, SlidersHorizontal } from 'lucide-react';
import { HardwareUIWrapper, ConfigHardwareUI, hasHardwareUI } from '../hardware/HardwareUIWrapper';
import { HardwareUIToggle } from './HardwareUIToggle';
import { deepGet, deepSet } from '../controls/configPath';
import type { MacroData } from './MAMEMacroEditor';
import type { WavetableData } from './WavetableEditor';
import { isFurnaceFMType } from '../hardware/FurnaceFMHardware';
import { DEFAULT_MDA_EPIANO, type MdaEPianoConfig } from '@engine/mda-epiano/MdaEPianoSynth';
import { DEFAULT_MDA_JX10, type MdaJX10Config } from '@engine/mda-jx10/MdaJX10Synth';
import { DEFAULT_MDA_DX10, type MdaDX10Config } from '@engine/mda-dx10/MdaDX10Synth';
import { DEFAULT_BRAIDS, type BraidsConfig } from '@engine/braids/BraidsSynth';
import { DEFAULT_PLAITS, type PlaitsConfig } from '@engine/plaits/PlaitsSynth';
import { DEFAULT_ELEMENTS, type ElementsConfig } from '@engine/elements/ElementsSynth';
import { DEFAULT_RINGS, type RingsConfig } from '@engine/rings/RingsSynth';
import { DEFAULT_LACE, type LaceConfig } from '@engine/lace/LaceSynth';
import { DEFAULT_VIBE_HOST, type VibeHostConfig } from '@engine/vibe/VibeHostSynth';
import { DEFAULT_TULLE, type TulleConfig } from '@engine/tulle/TulleSynth';
import { DEFAULT_BASS303, type Bass303Config } from '@engine/bass303/Bass303Synth';
import { DEFAULT_DFD_ACID, type DfdAcidConfig } from '@/engine/dfd-acid/dfdAcidParams';
import { DEFAULT_MINITONE303, type MiniTone303Config } from '@/engine/minitone303/miniTone303Params';
import { DEFAULT_ATEK303, type Atek303Config } from '@/engine/atek303/atek303Params';
import { DEFAULT_CHORDISM, type ChordismConfig } from '@engine/chordism/chordismParams';
import { DEFAULT_MONK, type MonkConfig } from '@engine/monk/monkParams';
import { DEFAULT_FM1DUB, type Fm1DubConfig } from '@engine/fm1dub/fm1dubParams';
import { DEFAULT_DUBPLATE, type DubplateConfig } from '@engine/dubplate/dubplateParams';
import { DEFAULT_KWASUB, type KWasubConfig } from '@engine/kwasub/kwasubParams';
import { DEFAULT_LOAFBREAKER, type LoafBreakerConfig } from '@engine/loafbreaker/loafbreakerParams';
import { DEFAULT_FM1AMB, type Fm1AmbConfig } from '@engine/fm1amb/fm1ambParams';
import { DEFAULT_AMSYNTH, type AMSynthConfig } from '@engine/amsynth/AMSynthSynth';
import { DEFAULT_RAFFO, type RaffoSynthConfig } from '@engine/raffo/RaffoSynth';
import { DEFAULT_CALF_MONO, type CalfMonoConfig } from '@engine/calf-mono/CalfMonoSynth';
import { DEFAULT_SETBFREE, type SetBfreeConfig } from '@engine/setbfree/SetBfreeSynth';
import { DEFAULT_SYNTHV1, type SynthV1Config } from '@engine/synthv1/SynthV1Synth';
import { DEFAULT_MONIQUE, type MoniqueConfig } from '@engine/monique/MoniqueSynth';
import { DEFAULT_VL1, type VL1Config } from '@engine/vl1/VL1Synth';
import { DEFAULT_TAL_NOIZEMAKER, type TalNoizeMakerConfig } from '@engine/tal-noizemaker/TalNoizeMakerSynth';
import { DEFAULT_AEOLUS, type AeolusConfig } from '@engine/aeolus/AeolusSynth';
import { DEFAULT_FLUIDSYNTH, type FluidSynthConfig } from '@engine/fluidsynth/FluidSynthSynth';
import { DEFAULT_SFIZZ, type SfizzConfig } from '@engine/sfizz/SfizzSynth';
import { DEFAULT_ZYNADDSUBFX, type ZynAddSubFXConfig } from '@engine/zynaddsubfx/ZynAddSubFXSynth';
import { isFurnacePSGType } from '../hardware/FurnacePSGHardware';
import { isFurnaceWaveType } from '../hardware/FurnaceWaveHardware';
import { isFurnacePCMType } from '../hardware/FurnacePCMHardware';
import { isFurnaceInsEdType } from '../hardware/FurnaceInsEdHardware';
import { SpaceLaserHeader, V2Header, DubSirenHeader, SynareHeader, type SynthHeaderProps } from './InstrumentPresetManager';
import { DOMSynthPanel } from '../controls/DOMSynthPanel';
import { DX7LayoutPanel } from '../controls/DX7LayoutPanel';
import { OPL3LayoutPanel } from '../controls/OPL3LayoutPanel';
import { getInstrumentLayout } from '@/constants/synthLayouts';
import { applyKlysPreset, renameKlysInstrument } from '@/components/klystrack/klysInstrumentEdit';
import { klysPresetById } from '@constants/klysPresets';
import { klysInstrumentIndex } from '@/engine/klystrack/klysInstrumentFields';

// ============================================================================
// LAZY-LOADED CONTROL COMPONENTS
// These are loaded on-demand based on synthType to reduce initial bundle size
// ============================================================================

// Loading spinner for lazy components
const LoadingControls = () => {
  // Timing mark: spinner unmount = the lazy controls chunk resolved.
  useEffect(() => trackInstrumentEditorControlsLoad(), []);
  return (
    <div className="flex items-center justify-center py-8 text-text-secondary">
      <div className="animate-spin w-6 h-6 border-2 border-current border-t-transparent rounded-full" />
      <span className="ml-2">Loading controls...</span>
    </div>
  );
};

// Local `lazy`: same call shape as React.lazy, but shows LoadingControls itself
// and never suspends, so a loaded chunk is not held back by React's 300 ms
// Suspense reveal throttle (see lazyNoSuspend).
const lazy = <C extends ComponentType<never>>(load: () => Promise<{ default: C }>) =>
  lazyNoSuspend(load, LoadingControls);

// Lazy-loaded synth-specific controls
const TB303Controls = lazy(() => import('../controls/TB303Controls').then(m => ({ default: m.TB303Controls })));
const FurnaceControls = lazy(() => import('../controls/FurnaceControls').then(m => ({ default: m.FurnaceControls })));
const BuzzmachineControls = lazy(() => import('../controls/BuzzmachineControls').then(m => ({ default: m.BuzzmachineControls })));
const SampleControls = lazy(() => import('../controls/SampleControls').then(m => ({ default: m.SampleControls })));
const DrumKitEditor = lazy(() => import('./DrumKitEditor').then(m => ({ default: m.DrumKitEditor })));
const DubSirenControls = lazy(() => import('../controls/DubSirenControls').then(m => ({ default: m.DubSirenControls })));
const SpaceLaserControls = lazy(() => import('../controls/SpaceLaserControls').then(m => ({ default: m.SpaceLaserControls })));
const GranularControls = lazy(() => import('../controls/GranularControls').then(m => ({ default: m.GranularControls })));
const V2Controls = lazy(() => import('../controls/V2Controls').then(m => ({ default: m.V2Controls })));
const V2SpeechControls = lazy(() => import('../controls/V2SpeechControls').then(m => ({ default: m.V2SpeechControls })));
const NarratorControls = lazy(() => import('../controls/NarratorControls').then(m => ({ default: m.NarratorControls })));
const SAMControls = lazy(() => import('../controls/SAMControls').then(m => ({ default: m.SAMControls })));
const PinkTromboneControls = lazy(() => import('../controls/PinkTromboneControls').then(m => ({ default: m.PinkTromboneControls })));
const DECtalkControls = lazy(() => import('../controls/DECtalkControls').then(m => ({ default: m.DECtalkControls })));
const ReBirth808Controls = lazy(() => import('../controls/ReBirth808Controls').then(m => ({ default: m.ReBirth808Controls })));
const ReBirth909Controls = lazy(() => import('../controls/ReBirth909Controls').then(m => ({ default: m.ReBirth909Controls })));
const ReBirth303Controls = lazy(() => import('../controls/ReBirth303Controls').then(m => ({ default: m.ReBirth303Controls })));
const SynareControls = lazy(() => import('../controls/SynareControls').then(m => ({ default: m.SynareControls })));
const GeonkickControls = lazy(() => import('../controls/GeonkickControls').then(m => ({ default: m.GeonkickControls })));
const MAMEControls = lazy(() => import('../controls/MAMEControls').then(m => ({ default: m.MAMEControls })));
const ChipSynthControls = lazy(() => import('../controls/ChipSynthControls').then(m => ({ default: m.ChipSynthControls })));
const CMIControls = lazy(() => import('../controls/CMIControls').then(m => ({ default: m.CMIControls })));
const MdaEPianoControls = lazy(() => import('../controls/MdaEPianoControls').then(m => ({ default: m.MdaEPianoControls })));
const MdaJX10Controls = lazy(() => import('../controls/MdaJX10Controls').then(m => ({ default: m.MdaJX10Controls })));
const MdaDX10Controls = lazy(() => import('../controls/MdaDX10Controls').then(m => ({ default: m.MdaDX10Controls })));
const BraidsControls = lazy(() => import('../controls/BraidsControls').then(m => ({ default: m.BraidsControls })));
const PlaitsControls = lazy(() => import('../controls/PlaitsControls').then(m => ({ default: m.PlaitsControls })));
const ElementsControls = lazy(() => import('../controls/ElementsControls').then(m => ({ default: m.ElementsControls })));
const RingsControls = lazy(() => import('../controls/RingsControls').then(m => ({ default: m.RingsControls })));
const VibeHostControls = lazy(() => import('../controls/VibeHostControls').then(m => ({ default: m.VibeHostControls })));
const LaceControls = lazy(() => import('../controls/LaceControls').then(m => ({ default: m.LaceControls })));
const TulleControls = lazy(() => import('../controls/TulleControls').then(m => ({ default: m.TulleControls })));
const Bass303Controls = lazy(() => import('../controls/Bass303Controls').then(m => ({ default: m.Bass303Controls })));
const DfdAcidControls = lazy(() => import('../controls/DfdAcidControls').then(m => ({ default: m.DfdAcidControls })));
const Atek303Controls = lazy(() => import('../controls/Atek303Controls').then(m => ({ default: m.Atek303Controls })));
const MiniTone303Controls = lazy(() => import('../controls/MiniTone303Controls').then(m => ({ default: m.MiniTone303Controls })));
const Fm1AmbControls = lazy(() => import('../controls/Fm1AmbControls').then(m => ({ default: m.Fm1AmbControls })));
const Fm1DubControls = lazy(() => import('../controls/Fm1DubControls').then(m => ({ default: m.Fm1DubControls })));
const DubplateControls = lazy(() => import('../controls/DubplateControls').then(m => ({ default: m.DubplateControls })));
const KWasubControls = lazy(() => import('../controls/KWasubControls').then(m => ({ default: m.KWasubControls })));
const LoafBreakerControls = lazy(() => import('../controls/LoafBreakerControls').then(m => ({ default: m.LoafBreakerControls })));
const ChordismControls = lazy(() => import('../controls/ChordismControls').then(m => ({ default: m.ChordismControls })));
const MonkControls = lazy(() => import('../controls/MonkControls').then(m => ({ default: m.MonkControls })));
const AMSynthControls = lazy(() => import('../controls/AMSynthControls').then(m => ({ default: m.AMSynthControls })));
const RaffoSynthControls = lazy(() => import('../controls/RaffoSynthControls').then(m => ({ default: m.RaffoSynthControls })));
const CalfMonoControls = lazy(() => import('../controls/CalfMonoControls').then(m => ({ default: m.CalfMonoControls })));
const SetBfreeControls = lazy(() => import('../controls/SetBfreeControls').then(m => ({ default: m.SetBfreeControls })));
const SynthV1Controls = lazy(() => import('../controls/SynthV1Controls').then(m => ({ default: m.SynthV1Controls })));
const MoniqueControls = lazy(() => import('../controls/MoniqueControls').then(m => ({ default: m.MoniqueControls })));
const VL1Controls = lazy(() => import('../controls/VL1Controls').then(m => ({ default: m.VL1Controls })));
const MoniqueHardwareUI = lazy(() => import('../hardware/MoniqueHardwareUI'));
const AmsynthHardwareUI = lazy(() => import('../hardware/AmsynthHardwareUI'));
const TalNoizeMakerControls = lazy(() => import('../controls/TalNoizeMakerControls').then(m => ({ default: m.TalNoizeMakerControls })));
const AeolusControls = lazy(() => import('../controls/AeolusControls').then(m => ({ default: m.AeolusControls })));
const FluidSynthControls = lazy(() => import('../controls/FluidSynthControls').then(m => ({ default: m.FluidSynthControls })));
const SfizzControls = lazy(() => import('../controls/SfizzControls').then(m => ({ default: m.SfizzControls })));
const ZynAddSubFXControls = lazy(() => import('../controls/ZynAddSubFXControls').then(m => ({ default: m.ZynAddSubFXControls })));
const WAMControls = lazy(() => import('../controls/WAMControls').then(m => ({ default: m.WAMControls })));
const VSTBridgePanel = lazy(() => import('../controls/VSTBridgePanel').then(m => ({ default: m.VSTBridgePanel })));

const UpRoughSoftsynthControls = lazy(() => import('../controls/UpRoughSoftsynthControls').then(m => ({ default: m.UpRoughSoftsynthControls })));
const HarmonicSynthControls = lazy(() => import('../controls/HarmonicSynthControls').then(m => ({ default: m.HarmonicSynthControls })));
const ModularSynthControls = lazy(() => import('../synths/modular/ModularSynthControls').then(m => ({ default: m.ModularSynthControls })));
import { SunVoxModularEditor } from '../synths/modular/SunVoxModularEditor';
import { SunVoxPresetSelect } from '../synths/modular/SunVoxPresetSelect';
const TonewheelOrganControls = lazy(() => import('../controls/TonewheelOrganControls').then(m => ({ default: m.TonewheelOrganControls })));
const MelodicaControls = lazy(() => import('../controls/MelodicaControls').then(m => ({ default: m.MelodicaControls })));
const VitalControls = lazy(() => import('../controls/VitalControls').then(m => ({ default: m.VitalControls })));
const Odin2Controls = lazy(() => import('../controls/Odin2Controls').then(m => ({ default: m.Odin2Controls })));
const SurgeControls = lazy(() => import('../controls/SurgeControls').then(m => ({ default: m.SurgeControls })));
const HivelyControls = lazy(() => import('../controls/HivelyControls').then(m => ({ default: m.HivelyControls })));
const PreTrackerControls = lazy(() => import('../controls/PreTrackerControls').then(m => ({ default: m.PreTrackerControls })));
const SawteethControls = lazy(() => import('../controls/SawteethControls').then(m => ({ default: m.SawteethControls })));
const FmplayerControls = lazy(() => import('../controls/FmplayerControls').then(m => ({ default: m.FmplayerControls })));
const EupminiControls = lazy(() => import('../controls/EupminiControls').then(m => ({ default: m.EupminiControls })));
const WasmParamEditorWrapper = lazy(() => import('../controls/WasmParamEditorWrapper').then(m => ({ default: m.WasmParamEditorWrapper })));
const ProTrekkrControls = lazy(() => import('../controls/ProTrekkrControls').then(m => ({ default: m.ProTrekkrControls })));
const WasmInfoEditor = lazy(() => import('../controls/WasmInfoEditor').then(m => ({ default: m.WasmInfoEditor })));
const Cinter4Controls = lazy(() => import('../controls/Cinter4Controls').then(m => ({ default: m.Cinter4Controls })));
import { CZ101PatchBrowser } from '../controls/CZ101PatchBrowser';
import { FurnaceLoadInstrumentButton } from '../controls/FurnaceLoadInstrumentButton';
import { FurnaceSaveInstrumentButtons } from '../controls/FurnaceSaveInstrumentButtons';
import { Button } from '../../ui/Button';
import { VibeViewSelect, useVibeView, useVibePanelShown } from '../hardware/vibeView';
import { OpenFirmwareView } from '../hardware/OpenFirmwareView';
const KlysControls = lazy(() => import('../controls/KlysControls').then(m => ({ default: m.KlysControls })));
const SonixControls = lazy(() => import('../controls/SonixControls').then(m => ({ default: m.SonixControls })));
const GTUltraControls = lazy(() => import('../controls/GTUltraControls').then(m => ({ default: m.GTUltraControls })));
const JamCrackerControls = lazy(() => import('../controls/JamCrackerControls').then(m => ({ default: m.JamCrackerControls })));
const SF2Controls = lazy(() => import('../controls/SF2Controls').then(m => ({ default: m.SF2Controls })));
const SoundMonControls = lazy(() => import('../controls/SoundMonControls').then(m => ({ default: m.SoundMonControls })));
const MedleyControls = lazy(() => import('../controls/MedleyControls').then(m => ({ default: m.MedleyControls })));
const SidMonControls = lazy(() => import('../controls/SidMonControls').then(m => ({ default: m.SidMonControls })));
const RonKlarenControls = lazy(() => import('../controls/RonKlarenControls').then(m => ({ default: m.RonKlarenControls })));
const DigMugControls = lazy(() => import('../controls/DigMugControls').then(m => ({ default: m.DigMugControls })));
const FCControls = lazy(() => import('../controls/FCControls').then(m => ({ default: m.FCControls })));
const SonixSampledControls = lazy(() => import('../controls/SonixControls').then(m => ({ default: m.SonixSampledControls })));
const SoundFactoryControls = lazy(() => import('../controls/SoundFactoryControls').then(m => ({ default: m.SoundFactoryControls })));
const FredControls = lazy(() => import('../controls/FredControls').then(m => ({ default: m.FredControls })));
const TFMXControls = lazy(() => import('../controls/TFMXControls').then(m => ({ default: m.TFMXControls })));
const TFMXMacroEditor = lazy(() => import('../../tfmx/TFMXMacroEditor').then(m => ({ default: m.TFMXMacroEditor })));
const OctaMEDControls = lazy(() => import('../controls/OctaMEDControls').then(m => ({ default: m.OctaMEDControls })));
const SidMon1Controls = lazy(() => import('../controls/SidMon1Controls').then(m => ({ default: m.SidMon1Controls })));
const HippelStControls = lazy(() => import('../controls/HippelStControls').then(m => ({ default: m.HippelStControls })));
const HippelCoSoControls = lazy(() => import('../controls/HippelCoSoControls').then(m => ({ default: m.HippelCoSoControls })));
const RobHubbardControls = lazy(() => import('../controls/RobHubbardControls').then(m => ({ default: m.RobHubbardControls })));
const SteveTurnerControls = lazy(() => import('../controls/SteveTurnerControls').then(m => ({ default: m.SteveTurnerControls })));
const DavidWhittakerControls = lazy(() => import('../controls/DavidWhittakerControls').then(m => ({ default: m.DavidWhittakerControls })));
const MusicLineControls = lazy(() => import('../controls/MusicLineControls').then(m => ({ default: m.MusicLineControls })));
const DeltaMusic1Controls = lazy(() => import('../controls/DeltaMusic1Controls').then(m => ({ default: m.DeltaMusic1Controls })));
const DeltaMusic2Controls = lazy(() => import('../controls/DeltaMusic2Controls').then(m => ({ default: m.DeltaMusic2Controls })));
const JxsControls = lazy(() =>
  import('../controls/JxsControls').then(m => ({ default: m.JxsControls }))
);
const SonicArrangerControls = lazy(() =>
  import('../controls/SonicArrangerControls').then(m => ({ default: m.SonicArrangerControls }))
);
const InStereo2Controls = lazy(() =>
  import('../controls/InStereo2Controls').then(m => ({ default: m.InStereo2Controls }))
);
const SymphonieControls = lazy(() => import('../controls/SymphonieControls').then(m => ({ default: m.SymphonieControls })));
const SymphonieTemplateSeed = lazy(() => import('../controls/SymphonieControls').then(m => ({ default: m.SymphonieTemplateSeed })));
const SuperColliderEditor = lazy(() => import('../SuperColliderEditor').then(m => ({ default: m.SuperColliderEditor })));
const WobbleBassControls = lazy(() => import('../controls/WobbleBassControls').then(m => ({ default: m.WobbleBassControls })));
const StartrekkerAMControls = lazy(() => import('../controls/StartrekkerAMControls').then(m => ({ default: m.StartrekkerAMControls })));
const FuturePlayerControls = lazy(() => import('../controls/FuturePlayerControls').then(m => ({ default: m.FuturePlayerControls })));
const OPL3Controls = lazy(() => import('../controls/OPL3Controls').then(m => ({ default: m.OPL3Controls })));
const CheeseCutterControls = lazy(() => import('../controls/CheeseCutterControls').then(m => ({ default: m.CheeseCutterControls })));
const GTUltraUnifiedControls = lazy(() => import('../controls/GTUltraUnifiedControls').then(m => ({ default: m.GTUltraUnifiedControls })));

// Lazy-loaded hardware UI components
const HivelyHardware = lazy(() => import('../hardware/HivelyHardware').then(m => ({ default: m.HivelyHardware })));
const PT2Hardware = lazy(() => import('../hardware/PT2Hardware').then(m => ({ default: m.PT2Hardware })));
const FT2Hardware = lazy(() => import('../hardware/FT2Hardware').then(m => ({ default: m.FT2Hardware })));
const FurnaceFMHardware = lazy(() => import('../hardware/FurnaceFMHardware').then(m => ({ default: m.FurnaceFMHardware })));
const FurnacePSGHardware = lazy(() => import('../hardware/FurnacePSGHardware').then(m => ({ default: m.FurnacePSGHardware })));
const FurnaceWaveHardware = lazy(() => import('../hardware/FurnaceWaveHardware').then(m => ({ default: m.FurnaceWaveHardware })));
const FurnacePCMHardware = lazy(() => import('../hardware/FurnacePCMHardware').then(m => ({ default: m.FurnacePCMHardware })));
const FurnaceMacroHardware = lazy(() => import('../hardware/FurnaceMacroHardware').then(m => ({ default: m.FurnaceMacroHardware })));
const FurnaceInsEdHardware = lazy(() => import('../hardware/FurnaceInsEdHardware').then(m => ({ default: m.FurnaceInsEdHardware })));

// Lazy-loaded specialized components
const MAMEOscilloscope = lazy(() => import('../../visualization/MAMEOscilloscope').then(m => ({ default: m.MAMEOscilloscope })));
const MAMEMacroEditor = lazy(() => import('./MAMEMacroEditor').then(m => ({ default: m.MAMEMacroEditor })));
const WavetableListEditor = lazy(() => import('./WavetableEditor').then(m => ({ default: m.WavetableListEditor })));



// Types
export type EditorMode = 'generic' | 'layout' | 'tb303' | 'furnace' | 'buzzmachine' | 'sample' | 'dubsiren' | 'spacelaser' | 'granular' | 'v2' | 'sam' | 'narrator' | 'pinktrombone' | 'dectalk' | 'synare' | 'rebirth303' | 'rebirth808' | 'rebirth909' | 'geonkick' | 'mame' | 'mamechip' | 'dexed' | 'obxd' | 'mdaEPiano' | 'mdaJX10' | 'mdaDX10' | 'braids' | 'plaits' | 'elements' | 'rings' | 'lace' | 'vibeHost' | 'tulle' | 'bass303' | 'dfdAcid' | 'miniTone303' | 'atek303' | 'chordism' | 'monk' | 'fm1dub' | 'dubplate' | 'kwasub' | 'loafbreaker' | 'fm1amb' | 'toneAM' | 'raffo' | 'calfMono' | 'setbfree' | 'synthv1' | 'moniqueSynth' | 'vl1Synth' | 'talNoizeMaker' | 'aeolus' | 'fluidsynth' | 'sfizz' | 'zynaddsubfx' | 'wam' | 'tonewheelOrgan' | 'melodica' | 'vital' | 'odin2' | 'surge' | 'vstbridge' | 'harmonicsynth' | 'uproughsoftsynth' | 'modular' | 'sunvox-modular' | 'hively' | 'gtultra' | 'jamcracker' | 'sidfactory2' | 'soundmon' | 'medley' | 'sidmon' | 'digmug' | 'fc' | 'deltamusic1' | 'deltamusic2' | 'fred' | 'tfmx' | 'octamed' | 'sidmon1' | 'hippelcoso' | 'hippelst' | 'robhubbard' | 'steveturner' | 'davidwhittaker' | 'sonic-arranger' | 'jxs' | 'instereo2' | 'musicline' | 'supercollider' | 'wobblebass' | 'startrekker-am' | 'futureplayer' | 'symphonie' | 'xrns-synth' | 'sunvox-synth' | 'opl3' | 'ronklaren' | 'cheesecutter' | 'pretracker' | 'sawteeth' | 'fmplayer' | 'eupmini' | 'cinter4' | 'klystrack' | 'sonix' | 'wasm-param' | 'wasm-info';

export interface SynthTypeDispatcherProps {
  editorMode: EditorMode;
  instrument: InstrumentConfig;
  handleChange: (updates: Partial<InstrumentConfig>) => void;
  onChange: (updates: Partial<InstrumentConfig>) => void;
  vizMode: VizMode;
  setVizMode: (mode: VizMode) => void;
  uiMode: 'simple' | 'hardware';
  setUIMode: (mode: 'simple' | 'hardware') => void;
  vstUiMode: 'custom' | 'generic';
  setVstUiMode: (mode: 'custom' | 'generic') => void;
  isBaked: boolean;
  isBaking: boolean;
  handleBake: () => Promise<void>;
  handleBakePro: () => Promise<void>;
  handleUnbake: () => void;
}

export const SynthTypeDispatcher: React.FC<SynthTypeDispatcherProps> = ({
  editorMode, instrument, handleChange, onChange,
  vizMode, setVizMode, uiMode, setUIMode,
  vstUiMode, setVstUiMode,
  isBaked, isBaking, handleBake, handleBakePro, handleUnbake,
}) => {
  const [sidViewMode, setSidViewMode] = useState<'original' | 'unified'>('original');
  const vibeView = useVibeView();
  const vibePanelShown = useVibePanelShown(instrument.synthType);

  // Shared header props for branded header components
  const headerProps: SynthHeaderProps = {
    instrument, handleChange, vizMode,
    onVizModeChange: setVizMode,
    isBaked, isBaking,
    onBake: handleBake, onBakePro: handleBakePro, onUnbake: handleUnbake,
  };

  const handleTB303Change = useCallback((updates: Partial<typeof instrument.tb303>) => {
    handleChange({
      tb303: { ...instrument.tb303, ...updates } as typeof instrument.tb303,
    });
  }, [instrument.tb303, handleChange]);

  // Handle full TB303 preset load (synth config + effects chain)
  const handleTB303PresetLoad = useCallback(async (preset: Record<string, unknown>) => {
    // Apply TB-303 synth config
    if (preset.tb303) {
      handleChange({
        tb303: { ...instrument.tb303, ...preset.tb303 as Record<string, unknown> } as typeof instrument.tb303,
      });
    }

    // Apply effects chain (or clear if preset has none)
    if (preset.effects !== undefined) {
      const fxArray = preset.effects as Array<Record<string, unknown>>;
      const effects = fxArray.map((fx, i: number) => ({
        ...fx,
        id: (fx.id as string) || `tb303-fx-${Date.now()}-${i}`,
      })) as EffectConfig[];
      handleChange({ effects });

      // Rebuild audio chain immediately
      try {
        const engine = getToneEngine();
        await engine.rebuildInstrumentEffects(instrument.id, effects);
      } catch {
        // Engine not initialized yet
      }
    }
  }, [instrument.tb303, instrument.id, handleChange]);

  // Handle Dub Siren config updates
  const handleDubSirenChange = useCallback((updates: Partial<typeof instrument.dubSiren>) => {
    const currentDubSiren = instrument.dubSiren || DEFAULT_DUB_SIREN;
    handleChange({
      dubSiren: { ...currentDubSiren, ...updates },
    });
  }, [instrument.dubSiren, handleChange]);

  // Handle Hively config updates (partial — for HivelyControls)
  const handleHivelyChange = useCallback((updates: Partial<typeof instrument.hively>) => {
    const currentHively = instrument.hively || DEFAULT_HIVELY;
    handleChange({
      hively: { ...currentHively, ...updates },
    });
  }, [instrument.hively, handleChange]);

  // Handle Hively hardware config updates (full config — for HivelyHardware)
  const handleHivelyHardwareChange = useCallback((fullConfig: typeof DEFAULT_HIVELY) => {
    handleChange({ hively: fullConfig });
  }, [handleChange]);

  // Handle PreTracker config updates
  const handlePreTrackerChange = useCallback((updates: Partial<typeof instrument.pretracker>) => {
    const current = instrument.pretracker || DEFAULT_PRETRACKER;
    handleChange({
      pretracker: { ...current, ...updates },
    });
  }, [instrument.pretracker, handleChange]);

  // Handle Sawteeth config updates
  const handleSawteethChange = useCallback((updates: Partial<typeof instrument.sawteeth>) => {
    const current = instrument.sawteeth || DEFAULT_SAWTEETH;
    handleChange({
      sawteeth: { ...current, ...updates },
    });
  }, [instrument.sawteeth, handleChange]);

  // Handle FmPlayer config updates
  const handleFmplayerChange = useCallback((updates: Partial<typeof instrument.fmplayer>) => {
    const current = instrument.fmplayer || DEFAULT_FMPLAYER;
    handleChange({
      fmplayer: { ...current, ...updates },
    });
  }, [instrument.fmplayer, handleChange]);

  // Handle Eupmini config updates
  const handleEupminiChange = useCallback((updates: Partial<typeof instrument.eupmini>) => {
    const current = instrument.eupmini || DEFAULT_FMPLAYER;
    handleChange({
      eupmini: { ...current, ...updates },
    });
  }, [instrument.eupmini, handleChange]);

  // Handle GTUltra config updates — push to WASM engine too
  const handleGTUltraChange = useCallback((updates: Partial<GTUltraConfig>) => {
    const current = instrument.gtUltra || DEFAULT_GTULTRA;
    const newConfig = { ...current, ...updates };
    handleChange({ gtUltra: newConfig });

    pushGTUltraInstrument(instrument.id, newConfig, updates);
  }, [instrument.gtUltra, instrument.id, handleChange]);

  // Handle JamCracker config updates
  /** Helper: update an Amiga synth config and push live to the running WASM engine */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateAmigaSynth = useCallback((configKey: string, current: any, updates: any) => {
    const newConfig = { ...current, ...updates };
    handleChange({ [configKey]: newConfig });
    try { getToneEngine().updateNativeSynthConfig(instrument.id, newConfig); } catch { /* engine not ready */ }
  }, [instrument.id, handleChange]);

  const handleJamCrackerChange = useCallback((updates: Partial<typeof instrument.jamCracker>) => {
    updateAmigaSynth('jamCracker', instrument.jamCracker || DEFAULT_JAMCRACKER, updates);
  }, [instrument.jamCracker, updateAmigaSynth]);

  const handleSF2Change = useCallback((updates: Partial<typeof instrument.sf2>) => {
    const current = instrument.sf2 || DEFAULT_SF2;
    handleChange({ sf2: { ...current, ...updates } });
  }, [instrument.sf2, handleChange]);

  const handleSoundMonChange = useCallback((updates: Partial<typeof instrument.soundMon>) => {
    updateAmigaSynth('soundMon', instrument.soundMon || DEFAULT_SOUNDMON, updates);
  }, [instrument.soundMon, updateAmigaSynth]);

  const handleSidMonChange = useCallback((updates: Partial<typeof instrument.sidMon>) => {
    updateAmigaSynth('sidMon', instrument.sidMon || DEFAULT_SIDMON, updates);
  }, [instrument.sidMon, updateAmigaSynth]);

  const handleRonKlarenChange = useCallback((updates: Partial<typeof instrument.ronKlaren>) => {
    updateAmigaSynth('ronKlaren', instrument.ronKlaren || DEFAULT_RONKLAREN, updates);
  }, [instrument.ronKlaren, updateAmigaSynth]);

  const handleDigMugChange = useCallback((updates: Partial<typeof instrument.digMug>) => {
    updateAmigaSynth('digMug', instrument.digMug || DEFAULT_DIGMUG, updates);
  }, [instrument.digMug, updateAmigaSynth]);

  const handleFCChange = useCallback((updates: Partial<typeof instrument.fc>) => {
    updateAmigaSynth('fc', instrument.fc || DEFAULT_FC, updates);
  }, [instrument.fc, updateAmigaSynth]);

  const handleDeltaMusic1Change = useCallback((updates: Partial<typeof instrument.deltaMusic1>) => {
    updateAmigaSynth('deltaMusic1', instrument.deltaMusic1 || DEFAULT_DELTAMUSIC1, updates);
  }, [instrument.deltaMusic1, updateAmigaSynth]);

  const handleFuturePlayerChange = useCallback((updates: Partial<typeof instrument.futurePlayer>) => {
    updateAmigaSynth('futurePlayer', instrument.futurePlayer || DEFAULT_FUTUREPLAYER, updates);
  }, [instrument.futurePlayer, updateAmigaSynth]);

  const handleDeltaMusic2Change = useCallback((updates: Partial<typeof instrument.deltaMusic2>) => {
    updateAmigaSynth('deltaMusic2', instrument.deltaMusic2 || DEFAULT_DELTAMUSIC2, updates);
  }, [instrument.deltaMusic2, updateAmigaSynth]);

  const handleFredChange = useCallback((updates: Partial<typeof instrument.fred>) => {
    updateAmigaSynth('fred', instrument.fred || DEFAULT_FRED, updates);
  }, [instrument.fred, updateAmigaSynth]);

  const handleOctaMEDChange = useCallback((updates: Partial<typeof instrument.octamed>) => {
    updateAmigaSynth('octamed', instrument.octamed || DEFAULT_OCTAMED, updates);
  }, [instrument.octamed, updateAmigaSynth]);

  const handleSidMon1Change = useCallback((updates: Partial<typeof instrument.sidmon1>) => {
    updateAmigaSynth('sidmon1', instrument.sidmon1 || DEFAULT_SIDMON1, updates);
  }, [instrument.sidmon1, updateAmigaSynth]);

  const handleHippelCoSoChange = useCallback((updates: Partial<typeof instrument.hippelCoso>) => {
    updateAmigaSynth('hippelCoso', instrument.hippelCoso || DEFAULT_HIPPEL_COSO, updates);
  }, [instrument.hippelCoso, updateAmigaSynth]);

  const handleRobHubbardChange = useCallback((updates: Partial<typeof instrument.robHubbard>) => {
    updateAmigaSynth('robHubbard', instrument.robHubbard || DEFAULT_ROB_HUBBARD, updates);
  }, [instrument.robHubbard, updateAmigaSynth]);

  const handleSteveTurnerChange = useCallback((updates: Partial<typeof instrument.steveTurner>) => {
    updateAmigaSynth('steveTurner', instrument.steveTurner || DEFAULT_STEVE_TURNER, updates);
  }, [instrument.steveTurner, updateAmigaSynth]);

  const handleDavidWhittakerChange = useCallback((updates: Partial<typeof instrument.davidWhittaker>) => {
    updateAmigaSynth('davidWhittaker', instrument.davidWhittaker || DEFAULT_DAVID_WHITTAKER, updates);
  }, [instrument.davidWhittaker, updateAmigaSynth]);

  const handleSonicArrangerChange = useCallback((updates: Partial<typeof instrument.sonicArranger>) => {
    updateAmigaSynth('sonicArranger', instrument.sonicArranger || DEFAULT_SONIC_ARRANGER, updates);
  }, [instrument.sonicArranger, instrument.id, handleChange]);

  const handleSymphonieChange = useCallback((updates: Partial<typeof instrument.symphonie>) => {
    updateAmigaSynth('symphonie', instrument.symphonie || DEFAULT_SYMPHONIE, updates);
  }, [instrument.symphonie, updateAmigaSynth]);

  // Handle Space Laser config updates
  const handleSpaceLaserChange = useCallback((updates: Partial<typeof instrument.spaceLaser>) => {
    const currentSpaceLaser = instrument.spaceLaser || DEFAULT_SPACE_LASER;
    handleChange({
      spaceLaser: { ...currentSpaceLaser, ...updates },
    });
  }, [instrument.spaceLaser, handleChange]);

  // Handle Granular config updates
  const handleGranularChange = useCallback((updates: Partial<typeof instrument.granular>) => {
    const currentGranular = instrument.granular || DEFAULT_GRANULAR;
    handleChange({
      granular: { ...currentGranular, ...updates },
    });
  }, [instrument.granular, handleChange]);

  // Handle V2 config updates
  const handleV2Change = useCallback((updates: Partial<typeof instrument.v2>) => {
    const currentV2 = instrument.v2 || DEFAULT_V2;
    handleChange({
      v2: { ...currentV2, ...updates },
    });
  }, [instrument.v2, handleChange]);

  // Handle re-rebirth 303 config updates
  const handleReBirth808Change = useCallback((updates: Partial<ReBirth808Config>) => {
    const current = instrument.rebirth808 || DEFAULT_REBIRTH808;
    handleChange({
      rebirth808: { ...current, ...updates },
    });
  }, [instrument.rebirth808, handleChange]);

  const handleReBirth909Change = useCallback((updates: Partial<ReBirth909Config>) => {
    const current = instrument.rebirth909 || DEFAULT_REBIRTH909;
    handleChange({
      rebirth909: { ...current, ...updates },
    });
  }, [instrument.rebirth909, handleChange]);

  const handleReBirth303Change = useCallback((updates: Partial<ReBirth303Config>) => {
    const current = instrument.rebirth303 || DEFAULT_REBIRTH303;
    handleChange({
      rebirth303: { ...current, ...updates },
    });
  }, [instrument.rebirth303, handleChange]);

  // Handle Synare config updates
  const handleSynareChange = useCallback((updates: Partial<typeof instrument.synare>) => {
    const currentSynare = instrument.synare || DEFAULT_SYNARE;
    handleChange({
      synare: { ...currentSynare, ...updates },
    });
  }, [instrument.synare, handleChange]);

  // Handle Furnace config updates (partial — for FurnaceControls)
  const handleFurnaceChange = useCallback((updates: Partial<typeof instrument.furnace>) => {
    const currentFurnace = instrument.furnace || DEFAULT_FURNACE;
    handleChange({
      furnace: { ...currentFurnace, ...updates },
    });
  }, [instrument.furnace, handleChange]);

  // Handle Furnace hardware config updates (full config — for Furnace*Hardware)
  const handleFurnaceHardwareChange = useCallback((fullConfig: typeof DEFAULT_FURNACE) => {
    handleChange({ furnace: fullConfig });
  }, [handleChange]);

  // Handle MAME config updates
  const handleMAMEChange = useCallback((updates: Partial<typeof instrument.mame>) => {
    const currentMame = instrument.mame || (
      instrument.synthType === 'MAMEDOC' ? DEFAULT_MAME_DOC :
      DEFAULT_MAME_VFX
    );
    const newConfig = { ...currentMame, ...updates };
    handleChange({
      mame: newConfig,
    });

    // Real-time update
    try {
      const engine = getToneEngine();
      engine.updateMAMEParameters(instrument.id, newConfig);
    } catch {
      // Ignored
    }
  }, [instrument.mame, instrument.synthType, instrument.id, handleChange]);

  // Handle MAME chip synth parameter changes
  // Push external parameter changes (the header PresetDropdown replaces the
  // whole parameters object) into the running synth. The knobs and the old
  // in-page preset panel called updateMAMEChipParam per edit, but a preset
  // applied from the dropdown only lands in the (temp) instrument config —
  // without this sync the engine never hears it and every preset sounds
  // identical. Diffed per key so knob edits (which already sent their value)
  // are a no-op here.
  const prevChipParamsRef = useRef<Record<string, unknown> | undefined>(undefined);
  useEffect(() => {
    if (!instrument.synthType?.startsWith('MAME')) return;
    const params = instrument.parameters || {};
    const prev = prevChipParamsRef.current;
    prevChipParamsRef.current = params;
    try {
      const engine = getToneEngine();
      if (!prev) {
        // First render: push the COMPLETE declared set, not just the stored
        // keys. Stored parameters are sparse (only what the user touched), so
        // anything unstored would otherwise sit at the chip's own constructor
        // value while the editor shows the declared default — the "broken
        // preset" a fresh instrument played with until one was picked.
        for (const [key, value] of Object.entries(
          resolveChipParameters(instrument.synthType, params),
        )) {
          engine.updateMAMEChipParam(instrument.id, key, value);
        }
        if (typeof params._program === 'number') {
          engine.loadMAMEChipPreset(instrument.id, params._program);
        }
        return;
      }
      // Later renders: forward only what changed (preset picks, knob edits).
      for (const [key, value] of Object.entries(params)) {
        if (prev[key] === value) continue;
        if (key === '_program' && typeof value === 'number') {
          engine.loadMAMEChipPreset(instrument.id, value);
        } else if (typeof value === 'number') {
          engine.updateMAMEChipParam(instrument.id, key, value);
        } else if (typeof value === 'string') {
          engine.updateMAMEChipTextParam(instrument.id, key, value);
        }
      }
    } catch { /* engine not ready */ }
  }, [instrument.parameters, instrument.id, instrument.synthType]);

  const handleChipParamChange = useCallback((key: string, value: number) => {
    handleChange({ parameters: { [key]: value } });
    try {
      const engine = getToneEngine();
      engine.updateMAMEChipParam(instrument.id, key, value);
    } catch { /* ignored */ }
  }, [instrument.id, handleChange]);

  // Handle MAME chip synth text parameter changes (e.g. speech text).
  // Uses onChange directly instead of handleChange to avoid triggering
  // auto-preview. It must go through onChange, not the store: the edit modal
  // works on a TEMP instrument that is applied on Save — a direct store write
  // sidesteps Save/Cancel, and Save then overwrites the typed text with the
  // stale temp copy. The engine hears the text live via
  // updateMAMEChipTextParam either way, so Speak works while editing.
  const handleChipTextChange = useCallback((key: string, value: string) => {
    onChange({ parameters: { [key]: value } });
    try {
      const engine = getToneEngine();
      engine.updateMAMEChipTextParam(instrument.id, key, value);
    } catch { /* ignored */ }
  }, [instrument.id, onChange]);

  // Handle MAME chip synth preset load
  const handleChipPresetLoad = useCallback((program: number) => {
    // A preset that implies knob values (CZ-101) moves the editor's controls with it
    const implied = getChipSynthDef(instrument.synthType)?.presetParameters?.(program);
    handleChange({ parameters: { ...implied, _program: program } });
    try {
      const engine = getToneEngine();
      engine.loadMAMEChipPreset(instrument.id, program);
    } catch { /* ignored */ }
  }, [instrument.parameters, instrument.id, instrument.synthType, handleChange]);

  // Handle ROM upload for chip synths that require ROMs
  const handleChipRomUpload = useCallback((bank: number, data: Uint8Array) => {
    try {
      const engine = getToneEngine();
      engine.loadSynthROM(instrument.id, instrument.synthType, bank, data);
    } catch { /* ignored */ }
  }, [instrument.id, instrument.synthType]);

  // Handle speech text-to-speech trigger for MAME speech chips
  const handleChipSpeak = useCallback((text: string) => {
    try {
      const engine = getToneEngine();
      engine.speakMAMEChipText(instrument.id, text);
    } catch (e) {
      console.error('[UnifiedInstrumentEditor] handleChipSpeak error:', e);
    }
  }, [instrument.id]);

  // Handle MDA ePiano config updates
  const handleMdaEPianoChange = useCallback((updates: Partial<MdaEPianoConfig>) => {
    const currentConfig = instrument.mdaEPiano || DEFAULT_MDA_EPIANO;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ mdaEPiano: newConfig });
  }, [instrument.mdaEPiano, handleChange]);

  // Handle MDA JX-10 config updates
  const handleMdaJX10Change = useCallback((updates: Partial<MdaJX10Config>) => {
    const currentConfig = instrument.mdaJX10 || DEFAULT_MDA_JX10;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ mdaJX10: newConfig });
  }, [instrument.mdaJX10, handleChange]);

  // Handle MDA DX10 config updates
  const handleMdaDX10Change = useCallback((updates: Partial<MdaDX10Config>) => {
    const currentConfig = instrument.mdaDX10 || DEFAULT_MDA_DX10;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ mdaDX10: newConfig });
  }, [instrument.mdaDX10, handleChange]);

  // Handle Braids config updates
  const handleBraidsChange = useCallback((updates: Partial<BraidsConfig>) => {
    handleChange({ braids: { ...DEFAULT_BRAIDS, ...instrument.braids, ...updates } });
  }, [instrument.braids, handleChange]);

  const handlePlaitsChange = useCallback((updates: Partial<PlaitsConfig>) => {
    handleChange({ plaits: { ...DEFAULT_PLAITS, ...instrument.plaits, ...updates } });
  }, [instrument.plaits, handleChange]);
  const handleElementsChange = useCallback((updates: Partial<ElementsConfig>) => {
    handleChange({ elements: { ...DEFAULT_ELEMENTS, ...instrument.elements, ...updates } });
  }, [instrument.elements, handleChange]);
  const handleRingsChange = useCallback((updates: Partial<RingsConfig>) => {
    handleChange({ rings: { ...DEFAULT_RINGS, ...instrument.rings, ...updates } });
  }, [instrument.rings, handleChange]);

  // Handle VIBE host config updates
  const handleVibeHostChange = useCallback((updates: Partial<VibeHostConfig>) => {
    handleChange({ vibeHost: { ...DEFAULT_VIBE_HOST, ...instrument.vibeHost, ...updates } });
  }, [instrument.vibeHost, handleChange]);

  // Handle Lace config updates
  const handleLaceChange = useCallback((updates: Partial<LaceConfig>) => {
    handleChange({ lace: { ...DEFAULT_LACE, ...instrument.lace, ...updates } });
  }, [instrument.lace, handleChange]);

  // Handle Tulle config updates
  const handleTulleChange = useCallback((updates: Partial<TulleConfig>) => {
    handleChange({ tulle: { ...DEFAULT_TULLE, ...instrument.tulle, ...updates } });
  }, [instrument.tulle, handleChange]);

  // Handle Bass303 config updates
  const handleBass303Change = useCallback((updates: Partial<Bass303Config>) => {
    handleChange({ bass303: { ...DEFAULT_BASS303, ...instrument.bass303, ...updates } });
  }, [instrument.bass303, handleChange]);
  const handleDfdAcidChange = useCallback((updates: DfdAcidConfig) => {
    handleChange({ dfdAcid: { ...DEFAULT_DFD_ACID, ...instrument.dfdAcid, ...updates } });
  }, [instrument.dfdAcid, handleChange]);
  const handleAtek303Change = useCallback((updates: Atek303Config) => {
    handleChange({ atek303: { ...DEFAULT_ATEK303, ...instrument.atek303, ...updates } });
  }, [instrument.atek303, handleChange]);
  const handleMiniTone303Change = useCallback((updates: MiniTone303Config) => {
    handleChange({ miniTone303: { ...DEFAULT_MINITONE303, ...instrument.miniTone303, ...updates } });
  }, [instrument.miniTone303, handleChange]);

  // Handle DUB-1 config updates
  const handleFm1DubChange = useCallback((updates: Partial<Fm1DubConfig>) => {
    handleChange({ fm1dub: { ...DEFAULT_FM1DUB, ...instrument.fm1dub, ...updates } });
  }, [instrument.fm1dub, handleChange]);

  const handleDubplateChange = useCallback((updates: Partial<DubplateConfig>) => {
    handleChange({ dubplate: { ...DEFAULT_DUBPLATE, ...instrument.dubplate, ...updates } });
  }, [instrument.dubplate, handleChange]);

  const handleKWasubChange = useCallback((updates: Partial<KWasubConfig>) => {
    handleChange({ kwasub: { ...DEFAULT_KWASUB, ...instrument.kwasub, ...updates } });
  }, [instrument.kwasub, handleChange]);

  const handleLoafBreakerChange = useCallback((updates: Partial<LoafBreakerConfig>) => {
    handleChange({ loafbreaker: { ...DEFAULT_LOAFBREAKER, ...instrument.loafbreaker, ...updates } });
  }, [instrument.loafbreaker, handleChange]);
  const handleFm1AmbChange = useCallback((updates: Partial<Fm1AmbConfig>) => {
    handleChange({ fm1amb: { ...DEFAULT_FM1AMB, ...instrument.fm1amb, ...updates } });
  }, [instrument.fm1amb, handleChange]);

  // Handle Chordism config updates
  const handleChordismChange = useCallback((updates: Partial<ChordismConfig>) => {
    handleChange({ chordism: { ...DEFAULT_CHORDISM, ...instrument.chordism, ...updates } });
  }, [instrument.chordism, handleChange]);

  // Handle Monk config updates
  const handleMonkChange = useCallback((updates: Partial<MonkConfig>) => {
    handleChange({ monk: { ...DEFAULT_MONK, ...instrument.monk, ...updates } });
  }, [instrument.monk, handleChange]);

  // Handle ToneAM config updates
  const handleAMSynthChange = useCallback((updates: Partial<AMSynthConfig>) => {
    const currentConfig = instrument.amsynth || DEFAULT_AMSYNTH;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ amsynth: newConfig });
  }, [instrument.amsynth, handleChange]);

  // Handle Raffo Synth config updates
  const handleRaffoChange = useCallback((updates: Partial<RaffoSynthConfig>) => {
    const currentConfig = instrument.raffo || DEFAULT_RAFFO;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ raffo: newConfig });
  }, [instrument.raffo, handleChange]);

  // Handle Calf Monosynth config updates
  const handleCalfMonoChange = useCallback((updates: Partial<CalfMonoConfig>) => {
    const currentConfig = instrument.calfMono || DEFAULT_CALF_MONO;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ calfMono: newConfig });
  }, [instrument.calfMono, handleChange]);

  // Handle setBfree Hammond B3 config updates
  const handleSetBfreeChange = useCallback((updates: Partial<SetBfreeConfig>) => {
    const currentConfig = instrument.setbfree || DEFAULT_SETBFREE;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ setbfree: newConfig });
  }, [instrument.setbfree, handleChange]);

  // Handle SynthV1 config updates
  const handleSynthV1Change = useCallback((updates: Partial<SynthV1Config>) => {
    const currentConfig = instrument.synthv1 || DEFAULT_SYNTHV1;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ synthv1: newConfig });
  }, [instrument.synthv1, handleChange]);

  // Handle Monique config updates
  const handleMoniqueChange = useCallback((updates: Partial<MoniqueConfig>) => {
    const currentConfig = instrument.monique || DEFAULT_MONIQUE;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ monique: newConfig });
  }, [instrument.monique, handleChange]);

  // Handle VL1 config updates
  const handleVL1Change = useCallback((updates: Partial<VL1Config>) => {
    const currentConfig = instrument.vl1 || DEFAULT_VL1;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ vl1: newConfig });
  }, [instrument.vl1, handleChange]);

  // Handle TAL-NoiseMaker config updates
  const handleTalNoizeMakerChange = useCallback((updates: Partial<TalNoizeMakerConfig>) => {
    const currentConfig = instrument.talNoizeMaker || DEFAULT_TAL_NOIZEMAKER;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ talNoizeMaker: newConfig });
  }, [instrument.talNoizeMaker, handleChange]);

  // Handle Aeolus config updates
  const handleAeolusChange = useCallback((updates: Partial<AeolusConfig>) => {
    const currentConfig = instrument.aeolus || DEFAULT_AEOLUS;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ aeolus: newConfig });
  }, [instrument.aeolus, handleChange]);

  // Handle FluidSynth config updates
  const handleFluidSynthChange = useCallback((updates: Partial<FluidSynthConfig>) => {
    const currentConfig = instrument.fluidsynth || DEFAULT_FLUIDSYNTH;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ fluidsynth: newConfig });
  }, [instrument.fluidsynth, handleChange]);

  // Handle Sfizz config updates
  const handleSfizzChange = useCallback((updates: Partial<SfizzConfig>) => {
    const currentConfig = instrument.sfizz || DEFAULT_SFIZZ;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ sfizz: newConfig });
  }, [instrument.sfizz, handleChange]);

  const [sfizzLoadedName, setSfizzLoadedName] = useState<string | undefined>();
  // The .sfz and its samples go through the preset importer: bundle to the user SoundFont store, config keeps the hash
  const handleSfizzLoadFiles = useCallback(async (files: FileList) => {
    const { importPresetFiles } = await import('@/lib/presetImport');
    const result = await importPresetFiles(Array.from(files), { synthType: 'Sfizz', instrumentId: instrument.id, update: handleChange, save: false });
    if (result.applied) setSfizzLoadedName(result.applied.name);
    for (const error of result.errors) console.error(error);
  }, [instrument.id, handleChange]);

  // Handle ZynAddSubFX config updates
  const handleZynAddSubFXChange = useCallback((updates: Partial<ZynAddSubFXConfig>) => {
    const currentConfig = instrument.zynaddsubfx || DEFAULT_ZYNADDSUBFX;
    const newConfig = { ...currentConfig, ...updates };
    handleChange({ zynaddsubfx: newConfig });
  }, [instrument.zynaddsubfx, handleChange]);

  // Pre-initialize synths that need WASM/ROM loading when editor opens
  // (must be above all conditional returns to satisfy React hooks rules)
  useEffect(() => {
    if (!instrument?.id) return;
    const st = instrument.synthType || '';
    const needsPreInit = st.startsWith('MAME') ||
      ['CZ101', 'CEM3394', 'SCSP', 'D50', 'MdaEPiano', 'MdaJX10', 'MdaDX10', 'ToneAM', 'RaffoSynth', 'CalfMono', 'SetBfree', 'SynthV1', 'TalNoizeMaker', 'Aeolus', 'FluidSynth', 'Sfizz', 'ZynAddSubFX', 'V2', 'TB303'].includes(st);
    if (!needsPreInit) return;
    (async () => {
      try {
        const { getToneEngine } = await import('@engine/ToneEngine');
        const engine = getToneEngine();
        await engine.ensureInstrumentReady(instrument);
      } catch { /* engine not ready */ }
    })();
  }, [instrument?.id, instrument?.synthType]); // eslint-disable-line react-hooks/exhaustive-deps

  // A 303-panel synth (TB303, Buzz3o3) saved without its tb303 config - e.g.
  // switched to Buzz3o3 in the header before that set one - rendered no
  // editor at all. Give it the default once, so the panel appears.
  useEffect(() => {
    if (editorMode === 'tb303' && instrument && !instrument.tb303) onChange({ tb303: { ...DEFAULT_TB303 } });
  }, [editorMode, instrument?.id, !!instrument?.tb303]); // eslint-disable-line react-hooks/exhaustive-deps

  // ============================================================================
  // TB-303 EDITOR
  // ============================================================================
  if (editorMode === 'tb303' && instrument.tb303) {
    const mainBg = 'bg-dark-bg';

    return (
      <div className={`synth-editor-container ${mainBg}`}>
        {/* Tab Content - Use TB303Controls (Full JC303 Panel) */}
        <div className="synth-editor-content p-4 flex items-center justify-center overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <TB303Controls
              config={instrument.tb303}
              onChange={handleTB303Change}
              onPresetLoad={handleTB303PresetLoad}
              showFilterCurve={false}
              showHeader={false}
              isJC303={true}
              isBuzz3o3={instrument.synthType === 'Buzz3o3' || instrument.synthType === 'Buzz3o3DF'}
              title={instrument.synthType === 'Buzz3o3DF' ? 'Aggressor 3o3 DF' : instrument.synthType === 'Buzz3o3' ? 'Aggressor 3o3' : undefined}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // FURNACE CHIP EDITOR
  // ============================================================================
  if (editorMode === 'furnace') {
    const furnaceConfig = deepMerge(DEFAULT_FURNACE, instrument.furnace || {});
    // rawBinaryData lives at the instrument level, not inside furnace — copy it through
    if (instrument.rawBinaryData) {
      furnaceConfig.rawBinaryData = instrument.rawBinaryData;
    }

    // Determine channel names for oscilloscope based on synth type
    const isNativeDispatch = instrument.synthType === 'FurnaceGB';
    const channelNames: Record<string, string[]> = {
      FurnaceGB: ['PU1', 'PU2', 'WAV', 'NOI'],
      FurnaceNES: ['PU1', 'PU2', 'TRI', 'NOI', 'DPCM'],
      FurnacePSG: ['SQ1', 'SQ2', 'SQ3', 'NOI'],
      FurnaceAY: ['A', 'B', 'C'],
    };

    // Determine if this Furnace chip has a hardware UI
    const hasFurnaceHardware = isFurnaceInsEdType(instrument.synthType) ||
      isFurnaceFMType(instrument.synthType) ||
      isFurnacePSGType(instrument.synthType) ||
      isFurnaceWaveType(instrument.synthType) ||
      isFurnacePCMType(instrument.synthType);

    // Render the correct Furnace hardware UI based on chip category.
    // Dedicated hardware modules (FM/PSG/Wave/PCM) take priority over the generic
    // InsEdit WASM, which serves as a fallback for types without a dedicated UI.
    const renderFurnaceHardware = () => {
      if (isFurnaceFMType(instrument.synthType)) {
        return <Suspense fallback={<LoadingControls />}><FurnaceFMHardware config={furnaceConfig} onChange={handleFurnaceHardwareChange} /></Suspense>;
      }
      if (isFurnacePSGType(instrument.synthType)) {
        return (
          <>
            {instrument.synthType === 'FurnaceNES' && (
              <div className="px-3 py-1 text-[10px] font-mono text-accent-warning bg-dark-bgSecondary border-b border-dark-border">
                In-app playback only, not exported to a NES ROM: Sweep (Enabled, Period, Shift, Negate) and Envelope Mode. The NES export reads volume, arpeggio, duty and pitch macros; hardware envelope and length counter come from pattern effects 15xx and 16xx.
              </div>
            )}
            <Suspense fallback={<LoadingControls />}><FurnacePSGHardware config={furnaceConfig} onChange={handleFurnaceHardwareChange} synthType={instrument.synthType} /></Suspense>
          </>
        );
      }
      if (isFurnaceWaveType(instrument.synthType)) {
        return <Suspense fallback={<LoadingControls />}><FurnaceWaveHardware config={furnaceConfig} onChange={handleFurnaceHardwareChange} synthType={instrument.synthType} /></Suspense>;
      }
      if (isFurnacePCMType(instrument.synthType)) {
        return <Suspense fallback={<LoadingControls />}><FurnacePCMHardware config={furnaceConfig} onChange={handleFurnaceHardwareChange} instrument={instrument} /></Suspense>;
      }
      if (isFurnaceInsEdType(instrument.synthType)) {
        return <Suspense fallback={<LoadingControls />}><FurnaceInsEdHardware config={furnaceConfig} onChange={handleFurnaceHardwareChange} synthType={instrument.synthType} instrument={instrument} /></Suspense>;
      }
      return null;
    };

    return (
      <div className="synth-editor-container bg-dark-bg">
        {/* Use common header with visualization */}
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          customHeaderControls={
            <>
            <FurnaceLoadInstrumentButton synthType={instrument.synthType} instrumentId={instrument.id} />
            <FurnaceSaveInstrumentButtons instrumentId={instrument.id} />
            {hasFurnaceHardware ? (
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                }`}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="text-[10px] font-bold uppercase">
                  {uiMode === 'hardware' ? 'Hardware UI' : 'Simple UI'}
                </span>
              </Button>
            ) : null}
            </>
          }
        />

        {/* Channel Oscilloscope for native dispatch synths */}
        {isNativeDispatch && (
          <div className="px-4 pt-3">
            <VisualizerFrame variant="compact">
              <ChannelOscilloscope
                channelNames={channelNames[instrument.synthType] || []}
                height={160}
              />
            </VisualizerFrame>
          </div>
        )}

        {/* Furnace Controls — hardware or simple */}
        <div className="synth-editor-content synth-editor-content--no-columns overflow-y-auto p-4">
          {uiMode === 'hardware' && hasFurnaceHardware ? (
            <div className="space-y-4">
              {renderFurnaceHardware()}
              {/* Macro editor below the main hardware UI */}
              {furnaceConfig.macros && furnaceConfig.macros.length > 0 && (
                <Suspense fallback={<LoadingControls />}>
                  <FurnaceMacroHardware
                    config={furnaceConfig}
                    onChange={handleFurnaceHardwareChange}
                  />
                </Suspense>
              )}
            </div>
          ) : (
            <Suspense fallback={<LoadingControls />}>
              <FurnaceControls
                config={furnaceConfig}
                instrumentId={instrument.id}
                onChange={handleFurnaceChange}
              />
            </Suspense>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // BUZZMACHINE EDITOR
  // ============================================================================
  if (editorMode === 'buzzmachine') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        {/* Use common header with visualization */}
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
        />

        {/* Buzzmachine Controls */}
        <div className="synth-editor-content overflow-y-auto p-4">
          <Suspense fallback={<LoadingControls />}>
            <BuzzmachineControls
              config={instrument}
              onChange={handleChange}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // SAMPLE EDITOR (including DrumKit)
  // ============================================================================
  if (editorMode === 'sample') {
    // Special case: DrumKit instruments use the DrumKitEditor
    if (instrument.synthType === 'DrumKit') {
      return (
        <div className="synth-editor-container bg-dark-bg h-full">
          {/* Use common header but hide viz */}
          <EditorHeader
            instrument={instrument}
            onChange={handleChange}
            vizMode={vizMode}
            onVizModeChange={setVizMode}
            hideVisualization={true}
            showHelpButton={false}
          />

          {/* DrumKit Editor (full height) */}
          <div className="flex-1 overflow-hidden">
            <Suspense fallback={<LoadingControls />}>
              <DrumKitEditor
                instrument={instrument}
                onUpdate={handleChange}
              />
            </Suspense>
          </div>
        </div>
      );
    }

    // Regular sample editor for other sample-based instruments — with hardware UI toggle
    return (
      <div className="synth-editor-container bg-dark-bg">
        {/* Use common header but hide viz (sample editor has waveform) */}
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          hideVisualization={true}
          showHelpButton={false}
          customHeaderControls={
            <div className="flex items-center gap-2">
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                    : 'bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover border border-dark-borderLight'
                }`}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="text-[10px] font-bold uppercase tracking-tight">
                  {uiMode === 'hardware' ? 'HW' : 'SIMPLE'}
                </span>
              </Button>
            </div>
          }
        />

        {/* Sample Controls — hardware or simple */}
        <div className="synth-editor-content synth-editor-content--no-columns overflow-y-auto p-4">
          {uiMode === 'hardware' ? (
            /* Detect bit depth: use PT2 for 8-bit, FT2 for 16-bit/default */
            (instrument.metadata?.modPlayback?.usePeriodPlayback &&
             !instrument.metadata?.originalEnvelope &&
             !instrument.metadata?.panningEnvelope &&
             !instrument.metadata?.autoVibrato) ? (
              <Suspense fallback={<LoadingControls />}><PT2Hardware instrument={instrument} onChange={handleChange} /></Suspense>
            ) : (
              <Suspense fallback={<LoadingControls />}><FT2Hardware instrument={instrument} onChange={handleChange} /></Suspense>
            )
          ) : (
            <Suspense fallback={<LoadingControls />}>
              <SampleControls
                instrument={instrument}
                onChange={handleChange}
              />
            </Suspense>
          )}
          {instrument.metadata?.soundFactoryInstrument && (
            <Suspense fallback={<LoadingControls />}>
              <SoundFactoryControls instrument={instrument} onChange={handleChange} />
            </Suspense>
          )}
          {(instrument.parameters as Record<string, unknown> | undefined)?.sonixSampled !== undefined && (
            <Suspense fallback={<LoadingControls />}>
              <SonixSampledControls instrument={instrument} onChange={handleChange} />
            </Suspense>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // DUB SIREN EDITOR
  // ============================================================================
  if (editorMode === 'dubsiren') {
    const dubSirenConfig = deepMerge(DEFAULT_DUB_SIREN, instrument.dubSiren || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <DubSirenHeader {...headerProps} />
        <Suspense fallback={<LoadingControls />}>
          <DubSirenControls
            config={dubSirenConfig}
            instrumentId={instrument.id}
            onChange={handleDubSirenChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SOUNDMON II EDITOR
  // ============================================================================
  if (editorMode === 'soundmon') {
    const soundMonConfig = deepMerge(DEFAULT_SOUNDMON, instrument.soundMon || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <SoundMonControls
            config={soundMonConfig}
            onChange={handleSoundMonChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // MEDLEY EDITOR (instrument record in the module bytes; edits reach nuade's medley player)
  // ============================================================================
  if (editorMode === 'medley') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <MedleyControls instrument={instrument} />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SIDMON II EDITOR
  // ============================================================================
  if (editorMode === 'sidmon') {
    const sidMonConfig = deepMerge(DEFAULT_SIDMON, instrument.sidMon || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <SidMonControls
            config={sidMonConfig}
            onChange={handleSidMonChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // RON KLAREN EDITOR
  // ============================================================================
  if (editorMode === 'ronklaren') {
    const ronKlarenConfig = deepMerge(DEFAULT_RONKLAREN, instrument.ronKlaren || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <RonKlarenControls
            config={ronKlarenConfig}
            onChange={handleRonKlarenChange}
            instrumentIndex={Math.max(0, instrument.id - 1)}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // DIGITAL MUGICIAN EDITOR
  // ============================================================================
  if (editorMode === 'digmug') {
    const digMugConfig = deepMerge(DEFAULT_DIGMUG, instrument.digMug || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <DigMugControls
            config={digMugConfig}
            onChange={handleDigMugChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // JAYTRAX EDITOR
  // ============================================================================
  if (editorMode === 'jxs') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <JxsControls instrumentId={instrument.id} />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SONIC ARRANGER EDITOR
  // ============================================================================
  if (editorMode === 'sonic-arranger') {
    const saConfig = deepMerge(DEFAULT_SONIC_ARRANGER, instrument.sonicArranger || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <SonicArrangerControls
            config={saConfig}
            onChange={handleSonicArrangerChange}
            uadeChipRam={instrument.uadeChipRam}
            instrumentId={instrument.id}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // INSTEREO! 2.0 EDITOR
  // ============================================================================
  if (editorMode === 'instereo2') {
    // IS10 reuses IS20 config shape, stored on inStereo1 key
    const isIS1 = instrument.synthType === 'InStereo1Synth' || instrument.synthType === 'InStereo1WasmSynth';
    const isConfig = isIS1
      ? deepMerge(DEFAULT_INSTEREO1, instrument.inStereo1 || {})
      : deepMerge(DEFAULT_INSTEREO2, instrument.inStereo2 || {});
    const configKey = isIS1 ? 'inStereo1' : 'inStereo2';
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <InStereo2Controls
            config={isConfig}
            onChange={(updates) => {
              const current = (instrument as unknown as Record<string, unknown>)[configKey] as Record<string, unknown> || (configKey === 'inStereo1' ? DEFAULT_INSTEREO1 : DEFAULT_INSTEREO2);
              handleChange({ [configKey]: { ...current, ...updates } });
            }}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // FUTURE COMPOSER EDITOR
  // ============================================================================
  if (editorMode === 'fc') {
    const fcConfig = deepMerge(DEFAULT_FC, instrument.fc || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <FCControls
            config={fcConfig}
            onChange={handleFCChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // DELTA MUSIC 1.0 EDITOR
  // ============================================================================
  if (editorMode === 'deltamusic1') {
    const dm1Config = deepMerge(DEFAULT_DELTAMUSIC1, instrument.deltaMusic1 || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <DeltaMusic1Controls
            config={dm1Config}
            onChange={handleDeltaMusic1Change}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // DELTA MUSIC 2.0 EDITOR
  // ============================================================================
  if (editorMode === 'deltamusic2') {
    const dm2Config = deepMerge(DEFAULT_DELTAMUSIC2, instrument.deltaMusic2 || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <DeltaMusic2Controls
            config={dm2Config}
            onChange={handleDeltaMusic2Change}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // FUTURE PLAYER EDITOR
  // ============================================================================
  if (editorMode === 'futureplayer') {
    const fpConfig = deepMerge(DEFAULT_FUTUREPLAYER, instrument.futurePlayer || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <FuturePlayerControls
            config={fpConfig}
            onChange={handleFuturePlayerChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // FRED EDITOR
  // ============================================================================
  if (editorMode === 'fred') {
    const fredConfig = deepMerge(DEFAULT_FRED, instrument.fred || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <FredControls
            config={fredConfig}
            onChange={handleFredChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // TFMX EDITOR
  // ============================================================================
  if (editorMode === 'tfmx') {
    const tfmxConfig = instrument.tfmx || DEFAULT_TFMX;
    // Huelsbeck mdat-format instruments carry tfmxMacroIndex in metadata.
    // For these we show the full 42-command macro editor instead of the legacy
    // VolMod/SndMod viewer used by the Hippel TFMX-7V format.
    const macroIdx = (instrument.metadata as { tfmxMacroIndex?: number } | undefined)?.tfmxMacroIndex;
    const isHuelsbeckMacro = typeof macroIdx === 'number';
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          {isHuelsbeckMacro ? (
            <TFMXMacroEditor height={520} initialMacroIndex={macroIdx} />
          ) : (
            <TFMXControls
              config={tfmxConfig}
              onChange={(cfg) => handleChange({ tfmx: cfg })}
              uadeChipRam={instrument.uadeChipRam}
            />
          )}
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // OCTAMED SYNTH EDITOR
  // ============================================================================
  if (editorMode === 'octamed') {
    const octaMEDConfig = { ...DEFAULT_OCTAMED, ...(instrument.octamed || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <OctaMEDControls
            config={octaMEDConfig}
            onChange={handleOctaMEDChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SIDMON 1.0 EDITOR
  // ============================================================================
  if (editorMode === 'sidmon1') {
    const sidMon1Config = { ...DEFAULT_SIDMON1, ...(instrument.sidmon1 || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <SidMon1Controls
            config={sidMon1Config}
            onChange={handleSidMon1Change}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // HIPPEL COSO EDITOR
  // ============================================================================
  if (editorMode === 'hippelcoso') {
    const hippelCoSoConfig = { ...DEFAULT_HIPPEL_COSO, ...(instrument.hippelCoso || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <HippelCoSoControls
            config={hippelCoSoConfig}
            onChange={handleHippelCoSoChange}
            uadeChipRam={instrument.uadeChipRam}
            instrumentId={instrument.id}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // ROB HUBBARD EDITOR
  // ============================================================================
  if (editorMode === 'robhubbard') {
    const robHubbardConfig = { ...DEFAULT_ROB_HUBBARD, ...(instrument.robHubbard || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <RobHubbardControls
            config={robHubbardConfig}
            onChange={handleRobHubbardChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // STEVE TURNER EDITOR
  // ============================================================================
  if (editorMode === 'steveturner') {
    const steveTurnerConfig = { ...DEFAULT_STEVE_TURNER, ...(instrument.steveTurner || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <SteveTurnerControls
            config={steveTurnerConfig}
            onChange={handleSteveTurnerChange}
            instrumentIndex={instrument.id}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // DAVID WHITTAKER EDITOR
  // ============================================================================
  if (editorMode === 'davidwhittaker') {
    const davidWhittakerConfig = { ...DEFAULT_DAVID_WHITTAKER, ...(instrument.davidWhittaker || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <DavidWhittakerControls
            config={davidWhittakerConfig}
            onChange={handleDavidWhittakerChange}
            uadeChipRam={instrument.uadeChipRam}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SYMPHONIE PRO EDITOR
  // ============================================================================
  if (editorMode === 'symphonie') {
    const symphonieConfig = deepMerge(DEFAULT_SYMPHONIE, instrument.symphonie || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          {instrument.symphonie ? (
            <SymphonieControls
              config={symphonieConfig}
              instrumentIndex={instrument.id - 1}
              onChange={handleSymphonieChange}
            />
          ) : (
            <SymphonieTemplateSeed onSeed={handleSymphonieChange} />
          )}
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // OPL3 / ADLIB INSTRUMENT VIEWER
  // ============================================================================
  if (editorMode === 'opl3') {
    const opl3Config = deepMerge(DEFAULT_OPL3, instrument.opl3 || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <OPL3Controls config={opl3Config} />
        </Suspense>
        {/* Operator knobs with the envelope, spectrum and LFO curves and their live voice markers */}
        <OPL3LayoutPanel instrument={instrument} onChange={(updates) => handleChange(updates as Partial<InstrumentConfig>)} />
      </div>
    );
  }

  // ============================================================================
  // MUSICLINE EDITOR WAVEFORM SYNTH EDITOR
  // ============================================================================
  if (editorMode === 'musicline') {
    const mlDisplayType = instrument.metadata?.displayType ?? 'MusicLine Synth';
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          customHeader={
            <div className="synth-editor-header px-4 py-3 bg-dark-bgSecondary border-b border-dark-border">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-dark-bgTertiary">
                  <Music size={20} className="text-accent-primary" />
                </div>
                <div>
                  <h2 className="text-base font-bold tracking-wide text-accent-primary">MusicLine Editor</h2>
                  <p className="text-[10px] uppercase tracking-widest text-text-muted">{mlDisplayType} · Single-cycle waveform</p>
                </div>
              </div>
            </div>
          }
        />
        <Suspense fallback={<LoadingControls />}>
          <MusicLineControls instrument={instrument} onChange={handleChange} />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SAWTEETH EDITOR
  // ============================================================================
  if (editorMode === 'sawteeth') {
    const stConfig = deepMerge(DEFAULT_SAWTEETH, instrument.sawteeth || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <SawteethControls
            config={stConfig}
            onChange={handleSawteethChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // FMPLAYER EDITOR (PC-98 YM2608 OPNA)
  // ============================================================================
  if (editorMode === 'fmplayer') {
    const fmpConfig = deepMerge(DEFAULT_FMPLAYER, instrument.fmplayer || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <FmplayerControls
            config={fmpConfig}
            onChange={handleFmplayerChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // EUPMINI EDITOR (FM Towns Euphony)
  // ============================================================================
  if (editorMode === 'eupmini') {
    const eupConfig = deepMerge(DEFAULT_FMPLAYER, instrument.eupmini || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <EupminiControls
            config={eupConfig}
            onChange={handleEupminiChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // GENERIC WASM PARAM EDITOR (Phase 2 formats: ActivisionPro, FC, Actionamics, etc.)
  // ============================================================================
  if (editorMode === 'wasm-param') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        {/* The container clips (overflow hidden); the body scrolls; no-columns so the tall editor is not split into CSS columns */}
        <div className="synth-editor-content synth-editor-content--no-columns overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            {instrument.synthType === 'ProTrekkrSynth' ? (
              <ProTrekkrControls instrument={instrument} onChange={handleChange} />
            ) : (
              <WasmParamEditorWrapper
                synthType={instrument.synthType}
                instrument={instrument}
                onChange={handleChange}
              />
            )}
          </Suspense>
          {instrument.metadata?.soundFactoryInstrument && (
            <Suspense fallback={<LoadingControls />}>
              <SoundFactoryControls instrument={instrument} onChange={handleChange} />
            </Suspense>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // KLYSTRACK INSTRUMENT EDITOR (every MusInstrument field; instrument id N is klystrack instrument N - 1)
  // ============================================================================
  if (editorMode === 'klystrack') {
    // A name edit goes through renameKlysInstrument (native model, engine and the instrument list entry); the rest is the usual change.
    const handleKlysHeaderChange = (updates: Partial<InstrumentConfig>) => {
      const { name, klysPresetId, ...rest } = updates;
      // The preset select hands back the preset's id: the whole instrument (its name included) is written, nothing else.
      const preset = klysPresetId ? klysPresetById(klysPresetId) : undefined;
      if (preset) { applyKlysPreset(klysInstrumentIndex(instrument.id), preset); return; }
      if (name !== undefined) renameKlysInstrument(klysInstrumentIndex(instrument.id), name);
      if (Object.keys(rest).length > 0) handleChange(rest);
    };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleKlysHeaderChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
        />
        <Suspense fallback={<LoadingControls />}>
          <KlysControls instrument={instrument} />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // CINTER4 INSTRUMENT EDITOR
  // ============================================================================
  if (editorMode === 'cinter4') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />
        <Suspense fallback={<LoadingControls />}>
          <Cinter4Controls instrument={instrument} />
        </Suspense>
      </div>
    );
  }

  if (editorMode === 'sonix') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
        />
        <Suspense fallback={<LoadingControls />}>
          <SonixControls instrument={instrument} />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // WASM INFO EDITOR (Phase 3/4: playback-only formats)
  // ============================================================================
  if (editorMode === 'wasm-info') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <WasmInfoEditor
            synthType={instrument.synthType}
            instrumentName={instrument.name}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // PRETRACKER EDITOR
  // ============================================================================
  if (editorMode === 'pretracker') {
    const prtConfig = deepMerge(DEFAULT_PRETRACKER, instrument.pretracker || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <PreTrackerControls
            config={prtConfig}
            instrumentId={instrument.id}
            onChange={handlePreTrackerChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // HIVELY TRACKER EDITOR
  // ============================================================================
  if (editorMode === 'hively') {
    const hivelyConfig = deepMerge(DEFAULT_HIVELY, instrument.hively || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          customHeaderControls={
            <div className="flex items-center gap-2">
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                    : 'bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover border border-dark-borderLight'
                }`}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="text-[10px] font-bold uppercase tracking-tight">
                  {uiMode === 'hardware' ? 'HW' : 'SIMPLE'}
                </span>
              </Button>
            </div>
          }
        />
        {uiMode === 'hardware' ? (
          <Suspense fallback={<LoadingControls />}>
            <HivelyHardware
              config={hivelyConfig}
              onChange={handleHivelyHardwareChange}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<LoadingControls />}>
            <HivelyControls
              config={hivelyConfig}
              instrumentId={instrument.id}
              onChange={handleHivelyChange}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // ============================================================================
  // HIPPEL ST EDITOR (volume + sound sequence in the playback image; CoSo layout)
  // ============================================================================
  if (editorMode === 'hippelst') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <HippelStControls instrument={instrument} onChange={handleChange} />
        </Suspense>
      </div>
    );
  }

  // GTULTRA (GoatTracker Ultra / C64 SID) EDITOR
  // ============================================================================
  if (editorMode === 'gtultra') {
    const gtConfig = deepMerge(DEFAULT_GTULTRA, instrument.gtUltra || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          customHeaderControls={
            <Button variant="default" size="sm"
              onClick={() => setSidViewMode(m => m === 'original' ? 'unified' : 'original')}
              aria-pressed={sidViewMode === 'unified'} data-ui="button"
              className={`px-2 py-0.5 text-[9px] rounded border transition-colors ${sidViewMode === 'unified' ? 'text-accent-success border-accent-success bg-accent-success/10' : 'text-text-muted border-dark-border'}`}
            >SID</Button>
          }
        />
        <Suspense fallback={<LoadingControls />}>
          {sidViewMode === 'unified' ? (
            <GTUltraUnifiedControls config={gtConfig} onChange={handleGTUltraChange} />
          ) : (
            <GTUltraControls
              config={gtConfig}
              instrumentId={instrument.id}
              onChange={handleGTUltraChange}
            />
          )}
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // JAMCRACKER EDITOR
  // ============================================================================
  if (editorMode === 'jamcracker') {
    const jcConfig = deepMerge(DEFAULT_JAMCRACKER, instrument.jamCracker || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <JamCrackerControls
            config={jcConfig}
            onChange={handleJamCrackerChange}
            instrumentId={instrument.id}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SID FACTORY II EDITOR
  // ============================================================================
  if (editorMode === 'sidfactory2') {
    const sf2Config = { ...DEFAULT_SF2, ...(instrument.sf2 || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <SF2Controls
            config={sf2Config}
            onChange={handleSF2Change}
            instrumentId={instrument.id}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // SUPERCOLLIDER EDITOR
  // ============================================================================
  if (editorMode === 'supercollider') {
    const scConfig = instrument.superCollider ?? DEFAULT_SUPERCOLLIDER;
    return (
      <div className="synth-editor-container bg-dark-bg" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <div className="flex-1 min-h-0 overflow-hidden p-2">
          <Suspense fallback={<LoadingControls />}>
            <SuperColliderEditor
              config={scConfig}
              onChange={(sc) => handleChange({ superCollider: sc })}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // WOBBLE BASS EDITOR
  // ============================================================================
  if (editorMode === 'wobblebass') {
    const wbConfig = instrument.wobbleBass ?? DEFAULT_WOBBLE_BASS;
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <div className="flex-1 min-h-0 overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <WobbleBassControls
              config={wbConfig}
              onChange={(wb) => handleChange({ wobbleBass: wb })}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // STARTREKKER AM EDITOR
  // ============================================================================
  if (editorMode === 'startrekker-am') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <div className="flex-1 min-h-0 overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <StartrekkerAMControls
              config={{ ...DEFAULT_STARTREKKER_AM, ...instrument.startrekkerAM }}
              instrumentId={instrument.id}
              onChange={(am) => handleChange({ startrekkerAM: am })}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // SPACE LASER EDITOR
  // ============================================================================
  if (editorMode === 'spacelaser') {
    const spaceLaserConfig = deepMerge(DEFAULT_SPACE_LASER, instrument.spaceLaser || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <SpaceLaserHeader {...headerProps} />
        <Suspense fallback={<LoadingControls />}>
          <SpaceLaserControls
            config={spaceLaserConfig}
            onChange={handleSpaceLaserChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // GRANULAR SYNTH EDITOR
  // ============================================================================
  if (editorMode === 'granular') {
    const granularConfig = deepMerge(DEFAULT_GRANULAR, instrument.granular || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          hideVisualization={true}
          showHelpButton={false}
        />
        <Suspense fallback={<LoadingControls />}>
          <GranularControls
            config={granularConfig}
            onChange={handleGranularChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // V2 SYNTH EDITOR
  // ============================================================================
  if (editorMode === 'v2') {
    if (instrument.v2Speech || instrument.synthType === 'V2Speech') {
      const accentColor = 'var(--color-accent)';
      const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

      const handleDisableSpeech = () => {
        handleChange({ v2Speech: undefined });
      };

      return (
        <div className="synth-editor-container bg-dark-bg">
          <EditorHeader
            instrument={instrument}
            onChange={handleChange}
            vizMode={vizMode}
            onVizModeChange={setVizMode}
            onBake={handleBake}
            onBakePro={handleBakePro}
            onUnbake={handleUnbake}
            isBaked={isBaked}
            isBaking={isBaking}
            customHeader={
              <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-gradient-to-br from-accent-warning to-accent-warning shadow-lg">
                      <Mic size={24} className="text-text-primary" />
                    </div>
                    <div>
                      <h2 className="text-xl font-black tracking-tight" style={{ color: accentColor }}>V2 SPEECH</h2>
                      <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Lisa Engine / Ronan</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Mode Toggle: Switch to Synth */}
                    <Button variant="default" size="sm"
                      onClick={handleDisableSpeech}
                      className="h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 bg-dark-bgTertiary text-text-muted hover:text-accent-warning hover:bg-accent-warning/10 border border-dark-borderLight"
                      title="Switch to Synth Mode"
                    >
                      <Music size={14} />
                      <span className="text-[10px] font-bold uppercase">Synth</span>
                    </Button>

                    <Button variant="default" size="sm"
                      onClick={() => handleChange({ isLive: !instrument.isLive })}
                      className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                        instrument.isLive
                          ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                          : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                      }`}
                    >
                      <Radio size={14} />
                      <span className="text-[10px] font-bold uppercase">LIVE</span>
                    </Button>

                    <PresetDropdown
                      synthType={instrument.synthType}
                      currentPresetName={instrument.name}
                      onChange={handleChange}
                    />
                  </div>
                </div>
              </div>
            }
          />
          <Suspense fallback={<LoadingControls />}>
            <V2SpeechControls
              config={deepMerge(DEFAULT_V2_SPEECH, instrument.v2Speech || {})}
              onChange={(updates) => handleChange({ v2Speech: { ...instrument.v2Speech!, ...updates } })}
            />
          </Suspense>
        </div>
      );
    }

    return (
      <div className="synth-editor-container bg-dark-bg">
        <V2Header {...headerProps} />
        <div className="flex justify-end px-3 pt-2">
          <HardwareUIToggle uiMode={uiMode} setUIMode={setUIMode} />
        </div>
        {uiMode === 'hardware' ? (
          <div className="synth-editor-content overflow-y-auto p-3">
            <ConfigHardwareUI
              synthType={instrument.synthType}
              config={deepMerge(DEFAULT_V2, instrument.v2 || {})}
              onConfigChange={(next) => handleV2Change(next as Partial<typeof DEFAULT_V2>)}
              instrumentId={instrument.id}
            />
          </div>
        ) : (
          <Suspense fallback={<LoadingControls />}>
            <V2Controls
              config={deepMerge(DEFAULT_V2, instrument.v2 || {})}
              onChange={handleV2Change}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // ============================================================================
  // SAM SPEECH EDITOR
  // ============================================================================
  if (editorMode === 'narrator') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />
        <Suspense fallback={<LoadingControls />}>
          <NarratorControls
            config={{ ...DEFAULT_NARRATOR, ...instrument.narrator }}
            onChange={(updates) => handleChange({ narrator: { ...DEFAULT_NARRATOR, ...instrument.narrator, ...updates } })}
          />
        </Suspense>
      </div>
    );
  }

  if (editorMode === 'sam') {
    const accentColor = 'var(--color-accent)';
    const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    const samConfig = deepMerge(DEFAULT_SAM, instrument.sam || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-warning to-accent-warning shadow-lg text-text-primary">
                    <MessageSquare size={24} />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: accentColor }}>SAM</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Software Automatic Mouth</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <Suspense fallback={<LoadingControls />}>
          <SAMControls
            config={samConfig}
            onChange={(updates) => handleChange({ sam: { ...instrument.sam!, ...updates } })}
          />
        </Suspense>
      </div>
    );
  }
  // ============================================================================
  // PINK TROMBONE VOCAL TRACT EDITOR
  // ============================================================================
  if (editorMode === 'pinktrombone') {
    const accentColor = 'var(--color-accent)';
    const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    const ptConfig = deepMerge(DEFAULT_PINK_TROMBONE, instrument.pinkTrombone || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-secondary to-accent-secondary shadow-lg text-text-primary">
                    <Mic size={24} />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: accentColor }}>Pink Trombone</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Vocal Tract Synthesizer</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <Suspense fallback={<LoadingControls />}>
          <PinkTromboneControls
            config={ptConfig}
            onChange={(updates) => handleChange({ pinkTrombone: { ...instrument.pinkTrombone!, ...updates } })}
          />
        </Suspense>
      </div>
    );
  }
  // ============================================================================
  // DECTALK SPEECH SYNTHESIZER EDITOR
  // ============================================================================
  if (editorMode === 'dectalk') {
    const accentColor = 'var(--color-accent)';
    const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    const dtConfig = deepMerge(DEFAULT_DECTALK, instrument.dectalk || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-success to-accent-success shadow-lg text-text-primary">
                    <MessageSquare size={24} />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: accentColor }}>DECtalk</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Formant Speech Synthesizer</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <Suspense fallback={<LoadingControls />}>
          <DECtalkControls
            config={dtConfig}
            instrumentId={instrument.id}
            onChange={(updates) => handleChange({ dectalk: { ...instrument.dectalk!, ...updates } })}
          />
        </Suspense>
      </div>
    );
  }
  if (editorMode === 'rebirth808' || editorMode === 'rebirth909') {
    const is808 = editorMode === 'rebirth808';
    const rebirthDrumConfig808 = deepMerge(DEFAULT_REBIRTH808, instrument.rebirth808 || {});
    const rebirthDrumConfig909 = deepMerge(DEFAULT_REBIRTH909, instrument.rebirth909 || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          {is808
            ? <ReBirth808Controls config={rebirthDrumConfig808} onChange={handleReBirth808Change} />
            : <ReBirth909Controls config={rebirthDrumConfig909} onChange={handleReBirth909Change} />}
        </Suspense>
      </div>
    );
  }
  if (editorMode === 'rebirth303') {
    const rebirth303Config = deepMerge(DEFAULT_REBIRTH303, instrument.rebirth303 || {});
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <ReBirth303Controls config={rebirth303Config} onChange={handleReBirth303Change} />
        </Suspense>
      </div>
    );
  }
  if (editorMode === 'synare') {
    const synareConfig = deepMerge(DEFAULT_SYNARE, instrument.synare || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <SynareHeader {...headerProps} />
        <Suspense fallback={<LoadingControls />}>
          <SynareControls
            config={synareConfig}
            instrumentId={instrument.id}
            onChange={handleSynareChange}
          />
        </Suspense>
      </div>
    );
  }
  if (editorMode === 'geonkick') {
    const geonkickConfig = instrument.geonkick ?? {};
    return (
      <div className="synth-editor-container bg-dark-bg">
        <Suspense fallback={<LoadingControls />}>
          <GeonkickControls
            config={geonkickConfig}
            onChange={(updates) =>
              handleChange({ geonkick: { ...geonkickConfig, ...updates } })
            }
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // MAME CHIP SYNTH EDITOR (data-driven controls)
  // ============================================================================
  if (editorMode === 'mamechip') {
    // Get chip capabilities for this synth type
    const chipName = instrument.synthType.replace('MAME', '');
    const chipCaps = getChipCapabilities(chipName);
    const chipDef = getChipSynthDef(instrument.synthType);

    // Get/initialize macro data from instrument config
    const macros: MacroData[] = (instrument.parameters?.macros as MacroData[]) || [];

    const handleMacrosChange = (newMacros: MacroData[]) => {
      handleChange({
        parameters: {
          ...instrument.parameters,
          macros: newMacros,
        },
      });
    };

    // Get/initialize wavetable data from instrument config
    const wavetables = (instrument.parameters?.wavetables as WavetableData[]) || [];

    const handleWavetablesChange = (newWavetables: WavetableData[]) => {
      handleChange({
        parameters: {
          ...instrument.parameters,
          wavetables: newWavetables,
        },
      });
    };

    // Check if hardware UI is available for this synth type
    const hasHardware = hasHardwareUI(instrument.synthType);

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          // The MAME synths render their own scope (MAMEOscilloscope) or a hardware UI.
          // The shared header analyser reads zero for this engine, so its row is dead pixels.
          hideVisualization={true}
          customHeaderControls={
            hasHardware ? (
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                }`}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="text-[10px] font-bold uppercase">
                  {uiMode === 'hardware' ? 'Hardware UI' : 'Simple UI'}
                </span>
              </Button>
            ) : undefined
          }
        />
        <div className="synth-editor-content overflow-y-auto p-4 space-y-4">
          {uiMode === 'hardware' && hasHardware ? (
            /* Hardware UI Mode */
            <HardwareUIWrapper
              synthType={instrument.synthType}
              parameters={(instrument.parameters || {}) as Record<string, number>}
              onParamChange={handleChipParamChange}
              onTextParamChange={handleChipTextChange}
            />
          ) : (
            /* Simple Controls Mode */
            <>
              {/* Oscilloscope */}
              <Suspense fallback={<LoadingControls />}>
                <MAMEOscilloscope
                  instrumentId={instrument.id}
                  height={100}
                  color={chipDef?.color}
                />
              </Suspense>

              {/* CZ-101: factory and imported SysEx patches, in this view as well as the Hardware UI */}
              {instrument.synthType === 'CZ101' && (
                <CZ101PatchBrowser
                  parameters={(instrument.parameters || {}) as Record<string, number>}
                  onParamChange={handleChipParamChange}
                  onTextParamChange={handleChipTextChange}
                />
              )}

              {/* Chip Parameters — CMI gets dedicated editor, others get generic */}
              <Suspense fallback={<LoadingControls />}>
                {instrument.synthType === 'MAMECMI' ? (
                  <CMIControls
                    synthType={instrument.synthType}
                    parameters={(instrument.parameters || {}) as Record<string, number | string>}
                    instrumentId={instrument.id}
                    onParamChange={handleChipParamChange}
                    onTextChange={handleChipTextChange}
                    onLoadPreset={handleChipPresetLoad}
                  />
                ) : (
                  <ChipSynthControls
                    synthType={instrument.synthType}
                    parameters={(instrument.parameters || {}) as Record<string, number | string>}
                    instrumentId={instrument.id}
                    onParamChange={handleChipParamChange}
                    onTextChange={handleChipTextChange}
                    onLoadPreset={handleChipPresetLoad}
                    onRomUpload={handleChipRomUpload}
                    onSpeak={handleChipSpeak}
                  />
                )}
              </Suspense>

              {/* Macro Editor */}
              <Suspense fallback={<LoadingControls />}>
                <MAMEMacroEditor
                  instrumentId={instrument.id}
                  macros={macros}
                  onChange={handleMacrosChange}
                  chipCapabilities={{
                    hasWavetable: chipCaps.hasWavetable,
                    hasFM: chipCaps.hasFM,
                    hasNoise: chipCaps.hasNoise,
                    hasPanning: chipCaps.hasPanning,
                  }}
                />
              </Suspense>

              {/* Wavetable Editor (for chips that support it) */}
              {chipCaps.hasWavetable && (
                <div className="rounded-lg overflow-hidden border border-dark-border">
                  <div className="px-3 py-2 bg-dark-bgSecondary border-b border-dark-border">
                    <span className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                      Wavetables
                    </span>
                  </div>
                  <div className="p-2">
                    <WavetableListEditor
                      wavetables={wavetables.length > 0 ? wavetables : [{ id: 0, data: new Array(32).fill(15), len: 32, max: 31 }]}
                      onChange={handleWavetablesChange}
                      maxWavetables={16}
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MAME SYNTH EDITOR
  // ============================================================================
  if (editorMode === 'mame') {
    const defaultMame = instrument.synthType === 'MAMEDOC' ? DEFAULT_MAME_DOC : DEFAULT_MAME_VFX;
    const mameConfig = deepMerge(defaultMame, instrument.mame || {});

    const mameHandle = getToneEngine().getMAMESynthHandle(instrument.id);

    return (
      <div className="synth-editor-container bg-dark-bg">
        {/* Use common header with visualization */}
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          customHeaderControls={hasHardwareUI(instrument.synthType)
            ? <HardwareUIToggle uiMode={uiMode} setUIMode={setUIMode} />
            : undefined}
        />

        {uiMode === 'hardware' && hasHardwareUI(instrument.synthType) ? (
          <div className="synth-editor-content overflow-y-auto p-4 space-y-3">
            {/* The ROM status stays visible: the drawn panel does not show it. */}
            <span className={`inline-block px-2 py-0.5 rounded text-[9px] ${mameConfig.romsLoaded
              ? 'bg-accent-success/20 text-accent-success'
              : 'bg-accent-error/20 text-accent-error'}`}>
              {mameConfig.romsLoaded ? 'ROMS READY' : 'ROMS MISSING'}
            </span>
            <HardwareUIWrapper
              synthType={instrument.synthType}
              parameters={(instrument.parameters || {}) as Record<string, number>}
              onParamChange={(key, value) => {
                handleChange({ parameters: { ...instrument.parameters, [key]: value } });
                getToneEngine().updateMAMEChipParam(instrument.id, key, value);
              }}
              instrumentId={instrument.id}
            />
          </div>
        ) : (
        <div className="synth-editor-content overflow-y-auto p-4">
          <Suspense fallback={<LoadingControls />}>
            <MAMEControls
              config={mameConfig}
              handle={mameHandle}
              onChange={handleMAMEChange}
            />
          </Suspense>
        </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // MDA ePIANO EDITOR (Fender Rhodes)
  // ============================================================================
  if (editorMode === 'mdaEPiano' /* MdaEPiano now uses 'layout' mode */) {
    const epianoConfig = { ...DEFAULT_MDA_EPIANO, ...(instrument.mdaEPiano || {}) };

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />

        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <MdaEPianoControls
              config={epianoConfig}
              onChange={handleMdaEPianoChange}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MDA JX-10 EDITOR (Roland-inspired poly synth)
  // ============================================================================
  if (editorMode === 'mdaJX10' /* MdaJX10 now uses 'layout' mode */) {
    const jx10Config = { ...DEFAULT_MDA_JX10, ...(instrument.mdaJX10 || {}) };

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />

        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <MdaJX10Controls
              config={jx10Config}
              onChange={handleMdaJX10Change}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // DX7 EDITOR (Yamaha DX7 FM synth — patch browser + voice selector)
  // ============================================================================
  if (editorMode === 'dexed' || instrument.synthType === 'DX7') {
    const dexedAccentColor = '#d4a017';
    const dexedHeaderBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';
    const hasHardware = hasHardwareUI(instrument.synthType);

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeaderControls={
            hasHardware ? (
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                }`}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="text-[10px] font-bold uppercase">
                  {uiMode === 'hardware' ? 'Hardware UI' : 'Simple UI'}
                </span>
              </Button>
            ) : undefined
          }
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${dexedHeaderBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-warning to-accent-warning/30 shadow-lg">
                    <Music size={24} className="text-text-primary" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: dexedAccentColor }}>YAMAHA DX7</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-accent-warning/80'}`}>6-Operator FM Synthesis</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {hasHardware && (
                    <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                      onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                      className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                        uiMode === 'hardware'
                          ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                          : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                      }`}
                      title={uiMode === 'hardware' ? 'Switch to Patch Browser' : 'Switch to Hardware UI'}
                    >
                      {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                      <span className="text-[10px] font-bold uppercase">{uiMode === 'hardware' ? 'Simple' : 'Hardware'}</span>
                    </Button>
                  )}

                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        {uiMode === 'hardware' && hasHardware ? (
          <div className="synth-editor-content overflow-y-auto">
            <HardwareUIWrapper
              synthType={instrument.synthType}
              parameters={(instrument.parameters || {}) as Record<string, number>}
              instrumentId={instrument.id}
              onParamChange={(key, value) => {
                handleChange({
                  parameters: {
                    ...instrument.parameters,
                    [key]: value,
                  },
                });
              }}
            />
          </div>
        ) : (
          /* Tabs Voice / Operators / Modulation / Library: every VCED parameter, the curves, the searchable library; it scrolls itself */
          <DX7LayoutPanel instrument={instrument} onChange={(updates) => handleChange(updates as Partial<InstrumentConfig>)} />
        )}
      </div>
    );
  }

  // ============================================================================
  // MDA DX10 EDITOR (2-operator FM synth)
  // ============================================================================
  if (editorMode === 'mdaDX10' /* MdaDX10 now uses 'layout' mode */) {
    const dx10Config = { ...DEFAULT_MDA_DX10, ...(instrument.mdaDX10 || {}) };

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />

        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <MdaDX10Controls
              config={dx10Config}
              onChange={handleMdaDX10Change}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // The open-firmware synths (DUB-1, Chordism, Braids, AMB-1) and Monk have the VIBE FM player's views: Editor is their
  // knob panel, Full / Rack / Display draw the hardware panel. One View select for all of them (vibeView.tsx).
  const hardwareToggle = <VibeViewSelect synthType={instrument.synthType} />;
  const vibeHardware = vibeView !== 'editor';

  // ============================================================================
  // DUB-1 (dub techno machine)
  // ============================================================================
  if (editorMode === 'fm1amb') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <Fm1AmbControls
                config={{ ...DEFAULT_FM1AMB, ...(instrument.fm1amb || {}) }}
                instrumentId={instrument.id}
                onChange={handleFm1AmbChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  if (editorMode === 'fm1dub') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        {/* the hardware panel takes the whole area: no two-column flow, which would give it half the width */}
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <Fm1DubControls
                config={{ ...DEFAULT_FM1DUB, ...(instrument.fm1dub || {}) }}
                onChange={handleFm1DubChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  if (editorMode === 'kwasub') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <KWasubControls
                config={{ ...DEFAULT_KWASUB, ...(instrument.kwasub || {}) }}
                onChange={handleKWasubChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  if (editorMode === 'dubplate') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <DubplateControls
              config={{ ...DEFAULT_DUBPLATE, ...(instrument.dubplate || {}) }}
              onChange={handleDubplateChange}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  if (editorMode === 'loafbreaker') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <LoafBreakerControls
              config={{ ...DEFAULT_LOAFBREAKER, ...(instrument.loafbreaker || {}) }}
              onChange={handleLoafBreakerChange}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // CHORDISM (chord synth)
  // ============================================================================
  if (editorMode === 'chordism') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        {/* the hardware panel takes the whole area: no two-column flow, which would give it half the width */}
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <ChordismControls
                config={{ ...DEFAULT_CHORDISM, ...(instrument.chordism || {}) }}
                onChange={handleChordismChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MONK (vocal synth)
  // ============================================================================
  if (editorMode === 'monk') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <MonkControls config={{ ...DEFAULT_MONK, ...(instrument.monk || {}) }} onChange={handleMonkChange} />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // BRAIDS (macro oscillator)
  // ============================================================================
  if (editorMode === 'braids') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <BraidsControls
                config={{ ...DEFAULT_BRAIDS, ...(instrument.braids || {}) }}
                onChange={handleBraidsChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // PLAITS (macro oscillator 2): opens on its own faceplate, the knob view is the alternative
  // ============================================================================
  if (editorMode === 'plaits') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <PlaitsControls
                config={{ ...DEFAULT_PLAITS, ...(instrument.plaits || {}) }}
                onChange={handlePlaitsChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // ELEMENTS (modal voice): opens on its own faceplate, the knob view is the alternative
  // ============================================================================
  if (editorMode === 'elements') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <ElementsControls
                config={{ ...DEFAULT_ELEMENTS, ...(instrument.elements || {}) }}
                onChange={handleElementsChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // RINGS (resonator): opens on its own faceplate, the knob view is the alternative
  // ============================================================================
  if (editorMode === 'rings') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <RingsControls
                config={{ ...DEFAULT_RINGS, ...(instrument.rings || {}) }}
                onChange={handleRingsChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // VIBE FM firmware host
  // ============================================================================
  if (editorMode === 'vibeHost') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <VibeHostControls
                config={{ ...DEFAULT_VIBE_HOST, ...(instrument.vibeHost || {}) }}
                onChange={handleVibeHostChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // LACE (modal resonator)
  // ============================================================================
  if (editorMode === 'lace') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <LaceControls
                config={{ ...DEFAULT_LACE, ...(instrument.lace || {}) }}
                onChange={handleLaceChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // TULLE (grain synth)
  // ============================================================================
  if (editorMode === 'tulle') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <TulleControls
                config={{ ...DEFAULT_TULLE, ...(instrument.tulle || {}) }}
                onChange={handleTulleChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // BASS303 (acid voice)
  // ============================================================================
  if (editorMode === 'bass303') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <Bass303Controls
                config={{ ...DEFAULT_BASS303, ...(instrument.bass303 || {}) }}
                onChange={handleBass303Change}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }
  if (editorMode === 'dfdAcid') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <DfdAcidControls
                config={{ ...DEFAULT_DFD_ACID, ...(instrument.dfdAcid || {}) }}
                onChange={handleDfdAcidChange}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  if (editorMode === 'atek303') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <Atek303Controls
                config={{ ...DEFAULT_ATEK303, ...(instrument.atek303 || {}) }}
                onChange={handleAtek303Change}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  if (editorMode === 'miniTone303') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          hideVisualization={vibePanelShown}
          customHeaderControls={hardwareToggle}
        />
        <div className={`synth-editor-content overflow-y-auto${vibeHardware ? ' synth-editor-content--no-columns' : ''}`}>
          <Suspense fallback={<LoadingControls />}>
            <OpenFirmwareView instrument={instrument}>
              <MiniTone303Controls
                config={{ ...DEFAULT_MINITONE303, ...(instrument.miniTone303 || {}) }}
                onChange={handleMiniTone303Change}
              />
            </OpenFirmwareView>
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // TONE AM SYNTH (Tone.js Amplitude Modulation)
  // ============================================================================
  if (editorMode === 'toneAM') {
    const toneAMKnobColor = 'var(--color-accent-secondary)';
    const toneAMPanelBg = 'bg-dark-bgSecondary border-dark-border';
    const toneAMAccentText = 'text-accent-secondary';

    const toneAMDefaultEnv = { attack: 10, decay: 200, sustain: 50, release: 1000 };
    const toneAMEnv = {
      attack: instrument.envelope?.attack ?? toneAMDefaultEnv.attack,
      decay: instrument.envelope?.decay ?? toneAMDefaultEnv.decay,
      sustain: instrument.envelope?.sustain ?? toneAMDefaultEnv.sustain,
      release: instrument.envelope?.release ?? toneAMDefaultEnv.release,
    };
    const toneAMDefaultOsc = { type: 'sine' as const, detune: 0, octave: 0 };
    const toneAMOsc = { ...toneAMDefaultOsc, ...instrument.oscillator };
    const toneAMVolume = instrument.volume ?? 80;

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />
        <div className="synth-editor-content overflow-y-auto p-4 space-y-4">
          {/* Oscillator */}
          <div className={`p-4 rounded-xl border ${toneAMPanelBg}`}>
            <h3 className={`font-bold ${toneAMAccentText} mb-4 text-xs uppercase tracking-widest`}>OSCILLATOR</h3>
            <div className="flex items-center gap-3">
              <label className="text-xs text-text-muted uppercase tracking-wide">Waveform</label>
              <CustomSelect
                className="bg-dark-bg border border-dark-border rounded px-2 py-1 text-sm text-text-primary focus:outline-none focus:border-accent-highlight"
                value={toneAMOsc.type}
                onChange={(v) => handleChange({ oscillator: { ...toneAMOsc, type: v as 'sine' | 'square' | 'sawtooth' | 'triangle' } })}
                options={[
                  { value: 'sine', label: 'Sine' },
                  { value: 'square', label: 'Square' },
                  { value: 'sawtooth', label: 'Sawtooth' },
                  { value: 'triangle', label: 'Triangle' },
                ]}
              />
            </div>
          </div>

          {/* Envelope */}
          <div className={`p-4 rounded-xl border ${toneAMPanelBg}`}>
            <h3 className={`font-bold ${toneAMAccentText} mb-4 text-xs uppercase tracking-widest`}>ENVELOPE</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              <Knob
                value={toneAMEnv.attack} min={0} max={2000}
                onChange={(v) => handleChange({ envelope: { ...toneAMEnv, attack: v } })}
                label="Attack" color={toneAMKnobColor}
                formatValue={(v) => v < 1000 ? `${Math.round(v)}ms` : `${(v / 1000).toFixed(1)}s`}
              />
              <Knob
                value={toneAMEnv.decay} min={0} max={5000}
                onChange={(v) => handleChange({ envelope: { ...toneAMEnv, decay: v } })}
                label="Decay" color={toneAMKnobColor}
                formatValue={(v) => v < 1000 ? `${Math.round(v)}ms` : `${(v / 1000).toFixed(1)}s`}
              />
              <Knob
                value={toneAMEnv.sustain} min={0} max={100}
                onChange={(v) => handleChange({ envelope: { ...toneAMEnv, sustain: v } })}
                label="Sustain" color={toneAMKnobColor}
                formatValue={(v) => `${Math.round(v)}%`}
              />
              <Knob
                value={toneAMEnv.release} min={0} max={5000}
                onChange={(v) => handleChange({ envelope: { ...toneAMEnv, release: v } })}
                label="Release" color={toneAMKnobColor}
                formatValue={(v) => v < 1000 ? `${Math.round(v)}ms` : `${(v / 1000).toFixed(1)}s`}
              />
            </div>
          </div>

          {/* Volume */}
          <div className={`p-4 rounded-xl border ${toneAMPanelBg}`}>
            <h3 className={`font-bold ${toneAMAccentText} mb-4 text-xs uppercase tracking-widest`}>OUTPUT</h3>
            <div className="flex justify-center">
              <Knob
                value={toneAMVolume} min={0} max={100}
                onChange={(v) => handleChange({ volume: v })}
                label="Volume" color={toneAMKnobColor}
                formatValue={(v) => `${Math.round(v)}%`}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // RAFFO SYNTH EDITOR (Minimoog clone)
  // ============================================================================
  if (editorMode === 'raffo') {
    const raffoConfig = { ...DEFAULT_RAFFO, ...(instrument.raffo || {}) };

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />

        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <RaffoSynthControls
              config={raffoConfig}
              onChange={handleRaffoChange}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── Calf Monosynth ───────────────────────────────────────
  if (editorMode === 'calfMono') {
    const calfConfig = { ...DEFAULT_CALF_MONO, ...(instrument.calfMono || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <CalfMonoControls config={calfConfig} onChange={handleCalfMonoChange} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── setBfree Hammond B3 ──────────────────────────────────
  if (editorMode === 'setbfree') {
    const bfreeConfig = { ...DEFAULT_SETBFREE, ...(instrument.setbfree || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <SetBfreeControls config={bfreeConfig} onChange={handleSetBfreeChange} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── SynthV1 (4-osc poly) ─────────────────────────────────
  if (editorMode === 'synthv1') {
    const sv1Config = { ...DEFAULT_SYNTHV1, ...(instrument.synthv1 || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <SynthV1Controls config={sv1Config} onChange={handleSynthV1Change} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── Monique (Morphing Mono) ──────────────────────────────
  if (editorMode === 'moniqueSynth') {
    const moniqueConfig = { ...DEFAULT_MONIQUE, ...(instrument.monique || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          hideVisualization={uiMode === 'hardware'}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeaderControls={
            <div className="flex items-center gap-2">
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                    : 'bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover border border-dark-borderLight'
                }`}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="text-[10px] font-bold uppercase tracking-tight">
                  {uiMode === 'hardware' ? 'HW' : 'SIMPLE'}
                </span>
              </Button>
            </div>
          }
        />
        {uiMode === 'hardware' ? (
          <Suspense fallback={<LoadingControls />}>
            <MoniqueHardwareUI instrumentId={instrument.id} />
          </Suspense>
        ) : (
          <div className="synth-editor-content overflow-y-auto">
            <Suspense fallback={<LoadingControls />}>
              <MoniqueControls config={moniqueConfig} onChange={handleMoniqueChange} />
            </Suspense>
          </div>
        )}
      </div>
    );
  }

  // ── VL1 (Casio VL-Tone) ──────────────────────────────────
  if (editorMode === 'vl1Synth') {
    const vl1Config = { ...DEFAULT_VL1, ...(instrument.vl1 || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeaderControls={<HardwareUIToggle uiMode={uiMode} setUIMode={setUIMode} />}
        />
        <div className="synth-editor-content overflow-y-auto">
          {uiMode === 'hardware' ? (
            <ConfigHardwareUI
              synthType={instrument.synthType}
              config={vl1Config}
              onConfigChange={(next) => handleVL1Change(next as Partial<VL1Config>)}
              instrumentId={instrument.id}
            />
          ) : (
            <Suspense fallback={<LoadingControls />}>
              <VL1Controls config={vl1Config} onChange={handleVL1Change} />
            </Suspense>
          )}
        </div>
      </div>
    );
  }

  // ── amsynth (Classic Analog Modeling) ──────────────────────
  if (editorMode === 'amsynth' as string) {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          hideVisualization={uiMode === 'hardware'}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeaderControls={
            <div className="flex items-center gap-2">
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                    : 'bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover border border-dark-borderLight'
                }`}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="text-[10px] font-bold uppercase tracking-tight">
                  {uiMode === 'hardware' ? 'HW' : 'SIMPLE'}
                </span>
              </Button>
            </div>
          }
        />
        {uiMode === 'hardware' ? (
          <Suspense fallback={<LoadingControls />}>
            <AmsynthHardwareUI instrumentId={instrument.id} />
          </Suspense>
        ) : (
          <div className="synth-editor-content overflow-y-auto">
            <Suspense fallback={<LoadingControls />}>
              <AMSynthControls
                config={{ ...DEFAULT_AMSYNTH, ...(instrument.amsynth || {}) }}
                onChange={handleAMSynthChange}
              />
            </Suspense>
          </div>
        )}
      </div>
    );
  }

  // ── TAL-NoiseMaker ───────────────────────────────────────
  if (editorMode === 'talNoizeMaker') {
    const talConfig = { ...DEFAULT_TAL_NOIZEMAKER, ...(instrument.talNoizeMaker || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <TalNoizeMakerControls config={talConfig} onChange={handleTalNoizeMakerChange} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── Aeolus (Pipe Organ) ──────────────────────────────────
  if (editorMode === 'aeolus') {
    const aeolusConfig = { ...DEFAULT_AEOLUS, ...(instrument.aeolus || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <AeolusControls config={aeolusConfig} onChange={handleAeolusChange} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── FluidSynth (SF2) ─────────────────────────────────────
  if (editorMode === 'fluidsynth') {
    const fsConfig = { ...DEFAULT_FLUIDSYNTH, ...(instrument.fluidsynth || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <FluidSynthControls config={fsConfig} onChange={handleFluidSynthChange} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── Sfizz (SFZ) ──────────────────────────────────────────
  if (editorMode === 'sfizz') {
    const sfizzConfig = { ...DEFAULT_SFIZZ, ...(instrument.sfizz || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <SfizzControls config={sfizzConfig} onChange={handleSfizzChange} onLoadFiles={handleSfizzLoadFiles} loadedName={sfizzLoadedName} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ── ZynAddSubFX ──────────────────────────────────────────
  if (editorMode === 'zynaddsubfx') {
    const zasfxConfig = { ...DEFAULT_ZYNADDSUBFX, ...(instrument.zynaddsubfx || {}) };
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader instrument={instrument} onChange={handleChange} vizMode={vizMode} onVizModeChange={setVizMode} showHelpButton={false} onBake={handleBake} onBakePro={handleBakePro} onUnbake={handleUnbake} isBaked={isBaked} isBaking={isBaking} />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            <ZynAddSubFXControls config={zasfxConfig} onChange={handleZynAddSubFXChange} />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // TONEWHEEL ORGAN EDITOR (custom drawbar UI with VSTBridge fallback)
  // ============================================================================
  if (editorMode === 'tonewheelOrgan') {
    const organAccentColor = '#d4a017';
    const organHeaderBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${organHeaderBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-warning to-accent-warning/30 shadow-lg">
                    <Music size={24} className="text-text-primary" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: organAccentColor }}>TONEWHEEL ORGAN</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Hammond-Style Drawbar Organ</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* Native/Visual UI Toggle */}
                  <Button variant="default" size="sm"
                    onClick={() => setVstUiMode(vstUiMode === 'custom' ? 'generic' : 'custom')}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      vstUiMode === 'custom'
                        ? 'bg-accent-warning/20 text-accent-warning ring-1 ring-accent-warning/50'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                    title={vstUiMode === 'custom' ? 'Switch to Generic Controls' : 'Switch to Custom Controls'}
                  >
                    {vstUiMode === 'custom' ? <Music size={14} /> : <SlidersHorizontal size={14} />}
                    <span className="text-[10px] font-bold uppercase">
                      {vstUiMode === 'custom' ? 'Custom' : 'Generic'}
                    </span>
                  </Button>

                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            {vstUiMode === 'custom' ? (
              <TonewheelOrganControls
                instrument={instrument}
                onChange={handleChange}
              />
            ) : (
              <VSTBridgePanel
                instrument={instrument}
                onChange={handleChange}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MELODICA EDITOR (custom reed instrument UI with VSTBridge fallback)
  // ============================================================================
  if (editorMode === 'melodica') {
    const melodicaAccentColor = '#2dd4bf';
    const melodicaHeaderBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${melodicaHeaderBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-success to-accent-success shadow-lg">
                    <Music size={24} className="text-text-primary" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: melodicaAccentColor }}>MELODICA</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Reed Instrument Physical Model</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* Native/Visual UI Toggle */}
                  <Button variant="default" size="sm"
                    onClick={() => setVstUiMode(vstUiMode === 'custom' ? 'generic' : 'custom')}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      vstUiMode === 'custom'
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                    title={vstUiMode === 'custom' ? 'Switch to Generic Controls' : 'Switch to Custom Controls'}
                  >
                    {vstUiMode === 'custom' ? <Music size={14} /> : <SlidersHorizontal size={14} />}
                    <span className="text-[10px] font-bold uppercase">
                      {vstUiMode === 'custom' ? 'Custom' : 'Generic'}
                    </span>
                  </Button>

                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            {vstUiMode === 'custom' ? (
              <MelodicaControls
                instrument={instrument}
                onChange={handleChange}
              />
            ) : (
              <VSTBridgePanel
                instrument={instrument}
                onChange={handleChange}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // VITAL EDITOR (custom tabbed UI with VSTBridge fallback)
  // ============================================================================
  if (editorMode === 'vital') {
    const vitalAccentColor = '#b84eff';
    const vitalHeaderBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${vitalHeaderBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-secondary to-accent-secondary shadow-lg">
                    <Music size={24} className="text-text-primary" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: vitalAccentColor }}>VITAL</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Spectral Wavetable Synth</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="default" size="sm" data-ui="button" aria-pressed={vstUiMode === 'custom'}
                    onClick={() => setVstUiMode(vstUiMode === 'custom' ? 'generic' : 'custom')}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      vstUiMode === 'custom'
                        ? 'bg-accent-secondary/20 text-accent-secondary ring-1 ring-accent-secondary/50'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                    title={vstUiMode === 'custom' ? 'Switch to Generic Controls' : 'Switch to Custom Controls'}
                  >
                    {vstUiMode === 'custom' ? <Music size={14} /> : <SlidersHorizontal size={14} />}
                    <span className="text-[10px] font-bold uppercase">
                      {vstUiMode === 'custom' ? 'Custom' : 'Generic'}
                    </span>
                  </Button>

                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            {vstUiMode === 'custom' ? (
              <VitalControls
                instrument={instrument}
                onChange={handleChange}
              />
            ) : (
              <VSTBridgePanel
                instrument={instrument}
                onChange={handleChange}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // ODIN2 EDITOR (custom panel UI with VSTBridge fallback)
  // ============================================================================
  if (editorMode === 'odin2') {
    const odinAccentColor = '#4a9eff';
    const odinHeaderBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${odinHeaderBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-primary to-accent-primary shadow-lg">
                    <Music size={24} className="text-text-primary" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: odinAccentColor }}>ODIN2</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Semi-Modular Hybrid Synth</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="default" size="sm" data-ui="button" aria-pressed={vstUiMode === 'custom'}
                    onClick={() => setVstUiMode(vstUiMode === 'custom' ? 'generic' : 'custom')}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      vstUiMode === 'custom'
                        ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary/50'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                    title={vstUiMode === 'custom' ? 'Switch to Generic Controls' : 'Switch to Custom Controls'}
                  >
                    {vstUiMode === 'custom' ? <Music size={14} /> : <SlidersHorizontal size={14} />}
                    <span className="text-[10px] font-bold uppercase">
                      {vstUiMode === 'custom' ? 'Custom' : 'Generic'}
                    </span>
                  </Button>

                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            {vstUiMode === 'custom' ? (
              <Odin2Controls
                instrument={instrument}
                onChange={handleChange}
              />
            ) : (
              <VSTBridgePanel
                instrument={instrument}
                onChange={handleChange}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // SURGE XT EDITOR (custom scene-based UI with VSTBridge fallback)
  // ============================================================================
  if (editorMode === 'surge') {
    const surgeAccentColor = '#ff8c00';
    const surgeHeaderBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className={`synth-editor-header px-4 py-3 ${surgeHeaderBg}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-accent-warning to-accent-warning shadow-lg">
                    <Music size={24} className="text-text-primary" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black tracking-tight" style={{ color: surgeAccentColor }}>SURGE XT</h2>
                    <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Hybrid Synthesizer</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="default" size="sm"
                    onClick={() => setVstUiMode(vstUiMode === 'custom' ? 'generic' : 'custom')}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      vstUiMode === 'custom'
                        ? 'bg-accent-warning/20 text-accent-warning ring-1 ring-accent-warning/50'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                    title={vstUiMode === 'custom' ? 'Switch to Generic Controls' : 'Switch to Custom Controls'}
                  >
                    {vstUiMode === 'custom' ? <Music size={14} /> : <SlidersHorizontal size={14} />}
                    <span className="text-[10px] font-bold uppercase">
                      {vstUiMode === 'custom' ? 'Custom' : 'Generic'}
                    </span>
                  </Button>

                  <Button variant="default" size="sm"
                    onClick={() => handleChange({ isLive: !instrument.isLive })}
                    className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                      instrument.isLive
                        ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                        : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                    }`}
                  >
                    <Radio size={14} />
                    <span className="text-[10px] font-bold uppercase">LIVE</span>
                  </Button>

                  <PresetDropdown
                    synthType={instrument.synthType}
                    currentPresetName={instrument.name}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </div>
          }
        />
        <div className="synth-editor-content overflow-y-auto">
          <Suspense fallback={<LoadingControls />}>
            {vstUiMode === 'custom' ? (
              <SurgeControls
                instrument={instrument}
                onChange={handleChange}
              />
            ) : (
              <VSTBridgePanel
                instrument={instrument}
                onChange={handleChange}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // VST BRIDGE EDITOR (auto-generated parameter knobs from WASM metadata)
  // ============================================================================
  if (editorMode === 'vstbridge') {
    const hasHW = hasHardwareUI(instrument.synthType);
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeaderControls={
            hasHW ? (
              <Button variant="default" size="sm" data-ui="button" aria-pressed={uiMode === 'hardware'}
                className={`flex items-center gap-1 px-2 py-1 rounded text-xs uppercase transition-colors ${
                  uiMode === 'hardware'
                    ? 'bg-accent-primary text-text-inverse'
                    : 'bg-dark-bgHover text-text-secondary hover:bg-dark-bgHover'
                }`}
                onClick={() => setUIMode(uiMode === 'simple' ? 'hardware' : 'simple')}
                title={uiMode === 'hardware' ? 'Switch to Simple Controls' : 'Switch to Hardware UI'}
              >
                {uiMode === 'hardware' ? <Cpu size={14} /> : <Monitor size={14} />}
                <span className="hidden sm:inline">
                  {uiMode === 'hardware' ? 'Hardware UI' : 'Simple UI'}
                </span>
              </Button>
            ) : undefined
          }
        />
        {uiMode === 'hardware' && hasHW ? (
          <Suspense fallback={<LoadingControls />}>
            <HardwareUIWrapper
              synthType={instrument.synthType}
              parameters={(instrument.parameters || {}) as Record<string, number>}
              onParamChange={(key, value) => {
                handleChange({ parameters: { ...instrument.parameters, [key]: value } });
              }}
            />
          </Suspense>
        ) : (() => {
          const declLayout = getInstrumentLayout(instrument);
          if (declLayout) {
            const configKey = declLayout.configKey;
            // Use dedicated config property if available (e.g. instrument.monique, instrument.amsynth),
            // falling back to instrument.parameters for synths without a dedicated config
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const instAny = instrument as any;
            const configSource = configKey && instAny[configKey]
              ? instAny[configKey]
              : instrument.parameters ?? {};
            const config = configKey
              ? { [configKey]: configSource }
              : configSource as Record<string, unknown>;
            return (
              <div className="synth-editor-content overflow-y-auto">
                <DOMSynthPanel
                  layout={declLayout}
                  config={config as Record<string, unknown>}
                  onChange={(updates) => {
                    if (configKey && instAny[configKey]) {
                      // Write to the dedicated config key (e.g. { monique: {...} })
                      handleChange({ [configKey]: updates[configKey] as Record<string, unknown> });
                    } else {
                      const params = configKey
                        ? (updates[configKey] as Record<string, unknown>)
                        : updates;
                      handleChange({ parameters: params as Record<string, unknown> });
                    }
                  }}
                />
              </div>
            );
          }
          return (
            <div className="synth-editor-content overflow-y-auto">
              <Suspense fallback={<LoadingControls />}>
                <VSTBridgePanel
                  instrument={instrument}
                  onChange={handleChange}
                />
              </Suspense>
            </div>
          );
        })()}
      </div>
    );
  }

  // ============================================================================
  // WAM EDITOR (Web Audio Modules)
  // ============================================================================
  if (editorMode === 'wam') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
        />
        <div className="synth-editor-content overflow-hidden">
          <Suspense fallback={<LoadingControls />}>
            <WAMControls
              instrument={instrument}
              onChange={handleChange}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // UP ROUGH SOFTSYNTH EDITOR
  // ============================================================================
  if (editorMode === 'uproughsoftsynth') {
    const softsynthConfig = { ...DEFAULT_UPROUGH_SOFTSYNTH, ...(instrument.upRoughSoftsynth || {}) };

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />
        <div className="synth-editor-content overflow-y-auto p-3">
          <Suspense fallback={<LoadingControls />}>
            <UpRoughSoftsynthControls
              config={softsynthConfig}
              instrumentId={instrument.id}
              onChange={(updates) => handleChange({ upRoughSoftsynth: { ...softsynthConfig, ...updates } })}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // HARMONIC SYNTH EDITOR
  // ============================================================================
  if (editorMode === 'harmonicsynth') {
    const harmonicConfig = deepMerge(DEFAULT_HARMONIC_SYNTH_VAL, instrument.harmonicSynth || {});

    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
        />
        <div className="synth-editor-content overflow-y-auto p-3">
          <Suspense fallback={<LoadingControls />}>
            <HarmonicSynthControls
              config={harmonicConfig}
              instrumentId={instrument.id}
              onChange={(updates) => handleChange({ harmonicSynth: { ...harmonicConfig, ...updates } })}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ============================================================================
  // XRNS DEMOSCENE SYNTHS (WaveSabre, Oidos, Tunefish)
  // ============================================================================
  if (editorMode === 'xrns-synth') {
    const xrnsSynthType = instrument.xrns?.synthType || instrument.synthType;
    const paramCount = instrument.xrns?.parameters?.length || 0;
    const displayName = xrnsSynthType.replace('wavesabre-', '').replace('WaveSabreSynth', 'WaveSabre').replace('OidosSynth', 'Oidos').replace('TunefishSynth', 'Tunefish 4');
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          onBake={handleBake}
          onBakePro={handleBakePro}
          onUnbake={handleUnbake}
          isBaked={isBaked}
          isBaking={isBaking}
          customHeader={
            <div className="synth-editor-header px-4 py-3 bg-dark-bgSecondary border-b border-dark-border">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-gradient-to-br from-accent-secondary to-accent-secondary/30 shadow-lg text-text-primary">
                  <Cpu size={20} />
                </div>
                <div>
                  <h2 className="text-base font-bold tracking-wide text-accent-secondary">{displayName.toUpperCase()}</h2>
                  <p className="text-[10px] uppercase tracking-widest text-accent-secondary">XRNS WASM Synth · {paramCount} parameters</p>
                </div>
              </div>
            </div>
          }
        />
        <div className="px-4 py-6 text-text-secondary text-sm">
          <p>Parameters loaded from XRNS file.</p>
          {instrument.xrns?.pluginIdentifier && (
            <p className="mt-2 text-xs opacity-60">Plugin: {instrument.xrns.pluginIdentifier}</p>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // SUNVOX EDITOR: SunVoxSynth graphs and SunVoxModular song modules share one editor
  // ============================================================================
  if (editorMode === 'sunvox-modular' || editorMode === 'sunvox-synth') {
    return (
      <div className="synth-editor-container flex flex-col h-full">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
          showHelpButton={false}
          customHeaderControls={<SunVoxPresetSelect instrument={instrument} onChange={handleChange} />}
        />
        <SunVoxModularEditor config={instrument} onChange={handleChange} />
      </div>
    );
  }

  // ============================================================================
  // MODULAR SYNTH EDITOR
  // ============================================================================
  if (editorMode === 'modular') {
    return (
      <div className="synth-editor-container flex flex-col h-full">
        <Suspense fallback={<LoadingControls />}>
          <ModularSynthControls
            config={instrument}
            onChange={handleChange}
          />
        </Suspense>
      </div>
    );
  }

  // ============================================================================
  // CHEESECUTTER EDITOR (Unified SID)
  // ============================================================================
  if (editorMode === 'cheesecutter') {
    return (
      <div className="synth-editor-container bg-dark-bg">
        <EditorHeader
          instrument={instrument}
          onChange={handleChange}
          vizMode={vizMode}
          onVizModeChange={setVizMode}
        />
        <Suspense fallback={<LoadingControls />}>
          <CheeseCutterControls />
        </Suspense>
      </div>
    );
  }

  // Layout descriptor fallback — synths with SYNTH_LAYOUTS entries but no dedicated editor mode
  if (editorMode === 'layout') {
    const layout = getInstrumentLayout(instrument);
    if (layout) {
      const configKey = layout.configKey;
      const config = configKey
        ? { [configKey]: (instrument as unknown as Record<string, unknown>)[configKey] ?? instrument.parameters ?? {} }
        : instrument as unknown as Record<string, unknown>;
      // The drawn panel binds to the same config object the layout panel edits (configKey may be dotted).
      const hardwareAvailable = !!configKey && hasHardwareUI(instrument.synthType);
      const showHardware = hardwareAvailable && uiMode === 'hardware';
      const keyPath = configKey ? configKey.split('.') : [];
      const hardwareConfig = (configKey ? deepGet(instrument, configKey) : undefined) ?? instrument.parameters ?? {};
      const handleHardwareConfig = (next: Record<string, unknown>) => {
        const [top, ...rest] = keyPath;
        const current = (instrument as unknown as Record<string, unknown>)[top];
        handleChange({ [top]: deepSet(current, rest, next) } as Partial<InstrumentConfig>);
      };
      return (
        <div className="synth-editor-container bg-dark-bg">
          <EditorHeader
            instrument={instrument}
            onChange={handleChange}
            vizMode={vizMode}
            onVizModeChange={setVizMode}
            onBake={handleBake}
            onBakePro={handleBakePro}
            onUnbake={handleUnbake}
            isBaked={isBaked}
            isBaking={isBaking}
            customHeaderControls={hardwareAvailable
              ? <HardwareUIToggle uiMode={uiMode} setUIMode={setUIMode} />
              : undefined}
          />
          <div className="p-3 space-y-3 flex-1 min-h-0 overflow-y-auto scrollbar-modern">
          {showHardware ? (
            <ConfigHardwareUI
              synthType={instrument.synthType}
              config={hardwareConfig}
              onConfigChange={handleHardwareConfig}
              instrumentId={instrument.id}
            />
          ) : (
          <DOMSynthPanel
            layout={layout}
            config={config}
            onChange={(updates) => handleChange(updates as Partial<InstrumentConfig>)}
            instrumentId={instrument.id}
          />
          )}
          </div>
        </div>
      );
    }
  }

  return null;
};


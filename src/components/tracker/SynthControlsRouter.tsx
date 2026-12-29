/**
 * SynthControlsRouter — Routes each synth type to its dedicated control component.
 * Used by InstrumentKnobPanel to show the best available UI for each instrument.
 *
 * Lazy-loads all control components to keep initial bundle small.
 */

import React, { lazy, Suspense, useCallback } from 'react';
import type { InstrumentConfig, MAMEConfig } from '@typedefs/instrument';
import { getToneEngine } from '@engine/ToneEngine';
import {
  DEFAULT_DUB_SIREN, DEFAULT_SPACE_LASER, DEFAULT_V2, DEFAULT_V2_SPEECH,
  DEFAULT_SYNARE, DEFAULT_REBIRTH303, DEFAULT_REBIRTH808, DEFAULT_REBIRTH909, DEFAULT_SAM, DEFAULT_PINK_TROMBONE, DEFAULT_DECTALK, DEFAULT_NARRATOR,
  DEFAULT_HARMONIC_SYNTH as DEFAULT_HARMONIC_SYNTH_VAL,
  DEFAULT_UPROUGH_SOFTSYNTH,
  DEFAULT_HIVELY, DEFAULT_JAMCRACKER,
  DEFAULT_SOUNDMON, DEFAULT_SIDMON, DEFAULT_DIGMUG, DEFAULT_FC,
  DEFAULT_DELTAMUSIC1, DEFAULT_DELTAMUSIC2, DEFAULT_FRED, DEFAULT_TFMX,
  DEFAULT_OCTAMED, DEFAULT_SIDMON1, DEFAULT_HIPPEL_COSO, DEFAULT_ROB_HUBBARD, DEFAULT_STEVE_TURNER,
  DEFAULT_DAVID_WHITTAKER, DEFAULT_SONIC_ARRANGER, DEFAULT_INSTEREO1, DEFAULT_INSTEREO2, DEFAULT_WOBBLE_BASS, DEFAULT_SYMPHONIE,
  DEFAULT_FUTUREPLAYER, DEFAULT_GTULTRA,
  DEFAULT_FURNACE, DEFAULT_MAME_VFX, DEFAULT_MAME_DOC,
} from '@typedefs/instrument';
import { DEFAULT_MDA_EPIANO } from '@engine/mda-epiano/MdaEPianoSynth';
import { DEFAULT_MDA_JX10 } from '@engine/mda-jx10/MdaJX10Synth';
import { DEFAULT_MDA_DX10 } from '@engine/mda-dx10/MdaDX10Synth';
import { DEFAULT_BRAIDS } from '@engine/braids/BraidsSynth';
import { DEFAULT_PLAITS } from '@engine/plaits/PlaitsSynth';
import { DEFAULT_ELEMENTS } from '@engine/elements/ElementsSynth';
import { DEFAULT_RINGS } from '@engine/rings/RingsSynth';
import { DEFAULT_LACE } from '@engine/lace/LaceSynth';
import { DEFAULT_VIBE_HOST } from '@engine/vibe/VibeHostSynth';
import { DEFAULT_TULLE } from '@engine/tulle/TulleSynth';
import { DEFAULT_BASS303 } from '@engine/bass303/Bass303Synth';
import { DEFAULT_DFD_ACID } from '@/engine/dfd-acid/dfdAcidParams';
import { DEFAULT_MINITONE303 } from '@/engine/minitone303/miniTone303Params';
import { DEFAULT_ATEK303 } from '@/engine/atek303/atek303Params';
import { DEFAULT_CHORDISM } from '@engine/chordism/chordismParams';
import { DEFAULT_MONK } from '@engine/monk/monkParams';
import { DEFAULT_FM1DUB } from '@engine/fm1dub/fm1dubParams';
import { DEFAULT_DUBPLATE } from '@engine/dubplate/dubplateParams';
import { DEFAULT_KWASUB } from '@engine/kwasub/kwasubParams';
import { DEFAULT_LOAFBREAKER } from '@engine/loafbreaker/loafbreakerParams';
import { DEFAULT_FM1AMB } from '@engine/fm1amb/fm1ambParams';
import { DEFAULT_AMSYNTH } from '@engine/amsynth/AMSynthSynth';
import { DEFAULT_RAFFO } from '@engine/raffo/RaffoSynth';
import { DEFAULT_CALF_MONO } from '@engine/calf-mono/CalfMonoSynth';
import { DEFAULT_SETBFREE } from '@engine/setbfree/SetBfreeSynth';
import { DEFAULT_SYNTHV1 } from '@engine/synthv1/SynthV1Synth';
import { DEFAULT_MONIQUE } from '@engine/monique/MoniqueSynth';
import { DEFAULT_VL1 } from '@engine/vl1/VL1Synth';
import { DEFAULT_TAL_NOIZEMAKER } from '@engine/tal-noizemaker/TalNoizeMakerSynth';
import { DEFAULT_AEOLUS } from '@engine/aeolus/AeolusSynth';
import { DEFAULT_FLUIDSYNTH } from '@engine/fluidsynth/FluidSynthSynth';
import { DEFAULT_SFIZZ } from '@engine/sfizz/SfizzSynth';
import { DEFAULT_ZYNADDSUBFX } from '@engine/zynaddsubfx/ZynAddSubFXSynth';
import { deepMerge } from '@lib/migration';
import { pushGTUltraInstrument } from '@stores/useGTUltraStore';
import { songHasSid303 } from '@/lib/gtultra/sid303';
import { Sid303VoicePanel } from '@/components/gtultra/Sid303VoicePanel';
import { isPT2Sample } from '@components/instruments/hardware/isPT2Sample';
import { HardwareUIToggle } from '@components/instruments/editors/HardwareUIToggle';
import { useUIStore } from '@stores/useUIStore';
import { WASM_FORMAT_DESCRIPTORS } from '@components/instruments/controls/WasmParamEditor';
import { getChipSynthDef, isMAMEChipType } from '@constants/chipParameters';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import type { PackageConfig, PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { lemusTableOf } from '@engine/lemus/lemusMachines';
import { LEMUS_EDITORS } from '@components/instruments/controls/lemusEditors';
import { getInstrumentLayout } from '@/constants/synthLayouts';
import { hasVibeView } from '@components/instruments/hardware/vibeView';
import { OpenFirmwareView } from '@components/instruments/hardware/OpenFirmwareView';

// ─── Lazy imports ────────────────────────────────────────────────────────────

const D50Controls = lazy(() => import('@components/instruments/controls/D50Controls').then(m => ({ default: m.D50Controls })));
const DOMSynthPanel = lazy(() =>
  import('@components/instruments/controls/DOMSynthPanel').then(m => ({ default: m.DOMSynthPanel }))
);
const WobbleBassControls = lazy(() =>
  import('@components/instruments/controls/WobbleBassControls').then(m => ({ default: m.WobbleBassControls }))
);
const DubSirenControls = lazy(() =>
  import('@components/instruments/controls/DubSirenControls').then(m => ({ default: m.DubSirenControls }))
);
const SpaceLaserControls = lazy(() =>
  import('@components/instruments/controls/SpaceLaserControls').then(m => ({ default: m.SpaceLaserControls }))
);
const V2Controls = lazy(() =>
  import('@components/instruments/controls/V2Controls').then(m => ({ default: m.V2Controls }))
);
const V2SpeechControls = lazy(() =>
  import('@components/instruments/controls/V2SpeechControls').then(m => ({ default: m.V2SpeechControls }))
);
const SAMControls = lazy(() =>
  import('@components/instruments/controls/SAMControls').then(m => ({ default: m.SAMControls }))
);
const PinkTromboneControls = lazy(() =>
  import('@components/instruments/controls/PinkTromboneControls').then(m => ({ default: m.PinkTromboneControls }))
);
const DECtalkControls = lazy(() =>
  import('@components/instruments/controls/DECtalkControls').then(m => ({ default: m.DECtalkControls }))
);
const ReBirth808Controls = lazy(() =>
  import('@components/instruments/controls/ReBirth808Controls').then(m => ({ default: m.ReBirth808Controls }))
);
const ReBirth909Controls = lazy(() =>
  import('@components/instruments/controls/ReBirth909Controls').then(m => ({ default: m.ReBirth909Controls }))
);
const ReBirth303Controls = lazy(() =>
  import('@components/instruments/controls/ReBirth303Controls').then(m => ({ default: m.ReBirth303Controls }))
);
const SynareControls = lazy(() =>
  import('@components/instruments/controls/SynareControls').then(m => ({ default: m.SynareControls }))
);
const MdaEPianoControls = lazy(() =>
  import('@components/instruments/controls/MdaEPianoControls').then(m => ({ default: m.MdaEPianoControls }))
);
const MdaJX10Controls = lazy(() =>
  import('@components/instruments/controls/MdaJX10Controls').then(m => ({ default: m.MdaJX10Controls }))
);
const MdaDX10Controls = lazy(() =>
  import('@components/instruments/controls/MdaDX10Controls').then(m => ({ default: m.MdaDX10Controls }))
);
const ElementsControls = lazy(() =>
  import('@components/instruments/controls/ElementsControls').then(m => ({ default: m.ElementsControls }))
);
const RingsControls = lazy(() =>
  import('@components/instruments/controls/RingsControls').then(m => ({ default: m.RingsControls }))
);
/** The editors of the packaged synths (src/packages), and of the lemus machines that are not packages yet */
const PACKAGE_CONTROLS: Partial<Record<string, React.ComponentType<PackageControlsProps>>> = { ...LEMUS_EDITORS, ...Object.fromEntries(SynthRegistry.packages().map((p) => [p.id, lazy(p.loadControls)])) };
const PlaitsControls = lazy(() =>
  import('@components/instruments/controls/PlaitsControls').then(m => ({ default: m.PlaitsControls }))
);
const UpRoughTingPanel = lazy(() =>
  import('@components/instruments/hardware/up-rough-ting/UpRoughTingPanel').then(m => ({ default: m.UpRoughTingPanel }))
);
const BraidsControls = lazy(() =>
  import('@components/instruments/controls/BraidsControls').then(m => ({ default: m.BraidsControls }))
);
const VibeHostControls = lazy(() =>
  import('@components/instruments/controls/VibeHostControls').then(m => ({ default: m.VibeHostControls }))
);
const LaceControls = lazy(() =>
  import('@components/instruments/controls/LaceControls').then(m => ({ default: m.LaceControls }))
);
const TulleControls = lazy(() =>
  import('@components/instruments/controls/TulleControls').then(m => ({ default: m.TulleControls }))
);
const Bass303Controls = lazy(() =>
  import('@components/instruments/controls/Bass303Controls').then(m => ({ default: m.Bass303Controls }))
);
const DfdAcidControls = lazy(() =>
  import('@components/instruments/controls/DfdAcidControls').then(m => ({ default: m.DfdAcidControls }))
);
const Atek303Controls = lazy(() =>
  import('@components/instruments/controls/Atek303Controls').then(m => ({ default: m.Atek303Controls }))
);
const MiniTone303Controls = lazy(() =>
  import('@components/instruments/controls/MiniTone303Controls').then(m => ({ default: m.MiniTone303Controls }))
);
const Fm1DubControls = lazy(() =>
  import('@components/instruments/controls/Fm1DubControls').then(m => ({ default: m.Fm1DubControls }))
);
const DubplateControls = lazy(() =>
  import('@components/instruments/controls/DubplateControls').then(m => ({ default: m.DubplateControls }))
);
const KWasubControls = lazy(() =>
  import('@components/instruments/controls/KWasubControls').then(m => ({ default: m.KWasubControls }))
);
const LoafBreakerControls = lazy(() =>
  import('@components/instruments/controls/LoafBreakerControls').then(m => ({ default: m.LoafBreakerControls }))
);
const Fm1AmbControls = lazy(() =>
  import('@components/instruments/controls/Fm1AmbControls').then(m => ({ default: m.Fm1AmbControls }))
);
const AmigaHybridControls = lazy(() =>
  import('@components/instruments/controls/AmigaHybridControls').then(m => ({ default: m.AmigaHybridControls }))
);
const MonkControls = lazy(() =>
  import('@components/instruments/controls/MonkControls').then(m => ({ default: m.MonkControls }))
);
const ChordismControls = lazy(() =>
  import('@components/instruments/controls/ChordismControls').then(m => ({ default: m.ChordismControls }))
);
const AMSynthControls = lazy(() =>
  import('@components/instruments/controls/AMSynthControls').then(m => ({ default: m.AMSynthControls }))
);
const RaffoSynthControls = lazy(() =>
  import('@components/instruments/controls/RaffoSynthControls').then(m => ({ default: m.RaffoSynthControls }))
);
const CalfMonoControls = lazy(() =>
  import('@components/instruments/controls/CalfMonoControls').then(m => ({ default: m.CalfMonoControls }))
);
const SetBfreeControls = lazy(() =>
  import('@components/instruments/controls/SetBfreeControls').then(m => ({ default: m.SetBfreeControls }))
);
const SynthV1Controls = lazy(() =>
  import('@components/instruments/controls/SynthV1Controls').then(m => ({ default: m.SynthV1Controls }))
);
import { MoniqueControls } from '@components/instruments/controls/MoniqueControls';
import { VL1Controls } from '@components/instruments/controls/VL1Controls';
const TalNoizeMakerControls = lazy(() =>
  import('@components/instruments/controls/TalNoizeMakerControls').then(m => ({ default: m.TalNoizeMakerControls }))
);
const AeolusControls = lazy(() =>
  import('@components/instruments/controls/AeolusControls').then(m => ({ default: m.AeolusControls }))
);
const FluidSynthControls = lazy(() =>
  import('@components/instruments/controls/FluidSynthControls').then(m => ({ default: m.FluidSynthControls }))
);
const SfizzControls = lazy(() =>
  import('@components/instruments/controls/SfizzControls').then(m => ({ default: m.SfizzControls }))
);
const ZynAddSubFXControls = lazy(() =>
  import('@components/instruments/controls/ZynAddSubFXControls').then(m => ({ default: m.ZynAddSubFXControls }))
);
const HivelyControls = lazy(() =>
  import('@components/instruments/controls/HivelyControls').then(m => ({ default: m.HivelyControls }))
);
const JamCrackerControls = lazy(() =>
  import('@components/instruments/controls/JamCrackerControls').then(m => ({ default: m.JamCrackerControls }))
);
const SoundFactoryControls = lazy(() =>
  import('@components/instruments/controls/SoundFactoryControls').then(m => ({ default: m.SoundFactoryControls }))
);
const SunTronicSynthControls = lazy(() =>
  import('@components/instruments/controls/SunTronicSynthControls').then(m => ({ default: m.SunTronicSynthControls }))
);
const SunTronicTemplateSeed = lazy(() =>
  import('@components/instruments/controls/SunTronicSynthControls').then(m => ({ default: m.SunTronicTemplateSeed }))
);
const SoundMonControls = lazy(() =>
  import('@components/instruments/controls/SoundMonControls').then(m => ({ default: m.SoundMonControls }))
);
const SidMonControls = lazy(() =>
  import('@components/instruments/controls/SidMonControls').then(m => ({ default: m.SidMonControls }))
);
const DigMugControls = lazy(() =>
  import('@components/instruments/controls/DigMugControls').then(m => ({ default: m.DigMugControls }))
);
const JxsControls = lazy(() =>
  import('@components/instruments/controls/JxsControls').then(m => ({ default: m.JxsControls }))
);
const SonicArrangerControls = lazy(() =>
  import('@components/instruments/controls/SonicArrangerControls').then(m => ({ default: m.SonicArrangerControls }))
);
const InStereo2Controls = lazy(() =>
  import('@components/instruments/controls/InStereo2Controls').then(m => ({ default: m.InStereo2Controls }))
);
const FCControls = lazy(() =>
  import('@components/instruments/controls/FCControls').then(m => ({ default: m.FCControls }))
);
const DeltaMusic1Controls = lazy(() =>
  import('@components/instruments/controls/DeltaMusic1Controls').then(m => ({ default: m.DeltaMusic1Controls }))
);
const DeltaMusic2Controls = lazy(() =>
  import('@components/instruments/controls/DeltaMusic2Controls').then(m => ({ default: m.DeltaMusic2Controls }))
);
const FredControls = lazy(() =>
  import('@components/instruments/controls/FredControls').then(m => ({ default: m.FredControls }))
);
const TFMXControls = lazy(() =>
  import('@components/instruments/controls/TFMXControls').then(m => ({ default: m.TFMXControls }))
);
const OctaMEDControls = lazy(() =>
  import('@components/instruments/controls/OctaMEDControls').then(m => ({ default: m.OctaMEDControls }))
);
const SidMon1Controls = lazy(() =>
  import('@components/instruments/controls/SidMon1Controls').then(m => ({ default: m.SidMon1Controls }))
);
const HippelStControls = lazy(() =>
  import('@components/instruments/controls/HippelStControls').then(m => ({ default: m.HippelStControls }))
);
const MedleyControls = lazy(() =>
  import('@components/instruments/controls/MedleyControls').then(m => ({ default: m.MedleyControls }))
);
const GTUltraUnifiedControls = lazy(() =>
  import('@components/instruments/controls/GTUltraUnifiedControls').then(m => ({ default: m.GTUltraUnifiedControls }))
);
const HippelCoSoControls = lazy(() =>
  import('@components/instruments/controls/HippelCoSoControls').then(m => ({ default: m.HippelCoSoControls }))
);
const RobHubbardControls = lazy(() =>
  import('@components/instruments/controls/RobHubbardControls').then(m => ({ default: m.RobHubbardControls }))
);
const SteveTurnerControls = lazy(() =>
  import('@components/instruments/controls/SteveTurnerControls').then(m => ({ default: m.SteveTurnerControls }))
);
const NarratorControls = lazy(() =>
  import('@components/instruments/controls/NarratorControls').then(m => ({ default: m.NarratorControls }))
);
const MusicLineControls = lazy(() =>
  import('@components/instruments/controls/MusicLineControls').then(m => ({ default: m.MusicLineControls }))
);
const DavidWhittakerControls = lazy(() =>
  import('@components/instruments/controls/DavidWhittakerControls').then(m => ({ default: m.DavidWhittakerControls }))
);
const SymphonieTemplateSeed = lazy(() =>
  import('@components/instruments/controls/SymphonieControls').then(m => ({ default: m.SymphonieTemplateSeed }))
);
const SymphonieControls = lazy(() =>
  import('@components/instruments/controls/SymphonieControls').then(m => ({ default: m.SymphonieControls }))
);
const FuturePlayerControls = lazy(() =>
  import('@components/instruments/controls/FuturePlayerControls').then(m => ({ default: m.FuturePlayerControls }))
);
const SampleControls = lazy(() =>
  import('@components/instruments/controls/SampleControls').then(m => ({ default: m.SampleControls }))
);
const PT2Hardware = lazy(() =>
  import('@components/instruments/hardware/PT2Hardware').then(m => ({ default: m.PT2Hardware }))
);
const UpRoughSoftsynthControls = lazy(() =>
  import('@components/instruments/controls/UpRoughSoftsynthControls').then(m => ({ default: m.UpRoughSoftsynthControls }))
);
const HarmonicSynthControls = lazy(() =>
  import('@components/instruments/controls/HarmonicSynthControls').then(m => ({ default: m.HarmonicSynthControls }))
);
const ModularSynthControls = lazy(() =>
  import('@components/instruments/synths/modular/ModularSynthControls').then(m => ({ default: m.ModularSynthControls }))
);
import { SunVoxModularEditor } from '@components/instruments/synths/modular/SunVoxModularEditor';
import { RevealHold } from '@lib/startup/revealGate';
const TonewheelOrganControls = lazy(() =>
  import('@components/instruments/controls/TonewheelOrganControls').then(m => ({ default: m.TonewheelOrganControls }))
);
const MelodicaControls = lazy(() =>
  import('@components/instruments/controls/MelodicaControls').then(m => ({ default: m.MelodicaControls }))
);
const VitalControls = lazy(() =>
  import('@components/instruments/controls/VitalControls').then(m => ({ default: m.VitalControls }))
);
const Odin2Controls = lazy(() =>
  import('@components/instruments/controls/Odin2Controls').then(m => ({ default: m.Odin2Controls }))
);
const SurgeControls = lazy(() =>
  import('@components/instruments/controls/SurgeControls').then(m => ({ default: m.SurgeControls }))
);
const WAMControls = lazy(() =>
  import('@components/instruments/controls/WAMControls').then(m => ({ default: m.WAMControls }))
);
const VSTBridgePanel = lazy(() =>
  import('@components/instruments/controls/VSTBridgePanel').then(m => ({ default: m.VSTBridgePanel }))
);
const BuzzmachineControls = lazy(() =>
  import('@components/instruments/controls/BuzzmachineControls').then(m => ({ default: m.BuzzmachineControls }))
);
const ChipSynthControls = lazy(() =>
  import('@components/instruments/controls/ChipSynthControls').then(m => ({ default: m.ChipSynthControls }))
);
const CMIControls = lazy(() =>
  import('@components/instruments/controls/CMIControls').then(m => ({ default: m.CMIControls }))
);
const MAMEControls = lazy(() =>
  import('@components/instruments/controls/MAMEControls').then(m => ({ default: m.MAMEControls }))
);
const WasmParamEditorWrapper = lazy(() =>
  import('@components/instruments/controls/WasmParamEditorWrapper').then(m => ({ default: m.WasmParamEditorWrapper }))
);
const ProTrekkrControls = lazy(() =>
  import('@components/instruments/controls/ProTrekkrControls').then(m => ({ default: m.ProTrekkrControls }))
);
const FurnaceControls = lazy(() =>
  import('@components/instruments/controls/FurnaceControls').then(m => ({ default: m.FurnaceControls }))
);

// ─── Loading fallback ────────────────────────────────────────────────────────

const LoadingFallback = () => (
  <div className="flex items-center justify-center py-8 text-text-muted text-xs">
    <RevealHold part="synth-controls" />
    Loading controls…
  </div>
);

// ─── Props ───────────────────────────────────────────────────────────────────

interface SynthControlsRouterProps {
  instrument: InstrumentConfig;
  onUpdate: (updates: Partial<InstrumentConfig>) => void;
  fallback?: React.ReactNode;
}

// ─── Component ───────────────────────────────────────────────────────────────

export const SynthControlsRouter: React.FC<SynthControlsRouterProps> = ({ instrument, onUpdate, fallback }) => {
  const synthType = instrument.synthType;
  const pt2Sample = synthType === 'Sampler' && isPT2Sample(instrument);
  const modSampleSimpleUI = useUIStore((s) => s.modSampleSimpleUI);
  const setModSampleSimpleUI = useUIStore((s) => s.setModSampleSimpleUI);

  /** Wrap onUpdate to also push live config to running WASM synth engine */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const onUpdateLive = useCallback((configKey: string, cfg: any, updates: any) => {
    const newConfig = { ...cfg, ...updates };
    onUpdate({ [configKey]: newConfig });
    try { getToneEngine().updateNativeSynthConfig(instrument.id, newConfig); } catch { /* engine not ready */ }
  }, [instrument.id, onUpdate]);

  // Chip synth param change handler
  const handleChipParamChange = useCallback((name: string, value: number | string) => {
    // Only the knob that moved: the store merges, and a second knob in the same frame keeps the first
    onUpdate({ parameters: { [name]: value } });
  }, [onUpdate]);

  const handleChipTextChange = useCallback((name: string, text: string) => {
    onUpdate({ parameters: { [name]: text } });
    getToneEngine().updateMAMEChipTextParam(instrument.id, name, text);
  }, [instrument.id, onUpdate]);

  const handleChipPresetLoad = useCallback((program: number) => {
    const implied = getChipSynthDef(instrument.synthType)?.presetParameters?.(program);
    onUpdate({ parameters: { ...implied, _program: program } });
    getToneEngine().loadMAMEChipPreset(instrument.id, program);
  }, [instrument.id, instrument.synthType, onUpdate]);

  const content = (() => {
    // ── MOD sample: the ProTracker 2 sampler screen or the standard sample editor,
    // the same two views the instrument editor's sample mode switches between ──
    if (pt2Sample) {
      return modSampleSimpleUI
        ? <SampleControls instrument={instrument} onChange={onUpdate} />
        : <PT2Hardware instrument={instrument} onChange={onUpdate} />;
    }

    // ── WobbleBass ──────────────────────────────────────────
    if (synthType === 'WobbleBass') {
      const cfg = deepMerge(DEFAULT_WOBBLE_BASS, instrument.wobbleBass || {});
      return <WobbleBassControls config={cfg} instrumentId={instrument.id} onChange={(wb) => onUpdate({ wobbleBass: wb })} />;
    }

    // ── DubSiren ────────────────────────────────────────────
    if (synthType === 'DubSiren') {
      const cfg = deepMerge(DEFAULT_DUB_SIREN, instrument.dubSiren || {});
      return <DubSirenControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdate({ dubSiren: { ...cfg, ...u } })} />;
    }

    // ── SpaceLaser ──────────────────────────────────────────
    if (synthType === 'SpaceLaser') {
      const cfg = deepMerge(DEFAULT_SPACE_LASER, instrument.spaceLaser || {});
      return <SpaceLaserControls config={cfg} onChange={(u) => onUpdate({ spaceLaser: { ...cfg, ...u } })} />;
    }

    // ── V2 / V2Speech ───────────────────────────────────────
    if (synthType === 'V2') {
      const cfg = deepMerge(DEFAULT_V2, instrument.v2 || {});
      return <V2Controls config={cfg} onChange={(u) => onUpdate({ v2: { ...cfg, ...u } })} />;
    }
    if (synthType === 'V2Speech') {
      const cfg = deepMerge(DEFAULT_V2_SPEECH, instrument.v2Speech || {});
      return <V2SpeechControls config={cfg} onChange={(u) => onUpdate({ v2Speech: { ...cfg, ...u } })} />;
    }

    // ── SAM ─────────────────────────────────────────────────
    if (synthType === 'Sam') {
      const cfg = deepMerge(DEFAULT_SAM, instrument.sam || {});
      return <SAMControls config={cfg} onChange={(u) => onUpdate({ sam: { ...cfg, ...u } })} />;
    }

    // ── Pink Trombone ────────────────────────────────────────
    if (synthType === 'PinkTrombone') {
      const cfg = deepMerge(DEFAULT_PINK_TROMBONE, instrument.pinkTrombone || {});
      return <PinkTromboneControls config={cfg} onChange={(u) => onUpdate({ pinkTrombone: { ...cfg, ...u } })} />;
    }

    // ── DECtalk ────────────────────────────────────────────
    if (synthType === 'DECtalk') {
      const cfg = deepMerge(DEFAULT_DECTALK, instrument.dectalk || {});
      return <DECtalkControls config={cfg} onChange={(u) => onUpdate({ dectalk: { ...cfg, ...u } })} />;
    }

    // ── re-rebirth 303 ─────────────────────────────────────────
    if (synthType === 'ReRebirth808') {
      const cfg = deepMerge(DEFAULT_REBIRTH808, instrument.rebirth808 || {});
      return <ReBirth808Controls config={cfg} onChange={(u) => onUpdate({ rebirth808: { ...cfg, ...u } })} />;
    }
    if (synthType === 'ReRebirth909') {
      const cfg = deepMerge(DEFAULT_REBIRTH909, instrument.rebirth909 || {});
      return <ReBirth909Controls config={cfg} onChange={(u) => onUpdate({ rebirth909: { ...cfg, ...u } })} />;
    }
    if (synthType === 'ReRebirth303') {
      const cfg = deepMerge(DEFAULT_REBIRTH303, instrument.rebirth303 || {});
      return <ReBirth303Controls config={cfg} onChange={(u) => onUpdate({ rebirth303: { ...cfg, ...u } })} />;
    }

    // ── Synare ──────────────────────────────────────────────
    if (synthType === 'Synare') {
      const cfg = deepMerge(DEFAULT_SYNARE, instrument.synare || {});
      return <SynareControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdate({ synare: { ...cfg, ...u } })} />;
    }

    // ── MDA ePiano (Fender Rhodes) ──────────────────────────
    if (synthType === 'MdaEPiano') {
      const cfg = { ...DEFAULT_MDA_EPIANO, ...(instrument.mdaEPiano || {}) };
      return <MdaEPianoControls config={cfg} onChange={(u) => onUpdate({ mdaEPiano: { ...cfg, ...u } })} />;
    }

    // ── MDA JX-10 (Roland-inspired poly) ────────────────────
    if (synthType === 'MdaJX10') {
      const cfg = { ...DEFAULT_MDA_JX10, ...(instrument.mdaJX10 || {}) };
      return <MdaJX10Controls config={cfg} onChange={(u) => onUpdate({ mdaJX10: { ...cfg, ...u } })} />;
    }

    // ── MDA DX10 (2-operator FM) ────────────────────────────
    if (synthType === 'MdaDX10') {
      const cfg = { ...DEFAULT_MDA_DX10, ...(instrument.mdaDX10 || {}) };
      return <MdaDX10Controls config={cfg} onChange={(u) => onUpdate({ mdaDX10: { ...cfg, ...u } })} />;
    }

    if (synthType === 'Fm1Amb') {
      const cfg = { ...DEFAULT_FM1AMB, ...(instrument.fm1amb || {}) };
      return <Fm1AmbControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdate({ fm1amb: { ...cfg, ...u } })} />;
    }

    if (synthType === 'Fm1Dub') {
      const cfg = { ...DEFAULT_FM1DUB, ...(instrument.fm1dub || {}) };
      return <Fm1DubControls config={cfg} onChange={(u) => onUpdate({ fm1dub: { ...cfg, ...u } })} />;
    }
    if (synthType === 'KWasub') {
      const cfg = { ...DEFAULT_KWASUB, ...(instrument.kwasub || {}) };
      return <KWasubControls config={cfg} onChange={(u) => onUpdate({ kwasub: { ...cfg, ...u } })} />;
    }
    if (synthType === 'Dubplate') {
      const cfg = { ...DEFAULT_DUBPLATE, ...(instrument.dubplate || {}) };
      return <DubplateControls config={cfg} onChange={(u) => onUpdate({ dubplate: { ...cfg, ...u } })} />;
    }
    if (synthType === 'LoafBreaker') {
      const cfg = { ...DEFAULT_LOAFBREAKER, ...(instrument.loafbreaker || {}) };
      return <LoafBreakerControls config={cfg} onChange={(u) => onUpdate({ loafbreaker: { ...cfg, ...u } })} />;
    }
    if (synthType === 'AmigaHybridSynth' && instrument.amigaHybrid) {
      const cfg = instrument.amigaHybrid;
      return <AmigaHybridControls config={cfg} onChange={(u) => onUpdate({ amigaHybrid: { ...cfg, ...u } })} />;
    }
    if (synthType === 'Monk') {
      const cfg = { ...DEFAULT_MONK, ...(instrument.monk || {}) };
      return <MonkControls config={cfg} onChange={(u) => onUpdate({ monk: { ...cfg, ...u } })} />;
    }
    if (synthType === 'Chordism') {
      const cfg = { ...DEFAULT_CHORDISM, ...(instrument.chordism || {}) };
      return <ChordismControls config={cfg} onChange={(u) => onUpdate({ chordism: { ...cfg, ...u } })} />;
    }
    // ── Packaged synths (src/packages) ──────────────────────────────────
    const synthPackage = SynthRegistry.packageOf(synthType) ?? lemusTableOf(synthType);
    const PackageControls = PACKAGE_CONTROLS[synthType];
    if (synthPackage && PackageControls) {
      const { configKey } = synthPackage;
      const config = (instrument[configKey] as Partial<PackageConfig> | undefined) ?? {};
      return <PackageControls config={config} onChange={(next) => onUpdate({ [configKey]: next })} instrumentId={instrument.id} />;
    }
    // ── Plaits and Braids (macro oscillators) ───────────────────────────
    if (synthType === 'Plaits') {
      const cfg = { ...DEFAULT_PLAITS, ...(instrument.plaits || {}) };
      return <PlaitsControls config={cfg} onChange={(u) => onUpdate({ plaits: { ...cfg, ...u } })} />;
    }
    if (synthType === 'Elements') {
      const cfg = { ...DEFAULT_ELEMENTS, ...(instrument.elements || {}) };
      return <ElementsControls config={cfg} onChange={(u) => onUpdate({ elements: { ...cfg, ...u } })} />;
    }
    if (synthType === 'Rings') {
      const cfg = { ...DEFAULT_RINGS, ...(instrument.rings || {}) };
      return <RingsControls config={cfg} onChange={(u) => onUpdate({ rings: { ...cfg, ...u } })} />;
    }
    if (synthType === 'UpRoughTing') return <UpRoughTingPanel key={instrument.id} instrumentId={instrument.id} />;
    if (synthType === 'Braids') {
      const cfg = { ...DEFAULT_BRAIDS, ...(instrument.braids || {}) };
      return <BraidsControls config={cfg} onChange={(u) => onUpdate({ braids: { ...cfg, ...u } })} />;
    }

    // ── VIBE FM firmware host ───────────────────────────
    if (synthType === 'VibeHost') {
      const cfg = { ...DEFAULT_VIBE_HOST, ...(instrument.vibeHost || {}) };
      return <VibeHostControls config={cfg} onChange={(u) => onUpdate({ vibeHost: { ...cfg, ...u } })} />;
    }

    // ── Lace (modal resonator) ───────────────────────────
    if (synthType === 'Lace') {
      const cfg = { ...DEFAULT_LACE, ...(instrument.lace || {}) };
      return <LaceControls config={cfg} onChange={(u) => onUpdate({ lace: { ...cfg, ...u } })} />;
    }

    // ── Tulle (grain synth) ───────────────────────────
    if (synthType === 'Tulle') {
      const cfg = { ...DEFAULT_TULLE, ...(instrument.tulle || {}) };
      return <TulleControls config={cfg} onChange={(u) => onUpdate({ tulle: { ...cfg, ...u } })} />;
    }

    // ── Bass303 (acid voice) ───────────────────────────
    if (synthType === 'Bass303') {
      const cfg = { ...DEFAULT_BASS303, ...(instrument.bass303 || {}) };
      return <Bass303Controls config={cfg} onChange={(u) => onUpdate({ bass303: { ...cfg, ...u } })} />;
    }
    if (synthType === 'DfdAcid') {
      const cfg = { ...DEFAULT_DFD_ACID, ...(instrument.dfdAcid || {}) };
      return <DfdAcidControls config={cfg} onChange={(u) => onUpdate({ dfdAcid: { ...cfg, ...u } })} />;
    }
    if (synthType === 'Atek303') {
      const cfg = { ...DEFAULT_ATEK303, ...(instrument.atek303 || {}) };
      return <Atek303Controls config={cfg} onChange={(u) => onUpdate({ atek303: { ...cfg, ...u } })} />;
    }
    if (synthType === 'MiniTone303') {
      const cfg = { ...DEFAULT_MINITONE303, ...(instrument.miniTone303 || {}) };
      return <MiniTone303Controls config={cfg} onChange={(u) => onUpdate({ miniTone303: { ...cfg, ...u } })} />;
    }

    // ── ToneAM (Tone.js AM Synth) — uses generic controls ──
    if (synthType === 'ToneAM') {
      return fallback;
    }

    // ── Amsynth (real amsynth WASM) ──────────────────────────
    if (synthType === 'Amsynth') {
      const cfg = { ...DEFAULT_AMSYNTH, ...(instrument.amsynth || {}) };
      return <AMSynthControls config={cfg} onChange={(u) => onUpdate({ amsynth: { ...cfg, ...u } })} />;
    }

    // ── Raffo (Minimoog clone) ─────────────────────────────
    if (synthType === 'RaffoSynth') {
      const cfg = { ...DEFAULT_RAFFO, ...(instrument.raffo || {}) };
      return <RaffoSynthControls config={cfg} onChange={(u) => onUpdate({ raffo: { ...cfg, ...u } })} />;
    }

    // ── Calf Monosynth ─────────────────────────────────────
    if (synthType === 'CalfMono') {
      const cfg = { ...DEFAULT_CALF_MONO, ...(instrument.calfMono || {}) };
      return <CalfMonoControls config={cfg} onChange={(u) => onUpdate({ calfMono: { ...cfg, ...u } })} />;
    }

    // ── setBfree Hammond B3 ────────────────────────────────
    if (synthType === 'SetBfree') {
      const cfg = { ...DEFAULT_SETBFREE, ...(instrument.setbfree || {}) };
      return <SetBfreeControls config={cfg} onChange={(u) => onUpdate({ setbfree: { ...cfg, ...u } })} />;
    }

    // ── SynthV1 (4-osc poly) ───────────────────────────────
    if (synthType === 'SynthV1') {
      const cfg = { ...DEFAULT_SYNTHV1, ...(instrument.synthv1 || {}) };
      return <SynthV1Controls config={cfg} onChange={(u) => onUpdate({ synthv1: { ...cfg, ...u } })} />;
    }

    // ── Monique (Morphing Mono) ────────────────────────────
    if (synthType === 'Monique') {
      const cfg = { ...DEFAULT_MONIQUE, ...(instrument.monique || {}) };
      return <MoniqueControls config={cfg} onChange={(u) => onUpdate({ monique: { ...cfg, ...u } })} />;
    }

    // ── VL1 (Casio VL-Tone) ─────────────────────────────────
    if (synthType === 'VL1') {
      const cfg = { ...DEFAULT_VL1, ...(instrument.vl1 || {}) };
      return <VL1Controls config={cfg} onChange={(u) => onUpdate({ vl1: { ...cfg, ...u } })} />;
    }

    // ── TAL-NoiseMaker ─────────────────────────────────────
    if (synthType === 'TalNoizeMaker') {
      const cfg = { ...DEFAULT_TAL_NOIZEMAKER, ...(instrument.talNoizeMaker || {}) };
      return <TalNoizeMakerControls config={cfg} onChange={(u) => onUpdate({ talNoizeMaker: { ...cfg, ...u } })} />;
    }

    // ── Aeolus (Pipe Organ) ────────────────────────────────
    if (synthType === 'Aeolus') {
      const cfg = { ...DEFAULT_AEOLUS, ...(instrument.aeolus || {}) };
      return <AeolusControls config={cfg} onChange={(u) => onUpdate({ aeolus: { ...cfg, ...u } })} />;
    }

    // ── FluidSynth (SF2) ───────────────────────────────────
    if (synthType === 'FluidSynth') {
      const cfg = { ...DEFAULT_FLUIDSYNTH, ...(instrument.fluidsynth || {}) };
      return <FluidSynthControls config={cfg} onChange={(u) => onUpdate({ fluidsynth: { ...cfg, ...u } })} instrumentId={instrument.id} />;
    }

    // ── Sfizz (SFZ) ────────────────────────────────────────
    if (synthType === 'Sfizz') {
      const cfg = { ...DEFAULT_SFIZZ, ...(instrument.sfizz || {}) };
      return <SfizzControls config={cfg} onChange={(u) => onUpdate({ sfizz: { ...cfg, ...u } })} />;
    }

    // ── ZynAddSubFX ────────────────────────────────────────
    if (synthType === 'ZynAddSubFX') {
      const cfg = { ...DEFAULT_ZYNADDSUBFX, ...(instrument.zynaddsubfx || {}) };
      return <ZynAddSubFXControls config={cfg} onChange={(u) => onUpdate({ zynaddsubfx: { ...cfg, ...u } })} />;
    }

    // ── HivelyTracker ───────────────────────────────────────
    if (synthType === 'HivelySynth') {
      const cfg = deepMerge(DEFAULT_HIVELY, instrument.hively || {});
      return <HivelyControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdate({ hively: { ...cfg, ...u } })} />;
    }

    // ── JamCracker ──────────────────────────────────────────
    if (synthType === 'JamCrackerSynth') {
      const cfg = deepMerge(DEFAULT_JAMCRACKER, instrument.jamCracker || {});
      return <JamCrackerControls config={cfg} onChange={(u) => onUpdateLive('jamCracker', cfg, u)} />;
    }

    if (synthType === 'SunTronicSynth') {
      const cfg = instrument.sunTronic;
      if (!cfg) return <SunTronicTemplateSeed onSeed={(seed) => onUpdateLive('sunTronic', seed, {})} />;
      return <SunTronicSynthControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdateLive('sunTronic', cfg, u)} />;
    }

    // ── UADE tracker synths ─────────────────────────────────
    if (synthType === 'SoundMonSynth') {
      const cfg = deepMerge(DEFAULT_SOUNDMON, instrument.soundMon || {});
      return <SoundMonControls config={cfg} onChange={(u) => onUpdateLive('soundMon', cfg, u)} uadeChipRam={instrument.uadeChipRam} instrumentIndex={instrument.id - 1} />;
    }
    if (synthType === 'SidMonSynth' || synthType === 'SidMon2Synth') {
      const cfg = deepMerge(DEFAULT_SIDMON, instrument.sidMon || {});
      return <SidMonControls config={cfg} onChange={(u) => onUpdateLive('sidMon', cfg, u)} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'DigMugSynth') {
      const cfg = deepMerge(DEFAULT_DIGMUG, instrument.digMug || {});
      return <DigMugControls config={cfg} onChange={(u) => onUpdateLive('digMug', cfg, u)} uadeChipRam={instrument.uadeChipRam} instrumentIndex={(cfg.sampleIndex ?? 0) - 1} />;
    }
    if (synthType === 'JxsSynth') {
      return <JxsControls instrumentId={instrument.id} />;
    }
    if (synthType === 'SonicArrangerSynth') {
      const cfg = deepMerge(DEFAULT_SONIC_ARRANGER, instrument.sonicArranger || {});
      return <SonicArrangerControls config={cfg} onChange={(u) => onUpdateLive('sonicArranger', cfg, u)} instrumentIndex={instrument.id - 1} />;
    }
    if (synthType === 'InStereo2Synth') {
      const cfg = deepMerge(DEFAULT_INSTEREO2, instrument.inStereo2 || {});
      return <InStereo2Controls config={cfg} onChange={(u) => onUpdateLive('inStereo2', cfg, u)} instrumentIndex={(cfg.instrumentNumber ?? 0) - 1} />;
    }
    if (synthType === 'InStereo1Synth') {
      const cfg = deepMerge(DEFAULT_INSTEREO1, instrument.inStereo1 || {});
      return <InStereo2Controls config={cfg} onChange={(u) => onUpdateLive('inStereo1', cfg, u)} instrumentIndex={instrument.id - 1} inStereo1 />;
    }
    if (synthType === 'FCSynth') {
      const cfg = deepMerge(DEFAULT_FC, instrument.fc || {});
      return <FCControls config={cfg} onChange={(u) => onUpdateLive('fc', cfg, u)} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'DeltaMusic1Synth') {
      const cfg = deepMerge(DEFAULT_DELTAMUSIC1, instrument.deltaMusic1 || {});
      return <DeltaMusic1Controls config={cfg} onChange={(u) => onUpdateLive('deltaMusic1', cfg, u)} uadeChipRam={instrument.uadeChipRam} instrumentIndex={instrument.id - 1} />;
    }
    if (synthType === 'DeltaMusic2Synth') {
      const cfg = deepMerge(DEFAULT_DELTAMUSIC2, instrument.deltaMusic2 || {});
      return <DeltaMusic2Controls config={cfg} onChange={(u) => onUpdateLive('deltaMusic2', cfg, u)} uadeChipRam={instrument.uadeChipRam} instrumentIndex={instrument.id - 1} />;
    }
    if (synthType === 'FredSynth') {
      const cfg = deepMerge(DEFAULT_FRED, instrument.fred || {});
      return <FredControls config={cfg} onChange={(u) => onUpdateLive('fred', cfg, u)} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'TFMXSynth') {
      const cfg = deepMerge(DEFAULT_TFMX, instrument.tfmx || {});
      return <TFMXControls config={cfg} onChange={(c) => onUpdateLive('tfmx', {}, c)} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'OctaMEDSynth') {
      const cfg = deepMerge(DEFAULT_OCTAMED, instrument.octamed || {});
      return <OctaMEDControls config={cfg} onChange={(u) => onUpdateLive('octamed', cfg, u)} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'SidMon1Synth') {
      const cfg = deepMerge(DEFAULT_SIDMON1, instrument.sidmon1 || {});
      return <SidMon1Controls config={cfg} onChange={(u) => onUpdateLive('sidmon1', cfg, u)} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'HippelCoSoSynth') {
      const cfg = deepMerge(DEFAULT_HIPPEL_COSO, instrument.hippelCoso || {});
      return <HippelCoSoControls config={cfg} onChange={(u) => onUpdateLive('hippelCoso', cfg, u)} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'HippelStSynth') {
      return <HippelStControls instrument={instrument} onChange={onUpdate} />;
    }
    if (synthType === 'MedleySynth') {
      return <MedleyControls instrument={instrument} />;
    }
    if (synthType === 'GTUltraSynth') {
      const cfg = deepMerge(DEFAULT_GTULTRA, instrument.gtUltra || {});
      const controls = <GTUltraUnifiedControls config={cfg} onChange={(u) => {
        const next = { ...cfg, ...u };
        onUpdate({ gtUltra: next });
        pushGTUltraInstrument(instrument.id, next, u);
      }} />;
      // The DB303 voice panel works per SID chip, so it shows for every instrument of a song that has a SID 303 set.
      return songHasSid303() ? <><Sid303VoicePanel />{controls}</> : controls;
    }
    if (synthType === 'RobHubbardSynth') {
      const cfg = deepMerge(DEFAULT_ROB_HUBBARD, instrument.robHubbard || {});
      return <RobHubbardControls config={cfg} onChange={(u) => onUpdate({ robHubbard: { ...cfg, ...u } })} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'SteveTurnerSynth') {
      const cfg = deepMerge(DEFAULT_STEVE_TURNER, instrument.steveTurner || {});
      return <SteveTurnerControls config={cfg} onChange={(u) => onUpdate({ steveTurner: { ...cfg, ...u } })} instrumentIndex={instrument.id} />;
    }
    if (synthType === 'Narrator') {
      const cfg = { ...DEFAULT_NARRATOR, ...instrument.narrator };
      return <NarratorControls config={cfg} onChange={(u) => onUpdate({ narrator: { ...cfg, ...u } })} />;
    }
    if (synthType === 'MusicLineSynth') {
      return <MusicLineControls instrument={instrument} onChange={onUpdate} />;
    }
    if (synthType === 'DavidWhittakerSynth' || synthType === 'DavidWhittakerWasmSynth') {
      const cfg = deepMerge(DEFAULT_DAVID_WHITTAKER, instrument.davidWhittaker || {});
      return <DavidWhittakerControls config={cfg} onChange={(u) => onUpdate({ davidWhittaker: { ...cfg, ...u } })} uadeChipRam={instrument.uadeChipRam} />;
    }
    if (synthType === 'SymphonieSynth') {
      if (!instrument.symphonie) return <SymphonieTemplateSeed onSeed={(seed) => onUpdateLive('symphonie', seed, {})} />;
      const cfg = deepMerge(DEFAULT_SYMPHONIE, instrument.symphonie || {});
      return <SymphonieControls config={cfg} instrumentIndex={instrument.id - 1} onChange={(u) => onUpdateLive('symphonie', cfg, u)} />;
    }
    if (synthType === 'FuturePlayerSynth') {
      const cfg = deepMerge(DEFAULT_FUTUREPLAYER, instrument.futurePlayer || {});
      return <FuturePlayerControls config={cfg} onChange={(u) => onUpdateLive('futurePlayer', cfg, u)} />;
    }

    // ── UpRoughSoftsynth ────────────────────────────────────
    if (synthType === 'UpRoughSoftsynth') {
      const cfg = { ...DEFAULT_UPROUGH_SOFTSYNTH, ...(instrument.upRoughSoftsynth || {}) };
      return <UpRoughSoftsynthControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdate({ upRoughSoftsynth: { ...cfg, ...u } })} />;
    }

    // ── HarmonicSynth ───────────────────────────────────────
    if (synthType === 'HarmonicSynth') {
      const cfg = deepMerge(DEFAULT_HARMONIC_SYNTH_VAL, instrument.harmonicSynth || {});
      return <HarmonicSynthControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdate({ harmonicSynth: { ...cfg, ...u } })} />;
    }

    // ── ModularSynth ────────────────────────────────────────
    if (synthType === 'ModularSynth') {
      return <ModularSynthControls config={instrument} onChange={onUpdate} />;
    }

    // ── SunVox Modular ──────────────────────────────────────
    if (synthType === 'SunVoxModular') {
      return <SunVoxModularEditor config={instrument} onChange={onUpdate} />;
    }

    // ── VST-bridge synths ───────────────────────────────────
    if (synthType === 'TonewheelOrgan') {
      return <TonewheelOrganControls instrument={instrument} onChange={onUpdate} />;
    }
    if (synthType === 'Melodica') {
      return <MelodicaControls instrument={instrument} onChange={onUpdate} />;
    }
    if (synthType === 'Vital') {
      return <VitalControls instrument={instrument} onChange={onUpdate} />;
    }
    if (synthType === 'Odin2') {
      return <Odin2Controls instrument={instrument} onChange={onUpdate} />;
    }
    if (synthType === 'Surge') {
      return <SurgeControls instrument={instrument} onChange={onUpdate} />;
    }

    // ── WAM ─────────────────────────────────────────────────
    if (synthType === 'WAM') {
      return <WAMControls instrument={instrument} onChange={onUpdate} />;
    }

    // ── Buzzmachines ────────────────────────────────────────
    if (synthType === 'Buzzmachine' || synthType.startsWith('Buzz')) {
      return <BuzzmachineControls config={instrument} onChange={onUpdate} />;
    }

    // ── VSTBridge (generic) ─────────────────────────────────
    if (SYNTH_REGISTRY.has(synthType)) {
      return <VSTBridgePanel instrument={instrument} onChange={onUpdate} />;
    }

    // ── Fairlight CMI IIx (dedicated editor) ──────────────
    if (synthType === 'MAMECMI') {
      return (
        <CMIControls
          synthType={synthType}
          parameters={(instrument.parameters || {}) as Record<string, number | string>}
          instrumentId={instrument.id}
          onParamChange={handleChipParamChange}
          onTextChange={handleChipTextChange}
          onLoadPreset={handleChipPresetLoad}
        />
      );
    }

    // ── MAME Chip synths ────────────────────────────────────
    if (isMAMEChipType(synthType)) {
      return (
        <ChipSynthControls
          synthType={synthType}
          parameters={(instrument.parameters || {}) as Record<string, number | string>}
          instrumentId={instrument.id}
          onParamChange={handleChipParamChange}
          onTextChange={handleChipTextChange}
          onLoadPreset={handleChipPresetLoad}
        />
      );
    }

    // ── MAME VFX/DOC ────────────────────────────────────────
    if (synthType === 'MAMEVFX' || synthType === 'MAMEDOC') {
      const defaultCfg = synthType === 'MAMEVFX' ? DEFAULT_MAME_VFX : DEFAULT_MAME_DOC;
      const cfg: MAMEConfig = instrument.mame || defaultCfg;
      return <MAMEControls config={cfg} handle={instrument.id} onChange={(u) => onUpdate({ mame: { ...cfg, ...u } })} />;
    }

    // ── Furnace chip synths ─────────────────────────────────
    if (synthType === 'Furnace' || synthType.startsWith('Furnace')) {
      const cfg = deepMerge(DEFAULT_FURNACE, instrument.furnace || {});
      return <FurnaceControls config={cfg} instrumentId={instrument.id} onChange={(u) => onUpdate({ furnace: { ...cfg, ...u } })} />;
    }

    // ── Descriptor-driven WASM replayer synths (same editor SynthTypeDispatcher shows) ──
    // ProTrekkr has its own editor, laid out like the original ProTrekkr synth screen
    if (synthType === 'ProTrekkrSynth') {
      return <ProTrekkrControls instrument={instrument} onChange={onUpdate} />;
    }
    if (WASM_FORMAT_DESCRIPTORS[synthType]) {
      return <WasmParamEditorWrapper synthType={synthType} instrument={instrument} onChange={onUpdate} />;
    }

    if (synthType === 'D50') {
      return <D50Controls config={instrument as unknown as Record<string, unknown>} onChange={(updates) => onUpdate(updates)} instrumentId={instrument.id} />;
    }

    // ── Synths with declarative layouts (DOMSynthPanel) ──
    // Covers demoscene synths, Retromulator synths, and any other with SynthPanelLayout
    {
      const declLayout = getInstrumentLayout(instrument);
      if (declLayout) {
        return (
          <DOMSynthPanel
            layout={declLayout}
            config={instrument as unknown as Record<string, unknown>}
            onChange={(updates) => onUpdate(updates)}
            instrumentId={instrument.id}
          />
        );
      }
    }

    // ── No dedicated controls — use fallback ──
    return null;
  })();

  // Sound Factory instruments (any synthType, usually Sampler) carry DefineInstr effect parameters: show them
  // beside whatever the type's own controls (or the generic fallback) are.
  const soundFactory = instrument.metadata?.soundFactoryInstrument
    ? <SoundFactoryControls instrument={instrument} onChange={onUpdate} />
    : null;

  if (!content && !soundFactory && !pt2Sample) return fallback ? <>{fallback}</> : null;

  // the open-firmware synths: the same View select (Editor / Full / Rack / Display) as their instrument editor
  const synthControls = content && hasVibeView(instrument.synthType)
    ? <OpenFirmwareView instrument={instrument} compact>{content}</OpenFirmwareView>
    : content ?? fallback;

  return (
    <Suspense fallback={<LoadingFallback />}>
      {pt2Sample && (
        <div className="flex justify-end px-2 pt-1">
          <HardwareUIToggle
            uiMode={modSampleSimpleUI ? 'simple' : 'hardware'}
            setUIMode={(mode) => setModSampleSimpleUI(mode === 'simple')}
          />
        </div>
      )}
      {synthControls}
      {soundFactory}
    </Suspense>
  );
};

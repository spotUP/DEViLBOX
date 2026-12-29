/**
 * Effect editor index — dispatcher, EFFECT_EDITORS map, and wrapper component
 */

import { effectDisplayName } from '@constants/unifiedEffects';
import React, { useContext } from 'react';
import { ShownEffectContext, ViewActiveContext, useViewActive } from '@hooks/useFrameGate';
import type { EffectConfig } from '@typedefs/instrument';
import {
  Zap,
  Waves,
  Clock,
  Radio,
  Gauge,
  Sliders,
  Music,
  ArrowLeftRight,
  Wind,
  Disc,
  X,
  Globe,
} from 'lucide-react';

// Re-export shared types
export type { VisualEffectEditorProps } from './shared';
import type { VisualEffectEditorProps } from './shared';

// Import all editors
import { DistortionEditor, ReverbEditor, DelayEditor, ChorusEditor, PhaserEditor, TremoloEditor, VibratoEditor } from './BasicEffectEditors';
import { AutoFilterEditor, CompressorEditor, EQ3Editor, FilterEditor, DubFilterEditor, SidechainCompressorEditor, MoogFilterEditor } from './FilterEffectEditors';
import { BiPhaseEditor, TapeSaturationEditor, VinylNoiseEditor, MVerbEditor, MadProfessorPlateEditor, DattorroPlateEditor, LeslieEditor, SpringReverbEditor, KissOfShameEditor } from './VintageEffectEditors';
import { AelapseEditor } from './AelapseEditor';
import { Fil4EqEditor } from './Fil4EqEditor';
import { SpaceyDelayerEditor, RETapeEchoEditor, SpaceEchoEditor, ToneArmEditor, TumultEditor } from './DelayVariantEditors';
import { TapeEchoEditor } from './TapeEchoEditor';
import { TapeEcho2Editor } from './TapeEcho2Editor';
import { CloudsEditor, WarpsEditor } from './CloudsWarpsEditors';
import { Bbe362Editor } from './Bbe362Editor';
import { LemusRatEditor } from './LemusRatEditor';
import { A3630Editor } from './A3630Editor';
import { AutoPannerEditor, AutoWahEditor, BitCrusherEditor, ChebyshevEditor, FrequencyShifterEditor, PitchShiftEditor, JCReverbEditor, StereoWidenerEditor } from './SpecializedEffectEditors';
import { VocoderEditor, AutoTuneEditor } from './VoiceEffectEditors';
import { TapeDegradationEditor, AmbientDelayEditor, ShimmerReverbEditor, GranularFreezeEditor } from './AdditionalEffectEditors';
import { NeuralEditor } from './NeuralEditor';
import { ReBirthDistortionEditor, ReBirthDelayEditor, ReBirthCompressorEditor, ReBirthPatternFilterEditor } from './RebirthEffectEditors';
import { GenericEffectEditor, WAMEffectEditor } from './WAMEffectEditor';
import { EffectPresetSelector } from './EffectPresetSelector';
import { EffectPageBareContext } from '../effectPageChrome';
import { HiddenKnobChangeContext } from '@components/controls/knobHidden';
import { Button } from '@components/ui/Button';

// Zynthian-ported dynamics editors
import {
  NoiseGateEditor, LimiterEditor, MonoCompEditor, ExpanderEditor, ClipperEditor,
  DeEsserEditor, MultibandCompEditor, TransientDesignerEditor, DynamicsProcEditor,
  X42CompEditor, GOTTCompEditor, SidechainGateEditor, SidechainLimiterEditor,
  MultibandGateEditor, MultibandLimiterEditor, MaximizerEditor, AGCEditor,
  BeatBreatherEditor, DuckaEditor, PandaEditor, MultibandClipperEditor,
  MultibandDynamicsEditor, MultibandExpanderEditor,
} from './DynamicsEditors';

// Zynthian-ported distortion/saturation editors
import {
  OverdriveEditor, SaturatorEditor, ExciterEditor, AutoSatEditor, SatmaEditor,
  DistortionShaperEditor, TubeAmpEditor, CabinetSimEditor, DrivaEditor, BassEnhancerEditor,
  SwedishChainsawEditor,
} from './DistortionSatEditors';

// Zynthian-ported EQ, modulation, reverb, delay, stereo, creative editors
import {
  ParametricEQEditor, EQ5BandEditor, ZamEQ2Editor, PhonoFilterEditor, AmigaSoundEnhancerEditor, DynamicEQEditor, ResonanceTamerEditor, KuizaEditor,
  FlangerEditor, JunoChorusEditor, MultiChorusEditor, CalfPhaserEditor, PulsatorEditor, RingModEditor,
  DragonflyHallEditor, DragonflyPlateEditor, DragonflyRoomEditor, EarlyReflectionsEditor, RoomyEditor,
  ReverseDelayEditor, VintageDelayEditor, ArtisticDelayEditor, SlapbackDelayEditor, ZamDelayEditor, DellaEditor,
  BinauralPannerEditor, HaasEnhancerEditor, MultiSpreadEditor, MultibandEnhancerEditor, VihdaEditor,
  MashaEditor, BittaEditor, VinylEditor,
  EQ8BandEditor, EQ12BandEditor, GEQ31Editor,
} from './EQModReverbEditors';

// Re-export all editors
export { DistortionEditor, ReverbEditor, DelayEditor, ChorusEditor, PhaserEditor, TremoloEditor, VibratoEditor } from './BasicEffectEditors';
export { AutoFilterEditor, CompressorEditor, EQ3Editor, FilterEditor, DubFilterEditor, SidechainCompressorEditor, MoogFilterEditor } from './FilterEffectEditors';
export { BiPhaseEditor, TapeSaturationEditor, VinylNoiseEditor, MVerbEditor, MadProfessorPlateEditor, DattorroPlateEditor, LeslieEditor, SpringReverbEditor, KissOfShameEditor } from './VintageEffectEditors';
export { SpaceyDelayerEditor, RETapeEchoEditor, SpaceEchoEditor, ToneArmEditor, TumultEditor } from './DelayVariantEditors';
export { TapeEcho2Editor } from './TapeEcho2Editor';
export { CloudsEditor, WarpsEditor } from './CloudsWarpsEditors';
export { Bbe362Editor } from './Bbe362Editor';
export { LemusRatEditor } from './LemusRatEditor';
export { A3630Editor } from './A3630Editor';
export { AutoPannerEditor, AutoWahEditor, BitCrusherEditor, ChebyshevEditor, FrequencyShifterEditor, PitchShiftEditor, JCReverbEditor, StereoWidenerEditor } from './SpecializedEffectEditors';
export { VocoderEditor, AutoTuneEditor } from './VoiceEffectEditors';
export { TapeDegradationEditor, AmbientDelayEditor, ShimmerReverbEditor, GranularFreezeEditor } from './AdditionalEffectEditors';
export { GenericEffectEditor, WAMEffectEditor } from './WAMEffectEditor';

// ============================================================================
// EFFECT EDITOR FACTORY
// ============================================================================

const EFFECT_EDITORS: Record<string, React.FC<VisualEffectEditorProps>> = {
  Distortion: DistortionEditor,
  Reverb: ReverbEditor,
  Delay: DelayEditor,
  FeedbackDelay: DelayEditor,
  PingPongDelay: DelayEditor,
  Chorus: ChorusEditor,
  Phaser: PhaserEditor,
  Tremolo: TremoloEditor,
  Vibrato: VibratoEditor,
  AutoFilter: AutoFilterEditor,
  AutoPanner: AutoPannerEditor,
  AutoWah: AutoWahEditor,
  BitCrusher: BitCrusherEditor,
  Chebyshev: ChebyshevEditor,
  FrequencyShifter: FrequencyShifterEditor,
  PitchShift: PitchShiftEditor,
  Compressor: CompressorEditor,
  EQ3: EQ3Editor,
  Filter: FilterEditor,
  JCReverb: JCReverbEditor,
  StereoWidener: StereoWidenerEditor,
  SpaceEcho: SpaceEchoEditor,
  BiPhase: BiPhaseEditor,
  DubFilter: DubFilterEditor,
  TapeSaturation: TapeSaturationEditor,
  Tumult: TumultEditor,
  VinylNoise: VinylNoiseEditor,
  ToneArm: ToneArmEditor,
  TapeSimulator: KissOfShameEditor,
  SidechainCompressor: SidechainCompressorEditor,
  SpaceyDelayer: SpaceyDelayerEditor,
  RETapeEcho: RETapeEchoEditor,
  TapeDelay: TapeEchoEditor,
  TapeEcho2: TapeEcho2Editor,
  MoogFilter: MoogFilterEditor,
  Vocoder: VocoderEditor,
  AutoTune: AutoTuneEditor,
  MVerb: MVerbEditor,
  MadProfessorPlate: MadProfessorPlateEditor,
  DattorroPlate: DattorroPlateEditor,
  Leslie: LeslieEditor,
  SpringReverb: SpringReverbEditor,
  Aelapse: AelapseEditor,
  Fil4EQ: Fil4EqEditor,
  TapeDegradation: TapeDegradationEditor,
  AmbientDelay: AmbientDelayEditor,
  ShimmerReverb: ShimmerReverbEditor,
  GranularFreeze: GranularFreezeEditor,
  Clouds: CloudsEditor,
  Warps: WarpsEditor,
  LemusBbe362: Bbe362Editor,
  LemusRat: LemusRatEditor,
  LemusA3630: A3630Editor,
  // Zynthian-ported dynamics effects
  NoiseGate: NoiseGateEditor,
  Limiter: LimiterEditor,
  MonoComp: MonoCompEditor,
  Expander: ExpanderEditor,
  Clipper: ClipperEditor,
  ReRebirthDistortion: ReBirthDistortionEditor,
  ReRebirthDelay: ReBirthDelayEditor,
  ReRebirthCompressor: ReBirthCompressorEditor,
  ReRebirthPatternFilter: ReBirthPatternFilterEditor,
  DeEsser: DeEsserEditor,
  MultibandComp: MultibandCompEditor,
  TransientDesigner: TransientDesignerEditor,
  DynamicsProc: DynamicsProcEditor,
  X42Comp: X42CompEditor,
  GOTTComp: GOTTCompEditor,
  SidechainGate: SidechainGateEditor,
  SidechainLimiter: SidechainLimiterEditor,
  MultibandGate: MultibandGateEditor,
  MultibandLimiter: MultibandLimiterEditor,
  Maximizer: MaximizerEditor,
  AGC: AGCEditor,
  BeatBreather: BeatBreatherEditor,
  Ducka: DuckaEditor,
  Panda: PandaEditor,
  MultibandClipper: MultibandClipperEditor,
  MultibandDynamics: MultibandDynamicsEditor,
  MultibandExpander: MultibandExpanderEditor,
  // Zynthian-ported distortion/saturation effects
  Overdrive: OverdriveEditor,
  Saturator: SaturatorEditor,
  Exciter: ExciterEditor,
  AutoSat: AutoSatEditor,
  Satma: SatmaEditor,
  DistortionShaper: DistortionShaperEditor,
  TubeAmp: TubeAmpEditor,
  CabinetSim: CabinetSimEditor,
  Driva: DrivaEditor,
  BassEnhancer: BassEnhancerEditor,
  SwedishChainsaw: SwedishChainsawEditor,
  // Zynthian-ported EQ effects
  ParametricEQ: ParametricEQEditor,
  EQ5Band: EQ5BandEditor,
  EQ8Band: EQ8BandEditor,
  EQ12Band: EQ12BandEditor,
  GEQ31: GEQ31Editor,
  ZamEQ2: ZamEQ2Editor,
  PhonoFilter: PhonoFilterEditor,
  AmigaSoundEnhancer: AmigaSoundEnhancerEditor,
  DynamicEQ: DynamicEQEditor,
  ResonanceTamer: ResonanceTamerEditor,
  Kuiza: KuizaEditor,
  // Zynthian-ported modulation effects
  Flanger: FlangerEditor,
  JunoChorus: JunoChorusEditor,
  MultiChorus: MultiChorusEditor,
  CalfPhaser: CalfPhaserEditor,
  Pulsator: PulsatorEditor,
  RingMod: RingModEditor,
  // Zynthian-ported reverb/delay effects
  DragonflyHall: DragonflyHallEditor,
  DragonflyPlate: DragonflyPlateEditor,
  DragonflyRoom: DragonflyRoomEditor,
  EarlyReflections: EarlyReflectionsEditor,
  Roomy: RoomyEditor,
  ReverseDelay: ReverseDelayEditor,
  VintageDelay: VintageDelayEditor,
  ArtisticDelay: ArtisticDelayEditor,
  SlapbackDelay: SlapbackDelayEditor,
  ZamDelay: ZamDelayEditor,
  Della: DellaEditor,
  // Zynthian-ported stereo/spatial effects
  BinauralPanner: BinauralPannerEditor,
  HaasEnhancer: HaasEnhancerEditor,
  MultiSpread: MultiSpreadEditor,
  MultibandEnhancer: MultibandEnhancerEditor,
  Vihda: VihdaEditor,
  // Zynthian-ported creative/lo-fi effects
  Masha: MashaEditor,
  Bitta: BittaEditor,
  Vinyl: VinylEditor,
  // Neural/GuitarML AI amp models
  Neural: NeuralEditor,
  // WAM 2.0 effects — embed native plugin GUI
  WAMBigMuff: WAMEffectEditor,
  WAMTS9: WAMEffectEditor,
  WAMDistoMachine: WAMEffectEditor,
  WAMQuadraFuzz: WAMEffectEditor,
  WAMVoxAmp: WAMEffectEditor,
  WAMStonePhaser: WAMEffectEditor,
  WAMPingPongDelay: WAMEffectEditor,
  WAMFaustDelay: WAMEffectEditor,
  WAMPitchShifter: WAMEffectEditor,
  WAMGraphicEQ: WAMEffectEditor,
  WAMPedalboard: WAMEffectEditor,
};

/**
 * Get the appropriate visual editor for an effect type
 */
// eslint-disable-next-line react-refresh/only-export-components
export function getVisualEffectEditor(effectType: string): React.FC<VisualEffectEditorProps> {
  return EFFECT_EDITORS[effectType] || GenericEffectEditor;
}

// ============================================================================
// MAIN VISUAL EFFECT EDITOR WRAPPER
// ============================================================================

interface VisualEffectEditorWrapperProps {
  effect: EffectConfig;
  onUpdateParameter: (key: string, value: number | string) => void;
  onUpdateParameters?: (params: Record<string, number | string>) => void;
  onUpdateWet: (wet: number) => void;
  onClose?: () => void;
  /** The whole chain is switched off (master effects bypassed): the header must not say Active. */
  chainOff?: boolean;
}

/**
 * The pedal enclosure every generic effect editor sits in. It takes the current
 * look (panel surface, edge, accent) rather than a per-effect hue: these editors
 * model no real device, so nothing about them is device artwork (EDTOK-ARTWORK-DECISION).
 */
// eslint-disable-next-line react-refresh/only-export-components
export const EFFECT_ENCLOSURE = {
  bg: 'var(--ft-panel-bg, var(--color-bg-secondary))',
  accent: 'var(--color-accent)',
  border: 'var(--ft-panel-border, var(--color-border))',
} as const;

/** 3D pedal enclosure shadows; format looks drop them (--ft-soft-shadow, treatment-tokens.css) */
// eslint-disable-next-line react-refresh/only-export-components
export const ENCLOSURE_SHADOW = `var(--ft-soft-shadow, ${[
  '0 6px 16px rgba(0,0,0,0.5)',
  '0 2px 4px rgba(0,0,0,0.7)',
  'inset 0 1px 0 rgba(255,255,255,0.06)',
  'inset 0 -1px 0 rgba(0,0,0,0.4)',
].join(', ')})`;

/** Resolves and renders the correct sub-editor for the given effect type */
const EffectEditorDispatch: React.FC<VisualEffectEditorProps & { effectType: string }> = ({
  effectType,
  ...props
}) => {
  const Editor = EFFECT_EDITORS[effectType] || GenericEffectEditor;
  // An editor behind another tab stops its scopes: each of their frames renders the whole editor.
  const shownId = useContext(ShownEffectContext);
  const active = useViewActive() && (shownId === null || shownId === props.effect.id);
  return <ViewActiveContext.Provider value={active}><Editor {...props} /></ViewActiveContext.Provider>;
};

export const VisualEffectEditorWrapper: React.FC<VisualEffectEditorWrapperProps> = ({
  effect,
  onUpdateParameter,
  onUpdateParameters,
  onUpdateWet,
  onClose,
  chainOff = false,
}) => {
  const heard = effect.enabled && !chainOff;
  const bare = useContext(EffectPageBareContext);

  // Icon mapping
  const iconMap: Record<string, React.ReactNode> = {
    Distortion: <Zap size={18} className="text-text-primary" />,
    Reverb: <Waves size={18} className="text-text-primary" />,
    JCReverb: <Waves size={18} className="text-text-primary" />,
    Delay: <Clock size={18} className="text-text-primary" />,
    FeedbackDelay: <Clock size={18} className="text-text-primary" />,
    PingPongDelay: <Clock size={18} className="text-text-primary" />,
    Chorus: <Radio size={18} className="text-text-primary" />,
    Phaser: <Radio size={18} className="text-text-primary" />,
    Tremolo: <Wind size={18} className="text-text-primary" />,
    Vibrato: <Wind size={18} className="text-text-primary" />,
    Compressor: <Gauge size={18} className="text-text-primary" />,
    EQ3: <Sliders size={18} className="text-text-primary" />,
    Filter: <Sliders size={18} className="text-text-primary" />,
    StereoWidener: <ArrowLeftRight size={18} className="text-text-primary" />,
    SpaceyDelayer: <Clock size={18} className="text-text-primary" />,
    SpaceEcho: <Waves size={18} className="text-text-primary" />,
    BiPhase: <Radio size={18} className="text-text-primary" />,
    DubFilter: <Sliders size={18} className="text-text-primary" />,
    TapeSaturation: <Zap size={18} className="text-text-primary" />,
    Tumult: <Radio size={18} className="text-text-primary" />,
    VinylNoise: <Disc size={18} className="text-text-primary" />,
    ToneArm: <Disc size={18} className="text-text-primary" />,
    SidechainCompressor: <Gauge size={18} className="text-text-primary" />,
    RETapeEcho: <Disc size={18} className="text-text-primary" />,
    TapeEcho2: <Disc size={18} className="text-text-primary" />,
    Clouds: <Waves size={18} className="text-text-primary" />,
    Warps: <Radio size={18} className="text-text-primary" />,
    LemusBbe362: <Sliders size={18} className="text-text-primary" />,
    LemusRat: <Zap size={18} className="text-text-primary" />,
    LemusA3630: <Gauge size={18} className="text-text-primary" />,
    TapeSimulator: <Disc size={18} className="text-text-primary" />,
    TapeDelay: <Clock size={18} className="text-text-primary" />,
    MoogFilter: <Sliders size={18} className="text-text-primary" />,
    MVerb: <Waves size={18} className="text-text-primary" />,
    MadProfessorPlate: <Waves size={18} className="text-text-primary" />,
    DattorroPlate: <Waves size={18} className="text-text-primary" />,
    Leslie: <Radio size={18} className="text-text-primary" />,
    SpringReverb: <Waves size={18} className="text-text-primary" />,
    // WAM 2.0 effects
    WAMBigMuff: <Globe size={18} className="text-text-primary" />,
    WAMTS9: <Globe size={18} className="text-text-primary" />,
    WAMDistoMachine: <Globe size={18} className="text-text-primary" />,
    WAMQuadraFuzz: <Globe size={18} className="text-text-primary" />,
    WAMVoxAmp: <Globe size={18} className="text-text-primary" />,
    WAMStonePhaser: <Globe size={18} className="text-text-primary" />,
    WAMPingPongDelay: <Globe size={18} className="text-text-primary" />,
    WAMFaustDelay: <Globe size={18} className="text-text-primary" />,
    WAMPitchShifter: <Globe size={18} className="text-text-primary" />,
    WAMGraphicEQ: <Globe size={18} className="text-text-primary" />,
    WAMPedalboard: <Globe size={18} className="text-text-primary" />,
    // ── WASM Dynamics ──
    NoiseGate: <Gauge size={18} className="text-text-primary" />,
    Limiter: <Gauge size={18} className="text-text-primary" />,
    DeEsser: <Gauge size={18} className="text-text-primary" />,
    MultibandComp: <Gauge size={18} className="text-text-primary" />,
    TransientDesigner: <Gauge size={18} className="text-text-primary" />,
    Expander: <Gauge size={18} className="text-text-primary" />,
    MonoComp: <Gauge size={18} className="text-text-primary" />,
    SidechainGate: <Gauge size={18} className="text-text-primary" />,
    MultibandGate: <Gauge size={18} className="text-text-primary" />,
    MultibandLimiter: <Gauge size={18} className="text-text-primary" />,
    SidechainLimiter: <Gauge size={18} className="text-text-primary" />,
    Clipper: <Gauge size={18} className="text-text-primary" />,
    ReRebirthDistortion: <Gauge size={18} className="text-text-primary" />,
    ReRebirthDelay: <Gauge size={18} className="text-text-primary" />,
    ReRebirthCompressor: <Gauge size={18} className="text-text-primary" />,
    ReRebirthPatternFilter: <Gauge size={18} className="text-text-primary" />,
    DynamicsProc: <Gauge size={18} className="text-text-primary" />,
    X42Comp: <Gauge size={18} className="text-text-primary" />,
    Ducka: <Gauge size={18} className="text-text-primary" />,
    BeatBreather: <Gauge size={18} className="text-text-primary" />,
    MultibandClipper: <Gauge size={18} className="text-text-primary" />,
    MultibandDynamics: <Gauge size={18} className="text-text-primary" />,
    MultibandExpander: <Gauge size={18} className="text-text-primary" />,
    GOTTComp: <Gauge size={18} className="text-text-primary" />,
    Maximizer: <Gauge size={18} className="text-text-primary" />,
    AGC: <Gauge size={18} className="text-text-primary" />,
    Panda: <Gauge size={18} className="text-text-primary" />,
    // ── WASM Distortion ──
    Overdrive: <Zap size={18} className="text-text-primary" />,
    CabinetSim: <Zap size={18} className="text-text-primary" />,
    TubeAmp: <Zap size={18} className="text-text-primary" />,
    Saturator: <Zap size={18} className="text-text-primary" />,
    Exciter: <Zap size={18} className="text-text-primary" />,
    AutoSat: <Zap size={18} className="text-text-primary" />,
    Satma: <Zap size={18} className="text-text-primary" />,
    DistortionShaper: <Zap size={18} className="text-text-primary" />,
    Driva: <Zap size={18} className="text-text-primary" />,
    // ── WASM Modulation ──
    Flanger: <Radio size={18} className="text-text-primary" />,
    RingMod: <Radio size={18} className="text-text-primary" />,
    JunoChorus: <Radio size={18} className="text-text-primary" />,
    Pulsator: <Radio size={18} className="text-text-primary" />,
    MultiChorus: <Radio size={18} className="text-text-primary" />,
    CalfPhaser: <Radio size={18} className="text-text-primary" />,
    // ── WASM Reverb & Delay ──
    DragonflyPlate: <Waves size={18} className="text-text-primary" />,
    DragonflyHall: <Waves size={18} className="text-text-primary" />,
    DragonflyRoom: <Waves size={18} className="text-text-primary" />,
    ReverseDelay: <Clock size={18} className="text-text-primary" />,
    VintageDelay: <Clock size={18} className="text-text-primary" />,
    ArtisticDelay: <Clock size={18} className="text-text-primary" />,
    SlapbackDelay: <Clock size={18} className="text-text-primary" />,
    ZamDelay: <Clock size={18} className="text-text-primary" />,
    EarlyReflections: <Waves size={18} className="text-text-primary" />,
    Della: <Clock size={18} className="text-text-primary" />,
    Roomy: <Waves size={18} className="text-text-primary" />,
    // ── WASM EQ & Filter ──
    Fil4EQ: <Sliders size={18} className="text-text-primary" />,
    ParametricEQ: <Sliders size={18} className="text-text-primary" />,
    BassEnhancer: <Sliders size={18} className="text-text-primary" />,
    EQ5Band: <Sliders size={18} className="text-text-primary" />,
    EQ8Band: <Sliders size={18} className="text-text-primary" />,
    EQ12Band: <Sliders size={18} className="text-text-primary" />,
    GEQ31: <Sliders size={18} className="text-text-primary" />,
    ZamEQ2: <Sliders size={18} className="text-text-primary" />,
    PhonoFilter: <Sliders size={18} className="text-text-primary" />,
    AmigaSoundEnhancer: <Sliders size={18} className="text-text-primary" />,
    DynamicEQ: <Sliders size={18} className="text-text-primary" />,
    Kuiza: <Sliders size={18} className="text-text-primary" />,
    // ── WASM Stereo & Spatial ──
    HaasEnhancer: <ArrowLeftRight size={18} className="text-text-primary" />,
    MultiSpread: <ArrowLeftRight size={18} className="text-text-primary" />,
    MultibandEnhancer: <ArrowLeftRight size={18} className="text-text-primary" />,
    BinauralPanner: <ArrowLeftRight size={18} className="text-text-primary" />,
    Vihda: <ArrowLeftRight size={18} className="text-text-primary" />,
    // ── WASM Creative / Lo-Fi ──
    Masha: <Radio size={18} className="text-text-primary" />,
    Vinyl: <Disc size={18} className="text-text-primary" />,
    Bitta: <Disc size={18} className="text-text-primary" />,
    // Neural/GuitarML AI amp models
    Neural: <Zap size={18} className="text-text-primary" />,
  };

  const effectType = effect.type ?? '';
  const enc = EFFECT_ENCLOSURE;
  const icon = iconMap[effectType] || <Music size={18} className="text-text-primary" />;
  const isWAM = effectType.startsWith('WAM');

  // The phone's effect page has the name, switch, mix and preset in its own top row: the controls alone, flat.
  if (bare && !isWAM) {
    return (
      <HiddenKnobChangeContext.Provider value={onUpdateWet}>
        <div data-effect-page-body="" className="effect-page-bare select-none">
          <EffectEditorDispatch
            effectType={effect.type}
            effect={effect}
            onUpdateParameter={onUpdateParameter}
            onUpdateParameters={onUpdateParameters}
            onUpdateWet={onUpdateWet}
          />
        </div>
      </HiddenKnobChangeContext.Provider>
    );
  }

  // WAM effects render only their native GUI — skip the pedal enclosure wrapper
  if (isWAM) {
    return (
      <div className="overflow-y-auto scrollbar-modern">
        <EffectEditorDispatch
          effectType={effect.type}
          effect={effect}
          onUpdateParameter={onUpdateParameter}
          onUpdateParameters={onUpdateParameters}
          onUpdateWet={onUpdateWet}
        />
      </div>
    );
  }

  return (
    <div
      className="synth-editor-container rounded-xl overflow-hidden select-none"
      style={{
        background: enc.bg,
        backgroundOrigin: 'border-box',
        border: `2px solid ${enc.border}`,
        boxShadow: ENCLOSURE_SHADOW,
      }}
    >
      {/* Pedal Header — icon, name, LED, status */}
      <div
        className="px-5 py-4 flex items-center justify-between"
        style={{
          background: 'var(--ft-soft-image, linear-gradient(180deg, rgba(255,255,255,0.03) 0%, transparent 100%))',
          borderBottom: `1px solid ${enc.border}`,
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="p-2 rounded-lg"
            style={{
              background: `var(--ft-soft-image, linear-gradient(135deg, color-mix(in srgb, ${enc.accent} 25%, transparent), color-mix(in srgb, ${enc.accent} 13%, transparent)))`,
              border: `1px solid color-mix(in srgb, ${enc.accent} 19%, transparent)`,
              boxShadow: `var(--ft-soft-shadow, 0 0 12px color-mix(in srgb, ${enc.accent} 8%, transparent))`,
            }}
          >
            {icon}
          </div>
          <div>
            <h2 className="text-base font-black text-text-primary tracking-wide">
              {effectDisplayName(effect)}
            </h2>
            <div className="flex items-center gap-2 mt-0.5">
              {/* LED indicator */}
              <div
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  backgroundColor: heard ? 'var(--color-success)' : 'var(--color-bg-tertiary)',
                  boxShadow: heard
                    ? 'var(--ft-soft-shadow, 0 0 4px 1px color-mix(in srgb, var(--color-success) 50%, transparent))'
                    : 'var(--ft-soft-shadow, inset 0 1px 2px rgba(0,0,0,0.5))',
                  transition: 'all 0.3s ease',
                }}
              />
              <p className="text-[11px] text-text-secondary font-medium">
                {heard ? 'Active' : effect.enabled ? 'Not heard' : 'Bypassed'} | Mix: {effect.wet}%
              </p>
              <EffectPresetSelector
                effect={effect}
                onApply={onUpdateParameters}
                onUpdateParameter={onUpdateParameter}
              />
            </div>
          </div>
        </div>
        {onClose && (
          <Button variant="icon" size="icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        )}
      </div>

      {/* Editor Content */}
      <div className="flex-1 min-h-0 p-4 overflow-y-auto scrollbar-modern">
        <EffectEditorDispatch
          effectType={effect.type}
          effect={effect}
          onUpdateParameter={onUpdateParameter}
          onUpdateParameters={onUpdateParameters}
          onUpdateWet={onUpdateWet}
        />
      </div>
    </div>
  );
};

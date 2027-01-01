/**
 * UnifiedInstrumentEditor - Unified template for all instrument types
 *
 * Provides consistent UX across all instrument types by using:
 * - EditorHeader for common header (synth dropdown, visualization, level meter)
 * - Dynamic control rendering based on synthType
 * - Standardized tab system for all editors
 *
 * This replaces the separate editor components with a single unified component
 * that imports specialized controls as needed.
 */

import React, { useState, useCallback, useContext, useEffect, useRef } from 'react';
import { romEditorOpened } from '@stores/useRomDialogStore';
import { RomMissingNotice } from '../shared/RomMissingNotice';
import { getInstrumentSynthInfo } from '@constants/synthCategories/helpers';
import { useColumnBalance } from '@/hooks/useColumnBalance';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { rebuildStoredEffects } from '../presets/rebuildStoredEffects';
import { EditorHeader, EditorWithMacros, type VizMode } from '../shared/EditorHeader';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import { lemusTableOf } from '@engine/lemus/lemusMachines';
import { useInstrumentStore } from '@stores';
import { useCheeseCutterStore } from '@stores/useCheeseCutterStore';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { isMAMEChipType } from '@constants/chipParameters';

// Import the tab content renderers from VisualSynthEditor
import { renderAllSections } from './VisualSynthEditorContent';

// Import hardware UI components (lightweight, always needed for detection)
import { HardwareUIWrapper, hasHardwareUI, hardwareUIIsDefault, panelIsPluginWindow } from '../hardware/HardwareUIWrapper';
import { hasGenericPanel } from '../hardware/GenericHardware';

// Extracted sub-modules
import { SynthTypeDispatcher, type EditorMode } from './SynthTypeDispatcher';
import { getInstrumentLayout, getSynthLayout } from '@/constants/synthLayouts';

import { HardwareUIToggle } from './HardwareUIToggle';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { instrumentTouchLayout } from '../mobile/instrumentTouchLayout';
import { PhoneSectionTabs } from '../mobile/PhoneSectionTabs';
import { PhoneEditorTabsContext } from '../mobile/phoneEditorTabs';
import { openingUIMode } from '../mobile/knobsFirstOnAPhone';
// ============================================================================
// SYNTH TYPE CATEGORIZATION HELPERS
// ============================================================================

/** Check if synth type uses MAME editor */
function isMAMEType(synthType: SynthType): boolean {
  return ['MAMEVFX', 'MAMEDOC'].includes(synthType);
}

/** Check if synth type uses Furnace chip emulation editor */
function isFurnaceType(synthType: SynthType): boolean {
  return synthType === 'Furnace' || synthType.startsWith('Furnace');
}

/** Check if synth type uses Buzzmachine editor */
function isBuzzmachineType(synthType: SynthType): boolean {
  return synthType === 'Buzzmachine' || synthType.startsWith('Buzz');
}

/** Check if synth type uses Sample editor */
function isSampleType(synthType: SynthType): boolean {
  return ['Sampler', 'Player', 'DrumKit', 'ChiptuneModule'].includes(synthType);
}

/** Check if synth type is Dub Siren */
function isDubSirenType(synthType: SynthType): boolean {
  return synthType === 'DubSiren';
}

/** Check if synth type is Space Laser */
function isSpaceLaserType(synthType: SynthType): boolean {
  return synthType === 'SpaceLaser';
}

/** Check if synth type is V2 */
function isV2Type(synthType: SynthType): boolean {
  return synthType === 'V2' || synthType === 'V2Speech';
}

/** Check if synth type is Synare */
function isSynareType(synthType: SynthType): boolean {
  return synthType === 'Synare';
}

/** Check if synth type is HivelyTracker */
function isHivelyType(synthType: SynthType): boolean {
  return synthType === 'HivelySynth';
}

/** Check if synth type is GTUltra */
function isGTUltraType(synthType: SynthType): boolean {
  return synthType === 'GTUltraSynth';
}

/** Check if synth type is SoundMon II */
function isSoundMonType(synthType: SynthType): boolean {
  return synthType === 'SoundMonSynth';
}

/** Check if synth type is SidMon II */
function isSidMonType(synthType: SynthType): boolean {
  return synthType === 'SidMonSynth' || synthType === 'SidMon2Synth';
}

/** Check if synth type is Ron Klaren */
function isRonKlarenType(synthType: SynthType): boolean {
  return synthType === 'RonKlarenSynth';
}

/** Check if synth type is Digital Mugician */
function isDigMugType(synthType: SynthType): boolean {
  return synthType === 'DigMugSynth';
}

/** Check if synth type is Future Composer */
function isFCType(synthType: SynthType): boolean {
  return synthType === 'FCSynth' || synthType === 'FutureComposerWasmSynth';
}

/** Check if synth type is Delta Music 1.0 */
function isDeltaMusic1Type(synthType: SynthType): boolean {
  return synthType === 'DeltaMusic1Synth';
}

/** Check if synth type is Delta Music 2.0 */
function isDeltaMusic2Type(synthType: SynthType): boolean {
  return synthType === 'DeltaMusic2Synth';
}

/** Check if synth type is Fred Editor */
function isFredType(synthType: SynthType): boolean {
  return synthType === 'FredSynth';
}

/** Check if synth type is TFMX */
function isTFMXType(synthType: SynthType): boolean {
  return synthType === 'TFMXSynth';
}

/** Check if synth type is Sonic Arranger */
function isJxsType(synthType: SynthType): boolean {
  return synthType === 'JxsSynth' || synthType === 'JxsWasmSynth';
}
function isSonicArrangerType(synthType: SynthType): boolean {
  return synthType === 'SonicArrangerSynth';
}

/** Check if synth type is OPL3/AdLib */
function isOPL3Type(synthType: SynthType): boolean {
  return synthType === 'OPL3';
}

/** Check if synth type is InStereo! 2.0 or 1.0 */
function isInStereo2Type(synthType: SynthType): boolean {
  return synthType === 'InStereo2Synth' || synthType === 'InStereo1Synth' || synthType === 'InStereo1WasmSynth';
}

/**
 * Format editors for instruments whose synthType the import route flattened to a
 * playback wrapper ('Sampler' on a dedicated engine, 'UADEEditableSynth' on UADE)
 * while the parsed per-format config stayed on the instrument (Ron Klaren,
 * JamCracker PCM, Fred PCM, Delta Music 2 PCM). The config decides, not the wrapper.
 */
function flattenedFormatEditorMode(
  instrument: Pick<InstrumentConfig, 'ronKlaren' | 'synTracker' | 'aProSys' | 'jamCracker' | 'fred' | 'deltaMusic2'>,
): EditorMode | null {
  if (instrument.ronKlaren) return 'ronklaren';
  if (instrument.synTracker) return 'syntracker';
  if (instrument.aProSys) return 'aprosys';
  if (instrument.jamCracker) return 'jamcracker';
  if (instrument.fred) return 'fred';
  if (instrument.deltaMusic2) return 'deltamusic2';
  return null;
}

/** Get the editor mode for an instrument (exported for the dispatch test) */
// eslint-disable-next-line react-refresh/only-export-components
export function getEditorMode(
  instrument: Pick<InstrumentConfig, 'synthType' | 'xrns' | 'ronKlaren' | 'synTracker' | 'aProSys' | 'amigaHybrid' | 'jamCracker' | 'fred' | 'deltaMusic2'>,
): EditorMode {
  const { synthType } = instrument;
  if (synthType === 'Sampler' || synthType === 'UADEEditableSynth') {
    const formatMode = flattenedFormatEditorMode(instrument);
    if (formatMode) return formatMode;
  }
  if (synthType === 'TB303' || synthType === 'Buzz3o3' || synthType === 'Buzz3o3DF') return 'tb303';
  if (isFurnaceType(synthType)) return 'furnace';
  if (isBuzzmachineType(synthType)) return 'buzzmachine';
  if (isSampleType(synthType)) return 'sample';
  if (isDubSirenType(synthType)) return 'dubsiren';
  if (isSpaceLaserType(synthType)) return 'spacelaser';
  if (synthType === 'GranularSynth') return 'granular';
  if (isV2Type(synthType)) return 'v2';
  if (synthType === 'Sam') return 'sam';
  if (synthType === 'Narrator') return 'narrator';
  if (synthType === 'PinkTrombone') return 'pinktrombone';
  if (synthType === 'DECtalk') return 'dectalk';
  if (isSynareType(synthType)) return 'synare';
  if (synthType === 'ReRebirth303') return 'rebirth303';
  if (synthType === 'ReRebirth808') return 'rebirth808';
  if (synthType === 'ReRebirth909') return 'rebirth909';
  if (synthType === 'Geonkick') return 'geonkick';
  if (isMAMEChipType(synthType)) return 'mamechip';
  if (isMAMEType(synthType)) return 'mame';
  // MdaEPiano/JX10/DX10 — fall through to 'layout' mode (knobs via DOMSynthPanel)
  if (synthType === 'DX7') return 'dexed';
  if (synthType === 'Sfizz') return 'sfizz';
  if (synthType === 'Braids') return 'braids';
  if (synthType === 'UpRoughTing') return 'uproughting';
  if (synthType === 'Plaits') return 'plaits';
  if (SynthRegistry.packageOf(synthType) || lemusTableOf(synthType)) return 'package';
  if (synthType === 'Elements') return 'elements';
  if (synthType === 'Rings') return 'rings';
  if (synthType === 'Lace') return 'lace';
  if (synthType === 'VibeHost') return 'vibeHost';
  if (synthType === 'Tulle') return 'tulle';
  if (synthType === 'Bass303') return 'bass303';
  if (synthType === 'DfdAcid') return 'dfdAcid';
  if (synthType === 'MiniTone303') return 'miniTone303';
  if (synthType === 'Atek303') return 'atek303';
  if (synthType === 'Chordism') return 'chordism';
  if (synthType === 'Monk') return 'monk';
  if (synthType === 'Fm1Dub') return 'fm1dub';
  if (synthType === 'Dubplate') return 'dubplate';
  if (synthType === 'KWasub') return 'kwasub';
  if (synthType === 'LoafBreaker') return 'loafbreaker';
  if (synthType === 'Fm1Amb') return 'fm1amb';
  // Zynthian synths with dedicated editors — must be above SYNTH_REGISTRY catch-all
  if (synthType === 'Monique') return 'moniqueSynth';
  if (synthType === 'VL1') return 'vl1Synth';
  // Amsynth: hardware UI WASM knobs don't respond (C++ rebuild needed), use layout mode
  // if (synthType === 'Amsynth') return 'amsynth' as EditorMode;
  // MdaEPiano/JX10/DX10, ToneAM, Raffo, CalfMono, SetBfree, SynthV1,
  // TalNoizeMaker, Aeolus, FluidSynth, ZynAddSubFX — fall through to 'layout' mode
  if (synthType === 'SawteethSynth') return 'sawteeth';
  if (synthType === 'FmplayerSynth') return 'fmplayer';
  if (synthType === 'EupminiSynth') return 'eupmini';
  // Phase 2 — WASM replayer formats with string-param instrument editors
  if (synthType === 'ActivisionProWasmSynth') return 'wasm-param';
  if (synthType === 'ActionamicsWasmSynth') return 'wasm-param';
  if (synthType === 'SoundMonWasmSynth') return 'wasm-param';
  if (synthType === 'SoundControlWasmSynth') return 'wasm-param';
  if (synthType === 'FaceTheMusicWasmSynth') return 'wasm-param';
  if (synthType === 'QuadraComposerWasmSynth') return 'wasm-param';
  if (synthType === 'MusicAssemblerSynth') return 'wasm-param';
  if (synthType === 'BenDaglishSynth') return 'wasm-param';
  if (synthType === 'ArtOfNoiseSynth') return 'wasm-param';
  if (synthType === 'T0astWasmSynth') return 'wasm-param';
  if (synthType === 'AxsWasmSynth') return 'wasm-param';
  if (synthType === 'BeRoTrackerWasmSynth') return 'wasm-param';
  if (synthType === 'RonKlarenWasmSynth') return 'wasm-param';
  // Sonix synth instruments get the first-class SonixControls editor. Sample-based
  // Sonix instruments keep synthType 'Sampler' (sample editor) — only the WASM-flagged
  // synth instruments are promoted to 'SonixSynth' by the param bridge.
  if (synthType === 'SonixSynth') return 'sonix';
  if (synthType === 'PxtoneSynth') return 'wasm-info';
  if (synthType === 'OrganyaSynth') return 'wasm-info';
  if (synthType === 'Sc68Synth') return 'wasm-info';
  if (synthType === 'ZxtuneSynth') return 'wasm-info';
  if (synthType === 'AyletSynth') return 'wasm-info';
  if (synthType === 'PiyoPiyoSynth') return 'wasm-info';
  if (synthType === 'TFMSynth') return 'wasm-info';
  if (synthType === 'PsgplaySynth') return 'wasm-info';
  if (synthType === 'GmeSynth') return 'wasm-info';
  if (synthType === 'S98Synth') return 'wasm-info';
  if (synthType === 'StoneTrackerSynth') return 'wasm-info';
  if (synthType === 'AmigaHybridSynth') return instrument.amigaHybrid ? 'amigahybrid' : 'wasm-info';
  if (synthType === 'EaglePlayerSynth') return 'wasm-info';
  if (synthType === 'NuadeSynth') return 'wasm-info';
  // A sound the player makes itself, or a silent record: the instrument's record is what the editor edits.
  if (instrument.aProSys && (synthType === 'AProSysSynth' || synthType === 'Synth')) return 'aprosys';
  if (synthType === 'AProSysSynth') return 'wasm-info';
  if (synthType === 'LMESynth' || synthType === 'GlueMonSynth' || synthType === 'MajorTomSynth' || synthType === 'RobHubbardSTSynth') return 'wasm-info';
  if (synthType === 'MusicMakerSynth') return 'wasm-info';
  if (synthType === 'IxalanceSynth') return 'wasm-info';
  if (synthType === 'CpsycleSynth') return 'wasm-info';
  if (synthType === 'ProTrekkrSynth') return 'wasm-param';
  if (synthType === 'PumaTrackerSynth') return 'wasm-info';
  if (synthType === 'HippelSynth') return 'wasm-info';
  if (synthType === 'Cinter4Synth') return 'cinter4';
  if (synthType === 'MdxminiSynth') return 'wasm-info';
  if (synthType === 'PmdminiSynth') return 'wasm-info';
  if (synthType === 'DssWasmSynth') return 'wasm-param';
  if (synthType === 'SynthesisWasmSynth') return 'wasm-param';
  if (synthType === 'SoundFactory2WasmSynth') return 'wasm-param';
  if (synthType === 'OktalyzerWasmSynth') return 'wasm-param';
  if (synthType === 'FredReplayerWasmSynth2') return 'wasm-param';
  if (synthType === 'GmcWasmSynth') return 'wasm-param';
  if (synthType === 'SoundFxWasmSynth') return 'wasm-param';
  if (synthType === 'VoodooWasmSynth') return 'wasm-param';
  if (synthType === 'BuzWasmSynth') return 'wasm-param';
  if (synthType === 'AsapSynth') return 'wasm-info';
  if (synthType === 'KlysSynth') return 'klystrack';
  if (synthType === 'QsfSynth') return 'wasm-info';
  if (synthType === 'GsfSynth') return 'wasm-info';
  if (synthType === 'UADESynth') return 'wasm-info';
  // UADEEditableSynth already has chip-RAM editing via UADE — falls through to existing handler
  if (synthType === 'PreTrackerSynth') return 'pretracker';
  if (isHivelyType(synthType)) return 'hively';
  if (isGTUltraType(synthType)) return 'gtultra';
  if (synthType === 'JamCrackerSynth') return 'jamcracker';
  if (synthType === 'SF2Synth') return 'sidfactory2';
  if (isSoundMonType(synthType)) return 'soundmon';
  if (synthType === 'MedleySynth') return 'medley';
  if (isSidMonType(synthType)) return 'sidmon';
  if (isRonKlarenType(synthType)) return 'ronklaren';
  if (isDigMugType(synthType)) return 'digmug';
  if (isSonicArrangerType(synthType)) return 'sonic-arranger';
  if (isJxsType(synthType)) return 'jxs';
  if (isInStereo2Type(synthType)) return 'instereo2';
  if (isFCType(synthType)) return 'fc';
  if (isDeltaMusic1Type(synthType)) return 'deltamusic1';
  if (isDeltaMusic2Type(synthType)) return 'deltamusic2';
  if (isFredType(synthType)) return 'fred';
  if (isTFMXType(synthType)) return 'tfmx';
  if (synthType === 'OctaMEDSynth') return 'octamed';
  if (synthType === 'SidMon1Synth') return 'sidmon1';
  if (synthType === 'HippelCoSoSynth') return 'hippelcoso';
  if (synthType === 'HippelStSynth') return 'hippelst';
  if (synthType === 'RobHubbardSynth') return 'robhubbard';
  if (synthType === 'SteveTurnerSynth') return 'steveturner';
  if (synthType === 'DavidWhittakerSynth' || synthType === 'DavidWhittakerWasmSynth') return 'davidwhittaker';
  if (synthType === 'FuturePlayerSynth') return 'futureplayer';
  if (synthType === 'SymphonieSynth') return 'symphonie';
  if (synthType === 'HarmonicSynth') return 'harmonicsynth';
  if (synthType === 'UpRoughSoftsynth') return 'uproughsoftsynth';
  if (synthType === 'ModularSynth') return 'modular';
  if (synthType === 'SunVoxModular') return 'sunvox-modular';
  if (synthType === 'WAM' || synthType.startsWith('WAM')) return 'wam';
  if (synthType === 'TonewheelOrgan') return 'tonewheelOrgan';
  if (synthType === 'Melodica') return 'melodica';
  if (synthType === 'Vital') return 'vital';
  if (synthType === 'Odin2') return 'odin2';
  if (synthType === 'Surge') return 'surge';
  if (synthType === 'SuperCollider') return 'supercollider';
  if (synthType === 'MusicLineSynth') return 'musicline';
  if (isOPL3Type(synthType)) return 'opl3';
  // The demoscene synths have real layouts (knobs and curves); the XRNS info panel is only for one without.
  if (synthType === 'WaveSabreSynth' || synthType === 'OidosSynth' || synthType === 'TunefishSynth') return getInstrumentLayout(instrument) ? 'layout' : 'xrns-synth';
  if (synthType === 'SunVoxSynth') return 'sunvox-synth';
  if (synthType === 'StartrekkerAMSynth') return 'startrekker-am';
  if (synthType === 'WobbleBass') return 'wobblebass';
  if (SYNTH_REGISTRY.has(synthType)) return 'vstbridge';
  // Catch-all: synths with declarative layout descriptors (TR909, C64SID, V2Speech, Open303, etc.)
  if (getSynthLayout(synthType)) return 'layout';
  return 'generic';
}

// ============================================================================
// UNIFIED INSTRUMENT EDITOR
// ============================================================================

interface UnifiedInstrumentEditorProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

/** Every synth editor renders through here, so the equal-height column pass and the macro panel are mounted once. */
export const UnifiedInstrumentEditor: React.FC<UnifiedInstrumentEditorProps> = (props) => {
  const rootRef = useRef<HTMLDivElement>(null);
  useColumnBalance(rootRef);
  // Phone: one section per tab. Tablet: two columns. Desktop: nothing added (instrumentTouchLayout.ts).
  const touch = instrumentTouchLayout(useResponsiveSafe());
  // An instrument whose ROM is missing asks for it when its editor comes on screen, not when the song loads.
  const instrumentId = props.instrument.id;
  useEffect(() => {
    romEditorOpened(instrumentId);
    return () => romEditorOpened(null);
  }, [instrumentId]);
  return (
    <div ref={rootRef} className={touch.touch ? `contents ${touch.className}` : 'contents'}>
      <EditorWithMacros instrument={props.instrument}>
        <PhoneSectionTabs enabled={touch.sections === 'tabs'} placeKey={`${props.instrument.id}:${props.instrument.synthType}`} synthName={`${getInstrumentSynthInfo(props.instrument).name} ${props.instrument.synthType}`}>
          {/* The view (hardware or simple) belongs to one instrument: without the key it stayed on for the next one. */}
          <RomMissingNotice instrumentId={instrumentId} />
          <UnifiedInstrumentEditorBody key={`${props.instrument.id}:${props.instrument.synthType}`} {...props} />
        </PhoneSectionTabs>
      </EditorWithMacros>
    </div>
  );
};

const UnifiedInstrumentEditorBody: React.FC<UnifiedInstrumentEditorProps> = ({
  instrument,
  onChange,
}) => {
  const [vizMode, setVizMode] = useState<VizMode>('oscilloscope');
  const [showHelp, setShowHelp] = useState(false);
  const [isBaking, setIsBaking] = useState(false);
  // Default to hardware UI if available, otherwise simple UI
  // On a phone the plugin-window synths open with their knobs (knobsFirstOnAPhone.ts)
  const phone = useContext(PhoneEditorTabsContext) !== null;
  const [uiMode, setUIMode] = useState<'simple' | 'hardware'>(() => openingUIMode(
    hardwareUIIsDefault(instrument.synthType)
      // The shared drawn panel stands only in the chip editor and the layout editor
      || (hasGenericPanel(instrument.synthType) && ['mamechip', 'layout'].includes(getEditorMode(instrument))),
    panelIsPluginWindow(instrument.synthType),
    phone,
  ));
  // Custom (purpose-built) vs Generic (auto-generated VSTBridge) UI for WASM synths with custom editors
  const [vstUiMode, setVstUiMode] = useState<'custom' | 'generic'>('custom');

  const bakeInstrument = useInstrumentStore((s) => s.bakeInstrument);
  const unbakeInstrument = useInstrumentStore((s) => s.unbakeInstrument);

  const handleChange = useCallback((updates: Partial<InstrumentConfig>) => {
    onChange(updates);
    // Every header preset dropdown ends here; the store alone does not put a preset's effects in the audio graph.
    if (updates.effects) void rebuildStoredEffects(instrument.id);
  }, [onChange, instrument.id]);

  const isBaked = !!instrument.metadata?.preservedSynth;

  const handleBake = async () => {
    setIsBaking(true);
    try {
      await bakeInstrument(instrument.id, 'lite');
    } finally {
      setIsBaking(false);
    }
  };

  const handleBakePro = async () => {
    setIsBaking(true);
    try {
      await bakeInstrument(instrument.id, 'pro');
    } finally {
      setIsBaking(false);
    }
  };

  const handleUnbake = () => {
    unbakeInstrument(instrument.id);
  };

  const cheeseCutterLoaded = useCheeseCutterStore(s => s.loaded);

  const synthEditorMode = getEditorMode(instrument);
  const editorMode: EditorMode = instrument.metadata?.mlSynthConfig
    ? 'musicline'
    : (cheeseCutterLoaded && instrument.synthType === 'C64SID')
      ? 'cheesecutter'
    // If synthType has a dedicated editor, use it even if sample data is attached
    // (Amiga synth formats attach waveform PCM for preview but should show synth editor)
    : (synthEditorMode !== 'generic' && synthEditorMode !== 'sample')
      ? synthEditorMode
      : (instrument.sample?.url || (instrument.parameters as Record<string, unknown>)?.sampleUrl)
        ? 'sample'
        : synthEditorMode;

  const { } = useInstrumentColors('#60a5fa');

  // ============================================================================
  // DISPATCH TO SYNTH-SPECIFIC EDITORS
  // ============================================================================
  if (editorMode !== 'generic') {
    return (
      <SynthTypeDispatcher
        editorMode={editorMode}
        instrument={instrument}
        handleChange={handleChange}
        onChange={onChange}
        vizMode={vizMode}
        setVizMode={setVizMode}
        uiMode={uiMode}
        setUIMode={setUIMode}
        vstUiMode={vstUiMode}
        setVstUiMode={setVstUiMode}
        isBaked={isBaked}
        isBaking={isBaking}
        handleBake={handleBake}
        handleBakePro={handleBakePro}
        handleUnbake={handleUnbake}
      />
    );
  }

  // ============================================================================
  // GENERIC SYNTH EDITOR (default)
  // ============================================================================
  const hasHardwareGeneric = hasHardwareUI(instrument.synthType);

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Common header with visualization */}
      <EditorHeader
        instrument={instrument}
        onChange={handleChange}
        vizMode={vizMode}
        onVizModeChange={setVizMode}
        showHelpButton={!hasHardwareGeneric}
        showHelp={showHelp}
        onHelpToggle={() => setShowHelp(!showHelp)}
        onBake={handleBake}
        onBakePro={handleBakePro}
        onUnbake={handleUnbake}
        isBaked={isBaked}
        isBaking={isBaking}
        customHeaderControls={
          hasHardwareGeneric ? (
            <HardwareUIToggle uiMode={uiMode} setUIMode={setUIMode} />
          ) : undefined
        }
      />

      {uiMode === 'hardware' && hasHardwareGeneric ? (
        /* Hardware UI Mode */
        <div className="synth-editor-content overflow-y-auto p-4 space-y-4">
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
        /* All-sections layout — compact two-column flow, no tabs */
        <>
          <div className="synth-editor-content overflow-y-auto">
            {renderAllSections(instrument, handleChange)}
          </div>
        </>
      )}
    </div>
  );
};

// ============================================================================
// GENERIC TAB CONTENT (imported from VisualSynthEditor logic)
// ============================================================================

export default UnifiedInstrumentEditor;


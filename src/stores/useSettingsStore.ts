/**
 * Settings Store - Global engine & audio configuration
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { persist } from 'zustand/middleware';

import { dropPersistedNuadeDefaults, EAGLE_RUNNER_PREF_KEYS } from '@/engine/nuade/nuadeRouting';
import type { FormatEngineChoice, UADEImportMode, FormatEnginePreferences } from '@/types/formatEngine';
import type { SidChipModelSetting, SidClockSetting, SidBufferSizeSetting } from '@/lib/sid/SIDHeaderParser';
import { registerSettingsStore } from './storeAccess';
import type { InstrumentColorMode } from './instrumentCategoryColors';
export type { FormatEngineChoice, UADEImportMode, FormatEnginePreferences };


/**
 * C64 SID player engine selection (5 engines available from DeepSID).
 */
export type SIDEngineType = 'jssid' | 'websid' | 'tinyrsid' | 'websidplay' | 'jsidplay2' | 'usplayer';


interface SettingsStore {
  // Engine Settings
  linearInterpolation: boolean; // Enable linear interpolation for sample playback
  masterTuning: number;      // Master tuning in Hz (default 440)

  // Format Engine Preferences
  formatEngine: FormatEnginePreferences;
  
  // C64 SID Engine
  sidEngine: SIDEngineType;  // Default SID player engine (usplayer recommended)
  /** SID Settings chip model: the header's ('auto') or a forced 6581 / 8580, for every SID engine. */
  sidChipModel: SidChipModelSetting;
  /** SID Settings clock: the header's ('auto') or a forced PAL / NTSC, for every SID engine and the DJ deck renders. */
  sidClockSpeed: SidClockSetting;
  /** SID Settings audio buffer: each engine's own size ('auto') or a forced ScriptProcessor size in frames. */
  sidBufferSize: SidBufferSizeSetting;
  
  // SID Hardware Output
  sidHardwareMode: 'off' | 'asid' | 'webusb';  // Hardware output transport
  asidEnabled: boolean;          // Enable ASID hardware output (legacy, kept for compat)
  asidDeviceId: string | null;   // Selected MIDI device ID
  webusbClockRate: number;       // 0=default, 1=PAL, 2=NTSC, 3=DREAN

  // Audio Settings
  performanceQuality: 'high' | 'medium' | 'low';
  useBLEP: boolean;          // Enable BLEP (Band-Limited Step) synthesis to reduce aliasing
  stereoSeparation: number;  // 0-100% stereo separation (20 = Amiga default, 100 = full)
  stereoSeparationMode: 'pt2' | 'modplug';
  modplugSeparation: number;    // 0–200% (OpenMPT scale; 0=mono, 100=normal, 200=enhanced)
  headphonesMode: boolean;      // Snap stereo separation to 35% + enable SID Haas reduction

  // MIDI Settings
  midiPolyphonic: boolean;   // Enable polyphonic MIDI playback (multiple simultaneous notes)

  // Visual Settings
  trackerVisualBg: boolean;  // Enable WebGL visual background behind tracker pattern
  fitAllChannelsTracker: boolean; // Shrink the tracker pattern font so every channel fits the width (floor 10 px); a manual zoom turns it off
  fitAllChannelsDeck: boolean;    // Same for the DJ deck pattern views
  effectColumnsAtCursorOnly: boolean; // Songs with 3+ effect columns show all of them only in the cursor's channel (default: on)
  showUnusedChannels: boolean;    // Show channels that hold no data in any pattern (default: hidden, never deleted)
  trackerVisualMode: number; // Current visualizer mode index (0-5)
  channelColorBlend: number; // Channel color background tint opacity (0-100, default 8)
  instrumentColors: boolean; // Pattern notes, instrument digits and list numbers take the instrument's colour
  instrumentColorMode: InstrumentColorMode; // Settings > Color By: category, or a PT2.3FC palette by instrument number
  channelRoleColors: boolean; // Channels without their own colour take their role's colour (bass, drums, ...)
  channelColorAccents: boolean; // VU meters and channel labels draw in the channel colour; off = theme colours
  patternEdgeFade: boolean; // Fade the pattern grid's top and bottom rows into the background (barrel effect)
  patternEdgeFadeAmount: number; // 0..1: fullness of the barrel curve (how far the edge shade reaches into the middle rows)
  vjPatternOverlay: boolean; // Show pattern data overlay on VJ view
  vuMeterMode: 'trigger' | 'realtime'; // VU meter mode: trigger=note-on, realtime=continuous audio levels
  vuMeterStyle: 'segments' | 'fill'; // VU meter style: segments=LED bars, fill=solid background
  vuMeterSwing: boolean; // Enable sine wave swing animation on VU meters
  vuMeterMirror: boolean; // Mirror VU meters downward (from top of pattern editor)
  maxHeadroomMode: boolean; // Max Headroom glitchy AI head behavior in VJ view

  // Startup jingle
  welcomeJingleEnabled: boolean;
  /** The tips / what's new dialog opens at start. Off: only the NavBar button opens it. */
  welcomeDialogEnabled: boolean;
  /** A subsong that ends (silence) starts the next one of the file; off = the song stops, as before. */
  autoAdvanceSubsongs: boolean;
  /** Master FX channel buttons take effect on the next bar line of the playing song. */
  masterFxQuantize: boolean;
  /** Pattern view scrolls per sub-row instead of stepping row by row. User preference, persisted. */
  smoothScrolling: boolean;
  /** Pattern view shows the neighbouring patterns' rows dimmed above and below. User preference, persisted. */
  showGhostPatterns: boolean;
  /** Pattern grid tints notes by the Auto Dub part they belong to (needs Auto Dub on). User preference, persisted, off by default. */
  showPartColors: boolean;
  /** Live spectrum behind every equaliser curve. */
  eqSpectrum: boolean;
  /** Look of the drawn Surge editor, an id of surgeLooks.ts; '' = the built-in one. */
  surgeLook: string;

  // Actions
  setLinearInterpolation: (enabled: boolean) => void;
  setMasterTuning: (hz: number) => void;
  setShowGhostPatterns: (enabled: boolean) => void;
  setShowPartColors: (enabled: boolean) => void;
  setEqSpectrum: (enabled: boolean) => void;
  setSurgeLook: (look: string) => void;
  setFormatEngine: (format: keyof FormatEnginePreferences, engine: FormatEngineChoice | UADEImportMode) => void;
  /** Forget the stored choice of one format: it plays on its table default again. */
  resetFormatEngine: (format: keyof FormatEnginePreferences) => void;
  setSidEngine: (engine: SIDEngineType) => void;
  setSidChipModel: (model: SidChipModelSetting) => void;
  setSidClockSpeed: (clock: SidClockSetting) => void;
  setSidBufferSize: (size: SidBufferSizeSetting) => void;
  setSidHardwareMode: (mode: 'off' | 'asid' | 'webusb') => void;
  setAsidEnabled: (enabled: boolean) => void;
  setAsidDeviceId: (deviceId: string | null) => void;
  setWebusbClockRate: (rate: number) => void;
  setPerformanceQuality: (quality: 'high' | 'medium' | 'low') => void;
  setUseBLEP: (enabled: boolean) => void;
  setStereoSeparation: (percent: number) => void;
  setStereoSeparationMode: (mode: 'pt2' | 'modplug') => void;
  setModplugSeparation: (percent: number) => void;
  setHeadphonesMode: (enabled: boolean) => void;
  setMidiPolyphonic: (enabled: boolean) => void;
  setTrackerVisualBg: (enabled: boolean) => void;
  setFitAllChannelsTracker: (enabled: boolean) => void;
  setFitAllChannelsDeck: (enabled: boolean) => void;
  setShowUnusedChannels: (enabled: boolean) => void;
  setEffectColumnsAtCursorOnly: (enabled: boolean) => void;
  setTrackerVisualMode: (mode: number) => void;
  setChannelColorBlend: (blend: number) => void;
  setInstrumentColors: (on: boolean) => void;
  setInstrumentColorMode: (mode: InstrumentColorMode) => void;
  setChannelRoleColors: (on: boolean) => void;
  setChannelColorAccents: (on: boolean) => void;
  setPatternEdgeFade: (on: boolean) => void;
  setPatternEdgeFadeAmount: (amount: number) => void;
  setVjPatternOverlay: (enabled: boolean) => void;
  setVuMeterMode: (mode: 'trigger' | 'realtime') => void;
  setVuMeterStyle: (style: 'segments' | 'fill') => void;
  setVuMeterSwing: (enabled: boolean) => void;
  setVuMeterMirror: (enabled: boolean) => void;
  setMaxHeadroomMode: (enabled: boolean) => void;
  setWelcomeJingleEnabled: (v: boolean) => void;
  setWelcomeDialogEnabled: (v: boolean) => void;
  setAutoAdvanceSubsongs: (v: boolean) => void;
  setMasterFxQuantize: (v: boolean) => void;
  setSmoothScrolling: (smooth: boolean) => void;
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    immer((set) => ({
      // Initial state
      linearInterpolation: true,
      masterTuning: 440,
      sidEngine: 'usplayer',  // Recommended default (DEFAULT_ENGINE); C64SIDEngine falls back to websid where it must
      sidChipModel: 'auto',
      sidClockSpeed: 'auto',
      sidBufferSize: 'auto',
      formatEngine: {
        mod: 'native',      // libopenmpt — full sample extraction + effects
        hvl: 'native',      // HivelyParser — WebAudio synthesis
        med: 'native',      // MEDParser — dedicated OctaMED support
        digi: 'native',     // DigiBoosterParser — dedicated DigiBooster support
        tfmx: 'native',         // TFMXParser — dedicated Jochen Hippel TFMX support
        sidmon1: 'native',      // SidMon1Parser — dedicated SidMon 1.0 support
        artOfNoise: 'native',   // ArtOfNoiseParser — dedicated Art of Noise support
        digitalSymphony: 'native',    // DigitalSymphonyParser — dedicated Digital Symphony support
        imagoOrpheus: 'native',     // ImagoOrpheusParser — dedicated Imago Orpheus support  // PC format: UADE cannot play it (2026-10-05)
        cdfm67: 'native',           // CDFM67Parser — dedicated CDFM Composer 670 support  // PC format: UADE cannot play it (2026-10-05)
        easyTrax: 'native',         // EasyTraxParser — dedicated EasyTrax support  // PC format: UADE cannot play it (2026-10-05)
        karlMorton: 'native',       // KarlMortonParser — dedicated Karl Morton Music Format support  // PC format: UADE cannot play it (2026-10-05)
        ams: 'native',              // AMSParser — Extreme's Tracker / Velvet Studio support
        xTracker: 'uade',         // XTrackerParser — dedicated X-Tracker DMF support
        xmf: 'native',              // XMFParser — dedicated Astroidea XMF support  // PC format: UADE cannot play it (2026-10-05)
        uax: 'native',              // UAXParser — Unreal Audio Package sound ripper  // PC format: UADE cannot play it (2026-10-05)
        graoumfTracker2: 'uade',  // GraoumfTracker2Parser — dedicated Graoumf Tracker 1/2 support
        symphoniePro: 'native',     // SymphonieProParser — dedicated Symphonie Pro support
        chuckBiscuits: 'native',    // ChuckBiscuitsParser — dedicated Chuck Biscuits / Black Artist support  // Atari ST format: UADE (Amiga) cannot play it
        digiBoosterPro: 'native',   // DigiBoosterProParser — dedicated DigiBooster Pro (.dbm) support
        pt36: 'uade',         // PT36Parser — native parser available
        musicLine: 'native',      // MusicLineParser — native parser (magic-byte gated)
        iceTracker: 'native',     // IceTrackerParser — native only
        tcbTracker: 'uade',     // TCBTrackerParser — dedicated TCB Tracker support
        steveTurner: 'native',  // SteveTurnerParser — native parses patterns + subsongs, UADE handles audio
        musicMaker4V: 'uade',   // MusicMakerParser — dedicated Music Maker 4V support
        musicMaker8V: 'uade',   // MusicMakerParser — dedicated Music Maker 8V support
        magneticFieldsPacker: 'uade', // MagneticFieldsPackerParser — dedicated MFP support
        jochenHippelST: 'native', // .hip/.mcmd: Amiga SOG/MCMD stub (libtfmxaudiodecoder) vs UADE; ST songs always decode
        kris: 'native',                 // KRISParser — dedicated ChipTracker/KRIS support
        novoTradePacker: 'uade',      // NovoTradePackerParser — dedicated NovoPacker support
        alcatrazPacker: 'uade',       // AlcatrazPackerParser — dedicated Alcatraz Packer support
        bladePacker: 'uade',          // BladePackerParser — dedicated Blade Packer support
        imagesMusicSystem: 'uade',    // IMSParser: full pattern decode with chip-RAM layout
        multiMediaSound: 'uade',      // MultiMediaSoundParser — dedicated MultiMedia Sound support
        titanicsPacker: 'uade',       // TitanicsPackerParser — dedicated Titanics Packer support
        moshPacker: 'uade',           // MoshPackerParser — dedicated Mosh Packer support
        nickPellingPacker: 'uade',    // NickPellingPackerParser — dedicated NPP support
        martinWalker: 'native',         // MartinWalkerParser — dedicated Martin Walker support
        customMade: 'uade',           // CustomMadeParser — dedicated Custom Made support
        adpcmMono: 'uade',            // ADPCMmonoParser — dedicated ADPCM Mono support
        janneSalmijarvi: 'uade',      // JanneSalmijarviParser — dedicated Janne Salmijarvi support
        midiLoriciel: 'native',         // MIDILoricielParser — dedicated MIDI Loriciel support
        paulTonge: 'uade',            // PaulTongeParser — dedicated Paul Tonge support
        glueMonParser: 'uade',        // GlueMonParser — detection-only, UADE handles audio
        futurePlayer: 'native',       // Native WASM replayer (transpiled 68k)
        sawteeth: 'uade',           // SawteethParser — dedicated Sawteeth support
        fmTracker: 'native',        // FMTrackerParser — dedicated FM Tracker support (UADE can't play PC OPL formats)
        madTracker2: 'native',        // MadTracker2Parser — dedicated MadTracker 2 support
        psm: 'native',              // PSMParser — dedicated PSM/PSM16 support
        composer667: 'native',        // Composer667Parser — dedicated Composer 667 support  // PC format: UADE cannot play it (2026-10-05)
        kt: 'native',                // KlysParser — native klystrack engine
        soprol: 'native',            // WantedTeamDaveLoweParser — SOPROL title + UADE classic audio
        sonicArrangerSas: 'native',  // SimpleAmigaStubParser — filename title + UADE classic audio
        uade: 'enhanced',           // UADE formats — enhanced (editable) by default
      },
      performanceQuality: 'high',
      useBLEP: false,  // Default: BLEP disabled (enable in Settings for band-limited synthesis)
      stereoSeparation: 25,  // Default: 25% — rich mono (slight stereo cues, no harsh Amiga LRRL)
      stereoSeparationMode: 'modplug' as const,
      modplugSeparation: 50,        // Default: 50/200 — equivalent rich mono for ModPlug mode
      headphonesMode: false,
      midiPolyphonic: true,  // Default: polyphonic enabled for better jamming
      trackerVisualBg: false,  // Default: off
      fitAllChannelsTracker: true,
      fitAllChannelsDeck: true,
      showUnusedChannels: false,
      effectColumnsAtCursorOnly: true,
      trackerVisualMode: 0,    // Default: spectrum bars
      channelColorBlend: 8,    // Default: 8% opacity for channel color tint
      instrumentColors: false, // Opt-in (Settings > Instrument Colors)
      instrumentColorMode: 'category',
      channelRoleColors: false, // Opt-in (Settings > Channel Role Colors)
      channelColorAccents: false, // Opt-in (Settings > Channel Colors on Meters and Labels)
      patternEdgeFade: false, // Opt-in (Settings > Fade Pattern Edges)
      patternEdgeFadeAmount: 0.58,
      vjPatternOverlay: true, // Default: on — pattern data visible in VJ view
      vuMeterMode: 'trigger' as const,  // Default: trigger-based VU (note-on)
      vuMeterStyle: 'segments' as const,  // Default: LED segment style
      vuMeterSwing: true,  // Default: sine wave swing enabled
      vuMeterMirror: false,  // Default: VU meters extend upward
      maxHeadroomMode: false,
      welcomeJingleEnabled: true,  // Play startup jingle on first interaction
      welcomeDialogEnabled: true,  // Open the tips / what's new dialog at start
      smoothScrolling: false,      // Default to stepped scrolling (classic tracker feel)
      showGhostPatterns: true,     // Default on
      showPartColors: false,       // Default off
      eqSpectrum: true,            // Approved picture GF-1 has it on
      surgeLook: 'user/modern-dark',
      masterFxQuantize: true,      // Owner, 2026-10-08: channel on/offs in the master FX are quantized, switch on by default
      autoAdvanceSubsongs: true,   // Owner, 2026-10-05: "just skip to next subsong when it ends"

      // SID Hardware defaults
      sidHardwareMode: 'off' as const,
      asidEnabled: false,
      asidDeviceId: null,
      webusbClockRate: 1,       // PAL by default

    // Actions
    setLinearInterpolation: (linearInterpolation) =>
      set((state) => {
        state.linearInterpolation = linearInterpolation;
      }),

    setMasterTuning: (masterTuning) =>
      set((state) => {
        state.masterTuning = masterTuning;
      }),

    setFormatEngine: (format, engine) =>
      set((state) => {
        (state.formatEngine as Record<string, string>)[format] = engine;
      }),

    resetFormatEngine: (format) =>
      set((state) => {
        delete (state.formatEngine as Record<string, unknown>)[format];
      }),

    setSidEngine: (engine) =>
      set((state) => {
        state.sidEngine = engine;
      }),

    setSidChipModel: (model) =>
      set((state) => {
        state.sidChipModel = model;
      }),

    setSidClockSpeed: (clock) =>
      set((state) => {
        state.sidClockSpeed = clock;
      }),

    setSidBufferSize: (size) =>
      set((state) => {
        state.sidBufferSize = size;
      }),
      
    setSidHardwareMode: (sidHardwareMode) =>
      set((state) => {
        state.sidHardwareMode = sidHardwareMode;
        // Keep legacy asidEnabled in sync
        state.asidEnabled = sidHardwareMode === 'asid';
      }),

    setAsidEnabled: (asidEnabled) =>
      set((state) => {
        state.asidEnabled = asidEnabled;
        // Sync with new mode field
        if (asidEnabled && state.sidHardwareMode === 'off') {
          state.sidHardwareMode = 'asid';
        } else if (!asidEnabled && state.sidHardwareMode === 'asid') {
          state.sidHardwareMode = 'off';
        }
      }),
      
    setAsidDeviceId: (asidDeviceId) =>
      set((state) => {
        state.asidDeviceId = asidDeviceId;
      }),
      
    setWebusbClockRate: (webusbClockRate) =>
      set((state) => {
        state.webusbClockRate = webusbClockRate;
      }),

    setPerformanceQuality: (performanceQuality) =>
      set((state) => {
        state.performanceQuality = performanceQuality;
      }),

      setUseBLEP: (useBLEP) =>
        set((state) => {
          state.useBLEP = useBLEP;
        }),

      setStereoSeparation: (stereoSeparation) =>
        set((state) => {
          state.stereoSeparation = Math.max(0, Math.min(100, stereoSeparation));
        }),

      setStereoSeparationMode: (stereoSeparationMode) =>
        set((state) => {
          state.stereoSeparationMode = stereoSeparationMode;
        }),

      setModplugSeparation: (modplugSeparation) =>
        set((state) => {
          state.modplugSeparation = Math.max(0, Math.min(200, modplugSeparation));
        }),

      setHeadphonesMode: (enabled) =>
        set((state) => {
          state.headphonesMode = enabled;
          // Snap stereo separation to a comfortable headphone level (35%)
          // when enabling; restore a sensible default when disabling.
          if (enabled) {
            state.stereoSeparation = 35;
            state.modplugSeparation = 35;
          } else {
            state.stereoSeparation = 25;
            state.modplugSeparation = 50;
          }
        }),

      setMidiPolyphonic: (midiPolyphonic) =>
        set((state) => {
          state.midiPolyphonic = midiPolyphonic;
        }),

      setFitAllChannelsTracker: (enabled) =>
        set((state) => {
          state.fitAllChannelsTracker = enabled;
        }),

      setFitAllChannelsDeck: (enabled) =>
        set((state) => {
          state.fitAllChannelsDeck = enabled;
        }),

      setEffectColumnsAtCursorOnly: (enabled) =>
        set((state) => {
          state.effectColumnsAtCursorOnly = enabled;
        }),

      setShowUnusedChannels: (enabled) =>
        set((state) => {
          state.showUnusedChannels = enabled;
        }),

      setTrackerVisualBg: (trackerVisualBg) =>
        set((state) => {
          state.trackerVisualBg = trackerVisualBg;
        }),

      setTrackerVisualMode: (trackerVisualMode) =>
        set((state) => {
          state.trackerVisualMode = trackerVisualMode;
        }),

      setInstrumentColors: (instrumentColors) =>
        set((state) => {
          state.instrumentColors = instrumentColors;
        }),

      setInstrumentColorMode: (instrumentColorMode) =>
        set((state) => {
          state.instrumentColorMode = instrumentColorMode;
        }),

      setChannelRoleColors: (channelRoleColors) =>
        set((state) => {
          state.channelRoleColors = channelRoleColors;
        }),
      setChannelColorAccents: (channelColorAccents) =>
        set((state) => {
          state.channelColorAccents = channelColorAccents;
        }),
      setPatternEdgeFade: (patternEdgeFade) =>
        set((state) => {
          state.patternEdgeFade = patternEdgeFade;
        }),

      setPatternEdgeFadeAmount: (amount) =>
        set((state) => {
          state.patternEdgeFadeAmount = Math.max(0, Math.min(1, amount));
        }),

      setChannelColorBlend: (channelColorBlend) =>
        set((state) => {
          state.channelColorBlend = Math.max(0, Math.min(100, channelColorBlend));
        }),

      setVjPatternOverlay: (vjPatternOverlay) =>
        set((state) => {
          state.vjPatternOverlay = vjPatternOverlay;
        }),

      setVuMeterMode: (vuMeterMode) =>
        set((state) => {
          state.vuMeterMode = vuMeterMode;
        }),

      setVuMeterStyle: (vuMeterStyle) =>
        set((state) => {
          state.vuMeterStyle = vuMeterStyle;
        }),

      setVuMeterSwing: (vuMeterSwing) =>
        set((state) => {
          state.vuMeterSwing = vuMeterSwing;
        }),

      setVuMeterMirror: (vuMeterMirror) =>
        set((state) => {
          state.vuMeterMirror = vuMeterMirror;
        }),

      setMaxHeadroomMode: (maxHeadroomMode) =>
        set((state) => {
          state.maxHeadroomMode = maxHeadroomMode;
        }),


    setWelcomeJingleEnabled: (v) =>
      set((state) => { state.welcomeJingleEnabled = v; }),
    setWelcomeDialogEnabled: (v) =>
      set((state) => { state.welcomeDialogEnabled = v; }),
    setAutoAdvanceSubsongs: (v) =>
      set((state) => { state.autoAdvanceSubsongs = v; }),
    setMasterFxQuantize: (v) =>
      set((state) => { state.masterFxQuantize = v; }),
    setSmoothScrolling: (smooth) =>
      set((state) => { state.smoothScrolling = smooth; }),
    setShowGhostPatterns: (enabled) =>
      set((state) => { state.showGhostPatterns = enabled; }),
    setShowPartColors: (enabled) =>
      set((state) => { state.showPartColors = enabled; }),
    setEqSpectrum: (enabled) =>
      set((state) => { state.eqSpectrum = enabled; }),
    setSurgeLook: (look) =>
      set((state) => { state.surgeLook = look; }),
    })),
    {
      name: 'devilbox-settings',
      version: 17,
      migrate: (persistedState: unknown, version: number) => {
        const s = (persistedState ?? {}) as Record<string, unknown>;
        if (version < 3) {
          // v3: 88 format engine defaults changed from 'native' to 'uade'.
          // Clear persisted formatEngine so all formats get fresh defaults.
          delete s.formatEngine;
        }
        if (version < 4) {
          // v4: PSM default changed from 'uade' to 'native' (native PSMParser).
          const fe = s.formatEngine as Record<string, unknown> | undefined;
          if (fe && fe.psm === 'uade') fe.psm = 'native';
        }
        if (version < 5) {
          // v5: Stereo separation default changed from 20 (Amiga narrow) to 50
          // (matches libopenmpt default 100/200). Only migrate if still at old default.
          if (s.stereoSeparation === 20) s.stereoSeparation = 50;
        }
        if (version < 6) {
          // v6: Stereo defaults to "rich mono" — 25% PT2 / 50 ModPlug.
          // Migrate users still at old v5 default (50/100).
          if (s.stereoSeparation === 50) s.stereoSeparation = 25;
          if (s.modplugSeparation === 100) s.modplugSeparation = 50;
        }
        if (version < 12) {
          // v12: seven PC tracker formats (Imago Orpheus, CDFM 670, EasyTrax,
          // Karl Morton, XMF, UAX, Composer 667) defaulted to 'uade', an
          // Amiga player that cannot read them: every load went to UADE and
          // failed ("UADE could not play"). Flip a stored 'uade' to 'native'
          // (2026-10-05 broken-formats sweep).
          const fe = s.formatEngine as Record<string, unknown> | undefined;
          if (fe) {
            for (const key of ['imagoOrpheus', 'cdfm67', 'easyTrax', 'karlMorton', 'xmf', 'uax', 'composer667']) {
              if (fe[key] === 'uade') fe[key] = 'native';
            }
          }
        }
        if (version < 13) {
          // v13: Chuck Biscuits (.cba, Atari ST) defaulted to 'uade' while the
          // import route ignored the setting and always used libopenmpt; UADE
          // is an Amiga player and cannot play it. The route now honours the
          // setting, so a stored 'uade' becomes 'native'.
          const fe = s.formatEngine as Record<string, unknown> | undefined;
          if (fe && fe.chuckBiscuits === 'uade') fe.chuckBiscuits = 'native';
        }
        if (version < 8) {
          // v8: SunTronic default changed from 'uade' to 'native' (native
          // editable SunTronicV13 engine). Only flip users still at old default.
          const fe = s.formatEngine as Record<string, unknown> | undefined;
          if (fe && fe.suntronic === 'uade') fe.suntronic = 'native';
        }
        if (version < 9) {
          // v9: the WebGL UI render mode is gone, and with it the CRT shader,
          // the lens distortion and the wobbly windows it drew. Nothing reads
          // these keys any more, so drop them rather than carry them forward —
          // a stored `crtParams` would otherwise sit in every user's
          // localStorage for good, re-merged on every boot into a state shape
          // that no longer declares it.
          delete s.wobbleWindows;
          delete s.crtEnabled;
          delete s.crtParams;
          delete s.lensEnabled;
          delete s.lensPreset;
          delete s.lensParams;
        }
        if (version < 10) {
          // v10: stereo separation defaults to ModPlug rather than the PT-2
          // clone's LRRL. Flips anyone still holding the old default — which,
          // as with the v8 SunTronic and v4 PSM migrations before it, cannot
          // be told apart from a deliberate choice of 'pt2'. The setting is
          // one click away in Settings and the mode is named there.
          if (s.stereoSeparationMode === 'pt2') s.stereoSeparationMode = 'modplug';
        }
        if (version < 11) {
          // v11: Jochen Hippel 7V back to 'native'. A short-lived build
          // (38fdeef86, 2026-09-22) migrated every stored 'native' to 'uade'
          // because the native route then played silence; its revert removed
          // the migration but not the values it wrote. 7V now plays natively
          // through libtfmxaudiodecoder, and UADE is the last resort.
          const fe = s.formatEngine as Record<string, unknown> | undefined;
          if (fe && fe.jochenHippel7V === 'uade') fe.jochenHippel7V = 'native';
        }
        if (version < 14) {
          // v14: the keys of the nuade format table (src/engine/nuade/nuadeFormats.ts) hold only an explicit choice; their
          // persisted values were the old defaults (no UI or tool ever wrote one), and a stored default would keep the
          // measured table default from applying.
          dropPersistedNuadeDefaults(s.formatEngine as Record<string, unknown> | undefined);
        }
        if (version < 15) {
          // v15: the seven EaglePlayer formats joined the table; their stored values were old defaults, not choices.
          dropPersistedNuadeDefaults(s.formatEngine as Record<string, unknown> | undefined, EAGLE_RUNNER_PREF_KEYS);
        }
        if (version < 16) {
          // v16: Instrument Colors became opt-in. v15 saves hold the old default (on) from the day it shipped, not a choice.
          s.instrumentColors = false;
        }
        if (version < 17) {
          // v17: USBSID-Player became the default SID engine. Every save holds 'websid', the old default, chosen or not
          // (owner 2026-12-25: move everyone once; who picks WebSID after this keeps it).
          if (s.sidEngine === 'websid') s.sidEngine = 'usplayer';
        }
        return s;
      },
      // Deep-merge formatEngine so new keys added after initial save get their
      // default values rather than being undefined in existing localStorage data.
      merge: (persisted, current) => {
        const p = { ...(persisted as Partial<typeof current>) } as Record<string, unknown>;
        // A number stored as null/NaN (JSON writes NaN as null) would replace a
        // working default, e.g. masterTuning 0 Hz: keep the default instead.
        for (const k of Object.keys(p)) {
          if (typeof current[k as keyof typeof current] === 'number' && !Number.isFinite(p[k])) delete p[k];
        }
        return {
          ...current,
          ...(p as Partial<typeof current>),
          formatEngine: {
            ...current.formatEngine,
            ...((p.formatEngine as Partial<typeof current.formatEngine> | undefined) ?? {}),
          },
        };
      },
      partialize: (state) => ({
        linearInterpolation: state.linearInterpolation,
        masterTuning: state.masterTuning,
        formatEngine: state.formatEngine,
        performanceQuality: state.performanceQuality,
        useBLEP: state.useBLEP,
        stereoSeparation: state.stereoSeparation,
        stereoSeparationMode: state.stereoSeparationMode,
        modplugSeparation: state.modplugSeparation,
        midiPolyphonic: state.midiPolyphonic,
        trackerVisualBg: state.trackerVisualBg,
        fitAllChannelsTracker: state.fitAllChannelsTracker,
        fitAllChannelsDeck: state.fitAllChannelsDeck,
        showUnusedChannels: state.showUnusedChannels,
        effectColumnsAtCursorOnly: state.effectColumnsAtCursorOnly,
        trackerVisualMode: state.trackerVisualMode,
        channelColorBlend: state.channelColorBlend,
        instrumentColors: state.instrumentColors,
        // Additive: a save without it merges in the default ('category'), no version bump.
        instrumentColorMode: state.instrumentColorMode,
        // Additive: a save without them merges in the defaults (off, 0.35), no version bump.
        channelRoleColors: state.channelRoleColors,
        channelColorAccents: state.channelColorAccents,
        patternEdgeFade: state.patternEdgeFade,
        patternEdgeFadeAmount: state.patternEdgeFadeAmount,
        vjPatternOverlay: state.vjPatternOverlay,
        vuMeterMode: state.vuMeterMode,
        vuMeterStyle: state.vuMeterStyle,
        vuMeterSwing: state.vuMeterSwing,
        vuMeterMirror: state.vuMeterMirror,
        maxHeadroomMode: state.maxHeadroomMode,
        sidHardwareMode: state.sidHardwareMode,
        sidEngine: state.sidEngine,
        // Additive: a save without it merges in the default ('auto'), no version bump.
        sidChipModel: state.sidChipModel,
        sidClockSpeed: state.sidClockSpeed,
        sidBufferSize: state.sidBufferSize,
        welcomeJingleEnabled: state.welcomeJingleEnabled,
        welcomeDialogEnabled: state.welcomeDialogEnabled,
        // Additive: a save without it merges in the default (on), no version bump.
        autoAdvanceSubsongs: state.autoAdvanceSubsongs,
        masterFxQuantize: state.masterFxQuantize,
        // Additive: a save without it merges in the default (off), no version bump.
        smoothScrolling: state.smoothScrolling,
        showGhostPatterns: state.showGhostPatterns,
        // Additive: a save without it merges in the default (off), no version bump.
        showPartColors: state.showPartColors,
        // Additive: a save without it merges in the default (on), no version bump.
        eqSpectrum: state.eqSpectrum,
        // Additive: a save without it merges in the default (built-in), no version bump.
        surgeLook: state.surgeLook,
      }),
    }
  )
);

registerSettingsStore(useSettingsStore);

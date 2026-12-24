/**
 * startGTUltraEngine — brings up the one shared GT Ultra WASM engine.
 *
 * Used by GTUltraView (useGTUltraEngineInit) and by GTUltraSynth, so a GT Ultra instrument
 * plays in a song of any format without the view mounted. Single source of truth for the
 * engine bring-up.
 *
 * The user's GTUltraSynth instruments are pushed into the engine before its instruments are
 * read back, so bring-up never replaces them. Only a GoatTracker song load (onSongLoaded)
 * replaces the instrument list.
 */

import * as Tone from 'tone';
import { useGTUltraStore, chipEngineFromId } from '@/stores/useGTUltraStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { GTUltraEngine } from './GTUltraEngine';
import { mirrorGTInstrument } from '@/lib/gtultra/gtDesignerAdapter';
import { receiveGTPatternData, syncSid303LiveEnvelopes, upgradeSid303Instruments, installStandaloneSid303s } from '@/lib/gtultra/sid303';
import { watchPadSlots } from '@/lib/gtultra/gtPadSlots';
import { resetSid303VoiceKnobs } from '@/lib/gtultra/sid303KnobAdapter';
import { getGTUltraASIDBridge } from './GTUltraASIDBridge';
import { followSIDHardware } from '@/lib/sid/followSIDHardware';
import { setFormatPlaybackRow } from '@engine/FormatPlaybackState';
import { getNativeAudioNode } from '@utils/audio-context';
import { getToneEngine } from '@engine/ToneEngine';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { sidModelIndexFor, sngChipTag } from '@/lib/sid/SIDHeaderParser';

/** Populate DEViLBOX instrument store from GT Ultra WASM instrument data */
function populateInstrumentStore(): void {
  // Wait for WASM instrument data callbacks (63 instruments sent individually)
  setTimeout(() => {
    // SID 303 sets saved by an older compiler (gate timer other than SID303_GATETIMER) get the current patch; old kit drums get the hard restart.
    upgradeSid303Instruments();
    syncSid303LiveEnvelopes(); // flat sets: the player runs their knob envelope
    const gtStore = useGTUltraStore.getState();
    const instruments = gtStore.buildInstrumentConfigs();
    if (instruments.length > 0) {
      useInstrumentStore.getState().loadInstruments(instruments);
    }
  }, 500);
}

let starting: Promise<GTUltraEngine | null> | null = null;
let bridgeUnsub: (() => void) | null = null;
let hardwareUnsub: (() => void) | null = null;
let chipModelUnsub: (() => void) | null = null;
let padSlotsUnsub: (() => void) | null = null;
/** Bumped by stop, so a bring-up still in flight drops its engine. */
let generation = 0;
/** Set by a song load, so the next song info applies the song's chip tag once (a later toolbar pick stays). */
let chipTagPending = false;

/** Start the engine once; resolves with the running engine (or null if it was stopped while starting). */
export function startGTUltraEngine(): Promise<GTUltraEngine | null> {
  const running = useGTUltraStore.getState().engine;
  if (running) return Promise.resolve(running);
  if (!starting) {
    starting = setup().finally(() => { starting = null; });
    starting.catch(console.error);
  }
  return starting;
}

/** Install the standalone SID 303 instruments now, or start the engine, whose bring-up installs them. */
export function ensureStandaloneSid303s(): void {
  if (useGTUltraStore.getState().engine) installStandaloneSid303s();
  else void startGTUltraEngine();
}

/** Dispose the engine started by startGTUltraEngine. */
export function stopGTUltraEngine(): void {
  generation++;
  if (bridgeUnsub) { bridgeUnsub(); bridgeUnsub = null; }
  if (hardwareUnsub) { hardwareUnsub(); hardwareUnsub = null; }
  if (chipModelUnsub) { chipModelUnsub(); chipModelUnsub = null; }
  if (padSlotsUnsub) { padSlotsUnsub(); padSlotsUnsub = null; }
  const engine = useGTUltraStore.getState().engine;
  if (engine) {
    engine.dispose();
    useGTUltraStore.getState().setEngine(null);
  }
}

async function setup(): Promise<GTUltraEngine | null> {
  const gen = generation;
  const disposed = () => gen !== generation;
  let gtEngine: GTUltraEngine | null = null;
  const audioCtx = Tone.getContext().rawContext as AudioContext;
  if (audioCtx.state === 'suspended') await audioCtx.resume();

  gtEngine = new GTUltraEngine(audioCtx, {
    onReady: () => {
      if (disposed()) return;
      const store = useGTUltraStore.getState();
      store.setEngine(gtEngine);

      const pd = store.pendingSongData;
      if (pd) {
        const songBuffer = pd.buffer.slice(pd.byteOffset, pd.byteOffset + pd.byteLength) as ArrayBuffer;
        gtEngine!.loadSong(songBuffer);
        store.setPendingSongData(null);
      }
      store.refreshSongInfo();
      store.refreshAllOrders();
      // The user's GT Ultra instruments go in first, so the read-back below returns them
      for (const inst of useInstrumentStore.getState().instruments) {
        if (inst.synthType === 'GTUltraSynth' && inst.gtUltra && !inst.gtUltra.sid303 && inst.id >= 1 && inst.id <= 63) {
          gtEngine!.pushInstrument(inst.id, inst.gtUltra);
          gtEngine!.setInstrumentName(inst.id, inst.name.slice(0, 15)); // the read-back replaces the list name
        }
      }
      store.refreshAllInstruments();
      store.refreshAllTables();
      // Standalone SID 303s compile into their slots once the read-back has filled the store (same wait as populateInstrumentStore).
      setTimeout(() => { if (!disposed()) installStandaloneSid303s(); }, 500);
      if (!pd) gtEngine!.settleSong(); // a song on its way settles in onSongLoaded
      // Don't populate instruments here — wait for onSongLoaded when data is ready
    },
    onPosition: (() => {
      let lastRow = -1;
      let lastPos = -1;
      return (pos: { row: number; pos: number }) => {
        // Always update the lightweight singleton (no React overhead)
        setFormatPlaybackRow(pos.row);
        // Only update Zustand store when values actually change
        if (pos.row !== lastRow || pos.pos !== lastPos) {
          lastRow = pos.row;
          lastPos = pos.pos;
          useGTUltraStore.getState().updatePlaybackPos({
            row: pos.row,
            songPos: pos.pos,
            position: pos.pos,
          });
        }
      };
    })(),
    onAsidWrite: (chip, reg, value, tick, tableType, tableIndex) => {
      getGTUltraASIDBridge().writeRegister(chip, reg, value);
      getGTUltraASIDBridge().captureRegisterWrite(chip, reg, value, tick, tableType, tableIndex);
    },
    onPatternData: receiveGTPatternData,
    onOrderData: (channel, data) => useGTUltraStore.getState().updateOrderData(channel, data),
    onInstrumentData: (instrument, data) => {
      useGTUltraStore.getState().updateInstrumentData(instrument, data);
      mirrorGTInstrument(instrument, false);
    },
    onTableData: (tableType, left, right) => useGTUltraStore.getState().updateTableData(tableType, left, right),
    onSidRegisters: (sidIdx, data) => useGTUltraStore.getState().updateSidRegisters(sidIdx, data),
    onKnobCommands: (data) => useGTUltraStore.getState().setSid303KnobCommands(data),
    onSongInfo: (info) => {
      const store = useGTUltraStore.getState();
      store.setSongName(info.name);
      store.setSongAuthor(info.author);
      store.setSongCopyright(info.copyright);
      if (chipTagPending) {
        chipTagPending = false;
        const tag = sngChipTag(info);
        if (tag !== null) {
          const model = sidModelIndexFor(useSettingsStore.getState().sidChipModel, tag);
          if (model !== store.sidModel) store.setSidModel(model);
        }
      }
      if (info.channelCount > 3) store.setSidCount(2);
      else store.setSidCount(1);
      if (info.numPatterns > 0) store.refreshAllPatterns(info.numPatterns);
      // Subtunes go to the shared subsong control (FT2 toolbar, subsongSwitch); the engine keeps the one shown.
      if (gtEngine && gtEngine.song >= info.usedSongs) gtEngine.song = 0;
      useFormatStore.setState({ goatTrackerSubsongs: info.usedSongs > 1 ? { count: info.usedSongs, current: gtEngine?.song ?? 0 } : null });
      // Refresh orders AFTER sidCount is set so all channels are fetched
      store.refreshAllOrders();
      // Update project metadata so the project tab shows the song name
      useProjectStore.getState().setMetadata({
        name: info.name || store.songName || 'Untitled',
        author: info.author || '',
      });
    },
    onSongLoaded: (ok, channelCount, chipEngine, multiplier) => {
      if (!ok) {
        console.error('[GTUltra] Song load failed in WASM engine');
        gtEngine?.settleSong();
        return;
      }
      const store = useGTUltraStore.getState();
      // Set sidCount immediately from the songLoaded response (no async wait)
      const newSidCount = (channelCount && channelCount > 3) ? 2 : 1;
      console.log(`[GTUltra] onSongLoaded: channelCount=${channelCount} → sidCount=${newSidCount}`);
      store.setSidCount(newSidCount as 1 | 2);
      resetSid303VoiceKnobs();
      chipTagPending = true;
      // gt_load_sng already set the engine from the song (gsong.c block 0x9d); only mirror it, no round trip
      useGTUltraStore.setState({ chipEngine: chipEngineFromId(chipEngine ?? 0), multiplier: multiplier ?? 1 });
      store.refreshSongInfo();
      store.refreshAllOrders();
      store.refreshAllInstruments();
      store.refreshAllTables();
      populateInstrumentStore();
      gtEngine?.settleSong();
    },
    onError: (err) => console.error('[GTUltra] Engine error:', err),
  });

  const startModel = sidModelIndexFor(useSettingsStore.getState().sidChipModel, useGTUltraStore.getState().sidModel);
  useGTUltraStore.setState({ sidModel: startModel });
  try {
    await gtEngine.init(startModel);
    await gtEngine.ready;
  } catch (err) {
    gtEngine.dispose();
    throw err;
  }
  if (disposed()) { gtEngine.dispose(); return null; }
  padSlotsUnsub?.();
  padSlotsUnsub = watchPadSlots();
  // A SID Settings chip model change reaches the playing engine (through the store's one setter).
  chipModelUnsub?.();
  chipModelUnsub = useSettingsStore.subscribe((state, prev) => {
    if (state.sidChipModel === prev.sidChipModel) return;
    const gt = useGTUltraStore.getState();
    const model = sidModelIndexFor(state.sidChipModel, gt.sidModel);
    if (model !== gt.sidModel) gt.setSidModel(model);
  });
  // Route through master effects chain (not directly to destination)
  const masterFxIn = getNativeAudioNode(getToneEngine().masterEffectsInput as any);
  if (masterFxIn) {
    gtEngine.output.connect(masterFxIn);
  } else {
    // Fallback: direct to destination if ToneEngine not ready yet
    gtEngine.output.connect(audioCtx.destination);
    console.warn('[GTUltra] ToneEngine masterEffectsInput not available, audio bypasses master FX');
  }

  // Mute softsynth output whenever the hardware bridge is on — otherwise
  // the WASM reSID emulator and the USB-SID-Pico would play the same song
  // in parallel.
  const bridge = getGTUltraASIDBridge();
  const syncOutputGain = (enabled: boolean) => {
    if (!gtEngine) return;
    gtEngine.output.gain.value = enabled ? 0 : 1;
  };
  bridgeUnsub?.();
  bridgeUnsub = bridge.onChange(syncOutputGain);
  syncOutputGain(bridge.isEnabled);

  // The bridge follows SID Hardware Output: on when a USBSID-Pico / ASID
  // device is live (now or connected later), off when it goes away.
  hardwareUnsub?.();
  const engine = gtEngine;
  hardwareUnsub = followSIDHardware((on) => {
    if (on) bridge.enable();
    else void bridge.disable();
    engine.enableAsid(on);
  });
  return gtEngine;
}

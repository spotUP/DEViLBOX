/**
 * MCP Bridge — Browser-side WebSocket client.
 *
 * Connects to the MCP server's WS relay (port 4003), receives method calls,
 * dispatches them to the appropriate handler, and sends back responses.
 * Auto-reconnects with exponential backoff (1s, 2s, 4s, capped at 4s).
 */

import { scheduleHardReload } from './hardReload';
import { furnaceCmdLog } from './handlers/furnaceCmdLog';
import type { BridgeRequest, BridgeResponse } from './protocol';
import { runForAgent } from './agentStartedWork';
import { RELAY_REPLACED_CLOSE_CODE, RELAY_AGENT_ATTACHED } from './protocol';
import { useNotificationStore } from '@stores/useNotificationStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { useDJStore } from '@stores/useDJStore';
import {
  getSongInfo,
  getFullState,
  getProjectMetadata,
  getPattern,
  getPatternList,
  getPatternOrder,
  getCell,
  getChannelColumn,
  searchPattern,
  getPatternStats,
  diffPatterns,
  getInstrumentsList,
  getInstrument,
  getCurrentInstrument,
  getPlaybackState,
  getPlaybackSilence,
  clearSilenceSnapshot,
  getCursor,
  getSelection,
  getEditorState,
  getMixerState,
  getChannelState,
  getUIState,
  getDJLayoutFit,
  getHistoryState,
  getOscilloscopeInfo,
  getAudioWorkletProfile,
  getFinalOutputLevel,
  profileMainThread,
  getAudioState,
  getDubBusState,
  getAutoDubState,
  getAutoDubFireLog,
  getNoteTriggerLog,
  getPerformanceJournal,
  verifyPerformanceJournal,
  clearPerformanceJournal,
  clearAutoDubFireLog,
  getChannelRoles,
  getInstrumentLabels,
  getChannelEvidence,
  getChannelSegments,
  getSynthErrors,
  getFormatState,
  getMIDIState,
  getClipboardState,
  getCommandList,
  renderPatternText,
  validatePattern,
  getSampleInfo,
  getSampleWaveform,
  getSynthConfig,
  getAudioAnalysis,
  getAudioContextInfo,
  getVoiceState,
  getInstrumentLevel,
  getLoadedSynths,
  getConsoleErrors,
} from './handlers/readHandlers';
import {
  setCell,
  setCells,
  clearCell,
  clearPattern,
  clearChannel,
  autoNameChannels,
  addPattern,
  duplicatePattern,
  resizePattern,
  setChannelCount,
  setPatternOrder,
  addToOrder,
  removeFromOrder,
  insertRow,
  deleteRow,
  swapChannels,
  setBpm,
  setSpeed,
  play,
  stop,
  pause,
  setSwing,
  setGlobalPitch,
  setTrackerKeyLock,
  toggleMetronome,
  setLooping,
  newSong,
  seekTo,
  moveCursor,
  selectRange,
  selectAll,
  clearSelection,
  transposeSelection,
  interpolateSelection,
  humanizeSelection,
  scaleVolume,
  fadeVolume,
  setMasterVolume,
  setMasterMute,
  setChannelVolume,
  setChannelPan,
  setChannelMute,
  setInstrumentLabel,
  setChannelSolo,
  setChannelDubSend,
  setDubBusEnabled,
  measureDubBusStages,
  measureDubKnob,
  measureMasterEffect,
  getChannelEffectSlots,
  measureDubEchoResponse,
  getDubMoveAudit,
  setDubBleed,
  setDubBusAudition,
  clearDubAutomation,
  setDubBusSettings,
  setAutoDubConfig,
  routeParameter,
  fireDubMove,
  releaseDubMove,
  soloChannel,
  muteAllChannels,
  unmuteAllChannels,
  setOctave,
  setEditStep,
  toggleRecordMode,
  setFollowPlayback,
  setActiveView,
  setDJLayoutFrame,
  setStatusMessage,
  setTrackerZoom,
  selectInstrument,
  createInstrument,
  updateInstrument, setInstrumentSample,
  deleteInstrument,
  cloneInstrument,
  setProjectMetadata,
  undo,
  redo,
  executeCommand,
  fillRange,
  writeNoteSequence,
  copySelection,
  cutSelection,
  pasteClipboard,
  dismissErrors,
  setColumnVisibility,
  toggleBookmark,
  setSynthParam,
  triggerNote,
  releaseNote,
  releaseAllNotes,
  updateSynthConfig,
  addMasterEffect,
  updateMasterEffect,
  removeMasterEffect,
  toggleMasterEffect,
  setMasterEffects,
  setSampleBusGain,
  setSynthBusGain,
  loadFile,
  testTone,
  getAudioLevel,
  waitForAudio,
  analyzeInstrumentSpectrum,
  sweepParameter,
  startMonitoring,
  getMonitoringData,
  stopMonitoring,
  autoMix,
  setAutoEffect,
  cancelAutoEffect,
  dismissModal,
  getModalState,
  runFormatTest,
  runRegressionSuite,
  runSynthTests,
  exportWav,
  exportMp3,
  exportStems,
  exportPatternText,
  exportMidi,
  exportMod,
  exportNative,
  exportAdf,
  clearConsoleErrors,
  evaluateScript,
} from './handlers/writeHandlers';
import { analyzeSongHandler } from './handlers/analysisHandlers';
import { shareSong, openShare } from './handlers/shareHandlers';
import { getVoiceTake, voiceToNotes } from './handlers/voiceHandlers';
import {
  sliceInstrument, getSlices, generateBreakPattern, exportSlices,
  listChordProgressions, buildChordProgression,
} from './handlers/slicerHandlers';
import { generatePattern, transformPattern } from './handlers/generatorHandlers';
import { getFormatEngines, setFormatEngine, getPlayheadOffset, measureAvSync } from './handlers/engineHandlers';
import {
  getDJState, getDJPlaylistState, djLoadFile, getDJChannelScopes,
  djTogglePlay, djStop, djCue, djSync,
  djCrossfader, djCrossfaderCurve,
  djEQ, djEQKill, djFilter,
  djVolume, djMasterVolume,
  djPitch, djKeyLock, djNudge,
  djLoop, djLoopClear,
  djAutoDJEnable, djAutoDJDisable, djAutoDJSkip, djAutoDJJuggleNow, djThreeDeckShowcase, setAutoDJConfig,
  djDuck, djUnduck,
  getAutoDJExplain,
} from './handlers/djHandlers';

import { RELAY_WS_URL, isLocalPage } from './relayEndpoint';
import { createReloadGate } from '../lib/dev/engineReloadGate';
import { whenBootRestoreDone } from '../lib/startup/bootRestore';

const WS_URL = RELAY_WS_URL;
const INITIAL_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10000;
const CONTROL_LOCK = 'devilbox-mcp-control';
/** A reload drops the newer tab's lock for a moment; its agent's next calls must not land in this tab. */
const TAKE_BACK_DELAY_MS = 10_000;
// Give up after this many consecutive failed reconnects with no messages ever
// received. The browser logs an unsuppressible "WebSocket connection failed"
// on each attempt, and retrying forever pollutes the console when the relay
// isn't running (common in prod builds and when the user hasn't run dev.sh).
// 5 attempts with 2s/4s/8s/16s/30s backoff = ~60s of trying before giving up.

type Handler = (params: Record<string, unknown>) => unknown | Promise<unknown>;

const handlers: Record<string, Handler> = {
  // ─── Read ────────────────────────────────────────────────────────────────────
  get_song_info: getSongInfo,
  get_full_state: getFullState,
  get_project_metadata: getProjectMetadata,
  get_pattern: getPattern,
  get_pattern_list: getPatternList,
  get_pattern_order: getPatternOrder,
  get_cell: getCell,
  get_channel_column: getChannelColumn,
  search_pattern: searchPattern,
  get_pattern_stats: getPatternStats,
  diff_patterns: diffPatterns,
  get_instruments_list: getInstrumentsList,
  get_instrument: getInstrument,
  get_current_instrument: getCurrentInstrument,
  get_playback_state: getPlaybackState,
  get_playhead_offset: getPlayheadOffset,
  measure_av_sync: measureAvSync,
  get_playback_silence: getPlaybackSilence,
  clear_silence_snapshot: clearSilenceSnapshot,
  get_cursor: getCursor,
  get_selection: getSelection,
  get_editor_state: getEditorState,
  get_mixer_state: getMixerState,
  get_channel_state: getChannelState,
  get_ui_state: getUIState,
  get_dj_layout_fit: getDJLayoutFit,
  get_history_state: getHistoryState,
  get_oscilloscope_info: getOscilloscopeInfo,
  get_audio_worklet_profile: getAudioWorkletProfile,
  get_final_output_level: getFinalOutputLevel,
  profile_main_thread: profileMainThread,
  get_audio_state: getAudioState,
  get_dub_bus_state: getDubBusState,
  get_auto_dub_state: getAutoDubState,
  get_auto_dub_fire_log: getAutoDubFireLog,
  get_note_trigger_log: getNoteTriggerLog,
  get_performance_journal: getPerformanceJournal,
  verify_performance_journal: verifyPerformanceJournal,
  clear_performance_journal: clearPerformanceJournal,
  clear_auto_dub_fire_log: clearAutoDubFireLog,
  get_channel_roles: getChannelRoles,
  get_instrument_labels: getInstrumentLabels,
  get_channel_evidence: getChannelEvidence,
  get_channel_segments: getChannelSegments,
  get_synth_errors: getSynthErrors,
  get_format_state: getFormatState,
  get_format_engines: getFormatEngines,
  set_format_engine: setFormatEngine,
  get_midi_state: getMIDIState,
  get_clipboard_state: getClipboardState,
  get_command_list: getCommandList,
  render_pattern_text: renderPatternText,
  validate_pattern: validatePattern,

  // ─── Write: Cells ────────────────────────────────────────────────────────────
  set_cell: setCell,
  set_cells: setCells,
  clear_cell: clearCell,
  clear_pattern: clearPattern,
  clear_channel: clearChannel,
  auto_name_channels: autoNameChannels,
  fill_range: fillRange,
  write_note_sequence: writeNoteSequence,

  // ─── Write: Pattern Management ───────────────────────────────────────────────
  add_pattern: addPattern,
  duplicate_pattern: duplicatePattern,
  resize_pattern: resizePattern,
  set_channel_count: setChannelCount,

  // ─── Write: Pattern Order ────────────────────────────────────────────────────
  set_pattern_order: setPatternOrder,
  add_to_order: addToOrder,
  remove_from_order: removeFromOrder,

  // ─── Write: Row/Channel ──────────────────────────────────────────────────────
  insert_row: insertRow,
  delete_row: deleteRow,
  swap_channels: swapChannels,

  // ─── Write: Transport ────────────────────────────────────────────────────────
  set_bpm: setBpm,
  set_speed: setSpeed,
  play: play,
  stop: () => stop(),
  pause: () => pause(),
  set_swing: setSwing,
  set_global_pitch: setGlobalPitch,
  set_tracker_key_lock: setTrackerKeyLock,
  toggle_metronome: () => toggleMetronome(),
  set_looping: setLooping,
  new_song: newSong,
  seek_to: seekTo,

  // ─── Write: Cursor & Selection ───────────────────────────────────────────────
  move_cursor: moveCursor,
  select_range: selectRange,
  select_all: () => selectAll(),
  clear_selection: () => clearSelection(),

  // ─── Write: Transforms ──────────────────────────────────────────────────────
  transpose_selection: transposeSelection,
  interpolate_selection: interpolateSelection,
  humanize_selection: humanizeSelection,
  scale_volume: scaleVolume,
  fade_volume: fadeVolume,

  // ─── Write: Mixer ────────────────────────────────────────────────────────────
  set_master_volume: setMasterVolume,
  set_master_mute: setMasterMute,
  set_channel_volume: setChannelVolume,
  set_channel_pan: setChannelPan,
  set_channel_mute: setChannelMute,
  set_instrument_label: setInstrumentLabel,
  set_channel_solo: setChannelSolo,
  set_channel_dub_send: setChannelDubSend,
  set_dub_bus_enabled: setDubBusEnabled,
  measure_dub_bus_stages: measureDubBusStages,
  measure_dub_knob: measureDubKnob,
  measure_master_effect: measureMasterEffect,
  get_channel_effect_slots: getChannelEffectSlots,
  measure_dub_echo_response: measureDubEchoResponse,
  get_dub_move_audit: getDubMoveAudit,
  set_dub_bleed: setDubBleed,
  set_dub_bus_audition: setDubBusAudition,
  clear_dub_automation: clearDubAutomation,
  set_dub_bus_settings: setDubBusSettings,
  set_auto_dub_config: setAutoDubConfig,
  route_parameter: routeParameter,
  fire_dub_move: fireDubMove,
  release_dub_move: releaseDubMove,
  solo_channel: soloChannel,
  mute_all_channels: () => muteAllChannels(),
  unmute_all_channels: () => unmuteAllChannels(),

  // ─── Write: Editor ──────────────────────────────────────────────────────────
  set_octave: setOctave,
  set_edit_step: setEditStep,
  toggle_record_mode: () => toggleRecordMode(),
  set_follow_playback: setFollowPlayback,

  // ─── Write: UI ──────────────────────────────────────────────────────────────
  set_active_view: setActiveView,
  set_dj_layout_frame: setDJLayoutFrame,
  set_status_message: setStatusMessage,
  set_tracker_zoom: setTrackerZoom,

  // ─── Write: Instruments ──────────────────────────────────────────────────────
  select_instrument: selectInstrument,
  create_instrument: createInstrument,
  update_instrument: updateInstrument,
  set_instrument_sample: setInstrumentSample,
  delete_instrument: deleteInstrument,
  clone_instrument: cloneInstrument,

  // ─── Write: Project ─────────────────────────────────────────────────────────
  set_project_metadata: setProjectMetadata,

  // ─── Write: History ─────────────────────────────────────────────────────────
  undo: () => undo(),
  redo: () => redo(),

  // ─── Write: Clipboard ────────────────────────────────────────────────────────
  copy_selection: () => copySelection(),
  cut_selection: () => cutSelection(),
  paste: pasteClipboard,

  // ─── Write: Error Management ─────────────────────────────────────────────────
  dismiss_errors: () => dismissErrors(),

  // ─── Write: Editor Config ───────────────────────────────────────────────────
  set_column_visibility: setColumnVisibility,
  toggle_bookmark: toggleBookmark,

  // ─── Write: Commands ────────────────────────────────────────────────────────
  execute_command: executeCommand,

  // ─── Read: Sample & Synth ──────────────────────────────────────────────────
  get_sample_info: getSampleInfo,
  get_sample_waveform: getSampleWaveform,
  get_synth_config: getSynthConfig,
  get_loaded_synths: getLoadedSynths,

  // ─── Read: Audio Analysis ─────────────────────────────────────────────────
  get_audio_analysis: getAudioAnalysis,
  get_audio_context_info: getAudioContextInfo,
  get_voice_state: getVoiceState,
  get_instrument_level: getInstrumentLevel,

  // ─── Write: Synth Control ─────────────────────────────────────────────────
  set_synth_param: setSynthParam,
  trigger_note: triggerNote,
  release_note: releaseNote,
  release_all_notes: () => releaseAllNotes(),
  update_synth_config: updateSynthConfig,

  // ─── Write: Master Effects ────────────────────────────────────────────────
  add_master_effect: addMasterEffect,
  update_master_effect: updateMasterEffect,
  remove_master_effect: removeMasterEffect,
  toggle_master_effect: toggleMasterEffect,
  set_master_effects: setMasterEffects,

  // ─── Write: Bus Gains ─────────────────────────────────────────────────────
  set_sample_bus_gain: setSampleBusGain,
  set_synth_bus_gain: setSynthBusGain,

  // ─── File Loading & Audio Measurement ───────────────────────────────────
  load_file: loadFile,
  voice_to_notes: (p) => voiceToNotes(p),
  get_voice_take: (p) => getVoiceTake(p),

  // ─── Beat Slicer & Chord Builder ─────────────────────────────────────────
  slice_instrument: (p) => sliceInstrument(p),
  get_slices: (p) => getSlices(p),
  generate_break_pattern: (p) => generateBreakPattern(p),
  export_slices: (p) => exportSlices(p),
  list_chord_progressions: (p) => listChordProgressions(p),
  build_chord_progression: (p) => buildChordProgression(p),
  test_tone: testTone,
  get_audio_level: getAudioLevel,
  wait_for_audio: waitForAudio,

  // ─── Analysis & Composition ─────────────────────────────────────────────
  analyze_song: analyzeSongHandler,
  generate_pattern: generatePattern,
  transform_pattern: transformPattern,

  // ─── Synth Programming ──────────────────────────────────────────────────────
  analyze_instrument_spectrum: analyzeInstrumentSpectrum,
  sweep_parameter: sweepParameter,

  // ─── Live Performance ─────────────────────────────────────────────────────
  start_monitoring: startMonitoring,
  get_monitoring_data: getMonitoringData,
  stop_monitoring: stopMonitoring,
  auto_mix: autoMix,
  set_auto_effect: setAutoEffect,
  cancel_auto_effect: cancelAutoEffect,

  // ─── Modal Control ────────────────────────────────────────────────────────
  dismiss_modal: dismissModal,
  get_modal_state: getModalState,

  // ─── Format Regression Testing ──────────────────────────────────────────
  run_format_test: runFormatTest,
  run_regression_suite: runRegressionSuite,
  run_synth_tests: runSynthTests,

  // ─── Export Tools ───────────────────────────────────────────────────────
  export_wav: exportWav,
  furnace_cmd_log: furnaceCmdLog,
  export_mp3: exportMp3,
  export_stems: exportStems,
  export_pattern_text: exportPatternText,
  export_midi: exportMidi,
  export_mod: exportMod,
  export_native: exportNative,
  export_adf: exportAdf,
  share_song: shareSong,
  open_share: openShare,

  // ─── Console Capture ────────────────────────────────────────────────────
  get_console_errors: () => getConsoleErrors(),
  clear_console_errors: () => clearConsoleErrors(),
  hard_reload: () => {
    // Respond before reloading so the MCP tool call gets a response
    return scheduleHardReload(window);
  },
  unlock_audio: async () => {
    // Resume the AudioContext — equivalent to clicking in the browser.
    // Chrome requires a user gesture, but programmatic resume() works
    // once the page has had any prior interaction.
    try {
      const { getContext } = await import('tone');
      const ctx = getContext().rawContext as AudioContext;
      if (ctx.state !== 'running') {
        await ctx.resume();
      }
      return { ok: true, state: ctx.state };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  },
  evaluate_script: evaluateScript,

  // ─── Soak Test (dev-only) ───────────────────────────────────────────────
  dj_vj_action: async (params: Record<string, unknown>) => {
    const action = params.action as string;
    const args = (params.args as Record<string, unknown>) || {};
    const fn = window.__soakActions__?.[action];
    if (!fn) throw new Error(`Unknown soak action: ${action} (hooks not installed — is DEV mode active?)`);
    return fn(args);
  },
  get_frame_stats: () => {
    if (!window.__soakTelemetry__) throw new Error('Soak telemetry not installed (DEV mode only)');
    return window.__soakTelemetry__.getFrameStats();
  },
  get_gpu_stats: () => {
    if (!window.__soakTelemetry__) throw new Error('Soak telemetry not installed (DEV mode only)');
    return window.__soakTelemetry__.getGpuStats();
  },

  // ─── DJ Remote Control ─────────────────────────────────────────────────
  dj_get_state: getDJState,
  dj_get_channel_scopes: getDJChannelScopes,
  dj_get_playlist_state: getDJPlaylistState,
  dj_load_file: djLoadFile,
  dj_toggle_play: djTogglePlay,
  dj_stop: djStop,
  dj_cue: djCue,
  dj_sync: djSync,
  dj_crossfader: djCrossfader,
  dj_crossfader_curve: djCrossfaderCurve,
  dj_eq: djEQ,
  dj_eq_kill: djEQKill,
  dj_filter: djFilter,
  dj_volume: djVolume,
  dj_master_volume: djMasterVolume,
  dj_pitch: djPitch,
  dj_key_lock: djKeyLock,
  dj_nudge: djNudge,
  dj_loop: djLoop,
  dj_loop_clear: djLoopClear,
  dj_auto_dj_enable: djAutoDJEnable,
  dj_auto_dj_disable: djAutoDJDisable,
  dj_auto_dj_skip: djAutoDJSkip,
  dj_auto_dj_juggle_now: djAutoDJJuggleNow,
  dj_three_deck_showcase: djThreeDeckShowcase,
  set_auto_dj_config: setAutoDJConfig,
  dj_auto_dj_explain: getAutoDJExplain,
  dj_duck: djDuck,
  dj_unduck: djUnduck,
};

let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let backoffMs = INITIAL_BACKOFF_MS;
let disposed = false;
/** The notice in a tab that another tab replaced; null while this tab is not replaced. */
let replacedNotice: string | null = null;
let connectAttempts = 0;

function send(msg: BridgeResponse): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

/**
 * Dev only: a Vite save under src/engine|stores|bridge|audio|midi asks the page
 * to reload. While a bridge call is running (a master-FX measurement lasts up
 * to 90 s) or ran in the last few seconds, the reload waits; otherwise another
 * agent's save looked like a tab crash mid-measurement (2026-10-08).
 */
let callsInFlight = 0;
let lastCallActivityAt = 0;
let lastUserInputAt = 0;
if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'keydown', 'wheel'] as const) {
    window.addEventListener(type, () => { lastUserInputAt = Date.now(); }, { capture: true, passive: true });
  }
}
/** Music is playing anywhere: the tracker transport, a native engine's scopes, or a DJ deck. */
function audioPlaying(): boolean {
  if (useTransportStore.getState().isPlaying) return true;
  if (useOscilloscopeStore.getState().isActive) return true;
  const decks = useDJStore.getState().decks as Record<string, { isPlaying?: boolean }>;
  return Object.values(decks).some((d) => d.isPlaying);
}
const engineReloadGate = createReloadGate({
  inFlight: () => callsInFlight > 0,
  sinceLastActivityMs: () => (lastCallActivityAt === 0 ? Infinity : Date.now() - lastCallActivityAt),
  listening: () => audioPlaying() || Date.now() - lastUserInputAt < 15_000,
  reload: () => window.location.reload(),
});
import.meta.hot?.on('devilbox:engine-changed', engineReloadGate);

async function handleMessage(data: string): Promise<void> {
  let request: BridgeRequest;
  try {
    request = JSON.parse(data) as BridgeRequest;
  } catch {
    return;
  }

  if ((request as { type: string }).type === RELAY_AGENT_ATTACHED) {
    return;
  }
  if (request.type !== 'call') return;
  const outcome = await dispatchBridgeCall(request.method, request.params ?? {});
  if (outcome.ok) {
    send({ id: request.id, type: 'result', data: outcome.data });
  } else {
    send({ id: request.id, type: 'error', error: outcome.error });
  }
}

export type BridgeDispatchResult = { ok: true; data: unknown } | { ok: false; error: string };

/**
 * The one dispatch path into the handler table. The relay socket (handleMessage)
 * and the in-browser AI chat tool loop both go through here, so in-flight
 * bookkeeping and dialog annotation apply to both. The agent link (GF-9) passes
 * `agentLink`: aborted when the user disconnects the agent, which drops a call
 * that has not begun and stops what the agent started.
 */
export async function dispatchBridgeCall(
  method: string,
  params: Record<string, unknown>,
  agentLink?: AbortSignal,
): Promise<BridgeDispatchResult> {
  const handler = Object.prototype.hasOwnProperty.call(handlers, method) ? handlers[method] : undefined;
  if (!handler) return { ok: false, error: `Unknown method: ${method}` };

  // A call acts on the song the user will see, never on the placeholder the
  // boot restore is about to replace. The restore no longer waits for the
  // start dialog, so this wait is short and ends on apply, nothing, or failure.
  await whenBootRestoreDone();
  if (agentLink?.aborted) return { ok: false, error: 'The user disconnected the agent.' };

  callsInFlight++;
  lastCallActivityAt = Date.now();
  try {
    const result = await (agentLink ? runForAgent(method, params, handler, agentLink) : handler(params));
    return { ok: true, data: annotateBlockingDialog(method, result) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  } finally {
    callsInFlight--;
    lastCallActivityAt = Date.now();
  }
}

/**
 * Tell every caller when ANY dialog is blocking the UI.
 *
 * The app has separate blocking surfaces and each was introduced
 * without the others knowing: a `useUIStore` modal (the start dialog is one)
 * and the synth-error dialog (its own store, its own renderer in
 * App.tsx). Meanwhile `load_modland`, `play` and the rest still answer
 * `ok: true` from the store layer, so an agent driving DEViLBOX over MCP
 * reads a stalled engine with no reason given and goes hunting in the audio
 * graph. Reported repeatedly through 2026-09-22 as "why are you not
 * dismissing it", and again 2026-09-23: "there was a dialog in devilbox",
 * "you always miss those", "the mcp should be improved so you can see them
 * and dismiss them".
 *
 * So: every response carries the answer, and each one names the call that
 * clears it. A blocking dialog is reported on the SAME key shape whatever
 * kind it is, so a caller only has to look for one thing.
 *
 * This only REPORTS. Clearing is always an explicit call.
 */
function annotateBlockingDialog(method: string, result: unknown): unknown {
  // The calls that speak about dialogs themselves need no annotation.
  if (method === 'get_modal_state'
    || method === 'dismiss_errors' || method === 'dismiss_modal'
    || method === 'get_synth_errors') return result;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  try {
    const { modalOpen, synthErrorDialogOpen, synthError } =
      getModalState() as {
        modalOpen: string | null;
        synthErrorDialogOpen: boolean;
        synthError: { message?: string } | null;
      };

    if (synthErrorDialogOpen) {
      return {
        ...(result as Record<string, unknown>),
        blockingDialog: 'synth-error',
        synthError,
        blockingDialogHint:
          'A synth-error dialog is covering the UI'
          + (synthError?.message ? `: "${synthError.message.slice(0, 160)}"` : '')
          + '. The app may be half-started — engines can be stalled and every level '
          + 'will read zero. Clear it with dismiss_errors.',
      };
    }

    if (modalOpen) {
      return {
        ...(result as Record<string, unknown>),
        blockingDialog: modalOpen,
        blockingModal: modalOpen,
        blockingDialogHint: modalOpen === 'tips' || modalOpen === 'collab'
          ? `The start dialog ("${modalOpen}") is covering the UI and closing it starts the startup jingle and unlocks audio. Clear it with dismiss_modal.`
          : `A "${modalOpen}" modal is covering the UI. Clear it with dismiss_modal.`,
      };
    }

    return result;
  } catch {
    return result;
  }
}

function connect(): void {
  if (disposed) return;

  try {
    ws = new WebSocket(WS_URL);
  } catch {
    scheduleReconnect();
    return;
  }

  let receivedMessage = false;

  ws.onopen = () => {
    if (connectAttempts === 0) {
      console.log('[mcp-bridge] Connected to MCP relay');
    }
  };

  ws.onmessage = (event) => {
    // Only reset backoff when we actually receive a message (real MCP server is connected)
    if (!receivedMessage) {
      receivedMessage = true;
      backoffMs = INITIAL_BACKOFF_MS;
      connectAttempts = 0;
      console.log('[mcp-bridge] MCP server active');
    }
    handleMessage(typeof event.data === 'string' ? event.data : event.data.toString());
  };

  ws.onclose = (event) => {
    // A new connection is greeted again if an agent is still attached.
    if (event.code === RELAY_REPLACED_CLOSE_CODE) {
      ws = null;
      onReplacedByAnotherTab();
      return;
    }
    connectAttempts++;
    if (connectAttempts === 1) {
      console.log('[mcp-bridge] MCP relay not available, retrying...');
    }
    ws = null;
    // Always retry — never give up. The relay comes back after Express restarts,
    // HMR reloads, or Claude Code restarts. Backoff caps at 10s so recovery is fast.
    scheduleReconnect();
  };

  ws.onerror = () => {
    ws?.close();
  };
}

/**
 * Another DEViLBOX tab now holds the relay. Stay off it while that tab lives:
 * reconnecting would evict it, and the two would take turns forever. Say so in
 * this tab, with a way to take control back at once.
 */
function onReplacedByAnotherTab(): void {
  console.warn('[mcp-bridge] Another DEViLBOX tab took over MCP control; this tab stays off while that tab is open');
  replacedNotice = useNotificationStore.getState().addNotification({
    type: 'warning',
    message: 'Another DEViLBOX tab has taken over MCP control. Commands from Claude now go to that tab, not this one.',
    duration: 0,
    action: { label: 'Take Control Here', run: () => { claimControl(true); takeControl(); } },
  });
}

/**
 * The tab in control holds a Web Lock, which the browser frees when that tab goes, also in a crash.
 * The newest tab steals it; the tab it was stolen from queues, and takes the relay back when it is free.
 * A tab replaced from another browser or origin keeps its own lock, so it stays off and the two never fight.
 */
function claimControl(steal: boolean): void {
  let held = false;
  let takeBack: ReturnType<typeof setTimeout> | undefined;
  navigator.locks?.request(CONTROL_LOCK, { steal }, () => {
    held = true;
    if (!steal) takeBack = setTimeout(() => { if (replacedNotice) takeControl(); }, TAKE_BACK_DELAY_MS);
    return new Promise<never>(() => { /* held until the tab goes or another steals it */ });
  }).catch(() => {
    clearTimeout(takeBack);
    if (held) claimControl(false);
  });
}

/** Reconnect this tab to the relay, which hands it control from any other tab. */
function takeControl(): void {
  if (disposed || ws) return;
  if (replacedNotice) useNotificationStore.getState().removeNotification(replacedNotice);
  replacedNotice = null;
  backoffMs = INITIAL_BACKOFF_MS;
  connectAttempts = 0;
  connect();
}

function scheduleReconnect(): void {
  if (disposed || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
    backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
  }, backoffMs);
}

export function initMCPBridge(): void {
  if (ws || disposed) return;
  // The relay serves developers only and refuses hosted pages. The agent link starts with AppLayout (useAgentLink).
  if (!isLocalPage()) return;
  claimControl(true);
  connect();
}

export function disposeMCPBridge(): void {
  disposed = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    ws.close();
    ws = null;
  }
}

/**
 * What a paired AI agent may do (GF-9). The ONE allow list: the helper registers and forwards only
 * these tools, and the page checks every call again. A tool that is not named here is blocked.
 *
 * Never add a tool that runs script, runs any command by name, reads or writes files by path,
 * fetches an address, uploads, or forwards to another tool by name.
 *
 * Leaf module: the server bundles it (serverImportsStayLeaf.test.ts).
 */
export const AGENT_TOOLS: ReadonlySet<string> = new Set([
  // Read the song
  'get_song_info', 'get_full_state', 'get_project_metadata', 'get_pattern', 'get_pattern_list', 'get_pattern_order',
  'get_cell', 'get_channel_column', 'search_pattern', 'get_pattern_stats', 'diff_patterns', 'render_pattern_text',
  'validate_pattern', 'analyze_song', 'get_format_state', 'get_history_state', 'get_clipboard_state',
  // Write the song
  'set_project_metadata', 'set_cell', 'set_cells', 'clear_cell', 'clear_pattern', 'clear_channel', 'auto_name_channels',
  'fill_range', 'write_note_sequence', 'add_pattern', 'duplicate_pattern', 'resize_pattern', 'set_channel_count',
  'set_pattern_order', 'add_to_order', 'remove_from_order', 'insert_row', 'delete_row', 'swap_channels', 'undo', 'redo',
  'new_song', 'generate_pattern', 'transform_pattern', 'generate_break_pattern', 'list_chord_progressions',
  'build_chord_progression',
  // Cursor, selection and view
  'get_cursor', 'move_cursor', 'get_selection', 'select_range', 'select_all', 'clear_selection', 'copy_selection',
  'cut_selection', 'paste', 'transpose_selection', 'interpolate_selection', 'humanize_selection', 'scale_volume',
  'fade_volume', 'get_editor_state', 'set_octave', 'set_edit_step', 'toggle_record_mode', 'set_follow_playback',
  'get_ui_state', 'set_active_view', 'set_status_message', 'set_tracker_zoom', 'set_column_visibility', 'toggle_bookmark',
  'get_modal_state', 'dismiss_modal', 'get_synth_errors', 'dismiss_errors',
  // Playback
  'play', 'stop', 'pause', 'get_playback_state', 'set_bpm', 'set_speed', 'set_swing', 'set_global_pitch',
  'set_tracker_key_lock', 'toggle_metronome', 'seek_to', 'set_looping', 'trigger_note', 'release_note', 'release_all_notes',
  // Instruments
  'get_instruments_list', 'get_instrument', 'get_current_instrument', 'select_instrument', 'create_instrument',
  'update_instrument', 'delete_instrument', 'clone_instrument', 'get_synth_config', 'update_synth_config',
  'set_synth_param', 'get_loaded_synths', 'get_sample_info', 'get_sample_waveform', 'slice_instrument', 'get_slices',
  'get_instrument_labels', 'set_instrument_label',
  // Mixer, effects and dub
  'get_mixer_state', 'get_channel_state', 'set_master_volume', 'set_master_mute', 'set_channel_volume', 'set_channel_pan',
  'set_channel_mute', 'set_channel_solo', 'solo_channel', 'mute_all_channels', 'unmute_all_channels',
  'set_sample_bus_gain', 'set_synth_bus_gain', 'auto_mix', 'set_auto_effect', 'cancel_auto_effect',
  'get_channel_effect_slots', 'set_master_effects', 'add_master_effect', 'update_master_effect', 'remove_master_effect',
  'toggle_master_effect', 'route_parameter', 'set_channel_dub_send', 'set_dub_bus_enabled', 'set_dub_bus_settings',
  'set_dub_bleed', 'get_dub_bus_state', 'fire_dub_move', 'release_dub_move', 'set_auto_dub_config', 'get_auto_dub_state',
  'clear_dub_automation', 'get_channel_roles',
  // Listen
  'get_audio_state', 'get_audio_level', 'get_audio_analysis', 'get_audio_context_info', 'get_final_output_level',
  'get_instrument_level', 'get_voice_state', 'wait_for_audio', 'analyze_instrument_spectrum',
  // DJ
  'dj_get_state', 'dj_get_playlist_state', 'dj_toggle_play', 'dj_stop', 'dj_cue', 'dj_sync', 'dj_crossfader',
  'dj_crossfader_curve', 'dj_eq', 'dj_eq_kill', 'dj_filter', 'dj_volume', 'dj_master_volume', 'dj_pitch', 'dj_key_lock',
  'dj_nudge', 'dj_loop', 'dj_loop_clear', 'dj_auto_dj_enable', 'dj_auto_dj_disable', 'dj_auto_dj_skip', 'dj_duck', 'dj_unduck',
  // Libraries inside the app, and help
  'search_modland', 'get_modland_formats', 'load_modland', 'search_modarchive', 'load_modarchive', 'search_hvsc',
  'get_hvsc_featured', 'browse_hvsc', 'load_hvsc', 'get_mcp_help',
]);

/** The page call behind the library loads. No agent tool of this name exists in the helper. */
const LIBRARY_LOAD = 'load_file';
const LIBRARY_LOAD_FIELDS = new Set(['filename', 'data', 'subsong', 'companionFiles']);

/** Files that can hold instruments with script or addresses, or hide such a file. */
const PROJECT_FILE = /\.(dbx|json|zip|xml|dbi|dbpat)$/i;
const isZip = (base64: string): boolean => base64.startsWith('UEs');

const BLOCKED_KEY = /^(supercollider|wam|script|__proto__|constructor|prototype)$|ur[li]$/i;
/** Every WAM type loads its script from another web site, the named ones too. */
const BLOCKED_TYPE = /^\s*(supercollider|wam)/i;
const TYPE_KEYS = new Set(['synthType', 'type', 'effectType', 'configKey', 'param']);
const ADDRESS = /^([\\/]{2}|(javascript|data|blob|file|https?|wss?):)/i;
/** As a browser reads an address: control characters and spaces in it are dropped. */
// eslint-disable-next-line no-control-regex
const isAddress = (value: string): boolean => ADDRESS.test(value.replace(/[\x00-\x20]/g, ''));

function refuseValue(value: unknown, nested: boolean): string | null {
  if (typeof value === 'string') return nested && isAddress(value) ? 'an address is not allowed here' : null;
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const v of value) {
      const refusal = refuseValue(v, true);
      if (refusal) return refusal;
    }
    return null;
  }
  for (const [key, v] of Object.entries(value)) {
    if (BLOCKED_KEY.test(key)) return `"${key}" is not allowed`;
    if (TYPE_KEYS.has(key) && typeof v === 'string' && (BLOCKED_TYPE.test(v) || BLOCKED_KEY.test(v))) return `"${v}" is not allowed`;
    // Text fields of a tool itself (a song description) may name a web page; settings inside an object may not.
    const refusal = refuseValue(v, nested || typeof v === 'object');
    if (refusal) return refusal;
  }
  return null;
}

function refuseLibraryLoad(params: Record<string, unknown>): string | null {
  const extra = Object.keys(params).find((k) => !LIBRARY_LOAD_FIELDS.has(k));
  if (extra) return `"${extra}" is not allowed`;
  const companions = params.companionFiles ?? {};
  if (typeof companions !== 'object' || companions === null) return 'the companion files are not readable';
  for (const [name, data] of [[params.filename, params.data], ...Object.entries(companions)]) {
    if (typeof name !== 'string' || typeof data !== 'string') return 'the file is not readable';
    // atob skips white space, so it could hide the first bytes from the check below.
    if (PROJECT_FILE.test(name.trim()) || /\s/.test(data) || isZip(data)) return 'project files and zip files are blocked for agents';
  }
  return null;
}

/** Why a paired agent may not make this call on the page, or null when it may. */
export function agentCallRefusal(method: string, params: Record<string, unknown>): string | null {
  const reason = method === LIBRARY_LOAD
    ? refuseLibraryLoad(params)
    : AGENT_TOOLS.has(method) ? refuseValue(params, false) : 'this tool is not on the list for agents';
  return reason && `Blocked by DEViLBOX agent control: ${method}: ${reason}.`;
}

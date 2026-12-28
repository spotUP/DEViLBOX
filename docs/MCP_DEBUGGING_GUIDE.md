# MCP Debugging Guide for DEViLBOX

## Overview

Writing or composing through the MCP: read [`AGENT_TRACKER_GUIDE.md`](AGENT_TRACKER_GUIDE.md) first (page check, write-tool argument shapes, effect-command help topics, verify-after-write).

DEViLBOX includes a Model Context Protocol (MCP) server that gives Claude full programmatic access to the tracker — reading state, writing patterns, controlling playback, analyzing audio, and debugging synth issues. It's the ultimate debugging tool for the app.

### Architecture

There are **three independent processes** that must all be running and connected:

```
Claude Code ←stdio→ MCP Subprocess (PID A) ←WS:4003→ Express Dev Server (PID B) ←WS:4003→ Browser SPA
```

**Detailed flow:**

1. **Express Dev Server** (`npm run dev` → `server/src/index.ts`): Starts HTTP on port 3001 AND a WebSocket relay on port 4003. This is the **central message broker**.
2. **MCP Subprocess** (`server/src/mcp/index.ts`): Started by Claude Code via `.mcp.json`. Communicates with Claude over stdio. Connects to the WS relay on port 4003 as a **client** (path: `/mcp`).
3. **Browser SPA** (`src/bridge/MCPBridge.ts`): Connects to the WS relay on port 4003 as a **client** (root path).

The Express relay routes messages: MCP subprocess → browser → response back to MCP subprocess.

#### Port 4003 Ownership & Race Condition

**Both** the Express server and the MCP subprocess call `startRelay()` from `wsRelay.ts`. The first process to start **owns** port 4003 (server mode). The second gets `EADDRINUSE` and falls back to **client mode** (connects to `ws://localhost:4003/mcp`).

**Correct startup order:** Express first (owns 4003), then MCP subprocess (client mode). This is the normal `npm run dev` → Claude Code session flow.

**Problem scenario:** If the MCP subprocess starts first (owns 4003), then Express starts and can't bind, the Express relay won't work. Or if Express restarts (Vite HMR, crash), it grabs port 4003 from the MCP subprocess's dead server, and the MCP subprocess loses its connection with no reconnection logic.

**Key diagnostic:** Run `lsof -nP -iTCP:4003` to see who owns the port and who's connected.

### Components

- **MCP Server** (`server/src/mcp/mcpServer.ts`): Defines ~130 tools using `@modelcontextprotocol/sdk`, each calling `callBrowser()` to reach the browser
- **WS Relay** (`server/src/mcp/wsRelay.ts`): Three-party WebSocket broker. Server mode (own port 4003) or client mode (connect to existing relay on `/mcp` path)
- **Browser Bridge** (`src/bridge/MCPBridge.ts`): Auto-connects to `ws://localhost:4003`, dispatches tool calls to Zustand stores and engine APIs, auto-reconnects with exponential backoff (2s initial, 30s max)

## Setup

### 1. Start the dev server FIRST

```bash
npm run dev
```

This starts Vite (port 5174), Express API (port 3001), AND the WS relay (port 4003). **The Express server must own port 4003 before the MCP subprocess starts.**

### 2. Open DEViLBOX in browser

Navigate to `http://localhost:5174`. The MCP bridge auto-connects in dev mode (console shows `[mcp-bridge] Connected to MCP relay`).

### 3. MCP auto-starts with Claude Code

The `.mcp.json` at project root configures the MCP server. Claude Code starts it automatically. The MCP subprocess detects port 4003 is already taken (by Express) and connects as a **client** to the relay.

If starting a new session after adding `.mcp.json`, restart Claude Code to pick it up.

### 4. Click anywhere to unlock audio

Most audio debug tools require the AudioContext to be running. Click anywhere in the app or press Play to unlock it.

## Agent control for users (hosted page and desktop app)

Separate from the developer relay above. The agent starts the helper, `npx tsx server/src/mcp/helper.ts`, as its MCP server. The helper listens on `127.0.0.1:4013`, and the page dials it only while "Let an AI agent control DEViLBOX" is on. The switch is in the AI side panel (menu, AI Assistant, or Ctrl+L), part Agent Control.

1. Switch agent control on in the side panel, part Agent Control.
2. Tell the agent to call `start_pairing` and type its code there. This is needed once.
3. While an agent is connected the side panel says "Agent in control" with Disconnect at its top. With the panel closed the top bar shows a small Agent sign; a click on it opens the panel. In fullscreen the sign holds Disconnect itself.

Only the tools in `src/lib/agentControl/agentTools.ts` work there. Scripts, commands by name and files by path are blocked, and a new tool stays blocked until it is added to that list. To try a local build, start the helper with `DEVILBOX_HELPER_LOCAL_PAGE=http://localhost:5174`. Threats and answers: `thoughts/shared/plans/2026-12-22-agent-control-switch.md`.

## Troubleshooting Connection Issues

### "No browser connected" Error

Only a hosted tab open (`devilbox.uprough.net`)? That gives exactly this error on purpose: the relay refuses non-localhost origins (`[mcp-bridge] Refused hosted origin` in the relay log) and the hosted bundle does not connect. Open `http://localhost:5174`. The hosted page has its own way in, see "Agent control for users".

This is the most common issue. It means `callBrowser()` in the MCP subprocess found no active WebSocket connection to the relay/browser.

**Diagnosis steps:**

```bash
# 1. Check who owns port 4003
lsof -nP -iTCP:4003 -sTCP:LISTEN
# Should show the Express dev server (node) LISTENING

# 2. Check all connections on 4003
lsof -nP -iTCP:4003
# Should show:
#   - Express LISTENING on 127.0.0.1:4003 (loopback only; pages from another origin or machine are refused)
#   - Browser ESTABLISHED connection (Chrome/Firefox process)
#   - MCP subprocess ESTABLISHED connection (node process from mcp/index.ts)

# 3. Check MCP subprocess specifically
ps aux | grep "mcp/index.ts" | grep -v grep
# Note the PID, then:
lsof -nP -p <MCP_PID> | grep TCP
# Should show a TCP connection to localhost:4003. If EMPTY = no connection = broken.

# 4. Check browser console for bridge status
# Look for: "[mcp-bridge] Connected to MCP relay"
```

**Common causes and fixes:**

| Cause | Symptom | Fix |
|-------|---------|-----|
| Dev server not running | No process on port 4003 | Run `npm run dev` |
| Browser not open | No browser WS connection | Open `http://localhost:5174` |
| Browser on wrong URL | Bridge doesn't load | Must be on localhost:5174 (dev mode) |
| MCP started before Express | MCP owned 4003, then lost it when Express restarted | **Restart Claude Code** — it re-spawns MCP subprocess in client mode. Claude Code does NOT auto-restart killed MCP subprocesses mid-session. |
| Express restarted (HMR/crash) | Express reclaimed port 4003, MCP subprocess lost its server | Same fix: restart Claude Code |
| Port 4003 stuck from old process | `EADDRINUSE` for both Express and MCP | Find and kill the process: `lsof -nP -iTCP:4003 -sTCP:LISTEN`, then `kill <PID>` |
| MCP subprocess not started | `.mcp.json` not picked up | Restart Claude Code to re-read `.mcp.json` |

**Nuclear option:** Kill everything and restart:
```bash
# Find and kill Express dev server
lsof -nP -iTCP:3001 -sTCP:LISTEN  # get PID
kill <PID>

# Restart dev server (Express will own 4003)
npm run dev

# Restart Claude Code — it re-spawns the MCP subprocess, which connects as client to 4003
# (Claude Code does NOT auto-restart killed MCP subprocesses mid-session)
# Then open browser to localhost:5174
```

### Browser Connected But MCP Not Working

If the browser console shows `[mcp-bridge] Connected to MCP relay` but MCP tools still return "No browser connected":

1. The browser is connected to Express's relay ✅
2. But the MCP subprocess is NOT connected to the relay ❌
3. Check MCP subprocess TCP connections (step 3 above)
4. Kill and let Claude Code restart it

### Verifying Full Chain

All three links must be active:

```bash
# Link 1: Express relay listening
lsof -nP -iTCP:4003 -sTCP:LISTEN  # ✅ Express node process

# Link 2: Browser connected to relay
lsof -nP -iTCP:4003 -sTCP:ESTABLISHED  # ✅ Should see Chrome/browser process

# Link 3: MCP subprocess connected to relay
lsof -nP -p <MCP_PID> | grep 4003  # ✅ Should see ESTABLISHED connection
```

If all three are present and you still get "No browser connected", check that the MCP subprocess connected to the **correct path** (`/mcp`). The relay differentiates browser clients (root path) from MCP clients (`/mcp` path).

## Tool Reference (~130 tools)

**Tip:** Call `get_mcp_help` to get the full categorized tool listing at runtime.

### Song & Project

| Tool | Purpose |
|------|---------|
| `get_song_info` | BPM, speed, pattern count, channels, order, editor mode, playback state |
| `get_full_state` | Everything at once — song, playback, cursor, mixer, UI, instruments, patterns |
| `get_project_metadata` | Name, author, description, dirty state |
| `set_project_metadata` | Update name/author/description |

### Pattern Reading

| Tool | Purpose |
|------|---------|
| `get_pattern` | Full pattern data with optional filtering (rows, channels, compact mode) |
| `get_pattern_list` | All patterns with index, name, length |
| `get_pattern_order` | Song arrangement (pattern order) |
| `get_cell` | Single cell with all fields (note, instrument, volume, effects, flags, probability) |
| `get_channel_column` | Column of data from one channel across all rows |
| `search_pattern` | Find cells matching note/instrument/effect criteria |
| `get_pattern_stats` | Note density, instrument/effect usage distribution |
| `diff_patterns` | Cell-by-cell comparison of two patterns |
| `render_pattern_text` | ASCII tracker view — great for visual inspection in chat |
| `validate_pattern` | Check for missing instruments, orphan note-offs, unusual values |

### Pattern Writing

| Tool | Purpose |
|------|---------|
| `set_cell` | Set a single cell — note as number (1-96) or string ("C-4", "OFF") |
| `set_cells` | Batch set multiple cells |
| `clear_cell` / `clear_pattern` / `clear_channel` | Clear data |
| `fill_range` | Fill rows with a repeating cell pattern |
| `write_note_sequence` | Write a melody/scale/arpeggio to consecutive rows |
| `add_pattern` / `duplicate_pattern` / `resize_pattern` | Pattern management |
| `set_pattern_order` / `add_to_order` / `remove_from_order` | Song arrangement |
| `insert_row` / `delete_row` / `swap_channels` | Row/channel operations |

### Transport & Playback

| Tool | Purpose |
|------|---------|
| `play` / `stop` / `pause` | Playback control (requires prior AudioContext unlock) |
| `get_playback_state` | Full state: position, BPM, speed, swing, groove, metronome |
| `set_bpm` / `set_speed` / `set_swing` | Tempo control |
| `set_global_pitch` | Transpose all playback (-16 to +16 semitones) |
| `toggle_metronome` | Toggle metronome |
| `seek_to` | Jump to position/row |

### Cursor & Selection

| Tool | Purpose |
|------|---------|
| `get_cursor` / `move_cursor` | Read/move cursor position |
| `get_selection` / `select_range` / `select_all` / `clear_selection` | Block selection |

### Transforms

| Tool | Purpose |
|------|---------|
| `transpose_selection` | Transpose notes by N semitones |
| `interpolate_selection` | Interpolate values (volume, cutoff, pan) with curve shapes |
| `humanize_selection` | Add random volume variation |
| `scale_volume` / `fade_volume` | Volume scaling and fading |

### Mixer

| Tool | Purpose |
|------|---------|
| `get_mixer_state` / `get_channel_state` | Read mixer state |
| `set_master_volume` / `set_master_mute` | Master output control |
| `set_channel_volume` / `set_channel_pan` / `set_channel_mute` / `set_channel_solo` | Per-channel control |
| `solo_channel` / `mute_all_channels` / `unmute_all_channels` | Quick operations |
| `set_sample_bus_gain` / `set_synth_bus_gain` | Bus gain offsets (dB) |

### Instruments

| Tool | Purpose |
|------|---------|
| `get_instruments_list` | All instruments with id, name, type, synthType |
| `get_instrument` | Full config (minus binary data) |
| `get_current_instrument` | Currently selected instrument |
| `select_instrument` / `create_instrument` / `update_instrument` / `delete_instrument` / `clone_instrument` | CRUD operations |

### Sample Instruments

| Tool | Purpose |
|------|---------|
| `get_sample_info` | Loop points, sampleRate, base note, slices, decoded buffer info, multi-map |
| `get_sample_waveform` | Downsampled waveform data (min/max pairs) for visual inspection |

### Synth Configuration

| Tool | Purpose |
|------|---------|
| `get_synth_config` | Full synth sub-config: TB303, Furnace, envelope, filter, effects, LFO, etc. |
| `update_synth_config` | Update a synth sub-config (e.g., `configKey: "tb303"`, `updates: { cutoff: 0.7 }`) |
| `set_synth_param` | Set real-time parameter on a running synth instance |
| `get_loaded_synths` | List all synth instances currently loaded in the engine |

### Note Triggering (Testing & Preview)

| Tool | Purpose |
|------|---------|
| `trigger_note` | Play a note on any instrument (with optional auto-release duration) |
| `release_note` | Release a held note |
| `release_all_notes` | Panic — release all active notes |

### Audio Analysis & Debugging

| Tool | Purpose |
|------|---------|
| `get_audio_state` | AudioContext state, master volume, bus gains, master effects chain |
| `get_audio_context_info` | sampleRate, state (running/suspended/closed), latency metrics |
| `get_audio_analysis` | Real-time FFT spectrum, RMS/peak levels, band energy (sub/bass/mid/high), beat detection |
| `get_voice_state` | Voice allocation: active/free/max voices, utilization %, per-voice details |
| `get_instrument_level` | Per-instrument RMS & peak from analyser node |

### Master Effects Chain

| Tool | Purpose |
|------|---------|
| `add_master_effect` | Add Reverb, Delay, Distortion, Chorus, Phaser, EQ3, Compressor, etc. |
| `update_master_effect` | Tweak effect parameters |
| `remove_master_effect` / `toggle_master_effect` | Remove or bypass effects |

### AI Composition

| Tool | Purpose |
|------|---------|
| `analyze_song` | Detect key, scale, chords, channel roles (Krumhansl-Schmuckler algorithm) |
| `generate_pattern` | Generate bass/drums/arpeggio/chord/melody/euclidean patterns (auto-detects key) |
| `transform_pattern` | Transform: transpose, reverse, rotate, invert, retrograde, augment, diminish, humanize |

### Synth Programming

| Tool | Purpose |
|------|---------|
| `analyze_instrument_spectrum` | Trigger note + capture FFT → fundamental, harmonics, centroid, brightness, envelope |
| `sweep_parameter` | Sweep a synth param from→to, measuring spectral response at each step |

### Live Performance

| Tool | Purpose |
|------|---------|
| `start_monitoring` | Start ring-buffer audio capture (RMS, peak, band energy, beat detection) |
| `get_monitoring_data` | Read monitoring buffer: energy profile, BPM estimate, time-series snapshots |
| `stop_monitoring` | Stop the audio monitor |
| `auto_mix` | Reactive mixer: `balance`, `duck_bass`, `emphasize_melody`, `reset` |
| `set_auto_effect` | Audio-reactive modulation of master effect params (maps audio source → param) |
| `cancel_auto_effect` | Cancel an active audio-reactive modulation |

### Auto DJ Beat Juggling

| Tool | Purpose |
|------|---------|
| `dj_auto_dj_explain` | `juggle.mode`, `juggle.intensity` and `juggle.telemetry` (the debug panel's Beat Juggling section) |
| `dj_auto_dj_juggle_now` | One juggle tick now; timing gates skipped (the debug panel's Juggle Now button) |

Reading `juggle.telemetry`:

- `active: false` with mode `MUSICAL` or `PERFORMER` is waiting, not off. `safety` holds the reason (for example `stand-alone: set phase OPENING`). The debug panel shows `Waiting - <safety>`; it shows `Off` only for mode `OFF`.
- `standalone` is the stand-alone juggle in progress (a juggle anywhere in the set, not only in a transition): `{ trigger, source, phase: 'loading' | 'cued' | 'running', deck }`. `null` means none is running.
- `budget` is `{ juggledFraction, secondsSinceLastJuggle, cooldownSec }`; a juggle waits while `secondsSinceLastJuggle < cooldownSec`.
- A tracker module's beat grid comes from its order list (`trackAnalysis.tempoSource` is `module`); audio files use `audio`. `tempoSource` is not yet in `dj_get_state`; read it with `evaluate_script` on the DJ store deck `trackAnalysis`.

### Modland Archive (190K+ tracker modules)

| Tool | Purpose |
|------|---------|
| `search_modland` | Search by name, format, author. Prefix-matching. |
| `get_modland_formats` | List all available formats with file counts |
| `load_modland` | Download & load a module for playback (server-side caching, auto-play) |

### HVSC — C64 SID Tunes (80K+)

| Tool | Purpose |
|------|---------|
| `search_hvsc` | Search by filename, author, path, copyright |
| `get_hvsc_featured` | Curated classics (Rob Hubbard, Martin Galway, Jeroen Tel) |
| `browse_hvsc` | Browse HVSC directory tree |
| `load_hvsc` | Download & play a SID tune (CORS-proxied, cached 24h) |

### File Loading & Audio Measurement

| Tool | Purpose |
|------|---------|
| `load_file` | Load any music file from disk (188+ formats) |
| `get_audio_level` | Measure RMS/peak over a time window |
| `wait_for_audio` | Wait until audio output is detected (polling) |

### Utility

| Tool | Purpose |
|------|---------|
| `get_mcp_help` | List all tools grouped by category (optional filter) |
| `batch` | Execute multiple tool calls in sequence (atomic multi-step) |

### Other

| Tool | Purpose |
|------|---------|
| `get_editor_state` / `set_octave` / `set_edit_step` / `toggle_record_mode` / `set_follow_playback` | Editor settings |
| `get_ui_state` / `set_active_view` / `set_status_message` / `set_tracker_zoom` | UI control |
| `get_history_state` / `undo` / `redo` | Undo/redo |
| `get_synth_errors` / `dismiss_errors` | Error diagnostics |
| `get_format_state` | Loaded WASM engines, Furnace/Hively/SID metadata |
| `get_midi_state` | MIDI devices, CC mappings, learning mode |
| `get_arrangement_state` | DAW timeline: tracks, clips, markers |
| `get_clipboard_state` / `copy_selection` / `cut_selection` / `paste` | Clipboard |
| `get_command_list` / `execute_command` | Keyboard command registry |
| `set_column_visibility` / `toggle_bookmark` | Editor config |
| `get_oscilloscope_info` | Oscilloscope state |

## Debugging Workflows

### 1. "What's the current state of the tracker?"

```
Use: get_song_info
```

Returns BPM, speed, pattern count, channel count, current pattern, playback state, editor mode — everything you need to orient yourself.

For a complete dump:

```
Use: get_full_state
```

### 2. "What does pattern 0 look like?"

```
Use: render_pattern_text (patternIndex: 0, startRow: 0, endRow: 31)
```

Returns an ASCII tracker view:
```
Row | Ch00         | Ch01         | Ch02         | Ch03
--------------------------------------------------------
000 | C-4 01 40 ...| --- .. .. ...| --- .. .. ...| --- .. .. ...
001 | --- .. .. ...| --- .. .. ...| --- .. .. ...| --- .. .. ...
004 | E-4 01 30 ...| --- .. .. ...| --- .. .. ...| --- .. .. ...
```

### 3. "Are there any issues with the pattern data?"

```
Use: validate_pattern
```

Checks for:
- Notes without instruments
- References to non-existent instruments
- Orphan note-offs (OFF without prior note-on)
- Unusual volume values

### 4. "Why is there no audio?"

Check in this order:

1. `get_audio_state` → Is `initialized: true`? Is `contextState: "running"`?
   - If `contextState: "suspended"` → User needs to click in the browser to unlock audio
2. `get_audio_state` → Is `masterMuted: true`? Is `masterVolume` at -60?
3. `get_mixer_state` → Are channels muted?
4. `get_synth_errors` → Any synth initialization failures?
5. `get_playback_state` → Is `isPlaying: true`?
6. `get_instruments_list` → Are there any instruments loaded?
7. `get_format_state` → Which WASM engine is loaded (if any)?

### 5. "Is the synth configured correctly?"

```
Use: get_synth_config (id: <instrumentId>)
```

Returns the full synth-specific configuration. For a TB-303:
```json
{
  "synthType": "TB303",
  "tb303": {
    "cutoff": 0.5,
    "resonance": 0.5,
    "envMod": 0.5,
    "decay": 0.5,
    "filterSelect": 0,
    ...
  }
}
```

Key things to check:
- **TB303**: `filterSelect` must be 0 (DiodeLadder) or 5 (MissThang). Any other value kills the sound.
- **Furnace**: Check `furnace.platformId` matches the expected chip.
- **Sample**: Use `get_sample_info` to check loop points, sampleRate, decoded buffer.

### 6. "What does the audio spectrum look like right now?"

```
Use: get_audio_analysis
```

Returns:
- `rms`: Overall loudness (0-1)
- `peak`: Peak level (0-1)
- `fftSpectrum`: 64-bin frequency spectrum (dB values)
- `bandEnergy`: Sub/bass/mid/high energy levels (0-1)
- `beat`: Whether a beat was detected this frame

Requires audio to be playing and AudioContext to be running.

### 7. "How many voices are active?"

```
Use: get_voice_state
```

Returns per-voice details: which note, which instrument, velocity, whether it's releasing, and how old it is. Shows utilization percentage.

### 8. "I want to test if an instrument sounds correct"

```
Use: trigger_note (id: 1, note: "C4", velocity: 100, duration: 0.5)
```

This triggers a note and auto-releases after 0.5 seconds. Then check:
```
Use: get_instrument_level (id: 1)
```

### 9. "Compare what changed between two patterns"

```
Use: diff_patterns (patternA: 0, patternB: 1)
```

Shows every cell that differs between the two patterns.

### 10. "Debug a WASM engine issue"

1. `get_format_state` → Which engine is loaded?
2. `get_synth_errors` → Any WASM crashes or init failures?
3. `get_loaded_synths` → Is the synth instance actually created?
4. `get_audio_context_info` → sampleRate, latency (mismatched sampleRate can cause issues)

### 11. "Write a test pattern programmatically"

```
# Write a C major arpeggio on channel 0
Use: write_note_sequence (
  channel: 0,
  startRow: 0,
  step: 4,
  notes: ["C-4", "E-4", "G-4", "C-5", "G-4", "E-4"],
  instrument: 1
)

# Add a bass line on channel 1
Use: write_note_sequence (
  channel: 1,
  startRow: 0,
  step: 8,
  notes: ["C-2", "F-2", "G-2", "C-2"],
  instrument: 2
)

# Verify
Use: render_pattern_text (channels: [0, 1])
```

### 12. "Check the master effects chain"

```
Use: get_audio_state
```

Shows all master effects with their parameters, enabled state, and wet/dry mix. Use `add_master_effect`, `update_master_effect`, `toggle_master_effect`, `remove_master_effect` to control them.

### 13. "Search and play a module from Modland"

```
Use: search_modland (query: "commando", format: "Protracker")
  → Returns list of matching modules with full_path

Use: load_modland (full_path: "pub/modules/Protracker/Rob Hubbard/commando.mod")
  → Downloads, loads, and auto-plays
```

### 14. "Find and play a C64 SID tune"

```
Use: search_hvsc (query: "hubbard commando")
  → Returns matching SID files with path, author, SID model

Use: load_hvsc (path: "MUSICIANS/H/Hubbard_Rob/Commando.sid")
  → Downloads via proxy, loads, and auto-plays
```

### 15. "Analyze a sound and tweak it"

```
Use: analyze_instrument_spectrum (instrumentId: 0, note: "C-3")
  → Returns fundamental frequency, harmonics, centroid, brightness, envelope

Use: sweep_parameter (instrumentId: 0, parameter: "cutoff", from: 0, to: 1, steps: 10)
  → Returns spectral response at each cutoff value — find the sweet spot
```

### 16. "Do multiple things at once"

```
Use: batch (operations: [
  { tool: "set_bpm", args: { bpm: 140 } },
  { tool: "set_cell", args: { channel: 0, row: 0, note: "C-4", instrument: 1 } },
  { tool: "set_cell", args: { channel: 0, row: 4, note: "E-4", instrument: 1 } },
  { tool: "play", args: {} }
])
```

## Important Notes

### AudioContext Must Be Unlocked

Tools that access the audio engine (`get_audio_analysis`, `get_voice_state`, `get_audio_context_info`, `get_instrument_level`, `trigger_note`, `set_synth_param`) require the AudioContext to be in the "running" state. The user must click in the browser at least once to unlock it.

### Browser Must Be Connected (Three-Link Chain)

All MCP tools require a three-link WebSocket chain: MCP subprocess → Express relay (port 4003) → Browser. If ANY link is broken, tools return `"No browser connected"`.

Common breakage: the MCP subprocess loses its connection to the relay (e.g., Express restarted and reclaimed port 4003). The browser may show "Connected to MCP relay" in its console, but that only means the browser→relay link is up. The MCP→relay link is separate.

**Quick fix:** Kill the MCP subprocess (`ps aux | grep mcp/index.ts`, then `kill <PID>`). Claude Code auto-restarts it, and it reconnects as a client.

See **Troubleshooting Connection Issues** above for detailed diagnosis.

### Dev Mode Only

The MCP bridge only initializes when `import.meta.env.DEV` is true (during `npm run dev`). It does not run in production builds.

### Note Values

- `0` = empty
- `1-96` = notes (C-0 through B-7, 1-indexed)
- `97` = note off
- String format: `"C-4"`, `"F#3"`, `"OFF"`, `"---"`

### Binary Data

Sample audio buffers and raw instrument data are excluded from JSON responses (replaced with `[binary]` or omitted). Use `get_sample_waveform` for visual waveform data.

## Tool-Discovery Race (2026-04-21)

**Symptom:** Claude Code's `/mcp` command reports "Connected to devilbox-tracker" and `ListMcpResourcesTool` round-trips successfully, but `ToolSearch` returns **zero** devilbox tools. The MCP subprocess is alive, TCP ESTABLISHED to 4003, and 163 `server.tool()` calls have run — yet tools like `get_song_info`, `play_fur`, `load_modland` are not callable from Claude.

**What's happening (observed, not proven):** Claude Code queries `tools/list` during the initial handshake. If the subprocess hasn't yet called `StdioServerTransport.connect()` — because tsx is still bootstrapping the TypeScript runtime or the 163 registrations are still running — the harness sees an empty tools list and **caches that result for the session**. Later reconnects via `/mcp` don't invalidate the cache.

**Diagnostic:** `server/src/mcp/index.ts` prints phase timings to stderr. In a working run you should see something like:

```
[mcp] subprocess spawned (pid=14158)
[mcp] +3ms relay started
[mcp] +47ms tools registered
[mcp] +48ms ready — DEViLBOX MCP server running on stdio
```

If the gap between "spawned" and "ready" is > 1 s, the race is likely. Typical gap on a warm machine: <100 ms.

**Workarounds when it hits:**

1. **Full Claude Code quit + relaunch** (not `/mcp`). Kill `claude`, kill any stale `mcp/index.ts` node processes left behind, then relaunch. A fresh session queries `tools/list` again.
2. **Use Playwright MCP** to drive the browser directly — it bypasses devilbox-tracker entirely. Enough for any UI-level verification (Zustand store peeking via `browser_evaluate`, click-through, console inspection).
3. **Kill stale MCP subprocesses before relaunch:** `ps aux | grep 'mcp/index.ts' | grep -v grep | awk '{print $2}' | xargs kill`. Prior-session subprocesses holding port 4003 can corner the new one into client mode in a way that delays readiness.

**Not fixed on the server side:** the cache behaviour is in the Claude Code harness. Server-side we've minimized startup work and emit an early ready-marker (`[mcp] subprocess spawned`) before any imports resolve.

## File Locations

| Component | Path |
|-----------|------|
| MCP Server | `server/src/mcp/mcpServer.ts` |
| WS Relay | `server/src/mcp/wsRelay.ts` |
| Entry Point | `server/src/mcp/index.ts` |
| Protocol Types | `server/src/mcp/protocol.ts` |
| Browser Bridge | `src/bridge/MCPBridge.ts` |
| Read Handlers | `src/bridge/handlers/readHandlers.ts` |
| Write Handlers | `src/bridge/handlers/writeHandlers.ts` |
| Browser Protocol | `src/bridge/protocol.ts` |
| MCP Config | `.mcp.json` |
| Bridge Init | `src/main.tsx` (dev-only dynamic import) |

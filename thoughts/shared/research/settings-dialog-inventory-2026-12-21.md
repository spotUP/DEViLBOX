---
date: 2026-12-21
topic: Settings dialog inventory and regroup
status: done
files:
  - src/components/dialogs/SettingsModal.tsx
  - src/components/dialogs/SettingsSection.tsx
  - src/hooks/dialogs/useSettingsDialog.ts
  - src/lib/settingsSearch.ts
---

# Settings dialog inventory (2026-12-21)

Owner report: "fix the settings dialog many stuff feels misplaced in wrong tab, many visual things are in general",
and "there is a dead oscilloscope setting as well remove it".

Tabs before: General, Audio, Visual, Recording, Input, MIDI, SID, Playback Engines, AI Help, About.
Tabs after: General, Appearance, Audio, Recording, Input, MIDI, SID, Playback Engines, AI Help, About.
The Visual tab is gone; its three sections are in Appearance.

Only the JSX moved. Store fields, setters and persistence keys are unchanged.

## One row per control

| Control | Tab before (section) | What it does | Tab after (section) | Moved |
|---|---|---|---|---|
| Theme (incl. Silver 303) | General (Theme) | Picks the app theme or the Silver 303 look | Appearance (Theme) | yes |
| Panel light | General (Theme) | Light of the Silver 303 look; shown only with Silver 303 | Appearance (Theme) | yes |
| Theme mode | General (Theme) | As designed / Dark / Light variant of a theme | Appearance (Theme) | yes |
| Hardcore mode + Skin | General (Theme) | Legacy hardcore skin; shown only while still on | Appearance (Theme) | yes |
| Use default theme everywhere | General (Theme) | Off: a loaded song's format theme applies | Appearance (Theme) | yes |
| Format theme | General (Theme) | Try a format theme without loading a song | Appearance (Theme) | yes |
| Custom theme editor (copy from, reset, colour tokens) | General (Theme) | Edits the custom theme colours; shown for theme "custom" | Appearance (Theme) | yes |
| Number Format | General (Display) | Hexadecimal or decimal row/pattern numbers | Appearance (Pattern Display) | yes |
| Blank Empty Cells | General (Display) | Hides ---, .., ... on empty rows | Appearance (Pattern Display) | yes |
| Ghost Patterns | General (Display) | Adjacent patterns dimmed behind the current one | Appearance (Pattern Display) | yes |
| Smooth Scrolling | General (Display) | Interpolated instead of stepped row scroll | Appearance (Pattern Display) | yes |
| Fade Pattern Edges + Edge Fade | General (Display) | Barrel shade of the pattern top and bottom, and its reach | Appearance (Pattern Display) | yes |
| Instrument Colors + Color By | General (Display) | Cells take the instrument colour; palette choice | Appearance (Colors) | yes |
| Channel Role Colors | General (Display) | Channels take their role colour | Appearance (Colors) | yes |
| Channel Colors on Meters and Labels | General (Display) | VU meters and labels take the channel colour | Appearance (Colors) | yes |
| Part Colors | General (Display) | Tints notes by the Auto Dub song part | Appearance (Colors) | yes |
| Channel Color Blend | Visual (Visual Background) | Track colour tint of the channel header; unrelated to the WebGL background | Appearance (Colors) | yes |
| Fullscreen | General (Display) | Toggles browser fullscreen | Appearance (Layout) | yes |
| Knob Panel | General (Layout) | Shows or collapses the knob panel | Appearance (Layout) | yes |
| Oscilloscope | General (Layout) | Nothing (dead, see below) | removed | removed |
| VU Mode, Style, Swing Animation, Mirror | Visual (VU Meters) | VU meter behaviour and look | Appearance (VU Meters) | yes |
| Fit all channels in the tracker / on the decks, Show unused channels | Visual (Pattern Views) | Channel fit of the pattern views | Appearance (Channel Fit) | yes |
| Visual Background Enable + Mode | Visual (Visual Background) | WebGL audio-reactive background | Appearance (Visual Background) | yes |
| Startup Jingle | Audio (Engine) | Plays the jingle at start | General (Startup) | yes |
| Welcome Dialog | Audio (Engine) | Shows the welcome dialog at start | General (Startup) | yes |
| Clear Dismissed Files | About (Modland Integration) | Clears the dismissed Modland contribution hashes | General (Modland Integration) | yes |
| Clear All State and Reload | About (Danger Zone) | Factory reset | General (Reset) | yes |
| Sample Interpolation, BLEP Synthesis, Next Subsong at End | Audio (Engine) | Playback engine behaviour | Audio (Engine) | no |
| Algorithm, Separation, Headphones | Audio (Stereo Separation) | Stereo width | Audio (Stereo Separation) | no |
| Auto-balance, Samples, Synths | Audio (Bus Gain Balance) | Sample bus against synth bus level | Audio (Bus Gain Balance) | no |
| Edit Step, Edit Mode, Record Key-Off, Quantization | Recording | Note entry and recording | Recording | no |
| Scheme, Edit behaviour, per-editor "Use global keyboard scheme", Platform, Custom Bindings, macro slots | Input (Keyboard) | Keyboard layout | Input (Keyboard) | no |
| Always On, Velocity Curve, Platter Weight, Scratch Sensitivity | Input (Vinyl Scratch) | Scratch input | Input (Vinyl Scratch) | no |
| MIDI device list | MIDI (MIDI Devices) | Device selection | MIDI | no |
| Polyphonic Mode | MIDI (MIDI Settings) | Several notes at once | MIDI | no |
| Controller Setup Wizard, Controller Mapper, NKS Performance Setup, NKS Library Browser | MIDI (MIDI Tools) | Open the tool dialogs | MIDI | no |
| Komplete Kontrol Light Guide | MIDI | Light guide panel | MIDI | no |
| SID engine, playback, filter, stereo, hardware output (setup, transport, disconnect, ASID device) | SID | SID emulation and real-chip output | SID | no |
| Playback Engines panel | Playback Engines | Engine per format | Playback Engines | no |
| AI keys panel | AI Help | API keys | AI Help | no |
| Version text, Workbench hint | About | Information only | About | no |

## Dead Oscilloscope toggle: proof

Field: `useUIStore.oscilloscopeVisible` (default true). Every reference in `src` and `server/src`
(`grep -rn "oscilloscopeVisible\|setOscilloscopeVisible"`), checked a second time from the store
definition (the field, its two setters, `applyAutoCompact`, the layout presets, `partialize`):

- `src/stores/useUIStore.ts`: definition, `toggleOscilloscopeVisible`, `setOscilloscopeVisible`,
  `applyAutoCompact` (writes false under 800 px), layout-preset save and restore, persist `partialize`.
  All writes or round-trips of the value.
- `src/engine/keyboard/commands/layout.ts` (`toggleTrackScopes`, `toggleMasterSpectrum`, `toggleUpperFrame`):
  toggle the field, then read it only to print a status message.
- `src/bridge/handlers/readHandlers.ts:447`: MCP state dump.
- `SettingsModal.tsx` / `useSettingsDialog.ts`: the toggle itself (now removed).

No component and no render code reads the field, so the toggle changed nothing on screen. Dead.

Removed: the Settings row, the two hook fields, the search keyword.
Kept: the store field, because the three keyboard commands, the layout presets and the MCP read
handler still reference it. Persistence: the key and the field are unchanged, so no schema version
bump and no migration.

Open (not done here): the three keyboard commands above only flip the dead field and print a
message; the layout presets save it. They are dead in the same way.

## Layout rules now shared by every tab

- `SettingsSection title=` renders one heading style (`text-[11px] font-medium text-text-secondary`, bottom border).
- `SettingRow` renders label left (11 px) with an optional description under it (10 px), control right.
- Controls: `Toggle`, `CustomSelect`, `Knob`, `Button`. Former native range inputs, the number input,
  the radio list, the two-button groups and `alert()` are gone.
- Shell keeps its own no-backdrop frame (owner 2026-12-17: the app behind stays clickable; `Modal`
  always draws a backdrop), now on token classes only.

Not restyled: the inner panels `SIDPlaybackSettings`, `SIDFilterSettings`, `SIDStereoSettings`,
`PlaybackEnginesPanel`, `AIKeysPanel`, `KeyBindingEditor`, `MacroSlotsPanel`, `MIDIToolbarDropdown`,
`KKLightGuidePanel`. The custom theme colour inputs stay native (no design-system colour picker).

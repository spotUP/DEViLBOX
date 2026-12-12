---
date: 2026-12-12
topic: GitHub showcase feature inventory
status: inventory done; screenshots blocked (see end)
---

# DEViLBOX feature inventory for the GitHub page

Built from the code on 2026-12-12. Every number says how it was counted.

## Formats (import + playback)
- `FORMAT_REGISTRY` in `src/lib/import/formatRegistryData.ts` has **300 entries**
  (counted at runtime: esbuild bundle of the file, `FORMAT_REGISTRY.length`).
  By family: amiga-native 161, uade-only 55, pc-tracker 37, chip-dump 34,
  c64-chip 5, libopenmpt 4, furnace 3, midi 1. One entry is the Amiga catch-all
  (`amiga_formats_catchall`), so 299 named formats plus the catch-all.
- The old README said "~200"; the MCP `load_file` description says "188+". Both are stale.
- Playback through WASM ports of the original replayers (one `*-wasm/` dir per engine
  at the repo root), UADE and nuade for the Amiga long tail, libopenmpt for PC trackers.
- Song corpus: `public/data/songs/<format>/` (one dir per format).

## Views (`set_active_view` enum + `src/components/*`)
- Tracker grid (WebGL2 worker renderer), piano roll, matrix, SunVox modular view.
- DJ: three decks (A/B/C), mixer, crossfader curves, EQ kills, key lock, sync, loops,
  cue points, turntable/vinyl views incl. 3D overlay, Auto DJ, Serato/crate browser,
  Modland browser (`src/components/dj`).
- VJ: projectM (Milkdrop) presets, ISF shaders, Three.js scenes, pattern overlay
  (`src/components/vj`).
- Dub desk: dub bus, per-channel sends, Auto Dub with persona hints, Dub School,
  performance monitor (`src/components/dub`).
- Drum pad view, arrangement view, jukebox, share/collaboration.

## Instruments and effects
- `SynthType` union (`src/types/instrument/base.ts`): 295 members.
- `AudioEffectType` union (`src/types/instrument/effects.ts`): 158 members; most are
  WASM ports (the `*-wasm/` effect dirs: dragonfly reverbs, calf, zam, x42, multiband set, tape echoes).
- 41 hardware-style instrument UIs in `src/components/instruments/hardware`
  (TB-303, TR-808/707, DX7, D-50, CZ-101, PT2, FT2, Hively, Furnace FM/PSG/PCM/wave/macro,
  Surge, OB-Xf, Dexed, Helm, Monique, Odin2, V2, Tunefish, Oidos and more).
- Sample editor with loop editor, beat slicer, stretch, enhancer, spectrum filter,
  speech synthesis, Amiga/MPC resamplers (`src/components/instruments`).
- Original-editor UIs per format: GoatTracker Ultra, SID Factory 2, CheeseCutter,
  Hively, Klystrack, MusicLine, PreTracker, JamCracker, TFMX, Future Composer,
  SunTronic (`src/components/<format>`).

## Native exports (`ExportMode` in `src/hooks/dialogs/useExportDialog.ts`)
Song data for real drivers, not register dumps:
- NES cartridge (.nes) and NSFe, Game Boy ROM, Mega Drive ROM, Sega Master System and
  Game Gear ROMs, PC Engine ROM, SNES (Terrific Audio Driver), MSX ROM, DOS .com,
  ZX Spectrum 128 tape (PT3, beeper, QuadTone), Vectrex cartridge, C64 PRG,
  Atari ST PRG (SNDH, Quartet, Special FX), Amiga ADF disk, Neo Geo (Furnace module).
- Tracker formats: MOD, XM, IT, S3M, Furnace (.fur, text), DefleMask (.dmf), native
  format write-back for the Amiga formats with exporters (`src/lib/export/*Exporter.ts`).
- Audio (WAV/MP3, stems), MIDI.

## MIDI and controllers (`src/midi`)
- Web MIDI + Bluetooth MIDI, CC mapping with MIDI-learn on every knob (`paramKey`),
  DJ controller presets, Native Instruments Komplete Kontrol DAW protocol and light guide,
  TD-3 CC profile.

## Agent tooling
- MCP server `server/src/mcp/mcpServer.ts`: 251 `registerTool`/`server.tool` call sites
  (grep count). Lets an agent load, play, edit, mix, DJ and measure audio in the live app.

## Themes
- One built-in theme (`modern`) plus a custom theme (`src/stores/useThemeStore.ts`).
- Per-format looks: `thoughts/shared/design/editor-palettes/palettes.json` holds 93
  original-editor palettes and 131 card styles, generated into
  `src/generated/formatThemePalettes.ts`; a loaded format takes its original editor's colours.

## Blocker (2026-12-12)
Screenshots not taken: the claude-in-chrome extension sees no tab group for this session;
the two `localhost:5174/?quiet` tabs are in the owner's normal Chrome window (active tab
was github.com), outside the extension's reach. Creating a group tab would add a third
page on the MCP relay, against the one-tab rule.

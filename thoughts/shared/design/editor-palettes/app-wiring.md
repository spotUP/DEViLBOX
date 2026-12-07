# Editor palettes: app wiring

Row FORMAT-THEMES-APP (owner 2026-12-07 "Lift for all"). Counts below are from
`palettes.json` (schema 3) through the generator's own loop, 2026-12-07.

## Flow (one source, no second system)

```
palettes.json  --tools/gen-format-themes.ts-->  src/generated/formatThemePalettes.ts
   -> formatThemeRegistry (src/stores/formatTheme.ts)
   -> resolveTheme() in useThemeStore.applyTheme / getCurrentTheme
        -> CSS variables (DOM tokens, OPTIONAL_COLOR_VARS)
        -> themeSnapshot() -> TrackerGLRenderer worker (pattern grid)
```

- Regenerate after palettes.json changes: `nice -n 19 npx tsx tools/gen-format-themes.ts`
  (prints wired / no-roles / unmatched names; throws when two editors claim one format).
- Each editor with at least one colour = one `platforms` entry (slug of the editor name).
  Each of its format names = one `formats` entry, keyed by the lower-case
  `FORMAT_REGISTRY` key whose `label` equals the name (case and punctuation ignored).
- Active key at run time: `useFormatStore` subscription passes
  `[detectFormat(sourceFileName).key, activeFormatId, songFormat]` to
  `useThemeStore.setActiveFormat`; the first one present in the registry wins.
- Unset (null) roles fall through to the user's theme, then Modern.

## Flag

`useThemeStore.formatThemesEnabled` (src/stores/useThemeStore.ts), default `true`.
Persisted in localStorage `devilbox-theme`; store version 1 -> 2 migration
(src/lib/persistence/migrations/themeFormatThemesV2.ts) sets it to true for existing
users (v1 had no UI for it). Per-format opt-out: Settings "keep my theme"
(`formatThemeOverrides`). Off from the console:
`useThemeStore.getState().setFormatThemesEnabled(false)`.

## Palette role -> theme token -> consumer

`FORMAT_ROLE_TOKENS` in src/stores/formatTheme.ts is the table in code.

| Role | Theme token(s) | Pattern renderer (themeSnapshot) | DOM CSS variable |
|------|----------------|----------------------------------|------------------|
| rowBg | trackerRowEven, trackerRowOdd | bg, rowNormal | yes |
| rowAltBg | trackerRowHighlight | rowHighlight | yes |
| rowAltBg2 | trackerRowHighlight2 | rowSecondaryHighlight | yes |
| cursorRowBg | trackerRowCurrent | rowCurrent | yes |
| cursorRowText | currentRowText, trackerCursorRowText | cursorRowText | yes |
| cursorBg | trackerRowCursor, trackerCursorBg | cursorBg | yes |
| cursorText | trackerCursorText | cursorText | yes |
| note | cellNote, trackerNote | textNote | yes |
| instrument | cellInstrument | textInstrument | yes |
| volume | cellVolume | textVolume | yes |
| effect | cellEffect | textEffect | yes |
| effectParam | trackerEffectParam | textEffectParam | yes |
| rowNumber | trackerLineNumber | lineNumber | yes |
| rowNumberBeat | trackerLineNumberBeat | lineNumberHighlight | yes |
| separator | trackerBorder | trackerBorder | yes |
| channelHeaderBg | trackerHeaderBg | none | yes |
| channelHeaderText | trackerHeaderText | none | yes |

## Not wired (remaining steps)

1. Renderer slots: cursorBg, cursorText, cursorRowText and effectParam now reach the
   grid through optional ThemeSnapshot fields (unset = accent / the cell's own colour,
   so a theme with no palette looks as before). GL renderer: all four. Canvas 2D
   fallback: cursorBg and effectParam only (its caret is an outline and it has no
   cursor-row text colour). Still on `accent`: the active-channel tint. Other "none"
   rows above still have no snapshot field.
2. `chrome` blocks (5 editors: panel, bevelLight, bevelDark, frame, text, textShadow,
   font) are not imported: the app has no bevel token, and recolouring panels alone
   breaks text contrast. Needs `layers.cssVars` consumers first.
3. Role-bearing editors with an empty `formats` list in palettes.json (6): no key to attach to.
- MilkyTracker
- SunVox
- Jeskola Buzz
- SID-Wizard
- AHX
- PreTracker
4. Editors with no measured colour (40 editors, 151 format names): nothing to apply; they keep the user theme.
- SidMon (not-found; 2 format names)
- Delta Music (sampled; 2 format names)
- Sound-FX (sampled; 1 format names)
- JamCracker Pro (sampled; 1 format names)
- Quadra Composer (sampled; 1 format names)
- InStereo! (sampled; 4 format names)
- Digital Symphony (not-found; 1 format names)
- Puma Tracker (sampled; 1 format names)
- Digital Sound Studio (not-found; 1 format names)
- ChipTracker (sampled; 1 format names)
- Sound Factory (sampled; 1 format names)
- Sound Control (not-found; 1 format names)
- Actionamics Sound Tool (not-found; 1 format names)
- Zound Monitor (sampled; 1 format names)
- The Musical Enlightenment (sampled; 1 format names)
- Time Tracker (not-found; 1 format names)
- Fashion Tracker (not-found; 1 format names)
- Leggless Music Editor (not-found; 1 format names)
- Mark II Sound-System (sampled; 1 format names)
- EMS (Editeur Musical Sequentiel) (not-found; 2 format names)
- Tronic (not-found; 1 format names)
- Synth Pack (not-found; 1 format names)
- Professional Sound Artists (not-found; 1 format names)
- SunTronic (not-found; 1 format names)
- Beathoven Synthesizer (not-found; 1 format names)
- Dynamic Synthesizer (not-found; 1 format names)
- SynthDream (not-found; 1 format names)
- GlueMon (not-found; 1 format names)
- Speedy System (not-found; 1 format names)
- Sound Player (not-found; 1 format names)
- AXS (not-found; 1 format names)
- T0AST (not-found; 1 format names)
- EasyTrax (not-found; 1 format names)
- EarAche (sampled; 1 format names)
- A-Pro-Sys (sampled; 1 format names)
- MCMD (not-found; 1 format names)
- No editor: composer or studio replay routine (no-editor; 66 format names)
- No editor: converted or compressed module (no-editor; 9 format names)
- No editor: chip register dump or console rip (no-editor; 18 format names)
- No pattern view: text, notation or piano-roll tool (no-editor; 16 format names)

## Wired: 63 editors, 85 formats

| Editor (palettes.json) | Platform entry | FORMAT_REGISTRY keys |
|---|---|---|
| ProTracker 2.3 | `protracker-2-3` | `mod`, `pt36`, `unic`, `nru`, `cinter4`, `magneticfieldspacker`, `novotradepacker`, `alcatrazpacker`, `bladepacker`, `moshpacker`, `nickpellingpacker`, `peterverswyvelenpacker`, `uade_tomy`, `uade_ntsp` |
| FastTracker 2 | `fasttracker-2` | `xm` |
| Impulse Tracker 2 | `impulse-tracker-2` | `it`, `ixalance` |
| OpenMPT | `openmpt` | `itp` |
| Furnace | `furnace` | `fur` |
| FamiTracker | `famitracker` | `famitracker` |
| GoatTracker 2 | `goattracker-2` | `goattracker` |
| SID Factory II | `sid-factory-ii` | `sidfactory2` |
| HivelyTracker | `hivelytracker` | `hvl` |
| klystrack | `klystrack` | `kt` |
| Vortex Tracker II | `vortex-tracker-ii` | `pt3` |
| Scream Tracker 3 | `scream-tracker-3` | `s3m`, `stx` |
| Scream Tracker 2 | `scream-tracker-2` | `stm` |
| Ultimate Soundtracker | `ultimate-soundtracker` | `stk` |
| NoiseTracker | `noisetracker` | `uade_nt` |
| SoundTracker Pro II | `soundtracker-pro-ii` | `stp` |
| IceTracker | `icetracker` | `icetracker` |
| Renoise | `renoise` | `xrns` |
| DefleMask | `deflemask` | `dmf` |
| Psycle | `psycle` | `cpsycle` |
| MadTracker 2 | `madtracker-2` | `madtracker2` |
| CheeseCutter | `cheesecutter` | `cheesecutter` |
| OctaMED | `octamed` | `med`, `mmdc` |
| Oktalyzer | `oktalyzer` | `okt` |
| DigiBooster | `digibooster` | `digi`, `digiboosterpro` |
| Future Composer | `future-composer` | `fc` |
| SoundMon | `soundmon` | `soundmon` |
| Fred Editor | `fred-editor` | `fred` |
| Sonic Arranger | `sonic-arranger` | `sonicarranger`, `sonicarrangersas` |
| TFMX Editor | `tfmx-editor` | `tfmx` |
| Digital Mugician | `digital-mugician` | `mugician` |
| Art of Noise | `art-of-noise` | `artofnoise` |
| MusicLine Editor | `musicline-editor` | `musicline` |
| Graoumf Tracker | `graoumf-tracker` | `graoumftracker2` |
| Symphonie Pro | `symphonie-pro` | `symphoniepro` |
| Music Assembler | `music-assembler` | `musicassembler` |
| Game Music Creator | `game-music-creator` | `gamemusiccreator` |
| Face the Music | `face-the-music` | `facethemusic` |
| Sawteeth | `sawteeth` | `sawteeth` |
| Velvet Studio | `velvet-studio` | `ams` |
| TCB Tracker | `tcb-tracker` | `tcbtracker` |
| Digital Tracker | `digital-tracker` | `dtm` |
| Music Maker (Dire Cracks) | `music-maker-dire-cracks` | `musicmaker`, `musicmaker4v`, `musicmaker8v` |
| JayTrax | `jaytrax` | `jxs` |
| MONOTONE | `monotone` | `monotone` |
| StoneTracker | `stonetracker` | `stonetracker` |
| TFM Music Maker | `tfm-music-maker` | `tfmmusicmaker` |
| NerdTracker II | `nerdtracker-ii` | `ned` |
| BeRoTracker | `berotracker` | `berotracker` |
| Composer 669 | `composer-669` | `669`, `composer667`, `cdfm67` |
| MultiTracker | `multitracker` | `mtm` |
| Farandole Composer | `farandole-composer` | `far` |
| PolyTracker | `polytracker` | `ptm` |
| Ultra Tracker | `ultra-tracker` | `ult` |
| Imago Orpheus | `imago-orpheus` | `imagoorpheus` |
| DigiTrakker | `digitrakker` | `mdl` |
| Real Tracker | `real-tracker` | `rtm` |
| Disorder Tracker 2 | `disorder-tracker-2` | `plm` |
| FM Tracker | `fm-tracker` | `fmtracker` |
| Sound Master | `sound-master` | `soundmaster` |
| MultiMedia Sound | `multimedia-sound` | `multimediasound` |
| Medley Sound | `medley-sound` | `medley` |
| Buzzic | `buzzic` | `buz` |

---
date: 2026-12-16
topic: Format theme audit (THEME-PALETTE-ALL)
status: in progress
---

# Format theme audit, 2026-12-16

## Root cause (GoatTracker 2 grey chrome)

- The 2026-12-09 PIL chrome measurement took "panel = largest non-black chrome colour". On black-chrome editors this picks a text colour: GoatTracker 2 got panel #adadad, and the "flat" rule copied that value into both bevels.
- `tools/gen-format-themes.ts` passes the editor `chrome` through for measured platforms and ignores the card's `chrome`/`chromeText`. With no `chrome.text`, `chromeColors` used `channelHeaderText` #ffffff: white on light grey.
- Unset card keys (btnBg, btnBorder, scope, sideBg, labelText): the generator only copies keys a card sets. Fallback and device cards default the scope trace to the note colour; measured cards had no default, so CSS fell back to the user theme tokens.
- Same PIL blind spot, unfixed: MONOTONE (PIL #001e00 vs card #000000), Ultra Tracker (#383859 vs #000000). Unclear which source is right: Impulse Tracker 2, Furnace, Vortex, Jeskola Buzz, MadTracker 2, Oktalyzer, Sawteeth, TFM, NerdTracker, Farandole, Disorder Tracker 2.

## Fixes

- palettes.json: GoatTracker 2 chrome black/white with bevels #959595/#444444, card button/label/side/scope keys from its own palette, cursor row #444444, beat row numbers white. SID Factory II chrome from its card (#202020/#888888, bevels #404040/#000000) plus labelText. CheeseCutter and SID-Wizard: Pepto grey bevels, black buttons with grey border (SID-Wizard chrome is new, its colours are not measured).
- Generator: measured cards without a `scope` get the editor's note colour (no-scope flags 66 -> 2).
- `chromeColors`: muted text steps from 2/3 text toward full text until 4.5:1 on the panel (muted flags 61 -> 32).

## Remaining (needs source or shared fix)

- Muted below 4.5 on 32 looks: those take `textMuted` from `cellEmpty` (formatTheme.ts palette mapping), not from `chromeColors`. Shared fix, not done.
- Scope below 3 on 13 looks: the note-colour default is dark on the row colour there. Needs each editor's own scope or trace colour: needs source.
- btnBg / btnBorder / sideBg / labelText unset: needs source per editor (no colours invented).
- Cursor filling the whole cell: renderer work, THEME-GRID-CODE.

## Rerun

`AUDIT_OUT=<file> nice -n 19 npx vitest run src/stores/__tests__/formatThemeAudit.test.ts --maxWorkers=2`, then paste the table below. Flags: flat/half bevel (bevel ink equals panel), `no <key>` (card key unset), `label`/`muted` (contrast below 4.5 on the panel), `scope` (trace below 3 on its background). "fixed" = no flags left.

## Table (after fixes)

| theme | flags | fixed |
|---|---|---|
| a-pro-sys | no btnBg, no btnBorder, no sideBg, no labelText, scope 1.2 | no |
| a-r-t-s-soundmonitor | (no format key) | no |
| aegis-sonix | no btnBg, no btnBorder, no scope, no sideBg, no labelText | no |
| ahx | no btnBg, no btnBorder, no sideBg, no labelText, muted 4.0 | no |
| art-of-noise | no sideBg, no labelText | no |
| atari-2600 | no sideBg, no labelText | no |
| atari-8-bit | no btnBg, no btnBorder, no sideBg, no labelText | no |
| atari-st | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.2 | no |
| audiosculpture | no sideBg, no labelText, muted 3.1 | no |
| axs | - | yes |
| berotracker | no sideBg, no labelText | no |
| bugmon | no sideBg, no labelText, muted 3.5 | no |
| buzzic | no sideBg, no labelText | no |
| cheesecutter | - | yes |
| chiptracker | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.2, scope 1.6 | no |
| commander-x16 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| commodore-64 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| commodore-pet | no btnBg, no btnBorder, no labelText | no |
| composer-669 | flat bevel, no btnBg, no btnBorder, no sideBg, label 2.4 | no |
| deflemask | - | yes |
| delta-music | no btnBg, no btnBorder, no sideBg, no labelText, muted 4.3 | no |
| delta-music-ii | no sideBg, no labelText, muted 4.2 | no |
| digibooster | no sideBg, no labelText | no |
| digital-mugician | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.6 | no |
| digital-sound-studio | no sideBg, no labelText, muted 3.9 | no |
| digital-symphony | - | yes |
| digital-tracker | label 1.6, muted 3.3 | no |
| digitrakker | - | yes |
| disorder-tracker-2 | flat bevel | no |
| earache | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.6 | no |
| easytrax | - | yes |
| face-the-music | no sideBg, no labelText, muted 3.9 | no |
| famicom | no btnBg, no btnBorder, no sideBg, no labelText | no |
| famitracker | no btnBg, no btnBorder, no sideBg, no labelText | no |
| farandole-composer | flat bevel, no btnBg, no btnBorder | no |
| fasttracker-2 | no sideBg | no |
| fm-towns | no btnBg, no btnBorder, no sideBg, no labelText | no |
| fm-tracker | flat bevel, no btnBg, no btnBorder, label 2.7 | no |
| fred-editor | flat bevel, no labelText | no |
| furnace | flat bevel, no labelText | no |
| future-composer | no sideBg, no labelText, muted 3.8 | no |
| future-composer-bsi | no btnBg, no btnBorder, no sideBg, no labelText | no |
| game-boy | no btnBg, no btnBorder, no labelText | no |
| game-boy-advance | no btnBg, no btnBorder, no sideBg, no labelText | no |
| game-boy-color | no btnBg, no btnBorder, no labelText | no |
| game-music-creator | no sideBg, no labelText, muted 4.3 | no |
| goattracker-2 | - | yes |
| graoumf-tracker | no labelText | no |
| hivelytracker | no labelText | no |
| icetracker | no sideBg, no labelText, scope 2.1 | no |
| imago-orpheus | label 1.7 | no |
| impulse-tracker-2 | no btnBg, no btnBorder, no labelText, muted 3.7, scope 1.3 | no |
| instereo | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.8 | no |
| jamcracker-pro | no btnBg, no btnBorder, no sideBg, no labelText | no |
| jaytrax | muted 3.8, scope 1.1 | no |
| jeskola-buzz | (no format key) | no |
| klystrack | no labelText | no |
| lynx | no btnBg, no btnBorder, no sideBg, no labelText | no |
| madtracker-2 | half bevel, no btnBg, no btnBorder, no sideBg, no labelText | no |
| mark-ii-sound-system | no btnBg, no btnBorder, no sideBg, no labelText, scope 1.4 | no |
| master-of-noise | (no format key) | no |
| med | no sideBg, no labelText | no |
| mega-drive | no sideBg, no labelText | no |
| milkytracker | no labelText | no |
| monotone | flat bevel, no btnBg, no btnBorder | no |
| msx | no labelText | no |
| multimedia-sound | no sideBg, no labelText | no |
| multitracker | flat bevel, no btnBg, no btnBorder | no |
| music-appetizer | no sideBg, no labelText | no |
| music-assembler | no sideBg, no labelText, scope 2.8 | no |
| music-maker-dire-cracks | no sideBg, no labelText, muted 4.0, scope 2.5 | no |
| musicline-editor | no btnBg, no btnBorder, no sideBg, no labelText | no |
| neo-geo | no sideBg, no labelText | no |
| nerdtracker-ii | half bevel, no btnBg, no btnBorder, no labelText, muted 3.6, scope 1.6 | no |
| noisetracker | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.2, scope 2.1 | no |
| octamed | no sideBg, no labelText | no |
| oktalyzer | flat bevel, no btnBg, no btnBorder, no sideBg, no labelText | no |
| openmpt | no btnBg, no btnBorder, no sideBg, no labelText | no |
| pc-98 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| pc-engine | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.7 | no |
| pokemon-mini | no btnBg, no btnBorder, no sideBg, no labelText | no |
| polytracker | - | yes |
| pretracker | no sideBg, no labelText | no |
| protracker-2-3 | no btnBg, no btnBorder, no scope, no sideBg, no labelText, muted 3.9 | no |
| protracker-2-3-devilbox-layout | (no format key) | no |
| psycle | half bevel | no |
| puma-tracker | no btnBg, no btnBorder, no sideBg, no labelText, muted 4.0 | no |
| pv-1000 | no btnBg, no btnBorder, no sideBg, no labelText, muted 3.1 | no |
| quadra-composer | no btnBg, no btnBorder, no sideBg, no labelText | no |
| real-tracker | no btnBg, no btnBorder, no sideBg, no labelText, muted 4.0 | no |
| renoise | label 3.3 | no |
| sawteeth | no labelText, scope 1.3 | no |
| scream-tracker-2 | flat bevel, no btnBg, no btnBorder, label 1.8, muted 3.5 | no |
| scream-tracker-3 | no btnBg, no btnBorder, label 2.3, muted 3.7 | no |
| sega-mark-iii | no btnBg, no btnBorder, no sideBg, no labelText | no |
| sharp-x1 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| sid-factory-ii | - | yes |
| sid-wizard | - | yes |
| sidmon | no sideBg, no labelText, muted 3.5, scope 1.9 | no |
| sidmon-final-hard-disk-patched | (no format key) | no |
| sidmon-ii | no sideBg, no labelText, muted 4.3 | no |
| sonic-arranger | no btnBg, no btnBorder, no sideBg, label 3.1, muted 4.3 | no |
| sound-factory | - | yes |
| sound-fx | no btnBg, no btnBorder, no sideBg, no labelText | no |
| sound-master | no sideBg, no labelText | no |
| soundmon | half bevel, no sideBg, no labelText | no |
| soundtracker-pro-ii | no sideBg, no labelText | no |
| soundtracker-pro-ii-devilbox-layout | (no format key) | no |
| startrekker | no sideBg, no labelText, muted 3.1 | no |
| stonetracker | no sideBg, no labelText | no |
| sunvox | - | yes |
| super-famicom | no btnBg, no btnBorder, no sideBg, no labelText | no |
| symphonie-pro | no btnBg, no btnBorder, no sideBg, no labelText | no |
| synthesis | (no format key) | no |
| syntracker | no btnBg, no btnBorder, no sideBg, no labelText | no |
| t0ast | - | yes |
| tcb-tracker | no btnBorder, no sideBg, no labelText | no |
| tfm-music-maker | flat bevel, label 1.0, muted 3.7 | no |
| tfmx-1-6-7-voice | no sideBg, no labelText | no |
| tfmx-editor | no sideBg, no labelText | no |
| the-musical-enlightenment | no btnBg, no btnBorder, no sideBg, no labelText | no |
| ultimate-soundtracker | no btnBg, no btnBorder, no labelText, scope 1.5 | no |
| ultra-tracker | - | yes |
| vectrex | no btnBg, no btnBorder, no sideBg, no labelText | no |
| velvet-studio | no btnBorder, no sideBg, no labelText | no |
| vic-20 | no btnBg, no btnBorder, no labelText | no |
| virtual-boy | no btnBg, no btnBorder, no sideBg, no labelText | no |
| voices-8 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| vortex-tracker-ii | no btnBg, no btnBorder, no labelText | no |
| wonderswan | no btnBg, no btnBorder, no sideBg, no labelText | no |
| x68000 | no btnBg, no btnBorder, no labelText | no |
| zound-monitor | no btnBg, no btnBorder, no sideBg, no labelText | no |
| zx-spectrum | no sideBg, no labelText | no |

## Update 2026-12-17 (after measuring from screenshots, commit 8ce1f76d1b)

Flagged rows 115 -> 41 of 134 (93 clean). Per-key sources and decisions: format-theme-measure-2026-12-17.md.

| theme | flags | fixed |
|---|---|---|
| a-pro-sys | - | yes |
| a-r-t-s-soundmonitor | (no format key) | no |
| aegis-sonix | no btnBg, no btnBorder, no scope, no sideBg, no labelText | no |
| ahx | - | yes |
| art-of-noise | - | yes |
| atari-2600 | no sideBg, no labelText | no |
| atari-8-bit | no btnBg, no btnBorder, no sideBg, no labelText | no |
| atari-st | no btnBg, no btnBorder, no sideBg, no labelText | no |
| audiosculpture | - | yes |
| axs | - | yes |
| berotracker | - | yes |
| bugmon | - | yes |
| buzzic | - | yes |
| cheesecutter | - | yes |
| chiptracker | - | yes |
| commander-x16 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| commodore-64 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| commodore-pet | no btnBg, no btnBorder, no labelText | no |
| composer-669 | - | yes |
| deflemask | - | yes |
| delta-music | - | yes |
| delta-music-ii | - | yes |
| digibooster | - | yes |
| digital-mugician | - | yes |
| digital-sound-studio | - | yes |
| digital-symphony | - | yes |
| digital-tracker | - | yes |
| digitrakker | - | yes |
| disorder-tracker-2 | - | yes |
| earache | - | yes |
| easytrax | - | yes |
| face-the-music | - | yes |
| famicom | no btnBg, no btnBorder, no sideBg, no labelText | no |
| famitracker | - | yes |
| farandole-composer | - | yes |
| fasttracker-2 | - | yes |
| fm-towns | no btnBg, no btnBorder, no sideBg, no labelText | no |
| fm-tracker | - | yes |
| fred-editor | flat bevel | no |
| furnace | - | yes |
| future-composer | - | yes |
| future-composer-bsi | - | yes |
| game-boy | no btnBg, no btnBorder, no labelText | no |
| game-boy-advance | no btnBg, no btnBorder, no sideBg, no labelText | no |
| game-boy-color | no btnBg, no btnBorder, no labelText | no |
| game-music-creator | - | yes |
| goattracker-2 | - | yes |
| graoumf-tracker | - | yes |
| hivelytracker | - | yes |
| icetracker | - | yes |
| imago-orpheus | - | yes |
| impulse-tracker-2 | no btnBg, no btnBorder | no |
| instereo | - | yes |
| jamcracker-pro | - | yes |
| jaytrax | - | yes |
| jeskola-buzz | (no format key) | no |
| klystrack | - | yes |
| lynx | no btnBg, no btnBorder, no sideBg, no labelText | no |
| madtracker-2 | - | yes |
| mark-ii-sound-system | - | yes |
| master-of-noise | (no format key) | no |
| med | - | yes |
| mega-drive | no sideBg, no labelText | no |
| milkytracker | - | yes |
| monotone | - | yes |
| msx | no labelText | no |
| multimedia-sound | - | yes |
| multitracker | - | yes |
| music-appetizer | - | yes |
| music-assembler | - | yes |
| music-maker-dire-cracks | - | yes |
| musicline-editor | no btnBg, no btnBorder, no sideBg, no labelText | no |
| neo-geo | no sideBg, no labelText | no |
| nerdtracker-ii | - | yes |
| noisetracker | - | yes |
| octamed | - | yes |
| oktalyzer | - | yes |
| openmpt | - | yes |
| pc-98 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| pc-engine | no btnBg, no btnBorder, no sideBg, no labelText | no |
| pokemon-mini | no btnBg, no btnBorder, no sideBg, no labelText | no |
| polytracker | - | yes |
| pretracker | - | yes |
| protracker-2-3 | no btnBg, no btnBorder, no scope, no sideBg, no labelText | no |
| protracker-2-3-devilbox-layout | (no format key) | no |
| psycle | - | yes |
| puma-tracker | - | yes |
| pv-1000 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| quadra-composer | - | yes |
| real-tracker | - | yes |
| renoise | - | yes |
| sawteeth | - | yes |
| scream-tracker-2 | - | yes |
| scream-tracker-3 | - | yes |
| sega-mark-iii | no btnBg, no btnBorder, no sideBg, no labelText | no |
| sharp-x1 | no btnBg, no btnBorder, no sideBg, no labelText | no |
| sid-factory-ii | - | yes |
| sid-wizard | - | yes |
| sidmon | - | yes |
| sidmon-final-hard-disk-patched | (no format key) | no |
| sidmon-ii | - | yes |
| sonic-arranger | - | yes |
| sound-factory | - | yes |
| sound-fx | - | yes |
| sound-master | - | yes |
| soundmon | - | yes |
| soundtracker-pro-ii | - | yes |
| soundtracker-pro-ii-devilbox-layout | (no format key) | no |
| startrekker | - | yes |
| stonetracker | - | yes |
| sunvox | - | yes |
| super-famicom | no btnBg, no btnBorder, no sideBg, no labelText | no |
| symphonie-pro | - | yes |
| synthesis | (no format key) | no |
| syntracker | - | yes |
| t0ast | - | yes |
| tcb-tracker | - | yes |
| tfm-music-maker | - | yes |
| tfmx-1-6-7-voice | - | yes |
| tfmx-editor | - | yes |
| the-musical-enlightenment | - | yes |
| ultimate-soundtracker | - | yes |
| ultra-tracker | - | yes |
| vectrex | no btnBg, no btnBorder, no sideBg, no labelText | no |
| velvet-studio | - | yes |
| vic-20 | no btnBg, no btnBorder, no labelText | no |
| virtual-boy | no btnBg, no btnBorder, no sideBg, no labelText | no |
| voices-8 | no btnBorder | no |
| vortex-tracker-ii | - | yes |
| wonderswan | no btnBg, no btnBorder, no sideBg, no labelText | no |
| x68000 | - | yes |
| zound-monitor | - | yes |
| zx-spectrum | no sideBg, no labelText | no |

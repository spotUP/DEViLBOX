# looks8 findings (themes lane B), 2026-12-07

Nothing here is verified on screen: the devilbox MCP is down. Proof is the unit test
`src/stores/__tests__/cardLooks.test.ts` (real files from public/data/songs) and the regenerated
`src/generated/formatThemePalettes.ts`.

## Task 1: Game Boy and Mega Drive .fur

| Card | Key | Where |
|---|---|---|
| game-boy | fur.chip6 (FurnaceDispatchPlatform.GB) | src/stores/deviceLooks.ts, next to gbs |
| mega-drive | fur.chip2 (GENESIS), fur.chip3 (GENESIS_EXT) | src/stores/cardLooks.ts PLATFORM_FORMATS, next to gym |

The ledger row said "in card-formats.json". Both are hand cards, not fallback cards, and the generator
rejects a slug that is no fallback card, so the keys sit where gbs and gym already sit. The note in
card-formats.json says so. Standalone YM2612 systems (chip ids 20, 52, 80, 81, 89) are not keyed: the
chip is also in other machines.

## Task 2: the 18 unreachable cards

Mechanism reused: the `<key>.<extension>` / `<key>.<prefix>` variant keys of the theme subscription in
src/stores/useFormatStore.ts. Added one more variant of the same shape, the header key
(`headerThemeKeys` in src/stores/formatTheme.ts).

| Card | Result | Key | Real file in the test |
|---|---|---|---|
| startrekker | reached | mod.flt4, mod.flt8, mod.exo4, mod.exo8 (MOD tag at 1080) | startrekker-flt8/gidion graveland.mod (FLT8), startrekker-am/amsyntdemo.mod (EXO4) |
| milkytracker | reached (XM only) | xm.milkytracker (tracker name at 38) | built 80-byte header; real files exist under public/data/songs/nsf/.../Soiled_Bargains_-_slizz.xm but that tree is not a format folder |
| audiosculpture | reached | amiga_formats_catchall.adsc (extension) | audio-sculpture/turtle-ready.adsc |
| pretracker | reached | amiga_formats_catchall.prt (extension) | pretracker/the little things.prt |
| delta-music-ii | reached | deltamusic2 (registry key, moved from delta-music) | delta-music-2/anthrox_intro.dm2 |
| game-boy-color | not reachable | - | a .gbs or Game Boy .fur does not say DMG or Color in a way the app reads; same chip id 6 and same gbs key as game-boy |
| vectrex | not reachable | - | no Vectrex format in FORMAT_REGISTRY; a .fur has only the generic AY chip id 17 |
| sharp-x1 | not reachable | - | no registry format; Furnace X1_010 is the Seta chip, not the Sharp X1 |
| sunvox | not reachable | - | .sunvox loads (UnifiedFileLoader), but it has no FORMAT_REGISTRY key and I found no song.format or formatId the theme subscription receives. Needs a registry entry first |
| jeskola-buzz | not reachable | - | no Buzz song loader; registry key buz is Buzzic |
| sid-wizard | not reachable | - | no .swm loader, no registry key |
| bugmon | not reachable | - | no registry key, no loader found |
| music-appetizer | not reachable | - | no registry key, no loader found |
| voices-8 | not reachable | - | no registry key, no loader found |
| master-of-noise | not reachable | - | no registry key, no loader found |
| a-r-t-s-soundmonitor | not reachable | - | a SoundMon file carries only the replayer version (BPSM, V.2, V.3 at offset 26; checked aquarivs.bp and antidust.bp3), not which editor build wrote it |
| med | not reachable | - | MED 2.1+ and OctaMED both write MMD0; the header id (checked med.sadman: MMD1) does not name the program. Owner call: MMD0 = MED, MMD1+ = OctaMED would be a guess |
| sidmon-final-hard-disk-patched | not reachable | - | a .sid1 file is a compiled replay with no editor version field (checked anarchy.sid1: starts with 68k code) |

Limits of what was reached:
- A MilkyTracker MOD has the plain M.K. tag, so it stays on the ProTracker card.
- A FLT4 MOD saved by AudioSculpture under a .mod name (audio-sculpture/m.mod) goes to Startrekker: the tag is the same.
- The header key needs the raw bytes in the format store (`libopenmptFileData` or `startrekkerAMFileData`).
  Read from the code: the MOD and XM parse routes set libopenmptFileData. Not confirmed in the running app
  for the Startrekker AM route with a .nt companion (it returns the UADE song).
- Many of these draft cards share one grey estimate palette (startrekker, audiosculpture, delta-music-ii),
  so the visible change is small until the cards are measured. PreTracker and MilkyTracker differ clearly.
- Side note kept from looks6: registry key `nst` is claimed by no card.

## Owner test steps, LOCAL http://localhost:5174/?quiet (format themes on)

1. Load a Game Boy .fur (public/data/songs/furnace, a Game Boy system song). PASS: Game Boy device look, same as loading public/data/songs/gbs/airforce delta.gbs. FAIL: plain Furnace look.
2. Load a Mega Drive / Genesis .fur. PASS: Mega Drive card (black bar, yellow text, red cursor), same as a .gym. FAIL: Furnace look.
3. Load public/data/songs/pretracker/the little things.prt. PASS: PreTracker card. FAIL: default theme.
4. Load public/data/songs/startrekker-flt8/gidion graveland.mod. PASS: Startrekker card (grey Amiga estimate), not the ProTracker 2.3 look. FAIL: ProTracker 2.3 layout.
5. Load public/data/songs/startrekker-am/amsyntdemo.mod with its .nt file. PASS: Startrekker card. This is the route not confirmed from code.
6. Load a MilkyTracker XM (public/data/songs/nsf/Development/NSF Ripping SubFolder/2A03 Archive/S/Soiled_Bargains/Soiled_Bargains_-_slizz.xm). PASS: MilkyTracker card (black grid, blue-violet instrument column). FAIL: FastTracker 2 look.
7. Load public/data/songs/audio-sculpture/turtle-ready.adsc and public/data/songs/delta-music-2/anthrox_intro.dm2. PASS: AudioSculpture and Delta Music II cards (both grey estimates; compare with a .dm file, which keeps the Delta Music card).
8. Load a plain M.K. .mod and a FastTracker XM. PASS: unchanged looks.

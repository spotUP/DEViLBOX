---
date: 2026-12-12
topic: editability census gaps (edit-lane)
status: open
---

# Editability gaps, 2026-12-12

Census: `nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/editability-census.ts` (one song per format directory, from
`public/data/songs/files.json`), then DOM/Tone-bound rows through
`CENSUS_ONLY=<files> nice -n 19 npx vitest run src/lib/export/__tests__/editabilityCensusRows.test.ts --maxWorkers=2`.
Output: `test-data/editability-census.json`.

## Before -> after

- 2026-12-07 run: 382 rows, byte-exact 126, differs 32, parse-error 216, no-exporter 8. All 382 paths were stale
  (`public/data/songs/formats/*` no longer exists after the one-dir-per-format move); 188 parse-errors were
  SUNTronicTunes `instr/` companions, more were SMPL.*, *.ip.l, .DS_Store.
- Fixed in the census (measurement layer): song list = the song index (companions already paired off by
  `companionResolver.nonSongFilesIn` in `scripts/build-song-index.ts`), stale rows dropped, and parsing goes through the
  product's one load path `parseModuleToSong` first (harness `parseAs` only as fallback). That alone moved MED
  mmd0/1/3, Hippel, and others from "no native parser" to byte-exact.
- 2026-12-12: 249 rows (one per format dir): byte-exact 170, differs 20, no-exporter 25, export-error 6, parse-error 28.
- 2026-12-12, public/ WASM served in the census harness: byte-exact 174, differs 22, no-exporter 30, export-error 4,
  parse-error 19.

## Classes, ordered by songs affected

1. **no-exporter, playback-only chip dumps (16)**: sid, nsf, nsfe, spc, vgm, gym, kss, hes, gbs, sap, sndh, ym, s98,
   ay-emul, ay-amadeus, mdx, pmd. Register streams / driver images; owner rule: native export = song data for a real
   driver, never a register stream. Needs an owner decision per family (edit = convert to a composer format?).
2. **harness-only rows (24 parse-error + 3 export-error), re-measured 2026-12-12** after `editabilityCensusRows.test.ts`
   got one public/ WASM loader (`servePublicWasm`: `BASE_URL` -> public/ as a file: URL for `import()` glue, fetch of
   glue/.wasm served from public/, `<script>` glue evaluated with `currentScript` set; Emscripten forced onto its web path).
   It replaced the OpenMPT-only shim; OpenMPT rows still byte-exact (it/absm chain mod.it). Run:
   `CENSUS_ONLY=<substrs> nice -n 19 npx vitest run src/lib/export/__tests__/editabilityCensusRows.test.ts --maxWorkers=2`.
   - byte-exact (4): advanced-music-format avoid.amf, berotracker .brt, psm Epic Pinball, t0ast popcorn.
   - differs (2): piston-collage .ptcop (export 30114 B vs 26690 B) and -protected .pttune (558283 vs 542322 B), both
     first diff at 0xb: the pxtone save re-serialises instead of keeping bytes. Cause not traced; real drift, not env.
   - no-exporter (5, real status): 8 Voices, pt3 (Pt3Edit parses, no writer route), sid-wizard .swm, deflemask .dmf,
     nerdtracker-2 .ned (both parse through furnace-fileops; no exporter route for the songs). Join class 4.
   - still harness-unreachable (16): pretracker export reads the live `PreTrackerEngine` instance (playback engine,
     AudioWorklet), not the song; and 15 parse rows that fall through `parseModuleToSong` to the UADE fallback, which
     needs the AudioWorklet scan engine (no WASM loader can stand in): appetizer, delitracker-custom .cus, packed-etc
     .p40a, richard-joseph .ins, sonix zip, pokeynoise, pollytracker, plus song kinds the app opens outside
     `parseModuleToSong` (openSong `classifySong`: sunvox, v2m, td-3 .seq, goat-tracker-ultra .sng, tss, MIDI.* x2) and
     nsf `!Composer Notes!.doc` (class 6). Unverified per row which of the 15 are UADE-owned vs other song kinds; the
     census needs openSong's classification to reach the latter.
   - Real product bugs found by this pass: none.
3. **differs (20)**. Two sub-classes:
   - export falls to a generic 2108 B MOD (wrong format written): david-whittaker .dw, sc68, special-fx-st .doda;
     plus ad-lib .adl 119 B, future-composer-bsi 449 B, midi .mid, quartet. These songs have no formatId, so
     `exportNativeSong` writes something that is not the source format. Effectively no-exporter; worst kind (silent).
   - real round-trip drift: ben-daglish .bd, bugmon (sidmon1), chuck-biscuits .cba, digital-tracker .mod, hippel-coso,
     his-masters-noise .mod (same size), ixs, octalyser, sonic-arranger, soundfx (batdance), startrekker-am (same
     size), startrekker-flt8 (8ch MOD exported as 4ch?), audio-sculpture (same size).
4. **no-exporter, editable formats (9)**: furnace/devilbox .fur (formatId empty under census; Furnace export exists
   in the app, route not visible to the census - check), gdm, rtm, cheesecutter, sid-factory-2, tunefish/wavesabre
   .xrns.
5. **export-error (4)**: "needs the module the song was loaded from" (ben-daglish-sid, dave-lowe, sean-conran:
   census does not pass original bytes), PreTracker engine not loaded (class 2). AMF/PSM now byte-exact.
6. **parse-error, real (5)**: famitracker .dnm routed to the Furnace parser ("Invalid Furnace file header:
   FamiTracker Modu") - real loader bug; ace-tracker not playable; karl-morton boogie.mus no player; ay-strc replayer
   data; nsf/`!Composer Notes!.doc` is a non-song listed by the song index (`isNonSongAsset` should drop .doc).

Raw rows: see `test-data/editability-census.json` (roundtrip != byte-exact).

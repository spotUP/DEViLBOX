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

## Classes, ordered by songs affected

1. **no-exporter, playback-only chip dumps (16)**: sid, nsf, nsfe, spc, vgm, gym, kss, hes, gbs, sap, sndh, ym, s98,
   ay-emul, ay-amadeus, mdx, pmd. Register streams / driver images; owner rule: native export = song data for a real
   driver, never a register stream. Needs an owner decision per family (edit = convert to a composer format?).
2. **parse-error, census env only (24)**: AudioContext not initialised (15: appetizer, td-3 .seq, .cus, GoatTracker
   Ultra, MIDI Loriciel x2, p40a, pokeynoise, pollytracker, richard-joseph .ins, sonix zip, sunvox, tss, v2m, nsf .doc),
   WASM glue not served under vitest (`/pt3/Pt3Edit.js`, `/t0ast/`, `/berotracker/`, `/voices8/`, furnace-fileops,
   localhost:3000 fetch for piston-collage x2, sid-wizard). Fix: shim the public/ glue loader in
   `editabilityCensusRows.test.ts` the way it already shims OpenMPT. Unknown real status until then.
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
5. **export-error (6)**: "needs the module the song was loaded from" (ben-daglish-sid, dave-lowe, sean-conran:
   census does not pass original bytes), AmfEdit/PsmEdit glue not served (env), PreTracker engine not loaded (env).
6. **parse-error, real (5)**: famitracker .dnm routed to the Furnace parser ("Invalid Furnace file header:
   FamiTracker Modu") - real loader bug; ace-tracker not playable; karl-morton boogie.mus no player; ay-strc replayer
   data; nsf/`!Composer Notes!.doc` is a non-song listed by the song index (`isNonSongAsset` should drop .doc).

Raw rows: see `test-data/editability-census.json` (roundtrip != byte-exact).

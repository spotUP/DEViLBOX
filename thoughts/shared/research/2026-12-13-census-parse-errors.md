---
date: 2026-12-13
topic: Census parse-error rows (ledger 1612 CENSUS-PARSE-ERRORS)
tags: [census, editability, midi-loriciel, mus, ace-tracker, ay-strc]
status: done
---

# Census parse-error rows

1. `public/data/songs/midi-loriciel/MIDI.Entity L0` - corpus gap, not a loader bug.
   The song dir holds only the MIDI file; its `SMPL.Entity L0` bank exists nowhere in
   the repo (`find public third-party -iname '*entity*'`). The companion layer is fine
   (the Michel Winogradoff songs load byte-exact with their SMPL banks). The MIDI
   Loriciel parser refuses it ("no SMPL.<tune> sample bank"), withEaglePlayer then
   tried UADE's scan, which failed on the same missing file, and the load reported
   UADE's `uade_request_amiga_file: file not found` instead of the parser's reason.
   Fix: withEaglePlayer rethrows the parser refusal when UADE also fails
   (src/lib/import/parsers/withEaglePlayer.ts, test withEaglePlayerRefusal.test.ts).
   Census row now: `product: MIDI Loriciel: no SMPL.<tune> sample bank beside the module`.
   Siblings re-run, verdicts unchanged (byte-exact): MIDI.Bumpy'sArcadeFantasy,
   hot.primemover_01, dynamite dux.core, wicked.wb.
   To make it play: fetch SMPL.Entity L0 (Modland MIDI Loriciel) next to it - owner call.
2. `public/data/songs/karl-morton/boogie.mus` (and comic.mus, doink.mus) - unidentified.
   Bytes: 128-byte header (first byte 0x7d, 16-entry per-channel tables), then
   events {status, note, velocity, delay} (3 bytes for 0xCn program change, 0xEn pitch
   bend sweeps in doink), ending in an 0xFC marker; channel 9 = GM drums (0x99 0x24/0x26/0x2a).
   A General-MIDI-style game score. Not UFO, not Karl Morton, not MThd, not Sidplayer MUS
   (all ruled out in thoughts/shared/plans/2026-10-06-fix-all-open.md L6/L14/L15). No engine in
   the repo plays it; the refusal in parseModuleToSong.ts:141 is intended. L15 stays open for
   the owner (name the game, or approve converting the events to MIDI through the existing
   MIDI import - conversion would be C++ in wasm per the importer rule). The directory
   name `karl-morton` is wrong for these files (extension-only sort, 2026-11-26).
3. `mega mix 1.strc` (ZXAY STRC): intended - formatRegistryData.ts ayStructured "no replayer
   available; refused with the reason", research 2026-10-04_ay-strc-amad.md (payload is Z80 code).
   `tiny.am` (Ace Tracker Falcon): intended - FormatRegistry.ts ACE_TRACKER_NOT_PLAYABLE,
   thrown by prepareModuleImport.ts:80 and parseModuleToSong.ts:89 on the AM01 magic.

---
date: 2026-12-13
topic: Furnace keyOffAffectsArp across native chip exporters (ledger ARP-KEYOFF-SIBLINGS)
---

# 00 arp cleared by a note after a key off: every native exporter

Invariant (playback.cpp 887-896): a note played while `chan.keyOn` is false (channel start, note off row, note release row;
a macro release and EC cut leave it) sets the 00 arp to 0 before that row's effects, on channels whose dispatch
`keyOffAffectsArp()` is true. A note while the key is on keeps the arp. A 00 on the same row still applies.

Shared helper: `src/lib/export/furnaceKeyOn.ts` `keyOffClearsArp(state, cell)`, called once per row in play order.

| Exporter | Chip | keyOffAffectsArp | Before correct? | Fixed? | Test |
|---|---|---|---|---|---|
| zx/pt3Song (ZX, Vectrex cart) | AY-3-8910 / AY8930 | true | yes since c008d826b5 | moved onto helper | pt3Song.test.ts (existing); zx-pt3-check Vectrex_Torture ch0 pitchBad 216 before and after |
| sms/banjoSong | SN76489 | true (sms.cpp 574) | no: never cleared; Banjo keeps its arp flag over note on/off | yes: ARPEGGIO_OFF on that note, state carried across patterns (dedup key includes it) | arpKeyOff.test.ts Banjo (fails on HEAD) |
| pce/husicSong | HuC6280 | true | no: never cleared | yes | arpKeyOff.test.ts HuSIC (fails on HEAD) |
| md/mdsSong | YM2612 FM / SN76489 PSG | FM false, PSG true (genesis ch>5) | no: cleared on every PSG note, even with key on | yes: only after key off | arpKeyOff.test.ts MDS held-note case (fails on HEAD) |
| nes/famistudioSong | 2A03 / VRC6 / MMC5 / FDS | true | yes (own keyOff copy, lines 1413-1420) | no change | none added |
| gb/hugeSong | Game Boy | false | yes (no clear) | no change | none |
| c64/goatSong | SID | false | yes (no clear) | no change | none |
| tad/tadSongWriter | SNES | false | yes for key off (no clear) | no change | none |
| vectrex | AY via pt3Song | true | covered by pt3Song | - | - |

Findings, not fixed:
- famistudioSong treats a macro release (255) as key on again; Furnace leaves keyOn unchanged. Edge case only.
- tad/tadSongWriter.ts:703 `arp = ef.get(0x00) ?? 0` looks row-local: a 00xy may not stick to later rows. Separate check needed.
- neogeo/neoGeoCompose.ts:312 warns "arpeggio never stops (0000 cannot be written)"; on SSG (true) a note off plus a note stops it, so the warning may be too strict there.
- Banjo: ARPEGGIO, VIBRATO and SLIDE are exclusive in the driver, Furnace keeps them together; pre-existing, not touched.
- Helper shortcut: an EC cut in a porta with noteOffResetsSlides also drops keyOn in Furnace; not modelled.

---
date: 2026-12-27
topic: EP-40 patterns, scenes and loop starts, what is proven and what Up Rough Ting may read
tags: [up-rough-ting, riddim, ep-40, project-format, pak, research]
status: complete
---

# EP-40 project format: what may be imported

Adds to `ep40-project-format-proven-2026-12-26.md`, which has the full field tables of the pad, settings and effect records.
This page applies the stricter rule of 2026-12-27: a field is **proven** only when a document, or a tool that reads real files,
states it **and** our own files confirm it. Everything else is **unknown** here, also when the outside evidence is strong.

## The material

| File | Holds |
|---|---|
| 8 zips on the Desktop (baby, crown, drskl, jammy, mflux, mpc, mprof, rigo) | 12 or 13 WAV files each. **No project, pattern, scene or pad record** |
| `ep-40-factory-content-C42FyxWp.pak` | 471 WAV files, `meta.json`, 9 projects (P01 to P09) |

So "holds in all 9 files" cannot be tested. It is read here as "in all 9 projects of the .pak". Only P09 has patterns and scenes:
**everything our files say about patterns and scenes comes from one project.**

## Outside sources (facts only, no code taken)

| Source | Licence | How it knows |
|---|---|---|
| kmorrill/ep-series-sysex, commit 891a905, project-format.md and ep40.md | MIT | writes projects to real devices, checks by MIDI and USB sound |
| phones24/ep133-export-to-daw, commit 529f276, docs and src/lib/parsers.ts | AGPL-3.0 | reads real EP-133 and EP-40 projects |
| ZacharySBrown/ep133-ppak, commit 93f0f6b, ep133/song/format.py and a captured project | MIT | reads and writes EP-133 projects (OS 2.0.5) |

## Pattern header

| Form | Bytes | Our files | Outside | Verdict |
|---|---|---|---|---|
| A | `0, bars, count, 0`; length 4 + 8 x count | 7 of 7 | 12 of 12 in the captured EP-133 project | proven |
| B | `1, bars, 255, 255, count u16`; length 6 + 8 x count | 0 of 7 | one EP-40 example in the phones24 document; ep40.md | unknown: no example of ours |
| C, "compact" | byte 0 = 1, count u16 at 2, records of 6 or 7 bytes | 0 of 7 | only in the phones24 reader | unknown |

kmorrill contradicts itself: project-format.md gives form A for OS 2.5.1, ep40.md gives form B.

## Pattern record, 8 bytes (P09: 91 notes, 43 fader records)

| Offset | Size | Meaning | Outside | Our files | Verdict |
|---|---|---|---|---|---|
| 0 | u16 | position, 96 ticks per quarter note | all three | in order and inside the bars, 134 of 134 | proven |
| 2 | u8 | multiple of 8 = note on pad value / 8 + 1; 1 = fader record | all three | pad file exists 91 of 91; no other value | proven |
| 3 | u8 | note, 60 = as recorded | all three | 38 of 38 on group A are 60 | proven as a number; how it acts with a pad's own root is unknown |
| 4 | u8 | **velocity** | all three; kmorrill measured nine values | **100 in 91 of 91**, and 100 in every note of the outside capture | **unknown: one value cannot confirm a field** |
| 5 | u16 | **length** in ticks | all three | 9 to 23, note end inside the pattern 91 of 91, high byte always 0 | **unknown: in range, but nothing to compare with** |
| 7 | u8 | - | no source knows | 0 x33, 6 x48, 8 x6, 16 x3, 245 x1 | unknown |

Fader record: position proven; parameter 0 only (43 of 43), others unknown; value u16 at 5 covers 0 to 32767; byte 7 unknown.

11 of the 91 notes are off the 24-tick grid, so a tracker grid of four rows per beat would need note delays.

## Scenes (712 bytes, P09 only)

| Offset | Size | Meaning | Our files | Verdict |
|---|---|---|---|---|
| 0 | 7 | `0 0 0 0 0 4 4` | 1 example | unknown |
| 7 + 6 x scene | 4 x u8 | pattern number of group A to D, from 1 | (1,1,1,1) (2,2,2,2) (3,3,3,3); 5 of 12 name a pattern that is not there | unknown: groups always have equal numbers, so the group order is not tested |
| 11 + 6 x scene | 2 x u8 | time signature | 4, 4 always | unknown: one value |
| 601 + 3, 11, 12 | u8 | selected scene, song length, song list | 1, 1, 1 | unknown: one value |

This is stricter than the page of 2026-12-26, which called the group order proven because the scenes together use all seven patterns.

## Pad record: the parts that are read

| Offset | Size | Meaning | Our files | Verdict |
|---|---|---|---|---|
| 1 | u16 | sound number | 248 name a sound of the pack, 183 are 1000 to 1009 | proven |
| 1 | u16 | 1000 to 1009 = built-in synth | 183 of 183 | proven |
| 1 | u16 | 0 = empty pad | not in our files; kmorrill states it, 44 of 48 pads of the outside capture | documented; only used to leave such a pad out of the counts |

| 4 | u32 | first frame that plays | start plus length lies in the sound on every sample pad; equals the trim of the sound on 247 or all of 248 | proven, read |
| 8 | u32 | frames that play | as above | proven, read; left out for a sound with key zones |
| 16 | u8 | level, 0 to 200 | differs from the level of the sound on 171 of 248, equals a sound level other than 100 on 11 of 26 | confirmed, read, also for a synth pad |
| 20 | u8 | release | starts as the release of the sound: equal on 203, changed on 45 | confirmed, read for a sample pad |
| - | - | tempo, time mode, play mode, root | equal to those of the sound on 247 or all of 248 | proven, not read: the sound gives them |
| - | - | (until 2026-12-28; pitch, pan, attack and choke are read since 2026-12-29, see the last part) pitch, pan, attack, choke; the knobs of a synth pad (27 and 28), its root and release | pitch is set on 16 pads and attack on 3 with nothing in the sound to compare; pan is always 0; choke differs from the sound on 72 | not confirmed by our files, not read, and the notice of the reader says so for the first four |

Added 2026-12-28 from the same .pak, 248 sample pads compared with the settings of their sounds.

The old text "synth pads" counted every pad whose sound was not found, for whatever reason. In the .pak all of them are synths; in
another file they could be empty pads or pads whose sound is missing.

## Loop start list (`live`, 48 bytes)

| Offset | Size | Meaning | Outside | Our files | Verdict |
|---|---|---|---|---|---|
| 12 x group + pad - 1 | u8 | 1 = this loop starts with the project | ep40.md, checked by writing it to a device | only 0 and 1; 28 of 28 ones stand on loop pads, in all 8 projects that have the list | proven |

P09 has no list. ep40.md says so for projects with patterns.

## Decision

- **Patterns and scenes: not imported.** Velocity and length are not proven by our files, and the brief asks for all four of
  position, length, pad and velocity.
- **Loop starts: imported.** They become notes on row 0 of the first pattern, only in a song without notes.

What would settle the rest: one project saved on a real EP-40 (OS 2.5 or later) with one pattern whose notes have known, different
velocities and lengths, a scene with a different pattern number per group, and a time signature other than 4/4. That also settles
the header form.

# More outside sources, 2026-12-28

Question: how does a saved project store note velocity, note length, scenes and scene order? Everything here was read as public text
on GitHub at the commit named. No project file, archive or program was downloaded, and nothing was tried on a device or on our own files
today. "Independent" means: the author's own device files or measurements support the field, not only another author's table. Every
author started from somebody's earlier table, so the independence is in the evidence, not in the first idea.

The verdicts below are about the outside evidence. They do not change the Decision above: our own files still hold velocity 100 only.

## Sources

| Source | Commit, licence | Device | What it adds | Independent? |
|---|---|---|---|---|
| kmorrill/ep-series-sysex | 891a905c5f, already used, unchanged | EP-133, EP-40 on 2.5.1 | nine velocities measured as MIDI out, lengths, scene round trips, selected scene | yes, own measurements |
| wil-gerard/ep133-mcp, `docs/research/` (`velocity-proof.md`, `pattern-encoding.md`, `reference-to-song-run.md`) | 58ff15a850, MIT | EP-133 on 2.5.1 | own 9 projects, 314 patterns, 3678 records; one recording of soft and hard hits read back | yes, own device files; the starting table came from ZacharySBrown |
| GuinanNo1/RosettaGM, `teenage-engineering/ep/docs/ep-file-formats.md` | b695a463d5, MPL-2.0 | **EP-40 on 2.5.1** | both header forms on one device, chords, an EP-133 project loaded on the EP-40 | partly: own device tests, phones24 read for orientation |
| phones24/ep133-export-to-daw, `src/lib/parsers.ts` | 529f276871, already used | EP-133, EP-40 | since 2026-12-11 a shorter record form, "Variable events support (fw 2.6.1)" | yes for that form |
| wadadawadada/patternbwoy, `js/codec.js` | f6370b2fe7, MIT | EP-40 on 2.6.1 | another description of the shorter form | only for that form; the rest is ported from kmorrill |
| trusch/ko2-io, `src/members.rs` | 3d5622f5f1, MIT | EP-133 | a short piece of a pattern read from a device: velocity 100, lengths such as 95 and 21 | no; names kmorrill and ZacharySBrown as its base |
| Zatumanen/Ko-tool, `js/ep133/` | HEAD on 2026-12-28, no licence | EP-133, EP-40 | same fields; lists all EP-1320 facts as unverified | not established |

Copies or descendants, no evidence of their own: vulture-s/ep133-studio-tw, secretbasetools/ko-rebel and diegorv/ep-series-sysex (from
kmorrill), sbauwow/po-chain (from phones24), DannyDesert/EP133-skill, factus10/EP133-skill and BadRory/mcp-koii. The DannyDesert family
calls bytes 5 to 7 "flags, typically 10 00 00" and velocity 0 to 127. That fits a length of 16 with an unexplained byte 7, and the
sources with device files read it so.

## Verdict per field

Offsets count from the start of the record. "Agreement" stands for "proven by independent agreement".

| Field | Where | Sources | Verdict | File that would settle the rest |
|---|---|---|---|---|
| Velocity | byte 4 of the 8-byte note record | kmorrill: nine written values came out as those MIDI velocities; 128 and above came out as 1. wil-gerard: soft, hard, soft, hard on one pad, recorded twice round the loop, read back as 54 or 71 for soft and 127 for hard | **agreement**, both on the EP-133. On the EP-40 only supported: same record, and an EP-133 project copied to it "played perfectly" (RosettaGM) | file 1 |
| Why everything is 100 | same | wil-gerard: all 3612 other notes of the nine projects hold 100, and a changed value appeared only when the pads were played with pressure | **one source only**. It fits our 91 of 91 notes | file 1 |
| Length | u16 at bytes 5 and 6, in ticks, 96 to a quarter note | kmorrill: measured. wil-gerard: 7 to 1777, so both bytes are used; soft taps about 20, held hits about 85. RosettaGM, EP-40: chords of 48 ticks | **agreement** | file 1, for the EP-40 with known lengths |
| When the length is heard | not a field | kmorrill: only in the key and legato play modes | **one source only** | listening test on a device |
| Byte 7 of the note record | byte 7 | wil-gerard: 43 different values; RosettaGM: 0, 6, 8, 16, and 0 is accepted | meaning **unknown** to everybody | none known |
| Header, byte 0 = 0 | 4 bytes: 0, bars, count u16 | wil-gerard: 314 of 314 (EP-133). RosettaGM: accepted and returned unchanged by an EP-40. Our .pak: 7 of 7 | **agreement**. kmorrill's ep40.md calls this form wrong for the EP-40: a **contradiction**, and our own factory file decides against it | none needed |
| Header, byte 0 = 1 and bytes 2, 3 = FF FF | 6 bytes, count u16 at 4 | kmorrill, phones24, RosettaGM (both forms on one EP-40, sometimes in one project) | **agreement**. Not in our files | file 1, if the device writes it |
| Shorter records of firmware 2.6.1, no byte 7 | note record 7 bytes, velocity still 4, length still 5 and 6 | phones24: byte 0 = 1, 4-byte header, count at 2, fader record **6** bytes. PatternBwoy: byte 0 = **2**, 6-byte header, count at 4, all records 7 bytes | **contradiction** on header and fader record, agreement on the note record. They may also be two different forms | file 2 |
| Scene record | 6 bytes from offset 7: pattern of group A, B, C, D, then two time signature bytes; pattern numbers from 1 | kmorrill: written and read back. wil-gerard: a written scene A90 B90 C90 D11 was shown so by the device. RosettaGM: the same layout on an EP-40 | **agreement** on place and numbering. That B stands before C rests on kmorrill alone, because wil-gerard's B and C were equal | file 1 |
| Time signature of a scene | bytes 4 and 5 of the scene record | kmorrill, EP-133: 6/4 gives 6, 4 and 1/2 gives 1, 2. All others saw 4, 4 only. kmorrill calls the place on the EP-40 unresolved | **one source only**; unknown on the EP-40 | file 1 |
| Selected scene | offset 604, from 1 | kmorrill, EP-40: an external start plays that scene. wil-gerard, EP-133: the byte follows the scene chosen on the device | **agreement**. phones24 and ZacharySBrown call it the number of scenes: a **contradiction**, decided by those two device tests | none needed |
| Scene order (song) | offset 612 = number of positions, 613 onward = scene numbers from 1 | kmorrill: compared files before and after a change. RosettaGM: reads it from an EP-133 song and an EP-40 project, and a song it wrote "plays all 10 scenes" on the EP-40 | **agreement** | none needed for reading |
| Files of 612 bytes | no song list | wil-gerard: older files, from before song mode | **one source only** | none needed; the length shows it |
| Scene naming a pattern that has no file | scene record | wil-gerard: 34 such references in 8 of 9 projects | **one source only**; a reader must accept it as an empty group | none needed |
| EP-1320 | all of the above | RosettaGM compared files written by EP PatchStudio, a computer program | no source shows a project saved by an EP-1320: **unproven** | file 3 |

## Files that would settle it

None of these was found in public.

1. One project saved on the EP-40. One pattern with four notes whose loudness (soft, hard, soft, hard) and length (short, long) are
   written down. One scene with a different pattern number in each of A, B, C and D. One scene in a time signature other than 4/4. A
   song of three scenes that are not in number order.
2. The same project saved with firmware 2.6.1, with a pattern recorded on the device that also holds a fader move.
3. Any project saved on an EP-1320.

## Public files seen, not downloaded

Sizes are from the GitHub file list. Contents were not checked.

| File | Size in bytes | Licence | Worth |
|---|---|---|---|
| github.com/wil-gerard/ep133-mcp `docs/research/fixtures/p03-hand-played-2026-09-12.json` | 11470 | MIT | best one: a pattern played by hand on an EP-133 (text). Its documents give velocity 100 for that pattern; whether the soft and hard recording is in it is unknown |
| github.com/secretbasetools/ko-rebel `tests/data/project01.tar` | 73216 | AGPL-3.0 | EP-133 project, origin unknown |
| github.com/vulture-s/ep133-studio-tw `apps/studio/src/domain/device-projects/__fixtures__/minimal-project.ppak` and `.tar` | 84201 and 59904 | MIT | probably made by a program, so no proof |
| github.com/ZacharySBrown/ep133-ppak `tests/fixtures/captures/reference_minimal.ppak` | 181376 | MIT | already known, velocity 100 only |
| github.com/GuinanNo1/RosettaGM `teenage-engineering/ep/data/ep40-template.json` | 1963 | MPL-2.0 | template taken from an EP-40 project |
| github.com/garrettjwilke/ep_133_sample_tool `data/ep-133-factory-content-DRyE_DHC.pak` | 27375018 | none, the maker's content | EP-133 factory projects; velocities unknown |
| same place, `data/ep-40-factory-content-C42FyxWp.pak` | 68853737 | none, the maker's content | same name as the file we have |

wil-gerard's nine projects are the best material known, and their author says they stay private.

Searched: GitHub repositories and code, two general web searches and the EP PatchStudio help. GitHub code search does not index
binary files, and forum attachments were not reachable by search, so a shared project may exist that this page does not know.

# A Reddit post from the owner, read 2026-12-29

"EP-40 Riddim backup file analysis", r/teenageengineering, post 1ozqpcb, by gspor, November 2025. The text came from the owner; the
backup itself is not in the post. The analysis was written by a language model from a device backup (firmware 1.0.4, pak_version 1,
pak_release 1.2.0) and holds one real record in hex.

- **New:** a real EP-40 on firmware 1.0.4 uses the same file sizes as we read: pad 29, `scenes` 712, `settings` 222, `live` 48,
  `fx_settings` 160 bytes, and up to 8 patterns in a project.
- **The pad record fits our layout.** `00 38 03 00 00 00 00 00 d5 fc 03 00 00 00 aa 42 64 00 00 00 0f 01 01 03 3c 00 00 07 58` gives
  sound 824 (u16 at 1), start 0, length 261333 frames, tempo 85.0 (float at 12), level 100 (at 16), release 15 (at 20), root 60.
- **Wrong in the post:** it reads the sound number as one byte (56) and the numbers as 1 to 503. Its own list has sounds such as 886
  and 871, so one byte is not enough. Its reading of the `fx_settings` floats does not use the little-endian order that its tempo
  example (`00 00 9e 42` = 79.0) needs.
- **Nothing on patterns:** no pattern or scene bytes, no velocity, length or scene order. It says "8 scenes per project" without
  proof. No verdict above changes.
- Comments: several owners could not restore a backup or reset the box to factory state at that time. No tools or format facts.

# Pitch, pan, attack and choke of a pad, 2026-12-29

These four are read now. Our own files could not confirm them (above), so they rest on kmorrill/ep-series-sysex at 891a905c5f, read again:

| Offset | Field | project-format.md (EP-133, 2.5.1) | ep40.md (EP-40, 2.5.1) |
|---|---|---|---|
| 17, i8 | pitch, whole semitones, -12 to 12 | "verified", played back at both ends | not in its list for synth pads |
| 18, i8 | pan, -16 to 16, below 0 = left | "verified", measured | "standard pad fields still apply", pan @18 |
| 19, u8 | attack, 0 to 255 | "verified", measured | the same, @19 |
| 22, u8 | choke: any value but 0 is a member | "verified", 1 and 200 choke each other | the same, @22 |

The record of a real EP-40 on 1.0.4 in the Reddit post has the values 0, 0, 0 and 1 there, which fits a loop pad in a choke group.
Our .pak fits as counted above: pitch on 16 pads, attack on 3, pan always 0.

Refused, and told to the user: a pitch outside -12 to 12, a pan outside -16 to 16, a pad whose byte 26 is not 0 (a part of a semitone in
records of 27 bytes, not described for those of 29), and the pitch of a synth pad.

Still unknown: whether pads of different groups choke each other. project-format.md says "the single shared choke group"; ep40.md speaks of
"a choked group" with one armed loop. Ours choke inside one group of twelve, as before. Also not read: the knobs of a synth pad (27, 28).
ep40.md says what each moves on the box; our ten sounds are our own, so the positions have no equal here.

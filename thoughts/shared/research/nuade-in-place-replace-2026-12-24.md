# Which nuade formats can take an edit in place

Ledger row: NUADE-IN-PLACE-OTHER-FORMATS. Brief: `thoughts/spot/briefs/nuadeinplace-2026-12-24.md`. Date: 2026-12-24.

## Result

Final state, 2026-12-24 19:16: all 50 candidate formats are switched on. The last eight came with patch 0029 and are tested, blazing thunder (Howie Davies) and the Paul Summers song included. The next paragraph is the state before that.

Update, later on 2026-12-24: 42 formats are switched on (five in patch 0020, eleven in patch 0022, six in patch 0023, six in patch 0024, one in patch 0026, five in patch 0027, eight in patch 0028, see the second to seventh round below). 8 candidates of section 3 remain; all 8 are written in patch 0029 (eighth round below), built into Nuade.wasm; its vitest run was still open when this was written. The bullets below are the state before that.

- No format was switched on. The allow list is C code inside the WASM: `nw_module_replace` in `nuade-wasm/src/nuade_wasm.c` calls only `stk_replace_module` and `aps_replace_module` and returns 0 for every other player. Each new format needs C code and a WASM build, which the brief excludes.
- No TypeScript change is needed. `public/nuade/Nuade.worklet.js` (`replaceModule`) already tries the replace for every format and falls back to the reload when it gets 0.
- One WASM build can switch on five formats first: `fred_np`, `tomytracker`, `fashiontracker`, `dsc`, `earache`.

Population: the rows of `NUADE_FORMATS` (`src/engine/nuade/nuadeFormats.ts`) whose `LIVE_EDIT` value in `src/lib/import/gridProvenance.ts` is `pass`: 87, of which AProSys is done. The other 86 are below. 40 of them play on another engine by default (UADE or their own) and gain only when the user chooses nuade.

Evidence levels:
- **read**: the player was read in full for this question.
- **traced**: a script followed the calls from the tick function to the functions that read the module bytes, and the named lines were looked at. The whole player was not read. "No write found" is not a proof. Read the player before switching the format on.

Paths are under `third-party/nuade/players/<id>/`; `.h` files are in `third-party/nuade/include/nuade/players/`.

## 1. The replace function already exists: needs only the call in the shim (1)

| Format | Proof |
|---|---|
| fred_np | `fred_replace_module` (fred_replayer.c:1806) builds the new module, moves each voice to the same tick, moves the sounding samples and swaps the data. The player decodes at load, so a plain copy would not work. The function also accepts another size; keep the size check of the brief. Default engine is not nuade. |

## 2. Ready: reads the module's own bytes at every use (4, read)

The replace is a copy of the bytes after the checks named here.

| Format | Copy made at | Read while playing | Checks before the copy |
|---|---|---|---|
| tomytracker | tomytracker.c:299 | module_u8 :93, module_cell :132, start_note :476 | same samples offset; header and song still valid; current order below the new order count |
| fashiontracker | load_module, about fashiontracker.c:118-150 | cell_at :174, sample_at :185, start_note :192, play_row :223 | same table offsets and order count from scan_tables; the kept copy can be longer than the file, so compare with and copy the file size |
| dsc | dsc.c:206 | mod_byte :46, entry_at :58, sound_at :63, start_sound :113, play_line :132 | header bytes 0-11 equal (tempo, counts, sizes); line and repeat counts of the current entry equal, because play_line waits for an exact row |
| earache | earache.c:28 | ea_byte ea_module.c:113, ea_cell :167, ea_instrument :173, ea_sample :208 | same parsed header. Voices keep the instrument values from the note start, so an instrument edit is heard at the next note |

Songs in git for the tests:
- `public/data/songs/tomy-tracker/inconvenient intro.sg`
- `public/data/songs/fashion-tracker/ivory tover ii.ex`
- `public/data/songs/digital-sonix-and-chrome/David Hanlon/dragon'sbreath title.dsc`
- `public/data/songs/earache/bladerunner.ea`
- `public/data/songs/fredmon/rebels.fred` (not checked that nuade's fred_np accepts it)

## 3. Candidates: patterns are read from the bytes, some values are cached (45, traced)

A plain copy leaves the cached values old. The replace must parse them again, or refuse when they change.

| Format | Read while playing | Cached or changed at load |
|---|---|---|
| andersoland | andersoland.c module_u8 :114, pattern_byte :370, instrument_at :316 | offsets (andersoland.h:39); copy may be longer than the file |
| ashleyhogg | ah_module.c ah_u8 :59 | offsets |
| beathoven | beathoven_voice.c:40-93 reads `p->work` | songs[]; load patches and start writes (beathoven.c:114-116) must be applied again |
| coredesign | cd_module.c cd_u8 :32; cd_driver.c pattern_step :249 | offsets |
| davidhanney | davidhanney.c module_u8 :56, pattern_cell :179 | offsets |
| desire | dsr_module.c dsr_u8 :59 | offsets |
| dynamicsynthesizer | dns_module.c dns_u8 :58 | offsets |
| ems | ems.c read_cell :125, play_row :220 (cells only) | positions and instruments decoded at ems.c:328-334 |
| fcbsi | fcbsi.c fcbsi_byte :94, pattern_byte :174, instrument :98 | sample_offset[] |
| gluemon | gm_module.c gm_order :49, gm_row :58 | name, envelope[], speed, rows |
| howiedavies | hd_module.c hd_byte :139 | relocated copy |
| infogrames | ig_module.c ig_u8 :54; infogrames.c fetch_note :142 | tick_length |
| jamcracker | jamcracker.c:153, :244, :571: rows_data points into the host's copy of the file | songtable, pattern list and instruments decoded; only cells are live |
| legglessmusiceditor | lme_module.c fetch_u16 :40, lme_read_event :187 | offsets |
| maniacsofnoise | mon_module.c mon_u8 :133 | offsets |
| markcooksey | markcooksey.c module_u8 :97, step_command :465 | offsets |
| markcooksey_old | markcooksey_old.c data_u8 :126 | periods[], volume_scale, start_volume |
| markii | mk2_module.c mk2_step :308, mk2_row_cell :293 | offsets |
| maximumeffect | mxe_module.c module_u16 :47, mxe_list_entry :118 | uses_instrument |
| mcmd | mcmd.c mod_byte :122, track_entry :464 | voices hold sequence pointers |
| medley | mdl_module.c mdl_u8 :74; medley.c mdl_next_step :331 | song record copied at start |
| mikedavies | md_module.c read_word :148 | relocated copy |
| mmdc | mmdc_module.c mmdc_read_cell :52 (cells) | song and instruments decoded (mmdc.h:138-168) |
| musicalenlightenment | musicalenlightenment.c image_u8 :106 | instruments[], songs[], list offsets (musicalenlightenment.h:86) |
| musicmaker | mm_block.c mm_u8 :7; mm_event.c event_byte :45 | tempo, has_track |
| paulrobotham | pr_module.c pr_song_u8 :21; paulrobotham.c note_event :151 | counts; two files |
| paulshields | ps_module.c psh_u8 :99; ps_sequencer.c:19-28 | offsets, used_instruments; the player's wave table follows the module in the same block and must stay |
| paulsummers | ps_module.c ps_u8 :34 | image patched at load |
| pierreadane | pa_module.c module_u16 :40, note_at :70 | load patch must be applied again |
| professionalsoundartists | professionalsoundartists.c module_bytes :93 | title, names, subsong |
| pumatracker | pumatracker.c rd8 :72, read_track_entry :498 | positions, sample tables, tracks[], instruments[] |
| quartet | qt_module.c voice_word :52 | tempo |
| richardjoseph | rjp_module.c rjp_u8 :39; richardjoseph.c read_row :252 | repairs of known modules; samples in a second copy that is written to |
| riffraff | rr_module.c rr_module_u8 :595 | relocated image |
| scottjohnston | sj_module.c sj_module_cell :152 | timer, mask |
| sonix | sonix.c:913, :943, :1086, :1687, :2189, :2425 | tempo, volumes, instrument list; instruments come from other files |
| specialfx | specialfx.c rd8 :136, read_pattern :1046 | relocated code, instruments[] |
| speedya1system | sa_module.c read_u16 :67, fetch_cell :76 | samples[], speed, start and end position |
| speedysystem | ss_module.c read_u32 :61, pattern_offset :125 | samples[], speed |
| stevebarrett | sbr_module.c sbr_module_byte :157 | patched image, instruments[] |
| suntronic | sun_module.c sun_mem_u8 :96, sun_read_item :508 | relocated image; voices copy the instrument |
| synthdream | sdr_module.c sdr_u8 :62; synthdream.c fetch_commands :336 | header; voices copy the instrument |
| synthpack | sp_common.c sp_u8 :26; sp_module.c sp_cell :43 | offsets |
| thomashermann | thm_module.c thm_module_row :177 | header, sample[], relocated |
| wallybeben | wb_module.c wb_module_data_u8 :850, wb_module_pattern :823 | song_seq and sample_ptr work copies |

## 4. Refused: the player writes into its module memory, or keeps a second original (14, traced)

A plain copy would overwrite running counters, noise or swept waves. Each needs its own merge of the changed bytes.

| Format | Proof |
|---|---|
| davelowe | dl_engine.c:211 writes repeat counters into the image; dl_engine_start restores from the original |
| deltamusic2 | deltamusic2.c wr8 :63; generate_noise runs each tick |
| fredgray | fredgray.c step_noise :94 writes the noise phase and wave (work copy; original kept) |
| hippel | hippel.c:192, :571 |
| hippel7v | h7v_module.c h7v_patch_second_byte :294 |
| jasonbrooke | jb_a.c:42-58, :295 write the pulse wave; original and work copies (jasonbrooke.c:58-59) |
| jasonpage | jp_module.c jp_store_u8 :102; original kept |
| robhubbard | rh_module.c rh_module_store_u8 :362 |
| scumm | scm_module.c scm_module_clear_long :238; original kept |
| seanconnolly | sc_module.c sco_write8 :211; original kept |
| seanconran | seanconran.h:65 written_from, written_to |
| soundmaster | soundmaster.c:391; original kept |
| spl | spl_module.c spl_module_write32 :228 |
| timfollin | tfol_module.c tfol_module_poke :141; original kept |

## 5. Refused: patterns or instruments are decoded into the player's own structures at load (22, traced)

The player does not read the edited bytes again. The way in is the one Fred uses: build the new module, move the voices and swap. The proof is the decoded arrays in the header.

| Format | Proof | Format | Proof |
|---|---|---|---|
| actionamics | actionamics.h:238-262 | musicassembler | musicassembler.h:168-180 |
| activisionpro | activisionpro.h:183-196 | oktalyzer | oktalyzer.h:94-96 |
| bendaglish | bendaglish.h:210-220 | quadracomposer | quadracomposer.h:160-166 |
| davidwhittaker | davidwhittaker.h:150-165 (raw_data :215 not read) | ronklaren | ronklaren.h:147-171 |
| deltamusic1 | deltamusic1.h:170-176 | sidmon2 | sidmon2.h:166-185 |
| digmug | digmug.h:185-198 | sonicarranger | sonicarranger.h:240-262 |
| dss | dss.h:185-188 | soundcontrol | soundcontrol.h:203-222 |
| facethemusic | facethemusic.h:294-296 | soundfactory | soundfactory.h:153-168 |
| futurecomposer | futurecomposer.h:157-170 | soundfx | soundfx.h:130-137 |
| gmc | gmc.h:104-106 | soundmon | soundmon.h:181-184 |
| instereo2 | instereo2.h:222-238 | synthesis | synthesis.h:233-257 |

Several of these have setters in nuade (for example `sfx_set_cell`, `sm_set_cell`, `qc_set_cell`, `okt_set_cell`, `dss_set_cell`, `syn_set_cell`, `sa_set_cell`). Those could serve cell edits through `nw_cell_write`, which returns "not supported" today. That is another route and was not studied.

## Switched on, second round (agent nuadeinplace2, 2026-12-24): 11 formats of section 3

All eleven were read in full; none writes into its module memory. Each `<id>_replace_module` is in `nuade-wasm/patches/0022-in-place-edit-eleven-more-players.patch`; the calls are in `nw_module_replace`. Each builds the new module, compares the parsed header and the offset tables, and copies the bytes only when they are equal. Otherwise it returns 0 and the edit takes the old path (second song, silent catch-up).

| Format | Limit beyond "same size, same tables" |
|---|---|
| andersoland, ashleyhogg, coredesign, desire, dynamicsynthesizer, maniacsofnoise, markcooksey, markii | none |
| davidhanney | song header, chunk lengths, row counts and the current sequence entry must stay |
| legglessmusiceditor | refused when the rest of a playing pattern would not read as valid events |
| synthpack | positions, pattern lines and list offsets must stay; with note lists also the row of each event, so adding or moving a note takes the old path |

Test: `src/engine/nuade/__tests__/nuadeInPlaceFiveMoreFormats.test.ts` (same harness as the first five; its listers give the pattern layout of each format). The Ashley Hogg song is one pattern of two notes, so its edit comes after 20 quanta, not after 3 s.

Proof: 75 of 75 tests passed (25 songs, 15 of them in these eleven formats), Nuade.wasm built 2026-12-24 12:17. In each song a note ahead of the playhead changes without a second song, and every sample before it equals the untouched song.

## Switched on, third round (agent nuadeinplace3, 2026-12-24): 6 formats of section 3

Patch `nuade-wasm/patches/0023-in-place-edit-six-more-players.patch`, calls in `nw_module_replace`. In these formats a command has its own length, so a changed byte is accepted only when it keeps the role that decides that length. Every other edit takes the old path (a second song that catches up silently).

| Format | What may change in place |
|---|---|
| sonix (SMUS, SNX, TINY) | words inside the four tracks; track places, the last base velocity and the leading instrument words must stay |
| suntronic | bytes behind the step table that keep their kind (note, instrument); command bytes, row ends and the step table must stay |
| richardjoseph | pattern bytes: a note, a release (0x81, 0x88) and a row end (0x87) may replace each other; other commands and all other sections must stay |
| scottjohnston | any cell; file header and tune header must stay |
| specialfx | bytes below 0x80 that stay below 0x80; tables, songs and instruments must stay |
| maximumeffect | pattern words that keep their kind; records and position lists must stay |

Test: the same file, 13 more songs. Proof: 114 of 114 tests passed (38 songs), Nuade.wasm built 2026-12-24 13:27. While the Special FX check still refused every edit (it compared the shared silence as if it lay in the module), its songs failed the test with "no second song was opened: expected 1 to be 0", so the test does see a format that is not in place.

## Switched on, fourth round (agent nuadeinplace4, 2026-12-24): 6 formats of section 3

Patch `nuade-wasm/patches/0024-in-place-edit-six-more-players.patch`, calls in `nw_module_replace`. The five formats other than mcmd check in allocated memory. For most of them the check walks the song with the old bytes and marks what each byte may become (`nuade_mark_edit`, `nuade_edit_fits` in `nuade_utils.h`); a byte the walk does not reach must stay. Every other edit takes the old path.

| Format | What may change in place |
|---|---|
| pierreadane | track words; the header with the instruments and the track lists must stay, and no row length word (first byte 0xff) may appear, go or change |
| mmdc | literal bytes of the packed blocks; run headers must stay, so a note on an empty (packed) cell takes the old path |
| infogrames | a note for another note, and the numbers of commands; command kinds, track lists, envelopes and header must stay. The timer comes from a checksum over the whole file: a song in the player's list of known songs is refused (none of the three local songs that were checked is in it) |
| riffraff | note, rate and command parameter bytes; command bytes and tables must stay |
| synthdream | command parameters and the transpose of a track entry; command words, tables and instruments must stay, and the edited song must pass the same proof as at open |
| mcmd | pattern rows; header, sequences and tracks must stay |

Test: the same file, 15 more songs. 159 of 159 green. In bob4e and the two nobuddiesland songs the pitch of the later notes cannot be heard (they are reported at their time), so there the test compares the notes the player reports.

## Switched on, fifth round (agent nuadeinplace5, 2026-12-24): Thomas Hermann

Built (n5build.rc 0) and proven by agent nuadeinplace6: nuadeInPlaceFiveMoreFormats.test.ts, nuadeEditsTheModuleInPlace.test.ts, jesperOlsenTickExactNuade.test.ts and nuadeCompareTooling.test.ts all pass on that Nuade.wasm (nuadeinplace6.rc 0).

Patch 0026, `thm_replace_module`. Rows and transpositions are read from the module at every row. The header, the pattern pointers and the instruments (cached or tied to the sample placement) must stay; the edited module is built and proved with the sample file in use, as a load does. Songs in the test: blueangel69 and nightdawn. 21 candidates remain once it is green.

Music Maker, read but not written: events are 3 bytes, read live through `song->block` (mm_event.c), but `mm_song_open` (mm_song.c) copies the song out of the file (an SDAT chunk behind a 4-byte long, or a whole .sdata file) and caches tempo, tracks, lists and the 3-byte steps of each pattern. A replace needs the song's offset in the file, the same bytes everywhere else, and the same event kinds: 0xF0 and up is a command, 0xF3 skips 6 extra bytes, a prefix command and a glide take two events, 0xFE and 0xFF end patterns.

Remaining before the fifth round, 22, by number of local songs: musicmaker 10, thomashermann 5, medley 4, paulshields 4, speedysystem 3, ems 3, beathoven 3, then two each: musicalenlightenment, stevebarrett, quartet, pumatracker, professionalsoundartists, paulsummers, paulrobotham, jamcracker, howiedavies, gluemon, fcbsi, then one each: wallybeben, speedya1system, mikedavies, markcooksey_old.

## Written and built, sixth round (agent nuadeinplace6, 2026-12-24): 5 formats of section 3

Patch 0027, one WASM build (n6build.rc 0). Tests green: nuadeInPlaceFiveMoreFormats.test.ts.

| Format | An edit may change | Must stay |
|---|---|---|
| ems | every cell of the patterns | the bytes before 0x13a (positions and instruments are decoded at load). The first word of each sample is cleared again, as a load does |
| speedysystem | every cell (a position is expanded from the module at every row) | marker, speed, pattern pointers, sample table, and what the headers inside the samples say |
| medley | the byte pairs of the tracks; the edited module must pass the coverage check of a load | tables, songs, instruments, waves |
| paulshields | notes, rests, durations and command parameters, in all three layouts | command bytes and their places, header, sample table, order lists |
| musicmaker | events: a note for another note, and all parameters (4 and 8 voices, FORM and .sdata) | the command bytes (0xf0 and up), pattern ends, position lists, everything outside the song chunk |

Songs in the test: je taime, ballade; pauker_rap_2; combat, imploder4; jug-hiscore (long layout), amigasoccer-1 (short), amnios-highscore (old); easystyleofmsx, house2, moveback.sdata.
`public/data/songs/speedy-system/SnareDrum.ss` is no Speedy System song (no SPEEDY-SYSTEM header), and `pauker rap 2.ss` is a second copy, so that format has one local song.

Remaining after this round, 16: beathoven 3 songs (its relocated code hunk is not read in full), then two each: musicalenlightenment, stevebarrett, quartet, pumatracker, professionalsoundartists, paulsummers, paulrobotham, jamcracker, howiedavies, gluemon, fcbsi, then one each: wallybeben, speedya1system, mikedavies, markcooksey_old.

## Switched on, seventh round (agent nuadeinplace7, 2026-12-24): 8 formats of section 3

Patch 0028, one WASM build. Songs in the test: the end of SONGS in nuadeInPlaceFiveMoreFormats.test.ts (12 songs).

| Format | An edit may change | Must stay |
|---|---|---|
| fcbsi | pattern bytes, sequence entries, instruments | the sample places; the sequence commands 0xfc and 0xfd (they take an argument) |
| gluemon | waveforms and patterns | header, envelopes, percussion, orders |
| speedya1system | cells | bytes before 0x1010 (header, order list), sample tables, the places of the end cells (0xff) |
| quartet | voice words (the edited song must pass the check of a load) | the tempo, the end words (0xffff), whether the song loops |
| jamcracker | the rows of the patterns | everything else (decoded at load). The player now keeps its own copy of the file |
| pumatracker | orders, track entries, sequences, sample bytes | position count, the places of tracks, sequences and samples |
| paulrobotham | notes, durations, command arguments | command bytes and their places, stream ends, header, tables, instruments |
| markcooksey_old | command arguments (notes, rests, volumes, transpositions) | command bytes, the numbers of the called sub-sequences, tables, samples. Songs of the driver kind (mcr. with a separate mcs. file) are refused: the opened file is the player there, not the data |

Remaining after this round, 8, not read yet: beathoven (3 songs), musicalenlightenment, stevebarrett, professionalsoundartists, paulsummers, howiedavies (two each), wallybeben, mikedavies (one each).

## Written and built, vitest run open, eighth round (agent nuadeinplace8, 2026-12-24): the last 8 formats of section 3

Patch 0029 (`nuade-wasm/patches/0029-in-place-edit-eight-more-players.patch`), calls in `nw_module_replace`. None of the eight decodes its notes at load, so none is refused. Each builds the edited module with its own create function (all checks of a load) and compares the values the player caches. Where commands differ in length, both modules are walked: every command must start where it did, and only bytes the walk marks may change.

| Player | An edit may change | Must stay |
|---|---|---|
| professionalsoundartists | rows, pattern numbers, everything from the instruments on | title, subsong table, instrument names, table places |
| musicalenlightenment | steps, positions, arpeggios, waves, list commands | file size, songs, instrument records, counts, start of every command list |
| howiedavies | notes, rests, repeat counts, command operands | commands, tables, code, samples |
| paulsummers | notes, lengths, volumes, slide values | commands, jumps, instruments, loop counts, tables |
| stevebarrett | event bytes, pattern numbers and transpositions of the lists | event starts, pattern and list ends, tables |
| mikedavies | notes, durations, instruments, loop counts | other commands, calls, tables |
| beathoven | notes, lengths, command values, arpeggio notes | commands, instruments, arpeggio counts, track lists, code |
| wallybeben | event bytes, pattern numbers and transpositions of the lists | event starts, pattern and list ends, tables |

Consequence: an edit that adds, removes or moves a command, or changes any byte in the right-hand column, still takes the reload.

Checked natively (clang, the patched tree, the test's own listers): every listed note edit of the ten songs is accepted (at most 400 tried per song); size +4, size -4 and an all-zero module are refused; no address or undefined-behaviour report in a sampled run that flips bytes over the whole file (both Beathoven songs in full). One replace costs 0.04 to 2.8 ms, Wally Beben 17 ms because its load proof runs again.
Not checked natively: what is heard. That is the vitest run.

## Next step (one WASM build)

1. Patch `nuade-wasm/patches/0020-...`: `<id>_replace_module` for the four formats of section 2, after the pattern of patch 0014. Fred needs no patch.
2. Add the five calls to `nw_module_replace`, same size only.
3. Build once with `nuade-wasm/build.sh` through buildq, together with any other waiting nuade change.
4. One test per format after `src/engine/nuade/__tests__/nuadeEditsTheModuleInPlace.test.ts`: output changes within 50 ms, same position, no reload.
5. No store change: `src/stores/useTrackerStore.ts:298` already sends instrument edits every 50 ms for each song that plays on nuade.

# Channel mute for nine WASM engines (w18, 2026-12-22)

State when written: all source edits done, KDM and PIECE built (exit 0), the other seven builds queued and not yet compiled, no test run.

How a mute arrives: `useMixerStore` finds every registered engine class with `hasInstance` and a `setMuteMask` method
(`src/lib/mixer/engineMuteRegistry.ts`), so no store wiring was needed. Bit n = grid channel n is heard. Each worklet
keeps the mask and gives it to the module when that is ready; each C module keeps it from song to song.

| Engine | Where the mute is | Grid channel is | Known limit |
|---|---|---|---|
| KdmReplayer | `kdm-wasm/src/kdm_engine.c` `mix()` | the song's channels, numbered as in kdmGrid.ts | none known |
| PieceReplayer | `piece-wasm/src/piece.cpp` `render16k` | part | none known |
| AxsReplayer | `axs-wasm/src/axs.cpp`, before dry and bus | track | delay and reverb already sounding ring out |
| T0astReplayer | `t0ast-wasm/src/bbmp-t0ast.cpp`, voice output | voice | a muted voice still modulates the voice it links to |
| BeRoTrackerReplayer | `berotracker-wasm/src/berotracker_wasm.cpp` `maskedChunk()` | channel, with its background voices | none known |
| BuzReplayer | `buz-wasm/src/buz_engine.cpp` | instrument | Buzzic 1 is one finished buffer, so the rest is made again row by row; Buzzic 2 changes at the next row, tails ring out, and an instrument with opcode 17 reads the shared mix, so it can change when another is muted |
| Qsf | `qsound_ctr.c`, PCM output and the mix for ADPCM | QSound voice 1-16, ADPCM 1-3 (QsfParser now has 19 channels, cells empty) | no QSF song in the repository, so no proof |
| Pmdmini | `pmdwin.cpp` + `pmdmini_wasm.c` (driver's own maskon/maskoff, drum gates) | by channel name through `src/engine/pmdmini/pmdDriverMask.ts` | struck drums ring out; an unmuted SSG, ADPCM or PPZ part returns at its next note; needs PMDGrid.ts, which is another agent's uncommitted file |
| MaxTrax | `maxtrax_harness.c`, Paula output gain | the column rule of maxtraxGrid.ts, done again in C; NoteOn is wrapped to learn which Paula voice got which event | the voice changes at the player's 50 Hz tick |

Proof to run: `src/engine/__tests__/engineMuteMask.test.ts` (8 engines, not QSF). For two sounding channels of one song:
full mask = untouched song, empty mask = silence, song without c + c alone = song. BUZ is skipped when
`~/Desktop/Selecta-new-formats/attacktrack.buz2` is absent, and only its Buzzic 2 path has a song.
The residual limits (0.01, PMD 0.05) are guesses until the first run. Channel and `renderSong` helpers were never run either.

## Resume

1. Each `S/w18-<module>.rc` must hold 0 (log in `.rc.log`), S = `/private/tmp/claude-501/s/990540518142/scratchpad`;
   modules kdm piece axs t0ast berotracker buz qsf pmdmini maxtrax. Everything except maxtrax writes to `public/<module>`.
2. `cp S/w18-maxtrax-build/Maxtrax.{js,wasm} public/maxtrax/`
3. `~/.claude/bin/buildq --purpose "w18: tests" -- nice -n 19 npx vitest run src/engine/__tests__/engineMuteMask.test.ts src/engine/__tests__/buzKeyVoice.test.ts src/engine/t0ast/__tests__ src/engine/axs/__tests__ src/engine/berotracker/__tests__ src/engine/maxtrax/__tests__ src/lib/import/__tests__/pieceGridMatchesPlayer.test.ts src/engine/__tests__/pieceLiveEditHeard.test.ts --maxWorkers=2`
4. Delete `S/w18-*` (three build folders, logs, edit scripts), then tick the ledger row.

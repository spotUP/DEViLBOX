# Duty Cycle: what costs audio-thread time (2026-12-28)

Song: `public/data/songs/devilbox/Duty Cycle.dbx`, 16 channels, 36 instruments. One block is 128 samples at 48 kHz = 2667 us; 26.7 us = 1 % of one core.

## Answer

The largest cost found is the effect chains: they cost the same when silent as when sounding, about 368 us a block (13.8 %) all the time. The speech chips are not the cause: all 11 chip, Plaits and Pink Trombone worklets together cost about 17 us (0.6 %) when silent.

**The 99 % is not explained by this.** What was measured adds up to roughly 15 to 25 %.

## How sure each number is

- Measured: worklets (the shipped WASM, run in node), effect chains, synths. CPU time from `process.cpuUsage`, lowest of 3 to 5 runs, on a Mac busy with other jobs.
- Chains and synths ran in node-web-audio-api (Rust), not in Chrome. Use them to rank, not as Chrome percentages.
- Counted from the song file: instruments, effects, rows, drum hits.
- Only read in the code: SAM, DECtalk and Narrator play rendered buffers and have no worklet.
- Not measured: Chrome itself, channel strips, master chain, analysers, dub bus, V2Speech, and whether the app holds extra copies of a chain per channel. The BitCrusher figure is unsure (its worklet may not have run in the rig).

## Effect chains (measured, us a block, silent / sounding)

| Chain | us | % of a core, silent |
|---|---|---|
| Instrument 5, wet snare (27 hits in the song) | 69.3 / 87.6 | 2.60 |
| Send Room | 38.5 / 40.6 | 1.45 |
| Instrument 2, kick | 29.7 / 29.0 | 1.11 |
| Instrument 4, hats | 28.8 / 29.5 | 1.08 |
| Instrument 3, snare | 26.3 / 27.6 | 0.99 |
| Send Drum dirt | 20.8 / 21.0 | 0.78 |
| Group Drums | 10.7 / 11.3 | 0.40 |
| Send Echo | 10.1 / 11.5 | 0.38 |
| Instrument 1, bass | 6.8 / 7.4 | 0.25 |
| Channels 4 to 6 (arp, vox, throat) | 26.2 / 28.1 | 0.98 |
| Channels 7 to 15 (speech, a few rows each) | 100.9 / 105.1 | 3.78 |
| **All, silent** | **368** | **13.8** |

Single effects, silent: Reverb 27.2, Distortion 2x 7.6, Chebyshev 2x 7.5, EQ3 6.2, PingPongDelay 5.0, TapeSaturation 3.2, FeedbackDelay 3.0, BitCrusher 2.9 (unsure), Filter 2.4, Compressor 0.9.

## Synths (measured)

| Synth | Silent us | Sounding us |
|---|---|---|
| WobbleBass, held note, before the cut | 0.7 | 55.6 (2.1 %) |
| WobbleBass, held note, after the cut | not repeated | 43.7 (1.6 %) |
| Pink Trombone, one voice | 1.4 | 79.8 (3.0 %) |
| MEA8000 | 1.8 | 30.8 (1.15 %) |
| Votrax | 1.5 | 26.2 (0.98 %) |
| SP0250 | 1.6 | 10.7 (0.40 %) |
| TMS5220 | 1.7 | 5.7 (0.21 %) |
| Plaits speech | 1.0 | 4.1 (0.15 %) |
| Synth (Tone, square), held | not measured | 4.6 (0.17 %) |

TR808, CPU per hit, and per block while the voice lives: kick 1191 us (7.0), open hat 1184 us (7.5), closed hat 551 us (7.3), snare 466 us (5.5). Drum voices are cheap and already end 50 ms after their envelope (`src/engine/io808/IO808Synth.ts`, `endVoice`).

An earlier rig with many notes scheduled up front gave higher figures (bass 108 to 122 us, kick 43 us, FormantSynth 42.5 us). Notes waiting for their start probably add to those, so read them as upper limits.

## Cuts, by gain

1. **Rest effect chains with nothing to play.** Up to about 101 us (3.8 %) for speech channels 7 to 15 and 69 us (2.6 %) for the wet snare. Kick, snare and hats gain only in long gaps. `restEffectChain` / `wakeEffectChain` exist (`src/engine/tone/InstrumentEffectsChain.ts:188`, `:195`), used today only for preloaded Samplers (`ToneEngine.ts:1329`, `:2307`). A chain may rest only after its reverb or delay tail has ended, and must wake before the note. `src/engine/tone/slotSleep.ts:62` is the pattern for native engine slots. Not built: it needs `ToneEngine.ts`, which another lane holds.
2. **Rest unfed sends** (Room 38.5, Drum dirt 20.8, Echo 10.1 us). Same method and same tail rule. Gain only while nothing feeds them. Not built.
3. **WobbleBass formant filters. BUILT.** Three band-pass filters ran behind a gain of 0 while Formant was off. They are now made when Formant is first switched on (`src/engine/factories/CommunitySynthFactory.ts:576`, `:700`). Saves 11.9 us on a held note (0.45 %), 13.7 us with notes. In the bench every sample equals the old source.
4. **Changes the sound, so the owner's choice:** let the wet snare use the Room send instead of its own Reverb (about 27 us, 1 %).

## Next measurement

Take a Chrome audio-thread profile (`chrome://tracing`, category `webaudio`) of the playing song before building cut 1. It would show whether the missing share is native nodes, strips and master, or duplicate chains.

## Proof of cut 3

`src/engine/factories/__tests__/wobbleBassFormantRests.test.ts`: on the old source the filter count fails ("expected +0 to be 3"); on the new source it passes, with the 7 neighbour files (8 files, 110 tests). Once Formant has been switched on, the filters stay, as before. Not heard in the app.

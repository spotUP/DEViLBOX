---
date: 2026-12-28
topic: lemus-port
tags: [lemus, synth-port, wasm, roms, licence, plan]
status: approved
---

# Port all lemus machines to DEViLBOX

Ledger row: LEMUS-SYNTHS-PORT. Facts per machine: `thoughts/shared/research/lemus-machines-inventory-2026-12-28.md`. Source: https://github.com/lemus-dev/lemus at commit `cbbfb921ad9ddb9883ae058cafe2933d0f905153`, AGPL-3.0.

**Goal:** all 30 machines playable in DEViLBOX, each with a drawn panel, every control exposed, and sound that matches the native core. No ROM is shipped.

**Order:** build one mechanism, prove it with the Pro-One, then add machines in batches. Machines that need no ROM come first.

## 1. The shared mechanism

The cores contain no JUCE, but they also share no C++ interface. The project's common interface (`host/Machine.h`) returns a JUCE processor. We therefore define a small C interface of our own and write one thin adapter per machine. The machine's `plugin/PluginProcessor.cpp` shows how its core is driven: parameter mapping, MIDI, sleep, saved memory.

```
lemus-wasm/
  upstream/LICENSE, NOTICES.txt, COMMIT      copied from the project
  upstream/machines/<id>/core/**             copied unchanged
  src/lemus_abi.h                            the C interface
  src/machines/<id>.cpp                      adapter, one per machine
  tools/reference.cpp                        native render for the comparison test
  CMakeLists.txt
public/lemus/<id>.js, <id>.wasm              one pair per machine
public/lemus/Lemus.worklet.js                one worklet for all machines
src/packages/lemus-<id>/                     one folder per machine: table, presets, curves, editor, panel (Pro-One moved 2026-12-28)
src/packages/lemus-shared/LemusSynth.ts      synths and drum machines
src/engine/lemus/LemusEffect.ts              effects
src/components/instruments/hardware/lemus/   panel renderer and panel data
```

**Wasm interface.** Create, prepare(rate), set ROM(index, bytes), parameter count, name, range, get and set, note on and off, pitch wheel, modulation wheel, raw MIDI, render(inputs, outputs, frames), read lamps and display, save and load state, set seed. A machine that lacks a function reports it as unsupported.

**One wasm file per machine.** Several cores carry their own copy of the same CPU and circuit code, so one binary would risk name clashes. The user also downloads only what is played.

**One synth class.** The closest sibling is `src/engine/vstbridge` (`VSTBridgeSynth` with `synth-registry.ts`): one class, many synths, one table. `LemusSynth` follows it and reuses `WasmSynthParamBridge`, `addWorkletModuleOnce`, `connectKeepalive` and `getDevilboxAudioContext`. Both classes drop their node with `endWorklet(node)` and check the disposed flag after every `await`. `LemusEffect` follows `src/engine/effects/DeEsserEffect.ts` and is registered in `src/engine/registry/effects/wasm.ts` and `EffectParameterEngine.ts`.

**ROM loading.** Reuse `MAMEROMLoader.ts`, `MAMEROMStore.ts` and `RomUploadDialog.tsx`. The 23 machines with a ROM list become entries in `ROM_CONFIG_BY_SYNTH_TYPE`. Three things are missing there today:

1. Identify files by SHA-1 (`crypto.subtle`), because users' files have many names. The hashes come from the `RomSpec` list in each driver.
2. Accept several loose files as well as one zip.
3. Treat a missing optional ROM as "start in voice mode", and show the project's own sentence for what is missing.

**Rule (owner, 2026-12-28): "we should offer what we can if the users dont upload a rom".**

- A machine starts and plays, from the pattern editor and the keyboard, with whatever it can do without the ROM.
- Controls that need the ROM are visibly marked, with a plain sentence that says what is missing and an upload button.
- No upload dialog blocks playing.
- No ROM is shipped or fetched.

The sentences exist in the drivers (`machines/<id>/<id>.cpp`: `without`, `about`, `modeHas`, `modeLacks`).

ROMs stay in the browser's IndexedDB. The new entries use an empty `basePath` and `exact: true`, like the TR-707 user banks, so nothing is fetched from our server.

**Panels.** The JUCE drawing code cannot be reused in the browser. We redraw each panel as SVG with the parts in `hardware/eurorack/` and `realParts.tsx`. Positions, legends and colours come from the project's `docs/panel.json`, so the layout is measured, not guessed. One renderer reads that data; each machine adds a small mapping and its special parts. bbe362 and la2a have no data file and are drawn from their `HardwareView.cpp`. LCD machines use `useFirmwareScreen.ts`. No brand marks.

**Sequencers.** A machine with its own sequencer gets its transport from the tracker's clock. How each core takes an outside clock must be read per machine in its parameter audit.

## 2. What each machine adds

Every machine needs its adapter, table entry, panel mapping, parameter audit, visualizers and measured volume trim. Beyond that:

| Machine | Extra work |
|---|---|
| proone | sequencer and arpeggiator, audio input |
| bbe362, rat | nothing more |
| a3630 | side chain input, two channels |
| la2a | netlist build step, exceptions, one file-access place, speed |
| minimoog | netlist build step, exceptions, speed |
| ms20 | as minimoog, plus a patch bay with 35 jacks |
| sh101, tb303 | optional ROM, voice mode, sequencer |
| tr606, tr808 | as tb303, plus netlist build step, exceptions, speed |
| tr909 | as tr808, plus single-thread table set-up and optional sound ROMs |
| tr707, drumulator, sp12 | sound ROMs, voice mode without the OS, several outputs; sp12 also takes samples |
| hr16 + hr16b | one adapter, two ROM sets, LCD |
| r100, ry30 | ROMs, LCD; ry30 sends MIDI out |
| qv, qv2, qvgt, h3000 | effects with ROMs and LCD; qvgt also exceptions and speed |
| vortex | effect with one ROM |
| matrix1000 | ROMs, patch selection |
| bsrack | ROM, exceptions |
| korgm1, proteus | large ROM sets, LCD; proteus needs exceptions and `MOIRA_SOFT_U128` |
| xpander | ROMs, exceptions, three displays; the first tune costs about 20 s of native CPU, so its result must be stored |
| virusc | JIT and threads: needs its own design |

## 3. Order

| Batch | Machines | Purpose |
|---|---|---|
| 0 | proone | proof of the mechanism |
| 1 | bbe362, rat, a3630 | proof of the effect path; light, no ROM |
| 2 | la2a, minimoog, ms20 | no ROM, heavy. Starts with the speed measurement |
| 3 | sh101, tb303, then tr808, tr606, tr909 | sound without a ROM; proof of the ROM path and voice mode |
| 4 | tr707, drumulator, sp12, hr16 + hr16b, r100, ry30 | drums with ROMs, light |
| 5 | qv, qv2, vortex, h3000, qvgt | effects with ROMs |
| 6 | matrix1000, bsrack, korgm1, proteus, xpander | synths with ROMs |
| 7 | virusc | own decision |

From batch 3 on, testing needs ROM files from the owner. They stay outside the repo.

**Why the Pro-One first.** It needs no ROM. Its core is small (2611 lines) with no threads, files, exceptions or SIMD. It is light (about 2 % held, 5.6 % at its heaviest, native). It still exercises the whole path: 54 parameters, notes, wheels, sequencer, saved memory, audio input and a full panel with a data file. Its random parts have a seed, so the native and wasm renders can be compared. DEViLBOX has no Pro-One. bbe362 is smaller, but as an effect it would leave notes, sequencer and most of the panel unproven.

**Stop point after batch 0.** The mechanism is accepted when the comparison test passes, all 54 parameters are exposed, and the CPU share in the browser is known. If the C interface needs changes, they happen here, before the second machine.

**Steps per machine**, following the skill `synth-port`:

1. Copy the core unchanged and list its files and licences.
2. Write `thoughts/shared/research/<id>-parameter-audit-<date>.md` before any panel code.
3. Adapter, build, comparison test.
4. Table entry and registration points; measured volume trim, no song levelling.
5. Drawn panel, editor controls and MIDI route for every row; add it to `MODULE_VIEW_SYNTHS`. Report "N of M controls exposed".
6. Visualizers per section, in the same commit series.
7. Owner test on localhost.

## 4. Build

Configure once, then build through the queue in this exact form:

```
emcmake cmake -S /Users/spot/Code/DEViLBOX/lemus-wasm -B /Users/spot/Code/DEViLBOX/lemus-wasm/build -DCMAKE_BUILD_TYPE=Release

~/.claude/bin/buildq --purpose "devilbox: lemus" --result /Users/spot/.claude/jobs/94249c85/tmp/lemus/build.rc -- nice -n 19 cmake --build /Users/spot/Code/DEViLBOX/lemus-wasm/build -- -j3
```

The native reference uses the same queue line with its own folder, `lemus-wasm/build-native`. Check `buildq --status` first: one build per target.

- Compiler flags: `-O3`, C++17, `-ffp-contract=off`. Keep the project's own flags per machine, except that rat's `-ffp-contract=fast` is replaced in both builds.
- Link flags: copy the set in `chordism-wasm/CMakeLists.txt` (no filesystem, memory growth, no single file).
- Exceptions (12 machines): `-fwasm-exceptions`, only where needed. Check that the installed Emscripten and the supported browsers handle it.
- Speed: start scalar. For batch 2, measure `-msimd128` with compiler vectorisation first. Only if that is not enough, add a wasm SIMD branch beside the NEON one. That is a modification of AGPL code and must be marked as such.

## 5. Test against the native core

1. Build `tools/reference.cpp` natively from the same copied core, with `-ffp-contract=off` and the scalar path (NEON off).
2. Drive both builds with the same event script, seed, block size and rates (44.1 and 48 kHz). Take the workloads from the machine's own `tools/*bench`; the core folder alone does not include them.
3. Compare sample by sample.

**Pass:** bit equal. **If not:** report the first differing sample and the peak and RMS difference in dB relative to the reference. A difference is accepted only with its cause named, for example the maths library, since Emscripten and macOS ship different `sin` and `exp`. Feedback circuits can let such a small difference grow, so the threshold is set per machine from the first measurement and written into the test, not chosen in advance.

A second native render with NEON on shows how far the shipped lemus build itself is from the scalar one. That gives a sense of scale for the wasm difference.

ROM machines run this test only where the owner's ROM files are present. In CI they are reported as skipped, never as passed.

**Speed test.** For each machine, record the share of real time in the worklet and the worst 128-sample block, on its heaviest workload.

### Measured: Pro-One (2026-12-28)

**Difference from the native build: the maths library, and nothing else.** Emscripten uses musl's `exp`, `log`, `pow`, `sin`, `tanh` and so on; macOS uses Apple's. The same native object files linked with musl's maths instead of Apple's give the wasm output bit for bit on all six workloads. That rules out uninitialised state, a compiler flag and float contraction as the cause.

**Why only two workloads show it.** Native against native, with 20,000 consecutive `exp` and `log` results moved by one last bit and exact maths afterwards:

| Workload | Wasm against macOS native (RMS of the difference) | Native against nudged native, 3 positions | Level per 50 ms, wasm against native | Third octaves, wasm against native |
|---|---|---|---|---|
| idle, sync-sweep | bit equal | bit equal | same | same |
| note | bit equal | bit equal twice, -209 dB once | same | same |
| bass | -196 dB | -182 to -188 dB | within 0.01 dB | within 0.01 dB |
| everything | -16.6 dB | -14.8 to -22.0 dB | within 0.37 dB | within 0.09 dB |
| drone-res | -41.1 dB | -38.8 to -46.4 dB | within 0.01 dB | within 0.01 dB |

In "everything" and "drone-res" the circuit makes a last-bit error grow from 1e-9 to 1e-3 of full scale; in the others it dies out. The growth fits their patches (resonance 9 and 10, above self-oscillation), but which part of the circuit amplifies was not isolated. The waveforms drift apart; level and spectrum stay.

**Rule for the next machines:** link the native reference with musl's maths and require bit equality. That is a sharper test than a threshold in dB.

**Speed.** Three runs of each workload in node. The median block costs up to 14 % of real time. The worst blocks of the first comparison (84 to 106 %) are neither warm-up nor a repeating peak: high blocks fall on a different index in every run, and the smallest time of each block over three runs never exceeds 17 %. They come from other work on the Mac. The first block of a fresh instance took 29 to 41 % in some first runs, so warm-up is visible but small. Not measured in the browser's audio thread.

## 6. Size

Nothing has been built, so these are expectations from source size, not measurements. For scale, the 371 wasm files in `public/` average about 750 KB, and Chordism is 61 KB.

| Core source | Machines | Expected wasm |
|---|---|---|
| under 130K | bbe362, a3630, rat, proone, qv2, hr16, qv | about 50 to 200 KB each |
| 130K to 350K | ry30, tb303, h3000, tr707, matrix1000, vortex, sh101, r100, xpander, korgm1, tr606, drumulator, sp12, tr808, la2a, qvgt | about 100 to 500 KB each |
| 350K to 1.3M | bsrack, minimoog, ms20, proteus, tr909 | about 0.3 to 1.5 MB each |
| 6.2M | virusc | unknown |

Exception support adds some size. The real figure per machine goes into its commit message.

## 7. Licence duties

Read from the licence texts. This is not legal advice; uncertain points are marked.

**What the texts say**

- AGPL-3.0 section 13, second paragraph, allows combining AGPL code with GPLv3 code in one work. The AGPL continues to apply to its part; the rest stays under GPLv3.
- Section 13, first paragraph: a modified version must "prominently offer all users interacting with it remotely through a computer network" the Corresponding Source, from a network server, at no charge.
- Section 5: modified files carry notices that they were changed, with a date; the licence notices stay; interactive interfaces show the legal notices.
- Section 6: whoever conveys object code, here the wasm files, must provide the Corresponding Source, including build scripts.

**What we do**

1. Keep `lemus-wasm/` AGPL-3.0, including our adapters, with the project's LICENSE and notices beside it. Mark each changed upstream file with date and reason.
2. Add lemus to `THIRD_PARTY_NOTICES.md`, with the notices of the parts each machine contains: MAME chip code (BSD-3-Clause), Moira (MIT), dsp56300 (GPL-3.0), asmjit (Zlib), and any OFL fonts we use. Do not copy the Nimbus Sans Narrow font; its AGPL terms would add duties for no gain.
3. Correct the sentence in `THIRD_PARTY_NOTICES.md` that calls every third-party part compatible with GPL-3.0-or-later. AGPL-3.0 combines with version 3.
4. Add a visible "Source code and licences" entry on the site that leads to the public repository at the deployed commit. The only GitHub link found in the interface today is the release download in `DownloadModal.tsx`.
5. The source at that commit must contain everything needed to build the wasm files. ROMs are not part of it; the interface says the user supplies them.
6. Name machines after the unit in descriptions with "Not affiliated with <maker>", as the project does. No logos.

**Uncertain**

- DEViLBOX states GPL-3.0-or-later. The build that contains lemus can probably be passed on only under version 3 terms, with the AGPL duties for the lemus part. Our own files can keep "or later".
- A separate wasm file might count as a mere aggregate. We do not rely on that and treat the app as one combined work.
- Whether code that runs in the visitor's browser counts as remote interaction is open. We offer the source in any case, which covers both readings.
- The rest of the project's `NOTICES.txt` (from about line 136) must be read before the first machine that uses those parts ships.

## 8. Risks

- **Speed of the heavy machines** (la2a, minimoog, ms20, tr606, tr808, tr909, xpander, qvgt). Native worst cases reach 75 % of a fast core. Batch 2 starts with the measurement.
- **Virus C.** Our interpreter build of the same DSP family reached about 30 MIPS in wasm against about 108 needed (design note of 2026-03-25).
- **Upstream moves.** We pin one commit. Taking a newer one is a deliberate step that repeats the comparison test.
- **Extent.** Thirty panels with full control lists are the largest part of the work. The C++ side is small by comparison for most machines.

## 9. Owner choices (decided by the owner, 2026-12-28)

1. **AGPL code in the app: yes, with a visible source link on the site.** The link is part of the first machine, not a follow-up: no lemus machine goes live without it.
2. **Units we already have (303, 808, 909, 707, Minimoog, SH-101, RAT): add all 30 machines beside ours, replace nothing.** Each gets a name that tells it apart from ours.
3. **Heavy machines: measure first.** Only those that run in real time ship.
4. **Virus C: last, as a separate decision** when the other 29 are done.

Order of the first two: `proone`, then `bbe362`.

## 10. Not checked

When this plan was written, no core had been compiled with Emscripten, no size or speed measured, and no source body read in full. The Pro-One has been since (section 5); the other 29 have not. Details are in section 8 of the inventory.

## 11. ROM files, and what works without them

Read from the pinned commit: the `RomSpec` list in each driver `machines/<id>/<id>.cpp`, with the project's own sentences for the mode without a ROM. ROMs are the owner's or the user's own dumps; none is shipped or fetched. No ROM at all: proone, bbe362, rat, a3630, la2a, minimoog, ms20.

**What a user without any ROM gets**

| Machine | Works with no ROM | What a missing ROM takes away |
|---|---|---|
| tb303 | the whole voice, from pattern editor and keyboard; accent from velocity 100, overlapping notes slide; every knob | CPU ROM: its own sequencer, panel keys, sync |
| sh101 | the whole synth; hold, pitch bend, modulation wheel; every slider | CPU ROM: sequencer, arpeggio, panel keys, sync, MODULATOR RANDOM stands still |
| tr606 | all voices, accent from velocity 100, every knob | CPU ROM: sequencer, panel keys, sync |
| tr808 | all voices, accent from velocity 100, every knob | CPU ROM: sequencer, factory rhythms, panel keys, sync |
| tr909 | bass drum, snare, toms, rim shot, hand clap; every knob | program: sequencer, display, panel keys, sync, MIDI out. IC69: hi-hats silent. IC62: crash silent. IC54: ride silent. v1.0 program: no factory patterns |
| tr707 | nothing (all sounds are recordings) | with the four sound ROMs but no program: all voices play, no sequencer, LCD, panel keys, sync |
| drumulator | nothing | with the four sound ROMs but no OS: all sounds play, no sequencer, panel keys, sync. Tape: no factory segments |
| sp12 | nothing | with the sound ROMs and level PROM but no program: the 24 factory sounds play, no sequencer, sampling, panel keys |
| hr16, hr16b, r100, ry30 | nothing: drums, sequencer and panel are the firmware | r100 only: extra kits and factory memory are optional |
| matrix1000 | nothing: the firmware does everything | banks file: patches 000-199 start blank |
| bsrack, virusc | nothing: the sound is made by the firmware | - |
| xpander | nothing: the firmware does everything | factory file: 100 blank patches |
| korgm1, proteus | nothing: firmware and wave ROMs | factory file: the initial programs only |
| qv, qv2, qvgt, vortex | no effect: the effects are the firmware | - |
| h3000 | no effect: the effects are the firmware | presets ROM: none from 700 on |

So five machines start without any ROM (tb303, sh101, tr606, tr808, tr909), three more need only their sound ROMs, and fifteen are silent without their ROMs. An effect without its ROM passes the signal through.

**Guesses, not read or tested**

- The missing-ROM behaviour above is the project's own statement; no core has been run without its ROMs here.
- tr707, drumulator, sp12: upstream refuses to load when one sound ROM is missing. The processors take a missing image as empty, so playing the voices whose ROM is there may be possible. The cores have not been checked for it.
- `hd44780_a00.bin` is only the letters of the LCD. In hr16, ry30, sp12, korgm1, qv, qv2, qvgt and h3000 the name appears only in the drawing code, not in the core, so a font of our own could stand in and the file need not be asked for. In r100 and proteus the core holds a pointer to it (`setFont`), which must be read first.

**Files**

| Machine | File name in the driver | Bytes | SHA-1 | |
|---|---|---|---|---|
| tb303 | `d650c-133.ic8` | 2048 | `7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c` | optional |
| sh101 | `tmp80c49p-6-7301.ic6` | 2048 | `a84bb1758582dbb800001db3663eaf3fb9d0e25d` | optional |
| tr606 | `d650c-128.ic4` | 2048 | `ae605ce2b95adc2e0bacde3cd7ed0f39ac88b981` | optional |
| tr808 | `d650c-085.ic4` | 2048 | `eddac7af6396c3f220914d9cad2c9e398872b034` | optional |
| tr909 | `tr909_v4.ic609` | 8192 | `b94374e2cd6b5a6c405da4fa7793c98c0a6015c4` | optional |
| tr909 | `hn61256p__c43.ic69` | 32768 | `22a34d603e78673bb096f5e56a8971afe14d8fee` | optional |
| tr909 | `hn61256p__c42.ic62` | 32768 | `bc730107b0c391f4879c9777a3e85f3e57f3aad6` | optional |
| tr909 | `hn61256p__c44.ic54` | 32768 | `daa54c58c7e3ae3398f125568537ec82d5bd1dfd` | optional |
| tr909 | `tr909_v1.ic609` | 8192 | `bcd754900574d1861034af8056574ffa77db3067` | optional |
| tr707 | `os_rom_firmware.ic13` | 16384 | `f5d57a79abf49131bd9832ae4e2dbced914ea523` | optional |
| tr707 | `hn61256p_c71_15179694.ic34` | 32768 | `fd2bfe67d4d03d2b2134aa7feebe9167c44b1f8d` | needed |
| tr707 | `hn61256p_c72_15179695.ic35` | 32768 | `5cc866f345906d817147ae2a61bc36d7be926511` | needed |
| tr707 | `hn61256p_c73_15179696.ic19` | 32768 | `965e23ad71e1f95d56307fa67272725dff46ba67` | needed |
| tr707 | `hn61256p_c74_15179697.ic22` | 32768 | `6c7c0f002ed66e4ccf182a4538d9bb239623ac43` | needed |
| drumulator | `drumulator_os_v3.00.12k` | 8192 | `ba412a5eaafbf7a5eacd44954368edda7f8e9aaf` | optional |
| drumulator | `drumulator_os_830405.12k` | 8192 | `6616a9865ea82ef9a654bc39c66fd9f2357760d6` | in place of the one above |
| drumulator | `32401.1e` | 16384 | `2ec46910571f5474dd7c66b2b0af60c39a90463e` | needed |
| drumulator | `32412.3e` | 16384 | `e109ee600072a41906cb9996df742cd88932272a` | needed |
| drumulator | `32403.4e` | 16384 | `aae8551910b37f814552ad5f95dbb6f3838a2b78` | needed |
| drumulator | `32404.5e` | 16384 | `59c957edb41c6777789e6f27ffefc586af222251` | needed |
| drumulator | `Drumulator Save3.wav` | 4011640 | `6689301cae44974932961a9e36c3f931ffc5ac39` | optional |
| sp12 | `sp12_a_v26.ic114` | 16384 | `3824b5b2f557bc57147b688731341c12ca5c3726` | optional |
| sp12 | `sp12_b2_v26.ic115` | 8192 | `6bb648b9eddf63778ea7eb7adbb218dbbea4fc13` | optional |
| sp12 | `sp12_ms1.ic9` | 32768 | `9e57aca435d472bb97f48494bcb3c6d8cd9f8e1c` | needed |
| sp12 | `sp12_ms2.ic27` | 32768 | `99859040a30cae197ee80ac292588daf1525b449` | needed |
| sp12 | `sp12_ms3.ic10` | 32768 | `21e4465681bcd4e3ab817b18b94889828a7b0d61` | needed |
| sp12 | `sp12_ms4.ic28` | 32768 | `281b1a659a3e9d339fcb7d51fbdf2ad3c72d8843` | needed |
| sp12 | `sp12_ls12.ic58` | 32768 | `ed75f46969ea60e6eb1d70b6fe83aaa0412dfbb3` | needed |
| sp12 | `sp12_ls34.ic59` | 32768 | `b9751364a2040cbbe6bee0ea4cf057b5e7f46c08` | needed |
| sp12 | `sp12_d2log.ic88` | 32 | `584c81b5351e37fbfc797be56ad07f5a3cc270c2` | needed |
| sp12 | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| hr16 | `hr16-v2.0.bin` | 32768 | `4c94be7e94e5a1d86443571cd4d375158a6e7b65` | needed |
| hr16 | `2-19-0256-v109.u11` | 32768 | `229b4230c7b5380efbfd42fa95645723d3fd6d55` | in place of the one above |
| hr16 | `2-19-0256-v107.u11` | 32768 | `f1f135335578c938be63b37ed207e82b7a0e13be` | in place of the one above |
| hr16 | `hr16-v1.06.bin` | 32768 | `f21cd87af15ad5a0bfec992e38131c4f4e4c5102` | in place of the one above |
| hr16 | `2-27-0004.u16` | 524288 | `092e1cf649fbef171cfaf91e20707d89998b7a1e` | needed |
| hr16 | `2-27-0003.u15` | 524288 | `89728cb38ae172b5e347a03018617c94a087dce0` | needed |
| hr16 | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| hr16b | `2-19-0256-v200.u11` | 32768 | `f8b3786b32d68e3627a654b8b3916befbe9bc540` | needed |
| hr16b | `2-27-0008.u16` | 524288 | `2f57fdd02f9b2146a551370a74cab1fa800145ab` | needed |
| hr16b | `2-27-0007.u15` | 524288 | `46b32a3ab2fbad67fb4566f607f578a2e9defd63` | needed |
| hr16b | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| r100 | `kawai_6p13c.u18` | 32768 | `d47d6c866d19390d781287ae7a69962c4503ce8e` | needed |
| r100 | `kawai_6p13b.u18` | 32768 | `25d5bcaf4b5146d13c9d75313d3110776dd4e237` | in place of the one above |
| r100 | `kawai_6p14c.u16` | 32768 | `24331ed8d5842d65ad1b2a472fb708e8c5a140c7` | needed |
| r100 | `kawai_6p14b.u16` | 32768 | `30fb93afcc2e8738bcc6f991081f269953e49b15` | in place of the one above |
| r100 | `kawai_mn234001kaa.u20` | 524288 | `5894b4cb03e17a5aa8c2b0c9b1b3d9285009a1c3` | needed |
| r100 | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| r100 | `r50e-kab.bin` | 524288 | `15a5d3923180ce98f8b6c8ff18b47429e2dd774a` | optional |
| r100 | `r50-kac.bin` | 524288 | `36f556ee27744ac3f193adac203f38e6979ac817` | optional |
| r100 | `R100.syx` | 18811 | `8ea0435d318fc4edeae743b24f4b4b3e66805fdb` | optional |
| ry30 | `yamaha_ry30_prog.bin` | 131072 | `b7e00547c73b626ba2b775168cacc80ec2b5933b` | needed |
| ry30 | `yamaha_ry30_wave_XJ293A00.bin` | 1048576 | `896fe53da12590f3f0bbd002f85721bc2c820f8f` | needed |
| ry30 | `yamaha_ry30_wave_XJ294B00.bin` | 1048576 | `54610aabb4b8ad1ccc826665034e7d98671ea1ee` | needed |
| ry30 | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| qv | `qvv203.bin` | 65536 | `5f97c5cb6b209643bed6ec4046662c87c317a9ee` | needed |
| qv | `qvv107.bin` | 65536 | `224b6a308552921e0fc6a916f900f57f6d5fa623` | in place of the one above |
| qv | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| qv2 | `qv2_v201e.bin` | 131072 | `daaca3559326aef5af1a0982e35d7c918ec23de2` | needed |
| qv2 | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| qvgt | `qvgtv103.bin` | 65536 | `0ac063e74b6c6ecf9edda10824df9a79c621ccd9` | needed |
| qvgt | `qvgtv100.bin` | 65536 | `f09ee9d50425a407fa33b6ac8eb79eca660e491f` | in place of the one above |
| qvgt | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| h3000 | `h3000se_216_rom1.bin` | 65536 | `dfe9f8f31f1b8292963e61a9769f5c51f64e3594` | needed |
| h3000 | `h3000se_216_rom2.bin` | 131072 | `bd0eba2985a16c1ca0a06b40605aef13594a1f43` | needed |
| h3000 | `h3000se_216_rom3.bin` | 131072 | `db6f46e71077e006519b369b5fc0022b67d752a9` | needed |
| h3000 | `h3000se_216_sv.bin` | 65536 | `860dc49b35640208736e5c23c718e44abad5259e` | optional |
| h3000 | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| vortex | `vortex_u5_v1.1.bin` | 65536 | `c50543fbb67fc8406072f448a7a6b601ea63aa01` | needed |
| matrix1000 | `m1000_1.11.u804` | 32768 | `85a880161586c6fcdb52089520acf7667ce48cbb` | needed |
| matrix1000 | `m1000_c2db.u803` | 65536 | `20f413653f597313766f24d4e369c6b7768b6872` | needed |
| matrix1000 | `m1000_banks01.syx` | 55012 | `c77773fdafaad1809cc4603b28cdffd1d9b5e443` | optional |
| bsrack | `v1.5.bin` | 32768 | `2c2dc3bee0fabf1e77d02cdf3e53885f2c5b913e` | needed |
| korgm1 | `rev19-ic32-880319.bin` | 65536 | `2b96e054a08bf1091310d9367e35fbcf52003a80` | needed |
| korgm1 | `rev19-ic23-880219.bin` | 65536 | `8df016ae172904eb94bc782a054bd783878c6f75` | needed |
| korgm1 | `ic36.bin` | 524288 | `964fd245e46b4adf63b9b03b0490117b6df5e272` | needed |
| korgm1 | `ic37.bin` | 524288 | `aa339c0972662d38773cdb533ceb0feb30b62eda` | needed |
| korgm1 | `ic38.bin` | 524288 | `d2ecd6e7a8fdf6b52fc083628b92233a13db8198` | needed |
| korgm1 | `ic39.bin` | 524288 | `6cbbd8421f777f3d39644474daac2b15f9636810` | needed |
| korgm1 | `ic40.bin` | 524288 | `aa5a99ac697d673cf758eae323cbaeca0bb6f243` | needed |
| korgm1 | `ic41.bin` | 524288 | `6952b5b8c2a72c3a515444f1d1841dc27fadd62a` | needed |
| korgm1 | `ic42.bin` | 524288 | `9bda08cf5bddb733f203ed2f6622f18d9635d575` | needed |
| korgm1 | `ic43.bin` | 524288 | `bf87f16fa6af1a3076c19c12901b02cbefac3fce` | needed |
| korgm1 | `ic30.bin` | 65536 | `4759e8918961f080f2607d8213a789c7a81228d0` | needed |
| korgm1 | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| korgm1 | `M1preld.syx` | 49791 | `e806bfdd9f4e6e29101414ef74a15172a32fd06c` | optional |
| proteus | `ip485_901101.ic37` | 65536 | `bcd668ac2c5ffbf43dc1c50a3bbd85a87b537845` | needed |
| proteus | `ip486_901101.ic38` | 65536 | `7e8f6474545bf24e6af318db4cd573ad05c66cbb` | needed |
| proteus | `ip402_b0msb.bin` | 524288 | `edb714212bce3a84d5b76abbff1ac4af2961a42a` | needed |
| proteus | `ip382_b0lsb.bin` | 524288 | `5eacb2208e254043676de685b545d8f17f284f5c` | needed |
| proteus | `ip403_b1msb.bin` | 524288 | `7ff5eb2c83ea45f33b9fc8983f94b8cf7cca4d4c` | needed |
| proteus | `ip383_b1lsb.bin` | 524288 | `c3abe07987703fe4a19f27de40ca10ae3cf6b706` | needed |
| proteus | `ip404_b2msb.bin` | 524288 | `a1c02c379d97faac2680507244b863fc3730d069` | needed |
| proteus | `ip384_b2lsb.bin` | 524288 | `c246851b97e13fdd057fcfe0fbe6af7016a22e07` | needed |
| proteus | `ip405_b3msb.bin` | 524288 | `66361832d6f9a160f49068e0730a80ae65b85fe3` | needed |
| proteus | `ip385_b3lsb.bin` | 524288 | `4d662ac18bc2bd8f5fdeb45124b48a62e0ac5489` | needed |
| proteus | `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | needed |
| proteus | `Proteus1XRPresets.syx` | 67840 | `c3143b3ac2fac4d82e2bba332957cba75d22cb10` | optional |
| xpander | `exp1.2-0.u8` | 8192 | `4064edc2fa0bea62684c28e8e004feb8229604fe` | needed |
| xpander | `exp1.2-1.u7` | 8192 | `233efc3da3a96777b10a4d6fe7e80864e9231f04` | needed |
| xpander | `exp1.2-2.u6` | 8192 | `798c1b28fb59819baadbf0142ecd1348e759fa70` | needed |
| xpander | `exp1.2-3.u5` | 8192 | `5897ad0cd66cf37b8e9b277654aab4eb83d1c8ab` | needed |
| xpander | `ca1.4-0.u912` | 8192 | `5ab13ccc3b75df313a447520ca54a492102b7e3b` | needed |
| xpander | `ca1.4-1.u914` | 8192 | `951bbc197a0140a93bb7621a7aedbe0f4037990c` | needed |
| xpander | `FACTORY1.SYX` | 39900 | `b8abde65cff74424438fd371eb2261c2e70ccaa8` | optional |
| virusc | `virus_c_660x368.bin` | 524288 | `4c34546889d90522a8d85300c471f18339f88f72` | needed |

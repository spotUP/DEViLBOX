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
src/engine/lemus/lemusMachines.ts            table: machines, parameters, ROMs
src/engine/lemus/LemusSynth.ts               synths and drum machines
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

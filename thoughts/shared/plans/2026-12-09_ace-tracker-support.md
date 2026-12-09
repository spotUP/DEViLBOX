---
date: 2026-12-09
topic: Ace Tracker (Atari Falcon, .am, AM01) full support
status: phase 2 RE done (route B call protocol mapped); harness build pending, owner CPU hold
ledger: thoughts/spot/todos.md row ACETRACKER-SUPPORT
---

# Ace Tracker support

## Format facts (measured on `tiny.am`, Modland `Ace Tracker/Thomas/tiny.am`, 5471 bytes)

- Big-endian, magic `AM01` at 0, then a header of 32-bit words (0x7f volumes, counts), then
  4-char chunk tags: `ASD1` (song data?), `AMP1`/`AMP2` (instrument/patch), `ASSH` (sound
  header), `ASG1` (sample group?). Tags also appear as strings inside the replay binary.
- Instruments carry names (`Electric Piano`, `Angry square!`) followed by parameter blocks and
  envelope tables (`ffff c000` runs): ACE is a **DSP56001 realtime synth tracker** (synth voices
  calculated on the Falcon DSP) plus sample instruments ("sample modules supported" since
  Replace 0.30). Samples live inside the song file; no companions.
- Modland: 57 songs under `pub/modules/Ace Tracker/` in `allmods.txt` (brief said 58; 57 counted
  by `grep -i "Ace Tracker"` on allmods.zip). Sizes 5 KB to ~400 KB.

## Replayer sources found

| Source | What | Licence | Usable? |
|---|---|---|---|
| OpenMPT, libxmp, NostalgicPlayer, UADE | no Ace Tracker loader (none lists `.am`/AM01; GitHub code search for the chunk tags: 0 hits) | - | no |
| MiniACE 1.0 (Anders Eriksson / DHS, 2005) http://files.dhs.nu/util/miace10.zip, page https://dhs.nu/miniace/ | 68k asm wrapper source + **`replace.bin`** (60 KB binary, "original ACE replay routines by Thomas Bergström of New Beat", Replace 0.30) + `replace.def` (API: function number in D0, `jsr replace+28`) + `f32.dat` (196 KB filter table) | wrapper: no licence stated; `replace.bin`: freeware binary, **no source, no redistribution licence** | binary only |
| REPLACEment 1.01a (Nokturnal) https://www.atariuptodate.de/en/6151/replacement | C wrapper over the same New Beat Replace library | freeware, no licence stated | same blob |
| ACE official site https://acesynth.atari.org (New Beat, newbeat@atari.org) | tracker + manual + songs | freeware | no source |

**Conclusion: no open-source replayer or format spec exists.** The only reference playback code is
New Beat's closed `replace.bin`, which needs a 68030 (+ optional FPU) and the Falcon DSP56001
(MiniACE calls `Dsp_Lock()` and `Locksnd()` before init; the DSP code is embedded in the blob).

## Routes (owner decides; see Decisions)

A. **Ask New Beat (Thomas Bergström) for the Replace source + permission** (Recommended first
   step, costs one e-mail). With source: port 68k parts to C via our asm68k-to-C transpiler
   (memory `asm68k-transpiler.md`), DSP56k parts by hand or run in a DSP core. Verbatim
   reference, fits "vendored source in WASM".
B. **Emulate the blob**: Musashi (`musashi-host/`, already in repo) for the 68030 side +
   a DSP56001 core (Hatari `src/falcon/dsp_core.c`, GPL-2+; or gearmulator's dsp56300, GPL-3,
   mostly 56001 compatible) + Falcon SSI/DMA sound matrix stub, render to a buffer in a
   worklet. Bit-exact to the original. Needs a redistribution OK for `replace.bin` + `f32.dat`
   (same blocker as A, weaker ask). Large: 2-4 agent sessions.
C. Reverse-engineer and write a C replayer from the disassembly. Violates "verbatim reference"
   unless done as a lock-step port against route B; only after B exists.

No route is started until the licence answer is in. UADE is not an option (Amiga only).

## Plan (route A or B, after the licence answer)

1. **Vendor** into `acetracker-wasm/` (pattern: `sawteeth-wasm/`, `monotone-wasm/`), checklist
   `reference_wasm_replayer_integration` (8 steps; file not found in memory dir 2026-12-09,
   use the nearest sibling engine as template). Build through
   `~/.claude/bin/buildq --purpose "DEViLBOX session: Ace Tracker WASM" --result <scratchpad>/acetracker.rc -- <emcmake/cmake build>`.
   Worklet resamples engine rate to context rate (bring-up checklist point 9; reference
   `public/kdm/Kdm.worklet.js`).
2. **Registry**: entry `aceTracker` in `src/lib/import/formatRegistryData.ts` (`extRegex /\.am$/i`,
   `nativeOnly`, native parser). In `detectFormatFromContent` replace the AM01 `return null`
   shortcut with `return byKey('aceTracker')`; remove the `not playable yet` throw in
   `prepareModuleImport.ts`.
3. **Parser in C++/WASM** (memory: importers are C++ in WASM): song header, order list,
   patterns, instruments (synth params + inline samples) exported as JSON to TS, which only
   builds the grid. Every count checked against the reference loader (checklist 3); grid row =
   audio time, tick base from the song's own speed fields (checklist 1); typed notes, no baked
   transpose (`docs/FORMAT_TYPED_NOTE_GRID.md`).
4. **Editability**: cell writes go to the WASM song image (byte-exact carrier like
   `docs/FORMAT_COMMAND_STREAM_GRID.md`), shared-pattern edits reach every cell (checklist 6),
   keyboard preview per instrument (checklist 5).
5. **Export**: save writes the AM01 image back; round-trip harness on all 57 Modland songs,
   every parsed field written back (checklist 4).
6. **Modland listing**: add `'Ace Tracker': 'am'` to the format map in
   `server/src/services/modlandAllmods.ts` (next to `'Digital Sonix And Chrome': 'dsc'`, line ~182)
   so the 57 songs list as playable.
7. **Tests with real songs**: fixture `public/data/songs/ace-tracker/tiny.am` (added in phase 1)
   plus one sample module and one large synth module from Modland; per-channel level test against
   the blob running under emulation (route B harness) or Hatari + MiniACE (checklist 2, 7);
   `npm run sound-check` row per song.
8. **Owner listen** on `http://localhost:5174/?quiet` before "done" (checklist 8).

## Phase 1 done (2026-12-09)

- Misroute fix: `isAceTrackerModule()` in `src/lib/import/FormatRegistry.ts`; AM01 beats the
  name rules in `detectFormatFromContent`, `isUADEExclusiveFile` returns false for AM01, and
  `prepareModuleImport` throws `Ace Tracker (Atari Falcon) modules are not playable yet`.
  Regression test in `src/lib/import/__tests__/detectFormatFromContent.test.ts` on the real
  `tiny.am`.
- Not covered: DJ paths (`DJAudioCache.ts:144`, `DJTrackLoader.ts:768`) still flag `tiny.am`
  as UADE by name; the song cannot parse, so it fails earlier, but the flag is name-only.

## Decisions for the owner

1. Licence route: e-mail New Beat for Replace source/permission (A), or emulate the binary
   blob (B), or stop at "not playable" message.
2. If B: DSP core choice: Hatari dsp_core (GPL-2+, true 56001) vs gearmulator dsp56300
   (GPL-3, already a dependency? check `third-party/`).

## Phase 2 (route B: emulate replace.bin) -- RE done 2026-12-09, harness not built

Owner chose route B. Owner CPU hold arrived mid-round ("no builds, no test runs, no emulator
runs"), so this round is read-only RE + protocol. Nothing built, nothing committed in code.

### Blob facts (MiniACE 1.0 `miace10.zip`, `src/`)

- `replace.bin` 60236 B, sha256 `b459c1015b7433fa...`; `f32.dat` 196608 B, sha256 `3d1cf89af5ee53b1...`.
  Version string inside: **Replace 0.35** (not 0.30). Re-download from
  http://files.dhs.nu/util/miace10.zip; never commit either file until the licence answer.
- **Licence: none.** Neither blob nor wrapper states a licence. Shipping `replace.bin` /
  `f32.dat` in the app is the owner's decision (route A e-mail still the clean fix).
- `replace.bin` is a **GEMDOS PRG**: header `601a`, text 0x5bc0, data 0x8f6c, bss 0, reloc
  longword = 0 (no fixups; code is fully PC-relative, loads at any address). Text starts at
  file offset 0x1c, which is why MiniACE calls `replace+28`. MiniACE reserves 54 bytes after
  the blob (`ds.b 54`); give it a zeroed tail.
- Disassemble: `dd` text out, `m68k-elf-objdump -D -b binary -m m68k:68030` (installed).
  Offsets below are text-relative (file offset - 0x1c).

### Call protocol (68k side)

Entry `text+0` (`replace+28`): function number in D0, args in A0/D1, result in D0 (1 = OK,
0 = error), all other regs preserved. Dispatch table at text+0x1a, `jsr (pc,d0.w)` base 0x12.
Host sequence (from `ace.s`), all in supervisor mode:

1. `D0=0 INITIALIZE`, `A0=f32.dat` (A0=0 means compute filter table with FPU fsin/fcos;
   passing the table avoids the FPU path). Inside: `Dsp_ExecProg` (XBIOS 109, call site
   text+0x13c, size = bytes/3, ability 0) uploads the embedded DSP56001 program, then polls
   the host port (routine text+0x2fa6, timeout 2,000,000 polls in D1) for the DSP reply
   word `0x424446` ("BDF"). Also XBIOS 104 Dsp_Lock / 105 Dsp_Unlock, GEMDOS Mxalloc/Malloc
   (trap #1 at text+0x2c9c, 0x2d5c, 0x2d92, 0x3b08, 0x3c82, 0x3cb2).
2. `D0=3 INITIALIZE_MODULE`, `A0=module image` (raw `.am` bytes in RAM).
3. `D0=11 SET_VOLUME`, `D1=0..127` (MiniACE uses 25).
4. `D0=2 START_INTERRUPT`: sound matrix + MFP setup:
   - `$FF8935=2` (25.175 MHz / 256 / 3 = **32780 Hz**; the blob's own constant 32780 at
     text+0x5524), `$FF8930=0x1119`, `$FF8932=0x9111` (DAC fed from DMA playback),
     `$FF8920=0`, `$FF8921=0x40` (16-bit stereo), `$FF8900=4`.
   - Timer A vector `$134` = handler text+0x28ec; `$FFFA19=8` (event count), `$FFFA1F=1`:
     **one interrupt per DMA frame end**; `$FF8901=3` (play + loop).
   - DMA frame = buffer at state+20, length `state[0]*4` bytes (state block = text+0x636a).
5. `D0=4 PLAY_SONG`. Stop: `D0=5`, teardown `D0=1 EXIT`.

### Per-tick protocol (timer A handler text+0x28ec, one call per DMA frame)

The DSP does all synthesis and mixing; the **68030 pulls samples over the host port** into
the DMA buffer. No SSI path is used, so the emulator needs only the DSP host interface.

1. Swap DMA frame start/end to the other half-buffer (state+24), write `$FF8903..$FF8913`.
2. Wait RXDF (`btst #0,$FFA202`), read `$FFA204` long, expect `0x4F4B21` ("OK!"),
   else set error flag (state+35, code 16).
3. Write command word (data at text+0x731c) and frame count `state[0]` to `$FFA204`.
4. Wait RXDF, then text+0x2aea: swap buffer pointers and **read `state[0]` stereo frames as
   word reads of `$FFA206`** (unrolled `move.w (a1),(a0)+`, 8 frames per pass, **no
   handshake per word**). These are the samples the DSP computed for the previous tick.
5. If command word = 0: send per-tick voice/sequencer data (text+0x19f4, 0x225a, 0x21da,
   0x19c4, 0x1cd8), wait RXDF, expect `0x534453` ("SDS", error code 19), then 0x1e50,
   0x1c68, 0x1b26, 0x1be4, 0x1a36, 0x2340 (tracker step/effects + DSP parameter upload).
6. `rte`. Sequence/tempo live in the 68k code; the DSP only renders.

### Harness design (not built; owner CPU hold)

`acetracker-wasm/` (sibling layout like `sawteeth-wasm/`), C only, native CLI first, same
sources to Emscripten later:

- **68k**: `third-party/musashi` as 68030 with FPU (`m68kfpu.c`; fsin/fcos only needed if
  A0=0). 16 MB RAM, addresses masked to 24 bits (Falcon bus; the blob mixes `$FFFFA202` and
  `$00FF8900` forms). Load PRG text+data at e.g. `$10000`, zero 54-byte tail, module and
  f32 table above it, stack at top. Call = push magic return address, set PC, run until PC
  hits the magic address.
- **Traps (HLE)**: point vectors `$84` (trap #1) and `$B8` (trap #14) at magic addresses,
  catch with Musashi's instruction hook. GEMDOS: Malloc `$48`, Mxalloc `$44` = bump
  allocator. XBIOS: 104/105 return 0; 109 Dsp_ExecProg = parse the TOS DSP binary records
  (`type(3) addr(3) count(3) words...`, type 0=P 1=X 2=Y) straight into DSP memory, reset
  DSP, PC=0. Log any other trap number and fail loudly.
- **I/O**: `$FF8900-$FF893F` latch registers (frame start/end, control); `$FFFA00-$FFFA3F`
  MFP latches; `$FFA200-$FFA207` -> `dsp_core_read_host` / `dsp_core_write_host`.
- **DSP**: Hatari `src/falcon/dsp_core.c` + `dsp_cpu.c` (GPL-2+, repo is GPL-3: compatible),
  fetched from github hatari/hatari main. Needs only a compat dir: `config.h`, `ioMem.h`,
  `log.h` (LOG_TRACE* no-op, Log_Printf), `main.h`, `debugui.h` (DebugUI no-op),
  `SDL_timer.h` (SDL_GetTicks), plus `dsp56k_disasm*` stubs. Drive with
  `dsp56k_execute_instruction()` and `dsp_core.instr_cycle`; host IRQ callback to
  `dsp_core_init`. No crossbar/SSI code needed.
- **Sync rule**: DSP runs lazily at 2x the 68k cycle count (32 MHz vs 16 MHz), advanced on
  every host-port access; on a `$FFA202` status read or a `$FFA206` data read with RXDF
  clear, run the DSP until RXDF sets (cap ~1M DSP cycles, then log a stall). This removes
  the timeout-counter races and the no-handshake word reads in step 4.
- **Render loop**: after PLAY_SONG, repeatedly raise the timer A interrupt (level 6, vector
  77 = `$134/4`, via int-ack callback), run 68k until `rte`, then copy `state[0]` frames from
  the just-filled DMA half-buffer (frame start latched in `$FF8903/05/07`) to output:
  16-bit big-endian stereo at 32780 Hz. Worklet resamples to context rate later
  (bring-up checklist point 9).
- **Proof target**: `acetracker_cli tiny.am out.raw` -> non-zero peak; then compare by ear
  with Hatari + MiniACE.
- Build line when the hold lifts:
  `~/.claude/bin/buildq --purpose "DEViLBOX session: Ace Tracker emu harness" --result <scratchpad>/ace.rc -- nice -n 19 <cc/cmake build>`.

### Open risks

- Hatari host-port model: `$FFA206` word read must return mid+low byte and pop RX on the low
  byte read; check `dsp_core_read_host` matches the blob's word-read pattern.
- Dsp_ExecProg in real TOS also sends a loader; if the DSP program expects loader leftovers
  (unlikely), HLE needs the real TOS loader.
- No reference audio yet; 1:1 check needs Hatari + MiniACE capture (checklist 2, 7).

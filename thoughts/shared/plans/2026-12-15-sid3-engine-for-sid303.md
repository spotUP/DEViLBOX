---
date: 2026-12-15
topic: SID3 as an optional playback engine for SID 303 songs
status: design (no code written)
owner decision (fixed): per-song Engine switch (SID / SID3) on the SID 303 voice panel, saved with the song; native C64 / ROM export stays on the real SID.
---

# SID3 engine for SID 303

## Summary

Compile Furnace's standalone SID3 core (`sound/sid3.c`) into the GoatTracker Ultra WASM and
feed it from the same `sidreg` shadow registers reSID gets. The GT playroutine, the song data,
the SID 303 instruments, the live knob offsets and every exporter stay exactly as they are; only
the last step (shadow registers -> sound) changes when the song's engine flag says SID3.
The flag is one byte in a new trailing block of the .sng, so it rides every existing save path.

## 1. Where SID3 is driven from: inside gtultra-wasm (chosen)

Evidence the core can be hosted directly:
- `third-party/furnace-master/src/engine/platform/sound/sid3.c:1-3` and `sound/sid3.h:8-11`:
  only `stdint/stdlib/string/stdbool/math`. No Furnace engine dependency.
- Plain C API, `sound/sid3.h:274-280`: `sid3_create`, `sid3_reset`, `sid3_write(addr, data)`,
  `sid3_clock`, `sid3_set_is_muted`, `sid3_set_clock_rate`, `sid3_free`. Output in
  `SID3.output_l/output_r`, per channel in `channel_output[]` (`sound/sid3.h:262-265`).
- Furnace's own wrapper does nothing more than that: `platform/sid3.cpp:195-197` (one
  `sid3_clock` per output sample, read `output_l`), clock 1 MHz `platform/sid3.cpp:1361-1372`.
- GT has one choke point where every register reaches the chips: `gtultra-wasm/src/gsid.cpp:395-410`
  (`sid_fillbuffer` writes `sidreg[]..sidreg4[]` then clocks reSID). The SID 303 live knobs are
  already applied into those shadow registers before that point (`gtultra-wasm/src/gplay.c:444-451`:
  cutoff map, resonance offset, live filter type). A SID3 host that reads the same shadow
  registers gets the song, the instruments and the knobs for free.
- Memory: `SID3` struct is about 2.3 MB (58 special waves x 16384 x 2 bytes + 64K-entry LUTs,
  `sound/sid3.h:254-257`); gtultra-wasm has `INITIAL_MEMORY=64 MB` (`gtultra-wasm/CMakeLists.txt:~103`). Fits.
- Voice count: SID3 has 6 normal channels + 1 wave channel (`sound/sid3.h:13`, `chan[SID3_NUM_CHANNELS-1]`
  at :259). DEViLBOX GT runs 1..2 SIDs (`GTUltraBridge.cpp` `gt_set_sid_count` clamps to 2) = at most
  6 voices = one SID3 instance. Chip s voice v -> SID3 channel s*3+v. Wave channel unused.

Rejected: driving SID3 through the Furnace dispatch WASM (`furnace-wasm/common/FurnaceDispatchWrapper.cpp:122,934,2826`).
That needs the GT playroutine's notes, table steps and portamento re-expressed as Furnace
`DivCommand`s and SID3 instruments, a second worklet kept in sync with GT's, and Furnace's own
pitch/macro engine on top of GT's. Two playback paths for one song, a TypeScript bridge doing
player work, and the SID 303 knob path (gplay.c) would not reach it. Breaks "one path per engine"
and "playback is vendored C in WASM".

Name clash to avoid: `gsid.cpp` already has globals `SID *sid3` (third reSID chip) and SID3's
header declares unprefixed `enum Flags / Registers / Waveforms`. Keep `sid3.c` its own C
translation unit and include `sid3.h` only in one new host file (`gtultra-wasm/src/sid3host.c`)
that exposes 4 functions to gsid.cpp; never include it next to GT headers.

## 2. Register and feature mapping (translator in sid3host.c)

Done once per `sid_fillbuffer` write pass, from the shadow registers, in the same write order
GT uses (so gate timing and hard restart order stay as GT's).

| SID (per chip, shadow) | SID3 (channel s*3+v unless noted) |
|---|---|
| $D400/01 freq (16 bit, Hz = F x clockC64 / 2^24) | FREQ_HIGH/MID/LOW 24 bit: F3 = Hz x 2^30 / sid3Clock (`platform/sid3.cpp:30`) |
| $D402/03 pulse width 12 bit | PW_HIGH/LOW 16 bit = PW << 4 |
| $D404 ctrl: wave nibble (tri/saw/pulse/noise = 0x10/20/40/80) | WAVEFORM = (ctrl >> 4) & 0x0f (same bit order, `sound/sid3.h:52-58`); MIXMODE = SID3_MIX_8580 for combined waves |
| $D404 gate / sync / ring / test | FLAGS: GATE / HARD_SYNC / RING_MOD / PHASE_RESET; SYNC_SRC and RING_MOD_SRC = previous voice on the same chip (v-1 mod 3) |
| $D405/06 ADSR nibbles | ADSR_A/D/S/SR/R 8 bit through a 16-entry rate table per stage, measured once against reSID (Phase 1 test); ADSR_VOL = $D418 volume x 17 |
| $D415/16 FC (GT writes hi byte only, low = 0) | filter 0 CUTOFF 16 bit = Hz x 5, Hz from the chip-model curve `gtCutHz[]` (`GTUltraBridge.cpp:1181-1201`). SID3 cutoff is linear: f = cutoff x 0.2 Hz (5 units per Hz; the filter clocks every 2nd cycle, w0 = 2pi x cutoff / (clock/2) / 5), clock independent (`sound/sid3.c:2502`; corrected 2026-12-15, verified by agent a9ab1443) |
| $D417 res nibble | filter 0 RESONANCE 8 bit; see resonance below |
| $D417 route bits (filt1/2/3) | per routed voice: filter 0 MODE = ENABLE \| CHANNEL_INPUT \| OUTPUT \| LP/BP/HP; unrouted voice: no filter enabled = dry (`sound/sid3.c:3124-3131`) |
| $D418 mode bits LP/BP/HP (0x10/20/40) | filter 0 MODE bits LP=1 BP=4 HP=2 (`sound/sid3.h:71-79`) |
| $D418 3OFF | channel 2 of that chip muted only when not routed (same rule as the chip) |
| stereo (chip 0 left, chip 1 right) | PAN_LEFT/PAN_RIGHT per channel |

SID 303 controls:
- **Cutoff knob**: Phase 1 reuses the existing per-chip map unchanged (gplay.c:448 already writes the
  shifted register; translator converts that register to Hz). Phase 3 drops the 256-step quantisation
  for SID3: Hz = gtCutHz[songReg] x 2^(knob/100), straight into the 16-bit cutoff (no 6581 kink, no steps,
  the 314 Hz floor rule kept).
- **Resonance**: SID3 1/Q = 1/(0.707 + 4 x res/255) (`sound/sid3.c:2508`), so Q runs 0.707..4.7. Map the
  song's nibble 0..15 to res 0..64 (Q 0.707..1.71, about the 8580's range), so songs sound as authored.
  The knob's squelch zone (70-90 %) then raises res 64..255 on the low pass itself (a real resonant peak
  instead of the LP+BP mode trick); the scream zone (90 %+) adds the filter's DISTORTION register (tanh
  drive, `sound/sid3.h:109`, `sound/sid3.c` distortion_multiplier) at full Q. The LP+BP / BP-only mode
  trick stays the SID engine's behaviour only.
- **Env Mod / Decay / Accent / Slide / Soft Attack / Accent Decay**: compiled into GT instrument tables
  (`src/lib/gtultra/sid303.ts` compileSid303) and played by gplay.c into the shadow registers. Unchanged;
  the translator carries them. Slide = GT portamento on the frequency registers, carried by the freq row.
- **Waveform switch (Saw/Pulse)**: wave table bytes, carried by the WAVEFORM row.
- **Pulse width**: pulse table, carried by the PW row (4 more bits of resolution, unused at first).
- **Tone (tuning cents, ledger SID303-TONE)**: implement once in gplay.c at the frequency write as a
  per-chip cents offset on the 16-bit SID frequency (about 1.5 cents per step at C-2), so both engines
  get it from one place; SID3 inherits it through the freq row. No SID3-only code.

What gets better with SID3:
- Each SID 303 voice has its own filter: a SID 303 bass and a filtered lead or drum on the same chip no
  longer share one cutoff sweep (`sid303.ts:9` "one filter per chip" limit). Phase 1 copies the chip's
  filter to every routed voice (same sound as SID); Phase 4 (owner decision D3) makes it per voice.
- Resonance up to Q 4.7 with a clean peak, plus a drive stage: the squelch and scream the owner could not
  get out of the SID (ledger SID303-KNOB-AUDIT) become plain register values.
- Linear 16-bit cutoff: smooth knob sweeps, no 8-bit steps, no 6581 jump at 0x7f/0x80.
- 24-bit frequency: Tone and slides without stepping.
- Not carried on purpose: reSID's ADSR delay bug and combined-waveform quirks. GT hard restart timing
  is kept by the write order, but sounds relying on the ADSR bug will differ. Phase 1 check names them.

## 3. Song format and state

- The flag is a new trailing block in the .sng, after 0x9b: `0x9c, engine` (0 = SID, 1 = SID3).
  Save: `gtultra-wasm/src/gsong.c:342-344` (append after the 0x9b byte, only when engine != 0 so SID
  songs stay byte-identical). Load: the ID loop at `gsong.c:552-584` (one more `if (ID == 0x9c)`).
  Desktop GoatTracker / older DEViLBOX builds stop at the unknown ID and play on SID: harmless.
- Not `editorInfo.sidmodel = 2`: tempting (greloc.c:2178 would export it as 8580) but the translator
  needs the real chip model to read the song's cutoff curve, and the 6581/8580 toolbar choice would be lost.
- One load/save path: `.sng` download (`nativeExportRouter.ts:415-423` -> `engineSng`), project save /
  autosave / revisions (`goatTrackerData` in `src/engine/formatFileDataFields.ts:32`, base64 in
  `src/lib/export/exporters.ts:232`) all carry the .sng bytes, so the flag travels with them.
- localStorage schema: no new key, no version bump, no migration; the byte is inside the existing
  `goatTrackerData` blob and old blobs simply lack it (= SID).
- Unverified, check in Phase 3: whether project save refreshes `goatTrackerData` from the engine
  (`engineSng`) or keeps the bytes loaded at open (`useFormatStore.ts:1515` is the only writer found).
  If it keeps the loaded bytes, every GT edit has the same gap; fix that one path, not a flag-only side channel.
- Store: `useGTUltraStore` gets `engine: 'sid' | 'sid3'` next to `sidModel` (`useGTUltraStore.ts:117,405`),
  set from the WASM after load (`gt_get_engine`) and written through `gt_set_engine` (same shape as
  `setSidModel` -> `GTUltraEngine.setSidModel` -> worklet `setSidModel`, `GTUltraEngine.ts:342`).

## 4. Export

- Native C64 export (.sid, .prg, packed .sng, ROM/PRG via `src/lib/export/c64/c64Export.ts`) builds from
  the song data through greloc.c and the 6502 player: SID3 never enters it, and the flag byte is not read
  there. Nothing to change in the exporters; the real SID is what they always target.
- `editorInfo.sidmodel` keeps its 6581/8580 meaning, so the .sid header model bits (`greloc.c:2178-2191`)
  stay correct.
- ASID hardware out (`GTUltraBridge.cpp:658`) sends the shadow registers: it plays the real SID version.
- UI when SID3 is selected:
  - Voice panel Engine switch, under it one line: "SID3 plays here only. Exports, ASID and real hardware
    play the SID version." (full words, `text-[10px] text-text-muted`).
  - C64 exports add one warning through the existing `warnings` arrays (`exportC64Prg`,
    `exportC64PrgFromGoatTracker`, the goatTracker native route): "This song plays on SID3 in DEViLBOX.
    The exported file plays on a real SID: per-voice filters, extended resonance and drive are not in it."
  - The .sng export keeps the 0x9c byte (reopens in SID3 here).

## 5. Phases

Build form for every WASM phase (no build run by this design agent):

```
~/.claude/bin/buildq --purpose "DEViLBOX session: sid3 engine" --result /private/tmp/claude-501/s/530334445417/scratchpad/sid3-build.rc -- nice -n 19 emmake make -C gtultra-wasm/build -j3
```

Before Phase 1: the uncommitted resonance fix in `GTUltraBridge.cpp` / `sid303KnobAdapter.ts`
(ledger SID303-RES-CUT) must be committed; Phase 1 touches gsid.cpp/CMakeLists.txt, Phase 2/3 touch
the bridge.

**Phase 1 - SID3 core in gtultra-wasm, engine switch in WASM only**
- `gtultra-wasm/CMakeLists.txt`: add `third-party/furnace-master/src/engine/platform/sound/sid3.c` and
  new `gtultra-wasm/src/sid3host.c` (C TUs); include dir for sid3.h.
- `gtultra-wasm/src/sid3host.c/.h` (new, about 200 lines): create/free, `sid3host_set_clock(sampleRate)`,
  `sid3host_write_chip(chip, reg, value)` (the section 2 table, model curve passed in as `const float*`),
  `sid3host_render(short *l, short *r, int samples)`. Clock = sampleRate x 20 (960 kHz at 48 kHz),
  average the 20 ticks per output sample (decision D4).
- `gtultra-wasm/src/gsid.cpp`: `sid_engine` global; in `sid_fillbuffer` when 1, route the same write loop
  to sid3host and render instead of reSID; `sid_set_voice_taps` fed from `channel_output[]`.
- `gtultra-wasm/src/GTUltraBridge.cpp`: `gt_set_engine(int)` / `gt_get_engine()` (KEEPALIVE).
- Test: native C harness (host cc, not emcc) under `gtultra-wasm/test/` that writes a gate-on saw note
  plus filter through sid3host and checks pitch (zero crossings) and that the filtered level drops with
  cutoff; ADSR rate table measured here against reSID and committed as a constant.
- Build: the buildq line above. Browser: MCP `load_file` the acid test song, `evaluate_script` gt_set_engine(1),
  `get_audio_level` > 0, `get_audio_worklet_profile` for CPU (decision D4), then `stop`.

**Phase 2 - Song flag and store**
- `gtultra-wasm/src/gsong.c`: 0x9c save/load (section 3); `songinit`/load sets `sid_engine`.
- `src/engine/gtultra/GTUltraEngine.ts` + its worklet: `setEngine(engine)` message, engine read back after load.
- `src/stores/useGTUltraStore.ts`: `engine` field + `setEngine` (same shape as `setSidModel`).
- Test: vitest round trip (.sng with 0x9c loads as SID3, saved SID song stays byte-identical).
- Build: buildq line above; then `npm run type-check`.

**Phase 3 - Panel switch, SID3 knob ranges, export warning**
- `src/components/gtultra/Sid303VoicePanel.tsx`: Engine switch (`Toggle` or two-option `CustomSelect`,
  labels "SID" / "SID3") + the one-line note; reads/writes `useGTUltraStore.engine`.
- `gtultra-wasm/src/GTUltraBridge.cpp` + `gplay.c`: under SID3, `gt_set_live_filter_offset` passes the
  continuous Hz shift and resonance 0..255 + drive to sid3host instead of the mode trick (section 2).
- `src/lib/gtultra/sid303KnobAdapter.ts`: resonance zones per engine (one function, engine argument).
- `src/lib/export/c64/c64Export.ts` and the goatTracker route in `nativeExportRouter.ts`: SID3 warning.
- Verify the project-save gap from section 3 (toggle, autosave, reload, engine restored).
- Build: buildq line above; `npm run type-check`; vitest for the adapter only (`nice -n 19 npx vitest run
  src/lib/gtultra/__tests__/sid303LiveFilter.test.ts --maxWorkers=2`).

**Phase 4 - Per-voice filters (only if D3 = yes)**
- `sid303.ts` set-to-voice mapping (a set already knows its voice: `getSid303().voice`), voice panel
  addresses voice instead of chip, `gt_set_live_filter_offset` gets a voice argument under SID3.
  Song filter tables stay per chip (GT data); the per-voice part is the live knob offset only.
- Build: buildq line above; `npm run type-check`.

Owner test after Phase 3, LOCAL `http://localhost:5174` (reload tab): open
`goat-tracker-ultra/test/sid303-acid-test.sng`, SID 303 voice panel, Engine = SID3, play, sweep Cutoff
and Resonance to the top. PASS = same groove, resonant peak and drive at the top without the audio
cutting out; switch back to SID = old sound; save, reload, engine still SID3.

## 6. Open decisions for the owner

- **D1 Default engine for new SID 303 songs.** Recommended: SID (export plays what you hear). Trade-off:
  SID3 by default sounds better but every new song exports different from what was heard.
- **D2 Resonance mapping under SID3.** Recommended: song nibbles keep the 8580 range (Q up to 1.7),
  only the knob's top 30 % reaches Q 4.7 and drive. Trade-off: songs sound as authored; the extra range
  is a live performance thing. Alternative (nibble 15 = Q 4.7) makes recorded songs louder and harsher
  on SID3 than on SID.
- **D3 Per-voice filter knobs (Phase 4).** Recommended: yes, live offsets per voice, song filter stays
  per chip. Trade-off: the panel becomes per voice (more knobs to reach) and recorded knob moves still
  land in the chip's filter table, so a recorded per-voice move sounds the same on all routed voices.
- **D4 SID3 clock rate.** Recommended: sampleRate x 20 (about 1 MHz, Furnace's default) if the worklet
  profile stays under budget, else x 5 (Furnace's "quarter clock"). Trade-off: CPU against aliasing of
  noise and pulse edges.
- **D5 Scream zone sound under SID3.** Recommended: full Q + DISTORTION drive. Alternative: keep the
  band-pass-only mode like SID. Trade-off: drive is closer to a 303 "scream" but adds level, so the
  output volume register must compensate.

## Owner decisions (2026-12-15)

- D1 Default engine for new songs: SID. SID3 is opt-in per song.
- D2 Resonance: song values keep the 8580 range; only the knob's top 30% reaches the high SID3 peak and drive.
- D3 Per-voice filter knobs: yes, as phase 4.
- D4 SID3 clock: sample rate x 20; drop to x 5 only if measured CPU is too high.
- D5 Scream zone on SID3: full peak plus drive.

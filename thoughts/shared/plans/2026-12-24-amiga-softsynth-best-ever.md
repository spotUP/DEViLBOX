---
date: 2026-12-24
topic: The best softsynth ever made for the Amiga - what that means, what is taken, what is free, and the order of work
tags: [amiga-hybrid, softsynth, paula, 68060, plan, vision]
status: draft
---

# The best softsynth ever made for the Amiga

Ledger row: AMIGA-HYBRID-BEST-EVER in `thoughts/spot/todos.md`.
Builds on: `thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md` (the .hyb engine, called "the old plan" below).
Every number in this file is marked **measured**, **calculated** or **estimated**. Nothing here has run on a real A1200. A calculated figure is not a result.

## For the musician (read this part on the phone)

Every Amiga tune you know is a tape recorder with four heads. Even the famous "synth" trackers work that way: AHX draws 31 fixed pictures of a filter before the song starts and flips between them; Cinter, AmigaKlang and PreTracker build their sounds while the screen says "please wait" and then play them back as samples. The filter you hear was finished before the first note. You cannot grab it.

What we build is an instrument that is awake while it plays.

- **A filter you can open with your hand.** Slow, long, resonant sweeps with no steps in them, from a rumble up to air. Today even our own engine moves the filter in small stairs; the plan removes the stairs.
- **An acid line that bites.** Slides, accents that climb, a squeal at the top, changing every bar because the machine computes every sample as it goes.
- **A choir.** Seven detuned saws per note, a vowel filter that goes from "ah" to "oo" while the chord holds. Nobody has heard an Amiga do that live, because nobody gave it the voices.
- **Waves that move.** A sound that starts glassy and ends hollow in one held note, the grandchild of the AHX idea, but with a live filter behind it.
- **A mix that breathes.** The pad ducks under the kick, the reverb tail hangs in stereo, a compressor glues it. Fourteen-bit sound through the same two phono plugs.
- **And it fits on nothing.** A four minute song is a few tens of kilobytes. The newest hi-fi Amiga demo we found needs about 56 megabytes for its sound.

You write the song in DEViLBOX in the browser. What you hear there is not a preview "close to" the Amiga. It is the same 68000 code, byte for byte.

Why has nobody heard this on an Amiga? Three reasons, as far as the survey below can tell. The machines that can do it (a 68060) arrived after the scene had settled on samples. The two realtime 060 synths we found stopped as betas with one voice and no way to write a song. And nobody had an editor that plays the real engine, so nobody could compose for one.

The honest limit: the stock sound chip is still an 8-bit chip with a volume trick. We will not beat a sound card. We aim to be the best thing that ever came out of those two plugs from a synth that thinks while it plays.

## 1. Has nobody done this? The survey

Each line says how it was checked: **read** (page or file read by the planning agent), **summary** (search result summary only, page not read), **repo** (file in this project or the demo system).

### Taken (do not claim these)

| What | Who | Checked | Note |
|---|---|---|---|
| 14-bit output from two channels at volume 64 and 1 | AHI Paula driver (Blom, Buchner, Richter), CyberSound | summary (aminet.net/package/driver/audio/AHI-Paula) | Standard since the 1990s |
| 14-bit with a correction table per machine | CyberSound 14bit.Doc: "every Amiga has got a different characteristics in its D/A converters"; calibration by ear takes about 20 minutes; AHI 4.33 (2018) added stereo calibration | summary | A table fits ONE machine. This matters for section 7, decision 5 |
| Rates above 28.6 kHz by changing the screen mode | MaxReplayTest readme | read (se.aminet.net/driver/audio/MaxReplayTest.readme) | Channel 3: PAL 28603 Hz (period 124), DblPAL 47291 Hz (period 75), Productivity/Euro72 49956 Hz (period 71). Author measured "at least 44100 Hz" on an A1200 in those modes |
| 70937.9 Hz, 14-bit, true stereo | RETREAM, "Hertz Overload", 2024 | read (retream.itch.io/hertz-overload); mechanism only from a summary: the author says the processor feeds Paula directly | About 56 MB of storage. Streamed audio, not a synth (inferred from the size, not stated). This is the best output rate figure we found |
| Sample mixing with echo, chorus, many channels | Symphonie Pro, OctaMED SoundStudio, DigiBooster Pro | summary | All sample based |
| Synths that compute their sounds before the song | AHX/Hively, Cinter, AmigaKlang, PreTracker, FMC | repo for AHX (`wasm/pc-trackers/hively-wasm/common/hvl_replay.c`, `hvl_GenFilterWaves`: 31 filter positions over 45 waves, 8-bit); repo for Cinter (demo system `amiga/synth/cinter/Cinter4.S`); summary for the others | The owner's AHX question: yes, this is the known way, and it is why those filters sound stepped and cannot follow a hand |
| A realtime 303-style voice on a 68060 | Kocmutron3 beta (biotek, 2001) | read (Aminet readme) | One bassline voice, needs AHI, fixed rate about 132 kHz, beta with no pattern load or save, no effects |
| A realtime 4-channel acid toy on a 68060 | RSSS V0.1 preview | read (Aminet readme) | Hardcoded melody, "quite square-wave-ish", no editor |
| Paula's attach modes (one channel modulates another) | Arnaud Carre, "ym fast emu", 2026-05-15 | read (arnaud-carre.github.io/2026-05-15-ym-fast-emu/) | Three squares plus one modulator, "0% of the CPU", tested in WinUAE only |
| Volume register tricks for more dynamic range | paula-hdr (0xABADCAFE); Linus Akesson's Paulimba | read (github.com/0xABADCAFE/paula-hdr; linusakesson.net/music/paulimba) | paula-hdr: real hardware "still very much todo". Paulimba: sample based, period 128 chosen to avoid a volume-counter artefact |
| Realtime synthesis on the device in our own demo system | nobody | repo (demo system `thoughts/shared/research/2026-12-05-devilbox-softsynth-integration-facts.md`): "No per-frame realtime synth voice exists on the device" | Today the demo system plays rendered 8-bit mono |

### Not found (searches, not proof of absence)

No finished Amiga program was found that has all of these together:

1. several realtime voices computed per sample with non-linear filters and band-limited oscillators,
2. send effects (delay, reverb, chorus) computed live,
3. 14-bit output,
4. a song editor, and one whose sound is the device code itself,
5. use inside a 68k demo next to graphics.

Kocmutron3 has part of 1 for one voice. Symphonie has 2, 3 and 4 for samples. Nobody found has 1 with 2, or anything of 4's second half.

**Not searched:** Pouet and Demozoo directly, the English Amiga Board archive, Amiga music disks after 2015, AHI-based softsynths for PowerPC or emulated 68k (out of scope: not Paula). A 68060 demo with a realtime synth soundtrack may exist. The claim to make in public is therefore "we found none", not "there is none".

### The honest answer to "nobody has pushed Paula to its limits"

Half right. The **output** side is well explored: 14-bit, calibration, high rates and volume tricks are all taken, some since 1995. What is unexplored is the **thinking** side: what a 68060 can compute per sample for Paula in real time. There we found two betas from around 2001 and nothing since. The free ground is the instrument, not the converter.

## 2. What "best ever" means, in numbers

| # | Measure | Today | Target | Best rival |
|---|---|---|---|---|
| 1 | Realtime filtered synth voices at 28604 Hz, 14-bit, on the 68060/50 | 33 **calculated** (21 with the old plan's 1.5 safety factor); 0 measured on a real 68060 | 16 voices with four sends and the new features, 0 overruns in 10 minutes, **measured** on the real A1200 | Kocmutron3: 1 voice (read). RSSS: 4 channels, one a sample (read) |
| 2 | Cutoff step size during a sweep | **Measured** in the browser core before step 1: up to 151 cents in a slow envelope sweep from 373 to 196 Hz (11 different values in 145 points), up to 50 cents from 3290 to 1772 Hz, up to 319 cents in the acid voice. After step 1: every slice has its own value, under 1 cent per slice in the same filter sweeps, 28 cents in five slices in the acid voice, and each slice is four parts. Turning the knob by hand still moves in bytes of 37.5 cents (about 108 above 2.9 kHz), glided over one slice | At most 7 cents at 20 Hz, at most 2 cents above 80 Hz (**calculated** as reachable with a 16-bit fraction); to be **measured** in the browser core | AHX: 31 positions in total (repo). Others unknown |
| 3 | Highest cutoff of the voice filter | **Measured** resonance peak at byte 255: 5517 Hz before step 1 (4767 Hz calculated without damping), 12090 Hz after | At least 12 kHz, **measured** | unknown |
| 4 | Acid accent loudness against DB303 | 2 to 5 dB less, **measured** in DEViLBOX (ledger row AMIGA-HYBRID-OFF-KEY) | Within 1 dB, and the owner says "that is a 303" | Kocmutron3: unknown, cannot be run here |
| 5 | Tuning | Lead within 3 cents, samples within 1, acid within 0.2, **measured** (same row) | Within 2 cents for every voice kind from C-1 to C-7, measured | unknown |
| 6 | Same bytes in the editor and on the machine | 17 of 17 rig cases, 250 blocks each, 0 different, **measured** on an emulated A1200 (`test-data/amiga-hybrid-disk.json`). Real 68060: not measured | Every new feature gets a rig case; same on the real A1200 | No rival has such an editor (not found) |
| 7 | Processor share of the showcase song at its loudest moment | not written yet. The fullest moment sketched in section 6 is 72 to 80 % **calculated** at 28604 Hz, which is too much | At most 60 % **measured** on the real A1200, the rest for graphics | unknown |
| 8 | Distortion and noise of the output on the real machine | unknown, never measured | Not worse than AHI's calibrated 14-bit on the same A1200, same cable, same recorder, **measured** | AHI: number unknown, to be measured in the same session |
| 9 | Song size | 13 KB and 33 KB for the four existing songs, **measured** (`public/data/songs/amiga-hybrid/`) | Showcase song under 64 KB including samples | Hertz Overload about 56 MB (read) |
| 10 | Controls reachable in DEViLBOX | 117 of 117 **measured** (`thoughts/shared/research/amiga-hybrid-parameter-audit-2026-12-24.md`) | Stays N of N after each step; a step is not done with a missing row | not applicable |

Measure 8 has no honest target number yet, because nobody has measured this A1200. Step 3 produces the number.

## 3. Finding the leap: candidates, with the arithmetic

Budget (old plan, section 11, all **calculated**): 1748 cycles per sample at 28604 Hz, 2269 at 22030 Hz. Rules used: 1 cycle per simple instruction, 2 per multiply, 7 per mispredicted branch. Today's voice costs from `amiga-hybrid/cost-table.json`: one oscillator 15, second oscillator +8, filter +19 (high pass +25), acid voice 46, output stage about 71, all four effects 156.5.

### Accepted

| Candidate | Cost per sample | Why it is worth it |
|---|---|---|
| Cutoff with a fraction: interpolate between two table entries once per slice | done in step 1, inside the control cost in the row below, **calculated** | Removes the 37.5 cent stairs. Control code only |
| 16-bit fraction in the filter coefficient | done in step 1: the control work of a filtered voice goes from 9 to about 18 with fraction, coefficients and four runs, **calculated** | Removes the octave-sized stairs in the bass |
| Coefficient ramp inside the slice | done in step 1 as four runs of 8 samples per slice, without a register; about 6 of the 18 above, **calculated** | Removes the 900 Hz "zipper" buzz on fast sweeps |
| A filter form with no ceiling (zero-delay state-variable form: 4 multiplies, about 14 other instructions) | done in step 1: 19 against 18 for low and band pass, 25 for high pass, **calculated** | Opens to 12 kHz and above; resonance stays in tune when open. Step 1 confirmed the ceiling (5.5 kHz measured with damping) |
| Acid ladder computed twice per sample | 45 becomes about 82 (ladder part about 33, run twice, plus about 4 to fold down), **calculated** | Less grit at the top, accents can be driven as hard as DB303. Two acid voices = 164 cycles = 9.4 % |
| Unison: up to 7 detuned oscillators in one voice, stereo spread | 15 + 6 x 8 = 63 with today's oscillator cost; about 45 if the loop is unrolled tightly, **calculated** | The supersaw and the choir. One four-note chord = 180 to 252 cycles before filters |
| Vowel filter: three resonators side by side | about 30 (each 2 multiplies and 4 adds, plus the sum), **calculated** | A pad that sings vowels; works behind any oscillator |
| Phase modulation: oscillator 2 bends the phase of oscillator 1 | +3 to +4, **calculated** | Bells, electric piano, metallic bass at almost no cost |
| Morphing wavetable oscillator: read two frames, crossfade | +6 to +8 over a plain oscillator, **calculated** | The AHX idea made continuous |
| Wavetables built at load from harmonic lists | load time only: 64 frames x 8 octave copies x 256 samples x 32 harmonics = 4.2 million multiply-adds, about 21 million cycles, about 0.4 s per wavetable on the 68060, **calculated** | A wavetable costs about 2 KB in the song instead of 64 KB or more |
| Freeze at load (voice kind 3, reserved and silent today): the core renders a patch into memory, then plays it as a sample | load time: 1 s of a 60-cycle voice = 1.7 million cycles = about 0.034 s, **calculated**. Playing: 12 to 22 cycles | The same trick as Cinter, but with our own voices, and the musician chooses per instrument: alive or frozen. Also the way down to slower machines later |
| Sidechain ducking, computed per slice | about 1, **calculated** | The pumping pad |
| Bus compressor: gain found per slice, applied per sample | about 6, **calculated** | Glue, and more loudness inside 14 bits |
| Stereo width control | 4 to 6, **calculated** | Amiga stereo is hard left and right; the owner plays near-mono at gigs (memory note) and needs one knob for it |
| Reverb: keep half rate, add moving delay lines and a pre-delay | 57.5 becomes about 75, **estimated** | Removes the metallic ring of fixed lines |

### Rejected, with reasons

- **AHX-style filtered waves computed in advance, as the main filter.** This is the owner's question, so plainly: it saves about 18 cycles per voice, and we have room for 33 live filtered voices (calculated). It would bring back exactly the steps we are removing: 31 positions, no resonance that follows the note, no drive after the filter. Its good part survives twice: as the morphing wavetable oscillator, and as freeze at load.
- **Floating point.** The browser runs the core in a 68k emulator and must give the same bytes as a real 68060. Rounding in an emulated floating point unit against a real one is a risk we cannot test without the machine, and conversions cost cycles. The old plan's decision "integers only" stands.
- **Paula's attach modes in 14-bit mode.** All four channels are in use. A modulated voice would cost a whole channel.
- **Noise shaping.** At 28.6 kHz there is almost no room above the audible band to push noise into, and the converter's own errors are larger than what shaping removes (estimated). Reopen only if step 3 measures otherwise.
- **A full-rate plate reverb.** 150 to 200 cycles (estimated), three times the current reverb, for tails that the half-rate version (7 kHz wide) already carries.
- **A separate four-operator FM voice.** 32 to 36 cycles is affordable, but the owner already said "no FM", it needs its own editor page of 30 or more controls, and phase modulation inside the existing voice gives the useful sounds for 3 cycles.
- **A plucked-string voice.** Cheap (12 to 18 cycles, estimated) and pleasant, but not what makes someone look up. Second wave, after the five headlines.
- **Supporting a 68030 now.** The owner fixed the target. Freeze at load is the later road down.
- **Volume-register auto-gain per block** (the paula-hdr idea) in four-channel mode. Click risk at every block edge, untested on real hardware even by its author.

### One open question the arithmetic cannot settle: period 124 or 128

Paula's volume is a counter that wraps every 64 colour clocks. The low half of the 14-bit signal plays at volume 1, so it is on for one clock in 64. At period 124 some samples get one pulse and some two. Akesson's page says the artefact vanishes at period 128 (27710 Hz), citing a text by Henryk Richter that was not found.

A crude offline model was run (signal against everything else between 20 Hz and 13 kHz, 997 Hz sine at a tenth of full level; **calculated, model only, not hardware**):

| Period | Rate | Result over 8 counter phases |
|---|---|---|
| 124 | 28604 Hz | 43.4 to 43.8 dB, phase does not matter |
| 128 | 27710 Hz | 40.1 to 58.2 dB, depends on the phase |
| 161 | 22030 Hz | 44.9 dB, phase does not matter |
| 160 | 22168 Hz | 42.6 to 46.3 dB |

Reading: period 128 can be about 15 dB cleaner or about 3 dB worse, depending on where the sample start falls against the counter. Whether a program can choose that phase is **unknown**. The model has no output filter and no converter errors in it. So: no promise. Step 3 measures both on the real machine.

## 4. The five headline features

### 1. Liquid filters, and an acid voice that screams

- **Hear:** an 8-second resonant sweep from 30 Hz to 12 kHz with no stairs and no buzz; an acid line whose accents jump out like DB303's.
- **New because:** every Amiga synth found either fixes the filter before playback (AHX: 31 positions) or is a one-voice beta.
- **Cost:** about +10 cycles per filtered voice (+1 in the loop, about +9 in the control work), high pass +16; the acid voice goes from 45 to about 82 (calculated).
- **Risk:** the loops have no spare registers; old songs sound different at low cutoff.
- **Proof:** measures 2, 3 and 4 in section 2; a sweep recorded from the core shows no sidebands at 900 Hz above -70 dB; owner listening test against DB303 with the same pattern.
- **Controls:** none new for the smooth filter (it is a repair). Acid: `Oversampling` (toggle). `Accent Drive` was built and removed on 2026-12-25 with the older acid filter. Existing 117 rows stay.

### 2. Living waves

- **Hear:** one held note that changes character from glass to hollow to buzz; frozen pads that cost almost nothing.
- **New because:** AHX and PreTracker step between prepared waves; nobody found crossfades them per sample with a live filter behind.
- **Cost:** +6 to +8 cycles per voice; 0.4 s of load time per wavetable; freeze at load 0.034 s per second of a 60-cycle voice (all calculated).
- **Risk:** memory (a wavetable is about 64 KB in fast RAM, calculated: 64 frames x 256 words x about 2 for the octave copies); frozen voices want 16-bit storage, which decision Q10 of the old plan forbids for samples.
- **Proof:** rig case byte-exact; a frozen patch matches the live patch sample for sample for its first note; load time measured on the A1200.
- **Controls:** `Wavetable` (select), `Position`, `Position Envelope Amount`, `Position Low Frequency Oscillator Amount`, `Phase Modulation Amount`, `Freeze` (toggle), `Freeze Length`. Wavetable editor: harmonic bars per frame, drawn like the existing sample view.

### 3. A choir in the machine

- **Hear:** a four-note chord of seven saws each, spread across the stereo field, through a filter that glides from "ah" to "ee" to "oo".
- **New because:** it needs 28 oscillators and 12 resonators at once in real time. No Amiga synth found has the voices.
- **Cost:** 45 to 63 cycles per unison voice plus about 30 for the vowel filter: a four-note chord is 300 to 372 cycles, 17 to 21 % of a sample at 28604 Hz (calculated).
- **Risk:** this is the most expensive feature; three fixed vowels may sound like a toy until the glide and bandwidths are tuned by ear. The demo system has a host-side formant synth (`tools/vocalstab.py`) whose formant tables can be reused; no singing of words is promised.
- **Proof:** cost table matches the calculation within 10 %; formant peaks measured within 3 % of the table for five vowels; owner hears a chord and names the vowels.
- **Controls:** `Unison Voices` (1 to 7), `Unison Detune`, `Unison Spread`, `Vowel` (ah, eh, ee, oh, oo, continuous), `Vowel Amount`, `Vowel Envelope Amount`, `Vowel Low Frequency Oscillator Amount`.

### 4. A mix that breathes

- **Hear:** the pad ducks under the kick, the whole mix is louder and denser, reverb tails shimmer, and one knob folds the stereo for a big sound system.
- **New because:** Symphonie and OctaMED had echo; no Amiga player found has sidechain or bus compression computed live.
- **Cost:** about 1 + 6 + 5 + 18 = about 30 cycles per sample in total, not per voice (calculated and estimated).
- **Risk:** low. A compressor before the 14-bit split must be checked against the soft limit already there.
- **Proof:** duck depth and release measured against the settings within 0.5 dB; byte-exact rig cases; owner hears the pump.
- **Controls:** `Duck Source` (channel), `Duck Amount`, `Duck Release`, `Compressor Threshold`, `Compressor Ratio`, `Compressor Attack`, `Compressor Release`, `Compressor Makeup`, `Stereo Width`, `Reverb Motion`, `Reverb Pre-Delay`.

### 5. Output that is honest to Paula

- **Hear:** less hiss under quiet passages on the real machine. This is the only headline that cannot be heard in the browser.
- **New because:** it is not new. AHI did calibration in the 1990s. What is ours: a table measured with instruments instead of by ear, the 124-against-128 question settled by measurement, and the result published.
- **Cost:** the table path is already in the core (35 against 37 cycles). Work is measurement.
- **Risk:** a table measured on one A1200 may be wrong for another (CyberSound says every machine differs). The A1200 output filter corner is unknown: the demo system assumes 7 kHz and says itself "no source was ever cited" (`tools/softsynth_engine.py`), while `docs/AMI_RESAMPLE_AUDIT.md` models the A1200 with no low-pass at all.
- **Proof:** measure 8; frequency response of the real output from 20 Hz to 14 kHz; period 124 against 128 as numbers.
- **Controls:** `Output Rate` (existing, maybe a third value), `Correction Table` (existing toggle).

## 5. The work, in one-agent steps

Sizes: S = under a day of one agent, M = one day, L = two days. "A1200" marks steps that need the real machine and the owner. Each step updates the parameter audit, the cost table, the validator and the rig cases for what it adds; that is part of the step, never a follow-up. Each step that changes the core ends with the byte-exact rig rerun for the cases it can reach.

| # | Goal | Files | Proof | Needs | Size |
|---|---|---|---|---|---|
| 1 | **Smooth filters.** BUILT 2026-12-24, waits for the owner's ears. First measure today's steps and ceiling in the browser core. Then: cutoff fraction, 16-bit coefficient, ramp; the no-ceiling form only if the ceiling is confirmed | `amiga-hybrid/core/hy_core.s`, `tools/amiga-hybrid-tables.py`, `amiga-hybrid/cost-table.json`, core tests | Measures 2 and 3. **Owner hears:** the same bass sweep before and after, in DEViLBOX | nothing | M |
| 2 | **Timing program for the real A1200** (old step 2): each mix loop for 50 blocks against a CIA timer, chip RAM write time, cost of the 32 KB table in the cache, plus the step-1 loop | `amiga-hybrid/amiga/`, a new timing source, bootable disk | A table of measured cycles beside the calculated ones. This is the largest unknown in the whole plan | A1200 | M |
| 3 | **Output measurement disk** (first half of old step 13): test tones at periods 124, 128, 160, 161, plain split against table, level steps, a sweep; an analysis script for the recording | new test-tone source, `tools/` script | Measure 8; the 124/128 answer; the real output filter corner | A1200, a recorder, after step 2's disk method works | M |
| 4 | **Acid, second generation (built 2026-12-25, one voice only by owner decision, 97 cycles calculated):** ladder twice per sample, parity with DB303 | `hy_core.s`, tables, `src/engine/amigahybrid/amigaHybridParams.ts`, editor | Measure 4. **Owner hears:** one pattern on DB303 and on the acid voice | 1 | M |
| 5 | **Unison** in the synth voice, with stereo spread. BUILT 2026-12-25, waits for the owner's ears; without filter 15 / 44 / 52 / 60 cycles for 1 / 3 / 5 / 7 oscillators, calculated, plus about 8 of control work; a spread voice with a filter runs the filter twice: 96 / 104 / 112 | same set | Cost within 10 % of calculation. **Owner hears:** a supersaw chord | 1 | M |
| 6 | **Vowel filter** | same set, formant table from the demo system's `tools/vocalstab.py` (read only) | Formant peaks within 3 %. **Owner hears:** the choir | 5 | M |
| 7 | **Phase modulation and the morphing wavetable oscillator**, wavetables built at load | same set, format: a wavetable block in the .hyb file, `hy_validate.c` | Rig case; load time calculated then measured. **Owner hears:** a morphing note | 1 | L |
| 8 | **Freeze at load** (kind 3) | `hy_core.s`, loader, validator, editor | Frozen equals live for the first note, sample for sample | 7 | M |
| 9 | **Mix:** ducking, compressor, width, reverb motion | `hy_core.s`, song parameters, editor | Measured against settings within 0.5 dB. **Owner hears:** the pump | nothing | M |
| 10 | **System-friendly layer** (old step 11): audio.device allocation, mixer task, clean exit | `amiga-hybrid/amiga/hy_amiga.s` | Runs from Workbench and returns; no overrun in 10 minutes | 2 | M |
| 11 | **Second A1200 session** (rest of old step 13): the correction table measured, the timing of every new loop, a full song for 10 minutes | disks from 2 and 3, extended | Measures 1, 7 and 8 as measured numbers | A1200, steps 4 to 9 | M |
| 12 | **The showcase song** (section 6). A music agent, with the make-song skill | a new .hyb in `public/data/songs/amiga-hybrid/` | Processor share at the loudest bar under the target, from the cost table and then from the machine. **Owner hears** it in DEViLBOX first | 4 to 9 | L |
| 13 | **The showcase disk**: live meters, hands-on controls, running checksum | on top of old step 12 (disk export, in work by another agent: `amiga-hybrid/disk/`) | Boots on the A1200; checksum equals the browser's | A1200, 12, old step 12 | M |
| 14 | **The owner listens on the real machine and names the format** (old step 14) | header constant `HYB1`, documents | The owner's word | 11, 13 | S |

Order by unknowns: step 1 is audible at once and needs no machine. Steps 2 and 3 go to the A1200 as early as the owner can run them, because they can change everything after: if a real cycle costs 1.5 times the calculation, the choir drops to three notes or the rate drops to 22030 Hz. Steps 4 to 9 do not wait for them.

**Old songs.** Steps 1 and 4 change how existing .hyb songs sound: step 1 wherever a filter is low or sweeping, step 4 only if oversampling is on. Steps 5 to 9 add controls whose off value leaves the sound as it is. Four songs exist, all made on 2026-12-24, and the format has no name yet. See decision 1.

**Not in this list:** the plucked-string voice, a 44 kHz music-disk mode (decision 4), a table for a second machine.

## 6. The showcase: one song, one disk, one minute

Working title: **"Awake"**. Not electro. A slow build at 138 beats per minute, acid into choir. The first minute is the proof; the rest is the song.

| Time | What plays | What it proves | On screen |
|---|---|---|---|
| 0:00 | One saw note. The filter opens for eight seconds, resonant, from rumble to air | No stairs: no prepared-wave synth can do this | "Voices 1. Processor 4 %." |
| 0:08 | The acid line. **The mouse is the cutoff.** Move it and the sound follows | It is alive; nothing was rendered | "Move the mouse." |
| 0:24 | The choir enters: three notes, seven saws each, the vowel gliding | Voices nobody gave Paula before | Voice counter climbs past 20 |
| 0:40 | Drums. The choir ducks under the kick. Reverb tail in stereo | The mix | Processor meter, measured by a CIA timer, not a claim |
| 0:55 | Break: a morphing wave alone | Living waves | "This song is NN kilobytes." |

Function keys mute and solo parts, so a doubter can take the song apart while it plays.

**The same-bytes proof.** The disk shows a running checksum of the output blocks. DEViLBOX shows the same number at the same bar. Put the laptop beside the Amiga: two screens, one number. No other Amiga music tool found can show that.

**Budget, said plainly.** A moment with two acid voices, a four-note choir, four wavetable voices, a bass, six drums and all effects adds up to 1402 cycles, 80 % of a sample at 28604 Hz (calculated). That is too much: the target is 60 %, and the safety factor is unspent. The arrangement above already trims to a three-note choir (about 72 %, still too much). The song is therefore written against the cost meter in DEViLBOX, the parts take turns, and if step 2 shows the calculation was optimistic, the song runs at 22030 Hz (1402 cycles is 62 % there). The song agent gets this as a hard limit.

## 7. Decisions for the owner

**Answered by the owner on 24 December, late evening:** 1. yes, existing songs may change. 2. yes, phase modulation. 3. yes, 16-bit in fast RAM. 4. later, only if measured better on the A1200. 5. plain 14-bit split, the measured table as a switch. 6. the acid voice is next.

1. **May existing .hyb songs change when the filters become smooth?**
   - (Recommended) Yes. Four songs exist, one day old, format unnamed. Re-record the rig references. Trade-off: the old sound of those four is gone.
   - Keep both filters behind a file version. Trade-off: two filter loops to keep byte-exact forever, twice the rig cases.
2. **Reopen "no FM" for phase modulation inside the synth voice?**
   - (Recommended) Yes, one `Phase Modulation Amount` knob, 3 cycles. Trade-off: one more control per voice.
   - No. Trade-off: no bells or electric pianos without samples.
3. **May frozen voices be stored as 16-bit in fast RAM?** (The old plan says samples are 8-bit.)
   - (Recommended) Yes, for frozen voices only; samples in the file stay 8-bit. Trade-off: 57 KB of fast RAM per frozen second instead of 29 KB.
   - No, freeze to 8-bit. Trade-off: frozen pads hiss; the feature loses its point.
4. **A 44 kHz or higher "music disk" mode on a 31 kHz screen?**
   - (Recommended) Later, and only if step 3 measures an audible gain. Trade-off: the rate headline stays with Hertz Overload for now.
   - Now. Trade-off: needs a monitor that shows 31 kHz modes, leaves 1057 cycles per sample at 47291 Hz (calculated), and cannot run inside a normal PAL demo.
   - Never. Trade-off: closes the one road to more treble.
5. **Which output does a new song use by default?**
   - (Recommended) The plain 14-bit split, with the measured table as a switch. Trade-off: your own A1200 does not get its best sound unless the switch is on.
   - The table measured on your A1200. Trade-off: may sound worse on every other Amiga; we have one machine to measure.
6. **What comes right after the smooth filters?**
   - (Recommended) The acid voice (step 4): it answers "I heard nothing resembling a 303". Trade-off: the choir waits a step.
   - The choir (steps 5 and 6). Trade-off: the 303 complaint stays open longer.
   - Living waves (step 7). Trade-off: the largest step first, and it changes the file format.

## 8. Biggest risks

1. **Nothing has been timed on a real 68060.** Every voice count here rests on calculated cycles. One relative measurement exists (the demo system's ladder: about 660 cycles per sample on a 68020). Step 2 is the answer; until then no public claim about voice counts.
2. **The best-ever claim rests on a search that did not cover Pouet or Demozoo directly.** Say "we found none".
3. **The output stage may be the ceiling.** If the A1200's converter errors and filter hide what the synth computes, headline 5 is small and the rest still stands in the browser but less on the machine. Step 3 measures it.
4. **Registers.** The acid loop already uses every register. The ramp and the oversampled ladder may need a rethink of the loop, not an insertion.
5. **One calibration table, many machines.**

## 9. What is unverified

- All cycle figures: calculated.
- The control cost of the new filter (18, or 21 with a moving pitch): counted from the instructions, not measured on a 68060.
- The sideband level of a sweep at 900 Hz (headline 1, proof): not measured.
- Period 128: a crude model only; whether software can set the counter phase is unknown.
- The A1200 output filter corner: two sources in our own repos disagree.
- Hertz Overload being a stream and fed by the processor: inferred from size and from a search summary.
- Kocmutron3 and RSSS: readmes read; the programs were not run.
- AHI and CyberSound, Symphonie, OctaMED, DigiBooster, AmigaKlang, PreTracker, FMC facts: search summaries, pages not read.
- "Dear Paula" by Henryk Richter: cited by Akesson, not found.

## Sources

Read: se.aminet.net/driver/audio/MaxReplayTest.readme; arnaud-carre.github.io/2026-05-15-ym-fast-emu/; github.com/0xABADCAFE/paula-hdr; linusakesson.net/music/paulimba; retream.itch.io/hertz-overload; the Aminet readmes of Kocmutron3 and RSSS.
Summaries only: aminet.net/package/driver/audio/AHI-Paula; itch.io/t/3788466/backstory; eab.abime.net/showthread.php?p=1686612; cdm.link/soft-synths-of-the-amiga.
Repo: `amiga-hybrid/core/hy_core.s`; `tools/amiga-hybrid-tables.py`; `amiga-hybrid/cost-table.json`; `test-data/amiga-hybrid-disk.json`; `wasm/pc-trackers/hively-wasm/common/hvl_replay.c`; `docs/AMI_RESAMPLE_AUDIT.md`; `docs/SYNTH_TB303.md`; demo system `tools/softsynth_engine.py`, `tools/vocalstab.py`, `thoughts/shared/research/2026-12-05-devilbox-softsynth-integration-facts.md`.

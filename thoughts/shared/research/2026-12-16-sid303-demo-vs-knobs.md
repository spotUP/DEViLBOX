---
date: 2026-12-16
topic: SID 303 demo songs vs. panel knobs
status: investigation (no code changed)
---

# Do the SID 303 demo patterns / instruments override the knobs?

Question (owner): "does our current demo sid 303 patterns interfere with the knob controls as they alter filters? how do we fix that?" plus "or is it the instruments that does it?"

## Verdict

- Cutoff and Resonance: NO interference from any demo, patterns or instruments. Both are a live shift applied at the
  SID register write, after whatever the filter program wrote that frame.
- The other knobs (Env Mod, Decay, Accent, Slide Time, and the resonance nibble baked into the programs): interfered
  with in ONE demo only, `sid303-acid-sweeps.sng`, and the cause is the PATTERNS (command A on every non-slid note
  pointing at baked per-step filter programs, command 3 pointing at baked speed rows). The instruments are not the
  cause: they do reload a full absolute filter envelope on every note, but that program is compiled from the knobs,
  and a knob turn recompiles it.
- The other demos (`sid303-acid-test`, `sid303-devilfish`, `sid303-screams`, `sid303-sid-effects`) carry only
  note + set instrument + command 3 (set speed row): every knob reaches them.

## Trace 1: Cutoff knob (one turn)

1. Panel -> `applySid303VoicePanelChange` -> `setSid303VoiceKnob` (src/lib/gtultra/sid303KnobAdapter.ts:145-157,
   286) -> `engine.setLiveFilterOffset(sid, centi-octaves, resonance offset/zone, ...)`. Header comment :1-20 states
   the design: "a live shift over the song's own filter... knob 0.5 = the song as written".
2. C: `gt_set_live_filter_offset` (gtultra-wasm/src/GTUltraBridge.cpp:1304) stores gtKnobCut/Res/Zone and calls
   `applyLiveFilter` (:1285) -> `buildCutoffMap(sid)` + gtLiveResonanceOffset / gtLiveFilterType.
   With record on and playing, it also writes an absolute filter command into the pattern and moves gtShift so the
   recorded row plays as heard (:1315-1330).
3. Every player frame, gplay.c:499-503 writes `$D416 = gtLiveCutoffMap[sid][filtercutoff]` and
   `$D417 = clamp(res nibble + gtLiveResonanceOffset)`, type override for squelch/scream.
   `filtercutoff` is what the song's filter program (instrument or command A) left; the knob map is applied on top.

Winner: both, always. The program writes the absolute envelope value, the knob shifts it at the register. No
note-on, command A, or table row can reset the knob shift. SID3/DevilSID: same knobs through
sid3host_set_live_filter per voice (GTUltraBridge.cpp:1288-1293).

## Trace 2: one demo row

- acid-test / devilfish / screams (src/lib/gtultra/__tests__/sid303AcidSong.test.ts:85,
  sid303DemoSongBuilder.ts:126-131): cell = note, instrument from `sid303Step` (src/lib/gtultra/sid303.ts:302-307:
  slot + accent + held), command 3 + set speed pointer on slides, else no command. The instrument's filter pointer
  runs `filterProgram` (sid303.ts:191-193: row $90 = low pass + resonance nibble, then the absolute cutoff curve
  from base + envMod + accent depth, built at :225-226). That curve is compiled FROM the set's knobs.
- acid-sweeps (src/lib/gtultra/__tests__/sid303Performance.test.ts:64-90, compiler
  src/lib/gtultra/sid303Performance.ts:270-306): instruments keep the rest-knob programs (test :64-69), but every
  non-slid note carries command $0A -> its own baked entry (ctrl = resonance nibble, peak cutoff, envelope shape)
  rendered from a knob gesture timeline (`renderSid303Performance`), and every slid note carries command 3 -> a baked
  sweep speed row. GoatTracker sets the instrument filter pointer at note start, then the row command replaces it
  (sid303.ts:316-319 says the same for the accent carrier).

## Per knob

| Knob | Lands where | acid-test / devilfish / screams / sid-effects | acid-sweeps |
|------|-------------|-----------------------------------------------|-------------|
| Cutoff | live map at $D416 write (gplay.c:501) | works | works (shifts the baked sweep) |
| Resonance | live nibble offset + squelch/scream type (gplay.c:500-506) | works | works as offset; baked nibble per note underneath |
| Env Mod / Decay / Accent | `setSid303Knob` -> `installSid303` rewrites the 4 instrument filter programs (sid303.ts:676-680, 515-542), next note | works; accent command A remapped if the program moves (:539-542) | DEAD: command A on each note points at baked entries, not the set's programs |
| Slide Time | set speed row rewritten in `installSid303` (sid303.ts:525-535) | works | DEAD: command 3 data = sweep speed rows (sid303Performance.ts:305) |

Not checked: whether `writeGTVoice` placement can land on rows the sweep's command A entries use when Decay grows
the program (patternRefs-based placement suspected safe, unverified). DevilSID on acid-sweeps: DevilSID expects a flat
program plus the chip's own envelope (sid303.ts:212-216); the baked command-A envelopes would add a second sweep on
top (unverified, not measured).

## Root cause class

Demo content, not engine design. The engine already does what a TB-303 does: pattern = note / accent / slide,
knobs own the filter, Cutoff/Resonance as a live shift over the song. `sid303-acid-sweeps.sng` is a pre-recorded
knob performance (sid303Performance.ts:1-18): it stores Env Mod / Decay / Accent / Slide per note in the pattern,
so the live per-set knobs have nothing to act on there. The per-note absolute instrument reload is not a bug because
the program is regenerated from the knobs.

## Fix options, best first

1. Demo content (recommended, matches a real TB-303 and the db303 design): the knob demos stay instrument-only
   (acid-test, devilfish, screams already are). Treat `sid303-acid-sweeps.sng` as an "automation recording" demo:
   rename/label it so nobody uses it to try the knobs, or regenerate it with only the Cutoff/Resonance gestures
   recorded as filter commands (the same commands knob-record writes, GTUltraBridge.cpp:1315-1330), so Env Mod /
   Decay / Accent / Slide stay on the set. Change site: src/lib/gtultra/__tests__/sid303Performance.test.ts:72-90
   (generator) + the .sng.
2. Engine, knobs as offsets on every program: add live Env Mod / Decay scaling in gplay.c next to the cutoff map
   (scale `filtercutoff - base` per frame, like gtLiveCutoffMap) so even baked command-A envelopes follow the knobs.
   Real 303 semantics, but it duplicates the set compiler in C and decay cannot be scaled per frame without a time
   warp; large change. Change site: gtultra-wasm/src/gplay.c:499-506 + GTUltraBridge.cpp applyLiveFilter.
3. Knob takes priority: a per-set knob turn rewrites the set's command-A cells / slide speed pointers in every pattern
   back to the set's own programs (extend `remapAccentCommands`, sid303.ts:333). Destroys the recorded performance;
   owner call. Change site: sid303.ts installSid303 / remapAccentCommands.

Option 1 matches a real TB-303 (sequencer holds pitch/accent/slide only) and the existing db303/SID 303 knob design
(sid303KnobAdapter.ts:1-20).

## Target design (owner 2026-12-16): flat instruments, all tweaking through the knobs (like db303 / JC303)

Key fact: on reSID and SID3 the SID has no filter envelope. Today the GoatTracker filter TABLE is the 303 envelope
generator, so "empty filter table" on those engines means no Env Mod / Decay / Accent at all. Flat therefore needs
the envelope to move out of the table into a live generator driven by the knobs. DevilSID already works that way
(chip ENV_DEPTH / MENV_D / ACCENT_AMOUNT registers, flat one-row program, sid303.ts:221-225, 249-266).

### Every writer of cutoff / resonance / env mod / decay outside the live knobs

| # | Writer | What it writes | Flat means |
|---|--------|----------------|------------|
| 1 | `compileSid303` -> `filterProgram` (src/lib/gtultra/sid303.ts:191-193, 221-226), every 303 set, all 4 slots | row $90 + resonance nibble from cfg.resonance, absolute cutoff curve base(cfg.cutoff) + envMod depth (+ accent depth on slots 2/4), decay length, restarted each note | one row: $90 + routing only (no resonance nibble, or a neutral one the knob offsets) + one cutoff row = knob base, then stop. Envelope moves to the C player (new live envelope per chip/voice in gplay.c next to gtLiveCutoffMap, :499-506), driven by live Env Mod / Decay / Accent knob values like DevilSID's registers |
| 2 | `applyDevilFish` (src/lib/gtultra/sid303DevilFish.ts:76-93) | rewrites normal + accent programs: Filter FM wobble on the curve, Accent Decay curve, Accent Sweep | gone from the table; Accent Decay / Sweep / Filter FM become live params of the same C envelope (Soft Attack AD nibble stays in the instrument ADSR, it is amplitude) |
| 3 | `applyAcid` (src/lib/gtultra/sid303AcidModes.ts:104-129) via Sid303Panel Sound Modes / Squelches / Screams | filter type bits (low/band), peak + tail resonance per frame, rise / wah envelope shapes, accent resonance boost | biggest conflict with "flat": these are table-made envelopes. Either drop them as instrument modes and re-express as knob presets (Resonance squelch/scream zones already exist live, sid303KnobAdapter.ts:8-13) or keep rise/wah as C envelope shapes selected by a knob/switch |
| 4 | Set base values cfg.cutoff / cfg.resonance (baked into the 303L name, sid303.ts:368-390; DEFAULT_SID303 cutoff 1/255, res 1, :71) | the absolute base the live Cutoff/Resonance offsets shift from | becomes the knob's own value: the panel Cutoff / Resonance write the absolute base (db303 style), not an offset over a baked base. Stored per set for save/load |
| 5 | Per-set knob path `setSid303Knob` -> `installSid303` (sid303.ts:676-680, 515-542) | recompiles the table programs, heard from the next note | replaced by live writes to the C envelope (instant, mid-note, like db303); installSid303 only for waveform / slots |
| 6 | DevilSID patch writes (sid303.ts:249-266) | ENV_DEPTH / MENV_D / ACCENT_AMOUNT / GLIDE / KEY_TRACK / DRIVE_IN from cfg, plus a flat table row | already the target shape; knobs should write these registers live instead of via reinstall |
| 7 | SID drum kit kick/clap filter rows (sid303.ts:589-593); stripped by demos (sid303DemoSongBuilder.ts:72-74) and by `upgradeSid303Instruments` (sid303.ts:482-484) | $90 + cutoff 48 falling 8/frame | not a 303 instrument; keep stripped (one SID filter belongs to the 303) |
| 8 | Pattern command A sweep entries in `sid303-acid-sweeps.sng` (sid303Performance.ts:270-306) | per-note absolute ctrl/resonance/peak + envelope shape; command 3 sweep speed rows | pattern side, not instrument: becomes knob automation (record path, below) or the demo is dropped |
| 9 | Knob record (GTUltraBridge.cpp:1315-1330) | absolute CMD_SETFILTERCUTOFF / CMD_SETFILTERCTRL into the pattern | with knob-owned filter, recording should store knob automation, not absolute register commands; otherwise playback overrides the knob again |
| - | GT Ultra presets (src/constants/synthPresets/gtultra.ts, incl. "SID 303 Pulse" :44-57) | filterPtr 0 on every preset | already flat (no filter program); not SID 303 sets |

Accent carrier (owner: Command A) conflicts with flat: command A selects a filter PROGRAM. With an empty/flat
table, accent must become a flag the C envelope reads (accent instrument slot, or command A kept as a marker whose
data the player interprets as "accent"). Needs an owner decision; options: keep the accent slots (instrument 2/4 =
accent flag to the live envelope) or reserve a command.

### Fix options against the target, best first

A. Live C envelope (recommended; matches db303/JC303 and DevilSID): add a per-chip/voice 303 filter envelope in
   gplay.c fed by live knob values (base cutoff, resonance, env mod, decay, accent, accent decay, sweep, filter FM),
   triggered by note-on of a 303 slot, not retriggered on slides; SID 303 instruments compile to a one-row filter
   table (routing + low pass). Knobs write absolute live values (gt_set_live_* bridge calls), stored per set in the
   .sng (names/patch block) for save/load. Exported .sid: stock GoatTracker players have no such envelope, so the
   export must bake the knob state into table programs at export time (the current compiler becomes the exporter).
   Change sites: gtultra-wasm/src/gplay.c, GTUltraBridge.cpp, sid3host (SID3), sid303.ts compileSid303 /
   installSid303, sid303KnobAdapter.ts, sid303DevilFish.ts, sid303AcidModes.ts. WASM rebuild needed.
B. Table stays, knobs own it: keep the table envelope but make every table value knob-derived only (already true for
   #1/#2/#5), make knob changes rewrite the table immediately and restart mid-note, drop the acid-mode/sweep extras.
   Smaller, no WASM change, but not instant mid-note and Decay changes move table rows (remap risk). Does not meet
   "like db303" for live tweaking.
C. Content only: delete/relabel acid-sweeps, keep the rest. Removes the only demo where knobs are dead, but leaves
   envelope baked in instruments; does not meet the target.

### What the demo songs lose or need re-voicing

- sid303-acid-test: nothing audible if the live envelope reproduces sid303CutoffCurve at DEFAULT_SID303 knob values;
  needs regeneration with flat instruments + knob state stored in the song.
- sid303-devilfish: sections differ only by Devil Fish set config (sid303DevilFishSong.test.ts:19-21). With one knob
  state per chip, per-section voicing needs knob automation per section, or the song becomes one voicing.
- sid303-screams: 13 sections, each a different acid mode (sid303ScreamsSong.test.ts:16-20) built from applyAcid
  table shapes (rise / wah / band pass / resonance tail). Under option A these must be re-voiced as knob settings +
  live envelope shapes; rise and wah are lost unless the C envelope gets those shapes.
- sid303-acid-sweeps: loses its whole baked performance (Env Mod / Decay / Accent / Slide per note); re-record as
  knob automation or drop.
- sid303-sid-effects: echo/reverb taps on channels 2/3 are unaffected; the 303 line re-voices like acid-test.
- .sid export: plays on stock players only if export bakes knob state to tables (option A note).

## Appendix: flat sets with a live envelope (SID303-FLAT-KNOBS, 2026-12-16)

What landed:
- gplay.c runs the 303 filter envelope per chip (`gtLiveEnv[instr]`, `gt_set_live_envelope`). It adds an offset to the base cutoff every frame: the peak (Env Mod depth plus the accent depth) falls to a knee at a third of the decay, then runs linearly to 0. Devil Fish adds FM for 30 frames.
- Flat sets: name prefix `303F`, one table row per slot (routing, low pass, base cutoff). Baked sets (`303L`, the old demos) are unchanged.
- Command A on a flat set does not move the filter pointer. A 00 or the normal-slot pointer means accent off; any other pointer means accent on. The envelope restarts.
- Live filter recording (`gt_set_live_filter_offset` record, `gt_live_filter`) skips chips that play a flat set.
- Export (`enginePlayerFile`, used by .prg, .sid and .bin) reinstalls flat sets baked through `withSid303Baked`, then restores them.
- Song load calls `syncSid303LiveEnvelopes()`. New sets in the panel are created flat.

Open items:
- The flat demo set (acid-test, devilfish, screams, acid-sweeps) is not built. No .sng files, no generators, no menu entries. The old sid303 demos and their generators are untouched.
- Decision 3 (record knob moves as automation): GT Ultra has no automation playback lane. On flat sets, knob moves are not recorded at all.
- Not expressible live, kept baked: the acid envelopes rise, riseFall and wah (a set with these is not flat in the player), tail resonance, accent resonance, the Devil Fish sweep rise phase, and DevilSID (engine 2).
- A baked export of a song with command A 00 stops the filter program on that row.
- Changing the chip engine does not resync the live envelopes. A song reload does.
- The C accent flag and the C envelope curve have no WASM-level test. The knee uses integer rounding, so it can differ by one frame or one step from the TypeScript law. Unverified.
- Not checked by ear. Owner test row is in thoughts/spot/todos.md.

## Appendix: knob commands on flat sets (SID303-KNOB-CMD, 2026-12-16)

Owner decision 2026-12-16: each flat demo uses one SID 303 set (4 instruments) plus the drum kit; section-to-section
preset changes are pattern commands that set the live knob values in the player. Automation lanes come later.

**Encoding.** Command B (CMD_SETFILTERCTRL) on a channel whose current note is a flat set (gtEnvInstr >= 0) does not
write resonance/routing. Its data is a filter table index of a knob snapshot (`gtKnobCommand`, gplay.c). Rows are read
from that index until a left byte of $00 or $FF (at most 16 rows). Left byte = knob code, right byte = value:

| Code | Knob | Value |
|------|------|-------|
| $01 | Cutoff | cutoff register (round(c*255)) |
| $02 | Resonance | nibble 0-F |
| $03 | Envelope modulation | depth in cutoff registers (round(v*128)) |
| $04 | Accent depth | cutoff registers |
| $05 | Decay | frames |
| $06 | Accent decay | frames (0 = same as decay) |
| $07 | Filter FM (Devil Fish) | round(fm*32) |
| $08 | Filter type | SID $D418 bits: $10 low, $20 band, $30 low+band |
| $09 | Filtered voices | mask (low nibble of $D417) |

`B 00` clears the overrides (back to the set's own knobs). Overrides are per chip and hold across notes until the next
B, a panel knob turn (`gt_set_live_envelope` resets them, so the panel wins), or a song restart (`initsong`). TS side:
`SID303_KNOB_COMMAND` and `sid303KnobRows(cfg, voiceMask)` in `src/lib/gtultra/sid303.ts` build the snapshot rows with the
same laws the flat set and `sid303LiveEnvelope` use. Command A on a flat set stays the accent flag.

**Sections the live envelope cannot run.** `sid303KnobRows` returns null where `sid303LiveEnvelope` has no law (acid
rise / riseFall / wah). The flat demos leave those sections out (no extra set added): Screams flat drops Classic Rising
Scream, Fast Rave Scream, Long Evolving Scream, Accented Scream and All combined. Devil Fish flat also drops Accent
Sweep normal and Accent Sweep slow, whose knob snapshot equals an earlier section (Sweep Speed is not a live knob).
Non-live features of a kept section (Soft Attack, Sweep Speed, saw/pulse, gate length, slide speed) follow the one set,
which is the first kept section's. The baked demos keep every section.

**.sid export.** `withSid303Baked` reinstalls flat sets as baked (303L) for export; it does not rewrite pattern commands
except the accent remap. A B command left in the pattern then acts as a real SETFILTERCTRL on the baked set (resonance
and routing from the snapshot pointer value), so mid-song knob commands are not supported in .sid export yet: the
exported song plays the knobs of the song start. Open row in the ledger.

**Open.** The knob panel does not show the command-set value (store sync needs a player read-back, e.g. a
`gt_get_knob_overrides` export polled from the UI). Ledger row.

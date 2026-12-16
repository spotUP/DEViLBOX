---
date: 2026-12-16
topic: SID 303 panel knob audit (every knob x chip engine) and drag noise
status: fixes committed; owner listen test open
---

# SID 303 knob audit

Owner report: "fix all sid 303 knobs, most dont change audio" and "cutoff and resonance knobs still
produce noise while dragged".

## Method

`src/lib/gtultra/__tests__/sid303PanelKnobsAudible.test.ts` renders
`sid303-acid-test.sng` through the real GTUltra WASM once per chip engine (0 SID / reSID, 1 SID3,
2 DevilSID), turns one panel control at frame 1 through `applySid303VoicePanelChange` (the same call the
panel makes) and compares with an untouched render. Run with `SID303_AUDIT=<path>` to write the table.

- raw: RMS of (turned - base), dB relative to the song RMS. Phase sensitive; -162 = bit identical.
- tone: phase-blind; mean over 20 ms ticks of max(level change, brightness change), dB.
- small: the knob moved by 0.1 instead of to the far end.

The test fails when a control that the panel shows as enabled moves the render by less than -40 dB raw.

## Table: raw / tone / small raw / small tone (dB)

Before (after the noise fix, before the knob fixes):

| Control | SID | SID3 | DevilSID |
|---|---|---|---|
| cutoff | -3/4.3/-6/2 | -3/4.6/-7/1.7 | 2/6.2/2/3.8 |
| resonance | -17/0.7/-22/0.3 | -19/0.6/-26/0.3 | -4/2.7/-8/1.3 |
| tuning | 3/1.5/3/1.1 | 3/1.2/3/1 | 4/1.3/4/1.1 |
| envMod | -5/3.9/-8/1.1 | -5/4.2/-8/1.1 | 2/8.2/0/2.5 |
| decay | -4/4.5/-6/1.8 | -4/4.7/-6/1.9 | 1/4.3/-2/2.1 |
| accent | -20/0.1/-26/0 | -20/0.1/-25/0 | 1/7.6/-1/2.6 |
| waveform | -1/3.9/-1/3.9 | -1/4.1/-1/4.1 | -3/2.2/-3/2.2 |
| pulseWidth | 0/6.2/-8/0.2 | 2/3.4/-8/0.2 | 0/6.2/-13/0.2 |
| slideTime | 0/0.8/-1/0.6 | 0/0.6/-1/0.4 | 0/0.8/1/0.8 |
| filterFmDepth | -3/5.7/-5/3 | -3/6.1/-5/3.2 | 1/13.8/1/10.5 |
| softAttack | -9/1.9/-10/1.4 | -9/1.6/-10/1.4 | 1/9/1/9 |
| normalDecay | -4/4.5/-6/1.8 | -4/4.7/-6/1.9 | 1/4.3/-2/2.1 |
| accentDecay | -9/1.7/-10/1.2 | -8/1.8/-10/1.2 | 0/7.6/1/8.8 |
| lpBpMix | 0/4.3/0/4.3 | 0/4.7/0/4.7 | **-162/0/-162/0 (dead)** |
| accentSweepEnabled | -12/0.4/-12/0.4 | -12/0.4/-12/0.4 | 1/8/1/8 |
| sweepSpeed | -10/0.9/-10/0.9 | -10/0.9/-10/0.9 | 1/8.4/1/8.4 |

After (SID and SID3 columns unchanged; DevilSID column also holds commit b820c82ecc from the parallel
"same sweep as the SID engines" work):

| Control | DevilSID after |
|---|---|
| cutoff | -1/5.2/-1/2.1 |
| resonance | -4/2.4/-8/1.3 |
| tuning | 4/1.1/4/1 |
| envMod | -1/3.1/-3/0.8 |
| decay | -1/5.3/0/2 |
| accent | -1/2.9/-3/0.8 |
| waveform | -2/2.7/-2/2.7 |
| pulseWidth | 0/4.8/-7/0.4 |
| slideTime | 1/1.1/1/0.8 |
| filterFmDepth | -1/11.5/-1/7.3 |
| softAttack | -4/3.6/-4/3.5 |
| normalDecay | -1/5.3/0/2 |
| accentDecay | -2/2.7/-8/2.5 |
| lpBpMix | -162 (dead by design; control now disabled on the diode ladder) |
| accentSweepEnabled | -6/0.6/-6/0.6 |
| sweepSpeed | -5/2.2/-5/2.2 |

Dead and enabled: before 1 of 48 (lpBpMix on DevilSID); after 0 of 48.

## Findings and fixes

1. **Drag noise (root cause, C).** `sid3host_set_live_filter` invalidated the whole register shadow on
   every live filter event, so the next frame resent every register and retriggered every gate on SID3
   and DevilSID. It now resends only the filter (`updateFilter`). Measured with zero-offset live filter
   events every 5th frame (a no-op for the ear): frames that differ from an untouched render, out of 250:
   `sid303-acid-test` SID 0, SID3 178 (-8.8 dBFS) -> 0, DevilSID 200 (-10.8 dBFS) -> 0;
   `sid808-kit-test` SID 0, SID3 193 (-13.9) -> 0, DevilSID 200 (-13.6) -> 0.
2. **Most knobs did nothing (panel).** On SID3 / DevilSID the panel followed the selected voice. A voice
   with no SID 303 set has nothing for the 13 per-set controls to write, and they were silently dead.
   The panel now shows the first voice that has a set, disables Voice buttons with no set, and when no
   voice has a set only Cutoff, Resonance and Tuning (the live voice knobs) stay enabled
   (`sid303EnabledParams`).
3. **Low Pass / Band Pass on DevilSID.** The diode ladder (filter type 3, the default) is low pass only
   in `dsid_ladder`. The control is disabled there; filter types 0-2 keep it.
4. **Devil Fish on DevilSID doubled the sweep.** `applyDevilFish` rebuilt the software filter envelope
   (Env Mod + Accent depth) on top of the chip's own envelope, so the first touch of any Devil Fish
   control jumped 8-14 dB regardless of step size. On DevilSID the software depth is now 0 and Accent
   Decay goes to the chip register ACCENT_DECAY (0x1b; 0 = the chip falls back to MENV_D). The register
   write landed inside commit b820c82ecc (another agent's commit on the same file).

## Open

- Weak but not dead on SID / SID3: Accent (tone 0.1 dB, raw -20; only accented notes change), Accent
  Sweep (0.4), Slide Time (0.6-0.8; only slides change), Resonance turned down (0.7). The test song has
  few accented and slid notes; not tuned.
- Filter FM on DevilSID is strong: 0.1 of the knob moves tone by 7.3 dB (SID 3.0). Not tuned.
- `DEFAULT_DEVILFISH.accentSweep` is 0.25, so the first touch of any Devil Fish control adds an accent
  sweep on every engine (existing behaviour).
- A real value sweep while dragging (zipper steps of the filter register) is not measured; only the
  retrigger noise is.
- Not heard in the browser by a person.

---
date: 2026-12-08
topic: Audio Sculpture modern UI
status: phase 1 landed
---

# Audio Sculpture modern UI

Owner request: "implement a modern ui for all the audio sculpture synth stuff, macros, speech (we have speechsynths
that could be used), am etc etc and the tracker ui".

## Format facts (measured)

- `.adsc` is a ProTracker-style 4-channel MOD. The `.as` companion starts with `AudioSculpture10` (16 bytes) and
  then has the StarTrekker AM `.nt` layout: 24-byte header, 120-byte instrument blocks, 1-indexed
  (block n at 24 + n*120), "AM" magic 0x414D at block offset 0. turtle-ready.adsc.as has an AM block at 0x90.
- The StarTrekker AM parser never checked the `.nt` header, only the per-block "AM" magic, so the `.as` parses as is.
- nuade's `AscAmInstrument` (third-party/nuade/include/nuade/players/audiosculpture.h) has the same field set as
  `StartrekkerAMConfig` (start level, 3 stages, hold, release, wave, period slide, vibrato, octave shift).
  Same semantics is assumed from the field list, not measured on audio.

## Feature inventory (from thoughts/shared/design/amiga-hardcore/shots/AudioSculpture-*.png)

| Original screen | Features | DEViLBOX home | Status |
|---|---|---|---|
| Main / tracker | Pos, Pattern, Length, Restart, Instr, Volume, sample Length/Loop/Loop Length, 4/8 channels, song name, track mute, transport | Standard tracker view, fed by the native grid | Done (route change) |
| Grid | note, 2-hex instrument, effect, param | ProTracker cells from parseStartrekkerAMFile | Done |
| AM synth | V.AMP, V.SPD, P.FALL, 4 waveforms, FQ, L0, A1L/A1S, A2L/A2S, DS, SL, ST, RS, envelope graph | StartrekkerAMControls (envelope view + knobs, every field) | Done (AS instruments now reach it) |
| Sample editor | Cut, Copy, Insert, Clear, Reverse, Fade In/Out, Volume, Boost, Range, Play All | SampleEditor (all present; Boost = Amplify / Normalize) | Present |
| Sample editor speech | "Text to synthesize": Text, Do, Rate | SampleEditor "Text to Speech" button, SAM renders into the sample (Speed, Pitch, Mouth, Throat) | Done |
| Sample editor Echo | echo into the sample | none | Open |
| Additive envelope synth | Amplitude env, Osc#/To Osc#, GM/PM, Oct, Amp Auto, P.Range, E.Duration, Len, Calc, Samp | none; it renders to a sample, the file only holds the result | Open (editor-time) |
| Macro editor | 68k-like script language (DUALPERIOD etc.), Load/Save, Copy From | none; ASREPLAY and nuade have no macros, so a playable file never holds them (unverified beyond those two players) | Open (editor-time) |

## Done in phase 1

1. `.adsc` + `.as` routes through `parseStartrekkerAMFile` with the `.as` as the bank (AmigaFormatParsers.ts),
   song name tagged `[Audio Sculpture]`, `.as` kept as UADE companion. UADE (default) or nuade still plays the song.
   Before: UADE scan grid + generic instruments.
2. `isStartrekkerNT` accepts the `AudioSculpture10` header.
3. Text to Speech in the sample editor: `src/engine/sam/renderSpeechSample.ts` (vendored SamJs, the SAM synth's
   engine) + `SampleSpeechDialog.tsx` + `doSpeech` in `useSampleEditorState.ts`. Persist goes through
   `onPersistBuffer`, which also writes UADE chip RAM, so the edit is heard.

## Open

- AM edits during song playback: the song plays on UADE/nuade from the `.as` bytes; a knob edit reaches the
  keyboard voice (StartrekkerAMSynth) and the export (buildNTFile) but not the running song. Same gap exists for
  `.mod` + `.nt`. Fix: write the AM block into UADE chip RAM (like the sample write-back) or reload the companion.
- Echo sample operation.
- Additive envelope synth as a sample generator (render to sample, like Text to Speech).
- Macro language: decide whether it is worth an editor; it has no playback meaning.
- Owner ear check that AS AM semantics equal StarTrekker AM on the keyboard voice.

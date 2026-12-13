---
date: 2026-12-13
topic: Richard Joseph sample descriptor loop fields (RJP-SAMPLE-LOOP-FIELDS)
status: fixed
---
# RJP sample descriptor loop fields

## Layout (verified)
Replayer source `third-party/nuade/players/richardjoseph/rjp_module.c` rjp_read_instrument, 32-byte descriptor:
+0 sample offset (from after the sample file's first long, RJP_SAMPLE_BASE 4), +0x10 attack offset (words),
+0x12 attack length (words), +0x14 loop offset (words, from sample start), +0x16 loop length (words, <=1 = no loop).
`richardjoseph.c`: note -> Paula gets sample+attackOff*2 / attackW; one tick after DMA on, write_loop sets
sample+loopOff*2 / loopW. Matches the Bazley description. No modland text for this format in the repo.

## Bug
RichardJosephParser.ts read +16/+18/+20 as loop start / one-shot length / loop length and sliced PCM from the
sample start. Keys/previews started at the wrong place when +16 != 0 (cannon fodder intro inst 8, 13, 25) and
took the loop from the attack-offset field.

## Fix
Instrument PCM = attack bytes then loop bytes (the order Paula plays them); loopStart = attack length, loop only
when +22 > 1. Concatenation is needed because 49 of 875 looping instruments in public/data/songs/richard-joseph
have the loop before the attack (sampler has no start offset).

## Findings
- Exporter (RichardJosephExporter.ts -> patchModuleByLayout) never writes sample descriptors: unedited songs stay byte-identical.
- C `rjp_instrument_pcm` (richardjoseph.c) builds one buffer from min(attack, loop) start: for the 49 loop-before-attack
  instruments it starts playback at the loop, not the attack. Not used by this parser; open if anything consumes it.
- Unhandled edge: attack length 0 (AUDxLEN 0 = 65536 words) gives a loop-only sample. Not seen in the checked songs (unverified across corpus).
- Stale comment reference `richardJosephKeys.test.ts` (file no longer exists) removed with the rewrite.

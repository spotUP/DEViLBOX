---
date: 2026-12-20
topic: AProSys instrument editor, every control tested in the song and on the key
tags: [aprosys, instrument-editor, export, uade, nuade, controls]
status: complete
---

# AProSys editor control test (cliffs.aps, instruments 4 and 5)

## Method

Headless, through the C port of the replayer (`third-party/nuade/players/aprosys/`), no speakers. For each control one
value was changed and the module was rendered again: 100 seconds of the song, and the key C-2 held for 280 blocks and
released for 280 blocks. "Yes" means that the rendered samples differ from those of the unedited module. Repeated
renders of the unedited module are identical. Instrument 4 is a synthesised wave; instrument 5 is a sample that plays
once. The test does not cover the UADE engine control by control; `aProSysEditReachesChipRam.test.ts` covers that route.

The editor has 236 controls per instrument: 24 fields of the instrument record, two for each envelope point and 19 for
each sample record. Every one changes the written file. Envelope points and sample records belong to the song, so an
edit there can be heard through another instrument.

## Result

| Instrument | Controls | Song and key | Song only | Key only | Neither |
|---|---|---|---|---|---|
| 4, reached by its values | 52 | 44 | 0 | 2 | 6 |
| 4, not reached | 184 | 7 | 122 | 0 | 55 |
| 5, reached by its values | 57 | 14 | 6 | 0 | 37 |
| 5, not reached | 179 | 14 | 133 | 0 | 32 |

No silent control is a fault. Proof: after the amount that gates it was set to a value other than 0, or after the
envelope was selected, every silent envelope selector, speed, the first point of envelope 3 and the release start
changed the sound of the key on both instruments. The release start of instrument 5 is heard only when the key is
released while its sample still sounds. The "not reached and silent" controls are points and records that no instrument
heard in the 100 seconds uses; the reason was not tested one by one.

The First Point controls of instrument 5 are heard although no amount uses an envelope. From the code, not measured:
the player steps envelopes anyway, and a start that runs into an endless jump stops the update of that voice.

## What the format does

- An envelope has no stored length. It starts at its First Point and runs until a point with 0 ticks, whose level is
  then a jump. Changing a Ticks value to or from 0 therefore changes which points are in use.
- The player loads the level of the first point at once and steps past it (`start_envelope`, `advance_envelope`), so
  the ticks of a first point are not read unless a jump returns to it.
- An amount of 0 makes its envelope selector silent. A speed of 0 holds the envelope.
- A Note Record of 255 makes the instrument silent.

## Faults found on the owner's report

1. **Controls appeared and disappeared.** The editor drew only the points and records that the current values reach.
   An edit of Ticks, First Point, a record number, the sound, the method or a filter count changed that set. All points
   and all records are now always drawn.
2. **Edits could be lost.** Two edits of different tables before a render each sent the whole instrument as of the last
   render, so the second restored the old value of the first. Proven by test. A knob removed while it was dragged could
   also lose its last value; that is read from the code.
3. **The exported file was hard to open again.** It was named `aps.cliffs`. A second download becomes
   `aps (1).cliffs`, which the app does not recognise as AProSys, and the browser's file picker had a short list of its
   own without `.aps`. The file is now `cliffs.aps` and the picker offers the app's full list.
4. **An instrument exported silent stayed silent on the key** after reload and repair. Its key voice now returns.

The exporter itself wrote every edited byte before and after this work. The owner's exported file holds edits of
instruments 2 and 4, but no envelope edit, so the missing value was lost before the export or the original file was
opened afterwards. Which of the two happened to the owner is not known.

## Controls

### Instrument 4: controls its own values reach

| Control | Value | Song | Key | Why silent |
|---|---|---|---|---|
| Note Record | 3 | yes | yes |  |
| Release Record | 3 | no | yes | the song never releases this instrument |
| Volume Base | 32 | yes | yes |  |
| Volume Amount A | 0 | yes | yes |  |
| Volume Envelope A | 0 | no | no | volume Amount A is 0 |
| Volume Amount B | 48 | yes | yes |  |
| Volume Envelope B | 0 | yes | yes |  |
| Pitch Period Offset | 0 | yes | yes |  |
| Pitch Amount A | 0 | yes | yes |  |
| Pitch Envelope A | 0 | no | no | pitch Amount A is 0 |
| Pitch Scaled by Envelope | 0 | no | no | pitch Amount A is 0 |
| Pitch Amount B | 4 | yes | yes |  |
| Pitch Envelope B | 2 | yes | yes |  |
| Envelope 0: Speed | 16 | yes | yes |  |
| Envelope 0: First Point | 3 | yes | yes |  |
| Envelope 0 After Release: Speed | 16 | yes | yes |  |
| Envelope 0 After Release: First Point | 7 | no | yes | the song never releases this instrument |
| Envelope 1: Speed | 5 | yes | yes |  |
| Envelope 1: First Point | 0 | yes | yes |  |
| Envelope 1: Slowed by Envelope 2 | 0 | yes | yes |  |
| Envelope 2: Speed | 3 | yes | yes |  |
| Envelope 2: First Point | 0 | yes | yes |  |
| Envelope 3: Speed | 0 | no | no | no selector reads envelope 3 |
| Envelope 3: First Point | 0 | no | no | no selector reads envelope 3 |
| Point 0 Ticks | 1 | yes | yes |  |
| Point 0 Level | -8 | yes | yes |  |
| Point 1 Ticks | 1 | yes | yes |  |
| Point 1 Level | 8 | yes | yes |  |
| Point 2 Ticks | 0 | yes | yes |  |
| Point 2 Level | -2 | yes | yes |  |
| Point 3 Ticks | 1 | no | no | first point of envelope 0: the player loads its level at once and never reads its ticks |
| Point 3 Level | 0 | yes | yes |  |
| Point 4 Ticks | 2 | yes | yes |  |
| Point 4 Level | 32 | yes | yes |  |
| Point 5 Ticks | 8 | yes | yes |  |
| Point 5 Level | 12 | yes | yes |  |
| Point 6 Ticks | 0 | yes | yes |  |
| Point 6 Level | -1 | yes | yes |  |
| Point 7 Ticks | 16 | yes | yes |  |
| Point 7 Level | 0 | yes | yes |  |
| Point 8 Ticks | 0 | yes | yes |  |
| Point 8 Level | -1 | yes | yes |  |
| Record 3 Sound | 3 | yes | yes |  |
| Record 3 Method | 0 | yes | yes |  |
| Record 3 Operation | 0 | yes | yes |  |
| Record 3 Wave Length (words) | 64 | yes | yes |  |
| Record 3 Comb Filter Record (+) | 0 | yes | yes |  |
| Record 3 Leaky Filter Record (+) | 0 | yes | yes |  |
| Record 3 Envelope A | 0 | yes | yes |  |
| Record 3 Amount A | 32 | yes | yes |  |
| Record 3 Envelope B | 1 | yes | yes |  |
| Record 3 Amount B or Window Length (words) | 8 | yes | yes |  |

### Instrument 5: controls its own values reach

| Control | Value | Song | Key | Why silent |
|---|---|---|---|---|
| Note Record | 6 | yes | yes |  |
| Release Record | 6 | yes | yes |  |
| Volume Base | 64 | yes | yes |  |
| Volume Amount A | 0 | yes | yes |  |
| Volume Envelope A | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Volume Amount B | 0 | yes | yes |  |
| Volume Envelope B | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Pitch Period Offset | 0 | yes | yes |  |
| Pitch Amount A | 0 | yes | yes |  |
| Pitch Envelope A | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Pitch Scaled by Envelope | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Pitch Amount B | 0 | yes | yes |  |
| Pitch Envelope B | 2 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Envelope 0: Speed | 1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Envelope 0: First Point | 17 | yes | yes |  |
| Envelope 0 After Release: Speed | 1 | no | no | volume and pitch amounts are 0; the release start is heard once an amount is set and the key is let go while the sample sounds |
| Envelope 0 After Release: First Point | 21 | no | no | volume and pitch amounts are 0; the release start is heard once an amount is set and the key is let go while the sample sounds |
| Envelope 1: Speed | 4 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Envelope 1: First Point | 0 | yes | yes |  |
| Envelope 1: Slowed by Envelope 2 | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Envelope 2: Speed | 3 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Envelope 2: First Point | 0 | yes | yes |  |
| Envelope 3: Speed | 0 | no | no | no selector reads envelope 3 |
| Envelope 3: First Point | 0 | no | no | no selector reads envelope 3 |
| Point 0 Ticks | 1 | yes | no | shared with other instruments; instrument 5 itself has all amounts at 0 |
| Point 0 Level | -8 | yes | no | shared with other instruments; instrument 5 itself has all amounts at 0 |
| Point 1 Ticks | 1 | yes | no | shared with other instruments; instrument 5 itself has all amounts at 0 |
| Point 1 Level | 8 | yes | no | shared with other instruments; instrument 5 itself has all amounts at 0 |
| Point 2 Ticks | 0 | yes | no | shared with other instruments; instrument 5 itself has all amounts at 0 |
| Point 2 Level | -2 | yes | no | shared with other instruments; instrument 5 itself has all amounts at 0 |
| Point 17 Ticks | 1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 17 Level | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 18 Ticks | 80 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 18 Level | 32 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 19 Ticks | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 19 Level | -1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 21 Ticks | 1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 21 Level | 32 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 22 Ticks | 8 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 22 Level | 8 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 23 Ticks | 1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 23 Level | 24 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 24 Ticks | 10 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 24 Level | 6 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 25 Ticks | 1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 25 Level | 16 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 26 Ticks | 12 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 26 Level | 3 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 27 Ticks | 1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 27 Level | 8 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 28 Ticks | 14 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 28 Level | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 29 Ticks | 0 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Point 29 Level | -1 | no | no | volume and pitch amounts are 0, so no envelope is read |
| Record 6 Sound | 1 | yes | yes |  |
| Record 6 Sample Start (words) | 0 | yes | yes |  |
| Record 6 Length (words) | 3290 | yes | yes |  |

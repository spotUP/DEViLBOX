---
date: 2026-12-13
topic: IT-RENAME-SHOWN-NAME (todos row 1284)
status: closed, no product bug; regression test added for sample-mode IT
---

# IT rename: shown name vs written name

## Rule (already in place, unchanged)
- .it/.mptm load through the soundlib path (PCTrackerParsers -> parseWithOpenMPT / OpenMPTConverter), not ITParser.
  ITParser (`sample.name || instrument.name`) is only the fallback when the soundlib parse fails.
- Shown name: OpenMPTConverter.ts:436-443. Instrument-mode modules show `osl_get_instrument_names_json` =
  `ModInstrument::GetName()`. With no instruments (sample-mode IT, MOD, S3M) it falls back to the sample names
  (openmpt_soundlib_bridge.cpp:437).
- Written name: `osl_set_instrument_name` (openmpt_soundlib_bridge.cpp:725). With instruments it writes `ins->name`
  (XM is the exception: it writes the first file sample name, matching what the XM editor shows). With no instruments
  it writes `m_szNames[idx]` (the sample name). So both modes write what the list shows.
- Impulse Tracker: Load_it.cpp:756-760 loads instruments only when header flag `instrumentMode` is set, into
  ModInstrument (their names form the instrument list; sample names are a separate list). In sample mode
  m_nInstruments = 0 and the samples are what get played. The editor follows the same split.

## Why the earlier "mirror the sample rule" attempt was wrong
It would show a sample name for an instrument-mode IT while the bridge writes the instrument name, and changing the
written name broke unedited byte identity. The soundlib path already matches IT's own model; nothing needs mirroring.

## Proof
- src/lib/export/__tests__/instrumentNameNativeExport.test.ts (22/22 pass):
  - existing: instrument-mode IT (dirty walk-necros.it) rename -> export -> reload matches, exactly 1 instrument
    name moved and 0 sample names; unedited xm/it/s3m export byte-identical; XM/S3M/MOD rename round-trip.
  - new: sample-mode IT (same song with header 0x2C bit 2 cleared; no sample-mode IT fixture exists in the repo):
    the list shows the sample names, a rename survives export + reload, and exactly that one sample name moved.
- npm run type-check rc=0.

## Siblings checked
XM (sample-name rule, covered by existing tests incl. unmapped first sample), S3M and MOD (samples = instruments,
covered by the describe.each round-trip). None changed.

## Open gaps
- ITParser fallback still names `sample.name || instrument.name` and has an off keyboard offset (see
  2026-12-13-xm-slots-edge.md section 3). Only reached when the soundlib parse fails; left as is.
- MPTM has no fixture of its own; maps to format id 'it'.

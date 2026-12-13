# XM edited export drops unmapped samples (2026-12-13)

Ledger: XM-EDITED-EXPORT-DROPS-UNMAPPED-SAMPLES.

## Upstream behaviour (intended, not a bug there)
- `XMInstrument::GetSampleList` (soundlib/XMTools.cpp:96) lists only key-mapped samples, in key order.
- `CSoundFile::SaveXM` (Load_xm.cpp, "instrument-less samples" loop) then appends samples that NO instrument maps,
  but only those directly after a listed sample, after all mapped ones. Its own comment: samples before the first
  referenced one "are going to be lost". OpenMPT has no per-instrument sample ownership after load (samples are global),
  so it cannot know which unmapped sample belonged to which XM instrument.
- Effect on Organic - Lez Rok.xm (31 slots): edited export reloaded with different slots (empty slot inserted,
  unmapped samples lost, lengths moved between slots), so instrument names shifted.

## Fix (DEVILBOX_SOUNDLIB patches)
- Sndfile.h: `std::vector<SAMPLEINDEX> m_xmSampleSlots[MAX_INSTRUMENTS]` replaces `m_xmFirstSample`
  (slots[0] is the old first-sample value).
- Load_xm.cpp load: record `sampleSlots` per instrument.
- Load_xm.cpp SaveXM: mark every recorded slot as assigned (so the orphan loop of another instrument never claims it);
  after `ConvertToXM`, when the instrument has recorded slots, save order = file slots in file order (valid, deduped),
  then any other key-mapped sample; rebuild `sampleMap` from `Keyboard`, set `numSamples`. Cap 16/32 kept.
  Instruments not loaded from XM (empty slots) keep upstream behaviour.
- Bridge `osl_set_instrument_name` XM: the reload now shows the first file sample (saved first), so the rename writes
  there; fallback to first key-mapped sample for instruments without recorded slots.
- Unedited exports untouched (they return the loaded bytes; the writer is not used).

## Test
- src/lib/export/__tests__/instrumentNameNativeExport.test.ts, "an edited XM keeps every sample ...": edit one cell via
  `bridge.syncCellEdit`, export, reload; compare per-slot (name, length) list and editor instrument names.
  Before the fix: FAIL (29 vs 31 slots, lengths reordered).
  After (wasm rebuilt): PASS. 4 owner test files 28/28 green (instrumentNameNativeExport, orderMarkersNativeExport,
  emptyInstrumentNameExports, orderMarkersBxx), plus openMptPatternBounds, xmRoundtrip, nativeExportOwnFormat,
  advancedEditOpsRealSongs 19/19. type-check clean.
- Build: buildq `cmake --build openmpt-soundlib-wasm/build -- -j3`, copy OpenMPTSoundlib.wasm/.js to public/openmpt/.

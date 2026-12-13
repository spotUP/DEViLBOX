# XM sample slots: edge cases + IT rename shown name (2026-12-13)

Ledger: XM-SLOTS-EDGE, IT-RENAME-SHOWN-NAME. Follows commit a7a134eaa5 (m_xmSampleSlots, 2026-12-13-xm-drops-unmapped.md).

## 1. Loader "too many samples" slot reuse (bug, fixed)
- AllocateXMSamples (Load_xm.cpp) only reuses slots once the soundlib is full (MAX_SAMPLES 4000, so >= 3999 slots):
  first an earlier instrument's empty slot, then slots freed by RemoveSelectedSamples (unused samples).
- The earlier instrument's m_xmSampleSlots still listed the reused slot, so an edited export wrote the new owner's sample
  under both instruments (duplicate sample; reload then shifts slots again).
- Corpus check: the 6 XMs in public/data/songs + test-data hold at most 57 slots; no real song reaches the reuse path.
  The regression test builds the file (125 instruments x 32 samples; instrument 1 has 31 empty samples).
- Fix (DEVILBOX_SOUNDLIB): on reuse, erase the slot from every instrument's m_xmSampleSlots; after
  RemoveSelectedSamples, erase every removed slot. Samples the soundlib cannot hold are lost as upstream; every held
  sample keeps name + length once, editor instrument names unchanged.
- Test: instrumentNameNativeExport.test.ts "an edited XM whose loader reused an empty sample slot writes that sample
  once". Before: FAIL (3969 vs 3968 non-empty samples, duplicate). After rebuild: PASS.

## 2. 16-sample compatibility export
- Unreachable from DEViLBOX: the bridge only calls SaveXM(oss, false) (openmpt_soundlib_bridge.cpp:850).
- It could drop a mapped sample after a7a134eaa5: file slots filled the 16 first, so a key-mapped sample at file
  position > 16 lost its place to unmapped ones. Fixed: build the full order (file slots, then other mapped), then drop
  unmapped samples from the end until it fits the cap, then cut. At 32 no mapped sample can be lost (loader caps slots
  at 32 and the keyboard only maps into them; the bridge has no keyboard-map edit). No test: no caller reaches it.

## 3. IT-RENAME-SHOWN-NAME (no bug)
- The premise was wrong: .it/.mptm load through parseWithOpenMPT (PCTrackerParsers.ts primary path), not ITParser.
  OpenMPTConverter.ts:441 shows instrumentNames[i] (the IT instrument name) for instrument-mode modules and sample
  names for sample-mode ones, exactly what osl_set_instrument_name writes. ITParser (sample.name || instrument.name,
  and its keyboard read at insOff+0x40+120+n is off) is only the fallback when the soundlib parse fails.
- Measured: bookworm-skaven.it 31/31, dirty walk-necros.it 47/47, martian lovesong-necros.it 43/43 editor names equal
  the soundlib instrument names; renaming every instrument to a 25-char name survived export + reload in all three.
  MPTM maps to format id 'it' (25-char cap). Unedited IT byte identity untouched. Nothing changed.

## Build
- buildq `cmake --build openmpt-soundlib-wasm/build -- -j3`, copied OpenMPTSoundlib.wasm/.js to public/openmpt/.
- Green: 4 owner files 29/29, xmRoundtrip + openMptPatternBounds + nativeExportOwnFormat + advancedEditOpsRealSongs
  19/19, npm run type-check clean.

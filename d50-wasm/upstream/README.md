# D-50 sound engine (third party)

- Repository: https://github.com/Michi71/PicoVintageSynthCollection (instrument `PicoFaceD5`)
- Commit: 37ba4b86e8f3c98a9b56d06ddf47914210ce1625
- Licence: GPL-3.0-or-later (`LICENSE`)
- Taken: `instruments/PicoFaceD5/include/d5_engine/*.h` as `d5_engine/`, `tools/d5_extract/d5_sample_table.json`
- Changed here on 2026-12-25, each place marked `DEViLBOX` (every other line is unmodified):
  - `d5_voice.h`, `d5_patch.h`: `set_tune`, a pitch factor for Master Tune
  - `d5_patch.h`: `tone_note_on`, `tone_note_off` and `kRepeatKey` (one tone alone), `PatchSpec::separate`
  - `d5_patch.h`: `set_note_gain`, the gain of one sounding key (2026-12-27)
  - `d5_patch_map.h`: key modes 7 and 8 are true Separate (a tone per MIDI channel), not a split with a solo Lower

No Roland ROM data is in this folder. `../src/d5_pcm_table.h` is made from `d5_sample_table.json` by
`../tools/make_pcm_table.py` and holds positions, lengths and pitches only, no samples.

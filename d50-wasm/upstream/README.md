# D-50 sound engine (third party)

- Repository: https://github.com/Michi71/PicoVintageSynthCollection (instrument `PicoFaceD5`)
- Commit: 37ba4b86e8f3c98a9b56d06ddf47914210ce1625
- Licence: GPL-3.0-or-later (`LICENSE`)
- Taken unmodified: `instruments/PicoFaceD5/include/d5_engine/*.h` as `d5_engine/`, `tools/d5_extract/d5_sample_table.json`

No Roland ROM data is in this folder. `../src/d5_pcm_table.h` is made from `d5_sample_table.json` by
`../tools/make_pcm_table.py` and holds positions, lengths and pitches only, no samples.

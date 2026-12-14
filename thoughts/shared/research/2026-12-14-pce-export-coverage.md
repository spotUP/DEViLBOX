---
date: 2026-12-14
topic: PC Engine (HuSIC) export coverage vs Furnace features
status: partial
---
# PCE export coverage (corpus: public/data/songs/furnace/pce, 10 songs)

Census: scratch script over FurnaceSongParser output; checker: tools/pce-rom-check.ts (10 s, Mesen headless) -> test-data/pce-rom-check.json.

| Feature | Songs | Occurrences | Exported as | Evidence |
|---|---|---|---|---|
| Wave synth (instrument WS tab) | Contest, Peace, pcengineasdmo, continuity_error, fd_PCB | 30 instruments | exact (baked: extra wavetables + wave envelope, via fdsWaveSynthFrames 32x31); unbaked fallback when tables full | husicSong.ts wsWave; was DROPPED before this change |
| Wavetable scaling (non-31 height) | Peace (32x15, 8x7) | all waves | exact (Furnace changeWave1 truncation); was rounded | husicSong.ts wave31 |
| Global wave synth | none in corpus | 0 | dropped (lossy note) | husicSong.ts wsWave |
| phaseReset macro (14) | continuity_error | 3 instruments | dropped: hus.c:247 snd_chg skips same wave; fix = alternate duplicate slot | hus.c:240-247 |
| 07xx tremolo | Warpdrive | - | exact (per-tick tremTable bake, 12f74d7ca0); over a volume macro still dropped | Warpdrive PASS vol 100, volExact 98.74, lossy 0 |
| F4xx / 84xx | Processing Plant | 30 / 4 | 84xx exact, F3/F4 exact on macro-free instruments (12f74d7ca0); PP F4 all sit on volume-macro instruments, so still dropped there | PP PASS vol 98.88, pan 100 |
| Volume slide over volume macro | Contest, Final_Fight, fd_PCB, Processing Plant | 384 / 42 / 492 / 1782 | dropped; re-bake per level measured: PP needs 1000+ envelopes, vol 98.9 -> 57.3, reverted. Needs driver channel volume scaling the envelope (hus.c + player rebuild) | husicSong.ts tickVol |
| Note release (macro release points) | Peace | 242 | approximated (macro plays through) | husicSong.ts ~40, ~480 |
| More than 128 volume envelopes | Processing Plant | 47 fall back | approximated (fixed volume) | husicSong.ts ~280 |
| Tick rate 66 Hz | Peace | song | approximated (quantized to 60 Hz) | husicSong.ts ~186 |
| Notes outside driver range | Peace, pcengineasdmo | 1519 / 672 | approximated (nearest) | husicSong.ts ~209 |
| Noise on fd_PCB | fd_PCB | - | open: noiseMatch 0 | test-data/pce-rom-check.json |

Census note-off count is suspect (script checked 100-102, converter uses 253-255).

## Measured after change (10 s)
- continuity_error PASS, waveMatch 100, keyOn 99.1
- fd_PCB PASS, waveMatch 100 (was 12.5), noiseMatch 0 (open). The checker export hit table overflow with baking and used the unbaked fallback.
- Peace PASS, waveMatch 100, volumeExact 68.64 (release / 66 Hz gaps)
- pcengineasdmo PASS, waveMatch 100; Contest thing 2025 PASS, waveMatch 100

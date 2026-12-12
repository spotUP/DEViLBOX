---
date: 2026-12-12
topic: Stronger bandwidth-extension models for 8-16 kHz tracker samples (browser or offline Node)
status: research, nothing installed or downloaded
related: thoughts/shared/research/2026-12-12-neural-sample-enhancement.md, thoughts/shared/research/2026-12-12-sample-bwe-denoise-models.md
---

# Stronger bandwidth-extension models for tracker samples

## Why this exists

The shipped enhancer (`src/lib/audio/bandwidthExtension.ts`) runs HiFi-GAN-BWE 05 (MIT, 4.2 MB ONNX, speech-trained). On "a sleep so deep.mod" (8287 Hz samples) the model's own output above the native Nyquist is about -60 dB, so almost all of the band above 4.1 kHz comes from `regrowAbove` (rectified harmonics at a fixed or slope-fitted level). The owner hears "not really enhanced" and asked for a stronger model. This document surveys the candidates and picks two to measure. It extends the two sibling documents of the same date. Where they already settled a fact (size, licence, speed) it is repeated here with their source, not re-measured.

## Short answer

1. **UniverSR general-audio checkpoint (ICASSP 2026) is the only candidate that meets all three conditions: trained on music, takes 8 kHz input, and has a licence that allows commercial use.** Code is MIT and weights are CC BY 4.0 (attribution required). The checkpoint is 229 MB fp32 (57 M params). The architecture is vocoder-free flow matching on the complex STFT, so the STFT can live in JS and the graph is a 2D ConvNeXt-V2 U-Net run for 4 midpoint ODE steps. On music at 8 -> 48 kHz it beats AudioSR and FlashSR on LSD-HF (0.98 vs 1.59 / 1.31). It is too big for an always-on browser path, but fine as an offline Node step, and possible on WebGPU as an opt-in download (fp16 about 115 MB).
2. **AP-BWE 8k->48k (MIT code and weights) is the second pick and the fast fallback.** It has the best LSD-HF of any speech model in the 2026 survey's unified benchmark, it is 29.8 M params, and it claims 18.1x real time on one CPU core. But it is speech-trained (VCTK), the same weakness as the shipped model, so it is the control that tells us whether "music training" or "a better architecture" is what buys the gain.
3. Everything else is either speech-only (NU-Wave 2, mdctGAN, FLowHigh, FastWave, VM-ASR), unlicensed or unreleased (FlashSR, AudioLBM, SAGA-SR weights, the Universal Music FLowHigh), non-commercial (A2SB), or multi-GB diffusion (AudioSR).

Licence caveat for UniverSR: its music training set includes MUSDB18, MoisesDB and MedleyDB, whose terms are research or non-commercial. CC BY 4.0 on the weights is the authors' grant, but whether derived weights inherit dataset terms is legally open. This is the same risk class already noted for Apollo in the sibling document. The owner must decide whether that is acceptable.

## Candidates

LSD is in dB-like log-spectral units (lower is better), ViSQOL is MOS-like 1-5 (higher is better). Speech numbers come from the VCTK benchmark unless marked.

| Model | Domain trained | Code / weights licence | Size | Input rates | Published scores near 8 -> 44.1/48 kHz | ONNX / browser feasibility | Speed published |
|---|---|---|---|---|---|---|---|
| **UniverSR (audio)** | speech + music (460 h: Good-sounds, MAESTRO, MUSDB18, MedleyDB, MoisesDB) + SFX | MIT / **CC BY 4.0** | 57 M params, `pytorch_model.bin` 229 MB | 8, 12, 16, 24 kHz -> 48 kHz; 48 kHz files with band-limited content via `input_sr` | Music 8 -> 48: LSD-HF **0.98**, 2f-model 23.52 (AudioSR 1.59 / 11.99, FlashSR 1.31 / 18.01). Speech VCTK 8 -> 16: LSD 0.841, ViSQOL 4.533; 16 -> 48: LSD 0.967, ViSQOL 3.128 | Good: no vocoder, STFT (1024 window, 512 hop) and power-law compression (alpha 0.2) move to JS; export the vector-field U-Net as one graph and run the ODE loop in JS. 4 midpoint steps = 8 evaluations, likely doubled by CFG (scale 1.5): 8-16 U-Net passes per clip (unverified) | not published (paper gives no RTF) |
| **AP-BWE** | VCTK speech | MIT / MIT (weights_LICENSE.txt) | 29.76 M params (survey); file size not published | checkpoints for 8/12/16/24 -> 48 and 2/4/8 -> 16 | VCTK 8 -> 48: LSD 0.87, ViSQOL 3.51 (Vocos-BWE paper table). Survey 16 -> 48: LSD 0.749, LSD-HF 0.902 (best), ViSQOL 3.367 | Good: ConvNeXt body on magnitude and phase spectra, STFT/iSTFT into JS (`SpectralFilter.fft` exists) | 18.1x real time on one CPU, 292x on an RTX 4090 |
| FLowHigh | VCTK speech | MIT / with code | 48.84 M + frozen BigVGAN vocoder | any -> 48 | Survey 8 -> 16: LSD 0.781, ViSQOL 4.652 (best); 16 -> 48: LSD 0.901, ViSQOL 3.556 (best) | Two graphs (flow + BigVGAN); mel front end in JS | RTF 0.0389 at 2 NFE, 0.1596 at 50 NFE (GPU) |
| FLowHigh for music (Universal Music, arXiv 2601.14356) | 425 h commercial music | not released | 35.4 M + BigVGAN | - | 4 kHz cutoff: LSD 1.55-1.58 | - | - |
| NU-Wave 2 | VCTK speech | BSD-3-Clause code; weights licence not stated | 1.71 M | 8-24 kHz -> 48 kHz | Survey 8 -> 16: LSD 1.453, ViSQOL 4.359; 16 -> 48: LSD 1.173, ViSQOL 2.653 | Diffusion loop; small net, easy export | "considerably higher" RTF than GAN class (survey, figure only) |
| mdctGAN | VCTK speech | LICENSE not SPDX-identified on GitHub; HF card says BSD | generator checkpoint 415 MB per ratio (2x/3x/4x/6x) | fixed ratios | none on repo | MDCT in JS, big generator | none |
| FastWave (arXiv 2026) | VCTK speech | MIT, weights on Google Drive | 1.3 M | 8-24 -> 48 | VCTK 8 -> 48: LSD 1.18 (4 NFE) | trivial net, 4 NFE | RTF 0.16 at 4 NFE (hardware not stated) |
| AudioSR | general incl. music | MIT code; weights **conflicting**: `haoheliu/audiosr_basic` tagged Apache-2.0, `haoheliu/wellsolve_audio_super_resolution_48k` tagged CC BY-NC 4.0 | 6.18 GB per checkpoint (fp32), 672 M params | any -> 48 | Music 8 -> 48 LSD-HF 1.59 (UniverSR table); VCTK 8 -> 48 LSD 1.61, ViSQOL 3.15 (Vocos-BWE paper) | Latent diffusion + VAE + vocoder, 50 DDIM steps: no | CPU RTF about 50 (sibling doc) |
| FlashSR | AudioSR-distilled, music + speech + SFX | **no licence**, demo only | 639 M | any -> 48 | Music 8 -> 48 LSD-HF 1.31 | three graphs, 5.12 s window | 0.36 s per 5.12 s on an A6000 |
| A2SB (NVIDIA) | music | **NVIDIA non-commercial** | not found | 4 kHz -> 22.05 kHz | in paper | - | - |
| SAGA-SR (ICASSP 2026) | general | no licence, **weights not uploaded** | DiT flow | - | none on repo | - | - |
| AudioLBM (NeurIPS 2025) | speech, audio, music | demo only | - | up to 192 kHz | 21.5 % better LSD than AudioSR on average | - | - |
| AERO | speech + music 11.025 -> 44.1 kHz | MIT | 36.36 M | fixed pairs | Survey 8 -> 16 LSD 1.094; 16 -> 48 LSD 1.046 (behind AP-BWE, FLowHigh) | spectral U-Net, STFT in JS | not published |

Survey table: arXiv 2605.16681 Table 6 (VCTK, all methods run from official code). It reports no music numbers. The only published music 8 -> 48 kHz comparison that includes an openly licensed model is UniverSR's own Table 1. That is self-reported, so measuring it is required, not optional.

## Why the shipped model gives -60 dB above Nyquist, and why this matters for the choice

HiFi-GAN-BWE was trained on VCTK with random cutoffs. An 8287 Hz tracker sample is a 4.1 kHz band-limited tone with 8-bit noise and often a single-cycle loop, unlike anything in VCTK. Every speech model in the table shares that gap. A stronger architecture alone (AP-BWE, FLowHigh) improves speech LSD by 0.1-0.3, but nothing shows it would regrow a bell or a bass above 4 kHz any better. UniverSR is the one released model whose training set contains isolated instruments (Good-sounds, MAESTRO piano) at 48 kHz. That is why it ranks first, and why AP-BWE is measured next to it as the speech control.

## Input-rate handling for both picks

Tracker rates are not 8/12/16/24 kHz. Resample the sample to 48 kHz first, then set `input_sr` to the largest supported rate at or below the native rate: 8287 Hz -> 8000, 11025 -> 8000, 16574 -> 16000, 22050 -> 16000. UniverSR low-passes the input to `input_sr / 2` itself. The band between that cutoff and the true Nyquist (4.0-4.14 kHz for 8287 Hz) is restored by the existing keep-in-band splice in `bandwidthExtension.ts`, which already replaces everything below the native Nyquist with the original. AP-BWE's fixed checkpoints are handled the same way. The loop-length rule from the sibling document (output rate = native x integer k) still applies afterwards.

## Measurement plan for the top two (UniverSR audio, AP-BWE 8k->48k), HiFi-GAN-BWE 05 as baseline

Offline, in Python, before any ONNX export, so the question "is the model good enough" is answered before integration work is spent. This needs one approved install and two downloads (listed at the end).

**Material**

- A. Full-band references (for LSD): `test-data/audio/dry-guitar.wav` (44.1 kHz real recording; take a 3 s phrase at 10.0-13.0 s), `public/samples/mt40/elec-piano.wav` and `public/samples/mt40/bass.wav` (44.1 kHz, 6 s). Precondition: each reference has energy above 8 kHz no more than 50 dB below its total. Drop any that fail, since some MT-40 samples may be band-limited at source. Degrade each the Amiga way: resample to 8287 Hz, quantise to 8 bit, no dither. That is the input. The original, resampled to 48 kHz, is the target.
- B. Real tracker samples (no reference): from `public/data/songs/mod/a sleep so deep.mod`, the eight already used in `enh-level-findings.md`: jstbass5, jstsnare1, jstdrumriff1, jstbell3, jstbellchord1, jsttom1, jstminor, jstharpsi1 (all 8287 Hz).

**Metrics** (all computed on the raw model output, before `regrowAbove`, so the model is judged on its own)

1. LSD-HF and full LSD vs the reference (set A only), 2048 FFT, hop 512, band native Nyquist to 20 kHz for LSD-HF.
2. Energy above the native Nyquist, dB relative to the input's top octave (0.4-0.8 N), per octave N-2N and 2N-4N (set A and B). This is the same measurement as `enh-level-findings.md`, so the -60 dB HiFi-GAN figure is directly comparable.
3. Harmonicity of the regrown band (set B tonal samples: bass, bell, bellchord, minor, harpsichord). Take the input's f0 from the shipped swift-f0, then compute the share of energy above N that lies within +-3 % of integer multiples of f0, against a random-comb baseline. Also report spectral flatness above N.
4. In-band preservation: correlation of the band below 0.9 N with the input (must stay at least 0.99, as now).
5. Time per second of 48 kHz output on CPU (torch, 1 thread) as an upper bound for the ONNX path.

**Pass bar for "stronger model" (all must hold)**

- Raw model energy in octave N-2N within 6 dB of the input's fitted slope on at least 6 of 8 samples. HiFi-GAN-BWE 05 is about 55 dB below that today.
- Harmonic share above N at least 2x the random-comb baseline on at least 4 of 5 tonal samples.
- LSD-HF on set A at least 0.3 lower than HiFi-GAN-BWE 05 on every reference.
- In-band correlation at least 0.99.
- Runtime: at most 2 s per second of output on 1 CPU thread for an offline Node step. Browser use additionally needs a WebGPU timing after export, measured separately.

If UniverSR passes and AP-BWE does not, music training is the lever: integrate UniverSR as an offline/opt-in path and keep the retrain-HiFi-GAN plan from the sibling document as the small always-on path. If both fail on set B but pass on set A, the problem is the tracker degradation itself (8-bit, single-cycle loops), and the retraining plan (sibling doc rank 1) is the only route.

## What the owner must approve before measurement

- Install into a scratch venv, not the repo: `pip install git+https://github.com/woongzip1/UniverSR.git` (pulls PyTorch, about 2 GB on disk) plus the AP-BWE repo clone.
- Download `woongzip1/universr-audio` `pytorch_model.bin` (229 MB, CC BY 4.0) from Hugging Face.
- Download the AP-BWE 8k->48k checkpoint from the authors' Google Drive (MIT; size not published).
- Licence decision for shipping UniverSR weights: CC BY 4.0 needs an attribution line, and its training set includes non-commercial datasets (see the caveat above).

## Sources

- UniverSR paper: https://arxiv.org/abs/2510.00771 (HTML: https://arxiv.org/html/2510.00771)
- UniverSR code (MIT): https://github.com/woongzip1/UniverSR
- UniverSR weights (CC BY 4.0, 229 MB): https://huggingface.co/woongzip1/universr-audio
- Survey with unified VCTK benchmark, Table 6: https://arxiv.org/abs/2605.16681 (HTML v3: https://arxiv.org/html/2605.16681v3)
- Survey's model list: https://github.com/ningyuan33/Awesome-Audio-Super-Resolution-Bandwidth-Extension
- AP-BWE (MIT code and weights, speed claims): https://github.com/yxlu-0102/AP-BWE
- Vocos-BWE paper with AP-BWE and AudioSR 8 -> 48 numbers: https://arxiv.org/abs/2603.07285
- FLowHigh: https://github.com/jjunak-yun/FLowHigh_code
- NU-Wave 2 (BSD-3-Clause): https://github.com/maum-ai/nuwave2
- mdctGAN: https://github.com/neoncloud/mdctGAN, weights https://huggingface.co/neoncloud/mdctGAN
- FastWave: https://github.com/Nikait/FastWave
- AudioSR: https://github.com/haoheliu/versatile_audio_super_resolution, weights https://huggingface.co/haoheliu/audiosr_basic (Apache-2.0 tag) and https://huggingface.co/haoheliu/wellsolve_audio_super_resolution_48k (CC BY-NC 4.0 tag)
- SAGA-SR (weights not uploaded): https://github.com/jakeoneijk/SAGA-SR
- FlashSR demo: https://jakeoneijk.github.io/flashsr-demo/
- AudioLBM demo: https://audiolbm.github.io/
- A2SB: https://github.com/NVIDIA/diffusion-audio-restoration
- Prior measurements: scratchpad `enh-level-findings.md` (session 634855228395), sibling research documents listed in the front matter.

Unverified: UniverSR runtime and CFG pass count (not published), AP-BWE checkpoint file size, whether the MT-40 references are truly full-band (checked by the precondition above).

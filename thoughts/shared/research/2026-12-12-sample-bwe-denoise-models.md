---
date: 2026-12-12
topic: Neural bandwidth extension and denoise for crushed tracker samples
status: research + offline prototype (no src/ changes)
---

# Sample bandwidth extension (BWE) and 8-bit denoise: model survey and offline test

Goal: regrow highs above the original Nyquist of low-rate 8-bit tracker samples (Amiga MOD, 8-21 kHz) up to 48 kHz, and remove 8-bit hiss, inside the browser with `onnxruntime-web` single-thread wasm (`src/lib/onnx/ortSession.ts`).

DEViLBOX is `GPL-3.0-or-later` (package.json), so MIT, Apache-2.0, GPL-3 and CC BY-SA 4.0 weights are all shippable; non-commercial (CC BY-NC) is not.

## Recommendation

- **BWE: HiFi-GAN-BWE model 05 (brentspell/hifi-gan-bwe, MIT).** 1.06 M params, 4.24 MB ONNX, exports cleanly (bit-exact to the PyTorch model, max diff 3e-7). Runs in onnxruntime-web 1.23.2 wasm 1 thread at **3.8 s per 1 s of 48 kHz output**. Adds +14 to +22 dB of energy above the original Nyquist on real MOD samples, the added band is tonal (low spectral flatness) and follows the in-band envelope (corr 0.93-0.99), in-band content unchanged (corr 1.00).
- **Denoise: none of the neural denoisers is safe on samples. Keep `resurrect.onnx` (the existing dequantizer) for 8-bit hiss.** DeepFilterNet3 (MIT/Apache, 8.6 MB ONNX, very fast) treats a snare as noise (-30 dB on the attack) and cuts bell/tom decays by 28-33 dB. With an attenuation limit it degenerates to a gain change. Rejected for drums and synth tones; speech-only tool.
- Chain for "Enhance All Samples": `resurrect` (dequantize at its current place) -> HiFi-GAN-BWE 05 -> 48 kHz sample.

## Candidates

| Model | License | Size | Rate in -> out | ONNX | Speed, 1 s sample | Measured on MOD samples | Verdict |
|---|---|---|---|---|---|---|---|
| **HiFi-GAN-BWE 05** (vctk+DNS noise aug.) | MIT | 4.24 MB ONNX (1.06 M params) | any (model linearly upsamples) -> 48 kHz | exported here; needs SAME-pad fix (below) | ORT-web wasm 1 thread: 3.77 s; ORT native 1 thread: 1.9 s | >Nyquist energy +21.7 / +14.0 / +16.8 dB (bell 8.3k / tom 11.1k / snare 20.9k); HF flatness 0.07-0.28; HF envelope corr 0.93-0.99; no tom pre-echo (-49.7 dB vs -37.7 sinc) | **Pick for BWE** |
| HiFi-GAN-BWE 10 (vctk, general) | MIT | 4.3 MB | same | same path | same | +19.8 / +5.1 / +7.0 dB; HF noisier (flatness 0.20-0.44) | Worse than 05 |
| HiFi-GAN-BWE 11/12/13 (8k/16k/24k specialist) | MIT | ~4.3 MB each | fixed 8/16/24 -> 48 | same path | same | not run | Not needed: MOD rates are not fixed |
| resurrect.onnx (already shipped) | in repo | 2.5 MB | same rate in/out | yes | ORT-web wasm 1 thread: 1.58 s per 48k s | >Nyquist energy unchanged (+0.1 to +0.4 dB); changes the signal at -53 to -57 dBFS (= 8-bit quantization noise level); corr 1.00 | Keep as dequantizer; it does no BWE |
| Deep Music Enhancer U-Net (serkansulun, ailia ONNX) | GPL-3 (commercial dual) | 226 MB (ResNet 220 MB) | 44.1 kHz, [B,2,8192] | yes (ailia, opset 11) | ORT native 1 thread: 7.8-12 s | +0.1 / +0.1 / +1.0 dB: nothing regrown on these cutoffs | Reject: size, speed, no gain |
| DeepFilterNet3 | MIT or Apache-2.0 | 8.6 MB ONNX (enc 2.0 + erb_dec 3.3 + df_dec 3.3) | 48 kHz only | official (`models/DeepFilterNet3_onnx.tar.gz`), needs STFT + ERB features in JS | nets only 0.018 s (ORT native) | snare attack -30 dB, bell/tom tail -28 / -33 dB, corr 0.72-0.79; atten limit 6/12 dB = flat -6/-12 dB on snare | Reject: speech model, eats drums and decays |
| AERO (slp-rl) | MIT | not checked (checkpoints on Google Drive) | music 11.025 -> 44.1 | not provided | not run | not run | Possible follow-up; Drive download, spectral U-Net + transformer, likely larger/slower |
| NVSR (haoheliu) | unstated | 99 M params | speech | no | not run | not run | Reject: speech, size, no license |
| AudioSR | CC-BY-NC weights (conflicting reports) | ~684 MB int8 to 5.9 GB | any -> 48 | no (diffusion) | minutes | not run | Reject: size, license, diffusion steps |
| Apollo (JusperLee) | CC BY-SA 4.0 | not checked | 44.1 music codec restoration | no | not run | not run | Possible follow-up for codec artefacts, not for BWE of 8 kHz samples |

Speeds are per 1 s of audio, single thread, on this Mac (M-series). Browser wasm on slower machines will be slower; a 31-sample MOD with ~15 s of total sample audio would take ~1 minute in the background for BWE.

## Test setup (offline prototype)

- Samples from `public/data/songs/mod/a sleep so deep.mod` (ProTracker M.K.), each written at the rate of its most-played period: `jstbell3` 8287 Hz, `jsttom1` 11084 Hz, `jstsnare1` 20864 Hz (8-bit).
- Reference = polyphase sinc resample to 48 kHz. Metrics: energy above 1.02 x original Nyquist relative to total; spectral flatness of the added band (1 = white noise, 0 = pure tones); correlation of the added-band energy envelope with the in-band envelope (transients stay aligned); energy in the 10 ms before onset (pre-echo / smear); correlation with the reference (in-band preservation).
- Scripts (scratch, not committed): MOD extractor, runner, ONNX export, `onnxruntime-web` node timing.
- The snare starts at sample 0, so its pre-echo figure is not meaningful; the tom is the transient check.

## Integration plan (for the owner of the enhancer pipeline)

1. Ship `public/models/enhancement/hifi-gan-bwe-05.onnx` (4.24 MB, MIT; keep the copyright line in a `LICENSES` note). Input `input` [1,1,n] float32 at 48 kHz, output `output` [1,1,n]; the graph already contains the receptive-field padding (6560 samples each side) and the final tanh.
2. The model expects its own pre-processing: **linear** interpolation from the sample's native rate to 48 kHz (PyTorch `interpolate(mode='linear', align_corners=False)`), not a sinc resampler. Feed the native-rate signal (before the AudioContext resample) so the model sees the real band edge. Output is always 48 kHz.
3. Order: resurrect (dequantize) -> linear upsample -> BWE. Reuse `createOrtSession`; run in chunks if memory matters (the receptive field is 13120 samples, so chunk with 6560 overlap each side).
4. Rate bookkeeping: the enhanced sample is 48 kHz; loop start/end scale by 48000 / native rate, and the playback path must play it at the right pitch (any path that writes back to 8-bit Amiga PCM at the native period discards the regrown band).
5. Do not ship DeepFilterNet3 for samples.

Export recipe (reproducible): `torch.jit.load(hifi-gan-bwe-05-cd9f4ca-vctk-48kHz.pt)`, wrap `_wavenet` with pad + tanh + slice as a scripted module, `torch.onnx.export(..., opset_version=17, dynamo=False)` with dynamic length, then rewrite every `Conv auto_pad=SAME_*` into explicit `pads` (ORT rejects SAME with dilation: "Dilation not supported for AutoPadType::SAME_UPPER"). 16 convs rewritten.

## Not verified

- No listening test. Metrics say the regrown band is harmonic and transient-aligned, but the model was trained on speech (VCTK); timbre on bass, pads and noise-like hihats is unheard.
- Loop seams after BWE (looped samples) not tested.
- Browser timing measured in node with onnxruntime-web wasm, not in Chrome; fp16/int8 quantization for speed not tried.
- AERO and Apollo not downloaded or run.

## Sources

- https://github.com/brentspell/hifi-gan-bwe (MIT, weights on cdn.brentspell.com)
- https://github.com/Rikorose/DeepFilterNet (MIT/Apache-2.0, `models/DeepFilterNet3_onnx.tar.gz`)
- https://github.com/serkansulun/deep-music-enhancer (GPL-3), ONNX via storage.googleapis.com/ailia-models/deep-music-enhancer/
- https://github.com/slp-rl/aero (MIT)
- https://github.com/haoheliu/ssr_eval (NVSR, 99 M params)
- https://github.com/haoheliu/versatile_audio_super_resolution, https://huggingface.co/aufklarer/AudioSR-MLX-8bit
- https://huggingface.co/JusperLee/Apollo (CC BY-SA 4.0)

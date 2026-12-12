---
date: 2026-12-12
topic: Stronger neural enhancement for old tracker samples (browser / ONNX Runtime Web)
status: research only (web survey + reading of current code; nothing run, nothing changed)
builds on: thoughts/shared/research/2026-12-12-sample-bwe-denoise-models.md (measured HiFi-GAN-BWE, DeepFilterNet3, resurrect)
---

# Neural sample enhancement: what would beat HiFi-GAN-BWE, and how to ship it

## Hardest finding first

**No published, redistributable model is trained for our problem.** Every small, fast, permissively licensed
bandwidth-extension model is a speech model trained on VCTK (HiFi-GAN-BWE, AP-BWE, FLowHigh, NovaSR, Vocos-BWE,
NU-Wave 2, NVSR). Every model with music evidence is either huge (AudioSR, FlashSR), non-commercial (A2SB),
unreleased (AudioLBM, the Universal Music FLowHigh variant), or trained on a different degradation (Apollo: MP3;
AERO: clean 4x low-pass of full mixes). None has seen 8-bit quantisation, baked-in sampler aliasing, 8-28 kHz
one-shots, or single-cycle loops.

That is why the shipped model regrows so little: `hifi-gan-bwe-05` is VCTK speech + DNS noise
(https://github.com/brentspell/hifi-gan-bwe). Swapping it for another off-the-shelf speech model will not give
"much more". The step change is **the same small model class retrained on synthetic Amiga degradation of
instrument one-shots**, plus deterministic stages around it (loop-exact rates, single-cycle path, declip, type
routing). A bigger generic model is the expensive way to get less.

## Ranked recommendations

| # | What | Licence | Size | Why this rank |
|---|---|---|---|---|
| 1 | **Retrain HiFi-GAN-BWE on Amiga-degraded music one-shots** (same architecture, same ONNX slot) | MIT (code, trainer included: `hifi-train`, custom dataset wrapper in `datasets.py`) | 4.2 MB ONNX, 1.06 M params (measured, sibling doc) | Only option that targets the real degradation. Zero integration work: export recipe, worker, loop handling already exist. Cost is training, not app code. |
| 2 | **Deterministic stages around the model** (no new model): integer-ratio output rate for sample-exact loops, Fourier path for single-cycle loops, A-SPADE declip, type router, 8-bit fold-back with normalise + noise shaping | own code | 0 MB | Certain gains, no licence or runtime risk. Fixes cases where any neural model makes things worse (chip loops, short loops). |
| 3 | **Measure the two ready music checkpoints before paying for training: AERO, then Apollo** | AERO: MIT (https://github.com/slp-rl/aero). Apollo: CC BY-SA 4.0, code and weights (https://github.com/JusperLee/Apollo, https://huggingface.co/JusperLee/Apollo) | AERO: unverified (Google Drive). Apollo: 66.5 MB `pytorch_model.bin`, 16.54 M params | One afternoon offline. If AERO's music 11.025->44.1 kHz checkpoint already beats HiFi-GAN-BWE on our metric, rank 1 becomes a fine-tune of AERO instead. Apollo is share-alike: redistributable, but the weights file and any fine-tune must stay CC BY-SA with attribution. |
| 4 | **Move to an STFT-domain GAN (AP-BWE / Vocos style) and retrain it on the same data** | AP-BWE: MIT for code and weights (https://github.com/yxlu-0102/AP-BWE) | parameter count unverified (not on the repo page) | Speed: AP-BWE claims 18.1x real time on one CPU core, 292x on an RTX 4090. HiFi-GAN-BWE measured here is 0.5x real time native, 0.26x in WASM. Do this only if rank 1 quality is right but the wait is too long. |
| 5 | Watch list, not shippable today: FlashSR, AudioLBM, A2SB, AudioSR, SonicMaster | see table | 0.3 GB to several GB | Best quality evidence on music, wrong size or wrong licence. |

Order of work: rank 3 measurement first (cheap, decides the base model), rank 2 in parallel (independent of
the model), then rank 1 training.

## Candidates

"Browser estimate" is per 1 s of 48 kHz output. Only the HiFi-GAN-BWE row is measured (sibling doc: ORT native
1.9 s, ORT-web WASM 1 thread 3.77 s, so WASM is about 2x native single thread on this Mac). Every other
figure is an **estimate** scaled from the paper's own speed claim with that 2x factor; none was run.

### Bandwidth extension

| Model | Trained on | Quality evidence | Size | Licence | ONNX feasibility | Browser estimate (WebGPU / WASM) | Verdict |
|---|---|---|---|---|---|---|---|
| HiFi-GAN-BWE 05 (shipped) | VCTK speech + DNS noise | sibling doc: +14 to +22 dB above Nyquist on 3 MOD samples; the task brief reports 3-6 dB on the song level. Reconcile in the measurement plan. | 4.2 MB | MIT | done | not tried / 3.8 s measured | Keep as architecture; retrain (rank 1) |
| AP-BWE | VCTK | Speech 8->48 kHz: LSD 0.87, ViSQOL 3.51 (table in arXiv 2603.07285) | unverified | MIT code + weights | STFT/iSTFT must move to JS (`SpectralFilter.fft` exists); ConvNeXt body exports cleanly | ~0.03-0.1 s / ~0.1-0.2 s | Architecture for rank 4; speech checkpoint usable for a timing test today |
| Vocos-BWE (arXiv 2603.07285, Mar 2026) | VCTK | LSD 0.85 / 0.80 / 0.74 and ViSQOL 3.51 / 3.53 / 3.69 at 8 / 12 / 16 -> 48 kHz; ties AP-BWE; AudioSR on the same test: LSD 1.61, ViSQOL 3.15 | 15 M params | code and licence not stated | same as AP-BWE | CPU RTF 0.0053 on 8 cores claimed; ~0.02 s / ~0.05-0.1 s | Template only; single-author, self-reported |
| NovaSR | MLS + VCTK speech, 100 h | none beyond the README | 52 KB | LICENSE file present, name unverified | trivial (a few Conv1d + Snake) | negligible | Reject as is: fixed 16 -> 48 kHz, speech. Proof that a tiny net can do BWE once trained on the right data |
| FLowHigh (ICASSP 2025) | VCTK | "state of the art LSD and ViSQOL" on speech, single Euler step | params unstated + BigVGAN 48 kHz vocoder | MIT | two graphs (flow transformer + BigVGAN); mel front end in JS | ~0.5-1.5 s / ~5-15 s (BigVGAN dominates) | Reject: speech weights; the music version is not released |
| FLowHigh for music (Universal Music, arXiv 2601.14356) | 425 h commercial catalogue | 4 kHz cutoff: LSD 1.55-1.58, FAD 0.15-0.18 vs 1D diffusion LSD 2.25, FAD 0.23 | 35.4 M + frozen BigVGAN | not released | - | - | Evidence that one-step flow works for music; nothing to ship |
| AERO | speech sets + music 11.025 -> 44.1 kHz | paper tables not fetched; speech 12->24 kHz LSD 0.77, ViSQOL 3.65 quoted in a later paper | unverified | MIT | spectral U-Net (HTDemucs family): move STFT out of the graph; Demucs ports show in-graph STFT, ScatterND and ConstantOfShape break the WebGPU provider | ~0.3-1 s / ~3-10 s | **Measure (rank 3)** |
| Apollo | MUSDB18-HQ + MoisesDB, MP3 24-128 kbit/s | Overall SDR 16.64 / SI-SNR 16.00 / ViSQOL 4.12 vs SR-GAN 14.07 / 12.85 / 3.29; no LSD | 16.54 M params, 66.5 MB | CC BY-SA 4.0 (training sets are research/non-commercial: derived-weights risk) | band-split RoFormer + TCN; STFT in JS | GPU 53 ms per 1 s (paper); ~0.2-0.5 s / ~2-6 s | **Measure (rank 3)**; wrong degradation, may add little at a 4 kHz cutoff |
| FlashSR | AudioSR teacher, music + speech + effects | Music LSD 1.78 / 1.70 / 1.45 at 4 / 8 / 12 kHz vs AudioSR-100 steps 2.01 / 1.85 / 1.86; listening score 3.56 vs 3.28 (ground truth 3.80) | 258 M LDM + VAE + BigVGAN vocoder, over 1 GB | **none stated** on repo or weights | three graphs; fixed 5.12 s window (fits samples well) | 0.36 s per 5.12 s on an A6000; ~2-6 s per window / minutes | Blocked: no licence, size. Best one-step music evidence found |
| AudioSR | large mixed audio | reference baseline everywhere; LSD known not to track perceived quality | 0.7 to 5.9 GB (sibling doc) | code MIT; weights licence not stated | diffusion loop, 50 DDIM steps | 8.19 s per 5.12 s on an A6000; CPU RTF 50 (arXiv 2603.07285) | Reject for the browser |
| AudioLBM (NeurIPS 2025) | speech, audio, music | 21.5 % LSD and 3.05 % ViSQOL better than AudioSR on average | - | demo page only, no code found | - | - | Watch |
| A2SB (NVIDIA) | 44.1 kHz music, 4 kHz -> 22.05 kHz | music LSD/ViSQOL tables in paper | not found | **NVIDIA non-commercial** (code and weights) | - | - | Reject: licence |
| SonicMaster | music, 19 degradations, text-controlled flow model | paper | large | HF mirror lists Apache-2.0 (unverified) | - | - | Watch; mastering of mixes, not one-shots |
| NU-Wave 2, mdctGAN, NVSR | VCTK | older speech baselines; NVSR music LSD 2.4 in the FlashSR table (worse than AudioSR) | NVSR 99 M | not verified | - | - | Reject: superseded, speech |

### Diffusion vs GAN cost

- Multi-step diffusion (AudioSR, A2SB): RTF 1.6 on an A6000 for AudioSR at 50 steps, RTF 50 on CPU. Out of reach in a tab.
- One-step distilled diffusion / flow (FlashSR, FLowHigh): RTF about 0.07 on an A6000, but still a 250 M-class latent model plus a 100 M-class vocoder. Feasible on WebGPU only as a several-hundred-MB download.
- Feed-forward GAN (HiFi-GAN-BWE, AP-BWE, Vocos-BWE, Apollo): 1-20 M parameters, real time or better on CPU. The only class that has a WASM fallback.
- WebGPU is not automatically faster for us: Chrome's own guidance says small audio workloads can be cheaper on WASM because of per-call GPU transfer cost (https://developer.chrome.com/blog/io24-webassembly-webgpu-1). Samples are 0.1-3 s. Pad to a few fixed lengths so shaders are not recompiled per sample.
- Free speed before any new model: the 3.77 s figure is WASM with **1 thread**. The page is cross-origin isolated, so 4 threads are available; not measured.

### Neural codecs as restorers (DAC, EnCodec, Vocos, BigVGAN)

Not recommended as a stage. A codec is trained to reproduce its input: a band-limited, noisy sample comes out
band-limited, with codec artefacts and new phase on top, and a looped sample loses seam continuity. Codec
decoders and vocoders earn their place only as the last block of a generative restorer (AudioSR, FlashSR and
FLowHigh all end in a HiFi-GAN/BigVGAN vocoder). Licences for reference: DAC weights MIT
(https://github.com/descriptinc/descript-audio-codec); EnCodec weights CC BY-NC and Vocos/BigVGAN MIT are from
memory, **unverified in this session**.

### Denoise and dequantisation

- No neural model for audio bit-depth expansion of music was found (the neural bit-depth literature is images). The published audio work is sparsity-based consistent dequantisation (Zaviska, Rajmic, Mokry; music at 2-8 bits). `dequantize8Bit.ts` is already this idea (spectral gate + projection back into the +/-0.5 LSB cell). Keep it.
- Generic neural denoisers are speech tools: DeepFilterNet3 cut a snare attack by 30 dB (sibling doc). Do not retry that class.
- The noise that matters most is not rounding noise; it is aliasing and sampler hiss baked into the sample. Only a model trained on that degradation can remove it. That is rank 1: put quantisation, zero-order-hold aliasing and sampler noise into the training degradation, and denoise comes with the BWE model.

### Declipping

Classical A-SPADE is still at or above neural declippers on music by SNR; neural wins are reported on harshly
clipped speech (DDD, arXiv 2401.03650; survey arXiv 2005.10228). Use A-SPADE in the worker, only when the sample
has runs of 3 or more frames at +127 / -128. No model.

### Source separation

Not worth it. Tracker samples are already single instruments; separation only helps sampled breakbeats and
chord stabs. HTDemucs in the browser is 166-316 MB per graph and about 3x real time on WebGPU, "much slower"
without it (https://github.com/bakkot/demucs-js, https://pypi.org/project/demucs-onnx/). Type-aware treatment
needs a label, not stems: see the router below.

### Stereo widening / ambience

Skip for samples. A sample stays mono; width is a mixer decision and already has its own handling. Nothing
neural is justified here.

## Pipeline proposal

One 16-bit master per sample, two outputs derived from it.

| Stage | Method | Model | Without WebGPU |
|---|---|---|---|
| 0. Classify | DSP features: loop length, spectral flatness, attack time, pitch from the shipped `swift-f0` (135 KB). Classes: single-cycle/chip loop, drum/noise, bass, sustained/pad, long sampled phrase | none (the 87 MB CED tagger in `public/models/ced` is a later option if DSP labels prove too crude) | same |
| 1. Declip | A-SPADE, only when clipping detected | none | same |
| 2. Dequantise | existing `dequantize8Bit` | none | same |
| 3a. Single-cycle and short loops (loop under ~1024 frames) | **No neural.** FFT of exactly one loop period, zero-pad the spectrum, inverse FFT at k x length. Exact, periodic by construction | none | same |
| 3b. Everything else | BWE + de-alias + denoise | retrained HiFi-GAN-BWE (rank 1); AERO or AP-BWE-style if measurement says so | WASM, 4 threads; same model. The existing DSP band replication stays as the failure fallback |
| 4. Per-class strength | drums: full regrown band, transient kept; bass: regrown band low-shelved, nothing added below native Nyquist; pads: full; phrases: full. This is the hook for the strength-driven boost another agent is adding | none | same |
| 5a. 16-bit path | store at native rate x k, 16-bit, in the `.dbx` | - | - |
| 5b. 8-bit Amiga path | fold back from the master: low-pass to the target Nyquist, normalise to full 8-bit scale with the instrument volume lowered to match, requantise with noise shaping | none | same |

### Loop-safe processing

- **Output rate = native rate x integer k, not a fixed 48 kHz.** k = round(48000 / native). Loop start and end become k x the original frame numbers, sample-exact, and the loop period stays an integer. At a fixed 48 kHz an 8287 Hz loop of L frames becomes L x 5.792 frames: the seam lands between samples and a short loop is detuned. Cheapest realisation: upsample by k and hand that to the model as if it were 48 kHz. The model then sees a pitch view at most a few percent off (8287 x 6 = 49722 Hz, 3.6 %). To be measured, not assumed.
- The existing seam handling in `extendBandwidth` (loop body rendered with its own tail before and its own start after) is the right method and carries over to any feed-forward model. Context must be at least the model's receptive field; for STFT models that is 2-3 frames each side.
- Ping-pong loops are currently excluded from loop-aware rendering. Render them as an unrolled forward+reverse period and fold back, or leave them on stage 3a/plain upsample.
- Deterministic models only in the looped path. A stochastic sampler (diffusion, flow with a random prior) gives a different regrown band on each side of the seam.
- Pitch check after every model: fundamental before and after within 1 cent.

### What the 8-bit Amiga path can and cannot gain

Stated plainly, because it limits the owner's first goal:

- A sample written back to chip RAM at the same length and rate (`UADEEngine.setInstrumentSample(ptr, bytes)`) has the same Nyquist. **None of the regrown band survives.** Gains there are in-band only: declip, alias and hiss removal, full-scale normalisation, noise-shaped requantisation.
- Normalisation is the reliable part: a sample that peaks at 25 % of full scale uses 6 of its 8 bits; scaling the dequantised master to full scale and lowering the instrument volume recovers up to 12 dB of noise floor. Limit: volume has 65 steps.
- Regrown band on real Paula needs a higher sample rate: store the sample at 2x and play it one octave lower in the pattern. Limits: period floor 113 on OCS (about 31.4 kHz PAL), 128 KB sample length, doubled chip RAM, and every note of that instrument must be transposed. This is an exporter feature, not an enhancer stage, and a decision for the owner.

## Training plan for rank 1 (outline)

- Degradation chain per training pair: 48 kHz 16-bit one-shot -> random rate 8-28 kHz with a period-correct resampler (include no-filter decimation so aliasing is baked in) -> optional sampler noise and clipping -> 8-bit quantise -> the app's own pre-processing (dequantise, linear upsample). Target: the 48 kHz original.
- Data, licences **unverified** unless marked: Freesound CC0 one-shots (cleanest), Slakh2100 synthesised stems, FSD50K (per-clip CC licences), renders of DEViLBOX's own synth engines (owned, unlimited, exactly the instrument families trackers used). NSynth is CC BY 4.0 but 16 kHz, so it cannot teach anything above 8 kHz: not usable. MUSDB18-HQ and MoisesDB carry research/non-commercial terms: avoid.
- Cost: bwe-05 was 200 K iterations. A fine-tune from bwe-05 on a rented GPU is a guess of 1-3 days; not verified. This is an owner decision (money and a GPU outside this machine).
- Export path, SAME-pad fix and worker are already proven for this architecture (sibling doc).

## Risks

- **Hallucinated highs.** A generative band on a bass or a sine-like lead is audible as fizz. Mitigation: per-class strength, regrown band always follows the in-band envelope (already measured for the current model), strength knob stays.
- **Licences.** Apollo is share-alike and trained on non-commercial stems; FlashSR has no licence at all; A2SB is non-commercial; AudioSR weights are unlicensed. Only MIT models (HiFi-GAN-BWE, AP-BWE, AERO, FLowHigh) are clean, and their speech weights are the weak part. Own-trained weights on CC0/own data remove the question.
- **Training is the main cost and is unproven.** Rank 1 could still under-deliver on noise-like material (hihats) where the missing band is not predictable from the low band. The rank 3 measurement and a small pilot (10 K iterations) bound that before the full run.
- **WebGPU provider gaps.** In-graph STFT, ScatterND and ConstantOfShape have broken Demucs exports on the WebGPU provider (https://huggingface.co/monteslu/htdemucs-web-onnx, https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx). Keep STFT in JS and keep WASM as a first-class path, not an afterthought.
- **Download size.** 87 MB (CED) is the largest model shipped today. Anything above that needs lazy loading and an owner yes.
- **Metric trap.** LSD does not track perceived quality (stated in the AudioSR paper). Energy above 8 kHz rewards noise. Both need the perceptual metric and a listening pass beside them.
- **.dbx growth.** 16-bit at native x k is roughly 12x the bytes of the 8-bit original per sample.

## Measurement plan

Extend `/private/tmp/claude-501/s/634855228395/scratchpad/bwe-measure.mts` (node + onnxruntime-web WASM, MOD
sample extraction, band energy at the loudest 4096 window); the scratchpad is not durable, so move the script
into the repo's tools before relying on it.

1. **Brightness vs Paula (existing style).** Per sample and per song: energy above 4.3 kHz and above 8 kHz, enhanced vs linear upsample vs the A1200 Paula render of the original. Target: enhanced is at or above the Paula render above 8 kHz on every sustained sample (the calibration in `src/engine/__tests__/enhancedModIsBrighter.test.ts`). This also settles the "+14 to +22 dB per sample" vs "3-6 dB" disagreement between the sibling doc and the current report: same script, same cut-offs, both numbers in one table.
2. **Ground truth set (new).** 30-50 clean 48 kHz 16-bit one-shots across the five classes, degraded with the rank 1 chain at 8287 / 11084 / 16574 / 20864 / 27928 Hz, enhanced, compared with the original:
   - LSD and LSD-HF (above the native Nyquist only);
   - **ViSQOL audio mode** (Google, 48 kHz, score 1-4.75; https://github.com/google/visqol, licence unverified) run offline, never in the app;
   - in-band correlation below 0.9 x native Nyquist, pass at 0.99 or higher;
   - pre-echo: energy in the 10 ms before onset (the sibling doc's tom check);
   - spectral flatness of the added band per class (tonal classes must stay low).
3. **Loop checks.** Seam: spectral flux across the wrap vs the median flux inside the loop, pass at 1.5x or lower. Period: autocorrelation over three concatenated loop passes, peak at exactly k x original loop length. Pitch: `swift-f0` before/after within 1 cent.
4. **Runtime.** Per 1 s of output in real Chrome through the worker: WASM 1 thread, WASM 4 threads, WebGPU, each for 0.1 s / 1 s / 3 s inputs, first call and warm call separately.
5. **Candidates through the same table**, in order: shipped bwe-05 (baseline), AERO music checkpoint, Apollo, AP-BWE 8/12/16 -> 48 speech checkpoints (timing and a quality sanity check), then each retrained checkpoint.
6. **Listening.** Owner A/B on localhost with three songs (one chip-loop heavy, one drum heavy, one pad heavy). No metric replaces this.

## Measurement 2026-12-12

Plan step 1, plus AERO and Apollo through the same harness. Offline Python on CPU, 2 threads. The script was `scratchpad/neural-measure/scripts/measure.py`; the scratchpad was deleted after this run. Numbers only, no listening.

**Inputs.**
- MOD: 50 samples of 1024 bytes or more from `a sleep so deep.mod` (11), `break the box.mod` (16) and `world class dub.mod` (23). Each is signed 8-bit at 8363 Hz and 1 s or shorter.
- Clean set, with a ground truth: `tr707-snare`, `tr707-hihat-open`, `tr707-crash` (public/data/samples/tr707) and `bass`, `elec-piano`, `organ` (public/samples/mt40). Each was degraded to 8363 Hz with 8-bit quantisation, then compared with the 44.1 kHz original.

**Methods.**
- `lin`: linear upsample to 48 kHz. This is the model input.
- `paula`: zero-order hold. It stands in for the Paula stair-step and its images.
- `hifi`: shipped `hifi-gan-bwe-05.onnx` alone.
- `hifi+16`: the same plus the shipped `REGROWN_BOOST_DB = 16` highpass boost above the native Nyquist.
- `aero`: musdb checkpoint `aero-nfft=512-hl=256`, run 11025 -> 44100.
- `apollo`: HF `JusperLee/Apollo`, fed a 44.1 kHz resample.

**Metrics.** Every output was resampled to 44.1 kHz.
- share8k: energy above 8 kHz relative to total.
- regrown: energy above 1.05 x native Nyquist.
- LSD / LSD-HF: against the clean original. LSD-HF covers the band above native Nyquist only.

Values are medians, with [min, max] in brackets.

| method | MOD share8k dB | MOD at/above Paula | clean share8k dB | clean LSD | clean LSD-HF | CPU s per 1 s | size | licence (checked) |
|---|---|---|---|---|---|---|---|---|
| lin | -41.3 [-64.5, -28.1] | - | -40.0 | 1.29 | 1.38 | - | - | - |
| paula (ZOH) | -21.5 [-40.3, -12.5] | - | -20.6 | 1.60 | 1.72 | - | - | - |
| hifi (model alone) | -33.5 [-42.4, -21.5] | 2 / 49 | -32.9 | **1.17** | **1.25** | 1.02 | 4.2 MB ONNX | MIT (per sibling doc, not re-read) |
| hifi+16 (shipped) | **-18.0** [-26.8, -8.6] | **41 / 49** | -17.6 | 1.65 | 1.79 | 1.02 | 4.2 MB | as above |
| AERO | -54.2 [-68.4, -38.4] | 0 / 49 | -49.5 | 1.66 | 1.76 | 0.25 | 77.9 MB fp32 generator (19.4M params) | MIT, repo LICENSE |
| Apollo | about -63 [-82, -56] (11 samples, one song) | 0 / 11 | -52.8 | 1.44 | 1.48 | 68 | 66.5 MB (16.5M params) | CC BY-SA 4.0, repo LICENSE |

The MOD "at/above Paula" count has 49 rows, not 50: one sample has no energy above 8 kHz in any method. Apollo ran only on `a sleep so deep.mod` and the clean set, because it needs 68 s per 1 s of output.

**What the numbers say.**
- **AERO and Apollo regrow nothing from an 8363 Hz source.** Their output has less energy above 8 kHz than the plain linear upsample: AERO is 13 dB lower and Apollo is about 20 dB lower. Both models were trained on 11-16 kHz-plus inputs (codec or band-limited music). A 4.2 kHz band edge is out of their distribution, and they treat it as content to keep dark. On the clean set, their low LSD-HF on `bass`, `elec-piano` and `organ` (0.2-0.4) only means "dark like the dark original". On the bright drums (`tr707-hihat-open` reference -5.4 dB, `crash` -12.8 dB) they are the worst of all methods (LSD-HF 2.6-3.7).
- **The shipped model alone regrows 5-6 dB (median) over linear.** On the clean set it is the most faithful method (LSD 1.17), but it stays about 12 dB under the Paula render.
- **The +16 dB boost puts it at Paula level** (-18.0 vs -21.5 dB median, 41 of 49 samples at or above). The cost is fidelity: on the clean set the LSD rises to 1.65, the same as Paula's 1.60. On the clean drums, hifi+16 is the closest method to the reference share8k (hihat -10.8 vs -5.4, crash -10.7 vs -12.8, snare -15.1 vs -26.8). On the dark tonal samples it over-brightens by 15-27 dB (bass -31.0 vs -56.7), as Paula does.

**The +14..22 dB vs 3-6 dB gap.** Both figures are true. They use different baselines:
- **Linear-upsample baseline.** Same window method as `bwe-measure.mts`: band dB at the loudest 4096 window, enhanced vs linear. Here hifi+16 is **+16.0 dB above 4.3 kHz (range +4.1..+32.6) and +21.9 dB above 8 kHz**. This is the sibling doc's +14..22 dB, reproduced.
- **Model alone.** The raw model on the same baseline gives +2.4 dB above 4.3 kHz and +5.5 dB above 8 kHz. This is the "3-6 dB" in the `REGROWN_BOOST_DB` comment.
- **Consequence.** The large number measures model plus boost against a near-empty linear baseline. The small number measures the model alone. Against the Paula render, which is the baseline the app must beat, the model alone is 12 dB short and model plus boost is 3.5 dB ahead.

**Recommendation: keep the current model and boost, and retrain (rank 1).** Do not switch to AERO or Apollo.
- AERO and Apollo are darker than the input at this source rate.
- Apollo also costs 68x real time on CPU and is CC BY-SA.
- AERO is 18x larger, for no gain.
- The fixed +16 dB shelf is a calibration stand-in. It over-brightens tonal and bass samples by the same amount it fixes drums. A model trained on the 8-28 kHz degradation chain should replace both the model and the boost.

## Not verified

- Nothing was downloaded or run in this session; every browser timing except the HiFi-GAN-BWE row is an estimate.
- Parameter counts and file sizes for AERO and AP-BWE; AERO's music metrics; whether AERO's music checkpoint is in the Drive folder.
- Licences of EnCodec, Vocos, BigVGAN, NovaSR, ViSQOL, SonicMaster and all training datasets (stated from memory or from one mirror).
- Whether a hosted FlashSR licence exists elsewhere; whether AudioLBM code has appeared.
- The integer-k rate trick's effect on model quality.
- Training time and cost.
- Not covered for lack of budget: a dedicated search on neural music declipping code, and on 2026 music-specific tiny BWE models beyond those listed.

## Sources

- HiFi-GAN-BWE: https://github.com/brentspell/hifi-gan-bwe , https://pypi.org/project/hifi-gan-bwe
- Apollo: https://arxiv.org/html/2409.08514v2 , https://github.com/JusperLee/Apollo , https://huggingface.co/JusperLee/Apollo/tree/main
- AERO: https://github.com/slp-rl/aero
- AP-BWE: https://github.com/yxlu-0102/AP-BWE
- Vocos-BWE: https://arxiv.org/html/2603.07285v1
- NovaSR: https://github.com/MaxMax2016/NovaSR
- FLowHigh: https://arxiv.org/abs/2501.04926 , https://github.com/jjunak-yun/FLowHigh_code
- FLowHigh for music (Universal Music): https://arxiv.org/html/2601.14356v1
- FlashSR: https://arxiv.org/html/2501.10807v1 , https://github.com/jakeoneijk/FlashSR_Inference
- AudioSR: https://arxiv.org/pdf/2309.07314 , https://github.com/haoheliu/versatile_audio_super_resolution
- AudioLBM: https://arxiv.org/abs/2509.17609 , https://AudioLBM.github.io/
- A2SB: https://research.nvidia.com/labs/adlr/A2SB , https://github.com/nvidia/diffusion-audio-restoration , https://arxiv.org/pdf/2501.11311
- SonicMaster: https://arxiv.org/html/2508.03448v3 , https://huggingface.co/TuneLab/SonicMaster
- BWE survey (2026): https://arxiv.org/pdf/2605.16681
- DAC: https://github.com/descriptinc/descript-audio-codec
- Declipping: https://arxiv.org/html/2401.03650v1 , https://arxiv.org/pdf/2005.10228 , https://arxiv.org/pdf/2210.15228
- Dequantisation: sparsity-based audio dequantisation (Zaviska, Rajmic, Mokry), found via search, primary URL not fetched; image bit-depth BitNet https://arxiv.org/pdf/1910.04397
- Demucs in the browser: https://github.com/bakkot/demucs-js , https://huggingface.co/monteslu/htdemucs-web-onnx , https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx , https://pypi.org/project/demucs-onnx/ , https://github.com/timcsy/demucs-web
- WebGPU vs WASM for small audio workloads: https://developer.chrome.com/blog/io24-webassembly-webgpu-1
- NSynth: https://magenta.tensorflow.org/datasets/nsynth

# STANDALONE-SILENT-VOICES grouping (2026-12-08)

G1 bank-preset types DeltaMusic1Wasm, DeltaMusic2Wasm, DigMugWasm, InStereo2Wasm, SonicArrangerWasm
  ToneEngine -> InstrumentFactory bank group -> format voice (DeltaMusic1Synth ...) + setPresetParams.
  Cause: (a) factory never sets voice.instrumentId (stays 0), (b) configKeyboardCopy.playOnKeyboardCopy
  returns when inst.synthType !== k.synthType ('DeltaMusic1WasmSynth' vs 'DeltaMusic1Synth'). With no song
  loaded the key returns before noteOn. (c) preset params captured once at creation -> an editor edit
  (instrument.parameters) never reaches the next key. presetBankKeyboard.test.ts only covers the
  song-less path by accident (store empty) - it predates configKeyboardCopy.
G2 picker types with an existing per-note format voice: InStereo1Wasm (InStereo1Synth, configKeyboardCopy),
  JxsWasm (JxsSynth), DavidWhittakerWasm (DavidWhittakerSynth), FutureComposerWasm (FCSynth, itself silent).
  Cause: ToneEngine default -> isWholeSongSynth -> instrument = null. Fix: route like G1 (voice + bank params).
G3 QuadraComposerWasm, SoundFxWasm: WholeSongKeyboardSynth posts noteOn to the engine, but with no module
  loaded the engine has no instrument. Fix: load a config/template copy first (configKeyboardCopy pattern).
G4 no keyboard path and no C note routine: ActivisionPro, Axs, BeRoTracker, Buz, Dss, FaceTheMusic, Gmc, Kdm,
  Monotone, Oktalyzer, Piece, RonKlaren, SoundControl, SoundFactory2, Synthesis, T0ast, Voices8, Voodoo.
  ToneEngine -> isWholeSongSynth -> null. Needs the Actionamics template-preview per format (template module,
  one-note grid edit via the format's exporter, set_instrument_param). Templates exist for activisionPro,
  faceTheMusic, gmc, monotone, soundControl, soundFactory, synthesis; none for the rest.
  Buz/Kdm "sound" in the table = tail bleed (identical peak/rms with SoundFx).
  Voodoo dialog: VoodooWasmSynth joined WHOLE_SONG_SYNTH_TYPES in 91dc4f68d3 (13:00); table measured before,
  so it now returns null (silent, no dialog) like the rest of G4.
G5 FCSynth, MedleySynth, SteveTurnerSynth: own voice classes, causes not investigated yet.

## Classification of the 26 picker replayer types (owner scope change 2026-12-08)

Rule: SAMPLE-ONLY = replayer instrument struct holds a PCM sample plus volume/finetune/loop and nothing else.
Anything with per-instrument envelopes, arp/vibrato tables, wave/sample sequencing or synthesis stays (SYNTH).

| Type | Class | Evidence (replayer source) |
|------|-------|----------------------------|
| DssWasmSynth | SAMPLE-ONLY | dss.c DssSample: start, length, loop, fine_tune, volume, frequency, data |
| GmcWasmSynth | SAMPLE-ONLY | gmc.c GmcSample: data, length, loop_start/length, volume |
| OktalyzerWasmSynth | SAMPLE-ONLY | oktalyzer.c OktSample: length, repeat, volume, mode (bit depth) |
| QuadraComposerWasmSynth | SAMPLE-ONLY | quadracomposer.c QcSample: length, loop, volume, control_byte, fine_tune |
| SoundFxWasmSynth | SAMPLE-ONLY | soundfx.c SfxSample: addr, length, volume, loop |
| KdmWasmSynth | SAMPLE-ONLY | kdm_engine.c Wave: start, length, loop, finetune, name (vibrato/sines are engine-global, not per instrument) |
| Voices8WasmSynth | SAMPLE-ONLY | voices8.cpp Song: sampleStart/sampleLen per slot only |
| FaceTheMusicWasmSynth | SYNTH (borderline) | FtmSample is plain, but the replayer runs SEL sound-effect scripts on the voice; kept per "extra replayer features stay" |
| ActionamicsWasmSynth | SYNTH | sample/wave lists, envelope, arpeggio, vibrato tables |
| ActivisionProWasmSynth | SYNTH | per-instrument envelopes + vibrato |
| AxsWasmSynth | SYNTH | axs.cpp Inst: oscillators, ExpEnv amp/filter, LinEnv pitch, LFOs, biquad |
| BeRoTrackerWasmSynth | SYNTH | Instrument env[5] with interpolation modes, NNA |
| BuzWasmSynth | SYNTH | Buzzic synth voices (no PCM) |
| DavidWhittakerWasmSynth | SYNTH | volume/frequency sequences per instrument |
| FutureComposerWasmSynth | SYNTH | FC wave tables + vol/freq sequences |
| InStereo1WasmSynth | SYNTH | waveform + envelope/arpeggio tables |
| JxsWasmSynth | SYNTH | JayTrax wave synth |
| MonotoneWasmSynth | SYNTH | PC-speaker square tone generator, no PCM |
| PieceWasmSynth | SYNTH | piece.cpp part: envelope levels, vibDepth/Speed/Grow/Delay, detune |
| RonKlarenWasmSynth | SYNTH | arpeggio + vibrato + envelope |
| SoundControlWasmSynth | SYNTH | instrument envelopes + sample sequencing |
| SoundFactory2WasmSynth | SYNTH | synth instrument opcodes |
| SoundMonWasmSynth | SYNTH | BP SoundMon synth waves, ADSR, LFO, EG tables |
| SynthesisWasmSynth | SYNTH | wave synthesis + envelopes |
| T0astWasmSynth | SYNTH | synth tracker oscillators |
| VoodooWasmSynth | SYNTH | Voodoo Supreme synthesizer instruments |

SYNTH rows other than AXS, BeRo, Piece, FTM, KDM, Voices8 classified from known format design plus file layout; struct fields not re-read (unverified).
Missing editor features: not audited (no budget left); next row.

# Which instrument fields a saved preset keeps (2026-12-25)

Source: `InstrumentConfig` (153 fields), `InstrumentMetadata`, `SampleConfig` in `src/types/instrument/defaults.ts`.
Code: `src/lib/presets/presetConfig.ts`, used by hand-saved and harvested presets.
Rule: everything is kept except the fields under "Not saved". A new synth block needs no edit.

Before, `savePreset` kept 13 fields: name, type, synthType, oscillator, envelope, filter, filterEnvelope, tb303,
wavetable, effects, volume, pan, parameters.

## Sound settings, kept (139)
name, type, synthType, oscillator, envelope, filter, filterEnvelope, pitchEnvelope, harmonicity, modulationIndex, modulationEnvelope, modulation, modulators, tb303, wavetable, harmonicSynth, upRoughSoftsynth, granular, superSaw, polySynth, organ, drumMachine, tr909, chipSynth, pwmSynth, stringMachine, formantSynth, furnace, wobbleBass, dubSiren, oscBass, crushBass, sonarPing, radioRiser, subSwell, spaceLaser, v2, v2Speech, sam, narrator, pinkTrombone, dectalk, synare, wam, mame, buzzmachine, rdpiano, mdaEPiano, mdaJX10, mdaDX10, braids, plaits, elements, rings, lace, vibeHost, tulle, bass303, dfdAcid, miniTone303, atek303, fm1dub, dubplate, kwasub, loafbreaker, fm1amb, chordism, monk, amsynth, raffo, calfMono, setbfree, synthv1, klystrack, monique, vl1, talNoizeMaker, aeolus, fluidsynth, sfizz, zynaddsubfx, zynaddsubfxXml, hively, klysPresetId, pretracker, sawteeth, fmplayer, eupmini, gtUltra, sf2, jamCracker, soundMon, sidMon, digMug, fc, deltaMusic1, deltaMusic2, sonicArranger, inStereo2, inStereo1, fred, tfmx, hippelCoso, hippelSt, robHubbard, steveTurner, sidmon1, octamed, davidWhittaker, futurePlayer, symphonie, ronKlaren, synTracker, aProSys, amigaHybrid, sunTronic, geonkick, startrekkerAM, tunefish, oidos, wavesabre, xrns, modularSynth, sunvoxModular, superCollider, openWurli, rebirth303, rebirth808, rebirth909, opl3, dx7, effects, volume, pan, defaultOctave, monophonic, lfo, parameters, auPluginName

Also kept, stored on the instrument but not in the type: setbfreeNativePatch, calfMonoNativePatch, talNativePatch,
raffoNativePatch, synthv1NativePatch. The factories load that patch as the base of the voice.

Kept in `metadata`: keyEnvelope, originalEnvelope, panningEnvelope, autoVibrato, fadeout, sampleMap, multiSamples, modPlayback, envelopes, displayType, mlSynthConfig

## Sample or binary data, kept
sample, drumKit, rawBinaryData, sunvox, metadata.multiSamples, typed arrays inside any block.
Kept in `sample`: audioBuffer, url, multiMap, baseNote, detune, loop, loopType, loopStart, loopEnd, sustainLoop, sustainLoopType, sustainLoopStart, sustainLoopEnd, sampleRate, reverse, playbackRate, slices, sliceConfig

- Bytes are stored as tagged base64 (`typedJson.ts`); plain JSON made `{}` of them.
- A sample is stored once: the bytes, not also its data address. Loading rebuilds the address.
- Limits: 1,000,000 characters for a preset saved by hand, 100,000 for a harvested one. Above that, or when a sample is
  only a `blob:` address, nothing is saved; a hand save says why.

## Tied to the song or the slot, not saved
| Field | Why |
|---|---|
| id, isLive, color, manualInstrumentType, bridgeSlotId, uadeChipRam | belong to the slot; the instrument a preset is loaded on keeps its own |
| uade, chiptuneModule, loadError | a whole song file, and the state of one load; UADESynth and ChiptuneModule are refused with a message |
| metadata: bank, emptySound, protrekkr303Unit, importedFrom, preservedSample, preservedSynth, transformHistory, mlSongData, mlInstIdx, fpInstrPtr, rjpSample, soundFactoryInstrument, soundFactoryPitch, loadedVolume, hippelKeySeq, keyNoteShift | import history and places in the song |
| sample: uadeSamplePtr, uadeSampleLength, fpInstrPtr, fpIsWavetable, fpSampleSize, sourceInstrumentId, sliceStart, sliceEnd | place in the song file, origin of a slice |
| amigaHybrid.patch, synTracker.block, sf2.instIndex, parameters.sonixIndex | index in the song; the target keeps its own |
| sample, when parameters.cinter is 1 | rendered again from the parameters |
| parameters.sampleUrl, on a Sampler that has `sample` | the same audio a second time |

## Cannot be made portable
gtUltra wavePtr, pulsePtr, filterPtr, speedPtr and synTracker.vibratoWave point into tables of the song. The numbers are
kept; in another song they name other tables. Presets saved before this change hold only the 13 fields.

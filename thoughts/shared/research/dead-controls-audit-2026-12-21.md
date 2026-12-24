---
date: 2026-12-21
topic: Controls, lanes, MIDI maps and wiring that are offered but do nothing
ledger: DEAD-CONTROLS-AUDIT (thoughts/spot/todos.md)
status: PARTIAL. 28 of 297 synth types measured on 2026-12-24; see "Update" and "Resume"
---

# Dead controls audit

Read-only audit. No product code was changed. Measuring test: `src/__tests__/ci/deadControlsProbe.test.ts`
(does nothing unless `DEAD_CONTROLS_OUT` is set).

Evidence labels:
- **measured**: rendered offline, compared with an identical unedited render.
- **chain**: followed in code from control to result, with file and line.
- **static**: a name comparison only. A lead, not a verdict.

## Update 2026-12-24 (deadctl2)

**28 of 297 synth types have a measured verdict on the current source.** 31 were attempted: Oidos and OidosSynth were
skipped (Oidos hung the earlier run), DrumKit was silent. This replaces the synth rows of the table below; findings
5 and 6 there describe source that has since been fixed. Results: `test-data/dead-controls.jsonl` (git-ignored).

Measured on more than one setting: notes held, next note, built with the value, and again with switches on and amounts
up. "Dead" means sample-identical at both ends in every case, and the missing read was found in code. No product code
was changed. The probe was checked against the factory before 9b9479b1cd: it reports the 8 dead SuperSaw knobs again.

Confirmed dead (measured and read in code; `src/lib/automation/layoutLanes.ts` UNUSED lists the same knobs):

| Synth | Controls | Cause |
|---|---|---|
| PolySynth | envelope attack, decay, sustain, release; portamento | The panel writes `polySynth.*`. `createPolySynth` (ToneJSSynthFactory.ts) plays the top-level envelope and takes only voice type and voice count from the block |
| PWMSynth | filter envelope amount, key tracking; filter envelope attack, decay, sustain, release | `createPWMSynth` never reads them |
| FormantSynth | F1, F2, F3, bandwidth, brightness, vowel morph rate | `morphedVowel` (CommunitySynthFactory.ts) reads only vowel, target and amount |
| Wavetable | morph modulation amount, morph LFO rate | `getCurrentMorphPosition` (WavetableSynth.ts) returns the base position; no LFO exists |
| ChipSynth | vibrato delay | `chipVibrato` (ToneJSSynthFactory.ts) reads only speed and depth |

Leads, cause not confirmed:
- Wavetable morph position, filter envelope decay and release, envelope decay and sustain: identical. The voice code does read envelope decay and sustain, so the probe may be at fault.
- Organ key click: identical here, but the code reads it and superSawAndOrganKnobsAreHeard.test.ts covers it.
- MetalSynth envelope release, TR808 accent level (the probe note has no accent), about 22 UpRoughSoftsynth parameters (perhaps other sound kinds or effects that are off).
- PolySynth steal mode: no reader found by search in src/engine, not measured.
- Listed as unused in layoutLanes.ts, not measured here: Sampler and Player `sample.playbackRate`, and most GranularSynth knobs. DrumMachine kick tone is listed and measured identical; snare tone is listed but the probe does not play the snare.

Leads closed on 2026-12-24 (unreadknobs2). None of these three needed wiring; the probe settings hid them:
- MetalSynth envelope release: read. The metal voice has no sustain, so release is heard only on a note that ends before
  its decay is over. Test: "Metal: Release is heard on a note that ends before its decay" in toneSynthKnobs.test.ts.
- TR808 accent level: read (`accentGain` in src/engine/io808/createIO808Instrument.ts), for accented hits only. Existing
  test: "accent level acts on accented hits only" in tr808KnobsReachEngine.test.ts.
- UpRoughSoftsynth: every knob is read. The parallel, sub and fx knobs act only while their switch (or Sub Reinforcement)
  is on, some only for one kind of the effect. Test: everySoftsynthKnobIsRead.test.ts in src/engine/uprough/__tests__.

New finding, open: Wavetable filter envelope release (`filterEnvelope.release`) has no reader. `triggerRelease` in
src/engine/WavetableSynth.ts leaves the filter where it is. This confirms part of the first lead above.

Preset loudness after the twenty knobs were wired, in dB against the old source (level over 1.5 s, presets that move
more than 1 dB on any of three notes; `list` = the preset list of the synth, `factory` = factory presets). PolySynth,
Wavetable and the tonal ChipSynth presets do not change; the ChipSynth noise presets differ by up to 3 dB on every render.

| Synth | Preset | C3 | C4 | C5 |
|---|---|---|---|---|
| PWMSynth | list Hollow | -0.1 | +2.6 | -6.4 |
| PWMSynth | list Resonant PWM | -0.4 | -1.6 | -2.6 |
| PWMSynth | list Choir | +0.4 | -0.0 | +1.3 |
| PWMSynth | list Mono PWM | -0.1 | -0.5 | -1.4 |
| PWMSynth | list Thick | -0.1 | -1.4 | -1.2 |
| FormantSynth | DEFAULT | +1.8 | +2.5 | -2.9 |
| FormantSynth | list Vowel A | +1.8 | +2.5 | -2.9 |
| FormantSynth | list Vowel E | +5.4 | +3.4 | +4.5 |
| FormantSynth | list Vowel I | +6.5 | +6.6 | +2.1 |
| FormantSynth | list Vowel O | +3.9 | +5.0 | +5.6 |
| FormantSynth | list Vowel U | +5.2 | +4.6 | +1.9 |
| FormantSynth | list A to E Morph | +1.7 | +1.0 | -1.6 |
| FormantSynth | list Choir | +1.1 | +0.7 | -1.4 |
| FormantSynth | list Robot | +6.8 | +2.3 | +7.1 |
| FormantSynth | list Talking | +1.6 | +3.0 | +6.9 |
| FormantSynth | list Whisper | +4.2 | +4.9 | +5.6 |
| FormantSynth | list Square Vocal | +0.9 | +4.1 | -1.5 |
| FormantSynth | list Vocal Bass | +6.2 | +2.6 | -0.8 |
| FormantSynth | list Vocal Lead | +6.3 | +6.7 | +4.6 |
| FormantSynth | list Alien | +5.2 | +12.2 | +4.0 |
| FormantSynth | list Angelic | +1.4 | +0.9 | +1.7 |
| FormantSynth | list Opera | +0.4 | +0.6 | -1.6 |
| FormantSynth | list Wide Vowel | +1.7 | +1.8 | +0.2 |
| FormantSynth | list Narrow Vowel | +5.6 | +6.2 | -0.6 |
| FormantSynth | list Vowel Sweep | +2.0 | -2.5 | -7.2 |
| FormantSynth | list Vocal Pluck | +4.7 | +5.3 | +6.4 |
| FormantSynth | factory Robot Talk | +5.5 | +5.7 | +4.0 |
| FormantSynth | factory Ethereal Choir | +1.9 | +0.6 | +1.8 |

Not faults, or no verdict: WobbleBass LFO rate acts only with sync free. SuperSaw filter envelope release needs filter
sustain above 0. TR909 and DrumMachine: only one drum was played. PluckSynth and NoiseSynth are random. Pan is not
judged. Generic oscillator, envelope and filter fields on synths with their own editor are probably not drawn.

## Coverage

| Area | Checked | Not checked |
|---|---|---|
| Synth types, sound measured | 9 of 297 rendered and compared (TB303, MonoSynth, Synth, FMSynth, ToneAM, PluckSynth, SuperSaw, PolySynth, Organ); 5 silent in the probe, so no verdict (Furnace, FurnaceOPN, FurnaceOPM, FurnaceOPL, FurnaceOPLL); 2 could not be created (DuoSynth, ChiptuneModule). Synare, Vital and CZ101 in trial runs only | The rest are queued, see Resume |
| Synth lanes and MIDI names, static | 76 of the 246 types in the parameter map matched to a `set()` body | 170 types not matched to a file |
| Drum pad XY map | chain for the route; static for all dotted names; measured only for the synths above | Pad filter rows (target `pad`): work in code, unmeasured |
| Hand-made editor panels (not drawn from a declared layout) | Only through the config they write | Whether each drawn control writes the key it shows |
| Master effects | Earlier audit of 29 September reused | 94 commits touching effects since then not reviewed. The tool needs the live page, so it was not run |
| Dub deck | Earlier tests reused (`dubBusKnobReachability`, about 90 knobs) | Nothing newly measured |
| Instrument effects | Nothing newly measured | All |
| Master chain | Earlier tests reused | Nothing newly measured |
| Global, mixer, dub and whole-song lanes | Handler dispatch read in `AutomationPlayer.applyParameter` | Not measured |
| Store actions | Name references of all actions, 172 without a reference | Only those named below were confirmed a second time |
| Engine and manager methods | 925 scanned, 87 without a caller by name | Dynamic calls not ruled out |
| Events with writer or listener only | Scanned; those named below confirmed | List of events used inside one file not examined |

Limits of the probe: one note, velocity 0.8, so accent and slide are not exercised; mono sum, so pan is not judged;
long release tails may fall outside the window, so `envelope.release` zeros are not reported as dead.

## Findings, most noticeable first

### 1. Automation lanes and MIDI knobs do nothing on the Tone.js synths (measured)

Synth, MonoSynth, FMSynth, ToneAM, SuperSaw, PolySynth, Organ: every offered lane and MIDI name, at both ends,
gives a sample-identical render, held and on the next note. PluckSynth cannot be judged (its excitation is random).

Chain: `AutomationPlayer.applyParameter` (lines 321-338) calls `instrument.set(lastSegmentOfId, value)` and returns.
A Tone.js node's `set` takes an object, not a name and a value, so the call is ignored. The switch for Tone.js synths
below it is reached only when an instrument has no `set`. MIDI has the same fault: `flushSynthUpdates` in
`parameterRouter.ts` tries the object form only if the first call throws, and it does not throw.
For Organ the result is measured but the exact branch was not traced.

Likely fix: one shared adapter that turns the lane name and 0-1 value into the editor's config path and units, used by
lanes, MIDI and XY. Medium.

### 2. Knob recording has no writer (known, chain)

`ManualOverrideManager.setOverride` has no caller. Recording alone will not be enough: playback goes through finding 1.
A recorded curve is accepted, as measured, by:

| Synth | Accepts | Ignores |
|---|---|---|
| TB303 | cutoff, resonance, envMod, decay, tuning, waveform, volume | distortion, delay time/feedback/mix, reverb size/mix (not tested with those effects switched on); accent is conditional |
| Synare (trial run) | tune, cutoff, resonance, decay | fine, oscillator 2, filter envMod, sustain, sweep, noise |
| Vital (trial run) | volume | every other lane |
| Synth, MonoSynth, FMSynth, ToneAM, SuperSaw, PolySynth, Organ | none | all |

For other synths, use the static appendix as a first guess until they are measured.

### 3. Drum pad X/Y does nothing for most synths (chain; measured where listed)

Pitch bend and modulation wheel (`useMIDIStore.ts` 666, 706) reach `applyDrumPadAxis` in `parameterRouter.ts`, which
sends the full dotted name, for example `synare.filterCutoff`, straight to the synth and skips the route table.
The map contains 109 distinct dotted names; none of them occurs as a quoted string in `src/engine`. A synth that takes names
apart at the dot (static: ModularSynth, SunVoxModular, V2) could still differ.
Measured without effect: Synth, MonoSynth, SuperSaw, PolySynth, Synare, Vital. FMSynth and ToneAM have plain names but fail through finding 1.
Measured working: TB303, CZ101. Working in code, unmeasured: the pad filter used by every unmapped type.
The `log`, minimum and maximum settings of a row are also ignored unless the row is `raw`.

Fix: strip or route the name, small, but useless for Tone.js synths before finding 1.

### 4. Four send buses are in the manual, but have no control (chain)

Manual chapter "37-send-return-buses" (`src/data/manualChapters.ts`) promises four send knobs per channel. The engine is
initialised (`ToneEngine.ts` 646), but `setChannelSendLevel`, `addSendBusEffect`, `removeSendBusEffect` and
`setSendBusEffects` (`useMixerStore.ts` 1420-1479) are called from nowhere outside the store.
Fix: build the controls (large) or remove the chapter (small). Owner decision.

### 5. SuperSaw: 8 dead knobs (measured and chain)

Voices, mix, stereo spread, filter envelope amount, and filter envelope attack, decay, sustain, release.
`createSuperSaw` (`ToneJSSynthFactory.ts` 265-345) reads only detune, envelope and filter type, cutoff, resonance. Medium.

### 6. Organ: 4 dead controls (measured and chain)

Percussion on, percussion volume, vibrato depth, key click: never read by `createOrgan` (`ToneJSSynthFactory.ts` 406 on).
Rotary on/off acts only when the instrument is created again. All nine drawbars work live. Medium.

### 7. PolySynth editor (measured, cause open)

- Envelope attack, decay, sustain and release have no effect at creation; the factory does not read them.
- Voice count and portamento showed no effect, but the single-note test does not exercise them.
- After any edit the instance is made again, and the held AND the next note measured silent. This may be a probe
  artefact of the re-creation. **Not verified in the app.**

### 8. FM and AM: modulation envelope decay and sustain (measured, cause open)

FMSynth and ToneAM `modulationEnvelope.decay` and `.sustain`, and ToneAM `.release`, change nothing. May be a unit or
default-value property. All other controls of these two, and of Synth and MonoSynth, work.

### 9. Shortcuts that report success and do nothing (chain)

- Impulse Tracker scheme, Ctrl+C (centre cursor, `useTrackerInput.ts` 665) and Ctrl+H (row highlight, 1381): events have no listener.
- Count-in (`useGlobalKeyboardHandler.ts` 547, `follow.ts` 46-49) shows "Count-in: ON"; no playback or record code reads `countInEnabled`.

Small for the first two, medium for count-in.

### 10. State that nothing can set (chain)

- `multiRecEnabled`, `multiEditEnabled` (`useEditorStore`; read by `useNoteInput` 57-107): never true.
- `showQueueCountdown` (`useLiveModeStore`), GT Ultra `dawGridSnap` and `dawSelection`: no caller for the setters.
- `useWorkbenchStore.gridSize`: the canvas uses its own constants.
- `useDJStore.cueMode`, `setPadDubSend`, `moveChannelInsertEffect`, `seekToGlobalRow`: no caller.
- `masterTuning`, `asidDeviceAddress`, `webusbStereo`: saved, unused, not offered to the user.
- `devilbox:load-dexed-preset` and `devilbox:load-helm-preset` have a listener (`DexedHardwareUI.tsx` 135, `HelmHardwareUI.tsx` 139) and no sender.
- `EffectParameterEditor.tsx` 225-245 "Coming Soon" section: no effect parameter is marked that way, so it never shows.

### Leads, not verdicts

- Vital volume measured nearly silent at both 0 and 1 in the trial run.
- DuoSynth ("Value must be within [0, 1], got: -1") and ChiptuneModule ("got: 1.4") fail to be created in the probe. Not checked in the app.
- Shared parameter lists give lanes a synth may not have: FM operator lanes on SCSP, MAMEVFX, MAMEDOC, MAMESWP30, CZ101, MAMEYMF271, MAMEYMOPQ, Buzz4FM2F; the PSG list on many MAME chips.
- Methods without a caller by name: MIDI note output and clock (`MIDIManager` 551-632), `C64SIDEngine` 508 `setDubSendAmount`, `SIDDubSynths` 307-351, `PedalboardEngine` 266.

## Already in the ledger, not re-investigated

LOG-FREQUENCY-KNOBS-SIBLINGS, DUB-SIREN-ECHO-CUT, WOBBLEBASS (finished), LME-INSTRUMENT-BACK-NOT-LIVE,
HWUI-TOGGLE-LEFTOVERS, the 808 knobs (1ce01c4cac). The September effects audit lists 15 silent Buzz effects whose WASM
was never built, and level faults at defaults; neural amps were measured wrongly there (93935b4dd) and need a new run.

## Reserved and unwired, keep

Draft pages in `src/components/drafts`, `ManualOverrideManager`, uncalled editor actions (sample reverse, normalize,
invert, revert; Hively undo and redo; drum pad layers; position editing for Klys, MusicLine and TFMX).

## Resume

The sweep is resumable and stops by itself after 9 minutes (about 30 synths). Repeat until its log says `finished`.
Wait until `/private/tmp/claude-501/s/230174831930/scratchpad/deadctl2.rc` exists, remove it and its `.log`, then in the repo run:

`~/.claude/bin/buildq --light --purpose "deadctl2: sweep" --result /private/tmp/claude-501/s/230174831930/scratchpad/deadctl2.rc -- nice -n 19 npx tsx tools/dead-controls-sweep.ts --minutes 9`

- Summary: `python3 test-data/dead-controls-summary.py test-data/dead-controls.jsonl`. One synth again: add `--only <type>`.
- A synth over 180 seconds is stopped and recorded as `timeout`; `skipped`, `silent`, `fallback` and `crashed` are not verdicts.
- Lanes, MIDI names and drum pads are not in this sweep (DEAD_CONTROLS_PARTS=lane,midi,xy). Then: instrument effects, dub deck, master chain.

## Appendix: static comparison of lane names with the synth's own file

"named N of M" counts the automatable lanes whose last name part occurs anywhere in the file with the synth's `set()`.
A missing name may be handled in a base class or a constants file, and a present name may still be ignored.

| Synth | set() | Named | Not found |
|---|---|---|---|
| Aeolus | AeolusSynth.ts:380 | 0 of 8 | drawbar1,drawbar2,drawbar3,drawbar4,drawbar5,drawbar6,percussion,vibrato |
| Amsynth | AMSynthSynth.ts:491 | 1 of 8 | harmonicity,attack,decay,attack,decay,sustain,volume |
| Bass303 | Bass303Synth.ts:202 | 16 of 16 |  |
| Braids | BraidsSynth.ts:375 | 35 of 35 |  |
| Buzzmachine | BuzzmachineSynth.ts:153 | 1 of 8 | osc1Wave,osc1PW,osc2Wave,mix,filterCutoff,filterReso,ampAttack |
| CZ101 | CZ101Synth.ts:414 | 1 of 24 | fmALG,fmFB,panning,fmOp0TL,fmOp0AR,fmOp0DR,fmOp0SL,fmOp0RR,fmOp0DT,fmOp0MULT,fmOp1TL,fmOp1AR,fmOp1DR,fmOp1SL,f |
| Chordism | ChordismSynth.ts:141 | 1 of 16 | chord_spread,chord_rotation,detune,width,morph_index,morph_intensity,vib_depth,vib_speed,filter_resonance,driv |
| D50 | D50Synth.ts:441 | 11 of 16 | decay,lfoRate,lfoDepth,brightness,tone |
| DECtalk | DECtalkSynth.ts:201 | 3 of 3 |  |
| DX7 | DX7Synth.ts:495 | 16 of 16 |  |
| DavidWhittakerSynth | DavidWhittakerSynth.ts:52 | 1 of 4 | relative,vibratoSpeed,vibratoDepth |
| DeltaMusic1Synth | DeltaMusic1Synth.ts:36 | 0 of 14 | volume,attackStep,attackDelay,decayStep,decayDelay,sustain,releaseStep,releaseDelay,vibratoWait,vibratoStep,vi |
| DeltaMusic2Synth | DeltaMusic2Synth.ts:36 | 0 of 2 | pitchBend,volume |
| DigMugSynth | DigMugSynth.ts:37 | 1 of 6 | waveBlend,waveSpeed,arpSpeed,vibratoSpeed,vibratoDepth |
| DrumKit | DrumKitSynth.ts:410 | 3 of 8 | decay,snappy,decay,tone,accent |
| DubSiren | DubSirenSynth.ts:221 | 15 of 15 |  |
| Elements | ElementsSynth.ts:318 | 44 of 44 |  |
| FCSynth | FCSynth.ts:127 | 4 of 10 | atkLength,atkVolume,decLength,decVolume,sustVolume,relLength |
| FluidSynth | FluidSynthSynth.ts:251 | 0 of 2 | volume,pan |
| FredSynth | FredSynth.ts:146 | 13 of 16 | attackVolume,decayVolume,releaseVolume |
| Furnace | FurnaceSynth.ts:100 | 2 of 24 | fmALG,fmFB,fmOp0TL,fmOp0AR,fmOp0DR,fmOp0SL,fmOp0RR,fmOp0DT,fmOp0MULT,fmOp1TL,fmOp1AR,fmOp1DR,fmOp1SL,fmOp1RR,f |
| FuturePlayerSynth | FuturePlayerSynth.ts:104 | 1 of 14 | attackRate,attackPeak,decayRate,sustainLevel,sustainRate,sustainTarget,releaseRate,pitchMod1Delay,pitchMod1Shi |
| GTUltraSynth | GTUltraSynth.ts:118 | 7 of 7 |  |
| Geonkick | GeonkickSynth.ts:67 | 13 of 13 |  |
| HarmonicSynth | HarmonicSynth.ts:265 | 8 of 8 |  |
| HippelCoSoSynth | HippelCoSoSynth.ts:118 | 1 of 4 | vibratoSpeed,vibratoDepth,vibratoDelay |
| HivelySynth | HivelySynth.ts:289 | 8 of 8 |  |
| InStereo1Synth | InStereo1Synth.ts:35 | 0 of 14 | volume,portamentoSpeed,vibratoDelay,vibratoSpeed,vibratoLevel,sustainPoint,sustainSpeed,egMode,adsrLength,adsr |
| InStereo2Synth | InStereo2Synth.ts:36 | 0 of 14 | volume,portamentoSpeed,vibratoDelay,vibratoSpeed,vibratoLevel,sustainPoint,sustainSpeed,egMode,adsrLength,adsr |
| JamCrackerSynth | JamCrackerSynth.ts:109 | 1 of 4 | phaseDelta,isAM,hasLoop |
| KlysSynth | KlysSynth.ts:73 | 0 of 28 | attack,decay,sustain,release,volume,pulseWidth,finetune,slideSpeed,cutoff,resonance,vibratoSpeed,vibratoDepth, |
| Lace | LaceSynth.ts:322 | 56 of 56 |  |
| MAMEVFX | VFXSynth.ts:537 | 2 of 24 | fmALG,fmFB,fmOp0TL,fmOp0AR,fmOp0DR,fmOp0SL,fmOp0RR,fmOp0DT,fmOp0MULT,fmOp1TL,fmOp1AR,fmOp1DR,fmOp1SL,fmOp1RR,f |
| MdaDX10 | MdaDX10Synth.ts:284 | 16 of 16 |  |
| MdaEPiano | MdaEPianoSynth.ts:335 | 12 of 12 |  |
| MdaJX10 | MdaJX10Synth.ts:343 | 24 of 24 |  |
| ModularSynth | ModularSynth.ts:198 | 0 of 2 | volume,pan |
| Monique | MoniqueSynth.ts:736 | 4 of 8 | filter1Reso,filter1Dist,envAttack,envRelease |
| Monk | MonkSynth.ts:134 | 1 of 16 | head_size,breath,glide,vibrato,vibrato_rate,level,pitch_bend,attack,decay,sustain,release,unison_detune,voice_ |
| MusicLineSynth | MusicLineSynth.ts:116 | 1 of 2 | subsong |
| OPL3 | OPL3Synth.ts:257 | 16 of 16 |  |
| OctaMEDSynth | OctaMEDSynth.ts:177 | 1 of 1 |  |
| Oidos | OidosSynth.ts:188 | 14 of 24 | bSpread,bLow,bHigh,filterQ,freqScale,noiseAmount,noiseBand,stereoSpread,vibratoDepth,vibratoRate |
| OidosSynth | OidosSynth.ts:188 | 14 of 24 | bSpread,bLow,bHigh,filterQ,freqScale,noiseAmount,noiseBand,stereoSpread,vibratoDepth,vibratoRate |
| OpenWurli | OpenWurliSynth.ts:191 | 5 of 5 |  |
| PinkTrombone | PinkTromboneSynth.ts:330 | 3 of 8 | frequency,intensity,tipPosition,tipDiameter,volume |
| Plaits | PlaitsSynth.ts:345 | 23 of 23 |  |
| PreTrackerSynth | PreTrackerSynth.ts:46 | 1 of 1 |  |
| RaffoSynth | RaffoSynth.ts:356 | 24 of 24 |  |
| Rings | RingsSynth.ts:280 | 24 of 24 |  |
| RobHubbardSynth | RobHubbardSynth.ts:143 | 4 of 4 |  |
| SetBfree | SetBfreeSynth.ts:457 | 20 of 24 | leslieHornLevel,leslieDrumLevel,leslieHornSpeed,leslieDrumSpeed |
| Sfizz | SfizzSynth.ts:395 | 10 of 10 |  |
| SidMon1Synth | SidMon1Synth.ts:127 | 13 of 13 |  |
| SidMonSynth | SidMonSynth.ts:174 | 7 of 7 |  |
| SonicArrangerSynth | SonicArrangerSynth.ts:44 | 8 of 8 |  |
| SoundMonSynth | SoundMonSynth.ts:40 | 8 of 8 |  |
| SpaceLaser | SpaceLaserSynth.ts:160 | 15 of 15 |  |
| StartrekkerAMSynth | StartrekkerAMSynth.ts:107 | 0 of 12 | waveform,attackTarget,attackRate,decayTarget,decayRate,sustainCount,releaseRate,vibratoAmplitude,attack2Target |
| SunVoxModular | SunVoxModularSynth.ts:500 | 0 of 2 | volume,pan |
| SunVoxSynth | SunVoxSynth.ts:174 | 0 of 2 | volume,pan |
| SuperCollider | SuperColliderSynth.ts:152 | 0 of 2 | volume,pan |
| SymphonieSynth | SymphonieSynth.ts:106 | 1 of 8 | tune,fineTune,noDsp,multiChannel,loopStart,loopLen,sampledFrequency |
| Synare | SynareSynth.ts:209 | 14 of 16 | fine,color |
| SynthV1 | SynthV1Synth.ts:674 | 28 of 32 | out1Panning,out1Width,out1Volume,def1Pitchbend |
| TFMXSynth | TFMXSynth.ts:164 | 1 of 2 | subsong |
| TalNoizeMaker | TalNoizeMakerSynth.ts:771 | 29 of 32 | chorusWet,ringMod,noiseVolume |
| Tulle | TulleSynth.ts:208 | 13 of 13 |  |
| TunefishSynth | TunefishSynth.ts:180 | 0 of 24 | globalGain,genBandwidth,genNumHarmonics,genDamp,genVolume,genDetune,genFreq,noiseAmount,lpFilterCutoff,lpFilte |
| UADESynth | UADESynth.ts:89 | 2 of 2 |  |
| V2 | V2Synth.ts:232 | 9 of 24 | transpose,color,level,transpose,detune,level,resonance,resonance,balance,attack,decay,sustain,attack,decay,dep |
| VL1 | VL1Synth.ts:463 | 1 of 2 | pan |
| WAM | WAMSynth.ts:617 | 1 of 2 | pan |
| WaveSabreSynth | WaveSabreSynth.ts:261 | 0 of 16 | waveform,pulseWidth,cutoff,resonance,filterType,filterEnvAmount,fmAmount,feedback,ampAttack,ampDecay,ampSustai |
| Wavetable | WavetableSynth.ts:243 | 6 of 8 | tablePosition,morphSpeed |
| ZynAddSubFX | ZynAddSubFXSynth.ts:465 | 28 of 32 | delayWet,delayTime,delayFeedback,eqMid |

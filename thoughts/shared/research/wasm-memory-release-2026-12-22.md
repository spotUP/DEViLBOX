# Engines that keep their WebAssembly memory after a song is replaced

Date: 2026-12-22. Ledger row: WASM-MEMORY-NOT-RELEASED. Source: reading of the code and a test with a fake `AudioWorkletNode`. Memory in Chrome was not measured.

## Path from "song replaced" to the engine

1. `withSongLoad` -> `unloadSong` (`src/lib/song/songLifecycle.ts`): stops the transport and the replayer. Engines are stopped, not disposed.
2. `applySong` (`src/lib/song/applySong.ts`): `disposeAllInstruments()` ends the instruments' own synth nodes.
3. Before the fix nothing followed. An engine singleton was disposed only in its own `getInstance()`, when the AudioContext changed. Each format opened left one worklet node and its wasm memory alive until the page closed.
4. Now `applySong` calls `releaseSongEngines(song)` (`src/engine/replayer/NativeEngineRouting.ts`). It disposes every entry of `liveEngines` (`src/engine/wasm/WASMSingletonBase.ts`) except the engine the new song plays on and the engines marked `outlivesSong`.

Exception: while the DJ engine exists nothing is released, because DJ decks play on the same singletons.

Related faults fixed in the same place:

- An engine disposed while its files loaded still made a node afterwards, which nobody could end (`WASMSingletonBase.initialize`, `SunTronicSongEngine.initialize`).
- `ready()` and a pending module load of a disposed engine never settled.
- MusicLine, StartrekkerAM and V2M had their own copy of `dispose()`; they now call `super.dispose()`, which ends the node with `endWorklet`.

## Song engines

"Released" means: disposed when a song that does not use it is opened. The line is where the node is made (or the class, when a shared helper makes it).

| Engine | File | Line | Before | Now |
|---|---|---|---|---|
| ActionamicsEngine | `src/engine/actionamics/ActionamicsEngine.ts` | 84 | kept | released |
| ActivisionProEngine | `src/engine/activisionpro/ActivisionProEngine.ts` | 93 | kept | released |
| ArtOfNoiseEngine | `src/engine/artofnoise/ArtOfNoiseEngine.ts` | 57 | kept | released |
| AsapEngine | `src/engine/asap/AsapEngine.ts` | 57 | kept | released |
| AxsEngine | `src/engine/axs/AxsEngine.ts` | 79 | kept | released |
| AyletEngine | `src/engine/aylet/AyletEngine.ts` | 58 | kept | released |
| BdEngine | `src/engine/bd/BdEngine.ts` | 65 | kept | released |
| BeRoTrackerEngine | `src/engine/berotracker/BeRoTrackerEngine.ts` | 79 | kept | released |
| BuzEngine | `src/engine/buz/BuzEngine.ts` | 79 | kept | released |
| Cinter4Engine | `src/engine/cinter4/Cinter4Engine.ts` | 66 | kept | released |
| CpsycleEngine | `src/engine/cpsycle/CpsycleEngine.ts` | 59 | kept | released |
| DavidWhittakerEngine | `src/engine/davidwhittaker/DavidWhittakerEngine.ts` | 105 | kept | released |
| DeltaMusic1Engine | `src/engine/deltamusic1/DeltaMusic1Engine.ts` | 77 | kept | released |
| DeltaMusic2Engine | `src/engine/deltamusic2/DeltaMusic2Engine.ts` | 74 | kept | released |
| DigMugEngine | `src/engine/digmug/DigMugEngine.ts` | 77 | kept | released |
| DssEngine | `src/engine/dss/DssEngine.ts` | 76 | kept | released |
| EaglePlayerEngine | `src/engine/eagleplayer/EaglePlayerEngine.ts` | 95 | kept | released |
| EupminiEngine | `src/engine/eupmini/EupminiEngine.ts` | 73 | kept | released |
| FCEngine | `src/engine/fc/FCEngine.ts` | 69 | kept | released |
| FaceTheMusicEngine | `src/engine/facethemusic/FaceTheMusicEngine.ts` | 75 | kept | released |
| FmplayerEngine | `src/engine/fmplayer/FmplayerEngine.ts` | 101 | kept | released |
| FredEngine | `src/engine/fred/FredEngine.ts` | 65 | kept | released |
| FredReplayerEngine | `src/engine/fred-replayer/FredReplayerEngine.ts` | 95 | kept | released |
| FutureComposerEngine | `src/engine/futurecomposer/FutureComposerEngine.ts` | 77 | kept | released |
| FuturePlayerEngine | `src/engine/futureplayer/FuturePlayerEngine.ts` | 94 | kept | released |
| GeonkickEngine | `src/engine/geonkick/GeonkickEngine.ts` | 142 | kept | kept on purpose |
| GmcEngine | `src/engine/gmc/GmcEngine.ts` | 79 | kept | released |
| GmeEngine | `src/engine/gme/GmeEngine.ts` | 65 | kept | released |
| HippelCoSoEngine | `src/engine/hippelcoso/HippelCoSoEngine.ts` | 68 | kept | released |
| HippelStEngine | `src/engine/hippelst/HippelStEngine.ts` | 56 | kept | released |
| HivelyEngine | `src/engine/hively/HivelyEngine.ts` | 140 | kept | released |
| InStereo1Engine | `src/engine/instereo1/InStereo1Engine.ts` | 80 | kept | released |
| InStereo2Engine | `src/engine/instereo2/InStereo2Engine.ts` | 80 | kept | released |
| IxalanceEngine | `src/engine/ixalance/IxalanceEngine.ts` | 67 | kept | released |
| JamCrackerEngine | `src/engine/jamcracker/JamCrackerEngine.ts` | 88 | kept | released |
| JxsEngine | `src/engine/jxs/JxsEngine.ts` | 83 | kept | released |
| KdmEngine | `src/engine/kdm/KdmEngine.ts` | 79 | kept | released |
| KlysEngine | `src/engine/klystrack/KlysEngine.ts` | 185 | kept | released |
| MaEngine | `src/engine/ma/MaEngine.ts` | 76 | kept | released |
| MaxTraxEngine | `src/engine/maxtrax/MaxTraxEngine.ts` | 58 | kept | released |
| MdxminiEngine | `src/engine/mdxmini/MdxminiEngine.ts` | 58 | kept | released |
| MonotoneEngine | `src/engine/monotone/MonotoneEngine.ts` | 70 | kept | released |
| MusicLineEngine | `src/engine/musicline/MusicLineEngine.ts` | 112 | kept | released |
| MusicMakerEngine | `src/engine/musicmaker/MusicMakerEngine.ts` | 49 | kept | released |
| NuadeEngine | `src/engine/nuade/NuadeEngine.ts` | 96 | kept | released |
| OctaMEDEngine | `src/engine/octamed/OctaMEDEngine.ts` | 65 | kept | released |
| OktalyzerEngine | `src/engine/oktalyzer/OktalyzerEngine.ts` | 74 | kept | released |
| OrganyaEngine | `src/engine/organya/OrganyaEngine.ts` | 76 | kept | released |
| PT2Engine | `src/engine/pt2/PT2Engine.ts` | 120 | kept | released |
| PieceEngine | `src/engine/piece/PieceEngine.ts` | 78 | kept | released |
| PiyoPiyoEngine | `src/engine/piyopiyo/PiyoPiyoEngine.ts` | 67 | kept | released |
| PmdminiEngine | `src/engine/pmdmini/PmdminiEngine.ts` | 66 | kept | released |
| PreTrackerEngine | `src/engine/pretracker/PreTrackerEngine.ts` | 201 | kept | released |
| ProTracker4Engine | `src/engine/protracker4/ProTracker4Engine.ts` | 46 | kept | released |
| ProTrekkrEngine | `src/engine/protrekkr/ProTrekkrEngine.ts` | 80 | kept | released |
| PsgplayEngine | `src/engine/psgplay/PsgplayEngine.ts` | 65 | kept | released |
| PumaTrackerEngine | `src/engine/pumatracker/PumaTrackerEngine.ts` | 76 | kept | released |
| PxtoneEngine | `src/engine/pxtone/PxtoneEngine.ts` | 67 | kept | released |
| QsfEngine | `src/engine/qsf/QsfEngine.ts` | 58 | kept | released |
| QuadraComposerEngine | `src/engine/quadracomposer/QuadraComposerEngine.ts` | 75 | kept | released |
| RobHubbardEngine | `src/engine/robhubbard/RobHubbardEngine.ts` | 75 | kept | released |
| RonKlarenEngine | `src/engine/ronklaren/RonKlarenEngine.ts` | 76 | kept | released |
| S98Engine | `src/engine/s98/S98Engine.ts` | 60 | kept | released |
| SawteethEngine | `src/engine/sawteeth/SawteethEngine.ts` | 104 | kept | released |
| Sc68Engine | `src/engine/sc68/Sc68Engine.ts` | 65 | kept | released |
| Sd2Engine | `src/engine/sidmon2/Sd2Engine.ts` | 63 | kept | released |
| SidMon1Engine | `src/engine/sidmon1/SidMon1Engine.ts` | 77 | kept | released |
| SidMon1ReplayerEngine | `src/engine/sidmon1/SidMon1ReplayerEngine.ts` | 78 | kept | released |
| SidMonEngine | `src/engine/sidmon/SidMonEngine.ts` | 74 | kept | released |
| SmxEngine | `src/engine/smx/SmxEngine.ts` | 70 | kept | released |
| SonicArrangerEngine | `src/engine/sonic-arranger/SonicArrangerEngine.ts` | 79 | kept | released |
| SonixEngine | `src/engine/sonix/SonixEngine.ts` | 106 | kept | released |
| SoundControlEngine | `src/engine/soundcontrol/SoundControlEngine.ts` | 92 | kept | released |
| SoundFactory2Engine | `src/engine/soundfactory/SoundFactory2Engine.ts` | 77 | kept | released |
| SoundFxEngine | `src/engine/soundfx/SoundFxEngine.ts` | 69 | kept | released |
| SoundMonEngine | `src/engine/soundmon/SoundMonEngine.ts` | 78 | kept | released |
| StartrekkerAMEngine | `src/engine/startrekker-am/StartrekkerAMEngine.ts` | 66 | kept | released |
| SteveTurnerEngine | `src/engine/steveturner/SteveTurnerEngine.ts` | 70 | kept | released |
| StoneTrackerEngine | `src/engine/stonetracker/StoneTrackerEngine.ts` | 63 | kept | released |
| SunVoxEngine | `src/engine/sunvox/SunVoxEngine.ts` | 203 | kept | kept on purpose |
| SymphonieEngine | `src/engine/symphonie/SymphonieEngine.ts` | 57 | kept | released |
| SynderEngine | `src/engine/synder/SynderEngine.ts` | 70 | kept | released |
| SynthesisEngine | `src/engine/synthesis/SynthesisEngine.ts` | 77 | kept | released |
| T0astEngine | `src/engine/t0ast/T0astEngine.ts` | 79 | kept | released |
| TFMEngine | `src/engine/tfm/TFMEngine.ts` | 62 | kept | released |
| TFMXEngine | `src/engine/tfmx/TFMXEngine.ts` | 110 | kept | released |
| UADEEngine | `src/engine/uade/UADEEngine.ts` | 376 | kept | kept on purpose |
| V2MEngine | `src/engine/v2m/V2MEngine.ts` | 57 | kept | released |
| Voices8Engine | `src/engine/voices8/Voices8Engine.ts` | 70 | kept | released |
| VoodooEngine | `src/engine/voodoo/VoodooEngine.ts` | 74 | kept | released |
| ZxtuneEngine | `src/engine/zxtune/ZxtuneEngine.ts` | 62 | kept | released |
| SunTronicSongEngine | `src/engine/suntronic/SunTronicSongEngine.ts` | 144 | kept | released |

## Kept on purpose

- UADEEngine (up to 3 instances: main, preview, deck): the import scan, the instrument preview and the DJ decks use it too.
- SunVoxEngine: its instruments share one handle that is stored outside the engine; a new engine would make that handle stale.
- GeonkickEngine: a synth, not a song's player.

## Not covered by the fix (still kept)

These are not on `WASMSingletonBase`, so `releaseSongEngines` does not see them. Each is one instance per page and does not grow per song, except where noted.

| Owner | File | Line | Note |
|---|---|---|---|
| LibopenmptEngine | `src/engine/libopenmpt/LibopenmptEngine.ts` | 168 | plays most PC and Amiga modules; warmed again at every open |
| FurnaceDispatchEngine | `src/engine/furnace-dispatch/FurnaceDispatchEngine.ts` | 1021 | Furnace songs and chip instruments |
| FurnaceChipEngine | `src/engine/chips/FurnaceChipEngine.ts` | 317 | chip synths |
| CheeseCutterEngine | `src/engine/cheesecut/CheeseCutterEngine.ts` | 125 | a song engine; candidate for the same release |
| BuzzmachineEngine | `src/engine/buzzmachines/BuzzmachineEngine.ts` | 1072 | factory: the machine nodes belong to the synths |
| nuade probe | `src/engine/nuade/nuadeProbe.ts` | 14 | one cached module on the main thread, no worklet |

## Worklet files that keep a live module (still kept)

These 86 files store the instantiated module, with its own memory, in a variable of the worklet scope. All nodes of that type share it. It stays until the page closes, also when no node of the type is left. The total grows with the number of different types used, not with the number of songs.

This matters for the reported failure. It came after about 58 songs of DEViLBOX instruments, which use synths and effects, not the song engines above. The release of the song engines may therefore not cure that report. The cause of that failure is not proven; it needs a count in Chrome.

| File | Line | After the song |
|---|---|---|
| `public/aelapse/Aelapse.worklet.js` | 52 | kept |
| `public/agc/AGC.worklet.js` | 22 | kept |
| `public/another-delay/AnotherDelay.worklet.js` | 27 | kept |
| `public/artistic-delay/ArtisticDelay.worklet.js` | 18 | kept |
| `public/autosat/AutoSat.worklet.js` | 18 | kept |
| `public/bass-enhancer/BassEnhancer.worklet.js` | 26 | kept |
| `public/beat-breather/BeatBreather.worklet.js` | 22 | kept |
| `public/binaural-panner/BinauralPanner.worklet.js` | 22 | kept |
| `public/bitta/Bitta.worklet.js` | 22 | kept |
| `public/cabinet-sim/CabinetSim.worklet.js` | 21 | kept |
| `public/calf-phaser/CalfPhaser.worklet.js` | 22 | kept |
| `public/clipper/Clipper.worklet.js` | 22 | kept |
| `public/dattorro-plate/DattorroPlate.worklet.js` | 36 | kept |
| `public/deesser/DeEsser.worklet.js` | 21 | kept |
| `public/della/Della.worklet.js` | 22 | kept |
| `public/demucs/demucs.worker.js` | 22 | kept |
| `public/distortion-shaper/DistortionShaper.worklet.js` | 18 | kept |
| `public/dragonfly-hall/DragonflyHall.worklet.js` | 21 | kept |
| `public/dragonfly-plate/DragonflyPlate.worklet.js` | 21 | kept |
| `public/dragonfly-room/DragonflyRoom.worklet.js` | 21 | kept |
| `public/driva/Driva.worklet.js` | 22 | kept |
| `public/ducka/Ducka.worklet.js` | 23 | kept |
| `public/dynamic-eq/DynamicEQ.worklet.js` | 23 | kept |
| `public/dynamics-proc/DynamicsProc.worklet.js` | 22 | kept |
| `public/early-reflections/EarlyReflections.worklet.js` | 23 | kept |
| `public/eq12/EQ12Band.worklet.js` | 24 | kept |
| `public/eq5/EQ5Band.worklet.js` | 23 | kept |
| `public/eq8/EQ8Band.worklet.js` | 23 | kept |
| `public/exciter/Exciter.worklet.js` | 18 | kept |
| `public/expander/Expander.worklet.js` | 26 | kept |
| `public/fil4/Fil4.worklet.js` | 22 | kept |
| `public/flanger/Flanger.worklet.js` | 23 | kept |
| `public/geq31/GEQ31.worklet.js` | 24 | kept |
| `public/gott-comp/GOTTComp.worklet.js` | 22 | kept |
| `public/granular-freeze/GranularFreeze.worklet.js` | 36 | kept |
| `public/haas-enhancer/HaasEnhancer.worklet.js` | 23 | kept |
| `public/juno-chorus/JunoChorus.worklet.js` | 21 | kept |
| `public/kuiza/Kuiza.worklet.js` | 22 | kept |
| `public/leslie/Leslie.worklet.js` | 35 | kept |
| `public/limiter/Limiter.worklet.js` | 23 | kept |
| `public/masha/Masha.worklet.js` | 23 | kept |
| `public/maximizer/Maximizer.worklet.js` | 22 | kept |
| `public/mono-comp/MonoComp.worklet.js` | 22 | kept |
| `public/moogfilters/MoogFilters.worklet.js` | 37 | kept |
| `public/multi-chorus/MultiChorus.worklet.js` | 22 | kept |
| `public/multi-spread/MultiSpread.worklet.js` | 23 | kept |
| `public/multiband-clipper/MultibandClipper.worklet.js` | 22 | kept |
| `public/multiband-comp/MultibandComp.worklet.js` | 26 | kept |
| `public/multiband-dynamics/MultibandDynamics.worklet.js` | 22 | kept |
| `public/multiband-enhancer/MultibandEnhancer.worklet.js` | 23 | kept |
| `public/multiband-expander/MultibandExpander.worklet.js` | 22 | kept |
| `public/multiband-gate/MultibandGate.worklet.js` | 22 | kept |
| `public/multiband-limiter/MultibandLimiter.worklet.js` | 22 | kept |
| `public/mverb/MVerb.worklet.js` | 36 | kept |
| `public/noise-gate/NoiseGate.worklet.js` | 34 | kept |
| `public/overdrive/Overdrive.worklet.js` | 23 | kept |
| `public/panda/Panda.worklet.js` | 22 | kept |
| `public/parametric-eq/ParametricEQ.worklet.js` | 21 | kept |
| `public/phono-filter/PhonoFilter.worklet.js` | 23 | kept |
| `public/pulsator/Pulsator.worklet.js` | 23 | kept |
| `public/re-tape-echo/RETapeEcho.worklet.js` | 32 | kept |
| `public/re201/RE201.worklet.js` | 27 | kept |
| `public/resonance-tamer/ResonanceTamer.worklet.js` | 39 | kept |
| `public/reverse-delay/ReverseDelay.worklet.js` | 18 | kept |
| `public/ring-mod/RingMod.worklet.js` | 23 | kept |
| `public/roomy/Roomy.worklet.js` | 22 | kept |
| `public/satma/Satma.worklet.js` | 18 | kept |
| `public/saturator/Saturator.worklet.js` | 18 | kept |
| `public/shimmer-reverb/ShimmerReverb.worklet.js` | 36 | kept |
| `public/sidechain-gate/SidechainGate.worklet.js` | 23 | kept |
| `public/sidechain-limiter/SidechainLimiter.worklet.js` | 23 | kept |
| `public/slapback-delay/SlapbackDelay.worklet.js` | 18 | kept |
| `public/spacey-delayer/SpaceyDelayer.worklet.js` | 31 | kept |
| `public/springreverb/SpringReverb.worklet.js` | 35 | kept |
| `public/swedishchainsaw/SwedishChainsaw.worklet.js` | 26 | kept |
| `public/tape-echo2/TapeEcho2.worklet.js` | 35 | kept |
| `public/transient-designer/TransientDesigner.worklet.js` | 26 | kept |
| `public/tube-amp/TubeAmp.worklet.js` | 21 | kept |
| `public/tunefish/Tunefish.worklet.js` | 13 | kept |
| `public/vihda/Vihda.worklet.js` | 22 | kept |
| `public/vintage-delay/VintageDelay.worklet.js` | 18 | kept |
| `public/vinyl/Vinyl.worklet.js` | 23 | kept |
| `public/wavesabre/WaveSabre.worklet.js` | 13 | kept |
| `public/x42-comp/X42Comp.worklet.js` | 22 | kept |
| `public/zam-delay/ZamDelay.worklet.js` | 18 | kept |
| `public/zam-eq2/ZamEQ2.worklet.js` | 23 | kept |

## Proof and limits

- Test: `src/engine/replayer/__tests__/replacedSongReleasesItsEngine.test.ts` opens four formats in turn and counts live nodes: 1 after each, 0 after a song without an engine.
- The guard `src/engine/__tests__/droppedWorkletsStopRunning.test.ts` still checks that every dropped node goes through `endWorklet`.
- Not measured: when Chrome gives the memory back after the node ends (its garbage collector decides), and which count makes it answer "Cannot allocate Wasm memory for new instance".

## Added 2026-12-24: disposed processors were never freed

- Ending a node was not enough: the processor's message port stayed open, and an open port keeps its handlers, the processor and its wasm memory. `public/worklets/idle-gate.js` now closes the port on dispose. Processors with a wasm module of their own (AdPlug, CheeseCutter, CZ-101, GoatTracker Ultra, MusicLine, StarTrekker AM) depend on this alone. A module shared by all processors of its type is still kept once per page.
- `src/engine/__tests__/disposedProcessorIsFreed.test.ts` measures it with Node's ports and collector, not Chrome's.

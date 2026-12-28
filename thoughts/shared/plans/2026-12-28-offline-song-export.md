---
date: 2026-12-28
topic: Song export computed offline, never a damaged live take
tags: [export, audio, offline-render, dropouts, stems, bounce]
status: slice 1 implemented (guard + offline song export for tracker-voiced songs), not yet tested in the browser
---

# Offline song export

Owner 2026-12-28: "when we render songs, can we make sure it renders correctly and not like when
playing live? cpu drain artifacts etc are not accepted when exporting".

## 1. Finding that shapes everything

The offline engine page already exists. `src/dj-render/offlinePage.ts` turns a same-origin hidden page
into an offline one: every `AudioContext` the app asks for is ONE `OfflineAudioContext`
(offlinePage.ts:114-129), `setTimeout`/`setInterval`/`performance.now` follow the audio clock
(offlinePage.ts:106-110, 135), and the render stops every 50 ms of song time with
`suspend(t)`/`resume()` so the scheduler, automation and worklet messages run at exact song times
(offlinePage.ts:139-151). `src/dj-render/renderSong.ts` boots the real engine, registries, stores and
`usePatternPlayback` in it and plays a `.dbx` through `useTransportStore.play`. A DJ deck uses it for
`.dbx` songs (`src/engine/dj/DJSongRender.ts:17`, called at `DJPipeline.ts:1409`). So there is no second
mixer or sequencer to write: the export only has to hand the loaded song to that page.

## 2. Audit: every export, bounce and recording entry point

| Entry | file:line | Today | Dropout risk |
|---|---|---|---|
| Song / pattern export (panel, MCP export_wav, export_mp3) | `src/lib/export/audioExportService.ts:145` `exportAudio` -> `audioExport.ts` `captureLiveSong` -> `captureAudioLiveToBuffer` (ScriptProcessorNode 4096 on `ToneEngine.exportTap`) | real-time take of the live graph | YES. A busy main thread makes Chrome drop whole 4096-frame blocks (the event is not fired while the previous one is outstanding): a jump in the file. The wall-clock watchdog (`setTimeout(finish, durationSec*1000+500)`) also cut the end off when the audio clock ran slow. Neither was detected. |
| Stems (panel, MCP export_stems) | `audioExport.ts` `exportLiveCaptureStems` | one live solo take per channel through the same capture | same as above, times the channel count |
| Raw, UADE module | `audioExportService.ts` `rawSource` -> `audioExport.ts:341` `renderUADEToWav` | UADE WASM renders the module offline, no graph | none (already offline) |
| Raw, other engine | `audioExportService.ts` `captureRawEngine` -> `captureLiveSong({rawTap})` | live take at the engine's own output | same as the song export |
| Render rows to sample | `src/lib/export/renderRowsToSample.ts:197` `recordRows` (dialog `RenderToSampleDialog.tsx:52`) | live take, but through a worklet relay that stamps every batch with its frame (`createFrameRelay`, `loudnessSession.ts:31`) and is cut by frame (`cutBatches`) | no lost block possible (message port is lossless); still real time, so scheduler lateness of a busy page is in it |
| Live bake of one synth note | `src/lib/audio/LiveCapture.ts:28` `captureLiveAudio` (ScriptProcessor 4096, mono); callers `ToneEngine.ts:5360`, `:5424`, `bridge/handlers/writeHandlers.ts:1142` | live take of one synth | YES, same dropped-block fault, unguarded (slice 2) |
| Tone synth bake | `ToneEngine.ts:5301` `Tone.Offline`, `src/lib/audio/SynthBaker.ts:97` | offline | none |
| Sample tools (`utils/audio/SampleProcessing.ts`, `BeatSyncProcessor.ts`, `stretchKeepPitch.ts`, `mpc-resampler/MpcResamplerDSP.ts`, `AmigaPalModal.tsx:304`) | `OfflineAudioContext.startRendering` | offline | none |
| DJ deck song render | `engine/dj/DJSongRender.ts:17` -> `src/dj-render` | the offline page | none |
| DJ set / mic / video / stream recorders (`DJMicEngine.ts:95`, `DJVideoRecorder.ts:33`, `DJLiveStream.ts:55`, `VocoderEngine.ts:445`, `AudioInputManager.ts:252`, `midi/performance/previewGenerator.ts:294`) | `MediaRecorder` | recordings of a live performance or a live input | real time by nature; out of scope (there is no song to recompute) |
| Background analysis capture | `engine/TrackerAudioCapture.ts:82` | ScriptProcessor, analysis only, no file | not an export |

## 3. Audit: can each engine class run on the offline page

| Class | Evidence | Offline |
|---|---|---|
| Tracker scheduler (`TrackerReplayer`, 10 ms scheduler, row timers) | timers are shimmed to the audio clock (offlinePage.ts:108-110); `tone.clockSource = 'offline'` and `tone.emit('tick')` per step (renderSong.ts) | yes (the DJ deck does it today) |
| Tone synths, samplers, mixer strips, master effects, safety limiter | plain nodes on the one context | yes |
| Worklet / WASM synths and effects | loaded per context, so again in the page (cost: boot time per render). Port messages are asynchronous: the page waits one macrotask after each step (offlinePage.ts:147), not an acknowledged round trip | yes in practice; a message that needs more than one turn lands one step (50 ms) late. Not measured per synth. Decision D5. |
| ScriptProcessor synths (`MAMESynth.ts:148`, `MAMEEngine.ts:349`, `SequencerEngine.ts:76`, `GranularFreezeEffect.ts:217`) | Chrome runs a ScriptProcessor of an offline context in step with the render | yes, not measured |
| Whole-song module players (libopenmpt, UADE, the nuade players, AdPlug, Hively, ...: `WASM_ENGINES`, `NativeEngineRouting.ts:150`) | `LibopenmptEngine.ts:147` asks for its own `new AudioContext()` (the page's shim hands it the offline one); renderSong.ts has a `isSuppressNotes` branch, so the page expects them | probably, but no proof in this slice: they stay on the guarded live take |
| C64 SID players (`deepsid/engines/ScriptNodePlayerEngine.ts:790`, `JSIDPlay2Engine.ts:157` + Worker, `USPlayerEngine.ts` 6 wall-clock reads) | wall clock and a worker feed | no, guarded live take |
| Kontakt (`kontakt/KontaktBridge.ts:347`) | sound arrives from another program in real time | never; guarded live take |
| Live inputs (`AudioInputManager.ts:177`, `VocoderEngine.ts`, `dub/moves/toast.ts`: getUserMedia) | no microphone in an offline context | never |
| Cross-context bridge (`ToneEngine.ts:810`, `NativeEngineRouting.ts:557`: MediaStream between two contexts) | only when a synth sits on another context; in the page there is one context | not reached in the page |
| Dub lane moves | `DubBus.ts:7881` polls with `requestAnimationFrame` and debounces with `performance.now()`; 54 timers (shimmed), 5 `Date.now()` (not shimmed) | not exact: frame-timed. Guarded live take until moved to the audio clock (slice 3) |
| Tracker scratch commands (`Xnn`) | `TrackerReplayer.ts:1677` fires them on `Tone.getDraw()` (a screen frame) | not exact. Guarded live take (slice 3) |
| X/Y pad lanes | `padLanePlayback.ts:102` loads the pad before the first row; the `.dbx` carries the pad setup (`snapshotSong.ts:97`) | likely, not checked in the page. Guarded live take (slice 2) |
| Memory | the page holds the whole render: 2 channels float32 = about 23 MB a minute at 48 kHz, plus one copy on hand-over | capped at 20 minutes (`OFFLINE_MAX_SECONDS`); lift by streaming the page's `onChunk` blocks into the encoder (slice 4) |

Not shimmed by the page and still open: `Date.now()` and `requestAnimationFrame`. Count in
`src/engine` outside dj/vj: 65 files read `performance.now()`/`Date.now()`, 7 use
`requestAnimationFrame`; most are UI, dub, tour and DJ pad code, not the song path. Slice 3 shims both
in `offlinePage.ts` (one place) instead of touching each caller.

## 4. Design: one path

```
exportAudio (audioExportService.ts)          one entry, as before
  song/pattern/stems, not raw
    -> offlineRefusal(facts) == null ?  renderSongOffline  (offlineSongRender.ts)
           songDbxBytes()  ->  renderDeckSong(asExport)  ->  dj-render page  ->  AudioBuffer
    -> else, or when the page refuses the song:  captureLiveSong  with TakeGuard
           damaged take -> recorded once more -> damaged again -> refused with a message, no file
  raw  -> unchanged (UADE offline, else engine tap with TakeGuard)
  encodeAudioBuffer + tags + download                         unchanged
```

- The song goes to the page as the bytes the Save command writes (`exporters.ts:385` `songDbxBytes`),
  so unsaved edits are in it and no second serializer exists.
- The page is the DJ deck's page. An export adds one optional field to its request
  (`SongRenderAsExport`: `unmuteAll`, `masterEffectsBypassed`); without it the page behaves as before.
- Pattern scope = the same request with a start position and length; stems = the same request with a
  solo channel; render-rows-to-sample = pattern scope with a channel range. All are fields of the one
  request, no new renderer (slice 2).
- The result field `method` says which way a file was made: `offline` or `live-capture`.

## 5. Decisions the owner can veto (recommended first)

Owner answers 2026-12-28: D1 (a), D4 (a). The others stand as recommended; not asked.

- D1 What happens to a song that cannot render offline yet.
  (a) Recommended, implemented: guarded live take, recorded once more when damaged, refused with a
  clear message when damaged twice. (b) Refuse at once and name the reason. (c) Write the damaged
  file with a warning: against the owner's words, not offered.
- D2 Which songs go offline in slice 1.
  (a) Recommended, implemented: only songs the tracker's own scheduler voices, with no Kontakt, no
  pad lanes, no dub moves, no scratch commands, at most 20 minutes. Everything else is unproven and
  stays on the guarded take. (b) Everything the page accepts (module players too): more songs at
  once, but an engine fed by the wall clock would write a wrong file without a sign.
- D3 Device underruns as a reason to refuse a live take.
  (a) Recommended, implemented: refuse only above the measured overload limit (1.3 % of the take,
  `audioOverload.ts`), and only on takes of 12 s or more. An underrun at the speakers does not by
  itself damage the recorded graph; healthy play measures 0.07 %. (b) Refuse on any underrun: short
  exports of healthy songs would be refused. (c) Ignore underruns, trust the block check alone.
- D4 Master FX switch and master volume in the file.
  (a) Recommended, implemented: as the live export did: the Master FX switch as the owner has it,
  master volume left out (the tap sat before it). (b) Always with Master FX on, as the DJ deck render.
- D5 Worklet messages.
  (a) Recommended: keep the one-macrotask wait, and measure per synth class in slice 3 (render twice,
  compare); add an acknowledged round trip only for a class that differs. (b) Add an acknowledge to
  every worklet now: touches every worklet file for an unmeasured gain.
- D6 Stems cost. Each stem boots the page once (engine and WASM load, seconds each).
  (a) Recommended: one page per stem, simplest and exact. (b) One page, per-channel taps in one pass:
  faster, but the taps sit before the master effects, so the stems no longer sum to the mix.
- D7 Speed. The DJ render runs at about twice real time (`DJSongRender.ts:6`). Accepted for now;
  larger steps than 50 ms would be faster but move scheduler timing. No change proposed.

## 6. Slices

1. DONE in source (this change): TakeGuard on every live song take (song, pattern, stems, raw engine);
   offline render for tracker-voiced songs, all four file formats.
   Files: `src/lib/export/takeGuard.ts`, `offlineSongRender.ts`, `audioExport.ts`,
   `audioExportService.ts`, `src/engine/dj/DJSongRender.ts`, `src/dj-render/main.ts`, `renderSong.ts`.
   Tests: `src/lib/export/__tests__/exportNeverWritesADamagedTake.test.ts`,
   `src/dj-render/__tests__/offlinePageRendersTheSameUnderLoad.test.ts` (a timer-driven sequencer on
   the offline page renders sample-identical with 8 ms of main-thread load per scheduler tick).
   A page that is not ready after 30 s, or silent for 120 s at work, ends the render (`DJSongRender.ts`
   `PAGE_READY_MS`, `PAGE_SILENT_MS`): the frame is removed and the export goes on as a guarded live take.
   Test: `src/engine/dj/__tests__/songRenderPageThatNeverAnswers.test.ts`.
2. DONE in source: pattern scope and stems through the same request (e8e7a1883). OPEN: pad lanes through it, and
   TakeGuard in `LiveCapture.ts` for the one-note bakes. Render to Sample stays a live take, checked by TakeGuard.
3. Audio-clock `requestAnimationFrame` and `Date.now` in `offlinePage.ts`; then dub moves and scratch
   commands offline; then module players one class at a time, each proven by two renders that match.
4. Stream the page's blocks into the encoder (no 20 minute cap).

## 7. What is not proven

- No browser run yet: the offline export of a real song has not been heard or compared. Live check in
  the ledger row EXPORT-RENDERS-CLEAN.
- The mixer's mute and solo state is assumed to travel in the `.dbx` (`savedSong.ts:66` `mixer`); with
  "unmute all" off this decides whether a muted channel is silent in the file.
- Fixed 2026-12-28: a live pattern export recorded the START of the song. It now plays the asked pattern and is cut on
  its rows (`takeLivePattern`, through `recordRows` and its lossless relay, with TakeGuard). It has no tail, because
  the song plays on; the offline one keeps 2 s.
- Chrome's dropped-block behaviour of ScriptProcessorNode is from its source as remembered, not
  measured here; the guard's block arithmetic is tested, its trigger in the browser is not.
- A late main-thread scheduler (notes placed late in a live take) is not detected by the guard. Only
  the offline path removes it.

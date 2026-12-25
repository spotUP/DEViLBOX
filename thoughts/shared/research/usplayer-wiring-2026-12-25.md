# usPlayer (USBSID-Player) wiring

Vendored version d202612091 (`public/usbsid-player/`, not edited). Default engine since 2026-12-25: `usplayer` (new installs and cleared settings; a stored engine is kept).
Proof: `src/engine/deepsid/__tests__/usPlayerPlaysThroughTheApp.test.ts`, 6 of 6 pass, 6 of 6 fail on the source before this change. It runs the real player in Node on its main-thread path, with a fake AudioContext. The scope test feeds made-up worker frames. No browser and no board were used.

| Feature | What usPlayer offers | What `USPlayerEngine.ts` does now | Verdict |
|---|---|---|---|
| Speed | `setSpeed(mult)`, page player and worker; in software the pitch follows | `setSpeed()`, sent before and after each tune start; the saved Speed is restored | Wired for software and ASID (ASID not tested) |
| Speed on a USB board | Same call, but `API_WEB.md` (setSpeed) says it floods the device queue, while an adapter comment says the board plays faster | `hasSpeed()` is false for `webusb` (WebUSB and Web Serial), Speed reads 1 | Needs its author, or a test on a board |
| Playhead time | `playtimeMs()` | `getCurrentTime()`, now read by `C64SIDEngine` | Wired. In software with the worker it moves about 3 times per second and may be up to 0.2 s ahead of the sound |
| Seek | None. `fastForward(on, mult)` only runs forward, at most 8x, with sound | `seek(seconds)`: a silent run to the time, from the start for a time that has passed. Worker: the page takes the clock port, drops the sound, then hands the ring back. Page path: `_usp_audio_render(0)`, last second rendered so the chip settles | Wired for software. In the worker it costs about 1 s of work per 9 s of tune; faster needs a worker message from its author. Not on a board |
| Pitch without tempo | None; speed and pitch move together | The pitch slider goes through `setSpeed` | Wired as speed; separate pitch needs its author |
| Forced chip model and clock | No setting; the player reads the tune header | Software: a copy of the tune with the model bits (0x77, bits 4-5) and clock bits (bits 2-3) set. A version 1 header becomes a version 2 one in memory: six zero bytes at 0x76, version 2, data offset 0x7c. A model change while playing restarts the tune; the clock counts from the next play | Wired for software |
| Forced chip model on hardware | The chip on the board decides | Nothing | Not possible |
| Master chain (volume, effects, recorder) | `UsPlayerAudio.start()` opens its own AudioContext, but keeps a node already present | `joinContext()` builds their worklet node on the app's context, into `C64SIDEngine`'s gain | Wired for software. Uses members without a public name (`_audio`, `_ptr`, `_target`): check on each vendor update, or ask the author for a context and output option |
| Master chain on hardware | The board or the ASID device makes the sound | Nothing | Not possible |
| Voice meters and scopes | `setScope`, `scopeLive`, `scopeData(voice, out)`; worker only | `readVoiceTraces()` every 20 ms into the existing `tapVoices()` | Wired for software. Without a Worker there are no traces |
| Voice meters on hardware | `readRegister(chip, reg)` | Nothing | Possible later: levels from registers would be an estimate, not the sound |
| Voice mutes | `setVoiceMute` | Unchanged | Already wired |
| Ending a tune | `stop()` closes the context; the worker is never ended | `leaveContext()` ends the node, frees the buffer and ends the worker; the app's context stays open | Fixed; before, each tune left a context, node and worker behind |

## Compared with WebSID, 2026-12-25

| Feature | WebSID | usPlayer in the app | Loss with usPlayer as default |
|---|---|---|---|
| Seek | Yes | Yes, slower far into a tune | None |
| Pitch without tempo | No | No | None |
| Subsongs | Yes | Yes | None |
| Voice mutes | Yes | Yes, sent again after each start | None |
| Effects, inserts and sidechain keys on single voices | Yes | No: only the whole mix comes out | The song goes on on WebSID by itself, at the same time and subsong, with a message |
| Dub taps per voice | No (jsSID only) | No | None |
| Voice registers for Auto Dub | Yes | Yes, `readRegister` | None |
| SID-Wizard edits, CheeseCutter patches, SID Factory II | RAM writes | None | These songs start on WebSID |
| 6581 filter curve (SID Settings) | Yes | A filter model of its own | A moved control takes the song to WebSID; opening the panel does not |
| Voice meters and scopes | Yes | Yes, worker only | None |
| Forced 6581 or 8580, also version 1 files | Yes | Yes | None |
| Forced clock | Yes | Yes | None |
| Song end | None, loops | None, loops | None |
| Recorder and WAV | Master chain | Master chain | None |
| Export | From the file bytes | From the file bytes | None |

A song that went over to WebSID stays there until it is loaded again. On a board or ASID nothing goes over: the hardware makes the sound.

`useSettingsStore` always writes `sidEngine`, so a stored `websid` can be the old default or a choice. It is kept either way: users who ran the app before must pick USBSID-Player in Settings themselves.

## Questions for LouD

1. Can the worker take `seek({ ms })`, or `render({ on })` as the wasm export `_usp_audio_render` does? The page cannot skip rendering in the worker.
2. Can the player give out each voice as sound at full rate (now only the scope traces), so an effect can sit on one voice?
3. Is there a call to write C64 RAM while a tune plays?
4. Can `load` take a chip model and a clock, and `UsPlayerAudio` an existing AudioContext and output node?
5. Does `setSpeed` work on a board, or does it flood the queue as `API_WEB.md` says?

---
date: 2026-12-16
topic: USBSID-Pico hardware output through usPlayer, not jsSID
status: done (engine side); open items for src/lib/sid owner listed below
---

# USBSID hardware output: jsSID to usPlayer

Trigger: USBSID-Pico author: "please stop using jsSID for usbsid, its old and
deprecated, use usplayer please" and "ouch... no usPlayer here?".

## Q1. Which engine produced the register writes for USBSID?

jsSID. `src/engine/deepsid/engines/JSSIDEngine.ts:70-173` has its own WebUSB shim
(window.webusb around getUSBSIDPico) and its own ASID SysEx path. It was the only
.sid engine that reached the board. websid, jsidplay2 and the others sent nothing
for plain .sid playback with hardware on. `C64SIDEngine.enableHardwareOutput` (the
$D400 RAM dump bridge) is only called by SF2View and CheeseCutterView
(`NativeEngineRouting.ts:1102`).

Fix: new `playbackSidEngine()` in `src/engine/deepsid/DeepSIDEngineManager.ts`.
With `sidHardwareMode` 'webusb' or 'asid', `C64SIDEngine.init` resolves to
'usplayer', whatever `sidEngine` says. Exception: editor host (SF2, detected by
`autoChipModel !== null`), which needs websid RAM for the register-dump bridge.
jsSID stays as a software-only choice (`features.asidHardware` now false,
description says so). No settings shape change, so no localStorage migration.

## Q2. Is usPlayer visible in the picker?

Yes, since e9528acdcf (on origin/main). Both pickers list
`Object.values(SID_ENGINES)`: SettingsModal (~line 857) and SIDInfoPanel (~line
101). Renamed to "USBSID-Player (usPlayer)". The author likely saw an older deploy
or the USB wizard, which offers only jsSID (see open items). SIDInfoPanel and
SettingsModal hints now say hardware output plays through USBSID-Player; the old
"requires jsSID engine" warning (with emoji) is gone.

## Q3. Is our usPlayer copy current?

Ours: v1.5.0 (source commit 71f08198ce). Upstream: releases d202612091
(2026-12-09), d202612041, d202611201, d202611181 after v1.5.0; latest commit
d858ebc8bf (2026-12-15, "Add ScopeTeeSink..."). Compared by blob sha via
`gh api .../contents/web/<file>`.

| File | State | Gap |
|------|-------|-----|
| asid-midi.js, usbsid-transport.js, usbsid-webserial.js, usbsid-webusb.js, usplayer-audio.js, usplayer-web.js, usplayer-worker-client.js | same | none |
| usplayer-adapter.js | differs, 5 lines | scope / scopeOut payload |
| usplayer-scope.js | differs, 63 lines | output-trace label, idle state |
| usplayer-softaudio.js | differs, 49 lines | scopeOutputs incl. FM/OPL and stereo output scopes |
| usplayer-worker.js | differs, 53 lines | `_usp_audio_scope_take_fm`, guarded by typeof |
| usbsid.js, usbsid.esm.js, usbsid.wasm | not in web/ | release build artifacts; not fetched (binary rule) |

Licence: every header reads "either version 2 of the License, or (at your option)
any later version". GPL-3 compatible.

Decision: no update now. The gap is scope-display only; our engine does not use
it. Taking the new JS without the matching wasm from release d202612091 risks a
JS/wasm mismatch. A full update needs that release tarball: owner approval
required.

## Q4. Hand-off to SIDHardwareManager

usPlayer never calls `SIDHardwareManager.writeRegister`. It owns its transports
(WebUSB, WebSerial fallback, ASID MIDI). It asks our driver to release the board
with `getSIDHardwareManager().deactivate()`.

Engine-side bugs fixed (`src/engine/deepsid/engines/USPlayerEngine.ts`):
1. `deactivate()` was not awaited. It is async (`SIDHardwareManager.ts:122`,
   pico.close()), so usPlayer's claim raced our driver's release.
2. ASID port ignored. Their ASIDMIDITransport picks the first output whose name
   contains "USBSID", else the first output (`public/usbsid-player/asid-midi.js:107`),
   and wires a DOM `#asid-midi-outputs` we do not have. New `selectAsidOutput()`
   passes the port chosen in our ASID device manager via `adapter.selectMidiOutput`.

## Open items for the src/lib/sid + wizard owner (not edited here)

- `src/components/dialogs/USBSIDWizard.tsx:136-137` handleSetEngine forces
  `setSidEngine('jssid')`; lines 362-392 show "Switch to jsSID & Continue". Now
  harmless (hardware mode overrides to usPlayer) but the text is wrong: drop the
  step or point it at USBSID-Player.
- `JSSIDEngine.ts:70-173` hardware bridge is now unreachable for .sid playback.
  Left in place; delete once the wizard no longer refers to it.
- No WebSerial transport option in settings ('usplayer-serial' emulator id unused).
- WebUSB with no granted device: usPlayer's connectGranted logs "no board
  granted"; a device picker needs a user gesture (wizard should grant first).

## Remaining risks

- usPlayer software audio bypasses the master chain (existing ledger row).
- SF2/CheeseCutter with hardware on still use the register-dump bridge, chip 0 only.
- Not tested on a real USBSID-Pico or ASID device (no hardware here).

## Tests

- `src/engine/deepsid/__tests__/usPlayerEngineSelection.test.ts`: hardware mode
  (webusb, asid) selects usplayer for jssid/websid/jsidplay2; off keeps the engine;
  editor host keeps websid; selectAsidOutput picks the chosen port. Fails with the
  fix reverted (1 of 5).
- `sidSettingsControlsMoveTheOutput.test.tsx` ASID case rewritten: jsSID sends no
  SysEx; ASID on resolves to usplayer.

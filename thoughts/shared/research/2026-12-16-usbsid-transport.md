---
date: 2026-12-16
topic: USBSID-Pico WebUSB / Web Serial / ASID transports
status: code landed, hardware verification pending
---

# USBSID-Pico transport: "connects but play sends nothing"

Report from LouD (USBSID-Pico author), tested on a real board:
WebUSB connects but playback sends nothing; ASID also plays nothing.

Upstream reference: LouDnl/USBSID-Player `web/usbsid-transport.js`,
`web/usbsid-webusb.js`, `web/usbsid-webserial.js`, `web/asid-midi.js`
(all GPL version 2 or any later version, File author: LouD). Ported to
TypeScript in `src/lib/sid/` with the LouD credit header.

## Root causes

1. ASID (fixed): we sent `F0 2D 4D reg val F7` per register. `0x4D` is the
   ASID STOP command. The board never got `F0 2D 4C F7` (start) or `0x4E`
   per-chip register snapshots (mask + MSB bytes + data in REGMAP order), so
   it stayed stopped. Now `ASIDMidiTransport.ts`, a port of `asid-midi.js`
   (start, snapshots per frame, gate shadow slots $19-$1b, FM pairs `0x60`).
2. WebUSB driver (fixed): differences from upstream that can lose data:
   - `selectAlternateInterface` after claim resets endpoint data toggles;
     the first packet after it can be dropped. Upstream does not call it.
   - No CDC `SET_CONTROL_LINE_STATE` (class/interface request `0x22`,
     value 1) and no 100 ms settle before the first write.
   - Commands were 1 byte; firmware expects 6-byte command slots
     (`[0xC0|sub, b1, 0,0,0,0]`, config `[0xD2, sub, item, 0,0,0]`).
   - Plain `write()` buffered until 63 bytes and never flushed on its own.
     The jsSID bridge (`src/engine/deepsid/JSSIDEngine.ts:149-159`) calls
     `pico.write` without flush, so a sparse tune sent nothing for a long
     time. The facade now schedules a flush after every write.
   - Firmware-version / chip-detect reads used `transferIn` with no timeout
     and were awaited in `setMode`/`connectWebUSB`; a silent board hung the
     connect flow. Now a bounded (2 s) config read, fired without await.
   - Transfers now never end on a 64-byte boundary (no ZLP replay), up to 8
     slots coalesced, queue 256 / 32 in flight, as upstream.
3. Engine side (NOT fixed here, `src/engine/deepsid/**` is owned by another
   agent): `C64SIDEngine.enableHardwareOutput` (`src/engine/C64SIDEngine.ts:787-819`)
   is called only from `SF2View.tsx:84` and `CheeseCutterView.tsx:86`. Default
   `websid` playback (`useSettingsStore.ts:137`) never reaches
   `SIDHardwareManager`. Commit `95c484ac31` routes `.sid` through
   USBSID-Player when hardware output is on; check that path covers the
   owner's test case. Also `public/deepsid/jsSID-modified.js:469-473` alerts
   when localStorage `webusbport` is unset.

## What changed

- New `USBSIDTransport.ts` (shared packet/batch/queue base), `USBSIDWebUSB.ts`,
  `USBSIDWebSerial.ts` (115200, DTR/RTS, input discard, socket-config probe,
  whole 64-byte slots), `ASIDMidiTransport.ts`.
- `USBSIDPico.ts` is now a facade over the chosen USB transport; transport
  kind persisted in localStorage `devilbox-usbsid-transport`. Removed
  `getFirmwareVersion` / `detectSIDChips` (unbounded reads).
- `ASIDProtocol.ts` keeps only `isASIDDevice`.
- `SIDHardwareManager.ts`: ASID through `ASIDMidiTransport` with frame flush;
  `connectWebUSB(kind)`; status gains `transport`, `webserialSupported`;
  detected chips from the socket config.
- `USBSIDWizard.tsx`: connection type choice (WebUSB, Web Serial, ASID over
  MIDI). `SIDHardwareToggle.tsx`: label shows the transport.
- `webusb.d.ts`: Web Serial types.
- Tests: `src/lib/sid/__tests__/usbsidTransport.test.ts` (8, fake devices).

## Needs the board to verify

- WebUSB: connect via wizard, play a `.sid` with hardware output on; board
  plays. Tune that uses only a few registers per frame plays without delay.
- Web Serial (Chromium or Firefox 151+): same; probe passes on connect.
- ASID: board in ASID mode, pick the MIDI port, play; sound on the board,
  stop silences it.
- Firmware response to unanswered config reads (socket config) on older
  firmware; connect must not hang (2 s bound).
- Firmware version is no longer shown in the wizard (no bounded upstream read).

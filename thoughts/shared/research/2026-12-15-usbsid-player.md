---
date: 2026-12-15
topic: USBSID-Player engine and USBSID-Pico setup discoverability
status: engine wired, audio routing and hardware test open
---

# USBSID-Player in DEViLBOX

Trigger: LouD (USBSID-Pico developer) reported that DEViLBOX has no "usPlayer"
engine (DeepSID offers one) and that he saw only MIDI/ASID output, no WebUSB or
WebSerial setup.

## Why LouD saw only MIDI/ASID

1. `USBSIDWizard` was only opened by the `navigator.usb` `connect` event in
   `src/App.tsx`. That event fires only for devices this origin was already
   granted, and only on plug-in while the page is open. A first-time user never
   sees the wizard, and nothing else opened it (its header comment said Settings
   could, but no button existed).
2. Settings, SID tab, "SID Hardware Output": the Transport select defaults to
   Off. The Connect button appeared only after picking WebUSB, and only when
   `navigator.usb` exists. Firefox/Safari users saw nothing USB-related at all.
3. No WebSerial transport exists in our own driver (`src/lib/sid/USBSIDPico.ts`).
4. Hardware playback of .sid files needed jsSID, which only the wizard set.

## Fix (this commit)

- Settings, SID tab, SID Hardware Output: "Set Up USBSID-Pico" button, always
  visible while not connected, opens the existing `usb-sid-wizard` modal. The
  inline Connect button is gone (the wizard owns connect); Disconnect stays.
- Warning line when the browser has no WebUSB.
- Settings search keywords: WebUSB, USBSID, USBSID-Pico, USBSID-Player, usPlayer.
- SIDHardwareToggle tooltip names the new button.
- New SID Player Engine "USBSID-Player" (`usplayer`).

## Protocol (from their source, matches ours)

VID 0xCAFE, PID 0x4011. Byte 0 top two bits: 0 write, 2 cycled write
(`0x80|(n*4)` then n x [reg, val, cyc_hi, cyc_lo]), 3 command (0xC0).
CONFIG 18 -> 0xD2, SET_CLOCK 0x50, MUTE 12, UNMUTE 13, RESET_SID 14. Clock ids:
0 default, 1 PAL, 2 NTSC, 3 DREAN, 4 NTSC2. `usbsid-webserial.js` sends the same
packets over USB CDC serial (baud ignored, probe() identifies the board).

## License

USBSID-Player: GPL-2.0-or-later (README and every file header). DEViLBOX:
GPL-3.0-or-later. Compatible; bundled with LICENSE and reSIDfp-COPYING, source
URL, release and commit in `public/usbsid-player/README.md`.

## Vendored build

`public/usbsid-player/`: release v1.5.0 `usbsid-web.tar.gz`, unmodified. Left
out: demo.html, serial-check.html, usplayer-adapter-deepsid.js (imports
`usbsid-driver.js`, which the release does not ship).

## Engine API used

`USPlayerAdapter(emulator)` from `usplayer-adapter.js`: emulators `usplayer`
(WebUSB, falls back to granted WebSerial), `usplayer-serial`, `usplayer-asid`,
`usplayer-audio` (software reSIDfp), `usplayer-sendsid` (onboard player).
Methods: setHost, load(subtune 0-based, timeout, url, cb, song 1-based), play,
pause, stop, disconnect, getSongInfo (maxSubsong = songs - 1), playtimeMs,
setVoiceMute(chip 1-4, voice 1-3, muted), lastError.

`src/engine/deepsid/engines/USPlayerEngine.ts` maps the C64SIDEngine interface
onto it. SID Hardware Output picks the emulator: webusb -> usplayer, asid ->
usplayer-asid, off -> usplayer-audio. For webusb our own SIDHardwareManager is
deactivated first so the two drivers do not fight over the interface. The tune
reaches the adapter as a blob URL.

## Remaining

- Software audio (`usplayer-audio`) opens its own AudioContext and plays to its
  destination: it bypasses the DEViLBOX master chain (gain, stereo, master
  effects, recorder, meters, oscilloscope). Fix: patch vendored
  `usplayer-audio.js` / `usplayer-worker-client.js` to accept a context and
  output node, ideally upstream with LouD.
- Untested on hardware (no board attached) and untested in a browser (no
  browser use allowed for this task).
- WebSerial is only reachable through USBSID-Player (`usplayer` falls back to a
  granted serial port; no `usplayer-serial` transport option in Settings yet).
  Our tracker bridge `SIDHardwareManager` / `USBSIDPico.ts` has no WebSerial.
- USBSIDWizard's engine step still forces jsSID; it could offer USBSID-Player.
- No seek, no chip model override (the player follows the tune header).

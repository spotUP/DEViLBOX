---
date: 2026-12-17
topic: VIBE hub firmwares silent in the browser (monodrone and others)
agent: a33690
status: root cause found, patches handed to file owners (not applied)
---

# VIBE hub firmwares silent in the browser

## Question

The owner reports that some VIBE hub firmwares play no sound in the VibeHost instrument, for example monodrone.
The headless check `tools/vibe-hub-check.ts` reports 246 of 251 pass.

## Why the headless check hides it

`tools/vibe-hub-check.ts` counts a firmware as passing if ANY trigger sounds: note 60, then key 12, all 16 pads,
the Play button (BUTTON 23), TRANSPORT PLAY, then every param at max. A firmware that is silent on a plain note
but sounds after the Play button still passes. The check also sends KEY / PAD velocity 100, but vibe.h defines
the value as 0..1.

## Measurement

Same `public/vibe/vibeCore.js` as the worklet, run in node, outRate 44100, 128-frame blocks, 1.5 s boot, note 60
on MIDI only. Cross-checked in the page (localhost:5174, read-only VibeCore probe): monodrone note RMS 0 at
48000 and 44100; the Play button gives RMS about 0.054 at both rates. Sample rate, resampling and MIDI packing
(also tried USB-style packing and VIBE_EV_NOTE) are not the cause.

Result: 35 of 252 firmwares (251 hub + built-in obervave) are silent on a bare note.

| id | headless verdict (trigger that passed) | browser note RMS | cause class |
|----|----|----|----|
| monodrone | pass (play) | 0 | drone, starts on PLAY / transport; notes only set the chord (firmware design) |
| niagara | pass (play) | 0 | starts on transport PLAY |
| artihive | pass (play) | 0 | starts on transport PLAY |
| cutador | pass (play) | 0 | starts on transport PLAY |
| vnl1 | pass (play) | 0 | starts on transport PLAY |
| fm1tonic | pass (play) | 0 | starts on transport PLAY |
| juicy | pass (play) | 0 | starts on transport PLAY |
| fm1amy | pass (play) | 0 | needs faceplate Play button (transport PLAY not enough) |
| x0x | pass (play) | 0 | needs faceplate Play button |
| hortator | pass (play) | 0 | needs faceplate Play button |
| hortator-bt | pass (play) | 0 | needs faceplate Play button |
| mnm1 | pass (play) | 0 | needs faceplate Play button |
| x0xrmx | pass (play) | 0 | needs faceplate Play button |
| nauclerus | pass (play) | 0 | needs faceplate Play button |
| etch | pass (transport) | 0 | silent within 2 s of tempo + PLAY here; unverified why headless passed |
| drumtonic | pass (transport) | 0 | same as etch; unverified |
| atek303 | pass (key) | 0 | keybed only (no vibe_notes, no MIDI note handling); KEY 12 at 0.8 sounds |
| mantris-vibe | pass (key) | 0 | keybed only |
| choralroot | pass (key) | 0 | keybed only |
| blop | pass (key) | 0 | keybed only |
| dubplate | pass (key) | 0 | keybed only |
| freitakt | pass (key) | 0 | keybed only |
| bigscreenbirdsoftheworld | pass (key) | 0 | keybed only |
| chordrun | pass (key) | 0 | keybed only |
| fm1yoga | pass (key) | 0 | keybed only |
| u0u | pass (key) | 0 | keybed only |
| rupture | pass (pads) | 0 | pad 0 at 0.8 silent; headless passed with all 16 pads; pad mapping unverified |
| delrio | pass (pads) | 0 | same as rupture |
| modelar | pass (knobs) | 0 | sounds only after params change (patch design) |
| kawa | pass (knobs) | 0 | sounds only after params change (patch design) |
| sampler | fail | 0 | needs a loaded sample / media |
| player | fail | 0 | needs a media file |
| doom | fail | 0 | game, no note input |
| beetle | fail | 0 | headless fail too |
| vox | pass (midi, now) | 0 | needs audio input (microphone) |

## Transport test

Tempo 120 / 125 as VIBE_EV_TRANSPORT id 1, then PLAY (id 0, down 1):

| id | after PLAY | 3 s after STOP |
|----|----|----|
| monodrone | 0.111 | 0.037 (release tail) |
| niagara | 0.186 | 0.022 |
| artihive | 0.108 | 0.106 (keeps sounding) |
| cutador | 0.069 | 0 |
| vnl1 | 0.059 | 0 |
| fm1tonic | 0.283 | 0.021 |
| juicy | 0.128 | 0.115 (keeps sounding) |
| etch, drumtonic | 0 | 0 |

## Root cause

1. Host gap (the real bug): DEViLBOX never sends VIBE_EV_TRANSPORT. vibe.h makes the host the firmware's DAW:
   "tempo before play", sent when it changes. `src/engine/vibe/VibeHostSynth.ts` has no transport or tempo
   subscription, and `VIBE_EVENT` has no TRANSPORT entry. The worklet and vibeCore already pass any event type
   through, so the fix is only in VibeHostSynth.ts. With the fix, 7 firmwares start with song play.
2. Firmware design, not a bug: monodrone ignores bare MIDI notes until its layers are started (PLAY), the same
   on the hub. Its faceplate Play button already works in DEViLBOX.
3. Keybed-only firmwares (SDK below 8, no `vibe_notes()`, no MIDI note handling) only play from KEY events,
   same on the hub. Tracker notes into them would need a host-side note-to-KEY route; not done here.
4. Secondary bug: the faceplate sends KEY / PAD value 100; vibe.h defines 0..1.

## Patch 1: transport + tempo into the firmware (owner: a92c5ceb, VibeHostSynth.ts)

Not applied (file owned by agent a92c5ceb). Checked with `git apply --check` against main at 0185b0683f.
Not type-checked in place. Follows the `useTransportStore.subscribe` pattern of `src/engine/kwasub/KWasubSynth.ts`.

```diff
--- a/src/engine/vibe/VibeHostSynth.ts	2026-12-17 17:12:21
+++ b/src/engine/vibe/VibeHostSynth.ts	2026-12-17 17:12:21
@@ -9,6 +9,7 @@
 import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
 import { connectKeepalive } from '@engine/audio/workletKeepalive';
 import { vibeFirmwareUrl } from './vibeFirmwareParams';
+import { useTransportStore } from '@/stores/useTransportStore';
 
 export interface VibeHostConfig {
   /** Firmware id: a built-in under public/vibe/fw/ or a hub firmware under public/vibe/hub/. */
@@ -34,7 +35,9 @@
 }
 
 /** VIBE ABI event types (vibe_sdk.h). */
-export const VIBE_EVENT = { PAD: 1, KEY: 2, BUTTON: 3, ENCODER: 4, TOUCH: 16, FADER: 17, SAVE: 18 } as const;
+export const VIBE_EVENT = { PAD: 1, KEY: 2, BUTTON: 3, ENCODER: 4, TRANSPORT: 8, TOUCH: 16, FADER: 17, SAVE: 18 } as const;
+/** ids of VIBE_EV_TRANSPORT (vibe.h enum vibe_transport) */
+const VIBE_TRANSPORT = { PLAY: 0, TEMPO: 1 } as const;
 
 /** What the firmware asked the host for (vibe_host_request, media ops): drives VibeHostIoBar. */
 export interface VibeHostRequests {
@@ -74,11 +77,19 @@
   private static wasmCache = new Map<string, Promise<ArrayBuffer>>();
   /** Bumped per firmware load, so a slow load for a firmware the user already left is dropped. */
   private _loadGen = 0;
+  private _unsubTransport: () => void;
 
   constructor(config: Partial<VibeHostConfig> = {}) {
     this.config = { ...DEFAULT_VIBE_HOST, ...config };
     this.output = getDevilboxAudioContext().createGain();
     this.input = getDevilboxAudioContext().createGain();
+    // DEViLBOX is the firmware's DAW: its play / stop and tempo go in as VIBE_EV_TRANSPORT (vibe.h: tempo before play).
+    // Drones and sequencers (monodrone, niagara, fm1tonic, ...) start on it and stay silent on notes alone.
+    this._unsubTransport = useTransportStore.subscribe((s, prev) => {
+      if (!this._ready) return;
+      if (s.bpm !== prev.bpm) this.sendEvent(VIBE_EVENT.TRANSPORT, VIBE_TRANSPORT.TEMPO, false, s.bpm);
+      if (s.isPlaying !== prev.isPlaying) this.sendEvent(VIBE_EVENT.TRANSPORT, VIBE_TRANSPORT.PLAY, s.isPlaying);
+    });
     void this.init();
   }
 
@@ -121,6 +132,9 @@
       this._params = msg.params as VibeParamInfo[];
       this._ready = true;
       for (const [i, v] of Object.entries(this.config.params)) this.post({ type: 'setParam', index: Number(i), value: v });
+      const t = useTransportStore.getState();
+      this.sendEvent(VIBE_EVENT.TRANSPORT, VIBE_TRANSPORT.TEMPO, false, t.bpm);
+      if (t.isPlaying) this.sendEvent(VIBE_EVENT.TRANSPORT, VIBE_TRANSPORT.PLAY, true);
       for (const n of this._pending) this.post({ type: 'noteOn', ...n });
       this._pending = [];
     } else if (msg.type === 'frame') {
@@ -246,6 +260,7 @@
 
   dispose(): void {
     this._loadGen++;
+    this._unsubTransport();
     this.stopWorklet();
     this.output.disconnect();
   }
```

## Patch 2: velocity 0..1 on the faceplate (owner: a46890ed, VibeHostHardwareUI.tsx)

```diff
--- a/src/components/instruments/hardware/VibeHostHardwareUI.tsx
+++ b/src/components/instruments/hardware/VibeHostHardwareUI.tsx
@@ line 123 @@
-    onDown: () => send(VIBE_EVENT.PAD, i, true, 100), onUp: () => send(VIBE_EVENT.PAD, i, false),
+    onDown: () => send(VIBE_EVENT.PAD, i, true, 0.8), onUp: () => send(VIBE_EVENT.PAD, i, false),
@@ line 157 @@
-        litKeys={0} onKey={(k, on) => send(VIBE_EVENT.KEY, k, on, on ? 100 : 0)}
+        litKeys={0} onKey={(k, on) => send(VIBE_EVENT.KEY, k, on, on ? 0.8 : 0)}
```

## Patch 3 suggestion: headless check (owner: a92c5ceb, tools/vibe-hub-check.ts)

Report the note-only verdict as its own column (the browser-relevant one) next to the any-trigger verdict, and
send KEY / PAD values in 0..1. Otherwise "246 pass" keeps hiding note-silent firmwares.

## Unverified

- Patch 1 not run in the browser (the owner's tab had an instruments modal open; no test instrument made).
- etch / drumtonic: why they stay silent after tempo + PLAY here.
- rupture / delrio: which pad sounds.

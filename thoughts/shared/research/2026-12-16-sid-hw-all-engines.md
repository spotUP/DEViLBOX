---
date: 2026-12-16
topic: SID Hardware Output reaches every SID playback path
status: code landed, board test pending
---

# SID-HW-ALL-ENGINES

Invariant: when SID Hardware Output is live (`SIDHardwareManager.isActive`,
USBSID-Pico over WebUSB / Web Serial, or ASID), every SID engine sends its
register writes to the board and mutes its software output; when it goes
away, the engine restores software output. Before this change only the SF2
view toolbar button (manual click) and a one-shot check at engine start
(GT Ultra, CheeseCutter) did this.

Shared path: `src/lib/sid/followSIDHardware.ts` subscribes to
`SIDHardwareManager.onStatusChange`, reports the current state at once and
every real change after. Each engine subscribes where it starts.

## Playback paths (from the structures that create them)

| Path | Created at | Engine | Hardware before | Hardware now |
|------|-----------|--------|-----------------|--------------|
| Plain .sid (DeepSID player) | `src/engine/C64SIDEngine.ts` init, `playbackSidEngine` in `src/engine/deepsid/DeepSIDEngineManager.ts:167` | `usplayer` when mode is not off | usPlayer writes the board itself | unchanged (register-dump bridge skips `usplayer`, as `jssid`) |
| Editor host .sid (tracker, SID-Wizard PSID, JCH/DMC .sid) | `src/engine/replayer/NativeEngineRouting.ts:979` `new C64SIDEngine` | `usplayer` when mode on at load; websid etc. if mode turned on mid-song | only usPlayer at load | follows mode live (`C64SIDEngine.init` -> `followSIDHardware`) |
| SID Factory II | `src/engine/sf2/SF2Engine.ts:474` `createC64SIDEngine` (editor host, keeps websid) | websid + register-dump bridge | only on toolbar click (`SF2View.tsx:84`) | automatic; toolbar button stays as manual override |
| File browser preview | `src/components/dialogs/FilePreviewPanel.tsx:906` | C64SIDEngine | none | follows mode (same init path) |
| CheeseCutter | `NativeEngineRouting.ts:1069` `CheeseCutterEngine.getInstance()` | CC WASM 6502+reSID, `enableAsid` diffs | one-shot at song start, software NOT muted; view button acted on the C64SIDEngine (wrong engine, dead) | follows mode in `CheeseCutterEngine` constructor, software muted; dead view button removed |
| GT Ultra | `src/engine/gtultra/startGTUltraEngine.ts` | gtultra WASM, `gt_asid_write` -> `GTUltraASIDBridge` | one-shot at engine start | follows mode (`followSIDHardware` in start); software muted by existing bridge.onChange; toolbar button stays as override |

## Open

- Furnace SID chips (C64 6581/8580, dSID/reSID in `FurnaceDispatchEngine`):
  register writes exist only as an export capture (`getRegCaptureLog`,
  `dispatchRegCapture`), batched, not live per tick; routing live needs a
  per-chip live write callback from the WASM plus chip-id to board-socket
  mapping. Not small.
- SID dub synths (`src/engine/dub/SIDDubSynths.ts`) and SID instruments used
  outside a SID song: no register-write hook found in this pass; not checked
  in depth.
- USPlayerEngine software mute when hardware is on: owned by another agent
  (`src/engine/deepsid/engines/USPlayerEngine.ts` has their WIP).
- Manual override: turning a toolbar button off while the board is live
  stays off until the next mode change or engine start.

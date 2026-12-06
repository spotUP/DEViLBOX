---
date: 2026-12-06
topic: Automation lanes bake into format effect commands on export
status: implemented (pattern formats); Furnace + speed/tempo follow-ups open
---

# Automation bake on export (format gating Phase 4 item 3)

Owner decision 2026-12-06: automation lanes stay for every format. On save/export, lanes become the
format's own effect commands where the format has one; lanes with no command are dropped with a
`notify.warning` naming them.

## Single source

- `bakeLanesForExport(patterns, curves, formatKey, label)` in `src/lib/export/AutomationBaker.ts` is the
  one entry. It keys `FORMAT_LIMITS[formatKey]` (formatCompatibility.ts) and gates every write through
  `songCapabilities().effectFits` (registry `ui.effectTypes`), so a lane never writes an effect the
  format cannot store.
- `laneDropWarnings(curves, label)` names lanes for exports that bake nothing yet.
- `canBakeParameter(param, limits)` is exported from the baker; `useAutomationStore.addCurve` uses it
  (the store's hand-kept mirror copy is deleted).
- `automationFormatForEditorMode(editorMode)` in `src/engine/automation/AutomationParams.ts` is the one
  editorMode -> register-param family resolver (channel menu, cell menu, automation panel; three copies
  removed).
- Global lanes (channelIndex -1) live only in .dbx and are never baked or warned about.

## Gap table

| Family | Lane param | Bakes to | Dropped (warning) |
|---|---|---|---|
| MOD (modExport, OpenMPT mod) | volume | Cxx (0-64) | pan, global volume, filter cutoff/resonance, speed/tempo |
| | pitch / frequency / detune | 1xx / 2xx | |
| | vibrato / tremolo | 4xy / 7xy | |
| | dub.* | per getDubEffectMapping (format-gated) | dub moves with no MOD command |
| XM (XMExporter, OpenMPT xm) | volume | volume column 0x10+ or Cxx | filter cutoff/resonance, speed/tempo |
| | pan | 8xx (volume column Px fallback when effect slot taken) | |
| | global volume | Gxx | |
| | pitch, vibrato, tremolo | 1xx/2xx, 4xy, 7xy | |
| IT / S3M (OpenMPT it/s3m) | as XM | as XM | speed/tempo |
| | filter cutoff / resonance | Zxx (MIDI macro) | |
| Furnace .fur (sync + AY scramble) | all | nothing yet | every lane, named in one warning |
| UADE / Amiga native, SID, stream, other native drivers (exportNativeFile) | all | nothing | every lane, named in one warning |

## Changes vs before

- Three copies of the bake block in modExport / XMExporter / OpenMPTExporter folded into one call.
- Pan now prefers the 8xx effect over the coarse volume-column pan.
- Volume normalises to the format's `volumeRange` max.
- Native and Furnace exports used to drop lanes silently; they now warn.

## Open

- Furnace .fur bake: FUR_* limits and chip mappers exist in the baker, but the .fur exporter writes no
  lanes. Needs the Furnace cell effect encoding confirmed first.
- Speed/tempo lanes: no mapping (Fxx/Txx) in getEffectMapping; such lanes are dropped with the warning.

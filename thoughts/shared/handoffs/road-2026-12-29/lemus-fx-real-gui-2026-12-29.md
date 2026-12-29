# Real panels for BBE 362, RAT and Alesis 3630 (owner 2026-12-29)

Owner: "the new synths has their own real gui's use those" and "how is the fx's real ui port progressing? the fake plate dont cut it".
Goal: the three effects show the upstream JUCE panel (HardwareView.cpp compiled to wasm), in place of the drawn plates.
S = /private/tmp/claude-501/s/767449106213/scratchpad

Read first: juce-wasm/lemus-ui/README.md (steps 1 to 4), machines/ms20 there, src/components/instruments/hardware/lemus/LemusHardwareUI.tsx,
the skill synth-port, and the editors src/components/effects/editors/{Bbe362Editor,...}.tsx with their faceplates in src/components/effects/hardware/.
Upstream sources, already downloaded at commit cbbfb921: S/lemus-gui-src/machines/{bbe362,rat,a3630}. No other downloads.

Order: BBE 362 complete first (the owner is testing it), then RAT, then Alesis 3630.

Rules
- LemusHardwareUI gets its value source (read, write, lamps/levels) passed in; the MS-20 keeps working through the same component. One component, no copy.
- The panel writes through the same store path as the drawn plate, so MIDI, automation lanes and undo behave as before. While the hand holds a control, a stored value must not pull it back.
- Lamps and meters come from the engine: watchLamps / watchLevels in src/engine/lemus/LemusEffect.ts.
- The machine's own power switch must never silence the effect (owner, commit 0b1f8ab84b: parameter `power` is fixed on). A click on it in the real panel changes nothing and the panel shows it on.
- The panel fits the editor's width in the Effects dialog and in the narrow side panel, keeps its aspect ratio, and its knobs react to a pointer drag there.
- The "Show Knobs" view with design-system knobs stays: it is the keyboard and MIDI route. Name every control reachable.
- Remove a drawn faceplate only when its real panel is wired and its tests pass, and only after a grep shows nothing else uses it. lemusPlate.tsx is also used by others: check.
- Full English labels, design tokens, no emojis. Add fonts and licences to THIRD_PARTY_NOTICES.md.
- No stash, reset, restore or clean. Do not commit: the main session commits by path. Many other changed files in the tree are not yours.
- Never search the whole disk. No images. Do not touch the owner's browser tab and do not open one.
- Tests: affected files only.

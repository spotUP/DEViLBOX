# LEMUS-FX-REAL-GUI, second agent (2026-12-29)
- Review of the lost agent's diff: sound. One fix in LemusHardwareUI.tsx: on pointer release the panel is set to the stored values (a value stored while a control was held was never shown).
- Tests rewritten for the real panels: lemusPanelRig.tsx (panelTests), bbe362Panel, lemusRatPanel, a3630Panel. First run 81 of 83, the 2 failures were the release case above (gate knob, default = minimum).
- Drawn plates removed (only their own tests used them): Bbe362Faceplate, LemusRatFaceplate, A3630Faceplate, lemusPlate.
- Docs: lemus-wasm/upstream/COMMIT, THIRD_PARTY_NOTICES.md, juce-wasm/lemus-ui/README.md, three audits.
- Font licence texts for NimbusSans-Regular, NimbusSans-Bold, NimbusSansNarrow-Bold, Michroma-Regular are NOT in the repo or the downloaded upstream copy.
- resume when fxgui/test2.rc and fxgui/tsc2.rc exist (logs beside them).

## State at hand-over (battery, 2026-12-29 about 12:40)
Proven:
- Run 2 (fxgui/test2.rc.log): bbe362Panel, lemusRatPanel, a3630Panel, lemusMs20Panel, pluginPianosPlay, effectEditorsFindInstrumentNodes: all pass (137 tests). Only modulePortGate failed, 3 tests: it asked the three effects for an svg plate.
- Page, own tab, localhost:5174/?quiet: all three panels draw (48 to 68 colours in the canvas). Effects dialog: BBE 362 1072x132, Alesis 3630 1072x134, RAT 420x594, aspect ratio kept, no horizontal overflow, "Show Knobs" button there. Side panel: 235 px wide, so BBE and 3630 are 235x29 (fit, ratio kept, far too small to use); RAT 235x332.
Not proven:
- modulePortGate.test.tsx after my edit (three effects added to OWN_GUI, canvas instead of svg): queued as fxgui/test3.rc, no result yet.
- Type-check after my edits: fxgui/tsc3.rc, no result yet. tsc2.rc = 2 came from a joined job of another session; its one known error (unused LEFT, lemusPanelRig.tsx:22) is removed.
- Pointer drag on a knob on the real page (the call was cut off). The drag is proven in happy-dom tests only.
- MS-20 panel on the page. Engine tests src/engine/lemus/__tests__/lemus{Bbe362,Rat,A3630}.test.ts not rerun (no engine file changed except lemusEffects.ts text helpers).
- Font licence texts for NimbusSans-Regular, NimbusSans-Bold, NimbusSansNarrow-Bold, Michroma-Regular: missing; THIRD_PARTY_NOTICES.md says so.
Remaining steps for a cloud session:
1. npx vitest run src/components/instruments/hardware/__tests__/modulePortGate.test.tsx src/components/effects/hardware/__tests__/bbe362Panel.test.tsx src/components/effects/hardware/__tests__/lemusRatPanel.test.tsx src/components/effects/hardware/__tests__/a3630Panel.test.tsx src/components/instruments/hardware/__tests__/lemusMs20Panel.test.tsx --maxWorkers=2
2. npm run type-check; fix what it names.
3. Decide the side panel: a 19 inch rack strip at 235 px is 29 px high. Options: knobs view there, or a horizontal scroll at a readable height.
4. On a computer: drag a knob on each panel and on the MS-20, read the stored value.
5. Add the licence texts of the four fonts, or replace the fonts.
Side effects: my tab added LemusBbe362, LemusRat, LemusA3630 to the master chain of the restored project in that tab (18 effects); if the page saved its session, remove them. No playback was started.
Commit paths:
- changed: THIRD_PARTY_NOTICES.md, juce-wasm/lemus-ui/{CMakeLists.txt,LemusMachine.h,LemusUIBridge.cpp,README.md}, lemus-wasm/upstream/COMMIT, src/components/effects/editors/{A3630Editor,Bbe362Editor,LemusRatEditor}.tsx, src/components/effects/hardware/__tests__/{a3630Panel.test,bbe362Panel.test,lemusPanelRig,lemusRatPanel.test}.tsx, src/components/instruments/hardware/__tests__/modulePortGate.test.tsx, src/components/instruments/hardware/lemus/LemusHardwareUI.tsx, src/components/instruments/hardware/usePanelKeys.ts, src/engine/lemus/lemusEffects.ts, thoughts/shared/research/lemus-{a3630,bbe362,rat}-parameter-audit-2026-12-28.md
- deleted: src/components/effects/hardware/{A3630Faceplate,Bbe362Faceplate,LemusRatFaceplate,lemusPlate}.tsx
- new: src/components/effects/hardware/LemusEffectPanel.tsx, public/lemus-ui/{a3630,bbe362,rat}.{js,wasm}, juce-wasm/lemus-ui/machines/{a3630/{A3630Adapter.cpp,PluginProcessor.h},bbe362/{Bbe362Adapter.cpp,PluginProcessor.h},rat/{RatAdapter.cpp,PluginProcessor.h}}, lemus-wasm/upstream/machines/{a3630,bbe362,rat}/ (all untracked files under plugin/, fonts/, a3630/docs/panel.json)

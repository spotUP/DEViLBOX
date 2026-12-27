---
date: 2026-12-26
author: spot (agent keys)
topic: Which hardware panels draw a piano, and whether it plays
status: all 18 React panels play; the four plugin views that draw a keyboard play (Dexed, Monique, Helm, Surge)
ledger: PANEL-KEYS-PLAY-ALL, PANEL-KEYS-PLAY (thoughts/spot/todos.md)
---

# Panel keyboards audit - 2026-12-26

Owner: "the pianos needs to be playable in all hw ui's".

Source of the list: `DEDICATED_UI_MAP` in `src/components/instruments/hardware/HardwareUIWrapper.tsx`, the table that
chooses the hardware view of a synth type (53 entries). Second count from the same structure: the test
`__tests__/drawnPianoKeysPlay.test.tsx` ("every hardware panel is listed by what it draws, once") compares its five lists
with `Object.keys(DEDICATED_UI_MAP)` and fails for a panel that is in none or in two.

"Plays" means: press sounds through `usePanelKeys` (engine `ensureInstrumentReady` then `triggerNoteAttack`), release,
leaving the key, pointer cancel and closing the panel all let go, the key shows its press (`aria-pressed` and the drawing),
a held pointer plays the keys it slides onto.

## React / SVG panels with a drawn piano (18)

| Synth type | Panel file | Keys | Plays | How known |
|---|---|---|---|---|
| MdaEPiano | RhodesHardware (KeyBed) | 73, E1 to E7 | yes | drawnPianoKeysPlay.test |
| OpenWurli | WurlitzerHardware (KeyBed) | 64, A1 to C7 | yes | drawnPianoKeysPlay.test |
| SetBfree | HammondConsole (KeyBed) | 61, C2 to C7 | yes | drawnPianoKeysPlay.test (new) |
| TonewheelOrgan | HammondConsole (KeyBed) | 61, C2 to C7 | yes | drawnPianoKeysPlay.test (new) |
| D50 | D50Hardware (usePanelKeys) | 61, C2 to C7 | yes | drawnPianoKeysPlay.test (new) |
| CZ101 | CZ101Hardware (usePanelKeys) | 49, C2 to C6 | yes | drawnPianoKeysPlay.test (new). Tone keys 1 to 8 choose patches and are not part of the piano |
| ZynAddSubFX | ZynAddSubFXHardware (usePanelKeys) | 97, C0 to C8 at octave 0 | yes | drawnPianoKeysPlay.test (new) |
| Chordism, Fm1Amb, Monk, Tulle, Bass303, DfdAcid, MiniTone303, Atek303 | FM1Panel -> VibePanel keybed | 27 from F3, OCT- / OCT+ | yes, REPAIRED | openFirmwareHardwareUI.test (Chordism, Monk played; all eight share FM1Panel) |
| KWasub | KWasubHardwareUI -> VibePanel keybed | 27, note from the firmware (`keyNote`) | yes, REPAIRED | openFirmwareHardwareUI.test |
| VibeHost | VibeHostHardwareUI -> VibePanel keybed | 27 | yes, own route | vibeHostHardwareUI.test. The loaded firmware is the sound engine, so a key is a `VIBE_EVENT.KEY` to it, not an engine note. Gets slide, cancel and close-release from VibePanel |
| Fm1Dub | Fm1DubHardwareUI -> VibePanel keybed | 27 from F3 (`keyNote`) | yes, REPAIRED; silent where the firmware's page uses the keys as controls | openFirmwareHardwareUI.test |

18 of 18 play.

### What was dead and what was changed

- FM1Panel (eight synths) and K-WASUB used a second mechanism, `playNote` in FM1Panel.tsx: it looked the live synth up in
  `engine.instruments` and did nothing when the instrument had not been built yet (a new instrument, or one never played),
  so the piano was silent until something else had played the instrument. `playNote` is deleted; both go through
  `usePanelKeys().play`. FM1Panel now also remembers the note each key started, so OCT- / OCT+ during a held key does
  not leave a note hanging.
- VibePanel (all eleven FM-1 panels): keys had press, release and leave only. Added: pointer cancel, slide (a held
  pointer entering a key plays it, pointer capture released on press so a finger slides too), release of every held key
  when the panel closes, `aria-pressed` true while held (before: only the firmware's light).

### DUB-1 (Fm1Dub): repaired in a second pass

The first version of this audit was wrong about OCT- / OCT+: on DUB-1 they are the level of the layer on the screen
(5 down / up, held: mute), not octaves (firmware/src/app/ui.c:10-12, `oct_press`). Key 0 is always F3
(ui.c, `toggle_note((5 + i) % 12)` "key 0 is F3"). On the device a key never sounds a note by itself: it adds the note
to the scale or takes it out, sets the root on the Chords page, and is a control on the Arrangement and Pattern pages,
with REC held, and under a question on the screen.

- Native: `fm1dub_ui_key_note(k)` in `fm1dub-ui-wasm/src/fm1dub_ui_shim.c` (the shim, as K-WASUB has it; `upstream/` is
  copied unchanged): 53 + k, or -1 while the keys are controls.
- `Fm1DubHardwareUI.tsx`: a key reaches the firmware as before and also plays the engine through `usePanelKeys`. The
  Drum Kit voice answers MIDI notes 36 to 46 only (`FM1DUB_KIT_NOTES`), so there the keys sound two octaves lower.
- As before, a key also changes the scale on the firmware's screen; that scale is not written to `instrument.fm1dub.pool`.

## Plugin views drawn by WASM (7)

Tested in `hardware/__tests__/pluginPianosPlay.test.tsx`: the shipped UI builds run in the real views, a pointer presses the
drawn key, and the sound engine is a stand-in. Not clicked in a browser, sound not measured.

| Synth type | Own keyboard plays | Evidence | Repair |
|---|---|---|---|
| DX7 (Dexed) | yes | DexedUIBridge.cpp:73 `MidiForwarder` -> `window._dexedUIMidiCallback` -> `usePluginKeys`. No octave fault before or after: DX7Synth reads a number as a MIDI note, and the hook sends note names; all 128 numbers come back from `noteToMidi` unchanged | Was silent on an instrument never played; the lookup in `engine.instruments` is gone |
| OBXf | draws no keyboard | CORRECTED: this row said "half". third-party/OB-Xf-main/src has no keyboard component, and the widget list in assets/binary/VectorTheme/theme.xml holds knobs, buttons, menus, labels and voice lights only. OBXfUIBridge.cpp:56 defines a `MidiForwarder` but never attaches it, so `_obxfUIMidiCallback` could not fire | None. The callback that could not fire is removed from the wrapper; the unused C++ class stays until the next build. Backdrop picture not looked at |
| Monique | yes | MoniqueUIBridge.cpp forwarder -> `_moniqueUIMidiCallback` -> `usePluginKeys` | Was silent on an instrument never played |
| Helm | yes | HelmUIBridge.cpp `MidiForwarder` on `getKeyboardState()` -> `_helmUIMidiCallback` -> `usePluginKeys` | Was silent: the bridge had no listener. HelmUI rebuilt |
| Surge | yes, when shown | SurgeUIBridge.cpp `MidiForwarder` on `midiKeyboardState` -> `_surgeUIMidiCallback` -> `usePluginKeys`. The keyboard is off at first, as in Surge; Menu, Workflow, Virtual Keyboard shows it and the picture grows from 711 to 773 lines (done with mouse and key calls on the built module) | Was silent: the bridge had no listener. SurgeUI rebuilt |
| Odin2 | no keyboard in the bridge | Odin2UIBridge.cpp: no keyboard or MIDI text at all; `juce-wasm/odin2-ui` has no `MidiKeyboardComponent` | None: no keyboard component and no keyboard drawing in third-party/odin2-master/Source (its backdrop picture was not looked at) |
| Amsynth | no keyboard in the bridge | AmsynthUIBridge.cpp: MidiController is null, no note call | None: the skin draws no keys (third-party/amsynth-master/data/skins/default/background.png looked at; layout.ini holds knobs and popups only) |


## Panels that draw no piano (28)

MAMETR707, TR808, TR909 (step and drum keys, usePanelSteps), Synare (pad, plays through usePanelKeys), MAMETMS5220
(letter keys speak), MAMECMI (monitor and light pen), RaffoSynth, MAMERSA (MKS-20 is a rack module), MAMEVFX, MAMEDOC,
MAMEFZPCM, MAMEPS1SPU, MAMEZSG2, MAMEKS0164, MAMESWP00, MAMESWP20, MAMERolandGP, Braids, Plaits, Elements, Rings, Lace
(Eurorack faceplates; Elements and Lace have a play button, not a piano), VL1 (sound, octave and rhythm buttons only; the
note buttons of the real VL-1 are not drawn), V2, TunefishSynth, WaveSabreSynth, OidosSynth.

TB303 (not touched, state recorded): TB303Hardware.tsx / TB303DevilFishPanel.tsx draw no piano. The one-octave pitch
buttons of the real machine are the step keys under the panel (AcidStepRow, usePanelSteps, commits 76bfe2ca6b and
288f010002); they write the pattern and are not routed through usePanelKeys. Whether the owner wants them to sound a
note when pressed is a question for the owner.

How known for this group: source reading of each panel file (no key drawing, no key role), not a render of each panel.

## Limits

- The guard cannot see a drawing. A new panel fails the test until someone puts it in a list; a panel wrongly put in
  `NO_PIANO` passes.
- No sound was measured and no browser was opened: proof is the engine calls in jsdom tests.

## 2026-12-27 recount (agent panelkeys)

- `DEDICATED_UI_MAP` now has 54 entries: MAMEES5503 (Mirage, KeyBed, 61 keys C2 to C7) joined the pianos, 19 play.
- Corrected: the 303 step row (AcidStepRow, under TB303, Bass303, MiniTone303, Atek303) draws one octave of note keys and
  plays them through usePanelKeys. They were switched off while the chosen step lay past the end of the pattern; that
  is removed. With these four, 23 panels draw note keys and 23 play.
- New guard in drawnPianoKeysPlay.test.tsx: a hardware .tsx that names piano keys and uses neither usePanelKeys,
  usePluginKeys nor KeyBed fails unless listed with a reason. It reads words, not drawings.
- Not run when written (queue); not checked in a browser.

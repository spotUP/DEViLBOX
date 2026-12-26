---
date: 2026-12-26
author: spot (agent keys)
topic: Which hardware panels draw a piano, and whether it plays
status: all 18 React panels play; plugin views open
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

## Plugin views drawn by WASM (7) - not edited (PANELS-IDLE-PAINT not committed)

Read from the wrapper `*HardwareUI.tsx` and the bridge `juce-wasm/<name>-ui/*UIBridge.cpp`. Not clicked, not measured.

| Synth type | Own keyboard reaches the engine | Evidence | Exact repair |
|---|---|---|---|
| DX7 (Dexed) | half: only when the instrument already exists in the engine | DexedUIBridge.cpp:73 `MidiForwarder` -> `window._dexedUIMidiCallback` -> DexedHardwareUI.tsx:306 looks up `engine.instruments`, returns when missing; sends the MIDI number to `triggerAttack` (the FM-1 panels had an octave fault from exactly this: a number is read as Hz by Tone-style synths. Unverified for the DX7 synth class) | In DexedHardwareUI.tsx call `const { play } = usePanelKeys(instrumentId)` and make the callback `play(note, type === 'noteOn')`; drop the lookup |
| OBXf | half, same reason | OBXfUIBridge.cpp:56 -> `_obxfUIMidiCallback` -> OBXfHardwareUI.tsx:283 posts to `synth._worklet`, returns when missing | Same: `usePanelKeys().play` in the callback |
| Monique | half, same reason | MoniqueUIBridge.cpp forwarder -> `_moniqueUIMidiCallback` -> MoniqueHardwareUI.tsx:231 posts to `synth._worklet`, warns when missing | Same: `usePanelKeys().play` in the callback |
| Helm | no | HelmUIBridge.cpp has no keyboard listener and HelmHardwareUI.tsx no note call. The editor always draws one: third-party/helm-master/src/editor_sections/synthesis_interface.cpp:42-43 (`new MidiKeyboard`, `addAndMakeVisible`), place at :199 | Native: add a `MidiKeyboardState::Listener` in HelmUIBridge.cpp as DexedUIBridge.cpp:73 does, calling `window._helmUIMidiCallback`; then the wrapper as above |
| Surge | no | SurgeUIBridge.cpp forwards computer keys to the editor, no note listener. The virtual keyboard is off at first (`ShowVirtualKeyboard_Plugin` false, third-party/surge-xt/src/surge-xt/gui/SurgeGUIEditor.cpp:3075-3085; our bridge does not set it), but Surge's own menu switches it on (SurgeGUIEditorMenuStructures.cpp:1406-1411) | Same as Helm, `window._surgeUIMidiCallback` |
| Odin2 | no keyboard in the bridge | Odin2UIBridge.cpp: no keyboard or MIDI text at all; `juce-wasm/odin2-ui` has no `MidiKeyboardComponent` | None: no keyboard component and no keyboard drawing in third-party/odin2-master/Source (its backdrop picture was not looked at) |
| Amsynth | no keyboard in the bridge | AmsynthUIBridge.cpp: MidiController is null, no note call | None: the skin draws no keys (third-party/amsynth-master/data/skins/default/background.png looked at; layout.ini holds knobs and popups only) |

These three wrapper repairs (Dexed, OBXf, Monique) are TypeScript only and need no build; they wait for PANELS-IDLE-PAINT
because that row rewrites the same files.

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

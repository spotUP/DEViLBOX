# Owner test rounds, 2026-12-28

Place: LOCAL http://localhost:5174. Reload the tab before the first round (and after any code change). One song or panel per round; answer PASS or the number that failed. Steps come from the ledger rows; button names not re-checked against source for every step. Nothing here was run or heard by the writer.

## Round 1: Silver theme (303 look), whole app  (18 rows)

Load: Settings > Theme > Silver. No song needed; open one for the pattern screen.

1. Switch the light Day, Night, Night Colour. Look at the tracker: pattern screen, footer buttons, instrument list, button shadows.
   - PASS: Looks like the 303 mockups in all three lights; space between buttons; one shadow style; no red text; notes in the 303 print colours; no name column when no instrument has a name; the instrument list is as wide as its text.
   - FAIL: A flat or mixed surface, buttons touching, clipped or too wide list.
   - Closes: SILVER-FULL-UI-MATCH, OWNER-TEST, INSTRUMENT-NAME-COLUMN-COLLAPSE, SILVER-TRACKER-SCREEN-LOOK, SILVER-BUTTON-SPACING, SILVER-BUTTON-SHADOWS, INSTRUMENT-LIST-WIDTH, SILVER-GRIT-TOGGLE
2. Open the Dub Deck, the DJ view mixer, Settings, DJ Sets, drum pads, and one synth editor.
   - PASS: Every one has the 303 knobs, keys and switches.
   - FAIL: Any panel still in the old look.
   - Closes: SILVER-SYNTH-EDITORS, SILVER-DUB-DECK, SILVER-DJ-MIXER, SILVER-SETTINGS-SETS-DRUMPADS
3. Create a TB-303 (DB303) instrument, open its editor, visit each tab in each light. Then press Pop Out.
   - PASS: Editor matches the hardware: square switch corners, knob shadows do not jump on hover, a smiley sticker on every 303; the popped-out window shows the whole DB303 panel and Cutoff changes the sound while a note plays.
   - FAIL: Cut corners, shadow jumping, no sticker, part of the panel missing, silent knob.
   - Closes: DB303-REPLACE-HARDWARE-FACEPLATE, DB303-SWITCH-CORNERS, DB303-KNOB-SHADOW-HOVER, SILVER-DB303-EDITOR-1TO1, SILVER-SMILEY-STICKERS
4. Night Colour: select instruments of different kinds. Then Settings > Instrument Colors off, on, and change Color By.
   - PASS: Panel light changes colour with the instrument, turns neutral when off, follows Color By.
   - FAIL: Colour stays the same.
   - Closes: HARDWARE-COLOURED-LIGHT

## Round 2: Drawn hardware panels, set 1  (11 rows)

Load: Create each instrument from the add instrument window, Hardware UI on: TR-909, TR-707, Minimoog, ESQ-1, Speak and Spell, Synare 3, Rhodes, Wurlitzer, Hammond.

1. Judge each panel as a drawing of the real unit (TR-909 also: all note signs present; TR-707: memory cartridge drawn).
   - PASS: Looks like the hardware, nothing missing.
   - FAIL: Name the synth and what is missing.
   - Closes: PANEL-TR909, PANEL-KEYS, PANEL-ANALOG, PANEL-SPEAK-SYNARE, PANELS-OWNER-LOOK, TR909-MISSING-NOTES, TR707-CARTRIDGE
2. Drag knobs on Minimoog, ESQ-1, Rhodes, Wurlitzer, Hammond, Speak and Spell while a key sounds.
   - PASS: A short drag moves the knob clearly and the sound follows.
   - FAIL: Knob barely moves or snaps back.
   - Closes: PANEL-KNOBS-RESPOND
3. TR-707: press each Sound Bank lamp line, then play keys.
   - PASS: Lamp moves, display names the bank, sound changes.
   - FAIL: Same sound for all banks.
   - Closes: TR707-EXPANSION
4. Add a synth that has no drawn panel of its own, and MAMETIA.
   - PASS: It opens on a realistic generic panel; the switch goes to the plain view and back; TIA shows its 6 controls.
   - FAIL: No controls.
   - Closes: GENERIC-REAL-PANEL, TIA-NO-CONTROLS

## Round 3: Plug-in views (Surge, Aelapse, menus, Helm, Vital, MDA)  (10 rows)

Load: Master effects and the add instrument window.

1. Master effects: add Aelapse Tape+Springs, open it. Turn three knobs, preset button top right, Save Preset to File; pick preset 'dreamy'; Load Preset from File with your file; close and reopen. Then load any other file renamed .preset.
   - PASS: A .preset file lands in Downloads; knobs and sound return; wrong file gives 'is not an Aelapse preset. Nothing was changed.'
   - FAIL: Nothing happens on Save or Load.
   - Closes: AELAPSE-PRESET-FILES-OWNER-TEST
2. Open DX7 (Dexed), OB-Xf (legato menu) and the other plug-in views and click their menus. Helm hardware view: Export, Browse, Import Bank; Odin2: a filter arrow.
   - PASS: Each menu opens inside the view, a pick changes the control, outside click closes; Helm downloads a .helm and the page keeps running.
   - FAIL: Menu outside the view or page frozen.
   - Closes: VIEWFREEZE, JUCE-MENUS-OWNER-TEST
3. Add Surge: check the interface has at least 3 columns. Import /Users/spot/Code/DEViLBOX/third-party/surge-xt/resources/test-data/patches/ADSR-Self-Oscillate.fxp, play, turn Cutoff; then Church.fxp, open the drawn editor, change an effect type, turn its knobs, save and reload the song.
   - PASS: Patch sounds (not the init sound), knobs and effects of the patch are shown, the effect values survive reload.
   - FAIL: One column, floating menu bar, init sound, values lost.
   - Closes: KNOBSTORE-SURGE, SURGE-VIEW-PATCH-VALUES, SURGE-ENGINE-FX-TYPE-LOSES-VALUES, SURGE-REAL-INTERFACE
4. Open Vital then MDA EPiano. Then in the add instrument window pick Vital, hold a key and turn Frame, Spectral Morph, Distortion, Filters Cutoff/Resonance/Drive, LFO 1 Tempo; try the preview keys.
   - PASS: No Hardware UI switch on a generic panel without a drawn one (note: later generic-panel row may add it, say what you see); each knob is heard; preview notes release.
   - FAIL: Dead knob or hanging preview note.
   - Closes: GENERIC-DRAWN-PANEL-REMOVE, PREVIEW-ID-65535, VITAL-KNOBS-DEAD

## Round 4: Chip instruments: levels and tuning  (9 rows)

Load: New song; add instruments from the add instrument window.

1. FormantSynth: Robot Talk, Ethereal Choir; drum pad menu Vowel A, Alien, Vocal Pluck. Furnace OPM and OPN, play C4; OPZ E.Piano too.
   - PASS: About equally loud.
   - FAIL: One much quieter or louder.
   - Closes: DEADCTL-FORMANT-LOUDNESS, FURNACE-OPM-PRESET-QUIET, FURNACE-OPZ-PRESET-QUIET
2. C352, ICS2115, YMF271, Roland SA: play A-3, E-4, C-5 beside a normal synth; YMF271 Attack over whole range; RF5C400 and C352 soft/hard C-4; release E-4 while C-4 held; YMF271 Total Level 60.
   - PASS: Same pitch as normal synth, stops on release, hard louder, only released key stops, Level 60 much softer.
   - FAIL: Say which.
   - Closes: MAME-CHIP-TUNING-EAR, MAME-CHIP-REST-EAR
3. CEM3394 Volume knob; KS0164 and ZSG-2 (needs zsg2.zip) Release up while holding and releasing a key; ZSG-2 Attack too.
   - PASS: Volume changes level; tails get longer.
   - FAIL: No change.
   - Closes: CHIP-KS0164-RELEASE-DECISION, CHIP-ZSG2-RELEASE-DECISION, CEM3394-VOLUME-KNOB
4. SP0250 with vowel AA: C-4, E-4, G-4, then pattern C-4 with 3xx to G-4.
   - PASS: Voice follows notes and glides.
   - FAIL: Fixed pitch.
   - Closes: MAME-CHIP-BEND-EAR

## Round 5: Drawn panels, set 2 (chips and D-50)  (8 rows)

Load: Add instruments from the add instrument window.

1. Add Roland D-50, play C4, open the hardware view, then open the preset list and pick from DEViLBOX and the three bank groups while holding a key.
   - PASS: Soft detuned saw and square, in tune, not a piano; panel looks like the photo with no cut-off; every preset sounds different and moves the panel values.
   - FAIL: Piano sound, clipped panel, silent or identical presets.
   - Closes: D50-REAL-ENGINE, D50-NO-PRESETS, D50-HARDWARE-PANEL-BUILD
2. Add Roland SA: press voice button E-Piano 1, then Tremolo On and turn Tremolo Depth up.
   - PASS: MKS-20 rack panel (not D-50), lamp moves, sound changes, pulses.
   - FAIL: D-50 panel or no change.
   - Closes: MAMERSA-WRONG-FACEPLATE
3. Add OKI MSM5232 (MAME), Hardware UI on. Add PS1 chip as well. Narrow the window.
   - PASS: Panel as wide as the editor, pointer lines turn, labels readable, nothing cut off horizontally.
   - FAIL: Small or cut-off panel.
   - Closes: CHIP-PANEL-SIZE, DRAWN-PANEL-WIDTH
4. Add ZynAddSubFX: drawn view, then Hardware UI off: tabs ADD, SUB, FILTER, FX (wide and about 720 pixels). Then step the preset list from Warm Pad to Metal Hit.
   - PASS: No label touches another; each preset sounds different, similar level.
   - FAIL: Overlapping labels or same sound.
   - Closes: ZYN-KNOB-LABELS-OVERLAP, ZYN-MORE-PRESETS

## Round 6: Chip instruments: presets and held keys  (8 rows)

Load: New song.

1. Fairlight presets CMI Sine Voice, Sawtooth Lead, Square Bass, Organ, Soft Square, Harmonic Pad; hold a key; Envelope tab, Envelope Mode Loop, Rate; then play a chord.
   - PASS: Presets differ, envelope loops, no stuck notes.
   - FAIL: Stuck note or identical presets.
   - Closes: FAIRLIGHT, FAIRLIGHT-STUCK-NOTES
2. Apple Sound Chip: presets ASC Sine, ASC Square; Attack, Release, Waveform. Casio FZ PCM: 8 presets and Wave. YM2610B, YM2151, OPL3, Genesis FM, OPLL, ESQ-1 Bass/Gritty Keys presets.
   - PASS: Each preset sounds different and knobs react.
   - FAIL: Beep or same sound.
   - Closes: CHIP-PRESETS-EMPTY, FZ-PRESETS-SAME, APPLE-CHIP-FAIL
3. Turn a knob, then pick a preset (YMF271 and others). Roland GP instrument plays.
   - PASS: Preset wins over the earlier knob; GP sounds.
   - FAIL: Knob overrides preset or silence.
   - Closes: MISSING-CHIPS, CHIP-PRESET-KNOBS
4. Polyphonic off on V2 Speech, RaffoSynth, CalfMono, VL1 (and two more): hold C E G, release in any order.
   - PASS: Each release ends its own note.
   - FAIL: Wrong note ends or hangs.
   - Closes: POLYPHONIC-OFF-KEY-OFF

## Round 7: Panel look, boot logo, format theme  (7 rows)

Load: Reload the tab; then Settings > Theme > Modern Dark.

1. Reload and watch the boot logo and the logo in the top bar.
   - PASS: The logo animates in once, the hop is not cut at the top, one eye blinks.
   - FAIL: Cut hop, double animation, no blink.
   - Closes: DEVILBOX-LOGO-ANIMATED, BOOT-LOGO-STAYS-IN
2. Modern Dark: look at the toolbar panel.
   - PASS: Lighter panel surface, no boxes, no Transport or File labels.
   - FAIL: Boxes or labels still there.
   - Closes: PANEL-LIGHT-SURFACE
3. In Settings turn the format theme switch on, pick Noisetracker, load /Users/spot/Code/DEViLBOX/public/data/songs/mod/world class dub.mod and reload. Then turn the switch off.
   - PASS: The pick stays after load and reload; off: the song theme returns at once.
   - FAIL: Theme jumps back.
   - Closes: FORMAT-THEME-PICK-NOT-KEPT
4. Look at the status bar (LUFS), the knob bank toggle, the page arrows.
   - PASS: Same 3D bevel as the theme, padding left and right in every button.
   - FAIL: Flat element or text touching the edge.
   - Closes: THEME-BEVEL-MISMATCH, COMPONENT-NOT-IN-THEME, BUTTONS-NO-SIDE-PADDING

## Round 8: Editing imported formats 1  (7 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/aprosys/Petter A. Urkedal/cliffs.aps

1. Open an AProSys instrument, play, turn Row Length under Steps of the Song, draw in Sample Data of the Song; then mercenary.aps.
   - PASS: Playhead stays with the music; sound changes.
   - FAIL: Drift or no change.
   - Closes: APROSYS-EDITOR-REST
2. Load /Users/spot/Code/DEViLBOX/public/data/songs/quartet-psg/- unknown/flimbo's quest.sqt, change a note in the first pattern. Then quartet-st/demo5.4v with SMP.set: change, delete, type on an empty row, export, reload.
   - PASS: Grid matches sound, edits heard and kept, empty row gives a reason.
   - FAIL: Edit lost or wrong note.
   - Closes: QUARTET-ASHLEYHOGG-OPEN, QUARTET-ST-EDIT-OWNER-TEST, QUARTET-ST-SLIDE-PLAYER-DEFECT
3. Load /Users/spot/Code/DEViLBOX/public/data/songs/ad-lib/Visual Composer/_unknown/startrek.rol, change a note; channels.rol; and /Users/spot/Code/DEViLBOX/public/data/songs/ad-lib/AdLib Tracker 2/Nula/kulje.a2m first note channel 1.
   - PASS: Change heard; channels.rol shows a read-only notice.
   - FAIL: Old note.
   - Closes: EDITS24, EDITS-REACH-A2M
4. Load /Users/spot/Code/DEViLBOX/public/data/songs/ad-lib/EdLib D00/Drax/beyond minds.d00, then ad-lib/AMusic/Void (AU)/mindflux bbs intro tune.amd and ad-lib/Digital FM/VanDerNurd Music/happy tune.dfm: change a note and an instrument.
   - PASS: Edit heard and only that cell changes.
   - FAIL: Other rows change too.
   - Closes: ADPLUG-SINGLE-CELL-FAULTS

## Round 9: 303 songs  (6 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/devilbox/Phuture - Acid Traxx.dbx  (then The Pump Panel - Confusion (Blade).dbx, Woody McBride - The Birdman.dbx, Acid Pattern 1.dbx in the same folder)

1. Play several Acid Pattern songs and the demo songs.
   - PASS: They sound like the source patterns and like songs.
   - FAIL: Empty, wrong notes.
   - Closes: ACIDMACHINE-303-PATTERNS, DEMO-SONGS
2. Play Confusion (Blade).
   - PASS: 134 BPM with the sourced effects and sting.
   - FAIL: Slow (120) or dry.
   - Closes: CONFUSION-SOURCED-FX
3. Play two or three of the songs with more than drums and 303; compare with The Birdman.
   - PASS: Fuller, electronic, not folk.
   - FAIL: Folk feel or thin.
   - Closes: FULLER-SONGS, NOT-FOLK
4. Play the songs in /Users/spot/Code/DEViLBOX/public/data/songs/devilbox/303-own.
   - PASS: Good as own songs.
   - FAIL: Name the weak one.
   - Closes: OWN-SONGS

## Round 10: 303 voice versions and reverb  (6 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/devilbox/303-alt/Phuture - Acid Traxx (Voices).dbx

1. Play the whole song.
   - PASS: No crackle, not overloaded.
   - FAIL: Crackle or dropouts.
   - Closes: VOICES-SONG-TOO-HEAVY
2. First pattern with notes on TB-303: '+' in the header, Space Echo: Mix, draw bottom to top, play, stop.
   - PASS: Echo grows as drawn; the knob returns on Stop.
   - FAIL: No change.
   - Closes: VOICE-FX-LANE
3. Load Acid Pattern 8 (Alt).dbx (same folder): play, turn a reverb Decay and Wet knob; then Space Echo mode 4 to 7 while playing. Then 303-dirty/Twin Solder (Dirty).dbx.
   - PASS: Reverb as before, no click, the tail is there after the mode switch.
   - FAIL: Click, crackle, tail cut.
   - Closes: REVERB-FAST, SPACE-ECHO-REVERB-TAIL
4. Play the Voices songs: Higher State, Acperience, Kiln Fever (male); I Feel Love, Are You There, Mercury Stairs (female).
   - PASS: Voices sit on the beat and answer each other.
   - FAIL: Raw or off-beat voices.
   - Closes: VOCAL-SONGS-MALE, VOCAL-SONGS-FEMALE

## Round 11: Up Rough Ting: panel and pads  (6 rows)

Load: Add an Up Rough Ting instrument, open Desktop view.

1. Load Pack > /Users/spot/Downloads/ep-40-factory-content-C42FyxWp.pak (note whether the load place is easy to find), then press pads with Keys on and off.
   - PASS: Load is easy to find; pads play their sounds, no repeated thud.
   - FAIL: Thud on every pad or layers silent.
   - Closes: TING-LOAD-HARD-TO-FIND, TING-PACK-THUD-ALL-LAYERS
2. Give a pad a synth sound from the sound list; turn Drive, then Duck with a kick; hold Note Repeat; Chop to Pads on a loop.
   - PASS: Bass/lead/siren plays; louder and dirtier, dips under the kick; repeats in time; parts on next pads in order.
   - FAIL: Say which step.
   - Closes: TING-PANEL-OWNER-TEST
3. Expand Synth: Group B, C, D; press a pad; Tempo, Effect then Plus; Level fader; Sound twice. Check the Group heading and the 'C Chords' key.
   - PASS: Every mark, lamp and digit follows; no text cut.
   - FAIL: Stale mark or cut text.
   - Closes: TING-CLICK-TEST, TING-DISPLAY-LIKE-THE-BOX
4. Press Keys: change octave with Plus/Minus, knob X (scale), knob Y (key); pads 1 to 8; record mode and type, play back, undo, save, reload.
   - PASS: Display shows 'Keys <pad> C4 Major'; pads play the scale; rows show K plus hex; same melody back.
   - FAIL: Other pads sound, or rows lost.
   - Closes: TING-KEYS-OWNER-TEST

## Round 12: Selected rows and list frame  (6 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/delta-music-2/anthrox_intro.dm2

1. Look at the SEQ editor selected row and the selected row in the instrument list.
   - PASS: Pleasant background, bright text without shadow, same rule in both.
   - FAIL: Dull or shadowed text.
   - Closes: SEQ-SELECTED-ROW-LOOK, INSTRUMENT-SELECTED-ROW-LOOK
2. Look at the frame of the SEQ list.
   - PASS: Frame is complete and matches the bevel.
   - FAIL: Broken or doubled frame.
   - Closes: SEQ-LIST-FRAME-OWNER-LOOK
3. Settings > Theme: pick DeltaMusic.
   - PASS: Grey components sit on a lighter blue and read well.
   - FAIL: Grey on dark blue.
   - Closes: DELTAMUSIC-GREY-ON-BLUE
4. Click through a few retro themes with Settings and a dialog open (cover designer too).
   - PASS: No overlapping text or cramped buttons.
   - FAIL: Name theme and screen.
   - Closes: RETRO-THEMES-TIGHT, RETRO-THEMES-ROUND-3

## Round 13: Keys and held notes on loaded songs  (6 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/syntracker/storm.synmod  (then the files named below)

1. storm.synmod instrument 1: hold a key, turn Volume. Then autumn melodies.synmod (same folder): change Morph Speed, save project, reload, play.
   - PASS: Held note changes at once; the edit survives.
   - FAIL: Only next key changes; edit lost.
   - Closes: SYNTRACKER-SYNTH-EDIT-LIMITS, KEY-VOICES-HELD-EDIT
2. Load /Users/spot/Code/DEViLBOX/public/data/songs/quadra-composer/synth_corn.emod: hold a sustaining instrument, select another, tap a key.
   - PASS: First keeps sounding.
   - FAIL: It cuts.
   - Closes: SONG-ENGINE-KEYS-SHARE-ONE-VOICE
3. Load /Users/spot/Code/DEViLBOX/public/data/songs/art-of-noise/action_section.aon: turn bottom row knobs (Attack ...) on a sample. Load /Users/spot/Code/DEViLBOX/public/data/songs/ahx/amanda.ahx: press Z.
   - PASS: Knobs act; Z gives C-3.
   - FAIL: Dead row or wrong octave.
   - Closes: KNOB-ROW-DEAD-ON-SAMPLES, HIVELY-KEY-OCTAVE
4. Load /Users/spot/Code/DEViLBOX/public/data/songs/organya/obj0640-1.org: hold a key on instrument 1, tap instrument 9, play; same with /Users/spot/Code/DEViLBOX/public/data/songs/studio-pixel---piyopiyo/obj0176-1.pmd.
   - PASS: Each sounds, melody ends on release, drums ring.
   - FAIL: Silent keys.
   - Closes: ORGANYA-KEYS-SILENT

## Round 14: Higher State of Consciousness  (5 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/devilbox/Josh Wink - Higher State Of Consciousness (Two 303s).dbx

1. Play from the start for about one minute.
   - PASS: The song starts quiet and builds up; it does not start with a screaming 303.
   - FAIL: Full force at once.
   - Closes: HIGHER-STATE-SLOW-BUILD
2. Listen to the two 303 patterns and the held notes.
   - PASS: The patterns follow each other instead of playing side by side; held and slid notes ring to their full length.
   - FAIL: Notes cut short or both lines at once.
   - Closes: HOLD-CUT-SHORT, HIGHER-STATE-ARRANGEMENT
3. Listen to the knob sound and the effects.
   - PASS: The knob values you tuned before are back; the effects sit on the instrument, not on the whole song.
   - FAIL: Default-sounding 303 or effects on everything.
   - Closes: HIGHER-STATE-FX-ON-INSTRUMENT, HIGHER-STATE-TUNED-KNOBS

## Round 15: TB-303 editor: LFO and macros  (5 rows)

Load: Add a TB-303 instrument.

1. Look for Add LFO, press it, then Assign.
   - PASS: Button is there; Cutoff, Reso, EnvMod, Decay, Accent, Level are marked.
   - FAIL: No button, or 'assigning' with nothing to click.
   - Closes: PANEL-NO-ADD-LFO-SEEN, LFO-ASSIGN-STUCK
2. Look at the panel after adding the LFO.
   - PASS: The panel grows; nothing is cut off.
   - FAIL: Panel cut off under the divider.
   - Closes: MACROS-PANEL-CUT-OFF
3. Click the framed Cutoff knob, hold a key.
   - PASS: Filter sweeps; the LFO 1 card gets a Cutoff row with an Amount knob.
   - FAIL: No wobble.
   - Closes: MACRO-EDITOR-SHOW-ME
4. Same Assign on Buzz3o3, V2, Dexed (Space Laser, Synare): connect with Add in the list.
   - PASS: Every knob can be targeted.
   - FAIL: A knob cannot be reached.
   - Closes: ASSIGN-UNNAMED-KNOBS

## Round 16: World class dub: mixer, tempo, pan  (5 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/mod/world class dub.mod

1. Before the first Play move a mixer fader and pan; then play and move again. Set stereo separation 0 and pan one channel hard left.
   - PASS: Faders work before and during play; only the left side sounds that channel.
   - FAIL: 'Not available' notice or no effect.
   - Closes: PAN-KNOBS-VS-STEREO-SEPARATION, MIXER-MOD-LIMITS
2. Mixer channel 1: add Feedback Delay with BPM sync 1/4. Set BPM 90, then 125.
   - PASS: Song audibly faster again at 125, echo follows (0.48 s).
   - FAIL: Song or echo stays slow.
   - Closes: ECHO-TEMPO-BACK-UP
3. Type a BPM, then move the Pitch slider.
   - PASS: Pitch multiplies your typed BPM.
   - FAIL: Slider resets to the module tempo.
   - Closes: PITCH-SLIDER-OVERWRITES-BPM
4. Engine setting mod = uade (Settings), reload the song.
   - PASS: The 4-channel MOD plays through UADE.
   - FAIL: Setting ignored.
   - Closes: MOD-UADE-SETTING-DEAD

## Round 17: Sample tools and Milky (XM)  (5 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/xm/Organic - Lez Rok.xm

1. Right-click the pattern > Render Pattern to Sample... into a new instrument; play it; save XM, reopen.
   - PASS: New instrument 17 sounds on keys and in pattern, survives reload.
   - FAIL: Missing or silent.
   - Closes: MILKY-PATTERN-TO-SAMPLE, XM-NEW-SAMPLE-INSTRUMENT
2. Sample editor: compressor, saturation, swept filter, exciter, grainy stretch, equalisers, modulating pastes, repeat last effect, live listening.
   - PASS: Each audibly does its job.
   - FAIL: Name the tool.
   - Closes: MILKY-SAMPLE-TOOLS
3. Right-click pattern: Split Channel..., Effect Operands..., Relocate Effects (Transpose already passed).
   - PASS: Cells change as named, undo restores.
   - FAIL: Wrong cells.
   - Closes: MILKY-PATTERN-TOOLS
4. Bake a synth instrument with PRO, save, reload.
   - PASS: Plays the same after reload, correct note names.
   - FAIL: Silent or wrong pitch.
   - Closes: BAKE-PRO-FAULTS

## Round 18: DJ view  (5 rows)

Load: DJ view.

1. Load a .dbx on a deck.
   - PASS: It plays.
   - FAIL: Refused.
   - Closes: DJ-DBX
2. Run Analyze on a playlist with .dbx and new Modland songs (Network tab of the browser open).
   - PASS: All analyse; no 'render/analyze' call; tempo, key, energy filled; faster than before.
   - FAIL: Failures or two renders.
   - Closes: DJ-DBX-PLAYLIST-ANALYZE, DJ-ANALYZER-FASTER, ANALYZER-ONE-RENDER
3. Master Tuning 430 with /Users/spot/Code/DEViLBOX/public/data/songs/tfmx/mdat.x-out if present, and headphone split in Headphone Setup.
   - PASS: Pitch drops; headphone output separate.
   - FAIL: No effect.
   - Closes: DEADCTL-UNSETTABLE-STATE

## Round 19: Duty Cycle: drums, singing, SAM  (4 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/devilbox/Duty Cycle.dbx

1. Play from the start and watch the drum channels.
   - PASS: Kick, snare and hats are heard wherever drums are listed.
   - FAIL: Drum notes shown but silent.
   - Closes: SONG-DRUMS-SILENT
2. Listen at 0:49 and 1:15.
   - PASS: Sam Two (channel 9) sings 'Where is my heart' with a melody.
   - FAIL: Spoken, silent, or no tune.
   - Closes: DUTY-CYCLE-V2-SINGS
3. Click instrument 35, then 36, and play on the keyboard the note the hook plays (E-3 region).
   - PASS: Keyboard pitch equals the song pitch.
   - FAIL: Keyboard one octave higher.
   - Closes: SAM-KEYBOARD-OCTAVE
4. Add a Dub Siren on an empty channel, record a filter knob turn while it plays, play back, stop.
   - PASS: A lane appears, the sound moves with it, stop restores the knob.
   - FAIL: No lane or the knob stays moved.
   - Closes: KNOBS-WITHOUT-LANES

## Round 20: Up Rough Ting in a song  (4 rows)

Load: New empty song with an Up Rough Ting instrument.

1. Load Pack /Users/spot/Downloads/ep-40-factory-content-C42FyxWp.pak, choose a project, Open project, Play.
   - PASS: Row 0 holds notes (A channel 1, B 2, C 3, D 4) and the loops start.
   - FAIL: No notes.
   - Closes: TING-PROJECT-STARTS-OWNER-TEST
2. Put a Loop pad note on row 0 of a repeating pattern.
   - PASS: Loop sounds on every pass.
   - FAIL: Only the first pass.
   - Closes: TING-LOOP-IN-PATTERN
3. Two channels, two held pads; put a note off on one channel some rows later.
   - PASS: Only that one stops.
   - FAIL: Both stop or the wrong one.
   - Closes: TING-KEY-RELEASE-OWNER-TEST
4. Create Pack, add samples, Save Pack, then Load Pack the zip.
   - PASS: Same sounds on the same pads.
   - FAIL: Missing or wrong sounds.
   - Closes: TING-PACK-CREATOR

## Round 21: X/Y pad and dub  (4 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/mod/world class dub.mod

1. Open the X/Y pad, sweep it through the programs (start with the ones heard early).
   - PASS: No program distorts far too strongly.
   - FAIL: Name the program or position.
   - Closes: XY-PAD-DISTORTION-TOO-MUCH
2. An empty bank button says Record; press it off the beat during play, then again. (Measured FAIL on 27 Dec; cause since repaired in d0c2a9eab, not re-checked.)
   - PASS: Loop lies on the beat of the song.
   - FAIL: Loop drifts.
   - Closes: XY-PAD-BANK-BEAT-OWNER-TEST
3. Play /Users/spot/Desktop/DEViLBOX riddim softsynths/round 4/rumors samples and synths.wav.
   - PASS: No microstutter or metallic flange.
   - FAIL: Stutter or metallic ringing.
   - Closes: RIDDIM-KEEP-SAMPLES, MICROSTUTTERS-METALLIC

## Round 22: InStereo: scroll and Dub Deck  (4 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/instereo!/fantasi8.is

1. Play and watch the pattern scroll.
   - PASS: Smooth.
   - FAIL: Stutters.
   - Closes: INSTEREO-PATTERN-SCROLL-NOT-SMOOTH
2. Switch to the InStereo theme, open the Dub Deck.
   - PASS: All parts pixel styled, no overlaps.
   - FAIL: Overlap or modern parts.
   - Closes: DUB-DECK-INSTEREO-LAYOUT-BROKEN
3. Count the channel strips.
   - PASS: Only channels that exist in the song.
   - FAIL: Knobs for missing channels.
   - Closes: DUB-DECK-SHOWS-MISSING-CHANNELS
4. Look at the Rvb and Swp sliders in the strips.
   - PASS: Pixel thumbs.
   - FAIL: Round native thumbs.
   - Closes: DUB-DECK-RANGE-THUMBS-ROUND

## Round 23: Editing imported formats 2  (4 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/jamcracker/freehand-spreadtro.jam

1. Duplicate a song position, Ctrl+Z, Ctrl+Shift+Z, save .dbx, open another song, reopen, export .jam.
   - PASS: Position goes and returns, survives save and export.
   - FAIL: Order edit lost.
   - Closes: ORDER-EDITS-SAVED-PROJECT
2. Load /Users/spot/Code/DEViLBOX/public/data/songs/speedy-system/pauker_rap_2.ss: instrument Effects tab, Feedback Delay, play, then remove.
   - PASS: Only that instrument echoes; stops when removed.
   - FAIL: No echo or all echo.
   - Closes: INSTRUMENT-FX-SILENT-IN-SONG
3. Load /Users/spot/Code/DEViLBOX/public/data/songs/klystrack/Ocean Loader III.kt: channel 1 row 5 command 2D00, play.
   - PASS: Info bar 'Skip Pattern: 58 rows never play and are not shown'; playhead goes to next pattern.
   - FAIL: No skip.
   - Closes: KLYS-SKIP-PATTERN
4. Load /Users/spot/Code/DEViLBOX/public/data/songs/psycle/acidate.psy: type FF FA in the command column.
   - PASS: Header shows 250 BPM; value survives save.
   - FAIL: Tempo unchanged.
   - Closes: PSYCLE-TEMPO-IN-SONG

## Round 24: Smaller editors, lists and keys  (4 rows)

Load: Various; no song needed.

1. Open ReBirth, CheeseCutter and Web Audio Module editors and resize the window.
   - PASS: Lower knobs can be scrolled to.
   - FAIL: Knobs hidden.
   - Closes: SYNTH-EDITOR-SCROLL-SIBLINGS
2. Open an instrument preview: drum pads Dark Growl, Sub Drop, Boom.
   - PASS: Same octave as made.
   - FAIL: One octave low.
   - Closes: ONESHOT-OCTAVE
3. Save a song-wide modular preset listen: open the modular synth presets.
   - PASS: They sound like their names.
   - FAIL: Name the weak one.
   - Closes: MODULAR-PRESETS
4. Buzz 4FM2F: FM Lead, Bass, Pad soft and hard.
   - PASS: Volume follows velocity without jumps.
   - FAIL: Huge jumps.
   - Closes: BUZZ-4FM2F-NOTE-VOLUME

## Round 25: Impulse Tracker keys, sound pack, patterns  (4 rows)

Load: Open a new song.

1. Impulse Tracker keyboard scheme: Ctrl+C, Ctrl+H; record armed: count-in.
   - PASS: Each does what it reports.
   - FAIL: Success message without effect.
   - Closes: DEADCTL-SHORTCUTS
2. Pattern library: save a pattern as drums, bass or melody, reload, filter by kind.
   - PASS: Filter works after reload.
   - FAIL: Kind lost.
   - Closes: GF-5
3. Two panes side by side, pick a different pattern in each.
   - PASS: Both show their own pattern.
   - FAIL: Same in both.
   - Closes: GF-6
4. Sample pack browser: search ST-20, open, click fry.snd, Load Sample, play, save, go offline, reload, open, play.
   - PASS: Same sound, not an octave low.
   - FAIL: Low or missing.
   - Closes: ST-DISKS-MISSING

## Round 26: Robots Sing: one syllable a note  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/devilbox/Robots Sing.dbx

1. Play the whole song.
   - PASS: Every speech synth sings one syllable per note, on the melody, equally loud.
   - FAIL: Words run together, a robot behaves differently (name which), or one is much louder.
   - Closes: SING-ONE-SYLLABLE-A-NOTE, SPEECH-SING-FUNCTIONS
2. Judge it as a song: the robots answering each other.
   - PASS: Heartbreaking, clear call and answer.
   - FAIL: Flat or unintelligible.
   - Closes: ROBOT-SONG

## Round 27: TFMX Turrican 2, desert  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/tfmx/mdat.turrican 2 level 1-desert  (plus its smpl file in the same folder, load both)

1. Choose song 3, put the cursor in pattern 8 after a repeat and play from there.
   - PASS: Playback starts at that pattern (about 2:18 into the song).
   - FAIL: Starts earlier or later.
   - Closes: TFMX-PLAY-FROM-HERE-AFTER-REPEAT
2. Play, then set the song number to 3 while it plays.
   - PASS: The third song sounds and the grid follows it.
   - FAIL: Old song goes on.
   - Closes: TFMX-SONG-CHOICE-NOT-PLAYED
3. Choose the last song (header slot 30), play.
   - PASS: Notes in the grid run along with the sound from the start.
   - FAIL: Grid empty or standing still.
   - Closes: TFMX-FIRST-STEP-TWO-SLOTS

## Round 28: SunTronic shades2  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/suntronic/shades2.sun

1. Play more than 30 seconds, mute a channel, then solo one.
   - PASS: The song goes on where it was.
   - FAIL: It restarts from the top at about 20 seconds.
   - Closes: SUNTRONIC-SONG-RESTARTS
2. Watch the channel headers across several pattern changes.
   - PASS: Headers keep the same width.
   - FAIL: Headers resize at a pattern change.
   - Closes: CHANNEL-HEADER-RESIZES
3. Watch the lit row against the sound; then load /Users/spot/Code/DEViLBOX/public/data/songs/suntronic/mic-0001.src.
   - PASS: The lit row is the note that sounds; the raw rip says why its grid is empty.
   - FAIL: Rows out of step or a blank grid without a reason.
   - Closes: SUNTRONIC-TRUE-PATTERN-DATA

## Round 29: TB-303 above the pattern and models  (3 rows)

Load: Add a TB-303 instrument, tracker view.

1. Look above the pattern (modern theme).
   - PASS: A realistic panel with a step row.
   - FAIL: No step row or flat panel.
   - Closes: TB303-NO-STEP-ROW
2. Switch the pattern view to grid, click 'Hardware view' above the Octave control.
   - PASS: Silver 303 key section: 13 note keys, Run / Stop, Pitch Mode, Down, Up, Accent, Slide, Back, Next, 16 numbered keys.
   - FAIL: No button or parts missing.
   - Closes: SEQ303-HW-VIEW
3. Open the DB-303 editor; switch Devil Fish, Modded Out, silver and retro themes at about 1280 pixels wide.
   - PASS: Each model has the front of the real unit.
   - FAIL: Wrong layout or overlap.
   - Closes: TB303-REAL-LAYOUTS

## Round 30: Amiga Hybrid test song with effects  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/amiga-hybrid/test-song-effects.hyb

1. Look at the tracks and hover a command.
   - PASS: One wide effect column with words (for example 'Vibrato 4 12'), no hex pairs; tooltip says the same.
   - FAIL: Two hex columns or empty.
   - Closes: HYBRID-NAMED-COLUMN-OWNER-TEST
2. Record on, effect column of an empty row: type c, type cutoff, Enter, 62%, Enter. Enter again, Up, Enter. Escape; Delete; Ctrl+Z. Save and reload.
   - PASS: List opens with search; cell reads about 62%; values move; undo brings it back; same cells after reload.
   - FAIL: Any step fails (say which).
   - Closes: HYBRID-NAMED-COLUMN-OWNER-TEST
3. Channel menu > Effect Columns, add one, type S0F40 in column 2, delete, undo, copy and paste.
   - PASS: Second column takes, keeps and restores the command.
   - FAIL: Command lost.
   - Closes: HYBRID-COLUMNS-GRID
4. Open a Volume automation lane in /Users/spot/Code/DEViLBOX/public/data/songs/amiga-hybrid/test-song.hyb and draw.
   - PASS: S and Z commands appear in the cells.
   - FAIL: Lane draws, cells stay empty.
   - Closes: AUTOMATION-LANES-ARE-EFFECT-COMMANDS

## Round 31: Cold Static Halo (softsynth showcase)  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/amiga-hybrid/cold-static-halo.hyb  (same song as audio: /Users/spot/Desktop/DEViLBOX amiga hybrid/Cold Static Halo (showcase song 2).m4a)

1. Judge 0:13 (lead in front?), 1:10 (drop), 1:42 (break), 2:27 (peak).
   - PASS: Sounds like a showcase at all four places.
   - FAIL: Name the time and what is weak.
   - Closes: SOFTSYNTH-SHOWCASE-SONG-2
2. Also load amiga-hybrid/awake.hyb and this song; Play, Stop, Play, Stop, Play; once press Stop while loading. Watch for the message 'The sound may break up' and listen for gaps.
   - PASS: No message, no gaps.
   - FAIL: Message or crackle.
   - Closes: HYBRID-AUDIO-OVERLOAD
3. Play /Users/spot/Desktop/DEViLBOX amiga hybrid/Ladder Weather acid 2.m4a against Acid 2 reference DB303.m4a.
   - PASS: Sweep is smooth, top is bright, close to the reference.
   - FAIL: Stepped sweep or dull.
   - Closes: AMIGA-HYBRID-BEST-EVER

## Round 32: Channel focus, automation look, effect columns  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/devilbox/303-alt/Rob Threezy - Chicago On Acid (Voices).dbx

1. Focus one channel with the three-columns icon (Ctrl+Shift+U), with two lanes; press Play Song; Escape.
   - PASS: Only that channel at the left, lanes side by side, lit row in step, sound follows the curve, Escape restores order.
   - FAIL: Wrong order or lanes not moving.
   - Closes: CHANNEL-FOCUS-LANES
2. Look at the automation stripes of the other channels; open one.
   - PASS: 8 pixel stripes at the right edge of a channel, a stripe opens into the lane.
   - FAIL: No stripes or cannot open.
   - Closes: AUTOMATION-LOOK-E-BUILD
3. Load a song with three or more effect columns, move the cursor between channels, then use the view setting.
   - PASS: Only the active channel shows all columns, others carry a mark.
   - FAIL: All open or no mark.
   - Closes: EFFECT-COLUMNS-ACTIVE-CHANNEL

## Round 33: Subsongs, Hippel, SID jumps  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/sid/eco-fog-goattracker2.sid

1. Play, click positions 4, 8, 12, 16, 20 quickly, then 8, 4, 4.
   - PASS: Sound returns at the last place every time.
   - FAIL: Silence.
   - Closes: SID-SILENT-AFTER-JUMPS
2. Load /Users/spot/Code/DEViLBOX/public/data/songs/hippel-7v/lethalxcess-intro.hip7: open instrument 15, then 1.
   - PASS: 15 shows a line under the tabs, 1 does not.
   - FAIL: No line.
   - Closes: HIPPEL-KEYS-BORROWED-SOUND
3. Load bostonbombclub.mok (Silmarils) and step the subsongs.
   - PASS: Each subsong plays its own patterns, rows in step.
   - FAIL: Same patterns.
   - Closes: SILMARILS-SUBSONGS

## Round 34: GoatTracker and SID presets  (3 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/goat-tracker-ultra/Shogoon/$3In-clouds.sng

1. Open the SID 303 tab PRESET menu, pick several of the 28 presets.
   - PASS: Each changes the sound and knobs.
   - FAIL: Nothing changes.
   - Closes: SID303-PRESETS
2. Check GoatTracker presets are in the header like other synths (49 presets).
   - PASS: Same place as other synths.
   - FAIL: Different place.
   - Closes: GT-PRESETS-IN-HEADER
3. Put two different GoatTracker presets on two drum pads.
   - PASS: Two different sounds, song unchanged, instruments 'Drum Pad 1' and 'Drum Pad 2'.
   - FAIL: Same sound.
   - Closes: GT-PRESET-ON-DRUM-PAD

## Round 35: SunVox view and master effect chips  (3 rows)

Load: Load /Users/spot/Code/DEViLBOX/public/data/songs/sunvox/last blow.sunvox.

1. Look at the per-lane view.
   - PASS: Lanes read like the TFMX and Musicline views.
   - FAIL: Name the problem.
   - Closes: SUNVOX-PER-LANE-VIEW
2. Window about 800 pixels high: open the master effects panel.
   - PASS: Tabs wrap, FX columns scroll, card buttons on their own row, no overlap.
   - FAIL: Chips overlap.
   - Closes: MASTER-FX-CHIPS-OVERLAP
3. Hard reload, open 20 songs of mixed formats, play each a few seconds, read the tab memory in Chrome Task Manager after song 5 and 20.
   - PASS: Levels off; no clicks on song switch.
   - FAIL: Keeps growing.
   - Closes: TAB-MEMORY-GROWS

## Round 36: Shared volume: two channels, one instrument  (3 rows)

Load: New song. One instrument of the named type, the same note on channels 1 and 2.

1. SCSP instrument: on a later row of channel 1 enter volume 10 with no note; then 00. Repeat with ICS2115 and SWP30.
   - PASS: Only channel 1 gets quieter; 00 silences it, channel 2 plays on.
   - FAIL: Both change.
   - Closes: SHARED-VOLUME-4-OWNER-TEST
2. Same with OPL3: long notes on both channels from row 0, low volume on row 8 of channel 1.
   - PASS: Channel 1 quiet, channel 2 same, no click.
   - FAIL: Both change or click.
   - Closes: SHARED-VOLUME-OWNER-TEST
3. Same with D50, then VASynth.
   - PASS: Channel 1 falls, channel 2 stays, no click.
   - FAIL: Both change.
   - Closes: SHARED-VOLUME-3-OWNER-TEST

## Round 37: AI panel  (2 rows)

Load: Ctrl+L, Chat tab, provider Free.

1. Look at padding and flatness.
   - PASS: Matches the theme with proper padding.
   - FAIL: Flat or cramped.
   - Closes: AI-PANEL-PADDING-AND-FLAT
2. Look at the button borders.
   - PASS: Same thin border as other buttons.
   - FAIL: Thick borders.
   - Closes: AI-PANEL-BUTTON-BORDERS-TOO-THICK

## Round 38: Song tabs and channel headers  (2 rows)

Load: Any song with several channels; two song tabs open.

1. Look at the song tabs, Menu and + in the top bar.
   - PASS: All the same height.
   - FAIL: Tabs shorter.
   - Closes: PLAYER-BAR-BUTTONS
2. Look at the channel headers with a channel colour on.
   - PASS: Text and colour do not overlap or tint the header wrongly.
   - FAIL: Overlap or wrong tint.
   - Closes: CHANNEL-HEADER-COLOR-OVERLAP

## Round 39: Desktop width layout  (1 rows)

Load: Browser window about 1440x900 with both side panels open.

1. Look at the bar under the pattern.
   - PASS: Wraps to two rows, nothing outside or covered.
   - FAIL: Control off screen.
   - Closes: TRACKER-BAR-TWO-ROWS

## Round 40: Share: after reload  (1 rows)

Load: Open a share link (needs the share server; otherwise LIVE).

1. Edit, reload, then 'Send Changes Back'.
   - PASS: Still offered and works.
   - FAIL: Disabled.
   - Closes: SHARE-SEND-BACK-AFTER-RELOAD

## Round 41: Delta Music wave changes  (1 rows)

Load: /Users/spot/Code/DEViLBOX/public/data/songs/delta-music/crusaders1.dm

1. Play; listen to the sweeps.
   - PASS: Smooth, no clicks.
   - FAIL: Clicks or steps.
   - Closes: WAVE-CHANGE-OWNER-TEST
2. New Delta Music 1 instrument, delay 0, play several keys.
   - PASS: Each key has its own pitch.
   - FAIL: Same pitch.
   - Closes: WAVE-CHANGE-OWNER-TEST
3. Load /Users/spot/Code/DEViLBOX/public/data/songs/delta-music-2/asperity megademo 3.dm2.
   - PASS: As before or smoother.
   - FAIL: Worse.
   - Closes: WAVE-CHANGE-OWNER-TEST

## Round 42: Riddim songs: which samples stay  (1 rows)

Load: Audio files in /Users/spot/Desktop/DEViLBOX riddim softsynths/round 2/

1. Play 'lickaget v3 original samples.wav' then 'lickaget v3 hybrid synths.wav'; same for bambam, slengteng, rumors. See 'v3 keep-the-sample recommendation.txt'.
   - PASS: Instruments you do not name are close enough as synths.
   - FAIL: Name the instruments that must stay samples.
   - Closes: RIDDIM-AMIGA-HYBRID

## Round 43: VFX effects and VL-1  (1 rows)

Load: Add instrument Ensoniq VFX, open its hardware panel.

1. Hold a key; Effect select: Large Hall Reverb; release; turn Decay Time down.
   - PASS: Hall tail after release; shorter with less Decay Time.
   - FAIL: No effect heard.
   - Closes: VFX-ES5510-STAGE-2

## Needs the A1200

- Boot /Users/spot/Desktop/DEViLBOX amiga hybrid/Ladder Weather (new sound).adf (floppy or Gotek). PASS: green screen, whole song without clicks or stutter.
  - Closes: AMIGA-HYBRID-DISK-EXPORT
- Ting on the A1200: Ting song with F9 and F1 to F7: effects clearly audible; under overload the newest effect tail stops, no flutter; effects with the one-product build sound as before. Two of these are patches not yet applied or built (voice render, join and phaser): test only after the build.
  - Closes: OVERLOAD-RULE, ONE-PRODUCT-BUILD, TING-PLAYER-EFFECTS-FAINT, TING-VOICE-RENDER-ASM, TING-JOIN-AND-PHASER
- Hybrid centre voices: same sound on the A1200 as before with the faster code.
  - Closes: HYBRID-CENTRE-VOICES

## Needs two browsers (or two people)

- Room server on port 4002: edit the pattern list at about the same moment. PASS: both show and play the same song a second later.
  - Closes: SYNC-SAME-MOMENT-OWNER-TEST
- Two windows, both reloaded, /Users/spot/Code/DEViLBOX/public/data/songs/amiga-hybrid/test-song-effects.hyb: change an effect in window 1. PASS: window 2 plays it; undo in 1 takes it back in both.
  - Closes: SYNC-HYBRID-FX-OWNER-TEST
- Two browsers: A edits one order position, B another, A undo. PASS: A's edit gone in both, B's stays. Also Furnace order matrix, ProTrekkr position table.
  - Closes: SYNC-OTHER-FORMATS-OWNER-TEST
- Share: diff view with 2 pattern panes and Apply All (button 'Apply All N').
  - Closes: SHARE-REVIEW-DIFF
- Send changes back to the author. LIVE site after deploy.
  - Closes: SHARE-SAVE-BACK

## Needs a microphone, phone, tablet, emulator or other device

- Microphone: Up Rough Ting with Delay on, Input Send up, say a word. PASS: the word repeats, voice stays as loud; Send 0: no repeats.
  - Closes: TING-VOICE-SEND-OWNER-TEST
- Real phone (or device mode 390x844): play song not just pattern; controls reachable in instrument editor, drum pads, help tabs, Add Cover; piano input with notes and numbers does not cover the pattern; five tabs of large 303 knobs (ProTrekkr and SID 303 too).
  - Closes: MOBILE-SONG-PLAY, PHONE-CUT-CONTROLS, PHONE303-HOSTS, PHONE-PIANO-BACK
- Tablet: open the Menu in the rail: Save and Clear All Patterns are there.
  - Closes: TABLET-ONE-MENU
- Phone size window: /Users/spot/Code/DEViLBOX/public/data/songs/tfmx/mdat.apidya (level 1) with smpl.apidya (level 1), play. PASS: columns scroll each at own speed, bar row is the heard one.
  - Closes: GRID2D-CHANNEL-ROWS
- Phone/tablet mock pages http://localhost:5174/?mobile-mock=dub (also rings, plaits, braids, lace, piano-roll, arrangement, song-information, help, save) at 390x844, 844x390, 820x1180, 1180x820.
  - Closes: MOBILE-MOCK-ROUND-3
- Mock pages http://localhost:5174/?mobile-mock=silver-tracker&look=day|night|colour. PASS: agree to port this look.
  - Closes: SILVER-COMPONENT-MOCKUPS
- Audio MIDI Setup at 44100 then 48000 Hz (any UADE song; also 96000 if possible; /Users/spot/Code/DEViLBOX/public/data/songs/jamcracker/analogue_vibes.jam and future-player/hybris.fp). PASS: same speed and pitch.
  - Closes: UADE-RATE-OWNER-TEST, JAMCRACKER-FUTUREPLAYER-RATE-OWNER-TEST
- MS-DOS export in DOSBox-X: crooner.d01 and the FM Tracker, Vibrants, CAL, Mus, SNG songs. PASS: sounds like the app.
  - Closes: DOS-D01, DOS-ADLIB-9
- Emulators: export /Users/spot/Code/DEViLBOX/public/data/songs/furnace/ay8910 AyMate.fur, Drifting in Colour.fur, demoscenetypebeat.fur as ZX Spectrum 128 tape and Vectrex Cartridge; very chill snes.fur and 64kb.fur as SNES ROM; carve_your_own_path.fur as NES ROM (listen across the loop near 3:47); gameboy/finger.fur as Game Boy Cartridge (.gb) instrument 12 fades; 'xmas lemmings - m1.lem' as MS-DOS AdLib Program.
  - Closes: ZX-OWN-PLAYER, 2026-12-23, TAD-ADSR-LFO-MACRO, VECTREX-LOSSY-ROUTE, NES-LOOP-CHIP-RESET, GB-BEEPER-MACRO-TYPES

## Clear or likely duplicates (not closed)

- VFX-EFFECTS-SILENT / VFX-ES5510-STAGE-2 (same VFX effects; 222 is the newer)
- THEME-BEVEL-MISMATCH / COMPONENT-NOT-IN-THEME / BUTTONS-NO-SIDE-PADDING (same status bar area)
- SEQ-SELECTED-ROW-LOOK / INSTRUMENT-SELECTED-ROW-LOOK (one shared rule)
- D50-REAL-ENGINE / D50-NO-PRESETS / D50-HARDWARE-PANEL-BUILD (one D-50 load answers all)
- LFO-ASSIGN-STUCK / MACRO-EDITOR-SHOW-ME (LFO assign)
- SID303-PRESETS / GT-PRESETS-IN-HEADER (GoatTracker/SID preset place)
- FULLER-SONGS / NOT-FOLK (same 303 song pass)

## No steps found

- OWNER-TEST-DUE: points to songs and keys in a batch-2 report; the report lists many songs, the six left are not identified
- DEADCTL9-LEFT: 'owner listens' to saved songs with Aeolus, S14001A or HC55516 or organ drive: no such saved song is named
- LIVE-NOT-ISOLATED: server header change on the live site, nothing to test locally
- SURGE-HARDWARE-VIEW-NAMES: blocked: needs a C++ rebuild first
- TB303-MODELS-AND-CASES: row says NOT BUILT (see TB303-REAL-LAYOUTS)
- DRAW-VL1-VFX: row says drawn, not switched into the app; nothing to open (may have changed since, unverified)
- SAM-STRIP-20DB-LOUDER: a decision (SAM 16 dB offset), not a listening test
- 2026-12-28: record of an answer already given, not a test
- VFX-EFFECTS-SILENT: superseded by VFX-ES5510-STAGE-2

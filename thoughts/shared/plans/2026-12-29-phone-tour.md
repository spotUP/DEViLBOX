# DEViLBOX on a phone: tour and plan (29 December 2026)

Read-only tour of `/home/user/DEViLBOX`, branch `road/todos-2026-12-29` at `ea27cfb6095c2`. No file there was changed by me.
(`git status` shows one staged file, `src/components/instruments/mobile/__tests__/phoneInstrumentSheet.test.tsx`; it is not mine.)

Song: `Duty Cycle.dbx` (16 channels, 47 instruments); `break the box.mod` for the sample editor.
Sizes: **390 x 660** (what iPhone Safari leaves upright, owner screenshot), 390 x 844, 844 x 390, 320 x 568 (sample).
Browser: headless Chromium with touch and phone emulation. It proves layout and hit testing only.

Pictures: `/tmp/claude-0/s/446122975109/scratchpad/phonetour/shots/<size>-<name>.png` (single views),
`/tmp/claude-0/s/446122975109/scratchpad/phonetour/sheets/*.jpg` (contact sheets: `b1`-`b11` = 390 x 660, `c1`-`c2`, `d1`-`d4`, `e1` = details at 390 x 660, `L1`-`L9` = 844 x 390, `a1`-`a3` = 390 x 844, `S1` = 320 x 568).
Logs with the measured numbers: `q1.log`, `r1.log`, `r2.log` (390 x 660), `l1.log`, `l2.log` (844 x 390), `s1.log` (320 x 568), `p1.log`, `p2.log` (390 x 844), same folder.

Left out, as told (other agents): Master Effects and the effects chain, touch rows in CustomSelect menus, long synth names, scroll position of Add Instrument, the automation curve editor, the stacked headers of the instrument editor.

---

## 1. What a phone user can reach, and how

Bottom bar (upright) or left rail (sideways): Tracker, DJ, Pads, Instruments, Browse, Menu. All 52 px high or more.

| View / panel / dialog | Reached by | Taps from the tracker |
|---|---|---|
| Tracker: pattern grid, keys, hex keys, edit actions | start view; `...` in the key dock | 0 / 1 |
| Transport: Record, Play, BPM, Pattern | top row, always | 1 |
| Instrument list (sheet) | bar "Instruments", or the name row above the grid | 1 |
| Instrument editor (Wobble Bass, TR-808, Basic Synth, Formant, Pink Trombone, SAM, V2 Speech, Sampler and sample editor seen) | Instruments > Edit, or Menu > Instrument Editor | 2 |
| Panel row: Master Effects, Mixer, Toolbar, Editor, Instrument, Order, Options, Pitch, Dub Deck, Pattern Library | row above the grid; five are in sight, the rest behind the arrow | 1 or 2 |
| Matrix, Grid sequencer, Piano Roll | panel "Editor" > scroll the row sideways > "Tracker" select | 4, and not findable (see F3) |
| Arrangement | the Matrix view above, and the Launcher view | as above / 2 |
| DJ (Deck A, Mixer, Deck B; Pads, Scratch, Loop and Cue, Mix; Crate, Playlist, More) | bar "DJ" | 1 |
| Pads (drum pads, Up Rough Ting programs), Perform mode | bar "Pads"; "Perform" | 1 / 2 |
| Launcher (clips), VJ | Menu > Views | 2 |
| X/Y effect pad | Menu > Effect pad; full screen with "Touch pad" | 2 / 3 |
| Browse: demo files, online archives, device files | bar "Browse", Menu > Load | 1 |
| Save, Save As, Export / Import | Menu > File | 2 (Save: scroll first) |
| Share, Copy Author Link, Collab, Sign In | Menu > File / bottom of the menu | 2; **not seen**: they need the server, which is not here |
| Song Info, Song Metadata, Song Cleanup, Revisions, New Song | Menu > Song (folded) | 3 |
| Generate Up Rough Song, Dub Techno Song | Menu > Generate and Up Rough (folded) | 3 |
| Settings, Groove Settings | Menu > Open | 2 |
| Help (Manual, Keyboard shortcuts, effects, Tutorial), About, Nibbles | Menu, at the bottom | 2 plus a long scroll |
| AI Assistant, Register View, Log Viewer | Menu > View | 2 plus scroll |
| MIDI Controller Setup, Controller Mapper | Menu > MIDI (folded) | 3 |
| Loudness meter, knob bank | "LUFS" and "Knobs" in the status line | 1, on a 16 px target (F6) |

**The desktop has it, the phone cannot reach it**

- Channel scopes and the Chop panel: switched off on purpose (`TrackerView.tsx:508`, `:695`).
- A channel overview: the phone shows one channel name; another channel is n taps on the arrow or n swipes away. Mute and Solo of a channel that is not the current one need the Mixer sheet.
- "Hardware UI" of a synth: it opens, but as the desktop picture scaled down (knobs 19 x 20 px): not usable.
- Two patterns side by side, pop-out windows, docking: desktop only, and right so.
- Block selection by long press: the code is there (`PatternEditorCanvas.tsx:1344`); the long press in the headless browser showed no visible change. **Not proven either way**: owner test 6.
- Welcome dialog and guided tour as a first visitor sees them: **not seen** (my rig starts with `?quiet`; a second tab did not show them).

---

## 2. One thumb: the common jobs

| Job | Taps | Finding |
|---|---|---|
| Play, stop | 1 | Good. 44 px, always in sight. |
| Mute the current channel | 1 | Good (measured: the tap muted channel 2). |
| Mute another channel | n + 1 | No list of channels. Mixer sheet: its Mute is 42 x 20 px and under the fold. |
| Change the pattern | 1 | Good (Pattern - / +). Order sheet: 2 taps, rows 55 x 21 px. |
| Type a note | 1 | The note lands. **The cursor stays** unless Record is on: the next key overwrites the same row (measured). |
| Delete a note | 1 | Good. |
| Move in the grid | tap or swipe | Works: a tap sets row and column exactly (7 taps measured), a swipe up moves 5 rows, sideways one column. Rows are 21 px. |
| Record a knob | 3 + drag | Record, Play, then "Knobs": a 48 x 16 px word in the status line. The knob bank then lies over the keys. |
| Load a demo song | 4 | Browse, folder, file, Load. **File names are cut to one letter** (F1); Load is 74 x 20 px. |
| Save | 3 | Menu, scroll, Save. Works (file downloaded). |
| Share | 2 | Not run: needs the server. |

What lies under what

- **Bottom bar over dialogs**: New Song "Next", Groove "Accept" lie under the bar or are cut by it (F2).
- **Notices over the bar**: every notice ("Saved...", "Imported...") covers Tracker / DJ / Pads and, when two stack, the keys (F7).
- **Notch**: bar and rail use the safe-area classes; headless has no notch. Owner test 1.
- **On-screen keyboard**: cannot be emulated. Dialogs are centred with a fixed height, so a field in the lower half (Song Metadata: Tags, Licence; AI chat input) is probably hidden by the keyboard. **Guess**: owner test 4.
- At 390 x 660 the tracker's own chrome is 190 px above the grid (transport, instrument, panel row, channel row) and 245 px below (dock, status, bar): 225 px of pattern, 10 rows. At 320 x 568 the two top rows wrap to four and **2 rows of pattern** remain with a sheet open.

---

## 3. Faults, ranked

Size: S = hours, M = a day or two, L = more. "Measured" = seen in the browser and backed by the source. "Guess" = not proven.

### A. Stops the user

| # | View | Picture | Fault | Cause | Change | Size |
|---|---|---|---|---|---|---|
| F1 | Browse / Load Module | `shots/390x660-tab-Browse.png`, `shots/320x568-tab-Browse.png` | File and folder names show one letter at 390 px and nothing at 320 px, so no demo song can be chosen by name. Measured. | `src/components/dialogs/FileBrowser.tsx:427-433`: three fixed columns (`w-16`, `w-20`, `w-16`) beside the name, inside a dialog of `max-w-[90vw]` (`:92`). | Phone: name on its own line, size and date small under it, actions behind one button; dialog full screen; a tap on a file loads it (no separate 20 px Load). | M |
| F2 | New Song, Groove Settings, Export / Import, Save As, Controller Mapper | `shots/390x660-menu-NewSong.png`, `shots/390x660-menu-GrooveSettings.png` | The button that finishes the dialog (Next, Accept) is under the bottom bar or cut by it; Controller Mapper's "Done" is off the right edge. Measured. | Each dialog is its own `fixed inset-0 ... items-center` box with `max-h-[90vh]` or `min(92vh, 700px)` and the same z-index as the bar: `NewSongWizard.tsx:50-51`, `GrooveSettingsModal.tsx:32-33`; 58 files with `fixed inset-0`. The bar is `MobileTabBar.tsx:128` (`z-[99990]`). | One shared rule: on a phone a dialog is a full-height sheet that ends above the bar (or the bar hides while a dialog is open), footer pinned. Put it in `ui/Modal` and move the one-off dialogs onto it, the common ones first. | M (shared) + S each |
| F3 | Panel "Editor" | `shots/390x660-panel-Editor.png`, `shots/390x660-sheet-editor-scrolled.png` | The sheet shows 5 of 14 controls; the other 9 (view select for Matrix / Grid / Piano Roll, Automation, Pattern Library, Mixer, Dub Deck, voice record, master mute, Groove) are off screen in a row 1047 px wide with a hidden scroll bar. All are 24 px high. Measured. | `src/components/tracker/EditorControlsBar.tsx:115` (`overflow-x-auto scrollbar-hidden`, buttons `h-6`), shown unchanged in a sheet by `TrackerView.tsx:515`. | Phone layout of this panel: a list of 44 px rows; drop what the panel row and the menu already have; "View: Tracker / Matrix / Grid / Piano Roll" first. | M |
| F4 | Pads | `shots/390x660-tab-Pads.png`, `shots/844x390-tab-Pads.png`, `shots/320x568-tab-Pads.png` | Eight header rows (340 px) stand before the pads; the pads are 163 x 39 px upright, 174 x 19 px sideways, and not on screen at 320 px. The view does not scroll. Measured. Perform mode is good (`shots/390x660-pads-perform.png`). | `src/components/drumpad/DrumPadManager.tsx:204-318` (fixed rows, `overflow-hidden`), pads take what is left: `PadGrid.tsx:444`. | Phone: pads first and square, at least 80 px; programs, bank, knobs, presets fold into one row with a sheet. | M |
| F5 | Typing notes | `shots/390x660-edit-typed.png` | A key writes the note but the cursor does not step unless Record is on, so a melody cannot be typed in the plain state. Measured (cursor stayed at row 0). | `src/components/tracker/mobile/useMobileTrackerInput.ts:60` (`if (recordMode && editStep > 0)`). | Owner choice 1. | S |

### B. Annoys

| # | View | Picture | Fault | Cause | Change | Size |
|---|---|---|---|---|---|---|
| F6 | Status line | `shots/390x660-edit-knobbank.png` | "Knobs" (48 x 16 px) and "LUFS" (25 x 16 px) are the only way to the knob bank and the loudness meter; the knob bank covers the keys. Measured. | `src/components/layout/StatusBar.tsx:535-569` (bare `<button>`, `text-[10px]`). | 44 px targets; the knob bank takes the place of the keys with a way back. | S |
| F7 | Notices | `shots/390x660-menu-Save.png`, `shots/390x660-mod-import.png` | A notice covers the bottom bar; two cover the keys. Measured. | `src/components/ui/ToastNotification.tsx:30` (`fixed bottom-4 right-4`). | On a phone: at the top, under the transport row; one line; newest only. | S |
| F8 | All panel sheets | `shots/390x660-panel-Mixer.png` against `shots/390x660-sheet-mixer-tall.png`; `shots/844x390-panel-Mixer.png` | Every sheet opens at half height: the Mixer shows no fader until it is pulled up; sideways half is 195 px and shows only strip names. Toolbar, Editor, Pitch, Options sheets are mostly empty. Measured. | `src/components/layout/responsive/ResponsivePanel.tsx:119` (no `snapPoints`; default `[0.5, 0.9]`, `BottomSheet.tsx:34`). | A height per panel: Mixer, Instrument, Order, Pattern Library tall; small ones as high as their content; sideways always tall. | S |
| F9 | Mixer sheet | `shots/390x660-sheet-mixer-tall.png` | Mute and Solo 42 x 20 px, Add Insert 134 x 16 px, 16 strips of 150 px in one sideways scroll with no overview. A vertical swipe on a pan knob did not change it (measured); a swipe on a fader was **not measured**. | `src/components/mixer/MixerPanel.tsx` (desktop strip, used as it is). | Phone strip: 44 px Mute / Solo, narrower strips so that four are in sight, fader by drag only on its handle. | M |
| F10 | Edit actions in the key dock | `shots/390x660-edit-actions-scrolled.png` | Second row (Insert row, Delete row, Transpose up, Transpose down) is under the status line at 390 x 660 and cannot be scrolled to. Measured. | `src/components/tracker/mobile/MobilePatternInput.tsx:119` (upright: no scroll), rows at `:180`. | Let the actions replace the keys while they are open, or scroll. | S |
| F11 | Toolbar, Options, Pitch, Order sheets | `sheets/b1.jpg`, `sheets/b2.jpg` | Desktop bars shown unchanged: steppers 18 x 14 px, column switches 35 x 20 px, order rows 55 x 21 px in a 55 px column of a 390 px sheet; the Pitch sheet shows an overlapped label and a bare switch. Measured. | `TrackerView.tsx:484` (FT2Toolbar), `:688` (PatternBottomBar), `:719` (DJPitchSlider), `:541` (order list). | One phone layout each, built from the same stores: Options as rows of 44 px switches; Order as a full-width list with pattern names; Pitch as one wide slider. The Toolbar sheet repeats the top row and the menu: remove it from the panel row (owner choice 2). | M |
| F12 | Tracker chrome | `shots/390x660-trk-hidekeys.png`, `shots/320x568-panel-Options.png` | Four rows above the grid and three below leave 225 px for the pattern at 390 x 660, and two pattern rows at 320 x 568. Measured. | `TrackerView.tsx:468-483` (transport row, instrument row, panel row, channel row are each their own row). | Channel name, Mute and Solo into the instrument row; the panel row behind one "Panels" button, or hidden while the keys are open. | M |
| F13 | DJ | `shots/390x660-tab-DJ.png`, `shots/390x660-dj-Mixer.png`, `shots/844x390-tab-DJ.png` | Three rows of small controls (24 px) before the deck; mixer knobs 32 px, kill buttons 16 px; sideways the transport buttons are under the status line; the Playlist Manager is the desktop two-column dialog. Measured. | `src/components/dj/DJView.tsx` (phone tabs exist, the rows above them are the desktop ones), `DJPlaylistModal.tsx`. | Deck first; Crate and Playlist as full-screen lists; 44 px mixer controls; own sideways layout. | L |
| F14 | X/Y effect pad | `shots/390x660-menu-Effectpad.png`, `shots/390x660-xy-touchpad.png` | The docked pad is a wall of 20-24 px controls over the grid and keys, with no pad surface in sight; the usable pad is one more tap ("Touch pad"). Its help line says "Hold § and move the pointer". Measured. | The XY pad panel (desktop layout) is mounted as it is; text from the desktop. | On a phone "Effect pad" opens the touch pad at once; targets, sets and banks in a sheet from it. | M |
| F15 | Dub Deck | `shots/390x660-panel-DubDeck.png` | Move buttons 26 px high, header buttons 20 px; "More" lies over the third row. Measured. | `src/components/dub/DubDeckStrip.tsx` (`phone="keep"`, `TrackerView.tsx:709`). | 44 px move pads, two columns, the deck takes the place of the keys. | M |
| F16 | MIDI Controller Setup | `shots/390x660-menu-MIDIControllerSetup.png` | The dialog is 800 px wide; its left half is off screen. Measured. | `src/components/midi/MIDILearnModal.tsx:364` (`w-[800px]`). | `w-full max-w-[800px]`, tabs that wrap. | S |
| F17 | Song loaded in a format theme (MOD) | `shots/390x660-sample-editor-2.png`, `shots/390x660-mod-loaded.png` | The theme that follows the song sets an 8 px pixel font everywhere: sample-editor tabs read "SAMPL EDIT EFFEC GENER ENVEL MAP", bar labels touch each other. Measured (82 texts at 8 px). | "Follow the song" theme (Settings > Appearance) applies its desktop font size on a phone. | On a phone keep the theme's colours but the standard font and sizes. | S-M |
| F18 | Menu | `shots/390x660-menu-bottom.png` | Help, About and Sign In are at the end of a list 2890 px long; Save is below the fold. Measured. | `src/components/layout/MobileMenu.tsx:278-460` (order of groups). | Save beside Load in the first screen; Help as a small row at the top. | S |
| F19 | Instrument name row, sideways | `sheets/L1.jpg` | Sideways the instrument name shrinks to "01..." (40 px). Measured. | Top row of the tracker at 844 x 390 (`TrackerView.tsx:471` area). | Give the name the free width; BPM and Pattern steppers narrower. | S |

### C. Only looks

| # | View | Picture | Fault | Cause | Change | Size |
|---|---|---|---|---|---|---|
| F20 | Help, Groove Settings, Pads, DJ deck | `sheets/b6.jpg`, `sheets/b8.jpg` | Capital, bold, wide-spaced headings ("HELP & DOCUMENTATION", "GROOVE & SWING SETTINGS", "DRUM PADS", "DECK 1") against the type rule in CLAUDE.md. | Old FT2 styles (`bg-ft2-*`, `font-mono text-2xl font-bold`). | Standard panel type. | S |
| F21 | Settings, Song Metadata | `shots/390x660-menu-Settings.png` | Tabs 20 px high, fields 26 px, close button 24 px: readable, but small for a thumb. | Shared input and tab classes. | A touch rule: 44 px for tabs, fields and close buttons (goes with batch 1). | S |
| F22 | SAM editor | `shots/390x660-inst-Sam.png` | The text field is a 90 px column ("I am aw") beside empty space. | SAM controls layout at 390 px. | Full-width field. | S |
| F23 | AI Assistant | `shots/390x660-menu-AIAssistant.png` | Three key fields fill the screen before the chat. | Panel built 440 px wide for the desktop. | Keys behind "Set up"; chat first. | S |

### Where a view repeats its name or stacks headers before its content (asked by the coordinator)

Besides the instrument editor (other agent):

- **Pads**: "DRUM PADS" + "8 MPK slots" line, pad knob row, program numbers 1-8, "MPK 1 Program 1 / Bank A B", Learn / Knobs row, Presets row, then again "Program 1 mpk-1" and again "Bank A B". 340 px, name twice, bank switch twice. (`shots/390x660-tab-Pads.png`)
- **Synth editors**, inside the body: TR-808: header "TR-808 Kick / Roland TR-808", select "Roland TR-808", panel title "TR-808". SAM: header "Commodore SAM", tab "SAM TEXT", title "SAM Software Automatic Mouth", box title "SAM TEXT". Pink Trombone and V2 Speech the same. First knob at 476-608 px of 660. (`sheets/d4.jpg`)
- **Help**: title, then five tabs in three rows: 200 px before the text. (`shots/390x660-menu-Help.png`)
- **Export / Import** and **Save As**: title, Export / Import tabs, "Export mode" heading. (`shots/390x660-menu-ExportImport.png`)
- **DJ**: "Decks ... Auto DJ" row, "Music Crate Playlist More" row, "Deck A / Mixer / Deck B" tabs, then "DECK 1". (`shots/390x660-tab-DJ.png`)
- **Dub Deck**: title row with four buttons, then a tab row with Kill. (`shots/390x660-panel-DubDeck.png`)
- **Tracker**: four rows before the grid (F12).
- **Every panel sheet**: grip, title row 56 px, then the panel's own first row: Mixer sheet has "Mixer", and sideways a second "Mixer" label under it (`sheets/L1.jpg`).
- **Groove Settings**: title, "Groove templates", "Straight" heading, then the first choice.
- **Song Metadata**: title with a two-line explanation, cover box 160 px, then the first field.

---

## 4. Batches

Each batch ends with pictures at 390 x 660 and 844 x 390 for the owner. Shared causes first.

**Batch 1 - Dialogs and notices fit the phone (shared; helps about 25 dialogs).** F2, F7, F16, F21.
One phone rule in `ui/Modal`: full-height sheet above the bar, pinned footer, 44 px close; notices at the top. Move New Song, Groove, Export / Import, Song Metadata, Settings, MIDI Setup, Controller Mapper onto it. Pictures: New Song, Groove, Export, Settings, a notice.

**Batch 2 - Loading a song.** F1, and "tap loads". Pictures: Browse at 390 and 320, a folder, the online tab.

**Batch 3 - Sheets of the right height, and the three desktop bars rebuilt.** F8, F3, F11, F10, F6.
Pictures: Mixer, Editor (with the view choice), Options, Order, edit actions, knob bank.

**Batch 4 - More pattern on the screen, and typing.** F12, F5, F19, F18. Pictures: tracker upright with and without keys, sideways, 320 x 568.

**Batch 5 - Pads.** F4 and its stacked headers. Pictures: Pads upright, sideways, 320, Perform.

**Batch 6 - Mixer strip, Dub Deck, X/Y pad for a thumb.** F9, F15, F14. Pictures: one each, upright and sideways.

**Batch 7 - DJ.** F13. Pictures: deck, mixer, crate, playlist, sideways.

**Batch 8 - Looks.** F17, F20, F22, F23, and the repeated names listed above (synth bodies, Help, Export).

---

## 5. What headless Chromium cannot prove: owner tries on the phone

1. Safari, upright: is the bottom bar fully above Safari's own bar and the home line? Turn sideways: is the left rail clear of the notch?
2. Browse > Demo Files: can you read a file name? (Expect: no. This is F1.)
3. Menu > Song > New Song: can you reach "Next"? (Expect: under the bar. F2.)
4. Menu > Song > Song Metadata, tap "Tags": is the field in sight above the keyboard, and does the page come back right after "Done"?
5. Tap three piano keys in a row with Record off: do three notes appear one under the other? (Expect: one row, overwritten. F5.)
6. Hold a finger on a pattern cell for one second, then drag: does a block get selected?
7. Mixer sheet, pulled up: swipe the strips sideways starting on a fader, then upwards starting on a fader. Did a volume change by mistake?
8. Instrument sheet > Expand Synth: scroll the sheet with the thumb on a knob. Did the knob turn?
9. Pads > Perform: hit two pads at once; any delay or stuck sound?
10. Menu > Effect pad > Touch pad: move the finger; do you hear the effect, and does "Close pad" always answer?
11. Load a MOD (after batch 2, or from device files): is the small pixel font readable? (F17.)
12. Menu > Share: does the link dialog fit, and does iOS show its share sheet?

Not tested at all: sound, timing, WebAssembly instruments under load, iOS Safari audio unlock, Add to Home Screen as an app, Bluetooth MIDI, anything that needs the server (Share, Collab, Sign In, cloud files, online archives, Generate: it answered "HTTP 500" here because there is no server).

---

## 6. Owner choices

1. **Typing notes with Record off** (F5): a) the cursor steps down by the edit step after every key (recommended); b) keep it as it is, and say "Record to step" in the dock; c) a "Step" switch in the dock.
2. **The Toolbar panel on the phone** (F11): a) remove it from the panel row; Play, BPM, Pattern and the menu have all of it (recommended); b) rebuild it as a phone sheet; c) leave it.
3. **Held sideways** (F8, F12, F13, F4): a) repair only what is cut (sheets, pads, DJ buttons, name) in the batches above (recommended); b) design own sideways layouts for Tracker, Pads and DJ (large); c) lock the phone views upright.

---
date: 2026-12-28
topic: modular-synth-packages
tags: [packages, synth-registry, lemus, synth-browser, offline, licence, plan]
status: step 0 and step 1 done, step 2 (BBE 362) next
---

# Synths and effects as packages, the Lemus machines first

Related: `thoughts/shared/plans/2026-12-28-lemus-port.md` (row LEMUS-SYNTHS-PORT).

**Goal:** a synth or effect lives in one folder, and the core never names it. The synth browser lists the packages and you add the ones you need. Old synths keep working and move later, one at a time.

**Is the old idea still true today?** Half. A registry exists and loads some synths on first use, but the core still names synths in hundreds of files. The Pro-One, our newest synth, was not in the registry at all before step 1.

**State, 28 December 2026:** step 0 (outside plugin addresses) is merged. Step 1 (Pro-One) is built. Sections 0 and 1 describe the code before step 1. Where step 1 showed the plan wrong, the text says *(changed in step 1)*.

**How to read this:** facts come from the source on branch `road/todos-2026-12-28` unless marked *(assumed)*. Nothing was run in the app. Counts are from a text scan and rough by a few percent. Sections 2 to 8 are proposals.

## 0. What the source shows

- **Three ways to make a synth exist today.** `InstrumentFactory.createInstrument` asks `SynthRegistry` first, then a long `switch`, then a second registry for VST-style synths (`SYNTH_REGISTRY` in `src/engine/vstbridge/synth-registry.ts`). The Pro-One uses the `switch`. The BBE 362 is in `EffectRegistry`.
- **Most descriptor fields are ignored.** The core reads only `create`, `volumeOffsetDb`, `onTriggerAttack`, `onTriggerRelease`, `attackRestartsVoice` and `category`. No reader was found for `controlsComponent`, `hardwareComponent`, `parameters`, `presetIds`, `romConfig`, `sharedInstance`, `useSynthBus` or the effect side's `editorComponent`. Filling them in changes nothing until the core reads them.
- **Size of the job.** `SynthType` has 352 names (73 Furnace, 38 MAME) and `AudioEffectType` has 161. Synth names occur about 10,000 times in 682 non-test files, including each synth's own files and presets. `ToneEngine.ts` has 639 on 409 lines, `InstrumentFactory.ts` 287 on 237 lines.
- **Engine files are already fetched on use**, at least for Lemus (`LemusSynth.initialize`). `public/` holds 629 wasm files, 465 MB; without the firmware library `public/vibe/hub` it is 377 files, 264 MB. So packages will not shrink the first download by those sizes. They shrink the start-up code, the release, the offline copy and the clutter in the browser.
- **An unknown synth is handled badly.** `ToneEngine.getInstrument` raises a blocking error dialog. `getSynthInfo` returns an entry called "Unknown" whose type is `Synth`. The settings themselves survive, because the readers copy fields they do not know.

## 1. Census: every place that knows the Pro-One

Type id `LemusProOne`, settings key `config.lemus`. "Covered" means that the descriptor does the job today.

| Job | File and symbol | Covered |
|---|---|---|
| Type name | `src/types/instrument/base.ts` `SynthType` | no |
| Settings type | `src/types/instrument/defaults.ts` `lemus?:` | no |
| Create | `src/engine/InstrumentFactory.ts` `case 'LemusProOne'`; `factories/CommunitySynthFactory.ts` `createLemus` | field exists, not used here |
| Create, engine side | `src/engine/ToneEngine.ts` `getInstrument`, second `case` list | yes, through the `default` branch, once the case is gone |
| Preview and shared instance | `ToneEngine.ts` `isWASMSynth` list | field exists, never read |
| One instance per channel | `src/engine/perChannelNativeSynths.ts` `PER_CHANNEL_NATIVE_SYNTH_TYPES` | no |
| Polyphony | `ToneEngine.ts` `NATIVE_POLY_TYPES` | no |
| Note on and off | `ToneEngine.ts` `triggerNoteAttack` / `triggerNoteRelease`; the Pro-One takes the general path | hooks, read |
| Volume trim | `src/engine/factories/volumeNormalization.ts` (+1.7 dB); a type may not be in both places | yes, once registered |
| Live settings change | `src/stores/useInstrumentStore.ts`: `zynthianConfigMap`, `applyConfigSynthTypes`, and `updates.lemus` in the list of sound changes | no |
| Editor choice | `editors/UnifiedInstrumentEditor.tsx` (`return 'lemus'`); `editors/SynthTypeDispatcher.tsx` (`EditorMode`, `editorMode === 'lemus'`) | field never read |
| Second editor route | `src/components/tracker/SynthControlsRouter.tsx` | field never read |
| Drawn panel | `hardware/HardwareUIWrapper.tsx` `DEDICATED_UI_MAP` | field never read |
| Panel views | `hardware/vibeView.tsx` `VIBE_VIEW_SYNTHS`, `MODULE_VIEW_SYNTHS` | no |
| Curves | `curves/lemusProOneCurves.ts`, used only by `controls/LemusControls.tsx` | package's own |
| Presets | `src/engine/lemus/lemusMachines.ts`, shown only inside `LemusControls`; not in the common preset menu | field never read |
| Knob pages, MIDI numbers, lane names | `src/midi/performance/synthParameterMaps.ts` (`lemusKnobPage`, map entry); `useChannelAutomationParams.ts` reads the result | no |
| MIDI and lane values to the synth | `src/midi/performance/parameterRouter.ts` (`lemus.` prefix, `routeParamTableKnob`) | no |
| Controller category | `src/midi/performance/nksTaxonomy.ts` `SYNTH_TYPE_TO_NKS`; a complete table, so a new type fails the type check | no |
| Browser entry, name, icon, colour | `src/constants/synthCategories/pluginSynths.ts`; thumbnail in `public/synth-thumbs/manifest.json` (Pro-One has none) | name only |
| Help text | `src/constants/synthHelp.ts` | no |
| First settings of a new instrument | none for the Pro-One: `lemusValues` fills them; others use `synthTypeDefaults.ts` | no |
| Song locks | `EditableFormatRegistry.ts` `isSynthAllowed`: a list of allowed types per format | nothing to add |

Places that need **no** Pro-One entry, because they copy settings without knowing them:

- **Saving:** `snapshotSong.ts` `instrumentToSave`, `savedSong.ts`, and `exporters.ts` for `.dbx`.
- **Migration:** none for Lemus so far. Others are numbered steps in `src/lib/persistence/migrations/index.ts` (`CURRENT_SCHEMA` is 41), so an old synth's migrations must move with it.
- **Collaboration:** `collaboration/songSettings.ts` sends changed instrument fields by name. Share links carry the song bytes.
- **MCP:** `create_instrument` in `writeHandlers.ts` takes any type string and uses the store. It also accepts an unknown one.
- **Service worker:** `public/sw.js` keeps any visited `.js` and `.wasm`, and asks the network first.
- **Offline rendering:** `SynthBaker.canRenderOffline` treats a synth without a descriptor as a Tone.js synth, so the Pro-One is wrongly allowed there today. Registering it fixes that.

**Total for the Pro-One: 18 shared source files and 4 of its own**, plus the panel hook, curves, wasm and worklet.

**Tests with the name or folder typed in:** `synthCategoriesDerived`, `drawnPanelFitsEditor`, `drawnPianoKeysPlay`, `keyOffInSameBlockEnds`, `firstKeyOnALoadingSynthSounds`, `workletKeepsDefaultForUnstoredParams`. `modulePortGate`, `everySynthHasItsEngineFiles` and `volumeOffsetSingleSource` read the lists.

**The BBE 362 needs 7 shared files:** `types/instrument/effects.ts`, `constants/unifiedEffects.ts`, `effects/editors/index.tsx` (editor and icon), `EffectParameterEngine.ts`, `MasterFxAutomationParams.ts`, `parameterRouter.ts` and the import in `registry/effects/index.ts`. The descriptor covers creation, defaults and presets.

## 2. Package format

Extend `SynthDescriptor` and `EffectDescriptor`. The registries stay the only place to ask. A package is one descriptor, loaded at start, whose editor and drawn panel are fetched when first shown.

```
src/packages/index.ts               the list of packages, one line each; SynthRegistry registers it
src/packages/api.json               what a package may import from the app (checked by the gate test)
src/packages/lemus-shared/          machine.ts (table shape, settings), LemusSynth, useLemusLive, source.ts
src/packages/lemus-proone/index.ts (the descriptor), machine.ts (parameters, presets), curves.ts, Controls.tsx, Panel.tsx, __tests__/
```

The interface is `SynthPackage` in `src/engine/registry/SynthDescriptor.ts`: `id`, `configKey`, `create`, `volumeOffsetDb`, `params`, `knobSections`, `nks`, `catalog`, `help`, `loadControls`, `loadPanel`. The core asks `SynthRegistry.packageOf(type)` and `SynthRegistry.packages()`.

*(Changed in step 1)*, compared with the first version of this section:
- **One descriptor, no manifest and module.** The code that would be split off is `create`: a thin class (`LemusSynth`, shared by every lemus machine) that already fetches its worklet and wasm on use and keeps the keys that come earlier. Loading that class late would lose the first key (`getInstrument` returns nothing for a type that still loads) and need a second queue. The editor and the panel are the large part, and they do load late. The panel used to be in the first download.
- **A written list, not `import.meta.glob`.** Scripts under `tools/` run parts of `src/` in plain Node, which has no glob.
- **`api.json`, not `api.ts`.** A file that re-exports the app would make the smallest package test load the whole app. The gate test reads the list instead.
- **Fields come with the step that reads them.** Section 0 found that unread fields rot. So `version`, `stateVersion`, `appApi` and `migrate` come with step 5, `files`, sizes and licence data with step 6, `roms` and `withoutRom` with the first machine that has a ROM.
- **No field for instances and polyphony.** Every package synth has one instance per tracker channel and one for the keys, and handles held keys itself. The first synth that differs brings the field.
- **Presets stay inside the package.** Only its own editor shows them; the common preset menu would be a visible change.

**Why the descriptor is always loaded.** The browser list, volume trim, MIDI maps, lane names and per-channel rule are asked for synchronously, before any synth sounds.

**Knob pages, routes and lanes** are built from `params` by one general function each (`packageKnobPage`, `routePackageKnob`). Parameter ids such as `lemus.cutoff` stay, because songs and MIDI maps hold them.

**ROMs never block.** The format has no "required" flag. A test refuses a manifest with `roms` but no `withoutRom`. For each such package, a second test plays a key without a ROM and expects sound. An effect must pass its input through.

**React panels.** Packages in our repository are built by the same Vite build as separate chunks. They get the app's one React and the design system by ordinary imports, limited to the modules that `api.json` lists (Knob, Toggle, CustomSelect, `ModulePanel`, `Jack`, curves). `lazyNoSuspend` does the loading. A package from elsewhere cannot use our build's React by name; the app would have to pass these modules in as an object. Keeping the list small now makes that possible later.

**Types and storage the core does not know.**
- `SynthType` is the core names plus the keys of `PackageSynthTypes`; each package adds its own key, and its settings field in `InstrumentConfig`, with `declare module`. The complete table in `nksTaxonomy.ts` still fails the type check for a missing core synth. A marked string for unknown types comes with step 5.
- The Pro-One keeps `config.lemus`. New families without a key use one common field, `packageConfig?: { stateVersion: number; state: unknown }`. The package owns the exact type; the core treats it as unknown data.
- Buffers in the state are covered for `.dbx` and collaboration by `typedJson.ts`.

**Trap in the present storage:** `config.lemus.params` is a plain list of numbers in table order. A new parameter in the middle would shift every value in every saved song. Rule: rows are only added at the end. Anything else needs a higher `stateVersion` and a `migrate`. A missing `stateVersion` means 1. The BBE 362 stores by name and is safe.

**Two versions cannot run side by side in one page.** A worklet name (`lemus-processor`) registers once per audio context. An update therefore takes effect after a reload.

## 3. Songs

On save, `snapshotSong` writes `packages: [{ id, version, stateVersion }]` for what the song really uses, instruments and effects. It is an added field with a schema step; old songs get the list from their type names when opened.

| Situation | What happens |
|---|---|
| Online, package not on this device | Fetched as part of opening. One status line: "Loading Pro-One, 91 kB". |
| Offline, kept or already used | Plays from the browser's cache. |
| Offline, not here | The song opens and plays without that instrument. Its settings stay unchanged, also when saved again. The editor shows the name, the reason and "Try again". One message for the song, no dialog. |
| Package withdrawn | As above, with its name and source link. |
| Song has a higher `stateVersion` than this app knows | As above: "made with a newer Pro-One". Not loaded, because reading it could damage the settings. A higher `version` alone still plays. |
| Missing effect | Sound passes through, settings kept. The effect factory already builds a bypass for unknown types. |

**Must change for this:** the dialog in `ToneEngine.getInstrument`; the "Unknown" entry, which must never be written back as `Synth`; and the lane router, which must leave curves of a missing synth alone.

**App versions already out there** cannot be changed. From the source they show the "Unsupported synth type" dialog and keep the settings *(assumed, not tested)*. Neither song reader that was read has a check for a song newer than the app; the first package release should add one that warns.

**Share links** carry the song and its package list, never the package. The limit is 8 MB. The receiver's app fetches what is missing.

**Collaboration:** both sides exchange package ids and state versions on joining. A side without one keeps receiving the settings and is told which instrument is silent. It must not send back "repaired" settings.

**Exports:** `.dbx` holds the list. Audio export waits for all packages and stops with the missing name; `dj-render/renderSong.ts` already refuses unknown synths. Module formats keep their own allowed lists. An instrument file or user preset stores id and `stateVersion` too.

**ROMs** stay on the user's device and are never put in a song, link or session.

## 4. The browser as a repo

Places: `CategorizedSynthSelector.tsx` (main list), `EditInstrumentModal.tsx`, `SynthTypeSelector.tsx`, `AddInstrumentDialog.tsx`, the drum pad menu (`usePadContextMenu.ts`) and the effect lists. All must read one list from the registry.

Each card shows name, short text, size, licence, "Plays without ROM: ..." where it applies, and one button.

- **Add:** loads the package and creates the instrument. A shared file, such as the Lemus worklet, counts once.
- **Remove:** hides it and frees the space. If the open song uses it, the button says so and asks. Songs, presets and ROMs are never touched.
- **Update:** new packages arrive with a new app release. A running song keeps what it loaded until the reload.
- **Keep for offline:** a switch per package and "Keep everything this song needs". Files go into a cache of their own, so the app cache cannot push them out. Ask for `navigator.storage.persist()` and show the space used.
- **Phone:** a full-width list in the existing `BottomSheet`, one tap to add. Before a package over 5 MB on a mobile connection, show the size and ask. Not every browser can report the connection, so the size is always visible. Some systems clear storage without asking; show "kept" only after checking the files are there.

**"In the project" and "on this device" are different things.** In the project means the song names it. On this device means it is listed and its files may be stored here. Recommended: Add does both, a song always brings what it needs, and Remove is about the device only. This is owner choice 1.

## 5. Delivery

Today CI packs `dist/` into one release file and the server unpacks it. The desktop apps are built from the same tree.

| | Same repository and server | Separate hosting |
|---|---|---|
| Work now | little | new publishing, signing, monitoring |
| App and package always fit | yes, tested together | needs version rules and mixed tests |
| Works offline and on desktop | as today | needs a mirror |
| Outside authors | through our repository | possible |
| Release size | unchanged at first | smaller |

**Recommendation: same repository and server.** Use paths with a version, `public/packages/<id>/<version>/`. The service worker can then serve them from cache at once and check the hash. Today engine files keep their names between releases, which is why `sw.js` must ask the network first. Pages also send isolation headers, so another host would need the matching cross-origin headers. Only the newest version is on the server; old songs are read through `migrate`.

**Licences.** Lemus is AGPL-3.0, DEViLBOX GPL-3.0-or-later. Each package shows its licence, its upstream source at the exact commit, and the DEViLBOX source with our adapter. Today both links go to the project front pages (`lemusSource.ts`), not to the commit in `lemus-wasm/upstream/COMMIT`. The licence text and notices ship in the package. A test fails when any of these is empty.

## 6. Packages from outside: last

Code on our address can read every song, preset, ROM and login of that user and act as them. A hash proves that a file is unchanged, not that it is harmless. 

**The same hole in songs is closed (step 0).** An instrument of type `WAM` stores a web address in the song (`config.wam.moduleUrl`), and `WAMSynth` imported whatever stood there. Listed addresses load as before; any other address now asks first (`PluginPermissionDialog`).

Needed first: a sandbox on another address for the panel and a narrow message channel; proof that audio code is limited to its worklet; signatures and a named author; review, a way to withdraw a package, limits on processor time and memory, and a content security policy (none was found in the nginx configuration). Recommendation: do not start before all bundled packages work this way, and decide again then.

## 7. Steps

Each step ships alone. `npm run type-check` and the named tests must pass. "No visible change" means songs, sound and screens stay as they are.

**Step 0. Close the WAM hole** (section 6). Done and merged: known plugin addresses load as before, any other address in a song asks first.

**Step 1. The Pro-One as a package, no visible change.** Done. The type name, `config.lemus` and the `lemus.*` ids are as before.
- *Proof.* `src/packages/lemus-proone/__tests__/songSavedBeforeThePackage.json` was written by the commit before the move: a song with three Pro-One instruments, lanes, a macro and a modulator, and what the app made of it. The test compares settings, lanes, knob page, browser entry, help, instances per channel, levels, every message to the worklet, and the samples rendered from them. Moved, everything is equal.
- *One sound difference, a fault that is gone.* Before, the Pro-One came back at 0 dB after the first Stop instead of -10.3 dB, because its own factory set the level without telling `instrumentOutputLevel`. The registry applies and remembers it. The other synths of `CommunitySynthFactory` use the same pattern and were not changed.
- *Bake.* `SynthBaker` now refuses the Pro-One before it builds a voice; before, it refused after.
- *Size,* built with the esbuild minifier (the release uses terser): first load 16,832,824 to 16,822,914 bytes (gzip 4,563,055 to 4,560,693); all scripts and styles 1,092 bytes more. The panel is now a file of its own, 10 kB.
- *The panel is named once,* as `loadPanel` in the package's `index.ts`. The owner decided that the lemus machines get their own upstream interface later; it is swapped in there.
- *Not opened by step 1:* a missing or unknown package is still handled as section 0 says (step 5).

*Owner check:* open a song with the Pro-One; play, turn knobs, record a lane, save, reload. Everything as before.

**Step 2. BBE 362**, the same for effects. Files: `EffectDescriptor.ts` and the 7 shared files of section 1. `EffectRegistry` gets `packageOf` and `packages` as `SynthRegistry` has them. New against step 1: settings are stored by name (`parameters[key]`) with a `wet` value, routes are `bbe362.<key>`, and there are master lanes and live lamps. `LemusEffect`, `LemusCredit`, `LemusScope` and the lamp hooks serve three effects, so they move to `lemus-shared` here, and the exception for `LemusCredit` in the gate test goes. The effect names join the count of the gate test. *Tests:* `lemusBbe362`, `bbe362Panel`, `modulePortGate`, `effectPresetCoverage`; an old effect chain sounds the same. *Owner check:* the effect on a channel and on the master, with lanes.

**Step 3. RAT and A3630.** Their port agent finishes them the present way; do not move files under it. Once both are merged, move them in one commit each. A3630 proves the side chain input. *Tests:* their own port tests, unchanged. *Owner check:* both effects as before.

**Step 4. From the LA-2A on, machines are born as packages.** The LA-2A comes next in the port plan and is an effect. The first synth born as a package is the Minimoog. If step 2 is not merged when the LA-2A starts, the agent works the present way and that machine moves later. New rules for the agent:
- Write only in `src/packages/lemus-<id>/`, its line in `src/packages/index.ts`, `lemus-wasm/` and the machine's public files, plus its audit document. Touch no core file.
- Something the interface lacks (patch bay, screen, several outputs, transport clock) is reported as a gap. It is added to `api.json` or the descriptor in its own commit, for all machines.
- Fill in the descriptor, with a measured volume; from step 6 on also licence, commit, sizes and hashes.
- All rules of `synth-port` stay: audit first, drawn panel, "N of M controls exposed", `endWorklet`.
- The SH-101 and TB-303 are the first with an optional ROM and must prove the no-ROM test.

*Tests:* the gate shows no new core mention. *Owner check:* each new machine, as the port plan says.

**Step 5. Songs name their packages** (section 3). Files: `snapshotSong.ts`, `savedSong.ts`, `exporters.ts`, `migrations/index.ts`, `ToneEngine.ts`, `synthCategories/helpers.ts`, a "missing package" panel, `songSettings.ts`. *Tests:* a song with an invented package plays its other channels, saves byte-equal settings and raises no dialog; the same with a too new `stateVersion`, offline, through a share link and in a two-sided session. *Owner check:* a prepared song with a missing synth.
Remove and offline use must not ship before this step.

**Step 6. The browser as a repo** (section 4), first for the packaged machines; old synths appear as "built in". Files: the four browser components, a small device store, `public/sw.js`, versioned paths in the build. *Tests:* add, remove, update and keep on phone and desktop widths; a kept package plays with the network off; the cache survives an app update. *Owner check:* on a phone: add, keep, flight mode, play.

**Step 7. One old synth of each kind.** Non-test files that contain the type name today:

| Kind | Synth | Files | Test files | What makes it different |
|---|---|---|---|---|
| Tone.js | `DuoSynth` | 35 | 14 | No engine files. Its settings lie flat in the instrument, shared with other Tone synths, and special cases sit inside trigger code. Its factory presets are spread over common lists. |
| MAME chip | `MAMEASC` | 16 | 11 | Settings in the common `parameters`; a schema 37 migration in the core; shared base class and tables, which become a `mame-shared` part. |
| Tracker format | `DeltaMusic1Synth` | 22 | 12 | One engine with a fixed pool of voices. Only the voice moves; importer, exporter and song playback stay. About 33 files mention its settings key or folder. |

Not every file needs an edit: some are the synth's own or only text. Order: the MAME chip, Delta Music 1, `DuoSynth`. *Tests:* first add a test on old songs of that synth, then move it. *Owner check:* one known song each. After this step, decide again how far to go.

**Step 8. The rest, one at a time.** Families that share an engine (Furnace, Buzz, VST bridge, MAME) move as a family. The second registry `SYNTH_REGISTRY` goes when the last VST synth has moved.

## 8. Gate test

`src/packages/__tests__/coreNamesNoSynth.test.ts`, with its baseline `synthNames.json` beside it. Built in step 1.

1. **Packaged names: zero.** No type id and no settings key or knob prefix of a package may appear in non-test code outside `src/packages`. Only the migrations folder and a short list with a reason per entry are exempt (empty today). Comments do not count.
2. **Other synth names: may only shrink.** Counts the `SynthType` names in quotes or as object keys, per file, outside tests, comments and generated files. Ordinary words (`Synth`, `Sampler`, `Player`, `Organ`, `Wavetable`, `WAM`, `V2`, `Sam`) are left out.
3. More than the baseline in any file fails, and so does a new file. Fewer also fails, with "lower the baseline"; `LOWER_SYNTH_NAMES=1` with the test writes the lower counts and never a higher one.
4. A package may import only itself, `lemus-shared` and what `api.json` lists, and the part loaded at start no view.

First official count: 8,356 mentions in 538 files before step 1, 8,334 in 535 after it. On 29 December the count was raised by hand to 8,395 in 540 files, once, when two lines of work met that had begun before the gate: 56 mentions for the MS-20, the SH-101 and the TB-303, which are not packages yet, and 5 from the Mac's work on Future Composer, Amiga Hybrid and Up Rough Ting. These three machines store their settings under the Pro-One's key, so the key stands once in the core, in `lemusMachines.ts` (`LEMUS_CONFIG_KEY`). The count includes each synth's own files. Effect names are not counted yet: that begins with step 2, because until then a new effect still has to be written the present way. It went down to 8,394 when the header of the popped-out panel stopped naming the TB-303 for its preset list. The presets of a package are `factoryPresets` of its descriptor; `mergeConfig` says what choosing one keeps. Raised once more the same day, by 2 (now 8,379 in 542 files after the outside plugins left), for work begun before the gate: `lib/export/medSynthRecord.ts` (the OctaMED exporter asks for its own instrument type) and `lib/persistence/migrations/ownPlugins.ts` (old songs with an outside plugin become our OBXf).

## 9. Risks and what stays

**Risks**
- *Old songs change sound.* Highest risk. Same samples before and after each move; type ids never change.
- *A list is missed.* Section 1 found some by hand that no test guards. The gate catches names, not missing behaviour; the per-package tests must cover that.
- *Two agents in the same files.* Step 1 touches central files. Do it in one short lane, before or after the RAT and A3630 merge, not during it.
- *The interface grows into a copy of the app.* Every addition to `api.json` needs a second user or a written reason.
- *Stored files vanish on phones.* Check before saying "kept".
- *Half finished.* Old and new exist together for long. That is planned, and the counter shows the direction.

**Stays in the core on purpose**
- Whole-song replayers (`src/engine/wholeSongSynths.ts`): one engine is the song, tied to its importer, grid and exporter.
- Importers, exporters and pattern formats, also for synths whose voice moves out.
- The sampler, sample player and basic Tone.js synth, which old modules need.
- Mixer, channel strip, dub bus, automation, MIDI router, ROM store and the design system.
- Migrations up to today's schema that cover several synths.

## 10. Owner choices

1. **What does "Add" mean?** (a) The song remembers what it needs and fetches it when opened; Add also puts the synth in your list on this device. (b) Only your list on this device; songs ask before fetching. (c) Only the song; every new song starts with an empty list.
2. **What does a new user see first?** (a) A small starter set plus "Get more"; present users keep everything they have. (b) All synths listed as now, loaded on first use. (c) An empty list.
3. **When a synth improves, what do old songs use?** (a) Always the newest version, tested to sound the same with old songs. (b) The version they were made with; every old version stays on the server. (c) Ask each time.
4. **Does the desktop app contain every synth?** (a) Yes, as now, so it works without internet. (b) Only the starter set, the rest is fetched.
5. **May other people's packages be installed later?** (a) Not now; decide when all our own work this way. (b) Yes, but only ones we have checked and ship ourselves. (c) Never.

## Owner answers, 28 December 2026

1. Adding a synth: song and device. The song remembers it and fetches it when opened; it joins the person's list on this device.
2. New users first see everything, as today. No starter set.
3. Old songs use the newest version, which must be tested to sound the same.
4. Plugin addresses from other servers: ask before loading. Built as a separate fix, ahead of this plan.
5. Not asked yet, kept at the recommended choice until then: the desktop app contains every synth; synths made by other people come later.

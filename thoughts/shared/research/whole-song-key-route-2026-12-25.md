# Whole-song synth types: what a key plays (2026-12-25)

List: `src/engine/wholeSongSynths.ts`, 87 types. Method: code reading of `ToneEngine.getInstance`, `InstrumentFactory`,
the synth registry, `WHOLE_SONG_KEYBOARD_ENGINES`, the worklets and the exports of the C sources. "Measured" is written where a
test runs the real worklet and wasm. "No parser found" means a search for the type name in the parsers found no assignment;
that is not proof that no instrument carries it.

| Class | Types |
|-------|-------|
| Real key route through `WHOLE_SONG_KEYBOARD_ENGINES` | 27 (25 before this round; new: PreTrackerSynth, MusicAssemblerSynth) |
| Per-note voice of its own (InstrumentFactory or registry) | 24 |
| Notice from its own synth class | 5 |
| No voice: `getInstance` gives null, `ToneEngine.triggerNoteAttack` shows the notice | 31 |

The notice is given at one place for all types without a voice (`ToneEngine.ts`, `triggerNoteAttack`, `keyOnWholeSongPlayer`).
`keyOnWholeSongTypeSaysSo.test.ts` walks the whole list, so a new type cannot be left out. It also refuses a `case` in ToneEngine
for a type that has a key engine: such a case wins over the table, and PreTracker had one.

## Types with a key route (27)

QuadraComposer, SoundFx, Monotone, ActivisionPro, FaceTheMusic, SoundControl, SoundFactory2, Synthesis, T0ast, Axs, BeRoTracker,
RonKlaren, Voodoo, Buz, Aylet, Organya, AmigaHybrid, PiyoPiyo, Pxtone, Cpsycle, StoneTracker, MusicMaker, TFM, Eupmini,
RobHubbardST, PreTracker, MusicAssembler.

## Types with a per-note voice of their own (24, code reading only)

JxsWasm, Cinter4, ProTrekkr, DavidWhittakerWasm, DeltaMusic1Wasm, DeltaMusic2Wasm, DigMugWasm, FutureComposerWasm, FuturePlayer,
Hively, InStereo1Wasm, InStereo2Wasm, JamCracker, Klys, MusicLine, Sawteeth, SidMon1, SidMon2, SonicArrangerWasm, Sonix
(`registry/builtin/sonix.ts:20`), SoundMonWasm, SteveTurner, SunVox, SunVoxModular.

## Types without a route

Work: S = under a day, existing wasm exports are enough; M = one-note copy of the song from an existing exporter or parser;
W = needs a new wasm export; X = no note to call.

| Type | Engine holds | What could play one note | Work | A key today |
|------|--------------|--------------------------|------|-------------|
| PumaTrackerSynth | module, volume and frequency scripts | `player_note_on/off` (`PumaTrackerEngine.ts:202`); writes channel 0 of the song and runs no volume script. The parser gives the type to empty slots only (`PumaTrackerParser.ts:471`) | W | notice |
| TFMXModuleSynth | module, macros | `tfmx_module_preview_macro`, `tfmx_key_*`. No parser found | S if a song carries it | notice |
| HippelStSongSynth | module | `hst_key_prepare`, `hst_key_on` (used by HippelStSynth). No parser found | S if a song carries it | notice |
| NuadeSynth | module, per player | `nw_key_open/on/off/render`, only for players with a key patch. No parser found | S per player | notice |
| FredReplayerWasmSynth2 | module | none in this engine; the Fred editor wasm has `player_note_on/off`. No parser found | S if a song carries it | notice |
| MaxTraxSynth | module, patches | one-note copy of the song in a second player (`maxtrax/MaxTraxKeyEngine.ts`) | done 2026-12-25 | sounds |
| ArtOfNoiseSynth | module | none. Type given at `ArtOfNoiseParser.ts:789`, placeholder; use not checked | M | notice |
| OktalyzerWasmSynth | module, samples | none. No parser found | M | notice |
| ProTracker4Synth | module, samples | none. No parser found | M | notice |
| BenDaglishSynth | module | none. Empty slots only | M | notice |
| DssWasmSynth | module, samples | none. Empty slots only | M | notice |
| GmcWasmSynth | module, samples | none. Empty slots only | M | notice |
| HippelSynth | module | none. No parser found | M | notice |
| SunTronicSongSynth | module | none. No parser found | M | notice |
| IxalanceSynth | module, generated samples | none. A load takes 200 to 600 ms, too slow for a copy per key | W | notice |
| FmplayerSynth | compiled part data, FM patches | none. No song on disk to check with | W | notice |
| MdxminiSynth, PmdminiSynth | compiled part data, FM patches | none. No parser found | W | notice |
| KdmWasmSynth, PieceWasmSynth, Voices8WasmSynth | song, instruments | none. No parser found | W | notice |
| V2MSynth | song, patches | none found. No parser found | W | notice |
| EaglePlayerSynth | Amiga player code | none. No parser found | X | notice |
| GmeSynth, PsgplaySynth, AsapSynth, GsfSynth, QsfSynth, Sc68Synth | program code of the machine | nothing to call | X | notice |
| S98Synth, ZxtuneSynth | chip register log or stream | nothing to call | X | notice |
| UADESynth, UADEEditableSynth | Amiga player code | nothing to call in general | X | notice (own synth, `uade/UADESynth.ts:73`) |
| SymphonieSynth, ActionamicsWasmSynth | module | own voice without a song; notice while a song of theirs is loaded (`:86`, `:53`) | W | notice |
| C64SID | program code | voice only when the instrument has a `furnace` config | X | notice without it |

## PreTracker

The player has no note-on. `preTrackerKeyModule` (`src/lib/export/PreTrackerExporter.ts`) appends an order list and a track with one
note to the song file; instruments and waves keep their place. `PreTrackerKeyEngine` plays that copy in a second worklet node.
Notes C-1 to B-5; another key gives a notice. Measured on `the little things.prt`: all 14 instruments sound and stop on release.
Instrument 4 plays one pitch on every key: its steps have bit 0x40, `inst_pitch_pinned` in `pretracker.c`.

## Music Assembler

The player's own note-on (`ma_note_on_preview`) starts the bare wave, so it is not the instrument. `maKeyModule`
(`src/lib/export/MusicAssemblerExporter.ts`) writes one held note over the song's lowest position list and the start of the track
data; instruments and samples keep their place. `MaKeyEngine` plays that copy in a second worklet node. Notes C-0 to B-3; another
key gives a notice.

Measured: 50 different notes of `thanatos.ma` give the same period and volume on every tick, for the key and for the song, until the
song's next event (`maKeyMatchesSong.test.ts`, on the walk that is held to the 68k player). In the real worklet, five instruments
sound at a whole multiple of `clock / period / wave bytes` at C2 and C3 (`oneNoteCopyKeysSound.test.ts`).

The type covers waves of 2 to 128 words and empty instruments; longer samples are Samplers. The corpus has two songs:
`thanatos.ma` has 7 waves (instrument 1 has an attack of 0, so it is silent in the player too), `baseheads.ma` has none, only 5 empty
instruments. Those keys are silent without a notice.

## Found on the way

- The instrument editor posts `instrument`, but the Music Assembler and Art of Noise worklets read `inst`: every edit went to the
  first instrument. Repaired in both (`instrumentEditorNamesTheInstrument.test.ts`).

- T0AST, UADE and Voodoo worklets set `WorkerGlobalScope` on the shared scope. A glue that starts later reads
  `self.location.href` and its engine does not start. Measured in the test harness (PreTracker after T0AST), not in the page.
  25 engines had a replacement each; `loadWASMAssets` now does it for all.

## Keys that are still silent without a notice (not repaired)

- The preview of the grid sequencer (`GridSequencer.tsx:257`, `triggerNote` with a null instrument).
- `EmptySampler` instruments (`ToneEngine.ts`, about line 3555). `withFallback.ts` makes a Sampler of a type outside
  `KEYBOARD_VOICE_SYNTHS`, so an instrument without a sample loses its type and with it the notice.
- Key engines with no song loaded, for example Music Maker. PreTracker gives the notice there.

## MaxTrax: how a key sounds (2026-12-25)

- The bank's instruments stay Samplers (grid, sample editor, export). The parser writes `metadata.maxTraxInstrument`;
  `keyVoiceConfig` turns a key on such an instrument into `MaxTraxSynth` while the song is open. A copy under another
  number, or a project saved before the field existed, keeps the Sampler key.
- `maxTraxKeyModule` (`maxtraxFormat.ts`) encodes the song with one score: program change, one note, a waiting controller
  123 (AllNotesOff) and the end. Key up writes that controller event with delay 0 (`setEvent`), so the player runs the
  patch's own release envelope. No C change. The earlier note here said there was no writer: `encodeMaxTrax` is one.
- Highest note: `CalcNote` in `shared.asm` gives no period below `PERIOD_LIMIT`; A-5 at tune 0, one semitone lower per 24 of
  tune. More octaves of samples do not raise it.
- A key held longer than 0xffff ticks (192 a beat; about 146 s at tempo 140) ends by itself.

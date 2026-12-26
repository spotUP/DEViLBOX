# Riddim softsynths

Four ProTracker modules whose sample instruments are replaced by live synthesizers of the DEViLBOX engine.
The patches are data (`specs/<song>.mjs`); every figure comes from the real engine. Report with the figures:
`thoughts/spot/2026-12-26-riddim-softsynths.md`. The songs are not part of the public song library.

## Parts

| File | What it does |
|---|---|
| `specs/<song>.mjs` | One patch (a normal instrument config) per used module sample; `proofs` lists the live edits to test |
| `measure.mjs` | Paula playback of a sample at a note, level, envelope, band spectrum and pitch figures |
| `fit.mjs` | Single notes: `describe`, `job`, `compare`, `show`, `proof`, `proved` (see its header) |
| `src/__tests__/ci/riddimSoftsynthRender.test.ts` | The offline rig: renders the notes of a job through `InstrumentFactory` and the instrument store. Skipped unless `RIDDIM_JOB` is set |
| `serve.mjs`, `app.js`, `drive.mjs` | Song in the app: load the module through the app's loader, replace the instruments, save the `.dbx`, record the song through the export tap |
| `song-compare.mjs` | Softsynth recording against the recording of the original: level, side balance, band distance over time; writes the original at the same loudness |

## Single notes (offline)

    node tools/riddim-softsynths/fit.mjs job lickaget <dir>
    RIDDIM_JOB=<dir>/job.json ~/.claude/bin/buildq --purpose "riddim: fit" --result <dir>.rc -- nice -n 19 npx vitest run src/__tests__/ci/riddimSoftsynthRender.test.ts --maxWorkers=2
    node tools/riddim-softsynths/fit.mjs compare lickaget <dir>

The samples are extracted once into `RIDDIM_SAMPLES` (raw signed 8-bit `<song>_<nn>.s8` plus `meta.json` with order,
patterns and sample headers). The modules are only read.

## Song in the app

    npx vite --port 5199                                            # a dev server of your own
    node tools/riddim-softsynths/serve.mjs <folder with the .mod files> <out folder>
    "<Chrome>" --headless=new --remote-debugging-port=9333 --user-data-dir=<dir> --mute-audio --autoplay-policy=no-user-gesture-required
    node tools/riddim-softsynths/drive.mjs lickaget original <out folder>
    node tools/riddim-softsynths/drive.mjs lickaget synth <out folder>      # also writes lickaget.dbx
    node tools/riddim-softsynths/drive.mjs lickaget synth-4 <out folder>    # instrument 4 alone (original-4 likewise)
    node tools/riddim-softsynths/song-compare.mjs <out>/lickaget-original.wav <out>/lickaget-synth.wav [matched original.wav]

One run at a time: `drive.mjs` closes other tabs of the same app URL in that Chrome.

## What the .dbx is

The song is saved by the app itself (`songDbxBytes`), after `setProjectDocument(true)` as Save does: a module only
holds samples, a project holds any instrument. The file keeps the original module inside (`originalModuleData`):
the app's module player keeps the time and the row effects, and every note of a replaced instrument is played by
the synth (hybrid playback, `src/engine/replayer/hybridInstruments.ts`). All used sample instruments are replaced.
Channel pans are set to left, right, right, left, because synth notes do not get the module player's Amiga panning.

## Levels

The offline rig and the app differ in level per synth type, and the app's output stage limits near full scale. The
`volume` in a spec is therefore set from the single-instrument recordings in the app (`synth-N` against `original-N`).
A MonoSynth `volume` step of X dB moves its output by about 2X dB.

## Levels

`node level.mjs <song> <solo txt>` reads the solo comparisons (`song-compare.mjs` lines, one per instrument) and adds
the correction to `specs/<song>.levels.json`; `serve.mjs` adds it to the patch volume (half for MonoSynth, whose
volume acts double). One round was run; see the report for what is left.

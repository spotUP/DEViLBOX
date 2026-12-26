---
date: 2026-12-26
topic: Riddim box and ting, own samples, effect packs and multisamples
tags: [up-rough-ting, riddim, ting, samples, config]
status: draft
---

# Own samples and effect packs, sources supplied by the owner

Files from the maker are reference only and never go into the repository or onto the site.

## The ting (EP-2350)

Source: https://teenage.engineering/downloads/ep-2350/sound-packs (needs ting OS 1.0.8)

- Four own samples named `1.wav` to `4.wav`: mono or stereo, 8, 16 or 24 bit or 32 bit float, up to 96 kHz, 1 MB in all.
- `config.json` sets the four effect presets. The three effect packs (radio, mysterious, dub) were read, 12 presets in all.

Format as seen in the three packs:

- Top level: `name`, `presets` (four, each with `pos` 0 to 3, `name`, `comment`).
- `list`: the effect chain in order. Each entry has `effect` and its parameters. `SAMPLE` is a row in every preset.
- `handle` and `shake`: `row` (index into `list`), `param`, `depth` (may be negative).
- `lfo`: `row`, `param`, `depth`, `shape` (seen: `sine`, `square`, `random`), `speed`.
- `trigger`: `row` of the `SAMPLE` entry.
- Effects seen: HIGHPASS and LOWPASS (`cutoff`, 0 to 1 scale), DIST (`amount`, `mix`), SSB (`frequency`), RING (`frequency`,
  `mix`), REVERB (`time`, `wet-level`, `dry-level`, `spring-mix`), HARMONY (`pitch` as a ratio, `dry-level`), DELAY
  (`time`, `echo`, `wet-level`, `highpass-cutoff`, `cross-feed`), BALANCE (`balance`). The audit's row 99 calls `echo`
  feedback; BALANCE is not in its list.
- The `readme.txt` says of pack dub, preset 1, that the handle drives the echo into self-oscillation and can get loud.
  Values there: echo 0.6 plus handle depth 0.69, so the sum passes 1.

Still unknown: the values of the four factory presets, the defaults of parameters a preset leaves out, units of `time`
and `speed`, and the mapping from `cutoff` to Hz.

## The box (EP-40)

Sources: the owner's factory files (see the design page) and the third-party maker of EP-PatchStudio,
https://squarewave.studio/docs/ep-patchstudio/

- 999 sample slots, 128 MB. Own samples go to a slot or straight to a pad with the maker's ep sample tool.
- Multisample: up to eight key zones, each with one sample and one root note, about 20 seconds in all. Envelope and
  amplitude are global to the instrument. No velocity layers.
- The supertone synth is described as "a proper subtractive engine".
- Master effect slot 7 is the one that differs between EP-133 and EP-40.
- That program reads pads, patterns, scenes, automation and effects from a project, so the layout can be worked out.

Slot numbers disagree. EP-PatchStudio says LOOP 600-699, USER 700-899, SFX 900-999. The factory file has skanks at
600-628, voice and effect sounds at 700-754 and loops at 800-898. The factory file is the evidence we follow.

None of these pages names the twelve punch-in effects.

## Value ranges in the factory file

Read from the validators in the maker's web sample tool (2026-12-26): root note 0 to 127, BPM 60 to 180, pitch -12 to 12,
pan -16 to 16, amplitude 0 to 200, attack 0 to 255, release 0 to 255, loop start and loop end 0 or more. The tool also
handles `sample.start`, `sample.end` and `regions`. Units of attack and release are not stated.

## Official sample packs (owner's files, read 2026-12-26)

- `ep-2350_sample_pack_new_shouts.zip`: a folder with four WAV files (toy, funfair, ork, villhem; stereo, 16 bit, 22050,
  32000 and 44100 Hz) and a second kind of `config.json`: `{"samples":[{"file":"toy.wav","playmode":"oneshot"}, ...]}`.
  File names are free here; the list names the files. No `presets` key, so a sample pack leaves the effects unmentioned.
  Only `oneshot` is seen. Other play modes are unknown.
- `december_pack.zip`: 14 WAV files, no `config.json`, stereo, 24 bit, 44100 Hz, 0.5 to 3.8 s, 5.6 MB unpacked. More than
  the ting's four slots and 1 MB, so the user picks the files. Chunks such as JUNK, LIST, bext, ResU and LGWV surround
  `fmt ` and `data`: the WAV reader must walk the chunks, not assume a 44-byte header.

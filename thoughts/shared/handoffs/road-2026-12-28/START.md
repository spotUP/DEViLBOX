# Start here: DEViLBOX from a cloud session (28 December 2026)

**Newest state: read `HANDOVER.md` first. Work for the Mac: `MAC-LIST.md`.**

Written when the owner was on the road with only the phone. This folder holds what the private notes on the Mac held.

## Finish line
Up Rough Ting does what the EP-40 does (`ting-gap-plan-2026-12-26.md`, status in `ting-gap-status-2026-12-28.md`). Amiga Hybrid has no open owner faults.

## Rules that are not in CLAUDE.md
- Commit each finished change with its tests green. No AI attribution lines in commits, no emojis, add files by name.
- Push to `main` deploys the live site devilbox.uprough.net. Push only when the owner says so. Work on a branch until then.
- Decisions go to the owner as questions with concrete choices, the recommended one first. Replies are short.
- Pattern data is never guessed. Playback is vendored source in WebAssembly, never TypeScript.
- Run only the tests that the change reaches.
- `buildq` and the hooks in `~/.claude` exist only on the Mac. In the cloud run `npm run type-check` and `npx vitest run <files>` directly.
- The browser tools and the DEViLBOX MCP server need the Mac. Anything that needs the page, the speakers or an Amiga waits, or is tested by the owner on the live site.

- OWNER 2026-12-28: Fable does all UI and design work (agents: model fable). Other work keeps the session's model.

## Files
- `open-todos.md`: all open rows. Tick them here; they are carried back to the Mac later.
- `triage-A-2026-12-28.md`, `triage-B-2026-12-28.md`: which rows to take first.
- `owner-test-rounds-2026-12-28.md`: 43 test rounds. Round 1, steps 2 and 3 passed. Step 4 left SILVER-LIGHT-GAPS. Step 1 must be asked again with the theme names Silver 303 Day, Silver 303 Night and Silver 303 Night Colour; there is no light switch.
- `patches/mute.patch`: Hybrid mute and solo, not applied; 6 of 125 tests were red in a copy that lacked files under `tools/`.
- `patches/project-synth-pads.NEEDS-CORE-AND-WASM-BUILD.patch`: Ting pack projects; needs a core change and a WebAssembly build.

The rows about the microphone hardware reference are left out of `open-todos.md` on purpose; they stay on the Mac.

## Unfinished code
Tag `archive/road-2026-12-28-wip` is a snapshot of open edits. It is NOT type-checked or tested as a whole, and the origin of some edits is not known. Never merge it. Take single files: `git checkout archive/road-2026-12-28-wip -- <path>`.
Main content: dub deck and mixer panels (PANELS-DO-NOT-FIT: tests green, never measured in the page), theme drafts page, effect editors and presets, drum pad drawings.
Left only on the Mac: downloaded third-party source trees, `thoughts/shared/design` artwork and fonts, build output, and the full private to-do history.

## Listening tests on the phone
The owner asked for sound files to hear on the phone. Songs whose engine runs in WebAssembly under Node can be rendered offline to a file and sent to the owner. Not tried in the cloud yet: first prove it with one song. Sounds that need the live browser audio graph (master effects, dub deck, DJ view) are tested on the live site instead.

## First tasks
1. Check that the deploy of the last push to `main` is green (`gh run list`), repair if red.
2. Render one Up Rough Ting song and one Hybrid song to sound files and send them.
3. Hybrid mute and solo (patch above). Then Ting pack projects.
4. BBE 362 has no drawn panel yet (CLAUDE.md, synth port rules); audit in `thoughts/shared/research/lemus-bbe362-parameter-audit-2026-12-28.md`.
5. The triage lists.

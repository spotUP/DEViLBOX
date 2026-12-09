# narrator-ts (vendored)

TypeScript reimplementation of the Amiga `translator.library` and `narrator.device` 33.2
by Gareth Davidson, MIT licence (see `LICENSE` here).

- Source: https://github.com/bitplane/narrator-ts
- Commit: 1713028e00012ef5339e370f0a2086c403d9fcbc (2026-12-01), package version 0.3.0
- Copied: `src/narrator`, `src/translator`, `src/text` (tests left out), and the two free tables
  `reference/voice-free.json` and `reference/nrl-table.json` (redistributable, see upstream
  `reference/README.md`). Nothing from a Commodore binary is in this folder.

The authentic Amiga voice is read at run time from a Workbench ADF the user uploads
(`../narratorVoiceFromAdf.ts`), and kept in the browser only.
Do not edit these files; update by copying a newer upstream commit. One local change: `narrator/error.ts` has its constructor parameter property split out (the project builds with `erasableSyntaxOnly`).

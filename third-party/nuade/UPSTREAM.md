# nuade - vendored upstream

- Repository: https://github.com/emoon/nuade (Daniel Collin / emoon, MIT)
- Pinned commit: 91123c587d34161de5ada7c24d390144d35dac46
- Pin date: 2026-12-08
- Tarball sha256 (`gh api repos/emoon/nuade/tarball/<sha>`): 3543e93f73dbb91d438d75e371562981401cd24ab84c87ed915bb3734296b967
- DEViLBOX changes: none. Everything of ours lives in `nuade-wasm/` (shim, CMake, build script). A fix this tree needs goes
  upstream as a PR and, until merged, as `nuade-wasm/patches/NNNN-*.patch` applied by `nuade-wasm/build.sh`.
- Bump: `third-party/nuade/update.sh <sha>` re-fetches, rewrites this file and lists the `players/<id>` directories that
  changed, so only those formats' comparisons re-run.
- 2026-10-14 bump 4900e597e671 -> 111c9657965f (12 commits, 88 files, 37 players). Measured: 77 formats of unchanged players render
  bit-identical (10 s, first corpus song each, old vs new Nuade.wasm); the 38 table rows of changed players + the seven EaglePlayer
  rows re-measured: no correlation or pass flag moved, no default moved. One shim change: SoundMon numbers its voices by Paula
  channel (3 - n), so nuade-wasm/src/nuade_wasm.c maps them back to the tracker column (column_of).
- 2026-11-27 bump 111c9657965f -> b59fcd555675 (12 commits, 396 files, 121 player dirs: "Add sample export" touches every
  player's *_nuade.c). New players sidmon1, steveturner, futureplayer, richardjosephrj (not wired in DEViLBOX's format
  table; the router forces a player id, so they claim no file). Removed: none (symphonie was never a nuade player; upstream
  3a06efbac8 only notes it is left to libopenmpt). Patches: 0001/0003/0004/0005 apply unchanged; 0002 refreshed (medley.c
  tail moved). Measurements: PENDING (rebuild + nuade-compare, see thoughts/spot/todos.md NUADE-BUMP).
- 2026-12-08 bump b59fcd555675 -> 91123c587d34 (19 commits: end-of-song fixes, memory safety, 68k translation fixes; 63 player
  dirs). New player: sidmon1 (not wired in the format table). Patches 0001-0006 all still apply cleanly (none upstreamed).
  Re-measured: the 37 rows that defaulted to UADE plus every table row of a changed player (80 ids), see
  thoughts/spot/todos.md NUADE-DEFAULTS.

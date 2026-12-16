# Vendored upstream

- `dsp/chd.c`, `dsp/chd.h`, `dsp/chd_presets.h`, `LICENSE` (MPL-2.0; file headers say MIT):
  https://github.com/charlesvestal/fm1-chordism `app/dsp/` at commit 88493194b6644f52be29f0fe852395a7462e5fb6
- `base/include/fastmath.h`, `base/LICENSE` (MPL-2.0): https://github.com/charlesvestal/fm1-base at commit
  97bb325e54d1f5a2187228956a350a2416f1c9f7 (the `base` submodule of fm1-chordism at the commit above)

Unchanged. Built with `-DPLAT_HOST` (upstream's host path), so no `plat.h` and no `.pool` section are needed.
DEViLBOX's own code is in `../src/`.

# ProTrekkr / NoiseTrekker replayer

`protrekkr/` is the loader and replayer of ProTrekkr 2.8.2 without its user interface,
as rePlayer carries it: <https://github.com/arnaud-neny/rePlayer>, commit
e3bf02cb41a40cdaebf8dc80efc0ae5ac488dc38, path `source/Replays/ProTrekkr/protrekkr`.
License BSD 2-clause (`protrekkr/LICENSE`, headers kept).

`bbmp/` is vendored verbatim (license headers kept) from <https://github.com/creep-ltx/bbmp>,
commit dabb44b4ee7919d0f030335900831a53006c9488, license GPL-3.0-or-later.

| Here | Upstream |
| --- | --- |
| `bbmp/ptk_engine.cpp`, `bbmp/engine.h` | `csrc/synth/` |
| `bbmp/ptk_win/*` | `csrc/synth/ptk_win/` (the few Windows codec declarations the sample unpacker names) |
| `bbmp/LICENSE.protrekkr.txt` | `licences/protrekkr.txt` |

## Patches in protrekkr/

From bbmp (`tools/build-synth.sh`, section "protrekkr"), marked `modland`:

- `files/synths.cpp` (3 places): songs older than the portable format hold the synthesizer
  settings as they lay in memory, 156 bytes, not `sizeof` the present struct.
- `files/files.cpp` (5 places): reading past the end of a damaged song is refused, and a
  sample longer than the rest of the file is not allocated.
- `replay/replay.cpp`: a tempo of zero no longer divides by zero.
- `replay/include/synth.h`, `samples/aiff/include/aiff.h`: `Uint64` is `uint64_t`.

DEViLBOX's own, in `replay/replay.cpp`, marked `DEViLBOX`: every note start is reported to
`ptk_log_note`, and the level of every track after its volume goes to `ptk_track_level`
(meters and scopes). Neither changes the sound. A track whose bit is set in `ptk_isolated`
(set by `ptk_isolate` from the worklet's isolation mask) is left out of the main mix, the
delay/chorus sends and the scopes, so an isolation slot can carry it alone; with no mask set
the sound is unchanged. In the 303 mix a unit whose bit is set in `ptk_303_muted` (set by
`ptk_303_set_mute`) has its sample dropped after `tbGetSample`, so its engine keeps running; with
no bit set the sound is unchanged.

DEViLBOX save patches, marked `DEViLBOX`: `files/files.cpp` and `files/reverbs.cpp` build
`Save_Ptk`, `Pack_Data`, `Write_Mod_Data*`, `Write_Data*` and `Save_Reverb_Data` under
`DEVILBOX_SAVE` (set in `CMakeLists.txt`), with the file and status-box calls left out, so
`ptk_save` can write a .ptk from memory. `files/include/reverbs.h` declares
`Save_Reverb_Data` with `FILE *out` to match its definition.

DEViLBOX's own files (not upstream): `ptk_shim.cpp`, `CMakeLists.txt`.

# bbmp clean-room Ad Lib replayers

Vendored verbatim (license headers kept) from https://github.com/creep-ltx/bbmp,
commit e56b8c59a582e07cf3c21d29f97ba81c02353729, license GPL-3.0-or-later.
The upstream author wrote these replayers in a clean room from format descriptions.

| Here | Upstream | Formats |
|------|----------|---------|
| adlib/common.h | csrc/adlib/common.h | shared declarations |
| adlib/ppf_cr.cpp | csrc/adlib/ppf_cr.cpp | Pixel Painters .fmf, .ftf |
| adlib/d01_cr.cpp | csrc/adlib/d01_cr.cpp | EdLib D01 .d01 (+ .s01 samples) |
| adlib/sig_cr.cpp, adlib/sig_cr_tables.h | csrc/adlib/ | Sound Images Generation 2 .sig |
| adlib/lem_cr.cpp | csrc/adlib/lem_cr.cpp | Lemmings .lem |
| adlib/vib_cr.cpp | csrc/adlib/vib_cr.cpp | Vibrants .vib |
| adlib/fmt_cr.cpp | csrc/adlib/fmt_cr.cpp | FM Tracker (Sagitta Software) .fmt |
| adlib/cal_cr.cpp | csrc/adlib/cal_cr.cpp | Shadowlands .cal |
| misc/common.h, misc/edl_cr.cpp | csrc/misc/ | EdLib packed song .edl |

Changed here, each marked "DEViLBOX pattern grid": d01_cr.cpp reports its events, and
fmt_cr.cpp and cal_cr.cpp call `onRow()` when they read a pattern row. `bbmp_fmt.cpp` and
`bbmp_cal.cpp` (DEViLBOX's) read the patterns for the grid.

`blast/blast.c`, `blast/blast.h`: blast 1.3 by Mark Adler (zlib license), copied from
the zlib contrib tree already in this repo (third-party/furnace-master/extern/zlib/contrib/blast),
as bbmp uses it to unpack .edl files.

DEViLBOX's own files (not upstream): `bbmp_adlib_shim.cpp` and the misc helpers in
`bbmp_edl.cpp` replace bbmp's stdout front ends (bbmp-adlib.cpp, bbmp-misc.cpp);
`bbmp_players.{h,cpp}` and `bbmp_edl.cpp` wrap the engines as AdPlug CPlayer
subclasses, registered in adplug-adplug-2.4/src/adplug.cpp. `include/adplug/*.h` forward
bbmp's `<adplug/...>` includes to the AdPlug 2.4 tree.

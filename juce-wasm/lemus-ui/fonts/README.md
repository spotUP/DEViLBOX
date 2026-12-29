# Fonts that stand in for system fonts

Upstream's SH-101 and TB-303 views ask the computer for "Helvetica Neue" and "Times New Roman" by name. A browser build has
no system fonts, so `../SystemFonts.h` gives those names the URW base 35 faces of the same designs:

| Asked for | Given | File |
|---|---|---|
| Helvetica Neue, bold | Nimbus Sans Bold | `lemus-wasm/upstream/machines/rat/fonts/NimbusSans-Bold.ttf` |
| Helvetica Neue, regular and medium | Nimbus Sans Regular | `lemus-wasm/upstream/machines/bbe362/fonts/NimbusSans-Regular.ttf` |
| Times New Roman, bold | Nimbus Roman Bold | `NimbusRoman-Bold.ttf` (here) |
| Times New Roman, bold italic | Nimbus Roman Bold Italic | `NimbusRoman-BoldItalic.ttf` (here) |

The two files here are from tag `20200910` of https://github.com/ArtifexSoftware/urw-base35-fonts, fetched 2026-12-29,
unmodified. Copyright 2014 (URW)++ Design & Development. Licence: AGPL-3.0 with an exception for embedding in PostScript and
PDF documents (`LICENSE-urw-base35.txt`, `COPYING-urw-base35.txt`).

| File | SHA1 |
|---|---|
| `NimbusRoman-Bold.ttf` | 4efca5d8972ce3be4d9ea168c860ad981f57740f |
| `NimbusRoman-BoldItalic.ttf` | ad823c0104e2c4bfec5e02ced6e284f3518b067c |
| `LICENSE-urw-base35.txt` | bfb6d621b392371ea69ff0ea26ec09e12581555b |
| `COPYING-urw-base35.txt` | 78e50e186b04c8fe1defaa098f1c192181b3d837 |

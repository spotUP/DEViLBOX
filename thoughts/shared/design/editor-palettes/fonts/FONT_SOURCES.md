# Font sources for the console-tinted mockup (2026-12-06)

Method: grep/ls of third-party/ (vendored bitmaps), then WebSearch (no downloads). Web licence statements below come from search snippets, NOT from the licence texts: every "unclear" row needs the licence file read before bundling. WebFetch to viznut.fi failed (TLS) and to applefritter timed out.

## Vendored sources

| Card or platform | Font | Source | Licence | Usable | Mockup cards |
|---|---|---|---|---|---|
| Amiga ProTracker | PT2 8x? bitmap `fontBMP` | third-party/pt2-clone-master/src/gfx/pt2_gfx_font.c (already converted: fonts/pt2.ttf) | BSD-3 (fonts/pt2-LICENSE.txt) | yes (done) | Amiga: ProTracker 2.3, Ultimate Soundtracker, NoiseTracker (font:'pt') |
| FastTracker 2 / PC XM cards | font1BMP..font8BMP (3272, 10060, 584, 13604, 532, 472, 368 bytes; widths font1Widths/font2Widths) | third-party/fast tracker 2/src/gfxdata/ft2_bmp_fonts.c, bmp/font*.bmp | Code BSD-3, but graphics by Magnus Hogdahl are CC BY-NC-SA 4.0 (src/gfxdata/bmp/LICENSE.txt); only midiLogo/ft2AboutLogo are BSD | NO (NonCommercial) | none |
| Furnace | PT Mono (PTMono.ttf, already a TTF) | third-party/furnace-master/src/gui/font_ptMono.cpp (zlib array); licence furnace-master/papers/pt-mono-license.txt | SIL OFL 1.1 (ParaType; Reserved Font Name "PT Mono", so a modified copy must be renamed) | yes, but a modern mono, not a retro bitmap | optional for any non-retro card |
| Furnace | ProggyClean (TTF, 13px bitmap-style) | font_proggyClean.cpp; papers/proggy-license.txt | MIT | yes, already vector; generic pixel-ish UI font | optional fallback for PC-style cards |
| Furnace | Unifont | font_unifont.cpp; papers/unifont-license.txt | GPLv2+ with font exception / OFL-1.1 dual (read file; compiled fonts differ from source licence) | unclear | PC-98 / X68000 / FM Towns kanji fallback only |
| Furnace | IBM Plex Mono/Sans, mononoki, Exo, Liberation Sans | font_*.cpp, papers/*-license.txt | OFL / MIT-like | yes, not retro | none |
| HivelyTracker (AHX) | none: Amiga builds use system fonts (TextAttr, Topaz); skin has aboutfont.png only; ttf/ holds DejaVu | third-party/hivelytracker-master (BSD-3, Pete Gordon) | n/a | no bitmap font to convert | Amiga: AHX |
| ProTracker 4.1 | no font data found (libpt4 is replay only) | third-party/protracker4 | n/a | no | none |
| Schism Tracker, GoatTracker, Vortex Tracker, klystrack, MilkyTracker | not vendored in third-party/ (ls checked). OpenMPT: third-party/openmpt-master has no bitmap font found by grep | - | - | no source here | Impulse Tracker / GoatTracker cards would need the upstream sources (Schism: GPLv2, font from IT; GoatTracker: GPLv2) fetched first |
| C64, Atari ST, MSX, Spectrum system sources | no ROM or chargen files vendored (find for topaz/chargen/*.fnt/*.psf found nothing) | - | - | no | all system cards |

## Platforms without a vendored font (web, unverified)

| Card or platform | Candidate font | Source | Licence (as reported) | Usable | Mockup cards |
|---|---|---|---|---|---|
| Amiga Topaz (all Amiga HUD cards except pt) | Commodore/Amiga Topaz ROM font | Commodore/Cloanto/Amiga Inc | copyright held (rewtnull/amigafonts notes (c) Amiga Inc) | owned ROM, not usable | - |
| Amiga Topaz recreation | "Topaz Unicode" (Screwtapello GitLab, AUR ttf-topaz-unicode) | https://aur.archlinux.org/pkgbase/ttf-topaz-unicode | "custom:ISC" per AUR, upstream text not read; derived from the owned Topaz shapes | unclear | Amiga: AHX, OctaMED, Oktalyzer, FC, Fred, SonicArr, TFMX, MusicLine, Symphonie, MusicAsm, MMS |
| Amiga Topaz recreation | FontStruct "Topaz 8" recreation, author says OFL on request | https://www.fontstruct.com/gallery/tag/707/Amiga | OFL claimed in the description; FontStruct default is NC, so the claim must be checked on the font page | unclear | same Amiga cards |
| C64 | Kreative "Pet Me" (and relatives) | kreativekorp.com | Kreative "Relay Fonts Free Use License 1.2f" (proprietary free, redistribution/embedding with credit, revocable); not confirmed that Pet Me is covered | unclear | Commodore 64, VIC-20, Commodore PET |
| C64 / Atari / Spectrum / MSX / PC-98 style | Unscii (viznut.fi/unscii, variants incl. -fantasy, -mcr) | http://viznut.fi/unscii/ | believed public domain; NOT verified (page fetch failed) | unclear | candidate for C64, Atari 8-bit, Spectrum, MSX, PC-98 |
| C64 ROM chargen | Commodore character ROM | Commodore | owned ROM | owned ROM, not usable | - |
| ZX Spectrum | Sinclair ROM font | Amstrad now owns Sinclair IP | owned ROM | owned ROM, not usable | ZX Spectrum |
| ZX Spectrum / MSX / NES / Game Boy | FontStruct game-font clones (Tir Na Nog, Xyzolog, Metroid II etc.) | https://fontstruct.com/gallery/tag/4150/Spectrum | per-font; FontStruct default licence is non-commercial; each partial charset | unclear (assume no) | ZX Spectrum, MSX, Famicom, Game Boy |
| Atari ST | TOS 8x8/8x16 system font | Atari (now Atari SA) | owned ROM | owned ROM, not usable | Atari ST |
| Atari ST recreation | FontStruct "Atari ST TOS (1985)" recreation | https://static.fontstruct.com/gallery/tag/16760/Atari%20St?license=cc | tagged cc filter, exact CC variant unread | unclear | Atari ST |
| MSX, Game Boy, NES/Famicom, Super Famicom, Mega Drive, PC Engine, Neo Geo, others | console BIOS/game fonts | Nintendo, Sega, NEC, SNK, ASCII/Microsoft | owned ROM / game assets | owned ROM, not usable | all console cards |
| Atari 2600, Vectrex, Virtual Boy, WonderSwan, Lynx, GBA, X68000, FM Towns, X16, PV-1000, Sharp X1, Pokemon Mini | no free recreation found in 30 calls | - | - | no | remaining cards |

## PETSCII (owner addition: all SID/C64 cards plus VIC-20)

Cards covered by a PETSCII font: Commodore 64 and every SID-format card (GoatTracker, SID-Wizard, etc. as they appear in the mockup), VIC-20, Commodore PET.

| Font | Source | Licence (as read 2026-12-06) | Usable | Covers |
|---|---|---|---|---|
| Vendored C64/VIC-20 chargen | none: find/grep over third-party, wasm, juce-wasm, public found no chargen/petscii file. third-party/websid only has a hook `memResetCharROM(uint8_t*)` (src/memory.c:437), the ROM is supplied from outside. GoatTracker, VICE, sidplay are not vendored | - | no source here | - |
| Style64 "C64 Pro" / "C64 Pro Mono" | https://style64.org/c64-truetype (licence page /c64-truetype/license) | Read: may NOT redistribute, may NOT offer direct download, may NOT modify. Allowed: embed unmodified font with its original filenames via @font-face, only; software packages only if freely provided to end users; commercial use needs a separate licence. Fonts cover the C64 charset only (304 glyphs) | NO for "bundle and convert" (modification forbidden, redistribution forbidden). Hotlinking their unmodified .woff would be at most a grey area | C64 cards only |
| Kreative "Pet Me" family (Pet Me = PET, Pet Me 2X = VIC-20, Pet Me 64 = C64 40-column, 64 2Y = C64 80-column, 128, 2Y = CBM2) | https://www.kreativekorp.com/software/fonts/c64/ ; download petme.zip NOT fetched (rule: no downloads) | Exact text NOT read: the font page shows none, the licence page URL I tried returned 404. A search result describes Kreative "Relay Fonts Free Use License 1.2f" as proprietary free (embed/redistribute with credit, revocable); not confirmed that Pet Me is under it | unclear: read the licence file inside petme.zip (or kreativekorp.com licence page) before bundling | Pet Me 64: all SID/C64 cards; Pet Me 2X: VIC-20; Pet Me: Commodore PET |
| Commodore character ROM (C64 901225-01, VIC-20 901460-03, PET) | Commodore / Cloanto | owned ROM | owned ROM, not usable | - |
| Unscii (viznut) | http://viznut.fi/unscii/ | believed public domain, unverified (fetch failed, TLS) | unclear | PETSCII-ish look only, not exact C64 glyphs |

VIC-20 vs C64 charset: same 8x8 cell format and same PETSCII layout (two sets, uppercase/graphics and lowercase), but they are separate character ROMs. Pet Me ships them as separate fonts (VIC-20 = Pet Me 2X, C64 = Pet Me 64, glyph shapes of letters differ slightly between the ROMs), so VIC-20 needs its own font file, not the C64 one. Not measured against ROM dumps here.

Net for PETSCII: no font is cleared. Best path: read the licence inside petme.zip (owner-approved download needed) or ask Kreative; otherwise draw our own 8x8 PETSCII bitmaps from the public hardware description (new work, no source vendored).

## Verdict
Usable now: PT2 (done), PT Mono (OFL), ProggyClean (MIT). Everything else is "unclear" until the licence text is read; the best leads are Unscii and Topaz Unicode, then Kreative Pet Me. FT2's bitmaps are NC and rejected like echolevel's.
Not checked: Schism/GoatTracker/Vortex/klystrack upstream fonts (not vendored); exact licence texts of every web row.

## System fonts per card (2026-12-06)

Wired in `index.html` (`@font-face` + `.te.<class>` + `font:'<class>'`). Size is chosen so one font pixel is one screen pixel
(font-size = unitsPerEm / units per pixel). Every font below covers the full test string
"Pattern 03 Row 06 Speed 06 Channel 1 C-3 C#4 01 3A A05 ... 0123456789ABCDEF", so none needs `text-transform:uppercase`.

| Card | Class | Font file | Source | Licence | Size | Why this size |
|---|---|---|---|---|---|---|
| ZX Spectrum | zx | zxspectrum.ttf | https://github.com/Arlorean/FontForgeZX (Spectrum.ttf) | MIT (c) 2024 Adam Davidson, covers the conversion; glyph shapes are the Sinclair ROM font (Amstrad owns the ROM, permits emulator distribution) | 16px / line 16px | upm 2048, advance 1024, 128 units per pixel: 16px gives an 8px cell |
| MSX | msx | msx.woff2 | https://github.com/nwah/korean-msx-font (MSX1-Korean-pre-alpha-0.0.1.woff2) | SIL OFL 1.1 (c) 2023 Noah Burney; pre-alpha recreation of the Korean MSX1 ROM font, Latin glyphs match the international MSX ROM only as far as that project copied them (not compared against a ROM dump) | 8px / line 12px | upm 960, 120 units per pixel |
| Atari 8-bit | atari8 | atari8.ttf | https://github.com/TheRobotFactory/EightBit-Atari-Fonts (EightBit Atari-Regular.ttf) | SIL OFL 1.1 (c) 2018 Steve Boswell, Reserved Font Name "Atari8Bit" | 8px / line 12px | upm 1024, 128 units per pixel |
| Atari ST | atarist | atarist.ttf | built with fontTools from https://github.com/ntwk/atarist-font atarist-normal.bdf (8x16 high-resolution system font) | BSD-3-Clause (c) 2015 ntwk | 16px / line 16px | converted at 100 units per pixel, upm 1600, 8x16 cell |
| X68000 | x68k | x68k-cgrom8.ttf | https://github.com/vampirefrog/x68kfonts (cgrom8.ttf) | NONE STATED. Rip of Sharp CGROM.DAT. Sharp released the X68000 IPL/CGROM for free distribution in 2000, but this repo carries no licence text. Do not ship in the app before clearing | 8px / line 12px | upm 16, 2 units per pixel |
| PC-98 | pc98 | nec-apc3.ttf | int10h Ultimate Oldschool PC Font Pack v2.2, Px437_NEC_APC3_8x8.ttf, https://int10h.org/oldschool-pc-fonts/ | CC BY-SA 4.0 (VileR) | 8px / line 12px | upm 800, 100 units per pixel. NEC APC III font: closest NEC-family font found, not verified against the PC-9801 character ROM |
| FM Towns | towns | fmtowns.ttf | same pack, Px437_FMTowns_re_8x8.ttf | CC BY-SA 4.0 (VileR) | 8px / line 12px | upm 800, 100 units per pixel |
| Commander X16 | pet (existing) | petme64.ttf | already recorded above | as recorded above | 8px / line 12px | X16 ROM uses a PETSCII character set; glyph identity with the C64 set not verified |

Licence files: zxspectrum-LICENSE.txt, msx-LICENSE.txt, atari8-LICENSE.txt, atarist-LICENSE.txt, int10h-LICENSE.txt (covers nec-apc3.ttf and fmtowns.ttf). x68k-cgrom8.ttf has none.

### Cards with no system font (16)

| Card | Reason |
|---|---|
| Famicom, Super Famicom, Game Boy, Game Boy Advance, Virtual Boy, Pokemon Mini | Cartridge consoles with no text character ROM; each game carries its own tiles. Best-known trackers: FamiTracker draws with a Windows system font, LSDj font is proprietary, Furnace uses PT Mono (OFL, a modern monospace, vendored only as a compressed array) |
| Mega Drive, Sega Mark III, PC Engine, Neo Geo, WonderSwan, Lynx | No system text font in ROM, or the BIOS font is an owned asset with no open conversion found |
| Atari 2600 | No ROM and no character generator at all |
| Vectrex | ROM font is vector strokes; no TTF conversion found |
| PV-1000 | No ROM font dump or conversion found |
| Sharp X1 | Has a character ROM but no free TTF found (int10h "Sharp PC3K" is a different machine) |

Leads not used: Press Start 2P (OFL, Namco arcade lettering) as a console stand-in; "Early GameBoy" (licence unknown); "Mr. JUNKER MSX" (CC-BY, Snatcher-derived, not the ROM font).

## Licence-clean pass (2026-12-06, PALETTE-PIXEL-FONTS)

Earlier files with a licence problem, now no longer referenced by `index.html` (keep them out of the published artifact):

- `topaz-a1200.ttf`, `topaz-a500.ttf`: CC BY-NC-SA 3.0 (dMG / Trueschool amigafonts). Non-commercial clause, not allowed.
- `petme64.ttf`: no licence stated (Kreative Software download refused automated fetch, licence not obtained).
  Owner approved uploading it to the owner-private editor-palettes artifact on 2026-12-06 (artifact version 1796597067-bd31). Licence still unread: mockup use only, never ship in the app without it.

New files:

| Card(s) | Class | Font file | Source | Licence | Size |
|---|---|---|---|---|---|
| Every Amiga card with `topaz` or `topaz500` (AHX, OctaMED, Oktalyzer, Future Composer, Fred Editor, Sonic Arranger, TFMX Editor, MusicLine Editor, Symphonie Pro, Music Assembler, MultiMedia Sound, and the draft Amiga cards) | topaz, topaz500 (both `@font-face` now load the same file) | topaz-unicode-ks13.ttf | https://gitlab.com/Screwtapello/topaz-unicode (CI artifact `topaz_unicode_ks13_regular.ttf`) | ISC, licence file topaz-unicode-LICENSE.txt | 16px / line 16px; upm 1600, 8x16 cell, 100 units per pixel |
| Amiga: AHX | topaz ahx | as above, plus `text-shadow:1px 1px 0 #000000` | shadow colour measured from shots/ahx.jpg: pixel below-right of white text on the grey panels is #000000 | as above | as above |
| FastTracker 2, Impulse Tracker 2 (card and decisions grid) | vga | ibm-vga-8x16.ttf | int10h Ultimate Oldschool PC Font Pack v2.2, Px437_IBM_VGA_8x16.ttf | CC BY-SA 4.0 (VileR), int10h-LICENSE.txt | 16px / line 16px; upm 1600, 100 units per pixel |
| Commodore 64, Commodore PET, Commander X16 (and every other `pet` card) | pet | x16-petscii.ttf | built with fontTools from charset/petscii.s of https://github.com/X16Community/x16-rom (C64 set with the PET one-eighth-block fixes at $65/$67) | public domain per x16-rom LICENSE.md, quoted in x16-charset-LICENSE.txt | 8px / line 12px; upm 1024, 128 units per pixel |
| VIC-20 | vic | vic20-petscii.ttf | built the same way from charset/petscii2.s ("match the VIC-20 charsets") | public domain, x16-charset-LICENSE.txt | 8px / line 12px |

PETSCII mapping: A-Z from the Upper/Graphics set, a-z from the Upper/Lower set, ASCII 0x20-0x3F, `@ [ ] £`, arrows, box drawing (U+2500, U+2502, U+250C, U+2510, U+2514, U+2518, U+251C, U+2524, U+252C, U+2534, U+253C), U+2592, U+03C0, U+258F, U+2595.

Gaps that remain (stand-in kept):

- AHX: the real AHX font has no free conversion; Topaz with the measured shadow stands in.
- FastTracker 2: the real FT2 font (ft2-clone `gfxdata/bmp`) is CC BY-NC-SA 4.0 per its LICENSE.txt, so not allowed; IBM VGA 8x16 stands in.
- MusicLine Editor, Symphonie Pro, OctaMED: Kickstart 2/3 Topaz shape has no free font found; Kickstart 1.3 Topaz stands in.
- Game Boy, Game Boy Advance, Virtual Boy, Lynx, WonderSwan, Pokemon Mini: no system font; `unscii` (8x8) stands in. No freely licensed Game Boy pixel font was found ("Early GameBoy" has no stated licence).
- Atari 2600: no character ROM; `atari8` stands in.
- PC-98: `nec-apc3` stands in (no free PC-98 ROM font found).
- FM Towns: no stand-in since 2026-12-08, the app ships fmtowns.ttf (public/fonts, `towns` in cardLooks.ts FONTS).
- Sharp X1: shares the X68000 class, so `nec-apc3` stands in; no X1 character ROM font with a stated licence was found in the repo or in the int10h pack.
- X68000: x68k-cgrom8.ttf stays out of the app; the vampirefrog/x68kfonts repo states no licence for the conversion.
- X68000 and Sharp X1: `x68k-cgrom8.ttf` has no licence. MMDSP look needs the X68000 CGROM; still a gap until a licensed conversion exists.

## Font gap pass (2026-12-06, PALETTE-FONT-GAPS)

All 46 cards that had no `font` key now have one. `unscii` also replaced `msx` on the four handhelds.

| Class | Font file | Source | Licence | Size | Cards |
|---|---|---|---|---|---|
| ps2p | pressstart2p.ttf | https://github.com/google/fonts/tree/main/ofl/pressstart2p | SIL OFL 1.1, pressstart2p-LICENSE.txt | 8px / line 12px; upm 1000, 125 units per pixel | Famicom, Mega Drive, PC Engine, Super Famicom, Sega Mark III, Neo Geo, Vectrex, PV-1000 |
| unscii | unscii-8.ttf | https://github.com/viznut/unscii (fontfiles/unscii-8.ttf) | Public domain / CC0, unscii-LICENSE.txt (the GPL exception covers only the Unifont-derived files, not unscii-8) | 8px / line 12px; upm 32, 4 units per pixel | Game Boy, Virtual Boy, Digital Symphony, Game Boy Advance, Lynx, WonderSwan, Pokemon Mini |
| vga | ibm-vga-8x16.ttf (existing) | see above | CC BY-SA 4.0 | 16px | 33 DOS / Windows / cross-platform trackers (OpenMPT, MilkyTracker, Furnace, FamiTracker, klystrack, Scream Tracker 2/3, Renoise, DefleMask, SunVox, Buzz, Psycle, MadTracker 2, Velvet Studio, JayTrax, MONOTONE, TFM Music Maker, NerdTracker II, BeRoTracker, Composer 669, MultiTracker, Farandole, PolyTracker, Ultra Tracker, Imago Orpheus, DigiTrakker, Real Tracker, Disorder Tracker 2, FM Tracker, Buzzic, AXS, T0AST, EasyTrax) |
| topaz | topaz-unicode-ks13.ttf (existing) | see above | ISC | 16px | HivelyTracker (AmigaOS), Sawteeth (stand-in, BeOS has no font here) |

Gaps: no real Game Boy, GBA, Lynx, WonderSwan or Pokemon Mini ROM font is freely licensed, so the shared Unscii 8x8 stands in for all of them; Press Start 2P is an arcade face standing in for the NES, Sega, PC Engine, Neo Geo, Vectrex and PV-1000 system fonts; Digital Symphony (Acorn) uses Unscii instead of the Acorn MODE font; Windows and cross-platform trackers use IBM VGA, not their own GUI fonts; T0AST and EasyTrax have an unknown platform.

# Editor palette mockup: decisions audit (2026-12-06)

Source: decisions.json (3 review + 38 comments). Status: APPLIED = already in card data/CSS before this pass; DONE-NOW = fixed in this pass; MISSING = still open.

card | comment | status | what changed / evidence
--- | --- | --- | ---
FastTracker 2 | needs pixel font | APPLIED | font vga (IBM VGA, CC BY-SA); real FT2 font is NC-licensed, VGA stands in
Impulse Tracker 2 | needs pixel font | APPLIED | font vga (IBM VGA, same 8x16 ROM look as IT2)
ProTracker 2.3 (review) | needs pixel font | APPLIED | font pt
Amiga: AHX | correct font, font has a shadow | APPLIED | topaz + ahx class, CSS `.te.amiga.ahx *` drop shadow #000000; real AHX font has no free licence, Topaz stands in
Amiga: Fred Editor | topaz | APPLIED | font topaz500
Amiga: Future Composer | drop green; topaz | APPLIED | purple/blue palette with grad, no green; topaz500
Amiga: MultiMedia Sound | topaz | APPLIED | topaz500
Amiga: Music Assembler | topaz | APPLIED | topaz500
Amiga: MusicLine Editor | standard AmigaOS grey; topaz | APPLIED | chrome/bg #aaaaaa; font topaz
Amiga: NoiseTracker | inputs dark bg; button text shadow | DONE-NOW | dkin already set; button shadow removed: CSS `.te.amiga:not(.ahx) .bar b { text-shadow:none }` (line-83 `.te .bar b` out-ranked `.te.amiga *`)
Amiga: OctaMED | inputs dark bg | APPLIED | dkin:true (black number inputs)
Amiga: Oktalyzer | newer agent-captured shot | APPLIED | shot shots/oktalyzer-agent.png
Amiga: ProTracker 2.3 | inputs dark bg; button text shadow | DONE-NOW | dkin already set; shadow #505050 removed from buttons by same CSS rule
Amiga: Sonic Arranger | topaz | APPLIED | topaz500
Amiga: Symphonie Pro | topaz | APPLIED | topaz
Amiga: TFMX Editor | topaz | APPLIED | topaz500
Amiga: Ultimate Soundtracker | inputs dark bg; button text shadow | DONE-NOW | dkin already set; no shadow key, now also covered by the Amiga button rule
Atari 2600 | pixelated font | APPLIED | font atari8 (stand-in; no free 2600 font)
Atari 8-bit | pouet reference | APPLIED | colours sampled, see reference-colours.md; font atari8
Atari ST | Maxymizer reference | APPLIED | colours sampled, see reference-colours.md; font atarist
Commander X16 | pixel font | APPLIED | font pet
Commodore 64 | good as is | APPLIED | unchanged (noshot)
Commodore PET | pixel font; PETSCII Tracker reference | APPLIED | green mono sampled (reference-colours.md); font pet
Famicom | good as is | APPLIED | unchanged (noshot)
Game Boy | good as is | APPLIED | unchanged (noshot)
Game Boy Advance | Game Boy pixel font | MISSING | no freely licensed Game Boy font exists; unscii pixel font stands in
Lynx | pixel font | APPLIED | unscii
MSX | good as is | APPLIED | unchanged (noshot)
Mega Drive | good as is | APPLIED | unchanged (noshot)
Neo Geo | bg too dark | APPLIED | bg #1e1f27
PC Engine | good as is | APPLIED | unchanged (noshot)
PC-98 | wrong shot; pixel font | APPLIED | noshot; font pc98
Pokemon Mini | pixel font | APPLIED | unscii
Sega Mark III | good as is | APPLIED | unchanged (noshot)
Sharp X1 | wrong shot; pixel font | APPLIED | noshot; font x68k (x68k-cgrom8.ttf, licence unstated, see FONT_SOURCES.md)
Super Famicom | good as is | APPLIED | unchanged (noshot)
VIC-20 | pixel font; VIC-Tracker reference | APPLIED | 5 VIC colours sampled (reference-colours.md); font vic
Vectrex | glow broken on some numbers | DONE-NOW | `.te .bar b` text-shadow out-ranked `.te.vec *`; `.te.vec .bar b` added to the glow rule
WonderSwan | pixel font | APPLIED | unscii
X68000 | pixel font; wrong shot; MMDSP reference | APPLIED | MMDSP colours sampled (reference-colours.md); font x68k (licence unstated)
ZX Spectrum | Spectrum font + real palette | APPLIED | font zx; palette 0xD7/0xFF levels

## Merges

- gaps-rest.json: all 26 entries were already in palettes.json (palettes.json holds the newer notes; DefleMask, SID-Wizard, Graoumf upgraded to sampled). No overwrite.
- new-shot-colours.md (Quadra Composer, Zound Monitor): both cards already carry these colours and shots (quadra-composer.png, zoundmon.png). APPLIED.
- palettes.json was older than the embedded data block for 14 Amiga editors (agent capture 2026-12-06 metadata). palettes.json synced from the embedded copy, then embed.py re-run; embedded == palettes.json.
- Shots digital-mugician.png, mark-ii-soundsystem.png, aprosys.png stay marked as failed captures (FAILED_SHOTS); not deleted.

## Counts

Total 41: APPLIED 36, DONE-NOW 4, MISSING 1 (Game Boy Advance: licence).

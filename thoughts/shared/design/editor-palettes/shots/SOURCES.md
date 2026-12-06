# New reference shots (REF-SHOTS-ALL, 2026-12-06)

Unverified visually (only file/size checked).

- shots/platform-game-boy.jpg | Game Boy | LSDj on a Game Boy (photo) | https://commons.wikimedia.org/wiki/File:Gameboytracker.JPG
- shots/platform-commodore-64.png | Commodore 64 | READY system screen (no music editor) | https://commons.wikimedia.org/wiki/File:Commodore64ready.png
- shots/platform-game-boy-advance.png | Game Boy Advance | mGBA emulator screenshot | https://commons.wikimedia.org/wiki/File:MGBA_Screenshot.png
- shots/platform-commodore-pet.jpg | Commodore PET | BASIC screen (no music editor) | https://commons.wikimedia.org/wiki/File:Commodore-pet-basic-screenshot.jpg

## Not found (Commons/Wikipedia search and categories had nothing usable; web search yielded no direct image URLs)

Platforms (23): Famicom, Mega Drive, PC Engine, Super Famicom, Sega Mark III, Neo Geo, MSX, ZX Spectrum (only a 289x218 Soundtracker editor image, File:SoundtrackerEditor.png, under 5 KB), Atari 2600, Atari 8-bit, Atari ST, Vectrex, Virtual Boy, WonderSwan, Lynx, X68000, PC-98, FM Towns, VIC-20, Commander X16, PV-1000, Sharp X1, Pokemon Mini
(X68000, PC-98, FM Towns, Atari 8-bit have only hardware photos on Wikipedia, rejected as not UI.)

Editors (69 of the 70 lacking a shot; the 4 Commons name-search hits were false positives):
Scream Tracker 2;SoundTracker Pro II;IceTracker;DefleMask;SID-Wizard;DigiBooster;SoundMon;SidMon;Delta Music;Sound-FX;JamCracker Pro;Quadra Composer;InStereo!;Digital Mugician;Art of Noise;PreTracker;Digital Symphony;Graoumf Tracker;Puma Tracker;Digital Sound Studio;Game Music Creator;Face the Music;Sawteeth;ChipTracker;Velvet Studio;Digital Tracker;Music Maker (Dire Cracks);JayTrax;StoneTracker;TFM Music Maker;BeRoTracker;Composer 669;MultiTracker;Farandole Composer;PolyTracker;Ultra Tracker;Imago Orpheus;DigiTrakker;Real Tracker;Disorder Tracker 2;FM Tracker;Sound Factory;Sound Control;Actionamics Sound Tool;Sound Master;Zound Monitor;The Musical Enlightenment;Time Tracker;Fashion Tracker;Leggless Music Editor;Mark II Sound-System;EMS (Editeur Musical Sequentiel);Medley Sound;Tronic;Synth Pack;Professional Sound Artists;SunTronic;Beathoven Synthesizer;Dynamic Synthesizer;SynthDream;GlueMon;Speedy System;Sound Player;Buzzic;AXS;T0AST;EasyTrax;EarAche;A-Pro-Sys;MCMD;

Leads for next pass: exotica.org.uk wiki pages (DIGI Booster etc.), sourceforge.net/projects/sid-wizard, deflemask.com, chipmusic.org forum posts, Commons categories Little_Sound_Dj / Schism_Tracker (not needed).

# Pass 2 (REF-SHOTS-PASS2, 2026-12-06)

Hits (colours sampled with a script, source "sampled:<file>" in palettes.json; roles limited to what the crops reach):
- shots/deflemask.png | DefleMask | real pattern view | https://deflemask.com/img/screenshot-1.webp (converted to png; screenshot-2..4 are 1.6 KB error stubs)
- shots/sid-wizard.png | SID-Wizard | real C64 screen, 384x272 | https://a.fsdn.com/con/app/proj/sid-wizard/screenshots/SW-1.7-screenshot.png
- shots/graoumf-tracker.png | Graoumf Tracker | v0.0017 on Windows | https://graoumftracker2.sourceforge.net/screenshot_01.gif (first frame)

Misses:
- exotica.org.uk wiki (DigiBooster etc.): host unreachable from this machine (curl code 000, WebFetch timeout), web.archive.org has no snapshot. Retry from another network.
- Sawteeth: github.com/pulkomandy/Sawteeth README has no image. JayTrax: jaytrax.com no images in page. BeRoTracker: github.com/BeRo1985/berotracker 404. PreTracker: pretracker.com is an unrelated site.
- WebSearch for DigiBooster, Sawteeth, BeRoTracker gave no direct image URLs.
- Not tried: chipmusic.org, Aminet previews, itch.io pages, per-tool pages for the other ~60 editors.

# Pass 3 (REF-SHOTS-PASS3, 2026-12-06)

Unverified visually except digital-mugician (viewed). Most console shots are libretro emulator game snaps at native resolution (not trackers), base https://raw.githubusercontent.com/libretro-thumbnails/<System>/HEAD/Named_Snaps/<game>.png

Part A hits (21 of 23 missing cards; 25 platform-* files in total):
- platform-famicom.png | FamiTracker | https://commons.wikimedia.org/wiki/File:Famitracker_Screenshoot_1.png
- platform-msx.png | Msxbasic.png, 556 bytes, 2 colours (under 5 KB) | https://commons.wikimedia.org/wiki/File:Msxbasic.png
- platform-atari-st.jpg | GEM desktop | https://commons.wikimedia.org/wiki/File:GEM_Desktop.jpg
- libretro snaps: mega-drive (Streets of Rage), pc-engine (1943 Kai), sega-mark-iii (Alex Kidd 3), neo-geo (Metal Slug), zx-spectrum (13 Rue del Percebe), atari-8-bit (221B Baker Street), vectrex (Melody Master, native music tool), virtual-boy (3-D Tetris), wonderswan (Armored Unit), pc-98 (Aa Megamisama), vic-20 (17+4 Black Jack), pv-1000 (Pooyan, 1.2 KB), sharp-x1 (Galaxian X-1), pokemon-mini (Pokemon Pinball Mini, 1.1 KB), super-famicom (California Games II), atari-2600 (Combat 32-in-1, 1.1 KB), lynx (A.P.B., 160x102), x68000 (Chaos Angels)
Part A misses: FM Towns, Commander X16 (no libretro-thumbnails repo, nothing on Commons).

Part B hit (1 of 66):
- shots/digital-mugician.png | Digital Mugician | song screen only (no pattern grid; only channelHeaderBg/Text sampled), 720x576 downscaled from 2880x2304 | https://commons.wikimedia.org/wiki/File:Digital_Mugician_Amiga_music_editor_screenshot.png

Part B misses: Commons name search for 27 editors (Scream Tracker 2, SoundTracker Pro, SoundMon, SidMon, Delta Music, Art of Noise, Face the Music, Velvet Studio, Digital Tracker, MultiTracker, Composer 669, BeRoTracker, ...) returned only false positives. Not tried: chipmusic.org, Aminet, itch.io, ModArchive; exotica.org.uk still unreachable.

## Added by rebuild batch 1 (2026-12-07)
- renoise-3.3.1.png: https://upload.wikimedia.org/wikipedia/commons/7/75/Renoise-3.3.1-playing-hunz-soon-soon-demo-song.png
- sunvox-v19b.png: https://upload.wikimedia.org/wikipedia/commons/1/1d/SunVox_v19b.png
- jeskola-buzz-pattern.jpg: https://upload.wikimedia.org/wikipedia/commons/9/93/Jeskola_Buzz-GUI-Pattern_view.jpg

## Added by rebuild batch 3 (2026-12-07)

- composer-669.png: http://media.demozoo.org/screens/o/0e/c6/0904.58842.png (linked from https://battleofthebits.com/lyceum/View/Composer+669)
- real-tracker-2-pouet.png: https://content.pouet.net/files/screenshots/00069/00069240.png (Pouet prod 69240, downscaled 384x288)
- buzzic-pouet.png: https://content.pouet.net/files/screenshots/00048/00048898.png (Pouet prod 48898)
- buzzic-2-pouet.png: https://content.pouet.net/files/screenshots/00054/00054407.png (Pouet prod 54407)

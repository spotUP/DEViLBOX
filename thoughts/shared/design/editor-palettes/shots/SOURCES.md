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

## Added by rebuild batch 4 (2026-12-07)

- scream-tracker-2-pattern-demozoo.png: https://media.demozoo.org/screens/o/4b/a0/c000.82927.png (Scream Tracker 2.2 pattern editor with cursor row, Demozoo production 133068)
- scream-tracker-2-demozoo.png: https://media.demozoo.org/screens/o/db/a1/8276.82921.png (Scream Tracker 2.2 order list screen, Demozoo production 133068)
- multitracker-demozoo.png: https://media.demozoo.org/screens/o/64/67/ac53.58924.png (MultiTracker Module Editor 1.01 beta main screen with pattern, Demozoo production 111816)
- farandole-composer-demozoo.png: https://media.demozoo.org/screens/o/fc/a1/92ef.393465.png (Farandole Composer 1.00 r12 main screen with pattern, Demozoo production 167265)
- polytracker-demozoo.png: https://media.demozoo.org/screens/o/03/a7/3202.393516.png (Polytracker 2.03 main screen with pattern, Demozoo production 335963)
- ultra-tracker-demozoo.png: https://media.demozoo.org/screens/o/10/35/2a3a.58926.png (Ultra Tracker 1.6 main screen, empty pattern, resized 533x400, Demozoo production 112101)
- imago-orpheus-demozoo.png: https://media.demozoo.org/screens/o/0e/a4/d0cf.393427.png (Imago Orpheus 1.00 main screen with pattern, Demozoo production 371485)
- digitrakker-pattern-demozoo.png: https://media.demozoo.org/screens/o/6a/e9/8496.58824.png (Digitrakker 3.2 pattern editor, Demozoo production 111703)
- digitrakker-demozoo.png: https://media.demozoo.org/screens/o/19/75/2bde.58818.png (Digitrakker 3.2 instrument editor, Demozoo production 111703)
- disorder-tracker-2-pattern-demozoo.png: https://media.demozoo.org/screens/o/74/1a/2850.71373.png (Disorder Tracker 2.0 alpha pattern editor, Demozoo production 124265)
- disorder-tracker-2-demozoo.png: https://media.demozoo.org/screens/o/d6/87/73d0.71371.png (Disorder Tracker 2.0 alpha song overview with dialog, Demozoo production 124265)
- fm-tracker-1-1-demozoo.png: https://media.demozoo.org/screens/o/a2/59/625f.394052.png (FM Tracker 1.1 by Davey W. Taylor main screen, Demozoo production 400337)
- digital-tracker-demozoo.png: https://media.demozoo.org/screens/o/0d/16/1066.88487.png (Digital Tracker 1.1 demo, Atari Falcon, main screen with pattern, Demozoo production 140162)
- jaytrax-demozoo.png: https://media.demozoo.org/screens/o/6a/75/da76.175176.png (Jaytrax 2.2 Windows main window with song grid, Demozoo production 196902)
- deflemask-site-1.webp: https://www.deflemask.com/img/screenshot-1-1024x556.webp (DefleMask vendor site, default dark skin, 1024x556 lossy; likely the same image as the card shot, scaled)
- deflemask-site-2.webp: https://www.deflemask.com/img/screenshot-2-1024x556.webp (DefleMask vendor site, teal skin, 1024x556 lossy)
- madtracker-2-site-pattern.gif: https://www.madtracker.org/img/ss_pattern1.gif (MadTracker 2 pattern editor on Windows XP, 910x736 lossless, vendor site)
- pouet-17648.gif: https://content.pouet.net/files/screenshots/00017/00017648.gif (MadTracker 2.5.0 RC6, 340x300 scaled, Pouet production 17648)
- pouet-50034.png: https://content.pouet.net/files/screenshots/00050/00050034.png (TCB Tracker v2.0s, Atari ST, 320x200 native low resolution, Pouet production 50034)
- pouet-95981.png: https://content.pouet.net/files/screenshots/00095/00095981.png (Graoumf Tracker 2 v0.0017, 400x300 scaled, Pouet production 95981)

# Pass 4 rest (2026-12-07)

Results file: ../gaps-rest-3.json (18 of 22 non-Amiga editors as full palette entries, 10 platform shots, missing list).
Replaced platform files are kept in shots/replaced-2026-12-07/ under their old names.
Pouet screenshot URL form: https://content.pouet.net/files/screenshots/<id/1000, 5 digits>/<id, 8 digits>.<ext>

New editor shots:
- tfm-music-maker.png | TFM Music Maker | Windows main window, 300x300 scaled, empty pattern list | https://content.pouet.net/files/screenshots/00053/00053467.png (Pouet prod 53467)
- velvet-studio.png | Velvet Studio | DOS main screen, 400x300 scaled (converted from gif) | https://content.pouet.net/files/screenshots/00064/00064890.gif (Pouet prod 64890)
- sawteeth.png | Sawteeth 1.2 | BeOS window, 400x300 | https://content.pouet.net/files/screenshots/00055/00055595.png (Pouet prod 55595)

Platform shots replaced with music tools:
- platform-zx-spectrum.png | Vortex Tracker II | https://content.pouet.net/files/screenshots/00054/00054352.png (Pouet prod 54352)
- platform-atari-2600.png | TIATracker | https://content.pouet.net/files/screenshots/00067/00067648.jpg (Pouet prod 67648, converted to png)
- platform-vic-20.png | VIC-TRACKER (native) | https://content.pouet.net/files/screenshots/00013/00013619.png (Pouet prod 13619)
- platform-atari-8-bit.png | ProTracker 1.51 for Atari XL/XE (native) | https://content.pouet.net/files/screenshots/00052/00052207.png (Pouet prod 52207)
- platform-atari-st.jpg | maxYMiser (native) | https://content.pouet.net/files/screenshots/00018/00018831.gif (Pouet prod 18831, converted to jpg)
- platform-sega-mark-iii.png | YM2413 FM Tool (native FM sound editor) | https://content.pouet.net/files/screenshots/00065/00065472.png (Pouet prod 65472)
- platform-game-boy-advance.png | Ditty Editor (native) | https://content.pouet.net/files/screenshots/00031/00031794.jpg (Pouet prod 31794, converted to png)
- platform-commodore-64.png | SID-Wizard 1.7 | copy of sid-wizard.png (source above)
- platform-mega-drive.png | DefleMask pattern view | copy of deflemask.png scaled to 864x468; system shown in the shot not verified as Genesis
- platform-game-boy.jpg | same LSDj photo | scaled from 2.1 MB to 1000x667, 111 KB

Kept (no music tool screen found): PC Engine, Neo Geo, X68000, PC-98, Sharp X1, Super Famicom, Lynx, WonderSwan, Virtual Boy, Pokemon Mini, PV-1000, Commodore PET. Pouet has no demotool entries for these.
Not found again: Digital Symphony, AXS, T0AST, EasyTrax (Pouet API search empty; web search: computinghistory.org.uk 20626 / 72335 text only; no DOS tracker named AXS found).
Unused Pouet candidates: Beep Tracker 53490, Global Tracker 2.0b 66259, Fast Tracker 1.07 (ZX) 75563, Carillon Editor 17337, Music Box 15129, P5 Gameboy Tracker 51785, VIC-Tracker 2.0 13755, maxYMiser 85078, Protracker ST 50030, Neotracker (NeoGeo Pocket) 50902, CHIPNSFX 70004, ACE Tracker 2 (Falcon) 63703.

# Pass 4 Amiga (2026-12-07)

Results in gaps-amiga-3.json (9 of 31 found). Source that worked: Pouet API (https://api.pouet.net/v1/prod/?id=N, key prod.screenshot; rate limit after about 20 quick calls) and one Aminet manual PDF.

- shots/soundtracker-pro-ii.png | SoundTracker Pro II | sampled by script, confidence low | https://www.pouet.net/prod.php?which=34746 (image https://content.pouet.net/files/screenshots/00034/00034746.png)
- shots/icetracker.png | IceTracker | sampled by script, confidence low | https://www.pouet.net/prod.php?which=34748 (image https://content.pouet.net/files/screenshots/00034/00034748.png)
- shots/digibooster.png | DigiBooster | sampled by script, confidence medium | https://www.pouet.net/prod.php?which=52297 (image https://content.pouet.net/files/screenshots/00052/00052297.png)
- shots/soundmon.png | SoundMon | sampled by script, confidence low | https://www.pouet.net/prod.php?which=34732 (image https://content.pouet.net/files/screenshots/00034/00034732.png)
- shots/art-of-noise.png | Art of Noise | sampled by script, confidence low | https://www.pouet.net/prod.php?which=34753 (image https://content.pouet.net/files/screenshots/00034/00034753.png)
- shots/pretracker.png | PreTracker | sampled by script, confidence low | https://www.pouet.net/prod.php?which=80999 (image https://content.pouet.net/files/screenshots/00080/00080999.png)
- shots/stonetracker.png | StoneTracker | sampled by script, confidence low | https://www.pouet.net/prod.php?which=34733 (image https://content.pouet.net/files/screenshots/00034/00034733.png)
- shots/medley-sound.png | Medley Sound | sampled by script, confidence low | https://www.pouet.net/prod.php?which=34763 (image https://content.pouet.net/files/screenshots/00034/00034763.png)
- shots/music-maker-dire-cracks.png | Music Maker (Dire Cracks) | sampled by script, confidence low | https://ftp.fau.de/aminet/mus/edit/MMV8_V2_Anleitung.pdf (image https://ftp.fau.de/aminet/mus/edit/MMV8_V2_Anleitung.pdf)

Not used: PreTracker 1.5 shot https://content.pouet.net/files/screenshots/00091/00091409.gif (Pouet prod 91409). Music Maker track editor figure, manual page 21 of the same PDF.

Not found (22): SidMon, Digital Sound Studio, Game Music Creator, Face the Music, Sound Control, Actionamics Sound Tool, Sound Master, Time Tracker, Fashion Tracker, Leggless Music Editor, EMS (Editeur Musical Sequentiel), Tronic, Synth Pack, Professional Sound Artists, SunTronic, Beathoven Synthesizer, Dynamic Synthesizer, SynthDream, GlueMon, Speedy System, Sound Player, MCMD.
Tried for all 22: Pouet API search by name and by broad terms (sound, music, tracker, editor, synthesizer, composer, studio, sid, creator, maker).
Tried in addition for SidMon, Game Music Creator, Face the Music, Digital Sound Studio: WebSearch screenshot and YouTube queries (no image URL), Demozoo API (403), Aminet pages (no preview image), gvp-m.com DSS page (no images), discmaster.textfiles.com (text docs only).
Dead: exotica.org.uk (browser check blocks fetches), Wayback CDX for exotica images (error page), happy-bose-fbab40.netlify.com/nostalgia (404).
Untried leads: widerscreen.fi trackers article; cdm.link soft synths of the Amiga; archive.org Amiga Format / Amiga Computing 1989 scans (Game Music Creator); muzines.co.uk (Digital Sound Studio).

oktalyzer.gif (2026-12-08): https://robotplanet.dk/amiga/oktalyzer/main_page.gif, Oktalyzer 1.57 emulator capture, 704x554 indexed GIF, 6 colours. Replaces the YouTube frame oktalyzer.jpg as the card shot (jpg kept).

Owner FS-UAE captures (2026-12-08), sRGB-converted copies of ../amiga-hardcore/shots/: tfmx-editor-owner.png (TFMX-pattern.png, TFMX-Editor V1.5), music-assembler-owner.png (MusicAssembler-main.png), multimedia-sound-owner.png (MultiMediaSound-main.png, V1.18), icetracker-owner.png (IceTracker-main.png, v1.1), soundmon-owner.png (SoundMon-main.png, V2.2), art-of-noise-owner.png (ArtOfNoise-pattern.png, V1.9), music-maker-owner.png (MusicMaker-main.png, V8), audio-sculpture.png (AudioSculpture-main-macro.png), synthesis.png (Synthesis-main-data.png), delta-music-ii.png (DeltaMusicII-block.png, 2.2), face-the-music.png (FaceTheMusic-main-editor.png). macOS window captures about 1300x1050, not pixel-exact 640x512; the last four replace the earlier rig captures of the same name. Old web-sourced shots are kept.

Owner captures (2026-12-08, second batch), raw copies of ../amiga-hardcore/shots/: pretracker-owner.png (pretracker-main-pattern.png, PreTracker v1.0 PC tool on Windows, main screen with sequence and pattern editor; inbox "CleanShot 2026-12-08 at 22.18.36.png"), pretracker-instrument-editor-owner.png (pretracker-instrument-editor.png, PreTracker instrument editor, version 1.0, old release with a similar layout; inbox "CleanShot 2026-12-08 at 22.20.58.png"), future-composer-14-main.png (future-composer-14-main-screen.png, Future Composer V1.4 in FS-UAE; pattern editor and modulation sequence editor captures stay in ../amiga-hardcore/shots/ as future-composer-14-pattern-editor.png and future-composer-14-modulation-sequence-editor.png). Sampled by ImageMagick histogram on raw pixel values; the FC captures give clean 12-bit Amiga colours without profile conversion. pretracker-owner.png replaces the Pouet thumbnail pretracker.png as the card shot; future-composer-14-main.png replaces futurecomposer13.png (both old files kept).

Owner capture (2026-12-08, third batch), raw copy of ../amiga-hardcore/shots/: soundtracker-pro-ii-owner.png (soundtracker-pro-ii-main.png, Soundtracker Pro II V2.4, July 1996, main screen with empty pattern, FS-UAE window drawn scaled with smoothing; inbox "CleanShot 2026-12-08 at 22.22.17.png"). Replaces the Pouet sample soundtracker-pro-ii.png as the measured source.

Owner captures (2026-12-08, fourth batch), StoneTracker 1.26 in FS-UAE, copies in ../amiga-hardcore/shots/: stonetracker-main-empty.png (main screen, empty 8-track pattern; inbox "CleanShot 2026-12-08 at 22.35.49.png"), stonetracker-main-right-edge.png (right edge of the same screen: scope, channel meters, scroll bar; inbox "CleanShot 2026-12-08 at 22.36.13.png"), stonetracker-song-position-editor.png (demo song "StoneMania", disk menu and position editor open; inbox "CleanShot 2026-12-08 at 22.38.13.png"). stonetracker-owner.png here is a raw copy of stonetracker-song-position-editor.png. StoneTracker is sample based: the Samples panel on the main screen is the instrument view. Replaces the Pouet thumbnail stonetracker.png as the measured source.

Owner captures (2026-12-08, fifth batch), Sound Factory instrument editor in FS-UAE (version not shown; window title "Projectname: untitled"), copies in ../amiga-hardcore/shots/: sound-factory-instrument-editor-default.png (default state, square wave; inbox "CleanShot 2026-12-08 at 22.44.12.png"), sound-factory-instrument-editor-sample-loaded.png (sample "Chris_BassDrum" loaded; inbox "CleanShot 2026-12-08 at 22.44.54.png"). sound-factory-owner.png here is a raw copy of sound-factory-instrument-editor-sample-loaded.png. Neither capture shows a pattern or song view. Replaces the agent capture sound-factory.png as the measured source.

## Owner inbox pass (2026-12-09)

Checked 62 inbox captures (2026-12-05 to 2026-12-09) against the existing cards. Added: shots/aegis-sonix-owner.png (CleanShot 2026-12-09 at 11.33.20.png, title bar "Aegis SONIX V2.0 - Unnamed"), attached to the Aegis Sonix card. Skipped: Audio Sculpture, Synthesis and Delta Music 2.2 captures (cards already hold owner shots of the same screens; one shot per card), repeat shots of editors that already have an owner shot, DEViLBOX app shots, overview montages of neighbouring files. Warning: the Aegis Sonix card palette was sampled from 22.44.12 / 22.44.54, which show the Sound Factory editor; it needs re-measuring from aegis-sonix-owner.png.

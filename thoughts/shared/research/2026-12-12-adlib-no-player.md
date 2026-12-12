---
date: 2026-12-12
topic: AdLib formats with no player (ADLIB-NO-PLAYER)
status: research done; no vendored player exists for any of the 8 formats
---

# AdLib formats with no player

Songs under `public/data/songs/ad-lib/`. AdPlug 2.4 (our WASM) and AdPlug master refuse all of them
(commit 0f567c415b). Checked 2026-12-12: AdPlug master `src/` and the mywave82/adplug fork have the same
player list (no new loaders); Open Cubic Player (mywave82/opencubicplayer, the widest open-source
AdLib player) lists every one of these Modland folders as unsupported in
`filesel/modland.com/modland-com-dir.c` (commented out of `known_adlib_directories`).

| Ext | Songs | Modland folder | Header (measured) | Origin | Open-source player | Licence |
|-----|------:|----------------|-------------------|--------|--------------------|---------|
| .edl | 179 | EdLib Packed | `00 06 FE FD xx xx 00 00 A0 00 00 DB 03 08 E0 7F ...`; bytes 8.. identical across files = compressed stream (shared default instrument/sample block) | EdLib editor work file, Jens-Christian Huus (JCH/Vibrants), EdLib 1.05a. OCP: "EdLib Packed, includes PCM audio" | none. Only the DOS editor (EdLib 1.05a, binary) reads it; its export target is .d00 (which we play). No name overlap with our .d00 corpus | - |
| .d01 + .s01 | 3 + 3 | EdLib D01 | `JCH 26 02 66`, type 0x80, version 1, speed 0x32, subsongs 1, soundcard 1; .s01 = `JCH 26 02 66` type 0x01 sample block (20-54 KB PCM) | JCH EdLib with Sound Blaster digital samples (OCP: "includes PCM audio") | none. AdPlug d00.cpp rejects: type != 0, soundcard != 0, and the v0/v1 path needs `.d00` | - |
| .dtl | 15 | Drum Traker | `"DTL\0"` + 20-byte title + instrument names (`DRUMUHHH`, `SNARE`) | Drum Traker (DOS), all Larry Tipton | none found | - |
| .fmf | 11 | Pixel Painters FMF | headerless: word count, then 16-byte OPL instrument records | Pixel Painters game music (Electranoid, Laser Light), SB versions | none found | - |
| .ftf | 8 | Pixel Painters FTF | 2 bytes + 8 offset words, then 16-byte instrument records | Pixel Painters (Xatax) | none found | - |
| .sig | 4 | Sound Images Generation 2 | 2x LE word (size), event stream `FF 00 ... 91 00 ...` | Tony Williams' Sound Images driver (Codemasters Dizzy: Allister Brimble, Lyndon Sharp) | none. Same family as .lem | - |
| .lem | 3 | Sound Interface System | `1C 52` + offset table | Lemmings PC music (Sound Images driver, Tony Williams); Xmas Lemmings, Frank Klepacki | none. Lemmings Forums (msg 17146, 2006): AdPlug support planned, never landed; only RDOSPLAY (DOS, sources lost) plays them; ccexplore `ldecomp` only unpacks adlib.dat | - |
| .vib | 1 | Vibrants | `01 00 03 07 00 63 ...` | Vibrants (JO) in-house player | none found | - |

Total: 227 songs (179 + 6 + 15 + 11 + 8 + 4 + 3 + 1).

## What this means for step 2

The rule set (playback = vendored source in WASM, no TypeScript player, UADE last resort and Amiga-only)
leaves no in-rule path: there is no source to vendor for any format. The remaining routes are all
owner decisions:

1. **Write our own C++ player from the DOS driver** (EdLib PLAYER.BIN is x86 asm, 4.5 KB, v04.01, and
   the .edl depacker is in the editor binary). Reverse-engineering project per format; .edl alone
   needs the depacker plus the D01-style sample path. Largest payoff (179 songs), largest cost.
2. **Run the original x86 driver under an x86 emulator in WASM** (UADE-equivalent for DOS). No such
   engine exists in the repo; new infrastructure.
3. **Drop the 8 extensions from the AdLib extension list** so they stop appearing as playable, keep
   the files.

Sources: modland format doc `Edlib Tracker (.edl, .d00, .d01).txt` (D00 header only, no .edl layout);
github.com/mywave82/opencubicplayer `filesel/modland.com/modland-com-dir.c`;
lemmingsforums.net/index.php?msg=17146.

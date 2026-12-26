#!/usr/bin/env python3.11
"""Write "Awake", the showcase song of the Amiga softsynth (public/data/songs/amiga-hybrid/awake.hyb).

  python3.11 tools/amiga-hybrid-showcase-song.py [OUT.hyb]

G minor, 138 BPM (6 ticks a row, 518 samples a tick at 28604 Hz), 108 bars = 27 patterns of 64 rows = 187.8 s, then it
goes on at bar 4 (the filter sweep of the intro plays once). Twelve tracks: acid, kick, snare, hats, sub bass, three
choir voices (vowel filter), three voices of the frozen seven-saw pad, one morphing wavetable voice.
The cell text, the drum patches and the writer are those of tools/amiga-hybrid-demo-song.py and tools/amiga-hybrid-disk.py.
The same input gives the same bytes.

Bars: 0 sweep, 4 acid alone, 14 choir, 22 drums, 32 break (wavetable alone), 36 main (frozen pad), 52 second idea
(choir melody, the acid answers), 60 breakdown, 68 return, 84 peak (choir chords, no pad), 92 pad and choir line, 100 way out.
"""
import importlib.util, os, struct, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("hybrid_demo_song", os.path.join(ROOT, "tools/amiga-hybrid-demo-song.py"))
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)
disk, patch, hold, Q = demo.disk, demo.patch, demo.hold, demo.QUIET

OUT = os.path.join(ROOT, "public/data/songs/amiga-hybrid/awake.hyb")
SPEED, TEMPO, BAR, ROWS, BARS, RESTART_BAR = 6, 518, 16, 64, 108, 4
OFF_LATE = "- " * 14 + "= -"  # a bar that ends the held note
# A choir or pad voice sounds 1.7 s after its note ends and costs its full share until then. Before a part that is full
# already, the last chord is cut to half a bar, so the tail is over when the part starts (the 60 percent limit).
early = lambda note: [note + " - - - - - - - = - - - - - - -", Q]

# ---- patches ----
# The acid voice the owner passed (version 3), bytes as in Ladder Weather; only the volume is this song's.
# Grit and room as the owner accepted on 2026-12-25 ("Yes, use it"): volume 25 because Grit 170 is about 16 dB louder.
# Mix round 1 (owner 2026-12-25: "the echo tales are almost as loud as the original 303", "the drums drown in the songs", "the frozen
# chords ... take over too much"): a send byte is the level of the first echo (byte / 256 of the dry line), so the acid sends 20 to the
# delay (22 dB under the line, was 40 = 16 dB) and 30 to the reverb; delay feedback a quarter (12 dB a repeat, was 8.6). Drums forward
# by lowering the rest: acid 25 to 21, choir 32 to 25, frozen pad 27 to 18 (3.5 dB), and kick 39 to 46, snare 45 to 62, hats 44 to 54;
# the kick ducks bass, choir, pad and wavetable deeper (110 to 150).
# 2026-12-26: Grit holds the loudness now and Drive no longer feeds it hotter. Grit 227 at volume 224 is the same line at the same
# level as Grit 170 at volume 21 was (rms and accents over the body equal within 0.1 dB, measured).
ACID_PATCH = {**demo.ACID_PATCH, 0: 224, 4: 20, 6: 30, 13: 128, 14: 240, 15: 190, 16: 70, 17: 250, 19: 200, 21: 1, 22: 227}
# The intro: the same voice with the filter shut and no envelope; the cells open it (SWEEP below).
SWEEP_PATCH = {**ACID_PATCH, 4: 20, 8: 24, 11: 60, 13: 0, 14: 215, 15: 0, 17: 0}
# Choir pad "vowels moving" (thoughts/spot/softsynth-vowel/fast/sounds.py): five saws, vowel filter full, the vowel
# moved by the cells and by each voice's own slow oscillator. Pan and oscillator rate per voice as there.
CHOIR = {0: 25, 6: 90, 8: 105, 9: 100, 10: 230, 11: 120, 12: 0, 13: 0, 14: 128, 26: 255, 28: 128, 37: 5, 38: 16, 39: 210, 44: 0, 45: 255, 47: 30}
CHOIRS = [{**CHOIR, 1: pan, 30: rate} for pan, rate in ((118, 40), (92, 46), (164, 52))]
# "Pad 1 seven saws with filter", frozen (thoughts/spot/softsynth-freeze/tests/sounds.py). Each voice has its own pan
# and freezes only the notes its track plays: (lowest, highest).
PAD = {0: 18, 6: 60, 8: 110, 10: 255, 11: 130, 12: 2, 13: 0, 14: 128, 21: 140, 22: 70, 23: 50, 24: 140, 25: 170, 26: 120, 37: 7, 38: 70, 39: 220}
PADS = [{**PAD, 1: pan} for pan in (90, 128, 166)]
FREEZE_TENTHS, FREEZE_NOTES = 40, ((42, 44), (46, 49), (49, 52))  # a chord lasts 3.5 s; the rendering loops after 4 s
# "Pad 2 morphing wavetable with filter" of the same file, on the first wavetable of disk.wavetables (saw to square).
MORPH = {0: 55, 1: 128, 4: 60, 6: 120, 8: 60, 10: 255, 11: 130, 12: 3, 13: 5, 14: 128, 15: 0, 17: 14, 18: 190, 21: 170, 22: 50, 26: 255, 30: 70, 41: 20, 43: 120}
# Drums (owner 2026-12-26 on the synthesised ones: "like someone hitting a plastic bucket", "make them sound like this:
# public/data/songs/devilbox/303-dirty/Tidal Lathe (Dirty).dbx"): the TR-909 of that song through its drum character lofiHouse,
# rendered by tools/amiga-hybrid-303-drum-kit.ts into tools/amiga-hybrid-drum-kits/lofiHouse-tr909-g (kick tuned to G, 49 Hz) and held
# here as sample instruments. Bytes: 10, 11 hold the level, 12 interpolation, 13 base note C-4. Levels by the measured lanes.
HIT = {1: 128, 10: 255, 11: 255, 12: 1, 13: 49}
KICK = {**HIT, 0: 65}
SNARE = {**HIT, 0: 50, 1: 140, 6: 40}
HAT = {**HIT, 0: 33, 1: 165}
OPEN_HAT = dict(HAT)
KIT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "amiga-hybrid-drum-kits", "lofiHouse-tr909-g")
SAMPLES = {number: open(os.path.join(KIT, name + ".s8"), "rb").read() for number, name in ((2, "kick"), (3, "snare"), (4, "closed-hat"), (5, "open-hat"))}  # instrument number: hit
BASS = {**demo.BASS, 0: 13}
SWEEP = 14  # instrument numbers: 1 acid, 2 to 5 drums, 6 bass, 7 to 9 choir, 10 to 12 frozen pad, 13 wavetable, 14 sweep
INSTRUMENTS = [(2, ACID_PATCH), *((1, p) for p in (KICK, SNARE, HAT, OPEN_HAT, BASS, *CHOIRS, *PADS, MORPH)), (2, SWEEP_PATCH)]
PANS = (128, 128, 140, 165, 128, 118, 92, 164, 90, 128, 166, 128)
DEFAULT_INSTRUMENT = (None, None, None, None, 6, None, None, None, 10, 11, 12, None)
# Delay 1: three rows left, four right (units of 128 samples). Reverb with a short pre-delay. The kick (track 2) ducks
# bass, choir, pad and wavetable; acid, snare and hats stay (byte 29). Compressor: the start setting of new songs,
# Threshold 120, Ratio 224, Attack 32, Release 56, Makeup 64.
EFFECTS = patch({0: 73, 1: 97, 2: 64, 8: 175, 9: 165, 10: 90, 16: 255, 17: 150, 18: 2, 19: 45, 27: 150, 29: 0x0D,
                 20: 120, 21: 224, 22: 32, 23: 56, 24: 64, 26: 20})[:32]
SWITCHES = 0x15  # delay 1, reverb, soft limit

# ---- harmony: every chord lasts two bars ----
PROG_A, PROG_B = ("Gm", "Eb", "Bb", "F"), ("Cm", "Gm", "Eb", "D")
# acid: R root, T third, V fifth, O octave, P and Q third and fifth above it, L the note below the root, N a passing note
ACID_NOTES = {"Gm": "G-2 A#2 D-3 G-3 A#3 D-4 F-2 C-3", "Eb": "D#2 G-2 A#2 D#3 G-3 A#3 D-2 A-2", "Bb": "A#2 D-3 F-3 A#3 D-4 F-4 A-2 D#3",
              "F": "F-2 A-2 C-3 F-3 A-3 C-4 D#2 A#2", "Cm": "C-2 D#2 G-2 C-3 D#3 G-3 A#1 F-2", "D": "D-2 F#2 A-2 D-3 F#3 A-3 C-2 G-2"}
BASS_ROOT = {"Gm": "G-1", "Eb": "D#2", "Bb": "A#1", "F": "F-2", "Cm": "C-2", "D": "D-2"}
CHOIR_NOTES = {"Gm": "A#3 D-4 G-4", "Eb": "A#3 D#4 G-4", "Bb": "A#3 D-4 F-4", "F": "A-3 C-4 F-4", "Cm": "C-4 D#4 G-4", "D": "A-3 D-4 F#4"}
PAD_NOTES = {"Gm": "G-3 A#3 D-4", "Eb": "G-3 A#3 D#4", "Bb": "F-3 A#3 D-4", "F": "F-3 A-3 C-4", "Cm": "G-3 C-4 D#4", "D": "F#3 A-3 D-4"}

# ---- the acid line: one bar a string, the letters are the notes of the bar's chord ----
SP = "R = - R = - O R~ | = - R = - T! R~ ="
SP2 = "R = - R = - O R~ | = - R = V! N~ T ="
A = "R! = R O~ = R T! = | R = L R~ = V! T~ R"
B = "R! = R O~ = R T! = | N = V! O~ V = T R~"
QA = "R! O R O! = R T~ R | O! Q~ P = R! R V O~"
QB = "R! O R O! = R T~ R | P! O~ V = N! T~ R L~"
X = "R! O R P! O~ R O Q! | P~ O = Q! P~ O V R~"
ANSWER = "= - - - - - - - | R! O~ R = V! T~ R ="
CREEP = "R! - - - O~ - - - | V~ - - - T~ - - ="


def acid_bar(chord, line):
    for letter, note in zip("RTVOPQLN", ACID_NOTES[chord].split()):
        line = line.replace(letter, note)
    return line


def over(prog, *lines):
    """Bars over a progression: lines[k] is the line of bar k, round again when the progression is longer."""
    return [acid_bar(prog[k // 2 % len(prog)], lines[k % len(lines)]) for k in range(2 * len(prog) * max(1, len(lines) // (2 * len(prog))))]


ACID = ["G-2" + " -" * 15, Q, Q, OFF_LATE]                                    # 0 the sweep
ACID += [acid_bar("Gm", l) for l in (SP, SP2, SP, SP2, A, B, A, B, A, B)]      # 4 alone
ACID += over(PROG_A, A, B)                                                     # 14 with the choir
ACID += over(PROG_A, A, B) + [acid_bar("D", QA), acid_bar("D", QB)]            # 22 drums
ACID += ["= " + "- " * 15, Q, Q, Q]                                            # 32 break
ACID += over(PROG_A, QA, QB) + over(PROG_A, QA, X)                             # 36 main
ACID += [l for c in PROG_B for l in (Q, acid_bar(c, ANSWER))]                  # 52 second idea: it answers the choir
ACID += [Q] * 4 + [acid_bar(c, CREEP) for c in ("Eb", "Eb", "D", "D")]         # 60 breakdown
ACID += over(PROG_A, QA, QB) + over(PROG_A, X, QB)                             # 68 return
ACID += over(PROG_A, X, QB) + over(PROG_A, QA, X)                              # 84 peak
ACID += [acid_bar("Gm", l) for l in (A, B, A, B, SP, SP2, SP, SP2)]            # 100 way out, into bar 4
# The knobs of the acid voice over the song, played as on a real 303 (owner 2026-12-25: "the 303 never sweeps the knobs during the
# songs", "to make the 303 shine more than cutoff needs to be swept"): patch byte -> (bar, value), see demo.knob_moves. Bar 4 is the
# restart bar, where the instrument number loads ACID_PATCH again, so every line starts there at the patch value. Measured on this
# patch (same line, dry): Cutoff 0 to 255 moves the level above 2 kHz by 15.5 dB, Envelope Modulation by 6.3 dB, Resonance 120 to
# 255 by 4.4 dB, Decay 20 to 255 by 4.2 dB. The moves before this round were 3.4 dB over the whole song.
bar = lambda n: n * BAR
END, AFTER = BARS - 1 / BAR, 1 / BAR  # the last row; one row after a bar line (a jump at the start of a part)
ACID_MOVES = {
    # Two long sweeps, one knob at a time (owner 2026-12-25: "i hear no long filter sweeps yet"): bars 4 to 18 and 68 to 84. Cutoff from
    # nearly closed to fully open in eight bars with Resonance 240, then Envelope Modulation and Decay open, then the scream is held.
    # The voice now holds its level over the Cutoff knob (make-up gain in the core), so no hand on the volume.
    # Cutoff: closes after the intro, eight bars up into the choir with a turn at the end, up again into the drums, ten bars up into
    # the break, the main part from half shut to open in sixteen bars, each answer of the second idea brighter, the breakdown from
    # nearly shut, the return up into the peak, two quick dips in the peak, then closing down on the way out.
    13: [(4, 128), (4 + AFTER, 8), (12, 255), (18, 255), (18.5, 110), (21.5, 200), (21.75, 90), (22, 60), (30, 255), (31.5, 255), (31.75, 140), (32, 255),
         (33, 90), (36, 90), (43.5, 190), (43.75, 250), (44, 190), (51.5, 255), (51.75, 120), (52, 100), (60, 250), (61, 40), (64, 40), (68, 215),
         (68 + AFTER, 8), (76, 255), (84, 255), (87.5, 240), (87.75, 120), (88, 240), (91.5, 240), (91.75, 110), (92, 240),
         (100, 170), (106, 90), (END, 128)],
    # Resonance: high through both long sweeps, pushed at the top of every rise.
    14: [(4, 240), (18, 240), (20, 205), (22, 255), (22.5, 215), (28, 215), (32, 255), (36, 215), (48, 215), (52, 255), (52 + AFTER, 215),
         (60, 215), (64, 255), (68, 255), (68 + AFTER, 240), (84, 240), (84.5, 255), (92, 255), (100, 215), (END, 240)],
    # Envelope Modulation: nearly none while the Cutoff sweeps, then opened; all of it in the break-ins and the peak.
    15: [(4, 190), (4 + AFTER, 50), (12, 50), (14, 255), (18, 255), (22, 150), (28, 255), (32, 255), (36, 170), (44, 170), (52, 255), (52 + AFTER, 150),
         (60, 150), (64, 110), (68, 230), (68 + AFTER, 50), (76, 50), (80, 255), (92, 255), (100, 190), (END, 190)],
    # Decay: short while the Cutoff sweeps, opened with the envelope; short under the drums, long in the answers and the breakdown.
    16: [(4, 70), (12, 70), (14, 200), (18, 200), (22, 50), (32, 110), (36, 70), (48, 70), (52, 170), (60, 110), (64, 220), (68, 220), (68 + AFTER, 70),
         (76, 70), (80, 200), (92, 200), (100, 70), (END, 70)],
    # Accent: softer where the line is alone and on the way out.
    17: [(4, 250), (7, 150), (22, 250), (52, 250), (52 + AFTER, 200), (60, 200), (68, 250), (100, 250), (106, 150), (END, 250)],
    # Drive (before the filter) backs off in the breakdown; Grit (after it) is pushed in the peak.
    19: [(60, 200), (64, 120), (68, 200)],
    22: [(84, 227), (88, 255), (92, 255), (96, 227)],
}

# ---- drums, in the letters of the demo song; the hits play at their base note ----
demo.DRUM.update({"k": "C-4/2", "s": "C-4/3", "g": "C-4/3v22", "c": "C-4/4v18", "C": "C-4/4v30", "o": "C-4/5v44"})
NONE, K, KV, KW, S, SV, SW, H, HV, HW = demo.NONE, demo.K, demo.KV, demo.KW, demo.S, demo.SV, demo.SW, demo.H, demo.HV, demo.HW
H_OFF, H_BEAT = "..o...o...o...o.", "C...C...C...C..."
cycle = lambda n, *eight: [eight[k % 8] for k in range(n)]
kicks = lambda n: cycle(n, K, K, K, KV, K, K, K, KW)
snares = lambda n: cycle(n, S, S, S, SV, S, S, S, SW)
hats = lambda n: cycle(n, H, H, H, HV, H, H, H, HW)
KICKS = demo.drums(*[NONE] * 22, *kicks(9), "k...k...k.k.k.kk", *[NONE] * 4, *kicks(24), *[NONE] * 8, *kicks(32), *kicks(4), *[NONE] * 4)
SNARES = demo.drums(*[NONE] * 26, S, S, S, SV, S, SW, *[NONE] * 4, *snares(16), *[NONE] * 4, S, S, S, SV, *[NONE] * 6, "s...s...s.s.s.s.")
SNARES += [" ".join(demo.ROLL).replace("A-3", "C-4")] + demo.drums(*snares(32), S, S, S, SV, *[NONE] * 4)
HATS = demo.drums(*[NONE] * 22, *[H_OFF] * 4, *hats(6), *[NONE] * 4, *hats(16), *[H_OFF] * 8, *[NONE] * 4, *[H_BEAT] * 4, *hats(32), *[H_OFF] * 4, *[NONE] * 4)

# ---- sub bass: the root off the beat, clear of the kick; the last note of a chord goes up an octave ----
up = lambda note: note[:2] + str(int(note[2]) + 1)
bass = lambda *chords: [demo.bass(BASS_ROOT[c], up(BASS_ROOT[c]) if k else None) for c in chords for k in (0, 1)]
BASSES = [Q] * 26 + bass("Bb", "F", "D") + [demo.OFF] + [Q] * 3 + bass(*PROG_A * 2, *PROG_B) + [demo.OFF] + [Q] * 7 + bass(*PROG_A * 4, "Gm", "Gm") + [demo.OFF] + [Q] * 3

# ---- choir: a chord slides into the next one (command 03, half a semitone a tick), so the voices never start again inside a part ----
def voices(table, chords, number=None, first="", slide="20", cut=False):
    """One track of two-bar chords: voice `number` of the chord table, or the given notes. The first note starts, the others
    slide: step 20 is 3 semitones in the row of the command, 40 is 6 (the command works in its own row only)."""
    notes = [table[c].split()[number] if number is not None else c for c in chords]
    notes = [n + (first if not k else ":0300" + slide) for k, n in enumerate(notes)]
    bars = [b for n in notes for b in (hold(n), Q)]
    return bars[:-2] + early(notes[-1]) if cut else bars[:-1] + [OFF_LATE]


LINE = ["G-4", "A#4", "F-4", "A-4"]  # the long line over Gm, Eb, Bb, F
MELODY = [  # second idea, over Cm, Gm, Eb, D: one voice, every note slides from the one before
    "G-4 - - - - - D#4:030030 - | C-4:030030 - - - D#4:030030 - - -", "G-4:030030 - - - - - - - | - - - - F-4:030030 - D#4:030030 -",
    "D-4:030030 - - - - - A#3:030030 - | G-3:030030 - - - A#3:030030 - - -", "D-4:030030 - - - - - - - | - - - - - - - -",
    "D#4:030030 - - - - - G-4:030030 - | A#4:030030 - - - G-4:030030 - - -", "D#4:030030 - - - - - - - | - - - - D-4:030030 - C-4:030030 -",
    "D-4:030030 - - - - - F#4:030030 - | A-4:030030 - - - F#4:030030 - - -", "D-4:030030 - - - - - - - | - - - - - - = -"]


def choir(v):
    inst = "/%d" % (7 + v)
    t = [Q] * 14 + voices(CHOIR_NOTES, PROG_A * 2 + ("D",), v, inst)                       # 14 enters, 22 under the drums
    t += [Q] * 4 + [Q] * 8                                                                 # 32 break, 36 main
    t += voices(None, LINE, slide="40") if v == 2 else [Q] * 8                                         # 44 the long line
    t += MELODY if v == 2 else [Q] * 8                                                     # 52 second idea
    t += voices(CHOIR_NOTES, PROG_B, v, cut=True)                                                 # 60 breakdown
    t += [Q] * 8 + (voices(CHOIR_NOTES, PROG_A, v) if v else [Q] * 8)                      # 68 return, 76 two voices
    t += voices(CHOIR_NOTES, PROG_A, v, cut=v < 2)                                                 # 84 peak
    t += voices(None, LINE, slide="40") if v == 2 else [Q] * 8                                         # 92 the long line
    return t + ([hold(CHOIR_NOTES["Gm"].split()[v]), Q, OFF_LATE] if v else [Q] * 3) + [Q] * 5                 # 100 way out


def vowel(rows):
    """The vowel of a choir track, A to U and back in 20 seconds as in the approved sound: set (command 10, byte 44) in every free cell from its first note on."""
    started = False
    for row, cell in enumerate(rows):
        started = started or 0 < cell[0] < 97
        if started and not cell[3]:
            cell[3:6] = 0x10, 44, round(255 * (1 - abs(1 - row / 92 % 2)))


# ---- frozen pad: three voices, a new chord every two bars ----
def pad(v):
    chords = lambda prog, only=True: [b for c in prog for b in (hold(PAD_NOTES[c].split()[v]), Q)] if only else [Q] * (2 * len(prog))
    t = [Q] * 36 + chords(PROG_A * 2 + PROG_B)[:-1] + [OFF_LATE]                           # 36 main, 52 second idea
    t += chords(PROG_B, v == 0)[:-1] + [OFF_LATE if v == 0 else Q]                         # 60 breakdown: the low voice
    t += chords(PROG_A * 2)[:-2] + early(PAD_NOTES["F"].split()[v])                        # 68 return
    t += [Q] * 8                                                                           # 84 peak: the choir has it
    return t + chords(PROG_A) + chords(("Gm",)) + [OFF_LATE] + [Q] * 5                     # 92, 100 way out


# ---- the morphing wavetable: alone in the break, again at the start of the breakdown ----
MORPHS = [Q] * 32 + [hold("G-3/13"), hold("A#3:030020"), hold("D-4:030040"), "A-3:030040 - - - - - - - - - - - = - - -"]
MORPHS += [Q] * 24 + [hold("D-4"), hold("C-4:030020"), hold("A#3:030020"), "A-3:030020 - - - - - - - - - - - = - - -"] + [Q] * 44

TRACKS = [ACID, KICKS, SNARES, HATS, BASSES, choir(0), choir(1), choir(2), pad(0), pad(1), pad(2), MORPHS]


def song():
    for t, bars in enumerate(TRACKS):
        assert len(bars) == BARS, (t, len(bars))
    # the demo song's cell reader and patch mover read these from their module
    demo.ROWS, demo.RESTART_ROW, demo.DEFAULT_INSTRUMENT = BARS * BAR // 12, bar(RESTART_BAR), DEFAULT_INSTRUMENT
    tracks = [demo.cells(t, bars) for t, bars in enumerate(TRACKS)]
    # the sweep: its own instrument, and the cutoff up by one on every tick of two rows in three: 0 to 252 in four bars
    tracks[0][0][1] = SWEEP
    for row in range(1, bar(RESTART_BAR) - 1):
        if row % 3 and not tracks[0][row][0]:
            tracks[0][row][3:6] = 0x11, 13, 1
    behind = demo.knob_moves(tracks[0], {1: ACID_PATCH, SWEEP: SWEEP_PATCH}, ACID_MOVES)
    assert behind < 8, "a knob of the acid voice is behind its line for %d rows: too few free cells" % behind
    for t in (5, 6, 7):
        vowel(tracks[t])
    for t in (0, 4, 5, 6, 7, 8, 9, 10, 11):
        assert not demo.held(tracks[t])[1], "track %d holds a note into the loop" % t
    patterns = [(ROWS, [[bytes(c) for c in track[p * ROWS:(p + 1) * ROWS]] for track in tracks]) for p in range(BARS * BAR // ROWS)]
    data = bytearray(disk.song_file(PANS, range(len(patterns)), bar(RESTART_BAR) // ROWS, patterns, [(0 if n in SAMPLES else kind, patch(values), SAMPLES.get(n, b""), 0) for n, (kind, values) in enumerate(INSTRUMENTS, 1)],
                                    EFFECTS, SWITCHES, SPEED, TEMPO))
    table = struct.unpack_from(">I", data, 0x2C)[0]
    for number in SAMPLES:  # a hit plays at its own rate on the base note
        struct.pack_into(">H", data, table + (number - 1) * 24 + 2, 28604)
    for i, (low, high) in enumerate(FREEZE_NOTES):  # instruments 10 to 12 are frozen: kind 3, length, note range (entry bytes 0, 2, 8, 9)
        entry = table + (9 + i) * 24
        assert data[entry] == 1
        data[entry], data[entry + 2], data[entry + 8], data[entry + 9] = 3, FREEZE_TENTHS, low, high
    struct.pack_into(">I", data, 0x3C, len(data))
    data += disk.wavetables(len(data))
    struct.pack_into(">I", data, 0x38, len(data))
    return bytes(data), tracks


if __name__ == "__main__":
    data, tracks = song()
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    with open(out, "wb") as f:
        f.write(data)
    print(out, len(data), "bytes; longest held note in rows per track:", [demo.held(t)[0] for t in tracks])

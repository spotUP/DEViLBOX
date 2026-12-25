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
ACID_PATCH = {**demo.ACID_PATCH, 0: 160}
# The intro: the same voice with the filter shut and no envelope; the cells open it (SWEEP below).
SWEEP_PATCH = {**ACID_PATCH, 4: 40, 8: 24, 11: 60, 13: 0, 14: 215, 15: 0, 17: 0}
# Choir pad "vowels moving" (thoughts/spot/softsynth-vowel/fast/sounds.py): five saws, vowel filter full, the vowel
# moved by the cells and by each voice's own slow oscillator. Pan and oscillator rate per voice as there.
CHOIR = {0: 32, 6: 90, 8: 105, 9: 100, 10: 230, 11: 120, 12: 0, 13: 0, 14: 128, 26: 255, 28: 128, 37: 5, 38: 16, 39: 210, 44: 0, 45: 255, 47: 30}
CHOIRS = [{**CHOIR, 1: pan, 30: rate} for pan, rate in ((118, 40), (92, 46), (164, 52))]
# "Pad 1 seven saws with filter", frozen (thoughts/spot/softsynth-freeze/tests/sounds.py). Each voice has its own pan
# and freezes only the notes its track plays: (lowest, highest).
PAD = {0: 27, 6: 60, 8: 110, 10: 255, 11: 130, 12: 2, 13: 0, 14: 128, 21: 140, 22: 70, 23: 50, 24: 140, 25: 170, 26: 120, 37: 7, 38: 70, 39: 220}
PADS = [{**PAD, 1: pan} for pan in (90, 128, 166)]
FREEZE_TENTHS, FREEZE_NOTES = 40, ((42, 44), (46, 49), (49, 52))  # a chord lasts 3.5 s; the rendering loops after 4 s
# "Pad 2 morphing wavetable with filter" of the same file, on the first wavetable of disk.wavetables (saw to square).
MORPH = {0: 55, 1: 128, 4: 60, 6: 120, 8: 60, 10: 255, 11: 130, 12: 3, 13: 5, 14: 128, 15: 0, 17: 14, 18: 190, 21: 170, 22: 50, 26: 255, 30: 70, 41: 20, 43: 120}
KICK = {**demo.KICK, 0: 39}
SNARE = {**demo.SNARE, 0: 45}
HAT = {**demo.HAT, 0: 44}
OPEN_HAT = {**demo.OPEN_HAT, 0: 44}
BASS = {**demo.BASS, 0: 13}
SWEEP = 14  # instrument numbers: 1 acid, 2 to 5 drums, 6 bass, 7 to 9 choir, 10 to 12 frozen pad, 13 wavetable, 14 sweep
INSTRUMENTS = [(2, ACID_PATCH), *((1, p) for p in (KICK, SNARE, HAT, OPEN_HAT, BASS, *CHOIRS, *PADS, MORPH)), (2, SWEEP_PATCH)]
PANS = (128, 128, 140, 165, 128, 118, 92, 164, 90, 128, 166, 128)
DEFAULT_INSTRUMENT = (None, None, None, None, 6, None, None, None, 10, 11, 12, None)
# Delay 1: three rows left, four right (units of 128 samples). Reverb with a short pre-delay. The kick (track 2) ducks
# bass, choir, pad and wavetable; acid, snare and hats stay (byte 29). Compressor: the start setting of new songs,
# Threshold 120, Ratio 224, Attack 32, Release 56, Makeup 64.
EFFECTS = patch({0: 73, 1: 97, 2: 95, 8: 175, 9: 165, 10: 90, 16: 255, 17: 150, 18: 2, 19: 45, 27: 110, 29: 0x0D,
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
# Moves of the acid patch: parameter byte -> (row, offset from ACID_PATCH). Flat until the restart row, back to 0 at the end.
bar = lambda n: n * BAR
ACID_MOVES = {
    13: [(0, 0), (bar(4), 0), (bar(14), 12), (bar(22), 6), (bar(32) - 1, 30), (bar(36), 30), (bar(52) - 1, 50), (bar(52), 20), (bar(60), 20),
         (bar(64), -40), (bar(68) - 1, 30), (bar(68), 35), (bar(84), 52), (bar(100), 58), (bar(108) - 1, 0)],
    14: [(0, 0), (bar(36), 0), (bar(44), 12), (bar(64), 12), (bar(68), 30), (bar(84), 14), (bar(100), 20), (bar(108) - 1, 0)],
    15: [(0, 0), (bar(22), 0), (bar(36), 20), (bar(60), 20), (bar(64), 0), (bar(68), 30), (bar(100), 40), (bar(108) - 1, 0)],
    16: [(0, 0), (bar(60), 0), (bar(64), 30), (bar(68) - 1, 30), (bar(68), 0), (bar(84), 8), (bar(108) - 1, 0)],
}

# ---- drums, in the letters of the demo song ----
NONE, K, KV, KW, S, SV, SW, H, HV, HW = demo.NONE, demo.K, demo.KV, demo.KW, demo.S, demo.SV, demo.SW, demo.H, demo.HV, demo.HW
H_OFF, H_BEAT = "..o...o...o...o.", "C...C...C...C..."
cycle = lambda n, *eight: [eight[k % 8] for k in range(n)]
kicks = lambda n: cycle(n, K, K, K, KV, K, K, K, KW)
snares = lambda n: cycle(n, S, S, S, SV, S, S, S, SW)
hats = lambda n: cycle(n, H, H, H, HV, H, H, H, HW)
KICKS = demo.drums(*[NONE] * 22, *kicks(9), "k...k...k.k.k.kk", *[NONE] * 4, *kicks(24), *[NONE] * 8, *kicks(32), *kicks(4), *[NONE] * 4)
SNARES = demo.drums(*[NONE] * 26, S, S, S, SV, S, SW, *[NONE] * 4, *snares(16), *[NONE] * 4, S, S, S, SV, *[NONE] * 6, "s...s...s.s.s.s.")
SNARES += [" ".join(demo.ROLL)] + demo.drums(*snares(32), S, S, S, SV, *[NONE] * 4)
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
    demo.ROWS, demo.RESTART_ROW, demo.DEFAULT_INSTRUMENT, demo.ACID_PATCH, demo.ACID_MOVES = BARS * BAR // 12, bar(RESTART_BAR), DEFAULT_INSTRUMENT, ACID_PATCH, ACID_MOVES
    tracks = [demo.cells(t, bars) for t, bars in enumerate(TRACKS)]
    # the sweep: its own instrument, and the cutoff up by one on every tick of two rows in three: 0 to 252 in four bars
    tracks[0][0][1] = SWEEP
    for row in range(1, bar(RESTART_BAR) - 1):
        if row % 3 and not tracks[0][row][0]:
            tracks[0][row][3:6] = 0x11, 13, 1
    demo.acid_moves(tracks[0])
    for t in (5, 6, 7):
        vowel(tracks[t])
    for t in (0, 4, 5, 6, 7, 8, 9, 10, 11):
        assert not demo.held(tracks[t])[1], "track %d holds a note into the loop" % t
    patterns = [(ROWS, [[bytes(c) for c in track[p * ROWS:(p + 1) * ROWS]] for track in tracks]) for p in range(BARS * BAR // ROWS)]
    data = bytearray(disk.song_file(PANS, range(len(patterns)), bar(RESTART_BAR) // ROWS, patterns, [(kind, patch(values), b"", 0) for kind, values in INSTRUMENTS],
                                    EFFECTS, SWITCHES, SPEED, TEMPO))
    table = struct.unpack_from(">I", data, 0x2C)[0]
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

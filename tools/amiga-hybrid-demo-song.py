#!/usr/bin/env python3.11
"""Write the Amiga Hybrid softsynth demo tune "Ladder Weather" (public/data/songs/amiga-hybrid/ladder-weather.hyb).

  python3.11 tools/amiga-hybrid-demo-song.py [OUT.hyb]

A minor, 130 BPM (6 ticks a row, 550 samples a tick at 28604 Hz), 12 patterns of 64 rows = 48 bars = 88.6 s, then it
goes on at order 1 (the intro plays once). Seven tracks: acid line, kick, snare, hats, sub bass, pad, lead.
The file writer is song_file of tools/amiga-hybrid-disk.py. The same input gives the same bytes.

Cells: note (A-2, C#3), = note off, - empty; then ! accent and ~ slide into the note (acid track), /n instrument,
vNN volume 0 to 64, :CCPPPP command and its two parameter bytes (plan section 10).
"""
import importlib.util, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("hybrid_disk", os.path.join(ROOT, "tools/amiga-hybrid-disk.py"))
disk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(disk)

OUT = os.path.join(ROOT, "public/data/songs/amiga-hybrid/ladder-weather.hyb")
SPEED, TEMPO, BAR, ROWS, RESTART_ROW = 6, 550, 16, 64, 64


def patch(values):
    """A 48-byte patch block from {byte number: value}, plan section 9."""
    block = bytearray(48)
    for at, value in values.items():
        block[at] = value & 255
    return bytes(block)


# ---------------------------------------------------------------------------------------------------------------------
# THE ACID PATCH. Every byte of the acid voice is here and nowhere else; the moves over the song (ACID_MOVES below)
# are counted from these bytes. Bytes: 0 volume, 1 pan, 4 send to delay 1, 8 to 11 amplitude attack, decay, sustain,
# release, 12 wave (0 saw), 13 cutoff, 14 resonance, 15 envelope modulation, 16 decay, 17 accent, 18 slide time, 19 drive.
ACID_PATCH = {0: 255, 1: 128, 4: 22, 8: 1, 9: 0, 10: 255, 11: 12, 12: 0, 13: 120, 14: 195, 15: 112, 16: 65, 17: 200, 18: 20, 19: 200}  # bytes 12-19: "Classic squelch" of hybridacid with less ringing, picked by ear 2026-12-25 (acid-patches.md, measured against DB303)
# Comparison only (HYB_ACID=bright, write to another file): cutoff 1.5 octaves higher, less resonance. The pitch check reads
# 10 notes more than 10 cents off as played with it, against 328 with the bytes above (the ringing filter, not the oscillator).
if os.environ.get("HYB_ACID") == "bright":
    ACID_PATCH.update({13: 160, 14: 175, 15: 100, 16: 58, 17: 170, 18: 12})
# ---------------------------------------------------------------------------------------------------------------------
# Moves of the acid patch over the song: parameter byte -> (row, offset from ACID_PATCH), straight lines between them.
# Row 64 is the restart row, where the instrument number loads the patch again: every line passes 0 there.
ACID_MOVES = {
    13: [(0, -10), (63, -2), (64, 0), (191, 14), (319, 28), (383, -8), (447, 44), (575, 58), (703, 44), (767, 2)],
    14: [(0, -30), (63, -4), (64, 0), (191, 0), (192, 10), (319, 10), (320, 34), (383, 34), (447, 20), (703, 20), (767, 0)],
    15: [(0, -40), (63, -4), (64, 0), (191, 20), (319, 20), (320, 0), (383, 0), (447, 50), (703, 50), (767, 2)],
    16: [(0, 0), (319, 0), (320, 30), (383, 30), (447, 0), (448, 6), (703, 6), (767, 0)],
}

# Instruments 2 to 8, subtractive synth (plan section 9.3): 12 switches (1 oscillator 2, 2 filter), 13 wave 1,
# 14 pulse width, 15 wave 2, 16 its pitch, 17 detune, 18 level, 20 filter type, 21 cutoff, 22 resonance, 23 envelope
# amount, 24 to 27 filter attack, decay, sustain, release, 28 key follow, 29 drive (switch 4: it is the gain of kick, snare and bass), 30 LFO rate, 33 LFO to cutoff, 34 to pulse
# width, 35 pitch envelope amount, 36 its decay.
KICK = {0: 40, 1: 128, 9: 46, 11: 20, 12: 4, 29: 90, 13: 3, 14: 128, 21: 255, 26: 255, 28: 128, 35: 40, 36: 24}
SNARE = {0: 85, 1: 140, 6: 70, 9: 36, 11: 20, 12: 7, 29: 80, 13: 4, 14: 128, 15: 3, 18: 150, 20: 1, 21: 190, 22: 40, 26: 255, 28: 128, 35: 12, 36: 14}
HAT = {0: 50, 1: 165, 9: 13, 11: 8, 12: 2, 13: 4, 14: 128, 20: 2, 21: 228, 22: 60, 26: 255, 28: 128}
OPEN_HAT = {**HAT, 9: 40, 11: 26}
BASS = {0: 28, 1: 128, 9: 50, 10: 150, 11: 14, 12: 4, 29: 70, 13: 2, 14: 128, 21: 255, 26: 255, 28: 128}
PAD = {0: 28, 1: 105, 6: 110, 7: 200, 8: 60, 9: 90, 10: 200, 11: 80, 12: 3, 13: 0, 14: 128, 15: 0, 16: 7, 17: 8, 18: 170,
       21: 150, 22: 40, 23: 30, 24: 70, 25: 90, 26: 120, 27: 80, 28: 128, 30: 60, 33: 10}
LEAD = {0: 40, 1: 150, 4: 120, 6: 50, 8: 4, 9: 70, 10: 170, 11: 50, 12: 2, 13: 1, 14: 90, 21: 170, 22: 70, 23: 50, 24: 3, 25: 60,
        26: 90, 27: 60, 28: 128, 30: 120, 34: 50}
INSTRUMENTS = [(2, ACID_PATCH), *((1, p) for p in (KICK, SNARE, HAT, OPEN_HAT, BASS, PAD, LEAD))]
PANS = (128, 128, 140, 165, 128, 105, 150)  # acid, kick, snare, hats, bass, pad, lead
# Delay 1 is three rows left and four rows right (units of 128 samples), reverb, chorus, soft limit; delay 2 is off.
EFFECTS = patch({0: 77, 1: 103, 2: 100, 8: 150, 9: 150, 10: 100, 12: 60, 13: 60, 14: 20, 16: 255, 17: 150})[:32]
SWITCHES = 0x1D

# ---- the acid line, one bar a string ----
I0 = "A-2 = - A-2 = - A-2 = | - A-2 = - A-3 A-2~ = -"
I1 = "A-2 = - A-2 = - A-2 = | - A-2 = C-3 E-3! D-3~ C-3 ="
P1 = "A-2! A-2 = A-3 A-2~ C-3 = A-2! | G-2 A-2~ = E-3! D-3~ C-3 A-2 G-2"
P2 = "A-2! A-2 = A-3 A-2~ C-3 = A-2! | G-2 A-2~ = E-3 G-3!~ E-3 D-3~ C-3"
P2B = "A-2! A-2 = A-3 A-2~ C-3 = A-3! | G-3~ E-3 = E-3 A-3!~ G-3 E-3~ C-3"
PF = "F-2! F-2 = F-3 F-2~ A-2 = F-2! | E-2 F-2~ = C-3! A-2~ C-3 F-3 E-3~"
PG = "G-2! G-2 = G-3 G-2~ B-2 = G-2! | D-3 G-2~ = D-3! B-2~ D-3 G-3! E-3~"
PG2 = "G-2! G-2 = G-3 G-2~ B-2 = G-2! | D-3 G-2~ = G-3! F-3~ D-3 B-2 G-2~"
K1 = "A-2! - - - - - - - | A-3~ - - - - - - -"
K2 = "G-3~ - - - - - E-3~ - | - - - - D-3~ - C-3~ -"
K3 = "A-2! - - - A-3~ - - - | G-3~ - - - E-3~ - - -"
K4 = "F-2! - - - F-3~ - - - | E-3~ - - - E-2~ - - ="
B3 = "A-2! A-2 A-2 A-3 A-2! A-2 A-2 A-3 | A-2! A-2 C-3 A-3 A-2! A-2 E-3 A-3"
B4 = "A-2! A-3 A-2 A-3 C-3! C-4 C-3 C-4 | E-3! G-3 A-3! B-3 C-4! D-4 E-4! ="
Q1 = "A-2! A-3 A-2 A-3! = A-2 C-3~ A-2 | A-3! G-3~ E-3 = A-2! A-2 E-3 G-3~"
Q2 = "A-2! A-3 A-2 A-3! = A-2 C-3~ A-2 | C-4! B-3~ G-3 = E-3! D-3~ C-3 B-2~"
QF = "F-2! F-3 F-2 F-3! = F-2 A-2~ F-2 | C-3! A-2~ F-2 = F-3! E-3~ C-3 A-2"
QG = "G-2! G-3 G-2 G-3! = G-2 B-2~ G-2 | D-3! B-2~ G-2 = G-3! F-3~ D-3 B-2~"
QG2 = "G-2! G-3 G-2 G-3! = G-2 B-2~ G-2 | D-3! G-3 D-3 G-3! B-3 D-4! B-3~ G-3"
QG3 = "G-2! G-3 G-2 G-3! = G-2 B-2~ G-2 | G-3! F-3~ E-3 D-3! C-3~ B-2 G-2! E-2~"
PEND = "G-2! G-2 = G-3 G-2~ B-2 = G-2! | = - G-2 = - - E-2 ="
ACID = [I0, I1, P1, P2, P1, P2, PF, PG, P1, P2, PF, PG2, P1, P2, PF, PG, P1, P2B, PF, PG2, K1, K2, K3, K4, P1, P2, B3, B4,
        Q1, Q2, QF, QG, Q1, Q2, QF, QG2, P1, Q2, PF, QG, Q1, Q2, QF, QG3, P1, P2, PF, PEND]

# ---- drums: k kick, s snare, g quiet snare, c hat, C hat on the beat, o open hat, . nothing ----
DRUM = {"k": "A-1/2", "s": "A-3/3", "g": "A-3/3v22", "c": "C-6/4v18", "C": "C-6/4v30", "o": "C-6/5v44", ".": "-"}
drums = lambda *bars: [" ".join(DRUM[c] for c in bar) for bar in bars]
NONE = "." * 16
K, KV, KW = "k...k...k...k...", "k...k...k...k.k.", "k...k...k..k..k."
S, SV, SW = "....s.......s...", "....s.......s.gs", "....s..g.g..s.gs"
H, HV, HW = "CcocCcocCcocCcoc", "CcocCcocCcocCcoo", "CcocCcocCcocCooc"
ROLL = ["A-3/3v%d" % (18 + 3 * i) for i in range(16)]
KICKS = drums(*[NONE] * 4, K, K, K, KV, K, K, K, KW, K, K, K, KV, K, K, K, KW, *[NONE] * 4, K, K, K, NONE,
              K, K, K, KV, K, K, K, KW, K, K, K, KV, K, K, K, KW, K, K, K, K)
SNARES = drums(NONE, NONE, NONE, "............g.gs", NONE, NONE, NONE, NONE, S, S, S, SV, S, S, S, SV, S, S, S, SW, NONE, NONE, NONE, "..............gs",
               S, "....s.......s.s.", "..s.s.s.s.s.s.s.") + [" ".join(ROLL)] + drums(S, S, S, SV, S, S, S, SW, S, S, S, SV, S, S, S, SW, S, S, NONE, NONE)
HATS = drums(NONE, NONE, "..o...o...o...o.", "..o...o...o...oo", H, H, H, HV, H, H, H, HW, H, H, H, HV, H, H, H, HW,
             "C...C...C...C...", "C...C...C...C...", "C...C.c.C...C.c.", "C.c.C.c.C.......", H, H, H, HV,
             H, H, H, HV, H, H, H, HW, H, H, H, HV, H, H, H, HW, H, H, "..o...o...o...o.", "..o...o.........")

# ---- sub bass: the root off the beat, clear of the kick ----
bass = lambda root, last=None: "= - R - = - R - = - R - = - L -".replace("R", root).replace("L", last or root)
QUIET = " ".join("-" * 16)
OFF = "= " + " ".join("-" * 15)
CYCLE = [bass("A-1"), bass("A-1"), bass("F-1"), bass("G-1", "G-2")]
BASSES = [QUIET] * 4 + CYCLE * 4 + [OFF] + [QUIET] * 3 + [QUIET, QUIET, bass("A-1"), bass("A-1", "A-2")] + CYCLE * 4 + CYCLE

# ---- pad: one voice with its second oscillator a fifth above; it slides from note to note (command 03, a semitone a tick) ----
hold = lambda cell: cell + " -" * 15
PADS = [hold("A-3"), QUIET, hold("C-4:030040"), QUIET]
PADS += [hold("C-4"), hold("E-4:030040"), hold("F-4:030040"), hold("D-4:030040")] * 4
PADS += [hold("A-3"), hold("C-4:030040"), hold("F-4:030040"), hold("E-4:030040")]
PADS += [hold("A-3:030080"), hold("C-4:030040"), hold("E-4:030040"), QUIET]  # seven semitones down need two a tick
PADS += [hold("C-4"), hold("E-4:030040"), hold("F-4:030040"), hold("D-4:030040")] * 4
PADS += [hold("C-4"), hold("E-4:030040"), hold("F-4:030040"), "D-4:030040 - - - - - - - - - - - = - - -"]

# ---- lead: vibrato (command 04) only on the last rows of long notes, a quarter of a semitone at most ----
VIB = " ".join(["-:041E0C"] * 4)
L1 = "E-5 - - - - - D-5 - | C-5 - - - A-4 - - -"
L2 = "B-4 - - - C-5 - - - | E-5 - " + VIB + " = -"
L3 = "F-5 - - - - - E-5 - | C-5 - - - A-4 - - -"
L4 = "B-4 - - - D-5 - - - | - - E-5:030020 - - - = -"
L2B = "B-4 - - - C-5 - - - | A-5 - " + VIB + " = -"
L4B = "G-5 - - - F-5 - E-5 - | D-5 - - - B-4 - - ="
H1 = "A-5 - - - - - G-5 - | E-5 - - - C-5 - - -"
H2 = "D-5 - - - E-5 - - - | A-5 - - - " + VIB
H3 = "C-6 - - - - - A-5 - | F-5 - - - C-5 - - -"
H4 = "D-5 - - - G-5 - - - | - - B-5:030040 - - - = -"
LEADS = [QUIET] * 12 + [L1, L2, L3, L4, L1, L2B, L3, L4B] + [QUIET] * 8 + [L1, L2, L3, L4, L1, L2B, L3, L4B, H1, H2, H3, H4, H1, H2, L3, L4B] + [QUIET] * 4

TRACKS = [ACID, KICKS, SNARES, HATS, BASSES, PADS, LEADS]
DEFAULT_INSTRUMENT = (None, None, None, None, 6, 7, 8)  # the drums name theirs; the acid track gets it at rows 0 and 64 only
NAMES = "C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"
CELL = re.compile(r"([A-G][-#]\d|=|-)(!?)(~?)(?:/(\d+))?(?:v(\d+))?(?::([0-9A-F]{6}))?")


def cells(track, bars):
    """One track of the whole song as [note, instrument, volume, command, p1, p2] rows, checked."""
    tokens = " ".join(bars).replace("|", " ").split()
    assert len(bars) * BAR == len(tokens) == 12 * ROWS, (track, len(bars), len(tokens))
    rows, sounding = [], False
    for row, token in enumerate(tokens):
        m = CELL.fullmatch(token)
        assert m, (track, row, token)
        name, accent, slide, inst, volume, command = m.groups()
        note = 97 if name == "=" else 0 if name == "-" else NAMES.index(name[:2]) + 12 * int(name[2]) + 1
        command = list(bytes.fromhex(command or "000000"))
        if accent or slide:
            assert track == 0 and not command[0], (row, token)
            assert not slide or sounding, "row %d: slide into %s from silence" % (row, token)
            command = [0x12, 0, bool(accent) + 2 * bool(slide)]
        if 0 < note < 97 and not inst and command[0] != 3:
            inst = DEFAULT_INSTRUMENT[track]
        if track == 0 and row in (0, RESTART_ROW):
            assert 0 < note < 97 and not slide, "the acid track needs a plain or accented note at row %d" % row
            inst = 1
        sounding = note != 97 and (sounding or note > 0)
        rows.append([note, int(inst or 0), int(volume) + 1 if volume else 0, *command])
    return rows


def acid_moves(rows):
    """Put the moves of ACID_MOVES in cells of the acid track that have no command: one set parameter (0x10) per cell,
    each time the parameter that is furthest from its line."""
    now = {}
    for row, cell in enumerate(rows):
        if row in (0, RESTART_ROW):
            now = {p: ACID_PATCH[p] for p in ACID_MOVES}  # the instrument number of this row loads the patch
        if cell[3]:
            continue
        want = {}
        for p, line in ACID_MOVES.items():
            (r0, v0), (r1, v1) = next((a, b) for a, b in zip(line, line[1:]) if a[0] <= row <= b[0])
            want[p] = max(0, min(255, ACID_PATCH[p] + round(v0 + (v1 - v0) * (row - r0) / max(1, r1 - r0))))
        p = max(want, key=lambda p: abs(want[p] - now[p]))
        if want[p] != now[p]:
            cell[3:6] = 0x10, p, want[p]
            now[p] = want[p]


def knob_moves(rows, patches, moves):
    """A player's hands on the knobs of one track: moves = patch byte -> [(bar, value), ...], straight lines between the points,
    no opinion outside them. patches = instrument number -> patch: an instrument number in the track loads its patch again, and the
    moves go on from those bytes. Every cell without a command gets one, for the knob that is furthest from its line: a slide
    (command 11, a step on each of the six ticks, so a fast turn has no steps of a row) when it is 6 or more away, else a set
    (command 10). Cells with an accent or a slide carry nothing: the knob waits a row. Returns the most rows in a row that a knob was more than 32 behind its line (a jump of several knobs takes a row for each)."""
    assert SPEED == 6
    lines = {p: [(round(b * BAR), v) for b, v in line] for p, line in moves.items()}
    now, worst, late = None, 0, 0
    for row, cell in enumerate(rows):
        if cell[1]:
            now = {p: patches[cell[1]].get(p, 0) for p in lines}
        if now is None:
            continue
        want = {}
        for p, line in lines.items():
            for (r0, v0), (r1, v1) in zip(line, line[1:]):
                if r0 <= row < r1:  # where the line is at the end of this row
                    want[p] = round(v0 + (v1 - v0) * (row + 1 - r0) / (r1 - r0))
        if not want:
            continue
        p = max(want, key=lambda p: abs(want[p] - now[p]))
        away = want[p] - now[p]
        if not cell[3] and abs(away) >= 6:
            step = max(-127, min(127, int(away / 6)))
            cell[3:6] = 0x11, p, step & 255
            now[p] = max(0, min(255, now[p] + 6 * step))
        elif not cell[3] and away:
            now[p] = want[p]
            cell[3:6] = 0x10, p, now[p]
        late = late + 1 if max(abs(want[q] - now[q]) for q in want) > 32 else 0
        worst = max(worst, late)
    return worst


def held(rows):
    """The longest time a note stays on, in rows, and whether one is still on at the end of the song."""
    longest = start = 0
    on = False
    for row, cell in enumerate(rows):
        if cell[0] and (cell[0] == 97 or cell[3] != 3):
            longest, on, start = max(longest, row - start if on else 0), cell[0] != 97, row
    return max(longest, len(rows) - start if on else 0), on


def song():
    tracks = [cells(t, bars) for t, bars in enumerate(TRACKS)]
    acid_moves(tracks[0])
    for t in (0, 5, 6):  # acid, pad and lead end with a note off; the bass is cut by the note off at the restart row; drums decay
        assert not held(tracks[t])[1], "track %d holds a note into the loop" % t
    assert tracks[4][RESTART_ROW][0] == 97
    patterns = [(ROWS, [[bytes(c) for c in track[p * ROWS:(p + 1) * ROWS]] for track in tracks]) for p in range(12)]
    instruments = [(kind, patch(values), b"", 0) for kind, values in INSTRUMENTS]
    return disk.song_file(PANS, range(12), RESTART_ROW // ROWS, patterns, instruments, EFFECTS, SWITCHES, SPEED, TEMPO), tracks


if __name__ == "__main__":
    data, tracks = song()
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    with open(out, "wb") as f:
        f.write(data)
    print(out, len(data), "bytes; longest held note in rows per track:", [held(t)[0] for t in tracks])

#!/usr/bin/env python3.11
"""Write "Cold Static Halo", showcase song 2 of the Amiga softsynth (public/data/songs/amiga-hybrid/cold-static-halo.hyb).

  python3.11 tools/amiga-hybrid-showcase-song-2.py [OUT.hyb]

C sharp minor, 111.7 BPM (6 ticks a row, 640 samples a tick at 28604 Hz: a row is 30 delay units of 128 samples), 96 bars
= 24 patterns of 64 rows = 206.2 s, then it starts again at bar 0. Frozen instruments carry it: an icy seven-saw pad with
a high pass (three voices), a distorted bass, two vowel voices that are chopped and played far from their rendering, a
seven-saw stab and a phase modulation bell. The pulse lead stays live: its pulse width and its filter move, which a
frozen voice cannot do.
Twelve tracks: pad low, kick, snare, hats, bass, pad middle, pad high, voice "A", voice "I", stab, bell, lead.
The cell text, the drum patches and the writer are those of tools/amiga-hybrid-demo-song.py and tools/amiga-hybrid-disk.py.
The same input gives the same bytes.

Second version (owner 2026-12-25: "a lot more air/room on voice and chords etc and lower tempo"): 150 BPM became 111.7.
Voices, pads, stab and bell send nearly all they have into a long, wide reverb with a pre-delay and into two delays in
time with the song (three and four rows, six and eight rows); kick and bass send nothing. Every pad chord stops six rows
before the next one, the lead leaves the second half of every second bar to the voices, and the break starts with two
bars of tails only.

Third version, after "the kick is very wrong it sounds too plastic, crystal castles use 808's" and "can we make them sound
like our 303 demo songs": kick, snare and hats are the app's TR-808 through the 303 demo songs' drum chains, as samples
(see KIT below). The bass plays an octave higher, so that it leaves the range under 100 Hz to the kick.

Fourth version, after "Kick too short": the kick is the long 808 of the same kit (long-kick: 727 ms, body on G#1 = 51.9 Hz
from 80 ms on). Where the next kick comes before it has ended, a note off one row earlier fades it out (see kick_off).

Fifth version, after "can you make the drums dirty like in our 303 songs?": the kit is rendered through the drum character
hardAcidTechno (the drums of "Kiln Fever (Dirty)"): twice clipped kick, fuzzed snare, 8-bit clipped hats, and now also that
character's clipped drum bus and the fifth-order fuzz beside it at full dirt, all printed into the samples; the drum machine goes 8 dB hotter into the chains
than in the 303 songs. Snare and hats are louder: in version 4 they sat 17 and 27 dB under the kick. The long kick
keeps its body on G#1 and its length.

Sixth version, after "i guess the long tails dont work with this music style for the kicks or they are not tuned they dont
work". Measured: the tail stood on G#1 (52.2 Hz) under every chord, a semitone against the A of the A and F sharp minor
chords (four bars of eight in the hook), and in four on the floor it never fell more than 9 dB before the next kick: one
unbroken low G sharp, 10 to 12 dB over the bass under 150 Hz. Now the same long kick settles on C#2 = 69.3 Hz, the root of
the key (no semitone against any chord of the song), and fades out before the next beat (KICK_FADE): 530 ms in place of 736.
The hit is this song's own (HALO_KIT); the approved kit is not changed. Attack, dirt and level are those of the kit.

Seventh version, after "its not short and it doesnt fit" on that kick. Measured in the mix: it stayed within 5 dB of its
peak for 270 to 350 ms of a 537 ms beat (a clipped, flat block), 20 dB down only after 420 ms; the fade was never heard as
short. The long 808 is dropped. The kick is now a tight, dry machine hit that is gone before the bass note two rows after
the beat (HALO_KICK, made by tools/amiga-hybrid-halo-kicks.py from the kit's own kick); the bass fills the space behind it.

Eighth version, after "the frozen chords could be a little further back": pad and stab levels lowered (PAD byte 0 from 64
to 45, STAB byte 0 from 156 to 110), measured 2.1 to 2.7 dB in the mix. Passed by ear as mix round 7.

Bars: 0 intro, 8 hook, 24 verse (half time), 40 build, 44 drop, 52 break (two bars of tails, then bell, one pad voice,
the low voice), 64 build, 68 last hook, 76 peak (both voices together, lead an octave up), 84 way out.

The voice plan: voice "A" calls with three chops at the end of every second bar, voice "I" answers on the next beat with
a falling note. Intro: the call alone, twice. Hook: call; the answer comes in after eight bars. Verse: the roles turn
round. Drop: the call becomes a stutter of sixteenths. Break: only voice "I", an octave under its rendering, one slow
line. Peak: both stutter together, a third apart. Way out: call and answer three times, the last ones into the room alone.
"""
import os
import importlib.util, math, os, struct, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("hybrid_demo_song", os.path.join(ROOT, "tools/amiga-hybrid-demo-song.py"))
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)
disk, patch, hold, Q = demo.disk, demo.patch, demo.hold, demo.QUIET

OUT = os.path.join(ROOT, "public/data/songs/amiga-hybrid/cold-static-halo.hyb")
SPEED, TEMPO, BAR, ROWS, BARS = 6, 640, 16, 64, 96
VARIANT = os.environ.get("HYB_VARIANT")
out_is_scratch = lambda: len(sys.argv) > 1 and os.path.abspath(sys.argv[1]) != OUT
OFF_LATE = "- " * 14 + "= -"  # a bar that ends the held note
PAD_END = "- - - - - - - - | - - = - - - - -"  # the chord stops after 26 rows: the room is heard before the next one
bar = lambda n: n * BAR

# ---- patches (bytes as in the comments of tools/amiga-hybrid-demo-song.py; 37 to 39 unison, 40 phase modulation, 44 to 47 vowel) ----
# Icy pad: seven saws, wide, through a high pass with a slow movement. One instrument a voice, so each has its pan.
# Mix round 1 (owner 2026-12-25: "the drums drown in the songs", "the frozen chords can be a bit further back ... they take over too
# much"): pad 90 to 64 and stab 220 to 156 (3 dB each), every send of pads, voices, stab and lead about a quarter to a third lower, the
# lead's delay send 100 to 56 (a send byte is the level of the first echo: byte / 256 of the dry line, so 13 dB under it, was 8), both
# feedbacks lower (110 to 80, 100 to 75), the kick ducks pads, bass and stab deeper (140 to 175), and the drums are up by about 2 dB
# in level only: the kit itself is the approved one and is not touched.
PAD = {0: 45, 5: 80, 6: 200, 8: 60, 10: 255, 11: 110, 12: 2, 13: 0, 14: 128, 20: 2, 21: 100, 22: 90, 26: 255, 28: 128, 30: 50, 33: 30, 37: 7, 38: 90, 39: 255}
PADS = [{**PAD, 1: pan} for pan in (80, 128, 176)]
# Distorted bass: three saws on one side, filter envelope and drive. No sends: it stays dry and close.
BASS = {0: 18, 1: 128, 10: 255, 11: 10, 12: 6, 13: 0, 14: 128, 21: 110, 22: 110, 23: 110, 25: 45, 26: 40, 28: 128, 29: 210, 37: 3, 38: 35}
# The two voices: five saws through the vowel filter, the vowel moved by the oscillator inside the rendering.
VOX = {0: 170, 4: 50, 5: 85, 6: 200, 8: 2, 10: 255, 11: 18, 13: 0, 14: 128, 26: 255, 28: 128, 37: 5, 38: 14, 45: 255}
VOX_A = {**VOX, 1: 100, 30: 110, 44: 0, 47: 50}
VOX_I = {**VOX, 0: 255, 1: 160, 30: 150, 44: 128, 47: 40}
# Stab: seven saws, wide, low pass with a short envelope.
STAB = {0: 110, 4: 75, 6: 150, 10: 255, 11: 30, 12: 2, 13: 0, 14: 128, 21: 170, 22: 60, 23: 70, 25: 60, 26: 90, 28: 128, 37: 7, 38: 55, 39: 255}
# Bell: a sine, its phase moved by a second sine a twelfth above; the live volume envelope lets it ring out.
# Softer (owner 2026-12-25: "the flat beepy instrument is a bit too harsch"; measured: of all channels the bell had the strongest
# narrow peaks between 1 and 5 kHz, at 2.6, 3.3 and 3.95 kHz, 41 dB over the median of that range, and more level in them than in
# its own note): less phase modulation (130 to 100) from a quieter second sine (200 to 170), a low pass that follows the key (byte 12
# bit 1, cutoff 180) so that the note itself is the loudest part, a start of 23 ms in place of a click (byte 8), a slow slight pitch
# movement (bytes 30 to 32). Volume 75 to 100 gives back a part of what the filter takes. Notes and place as before.
BELL = {0: 100, 1: 150, 5: 110, 6: 230, 8: 14, 9: 110, 10: 0, 11: 110, 12: 3, 13: 3, 14: 128, 15: 3, 16: 19, 18: 170, 21: 180, 22: 0, 26: 255, 28: 128,
        30: 70, 31: 0, 32: 5, 40: 100}
# The live lead: a thin pulse with a square an octave above, pulse width moved by the oscillator, resonant filter, drive.
LEAD = {0: 22, 1: 128, 4: 56, 6: 60, 9: 50, 10: 190, 11: 10, 12: 7, 13: 1, 14: 60, 15: 1, 16: 12, 17: 12, 18: 140, 21: 200, 22: 110, 26: 255, 28: 128,
        29: 220, 30: 150, 31: 1, 34: 80}
# Drums (third version): the drums of our 303 demo songs. The app's own TR-808 voices, each hit through the chain of its
# lane in the drum character hardAcidTechno (the drums of "Kiln Fever (Dirty)"; versions 3 and 4: chicago808), then its
# drum bus and parallel dirt chain, rendered by tools/amiga-hybrid-303-drum-kit.ts
# into tools/amiga-hybrid-drum-kits/hardAcidTechno-tr808 and held here as sample instruments. The kick is that tool's
# kick cut short for this song alone by tools/amiga-hybrid-halo-kicks.py (HALO_KIT, four hits of equal level in its
# kicks.json; HALO_KICK names the one the song plays). It ends before the bass note two rows after the beat.
# Bytes: 10, 11 hold the level, 12 interpolation, 13 base note C-4.
HIT = {1: 128, 10: 255, 11: 255, 12: 1, 13: 49}
KICK_LEVEL = int(os.environ.get("HALO_KICK_LEVEL", 170))  # set by measuring the mix; the four hits share it
KICK = {**HIT, 0: KICK_LEVEL, 11: 30}  # byte 11: a note off fades the kick out within a row (measured: 18 dB down after 0.75 row)
SNARE = {**HIT, 0: 125, 1: 140, 6: 60}
BIG_SNARE = {**SNARE, 0: 150, 6: 230}  # the half time snare, into the reverb
HAT = {**HIT, 0: 52, 1: demo.HAT.get(1, 128)}
OPEN_HAT = dict(HAT)
KIT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "amiga-hybrid-drum-kits", "hardAcidTechno-tr808")
HALO_KIT = os.path.join(os.path.dirname(KIT), "cold-static-halo")
HALO_KICK = os.environ.get("HALO_KICK", "kick-tight")  # another name of kicks.json: for listening rounds, scratch output only
assert HALO_KICK == "kick-tight" or out_is_scratch(), "HALO_KICK needs an output path outside the songs"
read = lambda folder, name: open(os.path.join(folder, name + ".s8"), "rb").read()
SAMPLES = {number: read(KIT, name) for number, name in ((3, "snare"), (4, "closed-hat"), (5, "open-hat"), (14, "snare"))}  # instrument number: hit
SAMPLES[2] = read(HALO_KIT, HALO_KICK)
KICK_ROWS = len(SAMPLES[2]) / (SPEED * TEMPO)
LEAD_NUMBER, BIG_SNARE_NUMBER = 13, 14
assert KICK_ROWS < 2, "the kick ends before the bass note two rows after the beat"
INSTRUMENTS = [PADS[0], KICK, SNARE, HAT, OPEN_HAT, PADS[1], PADS[2], BASS, VOX_A, VOX_I, STAB, BELL, LEAD, BIG_SNARE]
# Frozen: instrument number -> (tenths of a second, lowest note, highest note). The pad outlasts its chord of 26 rows = 3.5 s;
# no bass note is longer than its rendering. The
# voices have one rendering each on purpose: every other note is that rendering played faster or slower.
FREEZE = {1: (40, 45, 46), 6: (40, 48, 50), 7: (40, 52, 55), 8: (5, 31, 41), 9: (8, 53, 53), 10: (8, 62, 62), 11: (8, 57, 67), 12: (10, 65, 77)}
PANS = (80, 128, 140, 165, 128, 128, 176, 100, 160, 128, 150, 128)
DEFAULT_INSTRUMENT = (1, None, None, None, 8, 6, 7, 9, 10, 11, 12, None)
# Delay 1: three rows left, four right; delay 2: six rows left, eight right (units of 128 samples, 30 a row). The room:
# reverb at nearly full size with a long decay, little damping, 64 ms of pre-delay (byte 26) and motion (byte 11); the
# side signal of the whole mix raised (byte 25). The kick (track 2) ducks the pads, the bass and the stab, less deep than
# in the first version; drums, voices, bell and lead stay (bytes 28 and 29). Compressor softer, so that the kick does
# not push the voices and chords down.
EFFECTS = patch({0: 90, 1: 120, 2: 80, 4: 180, 5: 240, 6: 75, 8: 240, 9: 205, 10: 45, 11: 40, 16: 255, 17: 150, 18: 2, 19: 69, 27: 175,
                 28: 0x0D, 29: 0x8E, 20: 84, 21: 200, 22: 24, 23: 58, 24: 60, 25: 50, 26: 115})[:32]
SWITCHES = 0x17  # delay 1, delay 2, reverb, soft limit

# ---- form and harmony: every chord lasts two bars ----
PROG_A, PROG_B = ("C#m", "A", "F#m", "G#m"), ("A", "B", "C#m", "C#m")
SECTIONS = [("intro", PROG_A), ("hook", PROG_A * 2), ("verse", PROG_B * 2), ("build", ("G#m", "G#m")), ("drop", PROG_A),
            ("break", ("F#m", "A", "E", "G#m", "A", "B")), ("rebuild", ("C#m", "C#m")), ("last", PROG_A), ("peak", PROG_A),
            ("out", PROG_A + ("C#m", "C#m"))]
PART = [name for name, chords in SECTIONS for _ in range(2 * len(chords))]   # the part of each bar
CHORD = [c for _, chords in SECTIONS for c in chords for _ in (0, 1)]         # its chord
START = {name: PART.index(name) for name, _ in SECTIONS}                      # first bar of each part
assert len(PART) == BARS
FOUR = ("hook", "drop", "last", "peak")  # four on the floor
HALF = ("verse", "rebuild", "out")               # half time
PAD_NOTES = {"C#m": "G#3 C#4 E-4", "A": "A-3 C#4 E-4", "F#m": "A-3 C#4 F#4", "G#m": "G#3 B-3 D#4", "B": "A-3 B-3 D#4", "E": "G#3 B-3 E-4"}
# The bass plays an octave over its first place: under 92 Hz there is only the kick (69.3 Hz).
BASS_ROOT = {"C#m": "C#3", "A": "A-2", "F#m": "F#2", "G#m": "G#2", "B": "B-2", "E": "E-3"}
STAB_NOTE = {"C#m": "C#5", "A": "A-4", "F#m": "F#5", "G#m": "G#4", "B": "B-4", "E": "E-5"}
BELL_NOTES = {"C#m": "E-5 G#5 C#6 E-6", "A": "E-5 A-5 C#6 E-6", "F#m": "F#5 A-5 C#6 E-6", "G#m": "F#5 G#5 B-5 D#6", "B": "F#5 A-5 B-5 D#6", "E": "E-5 G#5 B-5 E-6"}
ARP = {"C#m": ("C#5", "0307"), "A": ("A-4", "0407"), "F#m": ("F#5", "0307"), "G#m": ("G#4", "0307"), "B": ("B-4", "0407"), "E": ("E-5", "0407")}
song_of = lambda bar_of: [bar_of(b, PART[b], b - START[PART[b]], CHORD[b]) for b in range(BARS)]  # bar, part, bar in the part, chord


# ---- frozen pad: a new chord every two bars, 26 rows long; the break starts without it, then only the high voice ----
def pad(v):
    def bar_of(b, part, k, chord):
        if part == "break" and k < (8 if v < 2 else 2):
            return Q
        return hold(PAD_NOTES[chord].split()[v]) if b % 2 == 0 else PAD_END
    return song_of(bar_of)


# ---- the live lead: the hook, chip arpeggios (command 05, one note a tick) where it answers itself ----
H1 = "G#5 = G#5 E-5 = G#5 = B-5 | = G#5 = E-5 F#5 = E-5 ="
H2 = "C#5 = C#5 E-5 = D#5 = C#5 | = - - - - - - -"   # the second half of these two bars belongs to the voices
H3 = "C#5 = C#5 E-5 = F#5 = G#5 | = - - - - - - -"
H1U = "G#5 = G#5 B-5 = G#5 = C#6 | = B-5 = G#5 B-5 = C#6 ="
H3U = "E-6 = E-6 C#6 = B-5 = C#6 | = - - - - - - -"
FILL = "- - - - - - - - | - - - - C#5 E-5 G#5 ="
arp = lambda note, code: "%s:05%s %s = -" % (note, code, " ".join(["-:05" + code] * 13))
RISE = [("G#4", "0307"), ("B-4", "0409"), ("D#5", "0509"), ("G#5", "0307")]  # the build: G sharp minor, up through its notes


def lead_bar(b, part, k, chord):
    hook = (H1, H2, H1, H3)[k % 4]
    if part == "hook":
        return hook if k >= 8 or k % 2 == 0 else Q   # first eight bars: every second bar is left to the voice
    if part == "last":
        return hook
    if part == "drop":
        return arp(*ARP[chord]) if k % 4 == 3 else Q  # voices and stab carry the drop
    if part == "peak":
        return (H1U, H2, H1U, H3U)[k % 4]
    if part == "build":
        return arp(*RISE[k])
    if part == "rebuild" and k >= 2:
        return arp(*(("C#5", "0307"), ("E-5", "0409"))[k - 2])
    if part == "verse" and k % 8 == 7:
        return FILL
    return (H1, H2)[k] if part == "out" and k < 2 else Q


# Cutoff of the lead (patch byte 21) over the song: (row, value), straight lines. The instrument number of its first
# note (bar 8) loads the patch, so the line starts there at the patch value.
LEAD_CUTOFF = [(bar(8), 200), (bar(24), 200), (bar(24) + 1, 110), (bar(40), 110), (bar(44), 255), (bar(52), 255), (bar(64), 90), (bar(68), 230),
               (bar(76), 255), (bar(84), 255), (bar(88), 120), (bar(96) - 1, 120)]


def lead_moves(rows):
    """Set parameter (command 10) in cells of the lead that have no command, when the line has left the value."""
    now = LEAD[21]
    for row in range(LEAD_CUTOFF[0][0] + 1, len(rows)):
        (r0, v0), (r1, v1) = next((a, b) for a, b in zip(LEAD_CUTOFF, LEAD_CUTOFF[1:]) if a[0] <= row <= b[0])
        want = round(v0 + (v1 - v0) * (row - r0) / max(1, r1 - r0))
        if want != now and not rows[row][3]:
            rows[row][3:6] = 0x10, 21, want
            now = want


# ---- drums: the letters of the demo song, and S for the half time snare ----
demo.DRUM.update({"S": "C-4/%d" % BIG_SNARE_NUMBER, "k": "C-4/2", "=": "=", "s": "C-4/3", "g": "C-4/3v22", "c": "C-4/4v18", "C": "C-4/4v30", "o": "C-4/5v44"})
NONE = demo.NONE


def kick_bar(b, part, k, chord):
    if part in FOUR:
        return ("k...k...k...k...", "k...k..kk...k...", "k...k...k...k...", "k...k...k..k..k.")[k % 4]
    if part == "build":
        return ("k...k...k...k...", "k...k...k...k...", "k.k.k.k.k.k.k.k.", "kkkkkkkkkkkk....")[k]
    if part == "rebuild" and k == 3:
        return "k.k.k.k.kkkkkk.."
    if part in HALF and (part != "out" or k < 4):
        return ("k.....k.........", "k.....k......k..")[k % 2]
    return "............k.k." if b == 7 else NONE


def snare_bar(b, part, k, chord):
    if part in FOUR:
        return "....s..g.g..s.gs" if k % 8 == 7 else "....s.......s.gs" if k % 4 == 3 else "....s.......s..."
    if part in HALF and (part != "out" or k < 4):
        return "........S.....gs" if k % 4 == 3 else "........S......."
    return "............g.gs" if b == 7 else NONE


def hat_bar(b, part, k, chord):
    if part in ("drop", "last", "peak"):
        return "C.oCC.oCC.oCCcoc"
    if (part == "hook" and k >= 4) or (part == "build" and k < 3):
        return "..o...o...o.c.o."
    return "C.c.C.c.C.c.C.cc" if part in HALF and (part != "out" or k < 4) else NONE


# ---- frozen bass: R the root, O the root an octave up (the highest rendering played faster) ----
BASS_OFF = "- - R = - - R = | - - R = - R R ="     # off the beat, between the kicks
BASS_DRIVE = "R = R = R = R = | R = R = R = O ="
BASS_HELD = ("R - - = - - R - | = - - - - - - -", "R - - = - - R - | = - - - - R = -")  # half time: with the kick, then air
up = lambda note: note[:2] + str(int(note[2]) + 1)


def bass_bar(b, part, k, chord):
    root = BASS_ROOT[chord]
    line = None
    if part in ("hook", "drop") or (part == "build" and k < 2):
        line = BASS_OFF
    elif part in ("build", "last", "peak"):
        line = BASS_DRIVE
    elif part in HALF and (part != "out" or k < 4):
        line = BASS_HELD[k % 2]
    return line.replace("R", root).replace("O", up(root)) if line else Q


# ---- the two frozen voices ----
CALL_A = "- - - - - - - - | - - C#5 = C#5 = E-5 ="
CALL_B = "- - - - - - - - | C#5 = E-5 = C#5 = B-4 ="
STUTTER = "C#5 = C#5 = C#5 C#5 C#5 C#5 | E-5 = E-5 = G#5 - -:020040 ="
STUTTER_UP = "C#5 = C#5 = C#5 C#5 E-5 E-5 | E-5 E-5 G#5 G#5 G#5 G#5 C#6 ="
STUTTER_THIRD = "E-5 = E-5 = E-5 E-5 E-5 E-5 | G#5 = G#5 = B-5 - -:020040 ="  # with STUTTER: the two voices as one chord
ANSWER_A = "G#5 - - -:020030 = - - - | - - - - - - - -"  # command 02: the note falls three semitones a row
ANSWER_B = "B-5 - = B-5 - = G#5 - | -:020030 = - - - - - -"
LOW_LINE = [hold("G#4"), Q, hold("D#4:030040"), Q, hold("E-4:030040"), Q, hold("F#4:030040"), OFF_LATE]  # break, bars 4 to 11


def vox_a_bar(b, part, k, chord):
    if part == "intro":
        return CALL_A if k in (5, 7) else Q
    if part == "hook":
        return (CALL_A, CALL_B)[k // 2 % 2] if k % 2 else Q
    if part == "verse":
        return CALL_B if k % 4 == 3 else Q
    if part in ("build", "rebuild"):
        return STUTTER_UP if k == 3 else CALL_A if part == "rebuild" and k == 1 else Q
    if part in ("drop", "last"):
        return STUTTER if k % 2 else Q
    if part == "peak":
        return STUTTER if k % 2 else CALL_B
    return CALL_A if part == "out" and k in (1, 5, 9) else Q


def vox_i_bar(b, part, k, chord):
    answer = (ANSWER_A, ANSWER_B)[k // 2 % 2]
    if part == "hook":
        return answer if k >= 8 and k % 2 == 0 else Q
    if part == "verse":
        return ANSWER_B if k % 4 == 1 else Q
    if part in ("drop", "last"):
        return Q if k % 2 else answer
    if part == "break":
        return LOW_LINE[k - 4] if k >= 4 else Q
    if part == "peak":
        return STUTTER_THIRD if k % 2 else answer
    return ANSWER_B if part == "out" and k in (2, 6, 10) else Q


# ---- frozen stab: chord hits against the lead; in the builds one held note that rises (command 01) ----
STAB_HITS = "X - = - - - X - | = - X = - - - -"    # three hits; delay 1 answers them three and four rows later
STAB_DENSE = "X = X = - - X = | X = - - X = X ="
rise = lambda step: " ".join(["-:0100" + step] * 15) + " ="


def stab_bar(b, part, k, chord):
    if part in ("drop", "last"):
        return STAB_HITS.replace("X", STAB_NOTE[chord])
    if part == "peak":
        return STAB_DENSE.replace("X", STAB_NOTE[chord])
    if part == "build" and k >= 2:
        return (hold("G#4"), rise("10"))[k - 2]   # a quarter of a semitone a tick: two octaves in the bar
    return "G#4 " + rise("18")[9:] if part == "rebuild" and k == 3 else Q


# ---- frozen bell: w x y z are four notes of the chord, low to high ----
BELL_SLOW = ("w - - - - - x - | - - - - y - - -", "- - z - - - - - | x - - - - - - -")
BELL_BREAK = ("w - - - y - x - | z - - - x - - -", "w - y - z - - - | x - - - w - - -")  # delay 2 fills the gaps
BELL_VERSE = "- - - - y - - - | - - z - - - - -"


def bell_bar(b, part, k, chord):
    line = None
    if part == "intro" or (part == "out" and k < 8):
        line = BELL_SLOW[k % 2]
    elif part == "break" and k >= 2:
        line = BELL_BREAK[k % 2]
    elif part == "verse" and k % 2:
        line = BELL_VERSE
    elif part == "out" and k == 8:
        return demo.OFF
    if not line:
        return Q
    for letter, note in zip("wxyz", BELL_NOTES[chord].split()):
        line = line.replace(letter, note)
    return line


def kick_off(bars):
    """The kick lasts KICK_ROWS rows (under 2). Where the next kick comes sooner, a note off in the row before it fades the
    old one out, so that it is not cut at full level. Kicks in neighbouring rows have no room for that."""
    rows = list("".join(bars))
    hits = [i for i, c in enumerate(rows) if c == "k"]
    for a, b in zip(hits, hits[1:]):
        if 1 < b - a < KICK_ROWS:
            rows[b - 1] = "="
    return ["".join(rows[i:i + BAR]) for i in range(0, len(rows), BAR)]


TRACKS = [pad(0), demo.drums(*kick_off(song_of(kick_bar))), demo.drums(*song_of(snare_bar)), demo.drums(*song_of(hat_bar)), song_of(bass_bar), pad(1), pad(2),
          song_of(vox_a_bar), song_of(vox_i_bar), song_of(stab_bar), song_of(bell_bar), song_of(lead_bar)]
TRACKS[2][START["build"] + 3] = " ".join(demo.ROLL).replace("A-3", "C-4")  # the roll into the drop
MELODIC = (0, 4, 5, 6, 7, 8, 9, 10, 11)


def frozen_bytes():
    """Memory of the renderings by the core's own sum (freeze_shape in amiga-hybrid/core/hy_freeze.s): per instrument
    (number, renderings, bytes of each, two sides)."""
    out = []
    for number, (tenths, low, high) in FREEZE.items():
        p = INSTRUMENTS[number - 1]
        sides = p.get(37, 0) >= 2 and p.get(39, 0) > 0 and p.get(13, 0) < 4 and not (p.get(40, 0) and p.get(12, 0) & 1)
        out.append((number, (high - low + 2) // 5 + 1, 8 + tenths * 5 * disk.BLOCK * 2 * (2 if sides else 1), sides))
    return out


def song():
    for t, bars in enumerate(TRACKS):
        assert len(bars) == BARS, (t, len(bars))
    # the demo song's cell reader reads these from its module; the song starts again at row 0
    demo.ROWS, demo.RESTART_ROW, demo.DEFAULT_INSTRUMENT = BARS * BAR // 12, 0, DEFAULT_INSTRUMENT
    tracks = [demo.cells(t, bars) for t, bars in enumerate(TRACKS)]
    lead = tracks[11]
    lead[next(r for r, c in enumerate(lead) if 0 < c[0] < 97)][1] = LEAD_NUMBER  # once: a second number would undo the cutoff moves
    assert next(r for r, c in enumerate(lead) if c[1]) == LEAD_CUTOFF[0][0]
    lead_moves(lead)
    for t in MELODIC:
        assert not demo.held(tracks[t])[1], "track %d holds a note into the loop" % t
    for number, (tenths, low, high) in FREEZE.items():  # pad, stab and bell stay inside their renderings; bass and voices leave them on purpose
        notes = {c[0] for t, d in enumerate(DEFAULT_INSTRUMENT) if d == number for c in tracks[t] if 0 < c[0] < 97}
        assert number in (8, 9, 10) or (min(notes) >= low and max(notes) <= high), (number, min(notes), max(notes))
    patterns = [(ROWS, [[bytes(c) for c in track[p * ROWS:(p + 1) * ROWS]] for track in tracks]) for p in range(BARS * BAR // ROWS)]
    effects, switches = bytearray(EFFECTS), SWITCHES
    if VARIANT:  # measuring only, never the song file: "fx" is the song without its compressor, "dry" also without delays and reverb
        assert out_is_scratch(), "HYB_VARIANT needs an output path outside the songs"
        effects[21] = 0
        switches &= 0xFF if VARIANT == "fx" else 0xF0
    data = bytearray(disk.song_file(PANS, range(len(patterns)), 0, patterns, [(0, patch(values), SAMPLES[n + 1], 0) if n + 1 in SAMPLES else (1, patch(values), b"", 0)
                                     for n, values in enumerate(INSTRUMENTS)],
                                    bytes(effects), switches, SPEED, TEMPO))
    table = struct.unpack_from(">I", data, 0x2C)[0]
    for number in SAMPLES:  # the hits are stored at the mix rate: the base note plays them as rendered
        struct.pack_into(">H", data, table + (number - 1) * 24 + 2, 28604)
    for number, (tenths, low, high) in FREEZE.items():  # kind 3, length, note range (entry bytes 0, 2, 8, 9)
        entry = table + (number - 1) * 24
        assert data[entry] == 1
        data[entry], data[entry + 2], data[entry + 8], data[entry + 9] = 3, tenths, low, high
    return bytes(data), tracks


if __name__ == "__main__":
    data, tracks = song()
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    with open(out, "wb") as f:
        f.write(data)
    shapes = frozen_bytes()
    print(out, len(data), "bytes; longest held note in rows per track:", [demo.held(t)[0] for t in tracks])
    print("frozen renderings (instrument, count, bytes each, two sides):", shapes, "total", sum(n * size for _, n, size, _ in shapes), "bytes")

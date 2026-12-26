#!/usr/bin/env python3.11
"""Write "Acid Grit", a 38 second demo of the acid voice's Grit (public/data/songs/amiga-hybrid/acid-grit.hyb).

  python3.11 tools/amiga-hybrid-acid-grit-demo.py [OUT.hyb]

A minor, 152 BPM (6 ticks a row, 470 samples a tick at 28604 Hz), 48 bars = 24 patterns of 32 rows: the four parts below, then two long filter sweeps of twelve bars. Four parts of six bars
(9.5 s each), the same line in each: 0 the clean acid voice of "Awake", 6 "Screaming", 12 "Squelchy", 18 "Fuzz with room".
Three tracks: acid, kick, hats. In every part the knobs of the acid voice are turned (KNOBS). Cell text, drum patches and writer are those of tools/amiga-hybrid-demo-song.py.
The same input gives the same bytes.
"""
import importlib.util, os, struct, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("hybrid_demo_song", os.path.join(ROOT, "tools/amiga-hybrid-demo-song.py"))
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)
disk, patch = demo.disk, demo.patch

OUT = os.path.join(ROOT, "public/data/songs/amiga-hybrid/acid-grit.hyb")
SPEED, TEMPO, BAR, ROWS = 6, 470, 16, 32

# ---- the acid presets. Bytes: 0 volume, 4 send to delay 1, 6 send to reverb, 13 cutoff, 14 resonance, 15 envelope
# modulation, 16 decay, 17 accent, 19 drive (before the ladder), 21 oversampling, 22 grit (after the ladder).
# Grit is a gain of 64^(byte/255) into the saturation: near 227 it is the Distortion of the app's 303 songs (accents 6 to 8 dB
# over the body), 255 is fuzz with the accents 4 dB over the body. Drive and Grit hold the loudness of the line (2026-12-26).
# Mix round 1 (owner 2026-12-25: "the echo tales are almost as loud as the original 303", "the drums drown"): a send byte is the
# level of the first echo (byte / 256 of the dry line, measured), so the sends are 22 at most (21 dB under the line; the fuzz part
# had 75 = 11 dB under it, and all returns together 6 dB under it), and the feedback is a quarter (12 dB a repeat, was 8.6).
CLEAN = {**demo.ACID_PATCH, 0: 197, 4: 14}  # the voice of "Awake"
PRESETS = {
    # 2026-12-26: Drive and Grit hold the loudness now (tab_drivemake, tab_grit), so every preset has about the volume of the clean voice
    # (all four lines within 0.5 dB rms, measured), and Grit means the gain of a line that Drive does not make hotter: Squelchy 160 is 197 now.
    # Screaming and Fuzz with room had 10 dB more into the shaper than the knob has now: that was the square with no sweep.
    # Fitted 2026-12-25 to the whole 303 chain of "Kiln Fever" (DB303 into Distortion .7) by spectrogram distance: that chain
    # clips the accents flat and stays bright, so the filter is far open and the drive full. Cutoff 140 was 6 to 10 dB short above 2.5 kHz.
    # Round 5: Envelope Modulation 255 with Drive 255 left the Cutoff knob 4.4 dB of room; the filter screams only when it is not
    # pressed flat before it, so Drive 160 and Envelope Modulation 120 (24 dB of room for the Cutoff knob, measured in round 2), Resonance up.
    "Screaming": {**CLEAN, 0: 204, 4: 22, 6: 22, 13: 221, 14: 235, 15: 120, 16: 109, 17: 255, 19: 160, 21: 1, 22: 255},
    "Squelchy": {**CLEAN, 0: 213, 4: 16, 6: 16, 13: 80, 14: 240, 15: 240, 16: 42, 17: 240, 19: 160, 22: 197},
    "Fuzz with room": {**CLEAN, 0: 214, 4: 22, 6: 44, 13: 118, 14: 205, 15: 150, 16: 115, 17: 215, 19: 255, 22: 255},
}
# Drums (owner 2026-12-26 on the synthesised ones: "like someone hitting a plastic bucket", "make them sound like this:
# public/data/songs/devilbox/303-dirty/Tidal Lathe (Dirty).dbx"): the TR-909 of that song through its drum character lofiHouse,
# rendered by tools/amiga-hybrid-303-drum-kit.ts into tools/amiga-hybrid-drum-kits/lofiHouse-tr909-a (kick tuned to A, 55 Hz) and held
# here as sample instruments. Bytes: 10, 11 hold the level, 12 interpolation, 13 base note C-4. Levels by the measured lanes.
HIT = {1: 128, 10: 255, 11: 255, 12: 1, 13: 49}
KICK = {**HIT, 0: 80}
HAT = {**HIT, 0: 32}
KIT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "amiga-hybrid-drum-kits", "lofiHouse-tr909-a")
SAMPLES = {number: open(os.path.join(KIT, name + ".s8"), "rb").read() for number, name in ((5, "kick"), (6, "closed-hat"))}  # instrument number: hit
# The two long sweeps start from these: Cutoff nearly closed, Resonance high, little envelope, short decay.
SWEEPS = [{**PRESETS["Screaming"], 13: 8, 14: 235, 15: 50, 16: 50}, {**PRESETS["Squelchy"], 13: 0, 14: 245, 15: 50, 16: 42, 19: 150, 21: 1}]
INSTRUMENTS = [(2, CLEAN), *((2, p) for p in PRESETS.values()), (1, KICK), (1, HAT), *((2, p) for p in SWEEPS)]
PANS = (128, 128, 165)
# Delay 1: three rows left, four right (units of 128 samples). Reverb with a short pre-delay.
EFFECTS = patch({0: 66, 1: 88, 2: 64, 8: 175, 9: 165, 10: 90, 16: 255, 17: 150, 26: 20})[:32]
SWITCHES = 0x15  # delay 1, reverb, soft limit

# ---- the line: five bars and a bar that lets the room ring. %s is the instrument of the part ----
L1 = "A-2!%s = A-2 E-3~ = A-2 C-3! = | A-2 A-3~ G-3 = E-3! D-3~ C-3 ="
L2 = "A-2 A-2! = C-3 A-3~ = G-2! G-3~ | = E-3 D-3! D-3 C-3~ A-2 G-2! ="
L3 = "F-2! = F-2 C-3~ F-3 = A-3! = | G-2 = G-2! D-3~ G-3 = B-3! D-4~"
L4 = "A-2! A-3 A-2 C-4! B-3~ A-3 = E-3 | A-2 G-3! E-3~ = D-3 C-3! A-2~ ="
L5 = "A-2! = A-2 E-3~ = A-2 C-3! = | A-3! G-3~ E-3 = C-3! D-3~ E-3 A-2~"
TAIL = "= - - - - - - - - - - - - - - -"
part = lambda inst: [L1 % inst, L2, L3, L4, L5, TAIL]
sweep = lambda inst: [L1 % inst, L2] + [L1 % "", L2] * 5  # twelve bars of one steady riff
ACID = part("") + part("/2") + part("/3") + part("/4") + sweep("/7") + sweep("/8")
K, H, NONE = "k...k...k...k...", "..c...c...c...c.", "." * 16
DRUM = {"k": "C-4/5", "c": "C-4/6v40", ".": "-"}
drums = lambda *bars: [" ".join(DRUM[c] for c in bar) for bar in bars]
KICKS = drums(*[K, K, K, K, K, NONE] * 4 + [K] * 24)
HATS = drums(*[NONE, H, H, H, H, NONE] * 4 + [NONE, NONE] + [H] * 22)
TRACKS = [ACID, KICKS, HATS]

# The knobs, played as on a real 303 (owner 2026-12-25: "the 303 never sweeps the knobs during the songs", "to make the 303 shine more
# than cutoff needs to be swept"): per part, patch byte -> (bar in the part, value), see demo.knob_moves. The instrument number at the
# start of a part loads its preset; the knobs leave it in the next row. Each part plays other knobs. Measured: with all of Screaming
# (Envelope Modulation 255, Drive 255, Grit 204) the voice is so far into the saturation that Cutoff 0 to 255 moves the level above
# 2 kHz by 4.4 dB only, and Envelope Modulation and Accent by under 0.5 dB; with Envelope Modulation 120 and Drive 160 it is 24 dB.
# So that part starts tame and is turned up to the preset: Cutoff, Envelope Modulation, Drive and Grit together.
KNOBS = [
    {13: [(0, 40), (4, 235), (4.5, 235), (4.75, 90), (5, 200)], 14: [(0, 160), (2, 195), (4, 250), (5, 250)], 15: [(0, 112), (3, 112), (5, 190)]},
    {13: [(0, 10), (4, 221), (5, 221)], 15: [(0, 100), (2, 100), (4.5, 255), (5, 255)], 19: [(0, 150), (2, 150), (4.5, 255), (5, 255)],
     22: [(0, 140), (2, 140), (4.5, 204), (5, 204)], 14: [(0, 220), (4, 220), (4.5, 90), (4.75, 255), (5, 220)], 16: [(0, 60), (3, 109), (4, 109), (5, 230)]},
    {16: [(0, 42), (4, 210), (5, 210)], 13: [(0, 40), (4, 200), (4.5, 200), (4.75, 20), (5, 170)], 15: [(0, 150), (4, 255), (5, 255)],
     17: [(0, 140), (3, 240), (5, 240)]},
    {22: [(0, 126), (2, 126), (4.5, 255), (5, 255)], 13: [(0, 20), (4, 220), (5, 220)], 19: [(0, 150), (3, 150), (4.5, 255), (5, 255)],
     15: [(0, 60), (4, 150), (5, 150)], 14: [(0, 205), (3, 205), (3.5, 255), (4, 140), (4.5, 255), (5, 205)]},
]
# Two long sweeps, one knob at a time (owner 2026-12-25: "i hear no long filter sweeps yet"), bars 24 to 36 and 36 to 48: Cutoff from
# nearly closed to fully open, then Envelope Modulation and Decay open, then the scream is held at the top.
SWEEP_KNOBS = {
    7: {13: [(24, 8), (31, 255), (36, 255)], 15: [(24, 50), (31, 50), (33.5, 255), (36, 255)], 16: [(24, 50), (31, 50), (33.5, 220), (36, 220)]},
    8: {13: [(36, 0), (44, 255), (48, 255)], 15: [(36, 50), (44, 50), (46, 255), (48, 255)], 16: [(36, 42), (44, 42), (46, 210), (48, 210)]},
}


def song(presets=None, effects=EFFECTS, switches=SWITCHES, knobs=True):
    """presets: other patches for the four acid instruments; knobs=False: nobody turns them (both for measurements)."""
    demo.ROWS, demo.RESTART_ROW, demo.DEFAULT_INSTRUMENT = 2 * ROWS, 0, (None, None, None)  # the cell reader counts 12 of these
    tracks = [demo.cells(t, bars) for t, bars in enumerate(TRACKS)]
    assert not demo.held(tracks[0])[1], "the acid track holds a note into the loop"
    acid = presets or [values for kind, values in INSTRUMENTS[:4]]
    for part, moves in enumerate(KNOBS if knobs else []):  # a part lasts six bars
        behind = demo.knob_moves(tracks[0][:(part + 1) * 6 * BAR], dict(enumerate(acid, 1)), {p: [(part * 6 + b, v) for b, v in line] for p, line in moves.items()})
        assert behind < 8, "part %d: a knob is behind its line for %d rows" % (part, behind)
    for (number, moves), rows in zip(SWEEP_KNOBS.items() if knobs else [], (36, 48)):
        behind = demo.knob_moves(tracks[0][:rows * BAR], {**dict(enumerate(acid, 1)), 7: SWEEPS[0], 8: SWEEPS[1]}, moves)
        assert behind < 8, "sweep %d: a knob is behind its line for %d rows" % (number, behind)
    patterns = [(ROWS, [[bytes(c) for c in track[p * ROWS:(p + 1) * ROWS]] for track in tracks]) for p in range(24)]
    instruments = [(2, patch(values), b"", 0) for values in acid] + [(0, patch(KICK), SAMPLES[5], 0), (0, patch(HAT), SAMPLES[6], 0)] + [(2, patch(values), b"", 0) for values in SWEEPS]
    data = bytearray(disk.song_file(PANS, range(24), 0, patterns, instruments, effects, switches, SPEED, TEMPO))
    table = struct.unpack_from(">I", data, 0x2C)[0]
    for number in SAMPLES:  # a hit plays at its own rate on the base note
        struct.pack_into(">H", data, table + (number - 1) * 24 + 2, 28604)
    return bytes(data)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    data = song()
    with open(out, "wb") as f:
        f.write(data)
    print(out, len(data), "bytes")

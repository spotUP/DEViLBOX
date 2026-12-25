#!/usr/bin/env python3.11
"""Write "Acid Grit", a 38 second demo of the acid voice's Grit (public/data/songs/amiga-hybrid/acid-grit.hyb).

  python3.11 tools/amiga-hybrid-acid-grit-demo.py [OUT.hyb]

A minor, 152 BPM (6 ticks a row, 470 samples a tick at 28604 Hz), 24 bars = 12 patterns of 32 rows. Four parts of six bars
(9.5 s each), the same line in each: 0 the clean acid voice of "Awake", 6 "Screaming", 12 "Squelchy", 18 "Fuzz with room".
Three tracks: acid, kick, hats. Cell text, drum patches and writer are those of tools/amiga-hybrid-demo-song.py.
The same input gives the same bytes.
"""
import importlib.util, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("hybrid_demo_song", os.path.join(ROOT, "tools/amiga-hybrid-demo-song.py"))
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)
disk, patch = demo.disk, demo.patch

OUT = os.path.join(ROOT, "public/data/songs/amiga-hybrid/acid-grit.hyb")
SPEED, TEMPO, BAR, ROWS = 6, 470, 16, 32

# ---- the acid presets. Bytes: 0 volume, 4 send to delay 1, 6 send to reverb, 13 cutoff, 14 resonance, 15 envelope
# modulation, 16 decay, 17 accent, 19 drive (before the ladder), 21 oversampling, 22 grit (after the ladder).
# Grit is a gain of 256^(byte/255) into the saturation: near 160 it is the Distortion of the app's 303 songs (accents 7 to 8 dB
# over the body), 228 is fuzz. It also makes the voice louder, so the volumes come down to that of the clean one (measured,
# row ACID-GRIT of thoughts/spot/todos.md; at 2.5 times these volumes the three sit at -22 dBFS).
CLEAN = {**demo.ACID_PATCH, 0: 160}  # the voice of "Awake"
PRESETS = {
    "Screaming": {**CLEAN, 0: 24, 4: 45, 6: 35, 13: 140, 14: 250, 15: 205, 16: 85, 17: 255, 19: 200, 21: 1, 22: 172},
    "Squelchy": {**CLEAN, 0: 28, 4: 25, 6: 25, 13: 80, 14: 240, 15: 240, 16: 42, 17: 240, 19: 160, 22: 160},
    "Fuzz with room": {**CLEAN, 0: 16, 4: 75, 6: 120, 13: 118, 14: 205, 15: 150, 16: 115, 17: 215, 19: 255, 22: 228},
}
KICK = {**demo.KICK, 0: 36}
HAT = {**demo.HAT, 0: 34}
INSTRUMENTS = [(2, CLEAN), *((2, p) for p in PRESETS.values()), (1, KICK), (1, HAT)]
PANS = (128, 128, 165)
# Delay 1: three rows left, four right (units of 128 samples). Reverb with a short pre-delay.
EFFECTS = patch({0: 66, 1: 88, 2: 95, 8: 175, 9: 165, 10: 90, 16: 255, 17: 150, 26: 20})[:32]
SWITCHES = 0x15  # delay 1, reverb, soft limit

# ---- the line: five bars and a bar that lets the room ring. %s is the instrument of the part ----
L1 = "A-2!%s = A-2 E-3~ = A-2 C-3! = | A-2 A-3~ G-3 = E-3! D-3~ C-3 ="
L2 = "A-2 A-2! = C-3 A-3~ = G-2! G-3~ | = E-3 D-3! D-3 C-3~ A-2 G-2! ="
L3 = "F-2! = F-2 C-3~ F-3 = A-3! = | G-2 = G-2! D-3~ G-3 = B-3! D-4~"
L4 = "A-2! A-3 A-2 C-4! B-3~ A-3 = E-3 | A-2 G-3! E-3~ = D-3 C-3! A-2~ ="
L5 = "A-2! = A-2 E-3~ = A-2 C-3! = | A-3! G-3~ E-3 = C-3! D-3~ E-3 A-2~"
TAIL = "= - - - - - - - - - - - - - - -"
part = lambda inst: [L1 % inst, L2, L3, L4, L5, TAIL]
ACID = part("") + part("/2") + part("/3") + part("/4")
K, H, NONE = "k...k...k...k...", "..c...c...c...c.", "." * 16
DRUM = {"k": "A-1/5", "c": "C-6/6v24", ".": "-"}
drums = lambda *bars: [" ".join(DRUM[c] for c in bar) for bar in bars]
KICKS = drums(*[K, K, K, K, K, NONE] * 4)
HATS = drums(*[NONE, H, H, H, H, NONE] * 4)
TRACKS = [ACID, KICKS, HATS]


def song(presets=None, effects=EFFECTS, switches=SWITCHES):
    """presets: other patches for the four acid instruments (measurements)."""
    demo.ROWS, demo.RESTART_ROW, demo.DEFAULT_INSTRUMENT = ROWS, 0, (None, None, None)
    tracks = [demo.cells(t, bars) for t, bars in enumerate(TRACKS)]
    assert not demo.held(tracks[0])[1], "the acid track holds a note into the loop"
    patterns = [(ROWS, [[bytes(c) for c in track[p * ROWS:(p + 1) * ROWS]] for track in tracks]) for p in range(12)]
    acid = presets or [values for kind, values in INSTRUMENTS if kind == 2]
    instruments = [(2, patch(values), b"", 0) for values in acid] + [(1, patch(KICK), b"", 0), (1, patch(HAT), b"", 0)]
    return disk.song_file(PANS, range(12), 0, patterns, instruments, effects, switches, SPEED, TEMPO)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else OUT
    data = song()
    with open(out, "wb") as f:
        f.write(data)
    print(out, len(data), "bytes")

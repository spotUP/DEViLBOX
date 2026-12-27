#!/usr/bin/env python3.11
"""Write the pad curves of Up Rough Ting: up-rough-ting/core/ur_curves.h (included by ur_kit.c) and, for the plots,
src/engine/upRoughTing/upRoughTingTables.ts.

  python3.11 tools/up-rough-ting-tables.py

The points in LEVEL, VELOCITY, ATTACK, RELEASE and KEY_RELEASE_64 are measurements of Kevin Morrill, ep-series-sysex (MIT),
docs/measured-curves.md, made on an EP-133 with OS 2.5.1. That the EP-40 has the same curves is an assumption. Every value
between or outside the points is interpolated here, not measured. Checked by src/engine/upRoughTing/__tests__/upRoughTingPlay.test.ts.
"""
import math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SLICE = 32 * 124 / 3546895  # seconds: the Hybrid core moves an envelope once in 32 samples at Paula period 124

LEVEL = [(10, -47), (21, -39), (40, -28), (60, -18), (82, -10), (100, -6), (130, -2), (160, -1), (200, -0.5)]  # dB; 100 = the sound as it is
VELOCITY = [(8, -21.2), (16, -15.4), (32, -9.8), (46, -6.9), (64, -4.5), (79, -3.0), (96, -1.7), (112, -0.8), (127, 0)]  # dB
# ms from 10 to 90 percent. The measured 255 = 73 ms is left out: its 250 ms kick was too short for the ramp, says the source.
ATTACK = [(0, 2), (64, 12), (160, 61)]
# Seconds from the note on. 0 is "about 20 ms". Above 128 the source's law, (byte / 70) ^ 2; its 254 is 13.2 s.
RELEASE = [(0, 0.02), (16, 0.04), (32, 0.23), (48, 0.48), (64, 0.84), (96, 1.89), (128, 3.25), (254, (254 / 70) ** 2)]
KEY_RELEASE_64 = 0.145  # seconds from the note off; the one point there is, so the shape is taken from RELEASE


def line(points, x):
    """Straight between the points, and on along the first or last piece."""
    i = next((i for i in range(1, len(points) - 1) if x <= points[i][0]), len(points) - 1)
    (x0, y0), (x1, y1) = points[i - 1], points[i]
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0)


def ratio(db):
    return 10 ** (db / 20)


def slices(byte):
    """The time table of the Hybrid core: tab_env, from tools/amiga-hybrid-tables.py."""
    return 1 + round(9000 * (byte / 255) ** 2)


def rise(byte):
    """Slices between the steps that pass 10 and 90 percent."""
    n = slices(byte)
    return (9 * n + 9) // 10 - (n + 9) // 10


def nearest(count, want):
    return min(range(256), key=lambda b: abs(count(b) - want))


roots = lambda points: [(x, math.sqrt(y)) for x, y in points]
fall = [line(roots(RELEASE), b) ** 2 for b in range(255)]
level = [0] + [round(16384 * ratio(line(LEVEL, v) + 6)) for v in range(1, 201)]
velocity = [0] + [round(32768 * ratio(line([(math.log2(v), db) for v, db in VELOCITY], math.log2(v)))) for v in range(1, 128)]
attack = [nearest(rise, line(roots(ATTACK), b) ** 2 / 1000 / SLICE) for b in range(256)]
# From the note on, and the core's fall begins behind the attack: less the slices of the shortest one
release = [nearest(slices, t / SLICE - slices(attack[0])) for t in fall] + [255]
key_release = [nearest(slices, max(0.02, t * KEY_RELEASE_64 / 0.84) / SLICE) for t in fall] + [255]


def rows(values):
    return ",\n".join("  " + ", ".join(map(str, values[i:i + 16])) for i in range(0, len(values), 16))


HEAD = "Written by tools/up-rough-ting-tables.py, which names the measured points: Kevin Morrill, ep-series-sysex (MIT), on an EP-133."
with open(os.path.join(ROOT, "up-rough-ting/core/ur_curves.h"), "w") as f:
    f.write(f"/* {HEAD} */\n")
    for kind, name, note, values in (
        ("unsigned short", "ur_level_curve", "Amplitude 0 to 200; 16384 = the sound as it is", level),
        ("unsigned short", "ur_velocity_curve", "velocity 0 to 127; 32768 = full", velocity),
        ("unsigned char", "ur_attack_curve", "Attack to the time byte of the Hybrid core", attack),
        ("unsigned char", "ur_release_curve", "Release of a one-shot to its time byte, from the note on", release),
        ("unsigned char", "ur_key_release_curve", "Release of Key and Legato to its time byte, from the note off", key_release),
    ):
        f.write(f"/* {note} */\nstatic const {kind} {name}[{len(values)}] = {{\n{rows(values)}\n}};\n")
with open(os.path.join(ROOT, "src/engine/upRoughTing/upRoughTingTables.ts"), "w") as f:
    f.write(f"/** {HEAD}\n * Attack and Release, 0 to 255, to the time byte of the Hybrid core, and Amplitude, 0 to 200, 16384 = the sound as it is: the tables of up-rough-ting/core/ur_curves.h. */\n")
    for name, values in (("TING_ATTACK", attack), ("TING_RELEASE", release), ("TING_KEY_RELEASE", key_release), ("TING_LEVEL", level)):
        f.write(f"export const {name}: readonly number[] = [\n{rows(values)},\n];\n")

#!/usr/bin/env python3.11
"""Write the tables of the Amiga hybrid player's core, amiga-hybrid/core/hy_tables.i (included by hy_core.s), and the
highest value of every parameter byte also as C, amiga-hybrid/core/hy_limits.h (included by hy_validate.c).

  python3.11 tools/amiga-hybrid-tables.py

Every formula is here and nowhere else. Checked by src/engine/__tests__/amigaHybridCore.test.ts.
The three time tables count control slices of the 28604 Hz mode: 18 per block of 572 samples.
"""
import cmath, math, os

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "amiga-hybrid/core/hy_tables.i")
LIMITS_OUT = os.path.join(os.path.dirname(OUT), "hy_limits.h")
SLICES = 3546895 / 124 / 572 * 18  # per second, 900.1
ENV_FULL = 255 * 0x808080  # hy_core.s
BYTES = range(256)
# Damping x 256 at resonance 0 and 255, for low, band and high pass. Between them no input can push the filter
# output past 4 times full scale, which is what the post loops leave room for; hy_core.s adds a little above position 255.
DAMPING = ((256, 92), (256, 104), (240, 160))


def wave(shape, i):
    p = i / 256
    return round(32767 * (math.sin(2 * math.pi * p), 1 - 4 * abs((p + 0.25) % 1 - 0.5), 2 * p - 1, 1 if p < 0.5 else -1)[shape])


# Oscillator tables, plan section 5.4: one cycle in 2048 words, peak 8192 at most, so that a pulse (two saw reads) plus
# oscillator 2 stays inside a word. A step with z leading zeros is below 2^(32-z): 2^(z-1) harmonics never fold back.
STEEP = 8192 * math.pi / 4  # a square cut to its first harmonic peaks 4 / pi above its level, the worst of saw and square
WAVES = (
    ([2 ** (z - 1) for z in range(1, 11)], lambda n: -2 / math.pi / n * STEEP),  # rising saw
    ([1] + [2 ** (z - 1) for z in range(3, 11)], lambda n: 4 / math.pi / n * STEEP * (n & 1)),  # square
    ([1] + [2 ** (z - 1) for z in range(3, 8)], lambda n: 8 / math.pi ** 2 / n ** 2 * (-1) ** (n // 2) * 8192 * (n & 1)),  # triangle
    ([1], lambda n: 8192),  # sine
)


def noise():
    x, out = 1, []
    for _ in range(2048):
        x = (x * 1664525 + 1013904223) % 2 ** 32
        out.append(round(((x >> 16) / 65535 * 2 - 1) * 8192))
    return out


def oscillators():
    """tab_octave: the table number for [wave][leading zeros of the step]; tab_waves: the tables."""
    picks, words, count = [], [], 0
    for harmonics, level in WAVES:
        picks += [count + max(0, sum(h <= 2 ** max(0, z - 1) for h in harmonics) - 1) for z in range(32)]
        for top in harmonics:
            words += [round(sum(level(n) * math.sin(2 * math.pi * (n * i % 2048) / 2048) for n in range(1, top + 1))) for i in range(2048)]
        count += len(harmonics)
    words += noise()
    assert max(map(abs, words)) <= 8192
    return picks + [count] * 32, words


# Acid voice, plan section 5.6. The stages have two bits of room, so 24000 is the 6000 of the plan. The saturation is
# steeper than unity by 6000 / BEND, so that resonance RING times the edge of oscillation still fits the table's input.
BEND, RING = 4500, 1.2
OCTAVE_DOWN = 32  # with oversampling the ladder runs twice per sample: the same cutoff is one octave further down in the table
LADDER_STEPS = [256 * (1 - math.exp(-2 ** ((i - 255) / 32))) for i in range(-OCTAVE_DOWN, 257)]  # 32 steps per octave, as one-pole steps x 256
LADDER = LADDER_STEPS[OCTAVE_DOWN:]
# With oversampling the feedback goes through a high pass, as in the real filter: 1/64 per sample, 72 Hz. Without it the resonance
# takes the bass away while the filter is open, and a note starts 7 dB too soft against DB303 (measured 2026-12-25).
FEEDBACK_PASS = 1 / 128
TWICE_TOP = 5.0  # highest edge there: 48000 x resonance + 8192 x level stays inside tab_ladder


def cutoff(i):
    """tan(pi x frequency / mix rate) of filter position i. Up to 255 these are the 32 steps per octave the player always had,
    4767 Hz at 255; from there the same steps go on, to 12.1 kHz at 298. One more entry for the interpolation."""
    f = 2 ** ((i - 255) / 32)
    return f / 2 / math.sqrt(1 - f * f / 4) if i <= 255 else math.tan(math.pi / 6 * f)


def edge(g, high_pass=0, top=4.0):
    """The resonance x 1024 at which four stages of step g / 256 and the one step of delay start to oscillate, `top` at most:
    the inverse of the loop's gain at the frequency it turns around. `high_pass`: share per step of the one in the feedback."""
    stage = lambda w: g / 256 / (1 - (1 - g / 256) * cmath.exp(-1j * w))
    back = lambda w: (1 - cmath.exp(-1j * w)) / (1 - (1 - high_pass) * cmath.exp(-1j * w)) if high_pass else 1
    low, high = 1e-9, math.pi
    for _ in range(60):
        w = (low + high) / 2
        low, high = (w, high) if 4 * cmath.phase(stage(w)) - w + cmath.phase(back(w)) > -math.pi else (low, w)
    return min(1024 * top, 1024 / abs(stage(low)) ** 4 / abs(back(low)))


def limits(size, used, special):
    """Highest value of each byte of a block, plan section 9. A reserved byte has 0. Values above it read outside a table."""
    return [special.get(i, 255) if i in used else 0 for i in range(size)]


# Unison, plan section 5.4: oscillators lie in pairs around the note. The outer pair is as far away as the setting says;
# uneven distances keep the pairs from beating together.
UNISON_CENTS = 100
UNISON_PAIRS = (1,), (1, .38), (1, .57, .18)
# Start phases in 1/64 cycle for 2 to 7 oscillators: a pair starts at minus and plus the phase, so that the sum starts at 0;
# chosen so that no low harmonic starts far above or below its later level. A place that is not used has that of 7.
UNISON_PHASES = (31, 23, 29), (12, 23, 29), (21, 22, 29), (25, 26, 29), (20, 17, 28), (23, 23, 29)
LIMITS = (
    limits(48, range(28), {12: 7, 13: 96, 14: 2, 25: 3})  # sample voice
    + limits(48, range(48), {12: 7, 13: 12, 15: 4, 20: 2, 31: 3, 37: 7, 38: UNISON_CENTS})  # subtractive voice; waves 5 to 12 are the wavetables of the song
    + limits(48, range(22), {12: 1, 21: 1})  # acid voice
    + limits(32, (0, 1, 2, 4, 5, 6, *range(8, 15), *range(16, 30)), {})  # effect block
)
OCTAVE, OSCILLATORS = oscillators()
TABLES = [
    ("tab_pitch", "w", "2^(i/768) x 32768: one octave in 1/64 semitones", [round(32768 * 2 ** (i / 768)) for i in range(768)]),
    ("tab_cutoff", "l", "filter: tan(pi x frequency / mix rate) x 2^24, 32 steps per octave, 4767 Hz at 255 and 12.1 kHz at 298", [round(2 ** 24 * cutoff(i)) for i in range(300)]),
    ("tab_damping", "w", "filter damping x 256: low, band, high pass", [round(a + (b - a) * i / 255) for a, b in DAMPING for i in BYTES]),
    ("tab_drive", "w", "drive x 64: 1 to 32 times", [round(64 * 32 ** (i / 255)) for i in BYTES]),
    ("tab_lfo", "w", "sine, triangle, saw, square", [wave(s, i) for s in range(4) for i in BYTES]),
    ("tab_lforate", "l", "phase per slice: 0.05 to 25.6 Hz", [round(0.05 * 512 ** (i / 255) / SLICES * 2 ** 32) for i in BYTES]),
    ("tab_env", "l", "envelope step per slice: the full range in 1 + 9000 x (i/255)^2 slices", [math.ceil(ENV_FULL / (1 + round(9000 * (i / 255) ** 2))) for i in BYTES]),
    ("tab_fall", "w", "acid voice: share x 65536 of a level that goes per slice: 1/150 is left after the time of tab_env", [round(65536 * (1 - math.exp(-5 / (1 + 9000 * (i / 255) ** 2)))) for i in BYTES]),
    ("tab_shape", "w", "saturation: tanh of -4 to 4; the label is the middle", [round(32767 * math.tanh(i / 512)) for i in range(-2048, 2048)]),
    ("tab_ladderstep", "w", "acid voice: step of the four stages x 65536, 32 steps per octave; the label is position 0", [round(256 * g) for g in LADDER_STEPS]),
    ("tab_ladderedge", "w", f"acid voice: resonance x 1024 for byte 255, {RING} times where the ladder starts to oscillate", [math.floor(edge(g) * RING * BEND / 6000) for g in LADDER]),
    ("tab_ladderedgetwice", "w", "acid voice with oversampling: the same for two steps per sample and the high pass in the feedback",
     [math.floor(edge(g, FEEDBACK_PASS, TWICE_TOP) * RING * BEND / 6000) for g in LADDER_STEPS[:257]]),
    ("tab_ladderdrive", "w", "acid voice: level into the saturation x 4096, 1/8 to 1 of its bend", [round(4096 * BEND / 6000 * 8 ** (i / 255 - 1)) for i in BYTES]),
    ("tab_soft", "w", "soft limit: tanh of 0 to 4", [round(32767 * math.tanh(i / 256)) for i in range(1024)]),
    ("tab_limits", "b", "highest value of every patch byte of the three kinds of voice, then of the effect block; 0 = reserved", LIMITS),
    ("tab_unison", "w", "unison: 2^(cents / 1200) - 1, x 2^20, for 0 to 100 cents; one pair, two pairs, three pairs",
     [round((2 ** (c * part / 1200) - 1) * 2 ** 20) for pairs in UNISON_PAIRS for part in pairs for c in range(UNISON_CENTS + 1)]),
    ("tab_unisonphase", "w", "unison: start phases x 65536, three for each of 2 to 7 oscillators", [p * 1024 for row in UNISON_PHASES for p in row]),
    ("tab_unisonlevel", "w", "unison: 32768 / sqrt(oscillators), 0 to 7", [0, 32767] + [round(32768 / math.sqrt(n)) for n in range(2, 8)]),
    ("tab_octave", "b", "number of the oscillator table: 32 leading zero counts for saw, square, triangle, sine, noise", OCTAVE),
    ("tab_waves", "w", "oscillator tables, 2048 words each; from here on out of reach of pc-relative code", OSCILLATORS),
    ("tab_ladder", "l", f"acid voice: saturation, 24000 tanh of input / {BEND} for -65536 to 65520; the label is the middle", [round(24000 * math.tanh(i * 16 / BEND)) for i in range(-4096, 4096)]),
]

with open(OUT, "w") as f:
    f.write("; Generated by tools/amiga-hybrid-tables.py. Do not edit.\n")
    for name, size, what, values in TABLES:
        digits = {"b": 2, "w": 4, "l": 8}[size]
        rows = ["\tdc.%s\t%s\n" % (size, ",".join("$%0*x" % (digits, v & (16 ** digits - 1)) for v in values[i:i + 16])) for i in range(0, len(values), 16)]
        if name in ("tab_shape", "tab_ladder"):
            rows.insert(len(rows) // 2, name + ":\n")
        elif name == "tab_ladderstep":
            rows.insert(OCTAVE_DOWN // 16, name + ":\n")
        else:
            rows.insert(0, name + ":\n")
        f.write("\n; %s\n%s" % (what, "".join(rows)))
with open(LIMITS_OUT, "w") as f:
    f.write("/* Generated by tools/amiga-hybrid-tables.py, the same bytes as tab_limits in hy_tables.i. Do not edit. */\n")
    f.write("static const unsigned char hy_limits[] = {\n%s};\n" % "".join("  %s,\n" % ", ".join(map(str, LIMITS[i:i + 16])) for i in range(0, len(LIMITS), 16)))
print(OUT, LIMITS_OUT)

#!/usr/bin/env python3.11
"""Write the tables of the Amiga hybrid player's core, amiga-hybrid/core/hy_tables.i (included by hy_core.s), and the
highest value of every parameter byte also as C, amiga-hybrid/core/hy_limits.h (included by hy_validate.c),
and the ProTracker periods, hy_periods.h (included by amiga-hybrid-wasm/src/mod_to_hyb.c).

  python3.11 tools/amiga-hybrid-tables.py

Every formula is here and nowhere else. Checked by src/engine/__tests__/amigaHybridCore.test.ts.
The three time tables count control slices of the 28604 Hz mode: 18 per block of 572 samples.
"""
import cmath, math, os, re

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "amiga-hybrid/core/hy_tables.i")
LIMITS_OUT = os.path.join(os.path.dirname(OUT), "hy_limits.h")
PERIODS_OUT = os.path.join(os.path.dirname(OUT), "hy_periods.h")
RATE = 3546895 / 124
SLICES = RATE / 572 * 18  # per second, 900.1
ENV_FULL = 255 * 0x808080  # hy_core.s
BYTES = range(256)
# Damping x 256 at resonance 0 and 255, for low, band and high pass. Between them no input can push the filter
# output past 4 times full scale, which is what the post loops leave room for; hy_core.s adds a little above position 255.
DAMPING = ((256, 92), (256, 104), (240, 160))

PERIOD_NOTE, PERIOD_OCTAVE = 49, 468  # hy_core.s: period 428 is note 49; the first period of tab_periodpitch


def protracker():
    """The 16 rows of 36 periods and the vibrato wave, read from the replayer of ProTracker 2.3D."""
    text = re.sub(r"/\*.*?\*/|//[^\n]*", "", open(os.path.join(os.path.dirname(os.path.dirname(OUT)), "../pt2-replayer-wasm/src/pt2_tables.c")).read(), flags=re.S)
    read = lambda name: [int(v, 0) for v in re.search(name + r"\[[^=]*=\s*{([^}]*)}", text)[1].replace("\n", " ").split(",") if v.strip()]
    periods, vibrato = read("periodTable"), read("vibratoTable")
    assert periods[12] == 428 and len(vibrato) == 32
    return [p for row in range(16) for p in periods[row * 37:row * 37 + 36]], vibrato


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


# Acid voice, plan section 5.6. The stages have two bits of room, so 24000 is the 6000 of the plan; the saturation is
# steeper than unity by 6000 / BEND.
BEND = 4500


def cutoff(i):
    """tan(pi x frequency / mix rate) of filter position i. Up to 255 these are the 32 steps per octave the player always had,
    4767 Hz at 255; from there the same steps go on, to 12.1 kHz at 298. One more entry for the interpolation."""
    f = 2 ** ((i - 255) / 32)
    return f / 2 / math.sqrt(1 - f * f / 4) if i <= 255 else math.tan(math.pi / 6 * f)


# The diode ladder of DB303. Four one-pole stages with these cutoffs, in units of the knob's, are the same
# filter as its four coupled ones; it starts to oscillate at DIODE_TURN times the cutoff, where their phases add up to half a turn.
DIODES = [1 + math.cos(k * math.pi / 8) for k in (1, 3, 5, 7)]
DIODE_TURN = math.sqrt(.5)
# DB303 opens its stages with the level that passes them; a constant factor is within 0.4 dB of that (measured 2026-12-25).
ACID_OPEN, ACID_RING = 1.39, .967
ACID_EDGE = .98  # the nearest the highest resonance comes to the edge of oscillation: the peak is 34 dB there and dies in milliseconds
# Above 6.4 kHz the edge is crossed, to 1.005 at the top: a saw has no harmonics up there for a peak to lift, so under the edge
# the open filter at full resonance was 2 dB quieter than at half resonance and had no peak at all. DB303 sings there (+11 dB
# at 17 kHz). Measured 2026-12-25: 1.005 gives +4 to +7 dB at 12.6 kHz, 1.02 gives +13 dB, 1.04 gives +17 dB (a steady beep).
ACID_SING = .025
# Drive and Grit hold the loudness of the line (owner 2026-12-25, round 6: the clean sections "play very silent" beside the dirt;
# Drive 255 was 15 dB and Grit 255 another 38 dB over clean, and both at the top were a square with no sweep left: accents
# 0.5 dB over the body, 10 dB of movement above 2 kHz, against 5 to 9 dB and 31 dB of DB303 with its overdrive full).
# Drive: 8 times the level into the ladder comes out as 15.3 dB (measured on six patches, 13.8 to 16.6), so the level after
# the ladder takes DRIVE_HOLD of it back, around DRIVE_SAME: the Drive of the voice the owner passed, which keeps its level.
DRIVE_HOLD, DRIVE_SAME = .847, 200
# Grit: the gain into tab_shape, 1 to GRIT_GAIN times, of a line that Drive no longer makes hotter. At the top that is the
# 48 dB over a Drive 0 line that Grit 255 alone had: accents 4 to 5 dB over the body (DB303 overdrive: 5 to 9), and with
# every knob at its top 23 dB of movement above 2 kHz. Then the loudness that gain adds is taken back: a line g times
# hotter comes out g / sqrt(1 + (g / GRIT_KNEE) ^ GRIT_BEND) times louder, within 0.5 dB on six patches (2026-12-26). The knee is set 0.7 dB under that fit at the top: held notes come out up to 4.6 dB hotter than lines.
# Knee 35 left the line quieter with Grit, measured signed on three patches, both rates (2026-12-26): down to -2.4 dB at Grit 255,
# and -3.02 dB in the short stretch the test reads. 28 holds all of them within +1.1 / -1.2 dB.
GRIT_GAIN, GRIT_KNEE, GRIT_BEND = 64, 28, 1.5
ACID_ROWS = 16  # per octave from 200 Hz, 6 octaves


def acid_ladder(octaves, rate):
    """The steps of the four stages x 32768 and the feedback x 48 of the highest resonance, for steps with one sample of delay:
    they are scaled so that the filter oscillates where the real one does. The feedback stays ACID_EDGE of what makes the
    written steps oscillate, at every cutoff: past it the filter whistles a steady tone of its own (owner 2026-12-25: "a flat beep")."""
    steps = lambda s: [1 - math.exp(-s * p) for p in DIODES]
    gain = lambda s, w: math.prod(g / (1 - (1 - g) * cmath.exp(-1j * w)) for g in steps(s))
    phase = lambda s, w: sum(cmath.phase(g / (1 - (1 - g) * cmath.exp(-1j * w))) for g in steps(s)) - w
    w = min(2 * math.pi * 200 * 2 ** octaves * ACID_OPEN * DIODE_TURN / rate, .8 * math.pi)
    low, high = 1e-4, 8.0
    for _ in range(60):
        s = (low + high) / 2
        low, high = (s, high) if phase(s, w) < -math.pi else (low, s)
    if low > 7.9:  # out of reach: the edge of what these stages do
        turn, end = 0.01, math.pi
        for _ in range(60):
            w = (turn + end) / 2
            turn, end = (w, end) if phase(low, w) > -math.pi else (turn, w)
    a, b, c, d = (round(32768 * g) for g in steps(low))
    d = min(d, 2796)  # 768000 x step and 384000 x feedback fit a longword
    turn, end = 0.01, math.pi  # where the steps as written turn half a round, and the feedback that oscillates there
    written = lambda w: math.prod(g / (1 - (1 - g) * cmath.exp(-1j * w)) for g in (a / 32768, b / 32768, c / 32768, d / 32768)) * cmath.exp(-1j * w)
    for _ in range(60):
        w = (turn + end) / 2
        turn, end = (w, end) if cmath.phase(written(w)) < 0 else (turn, w)
    ring = min((.712 + .0433 * octaves + .12 * max(0, octaves - 3)) * ACID_RING, ACID_EDGE + ACID_SING * max(0, octaves - 5)) / abs(written(turn))
    assert 48 * ring < 5500, octaves
    return [a, b, c, d, round(48 * ring)]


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
    + limits(48, (*range(22), 22), {12: 1, 21: 3})  # acid voice; byte 20 and bit 1 of byte 21 did something once and are ignored; 22 is Grit
    + limits(32, (0, 1, 2, 4, 5, 6, *range(8, 15), *range(16, 30)), {})  # effect block
)
OCTAVE, OSCILLATORS = oscillators()
PERIODS, VIBRATO = protracker()
TABLES = [
    ("tab_pitch", "w", "2^(i/768) x 32768: one octave in 1/64 semitones", [round(32768 * 2 ** (i / 768)) for i in range(768)]),
    ("tab_cutoff", "l", "filter: tan(pi x frequency / mix rate) x 2^24, 32 steps per octave, 4767 Hz at 255 and 12.1 kHz at 298", [round(2 ** 24 * cutoff(i)) for i in range(300)]),
    ("tab_damping", "w", "filter damping x 256: low, band, high pass", [round(a + (b - a) * i / 255) for a, b in DAMPING for i in BYTES]),
    ("tab_drive", "w", "drive x 64: 1 to 32 times", [round(64 * 32 ** (i / 255)) for i in BYTES]),
    ("tab_lfo", "w", "sine, triangle, saw, square", [wave(s, i) for s in range(4) for i in BYTES]),
    ("tab_period", "w", "ProTracker: Paula periods of notes 37 to 72, Fine Tune 0 to 7, then -8 to -1", PERIODS),
    ("tab_periodpitch", "w", f"pitch of the periods {PERIOD_OCTAVE} to {PERIOD_OCTAVE * 2} in 1/64 semitones", [round(PERIOD_NOTE * 64 + 768 * math.log2(428 / p)) for p in range(PERIOD_OCTAVE, PERIOD_OCTAVE * 2 + 1)]),
    ("tab_periodwave", "b", "ProTracker: half a cycle of the vibrato", VIBRATO),
    ("tab_lforate", "l", "phase per slice: 0.05 to 25.6 Hz", [round(0.05 * 512 ** (i / 255) / SLICES * 2 ** 32) for i in BYTES]),
    ("tab_env", "l", "envelope step per slice: the full range in 1 + 9000 x (i/255)^2 slices", [math.ceil(ENV_FULL / (1 + round(9000 * (i / 255) ** 2))) for i in BYTES]),
    ("tab_fall", "w", "slide of the acid voice: share x 65536 of a level that goes per slice: 1/150 is left after the time of tab_env", [round(65536 * (1 - math.exp(-5 / (1 + 9000 * (i / 255) ** 2)))) for i in BYTES]),
    ("tab_shape", "w", "saturation: tanh of -4 to 4; the label is the middle", [round(32767 * math.tanh(i / 512)) for i in range(-2048, 2048)]),
    ("tab_grit", "w", "acid voice, Grit: gain into tab_shape x 64, 1 to GRIT_GAIN times, then what the gains after it take back x 65536: the line stays as loud as without Grit",
     [v for i in BYTES for g in [GRIT_GAIN ** (i / 255)] for v in (round(64 * g), min(65535, round(65536 * math.sqrt(1 + (g / GRIT_KNEE) ** GRIT_BEND) / g)))]),
    ("tab_ladderdrive", "w", "acid voice: level into the saturation x 4096, 1/8 to 1 of its bend", [round(4096 * BEND / 6000 * 8 ** (i / 255 - 1)) for i in BYTES]),
    ("tab_drivemake", "w", "acid voice: what the level after the ladder takes back of Drive x 256; 256 at DRIVE_SAME", [round(256 * 8 ** (DRIVE_HOLD * (DRIVE_SAME - i) / 255)) for i in BYTES]),
    ("tab_acidfall", "w", "acid voice: share x 65536 of the envelope that goes per slice, decay 30 ms to 3 s", [round(65536 * (1 - math.exp(-1000 / SLICES / (30 * 100 ** (i / 255))))) for i in BYTES]),
    ("tab_acidskew", "w", "acid voice, for a resonance byte: feedback x 65535; share x 65536 per slice that an accent charges, 5 to 15 ms",
     [v for i in BYTES for k in [(1 - math.exp(-3 * i / 255)) / (1 - math.exp(-3))] for v in (round(65535 * k), round(65536 * (1 - math.exp(-1000 / SLICES / (5 + 10 * k)))))]),
    ("tab_acid", "w", "acid voice, 16 rows per octave from 200 Hz: steps of the stages x 32768, feedback x 48", [v for i in range(6 * ACID_ROWS + 1) for v in acid_ladder(i / ACID_ROWS, RATE)]),
    ("tab_acidtwice", "w", "the same for two steps per sample", [v for i in range(6 * ACID_ROWS + 1) for v in acid_ladder(i / ACID_ROWS, 2 * RATE)]),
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
        else:
            rows.insert(0, name + ":\n")
        f.write("\n; %s\n%s" % (what, "".join(rows)))
with open(LIMITS_OUT, "w") as f:
    f.write("/* Generated by tools/amiga-hybrid-tables.py, the same bytes as tab_limits in hy_tables.i. Do not edit. */\n")
    f.write("static const unsigned char hy_limits[] = {\n%s};\n" % "".join("  %s,\n" % ", ".join(map(str, LIMITS[i:i + 16])) for i in range(0, len(LIMITS), 16)))
with open(PERIODS_OUT, "w") as f:
    f.write("/* Generated by tools/amiga-hybrid-tables.py, the same periods as tab_period in hy_tables.i. Do not edit. */\n")
    f.write("static const unsigned short hy_periods[16][36] = {\n")
    for row in range(16):
        f.write("  { " + ", ".join(map(str, PERIODS[row * 36:row * 36 + 36])) + " },\n")
    f.write("};\n")
print(OUT, LIMITS_OUT, PERIODS_OUT)

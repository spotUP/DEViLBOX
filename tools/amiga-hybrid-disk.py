#!/usr/bin/env python3.11
"""Build the Amiga hybrid test disk (amiga-hybrid/disk/hy_disk.s), run it in the emulator rig and compare its Paula
buffers byte for byte with the same core on the Musashi host.

  python3.11 tools/amiga-hybrid-disk.py --purpose "<session>: hybrid disk"      68060 with fast RAM
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --cpu 68020 --voices 8    slow machine: overruns expected
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind sample             the sample voice (plan step 4)
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind acid               the acid voice (plan step 6)
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind wavetable          the subtractive voice with the song's wavetables
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind phase              the subtractive voice with phase modulation
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind song               the song layer (plan step 7), its own voices
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind effects            the same song through the effects (plan step 8)
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind song --four --rate 22030     four 8-bit channels, 22030 Hz (plan step 9)
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind song --correction  14-bit through the correction table
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --adf FILE.adf            a disk the app exported (plan step 12)
  python3.11 tools/amiga-hybrid-disk.py --publish public/amiga-adf              the template of the app's disk export
  python3.11 tools/amiga-hybrid-disk.py --host-check SONG.hyb                   loader, checksum, meters, mouse and keys on the Musashi host, no emulator
  python3.11 tools/amiga-hybrid-disk.py --build-only OUT.adf                    with --song-only the song file alone

PASS: the first 250 blocks equal, none changed while the disk copied it, the Paula pointers alternate between the two
buffers once per block, and the overrun counter reads 0 (with --expect-overruns: above 0, blocks still equal). A song
also passes the validator, has the same position, effect block and voice records at each of its first TICKS ticks, and
plays every order position and then the restart position in them. A disk from --adf must hold the current core; its song has
no trace, only the blocks are compared. Paula's volumes
are those of the output mode; with --four they follow the master level of the song.
Needs numpy (adf-boot-check.py), vasmm68k_mot and musashi-host/tools/build/hy_cli (sh musashi-host/tools/build_hy_cli.sh). Silent: the emulator
gets SDL's dummy audio driver. The last result per machine goes to test-data/amiga-hybrid-disk.json.
"""
import argparse, hashlib, importlib.util, json, math, os, re, resource, shutil, struct, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLI = os.path.join(ROOT, "musashi-host/tools/build/hy_cli")
BOOT = os.path.join(ROOT, "third-party/amiga-adf/adf/adf_boot.s")
RESULTS = os.path.join(ROOT, "test-data/amiga-hybrid-disk.json")
BLOCK, PERIOD, BLOCKS, CLOCK = 572, 124, 250, 3546895
MIX_BLOCK, NOTE_ON, NOTE_OFF, MUTE = 8, 12, 16, 60  # hy_core.s
NOTE_BLOCKS, SCALE = 15, (0, 2, 4, 5, 7, 9, 11, 12, 12, 11, 9, 7, 5, 4, 2, 0)
IMG_BASE, CHIP_BASE = 0x100000, 0x40000
RESULT, CAPTURE = CHIP_BASE + 0x1400, CHIP_BASE + 0x2000  # hy_disk.s
CAPTURE_LEN = BLOCKS * 4 * BLOCK
RATES = {28604: (124, 572), 22030: (161, 440)}  # Hz: Paula period, samples in a block
FLAGS = 0  # of the song header: 1 four 8-bit channels, 2 correction table
ADF_SIZE = 901120
IMG_DISK, SONG_LEN, SONG_DISK, SONG_NAME, SONG_SUM = 1024, 1028, 1032, (1036, 29), 1068  # disk offsets, the head of hy_disk.s
MAX_BLOCK = max(block for _, block in RATES.values())
SCREEN, SCREEN_LEN = CAPTURE + BLOCKS * 4 * MAX_BLOCK, 0x7C00  # hy_screen.i
CHIP_LEN = SCREEN + SCREEN_LEN - CHIP_BASE
CORE_DIR = os.path.join(ROOT, "amiga-hybrid/core")
# Every file of the core folder that is assembled, not a list by hand: a new include (hy_freeze.s) was once missing in it.
SOURCES = [os.path.join(CORE_DIR, "hy_core.s"), *(os.path.join(CORE_DIR, f) for f in sorted(os.listdir(CORE_DIR)) if f.endswith((".s", ".i")) and f != "hy_core.s"),
           os.path.join(ROOT, "amiga-hybrid/amiga/hy_amiga.s"), os.path.join(ROOT, "amiga-hybrid/disk/hy_disk.s")]
# The boot block and the disk's own files.
DISK_SOURCES = [BOOT, SOURCES[-1], os.path.join(ROOT, "amiga-hybrid/disk/hy_screen.i"), os.path.join(ROOT, "third-party/amiga-adf/amiga/screen_font.i")]
# What hy_screen.i reads of the core, by its own names.
CORE_OFFSETS = dict(HS_VOICES="hs_voices", HV_SIZE="hv_sizeof", HV_ON="hv_on", HV_KIND="hv_kind", HV_AMP="hv_amp+en_level", HV_VOLUME="hv_volume",
                    HV_PATCH="hv_patch", PA_CUTOFF="pa_cutoff", KIND_ACID="KIND_ACID", IN_PATCH="in_patch", IN_SIZE="INST_SIZE")
KINDS = ("sample", "synth", "acid")  # the kind byte of an instrument
WAVES = ("wavetable", "phase")  # the synth with its living waves
SONGS = ("song", "effects")  # the test song dry and through the effects
# The acid line in semitones, 7 blocks (0.14 s) a step: - rests, A accents, S slides into the note.
LINE_BLOCKS, LINE = 7, """0 0A 12 0 3S 0 10A 12S 0 - 0A 7 5S 3 0 12A
0 12A 0S 0 15A 12S 10 0 0A 0 7S 6S 5 3A 0 -2S""".split()
TICKS, TRACE, POSITION, VOICE = 523, 152, 44, 352  # just past the restart of the test song (tick 522), the most that fits in the host's 2 MB; hs_trace, a tick's position part, hv_sizeof
SONG_BLOCKS = 700  # more than TICKS take
MACHINES = {
    "68020": "",
    "68060": "cpu_model=68060;fpu_model=68060;cpu_compatible=false;cpu_24bit_addressing=false;cycle_exact=false;"
             "cpu_cycle_exact=false;cpu_memory_cycle_exact=false;blitter_cycle_exact=false;cpu_speed=max;fastmem_size=8",
}


def synth_patch(i, voices):
    """Variant i of the subtractive voice: oscillator 2, no filter or low, band, high pass, drive; the wave of
    oscillator 1 and the slow extras (pitch envelope, glide, pulse width LFO) change with it."""
    filt, drive = i >> 1 & 3, i >> 3
    wave1 = (0, 1, 1, 0, 2, 0, 0, 1, 1, 1, 0, 0, 3, 1, 4, 2)[i]
    noise = wave1 == 4
    return bytes([max(1, 110 // voices) if drive else min(255, 440 // voices), 128, 0, 0, 0, 0, 0, 0, 10, 60, 170, 40,
                  i & 1 | (filt > 0) << 1 | drive << 2, wave1, 90, i // 2 % 4, 12 if i & 2 else 0, 9, 200, 30 if i % 3 == 1 else 0,
                  max(0, filt - 1), 110, 200, 80, 15, 70, 60, 60, 128, 90, 200, 1, 0 if noise else 6, 12, 60,
                  (0, 12, 0, 0, -12)[i % 5] & 0xFF, 20,
                  (0, 3, 0, 7, 0, 2, 0, 5, 1, 0, 6, 0, 0, 4, 7, 0)[i], 6 * i, (0, 40, 128, 255)[i // 2 % 4]])


def waves_patch(i, voices, kind):
    """Variant i with the first or second wavetable, every source of the position and in a quarter of them phase modulation too; or
    phase modulation alone. The unison bytes stay as they are: these voices must play as one."""
    patch = bytearray(synth_patch(i, voices)) + bytes(8)
    if kind == "wavetable":
        patch[13] = 5 + (i >> 2 & 1)
        patch[40:44] = bytes([48 if i % 4 == 3 else 0, 17 * i, (40, -60, 100, 0)[i % 4] & 0xFF, 40 * (i % 5)])
    else:
        patch[12] |= 1
        patch[40] = 16 * i + 15
    return bytes(patch)


def wavetables(at):
    """The song's wavetable block at offset `at`: 16 frames of 128 harmonics from saw to square, and 5 of 16 from a sine to a saw."""
    level = lambda a: max(0, round(255 + 16 * math.log2(a))) if a > 0 else 0
    first = bytes(level((1 if n % 2 else 1 - f / 15) / n) for f in range(16) for n in range(1, 129))
    second = bytes(level(1 / n if n <= 2 ** f else 0) for f in range(5) for n in range(1, 17))
    return struct.pack(">I" + "IBBH" * 2, 2 << 24, at + 20, 16, 7, 0, at + 20 + len(first), 5, 4, 0) + first + second


def acid_patch(i, voices):
    """Variant i of the acid voice: saw or square, and cutoff, resonance, envelope, decay and drive that change with it; half of them with oversampling."""
    up = min(i, 16 - i)  # opens to the middle of the line and closes again
    return bytes([min(255, 440 // voices), 128, 0, 0, 0, 0, 0, 0, 1, 0, 255, 12, i >> 2 & 1, 112 + 6 * up, 170 + 10 * up, 70 + 5 * up,
                  60 + i % 4 * 8, 170, 20, (60, 140, 255, 200)[i & 3],
                  0, i >> 1 & 1])


def acid_calls(voices):
    calls = []
    for k, step in enumerate(LINE):
        if step == "-":
            continue
        slide, following = "S" in step, LINE[(k + 1) % len(LINE)]
        note = 25 + int(step.rstrip("AS")) + (("A" in step) << 8) + (slide << 9)
        calls += [(k * LINE_BLOCKS, NOTE_ON, v, note + (0, 12, 7)[v % 3], 0 if slide else (k // 2 + v) % 16 + 1) for v in range(voices)]
        if "S" not in following:
            calls += [(k * LINE_BLOCKS + 4, NOTE_OFF, v, 0, 0) for v in range(voices)]
    return calls, len(LINE) * LINE_BLOCKS


# The test song: header speed 6, tempo one block, order list and patterns; one string per track, one cell per row.
# A cell is note/instrument v volume : command and two parameter bytes, all optional; = is note off, - an empty cell.
# Together the patterns use every command of plan section 10.
ORDERS, RESTART = (0, 1, 2, 1, 3), 1
PATTERNS = [
    (16, """- - - - - - - -:0B0001 - - - - - - - -
            49/2 - - - 49/2 - 49/2v30 49/2:0C0000 - - - - - - - -
            - - 90/4 - - - 90/4 90/4v30 - - - - - - - -
            - - - - - - - - - - - - - - - -
            46/6v1:060200 -:060200 -:060200 -:060200 -:060200 -:060200 - = - - - - - - - -"""),
    (16, """22/1:120001 22/1 34:120002 22 - 25/1 = 22/1:120001 22/1 - 34/1 32:120003 29:120002 = 22/1:120001 25/1
            49/2 - - 49/2v30 61/3 - - 49/2 49/2 - 49/2 - 61/3 - 61/3v20 61/3:090003
            90/4:0E023C 90/4v25 90/4:080002 90/4v25 90/4 90/4v25 90/4:080002 90/4v25 90/4 90/4v25 90/4:080002 90/4v25 90/4 90/4v25 90/4:080002 90/4v25
            58/5:070040 - -:040C20 -:040C20 = - 61/5:0700C0 - 65/5 - 58:030030 -:030030 -:030030 -:040C30 -:060003 -:060003
            58/6v30:050307 -:050307 -:050307 -:050307 -:050307 -:050307 -:050307 -:050307 58/6v30:050307 -:050307 -:050307 -:050307 -:050307 -:050307 -:050307 ="""),
    (24, """18/1:100D50 18/1:110D02 30:110D02 18/1:110D02 - 21/1 = 18/1:120001 20/1 - 32/1 30:120003 27:120002 = 20/1:120001 22/1 - - - - - - - -
            49/2 - - 49/2v30 61/3 - - 49/2 49/2 - 49/2 - 61/3 61/3v20 61/3v30 61/3:0C0000 - - - - - - - -
            90/4 90/4v25 90/4:080002 90/4v25 90/4 90/4v25 90/4:080002 90/4v25 90/4 90/4v25 90/4:080002 90/4v25 90/4 90/4v25 90/4:090002 90/4v25 - - - - - - - -
            54/5:010008 - - - 57/5:050407 -:050407 -:050407 -:050407 56/5:020004 - - - 59/5:050305 -:050305 -:050305 = - - - - - - - -
            49/7:0A0400 - 49/7:0A0A00 - 49/7 - - - 51/7:0A0400 - 51/7:0A0A00 - 51/7 - - - - - - - - - - -"""),
    (16, """22/1:120001 22/1 34:120002 22 - 25/1 = 22/1:120001 17/1 - 29/1 27:120003 24:120002 = 17/1:120001 20/1
            49/2:0D000C - - 49/2v30 61/3 - - 49/2 49/2 - 49/2 - 61/3 61/3v30 61/3v45 61/3
            90/4:0E011E 90/4v25 90/4 90/4v25 90/4 90/4v25 90/4 90/4v25 90/4 90/4v25 90/4 90/4v25 90/4 90/4v25 90/4 -:0D0006
            65/5:040C18 -:040C18 -:040C18 -:040C18 63/5 - 61:030010 - 60/5:040C18 -:040C18 -:040C18 -:040C18 -:060002 -:060002 -:060002 =
            53/6v40:109060 -:1190FF -:1190FF -:1190FF -:119001 -:119001 -:119001 -:119001 56/6v40:1090FF - - - -:010002 - -:020002 ="""),
]


def cell(text):
    note, inst, vol, command = re.fullmatch(r"(\d+|=|-)?(?:/(\d+))?(?:v(\d+))?(?::([0-9A-F]{6}))?", text).groups()
    return bytes([{"=": 97, "-": 0, None: 0}.get(note) if note in ("=", "-", None) else int(note), int(inst or 0),
                  int(vol) + 1 if vol else 0]) + bytes.fromhex(command or "000000")


# The kind "effects": sends of each instrument to delay 1, delay 2, reverb, chorus; the effect block (delay 1 is one row and
# two rows); and commands in empty cells of the last pattern that move delay 1's feedback and the reverb's decay and back.
SENDS = [(70, 0, 40, 0), (0, 0, 0, 0), (0, 0, 170, 0), (0, 130, 0, 0), (190, 0, 110, 0), (0, 0, 130, 230), (0, 190, 150, 0)]
EFFECTS = bytes((27, 54, 130, 0, 10, 15, 110, 0, 150, 170, 90, 0, 90, 70, 20, 0, 255, 150)).ljust(32, b"\0")
EFFECT_CELLS = ("- - - -:010002 - -:020002", "-:1082C8 -:1189F8 -:108282 -:010002 -:1089AA -:020002")


def test_song(with_effects=False):
    """The whole file, plan section 8: acid bass, kick, snare, hat, lead, looped and single sample.
    Its two tempo commands are one block and half a block at any rate."""
    saw = bytes(round(200 * ((i * 16 / 2048) % 1) - 100) & 0xFF for i in range(2048))
    # A plucked string: every period of 128 bytes smooths the one before. The offsets of command 0A start later in it.
    string = [((i * 7919) % 201 - 100) * 1.0 for i in range(128)]
    while len(string) < 8192:
        string.append((string[-128] + string[-127]) / 2)
    pluck = bytes(round(v) & 0xFF for v in string)
    adsr = lambda volume, *times: [volume, 128, 0, 0, 0, 0, 0, 0, *times]
    synth = lambda volume, times, switches, wave, *rest: bytes(adsr(volume, *times) + [switches, wave, *rest]).ljust(48, b"\0")
    instruments = [
        (2, bytes(adsr(160, 1, 0, 255, 12) + [0, 120, 200, 90, 66, 170, 20, 140]).ljust(48, b"\0"), b"", 0),
        (1, synth(255, (0, 80, 0, 20), 0, 3, 128, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0, 128, 0, 0, 0, 0, 0, 0, 40, 28), b"", 0),
        (1, synth(170, (0, 62, 0, 20), 2, 4, 128, 0, 0, 0, 0, 0, 1, 170, 60, 0, 0, 0, 255, 0, 128, 0, 0, 0, 0, 0, 0, 0, 0), b"", 0),
        (1, synth(100, (0, 40, 0, 20), 2, 4, 128, 0, 0, 0, 0, 0, 2, 220, 60, 0, 0, 0, 255, 0, 128, 0, 0, 0, 0, 0, 0, 0, 0), b"", 0),
        (1, synth(100, (8, 70, 170, 60), 3, 1, 90, 0, 0, 9, 110, 0, 0, 150, 90, 60, 5, 70, 80, 60, 128, 0, 60, 0, 0, 0, 40, 0, 0), b"", 0),
        (0, bytes(adsr(100, 20, 60, 200, 70) + [3, 49, 0, 130, 90, 40, 20, 70, 120, 60, 128, 0, 50, 0, 0, 10]).ljust(48, b"\0"), saw, 2048),
        (0, bytes(adsr(160, 0, 0, 255, 60) + [1, 49]).ljust(48, b"\0"), pluck, 0),
    ]
    if with_effects:
        instruments = [(kind, patch[:4] + bytes(send) + patch[8:], *rest) for (kind, patch, *rest), send in zip(instruments, SENDS, strict=True)]
    tracks, patterns = len(PATTERNS[0][1].splitlines()), []
    for rows, text in PATTERNS:
        text = text.replace(*EFFECT_CELLS) if with_effects else text
        text = text.replace("0E023C", "0E%04X" % BLOCK).replace("0E011E", "0E%04X" % (BLOCK // 2))
        columns = [[cell(c) for c in line.split()] for line in text.splitlines()]
        assert len(columns) == tracks and all(len(c) == rows for c in columns), [len(c) for c in columns]
        patterns.append((rows, columns))
    return song_file((0, 1, 2, 3, 2) if FLAGS & 1 else (128, 128, 150, 100, 160), ORDERS, RESTART, patterns, instruments,
                     EFFECTS if with_effects else bytes(16) + bytes([255]) + bytes(15), 0x1F if with_effects else 0)


def song_file(pans, orders, restart, patterns, instruments, effects, switches, speed=6, tempo=0):
    """The bytes of a song file, plan section 8. pans: one byte per track; patterns: (rows, per track a list of 6-byte
    cells); instruments: (kind, patch, sample bytes, loop length); effects: the 32-byte block; switches: header byte
    0x19; tempo: samples per tick, 0 = one block. Rate and output mode are the globals PERIOD, BLOCK and FLAGS."""
    parts, at = [], 0x40

    def add(data):
        nonlocal at
        data += bytes(len(data) & 1)
        parts.append(data)
        at += len(data)
        return at - len(data)

    pans_at = add(bytes(pans))
    orders_at = add(struct.pack(">%dH" % len(orders), *orders))
    table = b""
    for rows, columns in patterns:
        table += struct.pack(">IHH", add(b"".join(c[r] for r in range(rows) for c in columns)), rows, 0)
    patterns_at = add(table)
    table = b""
    for kind, patch, data, loop in instruments:
        patch_at = add(patch)
        sample_at = add(data + (data[-loop:][:1] if loop else b"\0")) if data else 0
        table += struct.pack(">BBHIIIII", kind, 0, 0 if kind else 33488, patch_at, sample_at, len(data), len(data) - loop if loop else 0, loop)
    table_at = add(table)
    effects_at = add(effects)
    head = struct.pack(">4sHHHHBBHBBHHHBBH4x", b"HYB1", 1, FLAGS, PERIOD, BLOCK, 6, 0, 5000, len(pans), len(instruments), len(patterns), len(orders),
                       restart, speed, switches, tempo or BLOCK)
    head += struct.pack(">IIIIIIII", pans_at, orders_at, patterns_at, table_at, effects_at, 0, at, 0)
    assert len(head) == 0x40
    return head + b"".join(parts)


def fixture(voices, kind):
    """The song (plan section 8: header, track pans, 16 instruments, patches, one sample), the calls of one round and its length.

    The instruments are 16 variants of one kind of voice: for the sample voice interpolation, no filter or low, band,
    high pass, drive; for the others see synth_patch and acid_patch. A round is the acid line, or a C major scale up and down, and every note takes the next variant."""
    if kind in SONGS:
        return test_song(kind == "effects"), [], 0xFFFF
    n = 2048
    sample = bytes(round(200 * ((i * 16 / n) % 1) - 100) & 0xFF for i in range(n))  # 16 saw cycles
    pans = bytes(v % 4 if FLAGS & 1 else (128, 100, 156)[v % 3] for v in range(voices))
    at_inst = 0x40 + 256
    at_patch = at_inst + 16 * 24
    at_sample = at_patch + 16 * 48
    song = bytearray(at_sample)
    song[0:4] = b"HYB1"
    struct.pack_into(">HHHH", song, 4, 1, FLAGS, PERIOD, BLOCK)
    song[0x10], song[0x11] = voices, 16
    struct.pack_into(">I", song, 0x20, 0x40)
    struct.pack_into(">I", song, 0x2C, at_inst)
    song[0x40:0x40 + voices] = pans
    for i in range(16):
        filt = i >> 1 & 3
        patch = bytes([max(1, 110 // voices), 128, 0, 0, 0, 0, 0, 0, 10, 60, 170, 40, i & 1 | (filt > 0) << 1 | (i >> 3) << 2, 49,
                       max(0, filt - 1), 110, 200, 80, 15, 70, 60, 60, 128, 90, 200, 1, 6, 12])
        if kind == "synth":
            patch = synth_patch(i, voices)
        elif kind == "acid":
            patch = acid_patch(i, voices)
        elif kind in WAVES:
            patch = waves_patch(i, voices, kind)
        struct.pack_into(">BBHIIIII", song, at_inst + 24 * i, 1 if kind in WAVES else KINDS.index(kind), 0, round(261.63 * 128), at_patch + 48 * i, at_sample, n, 0, n)
        song[at_patch + 48 * i:at_patch + 48 * i + len(patch)] = patch
    if kind == "acid":
        return bytes(song) + sample + sample[:1], *acid_calls(voices)
    calls = []
    for k, semitones in enumerate(SCALE):
        calls += [(k * NOTE_BLOCKS, NOTE_ON, v, 49 + semitones, (k + v) % 16 + 1) for v in range(voices)]
        calls += [(k * NOTE_BLOCKS + 11, NOTE_OFF, v, 0, 0) for v in range(voices)]
    tail = sample + sample[:1]
    if kind == "wavetable":
        tail += b"\0"
        struct.pack_into(">I", song, 0x3C, len(song) + len(tail))
        tail += wavetables(len(song) + len(tail))
    return bytes(song) + tail, calls, len(SCALE) * NOTE_BLOCKS


def vasm(out, src, *args):
    subprocess.run(["vasmm68k_mot", "-quiet", "-nowarn=41", "-Fbin", *args, "-o", out, src], check=True)
    return open(out, "rb").read()


def use_song(song):
    """The globals of the rate and output mode, from the song's header."""
    global BLOCK, PERIOD, CAPTURE_LEN, FLAGS
    FLAGS, PERIOD, BLOCK = struct.unpack_from(">HHH", song, 6)
    CAPTURE_LEN = BLOCKS * 4 * BLOCK


def build_core(work):
    return vasm(os.path.join(work, "core.bin"), SOURCES[0], "-m68020", "-no-opt")


def checksum(song):
    """As checksum in hy_screen.i and moduleChecksum in src/lib/export/amiga/adfExport.ts."""
    total = 0x811C9DC5
    for (word,) in struct.iter_unpack(">I", song + bytes(-len(song) % 4)):
        total = (total ^ word) * 16777619 & 0xFFFFFFFF
    return total


def core_offsets(work):
    """CORE_OFFSETS as numbers: the core itself, with these constants as longwords behind it."""
    probe = os.path.join(work, "offsets.s")
    with open(probe, "w") as f:
        f.write(' include "hy_core.s"\n even\n dc.l %s\n' % ",".join(CORE_OFFSETS.values()))
    tail = vasm(os.path.join(work, "offsets.bin"), probe, "-m68020", "-no-opt", "-I" + CORE_DIR)[-4 * len(CORE_OFFSETS):]
    return dict(zip(CORE_OFFSETS, struct.unpack(">%dI" % len(CORE_OFFSETS), tail), strict=True))


def read_disk(work, path):
    """The parts of a disk the app exported."""
    disk, core = open(path, "rb").read(), build_core(work)
    length, at = struct.unpack_from(">II", disk, SONG_LEN)
    song = disk[at:at + length]
    if len(disk) != ADF_SIZE or song[:4] != b"HYB1" or core not in disk[IMG_DISK:at]:
        sys.exit("%s: no hybrid song, or not the current core" % path)
    use_song(song)
    return disk, (core, song, [], 0xFFFF, 0, 0)


def source_hashes():
    """What the published template is built from; tools/amiga-adf-staleness.py compares it with the manifest."""
    digest = lambda files: hashlib.sha256(b"".join(hashlib.sha256(open(f, "rb").read()).digest() for f in files)).hexdigest()
    return dict(tool=digest(DISK_SOURCES), player=digest(SOURCES[:-1]))


def publish(work, folder):
    """AmigaHybrid.adf without a song, and its entry in the manifest build_adf.py writes for the other players."""
    proof = os.path.join(ROOT, "public/data/songs/amiga-hybrid/ladder-weather.hyb")
    disk, _ = build(work, b"", [], 0xFFFF, 0)
    at = struct.unpack_from(">I", disk, SONG_DISK)[0]
    path = os.path.join(folder, "manifest.json")
    manifest = json.load(open(path))
    manifest["templates"]["AmigaHybrid"] = {
        "adf": "AmigaHybrid.adf", "adfSha256": hashlib.sha256(disk).hexdigest(), "target": "a1200", "cpu": "68020",
        "moduleSlot": {"diskOffset": at, "maxBytes": ADF_SIZE - at},
        "moduleLengthWord": {"diskOffset": SONG_LEN, "bytes": 4, "endian": "big"},
        "moduleChecksum": {"diskOffset": SONG_SUM, "bytes": 4, "endian": "big", "sum": "FNV-1a over big-endian longwords, the last one filled up with zeros"},
        "titleSlot": {"diskOffset": SONG_NAME[0], "bytes": SONG_NAME[1], "note": "ASCII, space padded; the title on the screen"},
        "chipArenaBytes": CHIP_LEN,
        "memory": {k: "0x%X" % v for k, v in dict(IMG_BASE=IMG_BASE, IMG_LEN=at - IMG_DISK, IMG_DISK=IMG_DISK, BSS_BASE=IMG_BASE + at - IMG_DISK,
                                                  BSS_LEN=0, CHIP_BASE=CHIP_BASE, CHIP_LEN=CHIP_LEN, ENTRY=IMG_BASE).items()},
        "provenWith": {"name": os.path.basename(proof), "bytes": os.path.getsize(proof)},
        "sources": source_hashes(),
    }
    open(os.path.join(folder, "AmigaHybrid.adf"), "wb").write(disk)
    with open(path, "w") as f:
        f.write(json.dumps(manifest, indent=2) + "\n")
    print("AmigaHybrid.adf: room for a song of %d bytes" % (ADF_SIZE - at))


def test_disk(work, voices, kind):
    global IMG_BASE
    song, calls, length = fixture(voices, kind)
    if kind in SONGS:
        IMG_BASE = 0xE0000  # the trace behind the program ends below 2 MB; the capture ends at 0xCDA60
        open(os.path.join(work, "song.bin"), "wb").write(song)
        validator = os.path.join(work, "validate")
        subprocess.run(["cc", "-DHY_VALIDATE_MAIN", "-o", validator, os.path.join(ROOT, "amiga-hybrid/core/hy_validate.c")], check=True)
        subprocess.run([validator, os.path.join(work, "song.bin")], check=True)
    return build(work, song, calls, length, TICKS if kind in SONGS else 0)


def build(work, song, calls, length, ticks):
    table = b"".join(struct.pack(">5H", *c) for c in calls) + struct.pack(">HH", length, 0)
    open(os.path.join(work, "calls.bin"), "wb").write(table)
    core = build_core(work)
    assert (SCREEN + 0x7800) >> 16 == (SCREEN + SCREEN_LEN) >> 16, "the scroller must lie inside 64 KB"
    img = vasm(os.path.join(work, "img.bin"), SOURCES[-1], "-m68020", "-I" + work,
               "-I" + os.path.join(ROOT, "amiga-hybrid/amiga"), "-DIMG_BASE=%d" % IMG_BASE, "-DCHIP_BASE=%d" % CHIP_BASE, "-DCAPTURE_BLOCKS=%d" % BLOCKS,
               "-DTRACE_TICKS=%d" % ticks, "-DSCREEN=%d" % SCREEN, "-DSCREEN_LEN=%d" % SCREEN_LEN,
               "-I" + os.path.join(ROOT, "amiga-hybrid/disk"), "-I" + os.path.join(ROOT, "third-party/amiga-adf/amiga"), "-L", os.path.join(work, "img.lst"),
               *("-D%s=%d" % kv for kv in core_offsets(work).items()))
    img = bytearray(img + bytes(-len(img) % 512))
    struct.pack_into(">I", img, SONG_LEN - IMG_DISK, len(song))
    struct.pack_into(">I", img, SONG_SUM - IMG_DISK, checksum(song))
    assert struct.unpack_from(">I", img, SONG_DISK - IMG_DISK)[0] == IMG_DISK + len(img)
    trace_len = ticks * (POSITION + song[0x10] * VOICE) if ticks else 0
    defs = dict(IMG_BASE=IMG_BASE, IMG_LEN=len(img), IMG_DISK=IMG_DISK, BSS_BASE=IMG_BASE + len(img), BSS_LEN=trace_len,
                CHIP_BASE=CHIP_BASE, CHIP_LEN=CHIP_LEN, ENTRY=IMG_BASE)
    boot = bytearray(vasm(os.path.join(work, "boot.bin"), BOOT, "-m68000", *("-D%s=%d" % kv for kv in defs.items())).ljust(1024, b"\0"))
    total = sum(struct.unpack(">256I", boot))
    while total >> 32:
        total = (total & 0xFFFFFFFF) + (total >> 32)
    struct.pack_into(">I", boot, 4, ~total & 0xFFFFFFFF)
    assert len(boot) == IMG_DISK and IMG_DISK + len(img) + len(song) <= ADF_SIZE
    return (bytes(boot) + img + song).ljust(ADF_SIZE, b"\0"), (core, song, calls, length, IMG_BASE + len(img), trace_len)


def musashi(work, parts):
    """The first BLOCKS blocks from the host, its speed against real time, and the trace of the first TICKS ticks of a song."""
    core, song, notes, length, _, trace_len = parts
    at_trace, blocks = 0x12D000, SONG_BLOCKS if trace_len else BLOCKS
    at_core, at_song, at_out = 0x10000, 0x50000, 0xA0800  # above every sample length, see trace_states
    at_work = max(0x58000, at_song + len(song) + 3 & ~3)
    ram, out = os.path.join(work, "ram"), os.path.join(work, "ram.out")
    m = bytearray(0x200000)
    m[at_core:at_core + len(core)], m[at_song:at_song + len(song)] = core, song
    open(ram, "wb").write(m)
    call = lambda *a: ",".join("%x" % x for x in a)
    size = subprocess.run([CLI, ram, ram, call(at_core, at_song, 0, 0, 0, 0), call(at_core + 4, at_song, at_work, 0, 0, 0)],
                          check=True, capture_output=True, text=True).stdout.split()[0]
    at_out = max(at_out, at_work + int(size, 16) + 3 & ~3)
    end = at_out + (BLOCKS + 1) * 4 * BLOCK
    assert at_core + len(core) <= at_song and end <= (at_trace if trace_len else len(m) - 0x1000), "the song is too large for the host's 2 MB"
    block = struct.unpack_from(">I", song, 0x3C)[0]
    if block:  # as hy_disk.s does it: build one frame a call, then attach
        at_waves, steps = end + 3 & ~3, sum(song[block + 8 + 8 * i] for i in range(song[block]))
        answers = subprocess.run([CLI, ram, ram, call(at_core + 32, at_song, 0, 0, 0, 0), *(call(at_core + 36, at_song, at_waves, 0, 0, 0, i) for i in range(steps)),
                                  call(at_core + 40, at_work, at_waves, 0, 0, 0)], check=True, capture_output=True, text=True).stdout.splitlines()
        size, *steps_done = (int(line.split()[0], 16) for line in answers[:-1])
        assert at_waves + size < len(m) - 0x1000 and not trace_len and all(steps_done[:-1]) and not steps_done[-1]
    if trace_len:
        m = bytearray(open(ram, "rb").read())
        assert at_trace + trace_len < len(m) - 0x1000
        struct.pack_into(">II", m, at_work + TRACE, at_trace, TICKS)
        open(ram, "wb").write(m)
    calls = []
    for b in range(blocks):
        calls += [call(at_core + entry, at_work, 0, 0, 0, 0, track, inst, note)
                  for at, entry, track, note, inst in notes if at == b % length]
        calls.append(call(at_core + MIX_BLOCK, at_work, *(at_out + (4 * min(b, BLOCKS) + c) * BLOCK for c in range(4))))
    t0 = resource.getrusage(resource.RUSAGE_CHILDREN).ru_utime
    subprocess.run([CLI, ram, out, *calls], check=True, stdout=subprocess.DEVNULL)
    used = resource.getrusage(resource.RUSAGE_CHILDREN).ru_utime - t0
    speed = blocks * BLOCK * PERIOD / CLOCK / used
    m = open(out, "rb").read()
    assert not trace_len or struct.unpack_from(">I", m, at_work + TRACE + 4)[0] == 0, "SONG_BLOCKS is too short for the trace"
    return m[at_out:at_out + CAPTURE_LEN], speed, trace_states(m[at_trace:at_trace + trace_len], parts, at_core, at_song)


def host_check(work, path):
    """The disk's own code around a song on the Musashi host. Without the mouse its blocks must be those of the bare core."""
    global IMG_BASE
    IMG_BASE, song = 0xE0000, open(path, "rb").read()
    use_song(song)
    disk, _ = build(work, song, [], 0xFFFF, 0)
    end = struct.unpack_from(">I", disk, SONG_DISK)[0]
    listing = open(os.path.join(work, "img.lst")).read()
    symbol = lambda name: int(re.search(r"^([0-9A-F]{8}) %s$" % name, listing, re.M)[1], 16)
    ram, out = os.path.join(work, "ram"), os.path.join(work, "ram.out")
    call = lambda *a: ",".join("%x" % x for x in a)

    def run(m, *calls):
        open(ram, "wb").write(m)
        text = subprocess.run([CLI, ram, out, *calls], check=True, capture_output=True, text=True).stdout
        return bytearray(open(out, "rb").read()), [[int(x, 16) for x in line.split()] for line in text.splitlines()]

    at_song, at_out, custom, stubs = IMG_BASE + end - IMG_DISK, 0x10000, 0x8000, 0x9000
    at_work, blob = at_song + len(song) + 3 & ~3, symbol("blob")
    m = bytearray(0x200000)
    m[IMG_BASE:at_song + len(song)] = disk[IMG_DISK:end + len(song)]
    struct.pack_into(">H", m, symbol("fail_end"), 0x4E75)  # rts, for the host

    # the song's checksum, and what one wrong bit does
    whole = bytes(m)
    _, regs = run(m, call(symbol("checksum"), 0, 0, at_song, 0, 0, len(song)))
    assert regs[0][0] == checksum(song) == struct.unpack_from(">I", disk, SONG_SUM)[0], "checksum"
    m[at_song + len(song) // 2] ^= 1
    bad, _ = run(m, call(symbol("check_song"), 0, 0, at_song, 0, 0))
    text = b"%08X, EXPECTED %08X\0" % (checksum(m[at_song:at_song + len(song)]), checksum(song))
    assert bad[symbol("m_is"):][:len(text)] == text and any(bad[SCREEN:SCREEN + 0x5000]), "the message of a damaged song"

    # memory as the loader leaves it: work, wavetables, screen; a frozen instrument plays live here
    m = bytearray(whole)
    _, regs = run(m, call(blob, at_song, 0, 0, 0, 0))
    waves = at_work + regs[0][0] + 3 & ~3
    block = struct.unpack_from(">I", song, 0x3C)[0]
    steps = sum(song[block + 8 + 8 * i] for i in range(song[block])) if block else 0
    calls = [call(blob + 4, at_song, at_work, 0, 0, 0)]
    if steps:
        _, regs = run(m, call(blob + 32, at_song, 0, 0, 0, 0))
        assert waves + regs[0][0] < len(m) - 0x1000, "the song is too large for the host's 2 MB"
        calls += [call(blob + 36, at_song, waves, 0, 0, 0, i) for i in range(steps)] + [call(blob + 40, at_work, waves, 0, 0, 0)]
    assert waves < len(m) - 0x1000, "the song is too large for the host's 2 MB"
    m, regs = run(m, *calls, call(blob + 28, at_work, 0, 0, 0, 0), call(symbol("screen_song"), 0, 0, at_song, 0, 0))
    for name, value in dict(core_at=blob, song_at=at_song).items():
        struct.pack_into(">I", m, symbol(name), value)
    struct.pack_into(">2I", m, symbol("hl_vars") + 4, at_work, regs[-2][0])

    def frame(i, move):  # moves the mouse counter, then screen_frame with a6 = custom
        code = struct.pack(">HHIHIHIH", 0x0639, move & 255, custom + 11, 0x4DF9, custom, 0x4EB9, symbol("screen_frame"), 0x4E75)
        m[stubs + 32 * i:stubs + 32 * i + len(code)] = code
        return call(stubs + 32 * i, 0, 0, 0, 0, 0)

    still, right, left = frame(0, 0), frame(1, 50), frame(2, -50)
    size = 4 * BLOCK
    outs = lambda b: [at_out + b * size + c * BLOCK for c in range(4)]
    plain = [call(blob + MIX_BLOCK, at_work, *outs(b)) for b in range(BLOCKS)]
    disk_block = [call(symbol("play_block"), at_work, *outs(b)) for b in range(BLOCKS)]
    assert at_out + BLOCKS * size <= SCREEN
    bare, _ = run(m, *plain)
    quiet, _ = run(m, *(c for b in disk_block for c in (still, b)))
    sound = slice(at_out, at_out + BLOCKS * size)
    assert quiet[sound] == bare[sound], "the screen changes the sound"
    assert quiet[at_song:waves] == bare[at_song:waves], "the screen writes to the song or the mixer's memory"

    # what stands on the screen is what the meters hold
    offsets, bars, wide = core_offsets(work), min(song[0x10], 24), struct.unpack_from(">H", quiet, symbol("bar_wide"))[0]
    first, foot = struct.unpack_from(">I", quiet, symbol("bar_first"))[0], []
    for t in range(bars):
        high, mark, _ = struct.unpack_from(">3H", quiet, symbol("bars") + 6 * t)
        shown = [y for y in range(176) if not quiet[first + 2 * 10240 + t * wide - y * 40] & 0x80]
        assert shown == sorted({*range(high), *((mark, mark + 1) if mark else ())}), "meter %d" % (t + 1)
        foot.append(high)

    # the mouse: right to the end, then left to the end
    middle = BLOCKS // 2
    acid = [struct.unpack_from(">I", song, struct.unpack_from(">I", song, 0x2C)[0] + offsets["IN_SIZE"] * i + offsets["IN_PATCH"])[0] + offsets["PA_CUTOFF"]
            for i in range(song[0x11]) if song[struct.unpack_from(">I", song, 0x2C)[0] + offsets["IN_SIZE"] * i] == 2]
    for move, stop in ((right, 255), (left, 0)):
        moved, _ = run(m, *(c for i, b in enumerate(disk_block) for c in (still if i < middle else move, b)))
        changed = bytearray(song)
        for at in acid:
            changed[at] = stop
        assert moved[at_song:at_song + len(song)] == changed, "the mouse sets the cutoff of the acid voices and nothing else"
        cut = at_out + middle * size
        assert moved[at_out:cut] == bare[at_out:cut] and (moved[cut:sound.stop] != bare[cut:sound.stop]) == bool(acid), "the mouse is heard when it moves"

    # the keys: F1 is $50, Shift $60 and $61, bit 7 = let go; F9 and F10 change the bank, Shift solos, mute wins over solo
    reach, every = min(song[0x10], 32), (1 << min(song[0x10], 32)) - 1
    key = lambda code: call(symbol("key_down"), 0, 0, 0, 0, 0, code)
    solo = lambda f: (0x60, 0x4F + f, 0xCF + f, 0xE0)
    only = lambda *tracks: 0xFFFFFFFF & ~sum(1 << t - 1 for t in tracks)

    def bank_shown(m):
        return bytes(m[symbol("t_bank"):]).split(b"\0")[0].decode().rstrip()

    def label(m, t):  # colour of the number under a meter
        at = SCREEN + 27 * 8 * 40 + struct.unpack_from(">H", m, symbol("label_at"))[0] + t * wide
        return sum(any(m[at + p * 10240 + 40 * y] for y in range(8)) << p for p in range(3))

    for codes, mask in (((0x50, 0xD0), 1), ((0x50, 0xD0, 0x50), 0), ((0x51, 0x53), 0b1010), (solo(2), only(2)), ((*solo(2), *solo(2)), 0),
                        ((*solo(2), *solo(3)), only(2, 3)), ((*solo(2), 0x51), 0xFFFFFFFF), ((0x61, 0x60, 0xE1, 0x52), only(3)),
                        ((0x58, 0x50), 1), ((0x45, 0x5A, 0x7F, 0xD1), 0)):
        after, _ = run(m, *map(key, codes))
        assert reach < 4 or struct.unpack_from(">I", after, symbol("key_mask"))[0] == mask, "keys %s" % (codes,)
        assert reach < 4 or [label(after, t) == 6 for t in range(bars)] == [mask >> t & 1 == 1 for t in range(bars)], "the silent tracks are red"
    for bank in range((reach + 7) // 8 + 1):  # one F10 too many stays on the last bank
        first = min(bank, (reach - 1) // 8) * 8
        after, _ = run(m, *[key(0x59)] * bank, key(0x50))
        assert bank_shown(after) == "BANK %d TRACKS %d-%d" % (first // 8 + 1, first + 1, min(first + 8, reach)), bank_shown(after)
        assert struct.unpack_from(">I", after, symbol("key_mask"))[0] == 1 << first, "F1 is the first track of the bank"
        assert [t for t in range(bars) if label(after, t) == 1] == [t for t in range(first + 1, min(first + 8, bars))], "the numbers of the bank are bright"

    # what the keys make is what the core plays with the same mask from the same block on
    all_keys = [key(c) for bank in range((reach + 7) // 8) for c in (*range(0x50, 0x58), 0x59)]
    for codes, mask in ([key(0x50)], 1), ([key(c) for c in solo(2)], only(2)), (all_keys, every):
        keyed, _ = run(m, *(c for i, b in enumerate(disk_block) for c in (still, *(codes if i == middle else ()), b)))
        want, _ = run(m, *(c for i, b in enumerate(plain) for c in (*([call(blob + MUTE, at_work, 0, 0, 0, 0, mask)] if i == middle else ()), b)))
        assert keyed[sound] == want[sound], "the keys mute as the core does"
    assert want[cut:sound.stop] != bare[cut:sound.stop], "all tracks muted are heard as such"
    assert song[0x10] > 24 or not any(keyed[symbol("bars") + 6 * t + 1] for t in range(bars)), "the meters of muted tracks fall"

    # the keyboard's port, moved to where the host has memory: one code, answered for a whole frame
    port, wired = 0xA000, bytearray(m)
    for name, at in dict(sdr=0xBFEC01, icr=0xBFED01, cra=0xBFEE01).items():
        old, new = struct.pack(">I", at), struct.pack(">I", port + (at >> 8 & 15))
        assert old in wired[IMG_BASE:blob], name
        wired[IMG_BASE:blob] = wired[IMG_BASE:blob].replace(old, new)
    f2 = ~0x51 & 0xFF
    wired[port + 12], wired[port + 13] = (f2 << 1 | f2 >> 7) & 0xFF, 8
    wired, _ = run(wired, still)
    assert struct.unpack_from(">I", wired, symbol("key_mask"))[0] == 2 and wired[port + 14] == 0x40, "a key from the port, and the answer to it"
    wired, _ = run(wired, still)
    assert struct.unpack_from(">I", wired, symbol("key_mask"))[0] == 2 and wired[port + 14] == 0, "the answer ends a frame later"

    # once the mouse has moved, the song's own cutoff commands on the tracks of the acid voices are gone, and nothing else
    tracks, table = song[0x10], struct.unpack_from(">I", song, 0x2C)[0]
    order_at, pattern_at = struct.unpack_from(">2I", song, 0x24)
    order = struct.unpack_from(">%dH" % struct.unpack_from(">H", song, 0x14)[0], song, order_at)
    changed, cleared = bytearray(song), 0
    for t in range(tracks):
        plays_acid = False
        for p in order:
            cells, rows = struct.unpack_from(">IH", song, pattern_at + 8 * p)
            for at in range(cells + 6 * t, cells + 6 * tracks * rows, 6 * tracks):
                if song[at + 1]:
                    plays_acid = song[table + offsets["IN_SIZE"] * (song[at + 1] - 1)] == 2
                if plays_acid and song[at + 3] in (0x10, 0x11) and song[at + 4] == offsets["PA_CUTOFF"]:
                    cleared += any(changed[at + 3:at + 6])
                    changed[at + 3:at + 6] = bytes(3)
    owned, _ = run(m, call(symbol("mouse_owns"), 0, 0, 0, 0, 0))
    assert owned[at_song:at_song + len(song)] == changed, "the song has no say in the cutoff once the mouse has moved"

    # the processor's load: one late block is no slow processor, three seconds with late blocks are, until they are made up for
    late, load = regs[-2][0] + 4, symbol("load_sum")
    lines = struct.unpack_from(">H", m, symbol("block_lines"))[0]
    percent, late_blocks, spent, mixed, seen = 0, 0, 0, 0, []
    for percent, more in ((62, 1), (62, 0), (62, 0), (142, 9), (142, 9), (142, 9), (62, 0), (62, 0), (62, 0)):
        late_blocks, spent, mixed = late_blocks + more, spent + lines * 50 * percent // 100 + 1, mixed + 50
        struct.pack_into(">I", m, late, late_blocks)
        struct.pack_into(">2I", m, load, spent, mixed)
        m, _ = run(m, *[still] * 50)
        assert struct.unpack_from(">H", m, symbol("load_shown"))[0] == percent, "the load on the screen"
        digits = m[symbol("t_load_digits"):][:3]
        assert digits == b"%3d" % percent, "the digits of the load: %s" % digits
        seen.append(m[symbol("slow_shown")] != 0)
        needs = struct.unpack_from(">I", m, symbol("scroll_text"))[0] == symbol("t_needs")
        assert needs == seen[-1], "the scroller says what a slow processor needs"
    assert seen == [False] * 5 + [True] * 3 + [False], "when the processor is too slow: %s" % seen
    print("[OK] %s: %d blocks equal, %d acid instruments under the mouse, %d cutoff commands of the song give way to it, meters %s"
          % (os.path.basename(path), BLOCKS, len(acid), cleared, foot))


def trace_states(trace, parts, at_core, at_song):
    """One bytes per tick, with the addresses of samples and wave tables counted from the song and the core."""
    core, song = parts[:2]
    trace, size = bytearray(trace), POSITION + song[0x10] * VOICE
    for at in range(0, len(trace), size):
        for record in range(at + POSITION, at + size, VOICE):
            for field in (record + 16, record + 32):  # hv_sample = hv_table1, hv_end = hv_table2
                v = struct.unpack_from(">I", trace, field)[0]
                for base, data, mark in ((at_core, core, 1 << 30), (at_song, song, 1 << 31)):
                    if base <= v < base + len(data):
                        struct.pack_into(">I", trace, field, v - base + mark)
    return [bytes(trace[at:at + size]) for at in range(0, len(trace), size)]


def song_faults(states):
    """The song must play its orders from 0 to the last and go on at the restart position."""
    orders = [struct.unpack_from(">H", s)[0] for s in states]
    path = [o for i, o in enumerate(orders) if i == 0 or orders[i - 1] != o]
    want = [*range(len(ORDERS)), RESTART]
    return [] if path[:len(want)] == want else ["order positions played: %s" % path]


def pointer_faults(writes):
    """Paula's pointers must alternate between buffers A and B, one write per channel and block, one block apart."""
    bad = []
    for c in range(4):
        ptr = [(t, v) for t, v in writes.get((c, "PTR"), []) if CHIP_BASE <= v < RESULT]
        want = [CHIP_BASE + (c + 4 * (i & 1)) * BLOCK for i in range(len(ptr))]
        if len(ptr) < BLOCKS or [v for _, v in ptr] != want:
            bad.append("channel %d: %d pointer writes, not alternating" % (c, len(ptr)))
        gaps = [b - a for (a, _), (b, _) in zip(ptr[2:], ptr[3:])]  # write 0 is the start, write 1 comes right after it
        late = ["%d (%.2f ms)" % (i + 3, 1000 * g) for i, g in enumerate(gaps) if abs(g - BLOCK * PERIOD / CLOCK) > 0.001]
        if late:
            bad.append("channel %d: %d blocks not %.2f ms after the one before: %s" % (c, len(late), 1000 * BLOCK * PERIOD / CLOCK, ", ".join(late[:8])))
    return bad


def volume_faults(writes, states):
    """14-bit: 64 for the high bytes, 1 for the low bits. Four channels: the master level, which the trace of a song holds.
    paula_writes shows 64 as 63, so this cannot tell those two apart."""
    masters = {s[12 + 16] for s in states} | {255}
    levels = {min((m + (m >> 7)) >> 2, 63) for m in masters}
    bad = []
    for c in range(4):
        got = {v for _, v in writes.get((c, "VOL"), [])}
        want = levels if FLAGS & 1 else {1 if c > 1 else 63}
        if not got or not got <= want or FLAGS & 1 and len(levels) > 1 and len(got) < 2:
            bad.append("channel %d: volumes %s, not of %s" % (c, sorted(got), sorted(want)))
    return bad


def main():
    global BLOCK, PERIOD, CAPTURE_LEN, FLAGS
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--purpose", help="emulator window title")
    ap.add_argument("--cpu", choices=sorted(MACHINES), default="68060")
    ap.add_argument("--voices", type=int, default=1, choices=range(1, 256), metavar="1-255")
    ap.add_argument("--kind", choices=(*KINDS, *WAVES, *SONGS), default="synth")
    ap.add_argument("--expect-overruns", action="store_true")
    ap.add_argument("--build-only", metavar="ADF")
    ap.add_argument("--song-only", metavar="FILE")
    ap.add_argument("--rate", type=int, choices=sorted(RATES), default=28604)
    ap.add_argument("--four", action="store_true", help="four 8-bit channels instead of 14-bit stereo")
    ap.add_argument("--correction", action="store_true", help="14-bit through the correction table")
    ap.add_argument("--adf", metavar="FILE", help="run this disk, exported by the app, instead of a test disk")
    ap.add_argument("--host-check", metavar="SONG", help="the disk's own code around this song, on the host alone")
    ap.add_argument("--publish", metavar="DIR", help="write the template and its manifest entry there")
    a = ap.parse_args()
    PERIOD, BLOCK = RATES[a.rate]
    CAPTURE_LEN, FLAGS = BLOCKS * 4 * BLOCK, a.four | a.correction << 1
    if a.song_only:
        with open(a.song_only, "xb") as f:
            f.write(fixture(a.voices, a.kind)[0])
        return
    if not a.build_only and not a.publish and not a.host_check and not a.purpose:
        ap.error("--purpose is needed to run the disk")
    work, dumps = tempfile.mkdtemp(prefix="hydisk-"), []
    try:
        if a.publish:
            return publish(work, a.publish)
        if a.host_check:
            host_check(work, a.host_check)
            return
        disk, parts = read_disk(work, a.adf) if a.adf else test_disk(work, a.voices, a.kind)
        if a.build_only:
            with open(a.build_only, "xb") as f:
                f.write(disk)
            return print(a.build_only)
        a.voices = parts[1][0x10]
        want, speed, states = musashi(work, parts)

        spec = importlib.util.spec_from_file_location("adf_boot_check", os.path.join(ROOT, "tools/adf-boot-check.py"))
        abc = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(abc)
        adf, log = os.path.join(work, "amiga-hybrid.adf"), os.path.join(work, "paula.log")
        open(adf, "wb").write(disk)
        os.environ.update(SDL_AUDIO_DRIVER="dummy", SDL_AUDIODRIVER="dummy", UPROUGH_CIALOG=log)
        t0 = time.time()
        r = abc.check(adf, a.purpose, "a1200", None, False, MACHINES[a.cpu], "0x%x:%d,0x%x:20" % (CAPTURE, CAPTURE_LEN, RESULT) + (",0x%x:%d" % parts[4:] if states else ""))
        rig_speed = abc.emulated_seconds(log) / (time.time() - t0)  # emulator start and disk included
        dumps = r.get("dumps", [])
        if len(dumps) != (3 if states else 2):
            sys.exit("no dump: %s" % r.get("fail_reason"))
        got = open(dumps[0], "rb").read()
        unsafe, seen, mixed, overruns, at_core = struct.unpack(">5I", open(dumps[1], "rb").read())
        size = 4 * BLOCK
        wrong = [b for b in range(BLOCKS) if got[b * size:(b + 1) * size] != want[b * size:(b + 1) * size]]
        if states:
            at_song = at_core + (len(parts[0]) + 3 & ~3)
            rig_states = trace_states(open(dumps[2], "rb").read(), parts, at_core, at_song)
            bad_ticks = [i for i, (x, y) in enumerate(zip(rig_states, states, strict=True)) if x != y]
        writes = abc.paula_writes(log, True)
        faults = [] if a.expect_overruns else pointer_faults(writes)
        if states:
            faults += ["tick %d: state differs from the host" % i for i in bad_ticks[:3]] + song_faults(states)
        faults += volume_faults(writes, states)
        ticks = [t for t, _ in writes[(0, "PTR")]]
        ok = r["verdict"] == "PASS" and not wrong and not unsafe and not faults and seen == BLOCKS and (overruns > 0) == a.expect_overruns
        row = dict(verdict="PASS" if ok else "FAIL", cpu=a.cpu, voices=a.voices, kind=a.kind, flags=FLAGS, rate=a.rate, blocksCompared=BLOCKS, bytesCompared=len(want),
                   blocksDifferent=len(wrong), firstDifferent=wrong[:1], blocksUnsafe=unsafe, blocksMixed=mixed, overruns=overruns,
                   paulaFaults=faults, distinctBytes=len(set(want)), rig=r["verdict"], rigReason=r.get("fail_reason"),
                   musashiTimesRealtime=round(speed, 1), rigTimesRealtime=round(rig_speed, 2), lastPaulaWriteSeconds=round(ticks[-1] - ticks[0], 2), time=time.strftime("%Y-%m-%d %H:%M:%S"))
        if not ok:  # an emulator run does not repeat itself: keep what it left
            kept = os.path.join(ROOT, "test-data/amiga-hybrid-disk-failed", time.strftime("%Y%m%d-%H%M%S"))
            os.makedirs(kept)
            open(os.path.join(kept, "host.raw"), "wb").write(want)
            for x in (*dumps, log):
                shutil.copy(x, kept)
            row.update(differentBlocks=wrong, evidence=os.path.relpath(kept, ROOT))
            json.dump(row, open(os.path.join(kept, "row.json"), "w"), indent=1)
        if states:
            row.update(ticksCompared=len(states), ticksDifferent=len(bad_ticks), stateBytesPerTick=len(states[0]))
        res = json.load(open(RESULTS)) if os.path.exists(RESULTS) else {}
        mode = (", four channels" if a.four else "") + (", correction table" if a.correction else "") + (", 22030 Hz" if a.rate == 22030 else "")
        if a.adf:
            row.update(kind="exported disk", flags=FLAGS, rate=round(CLOCK / PERIOD), song=os.path.basename(a.adf))
        res["%s, exported %s" % (a.cpu, os.path.basename(a.adf)) if a.adf else "%s, %d voices%s" % (a.cpu, a.voices, "" if a.kind == "sample" else ", " + a.kind) + mode] = row
        json.dump(res, open(RESULTS, "w"), indent=1)
        print(json.dumps(row, indent=1))
        sys.exit(0 if ok else 1)
    finally:
        for d in {os.path.dirname(x) for x in dumps} | {work}:
            shutil.rmtree(d, ignore_errors=True)


if __name__ == "__main__":
    main()

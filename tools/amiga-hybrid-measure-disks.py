#!/usr/bin/env python3.11
"""Build the two measuring disks of the Amiga hybrid softsynth (amiga-hybrid/measure/), plan measures 1, 7 and 8.

  python3.11 tools/amiga-hybrid-measure-disks.py OUTDIR [--core FOLDER]      "Measure 1 timing.adf", "Measure 2 output.adf"
  python3.11 tools/amiga-hybrid-measure-disks.py --check [--core FOLDER]     every row runs the loops it is named after (host)

--core: the amiga-hybrid folder with core/ and cost-table.json, by default the one of this repo. Its song writer is
amiga-hybrid-disk.py beside that folder or in tools/. STEPS below is the running order of disk 2; the analyser imports it.
Needs vasmm68k_mot and numpy; --check also musashi-host/tools/build/hy_cli.
"""
import argparse, importlib.util, json, math, os, re, struct, subprocess, sys, tempfile
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MEASURE = os.path.join(ROOT, "amiga-hybrid/measure")
CLOCK, LINE_CLOCKS, FRAME_LINES = 3546895, 227, 313
ADF_SIZE, WIDTH, PAGE = 901120, 81, 16
TIMING, OUTPUT, RESULTS = "Measure 1 timing.adf", "Measure 2 output.adf", "Results.txt"


def load_disk_tool(core):
    beside = os.path.join(os.path.dirname(os.path.abspath(core)), "amiga-hybrid-disk.py")
    path = beside if os.path.exists(beside) else os.path.join(ROOT, "tools/amiga-hybrid-disk.py")
    spec = importlib.util.spec_from_file_location("hybrid_disk", path)
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    tool.SOURCES = [os.path.join(core, "core/hy_core.s")]
    tool.BOOT = os.path.join(ROOT, "third-party/amiga-adf/adf/adf_boot.s")
    return tool


def lines(rows):
    assert all(len(r) < WIDTH for r in rows), [r for r in rows if len(r) >= WIDTH]
    return "".join(r.ljust(WIDTH - 1) + "\n" for r in rows).encode("ascii")


def page(rows, last=""):
    assert len(rows) < PAGE, len(rows)
    return lines(rows + [""] * (PAGE - 1 - len(rows)) + [last])


# ---- disk 1

CPUS = ("68060", "68040", "68030", "68020")
COLUMNS = dict(C_CALC=43, C_FIRST=55, C_SECOND=67, C_RATIO=77)  # the place after the last digit
LOOPS = ["directPlain", "directInterpolated", "sourcePlain", "sourceInterpolated", "sourceOneOscillator", "sourceTwoOscillators", "sourcePulse",
         "postGain", "postDrive", "postFilter", "postFilterBand", "postFilterHigh", "postFilterDrive", "postFilterBandDrive", "postFilterHighDrive", "acid"]
FOUR, TABLE = 1, 2  # song flags


def subtractive(filt=None, drive=False, sends=(0, 0, 0, 0)):
    """Patch bytes 14 to 27 and the switches: the cutoff moves in every slice, as the cost table counts it."""
    head = [100, 128, 0, 0, *sends, 0, 0, 255, 60]
    tail = [filt or 0, 120, 160, 0, 0, 0, 255, 0, 128, 110, 90, 0, 0, 30 if filt is not None else 0]
    return head, (filt is not None) << 1 | drive << 2, tail


def sample(interpolate, *args, **kw):
    head, switches, tail = subtractive(*args, **kw)
    return 0, bytes(head + [interpolate | switches, 49] + tail).ljust(48, b"\0")


def synth(second, wave, *args, **kw):
    head, switches, tail = subtractive(*args, **kw)
    return 1, bytes(head + [second | switches, wave, 90, 2, 0, 9, 200, 0] + tail).ljust(48, b"\0")


def acid(twice):
    return 2, bytes([100, 128, 0, 0, 0, 0, 0, 0, 0, 0, 255, 12, 0, 120, 180, 60, 200, 170, 20, 100, 0, twice]).ljust(48, b"\0")


def timing_rows(costs):
    """name, calculated cycles per processor, and what the row runs. base and div: (row - base row) / div."""
    loops, sums, guess = costs["loops"], costs["sums"], costs["guesses"]
    loop = lambda *names, less=0: [sum(loops[n]["total"][c] for n in names) - less * loops["monoSaving"]["total"][c] for c in CPUS]
    whole = lambda *names: [sum(sums[n]["cycles"][c] for n in names) for c in CPUS]
    only060 = lambda cycles, more: [cycles[0] + more] + cycles[1:]  # the table estimates control work for the 68060 alone
    plain, moving = guess["control"]["cycles"], guess["controlFilter"]["cycles"]
    out = []

    def row(name, calc, inst=None, voices=0, base=None, div=1, flags=0, switches=0, chip=0, expect=(), small=None, items=0):
        out.append(dict(name=name, calc=calc, inst=inst, voices=voices, base=base, div=div, flags=flags, switches=switches, chip=chip,
                        expect=expect, small=small, items=items))

    def voices(group, base, flags=0, less=0):
        for name, inst, parts, control in group:
            row(name, only060(loop(*parts, less=less if not parts[-1].endswith("Mono") else 0), control), inst, 4, base, 4, flags, expect=parts)

    row("Mixer without voices, 14-bit", [c + 2 for c in whole("Output stage, 14-bit")])
    voices([
        ("Sample, plain", sample(0), ["directPlain"], plain),
        ("Sample, smooth", sample(1), ["directInterpolated"], plain),
        ("Sample, plain, low pass", sample(0, 0), ["sourcePlain", "postFilter"], moving),
        ("Sample, smooth, low pass", sample(1, 0), ["sourceInterpolated", "postFilter"], moving),
        ("Sample, smooth, band pass", sample(1, 1), ["sourceInterpolated", "postFilterBand"], moving),
        ("Sample, smooth, high pass", sample(1, 2), ["sourceInterpolated", "postFilterHigh"], moving),
        ("Sample, smooth, drive", sample(1, None, True), ["sourceInterpolated", "postDrive"], plain),
        ("Sample, smooth, low pass, drive", sample(1, 0, True), ["sourceInterpolated", "postFilterDrive"], moving),
        ("Synth, 1 oscillator", synth(0, 0), ["sourceOneOscillator", "postGain"], plain),
        ("Synth, 1 oscillator, low pass", synth(0, 0, 0), ["sourceOneOscillator", "postFilter"], moving),
        ("Synth, 2 oscillators", synth(1, 0), ["sourceTwoOscillators", "postGain"], plain),
        ("Synth, 2 oscillators, low pass", synth(1, 0, 0), ["sourceTwoOscillators", "postFilter"], moving),
        ("Synth, 2 osc, low pass, drive", synth(1, 0, 0, True), ["sourceTwoOscillators", "postFilterDrive"], moving),
        ("Synth, 2 osc, band pass, drive", synth(1, 0, 1, True), ["sourceTwoOscillators", "postFilterBandDrive"], moving),
        ("Synth, 2 osc, high pass, drive", synth(1, 0, 2, True), ["sourceTwoOscillators", "postFilterHighDrive"], moving),
        ("Synth, pulse + osc 2, low pass", synth(1, 1, 0), ["sourcePulse", "postFilter"], moving),
        ("Acid", acid(0), ["acid"], moving),
        ("Acid, ladder twice per sample", acid(1), ["acidTwice"], moving),
    ], 0)
    one, first = len(out), whole("Add: first send (keep the mono result 1, send 5)")
    source = ["sourceInterpolated", "postFilter"]
    row("One voice: sample, smooth, low pass", only060(loop(*source), moving), sample(1, 0), 1, 0, expect=source)
    for name, title, bit in (("Delay 1", "Delay 1", 0), ("Delay 2", "Delay 2", 1), ("Reverb, half rate", "Reverb", 2), ("Chorus", "Chorus", 3)):
        sends = tuple(120 * (i == bit) for i in range(4))
        row("%s, and one send to it" % title, [a + b for a, b in zip(whole(name), first)], sample(1, 0, sends=sends), 1, one, switches=1 << bit,
            expect=source + ["send:1", "effect:%d" % bit])
    row("All 4 effects, and 4 sends", [a + b + 3 * c for a, b, c in zip(whole("All four sends on"), first, whole("Add: each further send"))],
        sample(1, 0, sends=(120,) * 4), 1, one, switches=15, expect=source + ["send:4"] + ["effect:%d" % i for i in range(4)])
    four = len(out)
    row("Mixer without voices, four channels", whole("Output stage, four channels", "Clear the four buses"), flags=FOUR)
    voices([
        ("Four channels: sample, plain", sample(0), ["directPlainMono"], plain),
        ("Four channels: sample, smooth", sample(1), ["directInterpolatedMono"], plain),
        ("Four channels: smooth, low pass", sample(1, 0), ["sourceInterpolated", "postFilter"], moving),
        ("Four channels: synth, 1 osc", synth(0, 0), ["sourceOneOscillator", "postGainMono"], plain),
        ("Four channels: acid", acid(0), ["acid"], moving),
    ], four, FOUR, 1)
    row("Mixer without voices, corrected", [c + 2 for c in whole("Output stage, 14-bit with correction table")], flags=TABLE)
    row("Output to chip memory, added cost", [guess["chipRam"]["cycles"], None, None, None], base=0, chip=1)
    none = [None] * 4
    row("Chip memory write, one longword", [guess["chipRam"]["cycles"], None, None, None], small=1, items=12800)
    row("Fast memory write, one longword", none, small=2, items=12800)
    row("32 KB table, one read, cache empty", none, small=3, items=2048)
    row("Table, one read, already in cache", none, small=4, items=2048)
    row("Empty loop, one turn", [1, 3, 8, 8], small=0, items=100000)
    return out


def timing_song(tool, rows):
    """One instrument per row with voices, no order list: only the notes the disk program starts play."""
    n = 2048
    saw = bytes(round(200 * ((i * 16 / n) % 1) - 100) & 0xFF for i in range(n))
    kinds = [r["inst"] for r in rows if r["inst"]]
    instruments = [(kind, patch, saw if kind == 0 else b"", n if kind == 0 else 0) for kind, patch in kinds]
    # Every effect as in the test song, so the chorus moves and the delays are of normal length.
    song = bytearray(tool.song_file((0, 1, 2, 3), (0,), 0, [(1, [[bytes(6)]] * 4)], instruments, tool.EFFECTS, 0x1F))
    pans_at, = struct.unpack_from(">I", song, 0x20)
    assert song[pans_at:pans_at + 4] == bytes((0, 1, 2, 3))
    struct.pack_into(">H", song, 0x16, 0)  # orders
    return bytes(song)


def timing_text(rows):
    head = "NAME".ljust(35) + "%8s%12s%12s%10s" % ("CALC", "AS BOOTED", "ALL ON", "RATIO")
    total = 1 + -(-len(rows) // (PAGE - 3))
    title = lambda n: ("HYBRID CORE TIMING, PAGE %d OF %d" % (n, total)).ljust(52) + "{cpu}  {clock } MHz"
    first = [title(1), "", "Instruction cache       {caches}", "Data cache              @", "Branch cache            @", "Store buffer            @",
             "Copyback, second pass   {copyback}", "", "CACR as booted  {cacr   }     PCR  {pcr    }", "Program and core lie at  {memory }", "",
             "Song LADDER WEATHER, percent of the processor:   AS BOOTED      ALL ON",
             "  average of its blocks".ljust(49) + "{average0} {average1 }", "  longest block".ljust(49) + "{longest0} {longest1 }",
             "Saved to Results.txt on this disk:  {saved}"]
    numbers, pages, fields = {}, [], {}
    for i, start in enumerate(range(0, len(rows), PAGE - 3)):
        part = rows[start:start + PAGE - 3]
        for k, r in enumerate(part):
            r["line"] = ((i + 1) * PAGE + 2 + k) * WIDTH
        pages.append([title(i + 2), head] + [r["name"] for r in part])
    assert all(len(r["name"]) < 36 for r in rows)
    ends = {"clock", "average0", "average1", "longest0", "longest1"}  # numbers end at their place, others start there
    for y, text in enumerate(first):
        for m in re.finditer(r"\{(\w+) *\}", text):
            fields["F_" + m[1]] = y * WIDTH + (m.end() if m[1] in ends else m.start())
    clean = lambda text: re.sub(r"\{(\w+) *\}|@", lambda m: ("YES" if m[1] == "saved" else "-" if m[1] in ("copyback", "caches", "pcr") or m[0] == "@"
                                                           else "").ljust(len(m[0])), text)
    footers = ["Mouse button: next page"] + ["Cycles per sample. Mouse button: next page"] * len(pages)
    text = b"".join(page([clean(r) for r in p], f) for p, f in zip([first] + pages, footers))
    return text, fields, total


def timing_disk(tool, work, core, costs):
    rows = timing_rows(costs)
    song = timing_song(tool, rows)
    text, fields, pages = timing_text(rows)
    number, table = 0, b""
    for r in rows:
        number += bool(r["inst"])
        table += struct.pack(">4i2I8h", *(-1 if c is None else round(c * 100) for c in r["calc"]), r["line"], r["items"], r["small"] is not None,
                             -1 if r["base"] is None else r["base"], r["div"], r["small"] or (number if r["inst"] else 0), r["voices"], r["flags"],
                             r["switches"], r["chip"])
    sectors = -(-len(text) // 512)
    song2 = open(os.path.join(ROOT, "public/data/songs/amiga-hybrid/ladder-weather.hyb"), "rb").read()
    wait = page(["AMIGA HYBRID SOFTSYNTH: TIMING", "", "This disk measures how long each loop of the synth takes.", "",
                 "The screen now goes plain and changes colour.", "That takes less than a minute on a 68060, longer on others.", "",
                 "Then the result is written to this disk", "and the pages stay on the screen.", "", "There is no sound. Please wait."])
    files = {"rows.bin": table, "text.txt": text, "song.bin": song, "song2.bin": song2, "wait.txt": wait,
             "fields.i": "".join("%s equ %d\n" % kv for kv in {**fields, **COLUMNS}.items()).encode()}
    for name, data in files.items():
        open(os.path.join(work, name), "wb").write(data)
    defs = ["-DCORE_LEN=%d" % len(core), "-DROWS=%d" % len(rows), "-DPAGES=%d" % pages, "-DTEXT_SECTORS=%d" % sectors]
    size = len(assemble(tool, work, "timing.s", *defs, "-DIMG_SIZE=%d" % 0x50000))
    img = assemble(tool, work, "timing.s", *defs, "-DIMG_SIZE=%d" % (size + 3 & ~3))
    assert len(img) == size and sectors * 512 <= 0x4000
    disk = bytearray(boot_disk(tool, work, img, 0xF000))
    struct.pack_into(">I", disk, 1024 + 4, add_file(disk, text, 1024 + len(img)))
    fix_boot(disk)
    return bytes(disk), song, rows


# ---- disk 2

def tone(period, level, cycles_near=997.0, n=8192):
    k = round(cycles_near * n * period / CLOCK) | 1
    return np.round(level * np.sin(2 * np.pi * k * np.arange(n) / n)).astype(int), CLOCK / period * k / n


def square(a, b, n=56):
    return np.array([b] * (n // 2) + [a] * (n // 2))


def chirp(f0, f1, frames, period, level, total, log=False):
    rate = CLOCK / period
    n = int(frames * FRAME_LINES * LINE_CLOCKS / period)
    t, T = np.arange(n) / rate, n / rate
    phase = f0 * T / math.log(f1 / f0) * ((f1 / f0) ** (t / T) - 1) if log else f0 * t + (f1 - f0) * t * t / (2 * T)
    fade = np.minimum(1, np.minimum(np.arange(n), n - 1 - np.arange(n)) / 60)
    return np.concatenate([np.round(level * fade * np.sin(2 * np.pi * phase)).astype(int), np.zeros(total - n, int)])


def running_order():
    """The steps of disk 2. levels: 14-bit sample values of the loop, None = no sound; split: how they go to the channels."""
    steps = []

    def step(name, kind, seconds, levels, period=124, phase=0, split="plain", filt=0, **more):
        steps.append(dict(name=name, kind=kind, frames=round(seconds * 50), levels=levels, period=period, phase=phase, split=split, filter=filt, **more))

    marker = chirp(1000, 5000, 20, 124, 7000, 14400)
    step("Start marker", "marker", 0.5, marker)
    step("Silence, sound on", "silence", 2, np.zeros(56, int))
    step("Silence, sound off", "silence", 2, None)
    SMALL, LOUD, FAINT = 819, 7372, 82

    def sine(period, level, seconds=3, **kw):
        levels, freq = tone(period, level)
        label = {SMALL: "", LOUD: ", loud", FAINT: ", faint"}[level]
        method = {"plain": "14-bit", "table": "14-bit, correction table", "coarse": "8-bit only"}[kw.get("split", "plain")]
        step("Tone, period %d, %s%s, start %d" % (period, method, label, kw.get("phase", 0)), "tone", seconds, levels, period, freq=freq, level=level, **kw)

    sine(124, SMALL)
    sine(124, SMALL, split="table")
    sine(124, SMALL, split="coarse")
    sine(124, LOUD)
    sine(124, FAINT)
    sine(124, SMALL, phase=2)
    for phase in range(0, 64, 8):
        sine(128, SMALL, phase=phase)
    sine(128, SMALL, split="table")
    sine(128, LOUD)
    sine(160, SMALL)
    sine(160, SMALL, phase=16)
    sine(160, SMALL, split="table")
    sine(160, LOUD)
    sine(161, SMALL)
    sine(161, SMALL, split="table")
    sine(161, LOUD)
    for a, b in [(0, 64 << k) for k in range(7)] + [(0, -64), (0, -512), (0, -4096)] + [(0, 1), (0, 2), (0, 4), (0, 8), (0, 16), (0, 32), (0, 63), (63, 64), (-1, 0)]:
        step("Level step, %d to %d" % (a, b), "level", 1.5, square(a, b), a=a, b=b)
    sweep = chirp(20, 14000, 225, 124, 4000, 131070, log=True)
    step("Sweep, light filter off", "sweep", 4.5, sweep)
    step("Sweep, light filter on", "sweep", 4.5, sweep, filt=1)
    step("End marker", "marker", 0.5, marker[::-1])
    frame = 0
    for s in steps:
        # 227 x 11 lines = 1 clock further in the 64 clock volume cycle; the count of lines runs on over all steps.
        s["line"] = 20 + (11 * s["phase"] - (frame + 1) * FRAME_LINES - 20) % 64
        s["start"] = ((frame + 1) * FRAME_LINES + s["line"]) * LINE_CLOCKS / CLOCK
        frame += s["frames"]
        s["end"] = (frame * FRAME_LINES + 300) * LINE_CLOCKS / CLOCK
    zero = steps[0]["start"]
    for s in steps:
        s["start"] -= zero
        s["end"] -= zero
    return steps


def split(levels, how, table):
    """The bytes of the high (volume 64) and the low (volume 1) channel."""
    if how == "table":
        words = table[levels + 8192]
        return (words >> 8).astype(np.uint8).tobytes(), (words & 0xFF).astype(np.uint8).tobytes()
    low = np.zeros_like(levels) if how == "coarse" else levels & 63
    return ((levels >> 6) & 0xFF).astype(np.uint8).tobytes(), low.astype(np.uint8).tobytes()


def correction_table(tool, work, core):
    raw = tool.vasm(os.path.join(work, "table.bin"), os.path.join(core, "core/hy_correction.i"), "-m68020")
    assert len(raw) == 32768, len(raw)
    return np.frombuffer(raw, ">u2").astype(int)


def output_disk(tool, work, core):
    steps, table = running_order(), correction_table(tool, work, core)
    seconds = steps[-1]["end"]
    assert seconds < 240
    # The table of the core equals the plain split for now, so its tones share the same bytes.
    sounds, at, binary = bytearray(), {}, b""

    def place(data):
        if data not in at:
            at[data] = len(sounds)
            sounds.extend(data)
        return at[data]
    places = [None if s["levels"] is None else [place(d) for d in split(s["levels"], s["split"], table)] for s in steps]
    base = 0
    for turn in range(2):  # the image in front of the sounds has the same length in both turns
        binary = b""
        for i, (s, p) in enumerate(zip(steps, places)):
            text = lines(["     %2d of %d   %s" % (i + 1, len(steps), s["name"])]) + b"\0"
            words = 0 if p is None else len(s["levels"]) // 2
            high, low = p or (0, 0)
            binary += text + struct.pack(">7H2I", s["frames"], s["line"], s["period"], 64 if words else 0, 1 if words else 0, words, s["filter"], base + high, base + low)
        files = {"steps.bin": binary, "sounds.bin": bytes(sounds),
                 "ready.txt": page(["", "     AMIGA HYBRID SOFTSYNTH: SOUND OUTPUT", "", "     This disk plays %d short tests, %d seconds in all." % (len(steps), seconds), "", "     1. Connect the sound output to the recorder, both channels or one.",
                     "     2. Start the recording: WAV, 48000 Hz, 24 or 16 bit,", "        no automatic level, no effects.",
                     "     3. The loudest test is the first sound. It must not clip.", "", "     Then press the left mouse button."]),
                 "running.txt": page(["", "     AMIGA HYBRID SOFTSYNTH: SOUND OUTPUT", "", "     Playing. Do not touch the volume or the machine.", "", "", "     Test"]),
                 "done.txt": page(["", "     AMIGA HYBRID SOFTSYNTH: SOUND OUTPUT", "", "     All tests are done.", "", "     Stop the recording and save it as WAV.", "",
                                   "     Mouse button: play everything again."])}
        for name, data in files.items():
            open(os.path.join(work, name), "wb").write(data)
        img = assemble(tool, work, "output.s", "-DSTEPS=%d" % len(steps))
        base = len(img) - len(sounds)
    return boot_disk(tool, work, img, 0x6000)


# ---- both

def assemble(tool, work, source, *defs):
    return tool.vasm(os.path.join(work, "img.bin"), os.path.join(MEASURE, source), "-m68020", "-I" + work, "-I" + MEASURE,
                     "-I" + os.path.join(ROOT, "third-party/amiga-adf/amiga"), "-DIMG_BASE=%d" % tool.IMG_BASE, "-DCHIP_BASE=%d" % tool.CHIP_BASE, *defs)


def boot_disk(tool, work, img, chip):
    img += bytes(-len(img) % 512)
    defs = dict(IMG_BASE=tool.IMG_BASE, IMG_LEN=len(img), IMG_DISK=1024, BSS_BASE=tool.IMG_BASE + len(img), BSS_LEN=0, CHIP_BASE=tool.CHIP_BASE, CHIP_LEN=chip,
                ENTRY=tool.IMG_BASE)
    boot = tool.vasm(os.path.join(work, "boot.bin"), tool.BOOT, "-m68000", *("-D%s=%d" % kv for kv in defs.items())).ljust(1024, b"\0")
    assert len(boot) == 1024 and 1024 + len(img) <= ADF_SIZE
    disk = bytearray((boot + img).ljust(ADF_SIZE, b"\0"))
    fix_boot(disk)
    return bytes(disk)


def fix_boot(disk):
    disk[4:8] = bytes(4)
    total = sum(struct.unpack(">256I", disk[:1024]))
    while total >> 32:
        total = (total & 0xFFFFFFFF) + (total >> 32)
    struct.pack_into(">I", disk, 4, ~total & 0xFFFFFFFF)


def add_file(disk, data, used):
    """Makes the disk a readable AmigaDOS disk (fast file system) with one file whose sectors lie in a row; returns their
    offset. The program reads and writes them as plain sectors, a computer reads the file. The image counts as used blocks."""
    ROOT_BLOCK, BITMAP, HEADER, DATA = 880, 881, 882, 883
    blocks = -(-len(data) // 512)
    assert used <= ROOT_BLOCK * 512 and blocks <= 72
    disk[3] = 1  # DOS\1

    def block(number, longs, name):
        b = [0] * 128
        for at, value in longs.items():
            b[at] = value & 0xFFFFFFFF
        raw = bytearray(struct.pack(">128I", *b))
        raw[432:433 + len(name)] = bytes([len(name)]) + name.encode()
        struct.pack_into(">I", raw, 20, -sum(struct.unpack(">128I", raw)) & 0xFFFFFFFF)
        disk[number * 512:number * 512 + 512] = raw
    hashed = len(RESULTS)
    for c in RESULTS.upper().encode():
        hashed = (hashed * 13 + c) & 0x7FF
    block(ROOT_BLOCK, {0: 2, 3: 72, 6 + hashed % 72: HEADER, 78: -1, 79: BITMAP, 127: 1}, "Measure 1")
    block(HEADER, {0: 2, 1: HEADER, 2: blocks, 4: DATA, **{77 - i: DATA + i for i in range(blocks)}, 81: len(data), 125: ROOT_BLOCK, 127: -3}, RESULTS)
    taken = set(range(2, -(-used // 512))) | set(range(ROOT_BLOCK, DATA + blocks))
    bits = [0] * 128
    for b in range(2, 1760):
        if b not in taken:
            bits[1 + (b - 2) // 32] |= 1 << (b - 2) % 32
    bits[0] = -sum(bits) & 0xFFFFFFFF
    disk[BITMAP * 512:BITMAP * 512 + 512] = struct.pack(">128I", *bits)
    disk[DATA * 512:DATA * 512 + len(data)] = data
    return DATA * 512


def check(tool, work, core, song, rows):
    """Runs the calls of every mixer row on the host and compares the core's loop counters with the row's parts."""
    cli = os.path.join(ROOT, "musashi-host/tools/build/hy_cli")
    at_core, at_song, at_out = 0x10000, 0x60000, 0x1F0000
    at_work = at_song + len(song) + 63 & ~63
    call = lambda *a: ",".join("%x" % x for x in a)
    ram, out, number, bad = os.path.join(work, "ram"), os.path.join(work, "ram.out"), 0, 0
    for r in rows:
        number += bool(r["inst"])
        if r["small"] is not None:
            continue
        m = bytearray(0x200000)
        m[at_core:at_core + len(core)] = core
        m[at_song:at_song + len(song)] = song
        struct.pack_into(">H", m, at_song + 6, r["flags"])
        m[at_song + 0x19] = r["switches"]
        open(ram, "wb").write(m)
        mix = call(at_core + 8, at_work, *(at_out + 572 * i for i in range(4)))
        size, *_, state = (int(line.split()[0], 16) for line in subprocess.run(
            [cli, ram, out, call(at_core, at_song, 0, 0, 0, 0), call(at_core + 4, at_song, at_work, 0, 0, 0),
             *(call(at_core + 12, at_work, 0, 0, 0, 0, v, number, 49) for v in range(r["voices"])), *[mix] * 54, call(at_core + 28, at_work, 0, 0, 0, 0)],
            check=True, capture_output=True, text=True).stdout.splitlines())
        assert at_work + size < at_out
        after = open(out, "rb").read()
        ran = struct.unpack_from(">16I", after, state + 8)
        effects, sent = struct.unpack_from(">4I", after, state + 124), struct.unpack_from(">I", after, state + 140)[0]
        full = 54 * 572
        got = {name: n for name, n in zip(LOOPS, ran) if n}
        want = {}
        for part in r["expect"]:
            if ":" not in part:
                want[part.replace("Mono", "").replace("Twice", "")] = r["voices"] * full
        want_sent = sum(int(p[5:]) for p in r["expect"] if p.startswith("send:")) * full
        want_effects = tuple(full * ("effect:%d" % i in r["expect"]) for i in range(4))
        near = lambda a, b: a.keys() == b.keys() and all(abs(a[k] - b[k]) <= 4 * 32 for k in a)  # a block may end inside a slice
        ok = near(got, want) and abs(sent - want_sent) <= 128 and all(abs(a - b) <= 128 for a, b in zip(effects, want_effects))
        bad += not ok
        print("%-5s %-40s %s effects %s sent %d" % ("ok" if ok else "WRONG", r["name"], got, effects, sent))
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("outdir", nargs="?")
    ap.add_argument("--core", default=os.path.join(ROOT, "amiga-hybrid"))
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    if not a.outdir and not a.check:
        ap.error("OUTDIR or --check")
    tool = load_disk_tool(a.core)
    costs = json.load(open(os.path.join(a.core, "cost-table.json")))
    with tempfile.TemporaryDirectory() as work:
        core = tool.build_core(work)
        core += bytes(-len(core) % 4)
        open(os.path.join(work, "core.bin"), "wb").write(core)
        disk, song, rows = timing_disk(tool, work, core, costs)
        if a.check:
            sys.exit(1 if check(tool, work, core, song, rows) else 0)
        os.makedirs(a.outdir, exist_ok=True)
        for name, data in ((TIMING, disk), (OUTPUT, output_disk(tool, work, a.core))):
            open(os.path.join(a.outdir, name), "wb").write(data)
            print(os.path.join(a.outdir, name))


if __name__ == "__main__":
    main()

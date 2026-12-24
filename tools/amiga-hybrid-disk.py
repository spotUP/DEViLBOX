#!/usr/bin/env python3.11
"""Build the Amiga hybrid test disk (amiga-hybrid/disk/hy_disk.s), run it in the emulator rig and compare its Paula
buffers byte for byte with the same core on the Musashi host.

  python3.11 tools/amiga-hybrid-disk.py --purpose "<session>: hybrid disk"      68060 with fast RAM
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --cpu 68020 --voices 8    slow machine: overruns expected
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind sample             the sample voice (plan step 4)
  python3.11 tools/amiga-hybrid-disk.py --purpose ... --kind acid               the acid voice (plan step 6)
  python3.11 tools/amiga-hybrid-disk.py --build-only OUT.adf

PASS: the first 250 blocks equal, none changed while the disk copied it, the Paula pointers alternate between the two
buffers once per block, and the overrun counter reads 0 (with --expect-overruns: above 0, blocks still equal).
Needs numpy (adf-boot-check.py), vasmm68k_mot and musashi-host/tools/build/hy_cli (sh musashi-host/tools/build_hy_cli.sh). Silent: the emulator
gets SDL's dummy audio driver. The last result per machine goes to test-data/amiga-hybrid-disk.json.
"""
import argparse, importlib.util, json, math, os, resource, shutil, struct, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLI = os.path.join(ROOT, "musashi-host/tools/build/hy_cli")
BOOT = os.path.join(ROOT, "third-party/amiga-adf/adf/adf_boot.s")
RESULTS = os.path.join(ROOT, "test-data/amiga-hybrid-disk.json")
BLOCK, PERIOD, BLOCKS, CLOCK = 572, 124, 250, 3546895
MIX_BLOCK, NOTE_ON, NOTE_OFF = 8, 12, 16  # hy_core.s
NOTE_BLOCKS, SCALE = 15, (0, 2, 4, 5, 7, 9, 11, 12, 12, 11, 9, 7, 5, 4, 2, 0)
IMG_BASE, CHIP_BASE = 0x100000, 0x40000
RESULT, CAPTURE = CHIP_BASE + 0x1400, CHIP_BASE + 0x2000  # hy_disk.s
CAPTURE_LEN = BLOCKS * 4 * BLOCK
ADF_SIZE = 901120
KINDS = ("sample", "synth", "acid")  # the kind byte of an instrument
# The acid line in semitones, 7 blocks (0.14 s) a step: - rests, A accents, S slides into the note.
LINE_BLOCKS, LINE = 7, """0 0A 12 0 3S 0 10A 12S 0 - 0A 7 5S 3 0 12A
0 12A 0S 0 15A 12S 10 0 0A 0 7S 6S 5 3A 0 -2S""".split()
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
                  (0, 12, 0, 0, -12)[i % 5] & 0xFF, 20])


def acid_patch(i, voices):
    """Variant i of the acid voice: saw or square, and cutoff, resonance, envelope, decay and drive that change with it."""
    up = min(i, 16 - i)  # opens to the middle of the line and closes again
    return bytes([min(255, 440 // voices), 128, 0, 0, 0, 0, 0, 0, 1, 0, 255, 12, i >> 2 & 1, 112 + 6 * up, 170 + 10 * up, 70 + 5 * up,
                  60 + i % 4 * 8, 170, 20, (60, 140, 255, 200)[i & 3]])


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


def fixture(voices, kind):
    """The song (plan section 8: header, track pans, 16 instruments, patches, one sample), the calls of one round and its length.

    The instruments are 16 variants of one kind of voice: for the sample voice interpolation, no filter or low, band,
    high pass, drive; for the others see synth_patch and acid_patch. A round is the acid line, or a C major scale up and down, and every note takes the next variant."""
    n = 2048
    sample = bytes(round(200 * ((i * 16 / n) % 1) - 100) & 0xFF for i in range(n))  # 16 saw cycles
    pans = bytes((128, 100, 156)[v % 3] for v in range(voices))
    at_inst = 0x40 + 256
    at_patch = at_inst + 16 * 24
    at_sample = at_patch + 16 * 48
    song = bytearray(at_sample)
    song[0:4] = b"HYB1"
    struct.pack_into(">HHHH", song, 4, 1, 0, PERIOD, BLOCK)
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
        struct.pack_into(">BBHIIIII", song, at_inst + 24 * i, KINDS.index(kind), 0, round(261.63 * 128), at_patch + 48 * i, at_sample, n, 0, n)
        song[at_patch + 48 * i:at_patch + 48 * i + len(patch)] = patch
    if kind == "acid":
        return bytes(song) + sample + sample[:1], *acid_calls(voices)
    calls = []
    for k, semitones in enumerate(SCALE):
        calls += [(k * NOTE_BLOCKS, NOTE_ON, v, 49 + semitones, (k + v) % 16 + 1) for v in range(voices)]
        calls += [(k * NOTE_BLOCKS + 11, NOTE_OFF, v, 0, 0) for v in range(voices)]
    return bytes(song) + sample + sample[:1], calls, len(SCALE) * NOTE_BLOCKS


def vasm(out, src, *args):
    subprocess.run(["vasmm68k_mot", "-quiet", "-nowarn=41", "-Fbin", *args, "-o", out, src], check=True)
    return open(out, "rb").read()


def build(work, voices, kind):
    song, calls, length = fixture(voices, kind)
    table = b"".join(struct.pack(">5H", *c) for c in calls) + struct.pack(">HH", length, 0)
    for name, data in (("song.bin", song), ("calls.bin", table)):
        open(os.path.join(work, name), "wb").write(data)
    core = vasm(os.path.join(work, "core.bin"), os.path.join(ROOT, "amiga-hybrid/core/hy_core.s"), "-m68020", "-no-opt")
    img = vasm(os.path.join(work, "img.bin"), os.path.join(ROOT, "amiga-hybrid/disk/hy_disk.s"), "-m68020", "-I" + work,
               "-I" + os.path.join(ROOT, "amiga-hybrid/amiga"), "-DIMG_BASE=%d" % IMG_BASE, "-DCHIP_BASE=%d" % CHIP_BASE, "-DCAPTURE_BLOCKS=%d" % BLOCKS)
    img += bytes(-len(img) % 512)
    defs = dict(IMG_BASE=IMG_BASE, IMG_LEN=len(img), IMG_DISK=1024, BSS_BASE=IMG_BASE + len(img), BSS_LEN=0,
                CHIP_BASE=CHIP_BASE, CHIP_LEN=CAPTURE + CAPTURE_LEN - CHIP_BASE, ENTRY=IMG_BASE)
    boot = bytearray(vasm(os.path.join(work, "boot.bin"), BOOT, "-m68000", *("-D%s=%d" % kv for kv in defs.items())).ljust(1024, b"\0"))
    total = sum(struct.unpack(">256I", boot))
    while total >> 32:
        total = (total & 0xFFFFFFFF) + (total >> 32)
    struct.pack_into(">I", boot, 4, ~total & 0xFFFFFFFF)
    assert len(boot) == 1024 and 1024 + len(img) <= ADF_SIZE
    return (bytes(boot) + img).ljust(ADF_SIZE, b"\0"), (core, song, calls, length)


def musashi(work, parts):
    """The first BLOCKS blocks from the host, and its speed against real time."""
    core, song, notes, length = parts
    at_core, at_song, at_work, at_out = 0x1000, 0x40000, 0x50000, 0x60000
    ram, out = os.path.join(work, "ram"), os.path.join(work, "ram.out")
    m = bytearray(0x200000)
    m[at_core:at_core + len(core)], m[at_song:at_song + len(song)] = core, song
    open(ram, "wb").write(m)
    call = lambda *a: ",".join("%x" % x for x in a)
    calls = [call(at_core + 4, at_song, at_work, 0, 0, 0)]
    for b in range(BLOCKS):
        calls += [call(at_core + entry, at_work, 0, 0, 0, 0, track, inst, note)
                  for at, entry, track, note, inst in notes if at == b % length]
        calls.append(call(at_core + MIX_BLOCK, at_work, *(at_out + (4 * b + c) * BLOCK for c in range(4))))
    t0 = resource.getrusage(resource.RUSAGE_CHILDREN).ru_utime
    subprocess.run([CLI, ram, out, *calls], check=True, stdout=subprocess.DEVNULL)
    used = resource.getrusage(resource.RUSAGE_CHILDREN).ru_utime - t0
    speed = BLOCKS * BLOCK * PERIOD / CLOCK / used
    return open(out, "rb").read()[at_out:at_out + CAPTURE_LEN], speed


def pointer_faults(writes):
    """Paula's pointers must alternate between buffers A and B, one write per channel and block, one block apart."""
    bad = []
    for c in range(4):
        ptr = [(t, v) for t, v in writes.get((c, "PTR"), []) if CHIP_BASE <= v < RESULT]
        want = [CHIP_BASE + (c + 4 * (i & 1)) * BLOCK for i in range(len(ptr))]
        if len(ptr) < BLOCKS or [v for _, v in ptr] != want:
            bad.append("channel %d: %d pointer writes, not alternating" % (c, len(ptr)))
        gaps = [b - a for (a, _), (b, _) in zip(ptr[2:], ptr[3:])]  # write 0 is the start, write 1 comes right after it
        late = [g for g in gaps if abs(g - BLOCK * PERIOD / CLOCK) > 0.001]
        if late:
            bad.append("channel %d: %d blocks not %.2f ms after the one before" % (c, len(late), 1000 * BLOCK * PERIOD / CLOCK))
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--purpose", help="emulator window title")
    ap.add_argument("--cpu", choices=sorted(MACHINES), default="68060")
    ap.add_argument("--voices", type=int, default=1, choices=range(1, 256), metavar="1-255")
    ap.add_argument("--kind", choices=KINDS, default="synth")
    ap.add_argument("--expect-overruns", action="store_true")
    ap.add_argument("--build-only", metavar="ADF")
    a = ap.parse_args()
    if not a.build_only and not a.purpose:
        ap.error("--purpose is needed to run the disk")
    work, dumps = tempfile.mkdtemp(prefix="hydisk-"), []
    try:
        disk, parts = build(work, a.voices, a.kind)
        if a.build_only:
            with open(a.build_only, "xb") as f:
                f.write(disk)
            return print(a.build_only)
        want, speed = musashi(work, parts)

        spec = importlib.util.spec_from_file_location("adf_boot_check", os.path.join(ROOT, "tools/adf-boot-check.py"))
        abc = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(abc)
        adf, log = os.path.join(work, "amiga-hybrid.adf"), os.path.join(work, "paula.log")
        open(adf, "wb").write(disk)
        os.environ.update(SDL_AUDIO_DRIVER="dummy", SDL_AUDIODRIVER="dummy", UPROUGH_CIALOG=log)
        t0 = time.time()
        r = abc.check(adf, a.purpose, "a1200", None, False, MACHINES[a.cpu], "0x%x:%d,0x%x:16" % (CAPTURE, CAPTURE_LEN, RESULT))
        rig_speed = abc.emulated_seconds(log) / (time.time() - t0)  # emulator start and disk included
        dumps = r.get("dumps", [])
        if len(dumps) != 2:
            sys.exit("no dump: %s" % r.get("fail_reason"))
        got = open(dumps[0], "rb").read()
        unsafe, seen, mixed, overruns = struct.unpack(">4I", open(dumps[1], "rb").read())
        size = 4 * BLOCK
        wrong = [b for b in range(BLOCKS) if got[b * size:(b + 1) * size] != want[b * size:(b + 1) * size]]
        writes = abc.paula_writes(log, True)
        faults = [] if a.expect_overruns else pointer_faults(writes)
        ticks = [t for t, _ in writes[(0, "PTR")]]
        ok = r["verdict"] == "PASS" and not wrong and not unsafe and not faults and seen == BLOCKS and (overruns > 0) == a.expect_overruns
        row = dict(verdict="PASS" if ok else "FAIL", cpu=a.cpu, voices=a.voices, kind=a.kind, blocksCompared=BLOCKS, bytesCompared=len(want),
                   blocksDifferent=len(wrong), firstDifferent=wrong[:1], blocksUnsafe=unsafe, blocksMixed=mixed, overruns=overruns,
                   paulaFaults=faults, distinctBytes=len(set(want)), rig=r["verdict"], rigReason=r.get("fail_reason"),
                   musashiTimesRealtime=round(speed, 1), rigTimesRealtime=round(rig_speed, 2), lastPaulaWriteSeconds=round(ticks[-1] - ticks[0], 2), time=time.strftime("%Y-%m-%d %H:%M:%S"))
        res = json.load(open(RESULTS)) if os.path.exists(RESULTS) else {}
        res["%s, %d voices%s" % (a.cpu, a.voices, "" if a.kind == "sample" else ", " + a.kind)] = row
        json.dump(res, open(RESULTS, "w"), indent=1)
        print(json.dumps(row, indent=1))
        sys.exit(0 if ok else 1)
    finally:
        for d in {os.path.dirname(x) for x in dumps} | {work}:
            shutil.rmtree(d, ignore_errors=True)


if __name__ == "__main__":
    main()

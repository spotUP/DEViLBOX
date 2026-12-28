#!/usr/bin/env python3
"""The 68060 loops of up-rough-ting/amiga/tg_fx.s against the C loops of up-rough-ting/core/ur_fx.c.

  python3.11 tools/up-rough-ting-fx-check.py --work DIR [--seeds N] [--mutant] [--tank | --whole]

Both are compiled for the 68060 and run on Musashi with the same random sound and knobs (tg_fx_check.c): Distortion (its bend,
not the low pass behind it), Chorus, Compressor, the compressor of the output, Phaser. A hash covers every output sample, what
the effect keeps and the chorus line. Prints the calculated cycles for a stereo sample (1 an instruction, 2 a multiply, 38 a
divide; no pairing, no cache: not a hardware figure) and ends with 1 when a hash differs. --mutant: one number in the phaser of
tg_fx.s is one step off, and the check must end with 1. While ur_fx.c does not call tg_fx.s yet, the patch
thoughts/spot/patches/ting-fx-asm-core-2026-12-27.patch is applied to a copy. Needs m68k-elf-gcc, vasmm68k_mot, cc.

--tank: the same for tg_tank.s and tg_delay.s against the Reverb and the Delay of up-rough-ting/core/ur_voice.c
(tg_tank_check.c): the whole voice section runs, with its own tables; one seed in four turns only the knobs the kit has. The
hash covers the sound, the row and its lines. --mutant: one number in each file is one step off.
The row Filter is the effect Filter (low pass, then high pass, both knobs in the middle for the cost) against tg_filter of
tg_fx.s; its mutant adds 1 to the lows it keeps. Without --tank, --mutant 2 puts the wrong number of the Chorus in the loop
for ramps that stand.
The row Distortion low pass is the one low pass ur_fx.c runs behind the bend, its knob in the middle for the cost. --mutant 4, 5,
6: only the way into ur_voice_render (tg_in), the way out (tg_out) or the gain loop (tg_scaled) of tg_fx.s is wrong.
Without --tank, --mutant 10, 11, 12: only the holding of the Phaser's sound to the top of its room, its loop for ramps that
stand, or the holding to the bottom is wrong. Every ninth block the check sets the Phaser's stages to the ends of the room.
The effects run at half the rate of the sound (14302 Hz): a row is the cost of a stereo sample there, so half of it counts for a
sample of the sound; the row Half rate is the way down and up (weights 1 2 1 and a straight line, no multiplication), C on both sides, for a sample
of the sound. The output
compressor runs at the rate of the sound. --tank, Reverb, tank at half: the Reverb under a sound at 28604 Hz.
--tank --mutant 7, 8, 9: only the one pole of a tone filter in the loop of the Reverb around the tank (tg_quick), the making
small of a sample (SMALL) or the spring (its 24 stages as they are written now) of tg_tank.s is wrong.
--whole: all seven effects on, one run through ur_fx_render with the real voice sections, 572 samples a call as the kit hands
them: the cost of a stereo sample of the sound with the work between the effects in it. Its --mutant numbers are those of --tank.
The row The four in stereo has Delay, Reverb, Chorus and Phaser on: only there a side goes around the Phaser. --whole --mutant 23, 24:
only the taking apart (tg_side_split) or the putting together (tg_side_join) is wrong, in that row alone.
--hashes: prints the hashes of the 68060 side for every row and seed, to hold a new form of both sides against the old one.
"""
import argparse, math, os, struct, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HERE, CORE = (os.path.join(ROOT, p) for p in ("up-rough-ting/amiga", "up-rough-ting/core"))
MUSASHI, HOST, RUNTIME = (os.path.join(ROOT, p) for p in ("third-party/musashi", "musashi-host", "tools/asm68k-to-c/runtime"))
PATCH = os.path.join(ROOT, "thoughts/spot/patches/ting-fx-asm-core-2026-12-27.patch")
BASE, TABLES, RAM, RATE = 0x10000, 0x200000, 0x800000, 28604
TANK = [("Delay", 1), ("Reverb", 2), ("Filter", 3), ("Distortion low pass", 4), ("Reverb, tank at half", 5)]
KINDS = [("Distortion (bend)", 3), ("Chorus", 4), ("Compressor", 6), ("Output compressor", 0), ("Phaser", 7), ("Half rate down, up", 8)]


def run(*args, **more):
    return subprocess.run(args, check=True, **more)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--tank", action="store_true"); p.add_argument("--whole", action="store_true"); p.add_argument("--hashes", action="store_true"); p.add_argument("--work", required=True); p.add_argument("--seeds", type=int, default=12); p.add_argument("--mutant", type=int, nargs="?", const=1, default=0)
    o = p.parse_args()
    work = os.path.abspath(o.work); gen = os.path.join(work, "gen")
    os.makedirs(gen, exist_ok=True)
    kinds, check, loops = (TANK, "tg_tank_check.c", ["tg_tank", "tg_delay", "tg_fx"]) if o.tank else (KINDS, "tg_fx_check.c", ["tg_fx"])
    if o.whole: kinds, loops = [("All seven, one run", 9), ("The four in stereo", 10)], ["tg_tank", "tg_delay", "tg_fx"]
    source = open(os.path.join(CORE, "ur_fx.c")).read()
    if o.tank: pass
    elif "UR_FX_ASM" in source: open(os.path.join(work, "ur_fx.c"), "w").write(source)
    else: run("patch", "-s", "-o", os.path.join(work, "ur_fx.c"), os.path.join(CORE, "ur_fx.c"), PATCH)
    for name in loops: run("vasmm68k_mot", "-quiet", "-m68060", "-Felf", *(["-DRMUTANT=%d" % (o.mutant - 3)] if o.mutant > 3 else ["-DMUTANT=%d" % o.mutant] if o.mutant else []), "-o", os.path.join(work, name + ".o"), os.path.join(HERE, name + ".s"))
    flags = ["-std=gnu99", "-O2", "-m68060", "-msoft-float", "-fomit-frame-pointer", "-ffreestanding", "-fno-delete-null-pointer-checks",
             "-fno-tree-loop-distribute-patterns", "-Wall", "-Wextra", "-Wno-array-bounds", "-Wno-unused-function", "-I" + work, "-I" + HERE, "-I" + CORE, "-c", os.path.join(HERE, check)]
    voice = ["voice_" + m for m in "effects presets init init_cheap preset chain set get target lfo handle shake sample trigger render".split()] # every public name of ur_voice.h
    names = lambda x: ["-Dur_%s=%s_%s" % (n, x, n) for n in (voice if o.tank else ["fx_" + m for m in ("init", "set", "render", "master")] + (voice if o.whole else []))]
    run("m68k-elf-gcc", *flags, "-DMAIN", "-o", os.path.join(work, "main.o"))
    run("m68k-elf-gcc", *flags, "-DRUN=run_c", *names("c"), "-o", os.path.join(work, "c.o"))
    run("m68k-elf-gcc", *flags, "-DRUN=run_asm", "-DUR_FX_ASM", *names("asm"), "-o", os.path.join(work, "asm.o"))
    if o.whole:
        for x, more in (("c", []), ("asm", ["-DUR_FX_ASM"])): run("m68k-elf-gcc", *flags[:-1], os.path.join(CORE, "ur_voice.c"), *more, *names(x), "-o", os.path.join(work, "v" + x + ".o"))
    libgcc = run("m68k-elf-gcc", "-m68060", "-msoft-float", "-print-libgcc-file-name", capture_output=True, text=True).stdout.strip()
    elf = os.path.join(work, "fx.elf")
    run("m68k-elf-ld", "-Ttext=0x%x" % BASE, "-e", "e_c", "--no-warn-rwx-segments", "-o", elf, "main.o", "c.o", "asm.o", *(["vc.o", "vasm.o"] if o.whole else []), *(n + ".o" for n in loops), libgcc, cwd=work)
    run("m68k-elf-objcopy", "-O", "binary", elf, os.path.join(work, "fx.bin"))
    sym = {n: int(a, 16) for a, _, n in (l.split() for l in run("m68k-elf-nm", elf, capture_output=True, text=True).stdout.splitlines() if len(l.split()) == 3)}
    # the tables of the voice section, near enough: any table proves the same
    image = bytearray(RAM); code = open(os.path.join(work, "fx.bin"), "rb").read()
    image[BASE:BASE + len(code)] = code
    sine = [round(32767 * math.sin(2 * math.pi * i / 1024)) for i in range(1025)]
    cutoffs = [round(math.tan(math.pi * min(20 * 2 ** (i / 12.7), RATE * 0.45) / RATE) * (1 << 24)) for i in range(130)]
    image[TABLES:TABLES + 2050] = struct.pack(">1025h", *sine); image[TABLES + 4096:TABLES + 4096 + 520] = struct.pack(">130i", *cutoffs)
    ram = os.path.join(work, "ram"); open(ram, "wb").write(image)
    exe = os.path.join(work, "tg_fx_cost")
    run("cc", "-O2", "-o", os.path.join(gen, "m68kmake"), os.path.join(MUSASHI, "m68kmake.c"), stderr=subprocess.DEVNULL)
    run(os.path.join(gen, "m68kmake"), gen, os.path.join(MUSASHI, "m68k_in.c"), stdout=subprocess.DEVNULL)
    run("cc", "-O2", "-w", "-I" + HERE, '-DMUSASHI_CNF="tg_fx_cost.h"', "-DAH_RAM_SIZE=0x%xu" % RAM, *("-I" + d for d in (gen, MUSASHI, os.path.join(HOST, "src"), RUNTIME)),
        "-o", exe, os.path.join(HERE, "tg_fx_cost.c"), os.path.join(HOST, "src/amiga_host.c"), os.path.join(RUNTIME, "paula_soft.c"),
        os.path.join(MUSASHI, "m68kcpu.c"), os.path.join(gen, "m68kops.c"), os.path.join(MUSASHI, "softfloat/softfloat.c"), "-lm")
    calls = ["%x %x %x %x" % (sym[e], seed, kind, go) for _, kind in kinds for seed in range(1, o.seeds + 1) for e, go in (("e_c", 0), ("e_c", 1), ("e_asm", 1), ("e_c", 2), ("e_c", 3), ("e_asm", 3))]
    out = [l.split() for l in run(exe, ram, input="\n".join(calls) + "\n", capture_output=True, text=True).stdout.splitlines()]
    if len(out) != len(calls): sys.exit("[ERROR] the program stopped: %s" % out[-1:])
    os.remove(ram)
    bad = 0
    print("%-18s %5s %9s %9s %7s   block of 572, percent of 20 ms" % ("effect", "seeds", "C", "68060", "same"))
    for k, (name, _) in enumerate(kinds):
        rows = [out[(k * o.seeds + s) * 6:(k * o.seeds + s) * 6 + 6] for s in range(o.seeds)]
        samples = sum(int(r[3][1], 16) for r in rows) # the cost: knobs still, full blocks, the making of the sound taken off
        c, a = (sum(int(r[i][0]) - int(r[3][0]) for r in rows) / samples for i in (4, 5))
        differ = sum(r[1][1] != r[2][1] or r[4][1] != r[5][1] for r in rows); bad += differ
        if o.hashes: print("hashes %s: %s" % (name, " ".join(r[2][1] + "." + r[5][1] for r in rows)))
        print("%-18s %5d %9.1f %9.1f %7s   %.1f -> %.1f" % (name, o.seeds, c, a, "[OK]" if not differ else "[ERROR] %d" % differ, c * 572 / 1e4, a * 572 / 1e4))
    sys.exit(1 if bad else 0)


main()

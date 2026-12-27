"""Builds TingKernels (tk_main.s, tk_kernels.s) as a shell command for the real machine, with its icon and checksums, and checks on this
Mac what can be checked here, with the 68k code itself on the Musashi host:

  1. the multiply of both exact kernels against mul() of the core on 1 million random pairs,
  2. the integer and the FPU exact kernel against the lines of filter_run() they stand for, the 16 bit one against its own
     arithmetic, the double one against Python's doubles,
  3. the reading of the cache mode from transparent registers and page tables, on tables made here,
  4. the measuring loop and the text, with facts set here. Its numbers are Musashi's and say nothing of a 68060.

Not run here: the start from a shell, the arguments, Ctrl-C, the reading of the processor's registers, the FPU proof, the timer of the real CIA, the file.

  ~/.claude/bin/buildq --purpose "..." --result FILE -- nice -n 19 python3.11 up-rough-ting/amiga/measure/tk_build.py --work DIR --program DIR/TingKernels
"""
import argparse, hashlib, os, random, re, struct

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
TOOL = os.path.join(ROOT, "tools/up-rough-ting-amiga.py")
KERNELS, MAIN, DATA, TABLES = 0x100000, 0x110000, 0x200000, 0x600000  # where the check puts the code, the samples, the page tables
INT, FPU, DBL, W16, MUL_INT, MUL_FPU = (KERNELS + 4 * i for i in range(6))  # tk_kernels.s
REPORT, MODE, MEASURE = (MAIN + 4 * i for i in range(1, 4))                # tk_main.s
SAMPLES, PAIRS, RUNS = 572, 250000, 4
FACTS = ("PCR", "CACR", "TC", "URP", "SRP", "DTT0", "DTT1", "ITT0", "ITT1", "IS060", "FPU", "MODE0", "FROM0", "MODE1", "FROM1", "ECLOCK", "MEMORY", "TIMER")
MUL = "(a >> 15) * c + (((a & 32767) * c + 16384) >> 15)"  # mul() of the core, as it is written there


def tool():
    source = open(TOOL).read().rstrip()
    assert source.endswith("\nmain()")  # it has no __main__ guard: take everything but its last line
    names = {"__file__": TOOL, "__name__": "up_rough_ting_amiga"}
    exec(compile(source[:-len("main()")], TOOL, "exec"), names)
    return names


def s32(v):
    return (v + 0x80000000 & 0xFFFFFFFF) - 0x80000000


def s16(v):
    return (v + 0x8000 & 0xFFFF) - 0x8000


def mul(a, c):
    return eval(MUL)


def stage(x, s):
    """One sample of filter_run() of ur_voice.c: low output, no limiter, up and even 0. s: low, band, r1, r2, g, k, d, g.s, -k.s, d.s"""
    low, band, r1, r2, g, k, d, gs, ks, ds = s
    h = s32(mul(band, k) << ks)
    h = s32(mul(s32(x - h - low), d) + (1 << (ds - 1))) >> ds
    step = s32(mul(h, g) + r1)
    r1 = step & ((1 << gs) - 1)
    step >>= gs
    b = s32(band + step)
    band = s32(b + step)
    step = s32(mul(b, g) + r2)
    r2 = step & ((1 << gs) - 1)
    s[:4] = s32(low + (step >> gs)), band, r1, r2
    return s[0]


def stage16(x, s):
    low, band, g, k, d = s
    h = s16(d * s16(x - s16(k * band >> 14) - low) >> 15)
    step = s16(h * g >> 15)
    b = s16(band + step)
    s[:2] = s16(low + s16(b * g >> 15)), s16(b + step)
    return s[0]


def stage_double(x, s):
    low, band, g, k, d = s
    step = (x - k * band - low) * d * g
    b = band + step
    s[:2] = low + b * g, b + step
    return s[0]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--work", required=True, help="folder for what is built on the way")
    p.add_argument("--program", required=True, help="write the program here, with its icon and checksums")
    a = p.parse_args()
    work = os.path.abspath(a.work)
    os.makedirs(work, exist_ok=True)
    t = tool()
    run, vasm = t["run"], t["vasm"]
    assert MUL in open(os.path.join(ROOT, "up-rough-ting/core/ur_fx.c")).read() and MUL in open(os.path.join(ROOT, "up-rough-ting/core/ur_voice.c")).read(), "mul() of the core has changed"

    kernels = vasm(os.path.join(work, "tk_kernels.bin"), os.path.join(HERE, "tk_kernels.s"), "-m68060", "-Fbin")
    image = vasm(os.path.join(work, "tk_main.bin"), os.path.join(HERE, "tk_main.s"), "-m68060", "-Fbin")
    vasm(a.program, os.path.join(HERE, "tk_main.s"), "-m68060", "-Fhunkexe", "-nosym")
    exe = open(a.program, "rb").read()
    # one hunk that needs no change where it is loaded: header, the code as it is in the image, the end
    assert exe[:24] == struct.pack(">6I", 0x3F3, 0, 1, 0, 0, len(image) // 4) and exe[24:] == struct.pack(">2I", 0x3E9, len(image) // 4) + image + struct.pack(">I", 0x3F2)
    assert all(image[i:i + 2] == b"\x4e\xfa" for i in range(0, 16, 4)) and all(kernels[i:i + 2] == b"\x4e\xfa" for i in range(0, 24, 4)), "an entry is not 4 bytes"
    open(a.program + ".info", "wb").write(t["icon"]())
    sums = "".join("%s  %s\n" % (hashlib.sha256(open(a.program + end, "rb").read()).hexdigest(), os.path.basename(a.program) + end) for end in ("", ".info"))
    open(a.program + ".sha256", "w").write(sums)
    print("program %d bytes\n%s" % (len(exe), sums), end="")
    vars_at, v_facts, v_results, v_text, v_blocks, v_state, v_work = struct.unpack_from(">7I", image, 16)

    # the host of the tool, with a 68040 (tk_host.c)
    _, gen = t["hy_cli"](work)
    host = os.path.join(ROOT, "musashi-host")
    cc = ["cc", "-O2", "-w", '-DMUSASHI_CNF="m68kconf_host.h"', "-DAH_RAM_SIZE=0x800000u", *t["include"](gen)]
    run(*cc, "-Dm68k_set_cpu_type=tk_cpu", "-c", os.path.join(host, "src/amiga_host.c"), "-o", os.path.join(work, "amiga_host.o"))
    cli = os.path.join(work, "tk_cli")
    run(*cc, "-o", cli, os.path.join(host, "tools/hy_cli.c"), os.path.join(work, "amiga_host.o"), os.path.join(HERE, "tk_host.c"),
        *(s for s in t["host_sources"](gen) if not s.endswith("amiga_host.c")), "-lm")
    ram = os.path.join(work, "ram")

    def go(pokes, *calls):
        """Memory with the code and `pokes` (address, bytes); calls of (entry, a0, a1, d0) -> the registers after each, the memory"""
        memory = bytearray(0x800000)
        for at, data in ((KERNELS, kernels), (MAIN, image), *pokes):
            memory[at:at + len(data)] = data
        open(ram, "wb").write(memory)
        out = run(cli, ram, ram, *("%x,%x,%x,0,0,0,%x,0,0" % c for c in calls), capture_output=True, text=True).stdout.splitlines()
        assert len(out) == len(calls)
        memory = open(ram, "rb").read()
        os.remove(ram)
        return [[int(v, 16) for v in line.split()] for line in out], memory

    # 1. mul(): edges and random pairs. One pair is left out: a = -2^31 with c = -32768 gives 2^31, which 32 bits do not hold
    # (C and tk_int wrap, the FPU stops at the highest number); no value of the core is that large.
    rnd = random.Random(60)
    edge_a = [0, 1, -1, 32767, 32768, -32768, -32769, 16384, -16384, 0x7FFFFFFF, -0x80000000, -0x7FFFFFFF, 0x7FFF8000, 0x40000000]
    edge_c = [0, 1, -1, 32768, -32768, 32767, -32767, 16384, -16384]
    pairs = [(x, c) for x in edge_a for c in edge_c if (x, c) != (-0x80000000, -32768)]
    pairs += [(rnd.randrange(-1 << 31, 1 << 31), rnd.randint(-32768, 32768)) for _ in range(PAIRS * RUNS - len(pairs))]
    for r in range(RUNS):
        part = pairs[r * PAIRS:(r + 1) * PAIRS]
        want = struct.pack(">%di" % PAIRS, *(mul(x, c) for x, c in part))
        _, memory = go([(DATA, struct.pack(">%di" % (2 * PAIRS), *(v for pair in part for v in pair)))],
                       (MUL_INT, DATA, DATA + 0x200000, PAIRS), (MUL_FPU, DATA, DATA + 0x300000, PAIRS))
        for name, at in (("tk_int", DATA + 0x200000), ("tk_fpu", DATA + 0x300000)):
            got = memory[at:at + 4 * PAIRS]
            bad = next((i for i in range(PAIRS) if got[4 * i:4 * i + 4] != want[4 * i:4 * i + 4]), None)
            assert bad is None, "%s: mul%r is %d, not %d" % (name, part[bad], struct.unpack_from(">i", got, 4 * bad)[0], mul(*part[bad]))
    print("PASS: the multiply of tk_int and of tk_fpu is mul() of the core on %d pairs (all but a = -2^31 with c = -32768)" % len(pairs))

    # 2. the stage: three blocks one after the other, so the state goes on
    blocks = 3
    for coefs in ((29491, 16384, 31189, 1, 2, 1), (20000, 30000, 32768, 2, 0, 1), (32768, 32768, 16384, 3, 1, 2), (-20000, 12345, -30000, 1, 0, 3)):
        x = [rnd.randrange(-1 << 20, 1 << 20) for _ in range(blocks * SAMPLES)]
        state = [0, 0, 0, 0, *coefs]
        want = struct.pack(">%di" % len(x), *(stage(v, state) for v in x))
        for name, entry in (("tk_int", INT), ("tk_fpu", FPU)):
            _, memory = go([(DATA, struct.pack(">%di" % len(x), *x)), (DATA + 0x10000, struct.pack(">10i", 0, 0, 0, 0, *coefs))],
                           *((entry, DATA + 4 * SAMPLES * b, DATA + 0x10000, SAMPLES) for b in range(blocks)))
            assert memory[DATA:DATA + 4 * len(x)] == want, "%s is not filter_run() with %r" % (name, coefs)
            assert struct.unpack_from(">4i", memory, DATA + 0x10000) == tuple(state[:4]), "%s leaves another state with %r" % (name, coefs)
    print("PASS: tk_int and tk_fpu give the bits of filter_run(), 4 settings, %d samples each" % (blocks * SAMPLES))

    x = [rnd.randrange(-4096, 4096) for _ in range(blocks * SAMPLES)]
    state = [0, 0, 14746, 32767, 15594]
    want = struct.pack(">%dh" % len(x), *(stage16(v, state) for v in x))
    _, memory = go([(DATA, struct.pack(">%dh" % len(x), *x)), (DATA + 0x10000 + 80, struct.pack(">3h", *state[2:]))],
                   *((W16, DATA + 2 * SAMPLES * b, DATA + 0x10000, SAMPLES) for b in range(blocks)))
    assert memory[DATA:DATA + 2 * len(x)] == want, "tk_w16 is not its arithmetic"
    print("PASS: tk_w16 gives the bits of its arithmetic")

    x = [float(rnd.randrange(-1 << 20, 1 << 20)) for _ in range(blocks * SAMPLES)]
    state = [0.0, 0.0, 29491 / 65536, 2.0, 31189 / 65536]
    want = [stage_double(v, state) for v in x]
    _, memory = go([(DATA, struct.pack(">%dd" % len(x), *x)), (DATA + 0x10000 + 40, struct.pack(">5d", 0, 0, *state[2:]))],
                   *((DBL, DATA + 8 * SAMPLES * b, DATA + 0x10000, SAMPLES) for b in range(blocks)))
    got = struct.unpack_from(">%dd" % len(x), memory, DATA)
    assert all(abs(g - w) <= 1e-9 * max(1.0, abs(w)) for g, w in zip(got, want)), "tk_dbl is not the filter"
    print("PASS: tk_dbl is the same filter in doubles (%s)" % ("the same bits as Python's" if list(got) == want else "within 1 part in 10^9 of Python's; Musashi rounds otherwise"))

    # 3. the cache mode of the address 0x12345678
    facts = lambda **v: struct.pack(">%dI" % len(FACTS), *(v.get(n, 0) for n in FACTS))
    at = 0x12345678
    root, pointer, page, far = TABLES, TABLES + 0x200, TABLES + 0x400, TABLES + 0x800
    tables = lambda index, entry, target=0: [(root + 4 * (at >> 25), struct.pack(">I", pointer | 2)), (pointer + 4 * (at >> 18 & 127), struct.pack(">I", page | 3)),
                                             (page + 4 * index, struct.pack(">I", entry)), (far, struct.pack(">I", target))]
    cases = [
        ("DTT0", dict(DTT0=0x1200C020), [], (1, 0)),
        ("DTT1, with bits that do not count", dict(DTT0=0x1300C020, DTT1=0x100FA040), [], (2, 1)),
        ("a register for user mode only does not count", dict(DTT0=0x12008020, TC=0x0200), [], (2, 3)),
        ("a register for supervisor mode", dict(DTT0=0x1200A060), [], (3, 0)),
        ("translation off", dict(TC=0x0100), [], (1, 3)),
        ("pages of 4 KB", dict(TC=0x8000, SRP=root), tables(at >> 12 & 63, 0x12345021), (1, 2)),
        ("pages of 8 KB", dict(TC=0xC000, SRP=root | 0x1FF), tables(at >> 13 & 31, 0x12344043), (2, 2)),
        ("a descriptor that lies elsewhere", dict(TC=0x8000, SRP=root), tables(at >> 12 & 63, far | 2, 0x12345001), (0, 2)),
        ("no valid page", dict(TC=0x8000, SRP=root), tables(at >> 12 & 63, 0x12345020), (4, None)),
        ("no table", dict(TC=0x8000, SRP=root), [], (4, None)),
    ]
    for name, v, pokes, (mode, source) in cases:
        (regs,), _ = go([(DATA, facts(**v)), *pokes], (MODE, DATA, 0, at))
        assert regs[0] == mode and source in (None, regs[1]), "cache mode, %s: %r" % (name, regs[:2])
    print("PASS: the cache mode is read right in %d cases" % len(cases))

    # 4. the measuring loop and the text
    def text(blocks_each, **v):
        pokes = [(MAIN + vars_at + v_facts, facts(**v)), (MAIN + vars_at + v_blocks, struct.pack(">I", blocks_each))]
        regs, memory = go(pokes, *([(MEASURE, 0, 0, 0)] if v.get("TIMER") else []), (REPORT, 0, 0, 0))
        return memory[MAIN + vars_at + v_text:MAIN + vars_at + v_text + regs[-1][0]].decode("ascii")

    assert "not a 68060" in text(16) and "nothing was timed" in text(16, IS060=1)
    full = text(16, PCR=0x04300600, CACR=0xA0808000, DTT0=0x0000C040, DTT1=0x00FFC020, IS060=1, FPU=1, MODE0=1, FROM0=1, MODE1=4, ECLOCK=709379, MEMORY=0x405, TIMER=1)
    print(full)
    row = r"^(Empty call|Clock check \(17\)|Integer exact \(today\)|FPU exact|FPU double|16 bit, Hybrid style) +(warm|cold)" + r" +(\d+)" * 3 + r"(?: +-|" + r" +(\d+\.\d\d)" * 3 + ")$"
    rows = re.findall(row, full, re.M)
    assert len(rows) == 12, "a row is missing"
    empty = {r[1]: int(r[3]) for r in rows if r[0] == "Empty call"}
    for name, way, *steps, _, _, _ in rows:
        assert int(steps[0]) <= int(steps[1]) <= int(steps[2]), "not lowest, middle, highest: " + name
    for name, way, *steps, low, middle, high in rows:
        for step, cycles in zip(steps, (low, middle, high)):
            want = max(0, int(step) - empty[way]) * 50e6 / 709379 / SAMPLES
            assert name == "Empty call" or abs(float(cycles) - want) < 0.03, "cycles of %s: %s, not %.2f" % (name, cycles, want)
    for want in ("68060 revision 6, PCR 0x04300600", "FPU: present", "0xA0808000: data cache on, store buffer on, instruction cache on, branch cache on", "DTT1 0x00FFC020",
                 ": copyback yes (from transparent register DTT1)", "no valid page was found\n", ", fast memory", "E clock: 709379 Hz", "Each row: 16 blocks"):
        assert want in full, want
    less = text(16, PCR=0x04310600, IS060=1, MEMORY=2, TIMER=1)
    assert less.count("not run: no FPU") == 4 and len(re.findall(row, less, re.M)) == 8 and "FPU: none" in less and "CHIP MEMORY" in less and "data cache off" in less
    print("PASS: the text is whole, with and without an FPU")


main()

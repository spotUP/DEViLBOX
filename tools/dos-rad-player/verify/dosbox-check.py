#!/usr/bin/env python3
"""The exported MS-DOS program in DOSBox-X, headless and silent, against the vendored AdPlug player.

DOSBox-X records its OPL port writes (DX-CAPTURE /O, a DRO v2 file); ref-adl (built by verify.sh) logs AdPlug's writes per tick.
A DRO file starts at the first key-on with the register state so far, and leaves out writes that change nothing.
Both sides are reduced to that: the state at the first key-on, then every change in order, with its time.
usage: dosbox-check.py <dir with ref-adl> <seconds> <song>...   (OPL2 songs of adlplay*.exe; OPLMODE=opl3 for songs that use an OPL3 card, such as .ftf)
"""
import os, struct, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
PIT = 1193182.0


def dro(path):
    b = open(path, "rb").read()
    assert b[:8] == b"DBRAWOPL" and struct.unpack_from("<H", b, 8)[0] == 2, "not a DRO v2 file"
    pairs = struct.unpack_from("<I", b, 12)[0]
    short, long_, n = b[23], b[24], b[25]
    codes, at, ms, out = b[26:26 + n], 26 + n, 0, []
    for i in range(pairs):
        c, v = b[at + 2 * i], b[at + 2 * i + 1]
        if c == short: ms += v + 1
        elif c == long_: ms += (v + 1) << 8
        else: out.append((ms / 1000.0, codes[c & 127] | (c & 128) << 1, v))
    return out, set(codes)


def reference(exe, song, seconds):
    out, now, period, tick = [], 0.0, 0, 0
    for line in subprocess.run([exe, song, str(int(seconds * 1200))], capture_output=True, text=True, check=True).stdout.splitlines():
        f = line.split()
        now += (int(f[0]) - tick) * period / PIT
        tick = int(f[0])
        if now > seconds: break
        if f[1] == "pit": period = int(f[2])
        else: out.append((now, int(f[1], 16), int(f[2], 16)))
    return out


def changes(writes, regs):
    """(registers before the first key-on, changes from the first key-on)"""
    state, before, out = {}, None, []
    for t, r, v in writes:
        if r not in regs: continue
        key = (0xB0 <= r <= 0xB8 and v & 0x20) or (r == 0xBD and v & 0x20 and v & 0x1F)
        if before is None and key: before = {k: x for k, x in state.items() if x}
        if state.get(r, 0) == v: continue
        state[r] = v
        if before is not None: out.append((t, r, v))
    return before, out


def main():
    refdir, seconds, failed = sys.argv[1], float(sys.argv[2]), 0
    for song in sys.argv[3:]:
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(["npx", "tsx", os.path.join(HERE, "pack.ts"), song, d + "/T.EXE", "T", "TEST"], check=True, cwd=ROOT)
            env = dict(os.environ, SDL_VIDEODRIVER="dummy", SDL_AUDIODRIVER="dummy")
            log = subprocess.run(["nice", "-n", "19", "dosbox-x", "-defaultconf", "-fastlaunch", "-exit", "-time-limit", str(int(seconds * 3 + 60)),
                "-set", "dosbox captures=" + d, "-set", "cpu cputype=486", "-set", "cpu core=normal", "-set", "cpu cycles=fixed 30000",
                "-set", "sblaster oplmode=" + os.environ.get("OPLMODE", "opl2"), "-c", "mount c " + d, "-c", "c:", "-c", "autotype -w 30 -p 10 " + ", " * max(0, int(seconds / 10) - 1) + "esc",  # -w stops at 30 s, a comma waits 10 s more
                "-c", "dx-capture /o /-d T.EXE > OUT.TXT", "-c", "exit"], env=env, cwd=d, capture_output=True, text=True, timeout=seconds * 4 + 90)
            files = [f for f in os.listdir(d) if f.lower().endswith(".dro")]
            if not files:
                failed += 1
                print("[FAIL] no OPL capture:", song, os.listdir(d), log.stderr[-600:])
                continue
            got, regs = dro(os.path.join(d, files[0]))
        a0, a = changes(reference(os.path.join(refdir, "ref-adl"), song, seconds), regs)
        b0, b = changes(got, regs)
        n = min(len(a), len(b))
        bad = next((i for i in range(n) if a[i][1:] != b[i][1:]), None)
        lag = [y[0] - x[0] for x, y in zip(a, b)]
        ok = n > 0 and len(b) >= len(a) and bad is None and a0 == b0
        failed += not ok
        print(f"[{'OK' if ok else 'FAIL'}] {n} of {len(a)} changes compared, first difference {bad}, start state {'equal' if a0 == b0 else (a0, b0)}, "
              f"last at {a[n - 1][0] if n else 0:.1f} s, time offset {min(lag, default=0) * 1000:.0f}..{max(lag, default=0) * 1000:.0f} ms: {os.path.basename(song)}")
        # The capture starts at the first key-on, so only the change of the offset counts: a growing one is a wrong tempo.
        print("  offset change at", ", ".join(f"{b[i][0]:.0f} s: {(lag[i] - lag[0]) * 1000:.0f} ms" for i in range(0, n, max(1, n // 6))))
        if bad is not None: print("  reference", a[bad - 2:bad + 3], "\n  dosbox   ", b[bad - 2:bad + 3])
    sys.exit(failed > 0)


main()

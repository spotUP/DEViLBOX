#!/usr/bin/env python3
"""Build and test the Amiga hybrid player for Workbench (amiga-hybrid/workbench/player.c).

  python3 tools/amiga-hybrid-workbench.py [--core DIR] [--song X.hyb] [--publish DIR]     the disk; --publish copies it there
  python3 tools/amiga-hybrid-workbench.py --check stop|play --cpu 68060|68020 [--minutes 10] --result FILE.json

The disk holds only our own files, so it starts under an installed Workbench, not by itself. --check starts the
Amiberry fork (small window, muted) with a copy of AmigaOS 3.2 from --system, on the Kickstart 3.1 ROM:
  stop  what the player refuses, then 20 starts and stops from the shell and from Workbench with the free memory
        after each, and at last another program that allocates the four channels
  play  the song for --minutes while its window is dragged and directories are read. The buffers in chip memory are
        compared with the blocks that the same core makes on the host (hy_cli), and Paula's pointers are followed.
"""
import argparse, hashlib, importlib.util, json, os, re, shutil, struct, subprocess, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HERE = os.path.join(ROOT, "amiga-hybrid/workbench")
GCC = os.path.expanduser("~/opt/amiga/bin/m68k-amigaos-gcc")
NAME = "SoftsynthPlayer"
VOLUME = "Softsynth"
BUFFERS = 8  # of player.c
MACHINES = {
    "68060": "cpu_type=68060\ncpu_model=68060\nfpu_model=68060\ncpu_compatible=false\ncpu_24bit_addressing=false\ncpu_speed=max\nfastmem_size=8\n",
    "68020": "cpu_type=68ec020\ncpu_model=68020\ncpu_compatible=true\ncycle_exact=true\ncpu_cycle_exact=true\nblitter_cycle_exact=true\ncpu_speed=real\nfastmem_size=0\n",
}


def tool(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), os.path.join(ROOT, "tools", name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def build_player(work, core):
    subprocess.run(["vasmm68k_mot", "-quiet", "-nowarn=41", "-Fbin", "-m68020", "-no-opt", "-o", work + "/core.bin", core + "/hy_core.s"], check=True)
    subprocess.run(["vasmm68k_mot", "-quiet", "-Fhunk", "-I" + work, "-o", work + "/core.o", HERE + "/core.s"], check=True)
    for name, sources in ((NAME, [HERE + "/player.c", core + "/hy_validate.c", work + "/core.o"]), ("probe", [HERE + "/probe.c"])):
        subprocess.run([GCC, "-m68000", "-mcrt=nix20", "-Os", "-fomit-frame-pointer", "-Wall", "-I" + core, "-s", "-o", os.path.join(work, name), *sources], check=True)


TOOL_ICON = """
................................
.11111111111111111111111111111..
.1222222222222222222222222222 1.
.1233333333333333333333333332 1.
.1233333333333333333333333332 1.
.123333111333333333331113333 21.
.12333133313333333331333133321..
.12331333331333333313333313321..
.12313333333133333133333331321..
.12333333333313331333333333321..
.12333333333331113333333333321..
.12333333333333333333333333321..
.12222222222222222222222222221..
.12112112112112112112112112121..
.12112112112112112112112112121..
.12112112112112112112112112121..
.12112112112112112112112112121..
.12222222222222222222222222221..
.11111111111111111111111111111..
................................
"""
SONG_ICON = """
................................
......111111111111111...........
......1222222222222211..........
......12222222222222121.........
......122222222222221111........
......122222222222222221........
......122222111111122221........
......122222111111122221........
......122222122222122221........
......122222122222122221........
......122222122222122221........
......122222122222122221........
......122111122111122221........
......121111121111122221........
......121111121111122221........
......122112222112222221........
......122222222222222221........
......122222222222222221........
......111111111111111111........
................................
"""


def icon(art, project, default_tool=None, tool_types=(), at=(0, 0)):
    """An icon file: struct DiskObject, its image in two bitplanes, then the strings (workbench/workbench.h)."""
    rows = [(row + "." * 32)[:32].replace(" ", ".").replace(".", "0") for row in art.strip("\n").split("\n")]
    planes = b"".join(struct.pack(">I", sum((int(c) >> plane & 1) << 31 - x for x, c in enumerate(row))) for plane in (0, 1) for row in rows)
    text = lambda s: struct.pack(">I", len(s) + 1) + s.encode("latin-1") + b"\0"
    out = struct.pack(">HH", 0xE310, 1)
    out += struct.pack(">I4hHHHIIIIIHI", 0, 0, 0, 32, len(rows) + 1, 4, 3, 1, 1, 0, 0, 0, 0, 0, 1)  # struct Gadget
    out += struct.pack(">BBIIiiIIi", 4 if project else 3, 0, bool(default_tool), bool(tool_types), *at, 0, 0, 8192)
    out += struct.pack(">5hIBBI", 0, 0, 32, len(rows), 2, 1, 3, 0, 0) + planes
    if default_tool:
        out += text(default_tool)
    if tool_types:
        out += struct.pack(">I", (len(tool_types) + 1) * 4) + b"".join(map(text, tool_types))
    return out


def build_disk(work, song):
    folder = os.path.join(work, "disk")
    shutil.rmtree(folder, ignore_errors=True)
    os.mkdir(folder)
    song_name = os.path.basename(song)
    shutil.copy(os.path.join(work, NAME), folder)
    shutil.copy(song, folder)
    open(os.path.join(folder, NAME + ".info"), "wb").write(icon(TOOL_ICON, False, None, ["SONG=" + song_name], (30, 10)))
    open(os.path.join(folder, song_name + ".info"), "wb").write(icon(SONG_ICON, True, NAME, (), (170, 10)))
    adf = os.path.join(work, "player.adf")
    if os.path.exists(adf):
        os.remove(adf)
    command = [adf, "create", "+", "format", VOLUME, "ffs"]
    for f in sorted(os.listdir(folder)):
        command += ["+", "write", os.path.join(folder, f), f]
    subprocess.run(["xdftool", *command], check=True)
    return adf


def host_blocks(work, core, song, wanted):
    """The first blocks of a song from the core on the host, as {digest of the four buffers: its first number}."""
    cli = os.path.join(ROOT, "musashi-host/tools/build/hy_cli")
    code, data = open(core, "rb").read(), open(song, "rb").read()
    block = struct.unpack_from(">H", data, 0x0A)[0]
    at_core, at_song = 0x10000, 0x10000 + len(code) + 15 & ~15
    at_work = at_song + len(data) + 15 & ~15
    ram, out, first = work + "/ram", {}, 0
    m = bytearray(0x200000)
    m[at_core:at_core + len(code)], m[at_song:at_song + len(data)] = code, data
    open(ram, "wb").write(m)
    call = lambda *a: ",".join("%x" % x for x in a)
    size = int(subprocess.run([cli, ram, ram, call(at_core, at_song, 0, 0, 0, 0), call(at_core + 4, at_song, at_work, 0, 0, 0)],
                              check=True, capture_output=True, text=True).stdout.split()[0], 16)
    at_out = at_work + size + 15 & ~15
    many = (len(m) - 0x1000 - at_out) // (4 * block)
    while first < wanted:
        subprocess.run([cli, ram, ram, *(call(at_core + 8, at_work, *(at_out + (4 * b + c) * block for c in range(4))) for b in range(many))],
                       check=True, stdout=subprocess.DEVNULL)
        m = open(ram, "rb").read()
        for b in range(many):
            out.setdefault(hashlib.md5(m[at_out + 4 * b * block:at_out + 4 * (b + 1) * block]).digest(), first + b)
        first += many
    return block, out


# ---------------------------------------------------------------- the emulator

STARTUP = """Version exec.library version 47 >NIL:
If Warn
  LoadModule L:System-Startup ROMUPDATE
EndIf
SetPatch QUIET >NIL:
MakeDir RAM:ENV RAM:T
Assign ENV: RAM:ENV
Assign T: RAM:T
Assign LIBS: SYS:Classes ADD
IPrefs
LoadWB
Path TEST: ADD
Version >TEST:version
Wait 5
Execute TEST:script
Echo >TEST:done "done"
EndCLI >NIL:
"""


def stop_script(song, idle=False):
    start = "Run >NIL: <NIL: %s:%s >TEST:out %s:%s" % (VOLUME, NAME, VOLUME, song)  # a file has one writer at a time
    told = "Type >>TEST:log TEST:out"
    say = 'Echo >>TEST:log "== %s"'
    run = "%s:%s >>TEST:log " % (VOLUME, NAME)
    s = ["FailAt 30", "Echo >TEST:log start"]
    s += [say % "no name", run, say % "missing", run + "%s:nothing.hyb" % VOLUME, say % "truncated", run + "TEST:truncated.hyb",
          say % "not a song", run + "TEST:text.hyb", say % "other machine", run + "TEST:flipped.hyb"]
    s += [say % "channels held", "Run >NIL: <NIL: TEST:probe >>TEST:held hold 127 6", "Wait 2", run + "%s:%s" % (VOLUME, song), "Wait 6"]
    s += [say % "low memory", 'TEST:probe >>TEST:log low 330 "%s:%s %s:%s"' % (VOLUME, NAME, VOLUME, song)]
    s += [say % "a stronger program takes the channels", start, "Wait 4", "TEST:probe >>TEST:log state",
          "TEST:probe >>TEST:log hold 127 2", "Wait 2", told]
    s += [say % "icon without its song", "TEST:probe >>TEST:log wbstart TEST:broken.hyb", "Wait 3", "TEST:probe >>TEST:log windows",
          "TEST:probe >>TEST:log stop 0 " + NAME, "Wait 1"]
    s += ["TEST:probe >>TEST:log state"]
    for i in range(21):  # the first one is not counted
        s.append(say % ("round %d" % i))
        if i % 2:
            s += ["TEST:probe >>TEST:log wbstart %s:%s" % (VOLUME, song if i % 4 == 1 else NAME), "Wait 4"]
            if i < 4:
                s.append("TEST:probe >>TEST:log windows")
            s.append("TEST:probe >>TEST:log " + ("break " + NAME if i % 4 == 1 else "stop"))
        else:
            s += [start, "Wait 4"]
            if i % 4:
                s.append("TEST:probe >>TEST:log close")
            else:
                s += ["Status >ENV:number COMMAND %s:%s" % (VOLUME, NAME), "Break $number C"]
        s += ["Wait 2", "TEST:probe >>TEST:log state"] + ([] if i % 2 else [told])
    s += [say % "another program", "TEST:probe >>TEST:log hold 0 1", "TEST:probe >>TEST:log state"]
    if idle:
        s = ["Run >NIL: <NIL: Wait 5" if x == start or " wbstart %s:" % VOLUME in x else x for x in s]
    return "\n".join(s) + "\n"


def play_script(song, minutes):
    rounds = max(1, round(minutes))
    s = ["FailAt 30", "Echo >TEST:log start", "Run >NIL: <NIL: %s:%s >TEST:out %s:%s" % (VOLUME, NAME, VOLUME, song), "Wait 5",
         "Echo >TEST:playing playing"]
    for i in range(rounds):  # about a minute each, much longer when the song overloads the processor
        s += ["Run >NIL: <NIL: Dir >NIL: SYS: ALL", "TEST:probe >>TEST:log drag 14", "List >NIL: SYS: ALL", "Wait 12", 'Echo >>TEST:rounds "%d"' % i]
    s += ["TEST:probe >>TEST:log state", "TEST:probe >>TEST:log stop", "Wait 2", "TEST:probe >>TEST:log state", "Type >>TEST:log TEST:out"]
    return "\n".join(s) + "\n"


def check(a, work, adf, song):
    abc = tool("adf-boot-check")
    system, test, name = os.path.join(work, "system"), os.path.join(work, "test"), os.path.basename(song)
    shutil.rmtree(system, ignore_errors=True)
    shutil.rmtree(test, ignore_errors=True)
    shutil.copytree(a.system, system, symlinks=True)
    shutil.rmtree(system + "/WBStartup")  # its programs belong to the rig that the copy comes from
    os.mkdir(test)
    data = open(song, "rb").read()
    open(system + "/S/Startup-Sequence", "w").write(STARTUP)
    open(test + "/script", "w").write(stop_script(name, a.check == "idle") if a.check != "play" else play_script(name, a.minutes))
    shutil.copy(work + "/probe", test)
    open(test + "/truncated.hyb", "wb").write(data[:len(data) // 2])
    open(test + "/text.hyb", "wb").write(b"This is not a song.\n" * 100)
    open(test + "/flipped.hyb", "wb").write(data[:4] + b"\xff\xff" + data[6:])
    open(test + "/broken.hyb", "wb").write(data[:100])
    open(test + "/broken.hyb.info", "wb").write(icon(SONG_ICON, True, "%s:%s" % (VOLUME, NAME)))
    log = work + "/paula.log"
    config = ("config_description=%s\nfloppy0=%s\n" % (a.purpose, adf) + abc.COMMON + "bogomem_size=0\nchipset=aga\nchipmem_size=4\ngfx_width=640\ngfx_height=512\n"
              "gfx_center_horizontal=none\ninactive_pause=false\nminimized_pause=false\n" + "kickstart_rom_file=%s/kick40068.A1200\n" % abc.KICK + MACHINES[a.cpu]
              + "filesystem2=rw,DH0:System:%s,0\nfilesystem2=rw,DH1:TEST:%s,-1\n" % (system, test))
    open(work + "/run.uae", "w").write(config)
    trace = work + "/trace"  # the emulator writes 30 MB a minute; only Paula's registers are kept
    if not os.path.exists(trace):
        os.mkfifo(trace)
    keep = subprocess.Popen(["grep", "--line-buffered", " AUD"], stdin=os.fdopen(os.open(trace, os.O_RDWR)), stdout=open(log, "w"))
    p = subprocess.Popen([abc.FORK, "-f", work + "/run.uae", "-G", "--log"], stdout=open(work + "/emulator.log", "w"), stderr=subprocess.STDOUT,
                         env=dict(os.environ, SDL_AUDIO_DRIVER="dummy", SDL_AUDIODRIVER="dummy", UPROUGH_CIALOG=trace))
    r = {"check": a.check, "cpu": a.cpu, "song": name, "core": hashlib.md5(open(work + "/core.bin", "rb").read()).hexdigest(), "pid": p.pid}
    shots = []
    try:
        sock = abc.own_socket(p.pid)
        if not sock:
            raise RuntimeError("the emulator gives no socket")
        t0, limit = time.time(), a.limit * 60
        shoot_at = None
        while not os.path.exists(test + "/done"):
            if p.poll() is not None or time.time() - t0 > limit:
                r["error"] = "the emulator ended" if p.poll() is not None else "no end after %d minutes" % a.limit
                abc.ipc(sock, "SCREENSHOT\t" + work + "/end.png", timeout=30)
                break
            if a.check == "play" and os.path.exists(test + "/playing"):
                if shoot_at is None:
                    shoot_at = time.time() + 5
                if time.time() > shoot_at and len(shots) < 6:
                    abc.ipc(sock, "PAUSE")
                    pointers = abc.paula_writes(log, True)
                    shots.append((abc.dump_mem(sock, 0, 0x200000, work), [pointers[c, "PTR"][-BUFFERS:] for c in range(4)]))
                    abc.ipc(sock, "RESUME")
                    shoot_at = time.time() + a.minutes * 60 / 6
            time.sleep(1)
    finally:
        p.kill()
        p.wait()
        keep.kill()
    r["log"] = open(test + "/log", errors="replace").read().split("\n") if os.path.exists(test + "/log") else []
    for extra in ("held", "version"):
        if os.path.exists(os.path.join(test, extra)):
            r[extra] = open(os.path.join(test, extra), errors="replace").read()
    text = "\n".join(r["log"])
    if a.check != "play":
        rounds = text.split("== round ")[1:]
        states = [re.findall(r"state: (.*)", part)[-1] for part in rounds if "state: " in part]
        r["states"] = states
        r["played"] = [int(n) for n in re.findall(r"Played (\d+) blocks", "\n".join(rounds))]
        free = [sum(map(int, re.match(r"chip (\d+) fast (\d+)", x).groups())) for x in states]
        r["free_after_each"] = free
        # The system itself frees some bytes now and then; the player may not take any.
        ok = len(states) == 21 and min(free[1:]) >= free[1] and len({x.split("adkcon")[1] for x in states}) == 1 and "got channels 15" in text.split("== another program")[-1]
        r["verdict"] = "PASS" if ok else "FAIL"
    else:
        writes = abc.paula_writes(log, True)
        pointers = writes.get((0, "PTR"), [])
        steps = [b[0] - a_[0] for a_, b in zip(pointers, pointers[1:])]
        if steps:
            r["paula"] = {"blocks": len(pointers), "seconds": round(pointers[-1][0] - pointers[0][0], 1), "longest_step_ms": round(max(steps) * 1000, 1)}
        block, host = host_blocks(work, work + "/core.bin", song, a.host_blocks)
        r["shots"] = []
        for chip, last in shots:
            base = min(at for _, at in last[0])
            found = [host.get(hashlib.md5(chip[base + 4 * b * block:base + 4 * (b + 1) * block]).digest()) for b in range(BUFFERS)]
            r["shots"].append({"base": hex(base), "host_block": found})
        r["verdict"] = "see log"
    json.dump(r, open(a.result, "w"), indent=1)
    print(json.dumps(r, indent=1))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--core", default=os.path.join(ROOT, "amiga-hybrid/core"), help="folder with hy_core.s and hy_validate.c")
    p.add_argument("--song", default=os.path.join(ROOT, "public/data/songs/amiga-hybrid/ladder-weather.hyb"))
    p.add_argument("--publish", help="copy the disk to this folder as 'Workbench player.adf'")
    p.add_argument("--check", choices=("stop", "idle", "play"), help="idle: the rounds of stop without the player, to see what the system itself uses")
    p.add_argument("--cpu", choices=MACHINES, default="68060")
    p.add_argument("--minutes", type=float, default=10)
    p.add_argument("--limit", type=float, default=25, help="minutes on this computer before a check gives up")
    p.add_argument("--host-blocks", type=int, default=3000)
    p.add_argument("--system", default="/Users/spot/Code/UP-Term/build/rig/os-32", help="AmigaOS 3.2 files; copied, never changed")
    p.add_argument("--work", help="keep the work files here")
    p.add_argument("--purpose", default="DEViLBOX hybridworkbench: Workbench player check")
    p.add_argument("--result", default=os.devnull)
    a = p.parse_args()
    work = a.work or tempfile.mkdtemp(prefix="hywb-")
    os.makedirs(work, exist_ok=True)
    try:
        build_player(work, os.path.abspath(a.core))
        adf = build_disk(work, a.song)
        if a.publish:
            shutil.copy(adf, os.path.join(a.publish, "Workbench player.adf"))
        if a.check:
            check(a, work, adf, a.song)
    finally:
        if not a.work:
            shutil.rmtree(work)


if __name__ == "__main__":
    main()

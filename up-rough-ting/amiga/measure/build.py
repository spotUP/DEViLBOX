"""Builds TingTimes (tm_main.c, tm_head.s), the shell command that times Up Rough Ting on the real machine, with its icon and
checksums, and checks on this Mac what can be checked here: every part is run, three passes, and the text is made by the program's
own 68k code on the Musashi host. The numbers of that check are Musashi's, not a 68060's. Not run here: the start from a shell,
the arguments, Forbid and Disable, the timer of the real CIA, the file, Ctrl-C.

  ~/.claude/bin/buildq --purpose "..." --result FILE -- nice -n 19 python3.11 up-rough-ting/amiga/measure/build.py --work DIR --program FILE

The linker, the kit, the icon and the host are those of tools/up-rough-ting-amiga.py, used as they are.
"""
import argparse, hashlib, os, re, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
PLAYER = os.path.dirname(HERE)
TOOL = os.path.join(os.path.dirname(os.path.dirname(PLAYER)), "tools/up-rough-ting-amiga.py")
SETTLE, BLOCKS, CASES, PASSES = 8, 384, 16, 3  # tm_main.c
TEXT = 0x700000


def tool():
    source = open(TOOL).read().rstrip()
    assert source.endswith("\nmain()")  # it has no __main__ guard: take everything but its last line
    names = {"__file__": TOOL, "__name__": "up_rough_ting_amiga"}
    exec(compile(source[:-len("main()")], TOOL, "exec"), names)
    return names


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--work", required=True, help="folder for what is built on the way")
    p.add_argument("--program", required=True, help="write the program here, with its icon")
    a = p.parse_args()
    work = os.path.abspath(a.work)
    stage = os.path.join(work, "src")  # the player's folder as the tool expects it, with our main and our head behind its head
    os.makedirs(stage, exist_ok=True)
    for name in os.listdir(PLAYER):  # all of it, so a new file of the player's build is there; its main and head are replaced by ours
        if os.path.isfile(os.path.join(PLAYER, name)):
            shutil.copy(os.path.join(PLAYER, name), stage)
    shutil.copy(os.path.join(HERE, "tm_main.c"), os.path.join(stage, "tg_main.c"))
    shutil.copy(os.path.join(HERE, "tm_head.s"), os.path.join(stage, "tg_head.s"))
    t = tool()
    t["HERE"] = stage
    data = t["kit"]()
    disk, sizes = t["build"](work, data, a.program)
    print(" ".join("%s=%d" % kv for kv in sizes.items()))
    sums = "".join("%s  %s\n" % (hashlib.sha256(open(a.program + end, "rb").read()).hexdigest(), os.path.basename(a.program) + end) for end in ("", ".info"))
    open(os.path.join(os.path.dirname(os.path.abspath(a.program)), "SHA256.txt"), "w").write(sums)
    print(sums, end="")

    # the check: as from_disk of the tool, but the entry of a key begins a run and the entry of the picture gives the text
    image_length = int.from_bytes(disk[t["IMG_DISK"] + 8:t["IMG_DISK"] + 12], "big") - t["IMG_DISK"]
    memory = bytearray(0x800000)
    memory[t["IMG_BASE"]:t["IMG_BASE"] + image_length] = disk[t["IMG_DISK"]:t["IMG_DISK"] + image_length]
    memory[t["FILE"]:t["FILE"] + len(data)] = data
    ram = os.path.join(work, "ram")
    open(ram, "wb").write(memory)
    moved = lambda entry: entry - t["IMG_BASE"] + t["MOVED"]
    call = lambda entry, a0=0, a1=0, d0=0: "%x,%x,%x,0,0,0,%x,0,0" % (entry, a0, a1, d0)
    calls = [call(t["MOVE"], t["MOVED"]), call(moved(t["SETUP"]), t["ARENA"], t["FILE"], len(data))]
    calls.append(call(moved(t["PRESS"])))
    calls += [call(moved(t["BLOCKS"]), t["OUT"], 0, 1)] * (CASES * PASSES * (SETTLE + BLOCKS))
    calls.append(call(moved(t["PICTURE"]), TEXT))
    cli, _ = t["hy_cli"](work)
    answers = t["run"](cli, ram, ram, *calls, capture_output=True, text=True).stdout.splitlines()
    assert len(answers) == len(calls) and int(answers[1].split()[0], 16) == 1, "the program did not take the kit"
    length = int(answers[-1].split()[0], 16)
    text = open(ram, "rb").read()[TEXT:TEXT + length].decode("ascii")
    os.remove(ram)
    print(text)
    number = r" +(\d+\.\d\d)"
    rows = re.findall(r"^(\S.*?) +(on|off)" + number * 6 + r" +(\d+) +(\d+)$", text, re.M)
    assert len(rows) == CASES and text.endswith("Done.\n"), "a row is missing"
    average = {}
    for name, _, a0, a1, a2, h0, h1, h2, block, over in rows:
        assert 0 < float(a0) <= float(a1) <= float(a2) and float(h0) <= float(h1) <= float(h2) and float(a0) <= float(h0), "not lowest, middle, highest: " + name
        assert int(block) < BLOCKS and int(over) == 0, "a part was not measured: " + name
        average[name] = float(a1)
    assert average["Nothing sounds"] < average["Song, no effect"] < average["Song, Distortion and Filter"] < average["Song, all seven"]
    assert average["4 voices, no effect"] < average["8 voices, no effect"] < average["12 voices, no effect"] < average["12 voices sent, all seven"]
    print("PASS: %d parts, %d passes each, the text is whole" % (CASES, PASSES))

main()

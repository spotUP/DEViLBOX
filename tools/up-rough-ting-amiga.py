#!/usr/bin/env python3.11
"""Up Rough Ting on the Amiga (up-rough-ting/amiga): make the test kit, build the engine test disk, and compare its sound with the browser's.

  python3.11 tools/up-rough-ting-amiga.py --kit FILE                   only the kit, for tools/render-song-offline.ts
  python3.11 tools/up-rough-ting-amiga.py --work DIR --adf OUT.adf     the disk, its sizes, and what the screen shows
  python3.11 tools/up-rough-ting-amiga.py --work DIR --program FILE    the same as a program for a drawer on a hard disk, and its icon
  python3.11 tools/up-rough-ting-amiga.py --work DIR --check           also the check; compiles Musashi with emcc, so through buildq
  python3.11 tools/up-rough-ting-amiga.py --work DIR --check --break   the check with the pads of the disk's program struck a little softer: must fail
  python3.11 tools/up-rough-ting-amiga.py --work DIR --song-check KIT PROJECT   a kit file of DEViLBOX against the project it was made from (tg_song_check.c)

The check runs the program bytes of the disk on the Musashi host (musashi-host/tools/hy_cli.c): its own relocation, its own C code as
the 68060 gets it, its own core. The other side is the same C as wasm on the browser's 68k host (tg_check.c). Both get the same keys
before the same blocks: the song, single pads, test voices, every effect. PASS: every byte for Paula is equal.
It says nothing about speed: Musashi does not count a 68060's cycles. Needs m68k-elf-gcc, vasmm68k_mot; for --check emcc, node, cc.
"""
import argparse, math, os, random, re, struct, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HERE, CORE, HYBRID = (os.path.join(ROOT, p) for p in ("up-rough-ting/amiga", "up-rough-ting/core", "amiga-hybrid/core"))
MUSASHI, HOST, RUNTIME = (os.path.join(ROOT, p) for p in ("third-party/musashi", "musashi-host", "tools/asm68k-to-c/runtime"))
KIT_SOURCES = [os.path.join(CORE, f + ".c") for f in ("ur_kit", "ur_fx", "ur_live", "ur_punch", "ur_voice")]
BLOCK, RATE, ADF_SIZE, IMG_DISK = 572, 28604, 901120, 1024
IMG_BASE, CHIP_BASE, CHIP_LEN, RELOCS_ROOM = 0x100000, 0x40000, 0xE000, 0x4000  # CHIP_LEN: the audio buffers, two bitplanes, the copper list, the scroller (tg_main.c)
SCREEN, FONT_FIRST = 0x2000, 32
MOVE, SETUP, PRESS, BLOCKS, PICTURE, MEMORY, SUM = (IMG_BASE + 16 + 4 * i for i in range(7))  # tg_head.s
MOVED, ARENA, FILE, OUT = 0x200010, 0x300000, 0x500000, 0x5A0000  # where the check puts the program, its memory, the kit and the sound

# --- the kit: every sound is made here, none is from a pack ---


def shape(seconds, wave):
    """8-bit samples of wave(t), -1 to 1, with a short way down at the end."""
    n = int(seconds * RATE)
    return bytes(max(-127, min(127, round(127 * wave(i / RATE) * min(1, (n - i) / 200)))) & 255 for i in range(n))


def kit():
    rnd = random.Random(1)
    noise = lambda: rnd.uniform(-1, 1)
    sine = lambda f, t: math.sin(2 * math.pi * f * t)
    saw = lambda f, t, top: sum(sine(f * n, t) / n for n in range(1, top)) * 0.55
    fall = lambda t, k: math.exp(-t * k)
    metal = lambda t: sum(1 if sine(f, t) > 0 else -1 for f in (2050, 3040, 3690, 5220, 5400, 8000)) / 6
    tones = [(130.5, 1), (131, .8), (261, .5), (391.5, .3), (522.5, .2), (653, .12)]  # whole numbers of waves in two seconds: no click
    tone = bytes(round(127 * sum(a * sine(f, i / RATE) for f, a in tones) / 3) & 255 for i in range(2 * RATE))
    sounds = [
        shape(.35, lambda t: sine(48 * t + 11 * (1 - fall(t, 30)), 1) * fall(t, 8)),
        shape(.25, lambda t: (.6 * noise() + .5 * sine(190, t)) * fall(t, 16)),
        shape(.06, lambda t: (.5 * metal(t) + .4 * noise()) * fall(t, 60)),
        shape(.4, lambda t: (.5 * metal(t) + .4 * noise()) * fall(t, 9)),
        shape(.25, lambda t: noise() * .8 * (fall(t, 14) if t > .03 else fall(t % .01, 200))),
        shape(.2, lambda t: sine(800, t) * .7 * fall(t, 40)),
        shape(.3, lambda t: (sine(560, t) + sine(845, t)) * .4 * fall(t, 12)),
        shape(.4, lambda t: sine(110 * t + 5 * (1 - fall(t, 15)), 1) * .8 * fall(t, 7)),
        shape(.4, lambda t: sine(170 * t + 6 * (1 - fall(t, 15)), 1) * .8 * fall(t, 7)),
        shape(.07, lambda t: noise() * .5 * fall(t, 45)),
        shape(1.2, lambda t: metal(t) * .5 * fall(t, 3)),
        shape(.8, lambda t: noise() * .6 * t / .8),
        shape(1.2, lambda t: saw(65.41, t, 2 + int(24 * fall(t, 5))) * .8),                      # C-2, the bass
        shape(1.0, lambda t: (saw(261.63, t, 12) + saw(262.9, t, 12)) * .45 * fall(t, 4)),      # C-4, the stab
        tone,
    ]
    PAD, GROUP, MASTER = 0, 1, 2
    SOUND, AMPLITUDE, PITCH, MODE, PAN, ROOT_NOTE, SEND = 0, 1, 2, 3, 4, 13, 5  # ur_params.h
    KEY, LOOP = 1, 3
    # As loud into the effect as a bank of the browser, or the song hides it (at 24 and 70 five of the seven were 11 to 14 dB under the dry sound). C stays dry: the test voices that are not sent.
    sent = int(re.search(r"^const SEND_START = (\d+);$", open(os.path.join(ROOT, "src/engine/upRoughTing/upRoughTingKit.ts")).read(), re.M).group(1))
    controls = [(MASTER, 0, 1, 12502), (GROUP, 0, SEND, sent), (GROUP, 1, SEND, sent), (GROUP, 2, SEND, 0), (GROUP, 3, SEND, sent)]
    for i in range(12):
        controls += [(PAD, i, SOUND, i + 1), (PAD, i, PAN, (0, 0, 5, 5, -4, -7, 7, -8, 8, 6, 0, 0)[i])]
        bass = i < 6
        controls += [(PAD, 12 + i, SOUND, 13 if bass else 14), (PAD, 12 + i, MODE, KEY), (PAD, 12 + i, ROOT_NOTE, 36 if bass else 60),
                     (PAD, 12 + i, PITCH, 100 * (0, 3, 5, 7, 10, 12)[i % 6]), (PAD, 12 + i, AMPLITUDE, 80 if bass else 45)]
        for group in (2, 3):  # twelve pitches of one loop: the resampler works in each voice
            controls += [(PAD, 12 * group + i, SOUND, 15), (PAD, 12 * group + i, MODE, LOOP), (PAD, 12 * group + i, AMPLITUDE, 30),
                         (PAD, 12 * group + i, PITCH, 100 * (0, 7, 3, 10, 12, 5, -5, 2, -2, 9, -9, -12)[i]), (PAD, 12 * group + i, PAN, (-12, 12, -6, 6)[i % 4])]
    data = struct.pack(">4sHH", b"URTK", len(controls), len(sounds))
    data += b"".join(struct.pack(">4Bi", block, index, number, 0, value) for block, index, number, value in controls)
    for i, s in enumerate(sounds):
        data += struct.pack(">HHI", i + 1, RATE, len(s)) + s + bytes(-len(s) % 4)
    return data


def with_song(data):
    """The kit with the song of tg_play.c behind it, as a kit file carries a song of its own."""
    source = open(os.path.join(HERE, "tg_play.c")).read()
    lanes = [[int(n, 0) for n in lane.split(",")] for lane in re.findall(r"\{([^{}]*)\}", re.search(r"\} song\[\] = \{(.*?)\n\};", source, re.S).group(1))]
    bars = int(re.search(r"SONG_BARS = (\d+)", source).group(1))
    song = b"".join(struct.pack(">4B", *lane[:4]) + b"".join(struct.pack(">H", lane[5] if lane[4] >> bars - 1 - b & 1 else 0) for b in range(bars)) for lane in lanes)
    return data + struct.pack(">4sHH", b"SONG", bars, len(lanes)) + song


# --- the disk ---


def run(*args, **more):
    return subprocess.run([str(a) for a in args], check=True, **more)


def vasm(out, src, *args):
    run("vasmm68k_mot", "-quiet", *args, "-o", out, src, cwd=os.path.dirname(src))
    return open(out, "rb").read()


def checksum(data):
    """As tg_sum."""
    total = 0x811C9DC5
    for (word,) in struct.iter_unpack(">I", data + bytes(-len(data) % 4)):
        total = (total ^ word) * 16777619 & 0xFFFFFFFF
    return total


def core_offsets(work):
    probe = os.path.join(work, "offsets.s")
    with open(probe, "w") as f:
        f.write(' include "hy_core.s"\n even\n dc.l hs_voices,hv_sizeof\n')
    voices, size = struct.unpack(">2I", vasm(os.path.join(work, "offsets.bin"), probe, "-m68020", "-no-opt", "-Fbin", "-I" + HYBRID)[-8:])
    return ["-DHS_VOICES=%d" % voices, "-DHV_SIZE=%d" % size]


RARE = ("movep", "cas2", "chk2", "cmp2")


def missing_instructions(work, elf, listings, libgcc):
    """What a 68060 only does through 68060.library: a product or dividend of 64 bits, movep, cas2, chk2, cmp2.
    A jump table in the code reads as movep, so those names are looked for in what the compiler wrote, not in the linked bytes."""
    symbols = dict(reversed(line.split()[::2]) for line in run("m68k-elf-nm", elf, capture_output=True, text=True).stdout.splitlines() if len(line.split()) == 3)
    first = int(symbols["tg_code"], 16)
    code = run("m68k-elf-objdump", "-d", "--start-address=%d" % first, "--stop-address=%d" % int(symbols["tg_code_end"], 16), elf, capture_output=True, text=True).stdout
    found = []
    for line in code.splitlines():
        part = line.split("\t")
        if len(part) < 3:
            continue
        words = [int(w, 16) for w in part[1].split()]
        if words[0] & 0xFF80 == 0x4C00 and words[1] & 0x400:
            found.append(line)
    linked = set(re.findall(r"libgcc\.a\(([^)]+)\)", open(os.path.join(work, "tg.map")).read()))
    members = run("m68k-elf-objdump", "-d", libgcc, capture_output=True, text=True).stdout
    library = "\n".join(m for m in re.split(r"\n(?=\S+:\s+file format)", members) if m.strip().split(":")[0] in linked)
    assert linked and library.count("file format") == len(linked)
    for text in [open(os.path.join(work, name)).read() for name in listings] + [library]:
        found += [line for line in text.splitlines() if any("\t" + w in line for w in RARE)]
    assert code.count("\t") > 10000, "no code was looked at"
    for name in sorted(os.listdir(HYBRID)):
        if name.startswith("hy_") and name.endswith((".s", ".i")):
            for line in open(os.path.join(HYBRID, name)):
                line = line.split(";")[0].lower()
                if any(w in line for w in RARE) or any("d%d:d" % i in line for i in range(8)):
                    found.append(name + ": " + line.strip())
    return found


LOOPS = ["tg_fx", "tg_tank", "tg_delay"]  # the loops by hand for the 68060, behind UR_FX_ASM


def link(work, head="tg_head.s", main="tg_main.c", more=()):
    core = vasm(os.path.join(work, "hy_core.bin"), os.path.join(HYBRID, "hy_core.s"), "-m68020", "-no-opt", "-Fbin")
    vasm(os.path.join(work, "tg_head.o"), os.path.join(HERE, head), "-m68060", "-Felf", "-I" + work,
         "-I" + os.path.join(ROOT, "amiga-hybrid/amiga"), "-I" + os.path.join(ROOT, "third-party/amiga-adf/amiga"))
    for name in LOOPS: vasm(os.path.join(work, name + ".o"), os.path.join(HERE, name + ".s"), "-m68060", "-Felf")
    flags = ["-DUR_FX_ASM", "-DUR_KIT_NO_TAPE", "-std=c99", "-O2", "-m68060", "-msoft-float", "-fomit-frame-pointer", "-ffreestanding", "-fno-delete-null-pointer-checks",
             "-fno-tree-loop-distribute-patterns", "-Wall", "-Wextra", "-Wno-array-bounds", "-DCHIP_BASE=%d" % CHIP_BASE, "-DCHIP_LEN=%d" % CHIP_LEN, "-I" + HERE, "-I" + CORE, *core_offsets(work), *more]
    objects = []
    for src in [os.path.join(HERE, main), os.path.join(HERE, "tg_play.c"), *KIT_SOURCES]:
        objects.append(os.path.basename(src)[:-2] + ".o")
        listing = os.path.join(work, objects[-1][:-1] + "s")
        run("m68k-elf-gcc", *flags, "-S", src, "-o", listing)
        run("m68k-elf-gcc", "-m68060", "-c", listing, "-o", os.path.join(work, objects[-1]))
    libgcc = run("m68k-elf-gcc", "-m68060", "-msoft-float", "-print-libgcc-file-name", capture_output=True, text=True).stdout.strip()
    elf = os.path.join(work, "tg.elf")
    run("m68k-elf-ld", "-T", os.path.join(HERE, "tg.ld"), "--defsym=IMG_BASE=%d" % IMG_BASE, "--defsym=RELOCS_ROOM=%d" % RELOCS_ROOM,
        "--no-warn-rwx-segments", "--emit-relocs", "-Map", os.path.join(work, "tg.map"), "-o", elf, "tg_head.o", *(n + ".o" for n in LOOPS), *objects, libgcc, cwd=work)
    missing = missing_instructions(work, elf, [o[:-1] + "s" for o in objects], libgcc)
    if missing:
        sys.exit("a 68060 does not have:\n" + "\n".join(missing))
    run("m68k-elf-objcopy", "-O", "binary", "-j", ".text", "-j", ".relocs", elf, os.path.join(work, "tg.bin"))
    image = bytearray(open(os.path.join(work, "tg.bin"), "rb").read())
    at = {n: int(a, 16) - IMG_BASE for a, _, n in (l.split() for l in run("m68k-elf-nm", elf, capture_output=True, text=True).stdout.splitlines())}
    assert at["tg_image"] == 0 and len(image) == at["tg_image_end"]
    places = []
    for line in run("m68k-elf-readelf", "-rW", elf, capture_output=True, text=True).stdout.splitlines():
        part = line.split()
        if len(part) > 2 and part[2].startswith("R_68K_"):
            if part[2] == "R_68K_32":
                places.append(int(part[0], 16) - IMG_BASE)
            elif not part[2].startswith("R_68K_PC"):
                sys.exit("cannot move " + line)
    places = sorted(set(places))
    assert places and 4 + 4 * len(places) <= RELOCS_ROOM
    for place in places:  # each must name an address of the program, or adding to it is wrong (tg_boot has tg_image - 16)
        assert IMG_BASE - 16 <= struct.unpack_from(">I", image, place)[0] <= IMG_BASE + at["tg_end"], hex(place)
    struct.pack_into(">%dI" % (1 + len(places)), image, at["tg_relocs"], len(places), *places)
    sizes = dict(program=len(image), hybrid_core=len(core), c_code=at["tg_code_end"] - at["tg_code"], places=len(places), zeroed=at["tg_end"] - len(image),
                 kit_state=int(next(l.split()[1] for l in run("m68k-elf-nm", "-S", elf, capture_output=True, text=True).stdout.splitlines() if l.endswith(" play")), 16))
    return image, at, sizes, places


def program(image, at, places, data):
    """The same image as an AmigaDOS file for a drawer: a hunk with the image, one with the kit."""
    code = bytearray(image)
    for place in places:
        struct.pack_into(">I", code, place, struct.unpack_from(">I", code, place)[0] - IMG_BASE & 0xFFFFFFFF)
    assert code[:2] == b"\x60\0" and at["drawer"] < 0x8000 and len(code) % 4 == len(data) % 4 == 0
    struct.pack_into(">H", code, 2, at["drawer"] - 2)
    sizes = len(code) // 4, len(data) // 4
    return b"".join((struct.pack(">7I", 0x3F3, 0, 2, 0, 1, *sizes), struct.pack(">2I", 0x3E9, sizes[0]), code,
                     struct.pack(">3I", 0x3EC, len(places), 0), struct.pack(">%dI" % len(places), *places), struct.pack(">2I", 0, 0x3F2),
                     struct.pack(">2I", 0x3EA, sizes[1]), data, struct.pack(">I", 0x3F2)))


def icon(tool=None):
    """A tool icon: four pads. With `tool` the icon of a project (a kit file) that this program opens."""
    width, height = 40, 24
    rows = [[1 if x in (0, width - 1) or y in (0, height - 1) else 2 if 4 <= x % 18 + 1 < 16 and 3 <= y % 11 + 1 < 10 and x < 37 else 3 for x in range(width)] for y in range(height)]
    planes = b"".join(sum((row[x] >> bit & 1) << 47 - x for x in range(width)).to_bytes(6, "big") for bit in (0, 1) for row in rows)
    gadget = struct.pack(">I4h3H5IHI", 0, 0, 0, width, height, 5, 3, 1, 1, 0, 0, 0, 0, 0, 1)
    return (struct.pack(">2H", 0xE310, 1) + gadget + struct.pack(">BB2I2i3I", 4 if tool else 3, 0, 1 if tool else 0, 0, -0x80000000, -0x80000000, 0, 0, 16384)
            + struct.pack(">5HIBBI", 0, 0, width, height, 2, 1, 3, 0, 0) + planes
            + (struct.pack(">I", len(tool) + 1) + tool.encode() + b"\0" if tool else b""))


def multitask(work, data, exe):
    """The program that runs beside the system (tw_head.s, tw_main.c) and its icon. -> the image as from_disk() takes it"""
    ndk = os.environ.get("NDK_INCLUDE", os.path.expanduser("~/Code/UP-Term-workspace/amiga-gcc15/projects/NDK3.2/Include_H"))
    if not os.path.exists(os.path.join(ndk, "devices/audio.h")):
        sys.exit("--multitask needs the C headers of the NDK 3.2: set NDK_INCLUDE to its Include_H folder")
    os.makedirs(work, exist_ok=True)
    image, at, _, places = link(work, "tw_head.s", "tw_main.c", ["-I" + ndk])
    image += bytes(-len(image) % 512)
    struct.pack_into(">3I", image, 4, len(data), IMG_DISK + len(image), checksum(data))
    open(exe, "wb").write(program(image, at, places, data))
    open(exe + ".info", "wb").write(icon())
    return bytes(IMG_DISK) + image + data


def build(work, data, exe=None):
    image, at, sizes, places = link(work)
    image += bytes(-len(image) % 512)
    struct.pack_into(">3I", image, 4, len(data), IMG_DISK + len(image), checksum(data))
    if exe:
        open(exe, "wb").write(program(image, at, places, data))
        open(exe + ".info", "wb").write(icon())
    zeroed = at["tg_end"] + IMG_BASE
    defs = dict(IMG_BASE=IMG_BASE, IMG_LEN=len(image), IMG_DISK=IMG_DISK, BSS_BASE=IMG_BASE + len(image), BSS_LEN=zeroed - IMG_BASE - len(image) & ~3,
                CHIP_BASE=CHIP_BASE, CHIP_LEN=CHIP_LEN, ENTRY=IMG_BASE)
    boot = bytearray(vasm(os.path.join(work, "boot.bin"), os.path.join(ROOT, "third-party/amiga-adf/adf/adf_boot.s"), "-m68000", "-Fbin",
                          *("-D%s=%d" % kv for kv in defs.items())).ljust(1024, b"\0"))
    total = sum(struct.unpack(">256I", boot))
    while total >> 32:
        total = (total & 0xFFFFFFFF) + (total >> 32)
    struct.pack_into(">I", boot, 4, ~total & 0xFFFFFFFF)
    used = IMG_DISK + len(image) + len(data)
    assert len(boot) == IMG_DISK and used <= ADF_SIZE
    sizes.update(kit=len(data), disk_used=used, room_for_kit=ADF_SIZE - IMG_DISK - len(image))
    return (bytes(boot) + image + data).ljust(ADF_SIZE, b"\0"), sizes


# --- the check ---


def script():
    """What happens before each block: raw keys. Every key kind of tg_key, every effect alone and all at once."""
    keys, at = {}, 0
    def then(blocks, *raw):
        nonlocal at
        keys.setdefault(at, []).extend(raw)
        at += blocks
    then(60, 0x58)                       # the song
    then(40, 0x51)                       # with Reverb
    then(4, 0x01, 0x02, 0x1A), then(4, 0x81, 0x82, 0x9A)  # pads over it
    then(8, 0x45)                        # silence
    then(6, 0x57, *[0x4C] * 5)           # five test voices
    then(12, *[0x4C] * 7)                # twelve
    then(4, *[0x4E] * 8)                 # eight of them to the effect
    for effect in range(7):
        then(8, 0x50 + effect), then(2, 0x57)
    then(10, *range(0x50, 0x57))         # all seven
    then(6, *[0x4F] * 4, *[0x4D] * 6)
    then(6, 0x58), then(4, 0x45, 0x59)
    then(20, 0x58, *[0x2F] * 6, 0x0F), then(30, 0x2D)  # the song faster, so its rows start inside blocks, and its first bar alone
    then(12, 0x1E, *[0x2D] * 9, 0x1E, 0x2F, 0x50), then(12, *[0x3E] * 3, 0x2D), then(4, 0x57, *[0x0F] * 4, 0x45)  # softer, Delay with its time, Phaser Feedback
    then(6, 0x20, 0xA0), then(6, 0x20, 0xA0)  # a loop on and off again: main() wants no voice on the screen after it
    return keys, at


def hy_cli(work):
    out, gen = os.path.join(work, "hy_cli"), os.path.join(work, "gen")
    os.makedirs(gen, exist_ok=True)
    run("cc", "-O2", "-o", os.path.join(gen, "m68kmake"), os.path.join(MUSASHI, "m68kmake.c"), stderr=subprocess.DEVNULL)
    run(os.path.join(gen, "m68kmake"), gen, os.path.join(MUSASHI, "m68k_in.c"), stdout=subprocess.DEVNULL)
    run("cc", "-O2", "-w", '-DMUSASHI_CNF="m68kconf_host.h"', "-DAH_RAM_SIZE=0x800000u", *include(gen), "-o", out, os.path.join(HOST, "tools/hy_cli.c"), *host_sources(gen), "-lm")
    return out, gen


def include(gen):
    return ["-I" + d for d in (gen, MUSASHI, os.path.join(HOST, "src"), RUNTIME)]


def host_sources(gen):
    return [os.path.join(HOST, "src/amiga_host.c"), os.path.join(RUNTIME, "paula_soft.c"), os.path.join(MUSASHI, "m68kcpu.c"),
            os.path.join(gen, "m68kops.c"), os.path.join(MUSASHI, "softfloat/softfloat.c")]


def from_disk(work, cli, disk, data):
    """The disk's own program in 68k memory: moved by itself, then the keys and blocks. -> sound, voices heard at the end, memory, screen text"""
    image_length = struct.unpack_from(">I", disk, IMG_DISK + 8)[0] - IMG_DISK
    memory = bytearray(0x800000)
    memory[IMG_BASE:IMG_BASE + image_length] = disk[IMG_DISK:IMG_DISK + image_length]
    memory[FILE:FILE + len(data)] = data
    ram = os.path.join(work, "ram")
    open(ram, "wb").write(memory)
    moved = lambda entry: entry - IMG_BASE + MOVED
    call = lambda entry, a0=0, a1=0, d0=0: "%x,%x,%x,0,0,0,%x,0,0" % (entry, a0, a1, d0)
    calls = [call(MOVE, MOVED), call(moved(SUM), FILE, 0, len(data)), call(moved(SETUP), ARENA, FILE, len(data)), call(moved(MEMORY), 0, 0, 0), call(moved(MEMORY), 0, 0, 1)]
    keys, count = script()
    out = OUT
    for at in range(count):
        calls += [call(moved(PRESS), 0, 0, raw) for raw in keys.get(at, [])]
        calls.append(call(moved(BLOCKS), out, 0, 1))
        out += 4 * BLOCK
    pictures = len(calls)
    calls.append(call(moved(PICTURE), CHIP_BASE))
    assert out < len(memory) - 0x20000
    answers = run(cli, ram, ram, *calls, capture_output=True, text=True).stdout.splitlines()
    d0 = [int(a.split()[0], 16) for a in answers]
    assert len(d0) == pictures + 1 and d0[1] == checksum(data) and d0[2] == 1, "the program did not take the kit"
    after = open(ram, "rb").read()
    os.remove(ram)
    return after[OUT:out], d0[3], d0[4], screen_text(after, disk)


def screen_text(memory, disk):
    font = {}
    for line in open(os.path.join(ROOT, "third-party/amiga-adf/amiga/screen_font.i")):
        if "dc.b" in line and "$" in line and len(font) < 65:
            glyph = bytes(int(b.strip()[1:], 16) for b in line.split("dc.b")[1].split(";")[0].split(","))
            font.setdefault(glyph, chr(FONT_FIRST + len(font)))
    font.setdefault(bytes([0, 0, 0, 255, 0, 0, 0, 0]), "-")  # a rule
    one, two = CHIP_BASE + SCREEN, CHIP_BASE + SCREEN + 256 * 80

    def cell(row, c):
        """A letter in either bitplane, or dark on a lit field in both; # = a bar or anything else."""
        a, b = (bytes(memory[plane + (row * 8 + i) * 80 + c] for i in range(8)) for plane in (one, two))
        lit = bytes(x ^ 255 for x in a)
        return font.get(lit, "#") if a == b and lit in font and any(lit) else font.get(bytes(x | y for x, y in zip(a, b)), "#")
    return "\n".join("".join(cell(row, c) for c in range(80)).rstrip() for row in range(29))


def from_browser(work, gen, data):
    core = open(os.path.join(work, "hy_core.bin"), "rb").read()
    open(os.path.join(work, "hy_core_bin.h"), "w").write("static const unsigned char g_hy_core[] = {%s};\n" % ",".join(map(str, core)))
    js = os.path.join(work, "tg_check.js")
    room = re.search(r"^export const TING_ROOM = (\d+);$", open(os.path.join(ROOT, "src/engine/upRoughTing/upRoughTingKit.ts")).read(), re.M).group(1)
    run("emcc", "-O2", "-w", "-s", "SUPPORT_LONGJMP=wasm", '-DMUSASHI_CNF="m68kconf_host.h"', "-DAH_RAM_SIZE=0x800000u", "-DAH_HEAP_READS", "-DTING_ROOM=%su" % room, *core_offsets(work), "-I" + work, "-I" + CORE, "-I" + HERE, *include(gen),
        os.path.join(HERE, "tg_check.c"), os.path.join(HERE, "tg_play.c"), *KIT_SOURCES, *host_sources(gen),
        "-s", "MODULARIZE=1", "-s", "ENVIRONMENT=node", "-s", "INITIAL_MEMORY=33554432", "-s", "STACK_SIZE=131072", "--no-entry",
        "-s", "EXPORTED_FUNCTIONS=[_malloc,_tg_check_init,_tg_check_key,_tg_check_block,_tg_check_sounding]", "-s", "EXPORTED_RUNTIME_METHODS=[HEAPU8]", "-o", js)
    keys, count = script()
    kit_path, out = os.path.join(work, "kit.bin"), os.path.join(work, "browser.raw")
    open(kit_path, "wb").write(data)
    most = os.path.join(work, "run.js")
    open(most, "w").write("""
const fs = require('fs');
require(%r)().then((m) => {
  const kit = fs.readFileSync(%r), at = m._malloc(kit.length), one = m._malloc(%d), keys = %s, all = [];
  let most = 0;
  m.HEAPU8.set(kit, at);
  if (!m._tg_check_init(at, kit.length)) throw new Error('the kit was refused');
  for (let i = 0; i < %d; i++) {
    for (const key of keys[i] ?? []) m._tg_check_key(key);
    m._tg_check_block(one);
    all.push(Buffer.from(m.HEAPU8.slice(one, one + %d)));
    most = Math.max(most, m._tg_check_sounding());
  }
  fs.writeFileSync(%r, Buffer.concat(all));
  console.log(most);
});
""" % (js, kit_path, 4 * BLOCK, str({k: v for k, v in keys.items()}), count, 4 * BLOCK, out))
    voices = int(run("node", most, capture_output=True, text=True).stdout)
    return open(out, "rb").read(), voices


def song_check(work, kit_path, project):
    """tg_song_check.c, made for this machine. -> its exit code: 0 = every byte equal"""
    core = vasm(os.path.join(work, "hy_core.bin"), os.path.join(HYBRID, "hy_core.s"), "-m68020", "-no-opt", "-Fbin")
    open(os.path.join(work, "hy_core_bin.h"), "w").write("static const unsigned char g_hy_core[] = {%s};\n" % ",".join(map(str, core)))
    _, gen = hy_cli(work)
    exe = os.path.join(work, "tg_song_check")
    run("cc", "-O2", "-w", '-DMUSASHI_CNF="m68kconf_host.h"', "-DAH_RAM_SIZE=0x800000u", "-DTING_ROOM=0u", *core_offsets(work), "-I" + work, "-I" + CORE, "-I" + HERE, *include(gen),
        "-o", exe, os.path.join(HERE, "tg_song_check.c"), os.path.join(HERE, "tg_play.c"), *KIT_SOURCES, *host_sources(gen), "-lm")
    return subprocess.run([exe, kit_path, project]).returncode


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--kit", help="only write the kit file here; needs no compiler")
    p.add_argument("--song-kit", help="only write the kit here with the song in the file, for KIT of the program beside the system")
    p.add_argument("--work", help="folder for what is built on the way")
    p.add_argument("--adf", help="write the disk here")
    p.add_argument("--program", help="write the program for a drawer here, with its icon")
    p.add_argument("--multitask", help="write the program that runs beside the system here, with its icon, and compare its sound with the disk's")
    p.add_argument("--check", action="store_true")
    p.add_argument("--song-check", nargs=2, metavar=("KIT", "PROJECT"))
    p.add_argument("--break", dest="broken", action="store_true")
    a = p.parse_args()
    if a.kit:
        open(a.kit, "wb").write(kit())
        return
    if a.song_kit:
        open(a.song_kit, "wb").write(with_song(kit()))
        open(a.song_kit + ".info", "wb").write(icon("UpRoughTingMT"))  # a double click on the Workbench opens it in the program beside the system
        return
    if not a.work:
        p.error("--work is needed")
    a.work = os.path.abspath(a.work)
    os.makedirs(a.work, exist_ok=True)
    if a.song_check:
        sys.exit(song_check(a.work, *a.song_check))
    data = kit()
    disk, sizes = build(a.work, data, a.program)
    print(" ".join("%s=%d" % kv for kv in sizes.items()))
    if a.adf:
        open(a.adf, "wb").write(disk)
    cli, gen = hy_cli(a.work)
    if a.broken:
        disk = bytearray(disk)
        pea = b"\x48\x78\x00\x6e"  # pea 110: the velocity of a pad in tg_key, one less from now on
        assert pea in disk
        disk = disk.replace(pea, b"\x48\x78\x00\x6d")
    ours, fixed, loaded, screen = from_disk(a.work, cli, disk, data)
    print("memory of the kit without samples=%d, with them=%d" % (fixed, loaded))
    print(screen)
    if not re.search(r"VOICES SOUNDING +0$", screen, re.M):
        sys.exit("FAIL: a loop that is switched off counts as a sounding voice")
    if not any(ours):
        sys.exit("FAIL: silence")
    if from_disk(a.work, cli, disk, with_song(data))[0] != ours:
        sys.exit("FAIL: the song out of the kit file does not sound as the same song built in")
    print("PASS: the song out of the kit file makes the bytes of the same song built in")
    if a.multitask:
        beside = from_disk(a.work, cli, multitask(os.path.join(a.work, "multitask"), data, a.multitask), data)
        if beside[:3] != (ours, fixed, loaded):
            sys.exit("FAIL: the program beside the system does not make the bytes of the disk")
        print("PASS: the program beside the system makes every byte of the disk, %d blocks" % (len(ours) // (4 * BLOCK)))
    if a.check or a.broken:
        theirs, voices = from_browser(a.work, gen, data)
        _, count = script()
        size = 4 * BLOCK
        assert len(theirs) == len(ours) == count * size
        heard = sum(len(set(theirs[i * size:i * size + BLOCK])) > 8 for i in range(count))  # the high bytes of the left side move
        bad = [i for i in range(count) if ours[i * size:(i + 1) * size] != theirs[i * size:(i + 1) * size]]
        print("blocks=%d heard=%d most_voices=%d different=%d first=%s" % (count, heard, voices, len(bad), bad[:1]))
        if bad or heard < count * .8 or voices < 12:
            sys.exit("FAIL")
        print("PASS: every byte equal")


main()

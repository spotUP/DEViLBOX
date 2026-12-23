#!/usr/bin/env python3
"""Build a bootable DEViLBOX ADF: bootblock trackloader + UADE glue + player + module slot.

Run through the build queue:
  ~/.claude/bin/buildq --purpose "<who>: <task>" -- python3 build_adf.py --module x.mod --out dir

The player is the one eagleplayer.conf names for the module (prefix, then
content via uade123), or --player NAME. Output: <out>/devilbox.adf and <out>/layout.json. The layout names the module
slot's disk offset and maximum size and the disk offset of the big-endian
length word the browser patches together with the slot.
"""
import argparse, hashlib, json, os, re, shutil, struct, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
UADE_ROOT = os.path.join(HERE, '..', 'uade-3.05')
sys.path.insert(0, os.path.join(HERE, 'tools'))
import uade_lookup, uade_arena_table  # noqa: E402
ADF_SIZE = 80 * 2 * 11 * 512
IMG_DISK = 1024
# Per-target memory map: the image (code + data + slot) and its BSS go in IMG_BASE..IMG_END,
# the zeroed chip arena in CHIP_BASE..CHIP_END. Low chip below CHIP_BASE holds
# Exec/graphics/trackdisk buffers.
TARGETS = {
    # A500: 512K chip + 512K trapdoor slow RAM; Exec owns the bottom of the slow RAM at boot.
    'a500': dict(IMG_BASE=0xC18000, IMG_END=0xC80000, CHIP_BASE=0x1C000, CHIP_END=0x80000),
    # A1200: 2 MB chip, no slow RAM at $C00000; image in the upper chip megabyte.
    'a1200': dict(IMG_BASE=0x100000, IMG_END=0x200000, CHIP_BASE=0x1C000, CHIP_END=0x100000),
}
MIN_CPU_TSV = os.path.join(HERE, 'amiga', 'uade_player_min_cpu.tsv')
SLOT_BYTES = 224 * 1024       # default max module size; the chip arena is sized for it
POOL_BYTES = 65536            # for players uade_arena_sizes.tsv has not measured (PTK-Prowiz)
ANY_BYTES = 65536
# Module slot for templates with a companion slot (Sonix): the slot holds only the score
# (largest local Sonix score 17606 B), so the rest of the map goes to the arenas. Sonix asks
# for 8192 B of MEMF_ANY per synthesis instrument in one block (JaysSong2004XT: 22 = 180224 B).
COMPANION_MODULE_SLOT = 20480
TITLE_BYTES = 29              # screen.s TW
SCROLL_BYTES = 192            # screen.s SW
FORMAT_BYTES = 32             # screen.s FW


def format_label(name):
    """Player or publish name as the header shows it: 'DeltaMusic1.3' -> 'DELTA MUSIC 1.3'."""
    head, sep, tail = name.replace('_', ' ').partition('-')   # split CamelCase before the first '-' only (JochenHippel-CoSo)
    s = re.sub(r'(?<=[a-z])(?=[A-Z0-9])', ' ', head) + sep + tail
    return re.sub(r'[^ -~]', '?', s).upper()[:FORMAT_BYTES]
ASM = ['vasmm68k_mot', '-Fvobj', '-nowarn=62', '-quiet', '-no-opt', '-m68000',
       '-DAMIGA=1', '-DUADE_NATIVE=1', '-DUADE_PROBE=1']
# Native templates (--native): the format's own replayer compiled with vbcc in place of
# UADE's eagleplayer. pt4: ProTracker 4's libpt4 (amiga/pt4_glue.s + amiga/pt4_amiga.c).
LIBPT4 = os.path.join(HERE, '..', 'protracker4', 'libpt4')
VBCC = os.environ.get('VBCC', '/opt/homebrew/opt/vbcc')
NATIVE = {
    'Protracker4': dict(
        key='pt4', glue='amiga/pt4_glue.s',
        c=[os.path.join(LIBPT4, 'src', f) for f in ('load.c', 'replay.c', 'voice.c', 'tables.c')]
          + [os.path.join(HERE, 'amiga', 'pt4_amiga.c')],
        hash=['src/load.c', 'src/replay.c', 'src/voice.c', 'src/tables.c', 'src/pt4_internal.h', 'include/pt4.h'],
        pool_extra=64 * 1024),   # pt4_song + chunk tables on top of patterns + sample arena (<= module)
}


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode:
        sys.exit(f"FAILED: {' '.join(cmd)}\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}")
    return r.stdout


# PTK-Prowiz Chk (EP_PTK-Prowiz.s:90) does `move.w #-1,pt_chkfail`, but pt_chkfail
# is a dc.b at an odd offset (hunk 0 +$1F7B). UADE emulates a 68020, where that is
# legal; a 68000 takes an address error (measured: ADRE, PC $1D430, access $1EF83).
# move.b #-1 is the same length, keeps the reloc at the same offset, and is
# equivalent: the word store's second byte (pt_restart) is cleared on the next line.
PTK_CHKFAIL_WORD = bytes.fromhex('33fcffff00001f7b')
PTK_CHKFAIL_BYTE = bytes.fromhex('13fc00ff00001f7b')


# PTK-Prowiz also parses its eagleoption "type:xxxx" from an even buffer (hunk 0
# +$8AE): `cmpi.l #'type',(a0)+ / bne / addq.l #1,a0 / cmpi.l #'st20',(a0)`, a long
# compare at the odd value (+$8B3). Reachable since the glue answers eagleoptions;
# a 68000 takes an address error (measured 2026-11-19: ADRE, PC $1D578, access
# $1D8BB). Fix: score fills the buffer through the option tag list pointer (+$896),
# so move that to +$8AF and the value lands even at +$8B4; the parse then checks
# 'ype:' at +$8B0 and the addq becomes a nop. Same lengths, relocs untouched.
PTK_OPTBUF_PTR = (bytes.fromhex('00000001000008ce000008db000008ae'), bytes.fromhex('00000001000008ce000008db000008af'))
PTK_OPTPARSE = (bytes.fromhex('41f9000008ae0c98747970656600016452880c90'),
                bytes.fromhex('41f9000008b00c987970653a660001644e710c90'))


def patch_player_for_68000(path):
    b = open(path, 'rb').read()
    for old, new, what in ((PTK_CHKFAIL_WORD, PTK_CHKFAIL_BYTE, 'pt_chkfail store'),
                           PTK_OPTBUF_PTR + ('option buffer pointer',),
                           PTK_OPTPARSE + ('type option parse',)):
        if b.count(old) == 1:
            b = b.replace(old, new)
        elif new not in b:
            sys.exit(f'{path}: PTK-Prowiz {what} not found; the player changed, re-check its 68000 safety')
    open(path, 'wb').write(b)


# Players that read a setting from ENV:EaglePlayer/<cfg>. UADE ships those cfgs (the reference
# renderer embeds them), but disks carry no ENV files, so on the disk the player falls back to its
# built-in default. Bake the cfg's value into that default at staging instead.
ENV_EP = os.path.join(UADE_ROOT, 'players', 'ENV', 'EaglePlayer')
EMS6_CFG = os.path.join(ENV_EP, 'ems_v6.cfg')


def hunk0_offset(b):
    """File offset of hunk 0's body in a hunk executable with no resident names."""
    magic, names, n, first, last = struct.unpack_from('>5L', b, 0)
    if magic != 0x3F3 or names != 0 or first != 0 or last + 1 > n:
        sys.exit('not a plain hunk executable')
    off = 20 + 4 * (last - first + 1)
    if struct.unpack_from('>L', b, off)[0] & 0x3FFFFFFF not in (0x3E9, 0x3EA):
        sys.exit('hunk 0 is not code/data')
    return off + 8


def ems6_cfg_values(cfg=EMS6_CFG):
    vals = [int(x) for x in open(cfg).read().split()]
    if len(vals) != 3 or not (1 <= vals[0] <= 5 and 1000 <= vals[1] <= 65535 and 0 <= vals[2] <= 8):
        sys.exit(f'{cfg}: expected "mode / rate / boost" (ems_v6.cfg.txt), got {vals}')
    return tuple(vals)


def wt_cfg_word(cfg, lo, hi):
    """Wanted Team cfg: 'WT' + one big-endian word, the value the player's config load takes."""
    b = open(cfg, 'rb').read()
    v = struct.unpack('>H', b[2:4])[0] if len(b) == 4 and b[:2] == b'WT' else None
    if v is None or not lo <= v <= hi:
        sys.exit(f'{cfg}: expected "WT" + a word in {lo}..{hi}, got {b.hex()}')
    return v


def hippel7v_new(cfg):
    khz = wt_cfg_word(cfg, 1, 28)
    return [struct.pack('>H', khz), struct.pack('>H', 0x7200 | khz)]


def tfmxpro_new(cfg):
    mode = wt_cfg_word(cfg, 0, 1)
    old = TFMXPRO_DEFAULT_TAIL
    return [old if mode == 0 else bytes.fromhex('7201 243c20444d41 303c0000')]


# Default path of TFMX-Pro's config load (no file): moveq #0,d1 / move.l #' VBI',d2 / move.w #'WT',d0,
# then d0 -> hunk 0 +$250 (the flag 18 replay sites tst.w: nonzero = VBI wait), d2 -> the "Player is
# now using VBI wait mode!" text, d1 -> the GUI's wait-mode word. Cfg word 1 = DMA wait (the load's
# value-1 path: d1 = 1, d2 = ' DMA', d0 = 0); 0 = VBI, already the default.
TFMXPRO_DEFAULT_TAIL = bytes.fromhex('7200 243c20564249 303c5754')

# player: (cfg, [(hunk 0 offset, built-in bytes)], cfg -> new bytes per offset)
PLAYER_ENV_DEFAULTS = {
    # ems_new.s:88-178: dc.l mode / mixing rate / boost at +$E4 = 2, 14000 Hz, 0. The rate sets the
    # tempo rounding (bytesperframe, ems_new.s:811) and the mixed sound.
    'EMS-6': (EMS6_CFG, [(0xE4, struct.pack('>3L', 2, 14000, 0))],
              lambda cfg: [struct.pack('>3L', *ems6_cfg_values(cfg))]),
    # Jochen Hippel 7V_v2.asm: MixRate dc.w DEFAULT_MIXING_RATE (16 kHz) at +$1EC, and the config
    # load's "Default: moveq #16,d1" at +$642 that overwrites MixRate when no cfg opens.
    'JochenHippel-7V': (os.path.join(ENV_EP, 'EP-Hippel_7V.cfg'),
                        [(0x1EC, struct.pack('>H', 16)), (0x642, bytes.fromhex('7210'))], hippel7v_new),
    'TFMX-Pro': (os.path.join(ENV_EP, 'EP-TFMX_Pro.cfg'), [(0x698, TFMXPRO_DEFAULT_TAIL)], tfmxpro_new),
}


def patch_player_env_defaults(path, player):
    """Byte-check the player's built-in defaults, write the cfg's values over them, read back."""
    if player not in PLAYER_ENV_DEFAULTS:
        return None
    cfg, sites, new_of = PLAYER_ENV_DEFAULTS[player]
    b = bytearray(open(path, 'rb').read())
    base = hunk0_offset(b)
    new = new_of(cfg)
    assert len(new) == len(sites)
    for (off, old), want in zip(sites, new):
        got = bytes(b[base + off:base + off + len(old)])
        if got != old or len(want) != len(old):
            sys.exit(f'{path}: {player} default at hunk 0 +${off:X} is {got.hex()}, expected {old.hex()}; '
                     'the player changed, re-check its source')
        b[base + off:base + off + len(old)] = want
    open(path, 'wb').write(b)
    rb = open(path, 'rb').read()
    assert all(rb[base + off:base + off + len(w)] == w for (off, _), w in zip(sites, new))
    return [(f'+${off:X}', w.hex()) for (off, _), w in zip(sites, new)]


def source_hashes(player):
    """sha256 of everything a template is built from: this tool tree (glue, score,
    boot, stager, tables) plus UADE's score includes, and the player binary.
    tools/amiga-adf-staleness.py recomputes these against public/amiga-adf/manifest.json."""
    h = hashlib.sha256()
    for top in (HERE, os.path.join(UADE_ROOT, 'amigasrc', 'score')):
        for d, dirs, files in sorted(os.walk(top)):
            dirs[:] = sorted(x for x in dirs if x != '__pycache__')
            for f in sorted(files):
                if f == 'README.md' or f.endswith('.pyc'):
                    continue
                path = os.path.join(d, f)
                h.update(os.path.relpath(path, top).encode() + b'\0')
                h.update(hashlib.sha256(open(path, 'rb').read()).digest())
    if player in NATIVE:   # a native template's "player" is the replayer source it compiles
        p = hashlib.sha256()
        for f in NATIVE[player]['hash']:
            p.update(f.encode() + b'\0')
            p.update(hashlib.sha256(open(os.path.join(LIBPT4, f), 'rb').read()).digest())
        return {'tool': h.hexdigest(), 'player': p.hexdigest()}
    ply = hashlib.sha256(open(os.path.join(UADE_ROOT, 'players', player), 'rb').read()).hexdigest()
    return {'tool': h.hexdigest(), 'player': ply}


def eagle_prefixes(player):
    """Every eagleplayer.conf prefix of PLAYER, lower case (the names UADE picks the player by)."""
    entries, _ = uade_lookup.parse_conf(os.path.join(UADE_ROOT, 'eagleplayer.conf'))
    return sorted({p.lower() for e in entries if e['player'] == player for p in e['prefixes']})


def publish(adf_path, layout, pub_dir, name=None):
    """Copy the ADF to <pub_dir>/<name or player>.adf and upsert its manifest.json entry.
    A second build of one player (another target) needs a name; the entry then records its `player`."""
    os.makedirs(pub_dir, exist_ok=True)
    key = name or layout['player']
    name = key + '.adf'
    shutil.copyfile(adf_path, os.path.join(pub_dir, name))
    man_path = os.path.join(pub_dir, 'manifest.json')
    man = json.load(open(man_path)) if os.path.exists(man_path) else {'templates': {}}
    mem = layout['memory']
    man['templates'][key] = {
        **({'player': layout['player']} if key != layout['player'] else {}),
        'adf': name,
        'adfSha256': hashlib.sha256(open(adf_path, 'rb').read()).hexdigest(),
        'target': layout['target'],
        'cpu': '68020' if layout['target'] == 'a1200' else '68000',
        'moduleSlot': layout['moduleSlot'],
        'moduleLengthWord': layout['moduleLengthWord'],
        **{k: layout[k] for k in ('companionSlot', 'companionLengthWord', 'companionTable', 'authorSlot', 'scrollSlot') if k in layout},
        'titleSlot': layout['titleSlot'],
        'chipArenaBytes': int(mem['CHIP_LEN'], 16),
        'memory': mem,
        **({'heapBytes': layout['heapBytes']} if 'heapBytes' in layout else {}),
        'provenWith': layout['stagedModule'],
        'sources': source_hashes(layout['player']),
        # The browser routes a module with no magic test of its own by these eagleplayer.conf names
        # (adfTemplateFor). A variant template (MED-A1200) is reached by its magic only.
        # A native template has no eagleplayer.conf entry: reached by its magic only.
        **({'prefixes': eagle_prefixes(key)} if key == layout['player'] and 'native' not in layout else {}),
        **({'native': layout['native']} if 'native' in layout else {}),
    }
    man['templates'] = dict(sorted(man['templates'].items()))
    with open(man_path, 'w') as fh:
        json.dump(man, fh, indent=2)
        fh.write('\n')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--module', required=True, help='module file; stage it from a directory holding only it')
    ap.add_argument('--out', required=True)
    ap.add_argument('--player', help='eagleplayer.conf player name; default: what the module matches')
    ap.add_argument('--slot-bytes', type=int,
                    help=f'module slot size (default {SLOT_BYTES}, shrunk to what the memory map leaves when it does not fit)')
    ap.add_argument('--companion-slot-bytes', type=int, default=0,
                    help='second slot for the format\'s companion file (TFMX smpl.*, SynthDream smp.*); the staged companion is padded to it')
    ap.add_argument('--file-table-entries', type=int, default=0,
                    help='with --companion-slot-bytes: reserve N patchable file-table rows so the exporter can pack several companions (Sonix .instr/.ss sets)')
    ap.add_argument('--publish', metavar='DIR', help='also copy the ADF to DIR/<player>.adf and update DIR/manifest.json '
                    '(only for templates proven on the target)')
    ap.add_argument('--publish-name', help='manifest key and file stem when it is not the player name (MED-A1200)')
    ap.add_argument('--target', choices=sorted(TARGETS),
                    help='default: a1200 for players in uade_player_min_cpu.tsv, else a500')
    ap.add_argument('--native', choices=sorted(v['key'] for v in NATIVE.values()),
                    help='native template: the format\'s own replayer (pt4 = libpt4) instead of a UADE player')
    a = ap.parse_args()
    native = next((dict(v, player=k) for k, v in NATIVE.items() if v['key'] == a.native), None)
    if native:
        if a.companion_slot_bytes:
            sys.exit('--native takes no companion slot')
        return package(a, native['player'], ASM, a.target or 'a500', native)
    entry = uade_lookup.lookup(a.module, UADE_ROOT, a.player)
    player = entry['player']
    # UADE ignores the end report of these players (SONG_END_NOT_POSSIBLE -> $12C = 0); match it.
    asm = ASM + (['-DUADE_NO_SONG_END=1'] if {'broken_song_end', 'no_ep_end_detect'} & set(entry.get('flags', [])) else [])
    # QuadraComposer's DTP_InitSound relocates the in-memory module (player +$6aa: addl base,30(a0) per
    # sample), so the single-module song-end re-post's second InitSound corrupts every sample pointer
    # (silent, DMACONR 0380). UADE never re-inits a loaded module; the player loops on its own (uade123 -n).
    asm += ['-DUADE_NO_SONG_END=1'] if player == 'QuadraComposer' and '-DUADE_NO_SONG_END=1' not in asm else []
    # Desire: a silent subsong that never ends (batmanreturns.dsr subsong 1); step past it like the reference render.
    asm += ['-DUADE_SKIP_SILENT=1'] if player == 'Desire' else []
    # Force the player (skip its own check) where UADE does: eagleplayer.conf ignore_player_check (CustomMade:
    # Ron Klaren .rk hunk files fail its check, silent DMACONR 0380), and TFMX Pro, whose check rejects some mdat
    # files that the browser's UADE.wasm plays.
    asm += ['-DUADE_FORCE=1'] if player == 'TFMX-Pro' or 'ignore_player_check' in entry.get('flags', []) else []
    # EMS / EMS-6 modules have no magic and no text fields: screen.s must not print the MOD layout.
    asm += ['-DNOTEXT=1'] if player in ('EMS', 'EMS-6') else []
    # EMS-6 (software mixer, A1200) ticks from a real level-3 VBL like the demo; other players stay polled.
    asm += ['-DPLAY_IN_IRQ=1'] if player == 'EMS-6' else []
    # EMS-6 bars: the software mixer never rewrites AUDxVOL; screen.s reads the track note-on stores.
    asm += ['-DEMS6_VOICES=1'] if player == 'EMS-6' else []
    # Hippel-7V bars: software mixer, screen.s reads the player's voice records.
    asm += ['-DHIP7V_VOICES=1'] if player == 'JochenHippel-7V' else []
    asm += ['-DOKT_VOICES=1'] if player == 'Oktalyzer' else []
    asm += ['-DCOSO_VOICES=1'] if player == 'JochenHippel-CoSo' else []
    # A DeliTracker custom module is its own player: the disk must run the slot, not a second copy of the staged song.
    asm += ['-DUADE_CUSTOM=1'] if player == 'custom' else []
    needs_020 = {l.split('\t')[0] for l in open(MIN_CPU_TSV) if l.strip() and not l.startswith('#')}
    target = a.target or ('a1200' if player in needs_020 else 'a500')
    t = TARGETS[target]
    IMG_BASE, IMG_END, CHIP_BASE, CHIP_END = t['IMG_BASE'], t['IMG_END'], t['CHIP_BASE'], t['CHIP_END']
    # A measured player gets the stager's per-player sizes (high-water + margin);
    # an unmeasured one keeps the phase-1 64K/64K, which PTK-Prowiz was proven with.
    sizes_args = [] if player in uade_arena_table.load() else [
        '--pool-bytes', str(POOL_BYTES), '--any-bytes', str(ANY_BYTES)]
    out = os.path.abspath(a.out)
    stage = os.path.join(out, 'stage')
    shutil.rmtree(stage, ignore_errors=True)
    os.makedirs(stage)
    print(run([sys.executable, os.path.join(HERE, 'tools', 'uade_stage.py'), '--module', a.module,
               '--uade-root', UADE_ROOT, '--outdir', stage]
              + (['--companion-slot-bytes', str(a.companion_slot_bytes)] if a.companion_slot_bytes else [])
              + (['--file-table-entries', str(a.file_table_entries)] if a.file_table_entries else [])
              + (['--player', a.player] if a.player else []) + sizes_args).strip())

    if player == 'PTK-Prowiz':
        patch_player_for_68000(os.path.join(stage, 'current.uadeplayer'))
    # Hippel-7V at the cfg's 24 kHz: the AUD3 mixer IRQ eats the whole 68000, so _music_init never
    # returns (crumb stays PUBL, audio plays). An A500 keeps the built-in 16 kHz, which reaches PLAY.
    skip_bake = player == 'JochenHippel-7V' and target == 'a500'
    baked = None if skip_bake else patch_player_env_defaults(os.path.join(stage, 'current.uadeplayer'), player)
    if baked:
        print(f'{player} defaults baked from {os.path.basename(PLAYER_ENV_DEFAULTS[player][0])}:', baked)
    package(a, player, asm, target, None)


def compile_native(native, stage):
    """vbcc objects (hunk format) of a native template's replayer + its C glue."""
    objs = []
    env = dict(os.environ, VBCC=VBCC)
    for src in native['c']:
        o = os.path.join(stage, os.path.basename(src) + '.o')
        run(['vc', '+aos68k', '-c99', '-cpu=68000', '-O2', '-c', '-I' + os.path.join(LIBPT4, 'src'),
             '-I' + os.path.join(LIBPT4, 'include'), '-o', o, src], env=env)
        objs.append(o)
    return objs + [os.path.join(VBCC, 'targets', 'm68k-amigaos', 'lib', 'vc.lib')]


def package(a, player, asm, target, native):
    """Assemble, link, write the ADF and its layout (and publish). The stage dir holds
    current.uademod (and the UADE stager's files) except for a native template."""
    t = TARGETS[target]
    IMG_BASE, IMG_END, CHIP_BASE, CHIP_END = t['IMG_BASE'], t['IMG_END'], t['CHIP_BASE'], t['CHIP_END']
    out = os.path.abspath(a.out)
    stage = os.path.join(out, 'stage')
    if native:
        shutil.rmtree(stage, ignore_errors=True)
        os.makedirs(stage)
        shutil.copyfile(a.module, os.path.join(stage, 'current.uademod'))
        cobjs = compile_native(native, stage)
    # The slot: UADE_MODULE_BYTES sizes the arena for the largest module the slot
    # takes; _uade_module_len carries the real length and is what the browser patches.
    # The slot costs its size twice: once in the image (incbin, imgram) and once in the
    # chip arena (UADE_ARENA_BYTES), so a big player (reloc), pool or MEMF_ANY arena
    # can leave no room for the default slot on the A500 map.
    mod = open(os.path.join(stage, 'current.uademod'), 'rb').read()
    sizes = os.path.join(stage, 'uade_sizes.i')
    sizes_src = None if native else open(sizes).read()

    comp_n = 0
    if a.companion_slot_bytes:
        blob_path = os.path.join(stage, 'current.uadefiles.bin')
        blob = open(blob_path, 'rb').read()
        comp_n = len(blob)
        if not blob or comp_n > a.companion_slot_bytes:
            sys.exit(f'companion slot: staged blob is {comp_n} B, slot {a.companion_slot_bytes} B (need exactly one companion)')
        open(blob_path, 'wb').write(blob + bytes(a.companion_slot_bytes - comp_n))

    inc = ['-I', HERE, '-I', os.path.join(HERE, 'score'), '-I', stage,
           '-I', os.path.join(UADE_ROOT, 'amigasrc', 'score')]
    # input_sdk.s reaches its (data) with 16-bit pc-relative code: keep the two side by side. Behind the score the
    # distance passes 32 KB; vasm before 2.0f wrapped it silently and the keyboard state landed outside the image.
    ld = os.path.join(stage, 'adf.ld')
    open(ld, 'w').write(f"""MEMORY {{
  chipram : org = 0x{CHIP_BASE:X}, len = 0x{CHIP_END - CHIP_BASE:X}
  imgram : org = 0x{IMG_BASE:X}, len = 0x{IMG_END - IMG_BASE:X}
}}
SECTIONS {{
  chip : {{ *(uadechip) . = ALIGN(4); _chip_end = .; }} > chipram
  image : {{ *(code) *(data) *(text) *(CODE) *(uadesoundcore) *(DATA) *(uadedata) . = ALIGN(512); _img_end = .; }} > imgram
  bss : {{ *(uadelowbss) *(uadeany) *(uadestack) *(BSS) . = ALIGN(4); _bss_end = .; }} > imgram
}}
""")
    img = os.path.join(stage, 'image.bin')
    mapf = os.path.join(stage, 'image.map')

    def link(slot):
        """Assemble + link with a slot of `slot` bytes. Returns (symbols, None) or (None, vlink output)."""
        if len(mod) > slot:
            sys.exit(f'module is {len(mod)} B, slot holds {slot} B')
        open(os.path.join(stage, 'current.uademod'), 'wb').write(mod + bytes(slot - len(mod)))
        if native:   # the pool holds the song state, patterns and the sample arena (chip)
            defs = [f'-DPT4_MODULE_LEN={len(mod)}', f'-DPT4_POOL_BYTES={slot + native["pool_extra"]}']
        else:
            s, n = re.subn(r'^UADE_MODULE_BYTES\s+equ\s+\d+', f'UADE_MODULE_BYTES       equ     {slot}', sizes_src, flags=re.M)
            assert n == 1, 'uade_sizes.i: no UADE_MODULE_BYTES line'
            if player == 'custom':   # the slot is relocated as the player: room for the largest one, not the staged one
                s = re.sub(r'^UADE_RELOC_BYTES\s+equ\s+\d+', f'UADE_RELOC_BYTES        equ     {slot}', s, flags=re.M)
            open(sizes, 'w').write(s + f'UADE_MODULE_LEN         equ     {len(mod)}\n')
            defs = []
        objs = []
        glue = native['glue'] if native else 'amiga/uade_glue.s'
        for src in ('amiga/uade_probe.s', glue, 'amiga/input_sdk.s', 'amiga/screen.s'):
            o = os.path.join(stage, os.path.basename(src) + '.o')
            run(asm + defs + inc + ['-o', o, os.path.join(HERE, src)], cwd=HERE)
            objs.append(o)
        cmd = ['vlink', '-brawbin2', '-T', ld, '-M' + mapf, '-o', img] + objs + (cobjs if native else [])
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode:
            return None, f"FAILED: {' '.join(cmd)}\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}"
        sym = {}
        for m in re.finditer(r'0x([0-9a-fA-F]+)\s+(\w+)', open(mapf).read()):
            sym.setdefault(m.group(2), int(m.group(1), 16))
        return sym, None

    fixed_slot = a.slot_bytes or (COMPANION_MODULE_SLOT if a.companion_slot_bytes else 0)
    slot_bytes = fixed_slot or SLOT_BYTES
    sym, err = link(slot_bytes)
    if err and not fixed_slot and 'Error 158' in err:
        # Default slot does not fit: link once with the smallest slot that holds this
        # module to measure the fixed cost, then hand the slot what both regions have
        # left (each 4K of slot is 4K in chip and 4K in the image), capped at the default.
        small = -(-len(mod) // 4096) * 4096
        sym, err = link(small)
        if not err:
            free = min(CHIP_END - sym['_chip_end'], IMG_END - sym['_bss_end'])
            slot_bytes = min(SLOT_BYTES, small + free // 4096 * 4096)
            print(f'slot: default {SLOT_BYTES} B does not fit {target}; shrunk to {slot_bytes} B')
            if slot_bytes != small:
                sym, err = link(slot_bytes)
    if err:
        sys.exit(err)
    if not native:
        # The arenas take every byte the map leaves: the chip pool grows to CHIP_END and
        # the MEMF_ANY arena to IMG_END. Measured sizes come from one probe module; a song
        # of the same format can ask for much more (Sonix: 8192 B of fast RAM per
        # synthesis instrument, one block), and a real Amiga would hand it all free RAM.
        chip_free = (CHIP_END - sym['_chip_end'] - 64) // 16 * 16
        SYS_STACK_RESERVE = 0x2000
        # Exec's supervisor stack sits at the top of that region (KS1.3 A500: 0xC7E800-0xC80000,
        # measured from the MemHeader at boot); the bootblock's AllocAbs fails if the image reaches it.
        img_free = (IMG_END - SYS_STACK_RESERVE - sym['_bss_end'] - 64) // 16 * 16
        if chip_free > 0 or img_free > 0:
            grown = sizes_src
            for key, extra in (('UADE_POOL_BYTES', chip_free), ('UADE_ANY_BYTES', img_free)):
                cur = int(re.search(rf'^{key}\s+equ\s+(\d+)', grown, re.M).group(1))
                grown = re.sub(rf'^{key}\s+equ\s+\d+', f'{key:<24}equ     {cur + max(0, extra)}', grown, flags=re.M)
            sizes_src = grown
            sym, err = link(slot_bytes)
            if err:
                sys.exit(err)
            print(f'arenas: chip pool +{max(0, chip_free)} B, MEMF_ANY +{max(0, img_free)} B (all free RAM)')
    need = ('_start', '_uade_module_len', *(('_uade_files_blob', 'uade_file_table') if a.companion_slot_bytes else ()), *(('uade_fname_area',) if a.file_table_entries else ()), '_uade_module_src', '_adf_title', '_adf_author', '_adf_scroll', '_adf_format', '_img_end', '_bss_end', '_chip_end')
    miss = [k for k in need if k not in sym]
    if miss:
        sys.exit(f'map lacks {miss}; see {mapf}')
    image = open(img + '.image', 'rb').read()   # rawbin2: first section to <out>, the rest to <out>.<section>
    img_len = sym['_img_end'] - IMG_BASE
    # vlink merges the (zero) bss into .image when _img_end lands exactly on a 512 boundary
    assert not any(image[img_len:]), 'non-zero bytes past _img_end'
    image = image[:img_len] + bytes(max(0, img_len - len(image)))
    assert len(image) == img_len, (len(image), img_len)
    if sym['_bss_end'] > IMG_END or sym['_chip_end'] > CHIP_END:
        sys.exit(f"memory overflow ({target}): bss_end {sym['_bss_end']:#x} chip_end {sym['_chip_end']:#x}"
                 + ('; try --target a1200' if target == 'a500' else ''))
    if IMG_DISK + img_len > ADF_SIZE:
        sys.exit('image does not fit the disk')

    boot = os.path.join(stage, 'boot.bin')
    defs = dict(IMG_BASE=IMG_BASE, IMG_LEN=img_len, IMG_DISK=IMG_DISK,
                BSS_BASE=sym['_img_end'], BSS_LEN=sym['_bss_end'] - sym['_img_end'],
                CHIP_BASE=CHIP_BASE, CHIP_LEN=sym['_chip_end'] - CHIP_BASE, ENTRY=sym['_start'])
    run(['vasmm68k_mot', '-Fbin', '-quiet', '-m68000', '-o', boot]
        + [f'-D{k}=${v:X}' for k, v in defs.items()] + [os.path.join(HERE, 'adf', 'adf_boot.s')])
    bb = bytearray(open(boot, 'rb').read())
    assert len(bb) <= 1024, f'bootblock {len(bb)} B'
    bb += bytes(1024 - len(bb))
    c = 0
    for i in range(0, 1024, 4):
        c += int.from_bytes(bb[i:i + 4], 'big')
        if c > 0xFFFFFFFF:
            c = (c + 1) & 0xFFFFFFFF
    bb[4:8] = ((~c) & 0xFFFFFFFF).to_bytes(4, 'big')

    adf = bytearray(ADF_SIZE)
    adf[0:1024] = bb
    adf[IMG_DISK:IMG_DISK + img_len] = image
    # Header row shows which format this disk plays (screen.s _adf_format, FW=32, NUL padded).
    fmt_off = IMG_DISK + sym['_adf_format'] - IMG_BASE
    assert adf[fmt_off:fmt_off + 5] == b'AMIGA', '_adf_format not where expected'
    fmt = format_label(a.publish_name or player)
    adf[fmt_off:fmt_off + FORMAT_BYTES + 1] = fmt.encode('ascii').ljust(FORMAT_BYTES + 1, b'\0')
    open(os.path.join(out, 'devilbox.adf'), 'wb').write(adf)

    slot_off = IMG_DISK + sym['_uade_module_src'] - IMG_BASE
    len_off = IMG_DISK + sym['_uade_module_len'] - IMG_BASE
    assert adf[slot_off:slot_off + len(mod)] == mod
    assert int.from_bytes(adf[len_off:len_off + 4], 'big') == len(mod)
    comp_layout = {}
    if a.companion_slot_bytes:
        # The one table entry is dc.l name,offset,length,song; offset 0 = blob start.
        cl_off = IMG_DISK + sym['uade_file_table'] - IMG_BASE + 8
        assert 0 < int.from_bytes(adf[cl_off:cl_off + 4], 'big') <= comp_n, 'companion length word not where expected'
        cs_off = IMG_DISK + sym['_uade_files_blob'] - IMG_BASE
        comp_layout = {'companionSlot': {'diskOffset': cs_off, 'maxBytes': a.companion_slot_bytes},
                       'companionLengthWord': {'diskOffset': cl_off, 'bytes': 4, 'endian': 'big'}}
        if a.file_table_entries:
            # Rows are dc.l name,offset,length,song (big endian); offsets are into
            # companionSlot. Names are fixed NUL-padded slots at nameDiskOffset.
            ft_off = cl_off - 8
            nm_off = IMG_DISK + sym['uade_fname_area'] - IMG_BASE
            assert int.from_bytes(adf[ft_off:ft_off + 4], 'big') == sym['uade_fname_area'], 'file table name pointer not where expected'
            comp_layout['companionTable'] = {'diskOffset': ft_off, 'entries': a.file_table_entries, 'entryBytes': 16,
                                             'nameDiskOffset': nm_off, 'nameBytes': 32}
    title_off = IMG_DISK + sym['_adf_title'] - IMG_BASE
    author_off = IMG_DISK + sym['_adf_author'] - IMG_BASE
    scroll_off = IMG_DISK + sym['_adf_scroll'] - IMG_BASE
    layout = {
        'adfBytes': ADF_SIZE,
        'player': player,
        'target': target,
        'moduleSlot': {'diskOffset': slot_off, 'maxBytes': slot_bytes},
        'moduleLengthWord': {'diskOffset': len_off, 'bytes': 4, 'endian': 'big'},
        **comp_layout,
        'titleSlot': {'diskOffset': title_off, 'bytes': TITLE_BYTES, 'note': 'ASCII, space padded; shown as the title by players without a title of their own (EMS, EMS-6, FC, SUN-Tronic, CustomMade, Anders 0land, JamCracker)'},
        'authorSlot': {'diskOffset': author_off, 'bytes': TITLE_BYTES, 'note': 'ASCII, space padded; drawn after BY on row 2, all blanks = no BY line'},
        'scrollSlot': {'diskOffset': scroll_off, 'bytes': SCROLL_BYTES, 'note': 'ASCII base NUL custom NUL, NUL padded; base scrolled when the song carries no text, custom appended'},
        'bootblock': {'diskOffset': 0, 'bytes': 1024, 'checksumOffset': 4,
                      'note': 'the slot is outside the bootblock, so patching it keeps the checksum valid'},
        'memory': {k: f'0x{v:X}' for k, v in defs.items()},
        'stagedModule': {'name': os.path.basename(a.module), 'bytes': len(mod)},
        **({'native': native['key']} if native else {}),
        # Final arena sizes after growth: the exporter warns when a song's own requests (Sonix: 8192 B per synthesis instrument) exceed them.
        **({'heapBytes': {'any': int(re.search(r'^UADE_ANY_BYTES\s+equ\s+(\d+)', sizes_src, re.M).group(1)),
                          'chipPool': int(re.search(r'^UADE_POOL_BYTES\s+equ\s+(\d+)', sizes_src, re.M).group(1))}} if sizes_src else {}),
    }
    json.dump(layout, open(os.path.join(out, 'layout.json'), 'w'), indent=2)
    print(json.dumps(layout, indent=2))
    if a.publish:
        publish(os.path.join(out, 'devilbox.adf'), layout, a.publish, a.publish_name)


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""
generate_registry.py — Embed all UADE eagleplayer binaries and basedir files as C arrays.

Usage:
    python3 generate_registry.py

Reads all files from PLAYERS_DIR and writes player_registry.c.
Also reads basedir config/data files and writes basedir_data.c.
The output is included in the WASM build so all players and config
are available without filesystem access at runtime.
"""

import os
import sys
import struct

UADE_SRC = os.path.join(os.path.dirname(__file__), '..', 'third-party', 'uade-3.05')
PLAYERS_DIR = os.path.join(UADE_SRC, 'players')
OUT_C = os.path.join(os.path.dirname(__file__), 'src', 'player_registry.c')
OUT_BASEDIR_C = os.path.join(os.path.dirname(__file__), 'src', 'basedir_data.c')

# Basedir files to embed (relative to UADE_SRC, mapped to MEMFS filename)
BASEDIR_FILES = [
    ('uaerc',                           'uaerc'),           # UAE emulator config
    ('uade.conf.in',                    'uade.conf'),       # UADE config (template → actual)
    ('eagleplayer.conf',                'eagleplayer.conf'),# Player detection rules
    ('amigasrc/score/score',            'score'),           # 68k score binary
]

# ENV directory contains eagleplayer config files needed at runtime.
# These are written to /uade/ENV/EaglePlayer/ in the virtual filesystem.
ENV_DIR = os.path.join(PLAYERS_DIR, 'ENV')

def sanitize_name(name):
    """Convert a player name to a valid C identifier."""
    result = []
    for c in name:
        if c.isalnum() or c == '_':
            result.append(c)
        else:
            result.append('_')
    return ''.join(result)

def emit_binary_array(out, varname, data):
    """Write a binary blob as a C uint8_t array."""
    out.write(f'static const uint8_t {varname}[] = {{\n')
    for i in range(0, len(data), 16):
        chunk = data[i:i+16]
        hex_str = ', '.join(f'0x{b:02x}' for b in chunk)
        out.write(f'    {hex_str},\n')
    out.write('};\n\n')

# Byte patches applied to an eagleplayer as it is embedded. The vendor binary in
# third-party/ stays as shipped; each patch names the offset, the bytes that
# must be there (so a different binary fails the build instead of being
# corrupted) and the bytes that replace them.
PLAYER_PATCHES = {
    # Richard Joseph Player_v2.asm, DTP_Check2: after "RJP?" + "SMOD" it also
    # demands that the first instrument's sample offset (module offset 12) is 0
    # ("tst.l (A0); bne.b Fault"). InitPlayer and the replay never need that,
    # and real modules carry other values there: 'aquatic games.sng' has
    # 0x000A3340 for its one-word dummy sample 0 and was rejected with "module
    # check failed". The nuade port drops the same test (rjp_module.c rjp_probe,
    # owner decision 2026-10-11). Patch: bne.b Fault (66 02) -> nop (4E 71).
    'RichardJoseph_Player': [
        (936, bytes.fromhex('4a906602'), bytes.fromhex('4a904e71')),
    ],
    # Quartet ST_v1.asm, lbC00DB44 (the slide): the SetPer call Wanted Team added
    # for the analyzer returns the Paula period in D0, so the compare with the
    # target frequency that follows ends a slide down at once and lets a slide up
    # run past its target. The original Atari ST player (sc68 quartet.bin @0x34e8)
    # has no such call. Patch: drop the first "bsr.w SetPer" (two nops) and send
    # the two "not there yet" branches to the last one instead of to the rts.
    'Quartet_ST': [
        (0x7e8, bytes.fromhex('6100fb7c'), bytes.fromhex('4e714e71')),
        (0x7f2, bytes.fromhex('b0ac001a6d28'), bytes.fromhex('b0ac001a6d24')),
        (0x80a, bytes.fromhex('b0ac001a6e10'), bytes.fromhex('b0ac001a6e0c')),
    ],
}


def apply_player_patches(name, data):
    patches = PLAYER_PATCHES.get(name)
    if not patches:
        return data
    patched = bytearray(data)
    for offset, expect, replace in patches:
        found = bytes(patched[offset:offset + len(expect)])
        if found != expect:
            print(f"ERROR: {name} @ {offset}: expected {expect.hex()}, found {found.hex()}", file=sys.stderr)
            sys.exit(1)
        patched[offset:offset + len(replace)] = replace
    print(f"Patched {name}: {len(patches)} patch(es)")
    return bytes(patched)


def generate_player_registry():
    if not os.path.isdir(PLAYERS_DIR):
        print(f"ERROR: Players directory not found: {PLAYERS_DIR}", file=sys.stderr)
        print(f"  Expected: {os.path.abspath(PLAYERS_DIR)}", file=sys.stderr)
        sys.exit(1)

    players = []
    for name in sorted(os.listdir(PLAYERS_DIR)):
        # Native uade copies the module here as "custom" when it plays a custom song; that is not a player.
        if name == 'custom':
            continue
        path = os.path.join(PLAYERS_DIR, name)
        if os.path.isfile(path):
            with open(path, 'rb') as f:
                data = f.read()
            players.append((name, sanitize_name(name), apply_player_patches(name, data)))

    print(f"Found {len(players)} eagleplayers in {PLAYERS_DIR}")

    with open(OUT_C, 'w') as out:
        out.write('/*\n')
        out.write(' * player_registry.c — Auto-generated eagleplayer binary registry\n')
        out.write(' *\n')
        out.write(f' * {len(players)} eagleplayers embedded from uade-3.05/players/\n')
        out.write(' *\n')
        out.write(' * DO NOT EDIT MANUALLY — regenerate with: python3 generate_registry.py\n')
        out.write(' */\n\n')
        out.write('#include "player_registry.h"\n\n')

        # Emit each player as a static uint8_t array
        for name, cname, data in players:
            out.write(f'/* {name} — {len(data)} bytes */\n')
            emit_binary_array(out, f'player_{cname}_data', data)

        # Emit the registry table
        out.write('const UADEPlayer uade_players[] = {\n')
        for name, cname, data in players:
            out.write(f'    {{ "{name}", player_{cname}_data, sizeof(player_{cname}_data) }},\n')
        out.write('};\n\n')

        out.write(f'const int uade_player_count = {len(players)};\n')

    print(f"Written: {OUT_C}")
    print(f"Total embedded player data: {sum(len(d) for _, _, d in players):,} bytes")

def generate_basedir_data():
    files = []
    for src_rel, memfs_name in BASEDIR_FILES:
        src_path = os.path.join(UADE_SRC, src_rel)
        if not os.path.isfile(src_path):
            print(f"WARNING: Basedir file not found: {src_path}", file=sys.stderr)
            continue
        with open(src_path, 'rb') as f:
            data = f.read()
        cname = sanitize_name(memfs_name)
        files.append((memfs_name, cname, data))
        print(f"  Embedded basedir file: {memfs_name} ({len(data):,} bytes)")

    # Walk ENV/ directory tree and embed all config files
    # These get mounted at /uade/ENV/... in the virtual filesystem
    if os.path.isdir(ENV_DIR):
        for dirpath, dirnames, filenames in os.walk(ENV_DIR):
            for fname in sorted(filenames):
                src_path = os.path.join(dirpath, fname)
                # Path relative to PLAYERS_DIR parent (i.e. relative to /uade/)
                rel_path = os.path.relpath(src_path, os.path.join(PLAYERS_DIR, '..'))
                # rel_path is like "players/ENV/EaglePlayer/EP-Mugician_II.cfg"
                # We want memfs_name to be "ENV/EaglePlayer/EP-Mugician_II.cfg"
                memfs_name = os.path.relpath(src_path, PLAYERS_DIR)
                cname = sanitize_name(memfs_name)
                with open(src_path, 'rb') as f:
                    data = f.read()
                files.append((memfs_name, cname, data))
                print(f"  Embedded ENV file: {memfs_name} ({len(data):,} bytes)")
    else:
        print(f"WARNING: ENV directory not found: {ENV_DIR}", file=sys.stderr)

    with open(OUT_BASEDIR_C, 'w') as out:
        out.write('/*\n')
        out.write(' * basedir_data.c — Auto-generated UADE basedir files\n')
        out.write(' *\n')
        out.write(f' * {len(files)} basedir files embedded from uade-3.05/\n')
        out.write(' *\n')
        out.write(' * DO NOT EDIT MANUALLY — regenerate with: python3 generate_registry.py\n')
        out.write(' */\n\n')
        out.write('#include "basedir_data.h"\n\n')

        # Emit each file as a static uint8_t array
        for memfs_name, cname, data in files:
            out.write(f'/* {memfs_name} — {len(data)} bytes */\n')
            emit_binary_array(out, f'basedir_{cname}_data', data)

        # Emit the registry table
        out.write('const UADEBasedirFile uade_basedir_files[] = {\n')
        for memfs_name, cname, data in files:
            out.write(f'    {{ "{memfs_name}", basedir_{cname}_data, sizeof(basedir_{cname}_data) }},\n')
        out.write('};\n\n')

        out.write(f'const int uade_basedir_file_count = {len(files)};\n')

    print(f"Written: {OUT_BASEDIR_C}")
    print(f"Total embedded basedir data: {sum(len(d) for _, _, d in files):,} bytes")

if __name__ == '__main__':
    generate_player_registry()
    print()
    print("Generating basedir data...")
    generate_basedir_data()

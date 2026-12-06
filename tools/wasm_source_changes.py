#!/usr/bin/env python3
"""List the files that changed between two commits, minus moves that cannot change a built artifact.

The wasm staleness checks (mame-wasm-staleness.py, .github/workflows/tad-compiler.yml) ask
"did a source change without its committed wasm being rebuilt?". A plain `git diff --name-only`
answers that wrongly for a directory move: every moved file looks changed. Two kinds of move
are left out here, because neither can change the compiled bytes:
  - a pure rename (git similarity 100%);
  - a rename whose only edited lines name the artifact's destination directory (<dest>),
    e.g. a CMake OUTPUT_DIRECTORY or a `cp ... public/tad/` deepened by the move.
Also left out: an edit whose only change is an emcc INCOMING_MODULE_JS_API flag. That list
names the Module keys the JS glue reads; it is not passed to the wasm link, so the .wasm
cannot change (0be0537cb9 / 4c149b7b93 touched every MODULARIZE build script this way).
Every other edit, addition and deletion is still listed.

Usage: wasm_source_changes.py <base-ref> <head-ref> <dest-dir>   (one path per line)
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _git(*args):
    return subprocess.run(['git', *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout


def only_dest_lines_differ(base, old, head, new, dest):
    """True when every added/removed line of old -> new mentions the destination directory."""
    diff = _git('diff', '-U0', f'{base}:{old}', f'{head}:{new}')
    edits = [line for line in diff.splitlines()
             if line[:1] in '+-' and not line.startswith(('+++', '---'))]
    return all(dest in line for line in edits)


# One INCOMING_MODULE_JS_API=[...] flag as CMake ("SHELL:-s ...") or a shell script (-s '...') spells it.
GLUE_ONLY_FLAG = re.compile(r"""\s*["']?(?:SHELL:)?-s\s*["']?INCOMING_MODULE_JS_API=\[[^\]]*\]["']?""")


def only_glue_flag_differs(base, head, path):
    """True when removing the INCOMING_MODULE_JS_API flag makes old and new edited lines identical."""
    diff = _git('diff', '-U0', base, head, '--', path)
    edits = [line for line in diff.splitlines()
             if line[:1] in '+-' and not line.startswith(('+++', '---'))]
    if not any('INCOMING_MODULE_JS_API' in line for line in edits):
        return False
    removed = sorted(GLUE_ONLY_FLAG.sub('', l[1:]) for l in edits if l[0] == '-')
    added = sorted(GLUE_ONLY_FLAG.sub('', l[1:]) for l in edits if l[0] == '+')
    return removed == added


def changed_files(base, head, dest):
    fields = _git('diff', '-M', '--name-status', '-z', base, head).split('\0')
    changed = set()
    i = 0
    while i < len(fields) and fields[i]:
        status = fields[i]
        if status[0] in 'RC':
            old, new = fields[i + 1], fields[i + 2]
            i += 3
            if status == 'R100' or (status[0] == 'R' and only_dest_lines_differ(base, old, head, new, dest)):
                continue
            changed.add(new)
        else:
            path = fields[i + 1]
            i += 2
            if status == 'M' and only_glue_flag_differs(base, head, path):
                continue
            changed.add(path)
    return changed


if __name__ == '__main__':
    if len(sys.argv) != 4:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    print('\n'.join(sorted(changed_files(*sys.argv[1:]))))

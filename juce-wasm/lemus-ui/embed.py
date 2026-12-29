#!/usr/bin/env python3
"""Writes the files a panel has built in as C arrays, named as JUCE's BinaryData names them.

usage: embed.py <namespace> <output folder> <file> ...
"""
import os
import re
import sys

namespace, out, files = sys.argv[1], sys.argv[2], sys.argv[3:]
header = ['#pragma once', '', f'namespace {namespace} {{']
source = [f'#include "{namespace}.h"', '']
for path in files:
    # As JUCE's own tool: '.' and blanks become '_', anything else that cannot stand in a name goes.
    name = re.sub(r'[^A-Za-z0-9_]', '', re.sub(r'[. ]', '_', os.path.basename(path)))
    with open(path, 'rb') as f:
        data = f.read()
    header += [f'extern const char* {name};', f'constexpr int {name}Size = {len(data)};']
    source += [f'static const unsigned char {name}_data[] = {{{",".join(map(str, data + bytes(1)))}}};',
               f'const char* {namespace}::{name} = (const char*) {name}_data;', '']
header += ['}', '']
os.makedirs(out, exist_ok=True)
for ext, lines in (('.h', header), ('.cpp', source)):
    with open(os.path.join(out, namespace + ext), 'w') as f:
        f.write('\n'.join(lines))

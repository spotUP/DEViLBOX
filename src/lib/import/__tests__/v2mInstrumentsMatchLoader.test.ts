/**
 * The instruments of an opened .v2m are the sounds its player plays.
 *
 * LOADER is what the shipped loader (third-party/v2redux/src/v2load.cpp) hands to the synth: the start of a SHA-256 over
 * the output of tools/v2m-canonical-patches.cpp. Before the fix every patch was read in the newest layout, so a file of an
 * older V2 gave wrong values after its first missing parameter, and the values reached the V2 synth under names it does not read.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseV2M, upgradeGlobals } from '../V2MParser';
import { importV2M } from '../V2MToPattern';
import { v2ConfigToBytes, v2ConfigToInstrument } from '../../../types/v2Instrument';

const LOADER: Array<[string, number, string]> = [
  ['public/data/songs/v2/gamma projection.v2m', 5, '68dc616e6eb96624'],
  ['src/engine/v2/v2m/pzero_new.v2m', 6, '8132e7f8328514c4'],
  ['src/engine/v2/v2m/v2_zeitmaschine_new.v2m', 6, '218ef8d4a553ba7b'],
  // The other format versions; these songs are not in the repository, so they run where the files are
  ['third-party/v2redux/corpus/embedded/12dolls.v2m', 5, '9949a60087cd40de'],
  ['third-party/v2redux/corpus/embedded/brullwurfel.v2m', 5, 'd8020cd578cd8da8'],
  ['third-party/v2redux/corpus/embedded/candytron.v2m', 5, 'b0513303ee1e6d7a'],
  ['third-party/v2redux/corpus/embedded/farbomat.v2m', 3, '00b1e657d46268fc'],
  ['third-party/v2redux/corpus/embedded/flybye.v2m', 1, 'fd0e9d5493756a6e'],
  ['third-party/v2redux/corpus/embedded/fr014.v2m', 3, 'b3a1430299bb039e'],
  ['third-party/v2redux/corpus/embedded/fr019.v2m', 4, '36f172d62a49a326'],
  ['third-party/v2redux/corpus/embedded/fr022_final.v2m', 5, 'e60ee0944ea46ad4'],
  ['third-party/v2redux/corpus/embedded/fr022_party.v2m', 3, '5417c334737e0dde'],
  ['third-party/v2redux/corpus/embedded/fr024.v2m', 5, '3d299828d534c5a9'],
  ['third-party/v2redux/corpus/embedded/fr027.v2m', 5, '8d5cd0914913af18'],
  ['third-party/v2redux/corpus/embedded/fr029.v2m', 5, '952caa0fea738cd0'],
  ['third-party/v2redux/corpus/embedded/fr08.v2m', 0, 'aa44de0230559201'],
  ['third-party/v2redux/corpus/embedded/kkrieger.v2m', 5, '6d1d693f34d0c90c'],
];

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

describe('.v2m instruments', () => {
  it.each(LOADER.filter(([path]) => existsSync(path)))('%s sounds as the V2 loader reads it', (path, version, digest) => {
    const file = new Uint8Array(readFileSync(path)).buffer;
    const v2m = parseV2M(file);
    expect(v2m.version).toBe(version);
    // The bytes the V2 synth sends for each imported instrument, not the parser's own
    const patches = importV2M(file).instruments.map((i) => `patch ${hex(v2ConfigToBytes(v2ConfigToInstrument(i.v2!)))}\n`);
    const text = `version ${v2m.version}\nglobals ${hex(upgradeGlobals(v2m.globals, v2m.version))}\n${patches.join('')}`;
    expect(createHash('sha256').update(text).digest('hex').slice(0, 16)).toBe(digest);
  });
});

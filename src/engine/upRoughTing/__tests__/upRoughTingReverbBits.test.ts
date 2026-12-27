/** The filters and the Delay were made cheaper for the 68060 without a change to the sound: their numbers are the hashes of what the slower
 *  source (ur_voice.c of 0a56ec5c3a, for the Delay of c5c110d3fb) gave for the same input, so one other bit in one sample fails here.
 *  The Reverb was changed on purpose on 27 December 2026 (owner's choice by ear): its tone filters work on the one sound before the tank,
 *  at the rate of the tank. Its numbers are the hashes of that source and only guard against a change nobody meant.
 *  All three were changed on purpose again the same day (row 060-ONE-PRODUCT-BUILD, owner's choice by ear): one multiply for a product where
 *  the sound is bounded (mulq), the rumble filters of Delay and Reverb by a shift at the kit's setting, the open low pass of the Delay left
 *  out, both handed over without a click. The numbers are the hashes of that source. The overflow check of this build is what bounds mulq: keep it. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CORE = resolve(__dirname, '../../../../up-rough-ting/core');
let dir = '';
let program = '';

const SOURCE = String.raw`
#include <stdio.h>
#include <stdlib.h>
#include "ur_voice.h"
enum { MOST = 700 };
static ur_voice v;
static unsigned seed = 1, hash;
static int any(int below) { seed = seed * 1664525u + 1013904223u; return (int)((seed >> 8) % (unsigned)below); }

/* noise, loud and soft and at times nothing, in blocks of any length, while the controls stand still, jump and glide */
static unsigned chain(int rate, int rows, const int *effects, int params) {
  static short in[2][MOST], out[2][MOST];
  const int bytes = UR_VOICE_MEMORY(rate, rows);
  void *memory = malloc((size_t)bytes);
  int block, i, c;
  seed = 1; hash = 2166136261u;
  ur_voice_init(&v, memory, bytes, rate);
  if (!ur_voice_chain(&v, rows, effects, 0)) return 0;
  for (block = 0; block < 400; block++) {
    const int n = 1 + any(MOST), level = block % 40 < 25 ? 1 + any(32767) : 0;
    if (block % 7 == 0) {
      const int row = any(rows), param = any(params);
      const ur_voice_param *p = ur_voice_effects[effects[row]].params + param;
      if (p->key) ur_voice_set(&v, row, param, any(3) ? p->low + any(p->high - p->low + 1) : any(2) ? p->low : p->high);
    }
    for (i = 0; i < n; i++) for (c = 0; c < 2; c++) in[c][i] = level ? (short)(any(2 * level + 1) - level) : 0;
    ur_voice_render(&v, in[0], in[1], out[0], out[1], n);
    for (i = 0; i < n; i++) for (c = 0; c < 2; c++) hash = (hash ^ (unsigned short)out[c][i]) * 16777619u;
  }
  free(memory);
  return hash;
}
int main(void) {
  static const int rates[6] = {8000, 22050, 28604, 44100, 48000, 96000};
  static const int reverb[2] = {UR_E_REVERB, UR_E_LOWPASS}, filters[2] = {UR_E_LOWPASS, UR_E_HIGHPASS}, delay[1] = {UR_E_DELAY};
  int i;
  for (i = 0; i < 6; i++) printf("%d %08x %08x %08x\n", rates[i], chain(rates[i], 2, reverb, 5), chain(rates[i], 2, filters, 5), chain(rates[i], 1, delay, UR_VALUES));
  return 0;
}
`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ting-reverb-'));
  program = join(dir, 'bits');
  writeFileSync(`${program}.c`, SOURCE);
  execFileSync('cc', ['-std=c99', '-O2', '-Wall', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', CORE, '-o', program, join(CORE, 'ur_voice.c'), `${program}.c`], { stdio: 'pipe' });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('Reverb, filters and Delay of Up Rough Ting', () => {
  it('give the bits on record', () => {
    expect(execFileSync(program, { encoding: 'utf8' }).trim().split('\n')).toEqual([
      '8000 907dce43 7be3b5f4 29a37d2d',
      '22050 29f46bea 22597151 b31df11b',
      '28604 9ca282e5 db1d5b7e ed2f6f48',
      '44100 0cfd9932 2dfe0276 31e1ddec',
      '48000 cc40ecfb 71706675 850c0fc9',
      '96000 231a0f76 fc49ccb4 d5935e32',
    ]);
  });
});

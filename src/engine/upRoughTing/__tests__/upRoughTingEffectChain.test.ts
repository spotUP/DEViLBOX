/** Many main effects at once: the order, the memory of each, and that they come and go without a click. Measured in C, as
 *  upRoughTingEffects: the program prints `what|measured|lowest|highest`. And which effects a stored song plays. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { tingEffectOn, tingValue, withOnlyTingEffect, withTingEffect, withTingValue } from '../upRoughTingKit';
import { UP_ROUGH_TING_PARAMS, type UpRoughTingConfig } from '../upRoughTingParams';
import { upRoughTingValues } from '../UpRoughTingSynth';

const CORE = resolve(__dirname, '../../../../up-rough-ting/core');
let dir = '';
let program = '';

const SOURCE = String.raw`
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "ur_fx.c" /* and not only its header: chain() is one of its own */
#include "ur_params.h"
#define PI 3.14159265358979
#define BLOCK 572
#define ALL 127
#define BIT(kind) (1 << ((kind) - 1))
enum { MOST = 96000 * 3 + BLOCK };
static const char *names[8] = {"off", "delay", "reverb", "distortion", "chorus", "filter", "compressor", "phaser"};
static const int first[8] = {0, UR_MASTER_DELAY_TIME, UR_MASTER_REVERB_SIZE, UR_MASTER_DISTORTION_DRIVE, UR_MASTER_CHORUS_RATE,
  UR_MASTER_FILTER_CUTOFF, UR_MASTER_COMPRESSOR_DRIVE, UR_MASTER_PHASER_RATE};
static int rate, master[UR_MASTER_COUNT], lives;
static ur_fx fx, one;
static void *memory, *memory_one;
static short in[MOST], out[2][MOST], kept[2][MOST];

static void say(const char *what, double is, double low, double high) { printf("%s at %d|%.4f|%.4f|%.4f\n", what, rate, is, low, high); }
static void turn(int on) { master[UR_MASTER_EFFECTS] = on; ur_fx_set(&fx, master); }
static void start(int on) {
  int i;
  short l[BLOCK], r[BLOCK];
  memset(memory, 0x55, UR_FX_MEMORY(rate));
  ur_fx_init(&fx, memory, rate);
  for (i = UR_MASTER_DELAY_TIME; i <= UR_MASTER_PHASER_FEEDBACK; i++) master[i] = 128;
  master[UR_MASTER_TEMPO] = 12000;
  turn(on);
  ur_fx_render(&fx, l, r, BLOCK, 0); /* silence before the sound */
}
/* from 'at' on, n samples of in on both sides; what the effects leave alone stays in */
static void play(int at, int n) {
  int i;
  while (n > 0) {
    const int part = n < BLOCK ? n : BLOCK;
    for (i = 0; i < part; i++) out[0][at + i] = out[1][at + i] = in[at + i];
    lives = ur_fx_render(&fx, out[0] + at, out[1] + at, part, 1);
    at += part; n -= part;
  }
}
static double step_in(int from, int to) { int i, c, most = 0; for (c = 0; c < 2; c++) for (i = from + 1; i < to; i++) { const int d = abs(out[c][i] - out[c][i - 1]); if (d > most) most = d; } return most; }
/* the most that is left of the sound without its lows (four high passes at 1 kHz): a click is broad, a tone of 110 Hz that swells is not */
static double broad(int from, int to) {
  const double a = 1 / (1 + 2 * PI * 1000 / rate);
  double most = 0;
  int i, c, s;
  for (c = 0; c < 2; c++) {
    double was[4] = {0}, y[4] = {0};
    for (i = 0; i < to; i++) {
      double x = out[c][i];
      for (s = 0; s < 4; s++) { y[s] = a * (y[s] + x - was[s]); was[s] = x; x = y[s]; }
      if (i >= from && fabs(x) > most) most = fabs(x);
    }
  }
  return most;
}
static void tone(double hz, double level) { int i; for (i = 0; i < MOST; i++) in[i] = (short)lrint(8191 * level * sin(2 * PI * hz * i / rate)); }
static void hits(void) { int i; for (i = 0; i < MOST; i++) { const double t = (double)(i % (rate / 2)) / rate; in[i] = (short)lrint(4000 * exp(-12 * t) * (sin(2 * PI * 110 * t) + .5 * sin(2 * PI * 1370 * t))); } }

int main(int argc, char **argv) {
  char what[80];
  int kind, i, k, n;
  if (argc < 2) return 2;
  rate = atoi(argv[1]);
  memory = malloc(UR_FX_MEMORY(rate));
  memory_one = malloc(UR_FX_MEMORY(rate));

  /* every line has its memory */
  start(ALL);
  for (n = i = 0; i < 4; i++) for (k = 0; k < fx.host[i].rows; k++) n += fx.host[i].row[k].dead;
  say("rows without memory", n, 0, 0);

  /* All seven are the seven one after the other, in the order of the contract. At the rate of the effects, behind the way down
   * and before the way up: seven times through those would be another sound. */
  {
    static const int order[7] = {UR_FX_DISTORTION, UR_FX_COMPRESSOR, UR_FX_FILTER, UR_FX_PHASER, UR_FX_CHORUS, UR_FX_DELAY, UR_FX_REVERB};
    const int blocks = rate / UR_VOICE_BLOCK;
    double apart = 0, all = 0;
    hits();
    for (i = 0; i < blocks * UR_VOICE_BLOCK; i++) out[0][i] = out[1][i] = kept[0][i] = kept[1][i] = (short)(2 * in[2 * i]);
    for (i = 0; i < blocks; i++) { short *side[2] = {out[0] + i * UR_VOICE_BLOCK, out[1] + i * UR_VOICE_BLOCK}; chain(&fx, side, UR_VOICE_BLOCK); }
    for (k = 0; k < 7; k++) {
      short none[2][BLOCK];
      memset(memory_one, 0x55, UR_FX_MEMORY(rate));
      ur_fx_init(&one, memory_one, rate);
      master[UR_MASTER_EFFECTS] = BIT(order[k]); ur_fx_set(&one, master);
      ur_fx_render(&one, none[0], none[1], BLOCK, 0);
      for (i = 0; i < blocks; i++) { short *side[2] = {kept[0] + i * UR_VOICE_BLOCK, kept[1] + i * UR_VOICE_BLOCK}; chain(&one, side, UR_VOICE_BLOCK); }
    }
    for (i = 0; i < blocks * UR_VOICE_BLOCK; i++) { const double d = kept[0][i] - out[0][i]; apart += d * d; all += (double)out[0][i] * out[0][i]; }
    say("all seven against one after the other, dB apart", 10 * log10((apart + 1) / (all + 1)), -200, -30);
  }

  /* a delay and a reverb ring on while the others come and go: afterwards every sample is as if nobody had touched them */
  hits(); memset(in + rate, 0, sizeof in - rate * sizeof *in);
  start(BIT(UR_FX_DELAY) | BIT(UR_FX_REVERB)); play(0, 3 * rate); memcpy(kept, out, sizeof kept);
  start(BIT(UR_FX_DELAY) | BIT(UR_FX_REVERB)); play(0, 5 * rate / 4);
  turn(ALL); play(5 * rate / 4, rate / 4); turn(BIT(UR_FX_DELAY) | BIT(UR_FX_REVERB)); play(3 * rate / 2, 3 * rate / 2);
  for (n = 0, i = 3 * rate / 2; i < 3 * rate; i++) if (abs(out[0][i] - kept[0][i]) > n) n = abs(out[0][i] - kept[0][i]);
  say("tails, the others came and went, steps of 8192 apart", n, 0, 1);
  for (n = 0, i = 3 * rate / 2; i < 3 * rate; i++) if (abs(kept[0][i]) > n) n = abs(kept[0][i]);
  say("tails, steps of 8192", n, 100, 8192);

  /* each one on and off again under a tone, alone and among the others, and all off: no step that the sounds do not have */
  for (kind = 1; kind < 8; kind++) for (k = 0; k < 2; k++) {
    const int rest = k ? BIT(kind == UR_FX_FILTER ? UR_FX_PHASER : UR_FX_FILTER) : 0;
    double own, jump;
    tone(110, .3);
    start(rest | BIT(kind)); play(0, 2 * rate); own = step_in(rate, 2 * rate);
    if (k) { start(rest); play(0, rate); own = fmax(own, step_in(rate / 2, rate)); } else own = fmax(own, 8191 * .3 * 2 * PI * 110 / rate);
    start(rest); play(0, rate / 4 + 11); turn(rest | BIT(kind)); play(rate / 4 + 11, 5 * rate / 4 + 7); turn(rest); play(3 * rate / 2 + 18, rate);
    jump = step_in(1, 5 * rate / 2);
    snprintf(what, sizeof what, "%s on and off%s, the biggest step against their own", names[kind], k ? " among others" : ""); say(what, jump / (own + 16), 0, 1.6);
    if (!k) {
      snprintf(what, sizeof what, "%s off again: runs, lives", names[kind]); say(what, lives + fx.live, 0, 0);
      snprintf(what, sizeof what, "%s off again: touches the sound", names[kind]); say(what, memcmp(out[0] + 2 * rate, in + 2 * rate, rate / 2), 0, 0);
    }
  }

  /* a knob that is turned from end to end in half a second, or thrown over: no step that the sound does not have at one of its places.
   * The Colour of the reverb works on what goes into the tank, so the tail of the old colour rings on under the new one and a
   * held tone swells to twice its level, as the tail also does when a note stops. That is no click, so there only what is broad counts. */
  for (kind = 1; kind < 8; kind++) for (k = 0; k < 2; k++) {
    double own = 0;
    const int id = first[kind] + k, swells = kind == UR_FX_REVERB && k == 1, spare = swells ? 2 : 16;
    double (*const jump)(int, int) = swells ? broad : step_in;
    if (id == UR_MASTER_DELAY_TIME) continue; /* another time is another place in the line: led over by the voice section */
    tone(110, .3);
    for (i = 0; i < 9; i++) { start(BIT(kind)); master[id] = i * 255 / 8; ur_fx_set(&fx, master); play(0, 2 * rate); own = fmax(own, jump(rate / 2, 2 * rate)); }
    start(BIT(kind)); play(0, rate);
    for (i = 0; i < 256; i++) { master[id] = i; ur_fx_set(&fx, master); play(rate + i * (rate / 512), rate / 512); }
    snprintf(what, sizeof what, "%s, knob %d turned, the biggest step against its own", names[kind], k + 1); say(what, jump(rate / 2, rate + 256 * (rate / 512)) / (own + spare), 0, 1.6);
    start(BIT(kind)); master[id] = 0; ur_fx_set(&fx, master); play(0, rate); master[id] = 255; ur_fx_set(&fx, master); play(rate, rate / 2); master[id] = 0; ur_fx_set(&fx, master); play(3 * rate / 2, rate / 2);
    snprintf(what, sizeof what, "%s, knob %d thrown over, the biggest step against its own", names[kind], k + 1); say(what, jump(rate / 2, 2 * rate) / (own + spare), 0, 1.6);
  }
  printf("end|0|0|0\n");
  return 0;
}
`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ur-chain-'));
  program = join(dir, 'chain');
  writeFileSync(`${program}.c`, SOURCE);
  execFileSync('cc', ['-std=c99', '-O2', '-Wall', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', CORE, '-o', program, join(CORE, 'ur_voice.c'), `${program}.c`, '-lm'], { stdio: 'pipe' });
}, 120_000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe('Up Rough Ting main effects, many at once', () => {
  it.each([28604, 16000, 44100, 48000, 96000])('run in a row, keep their tails and do not click at %i Hz', (rate) => {
    const lines = execFileSync(program, [String(rate)], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(55);
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});

describe('Up Rough Ting main effects of a stored song', () => {
  /** What the core gets for `effects` of the master, block 2: the numbers start again in each block. */
  const played = (config: UpRoughTingConfig): number | undefined => {
    const id = UP_ROUGH_TING_PARAMS.master.findIndex((p) => p.key === 'effects');
    return upRoughTingValues(config).filter((v) => v[0] === 2 && v[2] === id).at(-1)?.[3];
  };
  const on = (config: UpRoughTingConfig): number[] => [1, 2, 3, 4, 5, 6, 7].filter((kind) => tingEffectOn(config, kind));

  it.each([1, 2, 3, 4, 5, 6, 7])('an old song that only names effect %i plays that one', (kind) => {
    const old: UpRoughTingConfig = { master: { 0: { effect: kind } } };
    expect(on(old)).toEqual([kind]);
    expect(played(old)).toBe(1 << (kind - 1));
  });
  it('a song without either plays none', () => {
    expect(on({})).toEqual([]);
    expect(played({})).toBe(0);
    expect(played({ master: { 0: { effect: 0 } } })).toBe(0);
  });
  it('switching one keeps the others, also those of an old song', () => {
    const three = withTingEffect(withTingEffect({ master: { 0: { effect: 4 } } }, 1, true), 7, true);
    expect(on(three)).toEqual([1, 4, 7]);
    expect(on(withTingEffect(three, 4, false))).toEqual([1, 7]);
    expect(on(withTingEffect({ master: { 0: { effect: 4 } } }, 4, false))).toEqual([]);
    expect(withTingEffect(three, 0, true)).toBe(three);
  });
  it('the choice on the box view sets exactly one, or none', () => {
    const many = withTingValue({}, 'master', 0, 'effects', 127);
    expect(on(withOnlyTingEffect(many, 3))).toEqual([3]);
    expect(tingValue(withOnlyTingEffect(many, 3), 'master', 0, 'effect')).toBe(3);
    expect(on(withOnlyTingEffect(many, 0))).toEqual([]);
  });
});

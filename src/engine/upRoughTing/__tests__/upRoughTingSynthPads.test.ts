/** Pads whose Source is Synth, on the real 68k core. The C program below prints `what|measured|lowest|highest`; the address and
 *  overflow checks of the compiler stop it at the first number that wraps. Needs vasmm68k_mot, as upRoughTingLayerOut. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { HYBRID_PARAMS } from '../../amigahybrid/amigaHybridParams';

const ROOT = resolve(__dirname, '../../../..');
const CORE = join(ROOT, 'up-rough-ting/core'), HYBRID = join(ROOT, 'amiga-hybrid/core');
const MUSASHI = join(ROOT, 'third-party/musashi'), HOST = join(ROOT, 'musashi-host/src'), PAULA = join(ROOT, 'tools/asm68k-to-c/runtime');
const VASM = '/opt/homebrew/bin/vasmm68k_mot';
let dir = '';

/** Sample pads as they were before there were synth pads: the output, and the bus into the effect, by block size. */
const SAMPLES_BEFORE: Record<number, string[]> = { 32: ['d4444af3', 'c5518149'], 572: ['20542a98', '7235d853'] };

const SOURCE = String.raw`
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "amiga_host.h"
#include "m68kcpu.h"
#include "hy_core_bin.h"
#include "ur_kit.h"
#define RATE 28604
#define TOP (AH_RAM_SIZE - 16)
#define SECONDS 6
enum { MOST = SECONDS * RATE };
typedef short sound[2][MOST + 600];
static ur_kit kit;
static int block, at;
static sound out, sent, kept, ten[10];
static unsigned hash;
static struct { int offset, low, high, bit; } control[50]; /* HYBRID_PARAMS, from the command line */
static char what[120];

static void say(const char *w, double is, double low, double high) { printf("%s, block %d|%.4f|%.4f|%.4f\n", w, block, is, low, high); }
static ur_u32 call68k(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]) {
  int i;
  (void)host;
  for (i = 0; i < 5; i++) m68k_set_reg((m68k_register_t)(M68K_REG_A0 + i), a[i]);
  for (i = 0; i < 3; i++) m68k_set_reg((m68k_register_t)(M68K_REG_D0 + i), d[i]);
  ah_wr32(TOP - 4, 0x400);
  m68k_set_reg(M68K_REG_SP, TOP - 4);
  m68ki_cpu.stopped = 0;
  m68k_set_reg(M68K_REG_PC, 0x1000 + (unsigned)entry);
  for (i = 0; i < 100000; i++) { m68k_execute(4000); if (m68ki_cpu.stopped) return m68k_get_reg(NULL, M68K_REG_D0); }
  puts("the core hangs|1|0|0");
  exit(0);
}
static void pad(int p, int id, int value) { ur_set(&kit, UR_BLOCK_PAD, p, id, value); }
static void synth(int preset, int id, int value) { ur_set(&kit, UR_BLOCK_SYNTH, preset - 1, id, value); }
static void start(void) {
  ah_reset(48000);
  memset(ah_ram, 0x55, AH_RAM_SIZE);
  memcpy(ah_ram + 0x1000, g_hy_core, sizeof g_hy_core);
  ah_wr16(0x400, 0x4E72);
  ah_wr16(0x402, 0x2700);
  if (!ur_init(&kit, ah_ram, 0x40000, TOP - 0x1000, block, call68k, 0)) puts("starts|0|1|1");
  at = 0; hash = 2166136261u;
}
/* pad 0 as a synth */
static void with(int preset, int mode) { start(); pad(0, UR_PAD_SOURCE, 1); pad(0, UR_PAD_SYNTH_PRESET, preset); pad(0, UR_PAD_PLAY_MODE, mode); }
static void read(sound to, ur_u32 o) {
  const signed char *s = (const signed char *)ah_ram + o;
  const int line = (block + 15) & ~15;
  int i;
  for (i = 0; i < kit.made; i++) {
    to[0][at + i] = (short)(s[i] * 64 + s[3 * line + i]);
    to[1][at + i] = (short)(s[line + i] * 64 + s[2 * line + i]);
  }
}
static void until(double seconds) {
  const int end = (int)(seconds * RATE);
  while (at < end) {
    const ur_u32 o = ur_render(&kit);
    int i, c;
    read(out, o); read(sent, kit.send_out);
    for (i = 0; i < kit.made; i++) for (c = 0; c < 2; c++) hash = (hash ^ (unsigned short)(kit.fx.live ? sent : out)[c][at + i]) * 16777619u;
    at += kit.made;
  }
}
static double rms(const short *x, double from, double to) { double s = 0; int i, a = (int)(from * RATE), b = (int)(to * RATE); for (i = a; i < b; i++) s += (double)x[i] * x[i]; return sqrt(s / (b - a)); }
static double db(double a, double b) { return 20 * log10((a + 1e-3) / (b + 1e-3)); }
/* the difference of two sounds against the first, dB */
static double apart(sound a, sound b, double from, double to) {
  double s = 0, t = 0;
  int i, c;
  for (c = 0; c < 2; c++) for (i = (int)(from * RATE); i < (int)(to * RATE); i++) { s += pow(a[c][i] - b[c][i], 2); t += pow(a[c][i], 2); }
  return 10 * log10((s + 1e-3) / (t + 1e-3));
}
/* The pitch in Hz: the lag at which the sound is most like itself, within a third of the one looked for. */
static double pitch(double from, double near) {
  const short *x = out[0] + (int)(from * RATE);
  const int low = (int)(RATE / near / 1.33), high = (int)(RATE / near * 1.33) + 2, n = high * 4 > 6000 ? high * 4 : 6000;
  double like[3] = {0, 0, 0}, best = -1e30, before = -1e30, last = -1e30, at_best = low;
  int lag, i;
  for (lag = low; lag <= high + 1; lag++) {
    double s = 0, a = 1, b = 1;
    for (i = 0; i < n; i++) { s += (double)x[i] * x[i + lag]; a += (double)x[i] * x[i]; b += (double)x[i + lag] * x[i + lag]; }
    s /= sqrt(a * b);
    if (last > best && lag > low + 1) { best = last; like[0] = before; like[1] = last; like[2] = s; at_best = lag - 1; }
    before = last; last = s;
  }
  return RATE / (at_best + (like[0] - like[2]) / (2 * (like[0] - 2 * like[1] + like[2]) - 1e-12));
}
/* A knob of the preset to a value from 0 to 1 of its way */
static void turn(int preset, int id, double way) {
  const int which = ur_get(&kit, UR_BLOCK_SYNTH, preset - 1, UR_PATCH + id);
  if (which >= 50) synth(preset, UR_PATCH + UR_SYNTH_AGE + which - 50, (int)(way * 255));
  else if (which == 2) synth(preset, 2, (int)(way * 48) - 24); /* two octaves each way: far ones are out of hearing */
  else synth(preset, control[which].offset, (int)(control[which].low + way * (control[which].high - control[which].low)));
}
static void noise(int p, int frames, int rate) {
  static short pcm[40000];
  unsigned seed = 7 + (unsigned)p;
  int i;
  for (i = 0; i < frames; i++) { seed = seed * 1103515245u + 12345u; pcm[i] = (short)((int)(seed >> 16 & 0x7fff) - 16384 + (i % 97) * 60); }
  ur_load_sample(&kit, p + 1, pcm, (ur_u32)frames, 1, rate);
  pad(p, UR_PAD_SOUND, p + 1);
}

int main(int argc, char **argv) {
  static const char *ways[4] = {"echo", "tape", "fade", "cut"};
  int n, i, m, way;
  double was;
  block = atoi(argv[1]);
  for (i = 0; i < 50 && i + 2 < argc; i++) sscanf(argv[i + 2], "%d:%d:%d:%d", &control[i].offset, &control[i].low, &control[i].high, &control[i].bit);

  /* sample pads: every play mode, pitch, pan, release, a mute group, a loop in time and one switched off; then with a send */
  for (way = 0; way < 2; way++) {
    start();
    if (way) { ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_EFFECTS, 1 << (UR_FX_COMPRESSOR - 1)); ur_set(&kit, UR_BLOCK_GROUP, 0, UR_GROUP_EFFECT_SEND, 150); }
    for (i = 0; i < 8; i++) { noise(i, 9000 + 2500 * i, 22050 + 1000 * i); pad(i, UR_PAD_PLAY_MODE, i & 3); pad(i, UR_PAD_PAN, i * 2 - 7); pad(i, UR_PAD_PITCH, i * 130 - 400); pad(i, UR_PAD_RELEASE, 255 - 20 * i); }
    pad(1, UR_PAD_MUTE_GROUP, 1); pad(4, UR_PAD_MUTE_GROUP, 1); pad(7, UR_PAD_TIME_MODE, UR_TIME_TEMPO);
    ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_LAYER_OUT, UR_OUT_FADE);
    for (i = 0; i < 8; i++) { ur_note_on(&kit, i, 60 + 8 * i); until(.1 * (i + 1)); }
    for (i = 0; i < 8; i++) { ur_note_off(&kit, i); until(1 + .1 * i); pad(i, UR_PAD_PAN, 3); }
    ur_note_on(&kit, 7, 100); ur_key_on(&kit, 1, 67, 90); ur_set(&kit, UR_BLOCK_GROUP, 0, UR_GROUP_PITCH, 200); until(4);
    printf("samples|%08x\n", hash);
  }

  for (n = 1; n <= 10; n++) {
    static const double hold = 1;
    with(n, UR_PLAY_ONESHOT); ur_note_on(&kit, 0, 127); until(.5); m = ur_sounding(&kit, 0);
    was = rms(out[0], 0, .5);
    sprintf(what, "sound %d: level, dB under full scale", n); say(what, db(was, 8192), -26, -3);
    sprintf(what, "sound %d: the lamp", n); say(what, m, 1, 1);
    until(hold); ur_note_off(&kit, 0); until(SECONDS);
    memcpy(ten[n - 1], out, sizeof out);
    sprintf(what, "sound %d: silent when the key is up", n); say(what, rms(out[0], 5, SECONDS), 0, 0);
    sprintf(what, "sound %d: the voice is free", n); say(what, ur_sounding(&kit, 0), 0, 0);
    for (i = 0; i < n - 1; i++) { sprintf(what, "sounds %d and %d: the difference, dB", i + 1, n); say(what, apart(ten[i], out, 0, hold), -6, 99); }

    /* the knobs: from the start, and while the note is held */
    for (i = UR_SYNTH_KNOB_X; i <= UR_SYNTH_KNOB_Y; i++) for (way = 0; way < 2; way++) {
      with(n, UR_PLAY_ONESHOT); turn(n, i, way); ur_note_on(&kit, 0, 127); until(hold);
      sprintf(what, "sound %d: knob %c at its %s, the difference, dB", n, i == UR_SYNTH_KNOB_X ? 'X' : 'Y', way ? "end" : "start");
      say(what, apart(ten[n - 1], out, 0, hold), -20, 99);
    }
    for (i = UR_SYNTH_KNOB_X; i <= UR_SYNTH_KNOB_Y; i++) {
      with(n, UR_PLAY_ONESHOT); ur_note_on(&kit, 0, 127); until(.1); turn(n, i, .9); until(hold);
      sprintf(what, "sound %d: knob %c under a held note, dB", n, i == UR_SYNTH_KNOB_X ? 'X' : 'Y'); say(what, apart(ten[n - 1], out, .1, hold), -20, 99);
      sprintf(what, "sound %d: before knob %c moves", n, i == UR_SYNTH_KNOB_X ? 'X' : 'Y'); say(what, apart(ten[n - 1], out, 0, .1), -200, -60);
    }

    /* the pitch of each, what moves it stilled: the root key and an octave up and down */
    for (i = -12; i <= 12; i += 12) {
      double hz;
      with(n, UR_PLAY_KEY);
      synth(n, 32, 0); synth(n, 34, 0); synth(n, 35, 0); synth(n, 37, 1); synth(n, 40, 0); synth(n, 10, 255); synth(n, UR_PATCH + UR_SYNTH_AGE, 0); synth(n, 12, 0);
      hz = 261.626 * pow(2, (i + ur_get(&kit, UR_BLOCK_SYNTH, n - 1, 2)) / 12.);
      ur_key_on(&kit, 0, 60 + i, 127); until(1.2);
      sprintf(what, "sound %d: key %d against %.2f Hz, cents", n, 60 + i, hz); say(what, 1200 * log2(pitch(.3, hz) / hz), -5, 5);
    }

    /* The send at full is the same sound in the other bus, both sides, and nothing is left in the first. */
    with(n, UR_PLAY_ONESHOT); pad(0, UR_PAD_PAN, 3); ur_note_on(&kit, 0, 100); until(hold); memcpy(kept, out, sizeof out);
    with(n, UR_PLAY_ONESHOT); pad(0, UR_PAD_PAN, 3); ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_EFFECTS, 1 << (UR_FX_COMPRESSOR - 1));
    ur_set(&kit, UR_BLOCK_GROUP, 0, UR_GROUP_EFFECT_SEND, 255); ur_note_on(&kit, 0, 100); until(hold);
    sprintf(what, "sound %d: the send against the sound, dB", n); say(what, apart(kept, sent, 0, hold), -200, -40);
    with(n, UR_PLAY_ONESHOT); pad(0, UR_PAD_PAN, 3); ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_EFFECTS, 1 << (UR_FX_COMPRESSOR - 1));
    ur_set(&kit, UR_BLOCK_GROUP, 0, UR_GROUP_EFFECT_SEND, 128); ur_note_on(&kit, 0, 100); until(hold);
    sprintf(what, "sound %d: the send in the middle, dB", n); say(what, db(rms(sent[0], 0, hold), rms(kept[0], 0, hold)), -6.5, -5.5);
  }

  /* pitch of the plain saw by key, pad and group */
  for (i = 36; i <= 84; i += 8) { const double hz = 261.626 * pow(2, (i - 60) / 12.); with(11, UR_PLAY_KEY); ur_key_on(&kit, 0, i, 127); until(1.2); sprintf(what, "plain saw, key %d: cents off", i); say(what, 1200 * log2(pitch(.3, hz) / hz), -5, 5); }
  with(11, UR_PLAY_KEY); pad(0, UR_PAD_PITCH, 350); ur_note_on(&kit, 0, 127); until(1.2); say("pad pitch 3.5 semitones: cents", 1200 * log2(pitch(.3, 320) / 261.626), 345, 355);
  with(11, UR_PLAY_KEY); pad(0, UR_PAD_ROOT_NOTE, 48); ur_key_on(&kit, 0, 60, 127); until(1.2); say("root an octave down: cents", 1200 * log2(pitch(.3, 523) / 261.626), 1195, 1205);
  for (i = 0; i < 128; i += 127) { with(11, UR_PLAY_KEY); pad(0, UR_PAD_ROOT_NOTE, 127 - i); pad(0, UR_PAD_PITCH, i ? 9999 : -9999); ur_key_on(&kit, 0, i, 127); until(.3); say(i ? "the highest there is still runs" : "the lowest there is still runs", ur_sounding(&kit, 0), 1, 1); }

  /* velocity, level, pan */
  with(11, UR_PLAY_KEY); ur_note_on(&kit, 0, 127); until(.5); was = rms(out[0], .1, .5);
  with(11, UR_PLAY_KEY); ur_note_on(&kit, 0, 64); until(.5); say("velocity 64: dB", db(rms(out[0], .1, .5), was), -4.7, -4.3);
  with(11, UR_PLAY_KEY); pad(0, UR_PAD_AMPLITUDE, 50); ur_note_on(&kit, 0, 127); until(.5); say("amplitude 50: dB", db(rms(out[0], .1, .5), was), -17.3, -16.7); /* the measured level curve */
  with(11, UR_PLAY_KEY); pad(0, UR_PAD_PAN, 16); ur_note_on(&kit, 0, 127); until(.5); say("panned: the far side", rms(out[0], .1, .5), 0, 0); say("panned: the near side, dB", db(rms(out[1], .1, .5), was), 2, 4);
  with(11, UR_PLAY_KEY); pad(0, UR_PAD_ATTACK, 200); ur_note_on(&kit, 0, 127); until(.5); say("a slow attack of the pad: dB", db(rms(out[0], 0, .05), was), -99, -10);
  with(11, UR_PLAY_KEY); synth(11, 11, 200); ur_note_on(&kit, 0, 127); until(.5); ur_note_off(&kit, 0); until(1); was = rms(out[0], .7, .9); say("a long release of the preset sounds on", was, 100, 9999);
  with(11, UR_PLAY_KEY); synth(11, 11, 200); pad(0, UR_PAD_RELEASE, 20); ur_note_on(&kit, 0, 127); until(.5); ur_note_off(&kit, 0); until(1); say("the release of the pad makes it shorter", rms(out[0], .7, .9), 0, was / 4);

  /* voices: chords, legato, mute group, a pad that changes from sample to synth */
  with(11, UR_PLAY_KEY); for (i = 0; i < 3; i++) ur_key_on(&kit, 0, 60 + 4 * i, 100); until(.2); for (n = m = 0; m < UR_VOICES; m++) n += kit.voice[m].held; say("a chord of three: voices", n, 3, 3);
  for (i = 0; i < 3; i++) ur_key_off(&kit, 0, 60 + 4 * i); until(1); say("the chord ends", rms(out[0], .8, 1), 0, 0);
  with(11, UR_PLAY_LEGATO); ur_key_on(&kit, 0, 60, 100); until(.2); ur_key_on(&kit, 0, 67, 100); until(1.4); say("legato: cents", 1200 * log2(pitch(.4, 392) / 261.626), 695, 705);
  for (n = m = 0; m < UR_VOICES; m++) n += kit.voice[m].held; say("legato: voices", n, 1, 1);
  with(11, UR_PLAY_KEY); pad(0, UR_PAD_MUTE_GROUP, 1); pad(1, UR_PAD_SOURCE, 1); pad(1, UR_PAD_MUTE_GROUP, 1); ur_note_on(&kit, 0, 100); until(.2); ur_note_on(&kit, 1, 100); until(.4); say("mute group: the lamps", ur_sounding(&kit, 0), 2, 2);
  start(); noise(0, 20000, 22050); pad(0, UR_PAD_PLAY_MODE, UR_PLAY_LEGATO); ur_key_on(&kit, 0, 60, 100); until(.1); pad(0, UR_PAD_SOURCE, 1); pad(0, UR_PAD_SYNTH_PRESET, 11); ur_key_on(&kit, 0, 67, 100); until(1.5); say("sample to synth: cents", 1200 * log2(pitch(.4, 392) / 261.626), 695, 705);
  ur_key_off(&kit, 0, 67); pad(0, UR_PAD_SOURCE, 0); ur_key_on(&kit, 0, 60, 100); until(1.6); say("and back: the sample ends by itself", ur_sounding(&kit, 0), 1, 1); until(4); say("and back: after its end", ur_sounding(&kit, 0), 0, 0);

  /* Loop: a press on, a press off, and out as Layer Out says; punch hears it like any sound */
  for (way = 0; way < 4; way++) {
    with(11, UR_PLAY_LOOP); ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_LAYER_OUT, way);
    ur_note_on(&kit, 0, 127); until(.1); ur_note_off(&kit, 0); until(1); was = rms(out[0], .5, 1);
    sprintf(what, "loop, %s: sounds on without the key", ways[way]); say(what, was, 500, 9999);
    ur_note_on(&kit, 0, 127); until(SECONDS);
    sprintf(what, "loop, %s: the first 60 ms after 40, dB", ways[way]); say(what, db(rms(out[0], 1.04, 1.1), was), way == UR_OUT_CUT ? -200 : -9, way == UR_OUT_CUT ? -100 : 1);
    sprintf(what, "loop, %s: in the end, dB", ways[way]); say(what, db(rms(out[0], 5.8, SECONDS), was), -200, -30);
    if (way == UR_OUT_TAPE) say("loop, tape: half way it is two octaves down, cents", 1200 * log2(pitch(1.2, 80) / 261.626), -2700, -1700);
  }
  with(11, UR_PLAY_KEY); ur_note_on(&kit, 0, 127); until(.5); memcpy(kept, out, sizeof out); ur_punch(&kit, UR_PUNCH_BIT_CRUSH, 127); until(1); memcpy(ten[0], out, sizeof out);
  with(11, UR_PLAY_KEY); ur_note_on(&kit, 0, 127); until(1); say("punch: the difference, dB", apart(out, ten[0], .5, 1), -30, 99);

  /* the ranges are those of the synth's own panel, except the wavetables and the sends */
  start();
  for (i = 0; i < 50; i++) if (!control[i].bit && !(i >= 4 && i <= 7)) {
    synth(12, control[i].offset, -9999); n = ur_get(&kit, UR_BLOCK_SYNTH, 11, control[i].offset); synth(12, control[i].offset, 9999);
    sprintf(what, "control %d: lowest", i); say(what, n, control[i].low, control[i].low);
    sprintf(what, "control %d: highest", i); say(what, ur_get(&kit, UR_BLOCK_SYNTH, 11, control[i].offset), i == 12 ? 4 : control[i].high, i == 12 ? 4 : control[i].high);
  }
  puts("end|0|0|0");
  return 0;
}
`;

/** The 68k and its host, compiled without the checks: they are not what is tested. */
const FLAGS = ['-std=gnu99', '-O2', '-DMUSASHI_CNF="m68kconf_host.h"', '-DAH_RAM_SIZE=0x800000u', '-I', MUSASHI, '-I', HOST, '-I', PAULA];

beforeAll(() => {
  if (!existsSync(VASM)) return;
  dir = mkdtempSync(join(tmpdir(), 'ting-synth-pads-'));
  const at = (name: string) => join(dir, name), run = (program: string, args: string[], cwd = dir) => execFileSync(program, args, { cwd, stdio: 'pipe' });
  mkdirSync(at('o'));
  run('cc', ['-O2', '-w', '-o', at('m68kmake'), join(MUSASHI, 'm68kmake.c')]);
  run(at('m68kmake'), [dir, join(MUSASHI, 'm68k_in.c')]);
  run(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', at('hy_core.bin'), 'hy_core.s'], HYBRID);
  writeFileSync(at('hy_core_bin.h'), `static const unsigned char g_hy_core[] = {${[...readFileSync(at('hy_core.bin'))].join(',')}};\n`);
  writeFileSync(at('pads.c'), SOURCE);
  run('cc', [...FLAGS, '-w', '-I', dir, '-c', join(MUSASHI, 'm68kcpu.c'), at('m68kops.c'), join(MUSASHI, 'softfloat/softfloat.c'),
    join(HOST, 'amiga_host.c'), join(PAULA, 'paula_soft.c')], at('o'));
  run('cc', [...FLAGS, '-Wall', '-Wno-deprecated-declarations', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', dir, '-I', CORE, '-o', at('pads'), at('pads.c'),
    ...['ur_kit.c', 'ur_fx.c', 'ur_live.c', 'ur_punch.c', 'ur_voice.c', 'ur_pack.c', 'tinfl.c'].map((name) => join(CORE, name)),
    ...['m68kcpu.o', 'm68kops.o', 'softfloat.o', 'amiga_host.o', 'paula_soft.o'].map((name) => join(dir, 'o', name)), '-lm']);
}, 300_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!existsSync(VASM))('Up Rough Ting, pads that play a synth', () => {
  it.each([[32, 'the browser'], [572, 'the Amiga']])('blocks of %i samples (%s)', (block) => {
    const controls = HYBRID_PARAMS[1].map((p) => `${p.offset}:${p.min}:${p.max}:${p.bit === undefined ? 0 : 1}`);
    expect(controls.length).toBe(50);
    const lines = execFileSync(join(dir, 'pads'), [String(block), ...controls], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(250);
    const hashes = lines.filter(([what]) => what === 'samples').map(([, hash]) => hash);
    const wrong = lines.filter(([what, is, low, high]) => what !== 'samples' && !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
    expect(hashes).toEqual(SAMPLES_BEFORE[block]);
  }, 600_000);
});

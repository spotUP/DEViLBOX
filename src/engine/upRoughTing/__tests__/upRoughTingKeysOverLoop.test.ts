/**
 * A key of Keys over a loop the hand started on the same pad, and slices that are over before their time: ur_kit.c alone, without the
 * 68k core. The C program below has a small stand-in for that core, which only moves the places of the voices as the core does, so this
 * runs wherever there is a C compiler. It prints `what|is|should be`. The sound itself is in upRoughTingPlay and upRoughTingLoopSync.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CORE = resolve(__dirname, '../../../../up-rough-ting/core');
let dir = '';

const SOURCE = String.raw`
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "ur_kit.h"
#define RATE 28604
enum { RECORDS = 0x834, SIZE = 352, STEP = 28, END = 32, LOOP = 36, STAGE = 52, SEMITONES = 142, CENTS = 143 };
static unsigned char ram[0x200000];
static ur_kit kit;
static int early, blocks;

static ur_u32 r32(ur_u32 at) { return (ur_u32)ram[at] << 24 | (ur_u32)ram[at + 1] << 16 | (ur_u32)ram[at + 2] << 8 | ram[at + 3]; }
static void w32(ur_u32 at, ur_u32 v) { ram[at] = v >> 24; ram[at + 1] = v >> 16; ram[at + 2] = v >> 8; ram[at + 3] = v; }
static ur_u32 record(int v) { return kit.work + RECORDS + (ur_u32)v * SIZE; }
static int on(int v) { return ram[record(v) + 1]; }

static ur_u32 stand_in(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]) {
  const int v = (int)d[0];
  (void)host;
  if (entry == 0) return 0x3000;
  if (entry == 12) { /* note on: the instrument of the voice */
    const ur_u32 from = kit.base + 0x70 + (ur_u32)v * 24, at = record(v);
    memset(ram + at, 0, SIZE);
    ram[at + 1] = 1;
    memcpy(ram + at + 140, ram + kit.base + 0x190 + v * UR_PATCH, UR_PATCH);
    w32(at + END, r32(from + 12)); w32(at + LOOP, r32(from + 20));
  }
  if (entry == 16) ram[record(v) + 1] = 0; /* note off, at once */
  if (entry == 8 && a[0] == kit.work) {
    int i;
    for (i = 0; i < UR_VOICES; i++) if (on(i)) {
      const ur_u32 at = record(i);
      const ur_kit_voice *voice = kit.voice + i;
      ur_u32 step = voice->timed == 1 ? r32(at + STEP)
        : (ur_u32)(65536.0 * voice->rate / RATE * pow(2, ((signed char)ram[at + SEMITONES] + (signed char)ram[at + CENTS] / 64.0) / 12));
      ur_beats way = ((ur_beats)r32(at + 20) << 16 | r32(at + 24) >> 16) + (ur_beats)step * (ur_u32)kit.made;
      if (voice->timed == 2 && voice->fade) { /* heard: it must lie in its own slice */
        const ur_u32 count = (ur_u32)kit.pad[voice->pad][UR_PAD_SLICES], index = (voice->slice - 1) % (count + 1);
        blocks++;
        if (index == count || r32(at + 20) < voice->frames * index / count || r32(at + 20) > voice->slice_end) early++;
      }
      w32(at + STEP, step);
      while (r32(at + LOOP) && way >> 16 >= r32(at + END) && way >> 16 >= r32(at + LOOP)) way -= (ur_beats)r32(at + LOOP) << 16;
      w32(at + 20, (ur_u32)(way >> 16)); w32(at + 24, (ur_u32)way << 16);
    }
  }
  return 0;
}
static void say(const char *what, int is, int wanted) { printf("%s|%d|%d\n", what, is, wanted); }
static void pad(int p, int id, int value) { ur_set(&kit, UR_BLOCK_PAD, p, id, value); }
static void run(double seconds) { int left = (int)(seconds * RATE); while (left > 0) { ur_render(&kit); left -= kit.made; } }
static void start(void) {
  static short pcm[2 * RATE];
  int i;
  memset(ram, 0, sizeof ram);
  if (!ur_init(&kit, ram, 0x1000, sizeof ram, 32, stand_in, 0)) puts("starts|0|1");
  for (i = 0; i < 2 * RATE; i++) pcm[i] = (short)(i % 100 * 100 + 1000);
  ur_load_sample(&kit, 1, pcm, 2 * RATE, 1, RATE);
  ur_load_sample(&kit, 2, pcm, RATE, 1, RATE);
  ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_LAYER_OUT, UR_OUT_CUT);
  for (i = 0; i < 2; i++) { pad(i, UR_PAD_SOUND, 1); pad(i, UR_PAD_PLAY_MODE, UR_PLAY_LOOP); }
}
/* The voices of pad 0 that sound: how many, and 100 for each that is the loop of the hand */
static int voices(void) {
  int v, n = 0;
  for (v = 0; v < UR_VOICES; v++) if (on(v) && kit.voice[v].pad == 0 && !kit.voice[v].silent) n += kit.voice[v].song ? 1 : 100;
  return n;
}
static ur_beats began(void) { int v; for (v = 0; v < UR_VOICES; v++) if (on(v) && kit.voice[v].pad == 0 && !kit.voice[v].song) return kit.voice[v].start; return 0; }

int main(void) {
  int key;
  for (key = 60; key <= 67; key += 7) { /* the key of the loop itself, and another one */
    ur_beats from;
    start(); ur_note_on(&kit, 0, 100); ur_note_off(&kit, 0); run(.3); from = began();
    ur_keys_on(&kit, 0, key, 100); run(.3);
    say("a key sounds over the loop", voices(), 101);
    ur_keys_on(&kit, 0, key + 2, 100); run(.3);
    say("the next key takes the voice of the key", voices(), 101);
    ur_keys_off(&kit, 0, key + 2); run(.3);
    say("its release ends the key alone", voices(), 100);
    say("the loop was not started again", from == began(), 1);
    ur_keys_on(&kit, 0, key, 100); ur_note_off(&kit, 0); run(.1);
    say("the pad let go ends no key", voices(), 101);
    ur_note_on(&kit, 0, 100); run(.1);
    say("a press switches the loop off, the key sounds on", voices(), 1);
    ur_keys_off(&kit, 0, key); run(.1);
    say("then the key ends too", voices(), 0);
    ur_note_on(&kit, 0, 100); run(.1);
    say("and a press brings the loop back in its place", voices() == 100 && from == began(), 1);
    ur_keys_on(&kit, 0, key, 100); pad(0, UR_PAD_SOUND, 2); run(.1);
    say("another sound: both go on", voices(), 101);
    ur_song_stop(&kit); run(.1);
    say("Stop ends the key and leaves the loop", voices(), 100);
    ur_keys_on(&kit, 0, key, 100); ur_all_off(&kit); run(.1);
    say("all off ends both", voices(), 0);
  }
  start(); pad(0, UR_PAD_MUTE_GROUP, 1); pad(1, UR_PAD_MUTE_GROUP, 1);
  ur_note_on(&kit, 0, 100); run(.1); ur_keys_on(&kit, 0, 64, 100); ur_song_on(&kit, 1, 100); run(.1);
  say("another loop of the mute group ends both", voices(), 0);
  start(); ur_note_on(&kit, 0, 100); run(.1); ur_keys_on(&kit, 0, 64, 100); ur_song_on(&kit, 0, 100); run(.1);
  say("a note of the song takes the pad", voices(), 1);
  ur_keys_off(&kit, 0, 64); run(.1);
  say("which the release of the key does not end", voices(), 1);
  ur_note_off(&kit, 0); run(.1);
  say("its own does", voices(), 0);
  start(); ur_song_on(&kit, 0, 100); run(.1); ur_keys_on(&kit, 0, 64, 100); run(.1);
  say("a key takes over a loop of the song, as before", voices(), 1);
  ur_note_off(&kit, 0); ur_keys_off(&kit, 0, 64); run(.1);
  say("and ends it", voices(), 0);
  start(); ur_keys_on(&kit, 0, 64, 100); run(.1); ur_keys_off(&kit, 0, 64); run(.1);
  say("a key alone on a loop pad ends with its release", voices(), 0);
  start(); ur_note_on(&kit, 1, 100); run(.3); ur_note_on(&kit, 0, 100); run(.1);
  say("a loop waits for the bar", ur_waiting(&kit, 0), 1);
  ur_keys_on(&kit, 0, 64, 100); run(.1); ur_keys_off(&kit, 0, 64); run(.1);
  say("a key does not call it back", ur_waiting(&kit, 0), 1);
  run(2);
  say("it starts", voices(), 100);
  start(); ur_note_on(&kit, 0, 100); run(.1); pad(12, UR_PAD_SOUND, 1); pad(12, UR_PAD_PLAY_MODE, UR_PLAY_KEY);
  for (key = 0; key < UR_VOICES - 1; key++) ur_key_on(&kit, 12, 40 + key, 100);
  run(.1); ur_keys_on(&kit, 0, 64, 100); run(.1);
  say("with every voice taken a key takes another one than its own loop, the oldest", voices(), 101);
  start(); pad(0, UR_PAD_PLAY_MODE, UR_PLAY_LEGATO); pad(0, UR_PAD_RELEASE, 0);
  ur_keys_on(&kit, 0, 60, 100); run(.1); ur_note_on(&kit, 0, 100); run(.1); ur_keys_off(&kit, 0, 60); run(.1);
  say("Legato: the pad took the voice of the key, whose release ends nothing", voices() > 0, 1);
  ur_note_off(&kit, 0); run(.1);
  say("Legato: the pad ends it", voices(), 0);

  /* Two seconds of sound, made at 120 BPM: at 100 BPM, and at 120 BPM pitched up, each slice is over before its time */
  for (key = 0; key < 4; key++) {
    start(); pad(0, UR_PAD_TIME_MODE, UR_TIME_TEMPO); pad(0, UR_PAD_SAMPLE_TEMPO, 12000); pad(0, UR_PAD_SLICES, key == 3 ? 1 : 8);
    if (key & 1) ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_TEMPO, 10000);
    if (key == 2) pad(0, UR_PAD_PITCH, 700);
    early = blocks = 0;
    ur_note_on(&kit, 0, 100); run(9);
    say("slices are heard", blocks > 1000, 1);
    say("no slice sounds outside of its place", early, 0);
  }
  puts("end|1|1");
  return 0;
}
`;

beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'ting-keys-loop-')); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('a key of Keys sounds over the loop of the hand and ends alone; a slice that is over stays silent until the next', () => {
  writeFileSync(join(dir, 'main.c'), SOURCE);
  execFileSync('cc', ['-std=c99', '-O1', '-w', '-fsanitize=address,undefined', '-fno-sanitize-recover=all', `-I${CORE}`, join(dir, 'main.c'),
    ...['ur_kit', 'ur_fx', 'ur_live', 'ur_punch', 'ur_voice'].map((f) => join(CORE, `${f}.c`)), '-lm', '-o', join(dir, 'main')]);
  const lines = execFileSync(join(dir, 'main'), { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
  expect(lines.at(-1)?.[0]).toBe('end');
  expect(lines.filter(([, is, wanted]) => is !== wanted).map((line) => line.join(' | '))).toEqual([]);
}, 120000);

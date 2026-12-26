/* ur_kit.c - pads, groups and voices of Up Rough Ting over the Amiga Hybrid's core (amiga-hybrid/core/hy_core.s).
 * The kit is a Hybrid song without orders: it has one track and one instrument for each voice, and a note first writes
 * the instrument of its voice. The core then does all sound work. */
#include <string.h>

#include "ur_curves.h"
#include "ur_kit.h"

/* hy_core.s: its jump table, the song header, and the first word of a voice record (0 = silent) */
enum { HY_SIZE = 0, HY_INIT = 4, HY_MIX_BLOCK = 8, HY_NOTE_ON = 12, HY_NOTE_OFF = 16, HY_SET_PARAM = 20 };
enum { EFFECTS = 0x40, TRACKS = 0x60, INSTRUMENTS = 0x70, PATCHES = 0x190, SONG_SIZE = 0x3D0 };
#define INSTRUMENT_SIZE 24
#define VOICE_RECORDS 0x834u
#define VOICE_SIZE 332u
#define VOICE_VOLUME 132u /* hv_volume: a second factor on the volume byte, 64 = 1; a note on sets it to 64 */
#define MASTER_LEVEL (0x80 + 16)
#define VOICE_PATCH 140u  /* hv_patch: the voice's own copy of its patch */
#define RATE 28604        /* Paula period 124 */
#define BASE_NOTE 49 /* every sound plays at this note; its pitch is all in transpose and fine */
enum { P_VOLUME, P_PAN, P_TRANSPOSE, P_FINE, P_ATTACK = 8, P_DECAY, P_SUSTAIN = 10, P_RELEASE = 11, P_SWITCHES = 12, P_BASE = 13 };

typedef struct { int low, high, start; } range;
#define RANGE(block, name, low, high, start) {low, high, start},
static const range pad_range[] = {UR_PAD_PARAMS(RANGE)}, group_range[] = {UR_GROUP_PARAMS(RANGE)}, master_range[] = {UR_MASTER_PARAMS(RANGE)};

static int limit(int v, int low, int high) { return v < low ? low : v > high ? high : v; }
static void w16(ur_kit *k, ur_u32 at, ur_u32 v) { k->ram[at] = (ur_u8)(v >> 8); k->ram[at + 1] = (ur_u8)v; }
static void w32(ur_kit *k, ur_u32 at, ur_u32 v) { w16(k, at, v >> 16); w16(k, at + 2, v & 0xffff); }

static ur_u32 core(ur_kit *k, int entry, int d0, int d1, int d2) {
  ur_u32 a[5] = {0}, d[3];
  a[0] = k->work;
  d[0] = (ur_u32)d0; d[1] = (ur_u32)d1; d[2] = (ur_u32)d2;
  return k->call(k->host, entry, a, d);
}

static int *values(ur_kit *k, int block, int index, int id, const range **r) {
  if (index < 0 || id < 0) return 0;
  if (block == UR_BLOCK_PAD && index < UR_PADS && id < UR_PAD_COUNT) { *r = pad_range + id; return &k->pad[index][id]; }
  if (block == UR_BLOCK_GROUP && index < UR_GROUPS && id < UR_GROUP_COUNT) { *r = group_range + id; return &k->group[index][id]; }
  if (block == UR_BLOCK_MASTER && index == 0 && id < UR_MASTER_COUNT) { *r = master_range + id; return &k->master[id]; }
  return 0;
}

/* Pan of a voice, -128 to 128. */
static int pan_of(const ur_kit *k, const ur_kit_voice *v) {
  return limit(k->pad[v->pad][UR_PAD_PAN] * 8 + k->group[v->pad / 12][UR_GROUP_PAN], -128, 128);
}

/* How loud a voice is; 8192 = the sound as it is. The curves of level, velocity and pan are measured, see ur_curves.h. */
static int gain_of(const ur_kit *k, const ur_kit_voice *v) {
  const int *g = k->group[v->pad / 12];
  const ur_u32 fader = (ur_u32)(g[UR_GROUP_LEVEL] * g[UR_GROUP_LEVEL]); /* as the box: (value / full) ^ 2 */
  const ur_u32 velocity = (32768u * (ur_u32)(255 - g[UR_GROUP_VELOCITY]) + (ur_u32)ur_velocity_curve[v->velocity] * (ur_u32)g[UR_GROUP_VELOCITY]) / 255;
  /* The core's pan only takes away from the far side, and at 8 of 16 that is the measured 6 dB between the sides. The near
   * side: 1.2 dB up there (measured), 3 dB up at the end (constant power). 256 = 1. */
  const int side = pan_of(k, v), way = side < 0 ? -side : side;
  const int near = way <= 64 ? 256 + way * 38 / 64 : 294 + (way - 64) * 68 / 64;
  ur_u32 gain = (ur_level_curve[k->pad[v->pad][UR_PAD_AMPLITUDE]] * velocity + 16384) >> 15;
  if (v->silent) return 0;
  gain = (gain * fader + 32512) / 65025;
  return (int)((gain * (ur_u32)near + 256) >> 9);
}

/* Our rule for the send, which is a mix from the sound alone (0) to the effect alone (255): a straight line. Without an effect
 * everything stays in the sound. */
static int share_of(const ur_kit *k, const ur_kit_voice *v, int wet) {
  const int send = k->fx.kind == UR_FX_OFF ? 0 : k->group[v->pad / 12][UR_GROUP_EFFECT_SEND];
  return gain_of(k, v) * (wet ? send : 255 - send) / 255;
}

/* The volume byte alone has steps of 1/128, too coarse for the low levels, so it shares the gain with the word for VOICE_VOLUME,
 * which this gives. */
static int split(int gain, ur_u8 *volume) {
  int second = 1;
  while (second < 128 && gain > second * 255) second *= 2;
  if (second > 127) second = 127; /* the core's product is 16 bits */
  *volume = (ur_u8)limit((gain + second / 2) / second, 0, 255);
  return second;
}

/* What the controls make of a voice, as patch bytes of the core's sample voice; gives the word for VOICE_VOLUME. */
static int make_patch(const ur_kit *k, const ur_kit_voice *v, ur_u8 *patch) {
  const int *p = k->pad[v->pad], *g = k->group[v->pad / 12];
  const int cents = p[UR_PAD_PITCH] + g[UR_GROUP_PITCH] + g[UR_GROUP_TUNE] + (v->note - p[UR_PAD_ROOT_NOTE]) * 100;
  const int pitch = cents * 64 / 100 + 128 * 64; /* 1/64 semitones, positive */
  const int release = limit(p[UR_PAD_RELEASE], 0, g[UR_GROUP_RELEASE]);
  /* A one-shot falls from the note on (behind its attack), whatever the key does: decay to nothing. 255 plays through. */
  const int falls = p[UR_PAD_PLAY_MODE] == UR_PLAY_ONESHOT && release < 255;
  int second;
  memset(patch, 0, UR_PATCH);
  second = split(share_of(k, v, 0), patch + P_VOLUME);
  patch[P_PAN] = (ur_u8)limit(128 + pan_of(k, v), 0, 255);
  patch[P_TRANSPOSE] = (ur_u8)limit((pitch + 32) / 64 - 128, -128, 127);
  patch[P_FINE] = (ur_u8)((pitch + 32) % 64 - 32);
  patch[P_ATTACK] = ur_attack_curve[limit(p[UR_PAD_ATTACK] + g[UR_GROUP_ATTACK], 0, 255)];
  patch[P_DECAY] = ur_release_curve[release];
  patch[P_SUSTAIN] = falls ? 0 : 255;
  patch[P_RELEASE] = ur_key_release_curve[release];
  patch[P_SWITCHES] = 1; /* between two samples a straight line */
  patch[P_BASE] = BASE_NOTE;
  return second;
}

static int sounds_on(const ur_kit *k, int v) {
  const ur_u32 at = k->work + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE;
  return k->ram[at] | k->ram[at + 1];
}

static void second_volume(ur_kit *k, int v, int value) { w16(k, k->work + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE + VOICE_VOLUME, (ur_u32)value); }

/* Moves the controls of a voice that sounds. Sustain stays: a one-shot that plays through would stop with a click. */
static void refresh(ur_kit *k, int v) {
  static const ur_u8 moved[] = {P_VOLUME, P_PAN, P_TRANSPOSE, P_FINE, P_DECAY, P_RELEASE};
  ur_u8 patch[UR_PATCH];
  int i;
  second_volume(k, v, make_patch(k, k->voice + v, patch));
  for (i = 0; i < (int)sizeof moved; i++) core(k, HY_SET_PARAM, v, moved[i], patch[moved[i]]);
}

static void cut(ur_kit *k, int v) {
  core(k, HY_SET_PARAM, v, P_RELEASE, 0);
  core(k, HY_NOTE_OFF, v, 0, 0);
  k->voice[v].held = 0;
}

int ur_init(ur_kit *k, ur_u8 *ram, ur_u32 base, ur_u32 end, int block, ur_call *call, void *host) {
  ur_u32 a[5] = {0};
  const ur_u32 d[3] = {0};
  int i, n;
  memset(k, 0, sizeof *k);
  k->ram = ram; k->base = base = (base + 15) & ~15u; k->end = end; k->call = call; k->host = host;
  k->block = block = limit(block, 32, UR_MAX_BLOCK);
  for (i = 0; i < UR_PADS; i++) for (n = 0; n < UR_PAD_COUNT; n++) k->pad[i][n] = pad_range[n].start;
  for (i = 0; i < UR_GROUPS; i++) for (n = 0; n < UR_GROUP_COUNT; n++) k->group[i][n] = group_range[n].start;
  for (n = 0; n < UR_MASTER_COUNT; n++) k->master[n] = master_range[n].start;

  if (end < base + 0x4000) return 0;
  memset(ram + base, 0, SONG_SIZE);
  memcpy(ram + base, "HYB1", 4);
  w16(k, base + 0x04, 1);
  w16(k, base + 0x08, 124);          /* Paula period: 28604 Hz */
  w16(k, base + 0x0A, (ur_u32)block);
  w16(k, base + 0x0C, 6);
  ram[base + 0x10] = UR_VOICES;
  ram[base + 0x11] = UR_VOICES;
  ram[base + 0x18] = 6;
  ram[base + 0x19] = 0x10;           /* no effect line, soft limit on */
  w16(k, base + 0x1A, 572);
  w32(k, base + 0x20, TRACKS);
  w32(k, base + 0x2C, INSTRUMENTS);
  w32(k, base + 0x30, EFFECTS);
  w32(k, base + 0x38, SONG_SIZE);
  ram[base + EFFECTS + 16] = 255;    /* level */
  ram[base + EFFECTS + 17] = 160;    /* the soft limit bends above -3 dB, so one pad alone is not touched */
  memset(ram + base + TRACKS, 128, UR_VOICES);
  a[0] = base;
  k->work = base + 0x400;
  k->out = k->work + ((call(host, HY_SIZE, a, d) + 15) & ~15u);
  k->send = k->out + 4 * (ur_u32)((block + 15) & ~15);
  k->send_out = k->send + (k->out - k->work);
  n = (int)(k->send_out + (k->send - k->out)); /* the memory of the effect */
  k->samples = k->free = ((ur_u32)n + UR_FX_MEMORY(RATE) + 15) & ~15u;
  if (k->samples > end) return 0;
  ur_fx_init(&k->fx, ram + n, RATE);
  a[1] = k->work;
  call(host, HY_INIT, a, d);
  a[1] = k->send;
  call(host, HY_INIT, a, d);
  return 1;
}

void ur_set(ur_kit *k, int block, int index, int id, int value) {
  const range *r;
  int *at = values(k, block, index, id, &r), v, all = 0;
  if (!at) return;
  value = limit(value, r->low, r->high);
  if (*at == value) return;
  *at = value;
  if (block == UR_BLOCK_MASTER) {
    const int kind = k->fx.kind;
    if (id == UR_MASTER_VOLUME) core(k, HY_SET_PARAM, 0, MASTER_LEVEL, value);
    ur_fx_set(&k->fx, k->master);
    if (kind == k->fx.kind) return;
    all = 1; /* the sends of all groups count from now on, or no more */
  }
  for (v = 0; v < UR_VOICES; v++)
    if (sounds_on(k, v) && (all || (block == UR_BLOCK_PAD ? k->voice[v].pad : k->voice[v].pad / 12) == index)) refresh(k, v);
}

int ur_get(const ur_kit *k, int block, int index, int id) {
  const range *r;
  const int *at = values((ur_kit *)k, block, index, id, &r);
  return at ? *at : 0;
}

/* shortcut: memory is only given back all at once, by ur_clear_samples; keep a list of holes when single sounds are swapped often */
int ur_load_sample(ur_kit *k, int sound, const short *pcm, ur_u32 frames, int channels, int rate) {
  ur_u32 i, n, step = 1;
  if (sound < 1 || sound >= UR_SOUNDS || !frames || rate < 1 || channels < 1 || channels > 2) return 0;
  while (rate > 65535) { rate /= 2; step *= 2; } /* the core holds a rate in 16 bits */
  n = frames / step;
  if (!n || n >= k->end - k->free) return 0;
  for (i = 0; i < n; i++) {
    int sum = 0;
    ur_u32 s;
    for (s = 0; s < step * (ur_u32)channels; s++) sum += pcm[i * step * (ur_u32)channels + s];
    sum = sum / (int)(step * (ur_u32)channels) + 128;
    k->ram[k->free + i] = (ur_u8)(limit(sum, -32768, 32767) >> 8);
  }
  k->ram[k->free + n] = 0; /* the straight line behind the last sample */
  k->sound[sound].at = k->free;
  k->sound[sound].frames = n;
  k->sound[sound].rate = rate;
  k->free += (n + 4) & ~3u;
  if (k->free > k->end) k->free = k->end;
  return 1;
}

void ur_clear_samples(ur_kit *k) {
  int v;
  for (v = 0; v < UR_VOICES; v++) w16(k, k->work + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE, 0); /* silent now: their sound goes */
  memset(k->sound, 0, sizeof k->sound);
  k->free = k->samples;
}

void ur_key_on(ur_kit *k, int pad, int note, int velocity) {
  const int *p;
  const ur_loaded *s;
  ur_kit_voice *voice;
  ur_u32 start, length, at;
  int v, i, mode;
  if (pad < 0 || pad >= UR_PADS) return;
  p = k->pad[pad];
  s = k->sound + p[UR_PAD_SOUND];
  mode = p[UR_PAD_PLAY_MODE];
  if (velocity < 1) { ur_key_off(k, pad, note); return; }
  if (p[UR_PAD_SOURCE] || !s->frames) return;
  note = limit(note, 0, 127);
  start = (ur_u32)p[UR_PAD_TRIM_START];
  if (start >= s->frames) return;
  length = (ur_u32)p[UR_PAD_TRIM_LENGTH];
  if (!length || length > s->frames - start) length = s->frames - start;

  if (p[UR_PAD_MUTE_GROUP])
    for (v = 0; v < UR_VOICES; v++)
      if (sounds_on(k, v) && k->voice[v].pad != pad && k->voice[v].pad / 12 == pad / 12 && k->pad[k->voice[v].pad][UR_PAD_MUTE_GROUP]) cut(k, v);

  /* the voice: the pad's own one (Key: the one of this note), else a silent one, else the oldest */
  for (v = 0; v < UR_VOICES; v++)
    if (sounds_on(k, v) && k->voice[v].pad == pad && (mode != UR_PLAY_KEY || k->voice[v].note == note)) break;
  if (v < UR_VOICES && ((mode == UR_PLAY_LOOP && !k->song) || (mode == UR_PLAY_LEGATO && k->voice[v].held))) {
    voice = k->voice + v;
    voice->velocity = limit(velocity, 1, 127);
    voice->note = note;
    if (mode == UR_PLAY_LOOP) { voice->silent = !voice->silent; voice->song = 0; } /* the hand has it now */
    refresh(k, v);
    return;
  }
  if (v == UR_VOICES) for (v = 0; v < UR_VOICES && sounds_on(k, v); v++) {}
  if (v == UR_VOICES) for (v = 0, i = 1; i < UR_VOICES; i++) if (k->notes - k->voice[i].age > k->notes - k->voice[v].age) v = i;

  voice = k->voice + v;
  voice->pad = pad; voice->note = note; voice->velocity = limit(velocity, 1, 127);
  voice->held = 1; voice->silent = 0; voice->song = k->song; voice->age = ++k->notes;
  at = k->base + INSTRUMENTS + (ur_u32)v * INSTRUMENT_SIZE;
  memset(k->ram + at, 0, INSTRUMENT_SIZE);
  w16(k, at + 2, (ur_u32)s->rate);
  w32(k, at + 4, PATCHES + (ur_u32)v * UR_PATCH);
  w32(k, at + 8, s->at + start - k->base);
  w32(k, at + 12, length);
  if (mode == UR_PLAY_LOOP) w32(k, at + 20, length);
  i = make_patch(k, voice, k->ram + k->base + PATCHES + v * UR_PATCH);
  core(k, HY_NOTE_ON, v, v + 1, BASE_NOTE);
  second_volume(k, v, i);
}

void ur_key_off(ur_kit *k, int pad, int note) {
  int v;
  if (pad < 0 || pad >= UR_PADS) return;
  if (k->pad[pad][UR_PAD_PLAY_MODE] == UR_PLAY_LOOP) /* a loop the song started ends with the song's note; the hand's runs on */
    for (v = 0; v < UR_VOICES; v++) if (k->voice[v].song && k->voice[v].pad == pad && sounds_on(k, v)) { cut(k, v); k->voice[v].song = 0; }
  if (k->pad[pad][UR_PAD_PLAY_MODE] != UR_PLAY_KEY && k->pad[pad][UR_PAD_PLAY_MODE] != UR_PLAY_LEGATO) return;
  for (v = 0; v < UR_VOICES; v++)
    if (k->voice[v].held && k->voice[v].pad == pad && k->voice[v].note == note) {
      k->voice[v].held = 0;
      /* release 255 plays through in every mode */
      if (sounds_on(k, v) && (k->pad[pad][UR_PAD_RELEASE] < 255 || k->group[pad / 12][UR_GROUP_RELEASE] < 255)) core(k, HY_NOTE_OFF, v, 0, 0);
    }
}

/* A pad alone plays its sound as it is: at the root note. */
void ur_note_on(ur_kit *k, int pad, int velocity) {
  if (pad >= 0 && pad < UR_PADS) ur_key_on(k, pad, k->pad[pad][UR_PAD_ROOT_NOTE], velocity);
}
void ur_note_off(ur_kit *k, int pad) {
  if (pad >= 0 && pad < UR_PADS) ur_key_off(k, pad, k->pad[pad][UR_PAD_ROOT_NOTE]);
}

void ur_song_key_on(ur_kit *k, int pad, int note, int velocity) {
  k->song = 1;
  ur_key_on(k, pad, note, velocity);
  k->song = 0;
}
void ur_song_on(ur_kit *k, int pad, int velocity) {
  if (pad >= 0 && pad < UR_PADS) ur_song_key_on(k, pad, k->pad[pad][UR_PAD_ROOT_NOTE], velocity);
}

int ur_sounding(ur_kit *k, int first) {
  int v, bits = 0;
  for (v = 0; v < UR_VOICES; v++)
    if (sounds_on(k, v) && !k->voice[v].silent && k->voice[v].pad >= first && k->voice[v].pad < first + 12) bits |= 1 << (k->voice[v].pad - first);
  return bits;
}

void ur_all_off(ur_kit *k) {
  int v;
  for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v)) cut(k, v);
}

static void mix(ur_kit *k, ur_u32 work, ur_u32 out) {
  const ur_u32 line = (ur_u32)((k->block + 15) & ~15), d[3] = {0};
  ur_u32 a[5];
  int i;
  a[0] = work;
  for (i = 0; i < 4; i++) a[i + 1] = out + (ur_u32)i * line;
  k->call(k->host, HY_MIX_BLOCK, a, d);
}

/* A Paula pair as 14 bit. side 0 = left: lines 0 and 3; right: 1 and 2. */
static int read14(const ur_u8 *high, const ur_u8 *low) { return (signed char)*high * 64 + *low; }

/* The voices with a send, once more at the level of their send: records copied from the core that plays them, so the two never
 * part. Before that core goes on. Gives 0 when no voice has a send. */
static int mix_send(ur_kit *k, short *left, short *right) {
  const ur_u32 line = (ur_u32)((k->block + 15) & ~15);
  const ur_u8 *out = k->ram + k->send_out;
  int v, i, fed = 0;
  if (k->fx.kind == UR_FX_OFF) return 0;
  for (v = 0; v < UR_VOICES; v++) {
    const ur_u32 record = VOICE_RECORDS + (ur_u32)v * VOICE_SIZE, to = k->send + record;
    const int gain = sounds_on(k, v) ? share_of(k, k->voice + v, 1) : 0;
    if (!gain) { w16(k, to, 0); continue; }
    memcpy(k->ram + to, k->ram + k->work + record, VOICE_SIZE);
    w16(k, to + VOICE_VOLUME, (ur_u32)split(gain, k->ram + to + VOICE_PATCH + P_VOLUME));
    fed = 1;
  }
  if (!fed) return 0;
  mix(k, k->send, k->send_out);
  for (i = 0; i < k->block; i++) {
    left[i] = (short)read14(out + i, out + 3 * line + i);
    right[i] = (short)read14(out + line + i, out + 2 * line + i);
  }
  return 1;
}

/* The effect onto the sound. Above -3 dB the sum bends towards full scale and never reaches it; the sound alone, which the
 * core has bent already, stays as it is. */
static void add(ur_u8 *high, ur_u8 *low, int wet) {
  const int dry = read14(high, low), sum = dry + wet, size = sum < 0 ? -sum : sum;
  int knee = dry < 0 ? -dry : dry, y = size;
  if (!wet) return;
  if (knee < 5792) knee = 5792;
  if (knee > 8191) knee = 8191;
  if (size > knee) y = knee + (size - knee) * (8191 - knee) / (size - knee + 8192 - knee);
  if (sum < 0) y = -y;
  *high = (ur_u8)(y >> 6);
  *low = (ur_u8)(y & 63);
}

/* One block. Its four Paula channels stand behind each other, each on a multiple of 16 bytes: 0 left, 1 right (high bytes,
 * volume 64), 2 right, 3 left (low six bits, volume 1). */
ur_u32 ur_render(ur_kit *k) {
  const ur_u32 line = (ur_u32)((k->block + 15) & ~15);
  const int level = k->master[UR_MASTER_VOLUME] + (k->master[UR_MASTER_VOLUME] >> 7); /* 256 = 1, as the core */
  ur_u8 *out = k->ram + k->out;
  short left[UR_MAX_BLOCK], right[UR_MAX_BLOCK];
  const int fed = mix_send(k, left, right), sounds = ur_fx_render(&k->fx, left, right, k->block, fed);
  int i;
  mix(k, k->work, k->out);
  if (sounds) for (i = 0; i < k->block; i++) {
    add(out + i, out + 3 * line + i, left[i] * level / 256);
    add(out + line + i, out + 2 * line + i, right[i] * level / 256);
  }
  return k->out;
}

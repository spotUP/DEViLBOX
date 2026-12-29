/* ur_kit.c - pads, groups and voices of Up Rough Ting over the Amiga Hybrid's core (amiga-hybrid/core/hy_core.s).
 * The kit is a Hybrid song without orders: it has one track and one instrument for each voice, and a note first writes
 * the instrument of its voice. The core then does all sound work. */
#include <string.h>

#include "ur_curves.h"
#include "ur_synths.h"
#include "ur_waves.h"
#include "ur_kit.h"

/* hy_core.s: its jump table, the song header, and the first word of a voice record (0 = silent) */
enum { HY_SIZE = 0, HY_INIT = 4, HY_MIX_BLOCK = 8, HY_NOTE_ON = 12, HY_NOTE_OFF = 16, HY_SET_PARAM = 20, HY_WAVE_SIZE = 32, HY_WAVE_BUILD = 36, HY_WAVE_ATTACH = 40, HY_MIX_TWO = 56 };
enum { EFFECTS = 0x40, TRACKS = 0x60, INSTRUMENTS = 0x70, PATCHES = 0x190, WAVETABLES = 0x3C, SONG_SIZE = 0x3D0 };
#define INSTRUMENT_SIZE 24
#define VOICE_RECORDS 0x834u
#define VOICE_SIZE 352u
/* hs_voices and hv_sizeof of hy_core.s. A build that reads them out of the core (tools/up-rough-ting-amiga.py) stops here when they differ. */
#if (defined(HS_VOICES) && HS_VOICES != 0x834) || (defined(HV_SIZE) && HV_SIZE != 352)
#error "VOICE_RECORDS or VOICE_SIZE differs from hy_core.s"
#endif
#define VOICE_VOLUME 132u /* hv_volume: a second factor on the volume byte, 64 = 1; a note on sets it to 64 */
#define VOICE_KEY 332u /* hv_skey: while it stands, the core leaves out the control work of a steady voice; 0 = work it out */
#define MASTER_LEVEL (0x80 + 16)
#define VOICE_PATCH 140u  /* hv_patch: the voice's own copy of its patch */
#define VOICE_BEND 136u   /* hv_bend: added to the pitch, 1/64 semitones; a kit has no song ticks, so it stays until it is written */
#define VOICE_WIDTH 92u   /* hv_width: the core lets it run down in a voice that is off */
#define VOICE_GLIDE 78u   /* hv_glidefrom and hv_glidenow, words in 1/64 semitones above the note; hv_glide, a long, at 84: ENV_FULL down to 0 */
#define VOICE_LEVEL 48u   /* hv_amp: the level of the envelope, a long, and its stage, a word */
#define VOICE_POS 20u     /* hv_pos, hv_frac, hv_step, hv_end, hv_loop, hv_pitch: longs */
#define SOFT 128          /* samples in which a loop goes when it is cut, 4.5 ms, */
#define SOFT_STEP 16      /* and the steps of it: the core has one gain for 32 samples */
#define WORK_BLOCK 4u     /* hs_block: the core reads it on every call, so a block may be shorter */
#define RATE 28604        /* Paula period 124 */
#define BASE_NOTE 49 /* every sound plays at this note; its pitch is all in transpose and fine */
enum { P_VOLUME, P_PAN, P_TRANSPOSE, P_FINE, P_ATTACK = 8, P_DECAY, P_SUSTAIN = 10, P_RELEASE = 11, P_SWITCHES = 12, P_BASE = 13 };

typedef struct { int low, high, start; } range;
#define RANGE(block, name, low, high, start) {low, high, start},
static const range pad_range[] = {UR_PAD_PARAMS(RANGE)}, group_range[] = {UR_GROUP_PARAMS(RANGE)}, master_range[] = {UR_MASTER_PARAMS(RANGE)},
  synth_range[] = {UR_PATCH_RANGES UR_SYNTH_PARAMS(RANGE)};

static int limit(int v, int low, int high) { return v < low ? low : v > high ? high : v; }
static void w16(ur_kit *k, ur_u32 at, ur_u32 v) { k->ram[at] = (ur_u8)(v >> 8); k->ram[at + 1] = (ur_u8)v; }
static void w32(ur_kit *k, ur_u32 at, ur_u32 v) { w16(k, at, v >> 16); w16(k, at + 2, v & 0xffff); }

static ur_u32 r32(const ur_kit *k, ur_u32 at) { const ur_u8 *r = k->ram + at; return (ur_u32)r[0] << 24 | (ur_u32)r[1] << 16 | (ur_u32)r[2] << 8 | r[3]; }
static ur_u32 record_of(const ur_kit *k, int v) { return k->work + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE; }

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
  if (block == UR_BLOCK_SYNTH && index < UR_SYNTHS && id < UR_PATCH + UR_SYNTH_COUNT) { *r = synth_range + id; return &k->synth[index][id]; }
  return 0;
}

static const int *preset_of(const ur_kit *k, const ur_kit_voice *v) { return k->synth[k->pad[v->pad][UR_PAD_SYNTH_PRESET] - 1]; }

/* Pan of a voice, -128 to 128. */
static int pan_of(const ur_kit *k, const ur_kit_voice *v) {
  return limit(k->pad[v->pad][UR_PAD_PAN] * 8 + k->group[v->pad / 12][UR_GROUP_PAN] + (v->key ? preset_of(k, v)[S_PAN] - 128 : 0), -128, 128);
}

/* A voice that is in the live loop already, or that belongs to the song that runs on under it. */
static int looped(const ur_kit *k, const ur_kit_voice *v) { return k->live.state && (v->song || (int)(v->age - k->live_age) <= 0); }

/* Whether the sidechain lowers a voice: its group is a target, and it is not the source itself. */
static int ducked(const ur_kit *k, const ur_kit_voice *v) {
  return k->duck.length && k->master[UR_MASTER_DUCK_TARGETS] >> (v->pad / 12) & 1 && v->pad != k->master[UR_MASTER_DUCK_SOURCE] - 1;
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
  if (v->silent && !v->leave) return 0;
  if (v->key) gain = gain * (ur_u32)preset_of(k, v)[S_VOLUME] / 128; /* 6 dB up: the core mixes a synth 14 dB under a full sample */
  gain = (gain * fader + 32512) / 65025;
  if (v->silent) gain = (gain * (ur_u32)v->level + 512) >> 10;
  if (ducked(k, v)) gain = (gain * (ur_u32)k->duck.gain + 512) >> 10;
  if (v->gate < SOFT) gain = gain * (ur_u32)v->gate / SOFT;
  return (int)((gain * (ur_u32)near + 256) >> 9);
}

/* Our rule for the send, which is a mix from the sound alone (0) to the effect alone (255): a straight line. Without an effect
 * everything stays in the sound. */
static int share_of(const ur_kit *k, const ur_kit_voice *v, int wet) {
  const int send = !k->fx.live ? 0 : k->group[v->pad / 12][UR_GROUP_EFFECT_SEND];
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

/* What the controls make of a synth voice: its preset, with the pitch, level, pan and envelope of the pad and the group on it. */
static int make_synth(const ur_kit *k, const ur_kit_voice *v, ur_u8 *patch) {
  const int *p = k->pad[v->pad], *g = k->group[v->pad / 12], *s = preset_of(k, v);
  /* Age: each note is a little off, by up to half a semitone, and duller */
  const int age = s[UR_PATCH + UR_SYNTH_AGE], drift = ((int)(v->age * 2654435761u >> 24) - 128) * age / 1020;
  const int cents = p[UR_PAD_PITCH] + g[UR_GROUP_PITCH] + g[UR_GROUP_TUNE] + (v->note - p[UR_PAD_ROOT_NOTE]) * 100;
  /* the core plays v->key, the rest of the way is in transpose and fine; 1/64 semitones, positive */
  const int pitch = limit(cents * 64 / 100 - (v->key - BASE_NOTE) * 64 + s[S_TRANSPOSE] * 64 + s[S_FINE] + drift, -128 * 64, 127 * 64) + 128 * 64;
  const int attack = ur_attack_curve[limit(p[UR_PAD_ATTACK] + g[UR_GROUP_ATTACK], 0, 255)], release = limit(p[UR_PAD_RELEASE], 0, g[UR_GROUP_RELEASE]);
  const int press = k->press[v->pad];
  int i;
  for (i = 0; i < UR_PATCH; i++) patch[i] = (ur_u8)s[i];
  patch[S_PAN] = (ur_u8)limit(128 + pan_of(k, v), 0, 255);
  patch[S_TRANSPOSE] = (ur_u8)((pitch + 32) / 64 - 128);
  patch[S_FINE] = (ur_u8)((pitch + 32) % 64 - 32);
  patch[S_CUTOFF] = (ur_u8)limit(s[S_CUTOFF] - age / 4 + s[UR_PATCH + UR_SYNTH_PRESSURE_TO_CUTOFF] * press / 255, 0, 255);
  patch[S_LFO_RATE] = (ur_u8)limit(s[S_LFO_RATE] + s[UR_PATCH + UR_SYNTH_PRESSURE_TO_RATE] * press / 255, 0, 255);
  if (attack > s[S_ATTACK]) patch[S_ATTACK] = (ur_u8)attack;
  if (release < 255 && ur_key_release_curve[release] < s[S_RELEASE]) patch[S_RELEASE] = ur_key_release_curve[release]; /* the pad only makes it shorter */
  return split(share_of(k, v, 0), patch + S_VOLUME);
}

/* What the controls make of a voice, as patch bytes of the core's sample voice; gives the word for VOICE_VOLUME. */
static int make_patch(const ur_kit *k, const ur_kit_voice *v, ur_u8 *patch) {
  const int *p = k->pad[v->pad], *g = k->group[v->pad / 12];
  const int cents = p[UR_PAD_PITCH] + g[UR_GROUP_PITCH] + g[UR_GROUP_TUNE] + (v->note - p[UR_PAD_ROOT_NOTE]) * 100;
  const int pitch = v->timed == 1 ? 128 * 64 : cents * 64 / 100 + 128 * 64; /* 1/64 semitones, positive; a fitted sound has the pitch of its tempo and key, see fit */
  const int release = limit(p[UR_PAD_RELEASE], 0, g[UR_GROUP_RELEASE]);
  /* A one-shot falls from the note on (behind its attack), whatever the key does: decay to nothing. 255 plays through. */
  const int falls = p[UR_PAD_PLAY_MODE] == UR_PLAY_ONESHOT && release < 255;
  int second;
  if (v->key) return make_synth(k, v, patch);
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
  const ur_u32 at = record_of(k, v);
  return k->ram[at] | k->ram[at + 1];
}

/* The core has the release of this voice: it ends. */
static int let_go(const ur_kit *k, int v) { return r32(k, record_of(k, v) + VOICE_LEVEL + 4) >> 16 == 4; }

/* The word for VOICE_VOLUME. split() wrote the volume byte into the record behind the core's back, and the core does not compare
 * that byte for its steady voices, so the key goes: without this a duck, a fade or a gate that only moves the byte is not heard. */
static void write_volume(ur_kit *k, ur_u32 record, int second, int fade) {
  w16(k, record + VOICE_VOLUME, (ur_u32)(second * fade + 64) >> 7);
  w32(k, record + VOICE_KEY, 0);
}

static void second_volume(ur_kit *k, int v, int value) {
  k->voice[v].second = value;
  write_volume(k, record_of(k, v), value, k->voice[v].fade);
}

/* The loop a sound of this length belongs in: the nearest whole number of bars; a short one, beats that fill the bar evenly, or a
 * half or a quarter of a beat. */
static ur_beats loop_of(const ur_kit *k, ur_beats span) {
  ur_beats length = UR_BEAT;
  int n;
  if (span * 4 >= k->bar * 3) return (span + k->bar / 2) / k->bar * k->bar;
  for (n = k->beats - 1; n > 0; n--) if (k->beats % n == 0 && span * 4 >= (ur_beats)n * UR_BEAT * 3) return (ur_beats)n * UR_BEAT;
  while (length > UR_BEAT / 4 && span * 4 < length * 3) length /= 2;
  return length;
}

/* How long a fitted sound is at another key. */
static ur_beats keyed(ur_beats span, int semitones) {
  static const ur_u32 up[12] = {16384, 17358, 18390, 19484, 20643, 21870, 23170, 24548, 26008, 27554, 29193, 30929}; /* 2^(n / 12) */
  const int octave = (semitones + 132) / 12 - 11;
  span = span / up[(semitones + 132) % 12] << 14;
  span = octave < 0 ? span << -octave : span >> octave;
  return span < UR_BEAT >> 24 ? UR_BEAT >> 24 : span;
}

/* How the sound of a voice lies on the clock, from the time controls of its pad. */
static void fit(ur_kit *k, int v) {
  ur_kit_voice *voice = k->voice + v;
  const int *p = k->pad[voice->pad], loops = p[UR_PAD_PLAY_MODE] == UR_PLAY_LOOP, mode = p[UR_PAD_TIME_MODE], before = voice->timed;
  const ur_beats span = voice->span;
  voice->timed = 0;
  voice->fade = 128;
  if (voice->key) return; /* a synth has no length to fit */
  if (mode == UR_TIME_BARS) { voice->span = voice->loop = (ur_beats)p[UR_PAD_BARS] * k->bar; voice->lead = 0; } /* the whole file is its bars */
  else if (mode == UR_TIME_TEMPO || (mode == UR_TIME_REVERSE && loops)) {
    const ur_beats beats = (ur_beats)voice->frames * (ur_beats)p[UR_PAD_SAMPLE_TEMPO], one = 6000u * (ur_beats)voice->rate;
    voice->span = (beats / one << 40) + ((beats % one << 25) / one << 15); /* in one step it is too much for 64 bits from 30 million frames on */
    voice->loop = loop_of(k, voice->span);
    /* Cut to its beats: a late first hit is how it was played. Only a file that is longer by its silence has silence to skip. */
    if (voice->span <= voice->loop || (voice->span - voice->loop) * 2 < voice->span / voice->frames * voice->lead) voice->lead = 0;
    /* A file is seldom cut to the frame: what is within 1/128 of the loop fills it. */
    if (loops && voice->span - voice->loop + voice->loop / 128 <= voice->loop / 64) voice->span = voice->loop;
  } else {
    if (before) { w32(k, record_of(k, v) + VOICE_POS + 12, voice->frames); w32(k, record_of(k, v) + VOICE_POS + 16, loops ? voice->frames : 0); }
    return;
  }
  voice->timed = p[UR_PAD_SLICES] ? 2 : 1;
  if (voice->timed == 1 && voice->note != p[UR_PAD_ROOT_NOTE]) { /* slices take the pitch without this */
    voice->span = keyed(voice->span, voice->note - p[UR_PAD_ROOT_NOTE]);
    voice->loop = loop_of(k, voice->span); /* an octave up it comes twice, not once and then silence */
  }
  if (voice->timed != before || voice->span != span) voice->slice = 0;
}

/* Moves the controls of a voice that sounds. Sustain stays: a one-shot that plays through would stop with a click. */
static void refresh(ur_kit *k, int v) {
  static const ur_u8 moved[] = {P_VOLUME, P_PAN, P_TRANSPOSE, P_FINE, P_DECAY, P_RELEASE};
  ur_u8 patch[UR_PATCH];
  int i;
  fit(k, v);
  second_volume(k, v, make_patch(k, k->voice + v, patch));
  if (let_go(k, v) && !k->ram[record_of(k, v) + VOICE_PATCH + P_RELEASE]) patch[P_RELEASE] = 0; /* it was cut, and does not get the release of its pad back */
  if (k->voice[v].key) { /* any control of the preset may have moved */
    for (i = 0; i < UR_PATCH; i++) if (patch[i] != k->ram[record_of(k, v) + VOICE_PATCH + (ur_u32)i]) core(k, HY_SET_PARAM, v, i, patch[i]);
    return;
  }
  for (i = 0; i < (int)sizeof moved; i++) core(k, HY_SET_PARAM, v, moved[i], patch[moved[i]]);
}

static int echoes(const ur_kit *k, int v) { const ur_u32 at = k->again_records + (ur_u32)v * VOICE_SIZE; return k->ram[at] | k->ram[at + 1]; }

/* The last beat that a pad plays again ends softly; what is in the line rings on. */
static void end_again(ur_kit *k, int v) {
  ur_kit_voice *a = k->again + v;
  if (echoes(k, v) && a->length - a->gone > SOFT) a->length = a->gone + SOFT;
}

static void cut(ur_kit *k, int v) {
  core(k, HY_SET_PARAM, v, P_RELEASE, 0);
  core(k, HY_NOTE_OFF, v, 0, 0);
  k->voice[v].held = k->voice[v].pedal = 0;
}

static ur_beats step_of(int tempo) { return ((ur_beats)tempo << 40) / (6000ull * RATE); }
static ur_beats phase_of(const ur_kit *k) { return (k->clock - k->line) % k->bar; }

int ur_init(ur_kit *k, ur_u8 *ram, ur_u32 base, ur_u32 end, int block, ur_call *call, void *host) {
  ur_u32 a[5] = {0}, punch, live;
  const ur_u32 d[3] = {0};
  static const int filters[2] = {UR_E_LOWPASS, UR_E_HIGHPASS};
  int i, n;
  memset(k, 0, sizeof *k);
  k->ram = ram; k->base = base = (base + 15) & ~15u; k->end = end; k->call = call; k->host = host;
  k->block = block = limit(block, 32, UR_MAX_BLOCK);
  for (i = 0; i < UR_PADS; i++) for (n = 0; n < UR_PAD_COUNT; n++) k->pad[i][n] = pad_range[n].start;
  for (i = 0; i < UR_GROUPS; i++) for (n = 0; n < UR_GROUP_COUNT; n++) k->group[i][n] = group_range[n].start;
  for (n = 0; n < UR_MASTER_COUNT; n++) k->master[n] = master_range[n].start;
  for (i = 0; i < UR_SYNTHS; i++) for (n = 0; n < UR_PATCH + UR_SYNTH_COUNT; n++) k->synth[i][n] = synth_range[n].start;
  for (i = 0; i < (int)(sizeof ur_synth_starts / sizeof *ur_synth_starts); i++) k->synth[ur_synth_starts[i].preset][ur_synth_starts[i].id] = ur_synth_starts[i].value;
  k->beats = 4;
  k->bar = 4 * UR_BEAT;
  k->clock = 4096 * k->bar; /* far from 0: a place before now is never below it */
  k->duck.gain = 1024;
  ur_voice_init(&k->tone, 0, 0, RATE);
  ur_voice_chain(&k->tone, 2, filters, 0);
  k->tone.row[0].now[0] = UR_ONE;
  k->tone.row[0].dead = k->tone.row[1].dead = 1; /* passes, until a control wants it */
  for (i = 0; i < 3; i++) for (n = 0; n < UR_GROUPS; n++) memcpy(k->tones[i][n].row, k->tone.row, sizeof k->tones[i][n].row);
  k->tempo = k->master[UR_MASTER_TEMPO];
  k->step = step_of(k->tempo);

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
  k->again_records = ((ur_u32)n + UR_FX_MEMORY(RATE) + 15) & ~15u;
  punch = (k->again_records + UR_VOICES * VOICE_SIZE + UR_ECHO_LENGTH(RATE) * 4 + 15) & ~15u;
  live = punch + UR_PUNCH_MEMORY;
  k->samples = k->free = live + UR_LIVE_MEMORY;
  if (k->samples > end) return 0;
  ur_fx_init(&k->fx, ram + n, RATE);
  ur_punch_init(&k->punch, ram + punch, RATE);
  ur_live_init(&k->live, ram + live);
  memset(ram + k->again_records, 0, UR_VOICES * VOICE_SIZE);
  k->echo = (short *)(void *)(ram + k->again_records + UR_VOICES * VOICE_SIZE);
  a[1] = k->work;
  call(host, HY_INIT, a, d);
  a[1] = k->send;
  call(host, HY_INIT, a, d);
  return 1;
}

static void start_at(ur_kit *k, int pad, int note, int velocity, int own);

/* A loop that plays takes another sound or trim at once, at its own place on the clock: its next press only switches it off.
 * One that is switched off, or has nothing left to play, ends: its next press starts it anew. One that was cut stays cut. */
static void reload(ur_kit *k, int v) {
  const ur_kit_voice was = k->voice[v];
  const int song = k->song, *p = k->pad[was.pad], duck[3] = {k->duck.gone, k->duck.length, k->duck.from};
  const ur_u32 frames = k->sound[p[UR_PAD_SOUND]].frames;
  const ur_u32 at = record_of(k, v), level = r32(k, at + VOICE_LEVEL);
  ur_beats pos = (ur_beats)r32(k, at + VOICE_POS) << 16 | r32(k, at + VOICE_POS + 4) >> 16; /* 1/65536 frames */
  if (let_go(k, v) && !was.held) return;
  if (was.silent || (!p[UR_PAD_SOURCE] && (ur_u32)p[UR_PAD_TRIM_START] >= frames)) {
    cut(k, v);
    k->voice[v].held = !was.silent; /* a new sound comes before its trim: the trim may still bring it back */
    return;
  }
  k->song = 1; /* neither a second press nor a wait for the bar */
  k->root = was.root;
  start_at(k, was.pad, was.note, was.velocity, v);
  k->song = song;
  k->root = 0;
  k->duck.gone = duck[0]; k->duck.length = duck[1]; k->duck.from = duck[2]; /* it is no note */
  if (!was.key && !k->voice[v].key) { /* the attack goes on from where it was, and a loop without a place on the clock from its place in time */
    w32(k, at + VOICE_LEVEL, level);
    if (!k->voice[v].timed) {
      pos = pos * (ur_u32)k->voice[v].rate / (ur_u32)was.rate % ((ur_beats)k->voice[v].frames << 16);
      w32(k, at + VOICE_POS, (ur_u32)(pos >> 16));
      w32(k, at + VOICE_POS + 4, (ur_u32)pos << 16);
    }
  }
  k->voice[v].song = was.song; k->voice[v].keys = was.keys; k->voice[v].age = was.age; k->voice[v].held = was.held;
  k->voice[v].start = was.start; k->voice[v].on = was.on;
  k->voice[v].mute = was.mute; k->voice[v].gate = was.gate;
  second_volume(k, v, split(share_of(k, k->voice + v, 0), k->ram + at + VOICE_PATCH + P_VOLUME));
}

/* The wavetables, all of them, made when the first preset asks for one: a kit without them pays nothing. It takes time (README.md), so
 * the first time belongs to loading. Without room for them the core plays a saw. They lie behind the kit in its own memory. */
static void make_waves(ur_kit *k) {
  const ur_u32 block = (k->free + 3) & ~3u, d0[3] = {0};
  ur_u32 a[5] = {0}, d[3] = {0}, size, i;
  if (k->waves || k->end - block < sizeof ur_waves + 4) return;
  memcpy(k->ram + block, ur_waves, sizeof ur_waves);
  for (i = 0; i < UR_WAVES; i++) w32(k, block + 4 + 8 * i, r32(k, block + 4 + 8 * i) + block - k->base);
  w32(k, k->base + WAVETABLES, block - k->base);
  a[0] = k->base;
  a[1] = (block + (ur_u32)sizeof ur_waves + 3) & ~3u;
  size = k->call(k->host, HY_WAVE_SIZE, a, d0);
  if (!size || a[1] >= k->end || k->end - a[1] < size) { w32(k, k->base + WAVETABLES, 0); return; }
  do d[0] = k->call(k->host, HY_WAVE_BUILD, a, d); while (d[0]);
  k->waves = a[1];
  k->free = (a[1] + size + 3) & ~3u;
  for (i = 0; i < 2; i++) { a[0] = i ? k->send : k->work; k->call(k->host, HY_WAVE_ATTACH, a, d0); }
}

void ur_set(ur_kit *k, int block, int index, int id, int value) {
  const range *r;
  int *at = values(k, block, index, id, &r), v, all = 0;
  if (!at) return;
  value = limit(value, r->low, r->high);
  if (*at == value) return;
  if (block == UR_BLOCK_PAD && id == UR_PAD_ROOT_NOTE) { /* what the pad itself started stays at the root, so the pad still ends it; a key keeps its note for its key-off */
    for (v = 0; v < UR_VOICES; v++) if (k->voice[v].pad == index && k->voice[v].root) k->voice[v].note = value;
    if (k->wait_root[index]) k->wait_note[index] = (ur_u8)value;
  }
  *at = value;
  if (block == UR_BLOCK_SYNTH && id == S_WAVE && value >= FIRST_TABLE) make_waves(k);
  if (block == UR_BLOCK_PAD && (id == UR_PAD_SOURCE || (!k->pad[index][UR_PAD_SOURCE] && (id == UR_PAD_SOUND || id == UR_PAD_TRIM_START || id == UR_PAD_TRIM_LENGTH))) && k->pad[index][UR_PAD_PLAY_MODE] == UR_PLAY_LOOP) {
    for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v) && k->voice[v].pad == index) { reload(k, v); all = 1; } /* the loop of the hand, and a key of Keys over it */
    if (all) return;
  }
  if (block == UR_BLOCK_MASTER) {
    const int live = k->fx.live;
    if (id == UR_MASTER_TEMPO && !k->runs) k->step = step_of(k->tempo = value);
    if (id == UR_MASTER_VOLUME) core(k, HY_SET_PARAM, 0, MASTER_LEVEL, value);
    ur_fx_set(&k->fx, k->master);
    if (live == k->fx.live && !(k->duck.length && (id == UR_MASTER_DUCK_SOURCE || id == UR_MASTER_DUCK_TARGETS))) return;
    all = 1; /* the sends of all groups count from now on, or no more */
  }
  for (v = 0; v < UR_VOICES; v++)
    if (sounds_on(k, v) && (all || (block == UR_BLOCK_SYNTH ? k->voice[v].key && k->pad[k->voice[v].pad][UR_PAD_SYNTH_PRESET] - 1 == index
      : (block == UR_BLOCK_PAD ? k->voice[v].pad : k->voice[v].pad / 12) == index))) refresh(k, v);
}

int ur_get(const ur_kit *k, int block, int index, int id) {
  const range *r;
  const int *at = values((ur_kit *)k, block, index, id, &r);
  return at ? *at : 0;
}

/* The address for a sound and the 0 behind it, 0 = no memory.
 * shortcut: memory is only given back all at once, by ur_clear_samples; keep a list of holes when single sounds are swapped often */
static ur_u32 take(ur_kit *k, ur_u32 frames) {
  const ur_u32 at = k->free;
  if (k->more) return k->more(k->host, frames + 1);
  if (frames >= k->end - at) return 0;
  k->free += (frames + 4) & ~3u;
  if (k->free > k->end) k->free = k->end;
  return at;
}

/* Frames before the first hit: up to an eighth of the peak of the first 60 ms. More than 30 ms is part of the rhythm. */
static ur_u32 first_hit(const ur_kit *k, ur_u32 at, ur_u32 frames, int rate) {
  const ur_u32 near = (ur_u32)rate * 60 / 1000, before = (ur_u32)rate / 2000;
  ur_u32 i;
  int peak = 0;
  for (i = 0; i < near && i < frames; i++) { const int s = (signed char)k->ram[at + i], size = s < 0 ? -s : s; if (size > peak) peak = size; }
  for (i = 0; i < near && i < frames; i++) { const int s = (signed char)k->ram[at + i]; if ((s < 0 ? -s : s) * 8 >= peak) break; }
  return !peak || i > near / 2 || i <= before ? 0 : i - before;
}

/* The same, read once for a piece of a sound: the two loops over 60 ms cost 49,000 counted instructions for each loop that started,
 * inside its first block of sound.
 * shortcut: one piece kept for a sound, so pads that play one sound with different trims or directions in turn read it again; keep
 * it by pad if that shows in a load. */
static ur_u32 lead_of(const ur_kit *k, ur_loaded *s, ur_u32 at, ur_u32 frames) {
  if (s->lead_frames != frames || s->lead_at != at) { s->lead = first_hit(k, at, frames, s->rate); s->lead_at = at; s->lead_frames = frames; }
  return s->lead;
}

ur_u32 ur_sample_frames(ur_u32 frames, int *rate, ur_u32 *step) {
  *step = 1;
  if (*rate < 1) return 0;
  while (*rate > 65535) { *rate /= 2; *step *= 2; } /* the core holds a rate in 16 bits */
  return frames / *step;
}

void ur_sample_bytes(const short *pcm, ur_u32 frames, int channels, ur_u32 step, ur_u8 *out) {
  ur_u32 i;
  for (i = 0; i < frames; i++) {
    int sum = 0;
    ur_u32 s;
    for (s = 0; s < step * (ur_u32)channels; s++) sum += pcm[i * step * (ur_u32)channels + s];
    sum = sum / (int)(step * (ur_u32)channels) + 128;
    out[i] = (ur_u8)(limit(sum, -32768, 32767) >> 8);
  }
}

int ur_load_sample(ur_kit *k, int sound, const short *pcm, ur_u32 frames, int channels, int rate) {
  ur_u32 n, at, step;
  if (sound < 1 || sound >= UR_SOUNDS || channels < 1 || channels > 2) return 0;
  n = ur_sample_frames(frames, &rate, &step);
  if (!n || !(at = take(k, n))) return 0;
  ur_sample_bytes(pcm, n, channels, step, k->ram + at);
  k->ram[at + n] = 0; /* the straight line behind the last sample */
  k->sound[sound].at = at;
  k->sound[sound].frames = n;
  k->sound[sound].rate = rate;
  k->sound[sound].back = 0;
  k->sound[sound].lead_frames = 0; /* new bytes: read here, outside the sound */
  lead_of(k, k->sound + sound, at, n);
  return 1;
}

/* All echoes end, within SOFT samples. */
static void hush(ur_kit *k) {
  int v;
  for (v = 0; v < UR_VOICES; v++) end_again(k, v);
  if (k->echo_on && !k->echo_hush) k->echo_hush = SOFT;
}

void ur_clear_samples(ur_kit *k) {
  int v;
  for (v = 0; v < UR_VOICES; v++) { w16(k, record_of(k, v), 0); w16(k, k->again_records + (ur_u32)v * VOICE_SIZE, 0); } /* silent now: their sound goes */
  hush(k);
  memset(k->sound, 0, sizeof k->sound);
  if (k->more) return; /* the sounds were not here */
  k->free = k->samples;
  if (!k->waves) return;
  k->waves = 0; /* they may lie between the sounds: made anew at the start */
  make_waves(k);
}

/* Where a sound lies backwards; made on the first call. Without the memory for it: 0. */
static ur_u32 backwards(ur_kit *k, ur_loaded *s) {
  ur_u32 i;
  if (!s->back && (s->back = take(k, s->frames)) != 0) {
    for (i = 0; i < s->frames; i++) k->ram[s->back + i] = k->ram[s->at + s->frames - 1 - i];
    k->ram[s->back + s->frames] = 0;
  }
  return s->back;
}

static int is_loop(const ur_kit *k, int v) { return k->pad[k->voice[v].pad][UR_PAD_PLAY_MODE] == UR_PLAY_LOOP; }

/* A loop the hand starts. 1 = not now: it waits for the bar, or no longer does. The first one of all gives the beat, unless a live loop plays. */
static int waits(ur_kit *k, int pad, int note, int velocity) {
  int v, beat = k->runs || k->live.state;
  for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v)) {
    if (k->voice[v].pad == pad && !k->voice[v].keys) return 0; /* it runs: the press switches it off or on */
    if (is_loop(k, v) && (!k->voice[v].silent || k->voice[v].leave)) beat = 1;
  }
  if (k->wait[pad] && k->wait_note[pad] == limit(note, 0, 127)) { k->wait[pad] = 0; return 1; }
  if (k->wait[pad]) beat = 1; /* another key: it waits on, for that one */
  if (beat) { k->wait[pad] = (ur_u8)limit(velocity, 1, 127); k->wait_note[pad] = (ur_u8)limit(note, 0, 127); k->wait_root[pad] = (ur_u8)k->root; return 1; }
  for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v) && is_loop(k, v)) cut(k, v);
  k->line = k->clock % k->bar;
  return 0;
}

/* The hand has switched the loop of a voice off: it leaves as the control Layer Out says. All ways but the echo are in the voice
 * itself, so the main effect hears them; the echo is dry. */
static void leave(ur_kit *k, int v) {
  /* What comes back after each part of a beat, so that two bars of four beats are about 45 dB; a beat too long for the line is halved. */
  static const int back[3] = {16384, 23170, 27554};
  ur_kit_voice *voice = k->voice + v, *again = k->again + v;
  const ur_u32 from = record_of(k, v), to = k->again_records + (ur_u32)v * VOICE_SIZE, step = r32(k, from + VOICE_POS + 8);
  const int way = k->master[UR_MASTER_LAYER_OUT];
  const ur_beats length = (way == UR_OUT_FADE ? k->bar : UR_BEAT) / k->step;
  ur_beats before;
  voice->leave = way + 1;
  voice->level = 1024;
  voice->gone = 0;
  voice->length = way == UR_OUT_ECHO || way == UR_OUT_CUT ? SOFT : length > 1 << 20 ? 1 << 20 : (int)length;
  voice->tape = r32(k, from + VOICE_POS);
  voice->tape_part = r32(k, from + VOICE_POS + 4);
  if (way == UR_OUT_TAPE && (!step || !voice->fade)) voice->length = 0; /* it has not begun, or is in a gap: there is nothing to stop */
  if (way != UR_OUT_ECHO || !step) return;
  if (!k->echo_on) { /* shortcut: an echo that still sounds keeps the tempo it began with, also for the layers that join it; a second line when that is heard */
    int half = 0;
    before = UR_BEAT / k->step;
    while (before > UR_ECHO_LENGTH(RATE)) { before /= 2; half++; }
    k->echo_delay = (int)before;
    k->echo_back = back[half > 2 ? 2 : half];
    k->echo_on = k->echo_new = 1;
    k->echo_at = k->echo_quiet = k->echo_low[0] = k->echo_low[1] = 0;
  }
  k->echo_hush = 0;
  *again = *voice;
  again->length = k->echo_delay;
  memcpy(k->ram + to, k->ram + from, VOICE_SIZE);
  before = (ur_beats)k->echo_delay * k->step;
  again->start += before; /* the same place a beat later */
  again->on += before;
  again->slice = 0; /* shortcut: by slices the first one, cut in two by the press, starts at its place by time and not by its own speed; the next is right */
  if (!voice->timed && !voice->key) { /* a synth has no place to go back to: it sounds on for the beat */
    const ur_beats frames = (ur_beats)voice->frames << 16, back_by = (ur_beats)k->echo_delay * step % frames;
    ur_beats at = ((ur_beats)voice->tape << 16 | voice->tape_part >> 16) % frames;
    at = at >= back_by ? at - back_by : at + frames - back_by;
    w32(k, to + VOICE_POS, (ur_u32)(at >> 16));
    w32(k, to + VOICE_POS + 4, (ur_u32)(at & 0xffff) << 16);
  }
}

/* A pad begins to sound: as the source of the sidechain it sends the targets down, from where they are. How loud it is does not
 * count. Our rule for the length: 50 ms to 1.6 s, 145 ms at 64. */
static void duck(ur_kit *k, int pad) {
  const int length = k->master[UR_MASTER_DUCK_LENGTH];
  if (pad != k->master[UR_MASTER_DUCK_SOURCE] - 1 || !k->master[UR_MASTER_DUCK_TARGETS]) return;
  k->duck.from = k->duck.gain;
  k->duck.gone = 0;
  k->duck.length = SOFT + RATE / 20 + length * length * 2 / 3;
}

/* Whether a note takes this voice of its pad. On a Loop pad a key of Keys leaves the loop of the hand alone, also one that is switched
 * off, and the hand leaves the key alone; a note of the song takes the pad. */
static int takes(const ur_kit *k, const ur_kit_voice *v, int mode, int note) {
  if (mode == UR_PLAY_LOOP) return k->keys ? v->song : k->song || !v->keys;
  return mode != UR_PLAY_KEY || v->note == note;
}

void ur_key_on(ur_kit *k, int pad, int note, int velocity) { start_at(k, pad, note, velocity, -1); }

/* Pitch of the patch a synth voice plays now, 1/64 semitones. */
static int patch_pitch(const ur_kit *k, int v) {
  const ur_u8 *patch = k->ram + record_of(k, v) + VOICE_PATCH;
  return (signed char)patch[P_TRANSPOSE] * 64 + (signed char)patch[P_FINE];
}

/* A synth voice went on to another key without a new note: from where it was it glides, as hy_note_on does it, in the Glide Time of its
 * preset. The key is in the patch here, so the way is what the patch moved. */
static void glide_from(ur_kit *k, int v, int before) {
  const ur_u32 at = record_of(k, v);
  const int moved = before - patch_pitch(k, v), now = (short)(k->ram[at + VOICE_GLIDE + 2] << 8 | k->ram[at + VOICE_GLIDE + 3]);
  const int from = limit(now + moved, -96 * 64, 96 * 64);
  if (!moved || !preset_of(k, k->voice + v)[S_GLIDE]) return;
  w16(k, at + VOICE_GLIDE, (ur_u32)from);
  w16(k, at + VOICE_GLIDE + 2, (ur_u32)from);
  w32(k, at + VOICE_GLIDE + 6, 255u * 0x808080u);
}

/* own: the voice that starts anew, -1 = look for one */
static void start_at(ur_kit *k, int pad, int note, int velocity, int own) {
  const int *p;
  ur_loaded *s;
  ur_kit_voice *voice;
  ur_u32 start, length, at;
  int v, i, mode, synth, anew;
  if (pad < 0 || pad >= UR_PADS) return;
  p = k->pad[pad];
  s = k->sound + p[UR_PAD_SOUND];
  mode = p[UR_PAD_PLAY_MODE];
  if (velocity < 1) { ur_key_off(k, pad, note); return; }
  synth = p[UR_PAD_SOURCE];
  note = limit(note, 0, 127);
  start = (ur_u32)p[UR_PAD_TRIM_START];
  if (!synth && start >= s->frames) return;
  length = (ur_u32)p[UR_PAD_TRIM_LENGTH];
  if (!length || length > s->frames - start) length = s->frames - start;
  if (mode == UR_PLAY_LOOP && !k->song && !k->due && waits(k, pad, note, velocity)) return;
  if (own < 0 && !k->keys) k->wait[pad] = 0; /* the loop that waits is the hand's: a key of Keys leaves it */

  if (p[UR_PAD_MUTE_GROUP])
    for (v = 0; v < UR_VOICES; v++)
      if (sounds_on(k, v) && k->voice[v].pad != pad && k->voice[v].pad / 12 == pad / 12 && k->pad[k->voice[v].pad][UR_PAD_MUTE_GROUP]) {
        if (mode == UR_PLAY_ONESHOT && is_loop(k, v)) k->voice[v].mute = 1; /* it runs on unheard and comes back, see go_gate */
        else cut(k, v);
      }

  /* the voice: the pad's own one (Key: the one of this note), else a silent one, else the oldest */
  for (v = own < 0 ? 0 : own; v < UR_VOICES; v++)
    if (v == own || (sounds_on(k, v) && k->voice[v].pad == pad && takes(k, k->voice + v, mode, note))) break;
  if (mode == UR_PLAY_LOOP && own < 0 && k->song && !k->keys) /* the pad is the song's now: nothing of it plays beside the note */
    for (i = v + 1; i < UR_VOICES; i++) if (sounds_on(k, i) && k->voice[i].pad == pad) cut(k, i);
  if (v < UR_VOICES && ((mode == UR_PLAY_LOOP && !k->song) || (mode == UR_PLAY_LEGATO && k->voice[v].held && !k->voice[v].key == !synth))) {
    voice = k->voice + v;
    voice->pedal = 0;
    voice->velocity = limit(velocity, 1, 127);
    if (mode == UR_PLAY_LOOP) { /* the hand has it now; another key plays on at that key */
      const int was = looped(k, voice);
      if (voice->silent) voice->on = k->clock;
      voice->silent = !voice->silent && voice->note == note;
      voice->song = 0;
      if (voice->silent) {
        if (was) voice->age = k->live_age; /* it stays under the live loop, its way out too */
        leave(k, v);
      } else { voice->leave = 0; end_again(k, v); }
    }
    if (!voice->silent) duck(k, pad);
    if (k->live.state && !voice->silent) { voice->song = k->song; voice->age = ++k->notes; } /* played over the live loop */
    voice->root = k->root;
    voice->keys = k->keys;
    voice->note = note;
    i = voice->key ? patch_pitch(k, v) : 0;
    refresh(k, v);
    if (mode == UR_PLAY_LEGATO && voice->key) glide_from(k, v, i);
    return;
  }
  if (v == UR_VOICES) for (v = 0; v < UR_VOICES && sounds_on(k, v); v++) {}
  if (v == UR_VOICES) for (v = -1, i = 0; i < UR_VOICES; i++) {
    if (k->keys && mode == UR_PLAY_LOOP && k->voice[i].pad == pad) continue; /* the loop of the hand under this key */
    if (v < 0 || k->notes - k->voice[i].age > k->notes - k->voice[v].age) v = i;
  }

  duck(k, pad);
  voice = k->voice + v;
  anew = voice->pad != pad || !voice->key; /* a glide comes from a note of the same pad only */
  voice->key = synth ? limit(BASE_NOTE + note - p[UR_PAD_ROOT_NOTE], 1, 96) : 0;
  voice->pad = pad; voice->note = note; voice->root = k->root; voice->velocity = limit(velocity, 1, 127);
  voice->held = 1; voice->pedal = 0; voice->gate = SOFT; voice->mute = 0; voice->silent = 0; voice->song = k->song; voice->keys = k->keys; voice->age = ++k->notes;
  if (looped(k, voice)) voice->gate = 0;
  voice->timed = 0;
  voice->start = voice->on = k->due ? k->from : k->clock;
  voice->leave = 0;
  at = k->base + INSTRUMENTS + (ur_u32)v * INSTRUMENT_SIZE;
  if (synth) {
    fit(k, v);
    memset(k->ram + at, 0, INSTRUMENT_SIZE);
    k->ram[at] = 1; /* the subtractive voice */
    w32(k, at + 4, PATCHES + (ur_u32)v * UR_PATCH);
    i = make_patch(k, voice, k->ram + k->base + PATCHES + v * UR_PATCH);
    if (anew) w16(k, record_of(k, v), 0);
    core(k, HY_NOTE_ON, v, v + 1, voice->key);
    w16(k, record_of(k, v) + VOICE_BEND, 0);
    voice->bend = 0;
    second_volume(k, v, i);
    return;
  }
  at = s->at + start;
  if (p[UR_PAD_TIME_MODE] == UR_TIME_REVERSE && backwards(k, s)) at = s->back + s->frames - start - length;
  voice->rate = s->rate; voice->frames = length;
  voice->lead = mode == UR_PLAY_LOOP ? lead_of(k, s, at, length) : 0;
  fit(k, v);
  start = at;
  at = k->base + INSTRUMENTS + (ur_u32)v * INSTRUMENT_SIZE;
  memset(k->ram + at, 0, INSTRUMENT_SIZE);
  w16(k, at + 2, (ur_u32)s->rate);
  w32(k, at + 4, PATCHES + (ur_u32)v * UR_PATCH);
  w32(k, at + 8, start - k->base);
  w32(k, at + 12, length);
  if (mode == UR_PLAY_LOOP) w32(k, at + 20, length);
  i = make_patch(k, voice, k->ram + k->base + PATCHES + v * UR_PATCH);
  core(k, HY_NOTE_ON, v, v + 1, BASE_NOTE);
  second_volume(k, v, i);
  w32(k, record_of(k, v) + VOICE_POS, voice->lead);
  w32(k, record_of(k, v) + VOICE_POS + 8, 0); /* the way of the sound before */
}

/* The key of a voice is up, and no pedal holds it. */
static void let_up(ur_kit *k, int v) {
  const int pad = k->voice[v].pad;
  k->voice[v].held = k->voice[v].pedal = 0;
  /* release 255 plays through in every mode */
  if (sounds_on(k, v) && (k->voice[v].key || k->pad[pad][UR_PAD_RELEASE] < 255 || k->group[pad / 12][UR_GROUP_RELEASE] < 255)) core(k, HY_NOTE_OFF, v, 0, 0);
}

void ur_sustain(ur_kit *k, int on) {
  int v;
  k->sustain = on != 0;
  if (!on) for (v = 0; v < UR_VOICES; v++) if (k->voice[v].pedal) let_up(k, v);
}

void ur_key_off(ur_kit *k, int pad, int note) {
  int v, mode;
  if (pad < 0 || pad >= UR_PADS) return;
  mode = k->pad[pad][UR_PAD_PLAY_MODE];
  if (mode == UR_PLAY_LOOP) /* a loop the song started ends with the song's note; the hand's runs on */
    for (v = 0; v < UR_VOICES; v++) if (k->voice[v].song && !k->voice[v].keys == !k->keys && k->voice[v].pad == pad && sounds_on(k, v)) { cut(k, v); k->voice[v].song = 0; }
  if (mode == UR_PLAY_LOOP) return;
  for (v = 0; v < UR_VOICES; v++)
    if ((mode != UR_PLAY_ONESHOT || k->voice[v].key) && k->voice[v].held && (!k->keys || k->voice[v].keys) && /* a synth has no end of its own: the key ends it as One-shot too */ k->voice[v].pad == pad && k->voice[v].note == note) {
      if (k->sustain && !k->voice[v].song && sounds_on(k, v)) k->voice[v].pedal = 1;
      else let_up(k, v);
    }
}

void ur_keys_on(ur_kit *k, int pad, int note, int velocity) {
  k->song = k->keys = 1;
  ur_key_on(k, pad, note, velocity);
  k->song = k->keys = 0;
}
void ur_keys_off(ur_kit *k, int pad, int note) {
  k->keys = 1;
  ur_key_off(k, pad, note);
  k->keys = 0;
}

/* A pad alone plays its sound as it is: at the root note. A loop that runs is switched off, whatever its key. */
void ur_note_on(ur_kit *k, int pad, int velocity) {
  int v, note;
  if (pad < 0 || pad >= UR_PADS) return;
  note = k->pad[pad][UR_PAD_ROOT_NOTE];
  k->root = 1;
  for (v = 0; v < UR_VOICES; v++)
    if (sounds_on(k, v) && k->voice[v].pad == pad && is_loop(k, v) && !k->voice[v].silent && !k->voice[v].keys) { note = k->voice[v].note; k->root = k->voice[v].root; }
  ur_key_on(k, pad, note, velocity);
  k->root = 0;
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
  k->root = 1;
  if (pad >= 0 && pad < UR_PADS) ur_song_key_on(k, pad, k->pad[pad][UR_PAD_ROOT_NOTE], velocity);
  k->root = 0;
}

int ur_sounding(ur_kit *k, int first) {
  int v, bits = 0;
  for (v = 0; v < UR_VOICES; v++)
    if (sounds_on(k, v) && !k->voice[v].silent && k->voice[v].pad >= first && k->voice[v].pad < first + 12) bits |= 1 << (k->voice[v].pad - first);
  return bits;
}

int ur_waiting(const ur_kit *k, int first) {
  int i, bits = 0;
  for (i = 0; i < 12; i++) if (k->wait[first + i]) bits |= 1 << i;
  return bits;
}

void ur_clock(ur_kit *k, ur_beats phase, int tempo, int beats, int sure) {
  long long way;
  int v;
  tempo = limit(tempo, 100, 30000);
  beats = limit(beats, 1, 16);
  if (beats != k->beats) {
    k->line = (k->clock - phase_of(k) % ((ur_beats)beats * UR_BEAT)) % ((ur_beats)beats * UR_BEAT);
    k->beats = beats;
    k->bar = (ur_beats)beats * UR_BEAT;
    for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v)) fit(k, v);
  }
  if (!k->runs || tempo != k->tempo) k->loose = 1;
  k->step = step_of(k->tempo = tempo);
  way = (long long)(phase % k->bar) - (long long)phase_of(k);
  if (way > (long long)(k->bar / 2)) way -= (long long)k->bar;
  if (way < -(long long)(k->bar / 2)) way += (long long)k->bar;
  if (!k->runs || (sure && (k->loose || way > (long long)k->step * (RATE * 15 / 1000) || -way > (long long)k->step * (RATE * 15 / 1000)))) {
    k->clock += (ur_beats)way;
    k->owed = 0;
    k->loose = !sure;
    for (v = 0; v < UR_VOICES; v++) if (!is_loop(k, v)) k->voice[v].start += (ur_beats)way; /* only the loops belong to the bar */
  } else if (sure) k->owed = way / 8; /* the player's own jitter; what stays is caught up within a few beats */
  k->runs = 1;
}

void ur_song_stop(ur_kit *k) {
  int v;
  k->runs = 0;
  k->owed = 0;
  k->step = step_of(k->tempo = k->master[UR_MASTER_TEMPO]);
  for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v) && (k->voice[v].song || !is_loop(k, v))) cut(k, v);
}

void ur_all_off(ur_kit *k) {
  int v;
  memset(k->wait, 0, sizeof k->wait);
  memset(k->press, 0, sizeof k->press);
  k->sustain = 0;
  ur_live_set(&k->live, UR_LIVE_OFF);
  hush(k);
  for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v)) cut(k, v);
}

/* `way` of `span` as a place in `frames`; *part is its fraction, 16 bits. */
static ur_u32 place_of(ur_beats way, ur_u32 frames, ur_beats span, ur_u32 *part) {
  const int less = span >> 55 ? 26 : span >> 49 ? 20 : 14; /* 512 beats and more: `at` must stay in 64 bits */
  const ur_beats whole = span >> less, at = (way >> less) * frames;
  *part = (ur_u32)(((at % whole) << 16) / whole);
  return (ur_u32)(at / whole);
}

/* Puts a fitted voice where the clock says it is, before each block: nothing adds up, so nothing drifts. Gives the samples
 * until something happens to it, at most `most`. `pace` is the clock's way in one sample. */
static int place(ur_kit *k, ur_kit_voice *voice, ur_u32 record, ur_beats pace, int most) {
  const ur_u32 at = record + VOICE_POS;
  const int loops = k->pad[voice->pad][UR_PAD_PLAY_MODE] == UR_PLAY_LOOP;
  ur_beats way, next = 0;
  ur_u32 pos, part = 0, step, end = voice->frames;
  int fade = 128;
  if (!voice->timed || !(k->ram[record] | k->ram[record + 1])) return most;
  if (voice->start > k->clock) voice->start = loops ? voice->start - ((voice->start - k->clock) / voice->loop + 1) * voice->loop : k->clock;
  way = k->clock - voice->start;
  if (voice->timed == 1) {
    const ur_beats far = pace * voice->frames;
    ur_beats wide = far >> 52 ? far / (voice->span >> 16) : (far << 12) / (voice->span >> 4);
    step = wide < 1 ? 1 : wide > 1024u << 16 ? 1024u << 16 : (ur_u32)wide;
    w32(k, at + 8, step);
    w32(k, at + 20, 0); /* the pitch this step is for, so the core keeps it */
    if (!loops) return most;
    way %= voice->loop;
    pos = place_of(way, voice->frames, voice->span, &part) + voice->lead;
    if (voice->span == voice->loop) { if (pos >= end) pos -= end; w32(k, at + 16, end); }
    else if (voice->span > voice->loop) {
      ur_u32 rest;
      end = voice->lead + place_of(voice->loop, voice->frames, voice->span, &rest);
      if (end > voice->frames) end = voice->frames;
      if (pos >= end) pos = end - 1;
      w32(k, at + 16, end - voice->lead);
    } else { /* shorter than its loop: silence until the next one */
      next = voice->loop - way;
      if (pos > end) pos = end;
      w32(k, at + 16, end);
    }
  } else {
    const ur_u32 count = (ur_u32)k->pad[voice->pad][UR_PAD_SLICES];
    const ur_beats slot = voice->span / count;
    const ur_u32 round = loops ? (ur_u32)(way / voice->loop) : 0;
    ur_u32 index;
    if (loops) way %= voice->loop;
    index = (ur_u32)(way / slot);
    if (index >= count) {
      if (!loops) { cut(k, (int)(voice - k->voice)); return most; }
      index = count; /* behind the last slice */
    }
    step = r32(k, at + 8);
    next = index < count ? (index + 1) * slot - way : voice->loop - way;
    if (loops && next > voice->loop - way) next = voice->loop - way;
    pos = r32(k, at);
    if (voice->slice != round * (count + 1) + index + 1) {
      voice->slice = round * (count + 1) + index + 1;
      if (index < count) {
        const ur_u32 from = (ur_u32)((ur_beats)voice->frames * index / count);
        voice->slice_end = voice->lead + (ur_u32)((ur_beats)voice->frames * (index + 1) / count);
        if (voice->slice_end > voice->frames) voice->slice_end = voice->frames;
        pos = voice->lead + from + place_of(way - index * slot, voice->slice_end - voice->lead - from, slot, &part);
      } else pos = voice->slice_end;
      w32(k, at, pos);
      w32(k, at + 4, part << 16);
    }
    /* A slice that is over before its time lets the voice run on unheard. Behind the last frame the core goes back to the first one,
     * which would sound before its beat: the voice stays at the end. */
    else if (pos < voice->slice_at) w32(k, at, pos = voice->slice_end);
    voice->slice_at = pos;
    w32(k, at + 16, voice->frames);
    end = voice->slice_end;
    if (!step || step > 1024u << 16) step = (ur_u32)(((ur_beats)voice->rate << 16) / RATE); /* a new voice: the core has not worked it out */
  }
  if (next) {
    const ur_u32 left = pos < end ? (ur_u32)(((ur_beats)(end - pos) << 16) / step) : 0, until = (ur_u32)(next / pace) + 1;
    if (until < (ur_u32)most) most = (int)((until + 3) & ~3u);
    if (until > left + 16 || (!left && !voice->fade)) { /* a gap: the sound goes down in its last 4 ms, and stays down up to the next one */
      if (left < 4) fade = 0;
      else { fade = left < 128 ? (int)left : 128; if (left < (ur_u32)most) most = (int)(left & ~3u); }
    }
    if (!fade && voice->timed == 1) { pos = voice->lead; part = 0; }
    end = voice->frames;
  }
  if (voice->timed == 1) { w32(k, at, pos); w32(k, at + 4, part << 16); }
  w32(k, at + 12, end);
  if (fade != voice->fade) { voice->fade = fade; write_volume(k, record, voice->second, fade); }
  return most;
}

/* One block of the sidechain. Down to nothing in 4.5 ms and back up: Shape 0 comes back at once and then slowly, 128 in a straight
 * line, 255 stays down and comes back late. The box's own curve and depth are not known. */
static int go_duck(ur_kit *k, int most) {
  const int shape = k->master[UR_MASTER_DUCK_SHAPE], rest = k->duck.length - k->duck.gone;
  int v, step = SOFT_STEP;
  if (!k->duck.length) return most;
  if (rest <= 0) k->duck.gain = 1024;
  else if (k->duck.gone < SOFT) k->duck.gain = k->duck.from * limit(SOFT - SOFT_STEP - k->duck.gone, 0, SOFT) / SOFT;
  else {
    const int all = k->duck.length - SOFT, t = (all - rest) * 1024 / all, u = 1024 - t;
    const int early = 1024 - ((u * u >> 10) * u >> 10), late = (t * t >> 10) * t >> 10;
    k->duck.gain = shape < 128 ? early + (t - early) * shape / 128 : t + (late - t) * (shape - 128) / 127;
    step = limit(all / 64 & ~15, 32, 128);
  }
  for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v) && ducked(k, k->voice + v))
    second_volume(k, v, split(share_of(k, k->voice + v, 0), k->ram + record_of(k, v) + VOICE_PATCH + P_VOLUME));
  if (rest <= 0) { k->duck.length = 0; return most; }
  return most > step ? step : most;
}

void ur_pressure(ur_kit *k, int pad, int value) {
  int i, v;
  for (i = 0; i < UR_PADS; i++) if (pad < 0 || i == pad) k->press[i] = (ur_u8)limit(value, 0, 255);
  for (v = 0; v < UR_VOICES; v++) if (k->voice[v].key && sounds_on(k, v) && (pad < 0 || k->voice[v].pad == pad)) refresh(k, v);
}
void ur_modulation(ur_kit *k, int group, int value) {
  int i;
  for (i = 0; i < UR_GROUPS; i++) if (group < 0 || i == group) k->wheel[i] = limit(value, 0, 255);
}
void ur_bend(ur_kit *k, int value) { value = limit(value, -8192, 8191); k->bend = value < 0 ? value / 64 : (value + 1) / 64; }

/* One block of bend, vibrato and pressure on the pitch. Full vibrato is half a semitone each way, 5.5 times a second: our choice.
 * With `timed` 1 the clock gives the speed, and the core keeps that only while nothing is added to the pitch. */
static int go_bend(ur_kit *k, int most) {
  const int x = (int)(k->sway >> 22) - 512, wave = x * (512 - (x < 0 ? -x : x)) / 256; /* near a sine, -256 to 256 */
  int v;
  for (v = 0; v < UR_VOICES; v++) if (sounds_on(k, v)) {
    ur_kit_voice *voice = k->voice + v;
    const int group = voice->pad / 12, depth = voice->timed == 1 ? 0 : limit(k->group[group][UR_GROUP_MODULATION] + k->wheel[group], 0, 255);
    int to = voice->timed == 1 ? 0 : k->bend + depth * wave / 2040;
    if (voice->key) to += preset_of(k, voice)[UR_PATCH + UR_SYNTH_PRESSURE_TO_PITCH] * k->press[voice->pad] / 255 * 64 / 100;
    if (depth && most > 128) most = 128;
    if (to == voice->bend || (voice->leave == 1 + UR_OUT_TAPE && !voice->key)) continue; /* the tape has the speed of a sample */
    voice->bend = to;
    w16(k, record_of(k, v) + VOICE_BEND, (ur_u32)to);
  }
  return most;
}

/* A One-shot of the mute group of this pad sounds. */
static int muted(const ur_kit *k, int pad) {
  int v;
  for (v = 0; v < UR_VOICES; v++) {
    const int other = k->voice[v].pad, *p = k->pad[other];
    if (sounds_on(k, v) && other != pad && other / 12 == pad / 12 && p[UR_PAD_MUTE_GROUP] && p[UR_PAD_PLAY_MODE] == UR_PLAY_ONESHOT) return k->pad[pad][UR_PAD_MUTE_GROUP];
  }
  return 0;
}

/* One block of what keeps a voice silent while its place runs on. A loop under a One-shot of its mute group is back at the first half
 * beat after that has ended. Time is the share of the sample that sounds: a loop is silent for the rest of its round, which keeps
 * its length; any other voice ends. Down and up in 4.5 ms; a new round starts at once, as after a gap. */
enum { GATE_STEP = 8 };
static int go_gate(ur_kit *k, ur_kit_voice *voice, ur_u32 record, ur_beats pace, int most) {
  const int share = voice->key ? 255 : k->group[voice->pad / 12][UR_GROUP_TIME];
  int shut;
  if (!(k->ram[record] | k->ram[record + 1])) return most;
  if (voice->mute == 1 && !muted(k, voice->pad)) {
    const ur_beats half = UR_BEAT / 2, way = phase_of(k) % half, until = (half - way) / pace + 1;
    if (way < UR_BEAT / 200) voice->mute = 2;
    else if (until < (ur_beats)most) most = (int)((until + 3) & ~3ull);
  }
  shut = voice->mute == 1;
  if (looped(k, voice)) { shut = 1; if (!voice->mute) voice->mute = 2; }
  if (share < 255) {
    const ur_u32 at = r32(k, record + VOICE_POS), step = r32(k, record + VOICE_POS + 8), frames = voice->frames;
    const ur_u32 gone = at < voice->lead ? at + frames - voice->lead : at - voice->lead, stop = (ur_u32)((ur_beats)frames * (ur_u32)(share + 1) >> 8);
    const ur_u32 to = gone < stop ? at + stop - gone : at < voice->lead ? voice->lead : r32(k, record + VOICE_POS + 12);
    const ur_beats left = step && to > at ? ((ur_beats)(to - at) << 16) / step : (ur_beats)most;
    int here = gone < stop;
    if (here && left < 4) here = 0;
    else if (left < (ur_beats)most) most = here ? (int)(left & ~3ull) : (int)((left + 4) & ~3ull);
    if (!here) {
      if (k->pad[voice->pad][UR_PAD_PLAY_MODE] != UR_PLAY_LOOP) { /* never an echo: those are loops */
        const int v = (int)(voice - k->voice);
        if (!let_go(k, v) || k->ram[record + VOICE_PATCH + P_RELEASE]) cut(k, v);
        return most;
      }
      shut = 1;
    }
  }
  if (shut) voice->gate = limit(voice->gate - GATE_STEP, 0, SOFT);
  else voice->gate = voice->mute ? limit(voice->gate + GATE_STEP, 0, SOFT) : SOFT;
  if (!shut && voice->gate == SOFT) voice->mute = 0;
  return voice->gate > 0 && voice->gate < SOFT && most > GATE_STEP ? GATE_STEP : most;
}

/* One block of the way out: the level, and with Tape Stop the speed. `own` keeps the voice's own place while the tape has the record. */
typedef struct { ur_u32 at[6]; } ur_place;
static int go_out(ur_kit *k, int v, int most) {
  ur_kit_voice *voice = k->voice + v;
  const ur_u32 record = record_of(k, v);
  const int rest = voice->length - voice->gone;
  if (!sounds_on(k, v)) voice->leave = 0; /* its sound was taken away: nothing leaves any more */
  if (!voice->leave) return most;
  if (rest <= 0) voice->leave = 0;
  else if (voice->leave == 1 + UR_OUT_FADE) { const int x = rest * 1024 / voice->length; voice->level = x * x >> 10; }
  else if (voice->leave == 1 + UR_OUT_TAPE) {
    voice->level = rest * 4 < voice->length ? rest * 4 * 256 / voice->length * 4 : 1024;
    voice->fade = 128;
    if (most > 128) most = 128;
  } else {
    voice->level = (rest - SOFT_STEP) * 1024 / SOFT;
    if (most > SOFT_STEP) most = SOFT_STEP;
  }
  voice->second = split(share_of(k, voice, 0), k->ram + record + VOICE_PATCH + P_VOLUME);
  write_volume(k, record, voice->second, voice->fade);
  return most;
}

static void tape_in(ur_kit *k, int v, ur_place *own) {
  ur_kit_voice *voice = k->voice + v;
  const ur_u32 at = record_of(k, v) + VOICE_POS;
  ur_u32 *o = own->at;
  ur_beats way;
  int i;
  if (voice->key) { /* four octaves down on the way. shortcut: in a straight line, a tape falls faster to the end; a curve when that is heard */
    w16(k, record_of(k, v) + VOICE_BEND, (ur_u32)(voice->bend - voice->gone / 8 * (48 * 64) / (voice->length / 8 + 1)));
    return;
  }
  for (i = 0; i < 6; i++) o[i] = r32(k, at + 4 * (ur_u32)i);
  w32(k, at, voice->tape);
  w32(k, at + 4, voice->tape_part);
  w32(k, at + 8, (ur_u32)((ur_beats)o[2] * (ur_u32)(voice->length - voice->gone) / (ur_u32)voice->length) | 1);
  w32(k, at + 12, voice->frames);
  w32(k, at + 16, voice->frames);
  /* where its own place is after this block, as the core counts it */
  way = ((ur_beats)o[0] << 16 | o[1] >> 16) + (ur_beats)o[2] * (ur_u32)k->made;
  while (o[4] && way >> 16 >= o[3] && way >> 16 >= o[4]) way -= (ur_beats)o[4] << 16;
  o[0] = (ur_u32)(way >> 16);
  o[1] = (ur_u32)(way & 0xffff) << 16;
}
static void tape_out(ur_kit *k, int v, const ur_place *own) {
  const ur_u32 at = record_of(k, v) + VOICE_POS;
  int i;
  if (k->voice[v].key) { w16(k, record_of(k, v) + VOICE_BEND, (ur_u32)k->voice[v].bend); return; }
  k->voice[v].tape = r32(k, at);
  k->voice[v].tape_part = r32(k, at + 4);
  for (i = 0; i < 6; i++) w32(k, at + 4 * (ur_u32)i, own->at[i]);
}

/* One block of a voice that plays its last beat again. */
static int go_again(ur_kit *k, int v, ur_beats pace, int most) {
  ur_kit_voice *a = k->again + v;
  const ur_u32 record = k->again_records + (ur_u32)v * VOICE_SIZE;
  const int rest = a->length - a->gone, *p = k->pad[a->pad];
  int soft = (a->gone + SOFT_STEP) * 2; /* in twice as fast, so that a hit stays one */
  if (!echoes(k, v)) return most;
  if (rest <= 0 || p[UR_PAD_PLAY_MODE] != UR_PLAY_LOOP || (a->timed == 2 && !p[UR_PAD_SLICES])) { w16(k, record, 0); return most; }
  most = go_gate(k, a, record, pace, place(k, a, record, pace, most));
  if (rest > SOFT && most > rest - SOFT) most = (rest - SOFT + 3) & ~3;
  if (rest - SOFT_STEP < soft) soft = rest - SOFT_STEP;
  if (soft < SOFT && most > SOFT_STEP) most = SOFT_STEP;
  a->level = k->clock < a->on ? 0 : limit(soft, 0, SOFT) * 1024 / SOFT; /* what nobody heard has no echo */
  a->second = split(gain_of(k, a), k->ram + record + VOICE_PATCH + P_VOLUME);
  write_volume(k, record, a->second, a->fade);
  return most;
}

/* The pads that wait for the bar, when it is here. */
static void start_waiting(ur_kit *k) {
  const ur_beats phase = phase_of(k);
  int pad;
  if (phase >= UR_BEAT / 200) return;
  k->from = k->clock - phase;
  k->due = 1;
  for (pad = 0; pad < UR_PADS; pad++) if (k->wait[pad]) {
    const int velocity = k->wait[pad];
    k->wait[pad] = 0; /* also when the pad has no sound any more */
    k->root = k->wait_root[pad];
    ur_key_on(k, pad, k->wait_note[pad], velocity);
  }
  k->root = 0;
  k->due = 0;
}

/* With `both` the voices go into the second work memory too, at the levels send_levels has put there. */
static void mix_core(ur_kit *k, ur_u32 work, ur_u32 out, int both) {
  const ur_u32 line = (ur_u32)((k->block + 15) & ~15);
  ur_u32 a[5], d[3];
  int i;
  a[0] = work;
  for (i = 0; i < 4; i++) a[i + 1] = out + (ur_u32)i * line;
  d[0] = k->send; d[1] = k->send_out; d[2] = line;
  k->call(k->host, both ? HY_MIX_TWO : HY_MIX_BLOCK, a, d);
}

static void mix(ur_kit *k, ur_u32 work, ur_u32 out, int both, int bank);

/* A Paula pair as 14 bit. side 0 = left: lines 0 and 3; right: 1 and 2. */
static int read14(const ur_u8 *high, const ur_u8 *low) { return (signed char)*high * 64 + *low; }

/* The levels of the voices with a send, for the core to mix them into the effect too. Gives 0 when no voice has a send. */
static int send_levels(ur_kit *k) {
  int v, fed = 0;
  if (!k->fx.live) return 0;
  for (v = 0; v < UR_VOICES; v++) {
    const ur_u32 record = VOICE_RECORDS + (ur_u32)v * VOICE_SIZE, to = k->send + record;
    const int gain = sounds_on(k, v) ? share_of(k, k->voice + v, 1) : 0;
    if (!gain) { w16(k, to, 0); continue; }
    w16(k, to, 1);
    write_volume(k, to, split(gain, k->ram + to + VOICE_PATCH + P_VOLUME), k->voice[v].fade);
    fed = 1;
  }
  return fed;
}

/* Effect Solo: what is still heard of all that is not the effect, `i` samples into the block, SOFT = all. */
static int beside(const ur_kit *k, int solo, int i) { return SOFT - limit(solo ? k->solo + i + 1 : k->solo - i - 1, 0, SOFT); }

/* The echo of the layers that left, added to left and right: their last beat, and the line with its repeats, each softer and duller.
 * It borrows the work memory of the sends, which send_levels fills anew for each block. */
static void mix_echo(ur_kit *k, short *left, short *right, int solo) {
  const ur_u32 line = (ur_u32)((k->block + 15) & ~15);
  const signed char *high = (const signed char *)k->ram + k->send_out;
  const ur_u8 *low = k->ram + k->send_out;
  int v, i, c, fed = 0, sound = 0;
  for (v = 0; v < UR_VOICES; v++) {
    const ur_u32 to = k->send + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE;
    if (echoes(k, v)) { memcpy(k->ram + to, k->ram + k->again_records + (ur_u32)v * VOICE_SIZE, VOICE_SIZE); fed = 1; }
    else w16(k, to, 0);
  }
  if (fed) mix(k, k->send, k->send_out, 0, 2);
  for (v = 0; v < UR_VOICES; v++) if (echoes(k, v)) {
    memcpy(k->ram + k->again_records + (ur_u32)v * VOICE_SIZE, k->ram + k->send + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE, VOICE_SIZE);
    k->again[v].gone += k->made;
  }
  for (i = 0; i < k->made; i++) {
    const int heard = beside(k, solo, i);
    for (c = 0; c < 2; c++) {
      short *at = k->echo + 2 * k->echo_at + c, *out = (c ? right : left) + i;
      const int in = !fed ? 0 : c ? high[line + (ur_u32)i] * 64 + low[2 * line + (ur_u32)i] : high[i] * 64 + low[3 * line + (ur_u32)i];
      int y;
      k->echo_low[c] += ((k->echo_new ? 0 : *at * 256) - k->echo_low[c]) * 3 >> 2; /* 6 kHz, each time round */
      y = limit((in * 45875 + k->echo_low[c] / 256 * k->echo_back) / 32768, -32767, 32767); /* the last beat 3 dB down; the line has twice the size */
      *at = (short)y;
      sound |= y;
      y /= 2;
      if (heard < SOFT) y = y * heard / SOFT;
      *out = (short)(*out + (k->echo_hush ? y * k->echo_hush / SOFT : y));
    }
    if (++k->echo_at == k->echo_delay) k->echo_at = k->echo_new = 0;
    if (k->echo_hush && !--k->echo_hush) { k->echo_on = 0; break; }
  }
  k->echo_quiet = fed || sound ? 0 : k->echo_quiet + k->made;
  if (k->echo_quiet > k->echo_delay) k->echo_on = 0;
}

#define KNEE 5792
/* The effect onto the sound. Above -3 dB the sum bends towards full scale and never reaches it; the sound alone, which the
 * core has bent already, stays as it is. */
static void add_loud(ur_u8 *high, ur_u8 *low, int wet) {
  const int dry = read14(high, low), sum = dry + wet, size = sum < 0 ? -sum : sum;
  int knee = dry < 0 ? -dry : dry, y = size;
  if (!wet) return;
  if (knee < KNEE) knee = KNEE;
  if (knee > 8191) knee = 8191;
  if (size > knee) y = knee + (size - knee) * (8191 - knee) / (size - knee + 8192 - knee);
  if (sum < 0) y = -y;
  *high = (ur_u8)(y >> 6);
  *low = (ur_u8)(y & 63);
}
#ifdef UR_FX_ASM /* the loop of add() at full level by hand for the 68060, ../amiga/tg_fx.s: the same bits; it comes here for a loud sum */
void tg_add(ur_u8 *high, ur_u8 *low, const short *effect, int n, void (*loud)(ur_u8 *high, ur_u8 *low, int wet));
#endif
static void add(ur_u8 *high, ur_u8 *low, const short *effect, int level, int n) {
#ifdef UR_FX_ASM
  if (level == 256) { tg_add(high, low, effect, n, add_loud); return; }
#endif
  for (; n > 0; n--, high++, low++) {
    const int wet = level == 256 ? *effect++ : *effect++ * level / 256, sum = read14(high, low) + wet;
    if ((ur_u32)(sum + KNEE) > 2 * KNEE) { add_loud(high, low, wet); continue; }
    *high = (ur_u8)(sum >> 6);
    *low = (ur_u8)(sum & 63);
  }
}

void ur_punch(ur_kit *k, int punch, int pressure) { ur_punch_set(&k->punch, punch, pressure); }

/* Before the first block of a live loop: what sounds now is in it. */
static void caught(ur_kit *k) { if (k->live.state == UR_LIVE_ON && !k->live.loop) k->live_age = k->notes; }
void ur_live(ur_kit *k, int state) { ur_live_set(&k->live, state); caught(k); }
void ur_live_window(ur_kit *k, int size, int start) { ur_live_piece(&k->live, size, start); }

/* The output as two sides of 14 bit, and back. */
#ifdef UR_FX_ASM /* by hand for the 68060, ../amiga/tg_fx.s: the same bits */
void tg_unpack(const ur_u8 *high, const ur_u8 *low, short *to, int n);
static void unpack(const ur_u8 *out, ur_u32 line, short *left, short *right, int n) {
  tg_unpack(out, out + 3 * line, left, n);
  tg_unpack(out + line, out + 2 * line, right, n);
}
#else
static void unpack(const ur_u8 *out, ur_u32 line, short *left, short *right, int n) {
  int i;
  for (i = 0; i < n; i++) { left[i] = (short)read14(out + i, out + 3 * line + i); right[i] = (short)read14(out + line + i, out + 2 * line + i); }
}
#endif
static void pack(ur_u8 *out, ur_u32 line, const short *left, const short *right, int n) {
  int i;
  for (i = 0; i < n; i++) {
    out[i] = (ur_u8)(left[i] >> 6); out[3 * line + i] = (ur_u8)(left[i] & 63);
    out[line + i] = (ur_u8)(right[i] >> 6); out[2 * line + i] = (ur_u8)(right[i] & 63);
  }
}

/* The filters of a group on one of its mixes, in place. A control at its neutral value has no filter. Low Pass goes from open down to 115 Hz,
 * High Pass up to 5 kHz: our choice. */
static void tone(ur_kit *k, ur_tone *t, const int *g, short *left, short *right, int n) {
  static const int open[2] = {UR_ONE, 0};
  short wet[2][UR_MAX_BLOCK];
  int i, on = 0, held[2];
  t->row[0].base[0] = 2500 + g[UR_GROUP_LOW_PASS] * 7500 / 255;
  t->row[1].base[0] = g[UR_GROUP_HIGH_PASS] * 8000 / 255;
  for (i = 0; i < 2; i++) {
    held[i] = t->row[i].base[0] != open[i] || t->row[i].now[0] != open[i];
    if (held[i] && t->row[i].dead) { memset(t->row[i].f, 0, sizeof t->row[i].f); t->row[i].dead = 0; }
    on |= held[i];
  }
  for (i = 0; i < n; i++) { wet[0][i] = (short)(left[i] * 2); wet[1][i] = (short)(right[i] * 2); }
  memcpy(k->tone.row, t->row, sizeof t->row);
  ur_voice_render(&k->tone, wet[0], wet[1], wet[0], wet[1], n);
  memcpy(t->row, k->tone.row, sizeof t->row);
  for (i = 0; i < n; i++) {
    t->mix = limit(t->mix + (on ? 1 : -1), 0, SOFT);
    left[i] = (short)(left[i] + (wet[0][i] / 2 - left[i]) * t->mix / SOFT);
    right[i] = (short)(right[i] + (wet[1][i] / 2 - right[i]) * t->mix / SOFT);
  }
  for (i = 0; i < 2; i++) if (!held[i] && (on || !t->mix)) t->row[i].dead = 1;
}

/* The voices of a work memory into its output. A group with Low Pass or High Pass goes through the core on its own, then through its filters,
 * and onto the rest; without one there is a single way. bank: 0 the kit, with `both` 1 is its send; 2 the echo. */
static void mix(ur_kit *k, ur_u32 work, ur_u32 out, int both, int bank) {
  const ur_u32 line = (ur_u32)((k->block + 15) & ~15);
  const ur_kit_voice *voice = bank == 2 ? k->again : k->voice;
  short left[UR_MAX_BLOCK], right[UR_MAX_BLOCK], bus[2][2][UR_MAX_BLOCK];
  ur_u32 on[UR_VOICES], width[UR_VOICES];
  int g, i, v, live = 0;
  for (g = 0; g < UR_GROUPS; g++) if (k->group[g][UR_GROUP_LOW_PASS] < 255 || k->group[g][UR_GROUP_HIGH_PASS] || k->tones[bank][g].mix) live |= 1 << g;
  if (!live) { mix_core(k, work, out, both); return; }
  memset(bus, 0, sizeof bus);
  for (g = 0; g <= UR_GROUPS; g++) { /* the last way is for all groups without a filter, and stays in the output */
    if (g < UR_GROUPS && !(live >> g & 1)) continue;
    for (v = 0; v < UR_VOICES; v++) {
      const ur_u32 at = work + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE;
      const int of = voice[v].pad / 12;
      on[v] = 0;
      if (g < UR_GROUPS ? of == g : !(live >> of & 1)) continue;
      on[v] = (ur_u32)k->ram[at] << 8 | k->ram[at + 1];
      width[v] = r32(k, at + VOICE_WIDTH);
      w16(k, at, 0);
    }
    mix_core(k, work, out, both);
    for (v = 0; v < UR_VOICES; v++) if (on[v]) {
      const ur_u32 at = work + VOICE_RECORDS + (ur_u32)v * VOICE_SIZE;
      w16(k, at, on[v]);
      w32(k, at + VOICE_WIDTH, width[v]);
    }
    for (i = 0; g < UR_GROUPS && i <= both; i++) {
      unpack(k->ram + (i ? k->send_out : out), line, left, right, k->made);
      tone(k, k->tones[bank + i] + g, k->group[g], left, right, k->made);
      for (v = 0; v < k->made; v++) { bus[i][0][v] = (short)(bus[i][0][v] + left[v]); bus[i][1][v] = (short)(bus[i][1][v] + right[v]); }
    }
  }
  for (i = 0; i <= both; i++) {
    ur_u8 *to = k->ram + (i ? k->send_out : out);
    add(to, to + 3 * line, bus[i][0], 256, k->made);
    add(to + line, to + 2 * line, bus[i][1], 256, k->made);
  }
}

/* One block, or its first part. Its four Paula channels stand behind each other, each on a multiple of 16 bytes: 0 left, 1 right (high bytes,
 * volume 64), 2 right, 3 left (low six bits, volume 1). */
ur_u32 ur_render(ur_kit *k) {
  const ur_u32 line = (ur_u32)((k->block + 15) & ~15);
  const int level = k->master[UR_MASTER_VOLUME] + (k->master[UR_MASTER_VOLUME] >> 7); /* 256 = 1, as the core */
  ur_u8 *out = k->ram + k->out;
  short left[UR_MAX_BLOCK], right[UR_MAX_BLOCK], all[2][UR_MAX_BLOCK];
  ur_place own[UR_VOICES];
  ur_beats phase;
  const ur_beats pace = k->step + (ur_beats)(k->owed / 4096);
  int i, made = k->block, fed, sounds, solo, changed;
  for (i = 0; i < UR_PADS; i++) if (k->wait[i]) { start_waiting(k); break; }
  for (i = 0; i < UR_PADS; i++) if (k->wait[i]) {
    const ur_beats until = (k->bar - phase_of(k)) / pace + 1;
    if (until < (ur_beats)made) made = (int)((until + 3) & ~3ull);
    break;
  }
  i = phase_of(k) >= k->bar / 2;
  if (k->live.state == UR_LIVE_LEAVE && k->live_late && !i) k->live.state = UR_LIVE_OFF; /* the clock was set over the end of the bar */
  k->live_late = i;
  if (k->live.state == UR_LIVE_LEAVE) { /* the fade ends on the bar line, so a note on it has its whole attack */
    const ur_beats until = (k->bar - phase_of(k)) / pace + 1;
    if (until <= UR_LIVE_FADE) k->live.state = UR_LIVE_OFF;
    else if (until - UR_LIVE_FADE < (ur_beats)made) made = (int)((until - UR_LIVE_FADE + 3) & ~3ull);
  }
  for (i = 0; i < UR_VOICES; i++) made = place(k, k->voice + i, record_of(k, i), pace, made);
  for (i = 0; i < UR_VOICES; i++) {
    const int gate = k->voice[i].gate;
    made = go_gate(k, k->voice + i, record_of(k, i), pace, made);
    if (gate != k->voice[i].gate) second_volume(k, i, split(share_of(k, k->voice + i, 0), k->ram + record_of(k, i) + VOICE_PATCH + P_VOLUME));
  }
  made = go_bend(k, made);
  made = go_duck(k, made);
  for (i = 0; i < UR_VOICES; i++) made = go_out(k, i, made);
  if (k->echo_on) for (i = 0; i < UR_VOICES; i++) made = go_again(k, i, pace, made);
  k->made = made;
  k->duck.gone += made;
  k->sway += (ur_u32)made * 825840u; /* 5.5 Hz */
  for (i = 0; i < UR_VOICES; i++) if (k->voice[i].leave == 1 + UR_OUT_TAPE) tape_in(k, i, own + i);
  w16(k, k->work + WORK_BLOCK, (ur_u32)made);
  w16(k, k->send + WORK_BLOCK, (ur_u32)made);
  phase = phase_of(k);
  k->clock += pace * (ur_beats)made;
  k->owed -= k->owed / 4096 * made;
  fed = send_levels(k);
  mix(k, k->work, k->out, fed, 0);
  if (fed) unpack(k->ram + k->send_out, line, left, right, made);
  if (k->punch.press[UR_PUNCH_MAIN_EFFECT] || k->punch.main) {
    unpack(out, line, all[0], all[1], made);
    fed = ur_punch_main(&k->punch, all[0], all[1], left, right, made, fed, level, k->fx.on != 0);
    pack(out, line, all[0], all[1], made);
  }
  solo = k->master[UR_MASTER_EFFECT_SOLO] && k->fx.live; /* with no effect there is nothing to hear alone */
  if (k->solo == SOFT && solo) for (i = 0; i < 4; i++) memset(out + (ur_u32)i * line, 0, (size_t)made);
  else if (k->solo || solo) {
    unpack(out, line, all[0], all[1], made);
    for (i = 0; i < made; i++) { const int heard = beside(k, solo, i); all[0][i] = (short)(all[0][i] * heard / SOFT); all[1][i] = (short)(all[1][i] * heard / SOFT); }
    pack(out, line, all[0], all[1], made);
  }
  if (k->in[0] && k->fx.live) {
    if (!fed) for (i = 0; i < made; i++) left[i] = right[i] = 0;
    for (i = 0; i < made; i++) {
      left[i] = (short)limit(left[i] + k->in[0][i], -8192, 8191);
      right[i] = (short)limit(right[i] + k->in[1][i], -8192, 8191);
    }
    fed = 1;
  }
  i = k->fx.live;
  sounds = ur_fx_render(&k->fx, left, right, made, fed);
  /* the last effect has faded out: from the next block on everything stays in the sound */
  if (i && !k->fx.live) for (i = 0; i < UR_VOICES; i++) if (sounds_on(k, i)) refresh(k, i);
  for (i = 0; i < UR_VOICES; i++) if (k->voice[i].leave) {
    if (k->voice[i].leave == 1 + UR_OUT_TAPE) tape_out(k, i, own + i);
    k->voice[i].gone += made;
  }
  if (k->echo_on) {
    if (!sounds) for (i = 0; i < made; i++) left[i] = right[i] = 0;
    mix_echo(k, left, right, solo);
    sounds = 1;
  }
  k->solo = limit(solo ? k->solo + made : k->solo - made, 0, SOFT);
  if (sounds) {
    add(out, out + 3 * line, left, level, made);
    add(out + line, out + 2 * line, right, level, made);
  }
#ifdef UR_KIT_NO_TAPE /* a host with no live loop and no punch-in (the Amiga program): nothing listens to the output, so it is not read back */
  if (!k->live.state && !k->live.loop && !k->punch.runs && !k->fx.drive && !k->fx.mix[UR_FX_OFF]) return k->out;
#endif
  unpack(out, line, all[0], all[1], made);
  changed = ur_live_render(&k->live, all[0], all[1], made, phase, k->bar, k->step, level);
  caught(k); /* one that waited for its bar */
  changed |= ur_punch_render(&k->punch, all[0], all[1], made, phase, k->bar, pace);
  changed |= ur_fx_master(&k->fx, all[0], all[1], made);
  if (changed) pack(out, line, all[0], all[1], made);
  return k->out;
}

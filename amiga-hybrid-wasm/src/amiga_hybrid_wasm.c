/*
 * amiga_hybrid_wasm.c - host of the Amiga hybrid player in wasm
 *
 * The sound comes from the 68k core amiga-hybrid/core/hy_core.s on Musashi.
 * This file is what the Amiga loader is on the Amiga: it checks the file,
 * gives the core its memory, asks for one block at a time and sets Paula's
 * volumes. The core fills four Paula buffers; Paula holds each sample until the
 * next one, and render() averages that staircase over each output sample.
 *
 * A block is 20 ms of work for the 68k. It is made ahead, in slices spread over
 * the calls that play the block before it, so no single audio call pays for it.
 */
#include <string.h>

#include "amiga_host.h"
#include "m68kcpu.h"
#include "hy_core_bin.h"
/* The validator itself: encode_cell uses its static rule for one cell. */
#include "hy_validate.c"

#define RETURN_ADDR 0x400u
#define CORE 0x1000u
#define SONG 0x40000u
#define STACK_TOP (AH_RAM_SIZE - 16)
#define STACK_SIZE 0x1000u
#define MAX_BLOCK 572
#define SLICE_CYCLES 4000
#define MAX_SLICES 100000 /* 100 times the dearest block: the core does not come back */

enum { HY_SIZE = 0, HY_INIT = 4, HY_MIX_BLOCK = 8, HY_NOTE_ON = 12, HY_NOTE_OFF = 16, HY_SET_PARAM = 20, HY_SET_POS = 24, HY_STATE = 28,
  HY_WAVE_SIZE = 32, HY_WAVE_BUILD = 36, HY_WAVE_ATTACH = 40, /* hy_waves.s, plan step 7 */
  HY_FREEZE_SIZE = 44, HY_FREEZE_BUILD = 48, HY_FREEZE_ATTACH = 52 }; /* hy_freeze.s, plan step 8 */

/* hy_core.s: the public state, and the record of one track */
#define STATE_ORDER 72
#define STATE_ROW 74
#define STATE_SPEED 78
#define STATE_TEMPO 80
#define STATE_MASTER 100
#define VOICES 0x834u
#define VOICE_SIZE 352u
#define HV_INSTRUMENT 114u
#define HV_VOLUME 132u
#define HV_GAINR 6u
#define HV_LADDERGAINR 110u
#define HV_SKEY 0x14Cu    /* of a steady voice: 0 = its control work is due */
#define HV_SSEND 0x15Au
#define EFFECT_PARAMS 0x80u
#define HV_KIND 0x48u
#define HV_POS 20u /* of a subtractive voice: the phases, their steps in HV_STEP and HV_STEP2 */
#define HV_FRAC 24u
#define HV_STEP 28u
#define HV_END 32u
#define HV_LOOP 36u
#define HV_STEP2 HV_LOOP
#define HV_CHARGE 92u /* of an acid voice: empties while the voice is off */
#define PATCH_GLIDE 19u
#define HV_GLIDEFROM 0x4Eu
#define HV_GLIDE 0x54u
#define HV_PENV 0x58u
#define HV_PATCH 0x8Cu
#define KIND_SYNTH 2 /* hv_kind is the kind of the file + 1 */
#define KIND_ACID 3
#define KIND_FROZEN 4
#define HS_EFFECTS 0x78u  /* the effect block, as the parameters move it */
#define EF_MOTION 11u
#define EF_RATIO 21u
#define EF_WIDTH 25u
#define EF_PREDELAY 26u
#define HS_LEFT 0xC4u     /* samples of the block behind this slice */
#define HS_COUNT 0xC6u    /* samples of this slice */
#define HS_SENDMASK 0x11Cu
#define HS_CARRY 0x124u   /* where on the bus the slice starts */
#define HS_BUS 0x424u
#define SEND_BUS 0x90u    /* four channels: from one bus to the next */
#define SLICE 32
#define STATE_LOOPS 8
#define STATE_EFFECT_SAMPLES 124
#define STATE_UNISON 1600 /* ran_unison: nine counters */
#define STATE_WAVES 1792 /* ran_waveModulator: six counters */
#define STATE_VOWEL 1976 /* ran_vowel */
#define STATE_FROZEN 2044 /* ran_frozenDirect: five counters */
#define MOVE_CARRY 0x3E2Eu /* move.w hs_carry(a6),d7: behind the last voice of a slice */
/* Places of the core where a chase turns off or takes note, see skip_mixing. */
#define TST_ON 0x4A6Au /* tst.w hv_on(a2), then a branch, */
#define MOVE_CHARGE 0x202Au /* move.l hv_charge(a2),d0 and 10 bytes on bra.w to the next voice */
#define ADD_KIND 0xD06Au /* add.w hv_kind(a2),d0: the control work of a sounding voice is done, its samples come next */
#define MOVE_BUS 0x322Eu /* move.w hs_carry(a6),d1 and lea hs_sendbus(a6),a1: the buses are cleared next */
#define LEA_A1 0x43EEu
#define LEA_VOICES (0x45EE0000u | VOICES) /* lea hs_voices(a6),a2: 4 bytes behind the bsr.w that follows the clearing */
#define CMP_FROZEN 0x0C69u /* cmp.w #KIND_FROZEN,hv_kind(a1): a note has started its voice afresh */
#define TST_CAPTURE 0x4AAEu /* tst.l hs_capture(a6), beq.s, bsr.w, bra.w behind the output work: all voices are done */
#define MULU_VOLUME 0xC0EAu /* mulu.w d16(a2),d0: where control: turns the volume into gain */
/* Where the core reads the right gain to choose the loop of a voice (hy_core.s, .directPlain, .directSingle, .gain and .shape). */
#define MOVE_GAINR 0x3E2Au /* move.w hv_gainr(a2),d7: direct plain, d3 samples */
#define CMP_GAINR_D4 0xB86Du /* cmp.w 2(a5),d4: direct interpolated, d3 samples */
#define MOVE_GAINR_A5 0x382Du /* move.w 2(a5),d4: gain, d7 samples */
#define CMP_GAINR_D2 0xB46Du /* cmp.w 2(a5),d2: drive, d7 samples */
#define MOVE_SSEND 0x3D6Au /* move.w hv_ssend(a2),hs_sendgain(a6): where control: leaves a steady voice as it is */

static uint32_t g_work, g_state, g_out, g_length;
static uint32_t g_waves; /* the built wavetables, 0 = none: they sound as a saw */
static uint32_t g_frozen; /* the frozen instruments, 0 = none: they play live */
static int g_block, g_period, g_four, g_loaded, g_tracks;
static double g_rate;
static uint32_t g_mask = 0xFFFFFFFFu;

static float g_now[MAX_BLOCK * 2]; /* the block that sounds, left and right */
static double g_phase;             /* where in it, in samples */
static int g_order, g_row;         /* the song position at its end */
static int g_making, g_slices, g_cost;
static double g_owed;              /* slices this call should have made */
static unsigned char g_changed[8 * 64]; /* frames of the wavetables that have new levels and wait for the builder */
/* A start in the middle of the song, see hy_wasm_seek. */
enum { AT_PLACE, FIRST, SOUND, LOOK, TICKS }; /* g_chase; it goes LOOK, TICKS, SOUND, FIRST */
#define KEEP_BLOCKS 32     /* the last ones are mixed, to fill the filters and the echoes */
#define MOST_BLOCKS 60000  /* 20 minutes */
#define CHASE_SLICES 150   /* per call of render(): awake.hyb 20/5 takes 1027 calls at 100, 2.7 s of silence */
#define CHARGE_BLOCKS 250  /* an accent of an acid voice is forgotten by then */
#define NOTES_KEPT 0x10000u
static int g_chase, g_to_order, g_to_row, g_blocks, g_sound_blocks, g_there;
static uint32_t g_next;    /* where the mixer goes on to the next voice */
static struct { uint16_t block; uint8_t track, acid; } g_note[NOTES_KEPT]; /* the last notes that start a voice afresh */
static uint32_t g_notes;
static int g_from[256];    /* the block from which the control work of a track counts */
static int g_keep_at;
static struct { int blocks; unsigned char work[VOICES + 255 * VOICE_SIZE]; } g_keep;
static int g_ran, g_build, g_extra; /* slices of the last call, of the dearest frame, and of the frame before this block */

#define SCOPES 32
#define VIEW 128
enum { COUNT_SAMPLES, COUNT_CONTROL, COUNT_KEEP_MONO = COUNT_CONTROL + 4, COUNT_ACID_SENT, COUNT_ACID_TWICE, COUNTS };
#define PLAIN_COUNTS 21
#define UNISON_COUNTS 9
#define WAVE_COUNTS 6
#define FROZEN_COUNTS 5
#define VOWEL_COUNT (PLAIN_COUNTS + UNISON_COUNTS + WAVE_COUNTS)
#define CORE_COUNTS (VOWEL_COUNT + 1 + FROZEN_COUNTS)
#define REVERB_COUNT 18 /* of the core's counts: samples of the reverb */
static int16_t g_scope[2][SCOPES][MAX_BLOCK]; /* the block that sounds and the one being made */
static int16_t g_view[SCOPES][VIEW];
static int g_sounding, g_voice = -1;
static int32_t g_bus[4][SLICE];               /* the bus before the voice that is mixed now */
static uint32_t g_count[COUNTS], g_core_count[CORE_COUNTS];
/* The running sum of the output, as the disk's main loop keeps it (amiga-hybrid/disk/hy_disk.s): FNV-1a over the longwords of
 * the four Paula buffers of every block since the song started, held at every 256th block so two listeners read the same number. */
#define SUM_START 0x811C9DC5u
static uint32_t g_sum = SUM_START, g_sum_blocks, g_sum_held[2];
static int g_sum_other; /* something other than the song shaped the output: no disk gives this sum */
static uint32_t g_one_product; /* samples of the loops that multiply once for both sides */

static void begin(uint32_t entry, const uint32_t *a, int an, const uint32_t *d, int dn) {
  int i;
  /* What read16 looks at: hs_carry and the voices, on the way to a place (skip_mixing) all of the work memory. */
  if (g_out) {
    if (g_chase >= LOOK) ah_set_read_range(g_work, g_out - g_work, g_work + HS_CARRY);
    else ah_set_read_range(g_work + VOICES, (uint32_t)g_tracks * VOICE_SIZE, g_work + HS_CARRY);
  }
  for (i = 0; i < an; i++) m68k_set_reg((m68k_register_t)(M68K_REG_A0 + i), a[i]);
  for (i = 0; i < dn; i++) m68k_set_reg((m68k_register_t)(M68K_REG_D0 + i), d[i]);
  ah_wr32(STACK_TOP - 4, RETURN_ADDR);
  m68k_set_reg(M68K_REG_SP, STACK_TOP - 4);
  m68ki_cpu.stopped = 0;
  m68k_set_reg(M68K_REG_PC, CORE + entry);
}

/* One slice; 1 when the routine has returned (the CPU met the STOP at RETURN_ADDR). */
static int slice(void) {
  m68k_execute(SLICE_CYCLES);
  return m68ki_cpu.stopped != 0;
}

static int finish(void) {
  int n;
  for (n = 0; n < MAX_SLICES; n++)
    if (slice()) { g_ran = n + 1; return 1; }
  g_loaded = 0; /* the core hangs: silence, not a frozen audio thread */
  return 0;
}

static uint32_t call(uint32_t entry, uint32_t a0, uint32_t a1, uint32_t d0, uint32_t d1, uint32_t d2) {
  const uint32_t a[2] = {a0, a1}, d[3] = {d0, d1, d2};
  begin(entry, a, 2, d, 3);
  return finish() ? m68k_get_reg(NULL, M68K_REG_D0) : 0;
}

/* One block of one rendering of the frozen instruments; the next step, 0 = all are there. */
static uint32_t freeze_block(uint32_t step) {
  const uint32_t a[3] = {SONG, g_frozen, g_waves};
  begin(HY_FREEZE_BUILD, a, 3, &step, 1);
  return finish() ? m68k_get_reg(NULL, M68K_REG_D0) : 0;
}

enum { IDLE, MIXING, READY, BUILDING }; /* g_making */

static void begin_mix(void) {
  const uint32_t a[5] = {g_work, g_out, g_out + MAX_BLOCK, g_out + 2 * MAX_BLOCK, g_out + 3 * MAX_BLOCK};
  begin(HY_MIX_BLOCK, a, 5, NULL, 0);
  g_making = MIXING;
  g_slices = 0;
}

/* A frame with new levels is built where it is, before the block is mixed: one a block, because the dearest costs
 * milliseconds and the audio thread has to share them out over its calls. */
static void begin_block(void) {
  const unsigned char *next = memchr(g_changed, 1, sizeof g_changed);
  memset(g_scope[!g_sounding], 0, sizeof g_scope[0]);
  g_extra = 0;
  if (!next) { begin_mix(); return; }
  const uint32_t a[2] = {SONG, g_waves}, step = (uint32_t)(next - g_changed);
  g_changed[step] = 0;
  begin(HY_WAVE_BUILD, a, 2, &step, 1);
  g_making = BUILDING;
  g_slices = 0;
  g_extra = g_build;
}

/* One slice of the block that is being made. */
static void advance(void) {
  if (slice()) { if (g_making == BUILDING) begin_mix(); else g_making = READY; }
  else if (++g_slices > MAX_SLICES) g_loaded = g_making = 0;
}

/* The core is between two calls after this: it may be called, and its song changed. */
static void finish_block(void) {
  while (g_making == MIXING || g_making == BUILDING) advance();
}

/* Plan section 4 and step 9: in the 14-bit mode channels 0 and 1 play the high
 * bytes at volume 64 and 3 and 2 the low six bits at volume 1; with four
 * channels every one plays at the master level. */
int hy_wasm_volume(int channel) {
  if (!g_four) return channel < 2 ? 64 : 1;
  const int m = ah_ram[g_state + STATE_MASTER];
  return (m + (m >> 7)) >> 2;
}

static void sum_start(void) {
  g_sum = SUM_START;
  g_sum_blocks = g_sum_held[0] = g_sum_held[1] = 0;
  g_sum_other = g_mask != 0xFFFFFFFFu;
}

static void sum_block(void) {
  uint32_t v = 0;
  for (int n = 0; n < 4 * g_block; n++) {
    v = v << 8 | ah_ram[g_out + (uint32_t)(n / g_block) * MAX_BLOCK + (uint32_t)(n % g_block)];
    if ((n & 3) == 3) g_sum = (g_sum ^ v) * 16777619u;
  }
  if (!(++g_sum_blocks & 255)) { g_sum_held[0] = g_sum_blocks; g_sum_held[1] = g_sum; }
}

/* 0 the block number of the held sum (0: none yet), 1 that sum, 2 whether it cannot be compared with a disk, 3 blocks so far. */
uint32_t hy_wasm_sum(int what) {
  return what == 0 ? g_sum_held[0] : what == 1 ? g_sum_held[1] : what == 2 ? (uint32_t)g_sum_other : g_sum_blocks;
}

static void take_block(void) {
  int i, c, volume[4];
  finish_block();
  if (!g_loaded) return;
  sum_block();
  g_cost = g_slices + 1;
  for (c = 0; c < 4; c++) volume[c] = hy_wasm_volume(c);
  for (i = 0; i < g_block; i++) {
    int v[4];
    for (c = 0; c < 4; c++) v[c] = (int8_t)ah_ram[g_out + c * MAX_BLOCK + i] * volume[c];
    /* Paula: 0 and 3 left, 1 and 2 right, halved as every Amiga host here (amiga_host.h) */
    g_now[i * 2] = (float)(v[0] + v[3]) / 16384.0f;
    g_now[i * 2 + 1] = (float)(v[1] + v[2]) / 16384.0f;
  }
  g_order = ah_rd16(g_state + STATE_ORDER);
  g_row = ah_rd16(g_state + STATE_ROW);
  g_sounding = !g_sounding;
  g_making = 0;
}

/* ---- what the core does while it mixes: mute, one scope per track, and the voices the cost meter counts ---- */

/* The bus moved since the last voice: what that track added, its louder side. */
static void voice_ends(void) {
  const int count = ah_rd16(g_work + HS_COUNT), carry = ah_rd16(g_work + HS_CARRY);
  const int first = g_block - ah_rd16(g_work + HS_LEFT) - count;
  int i, c;
  for (i = 0; i < count && i < SLICE; i++) {
    int32_t best = 0;
    for (c = 0; c < (g_four ? 4 : 2); c++) {
      const uint32_t at = g_four ? (uint32_t)c * SEND_BUS + (uint32_t)(carry + i) * 4 : (uint32_t)(carry + i) * 8 + (uint32_t)c * 4;
      const int32_t now = (int32_t)ah_rd32(g_work + HS_BUS + at);
      const int32_t added = (int32_t)((uint32_t)now - (uint32_t)g_bus[c][i]);
      g_bus[c][i] = now;
      if ((added < 0 ? -(double)added : added) > (best < 0 ? -(double)best : best)) best = added;
    }
    if (g_voice < 0 || g_voice >= SCOPES || first + i < 0 || first + i >= g_block) continue;
    best /= 2048; /* the bus holds a sample of 16 bits 2048 times */
    g_scope[!g_sounding][g_voice][first + i] = (int16_t)(best > 32767 ? 32767 : best < -32768 ? -32768 : best);
  }
}

/* The core compares the two gains of a voice, or of one of its sides, and takes a loop with one product when they are
 * equal; the gain loop also when one of them is 0. The loop counters hold both kinds. */
static void count_one_product(uint32_t addr, uint32_t ppc) {
  const uint16_t op = ah_rd16(ppc);
  const int gain = op == MOVE_GAINR_A5, direct = op == MOVE_GAINR || op == CMP_GAINR_D4;
  if (!gain && !direct && op != CMP_GAINR_D2) return;
  const uint16_t left = ah_rd16(addr - 2), right = ah_rd16(addr);
  if (left == right || (gain && (!left || !right))) g_one_product += m68k_get_reg(NULL, direct ? M68K_REG_D3 : M68K_REG_D7) & 0xFFFF;
}

/* The cost table prices the control work of a voice, and a kept mono result, by these (cost-table.json, plan 11.1). */
static void count_voice(uint32_t voice) {
  const unsigned char *patch = ah_ram + voice + HV_PATCH;
  const int count = ah_rd16(g_work + HS_COUNT), kind = ah_rd16(voice + HV_KIND);
  const int shaped = kind == KIND_ACID || (kind != KIND_FROZEN && patch[12] & 6), filter = kind == KIND_ACID || (kind != KIND_FROZEN && patch[12] & 2); /* a frozen voice has both in its rendering */
  const int glides = ah_rd16(voice + HV_GLIDEFROM) && ah_rd32(voice + HV_GLIDE);
  const int moves = kind == KIND_SYNTH ? patch[32] || (patch[35] && ah_rd32(voice + HV_PENV)) || glides : kind == KIND_FROZEN && glides;
  g_count[COUNT_CONTROL + (filter ? 1 : 0) + (moves ? 2 : 0)] += count;
  if (kind == KIND_ACID && patch[21] & 1) g_count[COUNT_ACID_TWICE] += count;
  if (!shaped || !(ah_rd32(voice + HV_PATCH + 4) & ah_rd32(g_work + HS_SENDMASK))) return;
  g_count[COUNT_KEEP_MONO] += count;
  if (kind == KIND_ACID) g_count[COUNT_ACID_SENT] += count;
}

/* What the sample loops do to a voice besides its sound: its place moves on, and a sample without a loop ends.
 * shortcut: the phases of unison, wavetable and acid oscillators stay, and a noise voice stands elsewhere in its random
 * series (the core draws a new place every slice of control work). Compute them if a start must match bit for bit. */
static void pass_voice(uint32_t voice) {
  const uint32_t kind = ah_rd16(voice + HV_KIND), count = ah_rd16(g_work + HS_COUNT), step = ah_rd32(voice + HV_STEP);
  if (kind == KIND_ACID) return;
  if (kind == KIND_SYNTH) {
    ah_wr32(voice + HV_POS, ah_rd32(voice + HV_POS) + count * step);
    ah_wr32(voice + HV_FRAC, ah_rd32(voice + HV_FRAC) + count * ah_rd32(voice + HV_STEP2));
    return;
  }
  const uint64_t end = (uint64_t)ah_rd32(voice + HV_END) << 16, loop = (uint64_t)ah_rd32(voice + HV_LOOP) << 16;
  uint64_t at = (uint64_t)ah_rd32(voice + HV_POS) << 16 | ah_rd16(voice + HV_FRAC);
  for (uint32_t n = 0; n < count; n++, at += step) {
    while (at >= end && loop) at -= loop;
    if (at >= end) { ah_wr16(voice, 0); break; }
  }
  ah_wr32(voice + HV_POS, (uint32_t)(at >> 16));
  ah_wr16(voice + HV_FRAC, (uint16_t)at);
}

/* Does the control work of this track change what is heard at the place? */
static int counts(uint32_t track) {
  const uint32_t voice = g_work + VOICES + track * VOICE_SIZE;
  return g_chase == TICKS && g_blocks >= g_from[track] && (ah_rd16(voice) || ah_rd32(voice + HV_CHARGE) >> 7);
}

/* On the way to a place far off the core runs its ticks as ever, and the control work, envelopes included, of the voices
 * that count, but jumps over the clearing of the buses, the sample loops, the effects and the output. */
static void skip_mixing(uint32_t addr, uint32_t ppc) {
  if (addr < g_work || addr >= g_out) return; /* the core reads its own code */
  const uint32_t at = addr - (g_work + VOICES), op = ah_rd16(ppc);
  if (op == MOVE_BUS && addr == g_work + HS_CARRY && ah_rd16(ppc + 4) == LEA_A1) {
    static uint32_t voices; /* the core is the same for every song */
    if (!voices) for (voices = ppc; ah_rd32(voices) != LEA_VOICES;) voices += 2;
    m68k_set_reg(M68K_REG_PC, voices - 4);
  } else if (op == TST_ON && ah_rd16(ppc + 6) == MOVE_CHARGE) {
    uint32_t track = at / VOICE_SIZE;
    g_next = ppc + 18 + (uint32_t)(int16_t)ah_rd16(ppc + 18);
    if (at == 0 && ah_rd16(g_state + STATE_ORDER) == g_to_order && ah_rd16(g_state + STATE_ROW) == g_to_row) g_there = 1;
    if (counts(track)) return;
    while (++track < (uint32_t)g_tracks && !counts(track)) {}
    const int none = track >= (uint32_t)g_tracks;
    m68k_set_reg(M68K_REG_A2, g_work + VOICES + (none ? (uint32_t)g_tracks - 1 : track) * VOICE_SIZE);
    m68k_set_reg(M68K_REG_PC, none ? g_next : ppc);
  } else if (op == ADD_KIND && at % VOICE_SIZE == HV_KIND) {
    pass_voice(addr - HV_KIND);
    m68k_set_reg(M68K_REG_PC, g_next);
  } else if (op == CMP_FROZEN && g_chase == LOOK && at % VOICE_SIZE == HV_KIND) {
    /* A glide starts from what the control work made of the note before: such a note does not count as afresh. */
    const uint32_t voice = addr - HV_KIND, kind = ah_rd16(addr);
    if ((kind == KIND_SYNTH || kind == KIND_FROZEN) && ah_ram[voice + HV_PATCH + PATCH_GLIDE]) return;
    const uint32_t n = g_notes++ % NOTES_KEPT;
    g_note[n].block = (uint16_t)g_blocks;
    g_note[n].track = (uint8_t)(at / VOICE_SIZE);
    g_note[n].acid = kind == KIND_ACID;
  } else if (op == TST_CAPTURE && ah_rd16(ppc + 6) == 0x6100 && ah_rd16(ppc + 10) == 0x6000) {
    m68k_set_reg(M68K_REG_PC, ppc + 12 + (uint32_t)(int16_t)ah_rd16(ppc + 12));
  }
}

/* Steady voices keep their gains, and with them the mute of the time they were made: the core makes all of them again. */
static void forget_gains(void) {
  for (int track = 0; track < g_tracks; track++) ah_wr32(g_work + VOICES + (uint32_t)track * VOICE_SIZE + HV_SKEY, 0);
}

/* The core reads the volume of a voice, or of a steady one its kept send gain, just before it adds that voice to the bus,
 * and hs_carry into d7 behind the last one. A steady voice is priced with full control work, as in plan section 11.4.
 * A muted track reads volume 0 where its gain is made: it plays on unheard, sends included.
 * shortcut: mask and scopes reach tracks 1 to 32, widen them when a song has more. */
static int read16(uint32_t addr, uint32_t ppc, uint16_t *v) {
  if (g_chase >= LOOK) { skip_mixing(addr, ppc); return 0; }
  const uint32_t at = addr - (g_work + VOICES), field = at % VOICE_SIZE;
  if (at < (uint32_t)g_tracks * VOICE_SIZE && (field == HV_VOLUME || field == HV_SSEND) && ah_rd16(ppc) == (field == HV_VOLUME ? MULU_VOLUME : MOVE_SSEND)) {
    if (g_chase < SOUND) voice_ends(); /* unheard: no scopes, no costs */
    g_voice = (int)(at / VOICE_SIZE);
    if (g_chase < SOUND) count_voice(addr - field);
    if (field == HV_SSEND || g_voice >= SCOPES || g_mask >> g_voice & 1) return 0;
    *v = 0;
    return 1;
  }
  if (g_chase < SOUND && at < (uint32_t)g_tracks * VOICE_SIZE && (field == HV_GAINR || field == HV_LADDERGAINR)) count_one_product(addr, ppc);
  if (g_chase < SOUND && addr == g_work + HS_CARRY && ah_rd16(ppc) == MOVE_CARRY) {
    voice_ends();
    memset(g_bus, 0, sizeof g_bus); /* the core clears the bus for the next slice */
    g_voice = -1;
    g_count[COUNT_SAMPLES] += ah_rd16(g_work + HS_COUNT);
  }
  return 0;
}

void hy_wasm_set_mute_mask(uint32_t mask) {
  if (mask == g_mask) return;
  finish_block();
  g_mask = mask;
  g_sum_other = 1;
  if (g_loaded) forget_gains();
}

int hy_wasm_tracks(void) { return g_loaded ? g_tracks : 0; }

/* What a track (from 0) played in the last render, 16 bits, one sample per output frame up to 128. */
const int16_t *hy_wasm_scope(int track) { return g_view[track & (SCOPES - 1)]; }

static void forget_counts(void) {
  g_one_product = 0;
  memset(g_count, 0, sizeof g_count);
  memset(g_core_count, 0, sizeof g_core_count);
  memset(g_scope, 0, sizeof g_scope);
  memset(g_bus, 0, sizeof g_bus);
  g_voice = -1;
}

/* The work since the last call, in samples: all samples; the core's 16 loop counters; its four effect counters and the
 * samples sent; voices by control work (plain, filter, moving pitch, both); mono results kept; acid voices with a send; acid
 * voices with oversampling, which the loop counter of the acid voice holds too.
 * Then four channels, correction table, Paula's period, the nine loop counters of unison, the six of the waves and the vowel filter.
 * Then the samples of stereo width, compressor, reverb pre-delay and reverb motion, which the core does not count: from the
 * effect block as it is now. Then the five loop counters of frozen instruments. Last the samples of the loops that multiply
 * once for both sides, which the loop counters hold too. amigaHybridCost.ts prices them. */
void hy_wasm_load_counts(int *out) {
  int i, n = 0, ran[CORE_COUNTS];
  out[n++] = (int)g_count[COUNT_SAMPLES];
  for (i = 0; i < CORE_COUNTS; i++) {
    const uint32_t at = i < 16 ? STATE_LOOPS + (uint32_t)i * 4 : i < PLAIN_COUNTS ? STATE_EFFECT_SAMPLES + (uint32_t)(i - 16) * 4
      : i < PLAIN_COUNTS + UNISON_COUNTS ? STATE_UNISON + (uint32_t)(i - PLAIN_COUNTS) * 4
      : i < VOWEL_COUNT ? STATE_WAVES + (uint32_t)(i - PLAIN_COUNTS - UNISON_COUNTS) * 4
      : i == VOWEL_COUNT ? STATE_VOWEL : STATE_FROZEN + (uint32_t)(i - VOWEL_COUNT - 1) * 4;
    const uint32_t now = g_loaded ? ah_rd32(g_state + at) : 0;
    ran[i] = (int)(now - g_core_count[i]);
    g_core_count[i] = now;
  }
  for (i = 0; i < PLAIN_COUNTS; i++) out[n++] = ran[i];
  for (i = COUNT_CONTROL; i < COUNTS; i++) out[n++] = (int)g_count[i];
  out[n++] = g_four;
  out[n++] = ah_ram[SONG + 7] >> 1 & 1;
  out[n++] = g_period;
  for (i = PLAIN_COUNTS; i <= VOWEL_COUNT; i++) out[n++] = ran[i];
  const unsigned char *effects = ah_ram + g_work + HS_EFFECTS;
  out[n++] = g_loaded && effects[EF_WIDTH] && !g_four ? (int)g_count[COUNT_SAMPLES] : 0;
  out[n++] = g_loaded && effects[EF_RATIO] ? (int)g_count[COUNT_SAMPLES] : 0;
  out[n++] = g_loaded && effects[EF_PREDELAY] ? ran[REVERB_COUNT] : 0;
  out[n++] = g_loaded && effects[EF_MOTION] ? ran[REVERB_COUNT] : 0;
  for (i = VOWEL_COUNT + 1; i < CORE_COUNTS; i++) out[n++] = ran[i];
  out[n++] = (int)g_one_product;
  g_one_product = 0;
  memset(g_count, 0, sizeof g_count);
}

const char *hy_wasm_check(const unsigned char *file, unsigned long length) { return hy_validate(file, length); }

/* Loads a song from its start. 0, or -1 refused by the validator, -2 too large, -3 the core did not answer. */
int hy_wasm_load(const unsigned char *file, unsigned long length, int sampleRate) {
  static const AhHooks hooks = {read16, NULL, NULL, NULL};
  g_loaded = g_making = g_chase = 0;
  if (hy_validate(file, length)) return -1;
  if (length > AH_RAM_SIZE - SONG - STACK_SIZE) return -2;
  ah_reset(sampleRate);
  ah_set_hooks(&hooks);
  ah_wr16(RETURN_ADDR, 0x4E72); /* stop #$2700 */
  ah_wr16(RETURN_ADDR + 2, 0x2700);
  _Static_assert(CORE + sizeof g_hy_core <= SONG, "the core reaches into the song");
  memcpy(ah_ram + CORE, g_hy_core, sizeof g_hy_core);
  memcpy(ah_ram + SONG, file, length);
  g_length = (uint32_t)length;
  g_four = file[7] & 1;
  g_period = (int)w16(file + 8);
  g_block = (int)w16(file + 10);
  g_tracks = file[0x10];
  g_rate = sampleRate;
  g_out = 0;
  g_loaded = 1;
  const uint32_t size = call(HY_SIZE, SONG, 0, 0, 0, 0);
  if (!g_loaded || !size) return -3;
  g_work = (SONG + g_length + 15) & ~15u;
  g_out = (g_work + size + 15) & ~15u;
  if (size > AH_RAM_SIZE || g_out + 4 * MAX_BLOCK > AH_RAM_SIZE - STACK_SIZE) { g_loaded = 0; return -2; }
  const uint32_t waves = call(HY_WAVE_SIZE, SONG, 0, 0, 0, 0), waves_at = (g_out + 4 * MAX_BLOCK + 15) & ~15u;
  g_waves = waves && waves_at + waves <= AH_RAM_SIZE - STACK_SIZE ? waves_at : 0;
  memset(g_changed, 0, sizeof g_changed);
  g_build = 0;
  if (g_waves) for (uint32_t step = 0; (step = call(HY_WAVE_BUILD, SONG, g_waves, step, 0, 0)) != 0 && g_loaded;) if (g_ran > g_build) g_build = g_ran;
  const uint32_t frozen = call(HY_FREEZE_SIZE, SONG, 0, 0, 0, 0), frozen_at = g_waves ? (g_waves + waves + 15) & ~15u : waves_at;
  g_frozen = frozen && frozen_at < AH_RAM_SIZE - STACK_SIZE && frozen <= AH_RAM_SIZE - STACK_SIZE - frozen_at ? frozen_at : 0;
  if (g_frozen) for (uint32_t step = 0; (step = freeze_block(step)) != 0 && g_loaded;) {}
  call(HY_INIT, SONG, g_work, 0, 0, 0);
  call(HY_WAVE_ATTACH, g_work, g_waves, 0, 0, 0);
  call(HY_FREEZE_ATTACH, g_work, g_frozen, 0, 0, 0);
  g_state = call(HY_STATE, g_work, 0, 0, 0, 0);
  if (!g_loaded || g_state < g_work || g_state >= g_out) { g_loaded = 0; return -3; }
  g_phase = g_block; /* the first render takes the first block */
  sum_start();
  g_order = g_row = 0;
  g_owed = 0;
  g_cost = 1;
  forget_counts();
  memset(g_now, 0, sizeof g_now);
  return 0;
}

/* Header fields the playing song can take: restart (0x16), ticks per row (0x18), samples per tick (0x1A). */
static int same_layout(const unsigned char *a, const unsigned char *b) {
  int i;
  for (i = 0; i < HEADER; i++)
    if (a[i] != b[i] && i != 0x16 && i != 0x17 && i != 0x18 && i != 0x1A && i != 0x1B) return 0;
  return 1;
}

/* Which frames of the wavetables, counted through all of them, have other harmonic levels in file b; -1: frames, harmonics
 * or places differ, and the wave memory would have another layout. */
static int changed_frames(const unsigned char *a, const unsigned char *b, unsigned char changed[8 * 64]) {
  const uint32_t at = w32(a + 0x3C);
  unsigned i, frame;
  int n = 0;
  if (!at) return 0;
  if (memcmp(a + at, b + at, 4 + a[at] * 8u)) return -1;
  for (i = 0; i < a[at]; i++) {
    const unsigned char *t = a + at + 4 + i * 8;
    for (frame = 0; frame < t[4]; frame++) {
      const uint32_t levels = w32(t) + (frame << t[5]);
      changed[n++] = memcmp(a + levels, b + levels, (size_t)1 << t[5]) != 0;
    }
  }
  return n;
}

/* Frozen instruments were rendered at load: only volume, pan, sends, volume envelope (0, 1, 4 to 11) and glide (19) stay live.
 * `waves`: harmonic levels changed, which a rendering of a wavetable (byte 13, from 5 on) holds. */
static int same_frozen(const unsigned char *a, const unsigned char *b, int waves) {
  const uint32_t table = w32(a + 0x2C);
  int i, k;
  for (i = 0; i < a[0x11]; i++) {
    const unsigned char *x = a + table + i * 24, *y = b + table + i * 24;
    if (x[0] != 3 && y[0] != 3) continue;
    if (memcmp(x, y, 24) || (waves && a[w32(x + 4) + 13] >= 5)) return 0;
    for (k = 2; k < PATCH; k++)
      if ((k < 4 || k > 11) && k != 19 && a[w32(x + 4) + k] != b[w32(x + 4) + k]) return 0;
  }
  return 1;
}

/* The bytes a new song has at `at` go to the core's working copy, which it made when the note or the song started. A byte
 * that did not change stays as a pattern command left it. */
static void set_changed(const unsigned char *file, uint32_t at, int size, uint32_t track, uint32_t param) {
  int i;
  for (i = 0; i < size && g_loaded; i++)
    if (file[at + i] != ah_ram[SONG + at + i]) call(HY_SET_PARAM, g_work, 0, track, param + (uint32_t)i, file[at + i]);
}

/* An edited file in place of the one that plays, which plays on: the core reads its cells from the song, and a sounding
 * note takes the changed parameters and harmonic levels. 0, -1 refused, -2 another layout (load it). */
int hy_wasm_replace(const unsigned char *file, unsigned long length) {
  unsigned char changed[8 * 64];
  int track, frames, i;
  if (hy_validate(file, length)) return -1;
  if (!g_loaded || length != g_length || !same_layout(file, ah_ram + SONG)) return -2;
  if ((frames = changed_frames(file, ah_ram + SONG, changed)) < 0) return -2;
  if (!same_frozen(file, ah_ram + SONG, frames && memchr(changed, 1, (size_t)frames))) return -2;
  finish_block();
  g_sum_other = 1;
  for (track = 0; track < g_tracks; track++) {
    const uint32_t i = ah_rd16(g_work + VOICES + (uint32_t)track * VOICE_SIZE + HV_INSTRUMENT);
    if (i) set_changed(file, w32(file + w32(file + 0x2C) + (i - 1) * 24 + 4), PATCH, (uint32_t)track, 0);
  }
  set_changed(file, w32(file + 0x30), EFFECTS, 0, EFFECT_PARAMS);
  if (file[0x18] != ah_ram[SONG + 0x18]) ah_wr16(g_state + STATE_SPEED, file[0x18]);
  if (w16(file + 0x1A) != ah_rd16(SONG + 0x1A)) ah_wr16(g_state + STATE_TEMPO, (uint16_t)w16(file + 0x1A));
  memcpy(ah_ram + SONG, file, length);
  for (i = 0; g_waves && i < frames; i++) g_changed[i] |= changed[i]; /* begin_block builds them */
  return g_loaded ? 0 : -2;
}

static void from_start(void) {
  sum_start();
  memset(ah_ram + g_work, 0, g_out - g_work);
  call(HY_INIT, SONG, g_work, 0, 0, 0);
  call(HY_WAVE_ATTACH, g_work, g_waves, 0, 0, 0);
  call(HY_FREEZE_ATTACH, g_work, g_frozen, 0, 0, 0);
}

static void keep(void) {
  g_keep.blocks = g_blocks;
  memcpy(g_keep.work, ah_ram + g_work, VOICES + (uint32_t)g_tracks * VOICE_SIZE);
}

/* At the place: its row starts with the next block. */
static void arrive(void) {
  g_chase = AT_PLACE;
  g_making = 0;
  g_order = g_to_order;
  g_row = g_to_row;
  call(HY_SET_POS, g_work, 0, (uint32_t)g_to_order, (uint32_t)g_to_row, 0);
  g_phase = g_block;
  g_owed = 0;
  forget_counts();
}

/* The way is known now. A track counts from its last fresh note before the mixed blocks, or from the start of the song. */
static void look_back(void) {
  const uint32_t kept = g_notes < NOTES_KEPT ? g_notes : NOTES_KEPT;
  g_keep_at = g_blocks > KEEP_BLOCKS ? g_blocks - KEEP_BLOCKS : 0;
  memset(g_from, 0, sizeof g_from);
  for (uint32_t i = g_notes - kept; i != g_notes; i++) {
    const uint32_t n = i % NOTES_KEPT;
    if (g_note[n].block + (g_note[n].acid ? CHARGE_BLOCKS : 0) < g_keep_at) g_from[g_note[n].track] = g_note[n].block;
  }
}

static void set_out(int chase) {
  from_start();
  g_making = g_blocks = g_order = g_there = 0;
  g_chase = chase;
  keep();
}

/* One slice of the way to the place. */
static void chase_step(void) {
  if (g_making == MIXING || g_making == BUILDING) { advance(); return; }
  if (!g_loaded) { g_chase = AT_PLACE; return; }
  if (g_chase == FIRST) { g_chase = AT_PLACE; return; } /* its block is ready */
  if (g_making == READY && g_chase == SOUND) g_sound_blocks--;
  if (g_making == READY && g_chase >= LOOK) {
    const int order = ah_rd16(g_state + STATE_ORDER);
    if (g_there && g_chase == LOOK) {
      look_back();
      set_out(TICKS);
    } else if (g_there) {
      /* The effect lines are still empty: nothing sounded. So the voices and the head are all there is to take back. */
      memcpy(ah_ram + g_work, g_keep.work, VOICES + (uint32_t)g_tracks * VOICE_SIZE);
      forget_gains(); /* made on the way, where no track is muted */
      g_sound_blocks = g_blocks - g_keep.blocks;
      g_chase = SOUND;
    } else if (order < g_order || ++g_blocks > MOST_BLOCKS) { /* it goes round without the place */
      from_start();
      arrive();
      return;
    } else {
      g_order = order;
      if (g_chase == TICKS && g_blocks == g_keep_at) keep();
    }
  }
  g_making = 0;
  if (g_chase == SOUND && g_sound_blocks <= 0) {
    arrive();
    g_chase = FIRST; /* the first block is dear too */
    begin_block();
  } else begin_mix();
}

/* order -1: the song stops, its voices go on */
void hy_wasm_set_pos(int order, int row) {
  finish_block();
  if (g_chase > FIRST) { from_start(); arrive(); }
  g_chase = AT_PLACE;
  g_sum_other = 1;
  if (order >= (int)w16(ah_ram + SONG + 0x14)) order = row = 0; /* the order list got shorter: the core would stop */
  if (g_loaded) call(HY_SET_POS, g_work, 0, (uint32_t)order, (uint32_t)row, 0);
}

/* Play from a position as the song itself gets there: the notes held since earlier rows, the instruments, volumes, tempo and
 * parameters. No note, echo or block of the old place sounds on. The song runs from its start twice without sound: first only
 * its ticks, to find the last fresh note of each track, then with the control work from those notes on. The last two thirds
 * of a second are mixed unheard. render() is silent on the way and shares the work out over its calls: the audio thread must
 * not stall. */
void hy_wasm_seek(int order, int row) {
  finish_block();
  if (!g_loaded) return;
  if (order < 0 || order >= (int)w16(ah_ram + SONG + 0x14)) order = row = 0;
  g_to_order = order;
  g_to_row = row;
  if (!order && !row) { from_start(); arrive(); return; }
  g_notes = 0;
  memset(g_view, 0, sizeof g_view);
  set_out(LOOK);
  g_sum_other = 1;
}

/* track from 0, instrument from 1, note 1-96, volume 0-64 */
void hy_wasm_note_on(int track, int instrument, int note, int volume) {
  finish_block();
  if (!g_loaded || track < 0 || track >= g_tracks || instrument < 1 || instrument > ah_ram[SONG + 0x11] || note < 1 || note > 96) return;
  g_sum_other = 1;
  call(HY_NOTE_ON, g_work, 0, (uint32_t)track, (uint32_t)instrument, (uint32_t)note);
  ah_wr16(g_work + VOICES + (uint32_t)track * VOICE_SIZE + HV_VOLUME, (uint16_t)(volume < 0 ? 0 : volume > 64 ? 64 : volume));
}

void hy_wasm_note_off(int track) {
  finish_block();
  g_sum_other = 1;
  if (g_loaded && track >= 0 && track < g_tracks) call(HY_NOTE_OFF, g_work, 0, (uint32_t)track, 0, 0);
}

/* `frames` stereo pairs at the output rate; the frames made. */
int hy_wasm_render(float *out, int frames) {
  if (!g_loaded) return 0;
  if (g_chase) {
    for (int n = 0; g_chase && n < CHASE_SLICES; n++) chase_step();
    memset(out, 0, (size_t)frames * 2 * sizeof *out);
    return g_loaded ? frames : 0;
  }
  const double step = AH_PAULA_HZ / g_period / g_rate;
  for (int n = 0; n < frames; n++) {
    double left = 0, right = 0, need = step;
    int c, i = 0;
    while (need > 1e-9) {
      if (g_phase >= g_block) {
        if (!g_making) begin_block();
        take_block();
        if (!g_loaded) return n;
        g_phase -= g_block;
        begin_block();
        g_owed = 0;
      }
      i = (int)g_phase;
      double part = i + 1 - g_phase;
      if (part > need) part = need;
      left += g_now[i * 2] * part;
      right += g_now[i * 2 + 1] * part;
      g_phase += part;
      if (i + 1 - g_phase < 1e-9) g_phase = i + 1;
      need -= part;
    }
    out[n * 2] = (float)(left / step);
    out[n * 2 + 1] = (float)(right / step);
    /* shortcut: a scope takes the nearest sample, average as above when a scope must be exact. */
    if (n < VIEW) for (c = 0; c < g_tracks && c < SCOPES; c++) g_view[c][n] = g_scope[g_sounding][c][i];
  }
  /* The next block's share of this call, a quarter ahead of need. */
  if (!g_making) begin_block();
  g_owed += 1.25 * (g_cost + g_extra) * frames * step / g_block;
  while ((g_making == MIXING || g_making == BUILDING) && g_owed > 0) {
    advance();
    g_owed -= 1;
  }
  return frames;
}

/* The order and row at the end of the block that sounds. */
int hy_wasm_order(void) { return !g_loaded ? -1 : g_chase ? g_to_order : g_order; }
int hy_wasm_row(void) { return !g_loaded ? -1 : g_chase ? g_to_row : g_row; }

/* One block exactly as the core leaves it, 4 x block bytes, for the comparison
 * with the Musashi reference (tests). Not to be mixed with render(). */
int hy_wasm_mix_block(unsigned char *out) {
  while (g_chase) chase_step();
  if (!g_loaded) return 0;
  if (!g_making) begin_block();
  finish_block();
  g_making = 0;
  if (g_loaded) sum_block();
  for (int c = 0; c < 4; c++) memcpy(out + c * g_block, ah_ram + g_out + c * MAX_BLOCK, g_block);
  return g_loaded ? g_block : 0;
}

/* ---- the file for the grid; every routine wants a file hy_wasm_check passed ---- */

/* out: flags, period, tracks, instruments, patterns, orders, restart, speed, tempo, text offset, track table offset; then
 * the order list; per pattern its data offset and rows; per instrument its kind and patch offset. Returns the count; out NULL only counts. */
int hy_wasm_describe(const unsigned char *f, int *out) {
  const int instruments = f[0x11], patterns = (int)w16(f + 0x12), orders = (int)w16(f + 0x14);
  int i, n = 0;
  if (!out) return 11 + orders + 2 * patterns + 2 * instruments + 1;
  out[n++] = (int)w16(f + 0x06);
  out[n++] = (int)w16(f + 0x08);
  out[n++] = f[0x10];
  out[n++] = instruments;
  out[n++] = patterns;
  out[n++] = orders;
  out[n++] = (int)w16(f + 0x16);
  out[n++] = f[0x18];
  out[n++] = (int)w16(f + 0x1A);
  out[n++] = (int)w32(f + 0x34);
  out[n++] = (int)w32(f + 0x20);
  for (i = 0; i < orders; i++) out[n++] = (int)w16(f + w32(f + 0x24) + i * 2);
  for (i = 0; i < patterns; i++) {
    const unsigned char *p = f + w32(f + 0x28) + i * 8;
    out[n++] = (int)w32(p);
    out[n++] = (int)w16(p + 4);
  }
  for (i = 0; i < instruments; i++) {
    out[n++] = f[w32(f + 0x2C) + i * 24];
    out[n++] = (int)w32(f + w32(f + 0x2C) + i * 24 + 4);
  }
  out[n++] = f[0x0D]; /* extra commands per cell */
  return n;
}

/* A cell as the grid shows it: the file's bytes (six, and four for each extra command), its volume 1-65 as the volume column's $10-$50. */
void hy_wasm_decode_cells(const unsigned char *cells, int count, unsigned char *grid, int extras) {
  const int size = 6 + 4 * extras;
  for (int i = 0; i < count * size; i++) grid[i] = i % size == 2 && cells[i] ? cells[i] + 15 : cells[i];
}

/* Back; 0 when the player has no such cell (a command typed halfway). */
int hy_wasm_encode_cell(const unsigned char *grid, int instruments, int orders, unsigned char *cell, int extras) {
  memcpy(cell, grid, 6 + 4 * extras);
  if (grid[2]) {
    if (grid[2] < 0x10) return 0;
    cell[2] = grid[2] - 15;
  }
  return !bad_cell(cell, (unsigned)instruments, (unsigned long)orders, (unsigned)extras);
}

/* ---- the parameters of a file, for the editors ---- */

/* 1 and up: the patch of that instrument. 257 and up, a subtractive instrument: its kind (1 live, 3 frozen), and the
 * length, lowest and highest note of the frozen one (0 when live). The song block is packed: four channels (0/1), 22030 Hz (0/1), target
 * processor, target clock (two bytes), restart (two), ticks per row, effect switches, samples per tick (two). */
enum { BLOCK_SONG = -2, BLOCK_TEXT = -1, BLOCK_EFFECTS = 0, BLOCK_FREEZE = 256, SONG_BYTES = 11, FREEZE_BYTES = 4 };

static const unsigned char song_fields[] = {0x0C, 0x0E, 0x0F, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x1B};

static const unsigned char freeze_fields[FREEZE_BYTES] = {0, 2, 8, 9};

/* The table entry behind a freeze block; 0: no such instrument, or one that cannot be frozen. */
static unsigned long freeze_at(const unsigned char *f, int block) {
  const unsigned long at = w32(f + 0x2C) + (block - BLOCK_FREEZE - 1) * 24ul;
  return block > BLOCK_FREEZE && block <= BLOCK_FREEZE + f[0x11] && (f[at] == 1 || f[at] == 3) ? at : 0;
}

static unsigned long block_at(const unsigned char *f, int block, int *size) {
  *size = 0;
  if (block == BLOCK_TEXT && w32(f + 0x34)) *size = 32 + f[0x11] * 24;
  if (block == BLOCK_TEXT) return w32(f + 0x34);
  if (block == BLOCK_EFFECTS) { *size = EFFECTS; return w32(f + 0x30); }
  if (block < 1 || block > f[0x11]) return 0;
  *size = PATCH;
  return w32(f + w32(f + 0x2C) + (block - 1) * 24 + 4);
}

/* The bytes of a block; its size, 0 when the file has none. out NULL only measures. */
int hy_wasm_read_block(const unsigned char *f, int block, unsigned char *out) {
  int size;
  unsigned i;
  const unsigned long at = block_at(f, block, &size);
  if (block == BLOCK_SONG) {
    if (!out) return SONG_BYTES;
    out[0] = f[0x07] & 1;
    out[1] = w16(f + 0x08) == 161;
    for (i = 0; i < sizeof song_fields; i++) out[2 + i] = f[song_fields[i]];
    return SONG_BYTES;
  }
  if (block > BLOCK_FREEZE) {
    const unsigned long own = freeze_at(f, block);
    for (i = 0; own && out && i < FREEZE_BYTES; i++) out[i] = f[own + freeze_fields[i]];
    return own ? FREEZE_BYTES : 0;
  }
  if (out) memcpy(out, f + at, size);
  return size;
}

/* Puts an empty title and empty instrument names behind a file that has none; `f` has room for 32 + 24 per instrument + 3
 * more bytes. The new length, the old one when the file has names. */
unsigned long hy_wasm_add_text(unsigned char *f, unsigned long length) {
  const unsigned long at = (length + 3) & ~3ul, end = at + 32 + f[0x11] * 24ul;
  int i;
  if (w32(f + 0x34)) return length;
  memset(f + length, 0, end - length);
  for (i = 0; i < 4; i++) {
    f[0x34 + i] = (unsigned char)(at >> (24 - i * 8));
    f[0x38 + i] = (unsigned char)(end >> (24 - i * 8));
  }
  return end;
}

/* Writes a block of the size read_block gives into the file. 0, or -1: the player would refuse that file, which is left as it was. */
int hy_wasm_write_block(unsigned char *f, unsigned long length, int block, const unsigned char *in) {
  unsigned char old[32 + 255 * 24], head[HEADER];
  int size;
  unsigned i;
  unsigned long at;
  if (hy_validate(f, length)) return -1;
  at = block_at(f, block, &size);
  if (block == BLOCK_SONG) {
    unsigned char *track = f + w32(f + 0x20);
    memcpy(head, f, HEADER);
    memcpy(old, track, f[0x10]);
    /* The track table holds Paula channels in one mode and pans in the other: tracks go to channels 0-3 in turn,
     * and back to the side where Paula plays that channel (0 and 3 left, 1 and 2 right). */
    if ((in[0] ^ f[0x07]) & 1)
      for (i = 0; i < f[0x10]; i++) track[i] = in[0] & 1 ? i & 3 : track[i] == 1 || track[i] == 2 ? 255 : 0;
    f[0x07] = (unsigned char)((f[0x07] & ~1) | (in[0] & 1));
    f[0x08] = 0;
    f[0x09] = in[1] ? 161 : 124;
    f[0x0A] = (unsigned char)((in[1] ? 440 : 572) >> 8);
    f[0x0B] = (unsigned char)(in[1] ? 440 : 572);
    for (i = 0; i < sizeof song_fields; i++) f[song_fields[i]] = in[2 + i];
    if (!hy_validate(f, length)) return 0;
    memcpy(f, head, HEADER);
    memcpy(track, old, f[0x10]);
    return -1;
  }
  if (block > BLOCK_FREEZE) {
    if (!(at = freeze_at(f, block)) || (in[0] != 1 && in[0] != 3)) return -1;
    for (i = 0; i < FREEZE_BYTES; i++) { old[i] = f[at + freeze_fields[i]]; f[at + freeze_fields[i]] = in[i]; }
    if (!hy_validate(f, length)) return 0;
    for (i = 0; i < FREEZE_BYTES; i++) f[at + freeze_fields[i]] = old[i];
    return -1;
  }
  if (!size) return -1;
  memcpy(old, f + at, size);
  memcpy(f + at, in, size);
  if (!hy_validate(f, length)) return 0;
  memcpy(f + at, old, size);
  return -1;
}

/* ---- another shape: tracks, orders, patterns, and samples ---- */

static void put32(unsigned char *out, unsigned long at, unsigned long v) {
  int i;
  if (out) for (i = 0; i < 4; i++) out[at + i] = (unsigned char)(v >> (24 - i * 8));
}

/* `size` bytes (zeros when `from` is NULL) at the next multiple of four behind `end`; their offset. */
static unsigned long put(unsigned char *out, unsigned long *end, const unsigned char *from, unsigned long size) {
  const unsigned long at = (*end + 3) & ~3ul;
  if (out) {
    memset(out + *end, 0, at + size - *end);
    if (from) memcpy(out + at, from, size);
  }
  *end = at + size;
  return at;
}

/* The song `f` with other tracks, orders and patterns; its settings, instruments, samples, effects and names stay.
 * shape: tracks, patterns, orders; for each track the track of `f` it was, or -1; the order list; the rows of each
 * pattern; the extra commands per cell. cells: all patterns, one after the other. The new length; out NULL only measures. */
unsigned long hy_wasm_reshape(const unsigned char *f, const int *shape, const unsigned char *cells, unsigned char *out) {
  const int tracks = shape[0], patterns = shape[1], orders = shape[2], count = f[0x11];
  const int *was = shape + 3, *order = was + tracks, *rows = order + orders, extras = rows[patterns];
  const unsigned char *pans = f + w32(f + 0x20), *old = f + w32(f + 0x2C);
  unsigned long end = HEADER, at, table;
  int i, j;
  if (out) memcpy(out, f, HEADER);
  at = put(out, &end, 0, (unsigned long)tracks);
  put32(out, 0x20, at);
  for (i = 0; out && i < tracks; i++) /* a new track: the centre, or the next Paula channel */
    out[at + i] = was[i] >= 0 && was[i] < f[0x10] ? pans[was[i]] : f[0x07] & 1 ? i & 3 : 128;
  at = put(out, &end, 0, (unsigned long)orders * 2);
  put32(out, 0x24, at);
  for (i = 0; out && i < orders; i++) {
    out[at + i * 2] = (unsigned char)(order[i] >> 8);
    out[at + i * 2 + 1] = (unsigned char)order[i];
  }
  table = put(out, &end, old, (unsigned long)count * 24);
  put32(out, 0x2C, table);
  for (i = 0; i < count; i++) put32(out, table + i * 24 + 4, put(out, &end, f + w32(old + i * 24 + 4), PATCH));
  for (i = 0; i < count; i++) {
    const unsigned char *own = old + i * 24;
    if (!w32(own + 12)) continue;
    for (j = 0; j < i && memcmp(old + j * 24 + 8, own + 8, 8); j++) {}
    if (j == i) put32(out, table + i * 24 + 8, put(out, &end, f + w32(own + 8), w32(own + 12) + 1));
    else if (out) memcpy(out + table + i * 24 + 8, out + table + j * 24 + 8, 4); /* two instruments share it */
  }
  put32(out, 0x30, put(out, &end, f + w32(f + 0x30), EFFECTS));
  if (w32(f + 0x34)) put32(out, 0x34, put(out, &end, f + w32(f + 0x34), 32 + count * 24ul));
  if (w32(f + 0x3C)) {
    const unsigned char *waves = f + w32(f + 0x3C);
    table = put(out, &end, waves, 4 + waves[0] * 8ul);
    put32(out, 0x3C, table);
    for (i = 0; i < waves[0]; i++) {
      const unsigned char *own = waves + 4 + i * 8;
      put32(out, table + 4 + i * 8, put(out, &end, f + w32(own), (unsigned long)own[4] << own[5]));
    }
  }
  table = put(out, &end, 0, (unsigned long)patterns * 8);
  put32(out, 0x28, table);
  for (i = 0; i < patterns; i++) {
    const unsigned long size = (unsigned long)rows[i] * tracks * (6 + 4 * extras);
    put32(out, table + i * 8, put(out, &end, cells, size));
    put32(out, table + i * 8 + 4, (unsigned long)rows[i] << 16);
    cells += size;
  }
  if (out) {
    out[0x05] = extras ? 2 : 1; /* without extra commands the version every player reads */
    out[0x0D] = (unsigned char)extras;
    out[0x10] = (unsigned char)tracks;
    put32(out, 0x12, (unsigned long)patterns << 16 | (unsigned long)orders);
    if ((int)w16(f + 0x16) >= orders) out[0x16] = out[0x17] = 0;
  }
  put32(out, 0x38, end);
  return end;
}

/* The sample of an instrument: file offset, length, loop start, loop length, rate. */
void hy_wasm_sample(const unsigned char *f, int instrument, int *out) {
  const unsigned char *own = f + w32(f + 0x2C) + (instrument - 1) * 24;
  int i;
  for (i = 0; i < 4; i++) out[i] = (int)w32(own + 8 + i * 4);
  out[4] = (int)w16(own + 2);
}

/* Gives an instrument another sample, without a loop. It goes behind the song, so nothing else moves; in the place of the
 * old one when that is last and has no other user. `f` has room for size + 4 more bytes. The new length, or 0: refused. */
unsigned long hy_wasm_set_sample(unsigned char *f, unsigned long length, int instrument, int rate, const unsigned char *sample, unsigned long size) {
  unsigned char *table = f + w32(f + 0x2C), *own = table + (instrument - 1) * 24;
  unsigned long end = length, at;
  int i, users = 0;
  if (instrument < 1 || instrument > f[0x11] || own[0] || !size || rate < 1 || rate > 65535) return 0;
  for (i = 0; i < f[0x11]; i++) if (w32(table + i * 24 + 12) && w32(table + i * 24 + 8) + w32(table + i * 24 + 12) + 1 == length) users++;
  if (users == 1 && w32(own + 12) && w32(own + 8) + w32(own + 12) + 1 == length) end = w32(own + 8);
  at = put(f, &end, sample, size);
  f[end++] = 0;
  own[2] = (unsigned char)(rate >> 8);
  own[3] = (unsigned char)rate;
  memset(own + 8, 0, 16);
  put32(own, 8, at);
  put32(own, 12, size);
  put32(f, 0x38, end);
  return hy_validate(f, end) ? 0 : end;
}

/* The wavetables of a file, packed: their number, frames and power of each, then the levels of all. The size, 0 when the
 * player refuses the file. out NULL only measures. */
unsigned long hy_wasm_wavetables(const unsigned char *f, unsigned long length, unsigned char *out) {
  unsigned long at, end;
  unsigned i, count;
  if (hy_validate(f, length)) return 0;
  at = w32(f + 0x3C);
  count = at ? f[at] : 0;
  end = 1 + count * 2;
  if (out) out[0] = (unsigned char)count;
  for (i = 0; i < count; i++) {
    const unsigned char *own = f + at + 4 + i * 8;
    const unsigned long size = (unsigned long)own[4] << own[5];
    if (out) {
      memcpy(out + 1 + i * 2, own + 4, 2);
      memcpy(out + end, f + w32(own), size);
    }
    end += size;
  }
  return end;
}

/* Gives a song other wavetables, `size` bytes packed as above; none: no block. The block goes behind the song, in the place
 * of the old one when that is last. `f` has room for size + 6 per wavetable + 6 more bytes. The new length, or 0: refused,
 * as it is while an instrument plays a wavetable that is gone. */
unsigned long hy_wasm_set_wavetables(unsigned char *f, unsigned long length, const unsigned char *packed, unsigned long size) {
  const unsigned count = size ? packed[0] : 0;
  const unsigned char *levels = packed + 1 + count * 2;
  unsigned long end = length, need = 1 + count * 2ul, at, to;
  unsigned i;
  if (!size || size < need || hy_validate(f, length)) return 0;
  for (i = 0; i < count; i++) {
    if (packed[2 + i * 2] > 7) return 0;
    need += (unsigned long)packed[1 + i * 2] << packed[2 + i * 2];
  }
  if (size != need) return 0;
  if ((at = w32(f + 0x3C)) != 0) {
    unsigned long last = at + 4 + f[at] * 8ul;
    int behind = 1;
    for (i = 0; i < f[at]; i++) {
      const unsigned char *own = f + at + 4 + i * 8;
      const unsigned long start = w32(own), stop = start + ((unsigned long)own[4] << own[5]);
      if (start <= at) behind = 0;
      if (stop > last) last = stop;
    }
    if (behind && last == length) end = at;
  }
  at = 0;
  if (count) {
    const unsigned long all = size - 1 - count * 2ul;
    at = put(f, &end, NULL, 4 + count * 8ul + all);
    f[at] = (unsigned char)count;
    to = at + 4 + count * 8ul;
    memcpy(f + to, levels, all);
    for (i = 0; i < count; i++) {
      put32(f, at + 4 + i * 8, to);
      memcpy(f + at + 8 + i * 8, packed + 1 + i * 2, 2);
      to += (unsigned long)packed[1 + i * 2] << packed[2 + i * 2];
    }
  }
  put32(f, 0x3C, at);
  put32(f, 0x38, end);
  return hy_validate(f, end) ? 0 : end;
}

#include "mod_to_hyb.c"
#include "hy_double.c"

/* The song with its samples at twice their rate and its new length; out NULL only measures. 0: the file is not valid or hy_double refuses it. */
unsigned long hy_wasm_double(const unsigned char *f, unsigned long length, unsigned char *out) {
  return hy_validate(f, length) ? 0 : hy_double(f, length, out);
}

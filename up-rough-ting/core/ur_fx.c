/* ur_fx.c - see ur_fx.h. How the controls sit on the effects is ours: the box's divisions and ranges are not known. */
#include <string.h>

#include "ur_fx.h"

/* parameter numbers of ur_voice_effects[] */
enum { DELAY_TIME = 0, DELAY_WET = 3, DELAY_DRY = 4, DELAY_ECHO = 5, REVERB_DRY = 0, REVERB_WET = 1, REVERB_TIME = 2 };
#define LONGEST (11 * UR_ONE / 10) /* seconds in the delay line */

/* Our rule: eight steps of the beat, 1/32, 1/16, 1/8 triplet, 1/8, 1/8 dotted, 1/4, 1/4 dotted, 1/2. Too long for the line at
 * a slow tempo: half of it, which is still in step. */
static int delay_time(const int *master) {
  static const int parts[8] = {3, 6, 8, 12, 18, 24, 36, 48}; /* 1/24 of a beat */
  int time = 2500000 * parts[master[UR_MASTER_DELAY_TIME] >> 5] / master[UR_MASTER_TEMPO];
  while (time > LONGEST) time /= 2;
  return time;
}

void ur_fx_init(ur_fx *f, void *memory, int rate) {
  memset(f, 0, sizeof *f);
  ur_voice_init(&f->host, memory, UR_FX_MEMORY(rate), rate);
  f->end = f->quiet = rate / 10 * 12; /* longer than the delay line */
}

void ur_fx_set(ur_fx *f, const int *master) {
  static const int delay[1] = {UR_E_DELAY}, reverb[2] = {UR_E_REVERB, UR_E_LOWPASS};
  const int effect = master[UR_MASTER_EFFECT], kind = effect == UR_FX_DELAY || effect == UR_FX_REVERB ? effect : UR_FX_OFF;
  ur_voice *v = &f->host;
  if (kind != f->kind) {
    f->kind = kind;
    ur_voice_chain(v, kind == UR_FX_REVERB ? 2 : kind == UR_FX_DELAY, kind == UR_FX_REVERB ? reverb : delay, 0);
  }
  if (kind == UR_FX_DELAY) {
    v->row[0].whole = 1;
    ur_voice_set(v, 0, DELAY_DRY, 0);
    ur_voice_set(v, 0, DELAY_WET, UR_ONE);
    ur_voice_set(v, 0, DELAY_TIME, delay_time(master));
    ur_voice_set(v, 0, DELAY_ECHO, master[UR_MASTER_DELAY_FEEDBACK] * 9500 / 255); /* ours: .95 at most, so it always ends */
  } else if (kind == UR_FX_REVERB) {
    ur_voice_set(v, 0, REVERB_DRY, 0);
    ur_voice_set(v, 0, REVERB_WET, UR_ONE);
    ur_voice_set(v, 0, REVERB_TIME, master[UR_MASTER_REVERB_SIZE] * UR_ONE / 255);
    ur_voice_set(v, 1, 0, 6 * UR_ONE / 10 + master[UR_MASTER_REVERB_COLOUR] * 4000 / 255); /* low pass from 1.8 kHz to open */
  }
}

int ur_fx_render(ur_fx *f, short *left, short *right, int frames, int fed) {
  int i, sound = 0;
  if (fed && f->kind == UR_FX_OFF) fed = 0;
  if (!fed && f->quiet >= f->end) return 0;
  if (f->quiet >= f->end) for (i = 0; i < f->host.rows; i++) f->host.row[i].fresh = 1; /* no glide from a time of long ago */
  if (fed) for (i = 0; i < frames; i++) { left[i] = (short)(left[i] * 2); right[i] = (short)(right[i] * 2); }
  ur_voice_render(&f->host, fed ? left : 0, fed ? right : 0, left, right, frames);
  for (i = 0; i < frames; i++) sound |= (left[i] /= 2) | (right[i] /= 2);
  f->quiet = fed || sound ? 0 : f->quiet + frames;
  return 1;
}

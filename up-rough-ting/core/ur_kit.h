/* ur_kit.h - pads, groups and voices: turns notes into calls of the Amiga Hybrid's 68k core. README.md says what each call does. */
#ifndef UR_KIT_H
#define UR_KIT_H

#include "ur_core.h"
#include "ur_fx.h"
#include "ur_pack.h"

#define UR_SOUNDS 1000 /* sound numbers 0 to 999; 0 = empty */
#define UR_MAX_BLOCK 572

/* Runs the routine at `entry` of hy_core.s with a0-a4 and d0-d2; gives its d0. */
typedef ur_u32 ur_call(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]);

typedef struct { ur_u32 at, frames; int rate; } ur_loaded;
typedef struct {
  int pad, note, velocity, held;
  int silent;   /* a loop that is switched off: its place runs on */
  int song;     /* started by a note of the song: its note off stops a loop */
  ur_u32 age;
} ur_kit_voice;

typedef struct {
  ur_u8 *ram;            /* the 68k's memory, byte 0 */
  ur_u32 base, end;      /* our part of it */
  ur_u32 work, out, samples, free;
  ur_call *call;
  void *host;
  int block;
  ur_u32 notes;
  int song;              /* the note that comes in is one of the song, see ur_song_on */
  int pad[UR_PADS][UR_PAD_COUNT], group[UR_GROUPS][UR_GROUP_COUNT], master[UR_MASTER_COUNT];
  ur_loaded sound[UR_SOUNDS];
  ur_kit_voice voice[UR_VOICES];
  ur_u32 send, send_out; /* a second work memory of the core: the same voices at the level of their send, into the effect */
  ur_fx fx;
} ur_kit;

int ur_init(ur_kit *k, ur_u8 *ram, ur_u32 base, ur_u32 end, int block, ur_call *call, void *host);
void ur_set(ur_kit *k, int block, int index, int id, int value);
int ur_get(const ur_kit *k, int block, int index, int id);
int ur_load_sample(ur_kit *k, int sound, const short *pcm, ur_u32 frames, int channels, int rate);
void ur_clear_samples(ur_kit *k);
void ur_note_on(ur_kit *k, int pad, int velocity);
void ur_note_off(ur_kit *k, int pad);
/* A note of the song. On a Loop pad it starts the loop at its beginning and sounding, every time, and its note off stops
 * it; a note from the hand (ur_note_on) switches a running loop off and on. The other modes: as ur_note_on. */
void ur_song_on(ur_kit *k, int pad, int velocity);
void ur_song_key_on(ur_kit *k, int pad, int note, int velocity); /* the same at a key; its note off is ur_key_off */
/* Bit n: pad first + n sounds now (a loop that is switched off does not). 12 pads. */
int ur_sounding(ur_kit *k, int first);
void ur_key_on(ur_kit *k, int pad, int note, int velocity);
void ur_key_off(ur_kit *k, int pad, int note);
void ur_all_off(ur_kit *k);
ur_u32 ur_render(ur_kit *k);

#endif

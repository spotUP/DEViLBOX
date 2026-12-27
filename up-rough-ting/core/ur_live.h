/* ur_live.h - the live loop: catches the last bar of the whole output and plays it round until it is let go.
 * Sound is 14 bit, left and right apart, as ur_kit.c gives it to ur_punch.c. ur_live(ur, state) is in ur_kit.c. */
#ifndef UR_LIVE_H
#define UR_LIVE_H

/* Samples of the longest bar. The platform sets it: 131072 is 4.6 s, 512 KB, a bar of four from 53 BPM on; 65536 is 256 KB and
 * 105 BPM. A longer bar is halved until it fits, so the loop is then its half or quarter. */
#ifndef UR_LIVE_FRAMES
#define UR_LIVE_FRAMES 131072
#endif
#define UR_LIVE_MEMORY (UR_LIVE_FRAMES * 4)
#define UR_LIVE_FADE 128 /* samples between the music and the loop, 4.5 ms: the gate of a voice takes as long */

/* Off: let go at once. On: catch. Leave: let go so that the music is back on the next bar line. Nothing is recorded while a loop plays,
 * so after it a catch waits until a full bar has been heard: `wait` is set and `state` stays off until then. */
enum { UR_LIVE_OFF, UR_LIVE_ON, UR_LIVE_LEAVE };

typedef struct {
  short *tape;                    /* the last bar before the master volume, each sample at its place in the bar, so a loop is only a tape that is no longer written */
  unsigned long long bar, pace;   /* what `length` was worked out from */
  unsigned long long part;        /* the bar, or what of it fits */
  int length, at, stale;          /* samples of the bar; where the next one goes; stale: a loop has played, the recording starts anew */
  int bent;                       /* the length is new: the end of the bar does not lead into its beginning yet */
  int lift[2], lifts;             /* takes the step out of a place where the recording starts anew */
  int state, wait;
  int heard;                      /* samples recorded since the last loop, up to a bar */
  int loop, place, gain, seam;    /* samples of the caught bar, 0 = none; the place in it; 128 = all; seam: the first fade is not over */
  int level, back;                /* the master volume, and what takes it out of the sound: 256 = 1 */
  int size, start;                /* wanted: 0 a bar to 4 a sixteenth; 1/256 of the bar */
  int size_now, start_now;
  int next, first, off;           /* where the next piece begins; the piece's place in the recording; the place in the piece */
  int read, old, cross;           /* the place read last; where the sound before goes on, and for how many samples */
} ur_live_stage;

/* `memory` holds UR_LIVE_MEMORY bytes, aligned to 2, and stays the caller's. */
void ur_live_init(ur_live_stage *l, void *memory);
void ur_live_set(ur_live_stage *l, int state);
/* The piece of the bar that plays: size 0 to 4 = the bar, 1/2, 1/4, 1/8, 1/16; start in 1/256 of the bar, without use for a whole bar. */
void ur_live_piece(ur_live_stage *l, int size, int start);
/* In place, for every block, held or not: it records. phase, bar and pace as in ur_punch_render; level: the master volume that is
 * in the sound, 0 to 256. Gives 0 when the sound was not touched. */
int ur_live_render(ur_live_stage *l, short *left, short *right, int n, unsigned long long phase, unsigned long long bar,
  unsigned long long pace, int level);

#endif

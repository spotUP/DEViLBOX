/* ur_core.h - what the browser and the Amiga program call. README.md says what each call does.
 * Portable C: no library but memcpy and memset, big-endian writes into the 68k's memory, no floating point. */
#ifndef UR_CORE_H
#define UR_CORE_H

#include "ur_params.h"

#define UR_PADS 48
#define UR_GROUPS 4
#define UR_SYNTHS 12
#define UR_VOICES 12
#define UR_FIRST_NOTE 36 /* MIDI note of pad 0; twelve notes a group */
#define UR_PATCH 48      /* patch bytes of a synth preset; its UR_SYNTH parameters are numbered from here */

/* Values of the choices */
enum { UR_PLAY_ONESHOT, UR_PLAY_KEY, UR_PLAY_LEGATO, UR_PLAY_LOOP };
enum { UR_TIME_OFF, UR_TIME_TEMPO, UR_TIME_BARS, UR_TIME_REVERSE };
enum { UR_FX_OFF, UR_FX_DELAY, UR_FX_REVERB, UR_FX_DISTORTION, UR_FX_CHORUS, UR_FX_FILTER, UR_FX_COMPRESSOR, UR_FX_PHASER };
/* How a loop leaves that the hand switches off. */
enum { UR_OUT_ECHO, UR_OUT_TAPE, UR_OUT_FADE, UR_OUT_CUT };
/* Punch effects by pad in the order 7 8 9 4 5 6 1 2 3 dot 0 ENTER; only these three have a source. */
enum { UR_PUNCH_STUTTER, UR_PUNCH_OCTAVE_DOWN, UR_PUNCH_BIT_CRUSH, UR_PUNCHES = 12 };

enum { UR_BLOCK_PAD, UR_BLOCK_GROUP, UR_BLOCK_MASTER, UR_BLOCK_SYNTH };

#endif

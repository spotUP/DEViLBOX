/* ur_song_kit.h - writes a project (controls, sounds, song) as the kit file that up-rough-ting/amiga/tg_play.c reads.
 * The format: up-rough-ting/amiga/README.md, "Kit file". The Amiga program does not have this file. */
#ifndef UR_SONG_KIT_H
#define UR_SONG_KIT_H

#include "ur_kit.h"

/* The project is one list of numbers:
 *   UR_KIT_HEAD numbers, see the enum
 *   for each control: block, index, id, value, as ur_set takes them
 *   for each sound: number, rate, channels, frames; the frames of all of them follow each other in `pcm`
 *   for each channel: 1 = muted
 *   for each played row, in the order they play: its tick, 1 = a pattern begins here, and a cell of UR_KIT_CELL numbers for each channel */
enum {
  UR_KIT_CONTROLS, UR_KIT_SOUNDS, UR_KIT_CHANNELS, UR_KIT_ROWS,
  UR_KIT_END,     /* the tick behind the last row */
  UR_KIT_BEAT,    /* ticks of a beat */
  UR_KIT_VOLUME,  /* what a note with an instrument sets the channel to, 0 to 64 */
  UR_KIT_TEMPO,   /* 1/100 BPM as the song has it, which can be outside of the control */
  UR_KIT_TEMPOS,  /* how many tempos the song has */
  UR_KIT_SWING,   /* 1 = swing or a groove is on */
  UR_KIT_LOOP,    /* 1 = the song does not go back to its beginning */
  UR_KIT_HEAD
};
/* note: 0 none, 1 + MIDI note, UR_KIT_NOTE_OFF, or UR_KIT_NOTE_OTHER. instrument: 0 none, 1 this kit, 2 another one.
 * flags: the 303 step, bit 0 mute, bit 1 any other, bit 2 tie. chance: 1 to 99 percent, else always.
 * column: the volume column, 0 none, 1 + the level of 0 to 64, or more for an effect.
 * Then type and value of the eight effect columns. */
enum { UR_KIT_NOTE_OFF = 200, UR_KIT_NOTE_OTHER = 201, UR_KIT_COLUMN_FULL = 65, UR_KIT_CELL = 5 + 2 * 8 };

/* The file, to be freed by the caller; 0 = no memory. What the player cannot play is told in `notices`, one sentence a line. */
ur_u8 *ur_song_kit(const int *project, const short *pcm, ur_u32 *length, char *notices, int notice_room);

#endif

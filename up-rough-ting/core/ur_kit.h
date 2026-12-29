/* ur_kit.h - pads, groups and voices: turns notes into calls of the Amiga Hybrid's 68k core. README.md says what each call does. */
#ifndef UR_KIT_H
#define UR_KIT_H

#include "ur_core.h"
#include "ur_fx.h"
#include "ur_live.h"
#include "ur_punch.h"
#include "ur_pack.h"

#define UR_SOUNDS 1000 /* sound numbers 0 to 999; 0 = empty */
#define UR_MAX_BLOCK 572

/* Runs the routine at `entry` of hy_core.s with a0-a4 and d0-d2; gives its d0. */
typedef ur_u32 ur_call(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]);

typedef unsigned long long ur_beats; /* musical time and its lengths: 2^40 = one beat */
#define UR_BEAT (1ull << 40)
#define UR_ECHO_LENGTH(rate) ((rate) / 10 * 11) /* samples, a beat from 55 BPM on */

/* back: the same backwards, made when a pad asks for it. lead: the answer of lead_of for the piece at lead_at of lead_frames
 * frames (0 = none kept), so a loop that starts does not read 60 ms of its sound inside a block of sound. */
typedef struct { ur_u32 at, frames, back; int rate; ur_u32 lead_at, lead_frames, lead; } ur_loaded;
typedef struct {
  int pad, note, velocity, held;
  int root;     /* started without a key: its note is the pad's Root Note and moves with it */
  int key;      /* 0 = a sample, else a synth and the note of the core it plays, 1 to 96 */
  int silent;   /* a loop that is switched off: its place runs on */
  int song;     /* started by a note of the song: its note off stops a loop */
  int keys;     /* a key of Keys, song = 1 too: only its own release ends it, and on a Loop pad it sounds over the loop of the hand */
  ur_u32 age;
  int rate, timed;      /* timed: 0 own speed, 1 fitted by pitch, 2 by slices */
  ur_u32 frames, lead;  /* what plays; frames of silence before its first hit, which a loop skips */
  ur_beats start;       /* the clock where it began: the place of a fitted voice is always worked out from here */
  ur_beats span, loop;  /* how long the frames last, and after how long they come again */
  ur_u32 slice, slice_end, slice_at; /* the slice that plays, counted from 1; its end; where it was a block ago */
  int second, fade;     /* the word for VOICE_VOLUME, and 0 to 128 of it */
  /* the way out of a loop the hand has switched off: silent = 1, and it still sounds while leave is not 0 */
  int leave, level;     /* 1 + UR_OUT_*; 1024 = as loud as it was */
  int gone, length;     /* samples of the way */
  ur_u32 tape, tape_part; /* Tape Stop: where it is; the voice's own place runs on */
  ur_beats on;          /* the clock when it began to sound */
  int gate, mute;       /* 128 = open: the group's Time and a One-shot of its mute group shut it. mute: 1 a One-shot has the word, 2 it comes back */
  int bend;             /* what the core has as VOICE_BEND, 1/64 semitones */
  int pedal;            /* its key is up, the sustain pedal holds it */
} ur_kit_voice;

/* Low Pass and High Pass of a group on one of its mixes; mix: 0 the sound as it is, 128 the filtered one. */
typedef struct { ur_voice_row row[2]; int mix; } ur_tone;

typedef struct {
  ur_u8 *ram;            /* the 68k's memory, byte 0 */
  ur_u32 base, end;      /* our part of it */
  ur_u32 work, out, samples, free;
  ur_call *call;
  void *host;
  ur_u32 (*more)(void *host, ur_u32 bytes); /* memory for a sound outside of ours, as an address of the 68k, 0 = none; the host takes it
                          * back at ur_clear_samples. Set after ur_init; 0 = the sounds lie behind the kit, up to `end` */
  ur_u32 waves;          /* the built wavetables, 0 = none: no preset asks for one, or there is no memory */
  int block;
  ur_u32 notes;
  int song;              /* the note that comes in is one of the song, see ur_song_on */
  int keys;              /* the note that comes in is a key of Keys, see ur_keys_on */
  int root;              /* the note that comes in has no key, see ur_kit_voice */
  int pad[UR_PADS][UR_PAD_COUNT], group[UR_GROUPS][UR_GROUP_COUNT], master[UR_MASTER_COUNT], synth[UR_SYNTHS][UR_PATCH + UR_SYNTH_COUNT];
  ur_loaded sound[UR_SOUNDS];
  ur_kit_voice voice[UR_VOICES];
  ur_u32 send, send_out; /* a second work memory of the core: the same voices at the level of their send, into the effect */
  ur_fx fx;
  const short *in[2];    /* a sound from outside for the main effect, left and right: `block` samples of 14 bits, or 0. Set before ur_render,
                          * which uses the first `made` of them. The sound itself is not in the output, only what the effect makes of it. */
  ur_live_stage live;
  ur_u32 live_age;       /* the last note before the live loop was caught: it and the ones before it are in the loop */
  int live_late; /* the second half of the bar, at the last block */
  ur_punch_stage punch;
  ur_voice tone;         /* the two filters; the rows of a group are copied in and out, so its tables are there once */
  ur_tone tones[3][UR_GROUPS]; /* the sound, the send, the echo of the layers that left */
  int bend, sustain, wheel[UR_GROUPS]; /* 1/64 semitones; the pedal is down; 0 to 255 */
  ur_u8 press[UR_PADS];
  ur_u32 sway;           /* the place in the vibrato, 2^32 = once round */
  /* The sidechain: samples since the note of the source and until it is over (0 = nothing is ducked), where the gain came from
   * and where it is, 1024 = 1. */
  struct { int gone, length, from, gain; } duck;
  int solo;              /* samples of the way to the effect alone, 128 = there */
  /* Echo Out: the voices that play their last beat again, with records like the core's, and the line in which that comes back. One for all layers. */
  ur_kit_voice again[UR_VOICES];
  ur_u32 again_records;
  short *echo;           /* left and right in turn, room for UR_ECHO_LENGTH */
  int echo_on, echo_new; /* new: the line holds nothing of this echo yet */
  int echo_delay, echo_back, echo_at, echo_low[2]; /* samples; of 32768; the place; the low pass */
  int echo_quiet, echo_hush; /* samples of silence; the last ones of an echo that is cut off */
  ur_beats clock, line, bar; /* one clock for all loops: now, a bar line, the length of a bar */
  ur_beats step;         /* the clock's way in one sample */
  long long owed;        /* what the clock still has to catch up, spread over some 0.1 s */
  int beats, tempo, runs, loose; /* runs: the clock is the song's; loose: the next sure beat of the song counts in full */
  ur_beats from;         /* where the voice begins that starts now */
  int due, made;         /* due: waiting pads start; made: samples of the last ur_render */
  ur_u8 wait[UR_PADS], wait_note[UR_PADS], wait_root[UR_PADS]; /* velocity, note and `root` of the loops that wait for the bar */
} ur_kit;

int ur_init(ur_kit *k, ur_u8 *ram, ur_u32 base, ur_u32 end, int block, ur_call *call, void *host);
void ur_set(ur_kit *k, int block, int index, int id, int value);
int ur_get(const ur_kit *k, int block, int index, int id);
int ur_load_sample(ur_kit *k, int sound, const short *pcm, ur_u32 frames, int channels, int rate);
/* What ur_load_sample makes of a sound, also for the writer of kit files: the frames that are kept, with the rate and how many frames
 * become one; then those frames as signed 8-bit mono. */
ur_u32 ur_sample_frames(ur_u32 frames, int *rate, ur_u32 *step);
void ur_sample_bytes(const short *pcm, ur_u32 frames, int channels, ur_u32 step, ur_u8 *out);
void ur_clear_samples(ur_kit *k);
void ur_note_on(ur_kit *k, int pad, int velocity);
void ur_note_off(ur_kit *k, int pad);
/* A note of the song. On a Loop pad it starts the loop at its beginning and sounding, every time, and its note off stops
 * it; a note from the hand (ur_note_on) switches a running loop off and on. The other modes: as ur_note_on. */
void ur_song_on(ur_kit *k, int pad, int velocity);
void ur_song_key_on(ur_kit *k, int pad, int note, int velocity); /* the same at a key; its note off is ur_key_off */
/* A key of Keys: as ur_song_key_on, but on a Loop pad the loop the hand started plays on, or waits on for its bar, and the key has a
 * voice of its own over it. ur_keys_off ends only what a key of Keys began. */
void ur_keys_on(ur_kit *k, int pad, int note, int velocity);
void ur_keys_off(ur_kit *k, int pad, int note);
/* The song is `phase` into its bar of `beats` beats, at `tempo` hundredths of BPM. `sure`: this is the beat itself, not a row that swing
 * may have moved. From now on a loop pressed by hand waits for the next bar of the song. */
void ur_clock(ur_kit *k, ur_beats phase, int tempo, int beats, int sure);
/* The song stopped: its voices end, the loops of the hand and the ones that wait go on, on their own clock. */
void ur_song_stop(ur_kit *k);
int ur_waiting(const ur_kit *k, int first); /* as ur_sounding: the loops that wait for the bar */
/* Bit n: pad first + n sounds now (a loop that is switched off does not). 12 pads. */
int ur_sounding(ur_kit *k, int first);
void ur_key_on(ur_kit *k, int pad, int note, int velocity);
void ur_key_off(ur_kit *k, int pad, int note);
void ur_all_off(ur_kit *k);
/* Hold a punch effect: pressure 1 to 255, again with each change of it; 0 lets go. Several can be held. ur_all_off keeps them. */
void ur_punch(ur_kit *k, int punch, int pressure);
/* The live loop (ur_live.h): UR_LIVE_ON catches the last bar of the output, UR_LIVE_OFF lets go at once, UR_LIVE_LEAVE on the next bar
 * line. Under it the song runs on unheard, and pads pressed from now on are heard over it. It goes on when the song stops and when the
 * tempo changes; ur_all_off ends it. Within a bar after a loop was let go a catch waits until that bar is full (live.wait). The microphone and voice sample are not in the kit's output, so they are not caught; the main effect on them is. */
void ur_live(ur_kit *k, int state);
void ur_live_window(ur_kit *k, int size, int start); /* see ur_live_piece; a catch goes back to the whole bar */
/* The player's other controls. They keep their value until the next call; ur_all_off lets go pressure and pedal.
 * Pressure 0 to 255 moves what the synth preset of the pad says (Pressure to Pitch, Rate, Cutoff); a pad or a group below 0 means all.
 * Modulation 0 to 255 is vibrato on top of the group's own. Bend -8192 to 8191 is two semitones down to two up. A sample that
 * lies on the clock by its pitch takes neither bend nor vibrato: it would leave the beat. */
void ur_pressure(ur_kit *k, int pad, int value);
void ur_modulation(ur_kit *k, int group, int value);
void ur_bend(ur_kit *k, int value);
void ur_sustain(ur_kit *k, int on); /* Key and Legato notes, and synth notes, sound on until the pedal is up */
/* Makes k->made samples: a block, or less when a loop, a slice or a waiting pad is due inside it. */
ur_u32 ur_render(ur_kit *k);

#endif

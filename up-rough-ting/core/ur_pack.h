/* ur_pack.h - opens the sound and effect packs a user has on disk: the zip packs and bare config.json of the EP-2350,
 * zips of WAV files, a single WAV, and the .pak of the EP-40. Portable C, no floating point; the browser and the Amiga
 * program use the same file. It reads only; nothing is guessed: what it does not know stands in `notices`.
 * Formats: thoughts/shared/research/riddim-ting-packs-and-samples-2026-12-26.md */
#ifndef UR_PACK_H
#define UR_PACK_H

typedef unsigned char ur_u8;
typedef unsigned int ur_u32;

#define UR_ONE 10000 /* numbers of a config are held times 10000 */
#define UR_PRESETS 4
#define UR_ROWS 8
#define UR_SLOTS 4
#define UR_REGIONS 8
#define UR_VALUES 8
#define UR_NAME 64
#define UR_COMMENT 200
#define UR_NONE (-1)

/* The effects of a chain; ur_effects[] has their parameters. UR_E_UNKNOWN keeps its row, so the row numbers stay right. */
enum { UR_E_UNKNOWN, UR_E_HIGHPASS, UR_E_LOWPASS, UR_E_DIST, UR_E_SSB, UR_E_RING, UR_E_REVERB, UR_E_HARMONY, UR_E_DELAY, UR_E_BALANCE, UR_E_SAMPLE, UR_EFFECTS };
typedef struct { const char *key; int low, high; } ur_effect_param;
typedef struct { const char *name; ur_effect_param params[UR_VALUES]; } ur_effect;
extern const ur_effect ur_effects[UR_EFFECTS];

enum { UR_SHAPE_SINE, UR_SHAPE_SQUARE, UR_SHAPE_SAWTOOTH, UR_SHAPE_RANDOM };
/* Play modes: of a voice slot (config.json) and of a pad (.pak). UR_NONE = the file names none. */
enum { UR_MODE_ONESHOT, UR_MODE_HOLD, UR_MODE_STARTSTOP, UR_MODE_KEY, UR_MODE_LEGATO, UR_MODE_LOOP };

typedef struct {
  int effect, bus;     /* bus: 0 in series, 1 or 2 */
  int given;           /* bit n: the file gives values[n]; the start value of the others is not published */
  int values[UR_VALUES];
} ur_row;

/* value = base + depth * position; row UR_NONE = no target. At the LFO instead of a row: `lfo` is 1. */
typedef struct { int row, param, depth, lfo; } ur_target;

typedef struct {
  int used;
  char name[UR_NAME], comment[UR_COMMENT];
  int rows;
  ur_row row[UR_ROWS];
  ur_target handle, shake, wobble; /* wobble is the target of the LFO */
  int shape, speed, phase;
  int trigger;         /* row of the SAMPLE the play button starts, UR_NONE = none */
} ur_preset;

typedef struct { int start, end, lowkey, highkey, root, loopstart, loopend; } ur_region;

typedef struct {
  char name[UR_NAME];
  int entry;           /* where in the file */
  int slot;            /* voice slot 0 to 3 from a samples list, else UR_NONE */
  int number;          /* sound number of a .pak, else UR_NONE */
  int mode;
  int rate, channels, bits, is_float, frames;
  int root, pitch, pan, amplitude, attack, release; /* UR_NONE = the file does not say; pan: see has_pan */
  int has_pan, has_pitch;
  int tempo;           /* hundredths of BPM, 0 = not known */
  int timed;           /* time.mode is bpm */
  int slices;          /* Beat Slices, our own key: only packs made in DEViLBOX have it; UR_NONE = not in the file */
  int loopstart, loopend; /* frames, loopend 0 = none */
  int regions;
  ur_region region[UR_REGIONS];
} ur_sound;

/* A project of a .pak, group a first, pad p01 first. Only this is read. Proof of each field and what stays unread:
 * thoughts/shared/research/ep40-project-format-2026-12-27.md */
#define UR_PROJECT_PADS 48
#define UR_SCENES 99
#define UR_UNREAD (-32768)
#define UR_BAR 384 /* 96 ticks to a quarter note; only scenes in 4/4 are read */
typedef struct { int tick, length; ur_u8 pad, key, velocity; } ur_pattern_note; /* pad 0 to 11, p01 first; key 60 = as recorded; velocity 1 to 127 */
typedef struct { int group, number, bars, note, notes; } ur_pattern; /* group 0 to 3, number 1 to 99, `note` is its first in the notes of the project */
typedef struct {
  char name[UR_NAME];
  int sound[UR_PROJECT_PADS];     /* sound number, 0 = the pad holds no sound of this pack */
  int synth[UR_PROJECT_PADS];     /* 1 to 10 = the pad plays that built-in synth of the box (numbers 1000 to 1009), 0 = none */
  int level[UR_PROJECT_PADS], release[UR_PROJECT_PADS]; /* the pad's own, over those of the sound or synth; UR_NONE = no usable value */
  int pitch[UR_PROJECT_PADS], pan[UR_PROJECT_PADS], attack[UR_PROJECT_PADS], choke[UR_PROJECT_PADS]; /* the pad's own too: cents, -16 to 16,
                                   * 0 to 255, 0 or 1; UR_UNREAD = not a value that is known, or the pad is empty */
  int start[UR_PROJECT_PADS], length[UR_PROJECT_PADS];  /* the part of the sound that plays, in frames; both 0 = all of it */
  int other;                      /* pads whose sound is not in this pack or does not fit it; an empty pad is not counted */
  int has_starts;                 /* the project has a list of loops that start with it */
  ur_u8 starts[UR_PROJECT_PADS];  /* 1 = this loop starts with the project */
  int patterns, notes;            /* both 0 also when the project holds patterns of a layout that is not known */
  ur_pattern *pattern;
  ur_pattern_note *note;
  int has_scenes;
  ur_u8 scene[UR_SCENES][4];      /* the pattern number of group a to d, 0 = none; all 0 = the scene is empty or was refused */
  int selected;                   /* scene 1 to 99, 0 = not in the file */
  int song_length;                /* 0 = the file has no song */
  ur_u8 song[UR_SCENES];          /* scenes 1 to 99 in the order they play */
} ur_project;
enum { UR_HAS_EFFECTS = 1, UR_HAS_LIST = 2, UR_HAS_SOUNDS = 4, UR_IS_PAK = 8 };

typedef struct ur_pack {
  int kind;            /* UR_HAS_... bits, 0 = nothing of use */
  char name[UR_NAME];
  ur_preset preset[UR_PRESETS];
  int sounds;
  ur_sound *sound;
  int projects;
  ur_project *project;
  char *notices;       /* one a line, ends with 0 */
  int notice_length, notice_room;
  int failed;          /* out of memory */
  /* the file: it stays the caller's and must live as long as the pack */
  const ur_u8 *file;
  ur_u32 length;
  struct ur_entry *entry;
  int entries;
} ur_pack;

/* `name` is the file name, for a single WAV; it must live as long as the file. A pack is always given back unless memory is out (0). */
ur_pack *ur_pack_open(const ur_u8 *file, ur_u32 length, const char *name);
void ur_pack_close(ur_pack *pack);
/* The sound as 16-bit frames, left and right in turn when it has two channels, into out[frames * channels]; 1 when done. */
int ur_pack_read(const ur_pack *pack, int sound, short *out);

#endif

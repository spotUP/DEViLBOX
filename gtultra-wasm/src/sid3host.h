/*
 * sid3host - drives Furnace's SID3 core (third-party/furnace-master
 * .../sound/sid3.c, vendored as-is) from GoatTracker's SID register shadow.
 *
 * Each SID chip s maps to SID3 channels s*3+0..2. The SID registers are
 * translated (frequency, pulse width, waveform, ADSR, filter routing, volume)
 * and SID3 is clocked at sampleRate x SID3HOST_OVERSAMPLE, the ticks of one
 * output sample averaged.
 *
 * sid3.h is included only by sid3host.c: gsid.cpp has its own `sid3`
 * (the third reSID chip) and the names would clash.
 */
#ifndef SID3HOST_H
#define SID3HOST_H

#ifdef __cplusplus
extern "C" {
#endif

#define SID3HOST_OVERSAMPLE 20

/* Creates the core on first use (about 2.3 MB). Returns 0 on failure. */
int sid3host_init(void);
void sid3host_free(void);
/* 0 = Furnace SID3 core (engine 1), 1 = DevilSID core (engine 2). Switching resends the chip state to the
 * selected core on the next register write. */
void sid3host_set_core(int devilsid);
/* Engine 2 only: 1 (default) turns on the DevilSID extensions (filter type 1 under the knob's drive zone,
 * decimator, DC blocker, OUT_DRIVE); 0 keeps engine 2 bit-identical to engine 1. */
void sid3host_set_extensions(int on);
/* Output rate and the C64 clock that SID frequency registers count in. */
void sid3host_set_clock(int sampleRate, int c64Clock);
/* FC high byte -> Hz, 256 entries (the active chip model's curve). */
void sid3host_set_cutoff_curve(const float *hz256);
/* SID 303 knobs under SID3, per SID3 channel ch = chip*3+voice (each voice has its own filter): cutoff shift
 * in centi-octaves over the song's cutoff (314 Hz floor when lowering), resonance nibble offset over the song's
 * nibble, resonance 0..255 replacing both (-1 = nibble + offset), filter drive 0..255. */
void sid3host_set_live_filter(int ch, int centiOct, int resOffset, int res, int drive);
/* Same layout as sid_set_voice_taps / sid_set_voice_stems:
 * buffer + (chip*3+voice)*cap. NULL turns them off. Restarts the position. */
void sid3host_set_taps(short *tap, int cap);
void sid3host_set_stems(short *stem, int cap);
int sid3host_tap_count(int chip);
/* SID register write (reg 0..0x18) to chip 0 or 1. */
void sid3host_write_chip(int chip, int reg, unsigned char value);
/* Renders chip 0 into l and chip 1 into r. Returns samples written. */
int sid3host_render(short *l, short *r, int samples);
/* Phase 2: song patch of DevilSID extension writes (.sng block 0x9e) and per-instrument note flags. */
void sid3host_patch_clear(void);
int sid3host_patch_set(int addr, int value);
int sid3host_patch_count(void);
int sid3host_patch_addr(int i);
int sid3host_patch_value(int i);
void sid3host_set_instr_flags(int instr, int flags);
int sid3host_get_instr_flags(int instr);
void sid3host_note(int chip, int v, int instr);

#ifdef __cplusplus
}
#endif

#endif

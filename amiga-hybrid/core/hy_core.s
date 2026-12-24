; hy_core.s - Amiga hybrid player, the core
;
; One position-independent binary: all assembly, integer only, 68020
; instructions, no hardware register, no operating system call.
; Plan: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md
; Built so far: steps 1 and 3 to 7 (sample voice and subtractive voice with all
; their variants, acid voice, song layer, 14-bit plain split, hard clip, public
; state).
;
; Every entry keeps d2-d7/a2-a6. The song must have passed the validator
; (hy_validate.c): the core does not check it again.
; No entry may be called while hy_mix_block runs on the same work memory.
; The tables come from tools/amiga-hybrid-tables.py.
;
;   vasmm68k_mot -m68020 -no-opt -Fbin -o hy_core.bin hy_core.s

SLICE           equ     32              ; most samples between control updates
MASTER_UNITY    equ     256

ENV_FULL        equ     255*$808080     ; the high word is 32767
NO_PITCH        equ     $7fffffff
NOTES           equ     96
SYNTH_BASE      equ     49              ; C-4
SYNTH_HZ        equ     33488           ; 261.63 Hz x 128

; song header, plan section 8.1
sh_period       equ     $08
sh_block        equ     $0a
sh_tracks       equ     $10
sh_instruments  equ     $11
sh_orders       equ     $14
sh_restart      equ     $16
sh_speed        equ     $18
sh_tempo        equ     $1a
sh_tracktable   equ     $20
sh_ordertable   equ     $24
sh_patterntable equ     $28
sh_insttable    equ     $2c
sh_effects      equ     $30

; pattern entry, plan section 8.4, and one cell of a pattern
pt_data         equ     0
pt_rows         equ     4
PATTERN_SIZE    equ     8
ce_note         equ     0
ce_instrument   equ     1
ce_volume       equ     2
ce_command      equ     3
ce_param        equ     4
CELL_SIZE       equ     6
CELL_NOTEOFF    equ     97

; the commands the cell itself has to know, plan section 10
CMD_SLIDETO     equ     $03
CMD_DELAY       equ     $09
CMD_ACID        equ     $12
CMD_LAST        equ     $12

; effect block, plan section 9.5
EFFECT_PARAMS   equ     $80             ; number of its first parameter
EFFECT_SIZE     equ     32
ef_master       equ     16

VOL_FULL        equ     64              ; volume column
SLIDE_MOST      equ     96*64           ; a slide stops 96 semitones away

; instrument entry, plan section 8.5
in_kind         equ     0
in_rate         equ     2
in_patch        equ     4
in_sample       equ     8
in_length       equ     12
in_loopstart    equ     16
in_looplength   equ     20
INST_SIZE       equ     24

; patch bytes of a sample voice, plan section 9
pb_volume       equ     0
pb_pan          equ     1
pb_transpose    equ     2
pb_fine         equ     3
pb_attack       equ     8
pb_switches     equ     12
pb_base         equ     13
pb_type         equ     14
pb_cutoff       equ     15
pb_resonance    equ     16
pb_fenvamount   equ     17
pb_fattack      equ     18
pb_follow       equ     22
pb_drive        equ     23
pb_lforate      equ     24
pb_lfoshape     equ     25
pb_lfopitch     equ     26
pb_lfocutoff    equ     27
PATCH_SIZE      equ     48

; patch bytes of a subtractive voice. 20 to 33 are bytes 14 to 27 of the sample
; voice, so the shared control code reads them through a pointer moved by 6.
SYNTH_SHIFT     equ     6
ps_wave1        equ     13
ps_width        equ     14
ps_wave2        equ     15
ps_pitch2       equ     16
ps_detune2      equ     17
ps_level2       equ     18
ps_glide        equ     19
ps_lfowidth     equ     34
ps_penvamount   equ     35
ps_penvdecay    equ     36

; patch bytes of an acid voice, plan section 9.4
pa_wave         equ     12              ; 0 saw, 1 square
pa_cutoff       equ     13
pa_resonance    equ     14
pa_envmod       equ     15
pa_decay        equ     16
pa_accent       equ     17
pa_slide        equ     18
pa_drive        equ     19
ACCENT_DECAY    equ     36              ; longest decay of an accented note, 0.2 s
NOTE_ACCENT     equ     0               ; bits of the high byte of hy_note_on's d2
NOTE_SLIDE      equ     1

WAVE_PULSE      equ     1               ; oscillator 1; the square of oscillator 2
WAVE_NOISE      equ     4
SW_OSC2         equ     0
SW_INTERPOLATE  equ     0
SW_FILTER       equ     1
SW_DRIVE        equ     2

; envelope: level 0 to ENV_FULL, then the stage
                rsreset
en_level        rs.l    1
en_stage        rs.w    1               ; 1 attack, 2 decay, 3 sustain, 4 release
en_pad          rs.w    1
en_sizeof       rs.b    0

; voice record
                rsreset
hv_on           rs.w    1               ; 0 = silent
hv_note         rs.w    1               ; 1-96
hv_gainl        rs.w    1               ; 0-32767; the loops read these three
hv_gainr        rs.w    1
hv_drive        rs.w    1
hv_shift        rs.w    1               ; pitch: step at the base note is
hv_mant         rs.w    1               ; mant x 32768 >> (shift - 64)
hv_pan          rs.w    1               ; start pan of the track, 0-255
hv_sample       rs.l    1               ; address of the 8-bit sample
hv_pos          rs.l    1               ; position, whole bytes
hv_frac         rs.l    1               ; position, fraction in the high word
hv_step         rs.l    1               ; 16.16, 1/65536 to 1024.0
hv_end          rs.l    1               ; first byte not played, 0 = no sample
hv_loop         rs.l    1               ; loop length, 0 = play once
hv_pitch        rs.l    1               ; the pitch hv_step was made for
hv_lfo          rs.l    1               ; phase
hv_amp          rs.b    en_sizeof
hv_fenv         rs.b    en_sizeof
hv_low          rs.l    1               ; filter states
hv_band         rs.l    1
hv_kind         rs.w    1               ; 0 = no instrument yet, else kind + 1
hv_type         rs.w    1               ; filter type of this slice
hv_level2       rs.w    1               ; oscillator 2, 0-128
hv_glidefrom    rs.w    1               ; pitch above the note when it started
hv_glidenow     rs.w    1               ; and in this slice
hv_accent       rs.w    1               ; acid voice: 1 = this note is accented
hv_glide        rs.l    1               ; ENV_FULL to 0
hv_penv         rs.l    1               ; pitch envelope, ENV_FULL to 0
hv_width        rs.l    1               ; pulse width, 2^32 = a cycle
hv_seed         rs.l    1               ; noise
hv_ladder       rs.l    1               ; acid voice, read by its loop: resonance,
hv_ladderstep   rs.l    1               ; step of the stages,
hv_laddergains  rs.w    2               ; left and right gain,
hv_ladderdrive  rs.w    1               ; level into the saturation
hv_instrument   rs.w    1               ; the one in hv_patch, from 1; 0 = none
hv_stages       rs.l    4               ; stages 2, 3, 4 and 1, two bits of room
hv_volume       rs.w    1               ; volume column, 0-64
hv_slide        rs.w    1               ; 1/64 semitones from the note, stays
hv_bend         rs.w    1               ; the same, this tick only
hv_vibrato      rs.w    1               ; phase, 256 = a cycle
hv_patch        rs.b    PATCH_SIZE      ; working patch
hv_sizeof       rs.b    0

KIND_SAMPLE     equ     1
KIND_SYNTH      equ     2
KIND_ACID       equ     3

; the other voices have no sample; their oscillators use those fields
hv_table1       equ     hv_sample
hv_phase1       equ     hv_pos          ; 2^32 = a cycle; phase 2 comes next
hv_phase2       equ     hv_frac
hv_step1        equ     hv_step
hv_table2       equ     hv_end
hv_step2        equ     hv_loop

; work memory
                rsreset
hs_song         rs.l    1
hs_block        rs.w    1
hs_tracks       rs.w    1
hs_master       rs.l    1               ; MASTER_UNITY = unity, never above it
hs_high         rs.l    1               ; clip limits
hs_low          rs.l    1
hs_out          rs.l    4               ; next longword of Paula channel 0-3
hs_state        rs.b    0               ; public, see hy_state
hs_blocks       rs.l    1               ; blocks mixed
hs_overruns     rs.l    1               ; written by the layer, plan section 4.3
hs_ran          rs.b    0               ; samples each loop ran, in this order
ran_directPlain rs.l    1
ran_directInterpolated rs.l 1
ran_sourcePlain rs.l    1
ran_sourceInterpolated rs.l 1
ran_sourceOneOscillator rs.l 1
ran_sourceTwoOscillators rs.l 1
ran_sourcePulse rs.l    1
ran_postGain    rs.l    1
ran_postDrive   rs.l    1
ran_postFilter  rs.l    3               ; low, band, high
ran_postFilterDrive rs.l 3
ran_acid        rs.l    1
hs_position     rs.b    0               ; public, hy_state + 72; from here to
hs_order        rs.w    1               ; hs_trace is in the trace of a tick
hs_row          rs.w    1
hs_tick         rs.w    1               ; in the row; -1 = the row is due
hs_speed        rs.w    1               ; ticks per row
hs_tempo        rs.w    1               ; samples per tick
hs_playing      rs.w    1               ; 0 = no ticks, the voices go on
hs_effects      rs.b    EFFECT_SIZE     ; working copy of the effect block
hs_trace        rs.l    1               ; where the next tick writes its trace
hs_traces       rs.l    1               ; ticks still to trace, 0 = off
hs_jump         rs.l    1               ; order position after this row, or -1
hs_break        rs.w    1               ; row to start there, or -1
hs_rows         rs.w    1               ; rows of this pattern
hs_cells        rs.l    1               ; address of the cells of this row
hs_tickleft     rs.w    1               ; samples to the next tick
hs_pad          rs.w    1
hs_left         rs.w    1               ; samples left in the block
hs_count        rs.w    1               ; samples in this slice
hs_todo         rs.w    1               ; samples this voice still has to read
hs_scale        rs.w    1               ; Hz to step, see hy_init
hs_filter       rs.l    2               ; frequency and damping of this voice
hs_scratch      rs.w    SLICE+2         ; one voice before its post loop
hs_unused       rs.l    2               ; postDrive adds 0 to it before the bus
hs_bus          rs.l    SLICE*2         ; left, right, ...
hs_voices       rs.b    0               ; one record per track

; ---------------------------------------------------------------- jump table

        bra.w   hy_size
        bra.w   hy_init
        bra.w   hy_mix_block
        bra.w   hy_note_on
        bra.w   hy_note_off
        bra.w   hy_set_param
        bra.w   hy_set_pos
        bra.w   hy_state

; a0 song -> d0 bytes of work memory
hy_size:
        moveq   #0,d0
        move.b  sh_tracks(a0),d0
        mulu.w  #hv_sizeof,d0
        add.l   #hs_voices,d0
        rts

; a0 work memory -> d0 address of the public state:
; +0 blocks mixed, +4 overruns, +8 loop statistics from hs_ran (longwords),
; +72 position from hs_position (words), +84 working effect block,
; +116 trace address, +120 ticks to trace (longwords, for tests: every tick
; appends hs_position to hs_trace and all voice records)
hy_state:
        move.l  a0,d0
        add.l   #hs_state,d0
        rts

; a0 song, a1 work memory (longword aligned). The song starts at order
; position 0; one without an order list only plays hy_note_on.
hy_init:
        bsr.s   hy_size
        lsr.l   #2,d0
        move.l  a1,-(sp)
.clear  clr.l   (a1)+
        subq.l  #1,d0
        bne.s   .clear
        movea.l (sp)+,a1
        move.l  a0,hs_song(a1)
        move.w  sh_block(a0),hs_block(a1)
        move.b  sh_tracks(a0),hs_tracks+1(a1)
        move.l  #MASTER_UNITY,hs_master(a1)
        move.l  #32767,hs_high(a1)
        move.l  #-32768,hs_low(a1)
        move.w  sh_period(a0),d0        ; step = Hz x scale >> 14
        mulu.w  #19375,d0               ; 2^36 / 3546895 Hz (error 0.03 cent)
        lsr.l   #6,d0
        move.w  d0,hs_scale(a1)
        movem.l d2/a2,-(sp)
        movea.l a0,a2
        adda.l  sh_tracktable(a0),a2
        lea     hs_voices(a1),a0
        move.w  hs_tracks(a1),d0
        moveq   #0,d2
.pan    move.b  (a2)+,d2
        move.w  d2,hv_pan(a0)
        move.w  #VOL_FULL,hv_volume(a0)
        lea     hv_sizeof(a0),a0
        subq.w  #1,d0
        bne.s   .pan
        movem.l (sp)+,d2/a2

        movea.l a1,a0
        movea.l hs_song(a0),a1
        move.b  sh_speed(a1),hs_speed+1(a0)
        move.w  sh_tempo(a1),hs_tempo(a0)
        move.l  sh_effects(a1),d0
        beq.s   .noeffects
        adda.l  d0,a1
        move.l  a0,-(sp)
        lea     hs_effects(a0),a0
        moveq   #EFFECT_SIZE/4-1,d0
.effect move.l  (a1)+,(a0)+
        dbf     d0,.effect
        movea.l (sp)+,a0
        bsr.w   set_master
.noeffects
        moveq   #0,d0
        moveq   #0,d1
        bra.w   hy_set_pos

; a0 work memory, d0.w track -> a1 voice record; d0 = -1 and ne: no such track
find_track:
        cmp.w   hs_tracks(a0),d0
        bhs.s   .none
        mulu.w  #hv_sizeof,d0
        lea     hs_voices(a0),a1
        adda.l  d0,a1
        moveq   #0,d0
        rts
.none   moveq   #-1,d0
        rts

; a0 work memory, a1 voice, d1.w instrument from 1 -> its patch, kind and sample
; are the voice's, d0 = 0; or -1: it cannot sound, nothing changed. Uses d1.
load_instrument:
        movem.l d2-d3/a2-a3,-(sp)
        move.w  d1,d2
        beq.w   .bad
        movea.l hs_song(a0),a2
        moveq   #0,d3
        move.b  sh_instruments(a2),d3
        cmp.w   d3,d1
        bhi.w   .bad
        subq.w  #1,d1
        mulu.w  #INST_SIZE,d1
        movea.l a2,a3
        adda.l  sh_insttable(a2),a3
        adda.l  d1,a3
        moveq   #0,d3
        move.b  in_kind(a3),d3
        bne.s   .synth
        tst.l   in_length(a3)
        beq.w   .bad
        moveq   #0,d1
        move.w  in_rate(a3),d1
        beq.w   .bad

        mulu.w  hs_scale(a0),d1         ; step at the base note, 18.30
        bsr.w   normalise
        add.w   #13+64,d3
        move.w  d3,hv_shift(a1)
        move.w  #KIND_SAMPLE,hv_kind(a1)

        move.l  a2,d1
        add.l   in_sample(a3),d1
        move.l  d1,hv_sample(a1)
        move.l  in_length(a3),d1
        move.l  in_looplength(a3),d3
        move.l  d3,hv_loop(a1)
        beq.s   .once
        move.l  in_loopstart(a3),d1
        add.l   d3,d1
.once   move.l  d1,hv_end(a1)
        bra.s   .patched

.synth  addq.w  #1,d3
        cmp.w   #KIND_ACID,d3
        bhi.s   .bad
        cmp.w   hv_kind(a1),d3
        beq.s   .again
        clr.w   hv_on(a1)               ; no glide from another kind of voice
        move.w  d3,hv_kind(a1)
.again  move.w  #SYNTH_HZ,d1
        mulu.w  hs_scale(a0),d1         ; step at the base note x 32
        bsr.w   normalise
        add.w   #4+64,d3
        move.w  d3,hv_shift(a1)

.patched
        adda.l  in_patch(a3),a2
        lea     hv_patch(a1),a3
        moveq   #PATCH_SIZE/4-1,d1
.patch  move.l  (a2)+,(a3)+
        dbf     d1,.patch
        move.w  d2,hv_instrument(a1)
        move.w  #VOL_FULL,hv_volume(a1)
        move.l  #NO_PITCH,hv_pitch(a1)
        moveq   #0,d0
.exit   movem.l (sp)+,d2-d3/a2-a3
        rts
.bad    moveq   #-1,d0
        bra.s   .exit

; Slides stop at SLIDE_MOST: d0.l -> d0.w, and the pitch sums stay in range.
clamp_slide:
        cmp.l   #SLIDE_MOST,d0
        ble.s   .nothigh
        move.l  #SLIDE_MOST,d0
.nothigh
        cmp.l   #-SLIDE_MOST,d0
        bge.s   .notlow
        move.l  #-SLIDE_MOST,d0
.notlow rts

; a0 work memory, d0.w track (from 0), d1.w instrument (from 1; 0 = keep the
; working patch), d2.w note 1-96 + 256 accent + 512 slide into this note, both
; for the acid voice only -> d0 = 0, or -1: not played
hy_note_on:
        movem.l d2-d4,-(sp)
        bsr.w   find_track
        bne.w   .bad
        move.w  d2,d4
        lsr.w   #8,d4
        and.w   #$ff,d2
        subq.w  #1,d2
        cmp.w   #NOTES,d2
        bhs.w   .bad
        addq.w  #1,d2
        tst.w   d1
        beq.s   .play
        bsr.w   load_instrument
        bne.w   .bad

.play   tst.w   hv_kind(a1)
        beq.w   .bad
        moveq   #1<<NOTE_ACCENT,d3
        and.w   d4,d3
        move.w  d3,hv_accent(a1)
        moveq   #0,d3                   ; glide from where the voice is now
        cmp.w   #KIND_ACID,hv_kind(a1)
        beq.s   .acid
        moveq   #0,d4                   ; every note starts again
        cmp.w   #KIND_SYNTH,hv_kind(a1)
        bne.s   .noglide
        tst.b   hv_patch+ps_glide(a1)
        beq.s   .noglide
        tst.w   hv_on(a1)
        beq.s   .noglide
        bra.s   .glide

; A slide needs a note that is still held; else it is a note of its own.
.acid   and.w   #1<<NOTE_SLIDE,d4
        beq.s   .noglide
        tst.w   hv_on(a1)
        beq.s   .noslide
        cmp.w   #4,hv_amp+en_stage(a1)
        bne.s   .glide
.noslide
        moveq   #0,d4
        bra.s   .noglide
.glide  move.w  hv_note(a1),d3
        sub.w   d2,d3
        lsl.w   #6,d3
        add.w   hv_glidenow(a1),d3
        add.w   hv_slide(a1),d3
        ext.l   d3
        move.l  d3,d0
        bsr.w   clamp_slide
        move.w  d0,d3
.noglide
        clr.w   hv_slide(a1)
        clr.w   hv_vibrato(a1)
        move.w  d3,hv_glidefrom(a1)
        move.w  d3,hv_glidenow(a1)
        move.l  #ENV_FULL,d1
        move.l  d1,hv_glide(a1)
        move.w  d2,hv_note(a1)
        move.l  #NO_PITCH,hv_pitch(a1)
        moveq   #0,d0
        tst.w   d4
        bne.s   .exit                   ; slide: envelopes, phase and ladder go on
        move.l  d1,hv_penv(a1)
        move.l  d0,hv_pos(a1)
        move.l  d0,hv_frac(a1)
        move.l  d0,hv_lfo(a1)
        move.l  d0,hv_low(a1)
        move.l  d0,hv_band(a1)
        move.l  d0,hv_stages(a1)
        move.l  d0,hv_stages+4(a1)
        move.l  d0,hv_stages+8(a1)
        move.l  d0,hv_stages+12(a1)
        move.l  d0,hv_amp+en_level(a1)
        move.l  d0,hv_fenv+en_level(a1)
        moveq   #1,d1
        move.w  d1,hv_amp+en_stage(a1)
        move.w  d1,hv_fenv+en_stage(a1)
        move.w  d1,hv_on(a1)
.exit   movem.l (sp)+,d2-d4
        rts
.bad    moveq   #-1,d0
        bra.s   .exit

; d1 not 0 -> hv_mant of voice a1 = its top 16 bits, d3 = its leading zeros
normalise:
        moveq   #-1,d3
.shift  addq.w  #1,d3
        add.l   d1,d1
        bcc.s   .shift
        roxr.l  #1,d1
        swap    d1
        move.w  d1,hv_mant(a1)
        rts

; a0 work memory, d0.w track -> d0 = 0, or -1: no such track
hy_note_off:
        bsr.w   find_track
        bne.s   .exit
        move.w  #4,hv_amp+en_stage(a1)
        move.w  #4,hv_fenv+en_stage(a1)
.exit   tst.l   d0
        rts

; ------------------------------------------------------------------ the song

; a0 work memory, d0.w order position, d1.w row -> the song goes on there with
; the next block, d0 = 0. No such position: the song stops, d0 = -1, and what
; sounds goes on. No such row: row 0.
hy_set_pos:
        andi.l  #$ffff,d0
        bsr.s   go_to
        addq.w  #1,d0                   ; 1, or 0 without a position
        move.w  d0,hs_playing(a0)
        subq.w  #1,d0
        ext.l   d0
        move.w  #-1,hs_tick(a0)
        clr.w   hs_tickleft(a0)
        rts

; a0 work memory, d0.l order position, d1.w row -> d0 = 0, or -1: no such
; position, nothing changed. Uses d1/a1.
go_to:
        movem.l d2/a2,-(sp)
        movea.l hs_song(a0),a1
        moveq   #0,d2
        move.w  sh_orders(a1),d2
        cmp.l   d2,d0
        bhs.s   .bad
        move.w  d0,hs_order(a0)
        movea.l a1,a2
        adda.l  sh_ordertable(a1),a2
        moveq   #0,d2
        move.w  (a2,d0.l*2),d2          ; pattern
        movea.l a1,a2
        adda.l  sh_patterntable(a1),a2
        lea     (a2,d2.l*PATTERN_SIZE),a2
        cmp.w   pt_rows(a2),d1
        blo.s   .row
        moveq   #0,d1
.row    move.w  d1,hs_row(a0)
        move.w  pt_rows(a2),hs_rows(a0)
        moveq   #CELL_SIZE,d0
        mulu.w  hs_tracks(a0),d0        ; bytes per row
        mulu.w  d1,d0
        add.l   pt_data(a2),d0
        add.l   a1,d0
        move.l  d0,hs_cells(a0)
        clr.w   hs_tick(a0)
        moveq   #-1,d0
        move.l  d0,hs_jump(a0)
        move.w  d0,hs_break(a0)
        moveq   #0,d0
.exit   movem.l (sp)+,d2/a2
        rts
.bad    moveq   #-1,d0
        bra.s   .exit

; The row is over. A jump gives the order position, a break the row; both in
; one row work together. a0 work memory; uses d0-d1/a1
next_row:
        moveq   #0,d1
        move.w  hs_break(a0),d1
        move.l  hs_jump(a0),d0
        bpl.s   .there
        moveq   #0,d0
        move.w  hs_order(a0),d0
        tst.w   d1
        bpl.s   .next
        move.w  hs_row(a0),d1
        addq.w  #1,d1
        cmp.w   hs_rows(a0),d1
        blo.s   .go
        moveq   #0,d1
.next   addq.l  #1,d0
.there  tst.w   d1
        bpl.s   .go
        moveq   #0,d1
.go     bsr.w   go_to
        beq.s   .done
        movea.l hs_song(a0),a1          ; the end: loop
        moveq   #0,d0
        move.w  sh_restart(a1),d0
        bra.w   go_to
.done   rts

; One tick of the song: the cells on the first tick of a row, the commands on
; every tick. a6 work memory; uses everything else
tick:
        movea.l a6,a0
        addq.w  #1,hs_tick(a6)
        beq.s   .due                    ; the first after hy_set_pos
        move.w  hs_tick(a6),d0
        cmp.w   hs_speed(a6),d0
        blo.s   .due
        bsr.s   next_row
.due    moveq   #0,d5
        move.w  hs_tick(a6),d5
        lea     hs_voices(a6),a2
        movea.l hs_cells(a6),a3
        moveq   #0,d6

; a0 = a6 work memory, a1 = a2 voice, a3 cell, d5 tick, d6 track; every command
; gets d3 = both parameter bytes, d4 = the second, and may use d0-d4/a1/a4-a5
.track  movea.l a2,a1
        clr.w   hv_bend(a2)
        moveq   #0,d7
        move.b  ce_command(a3),d7
        tst.w   d5
        bne.s   .command
        cmp.w   #CMD_DELAY,d7
        beq.s   .command
        bsr.w   play_cell
        movea.l a2,a1
.command
        cmp.w   #CMD_LAST,d7
        bhi.s   .next
        moveq   #0,d3
        move.w  ce_param(a3),d3
        moveq   #0,d4
        move.b  d3,d4
        move.w  tab_commands(pc,d7.w*2),d0
        jsr     tab_commands(pc,d0.w)
.next   lea     hv_sizeof(a2),a2
        addq.l  #CELL_SIZE,a3
        addq.w  #1,d6
        cmp.w   hs_tracks(a6),d6
        blo.s   .track

        move.w  hs_tempo(a6),hs_tickleft(a6)
        tst.l   hs_traces(a6)
        bne.s   .trace
        rts

.trace  subq.l  #1,hs_traces(a6)
        movea.l hs_trace(a6),a1
        lea     hs_position(a6),a0
        moveq   #(hs_trace-hs_position)/4-1,d0
.position
        move.l  (a0)+,(a1)+
        dbf     d0,.position
        lea     hs_voices(a6),a0
.record move.l  (a0)+,(a1)+
        cmpa.l  a2,a0                   ; a2 = the end of the last voice
        bne.s   .record
        move.l  a1,hs_trace(a6)
        rts

cmd_none:
        rts

tab_commands:
        dc.w    cmd_none-tab_commands      ; 00
        dc.w    cmd_up-tab_commands
        dc.w    cmd_down-tab_commands
        dc.w    cmd_slide_to-tab_commands
        dc.w    cmd_vibrato-tab_commands   ; 04
        dc.w    cmd_arpeggio-tab_commands
        dc.w    cmd_volume_slide-tab_commands
        dc.w    cmd_pan-tab_commands
        dc.w    cmd_cut-tab_commands       ; 08
        dc.w    cmd_delay-tab_commands
        dc.w    cmd_offset-tab_commands
        dc.w    cmd_jump-tab_commands
        dc.w    cmd_break-tab_commands     ; 0C
        dc.w    cmd_speed-tab_commands
        dc.w    cmd_tempo-tab_commands
        dc.w    cmd_none-tab_commands      ; 0F, no such command
        dc.w    cmd_set-tab_commands       ; 10
        dc.w    cmd_slide_param-tab_commands
        dc.w    cmd_none-tab_commands      ; 12 acid note: play_cell reads it

; Note, instrument and volume of a cell. Registers as in tick; uses d0-d2/a1
play_cell:
        movea.l a2,a1
        moveq   #0,d1
        move.b  ce_instrument(a3),d1
        moveq   #0,d2
        move.b  ce_note(a3),d2
        beq.s   .patch
        cmp.w   #CELL_NOTEOFF,d2
        beq.s   .patch
        cmp.b   #CMD_SLIDETO,ce_command(a3)
        bne.s   .start
        tst.w   hv_on(a2)               ; a slide needs a sound to start from
        beq.s   .start
        tst.w   d1
        beq.s   .slide
        cmp.w   hv_instrument(a2),d1
        beq.s   .patch

.start  cmp.b   #CMD_ACID,ce_command(a3)
        bne.s   .plain
        moveq   #(1<<NOTE_ACCENT)|(1<<NOTE_SLIDE),d0
        and.b   ce_param+1(a3),d0
        lsl.w   #8,d0
        or.w    d0,d2
.plain  move.w  d6,d0
        bsr.w   hy_note_on
        tst.l   d0
        beq.s   .volume
        bra.s   .silent

; An instrument without a new note reloads the patch under the sounding note.
; Another instrument than the note's ends it.
.patch  tst.w   d1
        beq.s   .patched
        cmp.w   hv_instrument(a2),d1
        beq.s   .same
        clr.w   hv_on(a2)
.same   bsr.w   load_instrument
        bne.s   .silent
.patched
        tst.w   d2
        beq.s   .volume
        cmp.w   #CELL_NOTEOFF,d2
        bne.s   .slide
        move.w  d6,d0
        bsr.w   hy_note_off
        bra.s   .volume

; The voice takes the new note, moved back to the pitch it has now;
; cmd_slide_to brings it home.
.slide  move.w  hv_note(a2),d0
        sub.w   d2,d0
        lsl.w   #6,d0
        ext.l   d0
        move.w  d2,hv_note(a2)
        move.w  hv_slide(a2),d1
        ext.l   d1
        add.l   d1,d0
        bsr.w   clamp_slide
        move.w  d0,hv_slide(a2)
        bra.s   .volume

.silent clr.w   hv_on(a2)               ; an instrument that cannot sound
        clr.w   hv_kind(a2)
        clr.w   hv_instrument(a2)
.volume moveq   #0,d0
        move.b  ce_volume(a3),d0
        beq.s   .exit
        subq.w  #1,d0
        move.w  d0,hv_volume(a2)
.exit   rts

cmd_down:
        neg.l   d3
cmd_up: move.w  hv_slide(a2),d0
        ext.l   d0
        add.l   d3,d0
        bsr.w   clamp_slide
        move.w  d0,hv_slide(a2)
        rts

cmd_slide_to:
        move.w  hv_slide(a2),d0
        ext.l   d0
        bmi.s   .below
        sub.l   d3,d0
        bpl.s   .store
        bra.s   .home
.below  add.l   d3,d0
        bmi.s   .store
.home   moveq   #0,d0
.store  move.w  d0,hv_slide(a2)
        rts

cmd_vibrato:
        lsr.w   #8,d3
        move.w  hv_vibrato(a2),d0
        add.w   d0,d3
        andi.w  #$ff,d3
        move.w  d3,hv_vibrato(a2)
        lea     tab_lfo(pc),a4          ; sine
        move.w  (a4,d0.w*2),d0
        muls.w  d4,d0
        swap    d0
        rol.l   #1,d0                   ; >> 15
        move.w  d0,hv_bend(a2)
        rts

cmd_arpeggio:
        move.l  d5,d0
        divu.w  #3,d0
        swap    d0
        tst.w   d0
        beq.s   .exit                   ; the note itself
        subq.w  #1,d0
        bne.s   .second
        move.w  d3,d4
        lsr.w   #8,d4
.second lsl.w   #6,d4
        move.w  d4,hv_bend(a2)
.exit   rts

cmd_volume_slide:
        lsr.w   #8,d3
        add.w   hv_volume(a2),d3
        sub.w   d4,d3
        bpl.s   .notlow
        moveq   #0,d3
.notlow cmp.w   #VOL_FULL,d3
        ble.s   .store
        moveq   #VOL_FULL,d3
.store  move.w  d3,hv_volume(a2)
        rts

cmd_cut:
        cmp.w   d4,d5
        bne.s   cmd_exit
        clr.w   hv_on(a2)
cmd_exit:
        rts

cmd_delay:
        cmp.w   d4,d5
        beq.w   play_cell
        rts

; ONCE: the rest of the command runs on the first tick of the row only
ONCE    macro
        tst.w   d5
        bne.s   cmd_exit
        endm

cmd_pan:
        ONCE
        move.w  d4,hv_pan(a2)
        rts

cmd_offset:
        ONCE
        cmp.w   #KIND_SAMPLE,hv_kind(a2)
        bne.s   cmd_exit
        lsl.l   #8,d3
        cmp.l   hv_end(a2),d3
        bls.s   .inside
        move.l  hv_end(a2),d3           ; loops or ends at once
.inside move.l  d3,hv_pos(a2)
        clr.l   hv_frac(a2)
        rts

cmd_jump:
        ONCE
        move.l  d3,hs_jump(a6)
        rts

cmd_break:
        ONCE
        move.w  d4,hs_break(a6)
        rts

cmd_speed:
        tst.w   d5
        bne.s   .exit
        tst.w   d4
        beq.s   .exit
        move.w  d4,hs_speed(a6)
.exit   rts

cmd_tempo:
        tst.w   d5
        bne.s   .exit
        tst.w   d3
        beq.s   .exit                   ; it would never end
        move.w  d3,hs_tempo(a6)
.exit   rts

cmd_set:
        tst.w   d5
        bne.s   no_param
        move.w  d3,d1
        lsr.w   #8,d1
        move.l  d4,d2
        bsr.s   find_param
        beq.s   store_param
no_param:
        rts

cmd_slide_param:
        move.w  d3,d1
        lsr.w   #8,d1
        bsr.s   find_param
        bne.s   no_param
        moveq   #0,d2
        move.b  (a4),d2
        extb.l  d4
        add.l   d4,d2
        bra.s   store_param

; a0 work memory, d0.w track, d1.w parameter number, d2.w value -> d0 = 0, or
; -1: no such track or number. The track means nothing for the effect block.
hy_set_param:
        movem.l d2/a4-a5,-(sp)
        bsr.w   find_track
        bne.s   .exit
        andi.l  #$ffff,d2
        bsr.s   find_param
        bne.s   .exit
        bsr.s   store_param
        moveq   #0,d0
.exit   movem.l (sp)+,d2/a4-a5
        rts

; a0 work memory, a1 voice, d1.w parameter number -> a4 its byte, a5 its limit,
; d0 = 0; or -1 and ne: no such number. Uses only those.
find_param:
        lea     tab_limits(pc),a5
        moveq   #0,d0
        move.w  d1,d0
        cmp.w   #PATCH_SIZE,d0
        bhs.s   .effect
        lea     hv_patch(a1,d0.w),a4
        adda.w  d0,a5
        move.w  hv_kind(a1),d0
        beq.s   .bad                    ; no instrument yet
        subq.w  #1,d0
        mulu.w  #PATCH_SIZE,d0
        adda.w  d0,a5
        moveq   #0,d0
        rts
.effect sub.w   #EFFECT_PARAMS,d0
        cmp.w   #EFFECT_SIZE,d0
        bhs.s   .bad
        lea     hs_effects(a0,d0.w),a4
        lea     3*PATCH_SIZE(a5,d0.w),a5
        moveq   #0,d0
        rts
.bad    moveq   #-1,d0
        rts

; d2.l value, held between 0 and the limit; a reserved byte has the limit 0.
; Registers from find_param; uses d0-d2
store_param:
        tst.l   d2
        bpl.s   .notlow
        moveq   #0,d2
.notlow moveq   #0,d0
        move.b  (a5),d0
        cmp.l   d0,d2
        bls.s   .inside
        move.l  d0,d2
.inside move.b  d2,(a4)
        move.l  #NO_PITCH,hv_pitch(a1)
        cmp.w   #EFFECT_PARAMS+ef_master,d1
        beq.s   set_master
        rts

; a0 work memory: master level of the effect block -> hs_master; uses d0-d1
set_master:
        moveq   #0,d0
        move.b  hs_effects+ef_master(a0),d0
        move.w  d0,d1
        lsr.w   #7,d1
        add.w   d1,d0                   ; 0-256
        move.l  d0,hs_master(a0)
        rts

; ------------------------------------------------- control work, per slice

; One slice of an envelope. a0 envelope, a1 its four patch bytes (attack,
; decay, sustain, release), a4 tab_env -> d0 level; uses d1, d2
envelope:
        move.l  (a0),d0
        moveq   #0,d1
        move.w  en_stage(a0),d2
        subq.w  #2,d2
        beq.s   .decay
        bgt.s   .late
        move.b  (a1),d1
        add.l   (a4,d1.l*4),d0
        cmp.l   #ENV_FULL,d0
        blo.s   .store
        move.l  #ENV_FULL,d0
        move.w  #2,en_stage(a0)
.store  move.l  d0,(a0)
        rts
.decay  move.b  1(a1),d1
        sub.l   (a4,d1.l*4),d0
        moveq   #0,d2
        move.b  2(a1),d2
        mulu.l  #$808080,d2
        cmp.l   d2,d0
        bgt.s   .store
        move.w  #3,en_stage(a0)
        move.l  d2,d0
        move.l  d0,(a0)
        rts
.late   subq.w  #2,d2
        beq.s   .release
        move.b  2(a1),d1
        mulu.l  #$808080,d1
        move.l  d1,d0
        move.l  d0,(a0)
        rts
.release
        move.b  3(a1),d1
        sub.l   (a4,d1.l*4),d0
        bpl.s   .store
        moveq   #0,d0
        move.l  d0,(a0)
        rts

; Adds d2.w (1/64 semitones) x a level that falls from ENV_FULL to 0 to the
; pitch d0. a0 level, d1 time byte, a4 tab_env -> d2 what was added; uses d4
fade:
        move.l  (a0),d4
        sub.l   (a4,d1.l*4),d4
        bpl.s   .on
        moveq   #0,d4
.on     move.l  d4,(a0)
        swap    d4
        muls.w  d4,d2
        swap    d2
        rol.l   #1,d2                   ; >> 15
        ext.l   d2
        add.l   d2,d0
        rts

; Pitch d0 in 1/64 semitones above the base note, voice a2, d2 = least shift
; (it folds a pitch that is too high down by octaves) -> d0 step; uses d1, a0
pitch_step:
        add.l   #64*768,d0              ; never negative
        divu.w  #768,d0
        move.w  hv_shift(a2),d1
        sub.w   d0,d1
        cmp.w   d2,d1
        bge.s   .octave
        move.w  d2,d1
.octave clr.w   d0
        swap    d0
        lea     tab_pitch(pc),a0
        move.w  (a0,d0.l*2),d0
        mulu.w  hv_mant(a2),d0
        lsr.l   d1,d0
        bne.s   .moves
        moveq   #1,d0                   ; the run length divides by it
.moves  rts

; d0 step, d1.l wave (0 saw, 1 square, 2 triangle, 3 sine, 4 noise) -> a0 the
; table without harmonics above half the mix rate; uses d0, d1
wave_table:
        bfffo   d0{0:32},d0
        lsl.w   #5,d1
        add.w   d0,d1
        lea     tab_octave(pc),a0
        move.b  (a0,d1.l),d1
        moveq   #12,d0
        lsl.l   d0,d1
        lea     tab_waves(pc),a0
        adda.l  d1,a0
        rts

; a2 voice, a5 its patch -> d0 = 0: the voice has ended. Sets hv_step, the
; gains, hv_drive, hv_type and what the oscillators need; for a filter
; d5 = frequency, d6 = damping.
; Uses d0-d7/a0-a1/a4-a5
control:
        lea     tab_env(pc),a4
        lea     hv_amp(a2),a0
        lea     pb_attack(a5),a1
        bsr.w   envelope
        tst.l   d0
        beq.w   .exit

; level x volume x pan. Full level is 2048, or 8192 after a filter without
; drive, whose loop leaves two bits of room, or 1024 for the acid voice, whose
; accent can double it.
        clr.w   d0
        swap    d0
        move.w  d0,d1
        lsr.w   #8,d1
        lsr.w   #6,d1
        add.w   d1,d0                   ; 0-32768
        moveq   #0,d1
        move.b  pb_volume(a5),d1
        move.w  d1,d2
        lsr.w   #7,d2
        add.w   d2,d1                   ; 0-256
        mulu.w  d1,d0
        lsr.l   #8,d0                   ; 0-32768
        mulu.w  hv_volume(a2),d0
        lsr.l   #6,d0                   ; the same
        move.w  hv_pan(a2),d1
        moveq   #0,d2
        move.b  pb_pan(a5),d2
        add.w   d2,d1
        sub.w   #256,d1                 ; both centre = 0
        move.w  #128,d2
        move.w  d2,d3
        tst.w   d1
        ble.s   .toleft
        cmp.w   #127,d1
        blt.s   .right
        move.w  #128,d1
.right  sub.w   d1,d2
        bra.s   .panned
.toleft add.w   d1,d3
        bpl.s   .panned
        moveq   #0,d3
.panned mulu.w  d0,d2
        mulu.w  d0,d3
        moveq   #12,d4
        cmp.w   #KIND_ACID,hv_kind(a2)
        beq.s   .unity
        moveq   #11,d4
        move.b  pb_switches(a5),d0
        and.b   #(1<<SW_FILTER)|(1<<SW_DRIVE),d0
        cmp.b   #1<<SW_FILTER,d0
        bne.s   .unity
        moveq   #9,d4
.unity  lsr.l   d4,d2
        lsr.l   d4,d3
        move.w  d2,hv_gainl(a2)
        move.w  d3,hv_gainr(a2)

; from here d6 = 0: sample voice, 1: subtractive voice
        move.w  hv_kind(a2),d6
        subq.w  #KIND_SAMPLE,d6
        beq.s   .lfo
        cmp.w   #KIND_ACID-KIND_SAMPLE,d6
        beq.w   acid_control
        addq.l  #SYNTH_SHIFT,a5

; LFO -> d7, -32767 to 32767
.lfo    moveq   #0,d7
        tst.w   pb_lfopitch(a5)         ; both depths
        bne.s   .lforuns
        tst.w   d6
        beq.s   .nolfo
        tst.b   ps_lfowidth-SYNTH_SHIFT(a5)
        beq.s   .nolfo
.lforuns
        moveq   #0,d0
        move.b  pb_lforate(a5),d0
        lea     tab_lforate(pc),a0
        move.l  (a0,d0.l*4),d0
        add.l   d0,hv_lfo(a2)
        moveq   #3,d0
        and.b   pb_lfoshape(a5),d0
        lsl.w   #8,d0
        move.b  hv_lfo(a2),d0
        lea     tab_lfo(pc),a0
        move.w  (a0,d0.l*2),d7
.nolfo

; pitch in 1/64 semitones above the base note -> step
        moveq   #0,d3
        move.w  hv_note(a2),d3
        moveq   #SYNTH_BASE,d0
        tst.w   d6
        bne.s   .based
        moveq   #0,d0
        move.b  pb_base(a5),d0
.based  sub.l   d0,d3                   ; semitones, for the key follow too
        move.b  hv_patch+pb_transpose(a2),d0
        extb.l  d0
        add.l   d3,d0
        lsl.l   #6,d0
        move.b  hv_patch+pb_fine(a2),d1
        extb.l  d1
        add.l   d1,d0
        move.w  hv_slide(a2),d1
        add.w   hv_bend(a2),d1
        ext.l   d1
        add.l   d1,d0
        moveq   #0,d1
        move.b  pb_lfopitch(a5),d1
        muls.w  d7,d1
        swap    d1
        rol.l   #1,d1                   ; >> 15
        ext.l   d1
        add.l   d1,d0
        tst.w   d6
        bne.s   .synth
        cmp.l   hv_pitch(a2),d0
        beq.s   .pitched
        move.l  d0,hv_pitch(a2)
        moveq   #6,d2                   ; 1024.0 at most
        bsr.w   pitch_step
        move.l  d0,hv_step(a2)
        bra.s   .pitched

.synth  move.b  ps_penvamount-SYNTH_SHIFT(a5),d2
        beq.s   .nopenv
        ext.w   d2
        lsl.w   #6,d2
        moveq   #0,d1
        move.b  ps_penvdecay-SYNTH_SHIFT(a5),d1
        lea     hv_penv(a2),a0
        bsr.w   fade
.nopenv move.w  hv_glidefrom(a2),d2
        beq.s   .noglide
        moveq   #0,d1
        move.b  ps_glide-SYNTH_SHIFT(a5),d1
        lea     hv_glide(a2),a0
        bsr.w   fade
        move.w  d2,hv_glidenow(a2)
.noglide
        bsr.w   oscillators
.pitched
        btst    #SW_DRIVE,hv_patch+pb_switches(a2)
        beq.s   .nodrive
        moveq   #0,d0
        move.b  pb_drive(a5),d0
        lea     tab_drive(pc),a0
        move.w  (a0,d0.l*2),d0
        btst    #SW_FILTER,hv_patch+pb_switches(a2)
        beq.s   .drive
        lsl.w   #2,d0                   ; the filter's two bits of room
.drive  move.w  d0,hv_drive(a2)
.nodrive
        moveq   #1,d0
        btst    #SW_FILTER,hv_patch+pb_switches(a2)
        beq.s   .exit

; cutoff + envelope x amount + LFO x depth + key follow -> d5; d6
        lea     hv_fenv(a2),a0
        lea     pb_fattack(a5),a1
        bsr.w   envelope
        swap    d0
        move.b  pb_fenvamount(a5),d1
        ext.w   d1
        muls.w  d1,d0
        asr.l   #7,d0
        asr.l   #7,d0
        moveq   #0,d1
        move.b  pb_cutoff(a5),d1
        add.l   d1,d0
        moveq   #0,d1
        move.b  pb_lfocutoff(a5),d1
        muls.w  d7,d1
        swap    d1
        rol.l   #1,d1
        ext.l   d1
        add.l   d1,d0
        moveq   #0,d1
        move.b  pb_follow(a5),d1
        muls.w  d3,d1
        muls.l  #686,d1                 ; 255 = an octave per octave
        swap    d1
        ext.l   d1
        add.l   d1,d0
        bpl.s   .notlow
        moveq   #0,d0
.notlow cmp.l   #255,d0
        ble.s   .cutoff
        move.w  #255,d0
.cutoff lea     tab_cutoff(pc),a0
        moveq   #0,d5
        move.w  (a0,d0.l*2),d5
        moveq   #0,d0
        move.b  pb_type(a5),d0
        move.w  d0,hv_type(a2)
        lsl.w   #8,d0
        move.b  pb_resonance(a5),d0
        lea     tab_damping(pc),a0
        moveq   #0,d6
        move.w  (a0,d0.l*2),d6
        moveq   #1,d0
.exit   rts

; Steps, tables, pulse width, level and noise of a subtractive voice.
; a2 voice, d0 pitch, d7 LFO; keeps d3, d7 and a5; uses d0-d2/d4/a0
; A new wave, or a change of oscillator 2, needs hv_pitch = NO_PITCH.
oscillators:
        cmp.l   hv_pitch(a2),d0
        beq.s   .samepitch
        move.l  d0,hv_pitch(a2)
        move.l  d0,d4
        moveq   #1,d2                   ; below half the mix rate
        bsr.w   pitch_step
        move.l  d0,hv_step1(a2)
        moveq   #0,d1
        move.b  hv_patch+ps_wave1(a2),d1
        cmp.b   #WAVE_PULSE,d1
        bne.s   .table1
        moveq   #0,d1                   ; a pulse is two reads of the saw
.table1 bsr.w   wave_table
        move.l  a0,hv_table1(a2)
        move.l  a0,hv_table2(a2)        ; a pulse reads it at level 0
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.s   .samepitch
        move.b  hv_patch+ps_pitch2(a2),d0
        extb.l  d0
        lsl.l   #6,d0
        add.l   d4,d0
        move.b  hv_patch+ps_detune2(a2),d1
        extb.l  d1
        add.l   d1,d0
        bsr.w   pitch_step
        move.l  d0,hv_step2(a2)
        moveq   #0,d1
        move.b  hv_patch+ps_wave2(a2),d1
        bsr.w   wave_table
        move.l  a0,hv_table2(a2)
.samepitch
        moveq   #0,d0
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.s   .level
        move.b  hv_patch+ps_level2(a2),d0
        move.w  d0,d1
        lsr.w   #7,d1
        add.w   d1,d0
        lsr.w   #1,d0
.level  move.w  d0,hv_level2(a2)

; Noise jumps to another place of its table every slice: a table that repeats
; at the pitch of the note is a tone.
        move.l  hv_seed(a2),d0
        cmp.b   #WAVE_NOISE,hv_patch+ps_wave1(a2)
        bne.s   .nonoise1
        mulu.l  #1664525,d0
        add.l   #1013904223,d0
        move.l  d0,hv_phase1(a2)
.nonoise1
        cmp.b   #WAVE_NOISE,hv_patch+ps_wave2(a2)
        bne.s   .nonoise2
        mulu.l  #1664525,d0
        add.l   #1013904223,d0
        move.l  d0,hv_phase2(a2)
.nonoise2
        move.l  d0,hv_seed(a2)

        moveq   #0,d0
        move.b  hv_patch+ps_width(a2),d0
        lsl.l   #8,d0
        moveq   #0,d1
        move.b  hv_patch+ps_lfowidth(a2),d1
        muls.w  d7,d1
        asr.l   #7,d1
        add.l   d1,d0
        cmp.l   #1*256,d0               ; 1 to 255 of 256: a pulse never stops
        bge.s   .wide
        move.w  #1*256,d0
.wide   cmp.l   #255*256,d0
        ble.s   .width
        move.w  #255*256,d0
.width  swap    d0
        clr.w   d0
        move.l  d0,hv_width(a2)
        rts

; The rest of the control work of an acid voice: accent, pitch and slide, then
; what its loop reads from hv_ladder on.
; a2 voice, a4 tab_env, a5 patch -> d0 = 1; uses d0-d2/d4-d5/a0
acid_control:
        moveq   #0,d0
        move.b  pa_drive(a5),d0
        lea     tab_ladderdrive(pc),a0
        move.w  (a0,d0.l*2),hv_ladderdrive(a2)

        moveq   #0,d5                   ; cutoff steps the envelope adds
        move.b  pa_envmod(a5),d5
        movem.w hv_gainl(a2),d1-d2
        tst.w   hv_accent(a2)
        beq.s   .soft
        moveq   #0,d0                   ; louder by up to twice, brighter by
        move.b  pa_accent(a5),d0        ; up to four octaves
        move.w  d1,d4
        mulu.w  d0,d4
        lsr.l   #8,d4
        add.w   d4,d1
        move.w  d2,d4
        mulu.w  d0,d4
        lsr.l   #8,d4
        add.w   d4,d2
        lsr.w   #1,d0
        add.w   d0,d5
.soft   movem.w d1-d2,hv_laddergains(a2)

        moveq   #0,d0
        move.w  hv_note(a2),d0
        moveq   #SYNTH_BASE,d1
        sub.l   d1,d0
        move.b  pb_transpose(a5),d1
        extb.l  d1
        add.l   d1,d0
        lsl.l   #6,d0
        move.b  pb_fine(a5),d1
        extb.l  d1
        add.l   d1,d0
        move.w  hv_slide(a2),d1
        add.w   hv_bend(a2),d1
        ext.l   d1
        add.l   d1,d0
        move.w  hv_glidefrom(a2),d2
        beq.s   .noslide
        moveq   #0,d1
        move.b  pa_slide(a5),d1
        lea     hv_glide(a2),a0
        bsr.w   fade
        move.w  d2,hv_glidenow(a2)
.noslide
        cmp.l   hv_pitch(a2),d0
        beq.s   .samepitch
        move.l  d0,hv_pitch(a2)
        moveq   #1,d2                   ; below half the mix rate
        bsr.w   pitch_step
        move.l  d0,hv_step1(a2)
        moveq   #1,d1
        and.b   pa_wave(a5),d1
        bsr.w   wave_table
        move.l  a0,hv_table1(a2)
.samepitch

; cutoff + envelope x amount -> step of the stages and resonance
        moveq   #0,d1
        move.b  pa_decay(a5),d1
        tst.w   hv_accent(a2)
        beq.s   .decay
        cmp.w   #ACCENT_DECAY,d1
        bls.s   .decay
        moveq   #ACCENT_DECAY,d1
.decay  moveq   #0,d0
        move.b  pa_cutoff(a5),d0
        move.w  d5,d2
        lea     hv_penv(a2),a0
        bsr.w   fade
        cmp.l   #255,d0
        ble.s   .cutoff
        move.w  #255,d0
.cutoff moveq   #0,d1
        lea     tab_ladderstep(pc),a0
        move.w  (a0,d0.l*2),d1
        move.l  d1,hv_ladderstep(a2)
        moveq   #0,d1
        move.b  pa_resonance(a5),d1
        move.w  d1,d2
        lsr.w   #7,d2
        add.w   d2,d1                   ; 0-256
        lea     tab_ladderedge(pc),a0
        mulu.w  (a0,d0.l*2),d1
        lsr.l   #8,d1
        move.l  d1,hv_ladder(a2)
        moveq   #1,d0
        rts

; ---------------------------------------------------------------- one block

; One side of one sample in the output stage, plan section 5.9.
; \1 label number, \2 pack of high bytes, \3 pack of low 6 bits
SIDE    macro
        move.l  (a0)+,d0
        asr.l   #8,d0
        muls.l  d7,d0                   ; master level
        asr.l   #8,d0
        asr.l   #3,d0                   ; to 16 bits
        cmp.l   a5,d0
        bgt.w   .high\1
        cmp.l   a6,d0
        blt.w   .low\1
.done\1 move.w  d0,d1
        lsr.w   #8,d1
        lsl.l   #8,\2
        move.b  d1,\2
        lsr.b   #2,d0
        lsl.l   #8,\3
        move.b  d0,\3
        endm

CLIP    macro
.high\1 move.l  a5,d0
        bra.w   .done\1
.low\1  move.l  a6,d0
        bra.w   .done\1
        endm

; a0 work memory, a1-a4 buffers of Paula channels 0-3, one block each:
; 0 left high bytes, 1 right high bytes, 2 right low 6 bits, 3 left low 6 bits
hy_mix_block:
        movem.l d2-d7/a2-a6,-(sp)
        movea.l a0,a6
        movem.l a1-a4,hs_out(a6)
        move.w  hs_block(a6),hs_left(a6)

; A slice ends at a tick, so ticks fall on exact samples.
.slice  moveq   #SLICE,d0
        tst.w   hs_playing(a6)
        beq.s   .noticks
        tst.w   hs_tickleft(a6)
        bne.s   .notdue
        bsr.w   tick
        moveq   #SLICE,d0
.notdue cmp.w   hs_tickleft(a6),d0
        bls.s   .noticks
        move.w  hs_tickleft(a6),d0
.noticks
        cmp.w   hs_left(a6),d0
        ble.s   .sized
        move.w  hs_left(a6),d0
.sized  sub.w   d0,hs_tickleft(a6)      ; means nothing without ticks
        sub.w   d0,hs_left(a6)
        move.w  d0,hs_count(a6)

        lea     hs_bus(a6),a1
        lea     (a1,d0.w*8),a5
.clear  clr.l   (a1)+
        clr.l   (a1)+
        cmpa.l  a5,a1
        bne.s   .clear

        lea     hs_voices(a6),a2
        move.w  hs_tracks(a6),d0
        mulu.w  #hv_sizeof,d0
        lea     (a2,d0.l),a3
.voice  tst.w   hv_on(a2)
        beq.w   .next
        lea     hv_patch(a2),a5
        bsr.w   control
        tst.l   d0
        bne.s   .sounds
        clr.w   hv_on(a2)
        bra.w   .next
.sounds movem.l d5-d6,hs_filter(a6)
        cmp.w   #KIND_SYNTH,hv_kind(a2)
        beq.w   .oscillators
        bhi.w   .ladder
        move.w  hs_count(a6),hs_todo(a6)
        lea     hv_gainl(a2),a5
        lea     hs_bus(a6),a1           ; straight to the bus, or
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d0
        and.b   hv_patch+pb_switches(a2),d0
        beq.s   .run
        lea     hs_scratch(a6),a1       ; mono, then a post loop

; One run: to the end of the slice or of the sample, so the inner loop needs
; no end test of its own.
.run    move.l  hv_end(a2),d2
        sub.l   hv_pos(a2),d2           ; bytes left
        bgt.s   .inside
        move.l  hv_loop(a2),d3
        beq.w   .ended
        sub.l   d3,hv_pos(a2)
        bra.s   .run

.inside moveq   #0,d3
        move.w  hs_todo(a6),d3          ; samples wanted
        move.l  hv_step(a2),d5
        move.l  d5,d4
        clr.w   d4
        swap    d4
        addq.l  #1,d4
        mulu.w  d3,d4                   ; no run can use more bytes than this
        cmp.l   d4,d2
        bge.s   .fits
        swap    d2                      ; bytes left, 16.16, below 2^32
        clr.w   d2
        moveq   #0,d4
        move.w  hv_frac(a2),d4
        sub.l   d4,d2
        add.l   d5,d2
        subq.l  #1,d2
        divu.l  d5,d2                   ; samples to the end, rounded up
        cmp.l   d3,d2
        bcc.s   .fits
        move.l  d2,d3
.fits   sub.w   d3,hs_todo(a6)

        movea.l hv_sample(a2),a0
        move.l  hv_pos(a2),d0
        move.l  hv_frac(a2),d1
        move.l  d5,d6
        clr.w   d6
        swap    d6                      ; whole part of the step
        swap    d5
        clr.w   d5                      ; fraction in the high word
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d2
        and.b   hv_patch+pb_switches(a2),d2
        bne.w   .scratch
        lea     (a1,d3.l*8),a4
        btst    #SW_INTERPOLATE,hv_patch+pb_switches(a2)
        bne.s   .interpolated
        add.l   d3,ran_directPlain(a6)
        move.w  hv_gainl(a2),d4
        move.w  hv_gainr(a2),d7

; cost table: directPlain
.directPlain
        move.b  (a0,d0.l),d2
        add.l   d5,d1
        addx.l  d6,d0
        lsl.w   #8,d2
        move.w  d2,d3
        muls.w  d4,d2
        muls.w  d7,d3
        add.l   d2,(a1)+
        add.l   d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .directPlain
        bra.w   .ran

.interpolated
        add.l   d3,ran_directInterpolated(a6)

; cost table: directInterpolated
.directInterpolated
        move.b  (a0,d0.l),d2
        move.b  1(a0,d0.l),d3
        move.l  d1,d7
        add.l   d5,d1
        addx.l  d6,d0
        ext.w   d2
        ext.w   d3
        sub.w   d2,d3
        swap    d7
        lsr.w   #8,d7
        muls.w  d7,d3
        lsl.w   #8,d2
        add.w   d3,d2
        move.w  d2,d3
        muls.w  (a5),d2
        muls.w  2(a5),d3
        add.l   d2,(a1)+
        add.l   d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .directInterpolated
        bra.w   .ran

.scratch
        lea     (a1,d3.l*2),a4
        btst    #SW_INTERPOLATE,hv_patch+pb_switches(a2)
        bne.s   .scratchInterpolated
        add.l   d3,ran_sourcePlain(a6)

; cost table: sourcePlain
.sourcePlain
        move.b  (a0,d0.l),d2
        add.l   d5,d1
        addx.l  d6,d0
        lsl.w   #8,d2
        move.w  d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .sourcePlain
        bra.w   .ran

.scratchInterpolated
        add.l   d3,ran_sourceInterpolated(a6)

; cost table: sourceInterpolated
.sourceInterpolated
        move.b  (a0,d0.l),d2
        move.b  1(a0,d0.l),d3
        move.l  d1,d7
        add.l   d5,d1
        addx.l  d6,d0
        ext.w   d2
        ext.w   d3
        sub.w   d2,d3
        swap    d7
        lsr.w   #8,d7
        muls.w  d7,d3
        lsl.w   #8,d2
        add.w   d3,d2
        move.w  d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .sourceInterpolated

.ran    move.l  d0,hv_pos(a2)
        move.l  d1,hv_frac(a2)
        tst.w   hs_todo(a6)
        bne.w   .run
        bra.w   .post

.ended  clr.w   hv_on(a2)
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d0
        and.b   hv_patch+pb_switches(a2),d0
        beq.w   .next
        move.w  hs_todo(a6),d0          ; silence for the rest of the slice
.pad    clr.w   (a1)+
        subq.w  #1,d0
        bne.s   .pad
        bra.w   .post

; A subtractive voice: the oscillators into the scratch block. The table
; indexes are made one sample ahead.
.oscillators
        lea     hv_gainl(a2),a5
        movea.l hv_table1(a2),a0
        lea     hs_scratch(a6),a1
        moveq   #0,d3
        move.w  hs_count(a6),d3
        lea     (a1,d3.l*2),a4
        moveq   #21,d7
        movem.l hv_phase1(a2),d0-d1
        move.l  d0,d2
        lsr.l   d7,d2
        move.l  hv_step1(a2),d5
        cmp.b   #WAVE_PULSE,hv_patch+ps_wave1(a2)
        beq.s   .pulse
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        bne.s   .two
        add.l   d3,ran_sourceOneOscillator(a6)
        add.l   d5,d0

; cost table: sourceOneOscillator
.sourceOneOscillator
        move.w  (a0,d2.l*2),d3
        move.l  d0,d2
        lsr.l   d7,d2
        move.w  d3,(a1)+
        add.l   d5,d0
        cmpa.l  a4,a1
        bne.s   .sourceOneOscillator
        sub.l   d5,d0
        move.l  d0,hv_phase1(a2)
        bra.w   .post

.two    add.l   d3,ran_sourceTwoOscillators(a6)
        move.l  hv_step2(a2),d6
        move.w  hv_level2(a2),d4
        move.l  d1,d3
        lsr.l   d7,d3
        move.l  a2,-(sp)
        movea.l hv_table2(a2),a2

; cost table: sourceTwoOscillators
.sourceTwoOscillators
        move.w  (a2,d3.l*2),d3
        muls.w  d4,d3
        asr.l   #7,d3
        move.w  (a0,d2.l*2),d2
        add.w   d3,d2
        add.l   d6,d1
        move.l  d1,d3
        lsr.l   d7,d3
        move.w  d2,(a1)+
        add.l   d5,d0
        move.l  d0,d2
        lsr.l   d7,d2
        cmpa.l  a4,a1
        bne.s   .sourceTwoOscillators
        movea.l (sp)+,a2
        movem.l d0-d1,hv_phase1(a2)
        bra.s   .post

.pulse  add.l   d3,ran_sourcePulse(a6)
        movem.l a2-a3/a5-a6,-(sp)
        move.w  hv_level2(a2),d4
        move.l  d1,d3
        lsr.l   d7,d3
        movea.l d5,a5
        movea.l hv_step2(a2),a6
        movea.l hv_width(a2),a3
        movea.l hv_table2(a2),a2
        move.l  d0,d5
        add.l   a3,d5
        lsr.l   d7,d5

; cost table: sourcePulse
.sourcePulse
        move.w  (a2,d3.l*2),d3
        muls.w  d4,d3
        asr.l   #7,d3
        move.w  (a0,d2.l*2),d2
        sub.w   (a0,d5.l*2),d2
        add.w   d3,d2
        add.l   a6,d1
        move.l  d1,d3
        lsr.l   d7,d3
        move.w  d2,(a1)+
        add.l   a5,d0
        move.l  d0,d2
        lsr.l   d7,d2
        move.l  d0,d5
        add.l   a3,d5
        lsr.l   d7,d5
        cmpa.l  a4,a1
        bne.s   .sourcePulse
        movem.l (sp)+,a2-a3/a5-a6
        movem.l d0-d1,hv_phase1(a2)

.post   moveq   #0,d7
        move.w  hs_count(a6),d7
        move.b  hv_patch+pb_switches(a2),d0
        btst    #SW_FILTER,d0
        bne.w   .filter
        btst    #SW_DRIVE,d0
        bne.s   .shape
        cmp.w   #KIND_SYNTH,hv_kind(a2)
        bne.w   .next                   ; a sample went straight to the bus
        add.l   d7,ran_postGain(a6)
        move.l  a2,-(sp)
        lea     hs_scratch(a6),a1
        lea     (a1,d7.l*2),a4
        lea     hs_bus(a6),a2

; cost table: postGain
.postGain
        move.w  (a1)+,d3
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a1
        bne.s   .postGain
        movea.l (sp)+,a2
        bra.w   .next

; The loop writes the sample it read one turn before; the first turn adds
; zero to the two longwords before the bus.
.shape  add.l   d7,ran_postDrive(a6)
        move.l  a2,-(sp)
        move.l  a3,-(sp)
        move.w  hv_drive(a2),d4
        move.l  hs_high(a6),d5
        move.l  hs_low(a6),d6
        moveq   #0,d1
        moveq   #0,d3
        lea     hs_scratch(a6),a1
        lea     hs_unused(a6),a2
        lea     hs_bus(a6),a4
        lea     (a4,d7.l*8),a4
        lea     tab_shape(pc),a3
        bra.s   .postDrive_in

; cost table: postDrive
.postDrive
        move.w  (a3,d0.l*2),d1
        move.w  d1,d3
        muls.w  (a5),d1
        muls.w  2(a5),d3
.postDrive_in
        move.w  (a1)+,d0
        muls.w  d4,d0
        asr.l   #8,d0
        cmp.l   d5,d0
        bgt.w   .postDrive_high
        cmp.l   d6,d0
        blt.w   .postDrive_low
.postDrive_done
        asr.l   #4,d0
        add.l   d1,(a2)+
        add.l   d3,(a2)+
        cmpa.l  a4,a2
        bne.s   .postDrive
        movea.l (sp)+,a3
        movea.l (sp)+,a2
        bra.w   .next

.filter moveq   #0,d4
        move.w  hv_type(a2),d4
        btst    #SW_DRIVE,d0
        beq.s   .counted
        addq.l  #3,d4
.counted
        add.l   d7,ran_postFilter(a6,d4.l*4)
        move.l  a2,-(sp)
        movem.l hs_filter(a6),d5-d6
        movem.l hv_low(a2),d1-d2
        lea     hs_scratch(a6),a1
        btst    #SW_DRIVE,d0
        bne.w   .filterdrive
        lea     (a1,d7.l*2),a4
        move.w  hv_type(a2),d0
        lea     hs_bus(a6),a2
        subq.w  #1,d0
        beq.w   .postFilterBand
        bgt.w   .postFilterHigh

; cost table: postFilter
.postFilter
        move.w  (a1)+,d0
        ext.l   d0
        move.l  d2,d3
        muls.l  d5,d3
        asr.l   #8,d3
        add.l   d3,d1
        move.l  d2,d4
        muls.l  d6,d4
        asr.l   #8,d4
        sub.l   d1,d0
        sub.l   d4,d0
        muls.l  d5,d0
        asr.l   #8,d0
        add.l   d0,d2
        move.l  d1,d3
        asr.l   #2,d3
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a1
        bne.s   .postFilter
        bra.w   .filtered

; cost table: postFilterBand
.postFilterBand
        move.w  (a1)+,d0
        ext.l   d0
        move.l  d2,d3
        muls.l  d5,d3
        asr.l   #8,d3
        add.l   d3,d1
        move.l  d2,d4
        muls.l  d6,d4
        asr.l   #8,d4
        sub.l   d1,d0
        sub.l   d4,d0
        muls.l  d5,d0
        asr.l   #8,d0
        add.l   d0,d2
        move.l  d2,d3
        asr.l   #2,d3
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a1
        bne.s   .postFilterBand
        bra.w   .filtered

; cost table: postFilterHigh
.postFilterHigh
        move.w  (a1)+,d0
        ext.l   d0
        move.l  d2,d3
        muls.l  d5,d3
        asr.l   #8,d3
        add.l   d3,d1
        move.l  d2,d4
        muls.l  d6,d4
        asr.l   #8,d4
        sub.l   d1,d0
        sub.l   d4,d0
        move.l  d0,d3
        muls.l  d5,d0
        asr.l   #8,d0
        add.l   d0,d2
        asr.l   #2,d3
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a1
        bne.s   .postFilterHigh
        bra.w   .filtered

.filterdrive
        move.l  a3,-(sp)
        move.l  a6,-(sp)
        move.w  hv_type(a2),d4
        lea     hs_bus(a6),a2
        lea     (a2,d7.l*8),a4
        lea     tab_shape(pc),a3
        movea.l hs_high(a6),a0
        movea.l hs_low(a6),a6
        move.w  (a1)+,d0
        ext.l   d0
        move.l  d2,d3
        subq.w  #1,d4
        beq.w   .postFilterBandDrive
        bgt.w   .postFilterHighDrive

; cost table: postFilterDrive
.postFilterDrive
        muls.l  d5,d3
        asr.l   #8,d3
        add.l   d3,d1
        move.l  d2,d4
        muls.l  d6,d4
        asr.l   #8,d4
        sub.l   d1,d0
        sub.l   d4,d0
        muls.l  d5,d0
        asr.l   #8,d0
        add.l   d0,d2
        move.l  d1,d7
        asr.l   #2,d7
        muls.w  4(a5),d7
        asr.l   #8,d7
        cmp.l   a0,d7
        bgt.w   .postFilterDrive_high
        cmp.l   a6,d7
        blt.w   .postFilterDrive_low
.postFilterDrive_done
        asr.l   #4,d7
        move.w  (a1)+,d0
        ext.l   d0
        move.l  d2,d3
        move.w  (a3,d7.l*2),d7
        move.w  d7,d4
        muls.w  (a5),d7
        muls.w  2(a5),d4
        add.l   d7,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a2
        bne.s   .postFilterDrive
        bra.w   .driven

; cost table: postFilterBandDrive
.postFilterBandDrive
        muls.l  d5,d3
        asr.l   #8,d3
        add.l   d3,d1
        move.l  d2,d4
        muls.l  d6,d4
        asr.l   #8,d4
        sub.l   d1,d0
        sub.l   d4,d0
        muls.l  d5,d0
        asr.l   #8,d0
        add.l   d0,d2
        move.l  d2,d7
        asr.l   #2,d7
        muls.w  4(a5),d7
        asr.l   #8,d7
        cmp.l   a0,d7
        bgt.w   .postFilterBandDrive_high
        cmp.l   a6,d7
        blt.w   .postFilterBandDrive_low
.postFilterBandDrive_done
        asr.l   #4,d7
        move.w  (a1)+,d0
        ext.l   d0
        move.l  d2,d3
        move.w  (a3,d7.l*2),d7
        move.w  d7,d4
        muls.w  (a5),d7
        muls.w  2(a5),d4
        add.l   d7,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a2
        bne.s   .postFilterBandDrive
        bra.w   .driven

; cost table: postFilterHighDrive
.postFilterHighDrive
        muls.l  d5,d3
        asr.l   #8,d3
        add.l   d3,d1
        move.l  d2,d4
        muls.l  d6,d4
        asr.l   #8,d4
        sub.l   d1,d0
        sub.l   d4,d0
        move.l  d0,d7
        muls.l  d5,d0
        asr.l   #8,d0
        add.l   d0,d2
        asr.l   #2,d7
        muls.w  4(a5),d7
        asr.l   #8,d7
        cmp.l   a0,d7
        bgt.w   .postFilterHighDrive_high
        cmp.l   a6,d7
        blt.w   .postFilterHighDrive_low
.postFilterHighDrive_done
        asr.l   #4,d7
        move.w  (a1)+,d0
        ext.l   d0
        move.l  d2,d3
        move.w  (a3,d7.l*2),d7
        move.w  d7,d4
        muls.w  (a5),d7
        muls.w  2(a5),d4
        add.l   d7,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a2
        bne.s   .postFilterHighDrive
.driven movea.l (sp)+,a6
        movea.l (sp)+,a3
.filtered
        movea.l (sp)+,a2
        movem.l d1-d2,hv_low(a2)

        bra.w   .next

; An acid voice: oscillator, saturation and four stages in one loop, straight
; to the bus. No clamp: 24000 x resonance + 8192 x level stays below 32768.
; a1, d5, d6, d7 the stages.
.ladder moveq   #0,d3
        move.w  hs_count(a6),d3
        add.l   d3,ran_acid(a6)
        lea     hs_bus(a6),a1
        movem.l a2-a3/a6,-(sp)
        lea     hv_ladder(a2),a5
        movea.l hv_table1(a2),a0
        movea.l hv_step1(a2),a6
        move.l  hv_phase1(a2),d1
        lea     (a1,d3.l*8),a4
        movea.l a1,a3
        movem.l hv_stages(a2),d5-d7/a1
        movea.l a3,a2
        lea     tab_waves(pc),a3
        adda.l  #tab_ladder-tab_waves,a3
        moveq   #21,d4
        move.l  d1,d2
        lsr.l   d4,d2

; cost table: acid
.acid
        move.w  (a0,d2.l*2),d0
        muls.w  12(a5),d0
        move.l  d7,d3
        muls.l  (a5),d3
        sub.l   d3,d0
        swap    d0
        add.l   a6,d1
        move.l  d1,d2
        lsr.l   d4,d2
        move.l  (a3,d0.w*4),d0
        move.l  d0,d3
        sub.l   a1,d3
        muls.l  4(a5),d3
        asr.l   #8,d3
        adda.l  d3,a1
        move.l  a1,d3
        sub.l   d5,d3
        muls.l  4(a5),d3
        asr.l   #8,d3
        add.l   d3,d5
        move.l  d5,d3
        sub.l   d6,d3
        muls.l  4(a5),d3
        asr.l   #8,d3
        add.l   d3,d6
        move.l  d6,d3
        sub.l   d7,d3
        muls.l  4(a5),d3
        asr.l   #8,d3
        add.l   d3,d7
        move.l  d7,d3
        move.w  d3,d0
        muls.w  8(a5),d3
        muls.w  10(a5),d0
        add.l   d3,(a2)+
        add.l   d0,(a2)+
        cmpa.l  a4,a2
        bne.s   .acid
        movem.l (sp)+,a2-a3/a6
        move.l  d1,hv_phase1(a2)
        movem.l d5-d7/a1,hv_stages(a2)

.next   lea     hv_sizeof(a2),a2
        cmpa.l  a3,a2
        bne.w   .voice

; output stage, four samples to one longword per Paula channel
        move.l  a6,-(sp)
        lea     hs_bus(a6),a0
        movem.l hs_out(a6),a1-a4
        move.w  hs_count(a6),d6
        lsr.w   #2,d6                   ; block and slice are multiples of 4
        move.l  hs_master(a6),d7
        movea.l hs_high(a6),a5
        movea.l hs_low(a6),a6
.group  SIDE    1,d2,d3
        SIDE    2,d4,d5
        SIDE    3,d2,d3
        SIDE    4,d4,d5
        SIDE    5,d2,d3
        SIDE    6,d4,d5
        SIDE    7,d2,d3
        SIDE    8,d4,d5
        move.l  d2,(a1)+
        move.l  d4,(a2)+
        move.l  d5,(a3)+
        move.l  d3,(a4)+
        subq.w  #1,d6
        bne.w   .group
        movea.l (sp)+,a6
        movem.l a1-a4,hs_out(a6)
        tst.w   hs_left(a6)
        bne.w   .slice
        addq.l  #1,hs_blocks(a6)
        movem.l (sp)+,d2-d7/a2-a6
        rts

        CLIP    1
        CLIP    2
        CLIP    3
        CLIP    4
        CLIP    5
        CLIP    6
        CLIP    7
        CLIP    8

.postDrive_high
        move.l  d5,d0
        bra.w   .postDrive_done
.postDrive_low
        move.l  d6,d0
        bra.w   .postDrive_done
.postFilterDrive_high
        move.l  a0,d7
        bra.w   .postFilterDrive_done
.postFilterDrive_low
        move.l  a6,d7
        bra.w   .postFilterDrive_done
.postFilterBandDrive_high
        move.l  a0,d7
        bra.w   .postFilterBandDrive_done
.postFilterBandDrive_low
        move.l  a6,d7
        bra.w   .postFilterBandDrive_done
.postFilterHighDrive_high
        move.l  a0,d7
        bra.w   .postFilterHighDrive_done
.postFilterHighDrive_low
        move.l  a6,d7
        bra.w   .postFilterHighDrive_done

        include "hy_tables.i"

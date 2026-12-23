; hy_core.s - Amiga hybrid player, the core
;
; One position-independent binary: all assembly, integer only, 68020
; instructions, no hardware register, no operating system call.
; Plan: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md
; Built so far: step 1 (plain sample voice, 14-bit plain split, hard clip).
;
; Every entry keeps d2-d7/a2-a6. The song must have passed the validator.
;
;   vasmm68k_mot -m68020 -no-opt -Fbin -o hy_core.bin hy_core.s

SLICE           equ     32              ; most samples between control updates
MASTER_UNITY    equ     256

; song header, plan section 8.1
sh_block        equ     $0a
sh_tracks       equ     $10

; voice record
                rsreset
hv_on           rs.w    1               ; 0 = silent
hv_gainl        rs.w    1               ; 0-32767, 2048 = unity
hv_gainr        rs.w    1
hv_pad          rs.w    1
hv_sample       rs.l    1               ; address of the 8-bit sample
hv_pos          rs.l    1               ; position, whole bytes
hv_frac         rs.l    1               ; position, fraction in the high word
hv_step         rs.l    1               ; 16.16, below 2000.0
hv_end          rs.l    1               ; first byte not played
hv_loop         rs.l    1               ; loop length, 0 = play once
hv_sizeof       rs.b    0
VOICE_SHIFT     equ     5               ; hv_sizeof = 32

; work memory
                rsreset
hs_song         rs.l    1
hs_block        rs.w    1
hs_tracks       rs.w    1
hs_master       rs.l    1               ; MASTER_UNITY = unity, never above it
hs_high         rs.l    1               ; clip limits
hs_low          rs.l    1
hs_out          rs.l    4               ; next longword of Paula channel 0-3
hs_left         rs.w    1               ; samples left in the block
hs_count        rs.w    1               ; samples in this slice
hs_bus          rs.l    SLICE*2         ; left, right, ...
hs_voices       rs.b    0               ; one record per track

; ---------------------------------------------------------------- jump table

        bra.w   hy_size
        bra.w   hy_init
        bra.w   hy_mix_block
        bra.w   not_built               ; hy_note_on
        bra.w   not_built               ; hy_note_off
        bra.w   not_built               ; hy_set_param
        bra.w   not_built               ; hy_set_pos
        bra.w   not_built               ; hy_state

not_built:
        moveq   #-1,d0
        rts

; a0 song -> d0 bytes of work memory
hy_size:
        moveq   #0,d0
        move.b  sh_tracks(a0),d0
        lsl.l   #VOICE_SHIFT,d0
        add.l   #hs_voices,d0
        rts

; a0 song, a1 work memory (longword aligned)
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

.slice  moveq   #SLICE,d0
        cmp.w   hs_left(a6),d0
        ble.s   .sized
        move.w  hs_left(a6),d0
.sized  sub.w   d0,hs_left(a6)
        move.w  d0,hs_count(a6)

        lea     hs_bus(a6),a1
        lea     (a1,d0.w*8),a5          ; a5 = end of the bus in this slice
.clear  clr.l   (a1)+
        clr.l   (a1)+
        cmpa.l  a5,a1
        bne.s   .clear

        lea     hs_voices(a6),a2
        move.w  hs_tracks(a6),d0
        lsl.w   #VOICE_SHIFT,d0
        lea     (a2,d0.w),a3
.voice  tst.w   hv_on(a2)
        beq.w   .next
        lea     hs_bus(a6),a1

; One run: from a1 to the end of the slice or of the sample, so the inner
; loop needs no end test of its own.
.run    move.l  hv_end(a2),d2
        sub.l   hv_pos(a2),d2           ; bytes left
        bgt.s   .inside
        move.l  hv_loop(a2),d3
        beq.w   .off
        sub.l   d3,hv_pos(a2)
        bra.s   .run

.inside move.l  a5,d3
        sub.l   a1,d3
        lsr.l   #3,d3                   ; samples wanted
        move.l  hv_step(a2),d5
        beq.s   .fits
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
.fits   lea     (a1,d3.l*8),a4

        movea.l hv_sample(a2),a0
        move.l  hv_pos(a2),d0
        move.l  hv_frac(a2),d1
        move.l  d5,d6
        clr.w   d6
        swap    d6                      ; whole part of the step
        swap    d5
        clr.w   d5                      ; fraction in the high word
        move.w  hv_gainl(a2),d4
        move.w  hv_gainr(a2),d7

; plan section 5.2
.plain  move.b  (a0,d0.l),d2
        add.l   d5,d1
        addx.l  d6,d0
        lsl.w   #8,d2
        move.w  d2,d3
        muls.w  d4,d2
        muls.w  d7,d3
        add.l   d2,(a1)+
        add.l   d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .plain

        move.l  d0,hv_pos(a2)
        move.l  d1,hv_frac(a2)
        cmpa.l  a5,a1
        bne.w   .run
        bra.s   .next
.off    clr.w   hv_on(a2)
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

; tg_fx.s - the loops over the samples of Distortion, Chorus, Compressor and Phaser of ../core/ur_fx.c and of the exact filter
; of ../core/ur_voice.c (the Filter, the low pass of the Distortion, the filters of the Delay), by hand for the 68060.
; Each gives the same bits as the C loop it stands for (tools/up-rough-ting-fx-check.py); ur_fx.c calls them with UR_FX_ASM
; and keeps what happens once in a block. One side after the other, so that what a side keeps stays in registers; no 64 bit
; multiply and no divide, which a 68060 does not have or does slowly. n is 1 to UR_VOICE_BLOCK.

        section .text

        xdef    tg_distortion
        xdef    tg_chorus
        xdef    tg_peak
        xdef    tg_gain
        xdef    tg_phaser
        xdef    tg_side_split
        xdef    tg_side_join
        xdef    tg_add
        xdef    tg_unpack
        xdef    tg_filter
        xdef    tg_in
        xdef    tg_out
        xdef    tg_scaled
        xdef    tg_scaled_more

        ifnd    RMUTANT                 ; 1 to 3: for the check of the check of tg_in, tg_out, tg_scaled; 7, 8, 9: of tg_phaser
RMUTANT equ     0
        endc

; places in ur_fx_part; ur_fx.c refuses to compile when they move
P_FRESH equ     0
P_GOAL3 equ     36
P_R0    equ     40                      ; ramps: v, goal, step
P_R1    equ     52
P_R2    equ     64
P_STEP  equ     8
P_SIDE  equ     96
P_AT    equ     104
P_STAGE equ     108                     ; 6 of the left, 6 of the right
P_C0    equ     156                     ; corner: v, goal, step
P_C1    equ     168

ROOM    equ     $8000000                ; 1 << 27

; \1 = \1 * \2 / 32768 to the nearest, mul() of ur_fx.c. \2: data register, memory or #n; \3: a spare data register; d7 = 15
MUL     macro
        move.l  \1,\3
        asr.l   d7,\1
        and.l   #32767,\3
        muls.l  \2,\1
        muls.l  \2,\3
        add.l   #16384,\3
        asr.l   d7,\3
        add.l   \3,\1
        endm

; \1 held to -\2 .. \2
CLAMP   macro
        cmp.l   #\2,\1
        ble.s   .h\@
        move.l  #\2,\1
.h\@    cmp.l   #-\2,\1
        bge.s   .l\@
        move.l  #-\2,\1
.l\@
        endm

; ---- void tg_distortion(ur_fx_part *f, short *left, int n): one side, the sum of both ----
; d2 drive, a2 its step, d4 level, a3 its step, d6 the still part, d3 = 15
tg_distortion:
        movem.l d2-d7/a2-a6,-(sp)       ; 44 bytes: f 48, left 52, n 56
        move.l  48(sp),a4
        moveq   #15,d3
        move.l  P_R0+P_STEP(a4),a2
        move.l  P_R1+P_STEP(a4),a3
        move.l  52(sp),a0
        lea     P_SIDE(a4),a6
        bsr.s   dist_side
        move.l  d2,P_R0(a4)
        move.l  d4,P_R1(a4)
        movem.l (sp)+,d2-d7/a2-a6
        rts
dist_side:
        move.l  60(sp),d7
        move.l  P_R0(a4),d2
        move.l  P_R1(a4),d4
        move.l  (a6),d6
.s      add.l   a2,d2
        move.l  d2,d0
        asr.l   #8,d0
        move.w  (a0),d1
        ext.l   d1
        muls.l  d1,d0
        asr.l   #8,d0
        CLAMP   d0,16384
        add.l   d0,d0
        move.l  d0,d1
        muls.l  d1,d1
        asr.l   d3,d1
        sub.l   #98304,d1
        neg.l   d1
        asr.l   #1,d1
        muls.l  d1,d0
        asr.l   d3,d0
        add.l   a3,d4
        move.l  d4,d1
        asr.l   #8,d1
        muls.l  d1,d0
        swap    d0
        ext.l   d0                      ; >> 16
        move.l  d6,d1
        add.l   #16384,d1
        asr.l   d3,d1
        sub.l   d1,d0
        move.l  d0,d1
        asl.l   #6,d1
        add.l   d1,d6
        CLAMP   d0,32767
        move.w  d0,(a0)+
        subq.l  #1,d7
        bne     .s
        move.l  d6,(a6)
        rts

; ---- int tg_peak(const short *left, const short *right, int n): the largest of both sides, 0 to 32768 ----
tg_peak:
        move.l  4(sp),a0
        move.l  8(sp),a1
        move.l  12(sp),d1
        move.l  d2,-(sp)
        moveq   #0,d0
.p      move.w  (a0)+,d2
        ext.l   d2
        bpl.s   .a
        neg.l   d2
.a      cmp.l   d0,d2
        ble.s   .b
        move.l  d2,d0
.b      move.w  (a1)+,d2
        ext.l   d2
        bpl.s   .c
        neg.l   d2
.c      cmp.l   d0,d2
        ble.s   .d
        move.l  d2,d0
.d      subq.l  #1,d1
        bne.s   .p
        move.l  (sp)+,d2
        rts

; ---- void tg_gain(ur_fx_part *f, short *left, short *right, int n, int steps): the last loop of compressor() ----
; d2 level, d3 its step, d4 gain, d5 its step, which ends after `steps` samples
tg_gain:
        movem.l d2-d7/a2,-(sp)          ; 28 bytes: f 32, left 36, right 40, n 44, steps 48
        move.l  32(sp),a2
        move.l  36(sp),a0
        move.l  40(sp),a1
        move.l  44(sp),d7
        move.l  48(sp),d6
        move.l  P_R1(a2),d2
        move.l  P_R1+P_STEP(a2),d3
        move.l  P_R2(a2),d4
        move.l  P_R2+P_STEP(a2),d5
.g      tst.l   d6
        bne.s   .k
        moveq   #0,d5
        clr.l   P_R2+P_STEP(a2)
.k      subq.l  #1,d6
        add.l   d3,d2
        move.l  d2,d0
        asr.l   #8,d0
        asr.l   #1,d0
        add.l   d5,d4
        move.l  d4,d1
        asr.l   #8,d1
        muls.l  d1,d0
        asr.l   #8,d0
        asr.l   #6,d0                   ; level times gain
        move.w  (a0),d1
        ext.l   d1
        muls.l  d0,d1
        asr.l   #8,d1
        asr.l   #4,d1
        CLAMP   d1,32767
        move.w  d1,(a0)+
        move.l  a1,d1                   ; right: 0 = only the left
        beq.s   .one
        move.w  (a1),d1
        ext.l   d1
        muls.l  d0,d1
        asr.l   #8,d1
        asr.l   #4,d1
        CLAMP   d1,32767
        move.w  d1,(a1)+
.one    subq.l  #1,d7
        bne     .g
        move.l  d2,P_R1(a2)
        move.l  d4,P_R2(a2)
        movem.l (sp)+,d2-d7/a2
        rts

; ---- void tg_phaser(ur_fx_part *f, short *left, int n): the loop of phaser() ----
; a1-a4 what went into the four stages (the places of six are kept), d6 the last sound, d5 feedback and then the corner, both >> 2, d3 the sample that
; came in, d7 = 10, d2 and d4 the sound. In the loop the sound, the six stages and d6 are kept ROOM higher than they are:
; -ROOM .. ROOM is then 0 .. 2 ROOM, one compare without sign holds both ends, and the holding itself is out of the loop.
F_COUNT equ     0                       ; on the stack
F_BACK  equ     4
F_IN    equ     8
F_A     equ     12
F_BACKS equ     16
F_INS   equ     20
F_AS    equ     24
F_F     equ     28
F_BK    equ     32                      ; feedback >> 10 and what goes in >> 8, while both ramps stand
F_IC    equ     36
F_SIZE  equ     40
F_ARGS  equ     F_SIZE+48               ; f, left 4, n 8

; one all-pass, y = a (x - y before) + x before with one product, mulp() of ur_fx.c: \1 the sound in, \2 out, \3 what
; went in last, \4 what came out last (what the next stage keeps), \5 the name of its place. d5 = the corner >> 2, d7 = 10
STAGE   macro
        move.l  \1,\2
        sub.l   \4,\2                   ; both ROOM higher: the difference is the true one
        add.l   #512,\2
        asr.l   d7,\2
        muls.l  d5,\2
        asr.l   #3,\2
        add.l   \3,\2                   ; ROOM higher again
        cmp.l   #2*ROOM,\2
        bhi     ph_f\5
ph_b\5: move.l  \1,\3
        endm
; the sound \1 is outside 0 .. 2 ROOM: hold it and go back to \2
HOLD    macro
ph_f\2: tst.l   \1
        bmi.s   .low\@
        ifeq    RMUTANT-7               ; --mutant 10: only the holding at the top is wrong
        move.l  #2*ROOM+1024,\1
        else
        move.l  #2*ROOM,\1
        endc
        bra     ph_b\2
.low\@  moveq   #0,\1
        ifeq    RMUTANT-9               ; --mutant 12: only the holding at the bottom is wrong
        move.l  #1024,\1
        endc
        bra     ph_b\2
        endm
; the loop over the samples of a side. \1: s = both ramps stand, their values are read; r = they move
PH_LOOP macro
ph_n\1:
        ifc     \1,s
        move.l  4+F_BK(sp),d5
        else
        move.l  4+F_BACK(sp),d5
        add.l   4+F_BACKS(sp),d5
        move.l  d5,4+F_BACK(sp)
        asr.l   d7,d5                   ; >> 8 and the 2 of mulp()
        endc
        move.l  d6,d2
        add.l   #512-ROOM,d2
        asr.l   d7,d2
        muls.l  d5,d2
        asr.l   #3,d2
        move.w  (a0),d3
        ext.l   d3
        ifc     \1,s
        move.l  4+F_IC(sp),d0
        else
        move.l  4+F_IN(sp),d0
        add.l   4+F_INS(sp),d0
        move.l  d0,4+F_IN(sp)
        asr.l   #8,d0
        endc
        muls.l  d3,d0
        bpl.s   .p\@                    ; / 32 towards zero
        moveq   #31,d1
        add.l   d1,d0
.p\@    asr.l   #5,d0
        add.l   d0,d2
        add.l   #ROOM,d2
        cmp.l   #2*ROOM,d2
        bhi     ph_f0\1
ph_b0\1:
        move.l  4+F_A(sp),d5
        add.l   4+F_AS(sp),d5
        move.l  d5,4+F_A(sp)
        asr.l   d7,d5
        STAGE   d2,d4,a1,a2,1\1
        STAGE   d4,d2,a2,a3,2\1
        STAGE   d2,d4,a3,a4,3\1
        STAGE   d4,d2,a4,d6,4\1
        move.l  d2,d6
        move.l  d2,d0
        add.l   #512-ROOM,d0
        asr.l   d7,d0
        CLAMP   d0,32767
        add.l   d3,d0
        ifd     MUTANT                  ; for the check of the check: one number one step off
        muls.l  #23171,d0
        else
        muls.l  #23170,d0               ; STILL
        endc
        asr.l   #8,d0
        asr.l   #7,d0
        CLAMP   d0,32767
        move.w  d0,(a0)+
        subq.l  #1,4+F_COUNT(sp)
        bne     ph_n\1
        bra     ph_end
        HOLD    d2,0\1
        HOLD    d4,1\1
        HOLD    d2,2\1
        HOLD    d4,3\1
        HOLD    d2,4\1
        endm

tg_phaser:
        movem.l d2-d7/a2-a6,-(sp)
        lea     -F_SIZE(sp),sp
        move.l  F_ARGS(sp),a0
        move.l  a0,F_F(sp)
        move.l  P_R0+P_STEP(a0),F_BACKS(sp)
        move.l  P_R1+P_STEP(a0),F_INS(sp)
        moveq   #10,d7
        ; left
        move.l  P_C0(a0),F_A(sp)
        move.l  P_C0+P_STEP(a0),F_AS(sp)
        move.l  P_SIDE(a0),d6
        movem.l P_STAGE(a0),a1-a4
        move.l  F_ARGS+4(sp),a0
        bsr     ph_side
        move.l  F_F(sp),a0
        move.l  d6,P_SIDE(a0)
        movem.l a1-a4,P_STAGE(a0)
        move.l  F_A(sp),P_C0(a0)
        move.l  F_BACK(sp),P_R0(a0)
        move.l  F_IN(sp),P_R1(a0)
        lea     F_SIZE(sp),sp
        movem.l (sp)+,d2-d7/a2-a6
        rts
; a0 = the side; the return address is on the stack, so every place is 4 further
ph_side:
        move.l  a0,d1                   ; both sides start the ramps at the same place
        move.l  4+F_F(sp),a0
        move.l  P_R0(a0),4+F_BACK(sp)
        move.l  P_R1(a0),4+F_IN(sp)
        move.l  d1,a0
        move.l  4+F_ARGS+8(sp),4+F_COUNT(sp)
        move.l  #ROOM,d0
        add.l   d0,d6
        add.l   d0,a1
        add.l   d0,a2
        add.l   d0,a3
        add.l   d0,a4
        move.l  4+F_BACKS(sp),d0
        or.l    4+F_INS(sp),d0
        bne     ph_nr
        move.l  4+F_BACK(sp),d0
        asr.l   d7,d0
        move.l  d0,4+F_BK(sp)
        move.l  4+F_IN(sp),d0
        asr.l   #8,d0
        ifeq    RMUTANT-8               ; --mutant 11: only the loop for standing ramps is wrong
        addq.l  #1,d0
        endc
        move.l  d0,4+F_IC(sp)
        PH_LOOP s
        PH_LOOP r
ph_end: move.l  #ROOM,d0
        sub.l   d0,d6
        sub.l   d0,a1
        sub.l   d0,a2
        sub.l   d0,a3
        sub.l   d0,a4
        rts

; ---- void tg_chorus(short *line, int length, int middle, ur_fx_part *f, short *left, int n) ----
; a1 the line of the side, a2 its length, a3 the middle, a4 how far the copies are from it, a5 the place in the line,
; a6 the lows x 4096, d2 the highs, d3 the lows, d4 and d5 the two copies, d6 = 12, d7 = 15
C_COUNT equ     0
C_BACK  equ     4
C_IN    equ     8
C_BACKS equ     12
C_INS   equ     16
C_AWAYS equ     20
C_G3    equ     24
C_T     equ     28
C_F     equ     32
C_BK    equ     36                      ; feedback >> 8 while its ramp stands; C_T is then `in` / 2
C_SIZE  equ     40
C_ARGS  equ     C_SIZE+48               ; line, length 4, middle 8, f 12, left 16, n 20

; \2 = the copy at the middle plus or minus (\1) the distance: the nearest sample of the line
TAP     macro
        move.l  a3,d0
        \1      a4,d0
        add.l   #2048,d0                ; the nearest sample
        asr.l   d6,d0
        neg.l   d0
        add.l   a5,d0
        bpl.s   .x\@
        add.l   a2,d0
.x\@    move.w  (a1,d0.l*2),\2
        ext.l   \2
        endm

; the loop of a side. \1 = 1: the product that goes into the line and the one of THIRD are one multiply each; \2 = 1: the
; ramps of feedback and `in` stand for the block, C_T and C_BK hold what they give
CHLOOP  macro
.n\@      add.l   4+C_AWAYS(sp),a4
        move.w  (a0),d2
        ext.l   d2
        move.l  d2,d0
        asl.l   d6,d0
        sub.l   a6,d0
        MUL     d0,4+C_G3(sp),d1
        add.l   d0,a6
        move.l  a6,d3
        bpl.s   .lp\@                     ; / 4096 towards zero
        add.l   #4095,d3
.lp\@     asr.l   d6,d3
        sub.l   d3,d2
        TAP     add.l,d4
        TAP     sub.l,d5
        ifeq    \2
        move.l  4+C_IN(sp),d1
        add.l   4+C_INS(sp),d1
        move.l  d1,4+C_IN(sp)
        asr.l   #8,d1
        bpl.s   .ip\@                     ; / 2 towards zero
        addq.l  #1,d1
.ip\@     asr.l   #1,d1
        endc
        move.l  d2,d0
        add.l   d0,d0
        ifne    \1
        ifeq    \2
        muls.l  d1,d0                   ; exact as one product: see ch_side
        else
        muls.l  4+C_T(sp),d0
        endc
        ifd     MUTANT                  ; for the check of the check
        add.l   #16385,d0
        else
        add.l   #16384,d0
        endc
        asr.l   d7,d0
        else
        move.l  d1,4+C_T(sp)
        MUL     d0,4+C_T(sp),d1
        endc
        ifeq    \2
        move.l  4+C_BACK(sp),d1
        add.l   4+C_BACKS(sp),d1
        move.l  d1,4+C_BACK(sp)
        asr.l   #8,d1
        else
        move.l  4+C_BK(sp),d1
        endc
        muls.l  d4,d1
        bpl.s   .bp\@                     ; / 32768 towards zero
        add.l   #32767,d1
.bp\@     asr.l   d7,d1
        add.l   d1,d0
        CLAMP   d0,32767
        move.w  d0,(a1,a5.l*2)
        move.l  d2,d0
        add.l   d4,d0
        add.l   d5,d0
        ifne    \1
        ifd     MUTANT                  ; for the check of the check
        muls.l  #9459+(MUTANT&1),d0
        else
        muls.l  #9459,d0                ; THIRD / 2, so one product: see ch_side
        endc
        add.l   #8192,d0
        asr.l   d6,d0
        asr.l   #2,d0
        else
        MUL     d0,#18918,d1            ; THIRD
        endc
        add.l   d3,d0
        CLAMP   d0,32767
        move.w  d0,(a0)+
        addq.l  #1,a5
        cmp.l   a2,a5
        bne.s   .w\@
        sub.l   a5,a5
.w\@      subq.l  #1,4+C_COUNT(sp)
        bne     .n\@
        rts
        endm

tg_chorus:
        movem.l d2-d7/a2-a6,-(sp)
        lea     -C_SIZE(sp),sp
        move.l  C_ARGS+12(sp),a0
        move.l  a0,C_F(sp)
        move.l  P_R0+P_STEP(a0),C_BACKS(sp)
        move.l  P_R1+P_STEP(a0),C_INS(sp)
        move.l  P_GOAL3(a0),C_G3(sp)
        moveq   #15,d7
        moveq   #12,d6
        move.l  C_ARGS(sp),a1
        move.l  C_ARGS+4(sp),a2
        move.l  C_ARGS+8(sp),a3
        ; left
        move.l  P_C0(a0),a4
        move.l  P_C0+P_STEP(a0),C_AWAYS(sp)
        move.l  P_SIDE(a0),a6
        move.l  C_ARGS+16(sp),a0
        bsr     ch_side
        move.l  C_F(sp),a0
        move.l  a6,P_SIDE(a0)
        move.l  a4,P_C0(a0)
        move.l  a5,P_AT(a0)
        move.l  C_BACK(sp),P_R0(a0)
        move.l  C_IN(sp),P_R1(a0)
        lea     C_SIZE(sp),sp
        movem.l (sp)+,d2-d7/a2-a6
        rts
; a0 = the side; every place on the stack is 4 further
ch_side:
        move.l  4+C_F(sp),a5
        move.l  P_R0(a5),4+C_BACK(sp)
        move.l  P_R1(a5),4+C_IN(sp)
        move.l  4+C_ARGS+20(sp),4+C_COUNT(sp)
        tst.l   P_FRESH(a5)
        beq.s   .old
        move.w  (a0),d0                 ; the lows start at the first sound
        ext.l   d0
        asl.l   d6,d0
        move.l  d0,a6
.old    move.l  P_AT(a5),a5
; One product for mul(high * 2, in / 2) gives the same bits when |high * 2 * (in / 2)| + 16384 < 2^31, for
; (a * c + 16384) >> 15 is what mul() works out in two halves. Proof for this block, checked here:
;  - the lows a6 are within +-2^27 and 0 <= goal 3 <= 32767: then each step moves d6 towards sound * 4096 and never past it
;    (|round(d * g / 32768)| <= |d|, same sign), so |a6| <= 2^27 all block, |low| <= 32768, and since the sound is
;    -32768..32767, high * 2 is -131072..131070;
;  - the ramp of `in` is a straight line and both its ends are 0..32768 x 256 (+255): in / 2 is 0..16384.
;  So the product is -2^31 .. 131070 * 16384 = 2147450880, and + 16384 stays below 2^31. Else the two-product loop runs.
; mul(a, THIRD) is (a * 18918 + 16384) >> 15 = (a * 9459 + 8192) >> 14, both halved. With |low| <= 32768 as above the highs are
; within +-65536, a copy lies between two samples of the line, so |a| <= 131072 and a * 9459 + 8192 < 2^31: one product.
        move.l  a6,d0
        add.l   #ROOM,d0
        cmp.l   #2*ROOM,d0
        bhi     ch_two
        move.l  #32767,d0
        cmp.l   4+C_G3(sp),d0
        blo     ch_two
        move.l  4+C_IN(sp),d0
        cmp.l   #$8000ff,d0
        bhi     ch_two
        move.l  4+C_INS(sp),d1
        muls.l  4+C_COUNT(sp),d1
        add.l   d1,d0
        cmp.l   #$8000ff,d0
        bhi     ch_two
        tst.l   4+C_INS(sp)             ; both ramps stand, as they do while no knob moves: what they give, once
        bne     ch_move
        tst.l   4+C_BACKS(sp)
        bne     ch_move
        move.l  4+C_IN(sp),d0
        asr.l   #8,d0                   ; 0 and up here, so / 2 is a shift
        asr.l   #1,d0
        move.l  d0,4+C_T(sp)
        move.l  4+C_BACK(sp),d0
        asr.l   #8,d0
        ifd     MUTANT
        ifeq    MUTANT-2                ; --mutant 2: only the loop for standing ramps is wrong
        addq.l  #1,d0
        endc
        endc
        move.l  d0,4+C_BK(sp)
        CHLOOP  1,1
ch_move:
        CHLOOP  1,0
ch_two: CHLOOP  0,0

; ---- void tg_side_split(short *left, short *right, int n): left = (left + right) >> 1, right = left before - that ----
tg_side_split:
        move.l  d2,-(sp)
        move.l  8(sp),a0
        move.l  12(sp),a1
        move.l  16(sp),d2
        ble.s   .none
.next   move.w  (a0),d0
        move.w  (a1),d1
        ext.l   d0
        ext.l   d1
        add.l   d0,d1
        asr.l   #1,d1
        ifeq    RMUTANT-20
        addq.l  #1,d1
        endc
        sub.l   d1,d0
        move.w  d1,(a0)+
        move.w  d0,(a1)+
        subq.l  #1,d2
        bne.s   .next
.none   move.l  (sp)+,d2
        rts

; ---- void tg_side_join(short *left, short *right, int n): left + right and left - right, held to 32767 ----
tg_side_join:
        movem.l d2-d3,-(sp)
        move.l  12(sp),a0
        move.l  16(sp),a1
        move.l  20(sp),d2
        ble     .none
.next   move.w  (a0),d1
        move.w  (a1),d0
        ext.l   d1
        ext.l   d0
        ifeq    RMUTANT-21
        addq.l  #1,d0
        endc
        move.l  d1,d3
        add.l   d0,d1
        sub.l   d0,d3
        CLAMP   d1,32767
        CLAMP   d3,32767
        move.w  d1,(a0)+
        move.w  d3,(a1)+
        subq.l  #1,d2
        bne     .next
.none   movem.l (sp)+,d2-d3
        rts

; ---- void tg_filter(ur_filter *f, const ur_tuning *t, int *x, int n, int flags) ----
; filter_run() of ../core/ur_voice.c with mul() for every product, n samples in place. flags: 1 the highs come out (else the
; lows), 2 every value is held to ROOM, 4 `up` (g is 1/2 and more: nothing is rounded away), 8 `even` (d.s is 0); the caller
; has seen to k.s <= 0 and d.s >= 0, and with 2 that low and band come in within ROOM (so half way is within it too). a1 = t->now (g, k, d as m and s), a4 low, a5 band, d5 and d6 what the two steps rounded
; away, d2 the shift of g, d3 of k, d4 of d, a6 half a step of d, (sp) the mask of g, a3 the end, d7 = 15
T_NOW   equ     36

FRUN    macro                           ; \1 highs, \2 held, \3 up, \4 even
.s\@    move.l  a5,d0
        MUL     d0,8(a1),d1
        lsl.l   d3,d0
        neg.l   d0
        add.l   (a0),d0
        sub.l   a4,d0
        MUL     d0,16(a1),d1
        ifeq    \4
        add.l   a6,d0
        asr.l   d4,d0
        endc
        ifne    \1
        ifne    \2
        move.l  d0,d1
        CLAMP   d1,ROOM
        move.l  d1,(a0)+
        else
        move.l  d0,(a0)+
        endc
        endc
        MUL     d0,(a1),d1
        ifne    \3
        lsl.l   d2,d0
        else
        add.l   d5,d0
        move.l  d0,d5
        and.l   (sp),d5
        asr.l   d2,d0
        endc
        add.l   d0,a5
        move.l  a5,d1                   ; band + step, into the second step
        add.l   d0,a5
        ifne    \2
        cmp.l   #ROOM,a5                ; band + 2 steps within ROOM: band + step, half way from the band, is too
        bgt     .fb\@
        cmp.l   #-ROOM,a5
        blt     .fb\@
.gb\@
        endc
        MUL     d1,(a1),d0
        ifne    \3
        lsl.l   d2,d1
        else
        add.l   d6,d1
        move.l  d1,d6
        and.l   (sp),d6
        asr.l   d2,d1
        endc
        ifne    \1
        lea     (a4,d1.l*2),a4
        ifne    \2
        CLAMP   a4,ROOM
        endc
        else
        add.l   d1,a4
        ifne    \2
        move.l  a4,d0
        add.l   d1,a4
        cmp.l   #ROOM,a4                ; as the band: the lows that come out lie half way
        bgt     .fl\@
        cmp.l   #-ROOM,a4
        blt     .fl\@
.gl\@    move.l  d0,(a0)+
        else
        move.l  a4,(a0)+
        add.l   d1,a4
        endc
        endc
        cmp.l   a0,a3
        bne     .s\@
        bra     fl_out
        ifne    \2
.fb\@    CLAMP   d1,ROOM
        CLAMP   a5,ROOM
        bra     .gb\@
        ifeq    \1
.fl\@    CLAMP   d0,ROOM
        CLAMP   a4,ROOM
        bra     .gl\@
        endc
        endc
        endm

tg_filter:
        movem.l d2-d7/a2-a6,-(sp)       ; 44 bytes: f 48, t 52, x 56, n 60, flags 64
        move.l  48(sp),a2
        move.l  52(sp),a1
        lea     T_NOW(a1),a1
        move.l  56(sp),a0
        move.l  60(sp),d0
        lea     (a0,d0.l*4),a3
        moveq   #15,d7
        move.l  (a2),a4
        move.l  4(a2),a5
        move.l  8(a2),d5
        move.l  12(a2),d6
        move.l  4(a1),d2                ; up: << -g.s; else >> g.s and the rest kept
        bpl.s   .g
        neg.l   d2
.g      moveq   #1,d0
        lsl.l   d2,d0
        subq.l  #1,d0
        move.l  d0,-(sp)                ; flags 68
        move.l  12(a1),d3
        neg.l   d3
        move.l  20(a1),d4
        moveq   #1,d0
        lsl.l   d4,d0
        lsr.l   #1,d0
        move.l  d0,a6
        move.l  68(sp),d0
        move.w  fl_tab(pc,d0.l*2),d0
        jmp     fl_tab(pc,d0.w)
fl_tab: dc.w    fl_0-fl_tab,fl_1-fl_tab,fl_2-fl_tab,fl_3-fl_tab,fl_4-fl_tab,fl_5-fl_tab,fl_6-fl_tab,fl_7-fl_tab
        dc.w    fl_8-fl_tab,fl_9-fl_tab,fl_10-fl_tab,fl_11-fl_tab,fl_12-fl_tab,fl_13-fl_tab,fl_14-fl_tab,fl_15-fl_tab
fl_out:
        ifd     MUTANT                  ; for the check of the check
        addq.l  #1,a4
        endc
        move.l  a4,(a2)
        move.l  a5,4(a2)
        move.l  d5,8(a2)
        move.l  d6,12(a2)
        addq.l  #4,sp
        movem.l (sp)+,d2-d7/a2-a6
        rts
fl_0:   FRUN    0,0,0,0
fl_1:   FRUN    1,0,0,0
fl_2:   FRUN    0,1,0,0
fl_3:   FRUN    1,1,0,0
fl_4:   FRUN    0,0,1,0
fl_5:   FRUN    1,0,1,0
fl_6:   FRUN    0,1,1,0
fl_7:   FRUN    1,1,1,0
fl_8:   FRUN    0,0,0,1
fl_9:   FRUN    1,0,0,1
fl_10:  FRUN    0,1,0,1
fl_11:  FRUN    1,1,0,1
fl_12:  FRUN    0,0,1,1
fl_13:  FRUN    1,0,1,1
fl_14:  FRUN    0,1,1,1
fl_15:  FRUN    1,1,1,1

; ---- the samples of ur_voice_render and scaled() of ../core/ur_voice.c around the effect loops; n from 0 up ----
; \1: the macro of one sample; d3 and d1 are its counts: n & 3 alone, then four in a row
ROW     macro
        moveq   #3,d3
        and.l   d1,d3
        beq.s   .f\@
.s\@    \1      \2
        subq.l  #1,d3
        bne.s   .s\@
.f\@    lsr.l   #2,d1
        beq.s   .o\@
.n\@    \1      \2
        \1      \2
        \1      \2
        \1      \2
        subq.l  #1,d1
        bne.s   .n\@
.o\@
        endm

IN1     macro
        move.w  (a0)+,d0
        ext.l   d0
        lsl.l   d2,d0
        move.l  d0,(a1)+
        endm

; void tg_in(int *to, const short *in, int n): to[] = in[] * 512
tg_in:
        movem.l d2-d3,-(sp)
        move.l  12(sp),a1
        move.l  16(sp),a0
        move.l  20(sp),d1
        ifeq    RMUTANT-1
        moveq   #8,d2
        else
        moveq   #9,d2
        endc
        ROW     IN1
        movem.l (sp)+,d2-d3
        rts

; a number outside a short is rare: the word, made long again, is then another number
OUT1    macro
        move.l  (a0)+,d0
        add.l   d4,d0
        asr.l   d2,d0
        move.w  d0,a2
        cmp.l   d0,a2
        beq.s   .k\@
        tst.l   d0
        smi     d0
        ext.w   d0
        eor.w   #$7fff,d0               ; -32768 or 32767
.k\@    move.w  d0,(a1)+
        endm

; void tg_out(short *out, const int *x, int n): out[] = (x[] + 256) >> 9 held to a short; |x| is ROOM at most
tg_out:
        movem.l d2-d4/a2,-(sp)
        move.l  20(sp),a1
        move.l  24(sp),a0
        move.l  28(sp),d1
        moveq   #9,d2
        ifeq    RMUTANT-2
        move.l  #257,d4
        else
        move.l  #256,d4
        endc
        ROW     OUT1
        movem.l (sp)+,d2-d4/a2
        rts

; \1: 1 = added to what is there
SC1     macro
        move.l  (a0)+,d0
        MUL     d0,d2,d1
        ifne    \1
        add.l   d0,(a1)+
        else
        move.l  d0,(a1)+
        endc
        endm

; void tg_scaled(int *to, const int *x, int gain, int n), tg_scaled_more: to[] = or += mul(x[], gain); to may be x
SCALED  macro
        movem.l d2-d4/d7,-(sp)
        move.l  20(sp),a1
        move.l  24(sp),a0
        move.l  28(sp),d2
        move.l  32(sp),d4
        moveq   #15,d7
        ifeq    RMUTANT-3
        addq.l  #1,d2
        endc
        moveq   #3,d3
        and.l   d4,d3
        beq.s   .f\@
.s\@    SC1     \1
        subq.l  #1,d3
        bne.s   .s\@
.f\@    lsr.l   #2,d4
        beq     .o\@
.n\@    SC1     \1
        SC1     \1
        SC1     \1
        SC1     \1
        subq.l  #1,d4
        bne     .n\@
.o\@    movem.l (sp)+,d2-d4/d7
        rts
        endm

tg_scaled:
        SCALED  0
tg_scaled_more:
        SCALED  1

; ---- void tg_unpack(const ur_u8 *high, const ur_u8 *low, short *to, int n): one side of unpack() of ../core/ur_kit.c ----
; to = high * 64 + low, four samples a turn. a0 high, a1 low, a2 to, d0 and d2 two samples, d1 and d3 their low bytes, d4 turns.
; Two samples stand side by side so that their steps pair. Same bytes: tools/up-rough-ting-amiga.py --check.
UNPACK2 macro
        move.b  (a0)+,d0
        move.b  (a0)+,d2
        ext.w   d0
        move.b  (a1)+,d1
        lsl.w   #6,d0
        move.b  (a1)+,d3
        ext.w   d2
        add.w   d1,d0
        lsl.w   #6,d2
        move.w  d0,(a2)+
        add.w   d3,d2
        move.w  d2,(a2)+
        endm

tg_unpack:
        movem.l d2-d5/a2,-(sp)
        movem.l 24(sp),a0-a2
        move.l  36(sp),d5
        moveq   #0,d1
        moveq   #0,d3
        move.l  d5,d4
        asr.l   #2,d4
        ble.s   .rest
.next   UNPACK2
        UNPACK2
        subq.l  #1,d4
        bne.s   .next
.rest   and.l   #3,d5
        beq.s   .out
.one    move.b  (a0)+,d0
        ext.w   d0
        lsl.w   #6,d0
        move.b  (a1)+,d1
        add.w   d1,d0
        move.w  d0,(a2)+
        subq.l  #1,d5
        bne.s   .one
.out    movem.l (sp)+,d2-d5/a2
        rts

; ---- void tg_add(ur_u8 *high, ur_u8 *low, const short *effect, int n, loud): add() of ../core/ur_kit.c at full level ----
; The effect onto one side of the 14 bit output. a2 high, a3 low, a4 effect, d3 n, d4 wet, d5 2 * KNEE, d6 the low byte.
; A loud sum goes to loud(high, low, wet), the C of add_loud, which has a divide; a5. Same bytes: tools/up-rough-ting-amiga.py --check.
KNEE    equ     5792

tg_add:
        movem.l d3-d6/a2-a5,-(sp)
        movem.l 36(sp),a2-a4
        move.l  52(sp),a5
        move.l  48(sp),d3
        ble.s   .out
        move.l  #2*KNEE,d5
        moveq   #0,d6
.next   move.w  (a4)+,d4
        ext.l   d4
        move.b  (a2),d0
        extb.l  d0
        lsl.l   #6,d0
        move.b  (a3),d6
        add.l   d6,d0
        add.l   d4,d0                   ; the sum
        move.l  d0,d1
        add.l   #KNEE,d1
        cmp.l   d5,d1
        bhi.s   .loud
        moveq   #63,d1
        and.l   d0,d1
        asr.l   #6,d0
        move.b  d0,(a2)+
        move.b  d1,(a3)+
        subq.l  #1,d3
        bne.s   .next
.out    movem.l (sp)+,d3-d6/a2-a5
        rts
.loud   move.l  d4,-(sp)
        move.l  a3,-(sp)
        move.l  a2,-(sp)
        jsr     (a5)
        lea     12(sp),sp
        addq.l  #1,a2
        addq.l  #1,a3
        subq.l  #1,d3
        bne.s   .next
        bra.s   .out

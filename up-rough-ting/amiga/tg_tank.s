; tg_tank.s - one sample of the tank of the Reverb, tank() of ../core/ur_voice.c, by hand for the 68060: the 24 stages of the
; spring, the four all-passes, the four lines and the two sums that go up to the rate of the sound. Gives the same bits as the
; C (tools/up-rough-ting-fx-check.py --tank); ur_voice.c calls it with UR_FX_ASM. No 64 bit multiply and no divide.
; One multiply for each product (mulq) where the C has it: not the damping and the way back of the four lines, and not
; the tone filters (mul, two multiplies): with one the tail does not end.

        section .text

        xdef    tg_tank
        xdef    tg_tank_tone
        xdef    tg_tank_rate

; places from `count` on in ur_voice_row; ur_voice.c refuses to compile when they move
T_ALIKE equ     4
T_SPRING equ    8                       ; 25
T_DAMP  equ     108
T_BACK  equ     124
T_CLEAR equ     140
T_DIFF  equ     156                     ; 4 lines: start, end, place
T_LINE  equ     204
T_UP    equ     252                     ; 2 x 24 words
T_NEWEST equ    348
T_AHEAD equ     352                     ; 2 sides of the first sample, 2 of the second
L_START equ     0
L_END   equ     4
L_AT    equ     8

ROOM    equ     $8000000
        ifd     MUTANT                  ; 1: a number of the tank; 2, 3: of the low pass up, down
MUTATE  equ     MUTANT
        else
MUTATE  equ     0
        endc
        ifeq    MUTATE-1
SPREAD  equ     1086
        else
SPREAD  equ     17367>>4                ; the numbers of mulq() have 4 bits less
        endc
SMEAR   equ     19661>>4
DEEP    equ     8

; \1 = mulq(\1, c) of ur_voice.c, one product: \2 = c >> 4, a data register. d7 = 9, a5 = 256
MULQ    macro
        add.l   a5,\1
        asr.l   d7,\1
        muls.l  \2,\1
        asr.l   #2,\1
        endm
; the same with c in memory; \3: a spare data register
MULQM   macro
        move.l  \2,\3
        asr.l   #4,\3
        MULQ    \1,\3
        endm

; mul() of ur_voice.c, \1 = \1 * \2 / 32768 to the nearest, for the products that stay exact (the tone filters, two in
; the loop of the tank). \2: data register or memory; \3: a spare data register; d6 = 15
MUL     macro
        move.l  \1,\3
        asr.l   d6,\1
        and.l   #32767,\3
        muls.l  \2,\1
        muls.l  \2,\3
        add.l   #16384,\3
        asr.l   d6,\3
        add.l   \3,\1
        endm
; two of them that do not need each other, side by side: 14 cycles for 18 on the 68060 (counted), the same bits.
; \1 value, \2 data register or memory, \3 a spare data register, and \4 \5 \6 the same; d6 = 15
MUL2    macro
        move.l  \1,\3
        move.l  \4,\6
        asr.l   d6,\1
        and.l   #32767,\3
        asr.l   d6,\4
        and.l   #32767,\6
        muls.l  \2,\1
        muls.l  \2,\3
        muls.l  \5,\4
        muls.l  \5,\6
        add.l   #16384,\3
        add.l   #16384,\6
        asr.l   d6,\3
        asr.l   d6,\6
        add.l   \3,\1
        add.l   \6,\4
        endm

; \1 held to \3 .. \2
CLAMP   macro
        cmp.l   #\2,\1
        ble.s   .h\@
        move.l  #\2,\1
.h\@    cmp.l   #\3,\1
        bge.s   .l\@
        move.l  #\3,\1
.l\@
        endm

; small() of ur_voice.c
SMALL   macro
        CLAMP   \1,$2000000-1024,-$2000000
        add.l   #512,\1
        asr.l   #8,\1
        asr.l   #2,\1
        endm

; an all-pass, first half: d0 = what goes in, d2 = what its line gives times SMEAR, \2 = place in the line \1.
; The second half is d0 = what the line gave - d0 * SMEAR
PASS    macro
        add.l   d2,d0
        CLAMP   d0,ROOM,-ROOM
        move.l  d0,(\2)+
        cmp.l   \1+L_END(a4),\2
        bne.s   .k\@
        move.l  \1+L_START(a4),\2
.k\@    move.l  \2,\1+L_AT(a4)
        endm

; two of the four lines side by side: what each gives, damped, times its way back, into \3 and \4 and the sum d3
LINES   macro
        move.l  T_LINE+\1*12+L_AT(a4),a0
        move.l  (a0),d1
        move.l  T_LINE+\2*12+L_AT(a4),a0
        move.l  (a0),d2
        sub.l   T_DAMP+\1*4(a4),d1
        sub.l   T_DAMP+\2*4(a4),d2
        MUL2    d1,T_CLEAR+\1*4(a4),d4,d2,T_CLEAR+\2*4(a4),d5
        add.l   T_DAMP+\1*4(a4),d1
        add.l   T_DAMP+\2*4(a4),d2
        move.l  d1,T_DAMP+\1*4(a4)
        move.l  d2,T_DAMP+\2*4(a4)
        MUL2    d1,T_BACK+\1*4(a4),d4,d2,T_BACK+\2*4(a4),d5
        move.l  d1,\3
        move.l  d2,\4
        add.l   d1,d3
        add.l   d2,d3
        endm

FEED    macro
        move.l  \2,d1
        add.l   d0,d1
        CLAMP   d1,ROOM,-ROOM
        move.l  T_LINE+\1*12+L_AT(a4),a0
        move.l  d1,(a0)+
        cmp.l   T_LINE+\1*12+L_END(a4),a0
        bne.s   .k\@
        move.l  T_LINE+\1*12+L_START(a4),a0
.k\@    move.l  a0,T_LINE+\1*12+L_AT(a4)
        endm

; the two tone filters in front of the tank, filter() of ur_voice.c while a filter stands still: d0 = what goes in and what
; comes out. \1: place of the ur_filter from a2 (low, band, r1, r2); \2: place of the ur_tuning from a3, of which g.m is at
; 36, g.s 40, k.m 44, k.s 48 (0 or less), d.m 52, d.s 56 (0 or more); \3: 1 = the low pass, 0 = the high pass
TONE    macro
        move.l  \1+4(a2),d1
        MUL     d1,\2+44(a3),d4
        move.l  \2+48(a3),d2
        neg.l   d2
        asl.l   d2,d1
        sub.l   d1,d0
        sub.l   \1(a2),d0
        MUL     d0,\2+52(a3),d4
        move.l  \2+56(a3),d2
        beq.s   .even\@
        moveq   #1,d3
        subq.l  #1,d2
        asl.l   d2,d3
        add.l   d3,d0
        addq.l  #1,d2
        asr.l   d2,d0
.even\@ move.l  d0,d1                   ; d0 = the highs
        MUL     d1,\2+36(a3),d4
        move.l  \2+40(a3),d2
        bgt.s   .down\@
        neg.l   d2
        asl.l   d2,d1
        bra.s   .one\@
.down\@ add.l   \1+8(a2),d1             ; what is rounded away comes back with the next sample
        moveq   #1,d3
        asl.l   d2,d3
        subq.l  #1,d3
        and.l   d1,d3
        move.l  d3,\1+8(a2)
        asr.l   d2,d1
.one\@  move.l  \1+4(a2),d3
        add.l   d1,d3
        move.l  d3,d5
        add.l   d1,d5
        CLAMP   d3,ROOM,-ROOM
        CLAMP   d5,ROOM,-ROOM
        move.l  d5,\1+4(a2)
        MUL     d3,\2+36(a3),d4
        move.l  \2+40(a3),d2
        bgt.s   .low\@
        neg.l   d2
        asl.l   d2,d3
        bra.s   .two\@
.low\@  add.l   \1+12(a2),d3
        moveq   #1,d1
        asl.l   d2,d1
        subq.l  #1,d1
        and.l   d3,d1
        move.l  d1,\1+12(a2)
        asr.l   d2,d3
.two\@  move.l  \1(a2),d1
        ifne    \3
        move.l  d1,d0
        add.l   d3,d0
        endc
        add.l   d3,d1
        add.l   d3,d1
        CLAMP   d1,ROOM,-ROOM
        move.l  d1,\1(a2)
        CLAMP   d0,ROOM,-ROOM
        endm

; one side of the way up from the tank, for two samples of the sound to one of the tank: \1 = where its 12 newest lie
; from a0, \2 = its place in `ahead`, d7 = 12 numbers: sum and difference of the taps that mirror each other, then at 56
; and 60 the one that does not. The two samples are half of (sum + difference) and half of (sum - difference) of the
; products: 12 multiplies for 24.
UP      macro
        lea     \1(a0),a1
        lea     \1+24(a0),a2
        move.l  d7,a3
        move.w  (a1)+,a5
        move.w  -(a2),a6
        move.l  a5,d2
        move.l  a5,d3
        add.l   a6,d2
        sub.l   a6,d3
        muls.l  (a3)+,d2
        muls.l  (a3)+,d3
        rept    5
        move.w  (a1)+,a5
        move.w  -(a2),a6
        move.l  a5,d0
        move.l  a5,d1
        add.l   a6,d0
        sub.l   a6,d1
        muls.l  (a3)+,d0
        muls.l  (a3)+,d1
        add.l   d0,d2
        add.l   d1,d3
        endr
        move.l  d2,d0
        add.l   d3,d0
        sub.l   d3,d2
        asr.l   #6,d0                   ; half, and the 5 of the C
        asr.l   #1,d2
        move.l  8(a3),d1                ; the tap that does not mirror: its sample times the difference
        move.w  (a1,d1.l),d1
        muls.w  14(a3),d1
        add.l   d1,d2
        ifeq    MUTATE-2
        asr.l   #4,d2
        else
        asr.l   #5,d2
        endc
        CLAMP   d0,$1000000,-$1000000
        CLAMP   d2,$1000000,-$1000000
        add.l   d0,d0                   ; times `down`
        add.l   d2,d2
        move.l  d0,\2(a4)
        move.l  d2,\2+8(a4)
        endm

; ---- void tg_tank_rate(int *t, const short *z, int spring, int move, ur_filter *f, const ur_tuning *low, const int *fold) ----
; A whole sample of the tank when the sound has twice its rate: the low pass down over z[0..23] (two samples that mirror
; share a tap: fold[0..11]; fold[24], fold[25]: the pair that does not mirror), the rumble by its shift on f[0], then all of tg_tank_tone, then the low pass up into `ahead`
; (fold[12..23]). The other two entries are called with fold = 0 and leave the way up to the C.
tg_tank_rate:
        movem.l d2-d7/a2-a6,-(sp)       ; as below, and fold 72
        move.l  52(sp),a0
        move.l  72(sp),a3
        lea     48(a0),a1
        move.w  (a0)+,a5
        add.w   -(a1),a5                ; to an address register: all 32 bits
        move.l  a5,d0
        muls.l  (a3)+,d0
        rept    11
        move.w  (a0)+,a5
        add.w   -(a1),a5
        move.l  a5,d1
        muls.l  (a3)+,d1
        add.l   d1,d0
        endr
        move.l  48(a3),d1               ; the tap that does not mirror
        move.w  (a1,d1.l),d1
        muls.w  54(a3),d1
        add.l   d1,d0
        ifeq    MUTATE-3
        asr.l   #4,d0
        else
        asr.l   #5,d0
        endc
        move.l  64(sp),a2
        move.l  68(sp),a3
        move.l  (a2),d1                 ; the rumble: low += (x - low) >> 7, x -= low
        move.l  d0,d2
        sub.l   d1,d2
        asr.l   #7,d2
        add.l   d2,d1
        move.l  d1,(a2)
        sub.l   d1,d0
        bra.s   tone

; ---- void tg_tank_tone(int *t, int x, int spring, int move, ur_filter *f, const ur_tuning *low) ----
; the same with the two tone filters first: f[1] with `low`, f[2] with the tuning two after it; only while neither moves.
; (f[0], the rumble, is done in C before this.)
tg_tank_tone:
        movem.l d2-d7/a2-a6,-(sp)       ; as below, and f 64, low 68
        move.l  64(sp),a2
        move.l  68(sp),a3
        move.l  52(sp),d0
tone:   moveq   #9,d7
        moveq   #15,d6
        move.w  #256,a5
        TONE    16,0,1
        TONE    32,168,0
        move.l  d0,52(sp)
        bra.s   tank

; ---- void tg_tank(int *t, int x, int spring, int move) ----
; t: `count` of the row; move: where the moving line is read, samples x 32768
tg_tank:
        movem.l d2-d7/a2-a6,-(sp)       ; 44 bytes: t 48, x 52, spring 56, move 60
tank:   move.l  48(sp),a4
        moveq   #9,d7
        moveq   #15,d6
        move.w  #256,a5
        move.l  #SPREAD,d5
        move.l  52(sp),d0               ; s
        lea     T_SPRING(a4),a0
        move.l  (a0),d1                 ; was
        rept    12                      ; two stages; what goes into one came out of the one before
        move.l  4(a0),d2
        move.l  d0,d3
        sub.l   d2,d3
        MULQ    d3,d5
        add.l   d1,d3
        move.l  8(a0),d1
        move.l  d0,(a0)
        move.l  d3,4(a0)
        addq.l  #8,a0
        move.l  d3,d0
        sub.l   d1,d0
        MULQ    d0,d5
        add.l   d2,d0
        endr
        move.l  d0,(a0)
        sub.l   52(sp),d0
        move.l  56(sp),d3
        move.l  #SMEAR,d5
        move.l  T_DIFF+L_AT(a4),a0      ; a3, a2: what the line of an all-pass gave
        move.l  (a0),d2
        move.l  d2,a3
        cmp.l   #32768,d3               ; all spring: s itself, for 32768 is not 1 in mulq()
        beq.s   .all
        asr.l   #4,d3
        MULQ    d0,d3
.all    MULQ    d2,d5
        add.l   52(sp),d0
        CLAMP   d0,$4000000,-$4000000
        asr.l   #3,d0
        PASS    T_DIFF,a0
        move.l  T_DIFF+12+L_AT(a4),a1
        move.l  (a1),d2
        move.l  d2,a2
        MULQ    d0,d5
        MULQ    d2,d5
        neg.l   d0
        add.l   a3,d0
        PASS    T_DIFF+12,a1
        MULQ    d0,d5
        neg.l   d0
        add.l   a2,d0
        move.l  60(sp),d2               ; the third is read between two places that a slow sine moves
        move.l  d2,d3
        asr.l   d6,d3
        and.l   #32767,d2
        asr.l   #4,d2
        move.l  T_DIFF+24+L_AT(a4),a0
        lea     (DEEP+1)*4(a0),a1
        asl.l   #2,d3
        sub.l   d3,a1
        cmp.l   T_DIFF+24+L_END(a4),a1
        blo.s   .inside
        sub.l   T_DIFF+24+L_END(a4),a1
        add.l   T_DIFF+24+L_START(a4),a1
.inside move.l  a1,a2
        cmp.l   T_DIFF+24+L_START(a4),a1
        bne.s   .before
        move.l  T_DIFF+24+L_END(a4),a2
.before move.l  -4(a2),d1
        move.l  (a1),d3
        sub.l   d3,d1
        MULQ    d1,d2
        add.l   d3,d1
        move.l  d1,a3
        move.l  d1,d2
        MULQ    d2,d5
        PASS    T_DIFF+24,a0
        move.l  T_DIFF+36+L_AT(a4),a1
        move.l  (a1),d2
        move.l  d2,a2
        MULQ    d0,d5
        MULQ    d2,d5
        neg.l   d0
        add.l   a3,d0
        PASS    T_DIFF+36,a1
        MULQ    d0,d5
        neg.l   d0
        add.l   a2,d0
        CLAMP   d0,ROOM,-ROOM
        moveq   #0,d3
        LINES   0,1,a1,a2
        LINES   2,3,a3,a6
        tst.l   d3                      ; half of it, towards zero
        bpl.s   .half
        addq.l  #1,d3
.half   asr.l   #1,d3
        sub.l   d3,d0
        FEED    0,a1
        FEED    1,a2
        FEED    2,a3
        FEED    3,a6
        move.l  T_NEWEST(a4),d1
        subq.l  #1,d1
        bpl.s   .ring
        moveq   #11,d1
.ring   move.l  d1,T_NEWEST(a4)
        lea     T_UP(a4,d1.l*2),a0      ; a ring kept twice in a row
        move.l  a1,d2
        add.l   a3,d2
        move.l  d2,d3
        SMALL   d3
        move.w  d3,(a0)
        move.w  d3,24(a0)
        MULQM   d2,T_ALIKE(a4),d4
        add.l   a2,d2
        sub.l   a6,d2
        SMALL   d2
        move.w  d2,48(a0)
        move.w  d2,72(a0)
        move.l  72(sp),d7               ; the way up, for tg_tank_rate only
        beq     .out
        add.l   #48,d7
        UP      0,T_AHEAD
        UP      48,T_AHEAD+4
.out    movem.l (sp)+,d2-d7/a2-a6
        rts

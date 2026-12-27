; tk_kernels.s - four trial kernels of one filter stage of Up Rough Ting, for the 68060. Plan lane L1:
; thoughts/shared/plans/2026-12-27-68060-softsynth-assembly.md. Page: TingKernels.md. Built and checked by tk_build.py.
;
; The stage is one sample of filter_run() in ../../core/ur_voice.c, the general path: low output, no limiter, no shortcut
; ("up" and "even" are 0), so four mul() and two remainders a sample.
;   tk_int  integer exact: the code of today, mul() as the 7 instructions of ur_voice.c
;   tk_fpu  FPU exact: every mul() is fmul, add 0.5, round down. The same bits as tk_int.
;   tk_dbl  FPU double: the same filter with its state in FPU registers, no rounding step. Samples are doubles.
;   tk_w16  16 bit, Hybrid style: one muls.w a product, samples and coefficients 16 bit. Samples are words.
; All: a0 = samples, in place; a1 = state (S_ below); d0 = count, 1 or more. d2-d7/a2-a6 are kept. No address is absolute.
; tk_fpu and tk_dbl may only be called when an FPU is proven.

S_LOW   equ     0                       ; the state of tk_int, tk_fpu (and tk_w16, as words in longs)
S_BAND  equ     4
S_R1    equ     8                       ; what the two integrators rounded away
S_R2    equ     12
S_G     equ     16                      ; ur_coef m of g, k, d: value x 32768, up to 32768
S_K     equ     20
S_D     equ     24
S_GS    equ     28                      ; g.s, 1 or more: a shift right
S_KS    equ     32                      ; -k.s, 0 or more: a shift left
S_DS    equ     36                      ; d.s, 1 or more: a shift right
S_DLOW  equ     40                      ; tk_dbl: doubles
S_DBAND equ     48
S_DG    equ     56
S_DK    equ     64
S_DD    equ     72
S_G16   equ     80                      ; tk_w16: g and d x 32768, k x 16384
S_K16   equ     82
S_D16   equ     84
S_SIZE  equ     88

        ifnd    TK_MAIN                 ; alone, for the check: entries 4 bytes apart
        jmp     tk_int(pc)
        jmp     tk_fpu(pc)
        jmp     tk_dbl(pc)
        jmp     tk_w16(pc)
        jmp     tk_mul_int(pc)
        jmp     tk_mul_fpu(pc)
        endc

; mul() of ur_voice.c, its own 7 instructions: \1 = a and the result, \2 = a free register, \3 = c, d6 = 15
QMUL     macro
        move.l  \1,\2
        and.l   #32767,\2
        muls.l  \3,\2
        add.l   #16384,\2
        asr.l   d6,\2
        asr.l   d6,\1
        muls.l  \3,\1
        add.l   \2,\1
        endm

; The same number: \1 = a and the result, \2 = c / 32768 in an FPU register, fp7 = 0.5, rounding down.
; a x c has 49 bits at most, so the product, the half and the rounding are all exact.
QMULF    macro
        fmove.l \1,fp0
        fmul    \2,fp0
        fadd    fp7,fp0
        fmove.l fp0,\1
        endm

; d2 low, d3 band, d4 r1, d5 r2, a2 g.s, a3 mask, a4 half, a5 d.s, a6 -k.s, (sp) count
SETUP   macro
        movem.l d2-d7/a2-a6,-(sp)
        move.l  S_LOW(a1),d2
        move.l  S_BAND(a1),d3
        move.l  S_R1(a1),d4
        move.l  S_R2(a1),d5
        movea.l S_GS(a1),a2
        moveq   #1,d7
        move.l  a2,d1
        lsl.l   d1,d7
        subq.l  #1,d7
        movea.l d7,a3
        movea.l S_DS(a1),a5
        moveq   #1,d7
        move.l  a5,d1
        subq.l  #1,d1
        lsl.l   d1,d7
        movea.l d7,a4
        movea.l S_KS(a1),a6
        endm

FINISH  macro
        move.l  d2,S_LOW(a1)
        move.l  d3,S_BAND(a1)
        move.l  d4,S_R1(a1)
        move.l  d5,S_R2(a1)
        movem.l (sp)+,d2-d7/a2-a6
        rts
        endm

tk_int: SETUP
        moveq   #15,d6
        move.l  d0,-(sp)
.next   move.l  d3,d0                   ; h = mul(band, k.m) << -k.s
        QMUL     d0,d1,S_K(a1)
        move.l  a6,d7
        lsl.l   d7,d0
        neg.l   d0                      ; h = (mul(x - h - low, d.m) + half) >> d.s
        add.l   (a0),d0
        sub.l   d2,d0
        QMUL     d0,d1,S_D(a1)
        add.l   a4,d0
        move.l  a5,d7
        asr.l   d7,d0
        QMUL     d0,d1,S_G(a1)           ; step = mul(h, g.m) + r1; r1 = step & mask; step >>= g.s
        add.l   d4,d0
        move.l  a3,d4
        and.l   d0,d4
        move.l  a2,d7
        asr.l   d7,d0
        add.l   d0,d3                   ; b = band + step; band += 2 * step
        add.l   d3,d0
        exg     d0,d3
        QMUL     d0,d1,S_G(a1)           ; step = mul(b, g.m) + r2; r2 = step & mask; step >>= g.s
        add.l   d5,d0
        move.l  a3,d5
        and.l   d0,d5
        asr.l   d7,d0
        add.l   d0,d2                   ; low += step
        move.l  d2,(a0)+
        subq.l  #1,(sp)
        bne.w   .next
        addq.l  #4,sp
        FINISH

tk_fpu: SETUP
        fmove.l fpcr,d7
        move.l  d0,-(sp)
        move.l  d7,-(sp)
        moveq   #$20,d1                 ; round down, once
        fmove.l d1,fpcr
        fmove.s tk_scale(pc),fp7
        fmove.l S_G(a1),fp1
        fmul    fp7,fp1
        fmove.l S_K(a1),fp2
        fmul    fp7,fp2
        fmove.l S_D(a1),fp3
        fmul    fp7,fp3
        fmove.s tk_half(pc),fp7
.next   move.l  d3,d0
        QMULF    d0,fp2
        move.l  a6,d7
        lsl.l   d7,d0
        neg.l   d0
        add.l   (a0),d0
        sub.l   d2,d0
        QMULF    d0,fp3
        add.l   a4,d0
        move.l  a5,d7
        asr.l   d7,d0
        QMULF    d0,fp1
        add.l   d4,d0
        move.l  a3,d4
        and.l   d0,d4
        move.l  a2,d7
        asr.l   d7,d0
        add.l   d0,d3
        add.l   d3,d0
        exg     d0,d3
        QMULF    d0,fp1
        add.l   d5,d0
        move.l  a3,d5
        and.l   d0,d5
        asr.l   d7,d0
        add.l   d0,d2
        move.l  d2,(a0)+
        subq.l  #1,4(sp)
        bne.w   .next
        move.l  (sp)+,d7
        fmove.l d7,fpcr
        addq.l  #4,sp
        FINISH

; 4 fmul and 5 fadd or fsub a sample. Rounded to double, so memory and registers hold the same numbers.
tk_dbl: fmove.l fpcr,-(sp)
        move.l  #$80,d1
        fmove.l d1,fpcr
        fmove.d S_DG(a1),fp1
        fmove.d S_DK(a1),fp2
        fmove.d S_DD(a1),fp3
        fmove.d S_DLOW(a1),fp4
        fmove.d S_DBAND(a1),fp5
.next   fmove.x fp5,fp0                 ; h = (x - k * band - low) * d
        fmul    fp2,fp0
        fmove.d (a0),fp6
        fsub    fp0,fp6
        fsub    fp4,fp6
        fmul    fp3,fp6
        fmul    fp1,fp6                 ; step = h * g
        fadd    fp6,fp5                 ; b = band + step
        fmove.x fp5,fp0
        fmul    fp1,fp0                 ; low += b * g
        fadd    fp6,fp5                 ; band = b + step
        fadd    fp0,fp4
        fmove.d fp4,(a0)+
        subq.l  #1,d0
        bne.s   .next
        fmove.d fp4,S_DLOW(a1)
        fmove.d fp5,S_DBAND(a1)
        fmove.l (sp)+,fpcr
        rts

; x 2 and the high word is a product / 32768; x 4 for k, which goes up to 2. Nothing is rounded, nothing is limited.
tk_w16: movem.l d2-d7,-(sp)
        move.l  S_LOW(a1),d2
        move.l  S_BAND(a1),d3
        move.w  S_G16(a1),d4
        move.w  S_K16(a1),d5
        move.w  S_D16(a1),d6
        move.l  d0,d7
.next   move.w  d3,d0                   ; k * band
        muls.w  d5,d0
        lsl.l   #2,d0
        swap    d0
        move.w  (a0),d1                 ; h = (x - k * band - low) * d
        sub.w   d0,d1
        sub.w   d2,d1
        muls.w  d6,d1
        add.l   d1,d1
        swap    d1
        muls.w  d4,d1                   ; step = h * g
        add.l   d1,d1
        swap    d1
        add.w   d1,d3                   ; b = band + step
        move.w  d3,d0
        muls.w  d4,d0                   ; low += b * g
        add.l   d0,d0
        swap    d0
        add.w   d1,d3                   ; band = b + step
        add.w   d0,d2
        move.w  d2,(a0)+
        subq.l  #1,d7
        bne.s   .next
        ext.l   d2
        ext.l   d3
        move.l  d2,S_LOW(a1)
        move.l  d3,S_BAND(a1)
        movem.l (sp)+,d2-d7
        rts

; For the check against mul(): a0 = pairs a, c (longs), a1 = results, d0 = count
tk_mul_int:
        movem.l d2/d6,-(sp)
        moveq   #15,d6
        move.l  d0,d2
.next   move.l  (a0)+,d0
        QMUL     d0,d1,(a0)
        addq.l  #4,a0
        move.l  d0,(a1)+
        subq.l  #1,d2
        bne.s   .next
        movem.l (sp)+,d2/d6
        rts

tk_mul_fpu:
        fmove.l fpcr,-(sp)
        moveq   #$20,d1
        fmove.l d1,fpcr
        fmove.s tk_scale(pc),fp6
        fmove.s tk_half(pc),fp7
        move.l  d0,d1
.next   move.l  (a0)+,d0
        fmove.l (a0)+,fp1
        fmul    fp6,fp1
        QMULF    d0,fp1
        move.l  d0,(a1)+
        subq.l  #1,d1
        bne.s   .next
        fmove.l (sp)+,fpcr
        rts

tk_scale:
        dc.l    $38000000               ; 1 / 32768 as a single
tk_half:
        dc.l    $3f000000               ; 0.5

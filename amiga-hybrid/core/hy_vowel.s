; The vowel filter of the subtractive voice (best-ever plan, step 6).
; Three resonators side by side at the formants of A, E, I, O and U. For each,
; per sample, with e = (its step per sample)^2:
;       b = (b - l + input) x (1 - damping);  l = l + b x e;  output = b
; It is a band pass whose peak is input / damping. Its frequency may move at any
; sample. The second one is subtracted, or a hole would sit between two formants.
; Between two samples b - l is kept. b is at most 2^27.4 (input 8192, level 4,
; a square on the formant), and b x e before its last shift below 2^31.

; a2 voice, a5 its patch moved by SYNTH_SHIFT, a4 tab_env, a6 work memory,
; d7 LFO -> the vowel at both ends of this slice, 1 to 65535 = A to U
; keeps d3-d7/a2-a6
vowel_control:
        move.l  d3,-(sp)
        moveq   #0,d3
        move.b  ps_vowel-SYNTH_SHIFT(a5),d3
        move.w  d3,d0
        lsl.w   #8,d3
        move.b  d0,d3
        move.b  ps_vowelenv-SYNTH_SHIFT(a5),d0
        beq.s   .still
        ext.w   d0
        lea     hv_fenv(a2),a0
        muls.w  (a0),d0                 ; the level of the filter envelope
        asr.l   #6,d0
        add.l   d0,d3
.still  moveq   #0,d0
        move.b  ps_vowellfo-SYNTH_SHIFT(a5),d0
        beq.s   .nolfo
; The table has 256 steps a cycle, and a formant that moves in steps crackles:
; go on toward the next entry, except over the jump of a ramp or a square.
        moveq   #3,d1
        and.b   pb_lfoshape(a5),d1
        lsl.w   #8,d1
        move.b  hv_lfo(a2),d1
        addq.b  #1,d1
        lea     tab_lfo(pc),a0
        movea.w (a0,d1.l*2),a0
        movea.w d7,a1
        suba.l  a1,a0
        move.l  a0,d1                   ; to the next entry, $324 at most
        add.l   #$400,d1
        cmp.l   #$800,d1
        bhs.s   .jump
        move.l  hv_lfo(a2),d1
        lsl.l   #8,d1
        lsr.l   #8,d1
        lsr.l   #8,d1                   ; the way there, 65536 = all
        move.l  a0,d2
        muls.l  d1,d2
        swap    d2
        adda.w  d2,a1
.jump   move.l  a1,d1
        muls.w  d1,d0
        asr.l   #8,d0
        add.l   d0,d3
.nolfo  tst.l   d3
        bpl.s   .notlow
        moveq   #0,d3
.notlow cmp.l   #65534,d3
        ble.s   .nothigh
        move.l  #65534,d3
.nothigh
        addq.w  #1,d3
        move.w  hv_vowelto(a2),d0
        bne.s   .goeson
        move.w  d3,d0                   ; a new note, or the filter was off
        lea     hv_vowelleft(a2),a0
        rept    12
        clr.l   (a0)+
        endr
.goeson move.w  d0,hv_vowel(a2)
        move.w  d3,hv_vowelto(a2)
        move.l  (sp)+,d3
        rts

; a2 voice, a6 work memory: hs_scratch through the filter, in place.
; A vowel that moves gets new coefficients every 8 samples. Both sides of a voice
; have the same ones: the left side leaves them for the right.
; keeps a2-a3/a5-a6
hs_vowelset     equ     hs_modulation   ; free here: 4 x three e and the wet share
vowel_filter:
        movem.l a2-a3/a5,-(sp)
        moveq   #0,d0
        move.w  hs_count(a6),d0
        add.l   d0,ran_vowel(a6)
        move.w  d0,hs_voweltodo(a6)
        cmp.w   #1,hs_sidesleft(a6)
        bne.s   .left
        lea     hv_vowelright(a2),a2
        bra.w   .set
.left   move.w  d0,d3                   ; samples to set
        moveq   #0,d6
        move.b  hv_patch+ps_vowelamount(a2),d6
        move.w  d6,d2
        lsr.w   #7,d2
        add.w   d2,d6                   ; 1-256
        move.w  #256,d1
        sub.w   d6,d1
        lsl.w   #4,d1
        move.w  d1,hs_voweldry(a6)      ; 4096 = 1
        lea     tab_vowel(pc),a3
        movea.l hs_song(a6),a0
        cmp.w   #161,sh_period(a0)
        bne.s   .fast
        lea     5*8(a3),a3
.fast   moveq   #0,d4
        move.w  hv_vowel(a2),d4
        moveq   #0,d5
        move.w  hv_vowelto(a2),d5
        sub.l   d4,d5
        beq.s   .rests
        addq.l  #7,d0
        lsr.l   #3,d0
        lsl.l   #8,d5
        divs.l  d0,d5                   ; per 8 samples
.rests  lsl.l   #8,d4
        move.l  d5,hs_vowelstep(a6)
        lea     hs_vowelset(a6),a1
        moveq   #14,d7
BETWEEN macro
        move.w  \1(a4),d2
        move.w  \1+8(a4),d1
        sub.w   d2,d1
        muls.w  d0,d1
        asr.l   d7,d1
        add.w   d2,d1
        endm
.point  add.l   d5,d4
        move.l  d4,d0
        lsr.l   #8,d0
        subq.l  #1,d0
        bpl.s   .inside
        moveq   #0,d0
.inside move.l  d0,d1
        lsr.l   d7,d1
        lea     (a3,d1.l*8),a4
        and.w   #$3fff,d0
        BETWEEN 0
        ext.l   d1
        move.l  d1,(a1)+
        BETWEEN 2
        ext.l   d1
        move.l  d1,(a1)+
        BETWEEN 4
        ext.l   d1
        move.l  d1,(a1)+
        BETWEEN 6
        mulu.w  d6,d1
        lsr.l   #8,d1
        move.l  d1,(a1)+                ; 1024 = 1
        tst.l   d5
        beq.s   .isset
        subq.w  #8,d3
        bhi.s   .point
.isset  lea     hv_vowelleft(a2),a2
.set    move.l  a2,-(sp)
        movem.l (a2),d3-d5/a1-a2/a5
        lea     hs_vowelset(a6),a3
        lea     hs_scratch(a6),a0

.part   move.w  hs_voweltodo(a6),d6
        tst.l   hs_vowelstep(a6)
        beq.s   .whole
        cmp.w   #8,d6
        bls.s   .whole
        moveq   #8,d6
.whole  sub.w   d6,hs_voweltodo(a6)
        lea     (a0,d6.w*2),a4
        tst.w   hs_voweldry(a6)
        beq.w   .wet

; Two instructions a line = one cycle of the 68060 (User's Manual, 10.1), a muls
; two: 29 cycles. Checked by tests/pairs.py; keep the order.
; cost table: vowel
.vowel
        move.w  14(a3),d0
        sub.l   a5,d5
        muls.w  (a0),d0
        asr.l   #4,d0
        move.w  hs_voweldry(a6),d1
        muls.w  (a0)+,d1
        add.l   d0,d3
        add.l   d0,d4
        add.l   d0,d4
        add.l   d0,d5
        move.l  d3,d2
        asr.l   #6,d2
        sub.l   d2,d3
        asr.l   #3,d2
        move.l  d4,d6
        asr.l   #5,d6
        sub.l   d6,d4
        asr.l   #5,d6
        add.l   d3,d1
        move.l  d5,d7
        muls.l  (a3),d2
        asr.l   #5,d7
        sub.l   d4,d1
        sub.l   d7,d5
        asr.l   #5,d7
        muls.l  4(a3),d6
        asr.l   #8,d2
        add.l   d5,d1
        asr.l   #4,d6
        adda.l  d2,a1
        muls.l  8(a3),d7
        sub.l   a1,d3
        adda.l  d6,a2
        asr.l   #4,d7
        asl.l   #4,d1
        bvs.s   .clip
.clipped
        adda.l  d7,a5
        swap    d1
        move.w  d1,-2(a0)
        sub.l   a2,d4
        cmpa.l  a4,a0
        bne.s   .vowel
        bra.w   .ranpart

; the shift took the sign with it: add up again, then 32767 or -32768
.clip   move.w  -2(a0),d1
        muls.w  hs_voweldry(a6),d1
        add.l   d3,d1
        add.l   a1,d1
        sub.l   d4,d1
        add.l   d5,d1
        add.l   d1,d1
        subx.l  d1,d1
        eor.l   #$7fffffff,d1
        bra.w   .clipped

; The same with nothing of the dry sound, amount 255
.wet
        move.w  14(a3),d0
        sub.l   a5,d5
        muls.w  (a0)+,d0
        asr.l   #4,d0                   ; 64 = 1, for a damping of 1/64
        add.l   d0,d3
        add.l   d0,d4
        add.l   d0,d4
        add.l   d0,d5                   ; the third is half as loud
        move.l  d3,d2
        asr.l   #6,d2                   ; first formant, damping 1/64
        sub.l   d2,d3
        asr.l   #3,d2
        move.l  d4,d6
        asr.l   #5,d6                   ; second, 1/32
        sub.l   d6,d4
        asr.l   #5,d6
        move.l  d3,d1
        move.l  d5,d7
        muls.l  (a3),d2
        asr.l   #5,d7                   ; third, 1/32
        sub.l   d4,d1
        sub.l   d7,d5
        asr.l   #5,d7
        muls.l  4(a3),d6
        asr.l   #8,d2
        add.l   d5,d1
        asr.l   #4,d6
        adda.l  d2,a1
        muls.l  8(a3),d7
        sub.l   a1,d3
        adda.l  d6,a2
        asr.l   #4,d7
        asl.l   #4,d1                   ; the sample in the high word
        bvs.s   .wetclip
.wetclipped
        adda.l  d7,a5
        swap    d1
        move.w  d1,-2(a0)
        sub.l   a2,d4
        cmpa.l  a4,a0
        bne.s   .wet
.ranpart
        lea     16(a3),a3
        tst.w   hs_voweltodo(a6)
        bne.w   .part
        movea.l (sp)+,a3
        movem.l d3-d5/a1-a2/a5,(a3)
        movem.l (sp)+,a2-a3/a5
        rts

; .clip without the dry sound
.wetclip
        move.l  d3,d1
        add.l   a1,d1
        sub.l   d4,d1
        add.l   d5,d1
        add.l   d1,d1
        subx.l  d1,d1
        eor.l   #$7fffffff,d1
        bra.w   .wetclipped

        include "hy_vowel_tab.i"

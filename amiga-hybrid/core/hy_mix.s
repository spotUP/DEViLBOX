; The mix that breathes (plan 2026-12-24-amiga-softsynth-best-ever, step 9):
; ducking, stereo width, bus compressor, reverb motion and reverb pre-delay.
; hy_core.s includes this file and calls it at the points marked "step 9". With
; every byte below at 0 the sound is what it is without this file.

; bytes of the effect block
ef_motion       equ     11              ; how far the reverb's delays move
ef_ducksource   equ     18              ; track from 1, 0 = no ducking
ef_duckrelease  equ     19              ; a time byte, see tab_env
ef_threshold    equ     20              ; 6.02 / 32 dB below full scale each
ef_ratio        equ     21              ; 256 / (256 - x), 0 = no compressor
ef_attack       equ     22              ; 1 + x x x / 512 slices
ef_release      equ     23              ; 1 + x x x / 32 slices
ef_makeup       equ     24              ; 6.02 / 64 dB each
ef_width        equ     25              ; signed: -128 mono, 127 sides doubled
ef_predelay     equ     26              ; 16 samples each
ef_duckamount   equ     27              ; how far the ducker pulls down, 0 = off
ef_duckout      equ     28              ; word, bit 0 = track 1: does not duck

DUCK_STEP       equ     ENV_FULL/8      ; down in 8 slices, 9 ms at 28604 Hz
GAIN_UNITY      equ     1<<27           ; of the compressor
FULL_LOG        equ     26<<16          ; log2 of full scale on the bus
MOTION_RATE     equ     105105          ; 0.7 Hz at 28604 Hz, per sample
MOTION_GUARD    equ     18              ; words: the furthest move is 15.94
MOTION_STEP     equ     2048            ; fastest move, 1/16 sample per sample
PRE_BYTES       equ     4096            ; pre-delay line, a power of two

; ----------------------------------------------------------------- ducking

; A note that starts. a0 work memory, a1 its voice; uses d2
mix_note:
        moveq   #0,d2
        move.b  hs_effects+ef_ducksource(a0),d2
        beq.s   .other
        subq.w  #1,d2
        mulu.w  #hv_sizeof,d2
        add.l   #hs_voices,d2
        add.l   a0,d2
        cmp.l   a1,d2
        bne.s   .other
        move.w  #1,hs_duckfalls(a0)
.other  rts

; One slice of the ducker: hs_duck from 0 to ENV_FULL and back. a6 work memory;
; uses d0/d1/a0
mix_slice:
        move.l  hs_duck(a6),d0
        tst.w   hs_duckfalls(a6)
        beq.s   .release
        add.l   #DUCK_STEP,d0           ; from where it is: no jump
        cmp.l   #ENV_FULL,d0
        bcs.s   .store
        move.l  #ENV_FULL,d0
        clr.w   hs_duckfalls(a6)
        bra.s   .store
.release
        tst.l   d0
        beq.s   .rest
        moveq   #0,d1
        move.b  hs_effects+ef_duckrelease(a6),d1
        lea     tab_env(pc),a0
        sub.l   (a0,d1.w*4),d0
        bcc.s   .store
        moveq   #0,d0
.store  move.l  d0,hs_duck(a6)
.rest   rts

; Level d0 (0-32768) of voice a2, ducked; a6 work memory; uses d1/d2. The source
; itself and the tracks of ef_duckout stay; tracks above 16 always duck.
mix_duck:
        move.l  a2,d1
        sub.l   a6,d1
        sub.l   #hs_voices,d1
        mulu.w  #65536/hv_sizeof+1,d1   ; / hv_sizeof, exact while the offset is a word
        swap    d1                      ; track from 0
        move.w  hs_effects+ef_duckout(a6),d2
        cmp.w   #16,d1
        bcc.s   .bit
        btst    d1,d2
        bne.s   .stays
.bit    addq.w  #1,d1
        cmp.b   hs_effects+ef_ducksource(a6),d1
        beq.s   .stays
        moveq   #0,d1
        move.b  hs_effects+ef_duckamount(a6),d1
        move.w  d1,d2
        lsr.w   #7,d2
        add.w   d2,d1                   ; 0-256
        move.w  hs_duck(a6),d2          ; 0-32767
        mulu.w  d2,d1
        lsr.l   #7,d1                   ; 0-65534
        not.w   d1                      ; 65535 = no ducking
        mulu.w  d1,d0
        add.l   #$8000,d0
        clr.w   d0
        swap    d0
.stays  rts

; ------------------------------------------------------ width and compressor

; A value above the peak so far (d4; d5 = twice that): \2 = value + peak. \3 is
; the value after it where that has the old peak in it already.
HIGHER  macro
.higher\1
        ifnb    \3
        sub.l   d4,\3
        endc
        sub.l   d4,\2
        bpl.s   .positive\1
        neg.l   \2
        bvc.s   .positive\1
        subq.l  #1,\2
.positive\1
        move.l  \2,d4
        move.l  \2,d5
        add.l   d5,d5
        ifnb    \3
        add.l   d4,\3
        endc
        bra.s   .seen\1
        endm

; The samples that are ready, between the effects and the output. a6 work
; memory; keeps only a6.
mix_out:
        moveq   #0,d7
        move.w  hs_ready(a6),d7
        move.b  hs_effects+ef_width(a6),d4
        beq.s   .nowidth
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .nowidth                ; no sides on four separate channels
        extb.l  d4
        lea     hs_bus(a6),a0
        move.l  d7,d6
        lsr.l   #1,d6

; side x width / 128 more on the left, less on the right.
; shortcut: wraps when left and right are 24 dB above full scale against each
; other (16 voices at full level), clamp the difference if a song gets there
; cost table: mixWidth
.mixWidth
        move.l  (a0),d0
        sub.l   4(a0),d0
        asr.l   #8,d0
        move.l  8(a0),d1
        muls.l  d4,d0
        sub.l   12(a0),d1
        asr.l   #8,d1
        add.l   d0,(a0)+
        sub.l   d0,(a0)+
        muls.l  d4,d1
        add.l   d1,(a0)+
        sub.l   d1,(a0)+
        subq.l  #1,d6                   ; pairs, a compare of a0 would not
        bne.s   .mixWidth
.nowidth
        tst.b   hs_effects+ef_ratio(a6)
        bne.s   .compress
        tst.l   hs_gain(a6)
        bne.s   .compress               ; just switched off: back to unity
        rts

; d3 bytes per bus, d6 buses - 1
.compress
        move.l  d7,d3
        lsl.l   #3,d3
        moveq   #0,d6
        btst    #FL_FOUR,hs_flags+1(a6)
        beq.s   .buses
        lsr.l   #1,d3
        moveq   #4-1,d6
.buses  movem.l d3/d6,-(sp)
        moveq   #0,d4
        moveq   #0,d5
        lea     hs_bus(a6),a0
; One compare for both signs, |x| > peak when x + peak > 2 x peak without sign.
; A value above every peak stands behind the last one: the loop then ends on a
; branch that is taken, which costs nothing.
.peakbus
        lea     (a0,d3.l),a1
        move.l  (a1),-(sp)
        move.l  #$80000000,(a1)
        addq.l  #8,a1                   ; two values are read ahead
        move.l  (a0)+,d0
        add.l   d4,d0
        move.l  (a0)+,d1
        cmp.l   d5,d0
        bhi.s   .higher1
.seen1

; cost table: mixPeak
.mixPeak
        add.l   d4,d1
        move.l  (a0)+,d0
        add.l   d4,d0
        cmp.l   d5,d1
        bhi.s   .higher2
.seen2  move.l  (a0)+,d1
        cmp.l   d5,d0
        bhi.s   .higher3
.seen3  add.l   d4,d1
        move.l  (a0)+,d0
        cmp.l   d5,d1
        bhi.s   .higher4
.seen4  add.l   d4,d0
        move.l  (a0)+,d1
        cmp.l   d5,d0
        bls.s   .mixPeak
        cmpa.l  a1,a0
        bne.s   .higher1
        move.l  (sp)+,-8(a0)
        lea     SEND_BUS-8(a0),a0
        suba.l  d3,a0
        dbf     d6,.peakbus
        bra.s   .peaked

        HIGHER  1,d0
        HIGHER  2,d1,d0
        HIGHER  3,d0
        HIGHER  4,d1

; how far the level behind the master is above the threshold, octaves x 65536
.peaked movea.l d4,a2                   ; the peak
        moveq   #0,d5                   ; reduction to go to, octaves x 2^24
        moveq   #0,d6
        move.b  hs_effects+ef_ratio(a6),d6
        beq.s   .below
        move.l  d4,d0
        lsr.l   #8,d0
        btst    #FL_FOUR,hs_flags+1(a6)
        beq.s   .master
        lsl.l   #8,d0                   ; four channels have no master
        bra.s   .level
.master mulu.l  hs_master(a6),d0
.level  tst.l   d0
        beq.s   .below
        bsr.w   log2
        moveq   #0,d1
        move.b  hs_effects+ef_threshold(a6),d1
        lsl.l   #8,d1
        lsl.l   #3,d1
        add.l   d1,d0
        sub.l   #FULL_LOG,d0
        ble.s   .below
        move.l  d6,d1
        lsr.l   #7,d1
        add.l   d6,d1                   ; 0-256
        mulu.l  d1,d0
        move.l  d0,d5
.below

; the reduction goes there by a share of the way per slice, less in a shorter
; one, so the times do not depend on where the ticks are
        moveq   #0,d1
        move.w  hs_effects+ef_attack(a6),d1 ; and ef_release
        cmp.w   hs_sharesof(a6),d1
        bne.w   .newshares              ; divides only when a time has changed
.shares move.l  hs_reduction(a6),d4
        sub.l   d4,d5
        bmi.s   .less
        move.w  hs_attackshare(a6),d2
        not.w   d2
        bsr.w   .share
        add.l   d5,d4
        bra.s   .reduced
.less   neg.l   d5
        move.w  hs_releaseshare(a6),d2
        not.w   d2
        bsr.w   .share
        sub.l   d5,d4
.reduced
        moveq   #0,d0
        tst.b   d6
        bne.s   .on
        moveq   #0,d4                   ; off: no reduction and no makeup
        bra.s   .gain
.on     move.b  hs_effects+ef_makeup(a6),d0
        lsl.l   #8,d0
        lsl.l   #2,d0
.gain   move.l  d4,hs_reduction(a6)
        lsr.l   #8,d4
        sub.l   d4,d0
        bsr.w   exp2

; from the gain of the slice before (d4) to this one (d0) on a line
        movem.l (sp)+,d3/d6
        move.l  hs_gain(a6),d4
        move.l  #GAIN_UNITY,d1
        eor.l   d1,d4
        move.l  d0,d2
        eor.l   d1,d2
        move.l  d2,hs_gain(a6)          ; 0 = unity, as hy_init leaves it
        cmp.l   d1,d0
        bne.s   .apply
        cmp.l   d1,d4
        bne.s   .apply
        rts                             ; nothing to do: not a bit changes

; Both gains move up until the larger one has 15 bits in its high word (d1
; zeros before that), the samples down (d2) until the peak has 15 bits. The
; product then always fits and d1 becomes the shift back to the bus.
.apply  move.l  d0,d1
        cmp.l   d4,d0
        bcc.s   .larger
        move.l  d4,d1
.larger bfffo   d1{0:32},d1
        subq.l  #1,d1
        bpl.s   .up
        lsr.l   #1,d0
        lsr.l   #1,d4
        bra.s   .placed
.up     lsl.l   d1,d0
        lsl.l   d1,d4
.placed move.l  d0,d5
        sub.l   d4,d5
        cmp.w   #SLICE,d7
        bne.s   .short
        asr.l   #5,d5
        bra.s   .stepped
.short  divs.l  d7,d5
.stepped
        move.l  a2,d0
        bfffo   d0{0:32},d0
        moveq   #17,d2
        sub.l   d0,d2
        bpl.s   .down
        moveq   #0,d2
.down   add.l   #11,d1
        sub.l   d2,d1
        bpl.s   .back
        moveq   #0,d1                   ; far above full scale: stays there
.back   movea.l d1,a4
        lea     hs_bus(a6),a0
        moveq   #0,d7
        move.w  d6,d7
        beq.s   .ramp
        add.l   d5,d5                   ; mono: two samples per step
.ramp   add.l   d5,d4
        movea.l d4,a3
        subq.l  #4,sp                   ; the gain of the sample
.gainbus
        lea     (a0,d3.l),a1
        movea.l d3,a2
        move.l  a3,d4
        move.l  d4,(sp)
        add.l   d5,d4
        btst    #4,d3                   ; before d3 changes
        beq.s   .whole
        move.l  a4,d3
        bra.s   .half                   ; an odd pair, only with four channels
.whole  move.l  a4,d3

; Four times the same step of two samples; the gain of both is the high word of
; (sp). The ramp goes through memory because muls takes it from there for
; nothing, and a swap of it would cost a cycle on the 68060. Pairs stand together.
; cost table: mixGain
.mixGain
        move.l  (a0),d0
        asr.l   d2,d0
        muls.w  (sp),d0
        move.l  4(a0),d1
        asr.l   d2,d1
        muls.w  (sp),d1
        move.l  d4,(sp)
        add.l   d5,d4
        asr.l   d3,d0
        move.l  d0,(a0)+
        asr.l   d3,d1
        move.l  d1,(a0)+
        move.l  (a0),d0
        asr.l   d2,d0
        muls.w  (sp),d0
        move.l  4(a0),d1
        asr.l   d2,d1
        muls.w  (sp),d1
        move.l  d4,(sp)
        add.l   d5,d4
        asr.l   d3,d0
        move.l  d0,(a0)+
        asr.l   d3,d1
        move.l  d1,(a0)+
.half   move.l  (a0),d0
        asr.l   d2,d0
        muls.w  (sp),d0
        move.l  4(a0),d1
        asr.l   d2,d1
        muls.w  (sp),d1
        move.l  d4,(sp)
        add.l   d5,d4
        asr.l   d3,d0
        move.l  d0,(a0)+
        asr.l   d3,d1
        move.l  d1,(a0)+
        move.l  (a0),d0
        asr.l   d2,d0
        muls.w  (sp),d0
        move.l  4(a0),d1
        asr.l   d2,d1
        muls.w  (sp),d1
        move.l  d4,(sp)
        add.l   d5,d4
        asr.l   d3,d0
        move.l  d0,(a0)+
        asr.l   d3,d1
        move.l  d1,(a0)+
        cmpa.l  a1,a0
        bne.s   .mixGain
        move.l  a2,d3
        lea     SEND_BUS(a0),a0
        suba.l  d3,a0
        dbf     d7,.gainbus
        addq.l  #4,sp
        rts

; The shares of a way per slice: 65535 / slices, stored inverted, so that the
; cleared memory hy_init leaves is right for both times at 0. d1 = both bytes
.newshares
        move.w  d1,hs_sharesof(a6)
        moveq   #0,d1
        move.b  hs_effects+ef_attack(a6),d1
        mulu.w  d1,d1
        lsr.l   #5,d1
        add.w   #16,d1                  ; slices x 16
        move.l  #(1<<20)-1,d2
        divu.w  d1,d2
        not.w   d2
        move.w  d2,hs_attackshare(a6)
        moveq   #0,d1
        move.b  hs_effects+ef_release(a6),d1
        mulu.w  d1,d1
        lsr.l   #5,d1
        addq.w  #1,d1
        moveq   #0,d2
        not.w   d2
        divu.w  d1,d2
        not.w   d2
        move.w  d2,hs_releaseshare(a6)
        bra.w   .shares

; d5 x share d2 / 65536 x samples d7 / 32 -> d5; uses d1/d2
.share  and.l   #$ffff,d2
        mulu.w  d7,d2
        lsr.l   #5,d2
        move.w  d5,d1
        mulu.w  d2,d1
        clr.w   d1
        swap    d1
        swap    d5
        mulu.w  d2,d5
        add.l   d1,d5
        rts

; d0.l not 0 -> d0 = its base 2 logarithm x 65536; uses d1-d3/a1
log2:
        bfffo   d0{0:32},d1
        lsl.l   d1,d0
        moveq   #31,d2
        sub.l   d1,d2
        swap    d2
        add.l   d0,d0                   ; without its first one
        move.l  d0,d1
        moveq   #26,d3
        lsr.l   d3,d1
        lsl.l   #6,d0
        clr.w   d0
        swap    d0
        lea     tab_log2(pc),a1
        move.w  (a1,d1.l*2),d3
        move.w  2(a1,d1.l*2),d1
        sub.w   d3,d1
        mulu.w  d0,d1
        swap    d1
        add.w   d1,d3
        move.w  d3,d2
        move.l  d2,d0
        rts

; d0.l = octaves x 65536, -16 to below 4 -> d0 = 2^d0 x GAIN_UNITY; uses d1-d3/a1
exp2:
        move.l  d0,d2
        swap    d2
        addq.w  #1,d2                   ; the sum below is half of it
        moveq   #0,d1
        move.w  d0,d1
        lsr.w   #8,d1
        lsr.w   #2,d1
        and.l   #1023,d0
        lea     tab_exp2(pc),a1
        moveq   #1,d3
        swap    d3
        move.w  (a1,d1.l*2),d3
        move.w  2(a1,d1.l*2),d1
        sub.w   d3,d1
        mulu.w  d0,d1
        lsl.l   #8,d3
        lsl.l   #2,d3
        add.l   d1,d3
        move.l  d3,d0
        tst.w   d2
        bmi.s   .right
        lsl.l   d2,d0
        rts
.right  neg.w   d2
        lsr.l   d2,d0
        rts

; log2(1 + n / 64) x 65536, and one more for the line between two
tab_log2:
	dc.w	$0000,$05ba,$0b5d,$10eb,$1664,$1bc8,$2119,$2656,$2b80,$3098,$359f,$3a94,$3f78,$444c,$4910,$4dc5
	dc.w	$526a,$5700,$5b89,$6003,$646f,$68ce,$6d20,$7165,$759d,$79ca,$7dea,$81ff,$8608,$8a06,$8dfa,$91e2
	dc.w	$95c0,$9994,$9d5e,$a11e,$a4d4,$a881,$ac24,$afbe,$b350,$b6d9,$ba59,$bdd1,$c140,$c4a8,$c807,$cb5f
	dc.w	$ceaf,$d1f7,$d538,$d872,$dba5,$ded0,$e1f5,$e513,$e82a,$eb3b,$ee45,$f149,$f446,$f73e,$fa2f,$fd1a
	dc.w	$ffff

; (2^(n / 64) - 1) x 65536, the same
tab_exp2:
	dc.w	$0000,$02ca,$059b,$0874,$0b56,$0e3f,$1130,$142a,$172c,$1a36,$1d48,$2064,$2388,$26b4,$29ea,$2d28
	dc.w	$3070,$33c1,$371a,$3a7e,$3dea,$4161,$44e1,$486a,$4bfe,$4f9b,$5343,$56f4,$5ab0,$5e77,$6248,$6624
	dc.w	$6a0a,$6dfb,$71f7,$75ff,$7a11,$7e2f,$8259,$868e,$8ace,$8f1b,$9373,$97d8,$9c49,$a0c6,$a550,$a9e7
	dc.w	$ae8a,$b33a,$b7f7,$bcc2,$c19a,$c67f,$cb72,$d073,$d582,$da9e,$dfc9,$e503,$ea4b,$efa2,$f507,$fa7c
	dc.w	$ffff

; ------------------------------------------------ reverb: pre-delay, motion

; Before the combs: moves the phase of the motion and sends hs_half through the
; pre-delay. a6 work memory; keeps only a6.
mix_reverb:
        moveq   #0,d0
        move.b  hs_effects+ef_motion(a6),d0
        lea     hs_motionat(a6),a0
        or.l    (a0)+,d0                ; off, but the delays still go back
        or.l    (a0)+,d0
        or.l    (a0)+,d0
        or.l    (a0)+,d0
        move.l  d0,hs_moving(a6)
        moveq   #0,d7
        move.w  hs_ready(a6),d7
        move.l  #MOTION_RATE,d1
        mulu.l  d7,d1
        add.l   d1,hs_motion(a6)
        moveq   #0,d5
        move.b  hs_effects+ef_predelay(a6),d5
        bne.s   .delayed
        clr.w   hs_preon(a6)
        rts
.delayed
        movea.l hs_lines+8(a6),a3
        adda.l  #REVERB_LINES,a3
        tst.w   hs_preon(a6)
        bne.s   .filled
        move.w  #1,hs_preon(a6)         ; what is in it is old
        movea.l a3,a0
        move.w  #PRE_BYTES/16-1,d0
.empty  clr.l   (a0)+
        clr.l   (a0)+
        clr.l   (a0)+
        clr.l   (a0)+
        dbf     d0,.empty
.filled move.w  #PRE_BYTES-1,d6
        move.w  hs_preat(a6),d4
        lsl.w   #4,d5
        neg.w   d5
        add.w   d4,d5
        and.w   d6,d5
        lea     hs_half(a6),a0
        lea     (a0,d7.l),a4            ; half as many words

; cost table: mixPreDelay
.mixPreDelay
        move.l  (a0),d0
        move.l  (a3,d5.w),d1
        addq.w  #4,d5
        move.l  d0,(a3,d4.w)
        addq.w  #4,d4
        and.w   d6,d5
        move.l  d1,(a0)+
        and.w   d6,d4
        cmpa.l  a4,a0
        bne.s   .mixPreDelay
        move.w  d4,hs_preat(a6)
        rts

; The runs of one comb with a delay that moves: it is read up to 16 samples
; ahead of where it is written, between two samples. Registers as in "reverb" at
; .combrun: a0 hs_half, a2 hs_sum, a3 line, a5 its position, d2 damping state,
; d4/d5 gains, d6 length, d7 samples -> d2; d4, d5, a3, a5 and a6 stay.
mix_motion:
        move.l  a5,d0
        sub.l   a6,d0
        sub.l   #hs_combs+2,d0          ; 0, 4, 8, 12
        lea     hs_motionat(a6),a1
        adda.l  d0,a1
        ror.l   #4,d0                   ; the combs are a quarter round apart
        add.l   hs_motion(a6),d0
        swap    d0
        move.w  d0,d1
        bpl.s   .positive
        neg.w   d1
.positive
        neg.w   d1
        add.w   #32768,d1
        muls.w  d1,d0                   ; two parabolas, nearly a sine
        add.l   #1<<28,d0
        moveq   #13,d1
        lsr.l   d1,d0                   ; 0-65536
        moveq   #0,d1
        move.b  hs_effects+ef_motion(a6),d1
        mulu.l  d1,d0
        lsr.l   #5,d0                   ; samples x 32768

; There in whole steps, rounded to 0. What is left over stays for the slice
; after; a way too short for a step is a jump of 1/2048 of a sample at most.
        movea.l d0,a4
        move.l  (a1),d3
        and.l   #$ffff,d7
        sub.l   d3,d0
        cmp.w   #SLICE/2,d7
        bne.s   .short
        tst.l   d0
        smi     d1
        and.l   #SLICE/2-1,d1
        add.l   d1,d0
        asr.l   #4,d0
        bra.s   .stepped
.short  move.l  d0,d1
        divs.l  d7,d1
        exg     d0,d1
.stepped
        tst.l   d0
        beq.s   .rests
        move.l  #MOTION_STEP,d1         ; a byte that jumps does not click
        cmp.l   d1,d0
        bgt.s   .fast
        neg.l   d1
        cmp.l   d1,d0
        bge.s   .slow
.fast   move.l  d1,d0
.slow   move.l  d7,d1
        muls.l  d0,d1
        add.l   d3,d1
        move.l  d1,(a1)
        bra.s   .placed
.rests  move.l  a4,d3
        move.l  d3,(a1)
.placed

; near its end the line goes on with its start
        moveq   #MOTION_GUARD,d1
        add.w   d7,d1
        add.w   (a5),d1
        cmp.w   d6,d1
        bls.s   .guarded
        lea     (a3,d6.w*2),a1
        movea.l a3,a4
        moveq   #MOTION_GUARD/2-1,d1
.guard  move.l  (a4)+,(a1)+
        dbf     d1,.guard
.guarded
        movem.l d6-d7/a3/a5-a6,-(sp)
        lea     -12(sp),sp              ; step, whole samples ahead, end of the run
        move.l  d0,(sp)
        bra.s   .first

.run    movem.l 12(sp),d6-d7/a3/a5
.first  bsr.w   line_run
        move.l  d7,16(sp)
        move.l  a4,8(sp)

; The part of the run between the same two samples of the line, nearly always
; all of it: d3 ahead x 32768, d6 its fraction, 0 to 32767 in every sample.
.part   move.l  a4,d0
        sub.l   a1,d0
        lsr.l   #1,d0
        subq.l  #1,d0
        muls.l  (sp),d0
        move.l  d3,d6
        and.l   #$7fff,d6
        sub.l   d6,d3
        move.l  d3,4(sp)
        add.l   d6,d0
        cmp.l   #$7fff,d0
        bhi.s   .crosses
.within moveq   #15,d7
        lsr.l   d7,d3
        lea     (a1,d3.l*2),a3
        sub.l   a1,a4
        adda.l  a4,a4
        adda.l  a2,a4                   ; the end in hs_sum: that compare pairs
        movea.w (a3)+,a5
        movea.w (a3)+,a6
        move.l  a6,d0

; a5 and a6 the two samples, d0 = a6. Pairs stand together.
; cost table: reverbCombMotion
.reverbCombMotion
        sub.l   a5,d0
        move.w  (a0)+,d3
        muls.l  d6,d0                   ; 17 bits x 15
        add.l   (sp),d6
        add.l   #$4000,d0               ; without it the tail stops falling at -42 dB
        asr.l   d7,d0
        muls.w  d5,d2
        add.l   a5,d0
        movea.l a6,a5
        movea.w (a3)+,a6
        move.l  d0,d1
        muls.w  d4,d1
        add.l   d0,(a2)+
        add.l   d1,d2
        asr.l   d7,d2
        move.l  a6,d0
        add.w   d2,d3
        bvs.s   .reverbCombMotion_high
.reverbCombMotion_done
        move.w  d3,(a1)+
        cmpa.l  a4,a2
        bne.s   .reverbCombMotion
        move.l  4(sp),d3
        add.l   d6,d3
        movea.l 8(sp),a4
        cmpa.l  a4,a1
        bne.s   .part
        tst.w   18(sp)
        bne.w   .run
        lea     12(sp),sp
        movem.l (sp)+,d6-d7/a3/a5-a6
        rts

; how many samples until the fraction leaves 0 to 32767
.crosses
        move.l  (sp),d1
        move.l  d6,d0
        neg.l   d1
        bpl.s   .falls
        neg.l   d1
        neg.l   d0
        add.l   #$7fff,d0
.falls  divu.l  d1,d0
        lea     2(a1,d0.l*2),a4
        bra.s   .within

.reverbCombMotion_high
        SATURATE d3
        bra.s   .reverbCombMotion_done

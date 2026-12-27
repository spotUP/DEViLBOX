; tg_delay.s - the Delay of ../core/ur_voice.c reads its line and weighs the repeat, one side of a piece, by hand for the 68060.
; Gives the same bits as the C (tools/up-rough-ting-fx-check.py --tank); ur_voice.c calls it with UR_FX_ASM while the time and
; the echo stand still and nothing crosses over. The four filter loops, most of the Delay, stay in C (filter_run).

        section .text

        xdef    tg_delay_read

; ---- void tg_delay_read(const short *start, const short *at, const short *end, int *old, int *back, int gain, int n) ----
; old[] = the line from `at` on, x 1024, around the end; back[] = old[] * gain / 32768 to the nearest. n is 1 and more.
tg_delay_read:
        movem.l d2-d7/a2-a3,-(sp)       ; 32 bytes: start 36, at 40, end 44, old 48, back 52, gain 56, n 60
        move.l  40(sp),a0
        move.l  44(sp),a1
        move.l  48(sp),a2
        move.l  52(sp),a3
        move.l  56(sp),d3
        move.l  60(sp),d1
        moveq   #15,d7
        move.l  #32767,d6
        moveq   #10,d5
        ifd     MUTANT
        addq.l  #1,d3
        endc
; old[] * gain / 32768 to the nearest is (sample * 1024 * gain + 16384) >> 15 = (sample * gain + 16) >> 5, exactly, for 1024
; divides both terms. One product holds it when |sample * gain| + 16 < 2^31: the sample is a word, so |gain| <= 65535 will do
; (32768 * 65535 + 16 = 2147450896). Checked here once; a larger gain takes the loop with two products.
        move.l  d3,d0
        bpl.s   .size
        neg.l   d0
.size   cmp.l   #65535,d0
        bhi.s   .next
        moveq   #16,d2
.one    move.w  (a0)+,d0
        ext.l   d0
        move.l  d0,d4
        asl.l   d5,d4
        move.l  d4,(a2)+
        muls.l  d3,d0
        add.l   d2,d0
        asr.l   #5,d0
        move.l  d0,(a3)+
        cmp.l   a1,a0
        bne.s   .on1
        move.l  36(sp),a0
.on1    subq.l  #1,d1
        bne.s   .one
        movem.l (sp)+,d2-d7/a2-a3
        rts
.next   move.w  (a0)+,d0
        ext.l   d0
        asl.l   d5,d0
        move.l  d0,(a2)+
        move.l  d0,d4
        asr.l   d7,d0
        and.l   d6,d4
        muls.l  d3,d0
        muls.l  d3,d4
        add.l   #16384,d4
        asr.l   d7,d4
        add.l   d4,d0
        move.l  d0,(a3)+
        cmp.l   a1,a0
        bne.s   .on
        move.l  36(sp),a0
.on     subq.l  #1,d1
        bne.s   .next
        movem.l (sp)+,d2-d7/a2-a3
        rts

; tm_head.s - the timing program of Up Rough Ting: what its C cannot say. build.py puts it behind ../tg_head.s, which stays as it is.

        xdef    tm_call,tm_nothing

; (base, entry, d1, d2, d3, a1, d0) -> d0: a call of a library or resource
tm_call:
        movem.l d2-d3/a6,-(sp)
        movea.l 16(sp),a6
        movea.l 20(sp),a0
        movem.l 24(sp),d1-d3
        movea.l 36(sp),a1
        move.l  40(sp),d0
        jsr     (a6,a0.l)
        movem.l (sp)+,d2-d3/a6
tm_nothing:                             ; the interrupt of the timer we hold: it is never let through
        rts

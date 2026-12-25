; screen.i - what the two measuring disks share: a text screen of 80 columns and 16 rows (hires, one bitplane, letters
; of 8 by 16), the frame wait and the mouse button. PC relative; the chip addresses SCREEN and COPPER are the caller's.
CUSTOM          equ     $dff000
LINE            equ     81              ; bytes of a text line, with its line feed

; a0 = text lines, d0 = first row, d1 = rows
draw_text:
        movem.l d2-d4/a1-a4,-(sp)
        lea     SCREEN,a1
        mulu.w  #80*16,d0
        adda.l  d0,a1
        bra.s   .nextline
.line   moveq   #80-1,d2
.char   moveq   #0,d3
        move.b  (a0)+,d3
        cmp.b   #'a',d3
        blo.s   .upper
        sub.w   #32,d3                  ; the font has no small letters
.upper  sub.w   #32,d3
        bpl.s   .shown
        moveq   #0,d3
.shown  lea     screen_font(pc),a3
        lea     (a3,d3.w*8),a3
        movea.l a1,a4
        moveq   #8-1,d4
.dots   move.b  (a3),(a4)
        move.b  (a3)+,80(a4)
        lea     160(a4),a4
        dbf     d4,.dots
        addq.l  #1,a1
        dbf     d2,.char
        addq.l  #1,a0
        lea     80*15(a1),a1
.nextline
        dbf     d1,.line
        movem.l (sp)+,d2-d4/a1-a4
        rts

; Clears the screen and shows it. Interrupts must be off, or the system's copper list comes back.
screen_on:
        lea     SCREEN,a0
        move.w  #80*256/4-1,d0
.clear  clr.l   (a0)+
        dbf     d0,.clear
        lea     .list(pc),a0
        lea     COPPER,a1
        moveq   #(.listend-.list)/4-1,d0
.copy   move.l  (a0)+,(a1)+
        dbf     d0,.copy
        move.l  #COPPER,CUSTOM+$080
        move.w  d0,CUSTOM+$088
        bsr.s   next_frame
        move.w  #$8380,CUSTOM+$096      ; DMA: master, bitplanes, copper
        rts
.list   dc.w    $0100,$9200,$0102,0,$0104,0,$0108,0,$010a,0
        dc.w    $008e,$2c81,$0090,$2cc1,$0092,$003c,$0094,$00d4
        dc.w    $01fc,0,$0106,$0c00,$0180,$0005,$0182,$0fff
        dc.w    $00e0,SCREEN>>16,$00e2,SCREEN&$ffff
        dc.l    -2
.listend

; d0 = raster line, 0 to 312: returns at its start, or at once inside it
wait_line:
        move.l  d1,-(sp)
.wait   move.l  CUSTOM+$004,d1
        lsr.l   #8,d1
        and.w   #$01ff,d1
        cmp.w   d0,d1
        bne.s   .wait
        move.l  (sp)+,d1
        rts

; returns at line 300, once per frame
next_frame:
        move.l  d0,-(sp)
        move.w  #299,d0
        bsr.s   wait_line
        addq.w  #1,d0
        bsr.s   wait_line
        move.l  (sp)+,d0
        rts

; the left mouse button: pressed and let go
wait_click:
        move.l  d0,-(sp)
.up     btst    #6,$bfe001
        bne.s   .up
        moveq   #5-1,d0
.steady bsr.s   next_frame
        dbf     d0,.steady
.down   btst    #6,$bfe001
        beq.s   .down
        moveq   #5-1,d0
.free   bsr.s   next_frame
        dbf     d0,.free
        move.l  (sp)+,d0
        rts

        include "screen_font.i"
        even

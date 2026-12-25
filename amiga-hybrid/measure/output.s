; output.s - measuring disk 2: tones, level steps and a sweep for a recording of the line output.
; Built by tools/amiga-hybrid-measure-disks.py, which makes every sound and the table of steps (one list for the disk and
; for tools/amiga-hybrid-measure-analyse.py) and defines IMG_BASE, CHIP_BASE and STEPS.
;
; Paula plays each step from a loop in chip memory, no interrupt and no processor work, so the processor does not matter.
; A step begins at raster line 300: sound off, registers set. Its sound starts at the line the table names: a line
; is 227 clocks, so the line picks where in Paula's 64 clock volume cycle the samples change.

SCREEN          equ     CHIP_BASE
COPPER          equ     CHIP_BASE+$5000

                rsreset
s_text          rs.b    LINE+1          ; one screen line
s_frames        rs.w    1
s_line          rs.w    1
s_period        rs.w    1
s_high          rs.w    1               ; volume of channels 0 and 1
s_low           rs.w    1               ; and of 2 and 3
s_words         rs.w    1               ; length of the loop, 0 = no sound
s_filter        rs.w    1               ; 1 = the filter of the power light on
s_highdata      rs.l    1               ; offsets from the start of the image
s_lowdata       rs.l    1
s_sizeof        rs.b    0

        section image,code
        org     IMG_BASE
_start:
        lea     CUSTOM,a6
        move.w  #$7fff,d0
        move.w  d0,$09a(a6)             ; no interrupts, no DMA
        move.w  d0,$096(a6)
        move.w  d0,$09c(a6)
        move.w  #$00ff,$09e(a6)         ; no channel modulates another
        move.w  #$0020,$1dc(a6)         ; PAL
        move.w  #$8000,$02a(a6)         ; every frame has 313 lines
        bsr.w   screen_on
.again  bset    #1,$bfe001
        lea     text_ready(pc),a0
        moveq   #0,d0
        moveq   #16,d1
        bsr.w   draw_text
        move.l  #'PLAY',$400.w
        bsr.w   wait_click

        lea     text_running(pc),a0
        moveq   #0,d0
        moveq   #16,d1
        bsr.w   draw_text
        bsr.w   next_frame
        lea     steps(pc),a2
        moveq   #STEPS-1,d7
; at line 300 here, every time
.step   move.w  #$000f,$096(a6)
        moveq   #1,d0
        and.w   s_filter(a2),d0
        add.w   d0,d0
        eor.b   #2,d0                   ; 0 = light bright, filter on
        move.b  $bfe001,d1
        and.b   #$fd,d1
        or.b    d0,d1
        move.b  d1,$bfe001
        lea     $0a0(a6),a0
        movem.l s_highdata(a2),d2-d3
        add.l   #_start,d2
        add.l   #_start,d3
        move.l  d2,(a0)
        move.l  d2,$10(a0)
        move.l  d3,$20(a0)
        move.l  d3,$30(a0)
        move.w  s_high(a2),$08(a0)
        move.w  s_high(a2),$18(a0)
        move.w  s_low(a2),$28(a0)
        move.w  s_low(a2),$38(a0)
        moveq   #4-1,d1
.chan   move.w  s_words(a2),$04(a0)
        move.w  s_period(a2),$06(a0)
        lea     $10(a0),a0
        dbf     d1,.chan
        move.w  s_line(a2),d0
        bsr.w   wait_line
        move.w  #$8200,d0
        tst.w   s_words(a2)
        beq.s   .silent
        move.w  #$820f,d0
.silent move.w  d0,$096(a6)
        lea     s_text(a2),a0
        moveq   #8,d0
        moveq   #1,d1
        bsr.w   draw_text               ; under one frame on a 68020
        move.w  s_frames(a2),d6
        subq.w  #1,d6
.frame  bsr.w   next_frame
        dbf     d6,.frame
        lea     s_sizeof(a2),a2
        dbf     d7,.step
        move.w  #$000f,$096(a6)
        lea     text_done(pc),a0
        moveq   #0,d0
        moveq   #16,d1
        bsr.w   draw_text
        move.l  #'DONE',$400.w
        bsr.w   wait_click
        bra.w   .again

        include "screen.i"
text_ready:     incbin "ready.txt"
text_running:   incbin "running.txt"
text_done:      incbin "done.txt"
        even
steps:  incbin  "steps.bin"
        cnop    0,4
sounds: incbin  "sounds.bin"

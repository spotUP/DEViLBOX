; DEViLBOX Atari ST SNDH runner: the front of a TOS .prg whose tail is an untouched SNDH file.
; Calls the SNDH's own 68000 driver: init (+0, d0 = subtune), play (+8) at RATE Hz, exit (+4) on a key.
; Play is driven from the system 200 Hz Timer C (chained, TOS keeps its clock): an accumulator adds RATE
; each tick and plays on every 200 crossed, so 200/100/50/40/25 Hz are exact and other rates up to
; 200 Hz have at most one Timer C tick (5 ms) of jitter. Timers A/B/D stay free for the driver's own
; SID/digi effects, which is what the SNDH "TC" tag promises.
; Player screen: platform `st` of thoughts/shared/design/player-ui/player-screens.html (320x200 low res,
; 16 colours). sndhPrg.ts renders the static parts (logo, title, author, chip, labels, rules, song counter) and
; the scroll text as a 1bpp strip into a data block after the driver; the runner copies it past its stack before
; driver init, then per VBL draws the time, the YM volume bars (motion rules of the design) and the 1-pixel scroll.
; Position independent, no relocation. Assemble:
;   vasmm68k_mot -m68000 -Fbin -o sndhPrgStub.bin sndhPrgStub.s
; Bytes are copied into sndhPrg.ts (STUB). RATE word at 4, SUBTUNE word at 6, DATOFF long at 8, DATLEN long at 12,
; STRIP word at 16, WRAP word at 18.

start:  bra.w   main
rate:   dc.w    50
subtune: dc.w   1
datoff: dc.l    0               ; start -> screen data block (after the driver)
datlen: dc.l    0               ; screen data bytes, even
strip:  dc.w    0               ; bytes per scroll strip row
wrap:   dc.w    8               ; scroll period in pixels (message length * 8)
acc:    dc.w    0
oldtc:  dc.l    0
work:   dc.l    0               ; copy of the screen data, past the stack
scr:    dc.l    0               ; Physbase
oldrez: dc.w    0
lv:     dc.w    0,0,0           ; bar height in pixels
cap:    dc.w    0,0,0           ; peak cap height
hold:   dc.w    0,0,0           ; cap hold frames
frames: dc.w    0
secs:   dc.w    0
off:    dc.w    0               ; scroll position in pixels
; Design updBars: t = round(v * 136 / 15) for YM volume v (envelope mode counts as 15).
vt:     dc.w    0,9,18,27,36,45,54,63,73,82,91,100,109,118,127,136
oldpal: ds.w    16
busy:   dc.b    0
        even

PAL     = 0                     ; data block: palette (16 words),
DIG     = 32                    ; digit glyphs 0-9 (8 bytes each),
TOP     = 112                   ; rows 0-3 (32 lines),
BOT     = TOP+5120              ; rows 21-23 (24 lines),
STRIP   = BOT+3840              ; scroll strip (8 rows of STRIP bytes)

main:   move.l  4(sp),a0        ; basepage
        movea.l 24(a0),a1       ; p_bbase
        adda.l  28(a0),a1       ; + p_blen: end of the program
        lea     $1000(a1),sp    ; own 4 KB stack past BSS (the TOS stack sits at the TPA top), screen data above it
        lea     work(pc),a2
        move.l  sp,(a2)
        move.l  sp,d0
        add.l   datlen(pc),d0
        sub.l   a0,d0
        move.l  d0,-(sp)
        move.l  a0,-(sp)
        move.l  #$4a0000,-(sp)  ; Mshrink: give the rest of the TPA back so the driver's Malloc works
        trap    #1
        lea     12(sp),sp
        ; Copy the screen data out and clear it: drivers keep buffers past the end of their file.
        lea     start(pc),a3
        adda.l  datoff(pc),a3
        movea.l work(pc),a4
        move.l  datlen(pc),d1
        lsr.l   #1,d1
        bra.s   .cpe
.cp:    move.w  (a3),(a4)+
        clr.w   (a3)+
.cpe:   subq.l  #1,d1
        bcc.s   .cp
        pea     hide(pc)
        move.w  #9,-(sp)        ; Cconws: cursor off
        trap    #1
        addq.l  #6,sp
        dc.w    $a00a           ; line-A: hide the mouse
        move.w  #4,-(sp)        ; Getrez
        trap    #14
        addq.l  #2,sp
        lea     oldrez(pc),a0
        move.w  d0,(a0)
        move.w  #2,-(sp)        ; Physbase
        trap    #14
        addq.l  #2,sp
        lea     scr(pc),a0
        move.l  d0,(a0)
        clr.w   -(sp)           ; Setscreen(-1, -1, low res)
        moveq   #-1,d0
        move.l  d0,-(sp)
        move.l  d0,-(sp)
        move.w  #5,-(sp)
        trap    #14
        lea     12(sp),sp
        lea     oldpal(pc),a3
        moveq   #0,d3
.gp:    move.w  #-1,-(sp)       ; Setcolor(n, -1): read colour n
        move.w  d3,-(sp)
        move.w  #7,-(sp)
        trap    #14
        addq.l  #6,sp
        move.w  d0,(a3)+
        addq.w  #1,d3
        cmp.w   #16,d3
        bne.s   .gp
        move.l  work(pc),-(sp)  ; Setpalette(PAL = 0)
        move.w  #6,-(sp)
        trap    #14
        addq.l  #6,sp
        movea.l scr(pc),a0
        move.w  #8000-1,d0
.cls:   clr.l   (a0)+
        dbf     d0,.cls
        movea.l work(pc),a1
        lea     TOP(a1),a1
        movea.l scr(pc),a0
        move.w  #(5120+3840)/4-1,d0
        moveq   #0,d1
.cpy:   cmp.w   #5120/4,d1
        bne.s   .cpn
        lea     168*160-5120(a0),a0
.cpn:   move.l  (a1)+,(a0)+
        addq.w  #1,d1
        dbf     d0,.cpy
        pea     install(pc)
        move.w  #38,-(sp)       ; Supexec
        trap    #14
        addq.l  #6,sp
.loop:  move.w  #37,-(sp)       ; Vsync
        trap    #14
        addq.l  #2,sp
        pea     frame(pc)
        move.w  #38,-(sp)
        trap    #14
        addq.l  #6,sp
        move.w  #11,-(sp)       ; Cconis: a key ends the program
        trap    #1
        addq.l  #2,sp
        tst.w   d0
        beq.s   .loop
        move.w  #7,-(sp)        ; Crawcin: take the key
        trap    #1
        addq.l  #2,sp
        pea     remove(pc)
        move.w  #38,-(sp)
        trap    #14
        addq.l  #6,sp
        pea     oldpal(pc)      ; Setpalette(old), applied at the next VBL
        move.w  #6,-(sp)
        trap    #14
        addq.l  #6,sp
        move.w  oldrez(pc),-(sp)
        moveq   #-1,d0
        move.l  d0,-(sp)
        move.l  d0,-(sp)
        move.w  #5,-(sp)
        trap    #14
        lea     12(sp),sp
        move.w  #37,-(sp)       ; Vsync: the palette is read before the program memory goes
        trap    #14
        addq.l  #2,sp
        dc.w    $a009           ; line-A: show the mouse
        pea     show(pc)
        move.w  #9,-(sp)
        trap    #1
        addq.l  #6,sp
        clr.w   -(sp)           ; Pterm0
        trap    #1

install:
        movem.l d0-a6,-(sp)
        moveq   #0,d0
        move.w  subtune(pc),d0
        bsr.w   sndh            ; SNDH init
        movem.l (sp)+,d0-a6
        move.w  sr,-(sp)
        or.w    #$0700,sr
        lea     oldtc(pc),a0
        move.l  $114.w,(a0)
        lea     tc(pc),a0
        move.l  a0,$114.w
        move.w  (sp)+,sr
        rts

remove: move.w  sr,-(sp)
        or.w    #$0700,sr
        move.l  oldtc(pc),$114.w
        move.w  (sp)+,sr
        movem.l d0-a6,-(sp)
        bsr.w   sndh+4          ; SNDH exit
        movem.l (sp)+,d0-a6
        rts

; One VBL of the screen (supervisor, from Supexec): time, bars, scroll.
; shortcut: seconds count 50 (sync mode bit 1 set) or 60 VBLs, read live from $FF820A; mono (71 Hz) counts as 60 and runs fast, upgrade when a mono ST target matters.
frame:  movem.l d0-d7/a0-a6,-(sp)
        lea     frames(pc),a0
        addq.w  #1,(a0)
        moveq   #50,d0
        btst    #1,$ffff820a.w  ; sync mode: 1 = 50 Hz
        bne.s   .pal
        moveq   #60,d0
.pal:   cmp.w   (a0),d0
        bhi.s   .nosec
        clr.w   (a0)
        lea     secs(pc),a0
        addq.w  #1,(a0)
.nosec: moveq   #0,d0
        move.w  secs(pc),d0
        divu    #60,d0
        move.l  d0,d5
        and.l   #$ffff,d0
        divu    #100,d0
        swap    d0              ; minutes mod 100
        moveq   #3,d2
        bsr.w   two
        move.l  d5,d0
        swap    d0              ; seconds
        moveq   #6,d2
        bsr.w   two
        moveq   #0,d7           ; channel
.ch:    move.w  sr,d6
        or.w    #$0700,sr
        move.b  d7,d0
        addq.b  #8,d0
        move.b  d0,$ffff8800.w  ; YM volume register 8 + channel
        moveq   #0,d0
        move.b  $ffff8800.w,d0
        move.w  d6,sr
        btst    #4,d0
        beq.s   .fix
        moveq   #15,d0
.fix:   and.w   #15,d0
        add.w   d0,d0
        lea     vt(pc),a3
        move.w  (a3,d0.w),d0    ; t
        move.w  d7,d1
        add.w   d1,d1
        lea     lv(pc),a0
        move.w  (a0,d1.w),d2
        cmp.w   d2,d0
        bhi.s   .att            ; instant attack
        subq.w  #4,d2           ; linear fall, barRows >> 2 pixels
        cmp.w   d0,d2
        bge.s   .lvs
.att:   move.w  d0,d2
.lvs:   move.w  d2,(a0,d1.w)
        lea     cap(pc),a1
        lea     hold(pc),a2
        move.w  (a1,d1.w),d3
        cmp.w   d3,d2
        blt.s   .cfall
        move.w  d2,(a1,d1.w)
        move.w  #32,(a2,d1.w)
        bra.s   .draw
.cfall: tst.w   (a2,d1.w)
        beq.s   .cdrop
        subq.w  #1,(a2,d1.w)
        bra.s   .draw
.cdrop: subq.w  #1,d3
        cmp.w   d2,d3
        bge.s   .cset
        move.w  d2,d3
.cset:  move.w  d3,(a1,d1.w)
.draw:  move.w  (a1,d1.w),d5    ; cap: two lines at k = min(cap, 134) and +1
        beq.s   .nocap
        cmp.w   #134,d5
        bls.s   .bar
        move.w  #134,d5
        bra.s   .bar
.nocap: moveq   #-9,d5
.bar:   move.w  d7,d4
        lsl.w   #4,d4
        add.w   #56,d4          ; 16-pixel group 7 + 2i
        movea.l scr(pc),a4
        adda.w  d4,a4
        adda.l  #167*160,a4     ; bottom line of the bar area
        moveq   #0,d6           ; k = pixels above the bottom
.ln:    move.w  d6,d0
        sub.w   d5,d0
        cmp.w   #1,d0
        bls.s   .capl
        cmp.w   d2,d6
        bcs.s   .fill
        clr.l   (a4)
        clr.l   4(a4)
        clr.l   8(a4)
        clr.l   12(a4)
        bra.s   .nx
.fill:  moveq   #-1,d0          ; colour 3 (bar), pixel 30 colour 4 (barlo), pixel 31 background
        move.l  d0,(a4)
        clr.l   4(a4)
        move.l  #$fffcfffc,8(a4)
        move.l  #$00020000,12(a4)
        bra.s   .nx
.capl:  move.l  #$ffff0000,d0   ; colour 5 (cap), 31 pixels
        move.l  d0,(a4)
        move.l  d0,4(a4)
        move.l  #$fffe0000,d0
        move.l  d0,8(a4)
        move.l  d0,12(a4)
.nx:    lea     -160(a4),a4
        addq.w  #1,d6
        cmp.w   #136,d6
        bne.s   .ln
        addq.w  #1,d7
        cmp.w   #3,d7
        bne.w   .ch
        lea     off(pc),a0      ; scroll: one pixel per VBL
        move.w  (a0),d0
        addq.w  #1,d0
        cmp.w   wrap(pc),d0
        bcs.s   .sw
        moveq   #0,d0
.sw:    move.w  d0,(a0)
        movea.l work(pc),a1
        adda.w  #STRIP,a1
        movea.l scr(pc),a4
        adda.l  #192*160,a4
        move.w  strip(pc),d6
        moveq   #7,d7
.row:   move.w  d0,d1           ; strip bit of screen pixel 0
        moveq   #19,d5
        movea.l a4,a2
.wd:    move.w  d1,d2
        lsr.w   #3,d2
        moveq   #0,d3
        move.b  0(a1,d2.w),d3
        lsl.l   #8,d3
        move.b  1(a1,d2.w),d3
        lsl.l   #8,d3
        move.b  2(a1,d2.w),d3
        move.w  d1,d4
        and.w   #7,d4
        lsl.l   d4,d3
        lsr.l   #8,d3
        move.w  d3,(a2)         ; plane 0 = colour 1 (text)
        addq.w  #8,a2
        add.w   #16,d1
        dbf     d5,.wd
        and.w   #$00ff,(a4)     ; first and last 8 pixels stay background (mx = 1)
        and.w   #$ff00,152(a4)
        adda.w  d6,a1
        lea     160(a4),a4
        dbf     d7,.row
        movem.l (sp)+,d0-d7/a0-a6
        rts

; d0.w = 0-99 drawn as two digits at row 22, column d2 (time colour 5 = planes 0 and 2).
two:    and.l   #$ffff,d0
        divu    #10,d0
        move.w  d0,d3
        bsr.s   putdig
        addq.w  #1,d2
        swap    d0
        move.w  d0,d3
putdig: movea.l scr(pc),a1
        adda.l  #22*8*160,a1
        move.w  d2,d4
        lsr.w   #1,d4
        lsl.w   #3,d4
        adda.w  d4,a1
        move.w  d2,d4
        and.w   #1,d4
        adda.w  d4,a1
        movea.l work(pc),a2
        lea     DIG(a2),a2
        lsl.w   #3,d3
        adda.w  d3,a2
        moveq   #7,d4
.pd:    move.b  (a2),(a1)
        move.b  (a2)+,4(a1)
        lea     160(a1),a1
        dbf     d4,.pd
        rts

; Timer C: run the TOS handler first (it ends the interrupt), then play when due.
; A play that falls due while the last one still runs (a heavy digi driver can make play longer than
; one frame) is kept owed and starts on the first tick after, never dropped: a dropped play leaves the
; driver's digi pointer running a whole extra frame past its buffer (grandad2 address error).
tc:     pea     after(pc)
        move.w  sr,-(sp)
        move.l  oldtc(pc),-(sp)
        rts
after:  movem.l d0-a6,-(sp)
        lea     acc(pc),a0
        move.w  (a0),d0
        add.w   rate(pc),d0
        cmp.w   #200,d0
        bcs.s   keep
        lea     busy(pc),a1
        tas     (a1)
        bne.s   late
        sub.w   #200,d0
        move.w  d0,(a0)
        move.w  #$2500,sr       ; let the driver's own MFP timers in while it plays
        bsr.w   sndh+8          ; SNDH play
        lea     busy(pc),a0
        clr.b   (a0)
        bra.s   out
late:   move.w  #200,d0         ; owe one play at most: an overloaded driver slows, never runs away
keep:   move.w  d0,(a0)
out:    movem.l (sp)+,d0-a6
        rte

hide:   dc.b    27,"f",0
show:   dc.b    27,"e",0
        even
sndh:

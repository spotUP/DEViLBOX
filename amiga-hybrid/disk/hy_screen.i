; hy_screen.i - the screen of the boot disk: platform `amiga` of thoughts/shared/design/player-ui/player-screens.html,
; 320 by 256, three bitplanes. Metadata on top, one level meter per track, the scroller at the bottom.
;
; Nothing here is in the way of the sound: screen_frame runs in the vertical blank below the mixer's interrupt, only reads
; what the mixer has left in its voice records, and hands the mouse over as one byte (hands_on takes it before a block).
; The keys likewise: F1 to F8 mute the tracks of the bank the screen names, with Shift they solo them, F9 and F10 go to the
; bank before and the next. key_down makes a mask of it, play_block gives it to the core.
;
; In the meters' part of the picture the copper gives the third bitplane another meaning: a set bit hides. All bars stand there
; at full height, so a line of a bar that comes or goes is one or two writes to chip RAM instead of nine.
; hy_disk.s includes this file; SCREEN is SCREEN_LEN bytes of zeroed chip RAM (tools/amiga-hybrid-disk.py).
; HV_*, HS_VOICES and IN_*: offsets of hy_core.s, read out of it by the same tool.

LINE            equ     40
PLANE           equ     LINE*256
HIDE            equ     SCREEN+2*PLANE
SCROLLER        equ     SCREEN+3*PLANE  ; one plane, the ring twice side by side
SCROLL_RING     equ     48              ; letters
COPPER          equ     SCROLLER+SCROLL_RING*2*8

C_TEXT          equ     1
C_DIM           equ     2
C_BAR           equ     3
C_TIME          equ     5
C_LOGO          equ     6
C_RULE          equ     7

BARS_TOP        equ     5               ; rows of letters
BARS_HIGH       equ     176             ; lines
BARS_FOOT       equ     (BARS_TOP*8+BARS_HIGH-1)*LINE
BAR_MOST        equ     BARS_HIGH-2     ; room for the peak mark
BAR_UP          equ     32              ; lines per frame
BAR_DOWN        equ     4
PEAK_FRAMES     equ     25
BARS            equ     24              ; shortcut: later tracks have no meter, until a song needs more

                rsreset
ba_high         rs.w    1               ; lines of the bar
ba_peak         rs.w    1               ; line of its mark, 0 = none
ba_hold         rs.w    1               ; frames before the mark falls
ba_sizeof       rs.b    0

CELL_BYTES      equ     6               ; note, instrument, volume, command, two bytes for it
LINE_CLOCKS     equ     227             ; Paula's clocks in a raster line

; Up to "mc68020" for any processor: it also has to say which one is missing.
        mc68000

; Shows an empty picture. Uses d0-d1/a0-a1. Interrupts must be off.
screen_on:
        lea     SCREEN,a0
        move.w  #SCREEN_LEN/4-1,d0
.clear  clr.l   (a0)+
        dbf     d0,.clear
        lea     copper_list,a0
        lea     COPPER,a1
        moveq   #(copper_end-copper_list)/4-1,d0
.copy   move.l  (a0)+,(a1)+
        dbf     d0,.copy
        lea     $dff000,a0
        move.l  #COPPER,$080(a0)
        move.w  d0,$088(a0)
        move.w  #$8380,$096(a0)         ; DMA: master, bitplanes, copper
        rts

; a0 text up to a 0 byte, d1 column, d2 row, d3 colour -> a0 behind the 0,
; d1 the column after it
draw_text:
        move.l  d0,-(sp)
.char   moveq   #0,d0
        move.b  (a0)+,d0
        beq.s   .end
        bsr.s   draw_char
        addq.w  #1,d1
        bra.s   .char
.end    move.l  (sp)+,d0
        rts

; d0 letter, d1 column, d2 row, d3 colour
draw_char:
        movem.l d0/d2/d4/a0-a1,-(sp)
        bsr.s   glyph
        mulu.w  #LINE*8,d2
        lea     SCREEN,a1
        adda.l  d2,a1
        adda.w  d1,a1
        moveq   #8-1,d4
.line   move.b  (a0)+,d0
        btst    #0,d3
        beq.s   .not0
        move.b  d0,(a1)
.not0   btst    #1,d3
        beq.s   .not1
        move.b  d0,PLANE(a1)
.not1   btst    #2,d3
        beq.s   .not2
        move.b  d0,2*PLANE(a1)
.not2   lea     LINE(a1),a1
        dbf     d4,.line
        movem.l (sp)+,d0/d2/d4/a0-a1
        rts

; d0 letter -> a0 its eight bytes; uses d0. No small letters in the font; '`' is
; the triangle of a playing song.
glyph:  and.w   #$ff,d0
        cmp.w   #'a',d0
        blo.s   .large
        cmp.w   #'z',d0
        bhi.s   .large
        sub.w   #32,d0
.large  sub.w   #32,d0
        bpl.s   .low
        moveq   #0,d0
.low    cmp.w   #64,d0
        bls.s   .known
        moveq   #'?'-32,d0
.known  lsl.w   #3,d0
        lea     screen_font,a0
        adda.w  d0,a0
        rts

; d0 number -> eight hexadecimal digits at a1; uses d0-d2/a1
put_hex:
        moveq   #8-1,d1
.digit  rol.l   #4,d0
        moveq   #15,d2
        and.w   d0,d2
        cmp.w   #10,d2
        blo.s   .low
        addq.w  #'A'-'0'-10,d2
.low    add.b   #'0',d2
        move.b  d2,(a1)+
        dbf     d1,.digit
        rts

; a0 = lines of text, a 0 byte after each and one more: shows them, for good
fail:   move.w  #$7fff,$dff09a
        move.w  #$7fff,$dff096
        move.l  a0,-(sp)
        bsr.w   screen_on
        lea     t_logo,a0
        moveq   #1,d1
        moveq   #1,d2
        moveq   #C_LOGO,d3
        bsr.w   draw_text
        movea.l (sp)+,a0
        moveq   #10,d2
        moveq   #C_BAR,d3
.line   moveq   #1,d1
        bsr.w   draw_text
        addq.w  #2,d2
        tst.b   (a0)
        bne.s   .line
fail_end:
        bra.s   fail_end

        mc68020

; a2 song, d0 bytes -> d0 checksum (FNV-1a over longwords, the last one filled up
; with 0). adfExport.ts and tools/amiga-hybrid-disk.py do the same sum. Uses d1.
; Any one wrong longword gives another sum: every step can be undone.
checksum:
        move.l  a2,-(sp)
        move.l  d0,d1
        addq.l  #3,d1
        lsr.l   #2,d1
        move.l  #$811c9dc5,d0
.long   move.l  (a2)+,-(sp)
        eor.l   d0,(sp)
        move.l  (sp)+,d0
        mulu.l  #16777619,d0
        subq.l  #1,d1
        bne.s   .long
        movea.l (sp)+,a2
        rts

; a2 song: the picture as it stands while the song plays. Keeps a2-a5.
screen_song:
        movem.l a2-a5,-(sp)
        bsr.w   screen_on
        lea     t_logo,a0
        moveq   #1,d1
        moveq   #1,d2
        moveq   #C_LOGO,d3
        bsr.w   draw_text
        lea     song_name,a1            ; no 0 behind it
        moveq   #10,d1
        moveq   #C_TEXT,d3
        moveq   #29-1,d4
.name   move.b  (a1)+,d0
        bsr.w   draw_char
        addq.w  #1,d1
        dbf     d4,.name
        move.l  song_sum,d0
        lea     t_sum_digits,a1
        bsr.w   put_hex
        lea     t_sum,a0
        moveq   #1,d1
        moveq   #2,d2
        moveq   #C_DIM,d3
        bsr.w   draw_text
        moveq   #1,d1
        moveq   #3,d2
        moveq   #C_BAR,d3
        bsr.w   draw_text               ; t_chip
        moveq   #39-12,d1
        moveq   #C_DIM,d3
        bsr.w   draw_text               ; t_format
        move.w  sh_block(a2),d0
        mulu.w  sh_period(a2),d0
        divu.w  #LINE_CLOCKS,d0
        move.w  d0,block_lines
        lea     SCREEN+(4*8+3)*LINE+1,a0
        bsr.w   .rule
        lea     SCREEN+(29*8+3)*LINE+1,a0
        bsr.w   .rule

; the meters: as wide as the picture allows, 1 to 4 letters each
        moveq   #0,d5
        move.b  $10(a2),d5              ; tracks
        moveq   #32,d0                  ; hy_mute reaches no more
        cmp.w   d0,d5
        bhs.s   .keys
        move.w  d5,d0
.keys   move.w  d0,key_tracks
        moveq   #BARS,d0
        cmp.w   d0,d5
        bls.s   .fits
        move.w  d0,d5
.fits   moveq   #38,d6
        divu.w  d5,d6
        cmp.w   #4,d6
        bls.s   .wide
        moveq   #4,d6
.wide   ext.l   d6
        move.w  d5,d0
        mulu.w  d6,d0
        moveq   #LINE,d1
        sub.w   d0,d1
        lsr.w   #1,d1                   ; column of the first
        move.w  d5,bar_count
        move.w  d6,bar_wide
        lea     SCREEN+BARS_FOOT,a0
        adda.w  d1,a0
        move.l  a0,bar_first
        lea     bar_kinds-12(pc),a1
        move.w  d6,d0
        mulu.w  #12,d0
        movem.l (a1,d0.w),d2-d4
        move.l  d2,bar_fill
        movem.l d3-d4,bar_edge

        move.w  d6,d0                   ; numbers under them
        subq.w  #1,d0
        lsr.w   #1,d0
        add.w   d0,d1
        move.w  d1,label_at
        bsr.w   draw_tracks

        lea     HIDE+BARS_TOP*8*LINE,a1 ; nothing of them shows yet
        move.w  #BARS_HIGH*LINE/4-1,d0
        moveq   #-1,d1
.hide   move.l  d1,(a1)+
        dbf     d0,.hide
        subq.w  #1,d5
.bar    movea.l a0,a1                   ; colour 3, its last dot 1
        movem.l bar_edge,d1-d2
        move.w  #BARS_HIGH,d0
        jsr     ([bar_fill])
        lea     PLANE(a0),a1
        and.w   #$fffc,d1               ; the last dots of a bar 1 letter wide
        and.b   #$fc,d2                 ; are in d2, of one 3 wide too
        cmp.w   #3,d6
        bne.s   .edge
        moveq   #-1,d1
.edge   move.w  #BARS_HIGH,d0
        jsr     ([bar_fill])
        adda.w  d6,a0
        dbf     d5,.bar

        lea     t_clock,a0
        moveq   #1,d1
        moveq   #28,d2
        moveq   #C_TIME,d3
        bsr.w   draw_text

; the mouse starts where the first acid instrument stands
        bsr.w   acid_instruments
        lea     t_mouse,a0
        tst.w   d0
        bne.s   .acid
        lea     t_nomouse,a0
        bra.s   .text
.acid   moveq   #0,d0
        move.b  (a1),d0
        move.w  d0,mouse_to
        lsl.w   #8,d0
        move.w  d0,mouse_now
        st      mouse_works
        moveq   #29,d1
        moveq   #28,d2
        moveq   #C_TEXT,d3
        move.l  a0,-(sp)
        lea     t_cutoff,a0
        bsr.w   draw_text
        movea.l (sp)+,a0
        bsr.w   draw_cutoff
.text   move.l  a0,song_text
        move.l  a0,scroll_text
        move.l  a0,scroll_next
        move.b  $dff00b,mouse_at
        movem.l (sp)+,a2-a5
        rts

.rule   moveq   #38-1,d0
.dots   st      (a0)
        st      PLANE(a0)
        st      2*PLANE(a0)
        addq.l  #1,a0
        dbf     d0,.dots
        rts

; a2 song: calls nothing back, -> d0 = 0: no acid voice, else a1 = the cutoff
; byte of the first one. Uses d1/a0.
acid_instruments:
        movea.l a2,a0
        adda.l  $2c(a2),a0
        moveq   #0,d1
        move.b  $11(a2),d1
        bra.s   .next
.look   cmp.b   #2,(a0)
        beq.s   .found
        lea     IN_SIZE(a0),a0
.next   dbf     d1,.look
        moveq   #0,d0
        rts
.found  movea.l a2,a1
        adda.l  IN_PATCH(a0),a1
        lea     PA_CUTOFF(a1),a1
        moveq   #1,d0
        rts

        cnop    0,4
; per width: the routine, and the dots of a line, whole words first
bar_kinds:
        dc.l    fill1,0,$fe
        dc.l    fill2,$fffe,0
        dc.l    fill3,$ffff,$fe
        dc.l    fill4,$fffffffe,0

; a1 lowest line, d0.w lines, d1 and d2 the dots -> a1 above them; uses d0
fill1:  subq.w  #1,d0
        bmi.s   .end
.line   move.b  d2,(a1)
        lea     -LINE(a1),a1
        dbf     d0,.line
.end    rts
fill2:  subq.w  #1,d0
        bmi.s   .end
.line   move.w  d1,(a1)
        lea     -LINE(a1),a1
        dbf     d0,.line
.end    rts
fill3:  subq.w  #1,d0
        bmi.s   .end
.line   move.w  d1,(a1)
        move.b  d2,2(a1)
        lea     -LINE(a1),a1
        dbf     d0,.line
.end    rts
fill4:  subq.w  #1,d0
        bmi.s   .end
.line   move.l  d1,(a1)
        lea     -LINE(a1),a1
        dbf     d0,.line
.end    rts

; Level 3, below the mixer, which interrupts it.
screen_level3:
        movem.l d0-d7/a0-a6,-(sp)
        lea     $dff000,a6
        btst    #5,INTREQR+1(a6)
        beq.s   .out
        move.w  #$0020,INTREQ(a6)
        move.w  #$0020,INTREQ(a6)       ; twice, as in hy_level4
        bsr.s   screen_frame
.out    movem.l (sp)+,d0-d7/a0-a6
        rte

; One frame. a6 = CUSTOM; uses all registers.
screen_frame:
; the scroller: one dot, by the hardware
        move.w  scroll_at(pc),d0
        addq.w  #1,d0
        cmp.w   #SCROLL_RING*8,d0
        blo.s   .inring
        moveq   #0,d0
.inring move.w  d0,scroll_at
        moveq   #15,d1
        and.w   d0,d1
        eor.w   #15,d1
        move.w  d1,d2
        lsl.w   #4,d2
        or.w    d2,d1
        move.w  d1,COPPER+copper_shift-copper_list+2
        move.w  d0,d1
        lsr.w   #4,d1
        add.w   d1,d1
        add.w   #SCROLLER&$ffff,d1      ; the tool keeps it inside 64 KB
        move.w  d1,COPPER+copper_scroll-copper_list+6
        moveq   #7,d1
        and.w   d0,d1
        bne.s   .scrolled
        lsr.w   #3,d0                   ; the next letter, right of the picture
        add.w   #LINE,d0
        cmp.w   #SCROLL_RING,d0
        blo.s   .column
        sub.w   #SCROLL_RING,d0
.column lea     SCROLLER,a1
        adda.w  d0,a1
        movea.l scroll_next(pc),a0
        moveq   #0,d0
        move.b  (a0)+,d0
        bne.s   .letter
        movea.l scroll_text(pc),a0
        move.b  (a0)+,d0
.letter move.l  a0,scroll_next
        bsr.w   glyph
        moveq   #8-1,d1
.dots   move.b  (a0)+,d0
        move.b  d0,(a1)
        move.b  d0,SCROLL_RING(a1)
        lea     SCROLL_RING*2(a1),a1
        dbf     d1,.dots
.scrolled

; the mouse: right opens, left closes
        tst.b   mouse_works
        beq.s   .still
        move.b  $00b(a6),d0             ; JOY0DAT, horizontal
        move.b  d0,d1
        sub.b   mouse_at(pc),d0
        beq.s   .still
        move.b  d1,mouse_at
        ext.w   d0
        add.w   mouse_to(pc),d0
        bpl.s   .notlow
        moveq   #0,d0
.notlow cmp.w   #255,d0
        bls.s   .nothigh
        move.w  #255,d0
.nothigh
        move.w  d0,mouse_to
        st      mouse_moved
        bsr.w   draw_cutoff
.still

; the keyboard: it waits for its data line to be held low, 85 us or more. Here
; that is a whole frame, so a key takes two; the keyboard keeps the next ones.
        tst.b   key_held
        beq.s   .listen
        clr.b   key_held
        bclr    #6,$bfee01              ; CIA A: the line is an input again
        bra.s   .nokey
.listen btst    #3,$bfed01              ; a whole code has come; the read clears it
        beq.s   .nokey
        move.b  $bfec01,d0
        bset    #6,$bfee01
        st      key_held
        not.b   d0
        ror.b   #1,d0
        bsr.w   key_down
.nokey

; the clock
        subq.w  #1,clock_frames
        bne.s   .sameclock
        move.w  #50,clock_frames
        lea     t_clock_end-1(pc),a0
        lea     clock_most(pc),a1
        moveq   #5-1,d0
.digit  move.b  -(a1),d1
        beq.s   .colon
        addq.b  #1,(a0)
        cmp.b   (a0),d1
        bhs.s   .clock
        move.b  #'0',(a0)
.colon  subq.l  #1,a0
        dbf     d0,.digit
.clock  moveq   #1,d1
        moveq   #28,d2
        bsr.w   clear_clock
        lea     t_clock(pc),a0
        moveq   #C_TIME,d3
        bsr.w   draw_text
        bsr.w   draw_load
        bsr.w   draw_sum
.sameclock

; The meters. A track's level is what the mixer worked with last: envelope x
; volume of the instrument x volume column. A muted track has none.
        movea.l hl_vars+hl_work,a2
        adda.l  #HS_VOICES,a2
        lea     bars,a3
        movea.l bar_first(pc),a4
        movea.l bar_fill(pc),a5
        move.w  bar_count(pc),d7
        subq.w  #1,d7
.bar    moveq   #0,d6
        move.w  bar_count(pc),d0
        sub.w   d7,d0
        subq.w  #1,d0
        move.l  key_mask(pc),d1
        btst    d0,d1
        bne.s   .silent
        tst.w   HV_ON(a2)
        beq.s   .silent
        move.w  HV_AMP(a2),d6           ; 0-32767
        moveq   #0,d0
        move.b  HV_PATCH(a2),d0
        mulu.w  d0,d6
        lsr.l   #8,d6
        mulu.w  HV_VOLUME(a2),d6        ; 0-64
        lsr.l   #8,d6                   ; 0-8159
        mulu.w  #BAR_MOST*8,d6
        swap    d6                      ; 0-173
.silent movem.w (a3),d3-d5              ; height, mark, hold
        move.w  d6,d0
        sub.w   d3,d0
        moveq   #BAR_UP,d1
        cmp.w   d1,d0
        ble.s   .notup
        move.w  d1,d0
.notup  moveq   #-BAR_DOWN,d1
        cmp.w   d1,d0
        bge.s   .notdown
        move.w  d1,d0
.notdown
        add.w   d3,d0
        move.w  d0,d6                   ; d6 new height
        move.w  d4,d2                   ; d4 new mark, d2 the old one
        cmp.w   d6,d4
        bhi.s   .above
        move.w  d6,d4
        moveq   #PEAK_FRAMES,d5
        bra.s   .marked
.above  subq.w  #1,d5
        bpl.s   .marked
        moveq   #0,d5
        subq.w  #1,d4
.marked movem.w d4-d5,ba_peak(a3)
        move.w  d6,(a3)
        cmp.w   d2,d4
        bne.s   .draw
        cmp.w   d3,d6
        beq.s   .next

; the old mark goes, the bar grows or shrinks, the new mark comes
.draw   move.w  d2,d0
        beq.s   .nomark
        bsr.w   .at
        lea     -2*PLANE(a1),a0
        moveq   #-1,d1
        moveq   #-1,d2
        moveq   #2,d0
        jsr     (a5)
        movea.l a0,a1
        movem.l bar_edge(pc),d1-d2
        moveq   #2,d0
        jsr     (a5)
.nomark move.w  d3,d0
        cmp.w   d3,d6
        beq.s   .mark
        bhi.s   .grow
        move.w  d6,d0                   ; hide from the new height to the old
        bsr.s   .at
        moveq   #-1,d1
        moveq   #-1,d2
        move.w  d3,d0
        sub.w   d6,d0
        jsr     (a5)
        bra.s   .mark
.grow   bsr.s   .at
        moveq   #0,d1
        moveq   #0,d2
        move.w  d6,d0
        sub.w   d3,d0
        jsr     (a5)
.mark   move.w  d4,d0
        beq.s   .next
        bsr.s   .at
        lea     -2*PLANE(a1),a0
        moveq   #0,d1
        moveq   #0,d2
        moveq   #2,d0
        jsr     (a5)
        movea.l a0,a1
        moveq   #2,d0
        jsr     (a5)
.next   lea     HV_SIZE(a2),a2
        addq.l  #ba_sizeof,a3
        adda.w  bar_wide(pc),a4
        dbf     d7,.bar
        rts

; d0 line of the bar at a4, from its foot -> a1 its address in the hiding plane
.at     lea     2*PLANE(a4),a1
        mulu.w  #LINE,d0
        suba.l  d0,a1
        rts

; empties the digits of the clock; uses d0/a0
clear_clock:
        lea     SCREEN+28*8*LINE+3,a0
        moveq   #8-1,d0
.line   clr.l   (a0)
        clr.w   4(a0)
        clr.l   2*PLANE(a0)
        clr.w   2*PLANE+4(a0)
        lea     LINE(a0),a0
        dbf     d0,.line
        rts

; Once a second: the time the blocks of that second took, as a part of the time
; they play. One late block is a hiccup, of an emulator above all. Late blocks
; in three seconds, less the seconds without, are a processor that is too slow;
; it is no longer when they are made up for. Uses d0-d4/a0-a1.
draw_load:
        movem.l load_sum(pc),d0-d1
        movem.l load_seen(pc),d2-d3
        movem.l d0-d1,load_seen
        sub.l   d2,d0
        sub.l   d3,d1
        mulu.w  block_lines(pc),d1
        beq.s   .most                   ; not one block in a second
        mulu.l  #100,d0
        divu.l  d1,d0
        cmp.l   #999,d0
        bls.s   .fits
.most   move.l  #999,d0
.fits   move.w  d0,load_shown

        movea.l hl_vars+hl_state,a0
        move.l  4(a0),d1
        move.l  late_seen(pc),d2
        move.l  d1,late_seen
        move.w  slow_for(pc),d3
        cmp.l   d1,d2
        beq.s   .intime
        addq.w  #1,d3
        cmp.w   #5,d3
        bls.s   .counted
        moveq   #5,d3
        bra.s   .counted
.intime subq.w  #1,d3
        bpl.s   .counted
        moveq   #0,d3
.counted
        move.w  d3,slow_for
        beq.s   .fast
        subq.w  #3,d3
        bcs.s   .same
        tas     slow_shown
        bne.s   .same
        lea     t_needs(pc),a0
        move.l  a0,scroll_text
        move.l  a0,scroll_next
        bra.s   .same
.fast   clr.b   slow_shown
        move.l  song_text(pc),scroll_text
.same
        lea     t_load_end(pc),a1
        moveq   #3-1,d1
        ext.l   d0
.digit  divu.w  #10,d0
        move.l  d0,d2
        swap    d2
        add.b   #'0',d2
        move.b  d2,-(a1)
        ext.l   d0
        dbeq    d1,.digit
        bra.s   .nextblank
.blank  move.b  #' ',-(a1)
.nextblank
        subq.w  #1,d1
        bpl.s   .blank

        lea     SCREEN+28*8*LINE+10,a0
        moveq   #3-1,d1
.plane  moveq   #8-1,d0
.line   clr.l   (a0)
        clr.l   4(a0)
        clr.l   8(a0)
        clr.w   12(a0)
        lea     LINE(a0),a0
        dbf     d0,.line
        lea     PLANE-8*LINE(a0),a0
        dbf     d1,.plane

        lea     t_load(pc),a0
        moveq   #C_TEXT,d3
        tst.b   slow_shown
        beq.s   .draw
        lea     t_slow(pc),a0
        moveq   #C_LOGO,d3
.draw   moveq   #10,d1
        moveq   #28,d2
        bsr.w   draw_text
        lea     t_load_digits(pc),a0
        bra.w   draw_text

; Once a second: the sum of the output at the last 256th block (hy_disk.s keeps it), the same number the app shows at that
; block. Keys and mouse change the sound, and a block that was lost ends the sum: then the line says why there is none.
; Draws only what has changed. Uses d0-d4/a0-a1.
draw_sum:
        movem.l sum_held(pc),d0/d4
        lea     t_sum_lost(pc),a0
        tst.b   sum_lost
        bne.s   .why
        lea     t_sum_keys(pc),a0
        tst.b   sum_muted
        bne.s   .why
        lea     t_sum_mouse(pc),a0
        tst.b   mouse_moved
        bne.s   .why
        lea     t_sum_wait(pc),a0
        tst.l   d0
        beq.s   .why
        cmp.l   sum_drawn(pc),d0
        beq.s   .same
        move.l  d0,sum_drawn
        lea     t_out_block_end(pc),a1
        moveq   #6-1,d1
.digit  divul.l #10,d2:d0
        add.b   #'0',d2
        move.b  d2,-(a1)
        dbf     d1,.digit
        move.l  d4,d0
        lea     t_out_digits(pc),a1
        bsr.w   put_hex
        lea     t_out(pc),a0
        moveq   #C_TEXT,d3
        bra.s   .draw
.why    cmp.l   sum_drawn(pc),a0
        beq.s   .same
        move.l  a0,sum_drawn
        moveq   #C_DIM,d3
.draw   lea     SCREEN,a1               ; the line before it had another colour
        moveq   #8*LINE/4-1,d0
.clear  clr.l   PLANE(a1)
        clr.l   (a1)+
        dbf     d0,.clear
        moveq   #1,d1
        moveq   #0,d2
        bra.w   draw_text
.same   rts

; Once, when the mouse first moves, beside the mixer: takes the song's own
; cutoff commands out of the tracks of the acid voices. A command runs inside a
; block, after hands_on, and would have the filter to itself for that block.
; Follows the order, for a row without an instrument plays the one before it.
; Uses all but a4-a6.
mouse_owns:
        movea.l song_at,a2
        moveq   #0,d7
        move.b  $10(a2),d7
        bra.w   .nexttrack
.track  moveq   #0,d5                   ; $ff = an acid voice plays here
        movea.l $24(a2),a0
        adda.l  a2,a0
        move.w  $14(a2),d6
        bra.s   .nextorder
.order  moveq   #0,d0
        move.w  (a0)+,d0
        cmp.w   $12(a2),d0
        bhs.s   .nextorder
        movea.l $28(a2),a1
        adda.l  a2,a1
        lea     (a1,d0.l*8),a1
        movea.l (a1)+,a3
        adda.l  a2,a3
        move.w  d7,d0
        mulu.w  #CELL_BYTES,d0
        adda.l  d0,a3
        moveq   #0,d4
        move.b  $10(a2),d4
        mulu.w  #CELL_BYTES,d4          ; from row to row
        move.w  (a1),d3
        bra.s   .nextrow
.row    moveq   #0,d0
        move.b  1(a3),d0
        beq.s   .sameinstrument
        subq.w  #1,d0
        mulu.w  #IN_SIZE,d0
        add.l   $2c(a2),d0
        cmp.b   #2,(a2,d0.l)
        seq     d5
.sameinstrument
        tst.b   d5
        beq.s   .keep
        move.b  3(a3),d0
        and.b   #$fe,d0
        cmp.b   #$10,d0                 ; $10 sets a parameter, $11 slides it
        bne.s   .keep
        cmp.b   #PA_CUTOFF,4(a3)
        bne.s   .keep
        clr.b   3(a3)
        clr.w   4(a3)
.keep   adda.l  d4,a3
.nextrow
        dbf     d3,.row
.nextorder
        dbf     d6,.order
.nexttrack
        dbf     d7,.track
        rts

; mouse_to as three digits; keeps a0, uses d0-d4
draw_cutoff:
        lea     SCREEN+28*8*LINE+36,a1
        moveq   #8-1,d0
.line   clr.w   (a1)
        clr.b   2(a1)
        lea     LINE(a1),a1
        dbf     d0,.line
        moveq   #0,d4
        move.w  mouse_to,d4
        moveq   #38,d1
        moveq   #28,d2
        moveq   #C_TEXT,d3
.digit  divu.w  #10,d4
        move.l  d4,d0
        swap    d0
        add.w   #'0',d0
        bsr.w   draw_char
        ext.l   d4
        subq.w  #1,d1
        cmp.w   #35,d1
        bne.s   .digit
        rts

; d0 raw code of a key, bit 7 = let go. A muted track stays silent when it is
; soloed too, as in the app's mixer. Uses d0-d2.
key_down:
        moveq   #$7e,d1
        and.b   d0,d1
        cmp.b   #$60,d1                 ; $60 left Shift, $61 right
        bne.s   .notshift
        moveq   #1,d1
        and.b   d0,d1
        bset    d1,key_shift
        tst.b   d0
        bpl.s   .exit
        bclr    d1,key_shift
.exit   rts
.notshift
        sub.b   #$50,d0                 ; F1
        cmp.b   #10,d0
        bhs.s   .exit
        ext.w   d0
        moveq   #0,d2
        move.b  key_bank(pc),d2
        subq.w  #8,d0
        bmi.s   .track
        bne.s   .up
        subq.w  #8,d2                   ; F9
        bmi.s   .exit
        bra.s   .bank
.up     addq.w  #8,d2                   ; F10
        cmp.w   key_tracks(pc),d2
        bhs.s   .exit
.bank   move.b  d2,key_bank
        bra.s   draw_tracks
.track  addq.w  #8,d0
        add.w   d2,d0
        cmp.w   key_tracks(pc),d0
        bhs.s   .exit
        movem.l key_muted(pc),d1-d2     ; and key_soloed
        tst.b   key_shift
        bne.s   .solo
        bchg    d0,d1
        bra.s   .set
.solo   bchg    d0,d2
.set    movem.l d1-d2,key_muted
        tst.l   d2
        beq.s   .nosolo
        not.l   d2
.nosolo or.l    d1,d2
        move.l  d2,key_mask
        st      key_new                 ; after the mask: the mixer interrupts this

; The numbers under the meters, those of the bank bright and the silent ones
; red, and the name of the bank. Keeps all registers.
draw_tracks:
        movem.l d0-d7/a0-a1,-(sp)
        lea     t_labels(pc),a1
        move.w  label_at(pc),d1
        moveq   #27,d2
        move.l  key_mask(pc),d5
        moveq   #0,d6
        moveq   #0,d7
        move.b  key_bank(pc),d7
.label  moveq   #' ',d0                 ; empties the letter in all three planes
        moveq   #7,d3
        bsr.w   draw_char
        moveq   #C_DIM,d3
        move.w  d6,d0
        sub.w   d7,d0
        cmp.w   #8,d0
        bhs.s   .other
        moveq   #C_TEXT,d3
.other  btst    d6,d5
        beq.s   .sounds
        moveq   #C_LOGO,d3
.sounds move.b  (a1)+,d0
        bsr.w   draw_char
        add.w   bar_wide(pc),d1
        addq.w  #1,d6
        cmp.w   bar_count(pc),d6
        blo.s   .label

        lea     t_bank_tracks(pc),a0
        move.l  #'    ',(a0)            ; "17-24" may have stood there
        move.b  #' ',4(a0)
        move.w  d7,d0
        lsr.w   #3,d0
        add.b   #'1',d0
        move.b  d0,t_bank_number
        moveq   #1,d0
        add.w   d7,d0
        bsr.s   .number
        move.b  #'-',(a0)+
        moveq   #8,d0
        add.w   d7,d0
        cmp.w   key_tracks(pc),d0
        bls.s   .last
        move.w  key_tracks(pc),d0
.last   bsr.s   .number
        lea     t_bank(pc),a0
        moveq   #7,d1
        moveq   #3,d2
        moveq   #C_TEXT,d3
        bsr.w   draw_text
        movem.l (sp)+,d0-d7/a0-a1
        rts

; d0.l 1-99 -> its digits at a0, a0 behind them
.number divu.w  #10,d0
        beq.s   .ones
        add.b   #'0',d0
        move.b  d0,(a0)+
.ones   swap    d0
        add.b   #'0',d0
        move.b  d0,(a0)+
        rts

; Before a block, a0 work memory: once the mouse has moved it is the cutoff of
; every acid voice. Goes a quarter of the way per block, so the filter glides.
; The song in memory changes too: a note that starts inside the block loads its
; instrument from there. Until then this writes nothing and the song sounds as
; on the host. Uses d0-d2/a1-a3.
hands_on:
        tst.b   mouse_moved
        beq.s   .exit
        moveq   #0,d0
        move.b  mouse_to+1(pc),d0
        lsl.w   #8,d0
        moveq   #0,d1
        move.w  mouse_now(pc),d1
        sub.l   d1,d0
        asr.l   #2,d0
        add.l   d1,d0
        move.w  d0,mouse_now
        add.l   #128,d0
        lsr.l   #8,d0                   ; d0 cutoff

        movea.l song_at(pc),a3
        movea.l a3,a1
        adda.l  $2c(a3),a1
        moveq   #0,d1
        move.b  $11(a3),d1
        bra.s   .nextinstrument
.instrument
        cmp.b   #2,(a1)
        bne.s   .other
        movea.l a3,a2
        adda.l  IN_PATCH(a1),a2
        move.b  d0,PA_CUTOFF(a2)
.other  lea     IN_SIZE(a1),a1
.nextinstrument
        dbf     d1,.instrument

        lea     HS_VOICES(a0),a1
        moveq   #0,d1
        move.b  $10(a3),d1
        bra.s   .nextvoice
.voice  cmp.w   #KIND_ACID,HV_KIND(a1)
        bne.s   .live
        move.b  d0,HV_PATCH+PA_CUTOFF(a1)
.live   lea     HV_SIZE(a1),a1
.nextvoice
        dbf     d1,.voice
.exit   rts

        cnop    0,4
song_at:     dc.l 0
bar_first:   dc.l 0                     ; lowest line of the first bar
bar_fill:    dc.l 0
bar_edge:    dc.l 0,0                   ; the dots of a line, d1 and d2 of fill
scroll_text: dc.l 0
scroll_next: dc.l 0
song_text:   dc.l 0                     ; the scroller of a processor in time
load_seen:   dc.l 0,0                   ; load_sum a second ago
late_seen:   dc.l 0
sum_drawn:   dc.l 0                     ; the block or the text on the output line
key_muted:   dc.l 0                     ; bit n = track n
key_soloed:  dc.l 0                     ; behind key_muted, see key_down
key_mask:    dc.l 0                     ; what both leave silent, for hy_mute
key_tracks:  dc.w 0                     ; that the keys reach
label_at:    dc.w 0                     ; column of the number of track 1
load_shown:  dc.w 0                     ; percent
block_lines: dc.w 0                     ; raster lines a block plays
slow_for:    dc.w 0
scroll_at:   dc.w 0
bar_count:   dc.w 0
bar_wide:    dc.w 0
clock_frames: dc.w 50
mouse_to:    dc.w 0                     ; 0-255
mouse_now:   dc.w 0                     ; x 256, on its way there
mouse_at:    dc.b 0                     ; the counter last frame
mouse_works: dc.b 0                     ; the song has an acid voice
mouse_moved: dc.b 0
mouse_ours:  dc.b 0                     ; mouse_owns has been
slow_shown:  dc.b 0
key_held:    dc.b 0                     ; the line to the keyboard is held low
key_shift:   dc.b 0                     ; bit 0 left, bit 1 right
key_bank:    dc.b 0                     ; its first track, from 0
key_new:     dc.b 0                     ; key_mask waits for the next block
        even
bars:   ds.b    BARS*ba_sizeof

copper_list:
        dc.w    $01fc,0,$0106,$0c00,$0104,0,$0102,0,$0100,$3200
        dc.w    $008e,$2c81,$0090,$2cc1,$0092,$0038,$0094,$00d0,$0108,0,$010a,0
        dc.w    $00e0,SCREEN>>16,$00e2,SCREEN&$ffff
        dc.w    $00e4,(SCREEN+PLANE)>>16,$00e6,(SCREEN+PLANE)&$ffff
        dc.w    $00e8,(SCREEN+2*PLANE)>>16,$00ea,(SCREEN+2*PLANE)&$ffff
; as screen_pal of screen_font.i: ground, text, dim, bar, its edge, mark, logo, rule
        dc.w    $0180,$222,$0182,$eee,$0184,$999,$0186,$e91,$0188,$b51,$018a,$2ce,$018c,$e44,$018e,$333
        dc.w    $5301,$fffe             ; the line before the meters
        dc.w    $0182,$b51,$0184,$2ce,$0188,$222,$018a,$222,$018c,$222,$018e,$222
        dc.w    $ffdf,$fffe
        dc.w    $0401,$fffe             ; the line after them
        dc.w    $0182,$eee,$0184,$999,$0188,$b51,$018a,$2ce,$018c,$e44,$018e,$333
        dc.w    $1bd9,$fffe             ; the end of the line before the scroller
        dc.w    $0100,$1200
copper_shift:
        dc.w    $0102,0
        dc.w    $0092,$0030,$0108,SCROLL_RING*2-42
copper_scroll:
        dc.w    $00e0,SCROLLER>>16,$00e2,SCROLLER&$ffff
        dc.w    $008e,$2c89,$0090,$2cb9 ; an empty letter at both edges
        dc.w    $2401,$fffe,$0100,$0200 ; nothing under it
        dc.l    -2
copper_end:

t_logo: dc.b    'DEVILBOX',0
t_sum:  dc.b    'SONG DATA CHECKSUM '
t_sum_digits: dc.b '00000000 CORRECT',0
t_out:  dc.b    'OUTPUT CHECKSUM '
t_out_digits: dc.b '00000000 BLOCK 000000'
t_out_block_end: dc.b 0
t_sum_wait:  dc.b 'OUTPUT CHECKSUM COMES AT BLOCK 256    ',0
t_sum_keys:  dc.b 'OUTPUT CHECKSUM NONE: A KEY WAS USED  ',0
t_sum_mouse: dc.b 'OUTPUT CHECKSUM NONE: MOUSE WAS MOVED ',0
t_sum_lost:  dc.b 'OUTPUT CHECKSUM NONE: A BLOCK WAS LOST',0
t_chip: dc.b    'PAULA',0
t_format: dc.b  'AMIGA HYBRID',0
t_bank: dc.b    'BANK '
t_bank_number: dc.b '1 TRACKS '
t_bank_tracks: dc.b '     ',0
t_labels: dc.b  '123456789ABCDEFGHIJKLMNO'
t_clock: dc.b   '` 00:00'
t_clock_end: dc.b 0
        dc.b    '99',0,'59'             ; the highest of each digit, 0 = the colon
clock_most:
t_load: dc.b    'PROCESSOR ',0
t_slow: dc.b    'TOO SLOW: ',0
t_load_digits: dc.b '000'
t_load_end: dc.b '%',0
t_needs: dc.b   'THE PROCESSOR IS TOO SLOW: 100% IS ALL IT HAS, AND SOUND THAT COMES LATE IS HEARD AS REPEATS. '
        dc.b    'THIS SONG NEEDS A 68060 WITH FAST MEMORY. IN AN EMULATOR: SET THE PROCESSOR TO MAXIMUM SPEED '
        dc.b    'AND STOP OTHER HEAVY PROGRAMS.     ',0
t_cutoff: dc.b  'CUTOFF ',0
t_mouse: dc.b   'MOVE THE MOUSE: IT IS THE CUTOFF OF THE ACID VOICES. LEFT CLOSES THE FILTER, RIGHT OPENS IT.     '
t_nomouse: dc.b 'EVERY SOUND IS CALCULATED BY THE PROCESSOR WHILE YOU LISTEN.     '
        dc.b    'F1 TO F8 MUTE THE TRACKS OF THE BANK, WITH SHIFT THEY SOLO THEM. F9 AND F10 CHANGE THE BANK.     ',0
m_machine: dc.b 'THIS DISK NEEDS A 68020 PROCESSOR',0,'AND KICKSTART 2, OR BETTER.',0,0
m_nosong: dc.b  'THERE IS NO SONG ON THIS DISK.',0,0
m_memory: dc.b  'THERE IS NOT ENOUGH FREE MEMORY',0,'FOR THIS SONG.',0,0
m_read: dc.b    'THE SONG CANNOT BE READ FROM THE DISK.',0,0
m_damaged: dc.b 'THE SONG ON THIS DISK IS DAMAGED.',0
        dc.b    'CHECKSUM '
m_is:   dc.b    '00000000, EXPECTED '
m_want: dc.b    '00000000',0
        dc.b    'PLEASE MAKE THE DISK AGAIN.',0,0
        even
        include "screen_font.i"
        even

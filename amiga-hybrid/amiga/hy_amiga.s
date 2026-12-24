; hy_amiga.s - Amiga hybrid player, the takeover layer
;
; The only code that knows Paula and interrupts. Owns the level 4 vector and
; the four audio channels; needs supervisor mode and a 68020 or better.
; Plan: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md, 4.1, 4.3.
; Built so far: 14-bit stereo and four 8-bit channels, any period. No stop routine: the disk never exits.

CUSTOM          equ     $dff000
VHPOSR          equ     $006
INTREQR         equ     $01e
DMACON          equ     $096
INTENA          equ     $09a
INTREQ          equ     $09c
ADKCON          equ     $09e
AUD0LC          equ     $0a0            ; channels are $10 apart
AUD_LEN         equ     $4
AUD_PER         equ     $6
AUD_VOL         equ     $8

; core jump table
HY_SIZE         equ     0
HY_INIT         equ     4
HY_MIX_BLOCK    equ     8
HY_STATE        equ     28
HY_MASTER       equ     100             ; public state: working master level

; song header
sh_flags        equ     $06             ; bit 0: four 8-bit channels
sh_period       equ     $08
sh_block        equ     $0a

; layer variables
                rsreset
hl_core         rs.l    1
hl_work         rs.l    1
hl_state        rs.l    1               ; the core's public state
hl_next         rs.l    1               ; buffer to mix into at the next block
hl_after        rs.l    1               ; the other one
hl_block        rs.l    1               ; bytes per channel in a block
hl_busy         rs.w    1               ; high byte: the mixer is running
hl_four         rs.w    1               ; not 0: four 8-bit channels
hl_volume       rs.w    1               ; their volume for the block mixed last
hl_sizeof       rs.b    0

; a0 core, a1 work memory after hy_init, a2 song,
; a3 chip RAM: 8 blocks (channels 0-3 of buffer A, then of buffer B)
hy_start:
        movem.l d2-d3/a2-a6,-(sp)
        lea     hl_vars(pc),a5
        lea     CUSTOM,a6
        move.w  #$0780,INTENA(a6)
        move.w  #$000f,DMACON(a6)
        move.w  #$00ff,ADKCON(a6)       ; no channel modulates another

        movem.l a0-a1,hl_core(a5)
        moveq   #0,d2
        move.w  sh_block(a2),d2
        move.l  d2,hl_block(a5)
        moveq   #1,d0
        and.w   sh_flags(a2),d0
        move.w  d0,hl_four(a5)
        move.l  a3,hl_after(a5)
        lea     (a3,d2.l*4),a4
        move.l  a4,hl_next(a5)
        movea.l a0,a4
        movea.l a1,a0
        jsr     HY_STATE(a4)
        move.l  d0,hl_state(a5)
        clr.w   hl_busy(a5)

        movec   vbr,a0
        lea     hy_level4(pc),a1
        move.l  a1,$70(a0)

        movem.l a2-a3,-(sp)             ; the first block, before Paula starts
        movea.l a3,a1
        bsr.w   hy_mix
        movem.l (sp)+,a2-a3

; Channel 0 left and 1 right carry the high bytes at volume 64, 2 right and
; 3 left the low 6 bits at volume 1. Four 8-bit channels all have the master level.
        lea     AUD0LC(a6),a0
        move.l  d2,d3
        lsr.w   #1,d3
        move.l  #$40400101,d0           ; volumes, channel 0 in the top byte
        tst.w   hl_four(a5)
        beq.s   .split
        moveq   #0,d0
        move.w  hl_volume(a5),d0
        mulu.l  #$01010101,d0
.split
        moveq   #4-1,d1
.chan   move.l  a3,(a0)
        move.w  d3,AUD_LEN(a0)
        move.w  sh_period(a2),AUD_PER(a0)
        rol.l   #8,d0
        moveq   #0,d2
        move.b  d0,d2
        move.w  d2,AUD_VOL(a0)
        adda.l  hl_block(a5),a3
        lea     $10(a0),a0
        dbf     d1,.chan

        moveq   #10,d0                  ; the channels see the DMA stop
        bsr.s   wait_lines
        move.w  #$0780,INTREQ(a6)
        move.w  #$0780,INTREQ(a6)
        move.w  #$820f,DMACON(a6)
; Channel 0 raises its interrupt a moment before channels 1-3 have fetched
; their pointers. The handler moves the pointers, so it must not run yet.
        moveq   #2,d0
        bsr.s   wait_lines
        move.w  #$c080,INTENA(a6)       ; the pending interrupt mixes block 2
        movem.l (sp)+,d2-d3/a2-a6
        rts

; d0 raster lines, a6 CUSTOM
wait_lines:
        move.b  VHPOSR(a6),d1
.same   cmp.b   VHPOSR(a6),d1
        beq.s   .same
        subq.w  #1,d0
        bne.s   wait_lines
        rts

; a1 buffer, a5 variables: mix one block into it, and the Paula volume for its
; master level, 0-64. Trashes d0-d1/a0-a4.
hy_mix:
        move.l  hl_block(a5),d0
        lea     (a1,d0.l),a2
        lea     (a2,d0.l),a3
        lea     (a3,d0.l),a4
        movea.l hl_work(a5),a0
        jsr     ([hl_core,a5],HY_MIX_BLOCK)
        movea.l hl_state(a5),a0
        moveq   #0,d0
        move.b  HY_MASTER(a0),d0
        move.w  d0,d1
        lsr.w   #7,d1
        add.w   d1,d0
        lsr.w   #2,d0
        move.w  d0,hl_volume(a5)
        rts

; Paula has just started a block and taken its pointers, so the pointers
; written here are for the block after it.
hy_level4:
        movem.l d0-d1/a0-a6,-(sp)
        lea     CUSTOM,a6
        lea     hl_vars(pc),a5
        btst    #7,INTREQR+1(a6)
        beq.s   .out
        move.w  #$0080,INTREQ(a6)
        move.w  #$0080,INTREQ(a6)       ; twice: a fast processor leaves too early
        tst.b   hl_busy(a5)
        bne.s   .late
        st      hl_busy(a5)

        tst.w   hl_four(a5)
        beq.s   .split
        move.w  hl_volume(a5),d0        ; the block that has just started
        move.w  d0,AUD0LC+AUD_VOL(a6)
        move.w  d0,AUD0LC+$10+AUD_VOL(a6)
        move.w  d0,AUD0LC+$20+AUD_VOL(a6)
        move.w  d0,AUD0LC+$30+AUD_VOL(a6)
.split
        movea.l hl_next(a5),a1
        move.l  hl_after(a5),hl_next(a5)
        move.l  a1,hl_after(a5)
        move.l  hl_block(a5),d0
        move.l  a1,d1
        move.l  d1,AUD0LC(a6)
        add.l   d0,d1
        move.l  d1,AUD0LC+$10(a6)
        add.l   d0,d1
        move.l  d1,AUD0LC+$20(a6)
        add.l   d0,d1
        move.l  d1,AUD0LC+$30(a6)

        move.w  #$2200,sr               ; vertical blank and audio get through
        bsr.w   hy_mix
        move.w  #$2400,sr
        clr.b   hl_busy(a5)
.out    movem.l (sp)+,d0-d1/a0-a6
        rte

; The last mix is still running: Paula repeats the block it has.
.late   movea.l hl_state(a5),a0
        addq.l  #1,4(a0)
        bra.s   .out

        cnop    0,4
hl_vars ds.b    hl_sizeof

; tg_head.s - Up Rough Ting on the Amiga: what C cannot say. The first file of the program; see tg_main.c.

        mc68060
        section .text,code
        xdef    tg_image,tg_kit_length,tg_kit_disk,tg_kit_sum,tg_exec,tg_core,tg_run,tg_caches,tg_sound,tg_quiet,tg_loud,screen_font
        xref    tg_boot,tg_main,tg_play_block,tg_state,tg_stack
        xref    tg_move,tg_setup,tg_press,tg_host_blocks,tg_host_picture,tg_host_memory,tg_sum

; a5 = the IOStdReq of the drive we booted from. The tool fills in the three longwords.
tg_image:
        bra.w   start
        cnop    0,4
tg_kit_length:  dc.l 0                  ; +4
tg_kit_disk:    dc.l 0                  ; +8
tg_kit_sum:     dc.l 0                  ; +12

; +16: the check of the tool calls these on the Musashi host. d0-d1 and a0-a1 become the arguments.
        bra.w   host_move               ; a0 to
        bra.w   host_setup              ; a0 arena, a1 kit file, d0 its length
        bra.w   host_press              ; d0 raw key
        bra.w   host_blocks             ; a0 out, d0 blocks
        bra.w   host_picture            ; a0 chip RAM
        bra.w   host_memory             ; d0 0 = before the samples, 1 = with them
        bra.w   host_sum                ; a0 file, d0 length

start:  movea.l 4.w,a6
        btst    #1,297(a6)              ; AttnFlags: 68020. The C code cannot run on less, so only a colour
        bne.s   .go
.red    move.w  #$f00,$dff180
        bra.s   .red
.go     move.l  a5,-(sp)
        jsr     tg_boot

host_move:
        move.l  a0,-(sp)
        jsr     tg_move
        addq.l  #4,sp
        rts
host_setup:
        move.l  d0,-(sp)
        movem.l a0-a1,-(sp)
        jsr     tg_setup
        lea     12(sp),sp
        rts
host_press:
        move.l  d0,-(sp)
        jsr     tg_press
        addq.l  #4,sp
        rts
host_blocks:
        move.l  d0,-(sp)
        move.l  a0,-(sp)
        jsr     tg_host_blocks
        addq.l  #8,sp
        rts
host_picture:
        move.l  a0,-(sp)
        jsr     tg_host_picture
        addq.l  #4,sp
        rts
host_memory:
        move.l  d0,-(sp)
        jsr     tg_host_memory
        addq.l  #4,sp
        rts
host_sum:
        move.l  d0,-(sp)
        move.l  a0,-(sp)
        jsr     tg_sum
        addq.l  #8,sp
        rts

; (int entry, d0, d1, a1) -> d0: a call of exec.library
tg_exec:
        move.l  a6,-(sp)
        movea.l 4.w,a6
        movem.l 12(sp),d0-d1
        movea.l 20(sp),a1
        movea.l 8(sp),a0
        jsr     (a6,a0.l)
        movea.l (sp)+,a6
        rts

; (host, entry, a0-a4, d0-d2) -> d0: the ur_call of the kit. An entry of the 68k core keeps no register.
tg_core:
        movem.l d2-d7/a2-a6,-(sp)
        movea.l 60(sp),a5
        movem.l (a5),d0-d2
        lea     core,a6
        adda.l  52(sp),a6
        movea.l 56(sp),a5
        movem.l (a5),a0-a4
        jsr     (a6)
        movem.l (sp)+,d2-d7/a2-a6
        rts

; (arena, kit file): takes the machine over, there is no way back
tg_run: movem.l 4(sp),d2-d3
        movea.l 4.w,a6
        jsr     -150(a6)                ; SuperState
        move.w  #$2700,sr
        lea     tg_stack,sp
        lea     $dff000,a0
        move.w  #$7fff,$9a(a0)          ; INTENA
        move.w  #$7fff,$96(a0)          ; DMACON
        move.w  #$7fff,$9c(a0)          ; INTREQ
; Only a 68060 has the register pcr. The system may not know of the processor, so ask it: another one takes the vector.
        movec   vbr,a0
        move.l  $10(a0),d1
        lea     .none(pc),a1
        move.l  a1,$10(a0)
        movea.l sp,a1
        moveq   #0,d0
        movec   pcr,d0
.none   movea.l a1,sp
        move.l  d1,$10(a0)
        move.l  d0,-(sp)
        movem.l d2-d3,-(sp)
        jsr     tg_main

; What 68060.library would do: all caches, the store buffer and two instructions at once. The low 16 MB hold chip RAM and the
; chips, so they are not cached and keep their order; all above is, with copyback.
tg_caches:
        movec   cacr,d0
        tst.l   d0
        bmi.s   .push                   ; the data cache was on: its changes must go to memory
        cinva   bc
.push   cpusha  bc
        nop
        moveq   #0,d0
        movec   d0,cacr
        move.l  #$0000c040,d0
        movec   d0,dtt0
        move.l  #$00ffc020,d0
        movec   d0,dtt1
        move.l  #$00ffc000,d0
        movec   d0,itt0
        moveq   #0,d0
        movec   d0,itt1
        nop
        cinva   bc
        move.l  #$a0c08000,d0
        movec   d0,cacr
        movec   pcr,d0
        bset    #0,d0
        movec   d0,pcr
        nop
        rts

tg_quiet:
        moveq   #0,d0
        move.w  sr,d0
        move.w  #$2700,sr
        rts
tg_loud:
        move.w  6(sp),sr
        rts

; (song header the kit has made, chip RAM for the buffers)
tg_sound:
        movem.l d2-d7/a2-a6,-(sp)
        movea.l 48(sp),a2
        movea.l 52(sp),a3
        lea     player(pc),a0
        suba.l  a1,a1
        bsr.w   hy_start
        movem.l (sp)+,d2-d7/a2-a6
        rts

; The layer gets this in place of the core's jump table. a1: the four buffers, behind each other
player: ds.b    8
        bra.w   play_block
        ds.b    16
        move.l  #tg_state,d0            ; +28, hy_state
        rts
play_block:
        move.l  a1,-(sp)
        jsr     tg_play_block
        addq.l  #4,sp
        rts

        include "hy_amiga.s"
        include "screen_font.i"

        cnop    0,16
core:   incbin  "hy_core.bin"
        cnop    0,4

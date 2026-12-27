; tg_head.s - Up Rough Ting on the Amiga: what C cannot say. The first file of the program; see tg_main.c.

        mc68060
        section .text,code
        xdef    tg_image,tg_kit_length,tg_kit_disk,tg_kit_sum,tg_exec,tg_core,tg_run,tg_caches,tg_sound,tg_quiet,tg_loud,screen_font
        xdef    tg_chip,tg_visit,tg_leave,tg_say
        xref    tg_drawer,tg_vectors,tg_lost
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

; ---- from a drawer: the program is a normal AmigaDOS file, its first hunk is this image and its second the kit ----

tg_chip:        dc.l 0                  ; the chip RAM the system gave; 0 = started from the disk, which owns the machine
visit_sp:       dc.l 0                  ; the supervisor stack to go back with

; The tool lets the first instruction of the file branch to here.
drawer: movem.l d2-d7/a2-a6,-(sp)
        movea.l 4.w,a6
        suba.l  a1,a1
        jsr     -294(a6)                ; FindTask
        movea.l d0,a2
        moveq   #0,d7
        tst.l   172(a2)                 ; pr_CLI
        bne.s   .shell
        lea     92(a2),a0
        jsr     -384(a6)                ; WaitPort
        lea     92(a2),a0
        jsr     -372(a6)                ; GetMsg: the Workbench wants it back at the end
        move.l  d0,d7
.shell  moveq   #20,d6
        cmpi.w  #37,20(a6)
        blo.s   .out
        btst    #1,297(a6)              ; the C code needs a 68020; tg_main asks for the 68060
        bne.s   .go
        pea     needs(pc)
        bsr.w   tg_say
        addq.l  #4,sp
        bra.s   .out
.go     lea     dos_name(pc),a1
        moveq   #37,d0
        jsr     -552(a6)                ; OpenLibrary
        movea.l d0,a6
        moveq   #50,d1
        jsr     -198(a6)                ; Delay: the key that started us goes up, the drive finishes
        movea.l a6,a1
        movea.l 4.w,a6
        jsr     -414(a6)                ; CloseLibrary
        lea     tg_image(pc),a0
        move.l  -4(a0),d0               ; the next hunk
        lsl.l   #2,d0
        addq.l  #4,d0
        move.l  d0,-(sp)
        jsr     tg_drawer
        addq.l  #4,sp
        moveq   #0,d6
.out    tst.l   d7
        beq.s   .end
        jsr     -132(a6)                ; Forbid: the Workbench must not unload us before we are gone
        movea.l d7,a1
        jsr     -378(a6)                ; ReplyMsg
.end    move.l  d6,d0
        movem.l (sp)+,d2-d7/a2-a6
        rts

needs:          dc.b "NEEDS A 68060",0
dos_name:       dc.b "dos.library",0
gfx_name:       dc.b "graphics.library",0
int_name:       dc.b "intuition.library",0
cia_name:       dc.b "ciaa.resource",0
title:          dc.b "Up Rough Ting",0
okay:           dc.b "OK",0
                even
screen_tags:    dc.l $80000032,$29000   ; SA_DisplayID: PAL, high resolution
                dc.l $80000025,1        ; SA_Depth
                dc.l $80000038,1        ; SA_Quiet
                dc.l 0

; (text): a requester
tg_say: move.l  a2,-(sp)
        move.l  a6,-(sp)
        movea.l 4.w,a6
        lea     int_name(pc),a1
        moveq   #37,d0
        jsr     -552(a6)
        movea.l d0,a6
        pea     okay(pc)
        move.l  16(sp),-(sp)
        pea     title(pc)
        clr.l   -(sp)
        pea     20.w                    ; EasyStruct
        movea.l sp,a1
        suba.l  a0,a0
        suba.l  a2,a2
        move.l  a3,-(sp)
        suba.l  a3,a3
        jsr     -588(a6)                ; EasyRequestArgs
        movea.l (sp)+,a3
        lea     20(sp),sp
        movea.l a6,a1
        movea.l 4.w,a6
        jsr     -414(a6)
        movea.l (sp)+,a6
        movea.l (sp)+,a2
        rts

; (arena, kit file, chip RAM) -> 0, or the text of fail(). Borrows the machine. Our own screen in front puts a graphics card and
; the monitor in PAL first. Processor, caches and MMU stay as the system has set them; the vectors are a copy.
tg_visit:
        movem.l d2-d7/a2-a6,-(sp)
        movem.l 48(sp),d2-d4
        move.l  d4,tg_chip
        movea.l 4.w,a6
        lea     int_name(pc),a1
        moveq   #37,d0
        jsr     -552(a6)
        movea.l d0,a3
        lea     gfx_name(pc),a1
        moveq   #37,d0
        jsr     -552(a6)
        movea.l d0,a4
        movea.l a3,a6
        suba.l  a0,a0
        lea     screen_tags(pc),a1
        jsr     -612(a6)                ; OpenScreenTagList
        move.l  d0,d5
        movea.l a4,a6
        move.l  34(a6),d6               ; gb_ActiView
        suba.l  a1,a1
        jsr     -222(a6)                ; LoadView
        jsr     -270(a6)                ; WaitTOF
        jsr     -270(a6)
        jsr     -456(a6)                ; OwnBlitter
        jsr     -228(a6)                ; WaitBlit
        movea.l 4.w,a6
        jsr     -132(a6)                ; Forbid
        lea     .super(pc),a5
        jsr     -30(a6)                 ; Supervisor; tg_leave comes back here
        move.l  d0,d7
        move.l  tg_lost,d2
        beq.s   .kept
        lea     cia_name(pc),a1
        jsr     -498(a6)                ; OpenResource
        move.l  d0,d1
        beq.s   .kept
        move.l  a6,-(sp)
        movea.l d1,a6
        move.w  #$80,d0
        or.w    d2,d0
        jsr     -24(a6)                 ; SetICR: timer interrupts that keyboard() read away happen now
        movea.l (sp)+,a6
.kept   jsr     -138(a6)                ; Permit
        movea.l a4,a6
        jsr     -462(a6)                ; DisownBlitter
        movea.l d6,a1
        jsr     -222(a6)
        jsr     -270(a6)
        jsr     -270(a6)
        tst.l   d5
        beq.s   .closed
        movea.l a3,a6
        movea.l d5,a0
        jsr     -66(a6)                 ; CloseScreen
.closed movea.l 4.w,a6
        movea.l a4,a1
        jsr     -414(a6)
        movea.l a3,a1
        jsr     -414(a6)
        move.l  d7,d0
        movem.l (sp)+,d2-d7/a2-a6
        rts

.super: move.w  #$2700,sr
        movem.l d5-d6/a3-a4/a6,-(sp)    ; the C code does not return, so it does not restore them
        lea     $dff000,a0
        move.l  38(a4),-(sp)            ; gb_copinit
        move.w  $1c(a0),-(sp)           ; INTENAR
        move.w  $02(a0),-(sp)           ; DMACONR
        move.w  $10(a0),-(sp)           ; ADKCONR
        movec   vbr,a1
        move.l  a1,-(sp)
        move.l  sp,visit_sp
        move.w  #$7fff,$9a(a0)          ; INTREQ stays: what the system still has to serve waits for it
        move.w  #$7fff,$96(a0)
        lea     tg_vectors,a2
        move.w  #256-1,d0
.vector move.l  (a1)+,(a2)+
        dbf     d0,.vector
        lea     tg_vectors,a1
        movec   a1,vbr
        lea     tg_stack,sp
        bra.w   which

; (text or 0): from tg_main or fail(), in supervisor mode, back into tg_visit
tg_leave:
        move.w  #$2700,sr
        move.l  4(sp),d0
        movea.l visit_sp(pc),sp
        lea     $dff000,a0
        move.w  #$7fff,$9a(a0)
        move.w  #$7fff,$96(a0)
        clr.w   $a8(a0)
        clr.w   $b8(a0)
        clr.w   $c8(a0)
        clr.w   $d8(a0)
        move.w  #$0780,$9c(a0)
        move.w  #$0780,$9c(a0)
        movea.l (sp)+,a1
        movec   a1,vbr
        move.w  #$7fff,$9e(a0)
        move.w  (sp)+,d1
        ori.w   #$8000,d1
        move.w  d1,$9e(a0)
        move.w  (sp)+,d1
        move.w  (sp)+,d2
        move.l  (sp)+,$80(a0)
        move.w  d0,$88(a0)
        andi.w  #$07f0,d1               ; not the audio channels: they would play freed memory
        ori.w   #$8000,d1
        move.w  d1,$96(a0)
        ori.w   #$8000,d2
        move.w  d2,$9a(a0)
        movem.l (sp)+,d5-d6/a3-a4/a6
        rte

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
which:  movec   vbr,a0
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

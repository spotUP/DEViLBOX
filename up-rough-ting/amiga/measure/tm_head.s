; tm_head.s - TingTimes, the shell command that times Up Rough Ting: what its C cannot say. It is the whole head of the program:
; build.py puts it where the tool expects ../tg_head.s, which is the player's and is not used here. The first 44 bytes are laid
; out as there, because the tool fills in the kit and its check calls the entries. No screen, no Paula, no interrupt of ours.

        mc68060
        section .text,code
        xdef    tg_image,tg_kit_length,tg_exec,tg_core,tm_call,tm_nothing,tm_swap,tm_facts
        xref    tg_drawer,tg_move,tg_setup,tg_press,tg_host_blocks,tg_host_picture

tg_image:
        bra.w   start                   ; the tool lets the file branch to `drawer`
        cnop    0,4
tg_kit_length:  dc.l 0                  ; +4, filled in by the tool
                dc.l 0,0                ; +8 the kit on a disk, +12 its sum: not used here

; +16: the check of build.py calls these on the Musashi host. d0-d1 and a0-a1 become the arguments.
        bra.w   host_move               ; a0 to
        bra.w   host_setup              ; a0 arena, a1 kit file, d0 its length
        bra.w   host_press              ; begins the 16 parts
        bra.w   host_blocks             ; a0 out, d0 blocks
        bra.w   host_picture            ; a0 room for the text
        bra.w   start
        bra.w   start

start:  bra.s   start                   ; there is no boot disk of this program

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

; (struct StackSwapStruct *, function, argument) -> what function(argument) gives, run on that stack. A shell gives 4 KB.
tm_swap:
        movem.l d2/a2-a3/a6,-(sp)
        movea.l 20(sp),a2
        movea.l 24(sp),a3
        move.l  28(sp),d2
        movea.l 4.w,a6
        movea.l a2,a0
        jsr     -732(a6)                ; StackSwap
        move.l  d2,-(sp)
        jsr     (a3)
        addq.l  #4,sp
        move.l  d0,d2
        movea.l a2,a0
        jsr     -732(a6)
        move.l  d2,d0
        movem.l (sp)+,d2/a2-a3/a6
        rts

; (ur_u32 *cacr) -> the PCR, 0 on a processor that has none. Only a 68060 has that register, and the system may not know of the
; processor, so ask it: another one takes the vector. As `which` of ../tg_head.s, with no interrupt for those few instructions.
tm_facts:
        movem.l a5-a6,-(sp)
        movea.l 4.w,a6
        lea     .super(pc),a5
        jsr     -30(a6)                 ; Supervisor
        movea.l 12(sp),a0
        move.l  d1,(a0)
        movem.l (sp)+,a5-a6
        rts
.super: ori.w   #$0700,sr
        movec   vbr,a0
        move.l  $10(a0),d1
        lea     .none(pc),a1
        move.l  a1,$10(a0)
        movea.l sp,a1
        moveq   #0,d0
        movec   pcr,d0
.none:  movea.l a1,sp
        move.l  d1,$10(a0)
        movec   cacr,d1
        rte

; ---- the program is a normal AmigaDOS file: its first hunk is this image and its second the kit. For a shell. ----

drawer: movem.l d2-d7/a2-a6,-(sp)
        movea.l 4.w,a6
        suba.l  a1,a1
        jsr     -294(a6)                ; FindTask
        movea.l d0,a2
        moveq   #0,d7
        moveq   #20,d6
        tst.l   172(a2)                 ; pr_CLI
        bne.s   .shell
        lea     92(a2),a0               ; from the Workbench there is nowhere to print: give its message back and end
        jsr     -384(a6)                ; WaitPort
        lea     92(a2),a0
        jsr     -372(a6)                ; GetMsg
        move.l  d0,d7
        bra.s   .out
.shell: cmpi.w  #37,20(a6)
        blo.s   .out
        btst    #1,297(a6)              ; AttnFlags: the C code needs a 68020; it asks for the 68060 itself
        beq.s   .out
        lea     tg_image(pc),a0
        move.l  -4(a0),d0               ; the next hunk
        lsl.l   #2,d0
        addq.l  #4,d0
        move.l  d0,-(sp)
        jsr     tg_drawer
        addq.l  #4,sp
        move.l  d0,d6
.out:   tst.l   d7
        beq.s   .end
        jsr     -132(a6)                ; Forbid: the Workbench must not unload us before we are gone
        movea.l d7,a1
        jsr     -378(a6)                ; ReplyMsg
.end:   move.l  d6,d0
        movem.l (sp)+,d2-d7/a2-a6
        rts

        cnop    0,16
core:   incbin  "hy_core.bin"
        cnop    0,4

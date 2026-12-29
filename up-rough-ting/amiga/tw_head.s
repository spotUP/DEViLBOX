; tw_head.s - Up Rough Ting on the Amiga beside the system: what C cannot say. The first file of the program; see tw_main.c.
; The first 16 bytes and the entries of the check are those of tg_head.s, so tools/up-rough-ting-amiga.py treats both alike.

        mc68060
        section .text,code
        xdef    tg_image,tg_kit_length,tg_kit_disk,tg_kit_sum,tg_core,tw_call,tw_begin,tw_swap
        xref    tw_start,tg_move,tg_setup,tg_press,tg_host_blocks,tg_host_memory,tg_sum

tg_image:
        bra.w   start                   ; the tool lets it branch to drawer
        cnop    0,4
tg_kit_length:  dc.l 0                  ; +4
tg_kit_disk:    dc.l 0                  ; +8, not used: this program never boots
tg_kit_sum:     dc.l 0                  ; +12

; +16: the check of the tool calls these on the Musashi host. d0-d1 and a0-a1 become the arguments.
        bra.w   host_move               ; a0 to
        bra.w   host_setup              ; a0 arena, a1 kit file, d0 its length
        bra.w   host_press              ; d0 raw key
        bra.w   host_blocks             ; a0 out, d0 blocks
        bra.w   start                   ; the picture: this program draws with the system only
        bra.w   host_memory             ; d0 0 = before the samples, 1 = with them
        bra.w   host_sum                ; a0 file, d0 length

start:  moveq   #20,d0
        rts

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

; (base, entry, {d0-d3, a0-a3}) -> d0: a call of a library or a device
tw_call:
        movem.l d2-d3/a2-a3/a5-a6,-(sp)
        movea.l 28(sp),a6
        movea.l 32(sp),a5
        movea.l 36(sp),a0
        movem.l (a0),d0-d3/a0-a3
        jsr     (a6,a5.l)
        movem.l (sp)+,d2-d3/a2-a3/a5-a6
        rts

; (request): BeginIO of amiga.lib. Unlike SendIO it leaves io_Flags as they are, which audio.device needs.
tw_begin:
        move.l  a6,-(sp)
        movea.l 8(sp),a1
        movea.l 20(a1),a6               ; io_Device
        jsr     -30(a6)
        movea.l (sp)+,a6
        rts

; (function, argument, lowest address of a stack, the address behind it) -> what function(argument) gives, run on that stack.
; The system is told (StackSwap), so its stack checks stay true.
tw_swap:
        movem.l a2/a5-a6,-(sp)
        movea.l 4.w,a6
        movea.l 16(sp),a2
        movea.l 20(sp),a5
        lea     stacks(pc),a0
        move.l  24(sp),(a0)             ; stk_Lower
        move.l  28(sp),4(a0)            ; stk_Upper
        move.l  28(sp),8(a0)            ; stk_Pointer
        jsr     -732(a6)                ; StackSwap
        move.l  a5,-(sp)
        jsr     (a2)
        addq.l  #4,sp
        movea.l d0,a2
        movea.l 4.w,a6
        lea     stacks(pc),a0
        jsr     -732(a6)
        move.l  a2,d0
        movem.l (sp)+,a2/a5-a6
        rts
stacks: dc.l    0,0,0

; ---- the program is a normal AmigaDOS file, its first hunk is this image and its second the kit ----

; The tool lets the first instruction of the file branch to here. From tg_head.s; all the rest is C.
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
        btst    #1,297(a6)              ; AttnFlags: the C code needs a 68020
        beq.s   .out
        move.l  d7,-(sp)                ; the message of the Workbench, 0 from a shell
        seq     d0
        andi.l  #1,d0
        move.l  d0,-(sp)                ; 1 = from a shell
        lea     tg_image(pc),a0
        move.l  -4(a0),d0               ; the next hunk
        lsl.l   #2,d0
        addq.l  #4,d0
        move.l  d0,-(sp)
        jsr     tw_start
        lea     12(sp),sp
        move.l  d0,d6
        movea.l 4.w,a6
.out    tst.l   d7
        beq.s   .end
        jsr     -132(a6)                ; Forbid: the Workbench must not unload us before we are gone
        movea.l d7,a1
        jsr     -378(a6)                ; ReplyMsg
.end    move.l  d6,d0
        movem.l (sp)+,d2-d7/a2-a6
        rts

        cnop    0,16
core:   incbin  "hy_core.bin"
        cnop    0,4

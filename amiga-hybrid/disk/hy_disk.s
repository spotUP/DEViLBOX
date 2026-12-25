; hy_disk.s - boot disk: a song through the takeover layer. The template of the app's Amiga disk export
; (public/amiga-adf/AmigaHybrid.adf), and the test disks of plan steps 4 to 9, which add calls of the core.
; Built, run and checked by tools/amiga-hybrid-disk.py, which also defines IMG_BASE, CHIP_BASE,
; CAPTURE_BLOCKS, TRACE_TICKS and the two binary files.
;
; The song lies on the disk behind the image, so a small song does not boot slower for the room a large one has.
; Whoever fills the slot writes the song's length in song_len.
;
; Copies the first CAPTURE_BLOCKS blocks of the Paula buffers to chip RAM,
; where the emulator can read them, and the core traces the first TRACE_TICKS
; ticks of the song behind the image. Then writes "PLAY" to $400.
; Background: green, red after the first overrun, purple = cannot run
; (needs a song, a 68020, Kickstart 2 or better and the memory, or the disk cannot be read).

ExecSuperState  equ     -150
ExecAllocMem    equ     -198
ExecDoIO        equ     -456
ExecCacheClearU equ     -636
IO_COMMAND      equ     28
IO_ERROR        equ     31
IO_LENGTH       equ     36
IO_DATA         equ     40
IO_OFFSET       equ     44
CMD_READ        equ     2
TD_MOTOR        equ     9
IMG_DISK        equ     1024            ; the image follows the boot block

        section image,code
        org     IMG_BASE
_start:
        bra.w   start
        cnop    0,4
song_len:  dc.l 0                       ; +4
song_disk: dc.l trace-_start+IMG_DISK   ; +8
song_name: dcb.b 29,' '                 ; +12, for whoever reads the disk: no screen shows it
        cnop    0,4

; a5 = the IOStdReq of the drive we booted from
start:  movea.l 4.w,a6
        cmp.w   #37,20(a6)              ; lib_Version
        blo.w   cannot
        btst    #1,297(a6)              ; AttnFlags: 68020
        beq.w   cannot

; Core, song and work memory go to fast RAM when there is any.
        move.l  song_len,d6
        beq.w   cannot
        add.l   #511,d6
        and.w   #-512,d6
        move.l  d6,d0
        add.l   #CORE_LEN,d0
        moveq   #0,d1
        jsr     ExecAllocMem(a6)
        tst.l   d0
        beq.w   cannot
        movea.l d0,a4
        lea     blob,a0
        movea.l a4,a1
        move.l  #CORE_LEN/4,d0
.copy   move.l  (a0)+,(a1)+
        subq.l  #1,d0
        bne.s   .copy
        movea.l a1,a2                   ; a2 = song

        movea.l a5,a1                   ; trackdisk of Kickstart 2 reads to any memory
        move.w  #CMD_READ,IO_COMMAND(a1)
        move.l  a2,IO_DATA(a1)
        move.l  d6,IO_LENGTH(a1)
        move.l  song_disk,IO_OFFSET(a1)
        jsr     ExecDoIO(a6)
        tst.b   IO_ERROR(a5)
        bne.w   cannot
        movea.l a5,a1
        move.w  #TD_MOTOR,IO_COMMAND(a1)
        clr.l   IO_LENGTH(a1)
        jsr     ExecDoIO(a6)
        jsr     ExecCacheClearU(a6)

        movea.l a2,a0
        jsr     (a4)                    ; hy_size
        moveq   #0,d1
        jsr     ExecAllocMem(a6)
        tst.l   d0
        beq.w   cannot
        movea.l d0,a3                   ; work memory

        movea.l a2,a0
        jsr     32(a4)                  ; hy_wave_size, best-ever plan step 7
        tst.l   d0
        beq.s   .nowaves
        moveq   #0,d1
        jsr     ExecAllocMem(a6)
.nowaves
        move.l  d0,-(sp)                ; 0: every wavetable is a saw
        beq.s   .waves
        moveq   #0,d0
.wave   movea.l a2,a0
        movea.l (sp),a1
        jsr     36(a4)                  ; hy_wave_build, one frame per call
        tst.l   d0
        bne.s   .wave
.waves  movea.l a2,a0
        jsr     44(a4)                  ; hy_freeze_size, best-ever plan step 8
        tst.l   d0
        beq.s   .nofreeze
        moveq   #0,d1
        jsr     ExecAllocMem(a6)
.nofreeze
        move.l  d0,-(sp)                ; 0: every instrument plays live
        beq.s   .frozen
        moveq   #0,d0
.freeze movea.l a2,a0
        movea.l (sp),a1
        move.l  a2,-(sp)
        movea.l 8(sp),a2
        jsr     48(a4)                  ; hy_freeze_build, one block per call
        movea.l (sp)+,a2
        tst.l   d0
        bne.s   .freeze
.frozen move.l  (sp)+,d7
        movea.l (sp)+,a5

        jsr     ExecSuperState(a6)      ; no way back
        lea     stack_end,sp
        lea     $dff000,a6
        move.w  #$7fff,$9a(a6)          ; INTENA
        move.w  #$7fff,$96(a6)          ; DMACON
        move.w  #$7fff,$9c(a6)          ; INTREQ
        move.w  #$0200,$100(a6)         ; BPLCON0

        movea.l a2,a0
        movea.l a3,a1
        jsr     4(a4)                   ; hy_init
        movea.l a3,a0
        movea.l a5,a1
        jsr     40(a4)                  ; hy_wave_attach
        movea.l a3,a0
        movea.l d7,a1
        jsr     52(a4)                  ; hy_freeze_attach
        movea.l a3,a0
        jsr     28(a4)                  ; hy_state
        movea.l d0,a0
        move.l  #trace,116(a0)
        move.l  #TRACE_TICKS,120(a0)

        move.l  a4,core_at
        move.l  a4,RESULT+16
        lea     player,a0
        movea.l a3,a1
        lea     CHIP_BUFFERS,a3
        bsr.w   hy_start
        movea.l hl_vars+hl_state,a4

        moveq   #0,d5
        move.w  sh_block(a2),d5
        lea     CAPTURE,a3
        lea     RESULT,a2
        moveq   #0,d7                   ; blocks seen
        moveq   #0,d6                   ; blocks that may have changed under the copy
.loop   movem.l d6-d7,(a2)              ; +0 unsafe, +4 seen, +8 mixed, +12 overruns
        move.l  (a4),8(a2)
        move.l  4(a4),d1
        move.l  d1,12(a2)
        move.w  #$0060,d0
        tst.l   d1
        beq.s   .colour
        move.w  #$0600,d0
.colour move.w  d0,$180(a6)
        cmp.l   #CAPTURE_BLOCKS,d7
        beq.s   .done
        cmp.l   (a4),d7
        beq.s   .loop

; Block n sits in buffer A when n is even. It stays there until block n+2 is
; mixed, one block after block n+1 is ready.
        lea     CHIP_BUFFERS,a0
        btst    #0,d7
        beq.s   .even
        lea     (a0,d5.l*4),a0
.even   move.l  d5,d0
.save   move.l  (a0)+,(a3)+             ; four channels of d5 bytes
        subq.l  #1,d0
        bne.s   .save
        addq.l  #1,d7
        move.l  (a4),d0
        sub.l   d7,d0
        cmp.l   #1,d0
        bls.s   .loop
        addq.l  #1,d6
        bra.s   .loop
.done   tst.l   120(a4)                 ; ticks still to trace
        bne.w   .loop
        move.l  #'PLAY',$400.w
        bra.w   .loop

cannot: move.w  #$0606,$dff180
        bra.s   cannot

; The layer gets this in place of the core's jump table: hy_mix_block starts
; and stops the notes that are due, then mixes. So every note falls on the
; same block here and on the host.
player: ds.b    8
        bra.w   play_block
        ds.b    16
        jmp     ([core_at],28)          ; hy_state

play_block:
        movem.l d2/a0-a5,-(sp)
        movea.l a0,a4
.due    movea.l next_call,a5
        move.w  (a5)+,d0
        cmp.w   block_now,d0
        bne.s   .none
        move.w  (a5)+,d1                ; entry of the core, 0 = from the start
        beq.s   .again
        movem.w (a5)+,d0/d2             ; track, note
        movea.l core_at,a1
        adda.w  d1,a1
        move.w  (a5)+,d1                ; instrument
        move.l  a5,next_call
        movea.l a4,a0
        jsr     (a1)
        bra.s   .due
.again  clr.w   block_now
        move.l  #calls,next_call
        bra.s   .due
.none   addq.w  #1,block_now
        movem.l (sp)+,d2/a0-a5
        jmp     ([core_at],8)           ; hy_mix_block

        cnop    0,4
core_at:   dc.l 0
next_call: dc.l calls
block_now: dc.w 0

        include "hy_amiga.s"

        cnop    0,4
calls:  incbin  "calls.bin"
        cnop    0,4
blob:   incbin  "core.bin"              ; the core is first: a4 = core
        cnop    0,4
CORE_LEN        equ     *-blob
        ds.b    4096
stack_end:
        cnop    0,512
trace:                                  ; the image ends here, the boot block claims what follows; the song on the disk

CHIP_BUFFERS    equ     CHIP_BASE
RESULT          equ     CHIP_BASE+$1400
CAPTURE         equ     CHIP_BASE+$2000

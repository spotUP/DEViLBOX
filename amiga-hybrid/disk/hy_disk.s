; hy_disk.s - boot disk: a song through the takeover layer. The template of the app's Amiga disk export
; (public/amiga-adf/AmigaHybrid.adf), and the test disks of plan steps 4 to 9, which add calls of the core.
; Built, run and checked by tools/amiga-hybrid-disk.py, which also defines IMG_BASE, CHIP_BASE,
; CAPTURE_BLOCKS, TRACE_TICKS and the two binary files.
;
; The song lies on the disk behind the image, so a small song does not boot slower for the room a large one has.
; Whoever fills the slot writes the song's length in song_len and its checksum in song_sum. A song that does not
; have that checksum in memory is not played: the core trusts its song. The screen says so (hy_screen.i).
;
; Copies the first CAPTURE_BLOCKS blocks of the Paula buffers to chip RAM,
; where the emulator can read them, and the core traces the first TRACE_TICKS
; ticks of the song behind the image. Then writes "PLAY" to $400.
; hy_screen.i shows the song, its meters and the first overrun, or why the disk cannot run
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
song_name: dcb.b 29,' '                 ; +12
        cnop    0,4
song_sum:  dc.l 0                       ; +44, see checksum

; a5 = the IOStdReq of the drive we booted from
start:  movea.l 4.w,a6
        lea     m_machine,a0
        cmp.w   #37,20(a6)              ; lib_Version
        blo.w   fail
        btst    #1,297(a6)              ; AttnFlags: 68020
        beq.w   fail

; Core, song and work memory go to fast RAM when there is any.
        lea     m_nosong,a0
        move.l  song_len,d6
        beq.w   fail
        add.l   #511,d6
        and.w   #-512,d6
        move.l  d6,d0
        add.l   #CORE_LEN,d0
        moveq   #0,d1
        jsr     ExecAllocMem(a6)
        lea     m_memory,a0
        tst.l   d0
        beq.w   fail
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
        lea     m_read,a0
        tst.b   IO_ERROR(a5)
        bne.w   fail
        movea.l a5,a1
        move.w  #TD_MOTOR,IO_COMMAND(a1)
        clr.l   IO_LENGTH(a1)
        jsr     ExecDoIO(a6)
        jsr     ExecCacheClearU(a6)

check_song:
        move.l  a2,song_at
        move.l  song_len,d0
        bsr.w   checksum
        cmp.l   song_sum,d0
        beq.s   .whole
        lea     m_is,a1
        bsr.w   put_hex
        move.l  song_sum,d0
        lea     m_want,a1
        bsr.w   put_hex
        lea     m_damaged,a0
        bra.w   fail
.whole
        movea.l a2,a0
        jsr     (a4)                    ; hy_size
        moveq   #0,d1
        jsr     ExecAllocMem(a6)
        lea     m_memory,a0
        tst.l   d0
        beq.w   fail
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

takeover:
        jsr     ExecSuperState(a6)      ; no way back
        lea     stack_end,sp
        lea     $dff000,a6
        move.w  #$7fff,$9a(a6)          ; INTENA
        move.w  #$7fff,$96(a6)          ; DMACON
        move.w  #$7fff,$9c(a6)          ; INTREQ
        bclr    #7,$bfdf00              ; ALARM of CIA B: Kickstart leaves it on, and then `lines` is not held still
        bsr.w   screen_song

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
        movec   vbr,a0
        move.l  #screen_level3,$6c(a0)
        move.w  #$0020,INTREQ(a6)
        move.w  #$c020,INTENA(a6)
        movea.l hl_vars+hl_state,a4

        moveq   #0,d5
        move.w  sh_block(a2),d5
        lea     CAPTURE,a3
        lea     RESULT,a2
        moveq   #0,d7                   ; blocks seen
        moveq   #0,d6                   ; blocks that may have changed under the copy
.loop   movem.l d6-d7,(a2)              ; +0 unsafe, +4 seen, +8 mixed, +12 overruns
        move.l  (a4),8(a2)
        move.l  4(a4),12(a2)
        tst.b   mouse_moved
        beq.s   .songs
        tas     mouse_ours
        bne.s   .songs
        movem.l d0-d7/a0-a3,-(sp)
        bsr.w   mouse_owns
        movem.l (sp)+,d0-d7/a0-a3
.songs
; The sum of the output, here and not beside the mixer: its interrupt goes first, so the sum costs the sound nothing.
; A block the mixer overwrote before it was summed ends the sum: sum_lost, and the screen says so.
        move.l  sum_blocks(pc),d1
        cmp.l   (a4),d1
        beq.s   .summed
        lea     CHIP_BUFFERS,a0
        btst    #0,d1
        beq.s   .first
        lea     (a0,d5.l*4),a0
.first  move.l  sum_now(pc),d2
        move.l  d5,d0
.sum    move.l  (a0)+,d3                ; as checksum of hy_screen.i, and sum_block of amiga_hybrid_wasm.c
        eor.l   d3,d2
        mulu.l  #16777619,d2
        subq.l  #1,d0
        bne.s   .sum
        addq.l  #1,d1
        move.l  (a4),d0
        sub.l   d1,d0
        cmp.l   #1,d0
        bls.s   .whole
        st      sum_lost
.whole  movem.l d1-d2,sum_blocks
        tst.b   d1
        bne.s   .summed
        movem.l d1-d2,sum_held          ; both at once, for the screen
.summed
        cmp.l   #CAPTURE_BLOCKS,d7
        beq.s   .done
        cmp.l   (a4),d7
        beq.w   .loop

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
        bls.w   .loop
        addq.l  #1,d6
        bra.w   .loop
.done   tst.l   120(a4)                 ; ticks still to trace
        bne.w   .loop
        move.l  #'PLAY',$400.w
        bra.w   .loop

; The layer gets this in place of the core's jump table: hy_mix_block starts
; and stops the notes that are due, then mixes. So every note falls on the
; same block here and on the host. The mouse and the keys come in here too: no entry of the
; core may run beside the mixer.
player: ds.b    8
        bra.w   play_block
        ds.b    16
        jmp     ([core_at],28)          ; hy_state

play_block:
        bsr.w   lines
        move.l  d0,load_from
        movem.l d2/a0-a5,-(sp)
        movea.l a0,a4
        bsr.w   hands_on
        tst.b   key_new
        beq.s   .due
        clr.b   key_new
        st      sum_muted
        move.l  key_mask(pc),d0
        movea.l a4,a0
        jsr     ([core_at],60)          ; hy_mute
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
        jsr     ([core_at],8)           ; hy_mix_block
        bsr.s   lines
        sub.l   load_from(pc),d0
        and.l   #$ffffff,d0
        movem.l load_sum(pc),d1/a0
        add.l   d0,d1
        addq.l  #1,a0
        movem.l d1/a0,load_sum          ; both at once, for the screen
        rts

; -> d0 raster lines since long ago, 24 bits: the counter of CIA B. The high
; byte holds the other two until the low one is read, as long as ALARM is off:
; a carry between two reads made a block last -186 lines, PROCESSOR 999%.
lines:  moveq   #0,d0
        move.b  $bfda00,d0
        lsl.l   #8,d0
        move.b  $bfd900,d0
        lsl.l   #8,d0
        move.b  $bfd800,d0
        rts

        cnop    0,4
core_at:   dc.l 0
next_call: dc.l calls
load_from: dc.l 0
load_sum:  dc.l 0,0                     ; raster lines spent on blocks, blocks
sum_blocks: dc.l 0                      ; blocks summed, and their sum
sum_now:   dc.l $811c9dc5
sum_held:  dc.l 0,0                     ; the same at the last 256th block, for the screen
block_now: dc.w 0
sum_lost:  dc.b 0
sum_muted: dc.b 0                       ; a key has changed the sound: no other player gives this sum

        include "hy_amiga.s"
        include "hy_screen.i"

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

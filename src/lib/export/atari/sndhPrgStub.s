; DEViLBOX Atari ST SNDH runner: the front of a TOS .prg whose tail is an untouched SNDH file.
; Calls the SNDH's own 68000 driver: init (+0, d0 = subtune), play (+8) at RATE Hz, exit (+4) on a key.
; Play is driven from the system 200 Hz Timer C (chained, TOS keeps its clock): an accumulator adds RATE
; each tick and plays on every 200 crossed, so 200/100/50/40/25 Hz are exact and other rates up to
; 200 Hz have at most one Timer C tick (5 ms) of jitter. Timers A/B/D stay free for the driver's own
; SID/digi effects, which is what the SNDH "TC" tag promises.
; Position independent, no relocation. Assemble:
;   vasmm68k_mot -m68000 -Fbin -o sndhPrgStub.bin sndhPrgStub.s
; Bytes are copied into sndhPrg.ts (STUB). RATE is the word at offset 4, SUBTUNE at offset 6.

        bra.w   main
rate:   dc.w    50
subtune: dc.w   1
acc:    dc.w    0
oldtc:  dc.l    0
busy:   dc.b    0
        even

main:   move.l  4(sp),a0        ; basepage
        movea.l 24(a0),a1       ; p_bbase
        adda.l  28(a0),a1       ; + p_blen: end of the program
        lea     $1000(a1),sp    ; own 4 KB stack past BSS (the TOS stack sits at the TPA top)
        move.l  sp,d0
        sub.l   a0,d0
        move.l  d0,-(sp)
        move.l  a0,-(sp)
        move.l  #$4a0000,-(sp)  ; Mshrink: give the rest of the TPA back so the driver's Malloc works
        trap    #1              ; no pop: sp is fresh and Pterm0 ends the program
        pea     msg(pc)
        move.w  #9,-(sp)        ; Cconws
        trap    #1
        addq.l  #6,sp
        pea     install(pc)
        move.w  #38,-(sp)       ; Supexec
        trap    #14
        addq.l  #6,sp
        move.w  #7,-(sp)        ; Crawcin: wait for a key
        trap    #1
        addq.l  #2,sp
        pea     remove(pc)
        move.w  #38,-(sp)
        trap    #14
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

msg:    dc.b    27,"E","DEViLBOX",0 ; short: the runner stays 254 bytes
        even
sndh:

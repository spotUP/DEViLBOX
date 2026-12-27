; tk_main.s - TingKernels: a shell command for an Amiga. It prints and writes to T:UpRoughTing-Kernels.txt what processor and
; FPU the machine has, how its caches are set, and the time of the kernels of tk_kernels.s with warm and with cold caches.
; Plan lanes L0 (point 4) and L1: thoughts/shared/plans/2026-12-27-68060-softsynth-assembly.md. Page: TingKernels.md.
; One section, no absolute address, so the same bytes run from a shell and at any address in the check of tk_build.py.
;
; Order: nothing of a 68060 is touched before the processor is proven (pcr), and no FPU instruction runs before one is
; proven by the PCR and by one that the processor did not refuse.

TK_MAIN equ     1
SAMPLES equ     572                     ; one block of the player
BLOCKS  equ     256                     ; without an argument
MOST    equ     1024
ROWS    equ     12                      ; 6 kernels (the empty one and the clock check too), warm and cold

; exec, dos, ciab.resource
SUPERVISOR      equ     -30
FORBID          equ     -132
FIND_TASK       equ     -294
SET_SIGNAL      equ     -306
GET_MSG         equ     -372
REPLY_MSG       equ     -378
WAIT_PORT       equ     -384
CLOSE_LIBRARY   equ     -414
OPEN_RESOURCE   equ     -498
TYPE_OF_MEM     equ     -534
OPEN_LIBRARY    equ     -552
DOS_OPEN        equ     -30
DOS_CLOSE       equ     -36
DOS_WRITE       equ     -48
DOS_OUTPUT      equ     -60
READ_ARGS       equ     -798
FREE_ARGS       equ     -858
ADD_ICR         equ     -6
REM_ICR         equ     -12
ABLE_ICR        equ     -18

; what the machine says
                rsreset
F_PCR           rs.l    1
F_CACR          rs.l    1
F_TC            rs.l    1               ; these seven in the order of the text
F_URP           rs.l    1
F_SRP           rs.l    1
F_DTT0          rs.l    1               ; tk_mode reads DTT0 and DTT1 one after the other
F_DTT1          rs.l    1
F_ITT0          rs.l    1
F_ITT1          rs.l    1
F_IS060         rs.l    1
F_FPU           rs.l    1
F_MODE          rs.l    4               ; cache mode and where it is from: of the state, of the samples
F_ECLOCK        rs.l    1
F_MEMORY        rs.l    1               ; TypeOfMem of the program
F_TIMER         rs.l    1               ; 1 = timer A of CIA B was ours and the kernels ran
F_SIZE          rs.b    0

                rsreset
V_EXEC          rs.l    1
V_WBMSG         rs.l    1
V_CIA           rs.l    1
V_BLOCKS        rs.l    1
V_INT           rs.b    24              ; struct Interrupt
V_DOS           rs.l    1
V_OUT           rs.l    1               ; the shell's output
V_FILE          rs.l    1
V_ARGS          rs.l    1               ; struct RDArgs
V_ARG           rs.l    2               ; BLOCKS, TO
V_KEEP          rs.l    1               ; the bits of the timer's control register that are not the timer's
V_NUM           rs.b    12
V_FACTS         rs.b    F_SIZE
V_RESULTS       rs.b    ROWS*16         ; lowest, middle, highest, 1 = it ran
V_PAD           rs.b    8               ; the next ones lie 16 apart from `vars`
V_STATE         rs.b    S_SIZE+8
V_PLONG         rs.b    SAMPLES*4       ; the samples every block starts from: longs, words, doubles
V_PWORD         rs.b    SAMPLES*2+8
V_PDBL          rs.b    SAMPLES*8
V_WORK          rs.b    SAMPLES*8
V_STEPS         rs.w    MOST            ; every block of the row
V_TEXT          rs.b    4096
V_SIZE          rs.b    0

        section code,code

start:  jmp     main(pc)
        jmp     host_report(pc)             ; +4 and on: for the check of tk_build.py
        jmp     host_mode(pc)               ; +8
        jmp     host_measure(pc)            ; +12
        dc.l    vars-start,V_FACTS,V_RESULTS,V_TEXT,V_BLOCKS,V_STATE,V_WORK

        include "tk_kernels.s"

tk_empty:
        rts

; 17 cycles a sample by the Manual: mulu.l is 2 and goes alone, subq and a predicted bne together 1. The row says at what clock
; the processor runs: 17 at 50 MHz, less on a faster one.
tk_clock:
        moveq   #3,d1
.next   rept    8
        mulu.l  d1,d1
        endr
        subq.l  #1,d0
        bne     .next
        rts

; routine, name, 1 = needs the FPU, the samples it starts from
ktab:   dc.w    tk_empty-ktab,n_empty-ktab,0,V_PLONG
        dc.w    tk_clock-ktab,n_clock-ktab,0,V_PLONG
        dc.w    tk_int-ktab,n_int-ktab,0,V_PLONG
        dc.w    tk_fpu-ktab,n_fpu-ktab,1,V_PLONG
        dc.w    tk_dbl-ktab,n_dbl-ktab,1,V_PDBL
        dc.w    tk_w16-ktab,n_w16-ktab,0,V_PWORD
        dc.w    0

; g = 0.45, k = 2 (no resonance), d = 1 / (1 + g (g + k)) = 0.4759: the path with both remainders and the half of d
st_init:
        dc.l    0,0,0,0,29491,16384,31189,1,2,1
        dc.l    0,0,0,0                                         ; low, band as doubles
        dc.l    $3fdcccc0,0,$40000000,0,$3fde7540,0     ; 29491/65536, 2, 31189/65536
        dc.w    14746,32767,15594,0

; ---- the program ----

; d7 = the return code, a3 = the last line. Every way out from .shell on goes through .end, which gives all back.
main:   movem.l d2-d7/a2-a6,-(sp)
        lea     vars(pc),a4
        movea.l 4.w,a6
        move.l  a6,V_EXEC(a4)
        moveq   #20,d7
        suba.l  a1,a1
        jsr     FIND_TASK(a6)
        movea.l d0,a2
        tst.l   $ac(a2)                 ; pr_CLI
        bne     .shell
        lea     $5c(a2),a0              ; from the Workbench there is nowhere to print: give its message back and end
        jsr     WAIT_PORT(a6)
        lea     $5c(a2),a0
        jsr     GET_MSG(a6)
        move.l  d0,V_WBMSG(a4)
        bra     .out
.shell  lea     t_dos(pc),a1
        moveq   #37,d0
        jsr     OPEN_LIBRARY(a6)
        move.l  d0,V_DOS(a4)
        beq     .out
        movea.l d0,a6
        jsr     DOS_OUTPUT(a6)
        move.l  d0,V_OUT(a4)
        lea     t_usage(pc),a3
        lea     t_template(pc),a0
        move.l  a0,d1
        lea     V_ARG(a4),a0
        move.l  a0,d2
        moveq   #0,d3
        jsr     READ_ARGS(a6)
        move.l  d0,V_ARGS(a4)
        beq     .end
        move.l  #BLOCKS,d1
        move.l  V_ARG(a4),d0
        beq     .blocks
        movea.l d0,a0
        move.l  (a0),d1
        beq     .end
        cmpi.l  #MOST,d1
        bls     .blocks                 ; unsigned: a negative number becomes the most too
        move.l  #MOST,d1
.blocks move.l  d1,V_BLOCKS(a4)
        bsr     init_data

        movea.l V_EXEC(a4),a6
        move.l  568(a6),V_FACTS+F_ECLOCK(a4)
        lea     start(pc),a1
        jsr     TYPE_OF_MEM(a6)
        move.l  d0,V_FACTS+F_MEMORY(a4)
        btst    #0,$129(a6)             ; AttnFlags: a 68000 does not even have movec
        beq     .facts
        lea     sv_facts(pc),a5
        jsr     SUPERVISOR(a6)
        tst.l   V_FACTS+F_IS060(a4)
        beq     .facts
        lea     t_cia(pc),a1
        jsr     OPEN_RESOURCE(a6)
        move.l  d0,V_CIA(a4)
        beq     .facts
        lea     V_INT(a4),a1            ; the timer is asked of the system; its interrupt is never let through
        move.b  #2,8(a1)
        lea     t_name(pc),a0
        move.l  a0,10(a1)
        lea     tk_empty(pc),a0
        move.l  a0,18(a1)
        movea.l d0,a6
        moveq   #0,d0
        jsr     ADD_ICR(a6)
        tst.l   d0
        bne     .facts                  ; another program holds it
        moveq   #1,d0
        move.l  d0,V_FACTS+F_TIMER(a4)
        jsr     ABLE_ICR(a6)

.facts  lea     t_failed(pc),a3
        moveq   #10,d7
        movea.l V_DOS(a4),a6
        move.l  V_ARG+4(a4),d1
        bne     .named
        lea     t_file(pc),a0
        move.l  a0,d1
.named  move.l  #1006,d2                ; MODE_NEWFILE
        jsr     DOS_OPEN(a6)
        move.l  d0,V_FILE(a4)
        beq     .end
        bsr     report
        bsr     both
        bne     .end
        tst.l   V_FACTS+F_TIMER(a4)
        bne     .measure
        lea     t_nothing(pc),a3        ; the text above says why
        moveq   #20,d7
        bra     .end
.measure
        bsr     begin
        moveq   #0,d6
.row    move.l  d6,d0
        bsr     measure
        move.l  d6,d0
        lea     V_TEXT(a4),a5
        bsr     row
        bsr     both
        bne     .end
        movea.l V_EXEC(a4),a6
        moveq   #0,d0
        move.l  #$1000,d1               ; Ctrl-C
        jsr     SET_SIGNAL(a6)
        btst    #12,d0
        bne     .stop
        addq.l  #1,d6
        cmpi.l  #ROWS,d6
        bne     .row
        lea     t_done(pc),a3
        moveq   #0,d7
        bra     .last
.stop   lea     t_stopped(pc),a3
.last   movea.l a3,a0                   ; the file ends with the last line too
        lea     V_TEXT(a4),a5
        bsr     say
        move.l  a5,d0
        lea     V_TEXT(a4),a0
        sub.l   a0,d0
        move.l  V_FILE(a4),d1
        bsr     write
        beq     .end
        lea     t_failed(pc),a3
        moveq   #10,d7

.end    tst.l   V_FACTS+F_TIMER(a4)
        beq     .notimer
        movea.l V_CIA(a4),a6
        lea     V_INT(a4),a1
        moveq   #0,d0
        jsr     REM_ICR(a6)
.notimer
        movea.l V_DOS(a4),a6
        move.l  V_FILE(a4),d1
        beq     .nofile
        jsr     DOS_CLOSE(a6)
.nofile movea.l a3,a0
        lea     V_TEXT(a4),a5
        bsr     say
        move.l  a5,d0
        lea     V_TEXT(a4),a0
        sub.l   a0,d0
        move.l  V_OUT(a4),d1
        bsr     write
        move.l  V_ARGS(a4),d1
        beq     .noargs
        jsr     FREE_ARGS(a6)
.noargs movea.l a6,a1
        movea.l V_EXEC(a4),a6
        jsr     CLOSE_LIBRARY(a6)

.out    move.l  V_WBMSG(a4),d2
        beq     .back
        jsr     FORBID(a6)              ; the Workbench must not unload us before we are gone
        movea.l d2,a1
        jsr     REPLY_MSG(a6)
.back   move.l  d7,d0
        movem.l (sp)+,d2-d7/a2-a6
        rts

; d0 bytes of V_TEXT to the shell and to the file -> not equal: the file did not take them all
both:   move.l  d0,-(sp)
        move.l  V_OUT(a4),d1
        bsr     write
        move.l  (sp)+,d0
        move.l  V_FILE(a4),d1
; d0 bytes of V_TEXT to the file handle d1 -> not equal: not all
write:  movem.l d2-d3/a6,-(sp)
        movea.l V_DOS(a4),a6
        move.l  d0,d3
        lea     V_TEXT(a4),a0
        move.l  a0,d2
        jsr     DOS_WRITE(a6)
        cmp.l   d3,d0
        movem.l (sp)+,d2-d3/a6          ; movem keeps the flags
        rts

; The samples every block starts from: longs up to 2^20, words up to 4096.
init_data:
        move.l  d2,-(sp)
        lea     V_PLONG(a4),a0
        lea     V_PWORD(a4),a1
        move.l  #12345,d0
        move.w  #SAMPLES-1,d1
.next   mulu.l  #1664525,d0
        add.l   #1013904223,d0
        move.l  d0,d2
        asr.l   #8,d2
        asr.l   #3,d2
        move.l  d2,(a0)+
        asr.l   #8,d2
        move.w  d2,(a1)+
        dbf     d1,.next
        move.l  (sp)+,d2
        rts

; ---- supervisor mode ----

; Only a 68060 has the register pcr; another processor takes the vector of an illegal instruction (as tg_head.s asks).
sv_facts:
        ori.w   #$0700,sr
        movem.l d0-d7/a0-a6,-(sp)
        lea     vars(pc),a4
        lea     V_FACTS(a4),a2
        movec   vbr,a5
        move.l  $10(a5),d1
        lea     .none(pc),a1
        move.l  a1,$10(a5)
        movea.l sp,a1
        moveq   #0,d0
        movec   pcr,d0
.none   movea.l a1,sp
        move.l  d1,$10(a5)
        move.l  d0,F_PCR(a2)
        swap    d0
        andi.w  #$fffe,d0               ; 0430: 68060. 0431: one without FPU
        cmpi.w  #$0430,d0
        bne   .done
        moveq   #1,d0
        move.l  d0,F_IS060(a2)
        movec   cacr,d0
        move.l  d0,F_CACR(a2)
        movec   tc,d0
        move.l  d0,F_TC(a2)
        movec   urp,d0
        move.l  d0,F_URP(a2)
        movec   srp,d0
        move.l  d0,F_SRP(a2)
        movec   dtt0,d0
        move.l  d0,F_DTT0(a2)
        movec   dtt1,d0
        move.l  d0,F_DTT1(a2)
        movec   itt0,d0
        move.l  d0,F_ITT0(a2)
        movec   itt1,d0
        move.l  d0,F_ITT1(a2)

        move.l  F_PCR(a2),d0            ; the FPU: a 0430 whose PCR does not switch it off, and then one instruction,
        btst    #16,d0                  ; with the vector of a refused one (line F) taken for that moment
        bne   .nofpu0
        btst    #1,d0
        bne   .nofpu0
        move.l  $2c(a5),d1
        lea     .nofpu(pc),a1
        move.l  a1,$2c(a5)
        movea.l sp,a1
        fmove.l fpcr,d0
        moveq   #1,d0
        move.l  d0,F_FPU(a2)
.nofpu  movea.l a1,sp
        move.l  d1,$2c(a5)
.nofpu0
        moveq   #4,d0                   ; the cache mode of our memory; a table that cannot be read leaves "not known"
        move.l  d0,F_MODE(a2)
        move.l  d0,F_MODE+8(a2)
        move.l  $08(a5),d6
        lea     .walked(pc),a1
        move.l  a1,$08(a5)
        movea.l sp,a3
        movea.l a2,a0
        lea     V_STATE(a4),a1
        move.l  a1,d0
        bsr   tk_mode
        movem.l d0-d1,F_MODE(a2)
        movea.l a2,a0
        lea     V_WORK(a4),a1
        move.l  a1,d0
        bsr   tk_mode
        movem.l d0-d1,F_MODE+8(a2)
.walked movea.l a3,sp
        move.l  d6,$08(a5)
.done   movem.l (sp)+,d0-d7/a0-a6
        rte

; a0 = facts, d0 = an address -> d0 = how the data cache treats it in supervisor mode, where the kernels run:
; 0 write-through, 1 copyback, 2 not cached exact, 3 not cached inexact, 4 no valid page. d1 = where it is from:
; 0 DTT0, 1 DTT1, 2 the page table, 3 the default of the translation control. As the 68060 Manual, section 4.
tk_mode:
        movem.l d2-d4/a1,-(sp)
        moveq   #0,d1
        lea     F_DTT0(a0),a1
.ttr    move.l  (a1)+,d2
        tst.w   d2                      ; on?
        bpl   .other
        btst    #14,d2                  ; for both modes, or for supervisor mode?
        bne   .mine
        btst    #13,d2
        beq   .other
.mine   move.l  d2,d4
        lsl.l   #8,d4                   ; bits that do not count
        not.l   d4
        move.l  d0,d3
        eor.l   d2,d3
        and.l   d4,d3
        andi.l  #$ff000000,d3
        bne   .other
        lsr.l   #5,d2
        bra   .mode2
.other  addq.l  #1,d1
        cmpi.w  #2,d1
        bne   .ttr
        move.l  F_TC(a0),d2
        btst    #15,d2
        bne   .walk
        moveq   #3,d1                   ; translation is off: the default, bits 9 and 8
        lsr.l   #8,d2
.mode2  moveq   #3,d0
        and.l   d2,d0
        bra   .out
.walk   move.l  F_SRP(a0),d3
        andi.l  #$fffffe00,d3
        movea.l d3,a1
        move.l  d0,d3
        rol.l   #7,d3
        andi.l  #$7f,d3
        move.l  (a1,d3.l*4),d3
        btst    #1,d3
        beq   .bad
        andi.l  #$fffffe00,d3
        movea.l d3,a1
        move.l  d0,d3
        swap    d3
        lsr.l   #2,d3
        andi.l  #$7f,d3
        move.l  (a1,d3.l*4),d3
        btst    #1,d3
        beq   .bad
        move.l  d0,d4
        lsr.l   #8,d4
        lsr.l   #4,d4
        btst    #14,d2                  ; pages of 8 KB?
        bne   .big
        andi.l  #$ffffff00,d3
        andi.l  #$3f,d4
        bra   .page
.big    andi.l  #$ffffff80,d3
        lsr.l   #1,d4
        andi.l  #$1f,d4
.page   movea.l d3,a1
        move.l  (a1,d4.l*4),d3
        moveq   #3,d4
        and.l   d3,d4
        beq   .bad
        cmpi.w  #2,d4                   ; the descriptor lies elsewhere
        bne   .here
        andi.l  #$fffffffc,d3
        movea.l d3,a1
        move.l  (a1),d3
        moveq   #3,d4
        and.l   d3,d4
        beq   .bad
        cmpi.w  #2,d4
        beq   .bad
.here   lsr.l   #5,d3
        moveq   #3,d0
        and.l   d3,d0
        bra   .out
.bad    moveq   #4,d0
.out    movem.l (sp)+,d2-d4/a1
        rts

; Timer A of CIA B is ours: stopped and full. The doubles are made of the longs.
begin:  movem.l d0-d1/a0-a1,-(sp)
        lea     $bfd000,a0
        move.b  $e00(a0),d0
        andi.b  #$c0,d0
        move.b  d0,V_KEEP(a4)
        move.b  d0,$e00(a0)
        st      $400(a0)
        st      $500(a0)
        tst.l   V_FACTS+F_FPU(a4)
        beq     .ints
        lea     V_PLONG(a4),a0
        lea     V_PDBL(a4),a1
        move.w  #SAMPLES-1,d0
.double fmove.l (a0)+,fp0
        fmove.d fp0,(a1)+
        dbf     d0,.double
.ints   movem.l (sp)+,d0-d1/a0-a1
        rts

; d0 = the row: its kernel, V_BLOCKS times. AmigaOS runs between the blocks.
measure:
        movem.l d0-d7/a0-a6,-(sp)
        lea     $bfd000,a3
        move.b  V_KEEP(a4),d7
        moveq   #1,d5                   ; 0 warm, 1 cold
        and.l   d0,d5
        move.l  d0,d1
        lsl.l   #4,d1
        lea     V_RESULTS(a4),a6
        adda.l  d1,a6
        lsr.l   #1,d0
        lea     ktab(pc),a5
        lea     (a5,d0.l*8),a5
        clr.l   12(a6)
        tst.w   4(a5)
        beq     .run
        tst.l   V_FACTS+F_FPU(a4)
        beq     .skip
.run    addq.l  #1,12(a6)
        move.l  V_BLOCKS(a4),d6
        bsr     one                     ; one that does not count: the code and the data are in the caches after it
.block  bsr     one
        subq.l  #1,d6
        lea     V_STEPS(a4),a0
        move.w  d0,(a0,d6.l*2)
        tst.l   d6
        bne     .block

        moveq   #1,d1                   ; put in order, for the middle one
        moveq   #0,d0
.sort   cmp.l   V_BLOCKS(a4),d1
        bhs     .sorted
        move.w  (a0,d1.l*2),d0
        move.l  d1,d2
.down   move.w  -2(a0,d2.l*2),d3
        cmp.w   d3,d0
        bhs     .put
        move.w  d3,(a0,d2.l*2)
        subq.l  #1,d2
        bne     .down
.put    move.w  d0,(a0,d2.l*2)
        addq.l  #1,d1
        bra     .sort
.sorted moveq   #0,d0
        move.w  (a0),d0
        move.l  d0,(a6)
        lsr.l   #1,d1                   ; d1 = the blocks
        move.w  (a0,d1.l*2),d0
        move.l  d0,4(a6)
        move.l  V_BLOCKS(a4),d1
        move.w  -2(a0,d1.l*2),d0
        move.l  d0,8(a6)
.skip   movem.l (sp)+,d0-d7/a0-a6
        rts

; One block of the kernel at a5, from the same samples and the same state every time -> d0 = steps of the timer.
; d5 = 1: both caches are emptied and the branch cache is cleared first. Timer A counts the E clock down from 65535.
; One block with no interrupt, and only for that block (under 20 ms): supervisor mode, which the cache instructions need too.
; The check on the Mac has no system (V_EXEC is 0) and calls span as it is.
one:    tst.l   V_EXEC(a4)
        beq   span
        movem.l a5-a6,-(sp)
        movea.l a5,a2                   ; Supervisor takes a5; span sets a2 only after it has read the row
        movea.l V_EXEC(a4),a6
        lea     sv_span(pc),a5
        jsr     SUPERVISOR(a6)
        movem.l (sp)+,a5-a6
        rts
sv_span:
        ori.w   #$0700,sr
        movea.l a2,a5
        bsr   span
        rte

span:   lea     V_WORK(a4),a1
        movea.l a4,a0
        adda.w  6(a5),a0
        move.w  #SAMPLES*2-1,d0
.copy   move.l  (a0)+,(a1)+
        dbf     d0,.copy
        lea     st_init(pc),a0
        lea     V_STATE(a4),a1
        moveq   #S_SIZE/4-1,d0
.state  move.l  (a0)+,(a1)+
        dbf     d0,.state
        tst.l   d5
        beq   .warm
        cpusha  bc
        movec   cacr,d0
        ori.l   #$00400000,d0
        movec   d0,cacr
.warm   lea     V_WORK(a4),a0
        lea     V_STATE(a4),a1
        lea     ktab(pc),a2
        adda.w  (a5),a2
        move.l  #SAMPLES,d0
        move.b  d7,d1
        ori.b   #$11,d1
        move.b  d1,$e00(a3)             ; load and go
        jsr     (a2)
        move.b  d7,$e00(a3)             ; stopped, so both bytes are of one moment
        moveq   #0,d0
        move.b  $500(a3),d0
        lsl.w   #8,d0
        move.b  $400(a3),d0
        not.w   d0
        rts

; ---- the text ----

; a0 = a text -> the buffer at a5
say:    move.b  (a0)+,(a5)+
        bne   say
        subq.l  #1,a5
        rts

; d0 = a number, right in d1 places
num:    movem.l d2-d3/a1,-(sp)
        lea     V_NUM+12(a4),a1
        clr.b   -(a1)
        moveq   #10,d2
.digit  divul.l d2,d3:d0
        addi.b  #'0',d3
        move.b  d3,-(a1)
        subq.l  #1,d1
        tst.l   d0
        bne   .digit
.pad    tst.l   d1
        ble   .put
        move.b  #' ',(a5)+
        subq.l  #1,d1
        bra   .pad
.put    move.b  (a1)+,(a5)+
        bne   .put
        subq.l  #1,a5
        movem.l (sp)+,d2-d3/a1
        rts

; d0 = a register, as 0x and 8 digits
hex:    movem.l d1-d2,-(sp)
        move.b  #'0',(a5)+
        move.b  #'x',(a5)+
        moveq   #7,d1
.digit  rol.l   #4,d0
        moveq   #15,d2
        and.b   d0,d2
        move.b  t_hex(pc,d2.w),(a5)+
        dbf     d1,.digit
        movem.l (sp)+,d1-d2
        rts
t_hex:  dc.b    '0123456789ABCDEF'

; d0 x d1 / d2, in 32 bits when the result and (d2 - 1) x d1 fit
scale:  move.l  d3,-(sp)
        divul.l d2,d3:d0
        mulu.l  d1,d0
        mulu.l  d1,d3
        divul.l d2,d1:d3
        add.l   d3,d0
        move.l  (sp)+,d3
        rts

; a4 = vars -> d0 = the length of the text at V_TEXT: all that stands above the rows
report: movem.l d2-d7/a2-a6,-(sp)
        lea     V_TEXT(a4),a5
        lea     V_FACTS(a4),a2
        lea     t_head(pc),a0
        bsr   say
        tst.l   F_IS060(a2)
        bne   .is060
        lea     t_not060(pc),a0
        bsr   say
        bra   .end
.is060  lea     t_cpu(pc),a0
        bsr   say
        move.l  F_PCR(a2),d0
        lsr.l   #8,d0
        andi.l  #255,d0
        moveq   #1,d1
        bsr   num
        lea     t_pcr(pc),a0
        bsr   say
        move.l  F_PCR(a2),d0
        bsr   hex
        lea     t_fpu(pc),a0
        tst.l   F_FPU(a2)
        bne   .fpu
        lea     t_nofpu(pc),a0
.fpu    bsr   say
        lea     t_cacr(pc),a0
        bsr   say
        move.l  F_CACR(a2),d0
        bsr   hex
        lea     t_bits(pc),a3           ; a bit of the register, its name
.bit    moveq   #0,d2
        move.b  (a3)+,d2
        beq   .bits
        movea.l a3,a0
        bsr   say
        movea.l a0,a3
        lea     t_on(pc),a0
        move.l  F_CACR(a2),d0
        btst    d2,d0
        bne   .on
        lea     t_off(pc),a0
.on     bsr   say
        bra   .bit
.bits   lea     t_regs(pc),a3           ; TC to ITT1
        lea     F_TC(a2),a6
        moveq   #7-1,d4
.reg    movea.l a3,a0
        bsr   say
        movea.l a0,a3
        move.l  (a6)+,d0
        bsr   hex
        dbf     d4,.reg
        lea     t_state(pc),a0          ; the memory of the kernels
        lea     V_STATE(a4),a1
        lea     F_MODE(a2),a6
        bsr   .where
        lea     t_samples(pc),a0
        lea     V_WORK(a4),a1
        bsr   .where
        lea     t_memory(pc),a0
        bsr   say
        lea     start(pc),a1
        move.l  a1,d0
        bsr   hex
        lea     t_fast(pc),a0
        move.l  F_MEMORY(a2),d0
        btst    #2,d0
        bne   .type
        lea     t_chip(pc),a0
        btst    #1,d0
        bne   .type
        lea     t_unknown(pc),a0
.type   bsr   say
        lea     t_eclock(pc),a0
        bsr   say
        bsr     eclock
        moveq   #1,d1
        bsr   num
        lea     t_hz(pc),a0
        bsr   say
        tst.l   F_TIMER(a2)
        bne   .timed
        lea     t_notimer(pc),a0
        bsr   say
        bra   .end

.timed  lea     t_how(pc),a0
        bsr   say
        move.l  V_BLOCKS(a4),d0
        moveq   #1,d1
        bsr   num
        lea     t_how2(pc),a0
        bsr   say
.end    clr.b   (a5)
        move.l  a5,d0
        lea     V_TEXT(a4),a0
        sub.l   a0,d0
        movem.l (sp)+,d2-d7/a2-a6
        rts

; a0 = its name, a1 = the memory, a6 = its mode and where that is from; a6 goes on
.where  bsr   say
        move.l  a1,d0
        bsr   hex
        move.l  (a6)+,d0
        lea     t_modes(pc),a0
        bsr   .pick
        bsr   say
        move.l  (a6)+,d0
        cmpi.l  #4,-8(a6)
        beq   .line
        lea     t_from(pc),a0
        bsr   .pick
        bsr   say
.line   move.b  #10,(a5)+
        rts

; a0 = texts one after the other, d0 = which -> a0
.pick   tst.l   d0
        beq   .picked
.skip   tst.b   (a0)+
        bne   .skip
        subq.l  #1,d0
        bra   .pick
.picked rts

; d0 = the row, a5 = where its line goes -> d0 = the length of the line, a5 behind it
row:    movem.l d2-d7/a2-a3/a6,-(sp)
        move.l  a5,-(sp)
        move.l  d0,d6
        lea     V_FACTS(a4),a2
        bsr     eclock                  ; d7 = cycles of a 50 MHz processor in 1000 steps of the timer
        move.l  d0,d2
        move.l  #50000000,d0
        move.l  #1000,d1
        bsr     scale
        move.l  d0,d7
        move.l  d6,d0
        lsr.l   #1,d0
        lea     ktab(pc),a0
        adda.w  2(a0,d0.l*8),a0
        movea.l a5,a1
        bsr     say
.name   move.b  #' ',(a5)+
        move.l  a5,d0
        sub.l   a1,d0
        cmpi.w  #24,d0
        blo     .name
        lea     t_warm(pc),a0
        btst    #0,d6
        beq     .way
        lea     t_cold(pc),a0
.way    bsr     say
        lea     V_RESULTS(a4),a6
        move.l  d6,d0
        lsl.l   #4,d0
        adda.l  d0,a6
        lea     t_notrun(pc),a0
        tst.l   12(a6)
        beq     .text
        moveq   #0,d5                   ; lowest, middle, highest
.steps  move.l  (a6,d5.l*4),d0
        moveq   #8,d1
        bsr     num
        addq.l  #1,d5
        cmpi.w  #3,d5
        bne     .steps
        lea     t_none(pc),a0           ; the empty rows are what is taken off the others
        cmpi.w  #2,d6
        blo     .text
        moveq   #1,d4
        and.l   d6,d4
        lsl.l   #4,d4
        move.l  V_RESULTS+4(a4,d4.l),d4 ; the middle of the empty call of the same kind
        moveq   #0,d5
.cycles move.l  (a6,d5.l*4),d0
        sub.l   d4,d0
        bcc     .more
        moveq   #0,d0
.more   move.l  d7,d1
        move.l  #1000,d2
        bsr     scale                   ; cycles of the block
        moveq   #100,d1
        move.l  #SAMPLES,d2
        bsr     scale                   ; of a sample, in hundredths
        moveq   #100,d2
        divul.l d2,d3:d0
        moveq   #7,d1
        bsr     num
        move.b  #'.',(a5)+
        divul.l #10,d2:d3
        addi.b  #'0',d3
        move.b  d3,(a5)+
        addi.b  #'0',d2
        move.b  d2,(a5)+
        addq.l  #1,d5
        cmpi.w  #3,d5
        bne     .cycles
        lea     t_newline(pc),a0
.text   bsr     say
        move.l  a5,d0
        sub.l   (sp)+,d0
        movem.l (sp)+,d2-d7/a2-a3/a6
        rts

; -> d0 = the E clock of this machine, or of a PAL one when the system does not say
eclock: move.l  F_ECLOCK(a2),d0
        bne     .known
        move.l  #709379,d0
.known  rts

; ---- for the check of tk_build.py: it sets the facts, then reads the text ----

host_report:
        lea     vars(pc),a4
        bsr     report
        tst.l   V_FACTS+F_TIMER(a4)
        beq     .end
        lea     V_TEXT(a4),a5
        adda.l  d0,a5
        moveq   #0,d6
.row    move.l  d6,d0
        bsr     row
        addq.l  #1,d6
        cmpi.l  #ROWS,d6
        bne     .row
        move.l  a5,d0
        lea     V_TEXT(a4),a0
        sub.l   a0,d0
.end    rts
host_mode:
        bra     tk_mode
host_measure:
        lea     vars(pc),a4
        bsr     init_data
        bsr     begin
        moveq   #0,d6
.row    move.l  d6,d0
        bsr     measure
        addq.l  #1,d6
        cmpi.l  #ROWS,d6
        bne     .row
        rts

t_cia:          dc.b    'ciab.resource',0
t_dos:          dc.b    'dos.library',0
t_name:         dc.b    'TingKernels',0
t_file:         dc.b    'T:UpRoughTing-Kernels.txt',0
t_template:     dc.b    'BLOCKS/N/K,TO/K',0
t_usage:        dc.b    'Wrong arguments. BLOCKS/N/K,TO/K: blocks a row, 1 to 1024; the text file',10,0
t_done:         dc.b    'Done.',10,0
t_stopped:      dc.b    'Stopped by Ctrl-C.',10,0
t_failed:       dc.b    'Could not write the file.',10,0
t_nothing:      dc.b    'Nothing was timed.',10,0
t_newline:      dc.b    10,0
n_empty:        dc.b    'Empty call',0
n_clock:        dc.b    'Clock check (17)',0
n_int:          dc.b    'Integer exact (today)',0
n_fpu:          dc.b    'FPU exact',0
n_dbl:          dc.b    'FPU double',0
n_w16:          dc.b    '16 bit, Hybrid style',0
t_head:         dc.b    'Up Rough Ting: four kernels of one filter stage, measured on this machine',10,0
t_not060:       dc.b    'Processor: not a 68060. Nothing was measured and no FPU instruction ran.',10,0
t_cpu:          dc.b    'Processor: 68060 revision ',0
t_pcr:          dc.b    ', PCR ',0
t_fpu:          dc.b    10,'FPU: present. The PCR does not switch it off and an FPU instruction ran.',10,0
t_nofpu:        dc.b    10,'FPU: none, or switched off in the PCR. No FPU kernel ran.',10,0
t_cacr:         dc.b    'Cache control register ',0
t_bits:         dc.b    31,': data cache ',0,29,', store buffer ',0,15,', instruction cache ',0,23,', branch cache ',0,0
t_on:           dc.b    'on',0
t_off:          dc.b    'off',0
t_regs:         dc.b    10,'Translation: TC ',0,' URP ',0,' SRP ',0,10,'Transparent: DTT0 ',0,' DTT1 ',0,' ITT0 ',0,' ITT1 ',0
t_state:        dc.b    10,'State of the filter at ',0
t_samples:      dc.b    'Samples at ',0
t_modes:        dc.b    ': copyback no, write-through',0,': copyback yes',0,': not cached, exact',0,': not cached, inexact',0
                dc.b    ': cache mode not known, no valid page was found',0
t_from:         dc.b    ' (from transparent register DTT0)',0,' (from transparent register DTT1)',0
                dc.b    ' (from the page table of supervisor mode, where the kernels run)',0
                dc.b    ' (translation is off: the default of the translation control)',0
t_memory:       dc.b    'Program at ',0
t_fast:         dc.b    ', fast memory',10,0
t_chip:         dc.b    ', CHIP MEMORY: the times below are not those of fast memory',10,0
t_unknown:      dc.b    ', memory the system does not list',10,0
t_eclock:       dc.b    'E clock: ',0
t_hz:           dc.b    ' Hz',10,0
t_notimer:      dc.b    'Timer A of CIA B is in use by another program: nothing was timed.',10,0
t_how:          dc.b    10,'A block is 572 samples. Each row: ',0
t_how2:         dc.b    ' blocks, each timed alone by timer A of CIA B (1 step = 1 turn of the E clock),',10
                dc.b    'interrupts off, the same samples and state every block. Warm: the same block ran just before.',10
                dc.b    'Cold: both caches emptied and the branch cache cleared before every block.',10
                dc.b    'Lowest, middle and highest block. Cycles: of a 50 MHz processor, the middle empty call taken off.',10
                dc.b    'Clock check: 17 cycles a sample by the Manual, so 17 here means the processor runs at 50 MHz.',10,10
                dc.b    '                               Steps of a block:         Cycles a sample:',10
                dc.b    'Kernel                  Caches  Lowest  Middle Highest    Lowest    Middle   Highest',10,0
t_warm:         dc.b    'warm  ',0
t_cold:         dc.b    'cold  ',0
t_notrun:       dc.b    '  not run: no FPU',10,0
t_none:         dc.b    '         -',10,0

        cnop    0,16
vars:   ds.b    V_SIZE

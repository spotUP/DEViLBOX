; timing.s - measuring disk 1: what each loop of the core costs on this machine, against amiga-hybrid/cost-table.json.
; Built by tools/amiga-hybrid-measure-disks.py, which makes the rows, the text pages, the song and fields.i, and
; defines IMG_BASE, CHIP_BASE, CORE_LEN, IMG_SIZE, ROWS, PAGES and TEXT_SECTORS.
;
; The program copies itself, the core and its work memory to fast memory, as the player does, and runs there: PC relative.
; A row times whole calls of hy_mix_block with two CIA-B timers in a row; the cost of a voice is the row minus
; the same row without it. Interrupts are masked, four silent channels keep Paula's DMA as in the player, and
; the screen DMA is off, so the background colour is the sign of life.
; First as the machine booted, then on a 68040 or 68060 once more with every cache on. After that the system gets its
; registers back, writes the result over the file Results.txt of this disk, and the pages stay on the screen.

ExecSuperState  equ     -150
ExecUserState   equ     -156
ExecAllocMem    equ     -198
ExecDoIO        equ     -456
ExecCacheClearU equ     -636
IO_COMMAND      equ     28
IO_ERROR        equ     31
IO_LENGTH       equ     36
IO_DATA         equ     40
IO_OFFSET       equ     44
CMD_READ        equ     2
CMD_WRITE       equ     3
CMD_UPDATE      equ     4
CMD_CLEAR       equ     5
TD_MOTOR        equ     9
ECLOCK          equ     709379          ; Hz, PAL
BLOCK           equ     572
HY_INIT         equ     4
HY_MIX_BLOCK    equ     8
HY_NOTE_ON      equ     12

SCREEN          equ     CHIP_BASE
COPPER          equ     CHIP_BASE+$5000
SILENCE         equ     CHIP_BASE+$5100
CHIPOUT         equ     CHIP_BASE+$5800
TEXT            equ     CHIP_BASE+$6800
READBACK        equ     CHIP_BASE+$a800

                rsreset                 ; a row of rows.bin
r_calc          rs.l    4               ; calculated, cycles x 100: 68060, 68040, 68030, 68020; -1 = none
r_text          rs.l    1               ; its line in the text
r_items         rs.l    1               ; reads, writes or turns of a small loop
r_type          rs.w    1               ; 0 mixer, 1 small loop
r_base          rs.w    1               ; the row to take off, -1 = none
r_div           rs.w    1               ; and what is left is for so many
r_inst          rs.w    1               ; instrument, or number of the small loop
r_voices        rs.w    1
r_flags         rs.w    1               ; song header
r_switches      rs.w    1
r_chip          rs.w    1               ; 1 = output to chip memory
r_sizeof        rs.b    0

                rsreset                 ; a5
v_io            rs.l    1
v_exec          rs.l    1
v_work          rs.l    1
v_out           rs.l    1
v_end           rs.l    1
v_sys           rs.l    1
v_cpu           rs.l    1               ; 0 68060, 1 68040, 2 68030, 3 68020
v_pcr           rs.l    1
v_cacr          rs.l    1               ; as booted
v_dtt           rs.l    2
v_clock         rs.l    1               ; Hz
v_blocks        rs.l    1               ; blocks per row
v_pass          rs.l    1
v_songsum       rs.l    2               ; percent x 100 per pass
v_songmax       rs.l    2
v_raw           rs.l    2*ROWS          ; cycles x 100 per sample or item, pass after pass
v_dma           rs.w    1
v_ints          rs.w    1
v_cra           rs.b    1
v_crb           rs.b    1
v_tt            rs.w    1               ; the transparent translation registers are ours
v_len           rs.b    0
VARS            equ     (v_len+31)&~15

        section image,code
        org     IMG_BASE
_start:
        bra.w   start
file_disk:      dc.l 0                  ; +4, the builder writes where Results.txt lies

start:  cmp.w   #37,20(a6)
        blo.w   cannot
        btst    #1,297(a6)              ; AttnFlags: 68020
        beq.w   cannot
        lea     song,a2
        move.b  #$1f,$19(a2)            ; every effect, both output modes: the most memory
        moveq   #0,d7
        bsr.w   grow
        move.w  #1,6(a2)
        bsr.w   grow
        lea     song2,a2
        bsr.w   grow
        cmp.l   #$8400,d7               ; the table rows read 32 KB of it
        bhs.s   .enough
        move.l  #$8400,d7
.enough move.l  d7,d0
        add.l   #VARS+IMG_SIZE+BLOCK*4+64,d0
        move.l  d0,d6
        moveq   #0,d1
        jsr     ExecAllocMem(a6)
        tst.l   d0
        beq.w   cannot
        add.l   #15,d0
        and.w   #-16,d0
        movea.l d0,a4                   ; variables, image, output, work
        add.l   d0,d6
        lea     VARS(a4),a3
        lea     _start,a0
        movea.l a3,a1
        move.l  #IMG_SIZE/4,d0
.copy   move.l  (a0)+,(a1)+
        subq.l  #1,d0
        bne.s   .copy
        move.l  a5,v_io(a4)
        move.l  a6,v_exec(a4)
        move.l  a1,v_out(a4)
        lea     BLOCK*4+15(a1),a1
        move.l  a1,d0
        and.w   #-16,d0
        move.l  d0,v_work(a4)
        move.l  d6,v_end(a4)
        movea.l a4,a5
        jsr     ExecCacheClearU(a6)
        jmp     main-_start(a3)

grow:   movea.l a2,a0
        jsr     core                    ; hy_size
        add.l   #31,d0
        cmp.l   d0,d7
        bhs.s   .rts
        move.l  d0,d7
.rts    rts

cannot: move.w  #$0606,$dff180
        bra.s   cannot

main:   movea.l v_exec(a5),a6
        jsr     ExecSuperState(a6)
        move.l  d0,v_sys(a5)
        move.w  #$2700,sr
        lea     CUSTOM,a6
        move.w  $002(a6),v_dma(a5)
        move.w  $01c(a6),v_ints(a5)
        move.b  $bfde00,v_cra(a5)
        move.b  $bfdf00,v_crb(a5)
        move.w  #$7fff,$09a(a6)
        bsr.w   find_cpu
        moveq   #50,d0
        cmp.l   #1,v_cpu(a5)
        bls.s   .fast
        moveq   #10,d0
.fast   move.l  d0,v_blocks(a5)

        move.w  #$7fff,$096(a6)
        bsr.w   screen_on
        lea     text_wait(pc),a0
        moveq   #0,d0
        moveq   #16,d1
        bsr.w   draw_text
        move.w  #200-1,d2
.read   bsr.w   next_frame
        dbf     d2,.read
        move.w  #$0380,$096(a6)
        move.w  #$0200,$100(a6)

        lea     $0a0(a6),a0             ; Paula as in the player, but silent
        moveq   #4-1,d1
.chan   move.l  #SILENCE,(a0)
        move.w  #BLOCK/2,$4(a0)
        move.w  #124,$6(a0)
        clr.w   $8(a0)
        lea     $10(a0),a0
        dbf     d1,.chan
        move.w  #$820f,$096(a6)

        bsr.w   caches_on               ; the clock needs its loop in the cache
        bsr.w   find_clock
        bsr.w   caches_back
        clr.l   v_pass(a5)
        bsr.w   all_rows
        cmp.l   #1,v_cpu(a5)
        bhi.s   .measured
        move.l  #1,v_pass(a5)
        bsr.w   caches_on
        bsr.w   all_rows
        bsr.w   caches_back
.measured
        lea     CUSTOM,a6
        move.w  #$000f,$096(a6)
        move.b  v_cra(a5),$bfde00
        move.b  v_crb(a5),$bfdf00
        move.w  #$7fff,$09c(a6)
        move.w  v_dma(a5),d0
        or.w    #$8000,d0
        move.w  d0,$096(a6)
        move.w  v_ints(a5),d0
        or.w    #$c000,d0
        move.w  d0,$09a(a6)
        movea.l v_exec(a5),a6
        move.l  v_sys(a5),d0
        jsr     ExecUserState(a6)

        bsr.w   fill_text
        bsr.w   write_file
        lea     CUSTOM,a6
        move.w  #$7fff,$09a(a6)
        move.w  #$7fff,$096(a6)
        bsr.w   screen_on
        moveq   #0,d7
.page   move.l  d7,d0
        mulu.w  #16*LINE,d0
        lea     TEXT,a0
        adda.l  d0,a0
        moveq   #0,d0
        moveq   #16,d1
        bsr.w   draw_text
        move.l  #'PLAY',$400.w
        move.l  d7,$404.w
        bsr.w   wait_click
        addq.w  #1,d7
        cmp.w   #PAGES,d7
        blo.s   .page
        moveq   #0,d7
        bra.s   .page

; ---- the processor, its clock and its caches

; A control register the processor does not have ends in the illegal instruction exception, and the instruction is skipped.
find_cpu:
        movec   vbr,a0
        move.l  $10(a0),-(sp)
        lea     .missing(pc),a1
        move.l  a1,$10(a0)
        movec   cacr,d0
        move.l  d0,v_cacr(a5)
        moveq   #0,d2
        moveq   #0,d1
        dc.w    $4e7a,$0808             ; movec pcr,d0: 68060
        tst.l   d1
        bne.s   .no060
        move.l  d0,v_pcr(a5)
        bra.s   .found
.no060  moveq   #1,d2
        moveq   #0,d1
        dc.w    $4e7a,$0003             ; movec tc,d0: 68040
        tst.l   d1
        beq.s   .found
        moveq   #2,d2
        move.l  v_cacr(a5),d0
        move.l  d0,d1
        bset    #8,d1                   ; the data cache: 68030
        movec   d1,cacr
        movec   cacr,d1
        movec   d0,cacr
        btst    #8,d1
        bne.s   .found
        moveq   #3,d2
.found  move.l  d2,v_cpu(a5)
        move.l  (sp)+,$10(a0)
        rts
.missing
        moveq   #-1,d1
        addq.l  #4,2(sp)
        rte

; Every cache on. Fast memory gets copyback, and the low 16 MB, where chip memory and the registers are, are not
; cached at all: only when the memory is not in there itself and no 68040/68060 library runs its own MMU tables.
caches_on:
        cmp.l   #1,v_cpu(a5)
        bhi.w   .old
        dc.w    $f4f8                   ; cpusha bc
        nop
        dc.w    $4e7a,$0003             ; movec tc,d0
        btst    #15,d0
        bne.s   .switch
        move.l  a5,d0
        move.l  v_end(a5),d1
        eor.l   d0,d1
        moveq   #24,d2
        lsr.l   d2,d0
        lsr.l   d2,d1
        moveq   #0,d2
.mask   tst.l   d1
        beq.s   .masked
        lsr.l   #1,d1
        add.l   d2,d2
        addq.l  #1,d2
        bra.s   .mask
.masked move.l  d2,d1
        not.l   d1
        and.l   d1,d0                   ; the first 16 MB of the area, d2 = the mask over it
        beq.s   .switch
        move.w  #1,v_tt(a5)
        lsl.l   #8,d0
        or.l    d2,d0
        swap    d0
        move.w  #$c020,d0
        move.l  d0,d1
        dc.w    $4e7a,$0006             ; movec dtt0,d0
        move.l  d0,v_dtt(a5)
        dc.w    $4e7a,$0007
        move.l  d0,v_dtt+4(a5)
        move.l  #$0000c040,d0
        dc.w    $4e7b,$0006
        dc.w    $4e7b,$1007             ; movec d1,dtt1
.switch move.l  #$80008000,d0
        tst.l   v_cpu(a5)
        bne.s   .set
        move.l  v_pcr(a5),d0
        bset    #0,d0                   ; two instructions at a time
        dc.w    $4e7b,$0808
        move.l  #$a0c08000,d0           ; data, store buffer, branch (cleared first), instruction
.set    movec   d0,cacr
        nop
        rts
.old    movec   cacr,d0
        or.w    #$0009,d0
        movec   d0,cacr
        rts

caches_back:
        move.l  v_cacr(a5),d0
        cmp.l   #1,v_cpu(a5)
        bhi.s   .old
        dc.w    $f4f8
        nop
        tst.w   v_tt(a5)
        beq.s   .registers
        move.l  v_dtt(a5),d0
        dc.w    $4e7b,$0006
        move.l  v_dtt+4(a5),d0
        dc.w    $4e7b,$0007
.registers
        move.l  v_cacr(a5),d0
        tst.l   v_cpu(a5)
        bne.s   .set
        move.l  v_pcr(a5),d0
        dc.w    $4e7b,$0808
        move.l  v_cacr(a5),d0
        bset    #22,d0
.set    movec   d0,cacr
        nop
        rts
.old    or.w    #$0808,d0
        movec   d0,cacr
        rts

flush:  cmp.l   #1,v_cpu(a5)
        bhi.s   .old
        dc.w    $f4f8
        nop
        rts
.old    movec   cacr,d0
        or.w    #$0808,d0
        movec   d0,cacr
        rts

; 50 additions that wait for each other: one cycle each on a 68060 and 68040, two on a 68030 and 68020
find_clock:
        move.l  #40000,d2
        bsr.w   timer_start
.long   rept    100
        add.l   d1,d1
        endr
        subq.l  #1,d2
        bne     .long
        bsr.w   timer_stop
        move.l  d0,d3
        move.l  #40000,d2
        bsr.w   timer_start
.short  rept    50
        add.l   d1,d1
        endr
        subq.l  #1,d2
        bne     .short
        bsr.w   timer_stop
        sub.l   d0,d3
        move.l  d3,d2
        move.l  #40000*50,d0
        cmp.l   #1,v_cpu(a5)
        bls.s   .single
        add.l   d0,d0
.single move.l  #ECLOCK,d1
        bsr.w   muldiv
        move.l  d0,v_clock(a5)
        rts

timer_start:
        clr.b   $bfde00
        clr.b   $bfdf00
        st      $bfd400
        st      $bfd500
        st      $bfd600
        st      $bfd700
        move.b  #$51,$bfdf00            ; B counts what A has finished
        move.b  #$11,$bfde00
        rts

; d0 = ticks of the E clock since timer_start
timer_stop:
        clr.b   $bfde00
        move.b  $bfd700,d0
        lsl.w   #8,d0
        move.b  $bfd600,d0
        swap    d0
        move.b  $bfd500,d0
        lsl.w   #8,d0
        move.b  $bfd400,d0
        not.l   d0
        rts

; d0 = d0 x d1 / d2 with 64 bits between: the 68060 has no 64-bit multiply and divide
muldiv: movem.l d1/d3-d7,-(sp)
        move.l  d0,d3
        move.l  d0,d4
        swap    d4
        move.l  d1,d5
        swap    d5
        mulu.w  d1,d0
        mulu.w  d4,d1
        mulu.w  d5,d4
        mulu.w  d3,d5
        add.l   d5,d1
        bcc.s   .nocarry
        add.l   #$10000,d4
.nocarry
        moveq   #0,d3
        swap    d1
        move.w  d1,d3
        clr.w   d1
        add.l   d1,d0
        addx.l  d3,d4
        moveq   #32-1,d7
.bit    add.l   d0,d0
        addx.l  d4,d4
        bcs.s   .take
        cmp.l   d2,d4
        blo.s   .next
.take   sub.l   d2,d4
        addq.l  #1,d0
.next   dbf     d7,.bit
        movem.l (sp)+,d1/d3-d7
        rts

; ---- the measurements

all_rows:
        lea     rows(pc),a4
        moveq   #0,d7
.row    move.w  d7,d0
        mulu.w  #$0013,d0
        and.w   #$0077,d0
        move.w  d0,CUSTOM+$180
        tst.w   r_type(a4)
        bne.s   .small
        bsr.w   mixer_row
        bra.s   .cycles
.small  bsr.w   small_loop
; d0 = ticks, d6 = samples or items
.cycles move.l  v_clock(a5),d1
        move.l  #ECLOCK,d2
        bsr.w   muldiv
        moveq   #100,d1
        move.l  d6,d2
        bsr.w   muldiv
        move.l  v_pass(a5),d1
        mulu.w  #ROWS,d1
        add.l   d7,d1
        lea     v_raw(a5),a0
        move.l  d0,(a0,d1.l*4)
        lea     r_sizeof(a4),a4
        addq.l  #1,d7
        cmp.w   #ROWS,d7
        blo.s   .row
        bra.w   whole_song

mixer_row:
        lea     song(pc),a2
        move.w  r_flags(a4),6(a2)
        move.b  r_switches+1(a4),$19(a2)
        lea     core(pc),a3
        movea.l a2,a0
        movea.l v_work(a5),a1
        jsr     HY_INIT(a3)
        moveq   #0,d5
.note   cmp.w   r_voices(a4),d5
        bhs.s   .noted
        movea.l v_work(a5),a0
        move.l  d5,d0
        moveq   #0,d1
        move.w  r_inst(a4),d1
        moveq   #49,d2
        jsr     HY_NOTE_ON(a3)
        addq.l  #1,d5
        bra.s   .note
.noted  movea.l v_out(a5),a1
        tst.w   r_chip(a4)
        beq.s   .memory
        lea     CHIPOUT,a1
.memory move.l  a4,-(sp)
        lea     BLOCK(a1),a2
        lea     BLOCK(a2),a3
        lea     BLOCK(a3),a4
        moveq   #4,d5
        bsr.s   mix_blocks              ; the caches and the delay lines fill
        bsr.w   timer_start
        move.l  v_blocks(a5),d5
        bsr.s   mix_blocks
        bsr.w   timer_stop
        movea.l (sp)+,a4
        move.l  v_blocks(a5),d6
        mulu.w  #BLOCK,d6
        rts

; d5 = blocks, a1 to a4 = buffers
mix_blocks:
        movem.l a1/a6,-(sp)
        lea     core(pc),a6
        lea     HY_MIX_BLOCK(a6),a6
.block  movea.l v_work(a5),a0
        movea.l (sp),a1
        jsr     (a6)
        subq.l  #1,d5
        bne.s   .block
        movem.l (sp)+,a1/a6
        rts

small_loop:
        move.l  r_items(a4),d6
        move.w  r_inst(a4),d0
        beq.s   .empty
        subq.w  #2,d0
        blt.s   .chip
        beq.s   .fast
        movea.l v_work(a5),a0           ; reads 16 bytes apart, a cache line each
        subq.w  #1,d0
        beq.s   .cold
        moveq   #1,d3                   ; 4 KB: it fits the cache of a 68040 and 68060
        bsr.s   .reads
        bsr.w   timer_start
        moveq   #8,d3
        bsr.s   .reads
        bra.w   timer_stop
.reads  movea.l v_work(a5),a0
        moveq   #32,d2
        bsr.s   read_lines
        subq.l  #1,d3
        bne.s   .reads
        rts
.cold   bsr.w   flush
        bsr.w   timer_start
        move.l  #256,d2
        bsr.s   read_lines
        bra.w   timer_stop

.empty  move.l  d6,d2
        bsr.w   timer_start
.turn   subq.l  #1,d2
        bne.s   .turn
        bra.w   timer_stop

.chip   lea     CHIPOUT,a1
        bra.s   .write
.fast   movea.l v_out(a5),a1
.write  move.l  d6,d2
        lsr.l   #6,d2                   ; 64 longwords, again and again
        bsr.w   timer_start
.again  movea.l a1,a0
        moveq   #8,d3
.eight  rept    8
        move.l  d1,(a0)+
        endr
        subq.l  #1,d3
        bne.s   .eight
        subq.l  #1,d2
        bne.s   .again
        bra.w   timer_stop

; d2 times 8 reads
read_lines:
        move.w  (a0),d1
        move.w  16(a0),d1
        move.w  32(a0),d1
        move.w  48(a0),d1
        move.w  64(a0),d1
        move.w  80(a0),d1
        move.w  96(a0),d1
        move.w  112(a0),d1
        lea     128(a0),a0
        subq.l  #1,d2
        bne.s   read_lines
        rts

; A real song: the average and the longest block, in percent of the time the block plays
whole_song:
        lea     core(pc),a2
        movea.l a2,a3
        adda.l  #song2-core,a2
        movea.l a2,a0
        movea.l v_work(a5),a1
        jsr     HY_INIT(a3)
        moveq   #0,d3
        move.w  8(a2),d3                ; period
        mulu.w  10(a2),d3               ; x block = clocks of a block
        moveq   #0,d4
        move.w  10(a2),d4
        move.l  v_blocks(a5),d5
        mulu.w  #20,d5
        move.l  d5,d6
        moveq   #0,d2                   ; ticks of all
        moveq   #0,d7                   ; of the longest
.block  movea.l v_out(a5),a1
        lea     (a1,d4.l),a2
        lea     (a2,d4.l),a3
        lea     (a3,d4.l),a4
        bsr.w   timer_start
        move.l  d5,-(sp)
        moveq   #1,d5
        bsr.w   mix_blocks
        move.l  (sp)+,d5
        bsr.w   timer_stop
        add.l   d0,d2
        cmp.l   d0,d7
        bhs.s   .shorter
        move.l  d0,d7
.shorter
        subq.l  #1,d5
        bne.s   .block
        move.l  v_pass(a5),d4
        move.l  d2,d0
        move.l  #50000,d1               ; 5 clocks a tick, percent x 100
        move.l  d3,d2
        mulu.l  d6,d2
        bsr.w   muldiv
        lea     v_songsum(a5),a0
        move.l  d0,(a0,d4.l*4)
        move.l  d7,d0
        move.l  d3,d2
        bsr.w   muldiv
        move.l  d0,v_songmax-v_songsum(a0,d4.l*4)
        rts

; ---- the text

fill_text:
        lea     text(pc),a0
        lea     TEXT,a1
        move.w  #PAGES*16*LINE/2-1,d0
.copy   move.w  (a0)+,(a1)+
        dbf     d0,.copy

        lea     TEXT,a3
        moveq   #PAGES-1,d6
.title  move.l  v_cpu(a5),d0
        lea     cpus(pc),a0
        lea     (a0,d0.l*8),a0
        lea     F_cpu(a3),a1
        moveq   #5-1,d1
.name   move.b  (a0)+,(a1)+
        dbf     d1,.name
        move.l  v_clock(a5),d0
        divu.l  #10000,d0
        lea     F_clock(a3),a0
        bsr.w   put_number
        lea     16*LINE(a3),a3
        dbf     d6,.title

        lea     TEXT,a3
        move.l  v_cacr(a5),d0
        lea     F_cacr(a3),a0
        bsr.w   put_hex
        move.l  a5,d0
        lea     F_memory(a3),a0
        bsr.w   put_hex
        move.l  v_cpu(a5),d4
        lsl.w   #2,d4
        lea     F_caches(a3),a2         ; four lines under each other
        moveq   #4-1,d6
.cache  lea     cache_bits(pc),a0
        moveq   #0,d1
        move.b  (a0,d4.w),d1
        cmp.b   #$ff,d1
        beq.s   .nocache
        move.l  v_cacr(a5),d0
        bsr.w   put_switch
.nocache
        addq.w  #1,d4
        lea     LINE(a2),a2
        dbf     d6,.cache
        tst.l   v_cpu(a5)
        bne.s   .not060
        move.l  v_pcr(a5),d0
        moveq   #0,d1
        bsr.w   put_switch
        lea     F_pcr(a3),a0
        bsr.w   put_hex
.not060 cmp.l   #1,v_cpu(a5)
        bhi.s   .notable
        lea     F_copyback(a3),a2
        moveq   #0,d0
        move.w  v_tt(a5),d0
        moveq   #0,d1
        bsr.w   put_switch
        move.l  v_songsum+4(a5),d0
        lea     F_average1(a3),a0
        bsr.w   put_number
        move.l  v_songmax+4(a5),d0
        lea     F_longest1(a3),a0
        bsr.w   put_number
.notable
        move.l  v_songsum(a5),d0
        lea     F_average0(a3),a0
        bsr.w   put_number
        move.l  v_songmax(a5),d0
        lea     F_longest0(a3),a0
        bsr.w   put_number

        lea     rows(pc),a4
        lea     v_raw(a5),a2
        moveq   #0,d7
.row    lea     TEXT,a3
        adda.l  r_text(a4),a3
        move.l  v_cpu(a5),d0
        move.l  r_calc(a4,d0.l*4),d5
        bmi.s   .nocalc
        move.l  d5,d0
        lea     C_CALC(a3),a0
        bsr.w   put_number
.nocalc movea.l a2,a0
        bsr.w   row_value
        lea     C_FIRST(a3),a0
        bsr.w   put_number
        cmp.l   #1,v_cpu(a5)
        bhi.s   .ratio
        lea     ROWS*4(a2),a0
        bsr.w   row_value
        lea     C_SECOND(a3),a0
        bsr.w   put_number
.ratio  tst.l   d5
        ble.s   .norow
        tst.l   d0
        ble.s   .norow
        moveq   #100,d1
        move.l  d5,d2
        bsr.w   muldiv
        lea     C_RATIO(a3),a0
        bsr.w   put_number
.norow  lea     r_sizeof(a4),a4
        addq.l  #1,d7
        cmp.w   #ROWS,d7
        blo.s   .row
        rts

; d0 = cycles x 100 of row d7 from the results at a0
row_value:
        move.l  (a0,d7.l*4),d0
        move.w  r_base(a4),d1
        bmi.s   .alone
        sub.l   (a0,d1.w*4),d0
.alone  moveq   #0,d1
        move.w  r_div(a4),d1
        divs.l  d1,d0
        rts

; d0 = number x 100, a0 = the place after its last digit; d0 stays
put_number:
        movem.l d0-d3,-(sp)
        move.l  d0,d3
        bpl.s   .positive
        neg.l   d0
.positive
        moveq   #0,d2
.digit  divul.l #10,d1:d0
        add.b   #'0',d1
        move.b  d1,-(a0)
        addq.w  #1,d2
        cmp.w   #2,d2
        bne.s   .nopoint
        move.b  #'.',-(a0)
.nopoint
        cmp.w   #3,d2
        blo.s   .digit
        tst.l   d0
        bne.s   .digit
        tst.l   d3
        bpl.s   .done
        move.b  #'-',-(a0)
.done   movem.l (sp)+,d0-d3
        rts

; d0 = longword, a0 = its first digit; d0 stays
put_hex:
        moveq   #8-1,d2
.digit  rol.l   #4,d0
        moveq   #15,d1
        and.w   d0,d1
        move.b  hex(pc,d1.w),(a0)+
        dbf     d2,.digit
        rts
hex:    dc.b    "0123456789ABCDEF"

; bit d1 of d0 as ON or OFF at a2
put_switch:
        btst    d1,d0
        beq.s   .off
        move.b  #'O',(a2)
        move.b  #'N',1(a2)
        move.b  #' ',2(a2)
        rts
.off    move.b  #'O',(a2)
        move.b  #'F',1(a2)
        move.b  #'F',2(a2)
        rts

cpus:   dc.b    "68060   68040   68030   68020   "
cache_bits:                             ; instruction, data, branch, store buffer in CACR
        dc.b    15,31,23,29, 15,31,-1,-1, 0,8,-1,-1, 0,-1,-1,-1

; ---- the file

; Writes the text over the sectors of Results.txt, only when the disk in the drive still holds that text's first line.
write_file:
        movea.l v_exec(a5),a6
        movea.l v_io(a5),a2
        move.w  #CMD_CLEAR,d0
        bsr.w   disk
        lea     READBACK,a0
        move.w  #CMD_READ,d0
        bsr.w   disk
        bne.s   .failed
        lea     text(pc),a0
        lea     READBACK,a1
        moveq   #40/4-1,d0
.mine   cmpm.l  (a0)+,(a1)+
        dbne    d0,.mine
        bne.s   .failed
        lea     TEXT,a0
        move.w  #CMD_WRITE,d0
        bsr.w   disk
        bne.s   .failed
        move.w  #CMD_UPDATE,d0
        bsr.w   disk
        bne.s   .failed
        move.w  #CMD_CLEAR,d0
        bsr.w   disk
        lea     READBACK,a0
        move.w  #CMD_READ,d0
        bsr.w   disk
        bne.s   .failed
        lea     TEXT,a0
        lea     READBACK,a1
        move.w  #TEXT_SECTORS*128-1,d0
.same   cmpm.l  (a0)+,(a1)+
        dbne    d0,.same
        beq.s   .motor
.failed lea     notsaved(pc),a0
        lea     TEXT+F_saved,a1
        moveq   #32-1,d0
.say    move.b  (a0)+,(a1)+
        dbf     d0,.say
.motor  movea.l a2,a1
        move.w  #TD_MOTOR,IO_COMMAND(a1)
        clr.l   IO_LENGTH(a1)
        jmp     ExecDoIO(a6)

; d0 = command, a0 = memory
disk:   movea.l a2,a1
        move.w  d0,IO_COMMAND(a1)
        move.l  a0,IO_DATA(a1)
        move.l  #TEXT_SECTORS*512,IO_LENGTH(a1)
        move.l  file_disk(pc),IO_OFFSET(a1)
        jsr     ExecDoIO(a6)
        tst.b   IO_ERROR(a2)
        rts
notsaved:
        dc.b    "NO. PLEASE TAKE PHOTOS.         "
        even

        include "screen.i"
        include "fields.i"
text_wait:      incbin "wait.txt"
        even
rows:   incbin  "rows.bin"
text:   incbin  "text.txt"
        cnop    0,4
song:   incbin  "song.bin"
        cnop    0,4
core:   incbin  "core.bin"
        cnop    0,4
song2:  incbin  "song2.bin"
        cnop    0,4
        end

; NES cartridge host for an NSF file: the file's own 6502 driver and song data run unchanged at their own addresses,
; called once per frame. Only the DevilBox player screen is ours. Built by tools/build-nes-nsf-player.sh, which cuts
; the screen code out of ../famistudio/player.s (screen-*.inc) so both players share one source.
;
; MMC5 because the driver may own all of $0000-$07FF, $6000-$7FFF and $8000-$FFFF: expansion RAM at $5C00 holds the
; host's variables, the bank switch around the driver calls and the vectors' targets. The host bank is swapped into
; $8000, never $C000-$FFFF, because the DMC fetches samples from there between PLAY calls.
; Zero page $00/$01 is the only driver RAM the screen code uses; the frame handler saves and restores it.
; Build with -D PAL=1 for the 50 Hz cartridge.

HOST = $86                      ; $5114: host code at $8000
SONG = $80                      ; $5114: NSF image at $8000

.segment "HEADER"
.ifdef PAL
    .byte "NES", $1a, 4, 1, $50, $08, 0, 0, $07, 0, 1, 0, 0, 0 ; NES 2.0 mapper 5, 8 KB PRG RAM, PAL
.else
    .byte "NES", $1a, 4, 1, $50, $08, 0, 0, $07, 0, 0, 0, 0, 0
.endif

.segment "ZEROPAGE"
fs_ptr:     .res 2

.segment "XCODE"                ; copied to expansion RAM
x_nmi:                          ; NMI vector
    pha
    lda fs_busy
    bne :+
    pla
    jmp h_frame                 ; the host bank is mapped whenever fs_busy is 0
:   inc fs_late                 ; the driver ran past the frame: call it once more without drawing
    pla
x_irq:
    rti
x_reset:                        ; RESET vector: the console's reset button does not reset the MMC5
    sei
    lda #3
    sta $5100
    lda #HOST
    sta $5114
    jmp h_reset
x_call:                         ; A, X = driver arguments, target in x_target
    sta fs_tmpa
    lda #SONG
    sta $5114
    lda fs_tmpa
    ldy #0
    .byte $20                   ; jsr
x_target: .word 0
    sei
    cld
    lda #HOST
    sta $5114
    rts
x_stubs:    .res 24*7, $60      ; exporter: store + mirror of the driver's volume register writes

.segment "HOSTRAM"
x_sh:       .res 24             ; last writes to $4000-$4017 through x_stubs
x_sh5:      .res 24             ; and to $5000-$5017
fs_busy:    .res 1
fs_late:    .res 1
fs_req:     .res 1              ; restart with song fs_cur
fs_stat:    .res 1              ; $4015 after PLAY
fs_zp:      .res 2
.include "screen-a.inc"

.segment "CODE"
h_init:     .word $8000         ; exporter-patched driver addresses
h_play:     .word $8003
fs_first:   .byte 0             ; first song

h_reset:
    sei
    cld
    ldx #$40
    stx $4017
    ldx #$ff
    txs
    inx
    stx $2000
    stx $2001
    stx $4010
    stx $4015
    lda #$81
    sta $5115
    lda #$82
    sta $5116
    lda #$83
    sta $5117
    lda #2
    sta $5102                   ; PRG RAM writable
    sta $5104                   ; expansion RAM as CPU RAM
    lda #1
    sta $5103
    lda #$50
    sta $5105                   ; horizontal mirroring
    lda #0
    sta $5101
    sta $5113
    sta $5127
    sta $512B
    sta $5130
    sta $5200
    sta $5204
    bit $2002
:   bit $2002
    bpl :-
    ldx #0
    txa
:   sta $5C00,x
    sta $5D00,x
    sta $5E00,x
    sta $5EF0,x
    inx
    bne :-
.assert __XCODE_SIZE__ < 256, lderror, "XCODE must fit one page"
:   lda __XCODE_LOAD__,x
    sta $5C00,x
    inx
    cpx #<__XCODE_SIZE__
    bne :-
:   bit $2002
    bpl :-
    lda #$ff
    ldx #NBARS*BARROWS-1
:   sta fs_shadow,x             ; every cell is drawn once
    dex
    bpl :-
    lda fs_first
    sta fs_cur
    jsr fs_screen_init
h_start:                        ; start song fs_cur the way an NSF player does
    lda #0
    sta $2000                   ; NMI off
    ldx #$ff
    txs
    ldx #$13
:   sta $4000,x
    dex
    bpl :-
    ldx #7
:   sta $5000,x
    dex
    bpl :-
    sta $5015
    sta $4015
    lda #$0f
    sta $4015
    lda #3
    sta $5015
    lda #$40
    sta $4017
    lda #$60                    ; clear $6000-$7FFF
    sta $01
    lda #0
    sta $00
    tay
    ldx #$20
:   sta ($00),y
    iny
    bne :-
    inc $01
    dex
    bne :-
:   sta $0000,x
    sta $0100,x                 ; the stack is empty here
    sta $0200,x
    sta $0300,x
    sta $0400,x
    sta $0500,x
    sta $0600,x
    sta $0700,x
    inx
    bne :-
    ldx #23
:   sta x_sh,x
    sta x_sh5,x
    dex
    bpl :-
    lda #$30                    ; constant volume 0 until the driver writes
    sta x_sh
    sta x_sh+4
    sta x_sh+12
    sta x_sh5
    sta x_sh5+4
    lda h_init
    sta x_target
    lda h_init+1
    sta x_target+1
.ifdef PAL
    ldx #1
.else
    ldx #0
.endif
    lda fs_cur
    jsr x_call
    lda h_play
    sta x_target
    lda h_play+1
    sta x_target+1
    bit $2002                   ; sprites, through $2004: a driver's init may have cleared $4014 with the rest of the APU
:   bit $2002
    bpl :-
    ldx #0
    stx $2001
    stx $2003
:   lda fs_spr0,x               ; the split marker and the scroller masks
    sta $2004
    inx
    cpx #16
    bne :-
    lda #$ff                    ; the rest off-screen
:   sta $2004
    inx
    bne :-
:   bit $2002
    bpl :-
    lda #$1a
    sta $2001                   ; background + sprites on; rendering keeps OAM refreshed
    lda #0
    sta fs_busy
    sta fs_late
    sta fs_req
    lda #$80
    sta $2000                   ; NMI on
h_idle:
    jmp h_idle

h_frame:                        ; the idle loop uses no registers
    inc fs_busy
    lda $00
    sta fs_zp
    lda $01
    sta fs_zp+1
    jsr fs_screen               ; PPU writes first, while the whole vblank is free
    lda fs_zp
    sta $00
    lda fs_zp+1
    sta $01
    lda fs_req
    beq :+
    jmp h_start
:   sta fs_late
    lda fs_paused
    bne @levels
    jsr h_playcall
@levels:
    lda fs_late
    bne @late
    jsr fs_levels
    lda fs_qn                   ; a write list the NMI has not drawn yet stays
    bne :+
    jsr fs_plan
:   lda fs_late
    bne @late
    bit $2002                   ; sprite 0 hit seen: this frame's, or still last frame's during vblank
    bvc @split
    bit $5204                   ; in frame: scanline 211 has gone by, leave the scroller row out this once
    bvs @done
@split:
    jsr fs_split
@done:
    lda #0
    sta fs_busy
    lda fs_late                 ; an NMI between the last check and here was only counted
    beq @end
    inc fs_busy
@late:                          ; one PLAY per NMI, however long the last one took
    lda #0
    sta fs_late
    lda fs_paused
    bne @done
    jsr h_playcall
    jmp @done
@end:
    rti

h_playcall:
    lda #0
    tax
    jsr x_call
fs_tick:
    lda $4015
    sta fs_stat
    rts

famistudio_music_play:          ; the screen code's calls: subsong change
    inc fs_req
fs_tacc_set:
    rts

famistudio_music_pause:         ; A = 1 pause, 0 resume
    tax
    beq @resume
    lda #$30
    sta $4000
    sta $4004
    sta $400C
    sta $5000
    sta $5004
    lda #$80
    sta $4008
    lda #$0f                    ; stops the DMC
    sta $4015
    rts
@resume:
    lda x_sh
    sta $4000
    lda x_sh+4
    sta $4004
    lda x_sh+8
    sta $4008
    lda x_sh+12
    sta $400C
    lda x_sh5
    sta $5000
    lda x_sh5+4
    sta $5004
    rts

fs_level:                       ; X = bar -> A = level 0..15 (X kept)
    lda fs_paused
    bne @off
    lda fs_stat                 ; $4015 bit X: length counter running, DMC active
    and @bit,x
    beq @off
    cpx #4
    beq @full
    cpx #2
    beq @tri
    ldy @reg,x
    lda x_sh,y
    and #$1f
    cmp #$10                    ; shortcut: hardware envelope shows full; follow the decay when a driver needs it
    bcc @full
    and #$0f
    rts
@tri:
    lda x_sh+8
    and #$7f
    beq @off
@full:
    lda #15
    rts
@off:
    lda #0
    rts
@bit: .byte 1,2,4,8,16
@reg: .byte 0,4,8,12

.include "screen-b.inc"
.include "screen-c.inc"
.include "screen-d.inc"

.segment "BOOT"                 ; $E000 at power-on ($5117 = $FF)
boot:
    sei
    cld
    lda #3
    sta $5100
    lda #HOST
    sta $5114
    jmp h_reset

.segment "VECTORS"
    .word boot, boot, boot

.segment "CHARS"
    .incbin "screen.chr"

.import __XCODE_LOAD__, __XCODE_SIZE__

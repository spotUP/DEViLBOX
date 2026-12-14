; DEViLBOX Game Boy player, hUGEDriver route (plan 2026-11-17-gameboy-native-player, Phase 2h-5h).
; Assembled once at dev time by tools/build-gb-player.sh; the exporter (src/lib/export/gb/hugeSong.ts)
; writes the song blob (hUGEDriver song descriptor + data, absolute pointers) into $2000 and the screen text and
; tick rate into the ScreenText block, then recomputes the global checksum. Dual-mode DMG + GBC (rgbfix -c): the APU is the same.
; Screen: thoughts/shared/design/player-ui/player-screens.html, Game Boy layout (20x18 tiles), tiles from tools/hwplayer/assets.ts.
include "include/hardware.inc"

DEF BAR_TOP EQU _SCRN0 + 4 * 32 + 2      ; bars: rows 4-13, 4 tiles per channel from column 2 (16 per row)
DEF TIME_AT EQU _SCRN0 + 15 * 32 + 2
DEF SCROLL_ROW EQU _SCRN0 + 17 * 32
DEF T_DIM EQU 64                          ; tile set offsets (assets.ts): text 0, dim 64, logo 128
DEF T_LOGO EQU 128
DEF T_BODY EQU 192
DEF T_EDGE EQU 217                        ; bar tiles: NES slot scheme (assets.ts), 0-8 fill, 9-24 peak cap
DEF T_PLAY EQU 242
DEF HOLD EQU 32                           ; frames the peak cap rests before it falls (as the NES player)

SECTION "VBlank", ROM0[$0040]
    jp vblank_isr
SECTION "Stat", ROM0[$0048]
    jp stat_isr
SECTION "Timer", ROM0[$0050]
    jp timer_isr

SECTION "Header", ROM0[$0100]
    nop
    jp start
    ds $150 - @, 0          ; rgbfix fills the logo, title, CGB flag and checksums

SECTION "Main", ROM0[$0150]
start:
    di
    ld sp, $DFFF
    ld a, $80
    ldh [rAUDENA], a        ; NR52: APU on (the Furnace dispatch never writes it)
    ld a, $FF
    ldh [rAUDTERM], a       ; NR51: all channels to both sides (hUGE pans with effect 8)
    ld a, $77
    ldh [rAUDVOL], a        ; NR50: full master volume
    xor a
    ldh [rAUD3ENA], a       ; NR30: DAC off so wave RAM is writable
    ld hl, _AUD3WAVERAM
    ld c, 16
.clear_wave:                ; wave RAM = zeros, as the Furnace reference assumes (DMG power-on is 00ff)
    ld [hli], a
    dec c
    jr nz, .clear_wave
    call screen_init
    ld hl, song
    call hUGE_init
    ld a, STATF_LYC
    ldh [rSTAT], a
    ld a, 17 * 8            ; scroller row: its own SCX from this line on
    ldh [rLYC], a
    ld a, [scr_rate]        ; 0 = one tick per VBlank (59.7275 Hz), else timer TMA at 4096 Hz (song tick rate)
    ld [use_timer], a
    and a
    ld b, IEF_VBLANK | IEF_STAT
    jr z, .no_timer
    ldh [rTMA], a
    ldh [rTIMA], a
    ld a, TACF_START | TACF_4KHZ
    ldh [rTAC], a
    ld b, IEF_VBLANK | IEF_STAT | IEF_TIMER
.no_timer:
    ld a, b
    ldh [rIE], a
    xor a
    ldh [rIF], a
    ld [tick_cnt], a
    ei
idle:
    halt
    nop
    ld a, [tick_cnt]
    and a
    jr z, idle
    ld hl, tick_cnt
    dec [hl]                ; one read-modify-write: an interrupt cannot land inside it
player_tick::                    ; one hUGEDriver tick; the harness counts executions here
    call hUGE_dosound
    jr idle

timer_isr:
    push af
    push hl
    ld hl, tick_cnt
    inc [hl]
    pop hl
    pop af
    reti

stat_isr:
    push af
    ld a, [scroll_x]
    ldh [rSCX], a
    pop af
    reti

vblank_isr:
    push af
    push bc
    push de
    push hl
    xor a
    ldh [rSCX], a
    ; bars: copy the 10x16 tile rows built last frame (bar_buf) to the map. IME is off here, so the stack pointer
    ; may walk the buffer: 75 M-cycles a row, 768 in all; with the rest below the VRAM part ends near 980 of 1140.
    ld [sp_save], sp
    ld sp, bar_buf
FOR R, 10
    ld hl, BAR_TOP + R * 32
    REPT 8
    pop de
    ld [hl], e
    inc l
    ld [hl], d
    inc l
    ENDR
ENDR
    ld hl, sp_save
    ld a, [hli]
    ld h, [hl]
    ld l, a
    ld sp, hl
    ld a, [use_timer]
    and a
    jr nz, .no_tick
    ld hl, tick_cnt
    inc [hl]
.no_tick:
    ; time MM:SS (frames counted at 60 per second)
    ld hl, frame_cnt
    inc [hl]
    ld a, [hl]
    cp 60
    jr c, .draw_time
    ld [hl], 0
    ld a, [secs]
    inc a
    daa
    cp $60
    jr c, .set_secs
    ld a, [mins]
    inc a
    daa
    ld [mins], a
    xor a
.set_secs:
    ld [secs], a
.draw_time:
    ld hl, TIME_AT
    ld a, [mins]
    call put_bcd
    inc l
    ld a, [secs]
    call put_bcd
    ; scroller: one pixel per frame, the next character enters at the column just off screen
    ld hl, scroll_x
    inc [hl]
    ld a, [hl]
    and 7
    jr nz, .bars
    ld a, [hl]
    rrca
    rrca
    rrca
    add 20
    and 31
    ld e, a
    ld d, 0
    ld hl, SCROLL_ROW
    add hl, de
    ld a, [scroll_pos]
    ld e, a
    inc a
    ld [scroll_pos], a
    push hl
    ld hl, scr_scroll
    add hl, de
    ld a, [hl]
    pop hl
    sub $20
    ld [hl], a
.bars:
    ei                      ; VRAM work done: the rest only touches WRAM, so the timer tick may interrupt it
    call bars_update
    pop hl
    pop de
    pop bc
    pop af
    reti

; a = BCD byte -> two dim digit tiles at hl (hl advances by 2)
put_bcd:
    ld b, a
    swap a
    and $0F
    add T_DIM + $10
    ld [hli], a
    ld a, b
    and $0F
    add T_DIM + $10
    ld [hli], a
    ret

SECTION "Bars", ROM0

; Every frame, every bar: level = channel volume * 5 px (instant rise, 1 px fall); peak cap follows the level,
; rests HOLD frames, falls 1 px. Then the 10 tile slots per bar go to bar_buf (top row first) for the next VBlank.
bars_update:
    ld c, 0
.ch:
    ld a, c
    call chan_px
    ld b, a
    ld hl, bar_level
    ld e, c
    ld d, 0
    add hl, de
    ld a, [hl]
    and a
    jr z, .low
    dec a
.low:
    cp b
    jr nc, .lvl
    ld a, b
.lvl:
    ld [hl], a
    ld [cur_l], a
    ld hl, bar_cap
    add hl, de
    cp [hl]
    jr c, .cap_fall
    ld [hl], a              ; level at or above the cap: the cap rides on it and the hold restarts
    ld hl, bar_hold
    add hl, de
    ld [hl], HOLD
    jr .cap_done
.cap_fall:
    ld hl, bar_hold
    add hl, de
    ld a, [hl]
    and a
    jr z, .cap_drop
    dec [hl]
    jr .cap_done
.cap_drop:
    ld hl, bar_cap
    add hl, de
    dec [hl]                ; cap > level >= 0
.cap_done:
    ld hl, bar_cap
    add hl, de
    ld a, [hl]
    ld [cur_c], a
    ld a, c
    add a, a
    add a, a
    ld e, a
    ld hl, bar_buf
    add hl, de
    ld a, 9                 ; tile row from the bottom, top first
.row:
    ld [cur_b], a
    add a, a
    add a, a
    add a, a
    ld b, a
    ld a, [cur_l]
    sub b
    jr nc, .pos
    xor a
.pos:
    cp 9
    jr c, .fill
    ld a, 8
.fill:
    ld b, a                 ; b = fill of this tile 0-8
    ld a, [cur_c]
    rrca
    rrca
    rrca
    and $1F
    ld d, a                 ; d = tile row of the cap
    ld a, [cur_c]
    and 7
    ld e, a                 ; e = cap pixel in its tile
    ld a, [cur_b]
    cp d
    jr nz, .not_cap
    ld a, b                 ; cap tile: fill <= cap pixel. A gap between them has no tile (NES scheme): the cap stays
    and a                   ; exact, the fill snaps to the nearer of 0 and the cap pixel (error <= 3 px, cap tile only)
    jr z, .cap_only
    cp e
    jr nc, .on_top
    add a, a
    cp e
    jr c, .cap_only
.on_top:
    ld a, e
    add 16                  ; slots 17-23: cap on a fill of h rows
    jr .have
.cap_only:
    ld a, e
    add 9                   ; slots 9-16: cap only
    jr .have
.not_cap:
    dec a
    cp d
    jr nz, .plain
    ld a, e
    cp 7
    jr nz, .plain
    ld a, 24                ; a cap at pixel 7 spills one row into the tile above
    jr .have
.plain:
    ld a, b
.have:
    add T_BODY
    ld [hli], a
    ld [hli], a
    ld [hli], a
    add T_EDGE - T_BODY
    ld [hl], a
    ld de, 16 - 3
    add hl, de
    ld a, [cur_b]
    sub 1
    jr nc, .row
    inc c
    ld a, c
    cp 4
    jp nz, .ch
    ret

; a = channel 0-3 -> a = bar target in px: volume * 5 (NRx2 envelope start or NR32 level, 0 when NR52 says off).
; Keeps c.
chan_px:
    ld c, a
    ld b, 1
    and a
    jr z, .mask_done
.mask:
    sla b
    dec a
    jr nz, .mask
.mask_done:
    ldh a, [rAUDENA]
    and b
    jr z, .have_vol
    ld a, c
    cp 2
    jr z, .wave
    ld hl, nrx2_regs
    ld e, c
    ld d, 0
    add hl, de
    ld l, [hl]
    ld h, $FF
    ld a, [hl]
    cp $08                  ; zombie-mode soft envelope (Furnace gb.cpp): NRx2 = $08, volume lives in the driver
    jr nz, .hw_env
    ld hl, last_kill
    add hl, de
    ld a, [hl]
    and $0F
    jr .have_vol
.hw_env:
    swap a
    and $0F
    jr .have_vol
.wave:
    ldh a, [rAUD3LEVEL]
    swap a
    rrca
    and 3
    ld hl, wave_vol
    ld e, a
    ld d, 0
    add hl, de
    ld a, [hl]
.have_vol:
    ld b, a
    add a, a
    add a, a
    add a, b                ; vol * 5 (0-75 of 80 px)
    ret

nrx2_regs: db LOW(rAUD1ENV), LOW(rAUD2ENV), 0, LOW(rAUD4ENV)
wave_vol: db 0, 15, 7, 3

SECTION "Init", ROM0

; hl = map address, de = text, b = length, c = tile set offset
put_text:
    ld a, [de]
    sub $20
    add c
    ld [hli], a
    inc de
    dec b
    jr nz, put_text
    ret

MACRO TEXT ; row, column, label, length, set
    ld hl, _SCRN0 + (\1) * 32 + (\2)
    ld de, \3
    ld bc, ((\4) << 8) | (\5)
    call put_text
ENDM

screen_init:
.wait_vblank:               ; the LCD may only be switched off in VBlank
    ldh a, [rLY]
    cp 144
    jr c, .wait_vblank
    xor a
    ldh [rLCDC], a
    ld hl, _VRAM
    ld de, screen_tiles
    ld bc, screen_tiles_end - screen_tiles
.tiles:
    ld a, [de]
    ld [hli], a
    inc de
    dec bc
    ld a, b
    or c
    jr nz, .tiles
    ld a, 1
    call clear_map          ; CGB attributes: palette 0, bank 0 (ignored on DMG)
    xor a
    call clear_map
    ld a, %00011011         ; DMG: colour i = design shade i (0 darkest)
    ldh [rBGP], a
    ld a, $80
    ldh [rBCPS], a
    ld hl, screen_cgb_pal
    ld c, 8
.pal:
    ld a, [hli]
    ldh [rBCPD], a
    dec c
    jr nz, .pal
    TEXT 0, 0, s_logo, 8, T_LOGO
    TEXT 0, 9, scr_title, 11, 0
    TEXT 1, 0, s_by, 3, T_DIM
    TEXT 1, 3, scr_author, 17, T_DIM
    TEXT 2, 0, s_chip, 7, T_DIM
    TEXT 2, 12, s_plat, 8, T_DIM
    TEXT 14, 3, s_labels, 13, T_DIM
    TEXT 15, 2, s_time, 5, T_DIM
    TEXT 15, 12, s_song, 8, 0
    TEXT 17, 0, scr_scroll, 21, 0
    ld a, T_PLAY
    ld [_SCRN0 + 15 * 32], a
    ld a, 21
    ld [scroll_pos], a
    xor a
    ld [scroll_x], a
    ld [frame_cnt], a
    ld [secs], a
    ld [mins], a
    ld hl, bar_level        ; bar_level, bar_cap, bar_hold, bar_buf: zero (bar_buf 0 = blank tile for the first frame)
    ld b, 12 + 160
.zero_bars:
    ld [hli], a
    dec b
    jr nz, .zero_bars
    ld a, LCDCF_ON | LCDCF_BG8000 | LCDCF_BGON
    ldh [rLCDC], a
    ret

; a = VRAM bank: zero the 32x32 map
clear_map:
    ldh [rVBK], a
    ld hl, _SCRN0
    ld bc, $400
.c:
    xor a
    ld [hli], a
    dec bc
    ld a, b
    or c
    jr nz, .c
    ldh [rVBK], a
    ret

SECTION "Strings", ROM0
s_logo: db "DEVILBOX"
s_by: db "BY "
s_chip: db "DMG APU"
s_plat: db "GAME BOY"
s_labels: db "1   2   3   4"
s_time: db "00:00"
s_song: db "SONG 1/1"

SECTION "Tiles", ROM0
include "screen_font.inc"

SECTION "PlayerVars", WRAM0
tick_cnt: db
use_timer: db
frame_cnt: db
secs: db
mins: db
scroll_x: db
scroll_pos: db
bar_level: ds 4             ; px 0-75 (keep bar_level..bar_buf contiguous: screen_init zeroes them in one run)
bar_cap: ds 4
bar_hold: ds 4
bar_buf: ds 160             ; next frame's bar tiles, map rows 4-13 x columns 2-17
sp_save: dw
cur_l: db
cur_c: db
cur_b: db

; Patched by the exporter (offsets in huge-player.json): tick rate, title, author, scroller text (256 chars, wraps).
SECTION "ScreenText", ROM0[$2000 - 285]   ; ends right below the song
scr_rate:: db 0             ; timer TMA at 4096 Hz; 0 = VBlank
scr_title:: ds 11, $20
scr_author:: ds 17, $20
scr_scroll:: ds 256, $20

; MBC5 cart linked tiny (rgblink -t): the base ROM is 32 KiB with the song from $2000 (bank 1 mapped at $4000).
; A larger song grows the ROM in buildHugeRom: common song data stays in bank 0, patterns go in banks 1-255 and
; the vendored driver's load_patterns selects each order's bank (descriptor order_banks).
SECTION "Song", ROM0[$2000]
song::
    ds $6000, $FF

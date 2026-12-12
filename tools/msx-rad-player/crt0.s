; DEViLBOX MSX RAD player: startup, page-0 interrupt vector, cartridge header.
; ROM image 0000-BFFF (48 KB plain ROM). Code lives in page 0 (0000-3FFF) so the player owns IM1 at 0038h;
; the BIOS boots the cartridge through the "AB" header at 4000h, whose INIT stub maps the cartridge slot into
; pages 0 and 2 and jumps to 0000h with B = vertical refresh rate (50 or 60).
; shortcut: primary slots only (no secondary slot register); a cartridge in an expanded slot needs the SLTTBL walk.
	.module crt0
	.globl _main
	.globl _vblank
	.globl _vrate
	.globl l__INITIALIZER, s__INITIALIZER, s__INITIALIZED

	.area _HEADER (ABS)
	.org 0x0000
	jp init0
	.org 0x0038
	push af
	push hl
	in a, (0x99)		; acknowledge the VDP frame interrupt
	ld hl, #_vblank		; count the frame: main loop runs the ticks it owes (radplay.c, "Late ticks catch up")
	inc (hl)
	jr nz, 3$
	dec (hl)		; saturate at 255 instead of wrapping to 0
3$:	pop hl
	pop af
	ei
	reti
	.org 0x0066
	retn
	.org 0x0070
init0:
	di
	ld sp, #0xF380
	push bc
	ld hl, #0xC000		; clear player RAM
	ld de, #0xC001
	ld bc, #0x2FFF
	ld (hl), #0
	ldir
	call gsinit
	pop bc
	ld a, b
	ld (_vrate), a
	im 1
	call _main
1$:	halt
	jr 1$

	.org 0x4000
	.db 0x41, 0x42		; "AB"
	.dw cartInit
	.dw 0, 0, 0, 0, 0, 0
cartInit:
	call 0x006C		; INITXT: SCREEN 0, name table at 0000h
	ld b, #60
	ld a, (0x002B)		; bit 7 set = 50 Hz machine
	rlca
	jr nc, 2$
	ld b, #50
2$:	di
	in a, (0xA8)
	and #0x0C		; page 1 slot = this cartridge
	ld c, a
	rrca
	rrca
	ld d, a			; slot in page 0 position
	rlca
	rlca
	rlca
	rlca
	or d
	or c			; pages 0, 1, 2 = cartridge
	ld e, a
	in a, (0xA8)
	and #0xC0		; page 3 stays RAM
	or e
	out (0xA8), a
	jp 0x0000

	.area _HOME
	.area _CODE
	.area _INITIALIZER
	.area _GSINIT
	.area _GSFINAL
	.area _DATA
	.area _INITIALIZED
	.area _BSEG
	.area _BSS
	.area _HEAP

	.area _GSINIT
gsinit::
	ld bc, #l__INITIALIZER
	ld a, b
	or a, c
	jr z, gsinit_next
	ld de, #s__INITIALIZED
	ld hl, #s__INITIALIZER
	ldir
gsinit_next:
	.area _GSFINAL
	ret

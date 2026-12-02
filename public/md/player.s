; Mega Drive MDSDRV player shell (vasmm68k_mot -Fbin -spaces). Built by tools/build-md-player.sh -> public/md/player.bin.
; Fixed layout (public/md/player.json): header patched by buildMdRom (checksum $18E, ROM end $1A4);
; PCMPTR slot at $200 = absolute address of the 32 KiB aligned PCM blob; the sequence sits at SEQ = $4000.
WORK	equ	$FF0000
	dc.l	$00FFF800,start
	dcb.l	26,idle
	dc.l	hint			; vector 28 = level 4 HINT
	dcb.l	35,idle
	dc.b	"SEGA MEGA DRIVE "
	dc.b	"(C)DEVL 2026.NOV"
	dc.b	"DEViLBOX MDSDRV EXPORT                          "
	dc.b	"DEViLBOX MDSDRV EXPORT                          "
	dc.b	"GM 00000000-00"
	dc.w	0
	dc.b	"J               "
	dc.l	0,$003FFFFF,$00FF0000,$00FFFFFF
	dcb.b	$200-*,' '
pcmptr:	dc.l	0
tickper:	dc.l	0		; $204: YM2612 timer B units per tick, 16.16 (buildMdRom)
start:
	move.w	#$2700,sr
	move.b	$A10001,d0
	andi.b	#$0F,d0
	beq.s	.notmss
	move.l	#'SEGA',$A14000
.notmss:
	lea	$FF0000,a0
	move.w	#$1FFF,d0
.clr:	clr.l	(a0)+
	dbf	d0,.clr
	move.w	#$8004,$C00004
	lea	WORK,a0
	lea	$4000,a1
	move.l	pcmptr,a2
	jsr	drv
	lea	WORK,a0
	moveq	#1,d0
	moveq	#3,d1
	jsr	drv+8
	lea	WORK,a0
	moveq	#$13,d0
	move.l	tickper,d1
	jsr	drv+12			; tick rate = YM2612 timer B at the song's rate, not VBlank
	move.w	#$8014,$C00004		; HINT on
	move.w	#$8A07,$C00004		; every 8 lines: the timer flag is polled within 0.5 ms (2.9 ms across VBlank)
	move.w	#$8154,$C00004		; display on, VINT off
	move.w	#$2300,sr
.loop:	bra.s	.loop
hint:	movem.l	d0-a6,-(sp)
	lea	WORK,a0
	jsr	drv+16
	movem.l	(sp)+,d0-a6
idle:	rte
	cnop	0,2
drv:	incbin	"mdsdrv.bin"
	cnop	0,2
	dcb.b	$4000-*,0

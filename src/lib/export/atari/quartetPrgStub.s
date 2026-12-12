; DEViLBOX Quartet ST runner (vasm: vasmm68k_mot -m68000 -Fbin).
; Prepended to the original Atari Quartet player program (text 0x3dd4 bytes),
; followed by the .4v song and the .set sample bank. The player's own +0 entry
; installs its Timer C sequencer, Timer A digi and IKBD handlers, plays until
; Space, restores the vectors and returns.
	bra.w	main
setoff:	dc.l	0		; patched: .set offset from the song start (even)
main:	pea	msg(pc)
	move.w	#9,-(sp)	; Cconws
	trap	#1
	addq.l	#6,sp
	lea	qt(pc),a0
	lea	$3dd4(a0),a1	; song follows the player text
	move.l	a1,$c(a0)	; player song pointer
	add.l	setoff(pc),a1
	move.l	a1,$10(a0)	; player sample-set pointer
	bsr.w	qt		; plays until Space, then returns
	clr.w	-(sp)		; Pterm0
	trap	#1
msg:	dc.b	27,"E","DEViLBOX Quartet player",13,10,"Press Space to stop.",13,10,0
	even
qt:

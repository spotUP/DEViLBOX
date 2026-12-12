// Hand-tuned Z80 versions of RADPlayer's per-tick hot paths. to-c.mjs drops the vendored definition of every
// non-static function defined here. Each one makes the same OPL3 writes in the same order as the vendored code
// (the per-tick check in verify/check.ts compares them); the changes are only in how the Z80 gets there.

// Update: skips the TickRiff / ContinueFX calls that would do nothing (idle riff, no effect running).
bool Update() {
	CChannel *chan;
	uint8_t i;

	if (!Initialised)
		return false;

	for (i = 0, chan = Channels; i < kChannels; i++, chan++) {
		if (chan->IRiff.SpeedCnt)
			TickRiff(i, &chan->IRiff, false);
		else
			ResetFX(&chan->IRiff.FX);
		if (chan->Riff.SpeedCnt)
			TickRiff(i, &chan->Riff, true);
		else
			ResetFX(&chan->Riff.FX);
	}

	PlayLine();

	for (i = 0, chan = Channels; i < kChannels; i++, chan++) {
		if (chan->IRiff.FX.PortSlide | chan->IRiff.FX.VolSlide | chan->IRiff.FX.ToneSlideDir)
			ContinueFX(i, &chan->IRiff.FX);
		if (chan->Riff.FX.PortSlide | chan->Riff.FX.VolSlide | chan->Riff.FX.ToneSlideDir)
			ContinueFX(i, &chan->Riff.FX);
		if (chan->FX.PortSlide | chan->FX.VolSlide | chan->FX.ToneSlideDir)
			ContinueFX(i, &chan->FX);
	}

	PlayTime++;
	return Repeating;
}

// LoadInstrumentOPL3: Z80 asm. IX walks the operator rows (the blank row for the missing operators of a 2-op
// algorithm on OPL3), IY the register offsets; carrier volumes by an 8-bit shift-add multiply that takes the low 8 bits
// of product >> 6 (only the low 6 bits reach the OPL), skipped when the factor is 64. Same writes, same order.
uint8_t li_ch, li_alg, li_ivol, li_n, li_i;
const bool *li_carr;
const uint8_t li_blank[5] = { 0, 0x3F, 0, 0xF0, 0 };
void LoadInstrumentOPL3(int channum_) __naked {
	(void)channum_;
	__asm
	push	ix
	ld	a, l
	ld	(_li_ch), a
	ld	h, #0
	add	hl, hl
	add	hl, hl
	add	hl, hl
	add	hl, hl
	add	hl, hl
	add	hl, hl
	ld	de, #_Channels
	add	hl, de
	push	hl
	pop	iy			; IY = chan
	ld	l, 1 (iy)
	ld	h, 2 (iy)
	ld	a, h
	or	a, l
	jp	z, 99$
	push	hl
	pop	ix			; IX = inst
	ld	a, 4 (ix)
	ld	(_li_alg), a
	add	a, a
	add	a, a
	ld	e, a
	ld	d, #0
	ld	hl, #_AlgCarriers
	add	hl, de
	ld	(_li_carr), hl
	ld	a, 6 (ix)
	ld	(_li_ivol), a
	ld	3 (iy), a		; chan->Volume
	ld	a, 5 (ix)
	ld	c, a
	add	a, #1
	rra				; (Detune + 1) >> 1, 9-bit
	ld	4 (iy), a
	ld	a, c
	srl	a
	ld	5 (iy), a
	ld	a, (_UseOPL3)
	or	a, a
	jp	z, 50$
	; OPL3: 4-op connection bit in 104h for channels 0-5
	ld	a, (_li_ch)
	cp	a, #6
	jr	nc, 20$
	ld	b, a
	inc	b
	ld	a, #0x80
10$:	rlca
	djnz	10$
	ld	c, a			; mask
	ld	b, #0
	ld	a, (_li_alg)
	cp	a, #2
	jr	z, 11$
	cp	a, #3
	jr	nz, 12$
11$:	ld	b, c
12$:	ld	a, c
	cpl
	ld	c, a
	ld	a, (_OPL3Regs + 0x104)
	and	a, c
	or	a, b
	ld	de, #0x104
	call	_oplWr
20$:	; C0h + ChanOffsets3[ch]: Panning[1], Feedback[1], connection for alg 3/5/6
	ld	a, (_li_alg)
	ld	b, #0
	cp	a, #3
	jr	z, 21$
	cp	a, #5
	jr	z, 21$
	cp	a, #6
	jr	nz, 22$
21$:	inc	b
22$:	ld	a, 3 (ix)
	xor	a, #3
	add	a, a
	add	a, a
	add	a, a
	add	a, a
	or	a, b
	ld	b, a
	ld	a, 1 (ix)
	add	a, a
	or	a, b
	ld	b, a
	ld	hl, #_ChanOffsets3
	call	30$
	; C0h + Chn2Offsets3[ch]: Panning[0], Feedback[0], connection for alg 1/6
	ld	a, (_li_alg)
	ld	b, #0
	cp	a, #1
	jr	z, 23$
	cp	a, #6
	jr	nz, 24$
23$:	inc	b
24$:	ld	a, 2 (ix)
	xor	a, #3
	add	a, a
	add	a, a
	add	a, a
	add	a, a
	or	a, b
	ld	b, a
	ld	a, 0 (ix)
	add	a, a
	or	a, b
	ld	b, a
	ld	hl, #_Chn2Offsets3
	call	30$
	ld	a, (_li_ch)
	add	a, a
	add	a, a
	add	a, a
	ld	e, a
	ld	d, #0
	ld	hl, #_OpOffsets3
	add	hl, de
	ld	a, #4
	jr	60$
30$:	; write B to C0h + table[ch] (HL = table of uint16)
	ld	a, (_li_ch)
	add	a, a
	ld	e, a
	ld	d, #0
	add	hl, de
	ld	a, (hl)
	add	a, #0xC0
	ld	e, a
	inc	hl
	ld	d, (hl)
	ld	a, b
	jp	_oplWr
50$:	; OPL2: C0h + ch
	ld	a, 2 (ix)
	xor	a, #3
	add	a, a
	add	a, a
	add	a, a
	add	a, a
	ld	b, a
	ld	a, 0 (ix)
	add	a, a
	or	a, b
	ld	b, a
	ld	a, (_li_alg)
	dec	a
	ld	a, b
	jr	nz, 51$
	inc	a
51$:	ld	b, a
	ld	a, (_li_ch)
	ld	e, a
	add	a, #0xC0
	ld	d, #0
	push	de
	ld	e, a
	ld	a, b
	call	_oplWr
	pop	de
	ld	hl, #_OpOffsets2
	add	hl, de
	add	hl, de
	add	hl, de
	add	hl, de
	ld	a, #2
60$:	ld	(_li_n), a
	push	hl
	pop	iy			; IY = register offsets
	xor	a, a
	ld	(_li_i), a
	ld	bc, #10
	add	ix, bc			; IX = Operators[0]
70$:	ld	a, (_li_i)
	cp	a, #2
	jr	c, 71$
	ld	a, (_li_alg)
	cp	a, #2
	jr	nc, 71$
	ld	ix, #_li_blank
71$:	ld	hl, (_li_carr)
	ld	c, (hl)
	inc	hl
	ld	(_li_carr), hl
	ld	a, 1 (ix)
	cpl
	and	a, #0x3F
	bit	0, c
	jr	z, 72$
	ld	hl, #_li_ivol
	ld	c, (hl)
	call	80$
	ld	hl, #_MasterVol
	ld	c, (hl)
	call	80$
72$:	xor	a, #0x3F
	and	a, #0x3F
	ld	c, a
	ld	a, 1 (ix)
	and	a, #0xC0
	or	a, c
	ld	c, a			; 40h value
	ld	a, 0 (iy)
	add	a, #0x20
	ld	e, a
	ld	d, 1 (iy)
	ld	a, 0 (ix)
	call	_oplWr
	ld	a, e
	add	a, #0x20
	ld	e, a
	ld	a, c
	call	_oplWr
	ld	a, e
	add	a, #0x20
	ld	e, a
	ld	a, 2 (ix)
	call	_oplWr
	ld	a, e
	add	a, #0x20
	ld	e, a
	ld	a, 3 (ix)
	call	_oplWr
	ld	a, e
	add	a, #0x60
	ld	e, a
	ld	a, 4 (ix)
	call	_oplWr
	ld	bc, #5
	add	ix, bc
	inc	iy
	inc	iy
	ld	hl, #_li_i
	inc	(hl)
	ld	a, (_li_n)
	cp	a, (hl)
	jp	nz, 70$
99$:	pop	ix
	ret
80$:	; A = (A * C >> 6) & FFh; C == 64 leaves A. Clobbers B, DE, HL.
	ld	b, a
	ld	a, c
	cp	a, #64
	ld	a, b
	ret	z
	ld	h, a
	ld	l, #0
	ld	d, l
	ld	e, c
	ld	b, #8
81$:	add	hl, hl
	jr	nc, 82$
	add	hl, de
82$:	djnz	81$
	add	hl, hl
	add	hl, hl
	ld	a, h
	ret
	__endasm;
}

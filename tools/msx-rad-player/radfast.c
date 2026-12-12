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

// PlayNote: Z80 asm for the per-note path (recursion guard, channel/instrument pointers, instrument load, instrument
// riff start, note); the two rare branches are C helpers below that read their arguments from pn_* globals (set
// right before each call; PlayNoteRiff copies them before it can recurse through TickRiff). Same logic and order as
// the vendored PlayNote. Frame: 4(ix) notenum, 5 octave, 6-7 instnum, 8 cmd, 9 param, 10 src, 11-12 op; locals
// -1 channum, -2 transposing, -4/-3 chan, -6/-5 fx. Callee pops the 9 stack bytes (SDCC sdcccall(1)).
static uint8_t pn_ch, pn_cmd, pn_param, pn_src;
static int8_t pn_note, pn_oct;
static int pn_op;
static CEffects *pn_fx;

// "Starting a channel riff?" block of PlayNote; returns transposing.
static bool PlayNoteRiff(void) {
	uint8_t channum = pn_ch, cmd = pn_cmd, param = pn_param;
	int8_t notenum = pn_note, octave = pn_oct;
	CChannel *chan = &Channels[channum];
	bool transposing = false;

	ResetFX(&chan->Riff.FX);

	uint8_t p0 = param / 10;
	uint8_t p1 = param % 10;
	chan->Riff.Track = p1 > 0 ? Riffs[p0][p1 - 1] : 0;
	if (chan->Riff.Track) {
		chan->Riff.TrackStart = chan->Riff.Track;
		chan->Riff.Line = 0;
		chan->Riff.Speed = Speed;
		chan->Riff.LastInstrument = 0;
		if (cmd == cmTranspose && notenum >= 1 && notenum <= 12) {
			chan->Riff.TransposeOctave = octave;
			chan->Riff.TransposeNote = notenum;
			transposing = true;
		}
		else {
			chan->Riff.TransposeOctave = 3;
			chan->Riff.TransposeNote = 12;
		}
		chan->Riff.SpeedCnt = 1;
		TickRiff(channum, &chan->Riff, true);
	}
	else
		chan->Riff.SpeedCnt = 0;
	return transposing;
}

// "Process effect" switch of PlayNote (cmd != 0). cmToneSlide also sets the slide target first: the vendored code
// reaches its toneslide label only from the cmd == cmToneSlide test at the top, which skips the note.
static void PlayNoteFX(void) {
	uint8_t channum = pn_ch, cmd = pn_cmd, param = pn_param;
	e_Source src = (e_Source)pn_src;
	CChannel *chan = &Channels[channum];
	CEffects *fx = pn_fx;
	switch (cmd) {
	case cmSetVol:
		SetVolume(channum, param);
		break;
	case cmSetSpeed:
		if (src == SNone) {
			Speed = param;
			SpeedCnt = param;
		}
		else if (src == SRiff) {
			chan->Riff.Speed = param;
			chan->Riff.SpeedCnt = param;
		}
		else if (src == SIRiff) {
			chan->IRiff.Speed = param;
			chan->IRiff.SpeedCnt = param;
		}
		break;
	case cmPortamentoUp:
		fx->PortSlide = param;
		break;
	case cmPortamentoDwn:
		fx->PortSlide = -(int8_t)(param);
		break;
	case cmToneSlide:
		if (pn_note > 0 && pn_note <= 12) {
			fx->ToneSlideOct = pn_oct;
			fx->ToneSlideFreq = NoteFreq[pn_note - 1];
		}
		goto toneslide;
	case cmToneVolSlide:
	case cmVolSlide: {
		int8_t val = param;
		if (val >= 50)
			val = -(val - 50);
		fx->VolSlide = val;
		if (cmd != cmToneVolSlide)
			break;
	}
	toneslide: {
		uint8_t speed = param;
		if (speed)
			fx->ToneSlideSpeed = speed;
		GetSlideDir(channum, fx);
		break;
	}
	case cmJumpToLine:
		if (param >= kTrackLines)
			break;
		if (src == SNone)
			LineJump = param;
		break;
	case cmMultiplier:
		if (src == SIRiff)
			LoadInstMultiplierOPL3(channum, pn_op, param);
		break;
	case cmVolume:
		if (src == SIRiff)
			LoadInstVolumeOPL3(channum, pn_op, param);
		break;
	case cmFeedback:
		if (src == SIRiff)
			LoadInstFeedbackOPL3(channum, param / 10, param % 10);
		break;
	}
}

void PlayNote(int channum, int8_t notenum, int8_t octave, uint16_t instnum, uint8_t cmd, uint8_t param, e_Source src, int op) __naked {
	(void)channum; (void)notenum; (void)octave; (void)instnum; (void)cmd; (void)param; (void)src; (void)op;
	__asm
	ld	a, (_Entrances)
	xor	a, #0x80
	cp	a, #0x88		; signed Entrances >= 8: return
	jp	nc, pn_pop9
	add	a, #0x81		; Entrances + 1 (undo the bias)
	ld	(_Entrances), a
	push	ix
	ld	ix, #0
	add	ix, sp
	push	hl
	push	hl
	push	hl
	ld	-1 (ix), l
	ld	-2 (ix), #0
	; chan = Channels + channum * 64
	ld	a, l
	and	a, #3
	rrca
	rrca
	ld	e, a
	ld	a, l
	srl	a
	srl	a
	ld	d, a
	ld	hl, #_Channels
	add	hl, de
	ld	-4 (ix), l
	ld	-3 (ix), h
	; fx = &chan->FX (10), Riff.FX (17), IRiff.FX (34)
	ld	de, #10
	ld	a, 10 (ix)
	dec	a
	jr	nz, 1$
	ld	e, #17
	jr	2$
1$:	dec	a
	jr	nz, 2$
	ld	e, #34
2$:	add	hl, de
	ld	-6 (ix), l
	ld	-5 (ix), h
	ld	a, 8 (ix)
	cp	a, #3			; cmToneSlide: target + slide only
	jp	z, pn_fx
	ld	a, 6 (ix)
	or	a, 7 (ix)
	jp	z, pn_riffcmd
	; inst = Instruments + (instnum - 1) * 32; oldinst = chan->Instrument; chan->Instrument = inst
	ld	l, 6 (ix)
	ld	h, 7 (ix)
	dec	hl
	add	hl, hl
	add	hl, hl
	add	hl, hl
	add	hl, hl
	add	hl, hl
	ld	de, #_Instruments
	add	hl, de
	ex	de, hl
	ld	l, -4 (ix)
	ld	h, -3 (ix)
	push	hl
	pop	iy
	ld	c, 1 (iy)
	ld	b, 2 (iy)
	ld	1 (iy), e
	ld	2 (iy), d
	ld	hl, #4
	add	hl, de
	ld	a, (hl)
	cp	a, #7
	jr	c, 3$
	ld	1 (iy), #0		; MIDI instrument: ignored
	ld	2 (iy), #0
	jp	pn_riffcmd
3$:	push	bc
	push	de
	ld	l, -1 (ix)
	ld	h, #0
	call	_LoadInstrumentOPL3
	ld	l, -4 (ix)
	ld	h, -3 (ix)
	push	hl
	pop	iy
	ld	a, 6 (iy)		; bounce the channel
	or	a, #3
	ld	6 (iy), a
	xor	a, a			; ResetFX(&chan->IRiff.FX)
	ld	34 (iy), a
	ld	35 (iy), a
	ld	40 (iy), a
	pop	de			; inst
	pop	bc			; oldinst
	ld	a, 10 (ix)
	cp	a, #2
	jr	nz, 4$
	ld	a, e
	cp	a, c
	jr	nz, 4$
	ld	a, d
	cp	a, b
	jr	z, pn_riffcmd
4$:	ld	hl, #7			; inst->RiffSpeed, inst->Riff
	add	hl, de
	ld	e, (hl)
	inc	hl
	ld	c, (hl)
	inc	hl
	ld	b, (hl)
	ld	a, b
	or	a, c
	jr	z, 6$
	ld	a, e
	or	a, a
	jr	z, 6$
	ld	41 (iy), c		; IRiff.Track = IRiff.TrackStart = inst->Riff
	ld	42 (iy), b
	ld	43 (iy), c
	ld	44 (iy), b
	ld	45 (iy), #0		; Line
	ld	46 (iy), e		; Speed
	ld	50 (iy), #0		; LastInstrument
	ld	a, 4 (ix)
	dec	a
	cp	a, #12
	jr	nc, 5$
	ld	a, 5 (ix)
	ld	48 (iy), a
	ld	a, 4 (ix)
	ld	49 (iy), a
	ld	-2 (ix), #1
	jr	7$
5$:	ld	48 (iy), #3
	ld	49 (iy), #12
7$:	ld	47 (iy), #1		; SpeedCnt: first tick of the riff now
	xor	a, a
	push	af
	inc	sp
	push	iy
	pop	de
	ld	hl, #34
	add	hl, de
	ex	de, hl
	ld	l, -1 (ix)
	ld	h, #0
	call	_TickRiff
	jr	pn_riffcmd
6$:	ld	47 (iy), #0
pn_riffcmd:
	ld	a, 8 (ix)
	cp	a, #0x1B		; cmRiff
	jr	z, 8$
	cp	a, #0x1D		; cmTranspose
	jr	nz, pn_note
8$:	ld	(_pn_cmd), a
	ld	a, -1 (ix)
	ld	(_pn_ch), a
	ld	a, 9 (ix)
	ld	(_pn_param), a
	ld	a, 4 (ix)
	ld	(_pn_note), a
	ld	a, 5 (ix)
	ld	(_pn_oct), a
	call	_PlayNoteRiff
	or	a, -2 (ix)
	ld	-2 (ix), a
pn_note:
	ld	a, -2 (ix)
	or	a, a
	jr	nz, pn_fx
	ld	a, 4 (ix)
	or	a, a
	jr	z, pn_fx
	jp	m, pn_fx
	ld	l, -4 (ix)
	ld	h, -3 (ix)
	cp	a, #15
	jr	nz, 9$
	ld	de, #6			; key-off: KeyFlags |= fKeyOff
	add	hl, de
	set	1, (hl)
	ld	l, -4 (ix)
	ld	h, -3 (ix)
9$:	inc	hl			; chan->Instrument: none, or Algorithm < 7
	ld	e, (hl)
	inc	hl
	ld	d, (hl)
	ld	a, d
	or	a, e
	jr	z, 10$
	ld	hl, #4
	add	hl, de
	ld	a, (hl)
	cp	a, #7
	jr	nc, pn_fx
10$:	ld	h, 4 (ix)
	ld	l, 5 (ix)
	push	hl
	ld	l, -1 (ix)
	ld	h, #0
	call	_PlayNoteOPL3
pn_fx:
	ld	a, 8 (ix)
	or	a, a
	jr	z, pn_done
	ld	(_pn_cmd), a
	ld	a, -1 (ix)
	ld	(_pn_ch), a
	ld	a, 9 (ix)
	ld	(_pn_param), a
	ld	a, 10 (ix)
	ld	(_pn_src), a
	ld	a, 4 (ix)
	ld	(_pn_note), a
	ld	a, 5 (ix)
	ld	(_pn_oct), a
	ld	l, 11 (ix)
	ld	h, 12 (ix)
	ld	(_pn_op), hl
	ld	l, -6 (ix)
	ld	h, -5 (ix)
	ld	(_pn_fx), hl
	call	_PlayNoteFX
pn_done:
	ld	hl, #_Entrances
	dec	(hl)
	ld	sp, ix
	pop	ix
pn_pop9:
	pop	hl
	pop	af
	pop	af
	pop	af
	pop	af
	inc	sp
	jp	(hl)
	__endasm;
}

// PlayNoteOPL3: Z80 asm. Channel pointer in IY, register offsets and frequencies in pq_* globals (oplSet clobbers
// BC, DE, HL). Key-off, A0h and B0h writes in the vendored order; B0h through oplSet for the level meter, A0h through
// oplWr. Only the low 8 bits of each value reach the OPL, so the OR of freq >> 8, octave << 2 and the key bit is
// done in 8 bits. Callee pops the 2 stack bytes (octave, note).
static uint16_t pq_o1, pq_o2, pq_f1, pq_f2;
static uint8_t pq_oct, pq_note, pq_op4, pq_ko;
void PlayNoteOPL3(int channum, int8_t octave, int8_t note) __naked {
	(void)channum; (void)octave; (void)note;
	__asm
	pop	bc
	pop	de
	push	bc
	ld	a, e
	ld	(_pq_oct), a
	ld	a, d
	ld	(_pq_note), a
	; IY = Channels + channum * 64
	ld	a, l
	and	a, #3
	rrca
	rrca
	ld	e, a
	ld	a, l
	srl	a
	srl	a
	ld	d, a
	ld	iy, #_Channels
	add	iy, de
	ld	a, (_UseOPL3)
	or	a, a
	jr	z, 1$
	add	hl, hl
	ex	de, hl
	ld	hl, #_ChanOffsets3
	add	hl, de
	ld	c, (hl)
	inc	hl
	ld	b, (hl)
	ld	(_pq_o1), bc
	ld	hl, #_Chn2Offsets3
	add	hl, de
	ld	c, (hl)
	inc	hl
	ld	b, (hl)
	ld	(_pq_o2), bc
	jr	2$
1$:	ld	(_pq_o2), hl
	ld	h, a
	ld	l, a
	ld	(_pq_o1), hl
2$:	; key off
	ld	a, 6 (iy)
	bit	1, a
	jr	z, 4$
	and	a, #0xF9
	ld	6 (iy), a
	ld	a, (_UseOPL3)
	or	a, a
	jr	z, 3$
	ld	de, (_pq_o1)
	call	90$
3$:	ld	de, (_pq_o2)
	call	90$
4$:	ld	a, (_pq_note)
	xor	a, #0x80
	cp	a, #0x8D		; signed note > 12: return
	ret	nc
	; op4 = UseOPL3 && chan->Instrument && chan->Instrument->Algorithm >= 2
	ld	c, #0
	ld	a, (_UseOPL3)
	or	a, a
	jr	z, 5$
	ld	l, 1 (iy)
	ld	h, 2 (iy)
	ld	a, h
	or	a, l
	jr	z, 5$
	ld	de, #4
	add	hl, de
	ld	a, (hl)
	cp	a, #2
	jr	c, 5$
	inc	c
5$:	ld	a, c
	ld	(_pq_op4), a
	ld	a, (_pq_note)
	dec	a
	add	a, a
	ld	e, a
	ld	d, #0
	ld	hl, #_NoteFreq
	add	hl, de
	ld	e, (hl)
	inc	hl
	ld	d, (hl)			; DE = freq
	ld	7 (iy), e
	ld	8 (iy), d
	ld	a, (_pq_oct)
	ld	9 (iy), a
	ld	l, e
	ld	h, d
	ld	c, 5 (iy)
	ld	b, #0
	or	a, a
	sbc	hl, bc
	ld	(_pq_f2), hl		; freq - DetuneB
	ld	l, 4 (iy)
	ld	h, #0
	add	hl, de
	ld	(_pq_f1), hl		; freq + DetuneA
	ld	a, (_pq_op4)
	or	a, a
	jr	z, 6$
	ld	de, (_pq_o1)
	ld	a, e
	add	a, #0xA0
	ld	e, a
	ld	a, (_pq_f2)
	call	_oplWr
6$:	ld	de, (_pq_o2)
	ld	a, e
	add	a, #0xA0
	ld	e, a
	ld	a, (_pq_f1)
	call	_oplWr
	; KeyFlags: fKeyOn -> fKeyedOn; key bit 20h from fKeyedOn
	ld	a, 6 (iy)
	bit	0, a
	jr	z, 7$
	and	a, #0xFE
	or	a, #4
	ld	6 (iy), a
7$:	and	a, #4
	add	a, a
	add	a, a
	add	a, a
	ld	c, a
	ld	a, (_pq_oct)
	add	a, a
	add	a, a
	or	a, c
	ld	(_pq_ko), a
	ld	a, (_pq_op4)
	or	a, a
	jr	z, 8$
	ld	a, (_pq_f2 + 1)
	ld	hl, #_pq_ko
	or	a, (hl)
	jr	9$
8$:	ld	a, (_UseOPL3)
	or	a, a
	jr	z, 10$
	xor	a, a
9$:	ld	b, a
	ld	de, (_pq_o1)
	ld	a, e
	add	a, #0xB0
	ld	e, a
	ld	a, b
	call	_oplSet
10$:	ld	a, (_pq_f1 + 1)
	ld	hl, #_pq_ko
	or	a, (hl)
	ld	b, a
	ld	de, (_pq_o2)
	ld	a, e
	add	a, #0xB0
	ld	e, a
	ld	a, b
	jp	_oplSet
90$:	; key bit off in B0h + DE
	ld	a, e
	add	a, #0xB0
	ld	e, a
	ld	hl, #_OPL3Regs
	add	hl, de
	ld	a, (hl)
	and	a, #0xDF
	jp	_oplSet
	__endasm;
}

// UnpackNote: Z80 asm. HL = &s, DE = &last_instrument; returns chanid bit 7 in A. BC walks the note bytes,
// D holds chanid and E the note byte. Same results as the vendored v1/v2 decoder.
bool UnpackNote(uint8_t **s_, uint8_t *li_) __naked {
	(void)s_; (void)li_;
	__asm
	ex	de, hl			; HL = li_, DE = s_
	push	de
	ld	a, (de)
	ld	c, a
	inc	de
	ld	a, (de)
	ld	b, a			; BC = s
	xor	a, a
	ld	(_InstNum), a
	ld	(_EffectNum), a
	ld	(_Param), a
	ld	a, (bc)
	inc	bc
	ld	d, a			; chanid
	ld	e, #0			; note
	ld	a, (_Version)
	cp	a, #2
	jr	c, 5$
	bit	6, d
	jr	z, 2$
	ld	a, (bc)
	inc	bc
	ld	e, a
	res	7, e
	rla
	jr	nc, 2$
	ld	a, (hl)			; retrigger last instrument
	ld	(_InstNum), a
2$:	bit	5, d
	jr	z, 3$
	ld	a, (bc)
	inc	bc
	ld	(_InstNum), a
	ld	(hl), a
3$:	bit	4, d
	jr	z, 9$
	ld	a, (bc)
	inc	bc
	ld	(_EffectNum), a
	ld	a, (bc)
	inc	bc
	ld	(_Param), a
	jr	9$
5$:	; version 1
	ld	a, (bc)
	inc	bc
	ld	e, a
	res	7, e
	and	a, #0x80
	rrca
	rrca
	rrca				; 10h if bit 7
	push	hl
	ld	l, a
	ld	a, (bc)
	inc	bc
	ld	h, a			; n
	rrca
	rrca
	rrca
	rrca
	and	a, #0x0F
	or	a, l
	ld	(_InstNum), a
	ld	l, a
	ld	a, h
	and	a, #0x0F
	ld	(_EffectNum), a
	jr	z, 6$
	ld	a, (bc)
	inc	bc
	ld	(_Param), a
6$:	ld	a, l
	pop	hl
	or	a, a
	jr	z, 9$
	ld	(hl), a
9$:	ld	a, e
	and	a, #0x0F
	ld	(_NoteNum), a
	ld	a, e
	rrca
	rrca
	rrca
	rrca
	and	a, #0x0F
	ld	(_OctaveNum), a
	pop	hl
	ld	(hl), c
	inc	hl
	ld	(hl), b
	ld	a, d
	rlca
	and	a, #1
	ret
	__endasm;
}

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

// LoadInstrumentOPL3: channel and operator rows by pointer, 8-bit volume maths (the vendored 16-bit products and
// divides by 64 give the same low 6 bits).
void LoadInstrumentOPL3(int channum_) {
	static const uint8_t blank[] = { 0, 0x3F, 0, 0xF0, 0 };
	uint8_t channum = (uint8_t)channum_;
	CChannel *chan = &Channels[channum];
	const CInstrument *inst = chan->Instrument;
	const uint16_t *regs;
	const bool *carriers;
	const uint8_t *op;
	uint8_t i, n, alg, ivol, vol;
	uint16_t reg;

	if (!inst)
		return;

	alg = inst->Algorithm;
	ivol = inst->Volume;
	chan->Volume = ivol;
	chan->DetuneA = (inst->Detune + 1) >> 1;
	chan->DetuneB = inst->Detune >> 1;

	if (UseOPL3) {
		if (channum < 6) {
			uint8_t mask = 1 << channum;
			SetOPL3(0x104, (OPL3Regs[0x104] & ~mask) | (alg == 2 || alg == 3 ? mask : 0));
		}
		SetOPL3(0xC0 + ChanOffsets3[channum], ((inst->Panning[1] ^ 3) << 4) | inst->Feedback[1] << 1 | (alg == 3 || alg == 5 || alg == 6 ? 1 : 0));
		SetOPL3(0xC0 + Chn2Offsets3[channum], ((inst->Panning[0] ^ 3) << 4) | inst->Feedback[0] << 1 | (alg == 1 || alg == 6 ? 1 : 0));
		regs = OpOffsets3[channum];
		n = 4;
	}
	else {
		SetOPL3(0xC0 + channum, ((inst->Panning[0] ^ 3) << 4) | inst->Feedback[0] << 1 | (alg == 1 ? 1 : 0));
		regs = OpOffsets2[channum];
		n = 2;
	}

	carriers = AlgCarriers[alg];
	op = inst->Operators[0];
	for (i = 0; i < n; i++, op += 5) {
		const uint8_t *o = (alg < 2 && i >= 2) ? blank : op;
		reg = regs[i];
		vol = ~o[1] & 0x3F;
		if (carriers[i]) {
			vol = (uint16_t)vol * ivol >> 6;
			vol = (uint16_t)vol * MasterVol >> 6;
		}
		SetOPL3(reg + 0x20, o[0]);
		SetOPL3(reg + 0x40, (o[1] & 0xC0) | ((vol ^ 0x3F) & 0x3F));
		SetOPL3(reg + 0x60, o[2]);
		SetOPL3(reg + 0x80, o[3]);
		SetOPL3(reg + 0xE0, o[4]);
	}
}

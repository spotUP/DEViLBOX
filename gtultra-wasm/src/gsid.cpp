/*
 * GTUltra reSID interface
 */

#define GSID_C

#include <stdlib.h>
#include "resid/sid.h"
#include "resid-fp/sidfp.h"

//#include "goattrk2.h"
#include "gsid.h"
#include "gsound.h"
#include "sid3host.h"

int clockrate;
int samplerate;
// 0 = reSID, 1 = SID3 core (sid3host). Chips 0 and 1 only.
int sid_engine = 0;
unsigned char sidreg[NUMSIDREGS];
unsigned char sidreg2[NUMSIDREGS];
unsigned char sidreg3[NUMSIDREGS];
unsigned char sidreg4[NUMSIDREGS];

unsigned char sidorder[] =
{ 0x15,0x16,0x18,0x17,
 0x05,0x06,0x02,0x03,0x00,0x01,0x04,
 0x0c,0x0d,0x09,0x0a,0x07,0x08,0x0b,
 0x13,0x14,0x10,0x11,0x0e,0x0f,0x12 };

unsigned char altsidorder[] =
{ 0x15,0x16,0x18,0x17,
 0x04,0x00,0x01,0x02,0x03,0x05,0x06,
 0x0b,0x07,0x08,0x09,0x0a,0x0c,0x0d,
 0x12,0x0e,0x0f,0x10,0x11,0x13,0x14 };

FILTERPARAMS filterparams =
{ 0.50f, 3.3e6f, 1.0e-4f,
 1147036.4394268463f, 274228796.97550374f, 1.0066634233403395f, 16125.154840564108f,
 5.5f, 20.f,
 0.9613160610660189f };

SID *sid = 0;
SID *sid2 = 0;
SID *sid3 = 0;
SID *sid4 = 0;
SIDFP *sidfp = 0;
SIDFP *sidfp2 = 0;
SIDFP *sidfp3 = 0;
SIDFP *sidfp4 = 0;

extern unsigned residdelay;
//extern unsigned editorInfo.adparam;

// from GTUltra.cfg:
// interpolate = interpolate&1 (0 or 1)
// usefp = interpolate >> 1 (2 or 3)
void sid_init(int speed, unsigned m, unsigned ntsc, unsigned interpolate, unsigned customclockrate, unsigned usefp)
{

	int c;

	if (ntsc) clockrate = NTSCCLOCKRATE;
	else clockrate = PALCLOCKRATE;

	if (customclockrate)
		clockrate = customclockrate;

	samplerate = speed;

	if (!usefp)
	{
		if (!sid) sid = new SID;
		if (!sid2) sid2 = new SID;
		if (!sid3) sid3 = new SID;
		if (!sid4) sid4 = new SID;


		if (sidfp)
		{
			delete sidfp;
			sidfp = NULL;
		}
		if (sidfp2)
		{
			delete sidfp2;
			sidfp2 = NULL;
		}
		if (sidfp3)
		{
			delete sidfp3;
			sidfp3 = NULL;
		}
		if (sidfp4)
		{
			delete sidfp4;
			sidfp4 = NULL;
		}
	}
	else
	{
		if (!sidfp) sidfp = new SIDFP;
		if (!sidfp2) sidfp2 = new SIDFP;
		if (!sidfp3) sidfp3 = new SIDFP;
		if (!sidfp4) sidfp4 = new SIDFP;

		if (sid)
		{
			delete sid;
			sid = NULL;
		}
		if (sid2)
		{
			delete sid2;
			sid2 = NULL;
		}
		if (sid3)
		{
			delete sid3;
			sid3 = NULL;
		}
		if (sid4)
		{
			delete sid4;
			sid4 = NULL;
		}
	}

	switch (interpolate)
	{
	case 0:
		if (sid) sid->set_sampling_parameters(clockrate, SAMPLE_FAST, speed);
		if (sid2) sid2->set_sampling_parameters(clockrate, SAMPLE_FAST, speed);
		if (sid3) sid3->set_sampling_parameters(clockrate, SAMPLE_FAST, speed);
		if (sid4) sid4->set_sampling_parameters(clockrate, SAMPLE_FAST, speed);

		if (sidfp) sidfp->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		if (sidfp2) sidfp2->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		if (sidfp3) sidfp3->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		if (sidfp4) sidfp4->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		break;

	default:
		if (sid) sid->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		if (sid2) sid2->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		if (sid3) sid3->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		if (sid4) sid4->set_sampling_parameters(clockrate, SAMPLE_INTERPOLATE, speed);
		if (sidfp) sidfp->set_sampling_parameters(clockrate, SAMPLE_RESAMPLE_INTERPOLATE, speed);
		if (sidfp2) sidfp2->set_sampling_parameters(clockrate, SAMPLE_RESAMPLE_INTERPOLATE, speed);
		if (sidfp3) sidfp3->set_sampling_parameters(clockrate, SAMPLE_RESAMPLE_INTERPOLATE, speed);
		if (sidfp4) sidfp4->set_sampling_parameters(clockrate, SAMPLE_RESAMPLE_INTERPOLATE, speed);
		break;
	}

	if (sid) sid->reset();
	if (sid2) sid2->reset();
	if (sid3) sid3->reset();
	if (sid4) sid4->reset();
	if (sidfp) sidfp->reset();
	if (sidfp2) sidfp2->reset();
	if (sidfp3) sidfp3->reset();
	if (sidfp4) sidfp4->reset();

	for (c = 0; c < NUMSIDREGS; c++)
	{
		sidreg[c] = 0x00;
		sidreg2[c] = 0x00;
		sidreg3[c] = 0x00;
		sidreg4[c] = 0x00;
	}
	if (m == 1)
	{
		if (sid) sid->set_chip_model(MOS8580);
		if (sid2) sid2->set_chip_model(MOS8580);
		if (sid3) sid3->set_chip_model(MOS8580);
		if (sid4) sid4->set_chip_model(MOS8580);
		if (sidfp) sidfp->set_chip_model(MOS8580);
		if (sidfp2) sidfp2->set_chip_model(MOS8580);
		if (sidfp3) sidfp3->set_chip_model(MOS8580);
		if (sidfp4) sidfp4->set_chip_model(MOS8580);
	}
	else
	{
		if (sid) sid->set_chip_model(MOS6581);
		if (sid2) sid2->set_chip_model(MOS6581);
		if (sid3) sid3->set_chip_model(MOS6581);
		if (sid4) sid4->set_chip_model(MOS6581);
		if (sidfp) sidfp->set_chip_model(MOS6581);
		if (sidfp2) sidfp2->set_chip_model(MOS6581);
		if (sidfp3) sidfp3->set_chip_model(MOS6581);
		if (sidfp4) sidfp4->set_chip_model(MOS6581);

	}

	if (sidfp)
	{
		sidfp->get_filter().set_distortion_properties(
			filterparams.distortionrate,
			filterparams.distortionpoint,
			filterparams.distortioncfthreshold);
		sidfp->get_filter().set_type3_properties(
			filterparams.type3baseresistance,
			filterparams.type3offset,
			filterparams.type3steepness,
			filterparams.type3minimumfetresistance);
		sidfp->get_filter().set_type4_properties(
			filterparams.type4k,
			filterparams.type4b);
		sidfp->set_voice_nonlinearity(
			filterparams.voicenonlinearity);
	}

	if (sidfp2)
	{
		sidfp2->get_filter().set_distortion_properties(
			filterparams.distortionrate,
			filterparams.distortionpoint,
			filterparams.distortioncfthreshold);
		sidfp2->get_filter().set_type3_properties(
			filterparams.type3baseresistance,
			filterparams.type3offset,
			filterparams.type3steepness,
			filterparams.type3minimumfetresistance);
		sidfp2->get_filter().set_type4_properties(
			filterparams.type4k,
			filterparams.type4b);
		sidfp2->set_voice_nonlinearity(
			filterparams.voicenonlinearity);
	}

	if (sidfp3)
	{
		sidfp3->get_filter().set_distortion_properties(
			filterparams.distortionrate,
			filterparams.distortionpoint,
			filterparams.distortioncfthreshold);
		sidfp3->get_filter().set_type3_properties(
			filterparams.type3baseresistance,
			filterparams.type3offset,
			filterparams.type3steepness,
			filterparams.type3minimumfetresistance);
		sidfp3->get_filter().set_type4_properties(
			filterparams.type4k,
			filterparams.type4b);
		sidfp3->set_voice_nonlinearity(
			filterparams.voicenonlinearity);
	}

	if (sidfp4)
	{
		sidfp4->get_filter().set_distortion_properties(
			filterparams.distortionrate,
			filterparams.distortionpoint,
			filterparams.distortioncfthreshold);
		sidfp4->get_filter().set_type3_properties(
			filterparams.type3baseresistance,
			filterparams.type3offset,
			filterparams.type3steepness,
			filterparams.type3minimumfetresistance);
		sidfp4->get_filter().set_type4_properties(
			filterparams.type4k,
			filterparams.type4b);
		sidfp4->set_voice_nonlinearity(
			filterparams.voicenonlinearity);
	}
}

unsigned char sid_getorder(unsigned char index,unsigned int adparam)
{
	if (adparam >= 0xf000)
		return altsidorder[index];
	else
		return sidorder[index];
}

int sdb = 0;
int sid_debug()
{
	return sid->debugCount;

//	return sdb;

}

// TrueStereo = each buffer size = samples*2
// Left = 0-samples-1
// Right = samples>s(amples*2)-1
// Point every existing chip's scope tap at tap[chip*3+voice] (cap samples each)
// and restart it. tap == NULL turns the taps off.
void sid_set_voice_taps(short *tap, int cap)
{
	SID *chips[4] = { sid, sid2, sid3, sid4 };
	for (int c = 0; c < 4; c++)
	{
		if (!chips[c]) continue;
		if (tap) chips[c]->set_voice_tap(tap + (c*3+0)*cap, tap + (c*3+1)*cap, tap + (c*3+2)*cap, cap);
		else chips[c]->set_voice_tap(0, 0, 0, 0);
	}
	sid3host_set_taps(tap, cap);
}

// Point every existing chip's filtered voice stems at stem[chip*3+voice]
// (cap samples each) and restart them. stem == NULL turns them off.
void sid_set_voice_stems(short *stem, int cap)
{
	SID *chips[4] = { sid, sid2, sid3, sid4 };
	for (int c = 0; c < 4; c++)
	{
		if (!chips[c]) continue;
		if (stem) chips[c]->set_voice_stems(stem + (c*3+0)*cap, stem + (c*3+1)*cap, stem + (c*3+2)*cap, cap);
		else chips[c]->set_voice_stems(0, 0, 0, 0);
	}
	sid3host_set_stems(stem, cap);
}

// Samples the chip's tap received since sid_set_voice_taps.
int sid_voice_tap_count(int chip)
{
	if (sid_engine) return sid3host_tap_count(chip);
	SID *chips[4] = { sid, sid2, sid3, sid4 };
	SID *c = (chip >= 0 && chip < 4) ? chips[chip] : 0;
	return c ? c->voice_tap_count() : 0;
}

// reSID's own FC -> Hz curve for the active chip model (SID 303 voice cutoff remap).
int sid_fc_points(const int (**points)[2])
{
	const fc_point *p = 0;
	int n = 0;
	if (sid) sid->fc_default(p, n);
	*points = (const int (*)[2])p;
	return p ? n : 0;
}

int sid_fillbuffer(short *lptr, short *rptr, short *lptr2, short *rptr2, int samples, int bufferHalfSize,unsigned int adparam)
{
	int tdelta;
	int tdelta2;
	int result = 0;
	int total = 0;
	int c;

	if (sid_engine)
	{
		static int lastRate = 0, lastClock = 0;
		sid3host_set_core(sid_engine == 2);
		if (!sid3host_init()) return 0;
		if (samplerate != lastRate || clockrate != lastClock)
		{
			sid3host_set_clock(samplerate, clockrate);
			lastRate = samplerate;
			lastClock = clockrate;
		}
		for (c = 0; c < NUMSIDREGS; c++)
		{
			unsigned char o = sid_getorder(c, adparam);
			sid3host_write_chip(0, o, sidreg[o]);
			sid3host_write_chip(1, o, sidreg2[o]);
		}
		return sid3host_render(lptr, rptr, samples);
	}

	int badline = rand() % NUMSIDREGS;

	tdelta = clockrate * samples / samplerate;
	if (tdelta <= 0) return total;


	for (c = 0; c < NUMSIDREGS; c++)
	{
		unsigned char o = sid_getorder(c,adparam);

		// Extra delay for loading the waveform (and mt_chngate,x)
		if ((o == 4) || (o == 11) || (o == 18))
		{
			tdelta2 = SIDWAVEDELAY;
			if (sid) result = sid->clock(tdelta2, lptr, samples, bufferHalfSize);
			if (sidfp) result = sidfp->clock(tdelta2, lptr, samples, bufferHalfSize);
			tdelta2 = SIDWAVEDELAY;
			if (sid2) sid2->clock(tdelta2, rptr, samples, bufferHalfSize);
			if (sidfp2) sidfp2->clock(tdelta2, rptr, samples, bufferHalfSize);

			tdelta2 = SIDWAVEDELAY;
			if (sid3) sid3->clock(tdelta2, lptr2, samples, bufferHalfSize);
			if (sidfp3) sidfp3->clock(tdelta2, lptr2, samples, bufferHalfSize);

			tdelta2 = SIDWAVEDELAY;
			if (sid4) sid4->clock(tdelta2, rptr2, samples, bufferHalfSize);
			if (sidfp4) sidfp4->clock(tdelta2, rptr2, samples, bufferHalfSize);

			total += result;
			lptr += result;
			rptr += result;
			lptr2 += result;
			rptr2 += result;
			samples -= result;
			tdelta -= SIDWAVEDELAY;
		}

		// Possible random badline delay once per writing
		if ((badline == c) && (residdelay))
		{
			tdelta2 = residdelay;
			if (sid) result = sid->clock(tdelta2, lptr, samples, bufferHalfSize);
			if (sidfp) result = sidfp->clock(tdelta2, lptr, samples, bufferHalfSize);
			tdelta2 = residdelay;
			if (sid2) sid2->clock(tdelta2, rptr, samples, bufferHalfSize);
			if (sidfp2) sidfp2->clock(tdelta2, rptr, samples, bufferHalfSize);

			tdelta2 = residdelay;
			if (sid3) sid3->clock(tdelta2, lptr2, samples, bufferHalfSize);
			if (sidfp3) sidfp3->clock(tdelta2, lptr2, samples, bufferHalfSize);

			tdelta2 = residdelay;
			if (sid4) sid4->clock(tdelta2, rptr2, samples, bufferHalfSize);
			if (sidfp4) sidfp4->clock(tdelta2, rptr2, samples, bufferHalfSize);

			total += result;
			lptr += result;
			rptr += result;
			lptr2 += result;
			rptr2 += result;
			samples -= result;
			tdelta -= residdelay;
		}

		if (sid) sid->write(o, sidreg[o]);
		if (sidfp) sidfp->write(o, sidreg[o]);
		if (sid2) sid2->write(o, sidreg2[o]);
		if (sidfp2) sidfp2->write(o, sidreg2[o]);
		if (sid3) sid3->write(o, sidreg3[o]);
		if (sidfp3) sidfp3->write(o, sidreg3[o]);
		if (sid4) sid4->write(o, sidreg4[o]);
		if (sidfp4) sidfp4->write(o, sidreg4[o]);

		tdelta2 = SIDWRITEDELAY;
		if (sid) result = sid->clock(tdelta2, lptr, samples, bufferHalfSize);
		if (sidfp) result = sidfp->clock(tdelta2, lptr, samples, bufferHalfSize);
		tdelta2 = SIDWRITEDELAY;
		if (sid2) sid2->clock(tdelta2, rptr, samples, bufferHalfSize);
		if (sidfp2) sidfp2->clock(tdelta2, rptr, samples, bufferHalfSize);
		tdelta2 = SIDWRITEDELAY;
		if (sid3) sid3->clock(tdelta2, lptr2, samples, bufferHalfSize);
		if (sidfp3) sidfp3->clock(tdelta2, lptr2, samples, bufferHalfSize);
		tdelta2 = SIDWRITEDELAY;
		if (sid4) sid4->clock(tdelta2, rptr2, samples, bufferHalfSize);
		if (sidfp4) sidfp4->clock(tdelta2, rptr2, samples, bufferHalfSize);

		total += result;
		lptr += result;
		rptr += result;
		lptr2 += result;
		rptr2 += result;
		samples -= result;
		tdelta -= SIDWRITEDELAY;

		if (tdelta <= 0) return total;
	}

	tdelta2 = tdelta;
	if (sid) result = sid->clock(tdelta2, lptr, samples, bufferHalfSize);
	if (sidfp) result = sidfp->clock(tdelta2, lptr, samples, bufferHalfSize);
	tdelta2 = tdelta;
	if (sid2) result = sid2->clock(tdelta2, rptr, samples, bufferHalfSize);
	if (sidfp2) result = sidfp2->clock(tdelta2, rptr, samples, bufferHalfSize);
	tdelta2 = tdelta;
	if (sid3) result = sid3->clock(tdelta2, lptr2, samples, bufferHalfSize);
	if (sidfp3) result = sidfp3->clock(tdelta2, lptr2, samples, bufferHalfSize);
	tdelta2 = tdelta;
	if (sid4) result = sid4->clock(tdelta2, rptr2, samples, bufferHalfSize);
	if (sidfp4) result = sidfp4->clock(tdelta2, rptr2, samples, bufferHalfSize);

	total += result;
	lptr += result;
	rptr += result;
	lptr2 += result;
	rptr2 += result;
	samples -= result;

	// Loop extra cycles until all samples produced
	while (samples)
	{
		tdelta = clockrate * samples / samplerate;
		if (tdelta <= 0) return total;

		if (sid) result = sid->clock(tdelta, lptr, samples, bufferHalfSize);
		if (sidfp) result = sidfp->clock(tdelta, lptr, samples, bufferHalfSize);
		tdelta = clockrate * samples / samplerate;
		if (sid2) result = sid2->clock(tdelta, rptr, samples, bufferHalfSize);
		if (sidfp2) result = sidfp2->clock(tdelta, rptr, samples, bufferHalfSize);
		tdelta = clockrate * samples / samplerate;
		if (sid3) result = sid3->clock(tdelta, lptr2, samples, bufferHalfSize);
		if (sidfp3) result = sidfp3->clock(tdelta, lptr2, samples, bufferHalfSize);
		tdelta = clockrate * samples / samplerate;
		if (sid4) result = sid4->clock(tdelta, rptr2, samples, bufferHalfSize);
		if (sidfp4) result = sidfp4->clock(tdelta, rptr2, samples, bufferHalfSize);
		total += result;
		lptr += result;
		rptr += result;
		lptr2 += result;
		rptr2 += result;
		samples -= result;
	}


	return total;

}

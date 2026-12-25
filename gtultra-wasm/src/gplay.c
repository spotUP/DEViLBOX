//
// GTUltra Play routine (currently a modifieid GOATTRACKER v2 playroutine)
//

#define GPLAY_C

#include "goattrk2.h"
#include "sid3host.h"

//#define JP_NEW_FEATURES

unsigned char freqtbllo[] = {
  0x17,0x27,0x39,0x4b,0x5f,0x74,0x8a,0xa1,0xba,0xd4,0xf0,0x0e,
  0x2d,0x4e,0x71,0x96,0xbe,0xe8,0x14,0x43,0x74,0xa9,0xe1,0x1c,
  0x5a,0x9c,0xe2,0x2d,0x7c,0xcf,0x28,0x85,0xe8,0x52,0xc1,0x37,
  0xb4,0x39,0xc5,0x5a,0xf7,0x9e,0x4f,0x0a,0xd1,0xa3,0x82,0x6e,
  0x68,0x71,0x8a,0xb3,0xee,0x3c,0x9e,0x15,0xa2,0x46,0x04,0xdc,
  0xd0,0xe2,0x14,0x67,0xdd,0x79,0x3c,0x29,0x44,0x8d,0x08,0xb8,
  0xa1,0xc5,0x28,0xcd,0xba,0xf1,0x78,0x53,0x87,0x1a,0x10,0x71,
  0x42,0x89,0x4f,0x9b,0x74,0xe2,0xf0,0xa6,0x0e,0x33,0x20,0xff,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00 };

unsigned char freqtblhi[] = {
  0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x02,
  0x02,0x02,0x02,0x02,0x02,0x02,0x03,0x03,0x03,0x03,0x03,0x04,
  0x04,0x04,0x04,0x05,0x05,0x05,0x06,0x06,0x06,0x07,0x07,0x08,
  0x08,0x09,0x09,0x0a,0x0a,0x0b,0x0c,0x0d,0x0d,0x0e,0x0f,0x10,
  0x11,0x12,0x13,0x14,0x15,0x17,0x18,0x1a,0x1b,0x1d,0x1f,0x20,
  0x22,0x24,0x27,0x29,0x2b,0x2e,0x31,0x34,0x37,0x3a,0x3e,0x41,
  0x45,0x49,0x4e,0x52,0x57,0x5c,0x62,0x68,0x6e,0x75,0x7c,0x83,
  0x8b,0x93,0x9c,0xa5,0xaf,0xb9,0xc4,0xd0,0xdd,0xea,0xf8,0xff,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00 };

int getClosestNote(int freq)
{
	int diff = 9999999;
	int closestNote = 9999;
	for (int i = 0;i < 96;i++)
	{
		int f = (freqtblhi[i] << 8) + freqtbllo[i];
		int d = freq - f;
		if (d < 0)
			d = -d;
		if (d > diff)
			return closestNote;
		diff = d;
		closestNote = i;
	}
	return closestNote;
}


GTOBJECT gtObject;
GTOBJECT gtEditorObject;
GTOBJECT gtLoopObject;
GTOBJECT gtEditorLoopObject;

int jpd = 0;
int releasetimes[16] = { 6, 24, 48, 72, 114, 168, 204, 240, 300, 750, 1500, 2400, 3000, 9000, 15000, 24000 };


void sequencer(int c, CHN *cptr, GTOBJECT *gt);

void initchannels(GTOBJECT *gt)
{
	int c;
	CHN *cptr = &gt->chn[0];

	memset(gt->chn, 0, sizeof gt->chn);

	for (c = 0; c < MAX_PLAY_CH; c++)
	{
		gt->chn[c].trans = 0;
		gt->chn[c].instr = 1;
		if (editorInfo.multiplier)
			cptr->tempo = 6 * editorInfo.multiplier - 1;
		else
			cptr->tempo = 6 - 1;
		cptr++;
	}

	if (editorInfo.multiplier)
	{
		gt->funktable[0] = 9 * editorInfo.multiplier - 1;
		gt->funktable[1] = 6 * editorInfo.multiplier - 1;
	}
	else
	{
		gt->funktable[0] = 9 - 1;
		gt->funktable[1] = 6 - 1;
	}
}

void initsong(int num, int mode, GTOBJECT *gt)
{
	int loopChannel = 0;
	gtKnobCommandsReset(); /* knob commands are song state: every start plays the set's own knobs until the first B */
	if (editorInfo.editmode == EDIT_PATTERN)
		loopChannel = editorInfo.epchn;
	else if (editorInfo.editmode == EDIT_ORDERLIST)
		loopChannel = editorInfo.eschn;

	loopChannel = getActualChannel(editorInfo.esnum, loopChannel);	// 1.1.7 FIX (need 0-11 for masterloop) 3/5/2022
	gt->masterLoopChannel = loopChannel;
	gt->masterLoopSubSong = editorInfo.esnum;

	gt->loopEnabledFlag = 0;

	sound_suspend();
	gt->songinit = PLAY_STOPPED;
	gt->psnum = num;
	gt->songinit = mode;
	gt->disableLoopSearch = 0;
	gt->startpattpos = 0;

	for (int i = 0;i < MAX_PLAY_CH;i++)
	{
		gt->loopEndChn[i].pattptr = -1;
	}

	sound_flush();
}

void initsongpos(int num, int mode, int pattpos, GTOBJECT *gt)
{
	gt->loopEnabledFlag = 0;

	sound_suspend();
	gt->songinit = PLAY_STOPPED;
	gt->psnum = num;
	gt->songinit = mode;
	gt->startpattpos = pattpos;
	gt->disableLoopSearch = 0;
	sound_flush();
}

void stopsong(GTOBJECT *gt)
{
	// JP removed this. Allows F4 to stop jamming notes with long release
//	if (gt->songinit != PLAY_STOPPED)
//	{

	sound_suspend();

	gt->songinit = PLAY_STOP;


	sound_flush();


	for (int c = 0; c < MAX_PLAY_CH; c++)
	{
		gt->chn[c].instr = 0;
		gt->chn[c].releaseTime = 0;
	}
	//	}
}

void rewindsong(GTOBJECT *gt)
{
	if (gt->lastsonginit == PLAY_BEGINNING)
		gt->lastsonginit = PLAY_POS;
	initsong(gt->psnum, gt->lastsonginit, gt);
}

void playtestnote(int note, int ins, int chnnum, GTOBJECT *gt)
{
	int c2 = getActualChannel(editorInfo.esnum, chnnum);	// 0-12

	c2 = chnnum;


	if (note == KEYON) return;
	if ((note == REST) || (note == KEYOFF))
	{
		releasenote(chnnum, gt);
		return;
	}


	if (!(instr[ins].gatetimer & 0x40))
	{
		gt->chn[c2].gate = 0xfe; // Keyoff
	//	gt->chn[c2].gate = 0xff;
		if (!(instr[ins].gatetimer & 0x80))
		{
			if (!gt->noSIDWrites)
			{
				int i = c2 / 3;
				gt->sidreg[i][0x5 + (c2 % 3) * 7] = (editorInfo.adparam >> 8); // Hardrestart
				gt->sidreg[i][0x6 + (c2 % 3) * 7] = (editorInfo.adparam & 0xff);

			}
		}
	}

	/* a retrigger after a jam slide is a fresh note, not another portamento */
	if (gt->chn[c2].jamSlide)
	{
		gt->chn[c2].jamSlide = 0;
		gt->chn[c2].newcommand = 0;
		gt->chn[c2].newcmddata = 0;
	}
	gt->chn[c2].requestKeyOff = 0xff;
	gt->chn[c2].releasePending = 0;
	/* the held jam key owns the channel until key-up; the song's instrument comes back at its next row after that */
	if (!gt->chn[c2].jamHeld && gt->songinit != PLAY_STOPPED)
		gt->chn[c2].jamRestoreInstr = gt->chn[c2].instr + 1;
	gt->chn[c2].jamHeld = 1;
	gt->chn[c2].instr = ins;
	gt->chn[c2].newnote = note;
	gt->chn[c2].pan = 0x7;

	if (gt->songinit == PLAY_STOPPED)
	{
		gt->chn[c2].releaseTime = 0;
		gt->chn[c2].tick = (instr[ins].gatetimer & 0x3f) + 1;
		gt->chn[c2].gatetimer = instr[ins].gatetimer & 0x3f;
	}
}

/* TD-3 legato for the jam: a key pressed while this channel's jam key is still held glides to the new note
   (tone portamento at the instrument's speed-table row, the SID 303 set's slide speed) with no gate-off,
   hard restart or ADSR/filter restart. Nothing held: a normal retrigger. Song rows are untouched.
   shortcut: constant slide speed, not the constant-time per-interval speeds sid303Slides.ts writes for patterns. */
void playtestnoteslide(int note, int ins, int chnnum, GTOBJECT *gt)
{
	int c2 = chnnum;
	if (note < FIRSTNOTE || note > LASTNOTE || !gt->chn[c2].jamHeld || gt->chn[c2].releasePending ||
		(gt->chn[c2].newnote && !gt->chn[c2].jamSlide))	/* held note not keyed yet: nothing to glide from */
	{
		playtestnote(note, ins, chnnum, gt);
		return;
	}
	gt->chn[c2].jamSlide = 1;
	gt->chn[c2].newcommand = CMD_TONEPORTA;
	gt->chn[c2].newcmddata = instr[ins].ptr[STBL];
	gt->chn[c2].instr = ins;
	gt->chn[c2].newnote = note;
	gt->chn[c2].requestKeyOff = 0xff;
	if (gt->songinit == PLAY_STOPPED)
		gt->chn[c2].tick = 1;	/* glide from the next frame */
}

void releasenote(int chnnum, GTOBJECT *gt)
{
	int c2 = getActualChannel(editorInfo.esnum, chnnum);	// 0-12
	gt->chn[c2].jamHeld = 0;
	// A tap shorter than the hard restart would mask the coming key-on (gate & requestKeyOff): every tap must sound
	if (gt->chn[c2].newnote)
	{
		gt->chn[c2].releasePending = 1;
		return;
	}
	gt->chn[c2].gate = 0xfe;
	gt->chn[c2].requestKeyOff = 0xfe;
}

void mutechannel(int chnnum, GTOBJECT *gt)
{
	int c2 = getActualChannel(editorInfo.esnum, chnnum);	// 0-12

	gt->chn[c2].mute ^= 1;
}

int isplaying(GTOBJECT *gt)
{
	return (gt->songinit != PLAY_STOPPED);
}

/*
 * SID 303 fake self-oscillation (gt_set_live_self_osc): a real 303 at top resonance rings a near-sine at the
 * cutoff. Voice 1 of the first SID chip the song does not use (gtSelfOscSpareChip) plays a triangle at the
 * frequency the 303 chip's filter cutoff register sits at this frame, gated with the 303 voice, sustain = level,
 * through a filter mirrored from the 303's chip so the resonant peak rounds it toward a sine. No song register is
 * touched; GTUltraBridge mixes that chip into both sides only while it is in use. A song using all four chips: off.
 */
int gtLiveSelfOsc[4];            /* 0 = off, 1..15 = sustain level */
unsigned char gtLiveSelfOscWave[4] = {0x10, 0x10, 0x10, 0x10}; /* waveform bits; 0x04 = ring-modulated by the 303's pitch */
int gtSelfOscSpareChip = -1;     /* chip carrying the tone this frame, -1 = none */

static void gtSelfOscFrame(GTOBJECT *gt)
{
	/* 0 = not yet set (a new song before its first play): one chip, as gt_play defaults it */
	int songChips = editorInfo.maxSIDChannels ? (editorInfo.maxSIDChannels + 2) / 3 : 1, spare = -1;
	for (int i = 0; i < songChips && i < 4; i++)
	{
		if (!gtLiveSelfOsc[i] || songChips >= 4) continue;
		int v303 = -1;
		for (int v = 0; v < 3 && v303 < 0; v++)
			if ((gt->filterInfo[i].filterctrl & (1 << v)) && gt->chn[i * 3 + v].instr) v303 = v;
		if (v303 < 0) continue;
		int t = spare = songChips; /* one spare chip: a second 303 chip in the same frame takes it over */
		for (int r = 0x15; r <= 0x18; r++) gt->sidreg[t][r] = gt->sidreg[i][r];
		gt->sidreg[t][0x17] = (unsigned char)((gt->sidreg[i][0x17] & 0xf0) | 1);
		/* voice 3 runs silent at the 303's pitch: the ring source for voice 1 */
		gt->sidreg[t][14] = gt->sidreg[i][7 * v303];
		gt->sidreg[t][15] = gt->sidreg[i][7 * v303 + 1];
		gt->sidreg[t][18] = 0x00;
		/* cutoff register -> Hz: reSID's own curve, same interpolation as buildCutoffCurve (GTUltraBridge.cpp) */
		const int (*pts)[2] = 0;
		int n = sid_fc_points(&pts), fc = (unsigned char)gt->sidreg[i][0x16] << 3;
		double hz = n ? pts[n - 1][1] : fc * 6.1;
		for (int k = 1; k < n; k++)
			if (fc <= pts[k][0])
			{
				int x0 = pts[k - 1][0], x1 = pts[k][0];
				hz = x1 > x0 ? pts[k - 1][1] + (double)(pts[k][1] - pts[k - 1][1]) * (fc - x0) / (x1 - x0) : pts[k][1];
				break;
			}
		double f = hz * 16777216.0 / (editorInfo.ntsc ? 1022727.0 : 985248.0);
		unsigned int freg = f > 65535.0 ? 65535u : (unsigned int)(f + 0.5);
		gt->sidreg[t][0] = freg & 0xff;
		gt->sidreg[t][1] = freg >> 8;
		gt->sidreg[t][4] = (unsigned char)(gtLiveSelfOscWave[i] | (gt->sidreg[i][0x4 + 7 * v303] & 1));
		gt->sidreg[t][5] = 0x00;
		gt->sidreg[t][6] = (unsigned char)(gtLiveSelfOsc[i] << 4);
	}
	if (gtSelfOscSpareChip >= songChips && gtSelfOscSpareChip != spare)
		for (int r = 0; r < 0x19; r++) gt->sidreg[gtSelfOscSpareChip][r] = 0; /* released: the chip goes quiet for the next song */
	gtSelfOscSpareChip = spare;
}

void playroutine(GTOBJECT *gt)
{
	INSTR *iptr;
	CHN *cptr = &gt->chn[0];
	int c;

	if ((gt->songinit > 0) && (gt->songinit < PLAY_STOPPED))
	{
		gt->lastsonginit = gt->songinit;

		for (int i = 0;i < 4;i++)
		{
			gt->filterInfo[i].filterctrl = 0;
			gt->filterInfo[i].filterptr = 0;
		}

		resettime(gt);

		if ((gt->songinit == 0x02) || (gt->songinit == 0x03))
		{
			for (c = 0; c < editorInfo.maxSIDChannels; c++)
			{
				int c2 = getActualChannel(editorInfo.esnum, c);	// 0-12
				int songNum = getActualSongNumber(editorInfo.esnum, c2);
				int c3 = c % 6;


				if (editorInfo.expandOrderListView == 0)
				{
					if (gt->editorUndoInfo.editorInfo[c2].espos >= songlen[songNum][c3])
						gt->songinit = 0x01;
				}
				else
				{
					if (gt->editorUndoInfo.editorInfo[c2].espos >= songOrderLength[songNum][c3] - 1)	// 1.3.3
						gt->songinit = 0x01;
				}

			}
		}

		for (c = 0; c < MAX_PLAY_CH; c++)
		{

			cptr->instr = 0;
			cptr->jamHeld = 0;
			cptr->jamRestoreInstr = 0;
			cptr->nextPatternTriggered = 0;
			cptr->releaseTime = 0;
			cptr->requestKeyOff = 0xff;
			cptr->portCounter = 0;
			cptr->songptr = 0;
			cptr->command = 0;
			cptr->cmddata = 0;
			cptr->newcommand = 0;
			cptr->newcmddata = 0;
			cptr->advance = 1;
			cptr->wave = 0;
			cptr->loopCount = 0;
			cptr->ptr[WTBL] = 0;
			cptr->newnote = 0;
			cptr->repeat = 0;
			if (editorInfo.multiplier)
				cptr->tick = 6 * editorInfo.multiplier - 1;
			else
				cptr->tick = 6 - 1;
			cptr->gatetimer = instr[1].gatetimer & 0x3f;
			cptr->pattptr = 0x7fffffff;

			cptr->lastpattptr = cptr->pattptr;
			cptr->lastsongptr = cptr->songptr;
			cptr->playrow = gt->startpattpos;
			cptr->playsongptr = cptr->songptr;

			if (cptr->tempo < 2) cptr->tempo = 0;

			if (c < editorInfo.maxSIDChannels)
			{
				switch (gt->songinit)
				{
				case PLAY_BEGINNING:
					if (editorInfo.multiplier)
					{
						gt->funktable[0] = 9 * editorInfo.multiplier - 1;
						gt->funktable[1] = 6 * editorInfo.multiplier - 1;
						cptr->tempo = 6 * editorInfo.multiplier - 1;
					}
					else
					{
						gt->funktable[0] = 9 - 1;
						gt->funktable[1] = 6 - 1;
						cptr->tempo = 6 - 1;
					}
					if ((instr[MAX_INSTR - 1].ad >= 2) && (!(instr[MAX_INSTR - 1].ptr[WTBL])))
						cptr->tempo = instr[MAX_INSTR - 1].ad - 1;
					cptr->trans = 0;
					cptr->instr = 1;
					sequencer(c, cptr, gt);
					break;

				case PLAY_PATTERN:
					cptr->advance = 0;
					cptr->pattptr = gt->startpattpos * 4;
					cptr->pattnum = gt->editorUndoInfo.editorInfo[c].epnum;
					if (cptr->pattptr >= (pattlen[cptr->pattnum] * 4))
						cptr->pattptr = 0;
					break;

				case PLAY_POS:
					cptr->songptr = gt->editorUndoInfo.editorInfo[c].espos;
					sequencer(c, cptr, gt);
					break;
				}
			}
			cptr++;
		}
		if (gt->songinit != PLAY_STOP)
			gt->songinit = 0;
		else
			gt->songinit = PLAY_STOPPED;

		int baseSong = getActualSongNumber(gt->psnum, 0);

		for (int i = 0;i < editorInfo.maxSIDChannels;i++)
		{

			int j = i / 6;
			int k = i % 6;

			if (editorInfo.expandOrderListView == 0)
			{
				if (!songlen[baseSong + j][k])
				{
					gt->songinit = PLAY_STOPPED; // Zero length song
					break;
				}
			}
			else
			{
				if (!songOrderLength[baseSong + j][k])
				{
					gt->songinit = PLAY_STOPPED; // Zero length song
					break;
				}
			}
		}

		gt->startpattpos = 0;


		return;	// JP Added this. Just to make sure nothing futher causes problems 22Aug2022
	}
	else
	{

		for (int i = 0;i < 4;i++)
		{
			if (gt->filterInfo[i].filterptr)
			{
				// Filter jump
				if (ltable[FTBL][gt->filterInfo[i].filterptr - 1] == 0xff)
				{
					gt->filterInfo[i].filterptr = rtable[FTBL][gt->filterInfo[i].filterptr - 1];
					if (!gt->filterInfo[i].filterptr) goto FILTERSTOP;
				}

				if (!gt->filterInfo[i].filtertime)
				{
					// Filter set
					if (ltable[FTBL][gt->filterInfo[i].filterptr - 1] >= 0x80)
					{
						gt->filterInfo[i].filtertype = ltable[FTBL][gt->filterInfo[i].filterptr - 1] & 0x70;
						gt->filterInfo[i].filterctrl = rtable[FTBL][gt->filterInfo[i].filterptr - 1];
						gt->filterInfo[i].filterptr++;
						// Can be combined with cutoff set
						if (ltable[FTBL][gt->filterInfo[i].filterptr - 1] == 0x00)
						{
							gt->filterInfo[i].filtercutoff = rtable[FTBL][gt->filterInfo[i].filterptr - 1];
							gt->filterInfo[i].filterptr++;
						}
					}
					else
					{
						// New modulation step
						if (ltable[FTBL][gt->filterInfo[i].filterptr - 1])
							gt->filterInfo[i].filtertime = ltable[FTBL][gt->filterInfo[i].filterptr - 1];
						else
						{
							// Cutoff set
							gt->filterInfo[i].filtercutoff = rtable[FTBL][gt->filterInfo[i].filterptr - 1];
							gt->filterInfo[i].filterptr++;
						}
					}
				}
				// Filter modulation
				if (gt->filterInfo[i].filtertime)
				{
					gt->filterInfo[i].filtercutoff += rtable[FTBL][gt->filterInfo[i].filterptr - 1];
					gt->filterInfo[i].filtertime--;
					if (!gt->filterInfo[i].filtertime) gt->filterInfo[i].filterptr++;
				}
			}
		FILTERSTOP:

			if (!gt->noSIDWrites)
			{
				gt->sidreg[i][0x15] = 0x00;
				/* SID 303 voice knobs: live shift over whatever the song's filter programs play (gt_set_live_filter_offset) */
				/* flat SID 303 knob commands (gtKnobCommand) replace the set's flat row values while a flat set plays on the chip */
				const int *kc = gtKnobCmd[i]; int knobs = gtEnvInstr[i] >= 0;
				int res = (knobs && kc[1] >= 0 ? kc[1] : gt->filterInfo[i].filterctrl >> 4) + gtLiveResonanceOffset[i];
				int mask = knobs && kc[8] >= 0 ? kc[8] & 0x0f : gt->filterInfo[i].filterctrl & 0x0f;
				unsigned char type = gt->filterInfo[i].filtertype;
				if (knobs && kc[7] > 0) type = (unsigned char)((type & ~0x70) | (kc[7] & 0x70));
				int cut = (knobs && kc[0] >= 0 ? kc[0] : gt->filterInfo[i].filtercutoff) + gtLiveEnvelopeOffset(i);
				gt->sidreg[i][0x16] = gtLiveCutoffMap[i][cut < 0 ? 0 : cut > 255 ? 255 : cut];
				gt->sidreg[i][0x17] = (unsigned char)(((res < 0 ? 0 : res > 15 ? 15 : res) << 4) | mask);
				if (gtLiveFilterType[i]) type = (unsigned char)((type & ~0x70) | gtLiveFilterType[i]);
				/* lift past nibble 15 (set already at full resonance): the extra knob travel is the squelch, not dead */
				else if (!sid_engine && res > 15 && gtLiveResonanceOffset[i] > 0 && (type & 0x70) == 0x10) type = (unsigned char)(type | 0x20);
				gt->sidreg[i][0x18] = type | gt->masterfader;
			}
		}

	//	printf("---Update---\n");

		for (c = 0; c < MAX_PLAY_CH; c++)
		{
			int sidIndex = c / 3;

			// The deferred release lands one frame after the key-on, so the SID sees the gate open
			if (cptr->releasePending && !cptr->newnote)
			{
				cptr->releasePending = 0;
				cptr->gate = 0xfe;
				cptr->requestKeyOff = 0xfe;
			}

			iptr = &instr[cptr->instr];


			// JP Check for max playing SID count here!
			// (we process 12 channels to allow for poly mode, but only want to process, say, 3 channels for playing song)

			// Reset tempo in jammode
			// JP 22Aug2022 - Fix .. Only had one & 
			if ((gt->songinit == PLAY_STOPPED && cptr->tempo < 2) || c >= editorInfo.maxSIDChannels)// JP FEB 17 added maxSIDChannel check
			{
				if (editorInfo.multiplier)
					cptr->tempo = 6 * editorInfo.multiplier - 1;
				else
					cptr->tempo = 6 - 1;
			}

			// Decrease tick

			cptr->tick--;
			if (!cptr->tick)
				goto TICK0;

			// Tick N
			// Reload counter
			if (cptr->tick >= 0x80)		// gone negative
			{
				if (cptr->tempo >= 2)
					cptr->tick = cptr->tempo;
				else
				{
					// Set funktempo, switch between 2 values
					cptr->tick = gt->funktable[cptr->tempo];
					cptr->tempo ^= 1;
				}
				// Check for illegally high gatetimer and stop the song in this case
				if (gt->chn[c].gatetimer > cptr->tick)		// JP FIXED THE CODE IN THIS LINE
					stopsong(gt);
			}

			cptr->portCounter++;

			goto WAVEEXEC;

			// Tick 0
		TICK0:

			// The row fetched gatetimer ticks ago starts sounding now; pattptr already
			// points at the next row and songptr past the current order entry.
			if (cptr->lastpattptr != 0x7fffffff)
			{
				cptr->playrow = cptr->lastpattptr / 4;
				cptr->playsongptr = cptr->lastsongptr ? cptr->lastsongptr - 1 : 0;
			}

			cptr->portCounter++;
			// Advance in sequencer
			sequencer(c, cptr, gt);

			// Get gatetimer compare-value
			cptr->gatetimer = iptr->gatetimer & 0x3f;

			// New note init
			if (cptr->newnote)
			{
				cptr->note = cptr->newnote - FIRSTNOTE;
				cptr->command = 0;
				cptr->vibdelay = iptr->vibdelay;
				cptr->cmddata = iptr->ptr[STBL];
				if (cptr->newcommand != CMD_TONEPORTA)
				{
					if (sid_engine == 2) sid3host_note(sidIndex, c - sidIndex * 3, cptr->instr);	/* DevilSID 303 note strobe */
					if (iptr->firstwave)
					{
						if (iptr->firstwave >= 0xfe)
							cptr->gate = iptr->firstwave;
						else
						{
							cptr->wave = iptr->firstwave;
							cptr->gate = 0xff;
						}
					}

					cptr->ptr[WTBL] = iptr->ptr[WTBL];
					int n = cptr->note & 0x7f;
					cptr->freq = freqtbllo[n] | (freqtblhi[n] << 8);

					if (cptr->ptr[WTBL])
					{
						// Stop the song in case of jumping into a jump
						if (ltable[WTBL][cptr->ptr[WTBL] - 1] == 0xff)
							stopsong(gt);
					}
					if (iptr->ptr[PTBL])
					{
						cptr->ptr[PTBL] = iptr->ptr[PTBL];
						cptr->pulsetime = 0;
						if (cptr->ptr[PTBL])
						{
							// Stop the song in case of jumping into a jump
							if (ltable[PTBL][cptr->ptr[PTBL] - 1] == 0xff)
								stopsong(gt);
						}
					}
					if (iptr->ptr[FTBL])
					{
						/* flat SID 303 set: the chip runs the knob envelope from this note; slot parity = accent (normal, accent, held, accent held) */
						int envInstr = cptr->instr;
						gtEnvInstr[sidIndex] = (envInstr > 0 && envInstr < MAX_INSTR && gtLiveEnv[envInstr].on) ? envInstr : -1;
						gtEnvFrame[sidIndex] = 0;
						gtEnvAccent[sidIndex] = gtEnvInstr[sidIndex] >= 0 ? gtLiveEnv[envInstr].accent : 0;
						gtEnvChainPrev[sidIndex] = gtEnvInstr[sidIndex] >= 0 ? gtEnvChain[sidIndex] : 0;
						gtEnvChainStep(sidIndex);
						//	int i = c / 3;	// 0-3	// JP - Removed and replaced with sidIndex 22Aug2022
						gt->filterInfo[sidIndex].filterptr = iptr->ptr[FTBL];
						gt->filterInfo[sidIndex].filtertime = 0;
						if (gt->filterInfo[sidIndex].filterptr)
						{
							// Stop the song in case of jumping into a jump
							if (ltable[FTBL][gt->filterInfo[sidIndex].filterptr - 1] == 0xff)
								stopsong(gt);
						}

					}
					if (!gt->noSIDWrites)
					{
						gt->sidreg[sidIndex][0x5 + 7 * (c % 3)] = iptr->ad;
						gt->sidreg[sidIndex][0x6 + 7 * (c % 3)] = iptr->sr;

						if (stereoMode == 2)	// TrueStereo panning enabled
						{
							// set pan
							int panMin = instr[cptr->instr].pan >> 4;
							int panMax = instr[cptr->instr].pan & 0xf;

							if (panMax > panMin)
								cptr->pan = panMin += rand() % (panMax - panMin);
							else if (panMin > panMax)
								cptr->pan = panMax += rand() % (panMin - panMax);
							else
								cptr->pan = panMin;
						}
						else if (monomode == 1)	// mono
							cptr->pan = 0x7;
						else
						{
							int sidChip = c / 3;
							int pan = SID_StereoPanPositions[(editorInfo.maxSIDChannels / 3) - 1][sidChip];
							cptr->pan = pan;
						}
					}

					int rIndex = iptr->sr & 0xf;
					cptr->releaseTime = releasetimes[rIndex];
				}
			}

			// Tick 0 effects

			switch (cptr->newcommand)
			{
			case CMD_DONOTHING:
				cptr->command = 0;
				cptr->cmddata = iptr->ptr[STBL];
				break;

			case CMD_PORTAUP:
			case CMD_PORTADOWN:
				cptr->vibtime = 0;
				cptr->command = cptr->newcommand;
				cptr->cmddata = cptr->newcmddata;
				break;

			case CMD_TONEPORTA:
			case CMD_VIBRATO:
				cptr->command = cptr->newcommand;
				cptr->cmddata = cptr->newcmddata;
				break;

			case CMD_SETAD:
				if (!gt->noSIDWrites)
				{
					gt->sidreg[sidIndex][0x5 + 7 * (c % 3)] = cptr->newcmddata;
				}
				break;

			case CMD_SETSR:
				if (!gt->noSIDWrites)
				{
					gt->sidreg[sidIndex][0x6 + 7 * (c % 3)] = cptr->newcmddata;
					break;
				}

			case CMD_SETWAVE:
				cptr->wave = cptr->newcmddata;
				break;

			case CMD_SETWAVEPTR:
				cptr->ptr[WTBL] = cptr->newcmddata;
				cptr->wavetime = 0;
				if (cptr->ptr[WTBL])
				{
					// Stop the song in case of jumping into a jump
					if (ltable[WTBL][cptr->ptr[WTBL] - 1] == 0xff)
						stopsong(gt);
				}
				break;

			case CMD_SETPULSEPTR:
				cptr->ptr[PTBL] = cptr->newcmddata;
				cptr->pulsetime = 0;
				if (cptr->ptr[PTBL])
				{
					// Stop the song in case of jumping into a jump
					if (ltable[PTBL][cptr->ptr[PTBL] - 1] == 0xff)
						stopsong(gt);
				}
				break;

			case CMD_SETFILTERPTR:
				/* flat SID 303 set: command A is the accent flag of the live envelope, not a filter program pointer */
				if (gtEnvInstr[sidIndex] >= 0) { gtEnvAccent[sidIndex] = gtEnvAccentFlag(sidIndex, cptr->newcmddata); gtEnvChainStep(sidIndex); gtEnvFrame[sidIndex] = 0; break; }
				gt->filterInfo[sidIndex].filterptr = cptr->newcmddata;
				gt->filterInfo[sidIndex].filtertime = 0;
				if (gt->filterInfo[sidIndex].filterptr)
				{
					// Stop the song in case of jumping into a jump
					if (ltable[FTBL][gt->filterInfo[sidIndex].filterptr - 1] == 0xff)
						stopsong(gt);
				}

				break;

			case CMD_SETFILTERCTRL:
				/* flat SID 303 set: command B points at a knob snapshot in the filter table (gtKnobCommand), not filter control */
				if (gtEnvInstr[sidIndex] >= 0) { gtKnobCommand(sidIndex, cptr->newcmddata); break; }
				gt->filterInfo[sidIndex].filterctrl = cptr->newcmddata;
				if (!gt->filterInfo[sidIndex].filterctrl)
					gt->filterInfo[sidIndex].filterptr = 0;
				break;

			case CMD_SETFILTERCUTOFF:
				gt->filterInfo[sidIndex].filtercutoff = cptr->newcmddata;

				break;

			case CMD_SETMASTERVOL:
				if (cptr->newcmddata < 0x10)
					gt->masterfader = cptr->newcmddata;
				break;

			case CMD_FUNKTEMPO:
				if (cptr->newcmddata)
				{
					gt->funktable[0] = ltable[STBL][cptr->newcmddata - 1] - 1;
					gt->funktable[1] = rtable[STBL][cptr->newcmddata - 1] - 1;
				}
				{
					int d;
					for (d = 0; d < editorInfo.maxSIDChannels; d++)
						gt->chn[d].tempo = 0;
				}
				break;

			case CMD_SETTEMPO:
			{
				unsigned char newtempo = cptr->newcmddata & 0x7f;

				if (newtempo >= 3)
					newtempo--;
				if (cptr->newcmddata >= 0x80)
					cptr->tempo = newtempo;
				else
				{
					int d;
					for (d = 0; d < editorInfo.maxSIDChannels; d++)
						gt->chn[d].tempo = newtempo;
				}
			}
			break;

			}
			if (cptr->newnote)
			{
				cptr->newnote = 0;
				if (cptr->newcommand != CMD_TONEPORTA) goto NEXTCHN;
			}

		WAVEEXEC:

			if (cptr->ptr[WTBL])
			{
				unsigned char wave = ltable[WTBL][cptr->ptr[WTBL] - 1];
				unsigned char note = rtable[WTBL][cptr->ptr[WTBL] - 1];

				if (wave > WAVELASTDELAY)
				{
					// Normal waveform values
					if (wave < WAVESILENT) cptr->wave = wave;	// | 1;
					// Values without waveform selected
					if ((wave >= WAVESILENT) && (wave <= WAVELASTSILENT)) cptr->wave = wave & 0xf;
					// Command execution from wavetable
					if ((wave >= WAVECMD) && (wave <= WAVELASTCMD))
					{
						unsigned char param = rtable[WTBL][cptr->ptr[WTBL] - 1];
						switch (wave & 0xf)
						{

						case CMD_DONOTHING:
#ifdef JP_NEW_FEATURES
							// JP - GTUltra Special command $F0.
							// Data byte dictates function (save pitch / restore pitch...)

							if (param < 3)
							{
								cptr->ptr[WTBL]++;
								// Wavetable jump
								if (ltable[WTBL][cptr->ptr[WTBL] - 1] == 0xff)
								{
									cptr->ptr[WTBL] = rtable[WTBL][cptr->ptr[WTBL] - 1];
								}

								if (param == 1)
								{
									if (jpd < 30)
									{
										if (c == 0)
										{
											//	sprintf(textbuffer, "+ %x", cptr->freq);
											//	printtext(60 + jpd, 36, 0xe, textbuffer);
											jpd += 5;
											jpd %= 30;
										}
									}

									cptr->freqBackup = cptr->freq;

								}
								else if (param == 2)
								{

									cptr->freq = cptr->freqBackup;
								}
								goto WAVEEXEC;
							}
#else
							stopsong(gt);
#endif
							break;

						case CMD_SETWAVEPTR:
						case CMD_FUNKTEMPO:
							stopsong(gt);
							break;

						case CMD_PORTAUP:
						{
							unsigned short speed = 0;
							if (param)
							{
								speed = (ltable[STBL][param - 1] << 8) | rtable[STBL][param - 1];
							}
							if (speed >= 0x8000)
							{
								speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
								speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
								speed >>= rtable[STBL][param - 1];
							}
							cptr->freq += speed;
						}
						break;

						case CMD_PORTADOWN:
						{
							unsigned short speed = 0;
							if (param)
							{
								speed = (ltable[STBL][param - 1] << 8) | rtable[STBL][param - 1];
							}
							if (speed >= 0x8000)
							{
								speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
								speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
								speed >>= rtable[STBL][param - 1];
							}
							cptr->freq -= speed;
						}
						break;

						case CMD_TONEPORTA:
						{
							unsigned short targetfreq = freqtbllo[cptr->note] | (freqtblhi[cptr->note] << 8);
							unsigned short speed = 0;

							if (!param)
							{
								cptr->freq = targetfreq;
								cptr->vibtime = 0;
							}
							else
							{
								speed = (ltable[STBL][param - 1] << 8) | rtable[STBL][param - 1];
								if (speed >= 0x8000)
								{
									speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
									speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
									speed >>= rtable[STBL][param - 1];
								}
								if (cptr->freq < targetfreq)
								{
									cptr->freq += speed;
									if (cptr->freq > targetfreq)
									{
										cptr->freq = targetfreq;
										cptr->vibtime = 0;
									}
								}
								if (cptr->freq > targetfreq)
								{
									cptr->freq -= speed;
									if (cptr->freq < targetfreq)
									{
										cptr->freq = targetfreq;
										cptr->vibtime = 0;
									}
								}
							}
						}
						break;

						case CMD_VIBRATO:
						{
							unsigned short speed = 0;
							unsigned char cmpvalue = 0;

							if (param)
							{
								cmpvalue = ltable[STBL][param - 1];
								speed = rtable[STBL][param - 1];
							}
							if (cmpvalue >= 0x80)
							{
								cmpvalue &= 0x7f;
								speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
								speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
								speed >>= rtable[STBL][param - 1];
							}

							if ((cptr->vibtime < 0x80) && (cptr->vibtime > cmpvalue))
								cptr->vibtime ^= 0xff;
							cptr->vibtime += 0x02;
							if (cptr->vibtime & 0x01)
								cptr->freq -= speed;
							else
								cptr->freq += speed;
						}
						break;

						case CMD_SETAD:
							if (!gt->noSIDWrites)
							{
								gt->sidreg[sidIndex][0x5 + 7 * (c % 3)] = param;
							}
							break;

						case CMD_SETSR:
							if (!gt->noSIDWrites)
							{
								gt->sidreg[sidIndex][0x6 + 7 * (c % 3)] = param;
							}
							break;

						case CMD_SETWAVE:
							cptr->wave = param;
							break;

						case CMD_SETPULSEPTR:
							cptr->ptr[PTBL] = param;
							cptr->pulsetime = 0;
							if (cptr->ptr[PTBL])
							{
								// Stop the song in case of jumping into a jump
								if (ltable[PTBL][cptr->ptr[PTBL] - 1] == 0xff)
									stopsong(gt);
							}
							break;

						case CMD_SETFILTERPTR:
							if (gtEnvInstr[sidIndex] >= 0) { gtEnvAccent[sidIndex] = gtEnvAccentFlag(sidIndex, param); gtEnvChainStep(sidIndex); gtEnvFrame[sidIndex] = 0; break; }
							gt->filterInfo[sidIndex].filterptr = param;
							gt->filterInfo[sidIndex].filtertime = 0;
							if (gt->filterInfo[sidIndex].filterptr)
							{
								// Stop the song in case of jumping into a jump
								if (ltable[FTBL][gt->filterInfo[sidIndex].filterptr - 1] == 0xff)
									stopsong(gt);
							}
							break;

						case CMD_SETFILTERCTRL:
							if (gtEnvInstr[sidIndex] >= 0) { gtKnobCommand(sidIndex, param); break; }
							gt->filterInfo[sidIndex].filterctrl = param;
							if (!gt->filterInfo[sidIndex].filterctrl)
								gt->filterInfo[sidIndex].filterptr = 0;
							break;

						case CMD_SETFILTERCUTOFF:
							gt->filterInfo[sidIndex].filtercutoff = param;

							break;

						case CMD_SETMASTERVOL:
							if (param < 0x10)
								gt->masterfader = param;
							break;
						}
					}
				}
				else
				{
					// Wavetable delay
					if (cptr->wavetime != wave)
					{
						cptr->wavetime++;
						goto TICKNEFFECTS;
					}
				}

				cptr->wavetime = 0;
				cptr->ptr[WTBL]++;
				// Wavetable jump
				if (ltable[WTBL][cptr->ptr[WTBL] - 1] == 0xff)
				{
					cptr->ptr[WTBL] = rtable[WTBL][cptr->ptr[WTBL] - 1];
				}

				if ((wave >= WAVECMD) && (wave <= WAVELASTCMD))
					goto PULSEEXEC;

				if (note != 0x80)
				{
					if (note < 0x80)
						note += cptr->note;	// relative offset (arp chord)
					note &= 0x7f;
					cptr->freq = freqtbllo[note] | (freqtblhi[note] << 8);
					cptr->vibtime = 0;
					cptr->lastnote = note;
					goto PULSEEXEC;
				}
			}

			// Tick N command
		TICKNEFFECTS:
			if ((!editorInfo.optimizerealtime) || (cptr->tick))
			{
				switch (cptr->command)
				{
				case CMD_PORTAUP:
				{
					unsigned short speed = 0;
					if (cptr->cmddata)
					{
						speed = (ltable[STBL][cptr->cmddata - 1] << 8) | rtable[STBL][cptr->cmddata - 1];
					}
					if (speed >= 0x8000)
					{
						speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
						speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
						speed >>= rtable[STBL][cptr->cmddata - 1];
					}
					cptr->freq += speed;

					cptr->freqBackup += speed;
				}
				break;

				case CMD_PORTADOWN:
				{
					unsigned short speed = 0;
					if (cptr->cmddata)
					{
						speed = (ltable[STBL][cptr->cmddata - 1] << 8) | rtable[STBL][cptr->cmddata - 1];
					}
					if (speed >= 0x8000)
					{
						speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
						speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
						speed >>= rtable[STBL][cptr->cmddata - 1];
					}
					cptr->freq -= speed;
					cptr->freqBackup -= speed;
				}
				break;

				case CMD_DONOTHING:
					if ((!cptr->cmddata) || (!cptr->vibdelay))
						break;
					if (cptr->vibdelay > 1)
					{
						cptr->vibdelay--;
						break;
					}
				case CMD_VIBRATO:
				{
					unsigned short speed = 0;
					unsigned char cmpvalue = 0;

					if (cptr->cmddata)
					{
						cmpvalue = ltable[STBL][cptr->cmddata - 1];
						speed = rtable[STBL][cptr->cmddata - 1];
					}
					if (cmpvalue >= 0x80)
					{
						cmpvalue &= 0x7f;
						speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
						speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
						speed >>= rtable[STBL][cptr->cmddata - 1];
					}

					if ((cptr->vibtime < 0x80) && (cptr->vibtime > cmpvalue))
						cptr->vibtime ^= 0xff;
					cptr->vibtime += 0x02;
					if (cptr->vibtime & 0x01)
						cptr->freq -= speed;
					else
						cptr->freq += speed;
				}
				break;

				case CMD_TONEPORTA:
				{
					unsigned short targetfreq = freqtbllo[cptr->note] | (freqtblhi[cptr->note] << 8);
					unsigned short speed = 0;

					if (!cptr->cmddata)
					{
						cptr->freq = targetfreq;
						cptr->vibtime = 0;
					}
					else
					{
						speed = (ltable[STBL][cptr->cmddata - 1] << 8) | rtable[STBL][cptr->cmddata - 1];
						if (speed >= 0x8000)
						{
							speed = freqtbllo[cptr->lastnote + 1] | (freqtblhi[cptr->lastnote + 1] << 8);
							speed -= freqtbllo[cptr->lastnote] | (freqtblhi[cptr->lastnote] << 8);
							speed >>= rtable[STBL][cptr->cmddata - 1];
						}
						if (cptr->freq < targetfreq)
						{
							cptr->freq += speed;
							if (cptr->freq > targetfreq)
							{
								cptr->freq = targetfreq;
								cptr->vibtime = 0;
							}
						}
						if (cptr->freq > targetfreq)
						{
							cptr->freq -= speed;
							if (cptr->freq < targetfreq)
							{
								cptr->freq = targetfreq;
								cptr->vibtime = 0;
							}
						}
					}
				}
				break;
				}
			}



		PULSEEXEC:
			if (editorInfo.optimizepulse)
			{
				if (c < editorInfo.maxSIDChannels)
				{
					if ((gt->songinit != PLAY_STOPPED) && (cptr->tick == cptr->gatetimer))
						goto GETNEWNOTES;
				}
			}

			if (cptr->ptr[PTBL])
			{
				// Skip pulse when sequencer has been executed
				if (editorInfo.optimizepulse)
				{
					if ((!cptr->tick) && (!cptr->pattptr)) goto NEXTCHN;
				}

				// Pulsetable jump
				if (ltable[PTBL][cptr->ptr[PTBL] - 1] == 0xff)
				{
					cptr->ptr[PTBL] = rtable[PTBL][cptr->ptr[PTBL] - 1];
					if (!cptr->ptr[PTBL]) goto PULSEEXEC;
				}

				if (!cptr->pulsetime)
				{
					// Set pulse
					if (ltable[PTBL][cptr->ptr[PTBL] - 1] >= 0x80)
					{
						cptr->pulse = (ltable[PTBL][cptr->ptr[PTBL] - 1] & 0xf) << 8;
						cptr->pulse |= rtable[PTBL][cptr->ptr[PTBL] - 1];
						cptr->ptr[PTBL]++;
					}
					else
					{
						cptr->pulsetime = ltable[PTBL][cptr->ptr[PTBL] - 1];
					}
				}
				// Pulse modulation
				if (cptr->pulsetime)
				{
					unsigned char speed = rtable[PTBL][cptr->ptr[PTBL] - 1];
					if (speed < 0x80)
					{
						cptr->pulse += speed;
						cptr->pulse &= 0xfff;
					}
					else
					{
						cptr->pulse += speed;
						cptr->pulse -= 0x100;
						cptr->pulse &= 0xfff;
					}
					cptr->pulsetime--;
					if (!cptr->pulsetime) cptr->ptr[PTBL]++;
				}
			}

			// JP Check for max playing SID count here!
			// (we process 12 channels to allow for poly mode, but only want to process, say, 3 channels for playing song)

			if ((gt->songinit == PLAY_STOPPED) || (cptr->tick != cptr->gatetimer) || (c >= editorInfo.maxSIDChannels))
				goto NEXTCHN;

			// New notes processing
		GETNEWNOTES:
			{
				unsigned char newnote;

				cptr->lastpattptr = cptr->pattptr;
				cptr->lastsongptr = cptr->songptr;
				cptr->lastpattnum = cptr->pattnum;

				newnote = pattern[cptr->pattnum][cptr->pattptr];
				/* a held jam key owns the channel: the row passes (song timing kept) but does not touch the jam note.
				   Upstream lets the next row cut the jam and the key-up then gates off the song's note. */
				if (cptr->jamHeld)
				{
					unsigned char rowInstr = pattern[cptr->pattnum][cptr->pattptr + 1];
					if (rowInstr && cptr->jamRestoreInstr) cptr->jamRestoreInstr = rowInstr + 1;
					cptr->pattptr += 4;
					if (pattern[cptr->pattnum][cptr->pattptr] == ENDPATT)
						cptr->pattptr = 0x7fffffff;
					goto NEXTCHN;
				}
				if (cptr->jamRestoreInstr)
				{
					cptr->instr = cptr->jamRestoreInstr - 1;
					cptr->jamRestoreInstr = 0;
				}
				if (pattern[cptr->pattnum][cptr->pattptr + 1])
					cptr->instr = pattern[cptr->pattnum][cptr->pattptr + 1];
				cptr->newcommand = pattern[cptr->pattnum][cptr->pattptr + 2];
				cptr->newcmddata = pattern[cptr->pattnum][cptr->pattptr + 3];

				cptr->pattptr += 4;

				if (pattern[cptr->pattnum][cptr->pattptr] == ENDPATT)
					cptr->pattptr = 0x7fffffff;

				if (SIDTracker64ForIPadIsAmazing == 0)
				{
					if (newnote == KEYOFF)
						cptr->gate = 0xfe;
				}
				else if (newnote == KEYOFF || newnote == REST)	// JP added REST
					cptr->gate = 0xfe;

				if (newnote == KEYON)
					cptr->gate = 0xff;
				if (newnote <= LASTNOTE)
				{

					cptr->requestKeyOff = 0xff;
					playingChannelOnKey[c] = -1;

					cptr->newnote = newnote + cptr->trans;

					if ((cptr->newcommand) != CMD_TONEPORTA)
					{
						if (!(instr[cptr->instr].gatetimer & 0x40))
						{
							cptr->gate = 0xfe;
							if (!(instr[cptr->instr].gatetimer & 0x80))
							{
								if (!gt->noSIDWrites)
								{
									gt->sidreg[sidIndex][0x5 + 7 * (c % 3)] = editorInfo.adparam >> 8;
									gt->sidreg[sidIndex][0x6 + 7 * (c % 3)] = editorInfo.adparam & 0xff;

									// pan code was here
								}
							}
						}
					}
				}
			}
		NEXTCHN:

			if (cptr->mute)
			{
				if (!gt->noSIDWrites)
				{
					gt->sidreg[sidIndex][0x4 + 7 * (c % 3)] = cptr->wave = 0x08;
				}
				cptr->releaseTime = 0;
			}
			else
			{
				if (!gt->noSIDWrites)
				{
					/* SID 303 Tone knob: whole-chip pitch offset, 16.16 multiplier (gt_set_live_tune) */
					unsigned long long tuned = ((unsigned long long)cptr->freq * (unsigned int)gtLiveTuneMul[sidIndex] + 0x8000u) >> 16;
					/* DEViLBOX tracker pitch effects on a jam voice, 16.16 (gt_set_voice_bend) */
					tuned = (tuned * (unsigned int)gtVoiceBendMul[c] + 0x8000u) >> 16;
					if (tuned > 0xffff) tuned = 0xffff;
					gt->sidreg[sidIndex][0x0 + 7 * (c % 3)] = tuned & 0xff;
					gt->sidreg[sidIndex][0x1 + 7 * (c % 3)] = tuned >> 8;
					gt->sidreg[sidIndex][0x2 + 7 * (c % 3)] = cptr->pulse & 0xfe;
					gt->sidreg[sidIndex][0x3 + 7 * (c % 3)] = (cptr->pulse >> 8) | (cptr->pan << 4);

					gt->sidreg[sidIndex][0x4 + 7 * (c % 3)] = cptr->wave & cptr->gate & cptr->requestKeyOff;

					cptr->releaseTime -= 50 * 2;
					if (cptr->releaseTime < 0)
						cptr->releaseTime = 0;
				}
			}
			cptr++;
		}
		if (!gt->noSIDWrites) gtSelfOscFrame(gt);
	}

	if (gt->songinit != PLAY_STOPPED)
		incrementtime(gt);


	/*
	jdebug[15]++;

	if (gtObject.interPatternLoopEnabledFlag && gt->disableLoopSearch == 0)	// && gt->loopEnabledFlag)
	{
		sprintf(textbuffer, "interloop %x %x", jdebug[15], useOriginalGTFunctionKeys);
		printtext(70, 12, 0xe, textbuffer);
	}
	*/

	if (gt->noSIDWrites == 0 && gt->loopEnabledFlag  && gt->disableLoopSearch == 0 && gtObject.interPatternLoopEnabledFlag && transportLoopPatternSelectArea)
	{
		if (gt->chn[gt->masterLoopChannel].advance)	// V1.3.6
		{
			int c3 = ((gtObject.interPatternLoopEnabledFlag >> 8) & 0xff) - 1;
			int markEnd = (gtObject.interPatternLoopEnabledFlag & 0xff);
			gtObject.interPatternLoopEnabledFlag = 0;

			if (gt->chn[c3].pattptr != (markEnd) * 4)
			{
				for (int i = 0; i < editorInfo.maxSIDChannels; i++)
				{
					gt->chn[i].pattnum = gt->patternLoopStartChn[i].pattnum;
					gt->chn[i].songptr = gt->patternLoopStartChn[i].songptr;
					gt->chn[i].pattptr = gt->patternLoopStartChn[i].pattptr;
					gt->chn[i].tick = gt->patternLoopStartChn[i].tick;
					gt->chn[i].repeat = gt->patternLoopStartChn[i].repeat;
					gt->chn[i].tempo = gt->patternLoopStartChn[i].tempo;
					gt->chn[i].advance = gt->patternLoopStartChn[i].advance;
				}

				// Reset playing timer
				gt->timemin = gt->looptimemin;
				gt->timesec = gt->looptimesec;
				gt->timeframe = gt->looptimeframe;

			}
		}
	}
	else if (gt->noSIDWrites == 0 && gt->loopEnabledFlag  && gt->disableLoopSearch == 0 && transportLoopPattern)
	{
		// Check to see if playback has reached the end of the pattern that is being tracked by the Master Loop Channel
		// If so - and if looping is enabled, reset all channels to their correct positions.
		// This syncs, taking into consideration that patterns can be different lengths, or have different tempos, etc.

		if (gt->chn[gt->masterLoopChannel].advance)	// V1.3.6
		{
			for (int i = 0; i < editorInfo.maxSIDChannels; i++)
			{
				if (gt->chn[i].pattptr == gt->loopEndChn[i].pattptr && gt->chn[i].songptr == gt->loopEndChn[i].songptr && gt->loopEndChn[i].tick == gt->chn[i].tick)
				{
					// Only copy specific parts, as we don't want to reset instrument info when looping (so, no blanket memcpy)
					//			memcpy(&gt->chn[i], &gt->loopStartChn[i], sizeof(CHN));
					gt->chn[i].pattnum = gt->loopStartChn[i].pattnum;
					gt->chn[i].songptr = gt->loopStartChn[i].songptr;
					gt->chn[i].pattptr = gt->loopStartChn[i].pattptr;
					gt->chn[i].tick = gt->loopStartChn[i].tick;
					gt->chn[i].repeat = gt->loopStartChn[i].repeat;
					gt->chn[i].tempo = gt->loopStartChn[i].tempo;
					gt->chn[i].advance = gt->loopStartChn[i].advance;

					// Reset playing timer
					gt->timemin = gt->looptimemin;
					gt->timesec = gt->looptimesec;
					gt->timeframe = gt->looptimeframe;


					int jnum = getActualSongNumber(gt->psnum, i);
					int c2 = getActualChannel(jnum, i);

					if (editorInfo.expandOrderListView)
					{

						int t = songOrderTranspose[jnum][c2][gt->chn[i].songptr - 1];
						if (t & 0x80)
						{
							t &= 0x7f;
							gt->chn[i].trans = -t;
						}
						else
						{
							gt->chn[i].trans = t;
						}
					}
				}
			}

		}
	}


	if (gt->noSIDWrites == 0 && gt->disableLoopSearch == 0)	// only the PLAYING GTObject should check for looping. Otherwise, we end up in recursive hell
	{
		if (transportLoopPattern && transportLoopPatternSelectArea)
		{
			if (gt->chn[gt->masterLoopChannel].advance)	// V1.3.6
			{
				int c3 = getActualChannel(gt->psnum, editorInfo.epmarkchn);

				if (editorInfo.epmarkchn >= 0)
				{
					int plen = (pattlen[gt->chn[c3].pattnum] - 1);	// *4;
	//				sprintf(textbuffer, "%x hit loop %x  ", jdebug[15]++, editorInfo.epmarkchn);
		//			printtext(70, 12, 0xe, textbuffer);

					if (editorInfo.epmarkend > plen || editorInfo.epmarkstart > plen)
					{
						editorInfo.epmarkstart = editorInfo.epmarkend = 0;
						editorInfo.epmarkchn = -1;
					}
				}

				int markStart = editorInfo.epmarkstart;
				int markEnd = editorInfo.epmarkend;

				//	sprintf(textbuffer, "%x hit loop %x %x %x  ", jdebug[15]++, markStart, markEnd, plen);
				//	printtext(70, 12, 0xe, textbuffer);

				if (markStart != markEnd && editorInfo.epmarkchn >= 0)// 1.1.7 FIX (only check for inter-pattern looping if area is selected) 3/5/2022
				{
					if (markEnd < markStart)
					{
						markStart = markEnd;
						markEnd = editorInfo.epmarkstart;
					}

					if (gt->chn[editorInfo.epmarkchn].pattptr == markEnd * 4)
					{
						//					if (calcStartofInterPatternLoop(gt->psnum, c3, gt->chn[c3].songptr - 1, &gtLoopObject))
						if (calcStartofInterPatternLoop(gt->psnum, c3, gt->chn[editorInfo.epmarkchn].songptr - 1, &gtLoopObject))
						{
							gtObject.interPatternLoopEnabledFlag = (markEnd)+((editorInfo.epmarkchn + 1) << 8);	// c3+1 - just to make sure we don't get a 0 flag value
						}
					}
				}
			}
		}

		//-------------


		// Wait until playback of the loop master channel is at the very end of the pattern before recalculating loop start positions
		// This will then take into consideration any changes made to the pattern length or changes to the order list during playback

//		if (gt->chn[gt->masterLoopChannel].songptr != gt->chn[gt->masterLoopChannel].songLoopPtr
//			&& gt->chn[gt->masterLoopChannel].pattptr == ((pattlen[gt->chn[gt->masterLoopChannel].pattnum] - 1) * 4))


		if (gt->chn[gt->masterLoopChannel].pattptr == ((pattlen[gt->chn[gt->masterLoopChannel].pattnum] - 1) * 4))
		{
			if (gt->chn[gt->masterLoopChannel].advance)	// V 1.3.6 stops lockup when playing in PLAY_PATTERN mode
			{
				gt->chn[gt->masterLoopChannel].songLoopPtr = gt->chn[gt->masterLoopChannel].songptr;

				//		sprintf(textbuffer, "end song %x mlc %x ec %x em %x %d", gt->chn[gt->masterLoopChannel].songLoopPtr, gt->masterLoopChannel, editorInfo.epchn, editorInfo.editmode, jpd++);
				//		printtext(PANEL_NAMES_X + 24, PANEL_NAMES_Y + 3, 0xe, textbuffer);
						//	printtext(70, 36, 0xe, textbuffer);
				calculateLoopInfo2(gt->psnum, gt->masterLoopChannel, gt->chn[gt->masterLoopChannel].songptr - 1, &gtLoopObject);
				gtObject.loopEnabledFlag = 1;
			}
		}

	}

}




void sequencer(int c, CHN *cptr, GTOBJECT *gt)
{
	if (c >= editorInfo.maxSIDChannels)
		return;

	if ((gt->songinit != PLAY_STOPPED) && (cptr->pattptr == 0x7fffffff))
	{
		cptr->pattptr = gt->startpattpos * 4;

		if (!cptr->advance)
		{
			if (!transportLoopPattern)		// V1.3.6 - in PATTERN_PLAY mode, only loop if loop is enabled in the transport bar
				gt->songinit = PLAY_STOP;
			goto SEQDONE;
		}

		if (editorInfo.expandOrderListView == 0)
			updateCompressedSeq(c, cptr, gt);
		else
			updateExpandedSeq(c, cptr, gt);
	}
SEQDONE: {}
}

void updateCompressedSeq(int c, CHN *cptr, GTOBJECT *gt)
{
	int jnum = getActualSongNumber(gt->psnum, c);
	int c2 = c % MAX_CHN;
	// Song loop
	if (songorder[jnum][c2][cptr->songptr] == LOOPSONG)
	{
		cptr->loopCount++;
		cptr->songptr = songorder[jnum][c2][cptr->songptr + 1];
		if (cptr->songptr >= songlen[jnum][c2])
		{
			stopsong(gt);
			cptr->songptr = 0;
			goto SEQDONE;
		}
	}
	// Transpose
	if ((songorder[jnum][c2][cptr->songptr] >= TRANSDOWN) && (songorder[jnum][c2][cptr->songptr] < LOOPSONG))
	{
		cptr->trans = songorder[jnum][c2][cptr->songptr] - TRANSUP;
		cptr->songptr++;
	}
	// Repeat
	if ((songorder[jnum][c2][cptr->songptr] >= REPEAT) && (songorder[jnum][c2][cptr->songptr] < TRANSDOWN))
	{
		cptr->repeat = songorder[jnum][c2][cptr->songptr] - REPEAT;
		cptr->songptr++;
	}
	// Pattern number
	cptr->pattnum = songorder[jnum][c2][cptr->songptr];
	if (cptr->repeat)
		cptr->repeat--;
	else
		cptr->songptr++;

	// Check for illegal pattern now
	if (cptr->pattnum >= MAX_PATT)
	{
		stopsong(gt);
		cptr->pattnum = 0;
	}
	if (cptr->pattptr >= (pattlen[cptr->pattnum] * 4))
		cptr->pattptr = 0;

	// Check for playback endpos
	if ((gt->lastsonginit != PLAY_BEGINNING) && (gt->editorUndoInfo.editorInfo[c].esend > 0) && (gt->editorUndoInfo.editorInfo[c].esend > gt->editorUndoInfo.editorInfo[c].espos) && (cptr->songptr > gt->editorUndoInfo.editorInfo[c].esend) && (gt->editorUndoInfo.editorInfo[c].espos < songlen[jnum][c2]))
		cptr->songptr = gt->editorUndoInfo.editorInfo[c].espos;

SEQDONE: {}
}


void updateExpandedSeq(int c, CHN *cptr, GTOBJECT *gt)
{
	int jnum = getActualSongNumber(gt->psnum, c);
	int c2 = c % MAX_CHN;
	// Song loop

	if (songOrderPatterns[jnum][c2][cptr->songptr] == LOOPSONG)
	{
		cptr->loopCount++;
		cptr->songptr = songOrderTranspose[jnum][c2][cptr->songptr];
		if (cptr->songptr >= songOrderLength[jnum][c2])
		{
			stopsong(gt);
			cptr->songptr = 0;
			goto SEQDONE;
		}
	}

	int t = songOrderTranspose[jnum][c2][cptr->songptr];
	if (t & 0x80)
	{
		t &= 0x7f;
		cptr->trans = -t;
	}
	else
	{
		cptr->trans = t;
	}


	/*
		// Transpose
		if ((songorder[jnum][c2][cptr->songptr] >= TRANSDOWN) && (songorder[jnum][c2][cptr->songptr] < LOOPSONG))
		{
			cptr->trans = songorder[jnum][c2][cptr->songptr] - TRANSUP;
			cptr->songptr++;
		}
		// Repeat
		if ((songorder[jnum][c2][cptr->songptr] >= REPEAT) && (songorder[jnum][c2][cptr->songptr] < TRANSDOWN))
		{
			cptr->repeat = songorder[jnum][c2][cptr->songptr] - REPEAT;
			cptr->songptr++;
		}
	*/
	// Pattern number
	cptr->pattnum = songOrderPatterns[jnum][c2][cptr->songptr];	// songorder[jnum][c2][cptr->songptr];
	cptr->songptr++;
	cptr->nextPatternTriggered++;
	/*
		if (cptr->repeat)
			cptr->repeat--;
		else
			cptr->songptr++;
	*/
	// Check for illegal pattern now
	if (cptr->pattnum >= MAX_PATT)
	{
		stopsong(gt);
		cptr->pattnum = 0;
	}
	if (cptr->pattptr >= (pattlen[cptr->pattnum] * 4))
		cptr->pattptr = 0;

	// Check for playback endpos
	if ((gt->lastsonginit != PLAY_BEGINNING) && (gt->editorUndoInfo.editorInfo[c].esend > 0) && (gt->editorUndoInfo.editorInfo[c].esend > gt->editorUndoInfo.editorInfo[c].espos) && (cptr->songptr > gt->editorUndoInfo.editorInfo[c].esend) && (gt->editorUndoInfo.editorInfo[c].espos < songOrderLength[jnum][c2]))
		cptr->songptr = gt->editorUndoInfo.editorInfo[c].espos;

SEQDONE: {}
}

/*
Returns BaseSong (channel<6) or BaseSong+1 (channel>=6)
Used for accessing songorder[n] etc.
*/
int getActualSongNumber(int currentSong, int channel)
{
	if (editorInfo.maxSIDChannels > 6)
	{
		int baseSong = currentSong & 0xfffffffe;	// base song = 0,2,4,6,8....
		int nextSong = baseSong + 1;	// next song = 1,3,5,9....

		if (channel < 6)
			return baseSong;
		return nextSong;
	}
	else
		return currentSong;
}
/*
Returns channel number based on Song number (0-5 or 6-11)
Used for accessing chn[n] array
*/
int getActualChannel(int currentSong, int channel)
{
	if (editorInfo.maxSIDChannels > 6)
	{
		// Return 0-11
		int baseSong = currentSong & 1;		// 1
		int chAdd = 6 * baseSong;			// 6
		channel %= 6;						// 5
		channel += chAdd;					// 6
		return channel;
	}
	else
		return channel;	// 0-5

}

void initSID(GTOBJECT *gt)
{

	gt->sidreg[0] = (char*)&sidreg[0];
	gt->sidreg[1] = (char*)&sidreg2[0];
	gt->sidreg[2] = (char*)&sidreg3[0];
	gt->sidreg[3] = (char*)&sidreg4[0];

}

// ch 0-11
// returns 0 (filter OFF) or 1 (filter ON)
int getFilterOnOff(GTOBJECT *gt, int ch)
{
	int filterOnOffBitmask = gt->filterInfo[ch / 3].filterctrl;
	ch %= 3;
	filterOnOffBitmask >>= ch;	// bottom 3 bits = Filt3, Filt2, Filt1
	filterOnOffBitmask &= 1;
	return filterOnOffBitmask;
}

int getFilterResonance(GTOBJECT *gt, int ch)
{
	int filterRes = gt->filterInfo[ch / 3].filterctrl;
	filterRes >>= 4;
	filterRes &= 0xf;
	return filterRes;
}

int getFilterCutoff(GTOBJECT *gt, int ch)
{
	return gt->filterInfo[ch / 3].filtercutoff;
}

int getFilterType(GTOBJECT *gt, int ch)
{
	int filterTypeBitmask = gt->filterInfo[ch / 3].filtertype;
	filterTypeBitmask >>= 4;
	filterTypeBitmask &= 0x7;
	return filterTypeBitmask;
}



/* SID 303 voice knobs, per SID chip; identity map / 0 = the song's own filter */
unsigned char gtLiveCutoffMap[4][256] = {
#define GT_ID16(b) b,b+1,b+2,b+3,b+4,b+5,b+6,b+7,b+8,b+9,b+10,b+11,b+12,b+13,b+14,b+15
#define GT_ID256 GT_ID16(0),GT_ID16(16),GT_ID16(32),GT_ID16(48),GT_ID16(64),GT_ID16(80),GT_ID16(96),GT_ID16(112),\
  GT_ID16(128),GT_ID16(144),GT_ID16(160),GT_ID16(176),GT_ID16(192),GT_ID16(208),GT_ID16(224),GT_ID16(240)
  {GT_ID256},{GT_ID256},{GT_ID256},{GT_ID256}
#undef GT_ID256
#undef GT_ID16
};
int gtLiveResonanceOffset[4];
/* Flat SID 303 sets: the 303 filter envelope from the knobs, per instrument slot; the slot's filter table holds one flat row */
GtLiveEnv gtLiveEnv[MAX_INSTR];
int gtEnvInstr[4] = {-1, -1, -1, -1};
int gtEnvFrame[4];
int gtEnvAccent[4];
/* Accent build-up (as on a 303): accents in a row on the chip, 1..GT_ACCENT_CHAIN; a normal note resets it.
 * gtEnvChainPrev is the count before this note, so command A on the note's row can redo the step. */
int gtEnvChain[4];
int gtEnvChainPrev[4];
int gtEnvSidModel = 1;
#define GT_ENV_FM_FRAMES 30
#define GT_ACCENT_CHAIN 3

void gtEnvChainStep(int sid)
{
	int n = gtEnvChainPrev[sid] + 1;
	gtEnvChain[sid] = gtEnvInstr[sid] >= 0 && gtEnvAccent[sid] ? (n > GT_ACCENT_CHAIN ? GT_ACCENT_CHAIN : n) : 0;
}

/* sid303AccentBuildUp (sid303.ts): +50 % accent depth per accent in a row, the 3rd accent at twice the depth */
static int gtAccentBuildUp(int accentDepth, int level)
{
	if (level < 0) level = 0;
	if (level > GT_ACCENT_CHAIN - 1) level = GT_ACCENT_CHAIN - 1;
	return accentDepth + ((accentDepth * level) >> 1);
}

/* sid303EnvOffset8580 (sid303.ts): 0.12^(3x/64) in Q8, the 303 decay (exponential in pitch, ~12 % at a third) */
static const unsigned char gtEnv8580Q8[65] = {
	0, 232, 210, 190, 172, 156, 141, 128, 116, 105, 95, 86, 78, 70, 64, 58, 52, 47, 43, 39, 35, 32, 29, 26, 24, 21, 19, 17,
	16, 14, 13, 12, 11, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0};

/* Same law as sid303CutoffCurve (src/lib/gtultra/sid303.ts) as an offset over the base. 8580: the exponential table;
 * 6581: peak, knee at a third at 52 %, linear to 0 (LMan) */
static int gtEnvCurve(int depth, int frames, int accentDepth, int f)
{
	if (frames < 1) frames = 1;
	if (gtEnvSidModel == 1)
	{
		if (f >= frames) return 0;
		int pos = f * 64, i = pos / frames, r = pos % frames;
		int e0 = i ? gtEnv8580Q8[i] : 256;
		int e = e0 + (gtEnv8580Q8[i + 1] - e0) * r / frames;
		return ((depth + accentDepth) * e + 128) >> 8;
	}
	int knee = (frames + 1) / 3; if (knee < 1) knee = 1;
	int kneeValue = (depth * 52 + 50) / 100;
	if (f >= frames) return 0;
	if (f <= knee) return depth + ((kneeValue - depth) * f + accentDepth * (knee - f)) / knee;
	return kneeValue - kneeValue * (f - knee) / (frames - knee);
}

/* Command A on a flat set: 00 and the set's normal filter program = accent off, any other pointer = accent on
 * (slots run normal, accent, normal held, accent held, so an accent slot's normal slot is the one before it) */
int gtEnvAccentFlag(int sid, int data)
{
	int ins = gtEnvInstr[sid];
	if (!data || ins < 0) return 0;
	int normal = gtLiveEnv[ins].accent && ins > 1 ? ins - 1 : ins;
	return data != instr[normal].ptr[FTBL];
}

int gtLiveEnvelopeOffset(int sid)
{
	int ins = gtEnvInstr[sid];
	if (ins < 0 || sid_engine == 2 || !gtLiveEnv[ins].on) return 0;
	const GtLiveEnv *e = &gtLiveEnv[ins];
	const int *kc = gtKnobCmd[sid];
	int depth = kc[2] >= 0 ? kc[2] : e->depth, accentDepth = kc[3] >= 0 ? kc[3] : e->accentDepth;
	int decay = kc[4] >= 0 ? kc[4] : e->decayFrames, accentDecay = kc[5] >= 0 ? kc[5] : e->accentDecayFrames, fm = kc[6] >= 0 ? kc[6] : e->fm;
	int f = gtEnvFrame[sid];
	int acc = gtEnvAccent[sid];
	int accentTotal = acc ? gtAccentBuildUp(accentDepth, gtEnvChain[sid] - 1) : 0;
	/* Devil Fish Sweep Speed (devilFishAccentCurve, sid303DevilFish.ts): the sweep part of the accent peak is reached
	 * over sweepFrames, then the decay starts. 0 frames = the peak at once. */
	int rise = acc ? e->sweepFrames : 0, off;
	if (f < rise)
	{
		int sweep = e->sweepDepth < accentTotal ? e->sweepDepth : accentTotal;
		off = depth + accentTotal - sweep + (sweep * f + rise / 2) / rise;
	}
	else off = gtEnvCurve(depth, acc && accentDecay > 0 ? accentDecay : decay, accentTotal, f - rise);
	if (fm > 0 && f < GT_ENV_FM_FRAMES) off += fm * (GT_ENV_FM_FRAMES - f) / GT_ENV_FM_FRAMES;
	if (f < 0x7fff) gtEnvFrame[sid] = f + 1;
	return off;
}
/*
 * Flat SID 303 knob commands. On a channel whose SID chip plays a flat set (gtEnvInstr >= 0), command B xx is not
 * "set filter control": xx points at a knob snapshot in the filter table, one knob per row, left = knob code, right =
 * value, ended by a row whose left byte is $00 or $FF (at most 16 rows). B 00 drops every knob command, back to the
 * set's own knobs. The values hold on that chip across notes until the next B or the song restarts. Codes, in the
 * units of sid303LiveEnvelope / compileSid303 (src/lib/gtultra/sid303.ts, sid303KnobRows):
 *   $01 cutoff register   $02 resonance nibble        $03 env mod depth     $04 accent depth   $05 decay frames
 *   $06 accent decay frames (0 = decay)   $07 filter FM   $08 filter type bits ($10 low, $20 band, $30 low+band)
 *   $09 filtered voices (filter control low nibble)
 * A panel knob turn (gt_set_live_envelope) drops them too: the hand on the knob wins until the next B.
 */
int gtKnobCmd[4][GT_KNOB_COUNT] = {{-1,-1,-1,-1,-1,-1,-1,-1,-1},{-1,-1,-1,-1,-1,-1,-1,-1,-1},{-1,-1,-1,-1,-1,-1,-1,-1,-1},{-1,-1,-1,-1,-1,-1,-1,-1,-1}};
void gtKnobCommandsReset(void)
{
	for (int s = 0; s < 4; s++) for (int k = 0; k < GT_KNOB_COUNT; k++) gtKnobCmd[s][k] = -1;
}
void gtKnobCommand(int sid, int ptr)
{
	if (sid < 0 || sid > 3) return;
	if (!ptr) { for (int k = 0; k < GT_KNOB_COUNT; k++) gtKnobCmd[sid][k] = -1; return; }
	for (int n = 0; n < 16 && ptr - 1 + n < MAX_TABLELEN; n++)
	{
		int code = ltable[FTBL][ptr - 1 + n];
		if (code == 0x00 || code == 0xff) break;
		if (code <= GT_KNOB_COUNT) gtKnobCmd[sid][code - 1] = rtable[FTBL][ptr - 1 + n];
	}
}
unsigned char gtLiveFilterType[4];
int gtLiveTuneMul[4] = {65536, 65536, 65536, 65536};
int gtVoiceBendMul[MAX_PLAY_CH] = {65536, 65536, 65536, 65536, 65536, 65536, 65536, 65536, 65536, 65536, 65536, 65536};

#ifdef __EMSCRIPTEN__
#include <emscripten.h>

// Sounding row / order entry of channel 0, for the editor playhead
EMSCRIPTEN_KEEPALIVE int gt_get_play_row(void) { return gtObject.chn[0].playrow; }
EMSCRIPTEN_KEEPALIVE int gt_get_play_pos(void) { return gtObject.chn[0].playsongptr; }
// SID 303 fake self-oscillation level 0..15 and waveform bits on SID chip `sid` (gtSelfOscFrame)
// Flat SID 303 knob envelope for instrument slot `instr`: depth/accent in cutoff registers, decays in frames, fm = note-start raise fading over 30 frames,
// sweepDepth = the part of accentDepth that rises over sweepFrames (0 = no rise)
EMSCRIPTEN_KEEPALIVE void gt_set_live_envelope(int instr, int on, int accent, int depth, int accentDepth, int decayFrames, int accentDecayFrames, int fm, int sweepDepth, int sweepFrames)
{
	if (instr < 1 || instr >= MAX_INSTR) return;
	GtLiveEnv *e = &gtLiveEnv[instr];
	e->on = on ? 1 : 0; e->accent = accent ? 1 : 0;
	e->depth = depth; e->accentDepth = accentDepth; e->decayFrames = decayFrames; e->accentDecayFrames = accentDecayFrames; e->fm = fm;
	e->sweepDepth = sweepDepth; e->sweepFrames = sweepFrames;
	if (!on) for (int s = 0; s < 4; s++) if (gtEnvInstr[s] == instr) gtEnvInstr[s] = -1;
	gtKnobCommandsReset();
}
EMSCRIPTEN_KEEPALIVE void gt_set_live_self_osc(int sid, int level, int wave)
{
	if (sid < 0 || sid > 3) return;
	gtLiveSelfOsc[sid] = level < 0 ? 0 : level > 15 ? 15 : level;
	gtLiveSelfOscWave[sid] = (unsigned char)(wave & 0xf4);
}
#endif

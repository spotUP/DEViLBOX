//  ---------------------------------------------------------------------------
//  This file is part of reSID, a MOS6581 SID emulator engine.
//  Copyright (C) 2004  Dag Lem <resid@nimrod.no>
//
//  This program is free software; you can redistribute it and/or modify
//  it under the terms of the GNU General Public License as published by
//  the Free Software Foundation; either version 2 of the License, or
//  (at your option) any later version.
//
//  This program is distributed in the hope that it will be useful,
//  but WITHOUT ANY WARRANTY; without even the implied warranty of
//  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
//  GNU General Public License for more details.
//
//  You should have received a copy of the GNU General Public License
//  along with this program; if not, write to the Free Software
//  Foundation, Inc., 59 Temple Place, Suite 330, Boston, MA  02111-1307  USA
//  ---------------------------------------------------------------------------

#ifndef __SID_H__
#define __SID_H__

#include "siddefs.h"
#include "voice.h"
#include "filter.h"
#include "extfilt.h"
#include "pot.h"

class SID
{
public:
  SID();
  ~SID();

  void set_chip_model(chip_model model);
  void enable_filter(bool enable);
  void enable_external_filter(bool enable);
  bool set_sampling_parameters(double clock_freq, sampling_method method,
             double sample_freq, double pass_freq = -1,
             double filter_scale = 0.97);
  void adjust_sampling_frequency(double sample_freq);

  void fc_default(const fc_point*& points, int& count);
  PointPlotter<sound_sample> fc_plotter();

  void clock();
  void clock(cycle_count delta_t);
  int clock(cycle_count& delta_t, short* buf, int n, int bufferHalfSize, int interleave = 1);
  void reset();
  
  // Read/write registers.
  reg8 read(reg8 offset);
  void write(reg8 offset, reg8 value);

  // Read/write state.
  class State
  {
  public:
    State();


    char sid_register[0x20];

    reg8 bus_value;
    cycle_count bus_value_ttl;

    reg24 accumulator[3];
    reg24 shift_register[3];
    reg16 rate_counter[3];
    reg16 rate_counter_period[3];
    reg16 exponential_counter[3];
    reg16 exponential_counter_period[3];
    reg8 envelope_counter[3];
    EnvelopeGenerator::State envelope_state[3];
    bool hold_zero[3];
  };
    
  reg24 debugCount;

  State read_state();
  void write_state(const State& state);

  // 16-bit input (EXT IN).
  void input(int sample);

  // 16-bit output (AUDIO OUT).
  int output(short *left, short *right);
  // n-bit output.
  int output(int bits, short *left, short *right);

  // Per-voice scope tap. Each output sample the chip produces also writes
  // the three voices' pre-filter output (Int16, DC removed) at
  // tap[voice][tap_pos++], until tap_cap is reached. Null = off.
  void set_voice_tap(short *v0, short *v1, short *v2, int cap);
  int voice_tap_count() const { return voice_tap_pos; }

  // Per-voice filtered stems for channel isolation (DEViLBOX). Each voice
  // also runs through its own copy of the filter + external filter (the
  // filter is linear, so the three copies sum to the shared one), scaled
  // like output(): the left side of the three stems sums to the left mix
  // (each stem carries a third of the mixer DC; EXT IN is in no stem).
  // Null = off (no extra work).
  void set_voice_stems(short *v0, short *v1, short *v2, int cap);
  int voice_stem_count() const { return voice_stem_pos; }

protected:
  static double I0(double x);
  RESID_INLINE int clock_fast(cycle_count& delta_t, short* buf, int n, int bufferHalfSize,
            int interleave);
  RESID_INLINE int clock_interpolate(cycle_count& delta_t, short* buf, int n, int bufferHalfSize,
             int interleave);
  RESID_INLINE int clock_resample_interpolate(cycle_count& delta_t, short* buf,
                int n, int bufferHalfSize, int interleave);
  RESID_INLINE int clock_resample_fast(cycle_count& delta_t, short* buf,
               int n, int bufferHalfSize, int interleave);

  Voice voice[3];
  short *voice_tap[3];
  int voice_tap_pos;
  int voice_tap_cap;
  void tap_voices();
  short *voice_stem[3];
  int voice_stem_pos;
  int voice_stem_cap;
  short stem_prev[3];
  Filter stem_filter[3];
  ExternalFilter stem_extfilt[3];
  void stem_sample(short *dst);
  void clock_stems(const float *voiceLR);
  void clock_stems(cycle_count delta_t, const float *voiceLR);
  void split_stem_dc();
  Filter filter;
  ExternalFilter extfilt;
  Potentiometer potx;
  Potentiometer poty;

  reg8 bus_value;
  cycle_count bus_value_ttl;

  double clock_frequency;

  // External audio input.
  int ext_in;

  // Sampling variables.
  sampling_method sampling;
  cycle_count cycles_per_sample;
  cycle_count sample_offset;
  int sample_index;
  short sample_prevL;
  short sample_prevR;
  int fir_N;
  int fir_RES;

  // Ring buffer with overflow for contiguous storage of RINGSIZE samples.
  short* sampleL;
  short* sampleR;


  // FIR_RES filter tables (FIR_N*FIR_RES).
  short* fir;
};

#endif // not __SID_H__

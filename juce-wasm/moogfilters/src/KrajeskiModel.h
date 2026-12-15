#pragma once

#ifndef KRAJESKI_LADDER_H
#define KRAJESKI_LADDER_H

#include "LadderFilterBase.h"
#include <algorithm>
#include <cmath>

/*
This class implements Tim Stilson's MoogVCF filter
using 'compromise' poles at z = -0.3

Several improments are built in, such as corrections
for cutoff and resonance parameters, removal of the
necessity of the separation table, audio rate update
of cutoff and resonance and a smoothly saturating
tanh() function, clamping output and creating inherent
nonlinearities.

This code is Unlicensed (i.e. public domain); in an email exchange on
4.21.2018 Aaron Krajeski stated: "That work is under no copyright. 
You may use it however you might like."

Source: http://song-swap.com/MUMT618/aaron/Presentation/demo.html
*/

class KrajeskiMoog final : public LadderFilterBase
{
	
public:
	
    KrajeskiMoog(float sampleRate) : LadderFilterBase(sampleRate)
	{
		std::fill(std::begin(state), std::end(state), 0.0);
		std::fill(std::begin(delay), std::end(delay), 0.0);
		
		drive = 1.0;
		gComp = 1.0;
		
		SetCutoff(1000.0f);
		SetResonance(0.1f);
	}
	
	virtual ~KrajeskiMoog() { }
	
	virtual void Process(float * samples, const uint32_t n) override
	{
		for (int s = 0; s < n; ++s)
		{
			state[0] = tanh(drive * (samples[s] - 4 * gRes * (state[4] - gComp * samples[s])));
			
			for(int i = 0; i < 4; i++)
			{
				state[i+1] = fclamp(g * (0.3 / 1.3 * state[i] + 1 / 1.3 * delay[i] - state[i + 1]) + state[i + 1], -1e30, 1e30);
				
				delay[i] = state[i];
			}
			samples[s] = state[4];
		}
	}
	
	// resonance 1.0 = the self-oscillation edge at every cutoff (gResCrit). The published
	// polynomial missed it with this g curve (edge at 0.83 for 800 Hz, 0.70 at 2 kHz,
	// negative feedback above ~8 kHz), so presets at 90 rang for seconds.
	virtual void SetResonance(float r) override
	{
		resonance = r;
		gRes = resonance * gResCrit;
	}
	
	virtual void SetCutoff(float c) override
	{
		cutoff = c;
		wc = 2 * MOOG_PI * cutoff / sampleRate;
		g = 0.9892 * wc - 0.4342 * pow(wc, 2) + 0.1381 * pow(wc, 3) - 0.0202 * pow(wc, 4);
		gResCrit = CriticalFeedback(g);
		SetResonance(resonance);
	}
	
private:
	
	double state[5];
	double delay[5];
	double wc; // The angular frequency of the cutoff.
	double g; // A derived parameter for the cutoff frequency
	double gRes; // A similar derived parameter for resonance.
	double gResCrit = 1.0; // gRes at which the linearised loop gain reaches 1 (oscillation edge).
	double gComp; // Compensation factor.
	double drive; // A parameter that controls intensity of nonlinearities.
	
	// Loop gain is 4*gRes * z^-1 * G(z)^4, G(z) = g(0.3 + z^-1) / 1.3 / (1 - (1-g) z^-1).
	// Find the frequency where its phase is -pi (bisection; phase falls monotonically
	// from 0) and return 1 / (4 |z^-1 G^4|) there.
	static double CriticalFeedback(double g)
	{
		auto phase = [g](double w) {
			return -w + 4.0 * (std::atan2(-std::sin(w), 0.3 + std::cos(w))
			                 - std::atan2((1.0 - g) * std::sin(w), 1.0 - (1.0 - g) * std::cos(w)));
		};
		double lo = 1e-6, hi = MOOG_PI;
		if (phase(hi) > -MOOG_PI) return 1.0; // no crossing: cannot self-oscillate
		for (int i = 0; i < 48; ++i)
		{
			double mid = 0.5 * (lo + hi);
			(phase(mid) > -MOOG_PI ? lo : hi) = mid;
		}
		double w = 0.5 * (lo + hi);
		double re = 0.3 + std::cos(w), im = -std::sin(w);
		double dre = 1.0 - (1.0 - g) * std::cos(w), dim = (1.0 - g) * std::sin(w);
		double mag = g * std::sqrt((re * re + im * im) / (dre * dre + dim * dim)) / 1.3;
		return 1.0 / (4.0 * std::pow(mag, 4));
	}
	
	inline float fclamp(float in, float min, float max){
	    return fmin(fmax(in, min), max);
	}
	
};

#endif

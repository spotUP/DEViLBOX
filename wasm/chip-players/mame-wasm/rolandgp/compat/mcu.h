// The parts of Nuked-SC55's mcu.h that upstream/pcm.cpp uses, for DEViLBOX (2026-12-25). No microcontroller runs here:
// RolandGPSynth.cpp writes the chip registers itself. License: GPL-2.0-or-later, as upstream.
#pragma once
#include <stdint.h>
constexpr int mcu_mk1 = 0;
constexpr int mcu_jv880 = 1;
void MCU_PostSample(int *sample);
inline void MCU_GA_SetGAInt(int, int) {}

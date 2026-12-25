// Stand-in for Nuked-SC55's mcu_interrupt.h (DEViLBOX, 2026-12-25): the voice interrupt goes nowhere.
// License: GPL-2.0-or-later, as upstream.
#pragma once
enum { INTERRUPT_SOURCE_IRQ0 };
inline void MCU_Interrupt_SetRequest(int, int) {}

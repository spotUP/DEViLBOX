/* z80_core.h - the Z80 of the DMX (z80_core.c) */
#pragma once
#ifdef __cplusplus
extern "C" {
#endif

/** The 16 KB the CPU sees: firmware at 0, battery-backed RAM at 0x2000 */
extern unsigned char dmx_mem[0x4000];

void z80_reset(void);
/** /INT goes low and stays low until the CPU acknowledges it */
void z80_request_interrupt(void);
/** Run one instruction; returns the clock cycles it took */
int z80_step(void);

/* The machine around it (dmx_machine.h) */
unsigned int dmx_port_in(int port);
unsigned int dmx_port_out(int port, int value);

#ifdef __cplusplus
}
#endif

// license:BSD-3-Clause
// The console wiring of the SPU (processor, DMA, interrupts). Nothing here runs:
// PS1SPUSynth.cpp uses the constructor without a processor.
#pragma once

struct psx_no_handler { template <typename... T> void set(T &&...) {} };

class psxdma_device
{
public:
	struct read_delegate { template <typename... T> read_delegate(T &&...) {} };
	struct write_delegate { template <typename... T> write_delegate(T &&...) {} };
	void install_read_handler(int, read_delegate) {}
	void install_write_handler(int, write_delegate) {}
};

class psxirq_device {};

class psxcpu_device
{
public:
	psx_no_handler spu_read() { return {}; }
	psx_no_handler spu_write() { return {}; }
	template <typename T> T *subdevice(const char *) { static T none; return &none; }
};

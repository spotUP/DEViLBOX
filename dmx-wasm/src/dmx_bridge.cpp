/**
 * dmx_bridge.cpp - the C interface of the DMX for public/oberheim-dmx/OberheimDMX.worklet.js. A module holds one machine.
 */
#include <emscripten/emscripten.h>
#include "dmx_machine.h"

static dmx::Machine* machine = nullptr;

extern "C" {
unsigned int dmx_port_in(int port) { return machine->in(port); }
/** Returns the wait states the port adds: none */
unsigned int dmx_port_out(int port, int value) { machine->out(port, value); return 0; }

EMSCRIPTEN_KEEPALIVE void dmx_create(double rate) {
  delete machine;
  machine = new dmx::Machine();
  machine->init(rate);
}
EMSCRIPTEN_KEEPALIVE void dmx_destroy() { delete machine; machine = nullptr; }
/** Where the ROM image goes; dmx_roms_changed() after writing it */
EMSCRIPTEN_KEEPALIVE uint8_t* dmx_rom() { return machine->rom; }
EMSCRIPTEN_KEEPALIVE int dmx_rom_size() { return sizeof machine->rom; }
EMSCRIPTEN_KEEPALIVE void dmx_roms_changed(int samples, int firmware) { machine->romsChanged(samples, firmware); }
/** The battery-backed RAM; dmx_reset() after writing it */
EMSCRIPTEN_KEEPALIVE uint8_t* dmx_ram() { return dmx_mem + 0x2000; }
EMSCRIPTEN_KEEPALIVE void dmx_reset() { machine->reset(); }
EMSCRIPTEN_KEEPALIVE int dmx_param_count() { return dmx::ROWS; }
EMSCRIPTEN_KEEPALIVE void dmx_set_param(int row, double value) { machine->setParam(row, value); }
EMSCRIPTEN_KEEPALIVE void dmx_note(int card, int variation, float level) { machine->note(card, variation, level); }
EMSCRIPTEN_KEEPALIVE void dmx_note_level(int card, float level) { machine->noteLevel(card, level); }
EMSCRIPTEN_KEEPALIVE void dmx_transport(double bpm, int playing) { machine->transport(bpm, playing); }
EMSCRIPTEN_KEEPALIVE const uint8_t* dmx_display() { return machine->display(); }
/** 1 when the display has changed since the last call */
EMSCRIPTEN_KEEPALIVE int dmx_display_changed() { return machine->takeDisplayChange(); }
EMSCRIPTEN_KEEPALIVE void dmx_process(float* left, float* right, int n) { machine->process(left, right, n); }
}

// binio's in-memory stream, over the shim's binistream.
#pragma once
#include "player.h"
struct binisstream : binistream { binisstream(void *d, unsigned long n) { data = (const uint8_t *)d; size = n; } };

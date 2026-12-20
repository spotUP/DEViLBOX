// DEViLBOX: Nick Jones' PC Ad Lib driver (First Samurai, "first samurai.mus") as an AdPlug player.
// The file is the resident driver itself with its music data behind it. This player is a port of
// that driver; its register writes are checked per tick against the x86 code in the file
// (src/lib/import/formats/__tests__/nickJonesMus.test.ts).
#pragma once

#include <vector>

#include "bbmp_players.h"

CPlayer* nickJonesFactory(Copl* opl);
// Runs the playing piece dry with its own driver: every event (note = the note byte as written),
// and the tick of every grid row. False when `p` is no Nick Jones player.
bool nickJonesEvents(CPlayer* p, std::vector<BbmpD01Event>& events, std::vector<long long>& rowTicks);
// The instruments: their count, and the 16 bytes of one (nullptr when out of range).
int nickJonesInstrumentCount(CPlayer* p);
const unsigned char* nickJonesInstrument(CPlayer* p, int index);

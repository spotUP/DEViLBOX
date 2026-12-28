// Native render of a machine behind lemus_abi.h: reads an event script, writes raw 32-bit floats, a block of the left channel
// and a block of the right in turn.
//   <id>-reference <script> <out.f32> [<in.f32>]      in: a block of each input in turn: left, right, side chain left, side chain right
//   script lines: rate <hz> | set <param> <value> | on <note> | off <note> | render <blocks of 128>
#include "lemus_abi.h"

#include <chrono>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>

int main(int argc, char **argv)
{
	if (argc != 3 && argc != 4)
		return 2;
	std::ifstream script(argv[1]);
	std::ofstream out(argv[2], std::ios::binary);
	std::ifstream in(argc == 4 ? argv[3] : "", std::ios::binary);
	std::string op;
	double a = 0, seconds = 0;
	long blocks = 0;
	while (script >> op >> a) {
		if (op == "rate")
			lemus_create(a, 0);
		else if (op == "set") {
			float v;
			script >> v;
			lemus_set_param(int(a), v);
		} else if (op == "on")
			lemus_note_on(int(a), 100);
		else if (op == "off")
			lemus_note_off(int(a));
		else if (op == "render") {
			float l[kLemusBlock], r[kLemusBlock], plugged[4 * kLemusBlock];
			for (int i = 0; i < int(a); ++i, ++blocks) {
				if (argc == 4 && !in.read(reinterpret_cast<char *>(plugged), sizeof plugged))
					return 4;
				const auto t = std::chrono::steady_clock::now();
				lemus_process(argc == 4 ? plugged : nullptr, l, r, kLemusBlock);
				seconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - t).count();
				out.write(reinterpret_cast<const char *>(l), sizeof l);
				out.write(reinterpret_cast<const char *>(r), sizeof r);
			}
		} else
			return 3;
	}
	std::printf("%.6f\n", seconds);
	return script.eof() && out ? 0 : 1;
}

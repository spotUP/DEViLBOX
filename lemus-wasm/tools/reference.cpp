// Native render of a machine behind lemus_abi.h: reads an event script, writes raw 32-bit floats (left channel).
//   <id>-reference <script> <out.f32>      script lines: rate <hz> | set <param> <value> | on <note> | off <note> | render <blocks of 128>
#include "lemus_abi.h"

#include <chrono>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>

int main(int argc, char **argv)
{
	if (argc != 3)
		return 2;
	std::ifstream script(argv[1]);
	std::ofstream out(argv[2], std::ios::binary);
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
			float l[128], r[128];
			for (int i = 0; i < int(a); ++i, ++blocks) {
				const auto t = std::chrono::steady_clock::now();
				lemus_process(nullptr, l, r, 128);
				seconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - t).count();
				out.write(reinterpret_cast<const char *>(l), sizeof l);
			}
		} else
			return 3;
	}
	std::printf("%.6f\n", seconds);
	return script.eof() && out ? 0 : 1;
}

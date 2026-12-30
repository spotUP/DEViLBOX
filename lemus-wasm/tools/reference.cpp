// Native render of a machine behind lemus_abi.h: reads an event script, writes raw 32-bit floats, a block of the left channel
// and a block of the right in turn.
//   <id>-reference <script> <out.f32> [<in.f32>]      in: a block of each input in turn: left, right, side chain left, side chain right
//   script lines: rate <hz> | set <param> <value> | on <note> | off <note> | render <blocks of 128>
//     only in machines that have them: step <note> <velocity> <mode> | bend <semitones> | song <bpm> <playing> | rom <index> <bytes in hex>
#include "lemus_abi.h"

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>

constexpr int kTestRomBytes = 2048; // a shorter program is filled up to it

// A machine without these calls gets the empty ones
LEMUS_API __attribute__((weak)) void lemus_note_step(int, int, int) {}
LEMUS_API __attribute__((weak)) void lemus_bend(float) {}
LEMUS_API __attribute__((weak)) void lemus_transport(float, int) {}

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
		else if (op == "step") {
			int velocity, mode;
			script >> velocity >> mode;
			lemus_note_step(int(a), velocity, mode);
		} else if (op == "bend")
			lemus_bend(float(a));
		else if (op == "song") {
			int playing;
			script >> playing;
			lemus_transport(float(a), playing);
		} else if (op == "rom") {
			std::string hex;
			script >> hex;
			std::vector<uint8_t> bytes(a == 0 ? std::max(size_t(kTestRomBytes), hex.size() / 2) : hex.size() / 2);
			for (size_t i = 0; 2 * i + 1 < hex.size(); ++i)
				bytes[i] = uint8_t(std::stoi(hex.substr(2 * i, 2), nullptr, 16));
			if (lemus_set_rom(int(a), bytes.data(), int(bytes.size())) != 0)
				return 5;
		}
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

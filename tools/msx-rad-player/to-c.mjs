// Turn the RADPlayer C++ class (rad2core.inc, cut from the vendored AdPlug rad2.cpp by build.sh) into C for SDCC.
// There is one player, so every member becomes a file-scope global (declared in radtypes.h) and every method a plain
// function. The rewrites are mechanical and only touch C++ syntax: references become pointers, default arguments are
// written out, functional casts become C casts. Method bodies are otherwise the vendored code, statement for statement.
// Functions defined in the optional <radfast.c> (hand-tuned Z80 versions of the per-tick hot paths) are dropped here.
// usage: node to-c.mjs <rad2core.inc> [radfast.c] > rad2core.c
import { readFileSync } from 'node:fs';
let src = readFileSync(process.argv[2], 'utf8');
const cls = src.indexOf('class RADPlayer {');
const clsEnd = src.indexOf('\n};\n', cls);
if (cls < 0 || clsEnd < 0) throw new Error('RADPlayer class not found');
src = src.slice(0, cls) + src.slice(clsEnd + 4);
const rules = [
  [/RADPlayer::/g, ''],
  [/CChannel::CRiff/g, 'CRiff'],
  [/CChannel &chan = /g, 'CChannel *chan = &'],
  [/CInstrument &inst = /g, 'CInstrument *inst = &'],
  [/CRiff &riff/g, 'CRiff *riff'],
  [/\bchan\./g, 'chan->'],
  [/\binst\./g, 'inst->'],
  [/\briff\./g, 'riff->'],
  [/TickRiff\((\w+), (?!&)/g, 'TickRiff($1, &'],
  // UnpackNote(uint8_t *&s, uint8_t &last_instrument): pointer params, the body keeps its names through macros.
  [/bool UnpackNote\(uint8_t \*&s, uint8_t &last_instrument\) \{/, 'bool UnpackNote(uint8_t **s_, uint8_t *li_) {\n#define s (*s_)\n#define last_instrument (*li_)'],
  [/\nuint8_t \*GetTrack\(\) \{/, '\n#undef s\n#undef last_instrument\nuint8_t *GetTrack() {'],
  [/UnpackNote\((\w+), ([\w>.-]+)\)/g, 'UnpackNote(&$1, &$2)'],
  // Default arguments of PlayNote (src = SNone, op = 0).
  [/PlayNote\(channum, NoteNum, OctaveNum, InstNum, EffectNum, Param\)/g, 'PlayNote(channum, NoteNum, OctaveNum, InstNum, EffectNum, Param, SNone, 0)'],
  [/PlayNote\(channum, NoteNum, OctaveNum, InstNum, EffectNum, Param, SRiff\)/g, 'PlayNote(channum, NoteNum, OctaveNum, InstNum, EffectNum, Param, SRiff, 0)'],
  [/([^\w])(int|u?int(?:8|16|32)_t)\((?=[^*)])/g, '$1($2)('],
];
for (const [re, to] of rules) {
  if (!re.test(src)) throw new Error(`rule matched nothing: ${re}`);
  re.lastIndex = 0;
  src = src.replace(re, to);
}
if (process.argv[3]) {
  const fast = readFileSync(process.argv[3], 'utf8');
  for (const [, name] of fast.matchAll(/^(?!static\b)\w[\w *]*?\b(\w+)\([^;]*?\)(?: __naked)? \{$/gm)) {
    const at = src.search(new RegExp(`^\\w[\\w *]*?\\b${name}\\(.*\\) \\{$`, 'm'));
    const end = src.indexOf('\n}\n', at);
    if (at < 0 || end < 0) throw new Error(`radfast.c replaces ${name}, not found in the vendored code`);
    src = src.slice(0, at) + src.slice(end + 3);
  }
}
process.stdout.write(src);

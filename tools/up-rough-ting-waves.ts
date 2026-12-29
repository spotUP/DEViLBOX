/**
 * Writes up-rough-ting/core/ur_waves.h: the starter wavetables of the Amiga Hybrid (HYBRID_WAVE_GENERATORS) as the block that
 * amiga-hybrid/core/hy_waves.s reads. upRoughTingWavetables.test.ts holds the file to this.
 *   npx tsx tools/up-rough-ting-waves.ts
 */
import { writeFileSync } from 'node:fs';
import { HYBRID_WAVE_GENERATORS } from '../src/engine/amigahybrid/amigaHybridParams';

/** The number of tables and 3 zeros; for each the offset of its levels from here, frames, harmonics as a power of two, 2 zeros; then the levels. */
export function tingWaveBlock(): number[] {
  const tables = HYBRID_WAVE_GENERATORS.map((g) => g.make());
  let at = 4 + 8 * tables.length;
  const heads = tables.flatMap((t) => { const from = at; at += t.levels.length; return [from >>> 24, from >>> 16 & 255, from >>> 8 & 255, from & 255, t.frames, t.power, 0, 0]; });
  return [tables.length, 0, 0, 0, ...heads, ...tables.flatMap((t) => t.levels)];
}

export function tingWaveHeader(): string {
  const bytes = tingWaveBlock(), lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 32) lines.push(`  ${bytes.slice(i, i + 32).join(',')},`);
  return `/* ur_waves.h - the wavetables of the synth presets, written by tools/up-rough-ting-waves.ts: ${HYBRID_WAVE_GENERATORS.map((g) => g.label).join(', ')}.
 * The block of hy_waves.s; its offsets count from here, ur_kit.c makes them count from the song. */
#define UR_WAVES ${bytes[0]}
static const unsigned char ur_waves[] = {
${lines.join('\n')}
};
`;
}

if (process.argv[1]?.endsWith('up-rough-ting-waves.ts')) writeFileSync(new URL('../up-rough-ting/core/ur_waves.h', import.meta.url), tingWaveHeader());

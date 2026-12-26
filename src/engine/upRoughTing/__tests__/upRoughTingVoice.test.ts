/** The voice section, measured in C: upRoughTingVoice.c prints what each effect does beside what it should do.
 *  The address and overflow checks of the compiler stop it at the first number that wraps. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CORE = resolve(__dirname, '../../../../up-rough-ting/core');
let dir = '';
let program = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ur-voice-'));
  program = join(dir, 'voice');
  execFileSync('cc', ['-std=c99', '-O2', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', CORE, '-o', program, join(CORE, 'ur_voice.c'), join(__dirname, 'upRoughTingVoice.c'), '-lm'], { stdio: 'pipe' });
}, 120_000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe('Up Rough Ting voice section', () => {
  // 56250: the rate the targets hold for. 28604: the kit's own mix.
  it.each([56250, 28604])('does what it was designed to at %i Hz', (rate) => {
    const lines = execFileSync(program, [String(rate)], { encoding: 'utf8', maxBuffer: 1 << 24 }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(200);
    const wrong = lines.filter(([, , measured, target, tolerance]) => !(Math.abs(Number(measured) - Number(target)) <= Number(tolerance)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});

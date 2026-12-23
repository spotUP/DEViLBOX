/**
 * The ZXAY payloads named after their subtype reach the AY parser.
 * EMUL, AMAD and STRC all play in the aylet wasm (ayletPlaysEmul,
 * ayletPlaysAmad, strcGridMatchesAylet tests).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ayContainerType, isAYFormat, isAYStructuredFormat } from '../formats/AYParser';
import { FORMAT_REGISTRY } from '../FormatRegistry';

const SONGS = resolve(__dirname, '../../../../public/data/songs');
const read = (rel: string): ArrayBuffer => {
  const b = readFileSync(resolve(SONGS, rel));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('ZXAY payloads', () => {
  it('are told apart by the container type', () => {
    const strc = read('ay-strc/mega mix 1.strc');
    const amad = read('ay-amadeus/aztec theme.amad');
    expect(ayContainerType(strc)).toBe('STRC');
    expect(ayContainerType(amad)).toBe('AMAD');
    expect(ayContainerType(read('ay-emul/spring.emul'))).toBe('EMUL');
    expect(isAYFormat(strc)).toBe(true);
    expect(isAYFormat(amad)).toBe(true);
    expect(isAYStructuredFormat(strc)).toBe(true);
    expect(isAYStructuredFormat(amad)).toBe(false);
  });

  it('the registry routes .strc and .amad to the AY parser', () => {
    const entry = FORMAT_REGISTRY.find((f) => f.extRegex?.test('x.strc'));
    expect(entry?.key).toBe('ayStructured');
    expect(FORMAT_REGISTRY.find((f) => f.extRegex?.test('x.amad'))?.key).toBe('ay');
    expect(entry?.nativeParser?.parseFn).toBe('parseAYFile');
  });
});

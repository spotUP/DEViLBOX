/**
 * In the TFMX look (and every look with the pixel grid) each block of the arrangement was 24 px high, whatever its
 * length: card-look.css gives every button one fixed height, and a block is a button. Measured 2027-01-01 on
 * mdat.monkey island: a block of 3456 ticks asked for 1151 px and was drawn 24 px high, so the arrangement showed
 * a row of stubs at the start of each line and nothing of how long a pattern plays. A block now carries the mark
 * the stylesheet leaves out of that rule.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { TFMXArrangement } from '../TFMXArrangement';

afterEach(cleanup);

describe('TFMX arrangement blocks in a pixel look', () => {
  it('every block is left out of the fixed button height', () => {
    const file = readFileSync(resolve(process.cwd(), 'public/data/songs/tfmx/mdat.monkey island'));
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const native = parseTFMXFile(bytes.slice(0), 'mdat.monkey island').tfmxNative!;
    const position = native.gridRowTicks.findIndex((rows) => rows.length > 60);
    const { container } = render(<TFMXArrangement width={600} height={300} native={native} fileData={bytes} position={position} row={0} selectedPattern={-1} onSelectPattern={() => {}} />);
    const blocks = [...container.querySelectorAll<HTMLElement>('button[title^="Pattern "]')];
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.some((b) => parseFloat(b.style.height) > 24)).toBe(true);
    for (const b of blocks) expect(b.hasAttribute('data-ft-free-height'), b.title).toBe(true);
  });

  it('the stylesheet still leaves that mark out of its fixed height', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/card-look.css'), 'utf8');
    const rule = css.split('}').find((r) => /height:\s*24px\s*!important/.test(r) && /pixelGrid/.test(r) && /:is\(button/.test(r));
    expect(rule).toBeDefined();
    expect(rule).toContain('[data-ft-free-height]');
  });
});

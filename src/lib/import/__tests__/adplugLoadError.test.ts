import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { adplugLoadError } from '../adplugLoadError';

const EDL_DIR = join(process.cwd(), 'public/data/songs/ad-lib/EdLib Packed');

describe('adplugLoadError', () => {
  it('calls exactly the 87 archive fragments damaged, not the 92 real songs', () => {
    const files = readdirSync(EDL_DIR, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.edl'));
    const damaged = files.filter((f) =>
      adplugLoadError(f, new Uint8Array(readFileSync(join(EDL_DIR, f))).buffer).includes('damaged'));
    expect(files).toHaveLength(179);
    expect(damaged).toHaveLength(87);
    expect(damaged.some((f) => f.endsWith('lollypop - candy1.edl'))).toBe(true);
  });

  it('keeps the general message for other files, and survives an empty one', () => {
    expect(adplugLoadError('a.sng', new ArrayBuffer(0))).toBe('AdPlug could not load: a.sng');
    expect(adplugLoadError('a.edl', new ArrayBuffer(0))).toContain('damaged');
  });
});

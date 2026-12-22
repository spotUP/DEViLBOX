import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The hub firmwares once existed only on the owner's disk: localhost listed 252, the live site none.
// CI checks out tracked files only, so a firmware that was never committed fails here.
const HUB = join(process.cwd(), 'public/vibe/hub');

describe('VIBE hub firmwares', () => {
  it('ship a wasm and a licence note for every row of the manifest', () => {
    const rows = JSON.parse(readFileSync(join(HUB, 'manifest.json'), 'utf8')) as { id: string }[];
    expect(rows.length).toBeGreaterThan(0);
    const missing = rows.flatMap(({ id }) => ['firmware.wasm', 'LICENSE-INFO.txt'].map((f) => `${id}/${f}`))
      .filter((f) => !existsSync(join(HUB, f)));
    expect(missing).toEqual([]);
  });
});

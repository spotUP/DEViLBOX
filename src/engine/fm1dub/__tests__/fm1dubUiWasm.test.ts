import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createFm1DubUi, FM1DUB_BUTTONS, FM1DUB_ENC, FM1DUB_SCREEN, type Fm1DubUi } from '../fm1dubUiWasm';

const dir = path.resolve(__dirname, '../../../../public/fm1dub-ui');

async function boot(): Promise<Fm1DubUi> {
  const ui = await createFm1DubUi(fs.readFileSync(path.join(dir, 'Fm1DubUI.js'), 'utf8'), fs.readFileSync(path.join(dir, 'Fm1DubUI.wasm')));
  ui.boot();
  ui.tick(500);
  return ui;
}

function screen(ui: Fm1DubUi): Uint8ClampedArray {
  const out = new Uint8ClampedArray(FM1DUB_SCREEN * FM1DUB_SCREEN * 4);
  ui.screenRGBA(out);
  return out;
}

const press = (ui: Fm1DubUi, name: (typeof FM1DUB_BUTTONS)[number]) => {
  ui.buttons(1 << FM1DUB_BUTTONS.indexOf(name));
  ui.tick(100);
  ui.buttons(0);
  ui.tick(300);
};

describe('DUB-1 screen module', () => {
  it('draws the firmware screen after boot', async () => {
    const ui = await boot();
    const px = screen(ui);
    const colours = new Set<number>();
    for (let i = 0; i < px.length; i += 4) colours.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
    expect(colours.size).toBeGreaterThan(2);
  });

  it('a page button changes the screen', async () => {
    const ui = await boot();
    const before = screen(ui);
    press(ui, 'ENV');
    const after = screen(ui);
    expect(after.some((v, i) => v !== before[i])).toBe(true);
  });

  it('a panel knob turn reports the param it changed, and the store side writes back silently', async () => {
    const ui = await boot();
    ui.changed();
    press(ui, 'ENV');
    ui.changed();
    ui.enc(FM1DUB_ENC.k1, 4);
    ui.tick(100);
    const changes = ui.changed();
    expect(changes.length).toBeGreaterThan(0);
    const [k, v] = changes[0];
    expect(ui.parGet(k)).toBe(v);
    ui.parSet(k, v - 1);
    expect(ui.parGet(k)).toBe(v - 1);
    expect(ui.changed()).toEqual([]);
  });

  it('takes a ready-made set', async () => {
    const ui = await boot();
    const rc = ui.loadSet(new Uint8Array(fs.readFileSync(path.join(dir, 'sets/winter-set.dub1'))));
    expect(rc).toBeGreaterThanOrEqual(0);
  });
});

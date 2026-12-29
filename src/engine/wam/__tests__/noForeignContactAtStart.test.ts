/**
 * The app fetched the entry file of every listed WAM plugin from another server at each start, before anybody
 * was asked. Nothing that runs by itself may name a server that serves plugins.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FX_PRESETS } from '@constants/fxPresets';
import { WAM_EFFECT_URLS, WAM_SYNTH_PLUGINS } from '@constants/wamPlugins';
import { pluginAddress } from '../pluginAddress';

const root = resolve(__dirname, '../../../..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
const foreign = (source: string): string[] => source.match(/https?:\/\/[^\s'"`)]+|[\w.-]*(?:unice\.fr|webaudiomodules\.(?:com|org))/g) ?? [];

describe('starting the app contacts no plugin server', () => {
  it.each(['src/main.tsx', 'public/sw.js', 'src/lib/serviceWorkerRegistration.ts'])('%s names no foreign server', (file) => {
    expect(foreign(read(file))).toEqual([]);
  });

  it('has no plugin prefetch', () => {
    expect(existsSync(resolve(root, 'src/engine/wam/WAMPrefetch.ts'))).toBe(false);
    expect(read('src/main.tsx')).not.toMatch(/prefetch/i);
    expect(read('public/sw.js')).not.toMatch(/PREFETCH_WAMS/);
  });
});

it('no plugin the app lists or names comes from another server', () => {
  const addresses = [...WAM_SYNTH_PLUGINS.map((p) => p.url), ...Object.values(WAM_EFFECT_URLS)];
  expect(addresses.filter((url) => pluginAddress(url).kind !== 'own')).toEqual([]);
  // webaudiomodules.com is only a link the user can click, in the address form
  expect(foreign(read('src/constants/wamPlugins.ts'))).toEqual([]);
});

it('no built-in effect preset needs a plugin from another server', () => {
  const needs = FX_PRESETS.flatMap((preset) => preset.effects.filter((fx) => fx.type in WAM_EFFECT_URLS && pluginAddress(WAM_EFFECT_URLS[fx.type]).kind !== 'own').map((fx) => `${preset.name}: ${fx.type}`));
  expect(needs).toEqual([]);
});

/**
 * The SF2 toolbar SID model (useSF2Store.sidModel) reached no engine: C64SIDEngine played the
 * PSID header's model under SID Settings 'auto'. The toolbar model is now what 'auto' plays,
 * and a forced SID Settings model still wins.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { C64SIDEngine } from '@/engine/C64SIDEngine';
import { useSettingsStore } from '@/stores/useSettingsStore';

/** A PSID v2 header saying 6581 (flags bits 4-5 = 01). */
function psid6581(): Uint8Array {
  const d = new Uint8Array(0x7C + 2);
  d.set([0x50, 0x53, 0x49, 0x44], 0); // 'PSID'
  d[5] = 2; // version
  d[7] = 0x7C; // data offset
  d[0x0F] = 1; d[0x11] = 1; // songs, start song
  d[0x77] = 0x10; // 6581
  return d;
}

describe('SF2 SID model switch', () => {
  afterEach(() => useSettingsStore.setState({ sidChipModel: 'auto' }));

  it('auto plays the SF2 toolbar model, a forced SID Settings model wins', () => {
    const eng = new C64SIDEngine(psid6581());
    const setChipModel = vi.fn();
    Object.assign(eng, { engine: { setChipModel } });

    useSettingsStore.setState({ sidChipModel: 'auto' });
    eng.setAutoChipModel('8580');
    expect(setChipModel).toHaveBeenLastCalledWith('8580');

    useSettingsStore.setState({ sidChipModel: '6581' });
    eng.setAutoChipModel('8580');
    expect(setChipModel).toHaveBeenLastCalledWith('6581');
  });

  it('SF2Engine feeds the store model in and follows it live', () => {
    const src = readFileSync(resolve(__dirname, '../SF2Engine.ts'), 'utf8');
    expect(src).toMatch(/setAutoChipModel\(useSF2Store\.getState\(\)\.sidModel\)/);
    expect(src).toMatch(/useSF2Store\.subscribe\([\s\S]*?setAutoChipModel\(state\.sidModel\)/);
  });
});

/**
 * Owner 2026-12-10: "it should apply to all 8-bit formats only". The master
 * chain gets the preset's Amiga GEQ31 curve in front when the loaded song is
 * 8-bit (Amiga or chip), none otherwise, and the stored chain never holds it.
 */
import { describe, it, expect } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

const format = { sourceFileName: '', songFormat: '', editorMode: 'classic' };

import { FX_PRESETS, withAmigaHead, AMIGA_HEAD_ID } from '@/constants/fxPresets';
import { eqPresetBands } from '@/constants/eqPresets';
import { isEightBitSongLoaded } from '../loadedSongFamily';
import { registerFormatStore } from '@stores/storeAccess';

registerFormatStore({ getState: () => format, setState: () => undefined, subscribe: () => () => undefined });

const chainOf = (name: string): EffectConfig[] =>
  FX_PRESETS.find((p) => p.name === name)!.effects.map((e, i) => ({ ...e, id: `fx-${i}` }) as EffectConfig);

/** The built chain for the song in the (mocked) format store, as rebuildMasterEffects does it. */
const built = (effects: EffectConfig[]) => withAmigaHead(effects, isEightBitSongLoaded());

const curveParams = (id: string) => Object.fromEntries(eqPresetBands('GEQ31', id).map((b) => [b.param, b.value]));

describe('Amiga head on 8-bit songs only', () => {
  it('8-bit song gets the preset curve, other formats none, switching follows the song', () => {
    const stored = chainOf('Club Ready');
    const storedCopy = JSON.stringify(stored);

    Object.assign(format, { sourceFileName: 'song.mod', songFormat: 'MOD', editorMode: 'classic' });
    const amiga = built(stored);
    expect(amiga[0].id).toBe(AMIGA_HEAD_ID);
    expect(amiga[0].type).toBe('GEQ31');
    expect(amiga[0].parameters).toEqual(curveParams('amiga-sub-air')); // Club Ready's pick
    expect(amiga.slice(1)).toEqual(stored);

    Object.assign(format, { sourceFileName: 'song.xm', songFormat: 'XM', editorMode: 'classic' });
    expect(built(stored)).toEqual(stored);

    Object.assign(format, { sourceFileName: 'song.sid', songFormat: '', editorMode: 'goattracker' });
    expect(built(stored)[0].id).toBe(AMIGA_HEAD_ID);

    expect(JSON.stringify(stored)).toBe(storedCopy); // runtime only: the stored chain is untouched
  });

  it('keeps the curve through a knob turn, adds none to an empty or GEQ31-led chain', () => {
    Object.assign(format, { sourceFileName: 'song.mod', songFormat: 'MOD', editorMode: 'classic' });
    const tweaked = chainOf('Club Ready').map((e, i) => (i === 0 ? { ...e, parameters: { ...e.parameters, low: 7 } } : e));
    expect(built(tweaked)[0].parameters).toEqual(curveParams('amiga-sub-air'));
    expect(built([])).toEqual([]);
    const amigaEqPreset = FX_PRESETS.find((p) => p.effects.length === 1 && p.effects[0].type === 'GEQ31')!;
    const led = amigaEqPreset.effects.map((e) => ({ ...e, id: 'x' }) as EffectConfig);
    expect(built(led)).toEqual(led);
  });
});

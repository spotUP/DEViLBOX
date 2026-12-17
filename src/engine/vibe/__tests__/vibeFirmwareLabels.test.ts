/**
 * Faceplate labels and hints come from the firmware's own Link names, captions and param help (vibeFirmwareLabels.ts),
 * read from real hub firmwares through VibeCore: andromeda-vibe names its encoders, clipper names none.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VibeParamInfo } from '../VibeHostSynth';
import { parseVibeLink, readVibeParamHelp, vibeButtonText, vibeCaptionWords, vibeKnobTexts, VIBE_CAPTION_WORDS, VIBE_LINK_BYTES } from '../vibeFirmwareLabels';

interface Core {
  x: Record<string, unknown>; dv: DataView; u8: Uint8Array; cstr(p: number): string;
  params(): VibeParamInfo[]; labels(): string[]; screen(): Uint16Array;
}
interface CoreModule { VibeCore: { create(wasm: BufferSource, opts: object): Promise<Core> } }

const root = resolve(__dirname, '../../../..');
const hub = (id: string) => resolve(root, `public/vibe/hub/${id}/firmware.wasm`);
const open = async (id: string) => {
  const { VibeCore } = (await import(/* @vite-ignore */ pathToFileURL(resolve(root, 'public/vibe/vibeCore.js')).href)) as CoreModule;
  const core = await VibeCore.create(readFileSync(hub(id)), {});
  core.screen();
  const p = (core.x.vibe_wasm_link as () => number)();
  const params = core.params(), help = readVibeParamHelp(core, params.length);
  return { core, link: parseVibeLink(core.u8.slice(p, p + VIBE_LINK_BYTES)), params: params.map((q, i) => ({ ...q, help: help[i] })) };
};
const FALLBACK = [...[1, 2, 3, 4].map((i) => ({ label: String(i), name: `Encoder ${i}` })),
  { label: 'DATA', name: 'Data' }, { label: 'A', name: 'Encoder A' }, { label: 'B', name: 'Encoder B' }];

describe('parseVibeLink + vibeKnobTexts', () => {
  it('reads link_state and matches a cut Link name to its param', () => {
    const b = new Uint8Array(VIBE_LINK_BYTES), put = (at: number, s: string) => [...s].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
    b[0] = 5; put(4, 'FILTER'); put(24, 'Velocity Se'); put(24 + 7 * 12, '80%');
    const link = parseVibeLink(b);
    expect(link).toMatchObject({ serial: 5, page: 'FILTER' });
    const p: VibeParamInfo & { help: string } = { index: 0, id: 'vs', name: 'Velocity Sensitivity', min: 0, max: 1, def: 0, unit: '%', steps: 0, choices: null, group: 'FILTER', help: 'How hard you play opens the filter' };
    const [k1, k2] = vibeKnobTexts(link, [p], FALLBACK);
    expect(k1).toEqual({ label: 'Velocity Se', hint: 'FILTER page - Velocity Sensitivity (%): 80% - How hard you play opens the filter', fromFirmware: true });
    expect(k2).toEqual({ label: '2', hint: 'Encoder 2', fromFirmware: false });
  });
});

// the hub binaries are local only (tools/vibe-hub-thumbs.ts); skip where they are not downloaded
describe.skipIf(!existsSync(hub('andromeda-vibe')) || !existsSync(hub('clipper')))('VIBE faceplate labels from firmware data', () => {
  it('names the knobs a Link firmware names, with its param help as the hint', async () => {
    const { link, params } = await open('andromeda-vibe');
    const knobs = vibeKnobTexts(link, params, FALLBACK);
    expect(knobs.slice(0, 4).every((k) => k.fromFirmware)).toBe(true);
    expect(knobs[0].label).toBe(link.encoders[0].name);
    expect(params.some((p) => p.help)).toBe(true);
  });

  it('keeps the numbered knobs where the firmware names none (clipper), and widens its captions to the page', async () => {
    const { core, link, params } = await open('clipper');
    expect(vibeKnobTexts(link, params, FALLBACK).map((k) => [k.label, k.fromFirmware]))
      .toEqual(FALLBACK.map((f) => [f.label, false]));
    const glo = vibeButtonText(core.labels()[1], params, { label: 'TRACKS', name: 'Tracks' });
    expect(core.labels()[1]).toBe('GLO');
    expect(glo.label).toBe('GLOBAL');
    expect(glo.hint).toMatch(/^GLOBAL · GLOBAL: /);
    expect(vibeButtonText('', params, { label: 'MIXER', name: 'Mixer' })).toEqual({ label: 'MIXER', hint: 'Mixer', fromFirmware: false });
  });

  it('spells out the stock FM-1 captions on every button (clipper ALGO -, drumtonic PRE + and HOLD)', async () => {
    for (const id of ['clipper', 'drumtonic']) {
      const { core, params } = await open(id);
      const texts = core.labels().map((cap, i) => [cap, vibeButtonText(cap, params, { label: `B${i}`, name: `Button ${i}` }).label]);
      for (const [cap, label] of texts) {
        if (!cap.trim()) continue;
        // no stock abbreviation and no bare - / + is left on a captioned button
        for (const word of label.split(' ')) expect(Object.keys(VIBE_CAPTION_WORDS).filter((k) => VIBE_CAPTION_WORDS[k].toUpperCase() !== k)).not.toContain(word.toUpperCase());
        expect(label).not.toMatch(/[-+<>]$/);
      }
    }
    const { core, params } = await open('clipper');
    expect(core.labels()[3]).toBe('ALGO -');
    expect(vibeButtonText('ALGO -', params, { label: 'SAVE', name: 'Save' })).toMatchObject({ label: 'Previous Algorithm', hint: 'Previous Algorithm (printed ALGO -)' });
    expect(vibeCaptionWords('PRE +')).toBe('Next Preset');
    expect(vibeCaptionWords('MOOD <')).toBe('Previous MOOD');
    expect(vibeCaptionWords('SEQ 2')).toBe('Sequence 2');
  });
});

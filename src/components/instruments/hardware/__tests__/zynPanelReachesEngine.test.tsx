// The ZynAddSubFX hardware view was the shared knob grid (ledger ZYN-REAL-INTERFACE). Its own panel is drawn after the
// program's interface, and every parameter the engine reads must be on it and reach the instrument through onParamChange.
// Inventory: thoughts/shared/research/zynaddsubfx-real-interface-2026-12-25.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { ZYN_PANEL_KEYS, ZYN_KEYS_WITHOUT_ENGINE_PARAMETER } from '../ZynAddSubFXHardware';
import { ZYN_CONFIG_KEYS } from '@engine/zynaddsubfx/ZynAddSubFXSynth';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
afterEach(cleanup);

const SECTIONS = ['GLOBAL', 'EFFECTS', 'ADD', 'SUB', 'PAD'] as const;

/** Config keys the worklet sends to the engine: the rows of PARAM_MAP that are not `null`, in config order. */
function engineKeys(): string[] {
  const source = readFileSync('public/zynaddsubfx/ZynAddSubFX.worklet.js', 'utf8');
  const table = source.slice(source.indexOf('const PARAM_MAP = ['), source.indexOf('\n];', source.indexOf('const PARAM_MAP = [')));
  const rows = table.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('[') || line.startsWith('null'));
  expect(rows.length).toBe(ZYN_CONFIG_KEYS.length);
  return ZYN_CONFIG_KEYS.filter((_, i) => !rows[i].startsWith('null'));
}

function panel(parameters: Record<string, number> = {}) {
  const sent: Array<[string, number]> = [];
  const view = render(
    <HardwareUIWrapper synthType="ZynAddSubFX" parameters={parameters} instrumentId={1} onParamChange={(key, value) => { sent.push([key, value]); }} />,
  );
  const open = (section: string) => fireEvent.click(view.getByRole('button', { name: `${section} section` }));
  return { ...view, sent, open, last: () => sent[sent.length - 1] };
}

describe('ZynAddSubFX panel', () => {
  it('draws a control for every parameter the engine reads, and none for a key it ignores', () => {
    const engine = engineKeys();
    expect(engine.length).toBe(63);
    expect([...ZYN_PANEL_KEYS].sort()).toEqual([...engine].sort());
    expect([...ZYN_KEYS_WITHOUT_ENGINE_PARAMETER].sort()).toEqual(ZYN_CONFIG_KEYS.filter((key) => !engine.includes(key)).sort());
  });

  it('is one drawn front panel with print of 11 px or more', () => {
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="ZynAddSubFX front panel"]')).toBeTruthy();
    for (const text of container.querySelectorAll('text')) expect(Number(text.getAttribute('font-size'))).toBeGreaterThanOrEqual(11);
  });

  it('every control on every section and voice tab writes its own key', () => {
    const { container, getByRole, getAllByRole, sent, open } = panel();
    const sweep = () => {
      for (const knob of getAllByRole('slider')) { fireEvent.keyDown(knob, { key: 'End' }); fireEvent.keyDown(knob, { key: 'Home' }); }
      for (const button of container.querySelectorAll('[data-param]')) fireEvent.click(button);
    };
    for (const section of SECTIONS) {
      open(section);
      if (section !== 'ADD') { sweep(); continue; }
      for (const voice of [1, 2, 3, 4]) { fireEvent.click(getByRole('button', { name: `VOICE ${voice}` })); sweep(); }
    }
    expect([...new Set(sent.map(([key]) => key))].sort()).toEqual(engineKeys().sort());
  });

  // [section, control role, accessible name, key to send, key, value]
  const WRITES: Array<[string, 'slider' | 'button', string, string, string, number]> = [
    ['ADD', 'slider', 'ADD Octave', 'End', 'addOctave', 4],
    ['ADD', 'slider', 'ADD Panning', 'Home', 'addPanning', -1],
    ['ADD', 'button', 'Voice 1 Base Function: Square', '', 'addVoice1Wave', 13],
    ['ADD', 'button', 'ADD Enable', '', 'addEnable', 0],
    ['SUB', 'slider', 'SUB Filter Stages', 'End', 'subNumHarmonics', 5],
    ['SUB', 'slider', 'SUB Filter Stages', 'Home', 'subNumHarmonics', 1],
    ['SUB', 'button', 'SUB Magnitude Type: -60 dB', '', 'subMagType', 2],
    ['PAD', 'slider', 'PAD Bandwidth Scale', 'End', 'padBandwidthScale', 1],
    ['PAD', 'button', 'PAD Enable', '', 'padEnable', 1],
    ['PAD', 'button', 'PAD Quality: Ultra', '', 'padQuality', 3],
    ['GLOBAL', 'slider', 'Filter Cutoff', 'Home', 'filterCutoff', 0],
    ['GLOBAL', 'slider', 'Amplitude Release', 'End', 'ampRelease', 1],
    ['GLOBAL', 'button', 'Filter Type: Band Pass', '', 'filterType', 4],
    ['EFFECTS', 'slider', 'Reverb Mix', 'End', 'reverbWet', 1],
    ['EFFECTS', 'button', 'Effect Slot 1 Type: Dynamic Filter', '', 'chorusWet', 8 / 7],
    ['EFFECTS', 'button', 'Effect Slot 3 Type: Distortion', '', 'distortionWet', 6 / 7],
  ];
  it.each(WRITES)('%s: %s "%s" %s writes %s = %f', (section, role, name, key, param, value) => {
    const { getByRole, open, last } = panel();
    open(section);
    const control = getByRole(role, { name });
    if (role === 'slider') fireEvent.keyDown(control, { key }); else fireEvent.click(control);
    expect(last()[0]).toBe(param);
    expect(last()[1]).toBeCloseTo(value, 6);
  });

  it('the graph follows the values: waveform, harmonic bands and filter response redraw', () => {
    const drawing = (section: string, parameters: Record<string, number>): string => {
      const { container, open } = panel(parameters);
      open(section);
      const shapes = [...container.querySelectorAll('svg[aria-label$="front panel"] > g path, svg[aria-label$="front panel"] > g rect')];
      const text = shapes.map((el) => `${el.getAttribute('d') ?? ''}${el.getAttribute('x')}${el.getAttribute('width')}${el.getAttribute('height')}`).join('|');
      cleanup();
      return text;
    };
    expect(drawing('ADD', { addVoice1Wave: 3 })).not.toBe(drawing('ADD', {}));
    expect(drawing('SUB', { subBandwidth: 0.9 })).not.toBe(drawing('SUB', {}));
    expect(drawing('PAD', { padBandwidth: 0.9 })).not.toBe(drawing('PAD', {}));
    expect(drawing('GLOBAL', { ampAttack: 0.6 })).not.toBe(drawing('GLOBAL', {}));
  });

  // Render proof for a headless browser: ZYN_PANEL_HTML=<file> writes the five sections as one static page.
  it.runIf(process.env.ZYN_PANEL_HTML)('writes the five sections as a page', () => {
    const { container, open } = panel({ addVoice1Wave: 3, padEnable: 1, filterEnvAmount: 0.6 });
    const pages = SECTIONS.map((section) => { open(section); return container.innerHTML; });
    writeFileSync(process.env.ZYN_PANEL_HTML ?? '', `<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#101214;font-family:Inter,system-ui,sans-serif;width:1180px}.opacity-0{opacity:0}svg{display:block;margin-bottom:12px}</style>${pages.join('')}`);
  });
});

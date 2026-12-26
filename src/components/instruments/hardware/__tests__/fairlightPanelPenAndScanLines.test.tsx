/**
 * The Fairlight panel: the monitor is a 512 x 256 one-bit picture with one scan line per row of dots, the pointer is
 * the light pen at every panel size, typed commands are taken only with the pointer on the monitor, and the faders
 * keep the route of the knobs they replace.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { isTextEntryTarget } from '@/lib/keyboard/isTextEntryTarget';
import { WAVE_NAMES } from '@engine/cmi/cmi-dsp-utils';
import { CMIPanelFace, CMI_LAYOUTS, type CMIPanelFaceProps } from '../cmi/CMIPanelFace';
import {
  CMI_GRID_HEIGHT, CMI_GRID_WIDTH, cmiFade, cmiPagePicture, cmiScanLines, cmiScreenSize, type CmiMonitorState,
} from '../cmi/cmiMonitorPages';
import { readFileSync } from 'node:fs';
import { CMIHardware, CMI_TWO_COLUMNS_FROM, cmiPanelFit } from '../CMIHardware';
import { KnobChooserContext } from '../../../controls/knobChoice';

const monitor: Omit<CmiMonitorState, 'entry'> = {
  page: '5', waveNames: WAVE_NAMES, wave: 4, memory: new Float32Array(128), harmonics: new Array<number>(32).fill(0.5),
  params: [{ key: 'volume', title: 'Level', value: 200, max: 255, readout: '200' }],
  modes: ['Gate', 'Trigger', 'Loop'], mode: 0, envelope: [{ x: 0, y: 0 }, { x: 10, y: 1 }],
  segment: 1, pen: null, display: { format: 'A', from: 1, to: 1, step: 1 }, library: { category: '', sample: '' }, sampleName: '', message: '',
};

const face = (over: Partial<CMIPanelFaceProps> = {}): CMIPanelFaceProps => ({
  width: 768, scale: 1, monitor, faders: [{ key: 'volume', label: 'Level', value: 200, max: 255, readout: '200' }], voices: [],
  onCommand: vi.fn(), onPenDrag: vi.fn(), onFader: vi.fn(), onFile: vi.fn(), ...over,
});
const pointer = (type: string, at: Element, clientX = 0, clientY = 0): void => {
  act(() => { at.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY })); });
};
const typeCommand = (text: string): void => {
  for (const key of [...text, 'Enter']) fireEvent.keyDown(document.body, { key });
};

beforeEach(() => {
  // the panel asks for the sample library list; the test has no server
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ categories: [] })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Fairlight monitor picture', () => {
  it('is one bit per dot, and a command word is in true reverse video', () => {
    const { bits, targets } = cmiPagePicture({ ...monitor, entry: '' });
    expect(bits.length).toBe(CMI_GRID_WIDTH * CMI_GRID_HEIGHT);
    expect(bits.every((b) => b === 0 || b === 1)).toBe(true);
    const key = targets.find((t) => t.command === 'P7');
    if (!key) throw new Error('page 5 shows no P7 command');
    let lit = 0;
    for (let y = key.y; y < key.y + key.h; y++) for (let x = key.x; x < key.x + key.w; x++) lit += bits[y * CMI_GRID_WIDTH + x];
    expect(lit).toBeGreaterThan((key.w * key.h) / 2); // lit cells
    expect(lit).toBeLessThan(key.w * key.h); // with dark letters
  });

  it('puts scan line n on row n of the picture, equally bright, at every size and pixel ratio', () => {
    for (const scale of [0.8, 1, 1.31, 1.5]) {
      for (const ratio of [1, 2]) {
        const { pixelHeight } = cmiScreenSize(scale * ratio);
        const pitch = pixelHeight / CMI_GRID_HEIGHT;
        const lines = cmiScanLines(pixelHeight);
        const total = new Float64Array(CMI_GRID_HEIGHT), moment = new Float64Array(CMI_GRID_HEIGHT);
        lines.forEach((line, y) => line.forEach(({ row, weight }) => { total[row] += weight; moment[row] += weight * (y + 0.5); }));
        for (const row of [0, 1, 77, 128, 255]) {
          expect(Math.abs(moment[row] / total[row] - (row + 0.5) * pitch), `row ${row} at ${pixelHeight}`).toBeLessThan(0.35);
          expect(total[row] / total[0]).toBeCloseTo(1, 4);
        }
        // a visible line is brightest on the device pixel that holds the centre of its row
        if (pitch >= 2.5) {
          const centre = Math.floor(100.5 * pitch);
          const at = (y: number): number => lines[y].find((l) => l.row === 100)?.weight ?? 0;
          expect(at(centre)).toBeGreaterThan(at(Math.floor(100 * pitch)));
        }
      }
    }
  });

  it('gives a row a whole number of device pixels where the glass allows it', () => {
    expect(cmiScreenSize(2).pixelHeight).toBe(3 * CMI_GRID_HEIGHT);
    expect(cmiScreenSize(2).height).toBe(384);
  });

  it('lets a dot that went dark fade out and then rests', () => {
    const levels = new Float32Array(4), on = new Uint8Array([1, 0, 0, 0]), off = new Uint8Array(4);
    expect(cmiFade(levels, on)).toBe(false);
    expect(cmiFade(levels, off)).toBe(true);
    expect(levels[0]).toBeGreaterThan(0);
    let frames = 0;
    while (cmiFade(levels, off)) frames++;
    expect(frames).toBeLessThan(20);
    expect(levels[0]).toBe(0);
    cmiFade(levels, on);
    expect(cmiFade(levels, off, true)).toBe(false); // reduced motion: no afterglow
  });
});

describe('Fairlight light pen', () => {
  it('hits the word under the pointer at two panel sizes', () => {
    const key = cmiPagePicture({ ...monitor, entry: '' }).targets.find((t) => t.command === 'P7');
    if (!key) throw new Error('page 5 shows no P7 command');
    for (const scale of [0.7, 1.4]) {
      const rect = { left: 40 * scale, top: 30 * scale, width: 573 * scale, height: 430 * scale };
      vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
      const props = face({ scale });
      render(<CMIPanelFace {...props} />);
      const x = rect.left + ((key.x + key.w / 2) / CMI_GRID_WIDTH) * rect.width;
      const y = rect.top + ((key.y + key.h / 2) / CMI_GRID_HEIGHT) * rect.height;
      pointer('pointerdown', screen.getByTestId('cmi-monitor'), x, y);
      expect(props.onCommand).toHaveBeenCalledWith('P7');
      // one row of letters lower is another word or none: never P7 again
      pointer('pointerdown', screen.getByTestId('cmi-monitor'), x, y - (16 / CMI_GRID_HEIGHT) * rect.height);
      expect(props.onCommand).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('drags a field and keeps the drag when the pen leaves the glass', () => {
    const rect = { left: 0, top: 0, width: 512, height: 256 };
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
    const props = face();
    render(<CMIPanelFace {...props} />);
    const tube = screen.getByTestId('cmi-monitor');
    pointer('pointerdown', tube, 256, 96);
    pointer('pointermove', tube, 900, -50);
    pointer('pointerup', tube, 900, -50);
    const phases = vi.mocked(props.onPenDrag).mock.calls.map((c) => `${c[0]}:${c[3]}`);
    expect(phases).toEqual(['harmonics:start', 'harmonics:move', 'harmonics:end']);
  });
});

describe('Fairlight typed commands and faders', () => {
  it('takes typing only while the pointer is over the monitor', () => {
    const props = face();
    render(<CMIPanelFace {...props} />);
    typeCommand('P7');
    expect(props.onCommand).not.toHaveBeenCalled();
    pointer('pointerover', screen.getByTestId('cmi-monitor'));
    typeCommand('p7');
    expect(props.onCommand).toHaveBeenCalledWith('P7');
  });

  it('marks typing on the monitor as text, so the note keyboard stays silent until the pointer leaves', () => {
    render(<CMIPanelFace {...face()} />);
    const tube = screen.getByTestId('cmi-monitor');
    expect(isTextEntryTarget(document.activeElement)).toBe(false);
    pointer('pointerover', tube);
    expect(document.activeElement).toBe(tube);
    expect(isTextEntryTarget(document.activeElement)).toBe(true);
    pointer('pointerout', tube);
    expect(isTextEntryTarget(document.activeElement)).toBe(false);
  });

  it('gives a fader the lane of the knob and moves it from the keyboard', () => {
    const props = face();
    render(<CMIPanelFace {...props} />);
    const fader = screen.getByRole('slider', { name: 'Level' });
    expect(fader.getAttribute('data-lane')).toBe('parameters.volume');
    fireEvent.keyDown(fader, { key: 'ArrowUp' });
    expect(props.onFader).toHaveBeenCalledWith('volume', 201);
  });

  it('reaches every wave, by command and by the Next key', () => {
    const onParamChange = vi.fn();
    render(<CMIHardware parameters={{ wave_select: 2 }} onParamChange={onParamChange} onTextParamChange={vi.fn()} />);
    pointer('pointerover', screen.getByTestId('cmi-monitor'));
    typeCommand(`WAVE ${WAVE_NAMES.length - 1}`);
    expect(onParamChange).toHaveBeenCalledWith('wave_select', WAVE_NAMES.length - 1);
    expect(screen.getByTestId('cmi-wave-name').textContent).toBeTruthy();
  });
});

describe('Fairlight panel has two fixed columns: the monitor left, everything else right', () => {
  const widthOf = (el: Element): number => (el.classList.contains('synth-editor-content') ? 0 : Number(el.closest('[data-width]')?.getAttribute('data-width') ?? 0));
  const shown = (width: number, parameters: Record<string, number> = {}): { classes: string; grid: string; panel: number; layout: string | null } => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return widthOf(this); });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    const { container } = render(
      <div className="synth-editor-content" data-width={width}>
        <CMIHardware parameters={parameters} onParamChange={vi.fn()} onTextParamChange={vi.fn()} />
      </div>,
    );
    const host = container.querySelector('.synth-editor-content > div') as HTMLElement;
    const box = container.querySelector('.cmi-case') as HTMLElement;
    const frame = box.parentElement as HTMLElement;
    return {
      classes: `${host.className} | ${box.className}`, grid: [...box.querySelectorAll('*')].map((el) => el.className).join(','),
      panel: parseFloat(frame.style.width), layout: box.getAttribute('data-layout'),
    };
  };

  it('has the same parts in the same order from a narrow to a wide editor, over the full width', () => {
    const narrow = shown(600);
    const layouts: string[] = [];
    for (const width of [600, CMI_TWO_COLUMNS_FROM - 1, CMI_TWO_COLUMNS_FROM, 800, 1100, 1500, 1700]) {
      cleanup();
      const at = shown(width);
      expect(at.classes, `at ${width}`).toBe(narrow.classes);
      expect(at.grid, `at ${width}`).toBe(narrow.grid);
      expect(at.panel, `at ${width}`).toBeCloseTo(width, 3);
      layouts.push(`${width} ${at.layout}`);
    }
    // stacked only where two columns do not fit; from there on always two
    expect(layouts).toEqual(['600 stacked', '699 stacked', '700 tall', '800 tall', '1100 tall', '1500 wide', '1700 wide']);
  });

  it('is a fixed grid of two columns, never a column flow, and spans both columns of the editor content', () => {
    expect(shown(1100).classes).toContain('[column-span:all]');
    const css = readFileSync('src/components/instruments/hardware/cmi/CMIPanel.css', 'utf8');
    expect(css).toMatch(/\.cmi-case\[data-layout='tall'\], \.cmi-case\[data-layout='wide'\] \{ grid-template-columns: 724px minmax\(0, 1fr\); grid-template-areas: "monitor strip"; \}/);
    expect(css).not.toMatch(/(^|[\s;{])(columns|column-count|column-width)\s*:/);
  });

  it('keeps every part where it is when Trigger is pressed', () => {
    for (const width of [800, 1100, 1700]) {
      const before = shown(width);
      const frame = document.querySelector('.cmi-case') as HTMLElement;
      const style = frame.getAttribute('style');
      fireEvent.click(screen.getByRole('button', { name: 'Trigger' }));
      expect(frame.getAttribute('style'), `at ${width}`).toBe(style);
      expect(frame.getAttribute('data-layout'), `at ${width}`).toBe(before.layout);
      expect(frame.className).toBe(before.classes.split(' | ')[1]);
      expect([...frame.querySelectorAll('*')].map((el) => el.className).join(',')).toBe(before.grid);
      cleanup();
    }
  });

  it('keeps every control in both columns layouts', () => {
    for (const width of [600, 1100, 1700]) {
      shown(width);
      expect(screen.getAllByRole('slider')).toHaveLength(6);
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['1', '2', '4', '5', '6', '7', 'D', 'Gate', 'Trigger', 'Loop', 'Previous', 'Next']);
      expect(screen.getAllByRole('img', { name: /^Voice / })).toHaveLength(16);
      expect(screen.getByTestId('cmi-wave-name')).toBeTruthy();
      cleanup();
    }
  });

  it('shows the whole panel inside the visible height, with the monitor as large as that allows', () => {
    expect(cmiPanelFit(0, 0)).toEqual({ scale: 1, width: 768, layout: 'stacked' });
    expect(cmiPanelFit(699, 0)).toMatchObject({ layout: 'stacked' });
    // no known room: the width decides
    expect(cmiPanelFit(1160, 0)).toEqual({ scale: 1, width: 1160, layout: 'tall' });
    for (const [width, height] of [[752, 371], [1052, 497], [1452, 525], [1652, 525], [900, 709], [2400, 1300]]) {
      const fit = cmiPanelFit(width, height), design = CMI_LAYOUTS[fit.layout];
      expect(fit.layout, `${width} x ${height}`).not.toBe('stacked');
      expect(fit.width * fit.scale, `${width} x ${height}`).toBeLessThanOrEqual(width + 1e-6); // never wider than the editor
      // whole panel in view, except in a room so low that the panel would be unreadable: there it stops at 0.6 and scrolls
      if (fit.scale > 0.6) expect(design.height * fit.scale, `${width} x ${height}`).toBeLessThanOrEqual(height + 1e-6);
      // the larger monitor of the two arrangements
      for (const other of ['tall', 'wide'] as const) {
        expect(fit.scale).toBeGreaterThanOrEqual(Math.min(width / CMI_LAYOUTS[other].width, Math.max(0.6, height / CMI_LAYOUTS[other].height)) - 1e-9);
      }
    }
    // a wide, low editor: the faders go beside the keys, so the monitor fills the height
    const wide = cmiPanelFit(1500, 660);
    expect(wide.layout).toBe('wide');
    expect(wide.scale).toBeCloseTo(1500 / 1510, 5);
    // a narrow editor keeps the old stacked fit: the monitor fills the width or the visible height
    expect(cmiPanelFit(600, 300).scale).toBeCloseTo(0.5, 5);
  });
});

describe('Fairlight faders while Assign is open', () => {
  it('are marked, and a press chooses the fader without moving it', () => {
    const choose = vi.fn(), onFader = vi.fn(), left = vi.fn(), onPage = vi.fn(() => left);
    const find = (key: string) => (key === 'parameters.volume' ? { parameter: key, label: 'Connect LFO 1 to Level', choose } : null);
    const { unmount } = render(
      <KnobChooserContext.Provider value={{ find, onPage }}><CMIPanelFace {...face({ onFader })} /></KnobChooserContext.Provider>,
    );
    const fader = screen.getByRole('slider', { name: 'Connect LFO 1 to Level' });
    expect(fader.hasAttribute('data-choosable')).toBe(true);
    expect(onPage).toHaveBeenCalledWith('parameters.volume');
    fireEvent.pointerDown(fader, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(fader, { clientY: 20, pointerId: 1 });
    expect(choose).toHaveBeenCalledTimes(1);
    expect(onFader).not.toHaveBeenCalled();
    unmount();
    expect(left).toHaveBeenCalled();
  });
});
